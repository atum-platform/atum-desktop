import { randomUUID } from 'node:crypto'

import type {
  CompanyWorkDenyResult,
  CompanyWorkDiff,
  CompanyWorkHostCardState,
  CompanyWorkReplyResult,
  CompanyWorkStopResult,
  CompanyWorkTeammateErrorCode,
  CompanyWorkTeammateHost,
  CompanyWorkTeammateIpcRoster,
  CompanyWorkTeammateResult,
  CompanyWorkTeammateSummary,
  CompanyWorkThreadDetail,
  CompanyWorkThreadItem,
  CompanyWorkThreadRow
} from '../../../shared/company-work/ipc'
import {
  COMPANY_WORK_AUTH_SCHEME,
  COMPANY_WORK_CONTRACT_HEADER,
  COMPANY_WORK_CONTRACT_HEADER_VALUE,
  COMPANY_WORK_CURSOR_TOKEN_RE,
  COMPANY_WORK_DOOR_PREFIX,
  COMPANY_WORK_ENABLED_ACTION_KINDS,
  COMPANY_WORK_LIMITS,
  COMPANY_WORK_OPAQUE_ID_RE,
  companyWorkActionBytes,
  type CompanyWorkCapabilityDecision,
  type CompanyWorkDenyAction,
  CompanyWorkDiffResponseSchema,
  CompanyWorkDoorDenyRequestSchema,
  CompanyWorkDoorDenyResponseSchema,
  CompanyWorkDoorErrorResponseSchema,
  CompanyWorkDoorReplyRequestSchema,
  CompanyWorkDoorReplyResponseSchema,
  CompanyWorkDoorStopRequestSchema,
  CompanyWorkDoorStopResponseSchema,
  type CompanyWorkEnabledActionKind,
  type CompanyWorkHostCard,
  companyWorkKeyIdFromB64u,
  type CompanyWorkMintBody,
  CompanyWorkMintBodySchema,
  CompanyWorkMintRequestSchema,
  CompanyWorkMintResponseSchema,
  CompanyWorkPlatformErrorResponseSchema,
  type CompanyWorkReadAssertionClaims,
  type CompanyWorkReplyAction,
  type CompanyWorkRow,
  companyWorkSha256Hex,
  companyWorkSignedBytes,
  type CompanyWorkStopAction,
  CompanyWorkSummaryResponseSchema,
  CompanyWorkThreadDetailResponseSchema,
  CompanyWorkThreadHistoryResponseSchema,
  type CompanyWorkThreadsFirstPageResponse,
  CompanyWorkThreadsFirstPageResponseSchema,
  CompanyWorkThreadsNextPageResponseSchema,
  CompanyWorkTicketIssueRequestSchema,
  CompanyWorkTicketIssueResponseSchema,
  decodeCompanyWorkJwtClaims,
  isCompanyWorkEnabled,
  isCompanyWorkUuid
} from '../../../shared/company-work/protocol'
import type { DeviceSigner } from '../../matrix/device/device-key'
import type { DeviceServiceBearerRequest } from '../surface/platform'

import { randomCompanyWorkNonce, verifyCompanyWorkDeviceSignature } from './crypto'

/**
 * Main-process Company Work Teammate Client (`D1-teammate`, `atum.company-work/1`).
 *
 * Strictly default OFF (`ATUM_COMPANY_WORK_ENABLED` + `Atum-Company-Work: 1` capability).
 * Strictly enforces Binding Gate G-ACP HOLD (`allowOnce: false`, `answer: false`):
 * only `read`, `Reply`, `Deny`, and `Stop` exist; any reserved kind fails closed (`403 kind_not_enabled`).
 */

const ASSERTION_SAFETY_WINDOW_SECONDS = 5
const MAX_DOOR_BODY_BYTES = COMPANY_WORK_LIMITS.diffMaxBytes + 262_144
const DEFAULT_HTTP_TIMEOUT_MS = 15_000
const utf8Encoder = new TextEncoder()

export interface CompanyWorkRosterLookup {
  viewerRef: string | null
  names: Readonly<Record<string, string>>
}

export interface CompanyWorkTeammateClientOptions {
  /** Account key and generation, unavailable during sign-out and shutdown. */
  accountScope?(): string | undefined
  /** Feature flag gate (defaults to `isCompanyWorkEnabled()`, strictly OFF by default). */
  isEnabled?(): boolean
  /**
   * Evaluate (and optionally refresh) `Atum-Company-Work: 1` capability for `companyId`.
   * Must fail closed (`entitled: false, enabled: false, capable: false`) when off.
   */
  capabilityFor(companyId: string): Promise<CompanyWorkCapabilityDecision> | CompanyWorkCapabilityDecision
  /** Platform Matrix resource URL (e.g. `https://shell.atum.test/api/matrix/v1`). */
  platformResourceUrl(): string | undefined
  /** Signed-in human's domain bearer (supports `{ forceRefresh: true, refused }` after HTTP 401). */
  bearer(request?: DeviceServiceBearerRequest): Promise<string>
  /** Active enrolled Mac identity (`deviceServiceId`, `enrollmentEpoch`). */
  deviceIdentity(): { deviceServiceId: string; enrollmentEpoch: number } | undefined
  /** Mac P-256 identity signer (`DeviceSigner`). */
  deviceSigner(): DeviceSigner | null
  /** Optional main-process company member roster reader (returns `null` on failure -> `Unknown member`). */
  readCompanyRoster?(companyId: string): Promise<CompanyWorkRosterLookup | null>
  fetch?: typeof fetch
  now?: () => number
  randomUuid?: () => string
  randomNonce?: () => string
  timeoutMs?: number
}

interface CachedAssertion {
  designationId: string
  assertion: string
  claims: CompanyWorkReadAssertionClaims
  expiresAt: number
  endpoint: string
}

interface CachedCompanyMeta {
  designationId: string | null
  homeId: string | null
  viewerRef: string | null
}

function ok<T>(value: T): CompanyWorkTeammateResult<T> {
  return { ok: true, value }
}

