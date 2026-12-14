import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { z } from 'zod'

import type { CompanyWorkPersonalFloorSummary } from '../../../shared/company-work/ipc'
import {
  type CompanyWorkFloorReadResponse,
  CompanyWorkFloorReadResponseSchema,
  type CompanyWorkPersonalFloorRefusalResponse,
  CompanyWorkPersonalFloorRefusalResponseSchema,
  isCompanyWorkUuid
} from '../../../shared/company-work/protocol'
import { writeFileDurably } from '../session/files'

/**
 * §4.4 Personal Work Floor Read & 7 -> 8 Drain-Then-Accept Recovery (+ §20 Amendment R4-2).
 *
 * - `work_floor_read` is owner-authorized and explicitly exempt from company rollout & entitlement gating.
 * - On startup or on `409 fresh_acceptance_required`: read and persist `minimumAcceptanceEpoch`.
 * - NEVER advance local route epoch before draining at the old epoch (pull, acknowledge cutoff,
 *   upload queued settlements, report closes — all at the old epoch).
 * - Only AFTER draining at the old epoch: advance route epoch to `>= minimumAcceptanceEpoch`,
 *   require fresh acceptance from the owner (`workGrant.routeEpoch >= floor` and `acceptedAt > personal_floor_at`),
 *   and re-open Personal Work.
 * - Metadata-only enrollment (no `workGrant`, e.g. `plan-facts.ts` repair) stays distinct and succeeds
 *   at the old epoch after erase without reopening Work.
 */

const PersistedPersonalFloorSchema = z.strictObject({
  deviceServiceId: z.string(),
  routeEpoch: z.number().int().min(1),
  minimumAcceptanceEpoch: z.number().int().min(1).nullable(),
  acceptance: z.enum(['none', 'current']),
  cutoffPending: z.boolean(),
  companyHost: z.boolean(),
  drainedBelowEpoch: z.number().int().min(1).nullable(),
  updatedAtMs: z.number().int().min(0)
})
export type PersistedPersonalFloor = z.infer<typeof PersistedPersonalFloorSchema>

export interface PersonalFloorDrainHooks {
  /** Drain pull, cutoff ack, queued settlements, and close reports at `oldRouteEpoch`. */
  drainAtOldEpoch(oldRouteEpoch: number): Promise<void>
  /** Persist/advance local route epoch once drain has succeeded. */
  setLocalRouteEpoch(newRouteEpoch: number): Promise<void> | void
  /** Enroll with a fresh owner `workGrant` at `newRouteEpoch` (invoked only after user re-accepts). */
  enrollWithFreshAcceptance?(input: {
    deviceServiceId: string
    routeEpoch: number
    acceptedAtMs: number
  }): Promise<void>
}

export interface PersonalFloorRecoveryOptions {
  /** Path to durable per-account floor state JSON file. */
  stateFilePath: string
  /** Owner-bearer `device-services` RPC caller (exempt from company rollout flag per R4-2). */
  callPlatform(operation: 'work_floor_read', body: { deviceServiceId: string }): Promise<unknown>
  now?: () => number
}

/** Parse a `409 fresh_acceptance_required` error payload or attached error metadata. */
export function parsePersonalFloorRefusal(value: unknown): CompanyWorkPersonalFloorRefusalResponse | null {
  const direct = CompanyWorkPersonalFloorRefusalResponseSchema.safeParse(value)

  if (direct.success) {
    return direct.data
  }

  if (value && typeof value === 'object') {
    const err = value as {
      code?: unknown
      status?: unknown
      minimumAcceptanceEpoch?: unknown
      details?: unknown
    }

    if (
      err.code === 'fresh_acceptance_required' &&
      typeof err.minimumAcceptanceEpoch === 'number' &&
      Number.isSafeInteger(err.minimumAcceptanceEpoch) &&
      err.minimumAcceptanceEpoch >= 1
    ) {
      return {
        error: 'fresh_acceptance_required',
        details: {
          reason: 'fresh_acceptance_required',
          minimumAcceptanceEpoch: err.minimumAcceptanceEpoch
        }
      }
    }
  }

  return null
}

/**
 * Call `work_floor_read` with the owner bearer and validate the strict response schema.
 * Callable even when company Work rollout is disabled, entitlement is absent, or the
 * optional Work block is missing (Amendment R4-2).
 */
export async function readPersonalWorkFloor(
  callPlatform: (operation: 'work_floor_read', body: { deviceServiceId: string }) => Promise<unknown>,
  deviceServiceId: string
): Promise<CompanyWorkFloorReadResponse> {
  if (!isCompanyWorkUuid(deviceServiceId)) {
    throw new Error('invalid_device_service_id')
  }

  const raw = await callPlatform('work_floor_read', { deviceServiceId })
  const parsed = CompanyWorkFloorReadResponseSchema.safeParse(raw)

  if (!parsed.success) {
    throw new Error('work_floor_read_invalid_reply')
  }

  if (parsed.data.deviceServiceId !== deviceServiceId) {
    throw new Error('work_floor_read_device_mismatch')
  }

  return parsed.data
}

