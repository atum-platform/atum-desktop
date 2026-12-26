import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { z } from 'zod'

import type { CompanyWorkPersonalFloorSummary } from '../../../shared/company-work/ipc'
import {
  COMPANY_WORK_UUID_RE,
  type CompanyWorkFloorReadResponse,
  CompanyWorkFloorReadResponseSchema,
  type CompanyWorkPersonalFloorRefusalResponse,
  CompanyWorkPersonalFloorRefusalResponseSchema,
  isCompanyWorkUuid
} from '../../../shared/company-work/protocol'
import { writeFileAtomicallyQueued } from '../session/files'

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

    if (s.companyHost || s.cutoffPending) {
      return false
    }

    if (s.minimumAcceptanceEpoch === null) {
      return true
    }

    return s.acceptance === 'current' && s.routeEpoch >= s.minimumAcceptanceEpoch && !s.cutoffPending
  }

  /** Erasing custody must never revive the pre-designation Personal acceptance. */
  observeDesignation(deviceServiceId: string): void {
    const previous = this.state?.deviceServiceId === deviceServiceId ? this.state : null
    this.state = {
      deviceServiceId,
      routeEpoch: previous?.routeEpoch ?? 1,
      minimumAcceptanceEpoch: previous?.minimumAcceptanceEpoch ?? null,
      acceptance: 'none',
      cutoffPending: true,
      companyHost: true,
      drainedBelowEpoch: null,
      updatedAtMs: this.now()
    }
    this.persist(this.state)
  }

  /**
   * Read the authoritative Personal floor from Platform (startup or after `409 fresh_acceptance_required`)
   * and persist it durably. Never lowers a stored `minimumAcceptanceEpoch`.
   */
  async refreshFloor(deviceServiceId: string): Promise<CompanyWorkFloorReadResponse> {
    const before = this.state
    const reply = await readPersonalWorkFloor(this.options.callPlatform, deviceServiceId)
    if (this.state !== before) {throw new Error('work_floor_changed')}
    if (before?.deviceServiceId === deviceServiceId && before.companyHost && reply.minimumAcceptanceEpoch === null) {
      throw new Error('work_floor_missing')
    }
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
    await this.persist(this.state)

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
    void this.persist(this.state).catch(() => undefined)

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
    const draining = this.state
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
    if (this.state !== draining) {throw new Error('work_floor_changed')}
    await hooks.setLocalRouteEpoch(targetRouteEpoch)
    if (this.state !== draining) {throw new Error('work_floor_changed')}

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
    await this.persist(this.state)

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
    await this.persist(this.state)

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

  private persist(next: PersistedPersonalFloor): Promise<void> {
    return writeFileAtomicallyQueued(this.options.stateFilePath, `${JSON.stringify(next, null, 2)}\n`)
  }
}

export function personalFloorStatePath(accountRoot: string): string {
  return join(accountRoot, 'work', 'personal-floor.json')
}

// ---------------------------------------------------------------------------
// Production Personal Route Journal & Drain/Enroll Callbacks (§4.4, R4-2)
// ---------------------------------------------------------------------------

export const PersonalRouteStopReportSchema = z.strictObject({
  agentPrincipal: z.string().regex(COMPANY_WORK_UUID_RE),
  requestId: z.string().regex(/^[A-Za-z0-9_-]{22,64}$/u),
  routeEpochAtAdmit: z.number().int().min(1),
  agentGenerationAtAdmit: z.number().int().min(1),
  scope: z.enum(['agent', 'route']),
  outcome: z.enum(['stopped', 'never_sent', 'nothing_started']),
  revocationId: z.number().int().min(1),
  settledAt: z.number().int().min(0)
})
export type PersonalRouteStopReport = z.infer<typeof PersonalRouteStopReportSchema>

export const PersonalRoutePendingCloseSchema = z.strictObject({
  kind: z.enum(['route_closed', 'agent_closed']),
  agentPrincipal: z.string().regex(COMPANY_WORK_UUID_RE).optional(),
  agentGeneration: z.number().int().min(1).optional(),
  at: z.number().int().min(0)
})
export type PersonalRoutePendingClose = z.infer<typeof PersonalRoutePendingCloseSchema>

export const PersistedPersonalRouteJournalSchema = z.strictObject({
  routeEpoch: z.number().int().min(1).max(999_999_999),
  appliedSeq: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  settledSeq: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  pendingSettlements: z.array(PersonalRouteStopReportSchema),
  pendingCloses: z.array(PersonalRoutePendingCloseSchema),
  legacyOutboxId: z.number().int().nonnegative().optional(),
  updatedAtMs: z.number().int().min(0)
})
export type PersistedPersonalRouteJournal = z.infer<typeof PersistedPersonalRouteJournalSchema>