function err<T = never>(code: CompanyWorkTeammateErrorCode): CompanyWorkTeammateResult<T> {
  return { ok: false, code }
}

function isErr<C extends string>(
  result: { ok: true } | { ok: false; code: C }
): result is { ok: false; code: C } {
  return result.ok === false
}

function isEnabledActionKind(kind: string): kind is CompanyWorkEnabledActionKind {
  return (COMPANY_WORK_ENABLED_ACTION_KINDS as readonly string[]).includes(kind)
}

function mapHostCardState(host: CompanyWorkHostCard): CompanyWorkHostCardState {
  if (host.state === 'abandoned') {
    return 'lost'
  }

  if (host.eraseAuthorized) {
    return 'erase_authorized'
  }

  if (host.state === 'released') {
    return 'released'
  }

  if (host.state === 'erased') {
    return 'unavailable'
  }

  if (host.state === 'suspended') {
    return host.suspendReason === 'work_off' ? 'suspended_work_off' : 'suspended_needs_admin'
  }

  return host.online && host.endpoint !== null ? 'ready' : 'offline'
}

function mapThreadRow(row: CompanyWorkRow): CompanyWorkThreadRow {
  return {
    id: row.id,
    title: row.title,
    project: row.project,
    branch: row.branch,
    state: row.state,
    steps: row.steps,
    elapsedMs: row.elapsedMs,
    updatedAt: row.updatedAt,
    diff: row.diff ? { files: row.diff.files, additions: row.diff.additions, deletions: row.diff.deletions } : null,
    pendingCount: row.pendingCount
  }
}

export function mapPlatformRefusalToTeammateError(
  status: number,
  rawBody: unknown
): CompanyWorkTeammateErrorCode {
  if (status === 401) {
    return 'session_expired'
  }

  if (status === 426) {
    return 'contract_unsupported'
  }

  if (status === 413) {
    return 'body_too_large'
  }

  const parsed = CompanyWorkPlatformErrorResponseSchema.safeParse(rawBody)

  if (parsed.success) {
    switch (parsed.data.error) {
      case 'capability_off':
        return 'capability_off'
      case 'contract_unsupported':
        return 'contract_unsupported'
      case 'not_member':
        return 'not_member'
      case 'no_project':
        return 'no_project'
      case 'authority_denied':
      case 'kind_not_enabled':
        return 'authority_denied'
      case 'host_unknown':
        return 'host_unknown'
      case 'host_suspended':
      case 'host_released':
      case 'host_unavailable':
        return 'host_unavailable'
      case 'device_not_registered':
        return 'device_not_registered'
      case 'funding_unavailable':
        return 'funding_unavailable'
      case 'payer_stopped':
        return 'payer_stopped'
      case 'daily_limit':
        return 'daily_limit'
      case 'rate_limited':
        return 'rate_limited'
      case 'stale_binding':
      case 'resume_conflict':
      case 'erase_authorized':
      case 'cleanup_required':
      case 'cleanup_superseded':
      case 'fresh_acceptance_required':
      case 'ticket_void':
      case 'ticket_expired':
      case 'idempotency_conflict':
        return 'conflict'
      case 'grant_superseded':
        return 'session_expired'
      case 'bad_signature':
      case 'bad_host_proof':
      case 'unavailable':
        return 'unavailable'
    }
  }

  if (status === 429) {
    return 'rate_limited'
  }

  if (status === 402) {
    return 'funding_unavailable'
  }

  if (status === 403) {
    return 'authority_denied'
  }

  if (status === 404) {
    return 'host_unknown'
  }

  if (status === 409) {
    return 'conflict'
  }

  return 'unavailable'
}

export function mapDoorRefusalToTeammateError(
  status: number,
  rawBody: unknown
): CompanyWorkTeammateErrorCode {
  if (status === 413) {
    return 'body_too_large'
  }

  if (status === 426) {
    return 'contract_unsupported'
  }

  const parsed = CompanyWorkDoorErrorResponseSchema.safeParse(rawBody)

  if (parsed.success) {
    switch (parsed.data.error) {
      case 'authority_changed':
        return 'authority_changed'
      case 'authority_unavailable':
        return 'authority_unavailable'
      case 'not_available':
        return 'not_available'
      case 'cursor_stale':
        return 'cursor_stale'
      case 'view_changed':
        return 'view_changed'
      case 'visibility_unavailable':
        return 'visibility_unavailable'
      case 'run_changed':
        return 'run_changed'
      case 'already_resolved':
        return 'already_resolved'
      case 'queue_full':
        return 'queue_full'
      case 'body_too_large':
        return 'body_too_large'
      case 'contract_unsupported':
        return 'contract_unsupported'
      case 'diff_forbidden':
        return 'diff_forbidden'
      case 'idempotency_conflict':
        return 'conflict'
      case 'bad_signature':
      case 'unavailable':
        return 'unavailable'
    }
  }

  // Binding Gate G-ACP: Door also returns `403 { error: "kind_not_enabled" }` for reserved kinds.
  if (
    rawBody &&
    typeof rawBody === 'object' &&
    !Array.isArray(rawBody) &&
    (rawBody as { error?: unknown }).error === 'kind_not_enabled'
  ) {
    return 'authority_denied'
  }

  if (status === 404) {
    return 'not_available'
  }

  if (status === 403) {
    return 'authority_changed'
  }

  if (status === 409) {
    return 'conflict'
  }

  if (status === 429) {
    return 'rate_limited'
  }

  return 'unavailable'
}

