/**
 * The Mac's calls to the platform's `atum.agent-home/2.1` routes (atum-platform PR #653,
 * `apps/shell/src/lib/matrix-agent-home.ts`):
 *
 *   GET  /api/matrix/v1/agents/{agent}/home              the placement record
 *   POST …/home/moves        { operation: request | commit | abort | supersede }   the owner's move
 *   POST …/home/drain        a signed DrainAck from the source executor
 *   POST …/home/checkpoints  a signed CheckpointReserve / CheckpointCommit
 *   POST …/home/readiness    a signed ReadinessReport
 *   POST …/home/publications a signed MatrixPublicationEnqueue plus the exact event bytes (atum-platform PR #658)
 *
 * Every call carries the main-process bearer (`account.s1Request`, never the renderer), the exact
 * `Atum-Agent-Home-Wire: 2.1` header, `Content-Type: application/json` exactly (the Shell refuses a
 * charset suffix), no cookie, no query, and is bounded in time and size. Expected platform answers are
 * values, never exceptions: `unsupported` (no such route yet, the capability check), `refused` (a
 * 403 `{outcome:"refused", reason}` from the authority check), `conflict` (a 409: stale CAS, busy, not
 * the active move), `unauthorized` (a 401), `invalid` (a 400, or an answer that is not the contract's)
 * and `unavailable` (the rest). Nothing here retries; the caller re-reads the placement and decides.
 */
import { readDomainJson } from '../domain'

import {
  AGENT_HOME_WIRE_HEADER,
  AGENT_HOME_WIRE_VERSION,
  type CheckpointCommitOutcome,
  type CheckpointReserveOutcome,
  type DrainAckOutcome,
  type ExecutorSignedMeta,
  type HomeAuthorityFence,
  type HomePlacement,
  type HomeReadinessObservation,
  type HomeReadinessReport,
  type HomeRefusalReason,
  isUuid,
  type MoveAbortOutcome,
  type MoveCommitOutcome,
  type MoveRequestOutcome,
  parseCheckpointCommitResult,
  parseCheckpointReserveResult,
  parseDrainAckResult,
  parseMoveAbortResult,
  parseMoveCommitResult,
  parseMoveRequestResult,
  parsePlacement,
  parseReadinessObservation,
  parseRefusal
} from './contract'

export type HomePlatformFailure =
  /** The platform has no such route (404/405/501) or has it switched off (503 `not_configured`). */
  | { ok: false; kind: 'unsupported'; status: number }
  /** 401: the bearer, or the signed frame's window, is not accepted. */
  | { ok: false; kind: 'unauthorized'; status: number }
  /** 403 with the authority check's closed reason. */
  | { ok: false; kind: 'refused'; reason: HomeRefusalReason; status: number }
  /** 403 without one: not the owner's agent, or the home is erased. */
  | { ok: false; kind: 'forbidden'; status: number }
  /** 409: a stale epoch or revision, a busy reservation, a move that is not the active one. */
  | { ok: false; kind: 'conflict'; status: number }
  /**
   * 409 `details.reason: "agent_home_publication_in_flight"`, exactly: a move commit (or an erase) met a publication the
   * worker is sending right now. Retryable: the lease ends in about 45 seconds. Never forced and never sent around.
   */
  | { ok: false; kind: 'publication_in_flight'; status: number }
  /** 400, or an answer that is not what the contract says. */
  | { ok: false; kind: 'invalid'; status: number }
  | { ok: false; kind: 'unavailable'; status: number }

export type HomePlatformResult<T> = { ok: true; value: T } | HomePlatformFailure

export interface DrainAckBody {
  meta: ExecutorSignedMeta
  moveId: string
  fence: HomeAuthorityFence
  result: 'quiesced' | 'timed_out' | 'unreachable'
}

export interface CheckpointReserveBody {
  operation: 'reserve'
  meta: ExecutorSignedMeta
  checkpointId: string
  expectedPlacementRevision: number
  fence: HomeAuthorityFence
}

export interface CheckpointCommitBody {
  operation: 'commit'
  meta: ExecutorSignedMeta
  checkpointId: string
  generation: number
  parentGeneration: number
  expectedHomeEpoch: number
  expectedPlacementRevision: number
  manifestSha256: string
  uploadVerified: boolean
  fence: HomeAuthorityFence
}

export interface MoveRequestInput {
  moveId: string
  idempotencyKey: string
  target: { kind: 'mac'; deviceServiceId: string }
  expectedHomeEpoch: number
  expectedPlacementRevision: number
}

