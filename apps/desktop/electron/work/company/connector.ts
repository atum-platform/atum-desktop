import { createPublicKey, type KeyObject, timingSafeEqual } from 'node:crypto'
import { createServer, type Server } from 'node:http'

import {
  checkCompanyWorkReadAssertionConformance,
  COMPANY_WORK_G_ACP_DECISION,
  COMPANY_WORK_LIMITS,
  COMPANY_WORK_REFUSAL_STATUS,
  companyWorkActionBytes,
  companyWorkDecodeBase64Url,
  type CompanyWorkDenyAction,
  type CompanyWorkEnabledActionKind,
  type CompanyWorkHostProofOp,
  type CompanyWorkHostReportedOutcome,
  CompanyWorkHostReportedOutcomeSchema,
  CompanyWorkJwksResponseSchema,
  type CompanyWorkReadAssertionClaims,
  type CompanyWorkRefusalCode,
  type CompanyWorkReplyAction,
  type CompanyWorkRunCloseResponse,
  CompanyWorkRunCloseResponseSchema,
  type CompanyWorkRunOpenResponse,
  CompanyWorkRunOpenResponseSchema,
  type CompanyWorkRunOrigin,
  CompanyWorkRunOriginSchema,
  type CompanyWorkStopAction,
  type CompanyWorkTicketClaims,
  CompanyWorkTicketClaimsSchema,
  companyWorkTicketKeyMatches,
  type CompanyWorkTicketRedeemResponse,
  CompanyWorkTicketRedeemResponseSchema,
  type CompanyWorkTicketSettleResponse,
  CompanyWorkTicketSettleResponseSchema,
  isCompanyWorkEnabled,
  isCompanyWorkUuid
} from '../../../shared/company-work/protocol'
import type { DeviceSigner } from '../../matrix/device/device-key'

import {
  buildAndSignHostProof,
  parseCompanyWorkJwt,
  sha256NodeHex,
  verifyCompanyWorkJwkSignature,
  verifyCompanyWorkJwtSignature
} from './crypto'

/**
 * Localhost-bound Company Work connector endpoints (§4.5, §6.1, §6.3, §6.4, §7.3, §12):
 * - `POST /company-admission`
 * - `GET /company-scope?after=<n>[&wait=<0..25>]`
 * - `POST /company-redeem`
 * - `POST /company-ticket-settle`
 * - `POST /company-run-open`
 * - `POST /company-run-close`
 *
 * Strictly isolated from Personal Work & RD-7 phone connector routes.
 */

export type CompanyWorkScopeChangeReason =
  | 'designation_epoch'
  | 'designation_state'
  | 'agen'
  | 'switch_revision'
  | 'sync_freshness'
  | 'statement_state'
  | 'member_erased'
  | 'shutdown'

interface ScopeWaiter {
  after: number
  resolve(result: { scope: number; changed: boolean }): void
  cleanup(): void
}

/**
 * Monotonic scope generation hub backing `GET /company-scope?after=<n>` (§8).
 */
export class CompanyWorkScopeHub {
  private generationValue = 1
  private readonly waiters = new Set<ScopeWaiter>()

  generation(): number {
    return this.generationValue
  }

  bump(_reason: CompanyWorkScopeChangeReason): number {
    this.generationValue += 1
    const current = this.generationValue

    for (const waiter of [...this.waiters]) {
      if (current > waiter.after) {
        waiter.cleanup()
        waiter.resolve({ scope: current, changed: true })
      }
    }

    return current
  }

  waitAfter(
    after: number,
    timeoutMs: number = COMPANY_WORK_LIMITS.scopePollMaxWaitMs,
    signal?: AbortSignal
  ): Promise<{ scope: number; changed: boolean }> {
    if (!Number.isSafeInteger(after) || after < 0) {
      return Promise.reject(new TypeError('invalid_scope_after'))
    }

    if (this.generationValue > after) {
      return Promise.resolve({ scope: this.generationValue, changed: true })
    }

    if (signal?.aborted) {
      return Promise.resolve({ scope: this.generationValue, changed: false })
    }

    const boundedMs = Math.max(0, Math.min(COMPANY_WORK_LIMITS.scopePollMaxWaitMs, Math.floor(timeoutMs)))

    if (boundedMs === 0) {
      return Promise.resolve({ scope: this.generationValue, changed: false })
    }

    return new Promise<{ scope: number; changed: boolean }>(resolve => {
      const onAbort = () => {
        waiter.cleanup()
        resolve({ scope: this.generationValue, changed: this.generationValue > after })
      }

      const timer = setTimeout(() => {
        waiter.cleanup()
        resolve({ scope: this.generationValue, changed: this.generationValue > after })
      }, boundedMs)
      timer.unref?.()

      const waiter: ScopeWaiter = {
        after,
        resolve,
        cleanup: () => {
          clearTimeout(timer)
          signal?.removeEventListener('abort', onAbort)
          this.waiters.delete(waiter)
        }
      }

      signal?.addEventListener('abort', onAbort, { once: true })
      this.waiters.add(waiter)
    })
  }

  close(): void {
    // Wake the retired connector's waiters. A later signed sync reuses this hub.
    this.generationValue += 1
    const current = this.generationValue

    for (const waiter of [...this.waiters]) {
      waiter.cleanup()
      waiter.resolve({ scope: current, changed: true })
    }
  }
}

export interface CompanyWorkJwksCacheOptions {
  /** Pinned Platform JWKS URL (`<platformOrigin>/api/work/company/jwks`). */
  jwksUrl: string
  fetch?: typeof fetch
  now?: () => number
  cacheTtlMs?: number
}

/**
 * Pinned `/api/work/company/jwks` cache (10-minute TTL, at most ONE refetch on unknown `kid`).
 */
export class CompanyWorkJwksCache {
  private readonly request: typeof fetch
  private readonly now: () => number
  private readonly cacheTtlMs: number
  private cachedKeys = new Map<string, KeyObject>()
  private fetchedAt = -Infinity
  private inFlight?: Promise<ReadonlyMap<string, KeyObject>>

  constructor(private readonly options: CompanyWorkJwksCacheOptions) {
    this.request = options.fetch ?? fetch
    this.now = options.now ?? Date.now
    this.cacheTtlMs = options.cacheTtlMs ?? COMPANY_WORK_LIMITS.jwksCacheTtlMs
  }

  async getKey(kid: string, signal?: AbortSignal): Promise<KeyObject | undefined> {
    if (typeof kid !== 'string' || kid.length === 0 || kid.length > 256) {
      return undefined
    }

    const fresh = this.now() - this.fetchedAt < this.cacheTtlMs

    if (fresh) {
      const existing = this.cachedKeys.get(kid)

      if (existing) {
        return existing
      }

      const refreshed = await this.refresh(signal)

      return refreshed.get(kid)
    }

    const keys = await this.refresh(signal)

    return keys.get(kid)
  }

  clear(): void {
    this.cachedKeys = new Map<string, KeyObject>()
    this.fetchedAt = -Infinity
  }