async function readBoundedText(
  response: Response,
  maxBytes: number
): Promise<{ ok: true; text: string } | { ok: false; code: 'body_too_large' | 'unavailable' }> {
  const contentLengthHeader = response.headers.get('content-length')

  if (contentLengthHeader !== null) {
    const contentLength = Number(contentLengthHeader)

    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      await response.body?.cancel().catch(() => undefined)

      return { ok: false, code: 'body_too_large' }
    }
  }

  if (!response.body) {
    const text = await response.text().catch(() => null)

    if (text === null) {
      return { ok: false, code: 'unavailable' }
    }

    if (utf8Encoder.encode(text).byteLength > maxBytes) {
      return { ok: false, code: 'body_too_large' }
    }

    return { ok: true, text }
  }

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0

  try {
    for (;;) {
      const next = await reader.read()

      if (next.done) {
        break
      }

      total += next.value.byteLength

      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined)

        return { ok: false, code: 'body_too_large' }
      }

      chunks.push(next.value)
    }
  } catch {
    return { ok: false, code: 'unavailable' }
  }

  const combined = new Uint8Array(total)
  let offset = 0

  for (const chunk of chunks) {
    combined.set(chunk, offset)
    offset += chunk.byteLength
  }

  try {
    return { ok: true, text: new TextDecoder('utf-8', { fatal: true }).decode(combined) }
  } catch {
    return { ok: false, code: 'unavailable' }
  }
}

export class CompanyWorkTeammateClient {
  private session?: CompanyWorkTeammateSession

  constructor(private readonly options: CompanyWorkTeammateClientOptions) {}

  reset(): void {
    this.session?.abort.abort()
    this.session = undefined
  }

  // Retired operations can only reference their own maps. Fence both I/O and
  // delivery, including roster readers and fetch implementations that ignore abort.
  private async run<T>(call: (session: CompanyWorkTeammateSession) => Promise<CompanyWorkTeammateResult<T>>) {
    const scope = this.options.accountScope ? this.options.accountScope() : 'local'
    if (scope !== this.session?.scope) {this.reset()}
    if (!scope) {return err<T>('session_expired')}
    const session = this.session ??= new CompanyWorkTeammateSession(this.options, scope)
    try {
      const result = await call(session)

      return session.current() ? result : err<T>('session_expired')
    } catch {
      return err<T>(session.current() ? 'unavailable' : 'session_expired')
    }
  }

  summary = (...args: Parameters<CompanyWorkTeammateSession['summary']>) => this.run(s => s.summary(...args))
  roster = (...args: Parameters<CompanyWorkTeammateSession['roster']>) => this.run(s => s.roster(...args))
  threads = (...args: Parameters<CompanyWorkTeammateSession['threads']>) => this.run(s => s.threads(...args))
  thread = (...args: Parameters<CompanyWorkTeammateSession['thread']>) => this.run(s => s.thread(...args))
  diff = (...args: Parameters<CompanyWorkTeammateSession['diff']>) => this.run(s => s.diff(...args))
  reply = (...args: Parameters<CompanyWorkTeammateSession['reply']>) => this.run(s => s.reply(...args))
  deny = (...args: Parameters<CompanyWorkTeammateSession['deny']>) => this.run(s => s.deny(...args))
  stop = (...args: Parameters<CompanyWorkTeammateSession['stop']>) => this.run(s => s.stop(...args))
}

class CompanyWorkTeammateSession {
  readonly abort = new AbortController()
  private readonly actions = new Map<string, { iat: number; digest: string }>()
  private readonly isFlagEnabled: () => boolean
  private readonly fetchImpl: typeof fetch
  private readonly now: () => number
  private readonly randomUuid: () => string
  private readonly randomNonce: () => string
  private readonly timeoutMs: number
  private readonly assertionCache = new Map<string, CachedAssertion>()
  private readonly companyMeta = new Map<string, CachedCompanyMeta>()

  constructor(private readonly options: CompanyWorkTeammateClientOptions, readonly scope: string) {
    this.isFlagEnabled = options.isEnabled ?? (() => isCompanyWorkEnabled())
    this.fetchImpl = options.fetch ?? fetch
    this.now = options.now ?? Date.now
    this.randomUuid = options.randomUuid ?? randomUUID
    this.randomNonce = options.randomNonce ?? randomCompanyWorkNonce
    this.timeoutMs = options.timeoutMs ?? DEFAULT_HTTP_TIMEOUT_MS
  }

  current(): boolean {
    return !this.abort.signal.aborted && (!this.options.accountScope || this.options.accountScope() === this.scope)
  }

  async summary(companyId: string): Promise<CompanyWorkTeammateResult<CompanyWorkTeammateSummary>> {
    const gate = await this.checkGate(companyId, 'summary')

    if (isErr(gate)) {
      return gate
    }

    const rawSummary = await this.fetchWireSummary(companyId)

    if (isErr(rawSummary)) {
      return rawSummary
    }

    const wire = rawSummary.value
    const cachedMeta = this.companyMeta.get(companyId)
    let viewerRef = cachedMeta?.viewerRef ?? this.assertionCache.get(companyId)?.claims.sub ?? null

    if (!viewerRef && this.current() && this.options.readCompanyRoster) {
      const rosterLookup = await this.options.readCompanyRoster(companyId).catch(() => null)

      if (rosterLookup?.viewerRef) {
        viewerRef = rosterLookup.viewerRef
      }
    }

    const nextDesignationId = wire.host?.designationId ?? null

    if (cachedMeta?.designationId !== nextDesignationId || !wire.workEnabled || wire.callerAuthority === null) {
      this.assertionCache.delete(companyId)
    }

    this.companyMeta.set(companyId, {
      designationId: nextDesignationId,
      homeId: wire.host?.homeId ?? null,
      viewerRef
    })

    const host: CompanyWorkTeammateHost | null = wire.host
      ? {
          state: mapHostCardState(wire.host),
          projectName: wire.projectAccess === 'on_project' ? wire.host.projectName : null,
          hostName: null,
          custodianName: null,
          lastSeen: wire.host.lastSyncAt
        }
      : null

    return ok({
      workEnabled: wire.workEnabled,
      callerRole: wire.callerRole,
      callerAuthority: wire.callerAuthority,
      projectAccess: wire.projectAccess,
      host,
      viewerRef
    })
  }