export interface MoveCasInput {
  moveId: string
  idempotencyKey: string
  expectedHomeEpoch: number
  expectedPlacementRevision: number
}

export interface MoveAbortInput extends MoveCasInput {
  reason: 'drain_failed' | 'target_unavailable' | 'owner_cancelled' | 'sleep_budget_elapsed'
}

/** What the rest of the Mac depends on: the stub platform in tests and the Shell in the app both give this. */
export interface HomePlatform {
  readPlacement(agent: string, signal: AbortSignal): Promise<HomePlatformResult<HomePlacement>>
  requestMove(agent: string, input: MoveRequestInput, signal: AbortSignal): Promise<HomePlatformResult<MoveRequestOutcome>>
  commitMove(agent: string, input: MoveCasInput, signal: AbortSignal): Promise<HomePlatformResult<MoveCommitOutcome>>
  abortMove(agent: string, input: MoveAbortInput, signal: AbortSignal): Promise<HomePlatformResult<MoveAbortOutcome>>
  ackDrain(agent: string, body: DrainAckBody, signal: AbortSignal): Promise<HomePlatformResult<DrainAckOutcome>>
  reserveCheckpoint(agent: string, body: CheckpointReserveBody, signal: AbortSignal): Promise<HomePlatformResult<CheckpointReserveOutcome>>
  commitCheckpoint(agent: string, body: CheckpointCommitBody, signal: AbortSignal): Promise<HomePlatformResult<CheckpointCommitOutcome>>
  reportReadiness(agent: string, body: HomeReadinessReport, signal: AbortSignal): Promise<HomePlatformResult<HomeReadinessObservation>>
}

const RESPONSE_LIMIT_BYTES = 64 * 1024
const CALL_TIMEOUT_MS = 20_000

export interface ShellHomeTransportOptions {
  /** `account.s1Request`: runs `send` with a live bearer and the S1 resource base URL. */
  request<T>(send: (accessToken: string, resource: string) => Promise<T>, signal: AbortSignal): Promise<T>
  /** Test seam: the stub platform's fetch. */
  fetch?: typeof fetch
  timeoutMs?: number
}

export type ShellHomePlatformOptions = ShellHomeTransportOptions

export type ShellHomeJsonResponse =
  | { ok: true; status: number; json: boolean; value: unknown; retryAfter: string | null }
  | { ok: false; kind: 'unauthorized' | 'invalid' | 'unavailable'; status: number }

