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
  type MatrixSendDiagnosticEventStatus,
  type MatrixSendDiagnosticPhase,
  sanitizeMatrixSendErrcode,
  sanitizeMatrixSendErrorKind,
  sanitizeMatrixSendHttpStatus
} from '../../shared/matrix-send-failure'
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
}

/**
 * Per-event retry algorithm for `MatrixScheduler`.
 * - Stops immediately when stopped, offline, or browser reports `navigator.onLine === false`.
 * - Auto-retries transient `ConnectionError` with short bounded backoff before marking `NOT_SENT`.
 * - Bounds 5xx/429/transient retries so every failure settles cleanly before the 30s IPC deadline.
 */
export function matrixSendRetryBackoff(
  attempts: number,
  error: unknown,
  context: MatrixSendRetryContext
): number {
  if (context.stopped || context.state === 'offline' || context.online === false) {
    return -1
  }

  if (error instanceof ConnectionError) {
    const schedule = context.connectionBackoffsMs ?? MATRIX_SEND_CONNECTION_BACKOFFS_MS
    const delay = schedule[attempts - 1]

    return typeof delay === 'number' && delay >= 0 ? delay : -1
  }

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

  return Math.min(backoff, rateLimited ? MAX_RATELIMIT_BACKOFF_MS : MAX_SERVER_BACKOFF_MS)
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
    return !isWorkLearningProtocolEvent(event.getOriginalContent())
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
  errorKind: string
  httpStatus?: number
  errcode?: string
} {
  const raw = error as {
    name?: unknown
    httpStatus?: unknown
    errcode?: unknown
    data?: { errcode?: unknown }
    cause?: unknown
  } | null

  const httpStatus = sanitizeMatrixSendHttpStatus(raw?.httpStatus)
  const errcode = sanitizeMatrixSendErrcode(raw?.errcode ?? raw?.data?.errcode)

  if (error instanceof ConnectionError) {
    return {
      phase: 'http',
      errorKind: 'ConnectionError'
    }
  }

  if (error instanceof TokenRefreshLogoutError) {
    return { phase: 'http', errorKind: 'TokenRefreshLogoutError', httpStatus, errcode }
  }

  if (error instanceof TokenRefreshError) {
    return { phase: 'http', errorKind: 'TokenRefreshError', httpStatus, errcode }
  }

  if (error instanceof MatrixError) {
    return { phase: 'http', errorKind: 'MatrixError', httpStatus, errcode }
  }

  if (error instanceof HTTPError) {
    return { phase: 'http', errorKind: 'HTTPError', httpStatus, errcode }
  }

  if (isBlockedByUnsentError(error)) {
    return { phase: 'scheduler', errorKind: 'BlockedByUnsentEvent' }
  }

  const name = error instanceof Error ? error.name : undefined

  if (name === 'AbortError' || name === 'TimeoutError') {
    return { phase: 'http', errorKind: sanitizeMatrixSendErrorKind(name), httpStatus, errcode }
  }

  if (name === 'QuotaExceededError') {
    return { phase: 'store', errorKind: 'QuotaExceededError' }
  }

  if (event?.status === EventStatus.ENCRYPTING) {
    return { phase: 'encrypt', errorKind: sanitizeMatrixSendErrorKind(name), httpStatus, errcode }
  }

  return {
    phase: fallbackPhase,
    errorKind: sanitizeMatrixSendErrorKind(name),
    ...(httpStatus !== undefined ? { httpStatus } : {}),
    ...(errcode !== undefined ? { errcode } : {})
  }
}