  async roster(companyId: string): Promise<CompanyWorkTeammateResult<CompanyWorkTeammateIpcRoster>> {
    if (!this.isFlagEnabled() || !isCompanyWorkUuid(companyId)) {
      return ok({ names: null })
    }

    const cap = await this.options.capabilityFor(companyId)

    if (!cap.entitled || !this.current()) {
      return ok({ names: null })
    }

    if (!this.options.readCompanyRoster) {
      return ok({ names: null })
    }

    try {
      const lookup = await this.options.readCompanyRoster(companyId)

      if (!lookup || !lookup.names || typeof lookup.names !== 'object') {
        return ok({ names: null })
      }

      const sanitized: Record<string, string> = {}

      for (const [ref, name] of Object.entries(lookup.names)) {
        if (typeof name === 'string' && name.trim().length > 0) {
          sanitized[ref] = name.trim()
        }
      }

      if (lookup.viewerRef) {
        const existing = this.companyMeta.get(companyId)
        this.companyMeta.set(companyId, {
          designationId: existing?.designationId ?? null,
          homeId: existing?.homeId ?? null,
          viewerRef: lookup.viewerRef
        })
      }

      return ok({ names: sanitized })
    } catch {
      // Never fail closed to Former member: null tells UI to render Unknown member.
      return ok({ names: null })
    }
  }

  async threads(companyId: string): Promise<CompanyWorkTeammateResult<readonly CompanyWorkThreadRow[]>> {
    const gate = await this.checkGate(companyId, 'door')

    if (isErr(gate)) {
      return gate
    }

    return this.withDoorAssertion(companyId, async minted => {
      const seen = new Set<string>()
      const rows: CompanyWorkThreadRow[] = []

      const collect = (pageRows: readonly CompanyWorkRow[]) => {
        for (const item of pageRows) {
          if (!seen.has(item.id)) {
            seen.add(item.id)
            rows.push(mapThreadRow(item))
          }
        }
      }

      let first: CompanyWorkThreadsFirstPageResponse | undefined
      for (const group of ['needs_you', 'running', 'recent'] as const) {
        if (first?.counts[group] === 0) {continue}
        const path = `${COMPANY_WORK_DOOR_PREFIX}/threads?group=${group}`
        const groupRes = await this.doorJsonRequest(minted, 'GET', path)

        if (isErr(groupRes)) {
          return groupRes
        }

        const parsed = CompanyWorkThreadsFirstPageResponseSchema.safeParse(groupRes.value)

        if (!parsed.success) {
          return err('unavailable')
        }

        first ??= parsed.data
        if (parsed.data.view !== first.view) {return err('view_changed')}
        collect(parsed.data.threads)

        // The pane has a single list. Follow Door cursors within the original
        // view so a project with more than 30 threads does not lose older work.
        let next = parsed.data.next
        const cursors = new Set<string>()
        const pages = Math.ceil(parsed.data.counts[group] / COMPANY_WORK_LIMITS.listPageSize)
        while (next) {
          if (cursors.has(next) || cursors.size >= pages) {return err('cursor_stale')}
          cursors.add(next)
          const result = await this.doorJsonRequest(minted, 'GET', `${path}&cursor=${encodeURIComponent(next)}`)
          if (isErr(result)) {return result}
          const page = CompanyWorkThreadsNextPageResponseSchema.safeParse(result.value)
          if (!page.success) {return err('unavailable')}
          if (page.data.view !== first.view) {return err('view_changed')}
          collect(page.data.threads)
          next = page.data.next
        }
      }

      return ok(rows)
    })
  }

  async thread(
    companyId: string,
    threadId: string,
    cursor?: string
  ): Promise<CompanyWorkTeammateResult<CompanyWorkThreadDetail>> {
    const gate = await this.checkGate(companyId, 'door')

    if (isErr(gate)) {
      return gate
    }

    if (!COMPANY_WORK_OPAQUE_ID_RE.test(threadId)) {
      return err('not_available')
    }

    if (cursor !== undefined && !COMPANY_WORK_CURSOR_TOKEN_RE.test(cursor)) {
      return err('cursor_stale')
    }

    const path = `${COMPANY_WORK_DOOR_PREFIX}/threads/${encodeURIComponent(threadId)}`

    return this.withDoorAssertion(companyId, async minted => {
      const res = await this.doorJsonRequest(minted, 'GET', path)

      if (isErr(res)) {
        return res
      }

      const parsed = CompanyWorkThreadDetailResponseSchema.safeParse(res.value)

      if (!parsed.success) {
        return err('unavailable')
      }

      if (
        parsed.data.row.id !== threadId ||
        parsed.data.companyBinding.designation !== minted.claims.designation.id ||
        parsed.data.companyBinding.homeId !== this.companyMeta.get(companyId)?.homeId
      ) {
        return err('view_changed')
      }

      // History pages omit the binding and row. Use only a current detail
      // for this thread and reject a page from any other view.
      let page = parsed.data as Pick<typeof parsed.data, 'items' | 'older'>
      if (cursor) {
        const history = await this.doorJsonRequest(minted, 'GET', `${path}/history?cursor=${encodeURIComponent(cursor)}`)
        if (isErr(history)) {return history}
        const older = CompanyWorkThreadHistoryResponseSchema.safeParse(history.value)
        if (!older.success) {return err('unavailable')}
        if (older.data.view !== parsed.data.view) {return err('view_changed')}
        page = older.data
      }

      let queuedPosition = 0
      let assistantTurns = 0
      const items: CompanyWorkThreadItem[] = page.items.map(item => {
        switch (item.type) {
          case 'message':
            if (item.role === 'member') {
              return {
                id: item.id,
                at: item.at,
                type: 'message',
                role: 'member',
                actor: { ref: item.actor.ref, role: item.actor.role },
                text: item.text
              }
            }

            if (item.role === 'assistant') {
              assistantTurns += 1
            }

            return {
              id: item.id,
              at: item.at,
              type: 'message',
              role: item.role,
              text: item.text
            }

          case 'queued_reply': {
            const position = item.state === 'queued' ? ++queuedPosition : undefined

            return {
              id: item.id,
              at: item.at,
              type: 'queued_reply',
              state: item.state,
              actor: { ref: item.actor.ref, role: item.actor.role },
              text: item.text,
              ...(position !== undefined ? { position } : {})
            }
          }

          case 'work':
            return {
              id: item.id,
              at: item.at,
              type: 'work',
              kind: item.kind,
              status: item.status
            }

          case 'request': {
            const resolver =
              item.resolver === null || item.resolver === undefined
                ? null
                : item.resolver === 'unknown' || 'via' in item.resolver
                  ? item.resolver
                  : { ref: item.resolver.ref ?? null, role: item.resolver.role }

            return {
              id: item.id,
              at: item.at,
              type: 'request',
              kind: item.kind,
              status: item.status,
              decision: item.decision ?? null,
              resolver,
              delivery: item.delivery ?? null,
              remote: {
                allow: false,
                deny: item.remote.deny,
                answer: false,
                reason: item.remote.reason ?? null
              }
            }
          }
        }
      })

      const diffTurns = parsed.data.row.diff !== null ? [Math.max(1, assistantTurns)] : []

      return ok({
        row: mapThreadRow(parsed.data.row),
        activeRunId: parsed.data.activeRunId,
        items,
        partial: page.older !== null,
        diffTurns
      })
    })
  }