  private async refresh(signal?: AbortSignal): Promise<ReadonlyMap<string, KeyObject>> {
    if (this.inFlight) {
      return this.inFlight
    }

    const promise = (async () => {
      const timeoutSignal = AbortSignal.timeout(5_000)
      const combined = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal
      const response = await this.request(this.options.jwksUrl, {
        method: 'GET',
        credentials: 'omit',
        redirect: 'error',
        headers: { accept: 'application/json' },
        signal: combined
      })

      if (!response.ok) {
        throw new Error('company_work_jwks_unavailable')
      }

      const parsed = CompanyWorkJwksResponseSchema.safeParse(await response.json())

      if (!parsed.success) {
        throw new Error('company_work_jwks_invalid')
      }

      const next = new Map<string, KeyObject>()

      for (const jwk of parsed.data.keys) {
        const rawX = companyWorkDecodeBase64Url(jwk.x)

        if (!rawX || rawX.length !== 32) {
          continue
        }

        try {
          const key = createPublicKey({
            key: { kty: 'OKP', crv: 'Ed25519', x: jwk.x },
            format: 'jwk'
          })

          if (key.asymmetricKeyType === 'ed25519') {
            next.set(jwk.kid, key)
          }
        } catch {
          // Skip invalid JWK entries fail-closed.
        }
      }

      this.cachedKeys = next
      this.fetchedAt = this.now()

      return next
    })().finally(() => {
      if (this.inFlight === promise) {
        this.inFlight = undefined
      }
    })

    this.inFlight = promise

    return promise
  }
}

export interface CompanyWorkHostContext {
  issuer: string
  company: string
  hostDeviceServiceId: string
  hostEnrollmentEpoch: number
  linkEpoch: number
  environmentId: string
  designationId: string
  designationEpoch: number
  homeId?: string
  agen: number
  state: 'active' | 'suspended' | 'released' | 'abandoned' | 'erased'
  /** Age of last successful sync in seconds, or null if never synced. */
  lastSyncAgeSeconds: number | null
  /** Estimated Platform time in epoch seconds (local + measured sync offset). */
  platformNowSeconds: number
}

export interface CompanyWorkPlatformError extends Error {
  status?: number
  code?: string
}

export function extractPlatformRefusal(error: unknown): { status: number; code: CompanyWorkRefusalCode } {
  if (error && typeof error === 'object') {
    const candidate = error as { status?: unknown; code?: unknown; error?: unknown }
    const rawCode = typeof candidate.code === 'string'
      ? candidate.code
      : typeof candidate.error === 'string'
        ? candidate.error
        : undefined

    if (rawCode && rawCode in COMPANY_WORK_REFUSAL_STATUS) {
      const code = rawCode as CompanyWorkRefusalCode

      return { status: COMPANY_WORK_REFUSAL_STATUS[code], code }
    }

    if (candidate.status === 401) {
      return { status: 401, code: 'bad_host_proof' }
    }

    if (candidate.status === 400) {
      return { status: 400, code: 'bad_signature' }
    }

    if (candidate.status === 402) {
      return { status: 402, code: 'funding_unavailable' }
    }

    if (candidate.status === 403) {
      return { status: 403, code: 'authority_denied' }
    }

    if (candidate.status === 409) {
      return { status: 409, code: 'stale_binding' }
    }

    if (candidate.status === 410) {
      return { status: 410, code: 'ticket_expired' }
    }

    if (candidate.status === 429) {
      return { status: 429, code: 'daily_limit' }
    }
  }

  return { status: 503, code: 'unavailable' }
}

// ---------------------------------------------------------------------------
// Per-Run Grant Manager with Per-Run Mutex (§7.3)
// ---------------------------------------------------------------------------

export type CompanyWorkRunCloseReason = 'completed' | 'stopped' | 'failed' | 'withdrawn' | 'host_shutdown'

// A child exit leaves no caller to retry a temporary transport failure. Reuse
// the same terminal fact and idempotency key, signing a fresh proof per attempt.
async function reportTerminalFact<T>(send: () => Promise<T>): Promise<T> {
  try {
    return await send()
  } catch (error) {
    const status = (error as { status?: number } | null)?.status
    if (!(error instanceof TypeError) && !(status !== undefined && status >= 500)) {throw error}
    return send()
  }
}

export interface ActiveCompanyRunGrant {
  designationId: string
  designationEpoch: number
  thread: string
  run: string
  origin: CompanyWorkRunOrigin
  reservationId: string
  ceilingMicroProtons: number
  grant: string
  grantGeneration: number
  expiresAt: string
}

export interface CompanyRunOpenInput {
  thread: string
  run: string
  origin: CompanyWorkRunOrigin
  ceilingMicroProtons: number
}

export interface CompanyWorkRunGrantManagerOptions {
  getContext(): CompanyWorkHostContext | undefined
  signer(): DeviceSigner | null
  callPlatform(
    op: Extract<CompanyWorkHostProofOp, 'company_work_run_open' | 'company_work_run_close'>,
    body: Record<string, unknown>
  ): Promise<unknown>
  onRunOpened?(grant: ActiveCompanyRunGrant): void
  nowSeconds?: () => number
}

/**
 * Serializes `company_work_run_open` retries per `(designationId, run)` under a per-run mutex,
 * retains ONLY the grant with the highest `grantGeneration` received (§7.3), and deduplicates
 * terminal `company_work_run_close` calls idempotently per `reservationId`.
 */
export class CompanyWorkRunGrantManager {
  private readonly grants = new Map<string, ActiveCompanyRunGrant>()
  private readonly terminalRuns = new Map<string, 'closing' | 'settled' | 'superseded'>()
  private readonly lastInputs = new Map<string, CompanyRunOpenInput>()
  private readonly mutexTail = new Map<string, Promise<unknown>>()
  private readonly closedReservations = new Map<string, CompanyWorkRunCloseResponse>()
  private readonly closeInFlight = new Map<string, Promise<CompanyWorkRunCloseResponse>>()
  private epochGeneration = 0

  constructor(private readonly options: CompanyWorkRunGrantManagerOptions) {}

  private key(designationId: string, run: string): string {
    return `${designationId}:${run}`
  }

  /** Return a snapshot of all currently open runs holding active grants. */
  listOpenRuns(): ActiveCompanyRunGrant[] {
    return [...this.grants.values()]
  }

  /** Lookup an open run by `(designationId, runId)`. */
  findOpenRunByRunId(designationId: string, runId: string): ActiveCompanyRunGrant | undefined {
    return this.grants.get(this.key(designationId, runId))
  }

  /** Lookup an open run by `reservationId`. */
  findOpenRunByReservationId(reservationId: string): ActiveCompanyRunGrant | undefined {
    for (const grant of this.grants.values()) {
      if (grant.reservationId === reservationId) {
        return grant
      }
    }

    return undefined
  }

  /** Synchronously drop every run grant (called on seal, suspension, Work off, or shutdown). */
  dropAllGrants(): void {
    this.epochGeneration += 1
    this.grants.clear()
    this.terminalRuns.clear()
    this.lastInputs.clear()
  }

  /** Wait for already-submitted reservations, including compensating closes after seal. */
  async drainPendingOpens(): Promise<void> {
    await Promise.all(this.mutexTail.values())
  }

  /** Return current grant for `run`, waiting on any in-flight run-open mutex first (§7.3). */
  async waitForGrant(designationId: string, run: string): Promise<ActiveCompanyRunGrant | null> {
    const k = this.key(designationId, run)
    while (this.mutexTail.has(k)) {
      await this.mutexTail.get(k)
    }

    if (this.terminalRuns.has(k)) {
      return null
    }

    return this.grants.get(k) ?? null
  }