/** Shared S1 JSON transport for `atum.agent-home/2.1` routes (placement, drain, checkpoints, readiness, key, archive). */
export async function shellHomeJsonCall(
  options: ShellHomeTransportOptions,
  agent: string,
  suffix: string,
  body: unknown | undefined,
  signal: AbortSignal,
  timeoutMs = options.timeoutMs ?? CALL_TIMEOUT_MS
): Promise<ShellHomeJsonResponse> {
  const bounded = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
  let status = 0

  try {
    const response = await options.request(async (accessToken, resource) => {
      bounded.throwIfAborted()

      return (options.fetch ?? fetch)(`${resource}/agents/${encodeURIComponent(agent)}/home${suffix}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/json',
          [AGENT_HOME_WIRE_HEADER]: AGENT_HOME_WIRE_VERSION,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        signal: bounded
      })
    }, bounded)

    status = response.status
    const retryAfter = response.headers.get('retry-after')
    const json = Boolean(response.headers.get('content-type')?.startsWith('application/json'))

    if (!json) {
      // A route that is not there answers with its framework's page, not JSON.
      await response.body?.cancel().catch(() => {})

      return { ok: true, status, json: false, value: undefined, retryAfter }
    }

    try {
      const value = await readDomainJson(response, RESPONSE_LIMIT_BYTES)

      return { ok: true, status, json: true, value, retryAfter }
    } catch {
      return { ok: false, kind: 'invalid', status }
    }
  } catch (error) {
    if (error instanceof Error && error.message === 'matrix_s1_authentication') {
      return { ok: false, kind: 'unauthorized', status: 401 }
    }

    return { ok: false, kind: 'unavailable', status }
  }
}

export class ShellHomePlatform implements HomePlatform {
  constructor(private readonly options: ShellHomePlatformOptions) {}

  private async call<T>(
    agent: string,
    suffix: '' | '/moves' | '/drain' | '/checkpoints' | '/readiness',
    body: unknown | undefined,
    signal: AbortSignal,
    parse: (value: unknown) => T | null
  ): Promise<HomePlatformResult<T>> {
    if (!isUuid(agent)) {
      return { ok: false, kind: 'invalid', status: 0 }
    }

    const res = await shellHomeJsonCall(this.options, agent, suffix, body, signal)

    if (res.ok === false) {
      return res
    }

    return interpret(res.status, res.value, parse)
  }

  readPlacement(agent: string, signal: AbortSignal) {
    return this.call(agent, '', undefined, signal, value => {
      const placement = parsePlacement(value)

      return placement && placement.agentPrincipal === agent ? placement : null
    })
  }

  requestMove(agent: string, input: MoveRequestInput, signal: AbortSignal) {
    return this.call(agent, '/moves', { operation: 'request', intent: 'manual', ...input }, signal, value =>
      parseMoveRequestResult(value, agent)
    )
  }

  commitMove(agent: string, input: MoveCasInput, signal: AbortSignal) {
    return this.call(agent, '/moves', { operation: 'commit', ...input }, signal, value => parseMoveCommitResult(value, agent))
  }

  abortMove(agent: string, input: MoveAbortInput, signal: AbortSignal) {
    return this.call(agent, '/moves', { operation: 'abort', ...input }, signal, parseMoveAbortResult)
  }

  ackDrain(agent: string, body: DrainAckBody, signal: AbortSignal) {
    return this.call(agent, '/drain', body, signal, parseDrainAckResult)
  }

  reserveCheckpoint(agent: string, body: CheckpointReserveBody, signal: AbortSignal) {
    return this.call(agent, '/checkpoints', body, signal, parseCheckpointReserveResult)
  }

  commitCheckpoint(agent: string, body: CheckpointCommitBody, signal: AbortSignal) {
    return this.call(agent, '/checkpoints', body, signal, parseCheckpointCommitResult)
  }

  reportReadiness(agent: string, body: HomeReadinessReport, signal: AbortSignal) {
    return this.call(agent, '/readiness', body, signal, parseReadinessObservation)
  }
}

/**
 * The authority check's closed reason, from either place the platform puts it: the SQL authority
 * check answers `{outcome:"refused", reason}` (403), and the Shell's own admission (signature window,
 * placement location, pinned key, signature) throws a closed reason into `{error, details:{reason}}`.
 */
export function refusalReason(value: unknown): HomeRefusalReason | null {
  const direct = parseRefusal(value)

  if (direct) {
    return direct.reason
  }

  const details = value && typeof value === 'object' ? (value as { details?: unknown }).details : undefined
  const reason = details && typeof details === 'object' ? (details as { reason?: unknown }).reason : undefined
  const named = parseRefusal({ outcome: 'refused', reason })

  return named ? named.reason : null
}

/** The 409 reason when a move commit meets a publication in flight. */
export const PUBLICATION_IN_FLIGHT = 'agent_home_publication_in_flight'

/** `details.reason` of a Shell error body, when it is a string. */
export function detailReason(value: unknown): string | null {
  const details = value && typeof value === 'object' ? (value as { details?: unknown }).details : undefined
  const reason = details && typeof details === 'object' ? (details as { reason?: unknown }).reason : undefined

  return typeof reason === 'string' ? reason : null
}

/** What an HTTP answer means. Pure, so the status table is tested without a network. */
export function interpret<T>(
  status: number,
  value: unknown,
  parse: (value: unknown) => T | null
): HomePlatformResult<T> {
  if (status === 200) {
    const parsed = parse(value)

    return parsed === null ? { ok: false, kind: 'invalid', status } : { ok: true, value: parsed }
  }

  const reason = status === 400 || status === 401 || status === 403 ? refusalReason(value) : null

  if (reason) {
    return { ok: false, kind: 'refused', reason, status }
  }

  if (status === 401) {
    return { ok: false, kind: 'unauthorized', status }
  }

  if (status === 403) {
    return { ok: false, kind: 'forbidden', status }
  }

  if (status === 404 || status === 405 || status === 501) {
    return { ok: false, kind: 'unsupported', status }
  }

  if (status === 409) {
    return detailReason(value) === PUBLICATION_IN_FLIGHT
      ? { ok: false, kind: 'publication_in_flight', status }
      : { ok: false, kind: 'conflict', status }
  }

  if (status === 400) {
    return { ok: false, kind: 'invalid', status }
  }

  if (status === 503) {
    // The route exists in the build but is switched off for this deployment.
    return detailReason(value) === 'not_configured'
      ? { ok: false, kind: 'unsupported', status }
      : { ok: false, kind: 'unavailable', status }
  }

  return { ok: false, kind: 'unavailable', status }
}