  async diff(
    companyId: string,
    threadId: string,
    turn: number
  ): Promise<CompanyWorkTeammateResult<CompanyWorkDiff>> {
    const gate = await this.checkGate(companyId, 'door')

    if (isErr(gate)) {
      return gate
    }

    if (!COMPANY_WORK_OPAQUE_ID_RE.test(threadId) || !Number.isSafeInteger(turn) || turn < 1) {
      return err('not_available')
    }

    const path = `${COMPANY_WORK_DOOR_PREFIX}/threads/${encodeURIComponent(threadId)}/turns/${turn}/diff`

    return this.withDoorAssertion(companyId, async minted => {
      const res = await this.doorJsonRequest(minted, 'GET', path, {
        maxBodyBytes: COMPANY_WORK_LIMITS.diffMaxBytes
      })

      if (isErr(res)) {
        return res
      }

      // Enforce the 1 MiB diff cap BEFORE schema validation so oversized payloads map accurately to `body_too_large`.
      if (res.value && typeof res.value === 'object' && !Array.isArray(res.value)) {
        const candidate = res.value as { byteLength?: unknown; diffText?: unknown }

        if (
          (typeof candidate.byteLength === 'number' && candidate.byteLength > COMPANY_WORK_LIMITS.diffMaxBytes) ||
          (typeof candidate.diffText === 'string' &&
            utf8Encoder.encode(candidate.diffText).byteLength > COMPANY_WORK_LIMITS.diffMaxBytes)
        ) {
          return err('body_too_large')
        }
      }

      const parsed = CompanyWorkDiffResponseSchema.safeParse(res.value)

      if (!parsed.success || parsed.data.thread !== threadId || parsed.data.ordinal !== turn) {
        return err('unavailable')
      }

      return ok({
        byteLength: parsed.data.byteLength,
        files: parsed.data.files,
        diffText: parsed.data.diffText
      })
    })
  }

  async reply(
    companyId: string,
    threadId: string,
    text: string,
    clientRequestId: string
  ): Promise<CompanyWorkTeammateResult<CompanyWorkReplyResult>> {
    const gate = await this.checkGate(companyId, 'door')

    if (isErr(gate)) {
      return gate
    }

    if (!COMPANY_WORK_OPAQUE_ID_RE.test(threadId) || !isCompanyWorkUuid(clientRequestId)) {
      return err('not_available')
    }

    const utf8 = utf8Encoder.encode(text)

    if (utf8.byteLength === 0) {
      return err('unavailable')
    }

    if (utf8.byteLength > COMPANY_WORK_LIMITS.replyTextMaxUtf8Bytes) {
      return err('body_too_large')
    }

    const textSha256 = companyWorkSha256Hex(utf8)

    return this.executeSignedAction(companyId, 'Reply', clientRequestId, (claims, iat, exp) => {
      const action: CompanyWorkReplyAction = {
        actionId: clientRequestId,
        company: claims.company,
        designation: claims.designation,
        host: claims.host,
        env: claims.env,
        cgen: claims.cgen,
        inc: claims.inc,
        client: {
          id: claims.client.id,
          epoch: claims.client.epoch,
          keyPurpose: 'identity',
          jkt: claims.client.jkt
        },
        thread: threadId,
        messageId: clientRequestId,
        textSha256,
        iat,
        exp
      }

      return {
        action,
        doorPath: `${COMPANY_WORK_DOOR_PREFIX}/threads/${encodeURIComponent(threadId)}/reply`,
        buildDoorBody: (ticket, sig) => {
          const payload = { ticket, action, sig, text }
          const checked = CompanyWorkDoorReplyRequestSchema.safeParse(payload)

          return checked.success ? checked.data : null
        },
        parseDoorResponse: (raw): CompanyWorkTeammateResult<CompanyWorkReplyResult> => {
          const parsed = CompanyWorkDoorReplyResponseSchema.safeParse(raw)

          if (!parsed.success) {
            return err('unavailable')
          }

          if ('outcome' in parsed.data) {
            return ok({ state: 'unknown' })
          }

          if (parsed.data.recorded.messageId !== action.messageId) {return err('unavailable')}
          if (parsed.data.recorded.state === 'started') {
            return ok({ state: 'started' })
          }

          return ok({ state: 'queued', position: 1 })
        }
      }
    })
  }