  peekGrant(designationId: string, run: string): ActiveCompanyRunGrant | undefined {
    return this.grants.get(this.key(designationId, run))
  }

  isTerminal(designationId: string, run: string): boolean {
    return this.terminalRuns.has(this.key(designationId, run))
  }

  /**
   * Open or re-open a run under an exclusive per-run mutex.
   * Each call signs a fresh `HostOp` proof with a fresh nonce.
   * Keeps ONLY the highest `grantGeneration`; terminal answers clear any held grant.
   */
  openRun(input: CompanyRunOpenInput): Promise<CompanyWorkRunOpenResponse> {
    const ctx = this.options.getContext()

    if (!ctx || ctx.state !== 'active') {
      return Promise.reject(Object.assign(new Error('host_suspended'), { status: 403, code: 'host_suspended' }))
    }

    const k = this.key(ctx.designationId, input.run)
    const prev = this.mutexTail.get(k) ?? Promise.resolve()
    const generation = this.epochGeneration
    const runPromise = prev.then(() => {
      const current = this.options.getContext()

      if (generation !== this.epochGeneration || current?.designationId !== ctx.designationId ||
          current.designationEpoch !== ctx.designationEpoch || this.terminalRuns.has(k)) {
        throw Object.assign(new Error('host_suspended'), { status: 403, code: 'host_suspended' })
      }

      return this.executeOpenRun(input)
    })

    // Only the caller receives the rejection. The queue tail must always settle successfully.
    const tracked = runPromise.catch(() => undefined).finally(() => {
      if (this.mutexTail.get(k) === tracked) {
        this.mutexTail.delete(k)
      }
    })

    this.mutexTail.set(k, tracked)

    return runPromise
  }

  /**
   * Re-issue grant once after gateway `401 grant_superseded` using the run's immutable input
   * under the same per-run mutex (§7.3).
   */
  async reissueAfterSuperseded(
    designationId: string,
    run: string,
    supersededGeneration: number
  ): Promise<ActiveCompanyRunGrant | null> {
    const k = this.key(designationId, run)
    // Join an already queued refresh instead of invalidating its replacement grant.
    if (this.mutexTail.has(k)) {
      const pending = await this.waitForGrant(designationId, run)

      return pending && pending.grantGeneration > supersededGeneration ? pending : null
    }

    const existing = this.grants.get(k)

    if (!existing || this.terminalRuns.has(k)) {
      return null
    }

    if (existing.grantGeneration > supersededGeneration) {
      return existing
    }

    const savedInput = this.lastInputs.get(k)

    if (!savedInput) {
      return null
    }

    const response = await this.openRun(savedInput)

    if (response.state !== 'open') {
      return null
    }

    return this.grants.get(k) ?? null
  }

  async closeRun(
    reservationId: string,
    reason: CompanyWorkRunCloseReason,
    contextOverride?: CompanyWorkHostContext
  ): Promise<CompanyWorkRunCloseResponse> {
    const alreadyClosed = this.closedReservations.get(reservationId)

    if (alreadyClosed) {
      return alreadyClosed
    }

    const existing = this.closeInFlight.get(reservationId)

    if (existing) {
      return existing
    }

    const ctx = contextOverride ?? this.options.getContext()
    const signer = this.options.signer()

    if (!ctx || !signer) {
      throw Object.assign(new Error('host_unavailable'), { status: 503, code: 'host_unavailable' })
    }

    const execute = reportTerminalFact(async (): Promise<CompanyWorkRunCloseResponse> => {
      const bodyWithoutProof = { reservationId, reason }
      const hostProof = await buildAndSignHostProof({
        op: 'company_work_run_close',
        deviceServiceId: ctx.hostDeviceServiceId,
        enrollmentEpoch: ctx.hostEnrollmentEpoch,
        designation: { id: ctx.designationId, epoch: ctx.designationEpoch },
        linkEpoch: ctx.linkEpoch,
        bodyWithoutHostProof: bodyWithoutProof,
        signer,
        iat: this.options.nowSeconds?.()
      })

      const raw = await this.options.callPlatform('company_work_run_close', {
        ...bodyWithoutProof,
        hostProof
      })
      const parsed = CompanyWorkRunCloseResponseSchema.safeParse(raw)

      if (!parsed.success || parsed.data.reservationId !== reservationId) {
        throw Object.assign(new Error('unavailable'), { status: 503, code: 'unavailable' })
      }

      this.closedReservations.set(reservationId, parsed.data)

      // Clear any cached grant belonging to this reservation.
      for (const [k, entry] of this.grants.entries()) {
        if (entry.reservationId === reservationId) {
          this.grants.delete(k)
          this.terminalRuns.set(k, parsed.data.state)
        }
      }

      return parsed.data
    }).finally(() => {
      if (this.closeInFlight.get(reservationId) === execute) {
        this.closeInFlight.delete(reservationId)
      }
    })

    this.closeInFlight.set(reservationId, execute)

    return execute
  }

  async closeRunByRunId(
    designationId: string,
    runId: string,
    reason: CompanyWorkRunCloseReason,
    contextOverride?: CompanyWorkHostContext
  ): Promise<CompanyWorkRunCloseResponse | null> {
    const active = this.findOpenRunByRunId(designationId, runId)

    if (!active) {
      return null
    }

    return this.closeRun(active.reservationId, reason, contextOverride)
  }

  private async executeOpenRun(input: CompanyRunOpenInput): Promise<CompanyWorkRunOpenResponse> {
    const startEpochGen = this.epochGeneration
    const ctx = this.options.getContext()
    const signer = this.options.signer()

    if (!ctx || ctx.state !== 'active') {
      throw Object.assign(new Error('host_suspended'), { status: 403, code: 'host_suspended' })
    }

    if (!signer) {
      throw Object.assign(new Error('bad_host_proof'), { status: 401, code: 'bad_host_proof' })
    }

    const k = this.key(ctx.designationId, input.run)

    const bodyWithoutProof = {
      thread: input.thread,
      run: input.run,
      origin: input.origin,
      ceilingMicroProtons: input.ceilingMicroProtons
    }

    const hostProof = await buildAndSignHostProof({
      op: 'company_work_run_open',
      deviceServiceId: ctx.hostDeviceServiceId,
      enrollmentEpoch: ctx.hostEnrollmentEpoch,
      designation: { id: ctx.designationId, epoch: ctx.designationEpoch },
      linkEpoch: ctx.linkEpoch,
      bodyWithoutHostProof: bodyWithoutProof,
      signer,
      iat: this.options.nowSeconds?.()
    })

    if (this.epochGeneration !== startEpochGen || this.terminalRuns.has(k)) {
      throw new Error('host_suspended')
    }

    const raw = await this.options.callPlatform('company_work_run_open', {
      ...bodyWithoutProof,
      hostProof
    })

    const parsed = CompanyWorkRunOpenResponseSchema.safeParse(raw)

    if (!parsed.success) {
      throw Object.assign(new Error('unavailable'), { status: 503, code: 'unavailable' })
    }

    if (this.epochGeneration !== startEpochGen || this.terminalRuns.has(k)) {
      // Platform may have created a wallet hold while the child was being retired.
      // Never publish the late grant, but discharge the hold using the original binding.
      if (parsed.data.state === 'open') {
        await this.closeRun(parsed.data.reservationId, 'host_shutdown', ctx)
      }
      throw new Error('host_suspended')
    }

    if (parsed.data.state !== 'open') {
      this.grants.delete(k)
      this.terminalRuns.set(k, parsed.data.state)

      return parsed.data
    }

    const existing = this.grants.get(k)

    if (!existing || parsed.data.grantGeneration >= existing.grantGeneration) {
      const opened: ActiveCompanyRunGrant = {
        designationId: ctx.designationId,
        designationEpoch: ctx.designationEpoch,
        thread: input.thread,
        run: input.run,
        origin: input.origin,
        reservationId: parsed.data.reservationId,
        ceilingMicroProtons: parsed.data.ceilingMicroProtons,
        grant: parsed.data.grant,
        grantGeneration: parsed.data.grantGeneration,
        expiresAt: parsed.data.expiresAt
      }
      this.lastInputs.set(k, input)
      this.grants.set(k, opened)
      this.options.onRunOpened?.(opened)
    }

    return parsed.data
  }
}

