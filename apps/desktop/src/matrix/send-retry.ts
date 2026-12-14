import {
  calculateRetryBackoff,
  ConnectionError,
  EventStatus,
  EventType,
  HTTPError,
  M_POLL_START,
  MatrixError,
  type MatrixEvent,
  RelationType,
  type Room,
  TokenRefreshError,
  TokenRefreshLogoutError
} from 'matrix-js-sdk'

import type { MatrixSnapshot } from '../../shared/matrix'
import {
  type MatrixSendDiagnosticErrcode,
  type MatrixSendDiagnosticErrorKind,
  type MatrixSendDiagnosticEventStatus,
  type MatrixSendDiagnosticPhase,
  sanitizeMatrixSendErrcode,
  sanitizeMatrixSendHttpStatus
} from '../../shared/matrix-send-failure'
import { isVoiceTranscriptNoticeContent } from '../../shared/matrix-voice-transcript'
import { isWorkLearningProtocolEvent } from '../../shared/work-question'

/**
 * Fast bounded automatic retry delays (ms) for transient `ConnectionError`s
 * (e.g. Chromium stale HTTP/2 socket / Cloudflare edge reset / Wi-Fi blip).
 * matrix-js-sdk's default `MatrixScheduler.RETRY_BACKOFF_RATELIMIT` passes
 * `retryConnectionError = false`, which fails immediately on attempt 1 with
 * zero retries. 3 fast retries (150ms -> 450ms -> 900ms = 1.5s total) recover
 * transient drops invisibly while still failing fast well inside the 30s IPC
 * command timeout when genuinely unreachable.
 */
export const MATRIX_SEND_CONNECTION_BACKOFFS_MS = [150, 450, 900] as const

/** Per-attempt HTTP deadline for room `/send/` and `/redact/` writes. */
export const MATRIX_SEND_REQUEST_TIMEOUT_MS = 10_000

/**
 * Total send + retry deadline budget, kept strictly below `MATRIX_SDK_COMMAND_TIMEOUT_MS`
 * (30s) so even back-to-back stalled `/send/` PUTs settle deterministically into
 * `EventStatus.NOT_SENT` before the IPC command times out.
 */
export const MATRIX_SEND_RETRY_BUDGET_MS = 22_000

/** Cap non-connection retries (5xx / 429 / token refresh) so total wait stays well
 * below `MATRIX_SDK_COMMAND_TIMEOUT_MS` (30s) and never desyncs with a timeout. */
const MAX_SERVER_RETRIES = 3
const MAX_SERVER_BACKOFF_MS = 5_000
const MAX_RATELIMIT_BACKOFF_MS = 8_000

export interface MatrixSendRetryContext {
  stopped: boolean
  state: MatrixSnapshot['state']
  online?: boolean
  connectionBackoffsMs?: readonly number[]
  /** Milliseconds elapsed since this send attempt sequence started. */
  elapsedMs?: number
  /** Maximum worst-case total time budget (ms) including the next attempt's timeout. */
  retryBudgetMs?: number
  /** Per-attempt HTTP request timeout (ms). */
  attemptTimeoutMs?: number
}

/**
 * Per-event retry algorithm for `MatrixScheduler`.
 * - Stops immediately when stopped, offline, or browser reports `navigator.onLine === false`.
 * - Auto-retries transient `ConnectionError` with short bounded backoff before marking `NOT_SENT`.
 * - Bounds 5xx/429/transient retries and enforces total retry budget so every failure
 *   settles cleanly well before the 30s IPC deadline.
 */
export function matrixSendRetryBackoff(
  attempts: number,
  error: unknown,
  context: MatrixSendRetryContext
): number {
  if (context.stopped || context.state === 'offline' || context.online === false) {
    return -1
  }

  let delay: number

  if (error instanceof ConnectionError) {
    const schedule = context.connectionBackoffsMs ?? MATRIX_SEND_CONNECTION_BACKOFFS_MS
    const next = schedule[attempts - 1]

    delay = typeof next === 'number' && next >= 0 ? next : -1
  } else {
    if (attempts > MAX_SERVER_RETRIES) {
      return -1
    }

    const backoff = calculateRetryBackoff(error as Error, attempts, false)

    if (backoff < 0) {
      return -1
    }

    const rateLimited =
      (error instanceof MatrixError && (error.httpStatus === 429 || error.errcode === 'M_LIMIT_EXCEEDED')) ||
      (error instanceof HTTPError && error.httpStatus === 429)

    delay = Math.min(backoff, rateLimited ? MAX_RATELIMIT_BACKOFF_MS : MAX_SERVER_BACKOFF_MS)
  }

  if (delay < 0) {
    return -1
  }

  if (typeof context.elapsedMs === 'number') {
    const budgetMs = context.retryBudgetMs ?? MATRIX_SEND_RETRY_BUDGET_MS
    const attemptTimeoutMs = context.attemptTimeoutMs ?? MATRIX_SEND_REQUEST_TIMEOUT_MS

    if (context.elapsedMs >= budgetMs || context.elapsedMs + delay + attemptTimeoutMs > budgetMs) {
      return -1
    }
  }

  return delay
}