  async deny(
    companyId: string,
    threadId: string,
    requestId: string,
    clientRequestId: string
  ): Promise<CompanyWorkTeammateResult<CompanyWorkDenyResult>> {
    const gate = await this.checkGate(companyId, 'door')

    if (isErr(gate)) {
      return gate
    }

    if (
      !COMPANY_WORK_OPAQUE_ID_RE.test(threadId) ||
      !COMPANY_WORK_OPAQUE_ID_RE.test(requestId) ||
      !isCompanyWorkUuid(clientRequestId)
    ) {
      return err('not_available')
    }

    return this.executeSignedAction(companyId, 'Deny', clientRequestId, (claims, iat, exp) => {
      const action: CompanyWorkDenyAction = {
        actionId: clientRequestId,
        company: claims.company,
        designation: claims.designation,
        host: claims.host,
        env: claims.env,
        cgen: claims.cgen,
        inc: claims.inc,
        client: {
          id: claims.client.id,
          epoch: claims.client.epoch,
          keyPurpose: 'identity',
          jkt: claims.client.jkt
        },
        thread: threadId,
        request: requestId,
        evidenceSha256: null,
        cause: 'user',
        iat,
        exp
      }

      return {
        action,
        doorPath: `${COMPANY_WORK_DOOR_PREFIX}/threads/${encodeURIComponent(threadId)}/requests/${encodeURIComponent(requestId)}/deny`,
        buildDoorBody: (ticket, sig) => {
          const payload = { ticket, action, sig }
          const checked = CompanyWorkDoorDenyRequestSchema.safeParse(payload)

          return checked.success ? checked.data : null
        },
        parseDoorResponse: (raw): CompanyWorkTeammateResult<CompanyWorkDenyResult> => {
          const parsed = CompanyWorkDoorDenyResponseSchema.safeParse(raw)

          if (!parsed.success) {
            return err('unavailable')
          }

          if ('outcome' in parsed.data) {
            return ok({ delivery: 'unknown' })
          }

          if (parsed.data.recorded.request !== requestId) {return err('unavailable')}
          return ok({ delivery: parsed.data.delivery })
        }
      }
    })
  }

  async stop(
    companyId: string,
    threadId: string,
    runId: string,
    clientRequestId: string
  ): Promise<CompanyWorkTeammateResult<CompanyWorkStopResult>> {
    const gate = await this.checkGate(companyId, 'door')

    if (isErr(gate)) {
      return gate
    }

    if (
      !COMPANY_WORK_OPAQUE_ID_RE.test(threadId) ||
      !COMPANY_WORK_OPAQUE_ID_RE.test(runId) ||
      !isCompanyWorkUuid(clientRequestId)
    ) {
      return err('not_available')
    }

    return this.executeSignedAction(companyId, 'Stop', clientRequestId, (claims, iat, exp) => {
      const action: CompanyWorkStopAction = {
        actionId: clientRequestId,
        company: claims.company,
        designation: claims.designation,
        host: claims.host,
        env: claims.env,
        cgen: claims.cgen,
        inc: claims.inc,
        client: {
          id: claims.client.id,
          epoch: claims.client.epoch,
          keyPurpose: 'identity',
          jkt: claims.client.jkt
        },
        thread: threadId,
        run: runId,
        iat,
        exp
      }

      return {
        action,
        doorPath: `${COMPANY_WORK_DOOR_PREFIX}/threads/${encodeURIComponent(threadId)}/stop`,
        buildDoorBody: (ticket, sig) => {
          const payload = { ticket, action, sig }
          const checked = CompanyWorkDoorStopRequestSchema.safeParse(payload)

          return checked.success ? checked.data : null
        },
        parseDoorResponse: (raw): CompanyWorkTeammateResult<CompanyWorkStopResult> => {
          const parsed = CompanyWorkDoorStopResponseSchema.safeParse(raw)

          if (!parsed.success) {
            return err('unavailable')
          }

          if ('outcome' in parsed.data) {
            return ok({ stopped: false })
          }

          if (parsed.data.recorded.run !== runId) {return err('unavailable')}
          return ok({ stopped: parsed.data.recorded.stopped })
        }
      }
    })
  }

  // ---------------------------------------------------------------------------
  // Internal Protocol Helpers
  // ---------------------------------------------------------------------------

  private async checkGate(
    companyId: string,
    scope: 'summary' | 'door'
  ): Promise<{ ok: true } | { ok: false; code: CompanyWorkTeammateErrorCode }> {
    if (!this.isFlagEnabled()) {
      return err('capability_off')
    }

    if (!isCompanyWorkUuid(companyId)) {
      return err('not_member')
    }

    const cap = await this.options.capabilityFor(companyId)

    if (!this.current()) {return err('session_expired')}
    if (scope === 'summary') {
      return cap.entitled ? { ok: true } : err('capability_off')
    }

    return cap.capable ? { ok: true } : err('capability_off')
  }