// ---------------------------------------------------------------------------
// Idempotent Ticket Settlement Manager (§6.3 step 7)
// ---------------------------------------------------------------------------

export interface TrackedRedeemedTicket {
  ticketId: string
  kind: CompanyWorkEnabledActionKind
  redeemedAtMs: number
}

export interface CompanyWorkTicketSettlementManagerOptions {
  getContext(): CompanyWorkHostContext | undefined
  signer(): DeviceSigner | null
  callPlatform(
    op: Extract<CompanyWorkHostProofOp, 'company_work_ticket_settle'>,
    body: Record<string, unknown>
  ): Promise<unknown>
  nowMs?: () => number
}

/**
 * Tracks redeemed tickets and performs idempotent, HostOp-signed `company_work_ticket_settle`
 * calls so Work lifecycle outcomes (normal completion, denial, stop, failure, or child crash)
 * are reported to Platform without double-settlement races (§6.3 step 7).
 */
export class CompanyWorkTicketSettlementManager {
  private readonly redeemed = new Map<string, TrackedRedeemedTicket>()
  private readonly settled = new Map<string, CompanyWorkTicketSettleResponse>()
  private readonly inFlight = new Map<string, Promise<CompanyWorkTicketSettleResponse>>()

  constructor(private readonly options: CompanyWorkTicketSettlementManagerOptions) {}

  recordRedeemedTicket(ticketId: string, kind: CompanyWorkEnabledActionKind): void {
    if (!isCompanyWorkUuid(ticketId) || this.settled.has(ticketId)) {
      return
    }

    if (!this.redeemed.has(ticketId)) {
      this.redeemed.set(ticketId, {
        ticketId,
        kind,
        redeemedAtMs: this.options.nowMs?.() ?? Date.now()
      })
    }
  }

  listUnsettledTickets(): TrackedRedeemedTicket[] {
    return [...this.redeemed.values()].filter(entry => !this.settled.has(entry.ticketId))
  }

  isSettled(ticketId: string): boolean {
    return this.settled.has(ticketId)
  }

  settledResult(ticketId: string): CompanyWorkTicketSettleResponse | undefined {
    return this.settled.get(ticketId)
  }

  clearTracking(): void {
    this.redeemed.clear()
  }

  async settleTicket(
    ticketId: string,
    hostReportedOutcome: CompanyWorkHostReportedOutcome,
    options: { hostReportedAt?: string; contextOverride?: CompanyWorkHostContext } = {}
  ): Promise<CompanyWorkTicketSettleResponse> {
    if (!isCompanyWorkUuid(ticketId)) {
      throw Object.assign(new Error('bad_signature'), { status: 400, code: 'bad_signature' })
    }

    const already = this.settled.get(ticketId)

    if (already) {
      return already
    }

    const pending = this.inFlight.get(ticketId)

    if (pending) {
      return pending
    }

    const ctx = options.contextOverride ?? this.options.getContext()
    const signer = this.options.signer()

    if (!ctx || !signer) {
      throw Object.assign(new Error('host_unavailable'), { status: 503, code: 'host_unavailable' })
    }

    const nowMs = this.options.nowMs?.() ?? Date.now()
    const hostReportedAt = options.hostReportedAt ?? new Date(nowMs).toISOString().replace(/\.\d{3}Z$/u, 'Z')

    const run = reportTerminalFact(async (): Promise<CompanyWorkTicketSettleResponse> => {
      const bodyWithoutProof = {
        ticketId,
        hostReportedOutcome,
        hostReportedAt
      }
      const hostProof = await buildAndSignHostProof({
        op: 'company_work_ticket_settle',
        deviceServiceId: ctx.hostDeviceServiceId,
        enrollmentEpoch: ctx.hostEnrollmentEpoch,
        designation: { id: ctx.designationId, epoch: ctx.designationEpoch },
        linkEpoch: ctx.linkEpoch,
        bodyWithoutHostProof: bodyWithoutProof,
        signer,
        iat: Math.floor(nowMs / 1000)
      })

      const raw = await this.options.callPlatform('company_work_ticket_settle', {
        ...bodyWithoutProof,
        hostProof
      })
      const parsed = CompanyWorkTicketSettleResponseSchema.safeParse(raw)

      if (!parsed.success || parsed.data.ticketId !== ticketId) {
        throw Object.assign(new Error('unavailable'), { status: 503, code: 'unavailable' })
      }

      this.settled.set(ticketId, parsed.data)
      this.redeemed.delete(ticketId)

      return parsed.data
    }).finally(() => {
      if (this.inFlight.get(ticketId) === run) {
        this.inFlight.delete(ticketId)
      }
    })

    this.inFlight.set(ticketId, run)

    return run
  }
}

// ---------------------------------------------------------------------------
// Company Connector Handlers & Loopback HTTP Server
// ---------------------------------------------------------------------------

export type CompanyAdmissionResult =
  | {
      ok: true
      answer: {
        admitted: true
        company: string
        designation: { id: string; epoch: number; agen: number }
        env: string
        sub: string
        authority: CompanyWorkReadAssertionClaims['authority']
        client: CompanyWorkReadAssertionClaims['client']
        exp: number
        scope: number
      }
    }
  | {
      ok: false
      status: number
      error: string
    }

export interface CompanyRedeemRequestInput {
  kind: unknown
  ticket: unknown
  action: unknown
  sig: unknown
  text?: unknown
  recover?: unknown
}

export type CompanyRedeemResult =
  | {
      ok: true
      answer: CompanyWorkTicketRedeemResponse & {
        actionDigest: string
        clientId: string
      }
    }
  | {
      ok: false
      status: number
      error: string
    }

export type CompanyRunOpenEndpointResult =
  | { ok: true; answer: { allowed: true; reservationId: string; grantGeneration: number } }
  | { ok: false; status: number; error: string }

export type CompanyTicketSettleEndpointResult =
  | { ok: true; answer: CompanyWorkTicketSettleResponse }
  | { ok: false; status: number; error: string }

export type CompanyRunCloseEndpointResult =
  | { ok: true; answer: CompanyWorkRunCloseResponse }
  | { ok: false; status: number; error: string }