export function personalRouteJournalPath(accountRoot: string): string {
  return join(accountRoot, 'work', 'personal-route-journal.json')
}

// The retired gate queued stop_report and mac_event atomically with the cutoff.
// Import undelivered rows read-only. The cursor and queues share a durable write.
function importLegacyOutbox(accountRoot: string, journal: PersistedPersonalRouteJournal): void {
  const dbPath = join(accountRoot, 'work', 'gate', 'ledger.sqlite')

  if (!existsSync(dbPath)) {
    return
  }

  let db: DatabaseSync | undefined

  try {
    db = new DatabaseSync(dbPath, { readOnly: true })
    const get = db.prepare('SELECT v FROM meta WHERE k = ?')
    const rawEpoch = Number((get.get('route_epoch') as { v?: unknown } | undefined)?.v)
    const rawApplied = Number((get.get('applied_seq') as { v?: unknown } | undefined)?.v)
    if (Number.isSafeInteger(rawEpoch) && rawEpoch <= 999_999_999) {
      journal.routeEpoch = Math.max(journal.routeEpoch, rawEpoch)
    }
    if (Number.isSafeInteger(rawApplied)) {
      journal.appliedSeq = Math.max(journal.appliedSeq, rawApplied)
    }
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='outbox'").get()) {return}

    const rows = db.prepare(`SELECT id, kind, payload FROM outbox
      WHERE id > ? AND delivered_at IS NULL AND kind IN ('stop_report', 'mac_event') ORDER BY id`)
    for (const row of rows.iterate(journal.legacyOutboxId ?? 0)) {
      const payload = JSON.parse(String(row.payload))
      if (row.kind === 'stop_report') {
        journal.pendingSettlements.push(PersonalRouteStopReportSchema.parse(payload))
      } else if (payload.kind === 'agent_closed' || payload.kind === 'route_closed') {
        journal.pendingCloses.push(PersonalRoutePendingCloseSchema.parse({
          kind: payload.kind, at: payload.at,
          ...(payload.kind === 'agent_closed'
            ? { agentPrincipal: payload.agentPrincipal, agentGeneration: payload.agentGeneration } : {})
        }))
      }
      journal.legacyOutboxId = Number(row.id)
    }
  } finally {
    db?.close()
  }
}

export class PersonalRouteJournal {
  private readonly filePath: string
  private state: PersistedPersonalRouteJournal
  private pendingWrite: Promise<void> = Promise.resolve()

  constructor(
    accountRoot: string,
    private readonly now: () => number = Date.now
  ) {
    this.filePath = personalRouteJournalPath(accountRoot)
    this.state = this.load(accountRoot)
  }

  flush(): Promise<void> {
    return this.pendingWrite
  }

  snapshot(): PersistedPersonalRouteJournal {
    return {
      ...this.state,
      pendingSettlements: [...this.state.pendingSettlements],
      pendingCloses: [...this.state.pendingCloses]
    }
  }

  routeEpoch(): number {
    return this.state.routeEpoch
  }

  enqueueSettlement(report: PersonalRouteStopReport): void {
    const validated = PersonalRouteStopReportSchema.parse(report)

    if (!this.state.pendingSettlements.some(item => item.requestId === validated.requestId &&
        item.agentPrincipal === validated.agentPrincipal)) {
      this.state = {
        ...this.state,
        pendingSettlements: [...this.state.pendingSettlements, validated],
        updatedAtMs: this.now()
      }
      this.persist()
    }
  }

  enqueueClose(closeEvent: PersonalRoutePendingClose): void {
    const validated = PersonalRoutePendingCloseSchema.parse(closeEvent)
    this.state = {
      ...this.state,
      pendingCloses: [...this.state.pendingCloses, validated],
      updatedAtMs: this.now()
    }
    this.persist()
  }

  recordSyncApplied(appliedSeq: number): void {
    if (appliedSeq > this.state.appliedSeq) {
      this.state = {
        ...this.state,
        appliedSeq,
        updatedAtMs: this.now()
      }
      this.persist()
    }
  }

  clearSettledBatch(count: number): void {
    this.state = {
      ...this.state,
      pendingSettlements: this.state.pendingSettlements.slice(count),
      updatedAtMs: this.now()
    }
    this.persist()
  }