/**
 * Clamp the per-attempt HTTP timeout to the remaining wall-clock retry budget so a send
 * that waited behind an earlier slow message settles cleanly before the 30s IPC deadline.
 * Returns `0` when the budget is already exhausted (fail fast without dispatching a hung PUT).
 */
export function matrixSendAttemptTimeoutMs(
  elapsedMs: number,
  options: { retryBudgetMs?: number; attemptTimeoutMs?: number } = {}
): number {
  const budgetMs = options.retryBudgetMs ?? MATRIX_SEND_RETRY_BUDGET_MS
  const attemptTimeoutMs = options.attemptTimeoutMs ?? MATRIX_SEND_REQUEST_TIMEOUT_MS
  const remainingMs = budgetMs - Math.max(0, elapsedMs)

  if (remainingMs <= 0) {
    return 0
  }

  return Math.min(attemptTimeoutMs, remainingMs)
}

/**
 * matrix-js-sdk's `Room.addPendingEvent` marks a new event `NOT_SENT` synchronously
 * and `sendCompleteEvent` rejects with this message whenever ANY older event in
 * `room.pendingEventList` is still `NOT_SENT`.
 */
export function isBlockedByUnsentError(error: unknown): boolean {
  return error instanceof Error && error.message === 'Event blocked by other events not yet sent'
}

/**
 * Whether a detached pending event has a user-visible message bubble with `Try now`
 * and `Delete`. Any other `NOT_SENT` event (edits, reactions, redactions, poll votes,
 * work-learning protocol events, non-message events) has no UI to retry or discard
 * from and would otherwise poison the room's pending queue forever.
 */
export function isRetryablePendingBubbleEvent(event: MatrixEvent, ownUserId: string | null): boolean {
  if (!ownUserId || event.getSender() !== ownUserId || !event.getId()?.startsWith('~')) {
    return false
  }

  if (event.isRelation(RelationType.Replace)) {
    return false
  }

  const eventType = event.getType()

  if (eventType === EventType.RoomMessage) {
    const original = event.getOriginalContent()

    return !isWorkLearningProtocolEvent(original) && !isVoiceTranscriptNoticeContent(original)
  }

  if (eventType === EventType.Sticker || (eventType !== undefined && M_POLL_START.matches(eventType))) {
    return true
  }

  // An encrypted pending event whose plaintext is unavailable keeps its bubble; if its
  // clear event is known to be a hidden/non-bubble event it was already filtered above.
  return eventType === EventType.RoomMessageEncrypted
}

/** Extract the transaction ID embedded in a matrix-js-sdk detached local event ID (`~${roomId}:${txnId}`). */
export function txnIdFromLocalEventId(roomId: string, eventId: string): string | undefined {
  const prefix = `~${roomId}:`

  if (!eventId.startsWith(prefix)) {
    return undefined
  }

  const txnId = eventId.slice(prefix.length)

  return txnId.length > 0 ? txnId : undefined
}

/** Find a server-confirmed (`$...`) event in this room matching `txnId` for `ownUserId`. */
export function findDeliveredEventForTxn(
  room: Room,
  txnId: string,
  ownUserId: string
): MatrixEvent | undefined {
  const mapped = room.getEventForTxnId(txnId)

  if (
    mapped &&
    mapped.getSender() === ownUserId &&
    mapped.getId()?.startsWith('$') &&
    (mapped.status === null || mapped.status === EventStatus.SENT)
  ) {
    return mapped
  }

  const matches = (event: MatrixEvent): boolean =>
    event.getSender() === ownUserId &&
    Boolean(event.getId()?.startsWith('$')) &&
    (event.status === null || event.status === EventStatus.SENT) &&
    (event.getUnsigned()?.transaction_id === txnId || event.getTxnId() === txnId)

  const liveMatch = room.getLiveTimeline().getEvents().find(matches)

  if (liveMatch) {
    return liveMatch
  }

  for (const thread of room.getThreads?.() ?? []) {
    const threadMatch = thread.events.find(matches)

    if (threadMatch) {
      return threadMatch
    }
  }

  return undefined
}