export interface CompanyWorkConnectorHandlers {
  isEnabled(): boolean
  admit(input: { assertion: string; signal?: AbortSignal }): Promise<CompanyAdmissionResult>
  waitScope(
    after: number,
    waitMs: number,
    signal?: AbortSignal
  ): Promise<{ scope: number; changed: boolean }>
  redeem(input: CompanyRedeemRequestInput, signal?: AbortSignal): Promise<CompanyRedeemResult>
  settleTicket?(input: unknown): Promise<CompanyTicketSettleEndpointResult>
  openRun(input: unknown): Promise<CompanyRunOpenEndpointResult>
  closeRun?(input: unknown): Promise<CompanyRunCloseEndpointResult>
  close?(): void
}

export interface CreateCompanyWorkConnectorHandlersOptions {
  isEnabled?(): boolean
  /** W1a supplies the binding and origin. Only the host knows the company task limit. */
  runCeilingMicroProtons?(): number | undefined
  getContext(): CompanyWorkHostContext | undefined
  jwks: CompanyWorkJwksCache
  scopeHub: CompanyWorkScopeHub
  signer(): DeviceSigner | null
  runGrants: CompanyWorkRunGrantManager
  ticketSettlements?: CompanyWorkTicketSettlementManager
  /** Trigger one on-demand sync when assertion has higher `designation.epoch` or `agen` (§6.1). */
  syncNow?(): Promise<void>
  callPlatform(
    op: Extract<CompanyWorkHostProofOp, 'company_work_ticket_redeem'>,
    body: Record<string, unknown>
  ): Promise<unknown>
  nowSeconds?: () => number
}

function mapReadConformanceFailure(
  reason: Exclude<ReturnType<typeof checkCompanyWorkReadAssertionConformance>, { ok: true }>['reason']
): { status: number; error: string } {
  switch (reason) {
    case 'sync_stale':
      return { status: 503, error: 'authority_unavailable' }
    case 'authority_changed':
    case 'sync_required':
      return { status: 403, error: 'authority_changed' }
    case 'expired':
    case 'not_yet_valid':
      return { status: 401, error: 'expired' }
    case 'wrong_issuer':
    case 'wrong_company':
    case 'wrong_host':
    case 'wrong_host_epoch':
    case 'wrong_host_link':
    case 'wrong_environment':
    case 'wrong_designation':
      return { status: 403, error: 'stale_binding' }
    case 'invalid_header':
    case 'invalid_claims':
    default:
      return { status: 400, error: 'bad_signature' }
  }
}