  private async executeSignedAction<K extends CompanyWorkEnabledActionKind, TResult>(
    companyId: string,
    kind: K,
    clientRequestId: string,
    build: (
      claims: CompanyWorkReadAssertionClaims,
      iat: number,
      exp: number
    ) => {
      action: K extends 'Reply'
        ? CompanyWorkReplyAction
        : K extends 'Deny'
          ? CompanyWorkDenyAction
          : CompanyWorkStopAction
      doorPath: string
      buildDoorBody(ticket: string, sig: string): Record<string, unknown> | null
      parseDoorResponse(raw: unknown): CompanyWorkTeammateResult<TResult>
    }
  ): Promise<CompanyWorkTeammateResult<TResult>> {
    // Binding Gate G-ACP defense-in-depth: refuse any reserved action kind (`AllowOnce` / `Answer`).
    if (!isEnabledActionKind(kind)) {
      throw Object.assign(new Error('kind_not_enabled'), { status: 403, code: 'kind_not_enabled' })
    }

    const signer = this.options.deviceSigner()
    const device = this.options.deviceIdentity()

    if (!device || !signer) {
      return err('device_not_registered')
    }

    const minted = await this.ensureReadAssertion(companyId, false)

    if (isErr(minted)) {
      return minted
    }

    // iat and exp are part of the idempotency digest. Keep the original
    // timestamps for the ticket lifetime, without retaining any reply text.
    const now = Math.floor(this.now() / 1000)
    const previous = this.actions.get(clientRequestId)
    if (previous && now >= previous.iat + COMPANY_WORK_LIMITS.ticketLifetimeSeconds) {return err('conflict')}
    for (const [id, action] of this.actions) {
      if (now >= action.iat + COMPANY_WORK_LIMITS.ticketLifetimeSeconds) {this.actions.delete(id)}
    }
    const iat = previous?.iat ?? now
    const exp = iat + COMPANY_WORK_LIMITS.ticketLifetimeSeconds
    const built = build(minted.value.claims, iat, exp)
    const actionBytes = companyWorkActionBytes(kind, built.action as never)

    if (!actionBytes.enabled) {
      throw Object.assign(new Error('kind_not_enabled'), { status: 403, code: 'kind_not_enabled' })
    }
    if (previous && previous.digest !== actionBytes.sha256) {return err('conflict')}
    this.actions.set(clientRequestId, { iat, digest: actionBytes.sha256 })

    let sig: string

    try {
      const [keys, signed] = await Promise.all([signer.publicKeys(), signer.signIdentity(actionBytes.bytes)])

      if (
        companyWorkKeyIdFromB64u(keys.identity.spki) !== minted.value.claims.client.jkt ||
        !verifyCompanyWorkDeviceSignature(keys.identity.spki, actionBytes.bytes, signed.sig)
      ) {
        return err('unavailable')
      }

      sig = signed.sig
    } catch {
      return err('device_not_registered')
    }

    const ticketRequest = CompanyWorkTicketIssueRequestSchema.safeParse({
      kind,
      action: built.action,
      sig
    })

    if (!ticketRequest.success) {
      return err('unavailable')
    }

    const ticketRes = await this.platformJsonRequest(
      'POST',
      `/companies/${companyId}/work/tickets`,
      ticketRequest.data
    )

    if (isErr(ticketRes)) {
      if (ticketRes.code === 'conflict' || ticketRes.code === 'authority_changed') {
        this.assertionCache.delete(companyId)
      }

      return ticketRes
    }

    const issued = CompanyWorkTicketIssueResponseSchema.safeParse(ticketRes.value)

    if (
      !issued.success ||
      issued.data.kind !== kind ||
      issued.data.actionId !== clientRequestId ||
      issued.data.digest !== actionBytes.sha256
    ) {
      return err('unavailable')
    }

    const ticket = decodeCompanyWorkJwtClaims(issued.data.ticket)
    if (!ticket || ticket.sub !== minted.value.claims.sub || ticket.client.kind !== 'desktop' ||
        issued.data.endpoint !== minted.value.endpoint) {return err('unavailable')}
    const doorBody = built.buildDoorBody(issued.data.ticket, sig)

    if (!doorBody) {
      return err('unavailable')
    }

    const doorRes = await this.doorJsonRequest(
      { ...minted.value, endpoint: issued.data.endpoint },
      'POST',
      built.doorPath,
      { body: doorBody }
    )

    if (isErr(doorRes)) {
      if (doorRes.code === 'authority_changed') {
        this.assertionCache.delete(companyId)
      }

      return doorRes
    }

    return built.parseDoorResponse(doorRes.value)
  }

  private async withDoorAssertion<T>(
    companyId: string,
    run: (minted: CachedAssertion) => Promise<CompanyWorkTeammateResult<T>>
  ): Promise<CompanyWorkTeammateResult<T>> {
    const hadCached = this.getValidCachedAssertion(companyId) !== null
    const minted = await this.ensureReadAssertion(companyId, false)

    if (isErr(minted)) {
      return minted
    }

    const first = await run(minted.value)

    if (isErr(first) && first.code === 'authority_changed' && hadCached) {
      this.assertionCache.delete(companyId)
      const refreshed = await this.ensureReadAssertion(companyId, true)

      if (isErr(refreshed)) {
        return refreshed
      }

      return run(refreshed.value)
    }

    return first
  }

  private getValidCachedAssertion(companyId: string): CachedAssertion | null {
    const cached = this.assertionCache.get(companyId)

    if (!cached) {
      return null
    }

    const nowSec = Math.floor(this.now() / 1000)

    const device = this.options.deviceIdentity()
    if (nowSec >= cached.expiresAt - ASSERTION_SAFETY_WINDOW_SECONDS ||
        cached.claims.client.id !== device?.deviceServiceId || cached.claims.client.epoch !== device.enrollmentEpoch) {
      this.assertionCache.delete(companyId)

      return null
    }

    return cached
  }

  private async ensureReadAssertion(
    companyId: string,
    forceRefresh: boolean
  ): Promise<CompanyWorkTeammateResult<CachedAssertion>> {
    if (!this.current()) {return err('session_expired')}
    if (!forceRefresh) {
      const cached = this.getValidCachedAssertion(companyId)

      if (cached) {
        return ok(cached)
      }
    }

    const device = this.options.deviceIdentity()
    const signer = this.options.deviceSigner()

    if (!device || !signer) {
      return err('device_not_registered')
    }

    let designationId = this.companyMeta.get(companyId)?.designationId ?? null

    if (!designationId) {
      const wireSummary = await this.fetchWireSummary(companyId)

      if (isErr(wireSummary)) {
        return wireSummary
      }

      if (!wireSummary.value.workEnabled) {
        return err('capability_off')
      }

      if (wireSummary.value.projectAccess === 'none_for_you') {
        return err('no_project')
      }

      if (!wireSummary.value.host) {
        return err('host_unknown')
      }

      designationId = wireSummary.value.host.designationId
      const existing = this.companyMeta.get(companyId)
      this.companyMeta.set(companyId, {
        designationId,
        homeId: wireSummary.value.host.homeId,
        viewerRef: existing?.viewerRef ?? null
      })
    }

    const mintBody: CompanyWorkMintBody = CompanyWorkMintBodySchema.parse({
      company: companyId,
      designation: designationId,
      client: {
        id: device.deviceServiceId,
        epoch: device.enrollmentEpoch
      },
      iat: Math.floor(this.now() / 1000),
      nonce: this.randomNonce()
    })

    const signedBytes = companyWorkSignedBytes('MintRequest', mintBody)
    let identityKeyId: string
    let sig: string

    try {
      const [keys, signed] = await Promise.all([signer.publicKeys(), signer.signIdentity(signedBytes)])

      identityKeyId = companyWorkKeyIdFromB64u(keys.identity.spki)
      if (!verifyCompanyWorkDeviceSignature(keys.identity.spki, signedBytes, signed.sig)) {
        return err('unavailable')
      }

      sig = signed.sig
    } catch {
      return err('device_not_registered')
    }

    const reqPayload = CompanyWorkMintRequestSchema.parse({ body: mintBody, sig })
    const res = await this.platformJsonRequest('POST', `/companies/${companyId}/work/assertion`, reqPayload)

    if (isErr(res)) {
      if (res.code === 'host_unknown' || res.code === 'host_unavailable') {
        this.companyMeta.delete(companyId)
      }

      return res
    }

    const parsed = CompanyWorkMintResponseSchema.safeParse(res.value)

    if (!parsed.success) {
      return err('unavailable')
    }

    const claims = decodeCompanyWorkJwtClaims(parsed.data.assertion)
    const now = Math.floor(this.now() / 1000)
    const existing = this.companyMeta.get(companyId)

    if (
      !claims ||
      claims.purpose !== 'read' ||
      claims.exp <= now || claims.iat > now + COMPANY_WORK_LIMITS.readIatFutureSkewMaxSeconds ||
      claims.client.kind !== 'desktop' || claims.client.jkt !== identityKeyId ||
      existing?.designationId !== designationId ||
      (existing.viewerRef !== null && claims.sub !== existing.viewerRef) ||
      claims.company !== companyId ||
      claims.designation.id !== designationId ||
      claims.client.id !== device.deviceServiceId ||
      claims.client.epoch !== device.enrollmentEpoch
    ) {
      return err('unavailable')
    }

    const cached: CachedAssertion = {
      designationId,
      assertion: parsed.data.assertion,
      claims,
      expiresAt: parsed.data.expiresAt,
      endpoint: parsed.data.endpoint
    }
    this.assertionCache.set(companyId, cached)
    this.companyMeta.set(companyId, {
      designationId,
      homeId: existing.homeId,
      viewerRef: claims.sub
    })

    return ok(cached)
  }