export class PersonalFloorRecoveryController {
  private readonly now: () => number
  private state: PersistedPersonalFloor | null = null

  constructor(private readonly options: PersonalFloorRecoveryOptions) {
    this.now = options.now ?? Date.now
    this.state = this.load()
  }

  currentState(): PersistedPersonalFloor | null {
    return this.state
  }

  summary(): CompanyWorkPersonalFloorSummary {
    const s = this.state

    if (!s) {
      return {
        routeEpoch: null,
        minimumAcceptanceEpoch: null,
        acceptance: 'unknown',
        cutoffPending: false,
        companyHost: false,
        drainRequired: false,
        freshAcceptanceRequired: false
      }
    }

    const belowFloor =
      s.minimumAcceptanceEpoch !== null && s.routeEpoch < s.minimumAcceptanceEpoch
    const drainRequired = !s.companyHost && (s.cutoffPending || belowFloor ||
      (s.minimumAcceptanceEpoch !== null && s.acceptance !== 'current' &&
        (s.drainedBelowEpoch ?? 0) < s.minimumAcceptanceEpoch))
    const freshAcceptanceRequired =
      !s.companyHost &&
      s.minimumAcceptanceEpoch !== null &&
      (s.acceptance !== 'current' || belowFloor)

    return {
      routeEpoch: s.routeEpoch,
      minimumAcceptanceEpoch: s.minimumAcceptanceEpoch,
      acceptance: s.acceptance,
      cutoffPending: s.cutoffPending,
      companyHost: s.companyHost,
      drainRequired,
      freshAcceptanceRequired
    }
  }

  /** Whether Personal Work open / grant carry / MCP set may proceed without fresh acceptance. */
  canOpenPersonalWork(): boolean {
    const s = this.state

    if (!s) {
      return true
    }

    if (s.companyHost) {
      return false
    }

    if (s.minimumAcceptanceEpoch === null) {
      return true
    }

    return s.acceptance === 'current' && s.routeEpoch >= s.minimumAcceptanceEpoch && !s.cutoffPending
  }

  /**
   * Read the authoritative Personal floor from Platform (startup or after `409 fresh_acceptance_required`)
   * and persist it durably. Never lowers a stored `minimumAcceptanceEpoch`.
   */
  async refreshFloor(deviceServiceId: string): Promise<CompanyWorkFloorReadResponse> {
    const reply = await readPersonalWorkFloor(this.options.callPlatform, deviceServiceId)
    const prevFloor =
      this.state?.deviceServiceId === deviceServiceId ? this.state.minimumAcceptanceEpoch : null
    const mergedFloor =
      reply.minimumAcceptanceEpoch === null
        ? prevFloor
        : prevFloor === null
          ? reply.minimumAcceptanceEpoch
          : Math.max(prevFloor, reply.minimumAcceptanceEpoch)

    this.state = {
      deviceServiceId: reply.deviceServiceId,
      routeEpoch: reply.routeEpoch,
      minimumAcceptanceEpoch: mergedFloor,
      acceptance: reply.acceptance,
      cutoffPending: reply.cutoffPending,
      companyHost: reply.companyHost,
      drainedBelowEpoch:
        this.state?.deviceServiceId === deviceServiceId ? this.state.drainedBelowEpoch : null,
      updatedAtMs: this.now()
    }
    this.persist(this.state)

    return reply
  }

  /** Record a `409 fresh_acceptance_required` refusal locally (monotonic floor). */
  observeFloorRefusal(
    deviceServiceId: string,
    currentRouteEpoch: number,
    refusal: CompanyWorkPersonalFloorRefusalResponse
  ): PersistedPersonalFloor {
    const prevFloor =
      this.state?.deviceServiceId === deviceServiceId ? this.state.minimumAcceptanceEpoch : null
    const nextFloor =
      prevFloor === null
        ? refusal.details.minimumAcceptanceEpoch
        : Math.max(prevFloor, refusal.details.minimumAcceptanceEpoch)

    this.state = {
      deviceServiceId,
      routeEpoch: currentRouteEpoch,
      minimumAcceptanceEpoch: nextFloor,
      acceptance: 'none',
      cutoffPending: this.state?.cutoffPending ?? true,
      companyHost: false,
      drainedBelowEpoch:
        this.state?.deviceServiceId === deviceServiceId ? this.state.drainedBelowEpoch : null,
      updatedAtMs: this.now()
    }
    this.persist(this.state)

    return this.state
  }