export function createCompanyWorkConnectorHandlers(
  options: CreateCompanyWorkConnectorHandlersOptions
): CompanyWorkConnectorHandlers {
  const isEnabled = options.isEnabled ?? (() => isCompanyWorkEnabled())

  const verifyTicketJwt = async (
    token: string,
    signal?: AbortSignal
  ): Promise<{ ok: true; claims: CompanyWorkTicketClaims } | { ok: false; status: number; error: string }> => {
    const parsed = parseCompanyWorkJwt(token)

    if (!parsed) {
      return { ok: false, status: 400, error: 'bad_signature' }
    }

    let key: KeyObject | undefined

    try {
      key = await options.jwks.getKey(parsed.header.kid, signal)
    } catch {
      return { ok: false, status: 503, error: 'authority_unavailable' }
    }

    if (!key || !verifyCompanyWorkJwtSignature(parsed, key)) {
      return { ok: false, status: 400, error: 'bad_signature' }
    }

    const claimsParsed = CompanyWorkTicketClaimsSchema.safeParse(parsed.payload)

    if (!claimsParsed.success) {
      return { ok: false, status: 400, error: 'bad_signature' }
    }

    return { ok: true, claims: claimsParsed.data }
  }

  return {
    isEnabled,

    async admit({ assertion, signal }) {
      if (!isEnabled()) {
        return { ok: false, status: 403, error: 'capability_off' }
      }

      let ctx = options.getContext()

      if (!ctx) {
        return { ok: false, status: 503, error: 'authority_unavailable' }
      }

      if (ctx.state !== 'active') {
        return { ok: false, status: 403, error: ctx.state === 'released' ? 'host_released' : 'host_suspended' }
      }

      const parsed = parseCompanyWorkJwt(assertion)

      if (!parsed) {
        return { ok: false, status: 400, error: 'bad_signature' }
      }

      let key: KeyObject | undefined

      try {
        key = await options.jwks.getKey(parsed.header.kid, signal)
      } catch {
        return { ok: false, status: 503, error: 'authority_unavailable' }
      }

      if (!key || !verifyCompanyWorkJwtSignature(parsed, key)) {
        return { ok: false, status: 400, error: 'bad_signature' }
      }

      const evaluate = (currentCtx: CompanyWorkHostContext) =>
        checkCompanyWorkReadAssertionConformance(parsed.header, parsed.payload, {
          expectedIssuer: currentCtx.issuer,
          expectedCompany: currentCtx.company,
          expectedHostId: currentCtx.hostDeviceServiceId,
          expectedHostEpoch: currentCtx.hostEnrollmentEpoch,
          expectedHostLink: currentCtx.linkEpoch,
          expectedEnv: currentCtx.environmentId,
          syncedDesignationId: currentCtx.designationId,
          syncedDesignationEpoch: currentCtx.designationEpoch,
          syncedAgen: currentCtx.agen,
          platformNowSeconds: currentCtx.platformNowSeconds,
          lastSyncAgeSeconds: currentCtx.lastSyncAgeSeconds
        })

      ctx = options.getContext()
      if (!ctx || ctx.state !== 'active') {
        return { ok: false, status: 503, error: 'authority_unavailable' }
      }
      let check = evaluate(ctx)

      // §6.1: Higher designation.epoch or agen makes the host sync ONCE and compare again.
      if ('reason' in check && check.reason === 'sync_required' && options.syncNow) {
        try {
          await options.syncNow()
        } catch {
          return { ok: false, status: 503, error: 'authority_unavailable' }
        }

        ctx = options.getContext()

        if (!ctx) {
          return { ok: false, status: 503, error: 'authority_unavailable' }
        }

        if (ctx.state !== 'active') {
          return { ok: false, status: 403, error: ctx.state === 'released' ? 'host_released' : 'host_suspended' }
        }

        check = evaluate(ctx)
      }

      if ('reason' in check) {
        const mapped = mapReadConformanceFailure(check.reason)

        return { ok: false, status: mapped.status, error: mapped.error }
      }

      const readClaims = check.claims

      return {
        ok: true,
        answer: {
          admitted: true,
          company: readClaims.company,
          designation: readClaims.designation,
          env: readClaims.env,
          sub: readClaims.sub,
          authority: readClaims.authority,
          client: readClaims.client,
          exp: readClaims.exp,
          scope: options.scopeHub.generation()
        }
      }
    },

    waitScope(after, waitMs, signal) {
      return options.scopeHub.waitAfter(after, waitMs, signal)
    },

    async redeem(input, signal) {
      // Gate G-ACP HOLD: strictly refuse AllowOnce and Answer with 403 kind_not_enabled.
      if (input.kind === 'AllowOnce' || input.kind === 'Answer') {
        return {
          ok: false,
          status: COMPANY_WORK_G_ACP_DECISION.refusalStatus,
          error: COMPANY_WORK_G_ACP_DECISION.refusalCode
        }
      }

      if (!isEnabled()) {
        return { ok: false, status: 403, error: 'capability_off' }
      }

      if (input.kind !== 'Reply' && input.kind !== 'Deny' && input.kind !== 'Stop') {
        return { ok: false, status: 400, error: 'bad_signature' }
      }

      const kind: CompanyWorkEnabledActionKind = input.kind

      if (typeof input.ticket !== 'string' || typeof input.sig !== 'string') {
        return { ok: false, status: 400, error: 'bad_signature' }
      }

      const recover = input.recover === true
      let ctx = options.getContext()

      if (!ctx) {
        return { ok: false, status: 503, error: 'authority_unavailable' }
      }

      if (ctx.state !== 'active') {
        return { ok: false, status: 403, error: ctx.state === 'released' ? 'host_released' : 'host_suspended' }
      }

      if (
        ctx.lastSyncAgeSeconds === null ||
        ctx.lastSyncAgeSeconds < 0 ||
        ctx.lastSyncAgeSeconds > COMPANY_WORK_LIMITS.hostSyncFreshnessMaxSeconds
      ) {
        return { ok: false, status: 503, error: 'authority_unavailable' }
      }

      const verifiedJwt = await verifyTicketJwt(input.ticket, signal)

      if ('error' in verifiedJwt) {
        return { ok: false, status: verifiedJwt.status, error: verifiedJwt.error }
      }

      const claims = verifiedJwt.claims
      ctx = options.getContext()
      if (!ctx || ctx.state !== 'active' || ctx.lastSyncAgeSeconds === null ||
          ctx.lastSyncAgeSeconds > COMPANY_WORK_LIMITS.hostSyncFreshnessMaxSeconds) {
        return { ok: false, status: 503, error: 'authority_unavailable' }
      }

      if (claims.purpose !== kind) {
        return { ok: false, status: 400, error: 'bad_signature' }
      }

      // Zero tolerance past exp on Platform time (§6.1 / §6.3).
      if (ctx.platformNowSeconds >= claims.exp) {
        return { ok: false, status: 410, error: 'ticket_expired' }
      }

      if (
        claims.iss !== ctx.issuer ||
        claims.company !== ctx.company ||
        claims.host.id !== ctx.hostDeviceServiceId ||
        claims.host.epoch !== ctx.hostEnrollmentEpoch ||
        claims.host.link !== ctx.linkEpoch ||
        claims.env !== ctx.environmentId ||
        claims.designation.id !== ctx.designationId ||
        claims.designation.epoch !== ctx.designationEpoch ||
        claims.designation.agen !== ctx.agen
      ) {
        return { ok: false, status: 409, error: 'stale_binding' }
      }

      let actionBytes: { bytes: Uint8Array; utf8: string; sha256: string; enabled: boolean }
      let parsedAction: CompanyWorkReplyAction | CompanyWorkDenyAction | CompanyWorkStopAction

      try {
        if (kind === 'Reply') {
          actionBytes = companyWorkActionBytes('Reply', input.action as CompanyWorkReplyAction)
          parsedAction = input.action as CompanyWorkReplyAction
        } else if (kind === 'Deny') {
          actionBytes = companyWorkActionBytes('Deny', input.action as CompanyWorkDenyAction)
          parsedAction = input.action as CompanyWorkDenyAction
        } else {
          actionBytes = companyWorkActionBytes('Stop', input.action as CompanyWorkStopAction)
          parsedAction = input.action as CompanyWorkStopAction
        }
      } catch {
        return { ok: false, status: 400, error: 'bad_signature' }
      }

      if (!actionBytes.enabled) {
        return { ok: false, status: 403, error: 'kind_not_enabled' }
      }

      // For Reply, recompute textSha256 from delivered text bytes (§6.3 step 4).
      if (kind === 'Reply') {
        if (typeof input.text !== 'string' || input.text.length === 0) {
          return { ok: false, status: 400, error: 'bad_signature' }
        }

        const textBytes = Buffer.from(input.text, 'utf8')

        if (textBytes.length > COMPANY_WORK_LIMITS.replyTextMaxUtf8Bytes) {
          return { ok: false, status: 413, error: 'body_too_large' }
        }

        if (sha256NodeHex(textBytes) !== (parsedAction as CompanyWorkReplyAction).textSha256) {
          return { ok: false, status: 400, error: 'bad_signature' }
        }
      }

      // Verify action digest & embedded binding against ticket claims.
      if (
        claims.act.digest !== actionBytes.sha256 ||
        claims.act.actionId !== parsedAction.actionId ||
        claims.company !== parsedAction.company ||
        claims.env !== parsedAction.env ||
        claims.cgen !== parsedAction.cgen ||
        claims.inc !== parsedAction.inc ||
        claims.client.id !== parsedAction.client.id ||
        claims.client.epoch !== parsedAction.client.epoch ||
        claims.client.jkt !== parsedAction.client.jkt ||
        claims.host.id !== parsedAction.host.id ||
        claims.host.epoch !== parsedAction.host.epoch ||
        claims.host.link !== parsedAction.host.link ||
        claims.designation.id !== parsedAction.designation.id ||
        claims.designation.epoch !== parsedAction.designation.epoch ||
        claims.designation.agen !== parsedAction.designation.agen
      ) {
        return { ok: false, status: 400, error: 'bad_signature' }
      }

      // Verify embedded client key and signature over canonical action bytes.
      if (
        !companyWorkTicketKeyMatches(claims.cnf) ||
        !verifyCompanyWorkJwkSignature(claims.cnf.jwk, actionBytes.bytes, input.sig)
      ) {
        return { ok: false, status: 400, error: 'bad_signature' }
      }

      // Sign fresh HostOp proof through DeviceSigner (zero bypass) and redeem ONLINE on Platform.
      const signer = options.signer()

      if (!signer) {
        return { ok: false, status: 401, error: 'bad_host_proof' }
      }

      const bodyWithoutProof = {
        ticketId: claims.act.ticket,
        actionDigest: actionBytes.sha256,
        recover
      }

      let hostProof

      try {
        hostProof = await buildAndSignHostProof({
          op: 'company_work_ticket_redeem',
          deviceServiceId: ctx.hostDeviceServiceId,
          enrollmentEpoch: ctx.hostEnrollmentEpoch,
          designation: { id: ctx.designationId, epoch: ctx.designationEpoch },
          linkEpoch: ctx.linkEpoch,
          bodyWithoutHostProof: bodyWithoutProof,
          signer,
          iat: options.nowSeconds?.()
        })
      } catch {
        return { ok: false, status: 401, error: 'bad_host_proof' }
      }

      try {
        const raw = await options.callPlatform('company_work_ticket_redeem', {
          ...bodyWithoutProof,
          hostProof
        })
        const parsedReply = CompanyWorkTicketRedeemResponseSchema.safeParse(raw)

        if (!parsedReply.success || parsedReply.data.ticketId !== claims.act.ticket) {
          return { ok: false, status: 503, error: 'authority_unavailable' }
        }

        if (parsedReply.data.outcome !== 'abandoned') {
          options.ticketSettlements?.recordRedeemedTicket(parsedReply.data.ticketId, kind)
          const current = options.getContext()
          if (!isEnabled() || current?.state !== 'active' || current.designationId !== ctx.designationId ||
              current.designationEpoch !== ctx.designationEpoch || current.linkEpoch !== ctx.linkEpoch) {
            await options.ticketSettlements?.settleTicket(parsedReply.data.ticketId, 'not_executed', {
              contextOverride: ctx
            })
            return { ok: false, status: 403, error: 'host_suspended' }
          }
        }

        return {
          ok: true,
          answer: {
            ...parsedReply.data,
            actionDigest: actionBytes.sha256,
            clientId: claims.client.id
          }
        }
      } catch (error) {
        const refusal = extractPlatformRefusal(error)

        if (refusal.code === 'unavailable') {
          return { ok: false, status: 503, error: 'authority_unavailable' }
        }

        return { ok: false, status: refusal.status, error: refusal.code }
      }
    },

    async settleTicket(rawInput) {
      if (!isEnabled()) {
        return { ok: false, status: 403, error: 'capability_off' }
      }

      if (!options.ticketSettlements) {
        return { ok: false, status: 503, error: 'unavailable' }
      }

      if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
        return { ok: false, status: 400, error: 'bad_signature' }
      }

      const body = rawInput as Record<string, unknown>
      const ticketId = typeof body.ticketId === 'string' ? body.ticketId : typeof body.ticket === 'string' ? body.ticket : undefined
      const rawOutcome = body.hostReportedOutcome ?? body.outcome
      const parsedOutcome = CompanyWorkHostReportedOutcomeSchema.safeParse(rawOutcome)
      const reportedAt = typeof body.hostReportedAt === 'string' ? body.hostReportedAt : undefined

      if (!ticketId || !isCompanyWorkUuid(ticketId) || !parsedOutcome.success) {
        return { ok: false, status: 400, error: 'bad_signature' }
      }

      try {
        const answer = await options.ticketSettlements.settleTicket(ticketId, parsedOutcome.data, {
          ...(reportedAt ? { hostReportedAt: reportedAt } : {})
        })

        return { ok: true, answer }
      } catch (error) {
        const refusal = extractPlatformRefusal(error)

        return { ok: false, status: refusal.status, error: refusal.code }
      }
    },

    async openRun(rawInput) {
      if (!isEnabled()) {
        return { ok: false, status: 403, error: 'capability_off' }
      }

      if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
        return { ok: false, status: 400, error: 'bad_signature' }
      }

      const gate = rawInput as Record<string, unknown>
      const ctx = options.getContext()

      if (!ctx?.homeId || gate.homeId !== ctx.homeId || gate.designation !== ctx.designationId ||
          gate.designationEpoch !== ctx.designationEpoch) {
        return { ok: false, status: 409, error: 'stale_binding' }
      }

      const origin = gate.origin as { kind?: unknown; ticket?: unknown } | null
      const body = {
        thread: gate.threadId,
        run: gate.runId,
        origin: origin?.kind === 'ticket' ? { kind: 'ticket', ticketId: origin.ticket } : origin,
        ceilingMicroProtons: options.runCeilingMicroProtons?.()
      }
      if (body.ceilingMicroProtons === undefined) {
        return { ok: false, status: 402, error: 'company_payer_unavailable' }
      }
      const originParsed = CompanyWorkRunOriginSchema.safeParse(body.origin)

      if (
        typeof body.thread !== 'string' ||
        body.thread.length === 0 ||
        body.thread.length > 256 ||
        typeof body.run !== 'string' ||
        body.run.length === 0 ||
        body.run.length > 256 ||
        !originParsed.success ||
        typeof body.ceilingMicroProtons !== 'number' ||
        !Number.isSafeInteger(body.ceilingMicroProtons) ||
        body.ceilingMicroProtons < 1
      ) {
        return { ok: false, status: 400, error: 'bad_signature' }
      }

      try {
        const answer = await options.runGrants.openRun({
          thread: body.thread,
          run: body.run,
          origin: originParsed.data,
          ceilingMicroProtons: body.ceilingMicroProtons
        })

        if (answer.state !== 'open') {
          return { ok: false, status: 402, error: 'company_payer_unavailable' }
        }

        return { ok: true, answer: {
          allowed: true, reservationId: answer.reservationId, grantGeneration: answer.grantGeneration
        } }
      } catch (error) {
        const refusal = extractPlatformRefusal(error)

        return { ok: false, status: refusal.status, error: refusal.code }
      }
    },

    async closeRun(rawInput) {
      if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
        return { ok: false, status: 400, error: 'bad_signature' }
      }

      const body = rawInput as Record<string, unknown>
      const ctx = options.getContext()
      const rawReason = body.reason
      const reason = mapWorkRunCloseReason(rawReason)

      if (!reason) {
        return { ok: false, status: 400, error: 'bad_signature' }
      }

      let reservationId = typeof body.reservationId === 'string' && isCompanyWorkUuid(body.reservationId)
        ? body.reservationId
        : undefined
      const runId = typeof body.runId === 'string' ? body.runId : typeof body.run === 'string' ? body.run : undefined

      let matchedRun: ActiveCompanyRunGrant | undefined

      if (reservationId) {
        matchedRun = options.runGrants.findOpenRunByReservationId(reservationId)
      } else if (runId && ctx) {
        matchedRun = options.runGrants.findOpenRunByRunId(ctx.designationId, runId)
        reservationId = matchedRun?.reservationId
      }

      if (!reservationId) {
        return { ok: false, status: 404, error: 'unavailable' }
      }

      try {
        const answer = await options.runGrants.closeRun(reservationId, reason)

        if (
          matchedRun?.origin.kind === 'ticket' &&
          options.ticketSettlements &&
          !options.ticketSettlements.isSettled(matchedRun.origin.ticketId)
        ) {
          const outcome: CompanyWorkHostReportedOutcome =
            reason === 'completed'
              ? 'started'
              : reason === 'stopped' || reason === 'withdrawn' || reason === 'host_shutdown'
                ? 'stopped'
                : 'failed'
          await options.ticketSettlements.settleTicket(matchedRun.origin.ticketId, outcome).catch(() => undefined)
        }

        return { ok: true, answer }
      } catch (error) {
        const refusal = extractPlatformRefusal(error)

        return { ok: false, status: refusal.status, error: refusal.code }
      }
    },

    close() {
      options.scopeHub.close()
      options.runGrants.dropAllGrants()
      options.jwks.clear()
    }
  }
}