  advanceSettledSeq(settledSeq: number): void {
    if (settledSeq > this.state.settledSeq) {
      this.state = {
        ...this.state,
        settledSeq,
        updatedAtMs: this.now()
      }
      this.persist()
    }
  }

  clearPendingCloses(): void {
    if (this.state.pendingCloses.length > 0) {
      this.state = {
        ...this.state,
        pendingCloses: [],
        updatedAtMs: this.now()
      }
      this.persist()
    }
  }

  setRouteEpoch(newRouteEpoch: number): void {
    const next = Math.max(this.state.routeEpoch, newRouteEpoch)
    this.state = {
      ...this.state,
      routeEpoch: next,
      updatedAtMs: this.now()
    }
    this.persist()
  }

  private load(accountRoot: string): PersistedPersonalRouteJournal {
    // A corrupt journal is not evidence that the outbox was empty.
    const state = existsSync(this.filePath)
      ? PersistedPersonalRouteJournalSchema.parse(JSON.parse(readFileSync(this.filePath, 'utf8')))
      : { routeEpoch: 1, appliedSeq: 0, settledSeq: 0, pendingSettlements: [], pendingCloses: [], updatedAtMs: this.now() }
    importLegacyOutbox(accountRoot, state)
    return state
  }

  private persist(): void {
    const payload = `${JSON.stringify(this.state, null, 2)}\n`
    const write = writeFileAtomicallyQueued(this.filePath, payload)
    this.pendingWrite = write.catch(() => undefined)
  }
}

export type PersonalWorkRouteDrainOp =
  | 'work_sync_pull'
  | 'work_sync_ack'
  | 'work_mac_settlements'
  | 'work_mac_event'
  | 'work_enroll'

const SyncPageDrainSchema = z.object({
  deviceServiceId: z.string(),
  accountId: z.string(),
  fromSeq: z.number().int().nonnegative(),
  changes: z.array(z.object({
    seq: z.number().int().positive(),
    kind: z.enum(['agent_added', 'agent_removed', 'device_revoked'])
  })),
  headSeq: z.number().int().min(0),
  hasMore: z.boolean()
})

const SyncAckDrainSchema = z.object({
  deviceServiceId: z.string(),
  headSeq: z.number().int().nonnegative(),
  appliedSeq: z.number().int().min(0),
  settledSeq: z.number().int().min(0)
})

const SettlementsReplyDrainSchema = z.object({
  deviceServiceId: z.string(),
  accepted: z.number().int().min(0),
  ignored: z.number().int().min(0)
})

const MacEventDrainSchema = z.object({
  deviceServiceId: z.string(),
  routeEpoch: z.number().int().min(1),
  routeState: z.enum(['open', 'closed'])
})

const WorkEnrollFreshAcceptanceReplySchema = z.object({
  deviceServiceId: z.string(),
  work: z.object({
    gateId: z.object({
      deviceServiceId: z.string(),
      accountId: z.string(),
      routeEpoch: z.number().int().min(1)
    }),
    workGrant: z.object({
      acceptedAt: z.number().int().min(0),
      routeEpoch: z.number().int().min(1)
    })
  })
})

export interface ProductionPersonalFloorHooksOptions {
  accountKey: string
  accountId: string
  accountRoot: string
  deviceServiceId: string
  homeDir: string
  callRoute(operation: PersonalWorkRouteDrainOp, body: Record<string, unknown>): Promise<unknown>
  setPlanFactsRouteEpoch?(newRouteEpoch: number): void
  now?: () => number
}

const MAX_SYNC_PULL_DRAIN_PAGES = 64
const MAX_SETTLEMENTS_PER_BATCH = 64

/**
 * Production §4.4 Personal acceptance floor drain & fresh owner acceptance hooks.
 *
 * Strictly executes in order:
 * 1. Pull pending cutoff/revocation pages at `oldRouteEpoch` (`work_sync_pull`).
 * 2. Acknowledge cutoff at `oldRouteEpoch` (`work_sync_ack`).
 * 3. Upload queued stop settlements in batches of <= 64 at `oldRouteEpoch` (`work_mac_settlements`),
 *    then ack updated `settledSeq` if advanced.
 * 4. Report queued agent closes plus `route_closed` at `oldRouteEpoch` (`work_mac_event`).
 * 5. ONLY after 1-4 succeed: advance local route epoch in `PersonalRouteJournal` & `WorkPlanFacts`.
 * 6. ONLY on explicit owner acceptance: call `work_enroll` WITH `workGrant: { routeEpoch, acceptedAt }`
 *    and strictly verify the echoed grant & routeEpoch (a metadata-only `work_enroll` without `workGrant`
 *    can NEVER substitute for this step).
 */