  /**
   * Execute the exact §4.4 7 -> 8 recovery sequence:
   * 1. Read floor from Platform.
   * 2. If `companyHost === true`, refuse (`company_host`).
   * 3. If drain is owed (`cutoffPending` or `routeEpoch < minimumAcceptanceEpoch`), drain FIRST at the old epoch.
   * 4. ONLY AFTER drain succeeds: advance local route epoch to `max(routeEpoch, minimumAcceptanceEpoch)`.
   * 5. Return whether fresh user acceptance (`workGrant` at the new epoch) is still required before opening Work.
   */
  async drainThenPrepareAcceptance(
    deviceServiceId: string,
    hooks: PersonalFloorDrainHooks
  ): Promise<
    | { outcome: 'blocked_company_host'; floor: CompanyWorkFloorReadResponse }
    | { outcome: 'ready'; routeEpoch: number; floor: CompanyWorkFloorReadResponse }
    | {
        outcome: 'fresh_acceptance_required'
        oldRouteEpoch: number
        targetRouteEpoch: number
        drained: boolean
        floor: CompanyWorkFloorReadResponse
      }
  > {
    const floor = await this.refreshFloor(deviceServiceId)

    if (floor.companyHost) {
      return { outcome: 'blocked_company_host', floor }
    }

    const minEpoch = this.state?.minimumAcceptanceEpoch ?? floor.minimumAcceptanceEpoch

    if (minEpoch === null) {
      return { outcome: 'ready', routeEpoch: floor.routeEpoch, floor }
    }

    if (floor.acceptance === 'current' && floor.routeEpoch >= minEpoch && !floor.cutoffPending) {
      return { outcome: 'ready', routeEpoch: floor.routeEpoch, floor }
    }

    const oldRouteEpoch = floor.routeEpoch
    let drained = false

    const needsDrain =
      floor.cutoffPending ||
      oldRouteEpoch < minEpoch ||
      (this.state?.drainedBelowEpoch ?? 0) < minEpoch

    if (needsDrain) {
      // Strictly drain at the OLD epoch BEFORE advancing routeEpoch (§4.4).
      await hooks.drainAtOldEpoch(oldRouteEpoch)
      drained = true
    }

    const targetRouteEpoch = Math.max(oldRouteEpoch, minEpoch)
    await hooks.setLocalRouteEpoch(targetRouteEpoch)

    this.state = {
      deviceServiceId,
      routeEpoch: targetRouteEpoch,
      minimumAcceptanceEpoch: minEpoch,
      acceptance: 'none',
      cutoffPending: false,
      companyHost: false,
      drainedBelowEpoch: minEpoch,
      updatedAtMs: this.now()
    }
    this.persist(this.state)

    return {
      outcome: 'fresh_acceptance_required',
      oldRouteEpoch,
      targetRouteEpoch,
      drained,
      floor
    }
  }

  /**
   * Complete fresh owner acceptance at or above the floor (`routeEpoch >= minimumAcceptanceEpoch`).
   * Refuses if companyHost is active or if drain has not completed yet.
   */
  async completeFreshAcceptance(
    deviceServiceId: string,
    hooks: Pick<PersonalFloorDrainHooks, 'enrollWithFreshAcceptance'>
  ): Promise<{ routeEpoch: number; acceptedAtMs: number }> {
    const s = this.state

    if (!s || s.deviceServiceId !== deviceServiceId) {
      throw new Error('work_floor_not_loaded')
    }

    if (s.companyHost) {
      throw new Error('company_host')
    }

    const minEpoch = s.minimumAcceptanceEpoch

    if (s.cutoffPending || (minEpoch !== null && (s.drainedBelowEpoch === null || s.drainedBelowEpoch < minEpoch))) {
      throw new Error('work_floor_drain_required')
    }

    if (!hooks.enrollWithFreshAcceptance) {
      throw new Error('work_floor_enrollment_required')
    }

    const targetEpoch = minEpoch !== null ? Math.max(s.routeEpoch, minEpoch) : s.routeEpoch
    const acceptedAtMs = this.now()

    await hooks.enrollWithFreshAcceptance({
      deviceServiceId,
      routeEpoch: targetEpoch,
      acceptedAtMs
    })

    if (this.state !== s) {
      throw new Error('work_floor_changed')
    }

    this.state = {
      ...s,
      routeEpoch: targetEpoch,
      acceptance: 'current',
      cutoffPending: false,
      updatedAtMs: acceptedAtMs
    }
    this.persist(this.state)

    return { routeEpoch: targetEpoch, acceptedAtMs }
  }

  private load(): PersistedPersonalFloor | null {
    if (!existsSync(this.options.stateFilePath)) {
      return null
    }

    try {
      const raw = readFileSync(this.options.stateFilePath, 'utf8')
      const parsed = PersistedPersonalFloorSchema.safeParse(JSON.parse(raw))

      return parsed.success ? parsed.data : null
    } catch {
      return null
    }
  }

  private persist(next: PersistedPersonalFloor): void {
    mkdirSync(dirname(this.options.stateFilePath), { recursive: true, mode: 0o700 })
    writeFileDurably(this.options.stateFilePath, `${JSON.stringify(next, null, 2)}\n`)
  }
}

export function personalFloorStatePath(accountRoot: string): string {
  return join(accountRoot, 'work', 'personal-floor.json')
}