  private async fetchWireSummary(companyId: string) {
    const res = await this.platformJsonRequest('GET', `/companies/${companyId}/work`)

    if (isErr(res)) {
      return res
    }

    const parsed = CompanyWorkSummaryResponseSchema.safeParse(res.value)

    if (!parsed.success || parsed.data.companyId !== companyId) {
      return err<never>('unavailable')
    }

    return ok(parsed.data)
  }

  private async platformJsonRequest(
    method: 'GET' | 'POST',
    relativePath: string,
    body?: unknown
  ): Promise<CompanyWorkTeammateResult<unknown>> {
    if (!this.current()) {return err('session_expired')}
    const base = this.options.platformResourceUrl()?.replace(/\/+$/u, '')

    if (!base) {
      return err('unavailable')
    }

    const url = `${base}${relativePath}`
    const send = (token: string) =>
      this.fetchImpl(url, {
        method,
        credentials: 'omit',
        redirect: 'error',
        headers: {
          accept: 'application/json',
          authorization: `Bearer ${token}`,
          [COMPANY_WORK_CONTRACT_HEADER]: COMPANY_WORK_CONTRACT_HEADER_VALUE,
          ...(body !== undefined ? { 'content-type': 'application/json' } : {})
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.any([this.abort.signal, AbortSignal.timeout(this.timeoutMs)])
      })

    let token: string

    try {
      token = await this.options.bearer()
    } catch {
      return err('session_expired')
    }

    let response: Response

    try {
      if (!this.current()) {return err('session_expired')}
      response = await send(token)
    } catch {
      return err('offline')
    }

    if (response.status === 401) {
      await response.body?.cancel().catch(() => undefined)

      try {
        if (!this.current()) {return err('session_expired')}
        const refreshed = await this.options.bearer({ forceRefresh: true, refused: token })
        if (!this.current()) {return err('session_expired')}
        response = await send(refreshed)
      } catch {
        return err('session_expired')
      }
    }

    const rawText = await response.text().catch(() => null)
    let parsedJson: unknown = null

    if (rawText !== null && rawText.trim().length > 0) {
      try {
        parsedJson = JSON.parse(rawText) as unknown
      } catch {
        parsedJson = null
      }
    }

    if (!response.ok) {
      return err(mapPlatformRefusalToTeammateError(response.status, parsedJson))
    }

    if (parsedJson === null) {
      return err('unavailable')
    }

    return ok(parsedJson)
  }

  private async doorJsonRequest(
    minted: CachedAssertion,
    method: 'GET' | 'POST',
    path: string,
    options?: { body?: unknown; maxBodyBytes?: number }
  ): Promise<CompanyWorkTeammateResult<unknown>> {
    if (!this.current()) {return err('session_expired')}
    const url = `${minted.endpoint.replace(/\/+$/u, '')}${path}`

    let response: Response

    try {
      response = await this.fetchImpl(url, {
        method,
        credentials: 'omit',
        redirect: 'error',
        headers: {
          accept: 'application/json',
          authorization: `${COMPANY_WORK_AUTH_SCHEME} ${minted.assertion}`,
          [COMPANY_WORK_CONTRACT_HEADER]: COMPANY_WORK_CONTRACT_HEADER_VALUE,
          ...(options?.body !== undefined ? { 'content-type': 'application/json' } : {})
        },
        ...(options?.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
        signal: AbortSignal.any([this.abort.signal, AbortSignal.timeout(this.timeoutMs)])
      })
    } catch {
      return err('offline')
    }

    const bounded = await readBoundedText(response, options?.maxBodyBytes ?? MAX_DOOR_BODY_BYTES)
    if (isErr(bounded)) {return err(bounded.code)}

    if (!response.ok) {
      const errorText = bounded.text
      let parsedErr: unknown = null

      if (errorText.trim().length > 0) {
        try {
          parsedErr = JSON.parse(errorText) as unknown
        } catch {
          parsedErr = null
        }
      }

      return err(mapDoorRefusalToTeammateError(response.status, parsedErr))
    }

    try {
      return ok(JSON.parse(bounded.text) as unknown)
    } catch {
      return err('unavailable')
    }
  }
}

/** Convenience helper to verify `clientRequestId` / generate UUIDs in tests or callers. */
export function newCompanyWorkClientRequestId(): string {
  return randomUUID()
}