export function createProductionPersonalFloorHooks(
  options: ProductionPersonalFloorHooksOptions
): PersonalFloorDrainHooks {
  const now = options.now ?? Date.now
  const journal = new PersonalRouteJournal(options.accountRoot, now)
  const socketPath = join(
    options.homeDir,
    '.atum',
    'w',
    createHash('sha256').update(options.accountKey).digest('hex').slice(0, 12),
    'g'
  )

  return {
    async drainAtOldEpoch(oldRouteEpoch: number): Promise<void> {
      const { deviceServiceId, accountId } = options

      try {
      // Step 1: Drain all sync pages at oldRouteEpoch so cutoff/revocations are pulled.
      for (let pageIndex = 0; pageIndex < MAX_SYNC_PULL_DRAIN_PAGES; pageIndex += 1) {
        const current = journal.snapshot()
        const rawPage = await options.callRoute('work_sync_pull', {
          deviceServiceId,
          accountId,
          appliedSeq: current.appliedSeq,
          routeEpoch: oldRouteEpoch
        })
        const parsedPage = SyncPageDrainSchema.safeParse(rawPage)

        if (!parsedPage.success || parsedPage.data.deviceServiceId !== deviceServiceId || parsedPage.data.accountId !== accountId) {
          throw new Error('work_floor_sync_pull_invalid')
        }

        const { fromSeq, headSeq, changes, hasMore } = parsedPage.data
        let cursor = current.appliedSeq
        if (fromSeq !== cursor || headSeq < cursor) {throw new Error('work_floor_sync_regression')}
        for (const change of changes) {
          if (change.seq <= cursor || change.seq > headSeq) {throw new Error('work_floor_sync_pull_invalid')}
          cursor = change.seq
        }
        if (hasMore && (cursor === fromSeq || cursor === headSeq)) {throw new Error('work_floor_sync_stalled')}
        journal.recordSyncApplied(hasMore ? cursor : headSeq)
        if (!hasMore) {break}
        if (pageIndex === MAX_SYNC_PULL_DRAIN_PAGES - 1) {throw new Error('work_floor_sync_incomplete')}
      }

      // Step 2: Acknowledge cutoff at oldRouteEpoch (`work_sync_ack`).
      {
        const current = journal.snapshot()
        const rawAck = await options.callRoute('work_sync_ack', {
          deviceServiceId,
          accountId,
          appliedSeq: current.appliedSeq,
          settledSeq: current.settledSeq,
          routeEpoch: oldRouteEpoch,
          appliedAt: now()
        })
        const parsedAck = SyncAckDrainSchema.safeParse(rawAck)

        if (!parsedAck.success || parsedAck.data.deviceServiceId !== deviceServiceId ||
            parsedAck.data.appliedSeq !== current.appliedSeq || parsedAck.data.headSeq !== current.appliedSeq ||
            parsedAck.data.settledSeq < current.settledSeq || parsedAck.data.settledSeq > current.appliedSeq) {
          throw new Error('work_floor_cutoff_ack_invalid')
        }
      }

      // Step 3: Upload all queued settlements at oldRouteEpoch (`work_mac_settlements`).
      let uploadedAnySettlements = false

      while (true) {
        const pending = journal.snapshot().pendingSettlements

        if (pending.length === 0) {
          break
        }

        const batch = pending.slice(0, MAX_SETTLEMENTS_PER_BATCH)
        const rawSettlement = await options.callRoute('work_mac_settlements', {
          deviceServiceId,
          accountId,
          routeEpoch: oldRouteEpoch,
          reports: batch
        })
        const parsedSettlement = SettlementsReplyDrainSchema.safeParse(rawSettlement)

        if (
          !parsedSettlement.success ||
          parsedSettlement.data.deviceServiceId !== deviceServiceId ||
          parsedSettlement.data.accepted + parsedSettlement.data.ignored !== batch.length
        ) {
          throw new Error('work_floor_settlements_invalid')
        }

        journal.clearSettledBatch(batch.length)
        uploadedAnySettlements = true
      }

      // If settlements advanced settledSeq past what we acked, ack settledSeq at oldRouteEpoch too.
      const afterSettlements = journal.snapshot()

      if (uploadedAnySettlements || afterSettlements.settledSeq < afterSettlements.appliedSeq) {
        const updated = afterSettlements
        const rawAck = await options.callRoute('work_sync_ack', {
          deviceServiceId,
          accountId,
          appliedSeq: updated.appliedSeq,
          settledSeq: updated.appliedSeq,
          routeEpoch: oldRouteEpoch,
          appliedAt: now()
        })
        const parsedAck = SyncAckDrainSchema.safeParse(rawAck)

        if (!parsedAck.success || parsedAck.data.deviceServiceId !== deviceServiceId ||
            parsedAck.data.appliedSeq !== updated.appliedSeq || parsedAck.data.headSeq !== updated.appliedSeq ||
            parsedAck.data.settledSeq !== updated.appliedSeq) {
          throw new Error('work_floor_settled_ack_invalid')
        }
        journal.advanceSettledSeq(updated.appliedSeq)
      }

      // Step 4: Report any pending agent closes and final `route_closed` at oldRouteEpoch (`work_mac_event`).
      const pendingCloses = journal.snapshot().pendingCloses
      let routeCloseAt = now()

      for (const closeEvent of pendingCloses) {
        if (closeEvent.kind === 'route_closed') {
          routeCloseAt = Math.max(routeCloseAt, closeEvent.at)
          continue
        }
        const rawEvent = await options.callRoute('work_mac_event', {
          deviceServiceId,
          accountId,
          kind: closeEvent.kind,
          routeEpoch: oldRouteEpoch,
          at: closeEvent.at,
          ...(closeEvent.agentPrincipal ? { agentPrincipal: closeEvent.agentPrincipal } : {}),
          ...(closeEvent.agentGeneration !== undefined ? { agentGeneration: closeEvent.agentGeneration } : {})
        })
        const parsedEvent = MacEventDrainSchema.safeParse(rawEvent)

        if (!parsedEvent.success || parsedEvent.data.deviceServiceId !== deviceServiceId ||
            parsedEvent.data.routeEpoch !== oldRouteEpoch) {
          throw new Error('work_floor_close_event_invalid')
        }
      }

      {
        const rawRouteClose = await options.callRoute('work_mac_event', {
          deviceServiceId,
          accountId,
          kind: 'route_closed',
          routeEpoch: oldRouteEpoch,
          at: routeCloseAt
        })
        const parsedRouteClose = MacEventDrainSchema.safeParse(rawRouteClose)

        if (!parsedRouteClose.success || parsedRouteClose.data.deviceServiceId !== deviceServiceId ||
            parsedRouteClose.data.routeEpoch !== oldRouteEpoch || parsedRouteClose.data.routeState !== 'closed') {
          throw new Error('work_floor_route_close_invalid')
        }
      }

      journal.clearPendingCloses()
      } finally {
        await journal.flush()
      }
    },

    async setLocalRouteEpoch(newRouteEpoch: number): Promise<void> {
      journal.setRouteEpoch(newRouteEpoch)
      await journal.flush()
      options.setPlanFactsRouteEpoch?.(newRouteEpoch)
    },

    async enrollWithFreshAcceptance(input: {
      deviceServiceId: string
      routeEpoch: number
      acceptedAtMs: number
    }): Promise<void> {
      const rawEnroll = await options.callRoute('work_enroll', {
        deviceServiceId: input.deviceServiceId,
        socketPath,
        gateId: {
          deviceServiceId: input.deviceServiceId,
          accountId: options.accountId,
          routeEpoch: input.routeEpoch
        },
        workGrant: {
          acceptedAt: input.acceptedAtMs,
          routeEpoch: input.routeEpoch
        }
      })
      const parsed = WorkEnrollFreshAcceptanceReplySchema.safeParse(rawEnroll)

      if (
        !parsed.success ||
        parsed.data.deviceServiceId !== input.deviceServiceId ||
        parsed.data.work.gateId.deviceServiceId !== input.deviceServiceId ||
        parsed.data.work.gateId.accountId !== options.accountId ||
        parsed.data.work.gateId.routeEpoch !== input.routeEpoch ||
        parsed.data.work.workGrant.routeEpoch !== input.routeEpoch ||
        parsed.data.work.workGrant.acceptedAt !== input.acceptedAtMs
      ) {
        throw new Error('work_floor_fresh_enrollment_invalid')
      }

      journal.setRouteEpoch(input.routeEpoch)
      await journal.flush()
      options.setPlanFactsRouteEpoch?.(input.routeEpoch)
    }
  }
}