export function matrixSendEventStatus(event: MatrixEvent | null | undefined): MatrixSendDiagnosticEventStatus {
  if (!event) {
    return 'missing'
  }

  switch (event.status) {
    case EventStatus.SENDING:
      return 'sending'

    case EventStatus.QUEUED:
      return 'queued'

    case EventStatus.ENCRYPTING:
      return 'encrypting'

    case EventStatus.NOT_SENT:
      return 'not_sent'

    case EventStatus.SENT:
      return 'sent'

    case EventStatus.CANCELLED:
      return 'cancelled'

    case null:
    case undefined:
      return 'null'

    default:
      return 'null'
  }
}

export function classifyMatrixSendFailure(
  error: unknown,
  fallbackPhase: MatrixSendDiagnosticPhase = 'unknown',
  event?: MatrixEvent | null
): {
  phase: MatrixSendDiagnosticPhase
  errorKind: MatrixSendDiagnosticErrorKind
  httpStatus?: number
  errcode?: MatrixSendDiagnosticErrcode
} {
  const raw = error as {
    name?: unknown
    message?: unknown
    httpStatus?: unknown
    errcode?: unknown
    data?: { errcode?: unknown }
    cause?: unknown
  } | null

  const httpStatus = sanitizeMatrixSendHttpStatus(raw?.httpStatus)
  const errcode = sanitizeMatrixSendErrcode(raw?.errcode ?? raw?.data?.errcode)

  if (error instanceof ConnectionError) {
    const causeName = (error.cause as { name?: unknown } | undefined)?.name

    return {
      phase: 'http',
      errorKind: causeName === 'TimeoutError' || /\btimed? ?out\b/i.test(error.message) ? 'timeout' : 'connection'
    }
  }

  if (error instanceof TokenRefreshLogoutError) {
    return { phase: 'http', errorKind: 'token_logout', ...(httpStatus !== undefined ? { httpStatus } : {}), ...(errcode !== undefined ? { errcode } : {}) }
  }

  if (error instanceof TokenRefreshError) {
    return { phase: 'http', errorKind: 'token_refresh', ...(httpStatus !== undefined ? { httpStatus } : {}), ...(errcode !== undefined ? { errcode } : {}) }
  }

  if (error instanceof MatrixError) {
    return { phase: 'http', errorKind: 'matrix_error', ...(httpStatus !== undefined ? { httpStatus } : {}), ...(errcode !== undefined ? { errcode } : {}) }
  }

  if (error instanceof HTTPError) {
    return { phase: 'http', errorKind: 'http_error', ...(httpStatus !== undefined ? { httpStatus } : {}), ...(errcode !== undefined ? { errcode } : {}) }
  }

  if (isBlockedByUnsentError(error)) {
    return { phase: 'scheduler', errorKind: 'blocked' }
  }

  const message = error instanceof Error ? error.message : typeof raw?.message === 'string' ? raw.message : undefined

  if (message === 'matrix_offline' || message === 'matrix_sdk_stopped') {
    return { phase: fallbackPhase === 'unknown' ? 'precheck' : fallbackPhase, errorKind: 'offline' }
  }

  const name = error instanceof Error ? error.name : typeof raw?.name === 'string' ? raw.name : undefined

  if (name === 'TimeoutError') {
    return {
      phase: 'http',
      errorKind: 'timeout',
      ...(httpStatus !== undefined ? { httpStatus } : {}),
      ...(errcode !== undefined ? { errcode } : {})
    }
  }

  if (name === 'AbortError') {
    return {
      phase: 'http',
      errorKind: 'abort',
      ...(httpStatus !== undefined ? { httpStatus } : {}),
      ...(errcode !== undefined ? { errcode } : {})
    }
  }

  if (name === 'QuotaExceededError') {
    return { phase: 'store', errorKind: 'storage' }
  }

  if (event?.status === EventStatus.ENCRYPTING || fallbackPhase === 'encrypt') {
    return {
      phase: 'encrypt',
      errorKind: 'crypto',
      ...(httpStatus !== undefined ? { httpStatus } : {}),
      ...(errcode !== undefined ? { errcode } : {})
    }
  }

  return {
    phase: fallbackPhase,
    errorKind: 'unknown',
    ...(httpStatus !== undefined ? { httpStatus } : {}),
    ...(errcode !== undefined ? { errcode } : {})
  }
}