function singleHeader(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

const MAX_COMPANY_CONNECTOR_BODY_BYTES = 64 * 1024

/**
 * Dedicated localhost-bound HTTP connector server for the Company Work sidecar.
 * Exposes ONLY `/company-admission`, `/company-scope`, `/company-redeem`, `/company-run-open`.
 */
export class CompanyConnectorHttp {
  private server?: Server

  constructor(
    private readonly secret: string,
    private readonly handlers: CompanyWorkConnectorHandlers
  ) {}

  async start(): Promise<string> {
    const expectedAuth = Buffer.from(`Bearer ${this.secret}`)

    const server = createServer(async (req, res) => {
      res.setHeader('cache-control', 'no-store')

      const reply = (status: number, value: unknown) => {
        if (!res.writableEnded) {
          res.writeHead(status, { 'content-type': 'application/json' })
          res.end(JSON.stringify(value))
        }
      }

      const auth = Buffer.from(req.headers.authorization ?? '')

      if (auth.length !== expectedAuth.length || !timingSafeEqual(auth, expectedAuth)) {
        reply(401, { error: 'unauthorized' })

        return
      }

      if (req.headers.origin) {
        reply(404, { error: 'unavailable' })

        return
      }

      const target = req.url ?? ''

      const readJsonBody = async (): Promise<{ ok: true; value: unknown } | { ok: false; status: number; error: string }> => {
        const chunks: Buffer[] = []
        let total = 0

        for await (const chunk of req) {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string)
          total += buf.length

          if (total > MAX_COMPANY_CONNECTOR_BODY_BYTES) {
            return { ok: false, status: 413, error: 'body_too_large' }
          }

          chunks.push(buf)
        }

        try {
          return { ok: true, value: JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown }
        } catch {
          return { ok: false, status: 400, error: 'bad_signature' }
        }
      }

      if (target === '/company-admission' && req.method === 'POST') {
        let assertion = singleHeader(req.headers['x-atum-company-work-assertion']) ?? ''

        if (!assertion && req.method === 'POST') {
          const parsedBody = await readJsonBody()

          if ('error' in parsedBody) {
            reply(parsedBody.status, { error: parsedBody.error })

            return
          }

          if (
            parsedBody.value &&
            typeof parsedBody.value === 'object' &&
            typeof (parsedBody.value as { assertion?: unknown }).assertion === 'string'
          ) {
            assertion = (parsedBody.value as { assertion: string }).assertion
          }
        }

        if (!assertion) {
          reply(400, { error: 'bad_signature' })

          return
        }

        const abort = new AbortController()
        const onClose = () => abort.abort()
        req.once('close', onClose)

        try {
          const result = await this.handlers.admit({ assertion, signal: abort.signal })

          if ('answer' in result) {
            reply(200, result.answer)
          } else {
            reply(result.status, { error: result.error })
          }
        } catch {
          reply(503, { error: 'authority_unavailable' })
        } finally {
          req.removeListener('close', onClose)
        }

        return
      }

      if (target.startsWith('/company-scope?') && req.method === 'GET') {
        if (!this.handlers.isEnabled()) {
          reply(403, { error: 'capability_off' })

          return
        }

        const params = new URLSearchParams(target.slice(target.indexOf('?') + 1))
        const afterParam = params.get('after')
        const waitParam = params.get('wait')

        if (params.size !== (waitParam === null ? 1 : 2) || afterParam === null || !/^[0-9]{1,16}$/u.test(afterParam)) {
          reply(400, { error: 'invalid_request' })

          return
        }

        const after = Number(afterParam)

        if (!Number.isSafeInteger(after) || after < 0) {
          reply(400, { error: 'invalid_request' })

          return
        }

        let waitMs: number = COMPANY_WORK_LIMITS.scopePollMaxWaitMs

        if (waitParam !== null) {
          if (!/^[0-9]{1,3}$/u.test(waitParam)) {
            reply(400, { error: 'invalid_request' })

            return
          }

          const waitSeconds = Number(waitParam)

          if (!Number.isSafeInteger(waitSeconds) || waitSeconds < 0 || waitSeconds > 25) {
            reply(400, { error: 'invalid_request' })

            return
          }

          waitMs = waitSeconds * 1_000
        }

        const abort = new AbortController()
        const onClose = () => abort.abort()
        req.once('close', onClose)

        try {
          const update = await this.handlers.waitScope(after, waitMs, abort.signal)
          reply(200, update)
        } catch {
          reply(503, { error: 'unavailable' })
        } finally {
          req.removeListener('close', onClose)
        }

        return
      }

      if (target === '/company-redeem' && req.method === 'POST') {
        const parsedBody = await readJsonBody()

        if ('error' in parsedBody) {
          reply(parsedBody.status, { error: parsedBody.error })

          return
        }

        if (!parsedBody.value || typeof parsedBody.value !== 'object' || Array.isArray(parsedBody.value)) {
          reply(400, { error: 'bad_signature' })

          return
        }

        const abort = new AbortController()
        const onClose = () => abort.abort()
        req.once('close', onClose)

        try {
          const result = await this.handlers.redeem(
            parsedBody.value as CompanyRedeemRequestInput,
            abort.signal
          )

          if ('answer' in result) {
            reply(200, result.answer)
          } else {
            reply(result.status, { error: result.error })
          }
        } catch {
          reply(503, { error: 'authority_unavailable' })
        } finally {
          req.removeListener('close', onClose)
        }

        return
      }

      if (target === '/company-ticket-settle' && req.method === 'POST') {
        const parsedBody = await readJsonBody()

        if ('error' in parsedBody) {
          reply(parsedBody.status, { error: parsedBody.error })

          return
        }

        if (!this.handlers.settleTicket) {
          reply(503, { error: 'unavailable' })

          return
        }

        try {
          const result = await this.handlers.settleTicket(parsedBody.value)

          if ('answer' in result) {
            reply(200, result.answer)
          } else {
            reply(result.status, { error: result.error })
          }
        } catch {
          reply(503, { error: 'unavailable' })
        }

        return
      }

      if (target === '/company-run-open' && req.method === 'POST') {
        const parsedBody = await readJsonBody()

        if ('error' in parsedBody) {
          reply(parsedBody.status, { error: parsedBody.error })

          return
        }

        try {
          const result = await this.handlers.openRun(parsedBody.value)

          if ('answer' in result) {
            reply(200, result.answer)
          } else {
            reply(result.status, { error: result.error })
          }
        } catch {
          reply(503, { error: 'unavailable' })
        }

        return
      }

      if (target === '/company-run-close' && req.method === 'POST') {
        const parsedBody = await readJsonBody()

        if ('error' in parsedBody) {
          reply(parsedBody.status, { error: parsedBody.error })

          return
        }

        if (!this.handlers.closeRun) {
          reply(503, { error: 'unavailable' })

          return
        }

        try {
          const result = await this.handlers.closeRun(parsedBody.value)

          if ('answer' in result) {
            reply(200, result.answer)
          } else {
            reply(result.status, { error: result.error })
          }
        } catch {
          reply(503, { error: 'unavailable' })
        }

        return
      }

      reply(404, { error: 'unavailable' })
    })

    server.requestTimeout = 55_000
    server.headersTimeout = 10_000
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    this.server = server
    const address = server.address()

    if (!address || typeof address === 'string') {
      throw new Error('company_connector_unavailable')
    }

    return `http://127.0.0.1:${address.port}`
  }

  async close(): Promise<void> {
    this.handlers.close?.()
    const server = this.server
    this.server = undefined

    if (server) {
      server.closeAllConnections()
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  }
}

export function mapWorkRunCloseReason(value: unknown): CompanyWorkRunCloseReason | null {
  if (typeof value !== 'string') {
    return null
  }

  switch (value.trim().toLowerCase()) {
    case 'completed':
    case 'complete':
    case 'succeeded':
    case 'done':
      return 'completed'
    case 'stopped':
    case 'cancelled':
    case 'canceled':
    case 'interrupted':
    case 'aborted':
      return 'stopped'
    case 'failed':
    case 'error':
    case 'errored':
    case 'crashed':
      return 'failed'
    case 'withdrawn':
      return 'withdrawn'
    case 'host_shutdown':
      return 'host_shutdown'
    default:
      return null
  }
}

export function isValidCompanyWorkDesignationId(value: unknown): value is string {
  return isCompanyWorkUuid(value)
}
