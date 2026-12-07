/**
 * Privacy-safe diagnostics for Matrix send/resend failures and auto-recoveries.
 * Every field is a closed enum or validated protocol scalar — NEVER message body,
 * room name, user ID, URL, token, or raw error text. Main hashes `roomId` before
 * writing to `main.log` (`electron/matrix/send-failure-log.ts`).
 */

export const MATRIX_SEND_DIAGNOSTIC_OPERATIONS = [
  'send',
  'resend',
  'attach',
  'company_file_send'
] as const

export type MatrixSendDiagnosticOperation = (typeof MATRIX_SEND_DIAGNOSTIC_OPERATIONS)[number]

export const MATRIX_SEND_DIAGNOSTIC_PHASES = [
  'precheck',
  'trust',
  'encrypt',
  'scheduler',
  'http',
  'store',
  'unknown'
] as const

export type MatrixSendDiagnosticPhase = (typeof MATRIX_SEND_DIAGNOSTIC_PHASES)[number]

export const MATRIX_SEND_DIAGNOSTIC_OUTCOMES = [
  'failed_pending',
  'failed_transient',
  'failed_terminal',
  'recovered_auto_retry',
  'recovered_already_delivered',
  'recovered_unblocked'
] as const

export type MatrixSendDiagnosticOutcome = (typeof MATRIX_SEND_DIAGNOSTIC_OUTCOMES)[number]

export const MATRIX_SEND_DIAGNOSTIC_EVENT_STATUSES = [
  'sending',
  'queued',
  'encrypting',
  'not_sent',
  'sent',
  'cancelled',
  'null',
  'missing'
] as const

export type MatrixSendDiagnosticEventStatus = (typeof MATRIX_SEND_DIAGNOSTIC_EVENT_STATUSES)[number]

export const MATRIX_SEND_DIAGNOSTIC_ERROR_KINDS = [
  'none',
  'connection',
  'matrix_error',
  'http_error',
  'token_refresh',
  'token_logout',
  'timeout',
  'abort',
  'crypto',
  'storage',
  'offline',
  'blocked',
  'unknown'
] as const

export type MatrixSendDiagnosticErrorKind = (typeof MATRIX_SEND_DIAGNOSTIC_ERROR_KINDS)[number]

export const MATRIX_SEND_DIAGNOSTIC_CODES = [
  'none',
  'matrix_offline',
  'matrix_not_ready',
  'matrix_sdk_stopped',
  'matrix_signed_out',
  'matrix_refresh_unavailable',
  'matrix_room_missing',
  'matrix_membership_required',
  'matrix_send_failed',
  'matrix_send_pending',
  'matrix_send_failed_pending',
  'matrix_send_connection_failed',
  'matrix_send_server_limit',
  'matrix_unsent_message_changed',
  'matrix_operation_failed',
  'matrix_file_invalid',
  'matrix_file_unavailable',
  'matrix_encrypted_room_required',
  'matrix_device_isolation_invalid',
  'matrix_device_isolation_pending',
  'matrix_device_isolation_stale',
  'matrix_device_isolation_unavailable',
  'matrix_founder_unready',
  'matrix_founder_recipient_unready',
  'matrix_notes_self_stale',
  'matrix_notes_self_create_unconfirmed',
  'matrix_notes_self_uncertain',
  'matrix_notes_self_quarantined',
  'matrix_notes_self_readonly',
  'matrix_notes_self_offline',
  'matrix_notes_self_company_invalid',
  'matrix_notes_self_unavailable',
  'matrix_company_room_required',
  'matrix_company_room_conflict',
  'matrix_company_ai_unavailable',
  'matrix_private_assistant_room_required',
  'matrix_retired_agent_room_required',
  'matrix_group_room_required',
  'matrix_conversation_unavailable',
  'matrix_command_invalid',
  'unknown'
] as const

export type MatrixSendDiagnosticCode = (typeof MATRIX_SEND_DIAGNOSTIC_CODES)[number]

export const MATRIX_SEND_DIAGNOSTIC_ERRCODES = [
  'M_FORBIDDEN',
  'M_UNKNOWN_TOKEN',
  'M_MISSING_TOKEN',
  'M_USER_LOCKED',
  'M_USER_SUSPENDED',
  'M_BAD_JSON',
  'M_NOT_JSON',
  'M_NOT_FOUND',
  'M_LIMIT_EXCEEDED',
  'M_UNRECOGNIZED',
  'M_UNKNOWN',
  'M_UNAUTHORIZED',
  'M_USER_DEACTIVATED',
  'M_TOO_LARGE',
  'M_CONSENT_NOT_GIVEN',
  'M_RESOURCE_LIMIT_EXCEEDED',
  'M_UNSUPPORTED_ROOM_VERSION',
  'M_INCOMPATIBLE_ROOM_VERSION',
  'M_BAD_STATE',
  'M_GUEST_ACCESS_FORBIDDEN',
  'M_ROOM_IN_USE',
  'M_UNABLE_TO_AUTHORISE_JOIN',
  'other'
] as const

export type MatrixSendDiagnosticErrcode = (typeof MATRIX_SEND_DIAGNOSTIC_ERRCODES)[number]

export interface MatrixSendDiagnosticObservation {
  roomId: string
  operation: MatrixSendDiagnosticOperation
  phase: MatrixSendDiagnosticPhase
  outcome: MatrixSendDiagnosticOutcome
  errorKind: MatrixSendDiagnosticErrorKind
  code: MatrixSendDiagnosticCode
  attempts: number
  elapsedMs: number
  eventStatus: MatrixSendDiagnosticEventStatus
  httpStatus?: number
  errcode?: MatrixSendDiagnosticErrcode
}

const OPERATIONS = new Set<string>(MATRIX_SEND_DIAGNOSTIC_OPERATIONS)
const PHASES = new Set<string>(MATRIX_SEND_DIAGNOSTIC_PHASES)
const OUTCOMES = new Set<string>(MATRIX_SEND_DIAGNOSTIC_OUTCOMES)
const EVENT_STATUSES = new Set<string>(MATRIX_SEND_DIAGNOSTIC_EVENT_STATUSES)
const ERROR_KINDS = new Set<string>(MATRIX_SEND_DIAGNOSTIC_ERROR_KINDS)
const CODES = new Set<string>(MATRIX_SEND_DIAGNOSTIC_CODES)
const ERRCODES = new Set<string>(MATRIX_SEND_DIAGNOSTIC_ERRCODES)

const ALLOWED_KEYS = new Set([
  'roomId',
  'operation',
  'phase',
  'outcome',
  'errorKind',
  'code',
  'attempts',
  'elapsedMs',
  'eventStatus',
  'httpStatus',
  'errcode'
])

export function sanitizeMatrixSendErrorKind(value: unknown): MatrixSendDiagnosticErrorKind {
  return typeof value === 'string' && ERROR_KINDS.has(value) ? (value as MatrixSendDiagnosticErrorKind) : 'unknown'
}

export function sanitizeMatrixSendErrcode(value: unknown): MatrixSendDiagnosticErrcode | undefined {
  if (typeof value !== 'string' || value.length === 0) {
    return undefined
  }

  return ERRCODES.has(value) ? (value as MatrixSendDiagnosticErrcode) : 'other'
}

export function sanitizeMatrixSendHttpStatus(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 599
    ? value
    : undefined
}

export function sanitizeMatrixSendCode(value: unknown): MatrixSendDiagnosticCode {
  if (value === undefined || value === null || value === '') {
    return 'none'
  }

  return typeof value === 'string' && CODES.has(value)
    ? (value as MatrixSendDiagnosticCode)
    : 'matrix_operation_failed'
}

/** Validate a fresh diagnostic observation before main logs anything supplied by an SDK host. */
export function parseMatrixSendDiagnostic(value: unknown): MatrixSendDiagnosticObservation | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined
  }

  const row = value as Record<string, unknown>

  for (const key of Object.keys(row)) {
    if (!ALLOWED_KEYS.has(key)) {
      return undefined
    }
  }

  if (
    typeof row.roomId !== 'string' ||
    !row.roomId.startsWith('!') ||
    row.roomId.length > 1024 ||
    typeof row.operation !== 'string' ||
    !OPERATIONS.has(row.operation) ||
    typeof row.phase !== 'string' ||
    !PHASES.has(row.phase) ||
    typeof row.outcome !== 'string' ||
    !OUTCOMES.has(row.outcome) ||
    typeof row.errorKind !== 'string' ||
    !ERROR_KINDS.has(row.errorKind) ||
    typeof row.code !== 'string' ||
    !CODES.has(row.code) ||
    typeof row.attempts !== 'number' ||
    !Number.isInteger(row.attempts) ||
    row.attempts < 0 ||
    row.attempts > 50 ||
    typeof row.elapsedMs !== 'number' ||
    !Number.isInteger(row.elapsedMs) ||
    row.elapsedMs < 0 ||
    row.elapsedMs > 600_000 ||
    typeof row.eventStatus !== 'string' ||
    !EVENT_STATUSES.has(row.eventStatus)
  ) {
    return undefined
  }

  let httpStatus: number | undefined

  if (row.httpStatus !== undefined) {
    httpStatus = sanitizeMatrixSendHttpStatus(row.httpStatus)

    if (httpStatus === undefined) {
      return undefined
    }
  }

  let errcode: MatrixSendDiagnosticErrcode | undefined

  if (row.errcode !== undefined) {
    if (typeof row.errcode !== 'string' || !ERRCODES.has(row.errcode)) {
      return undefined
    }

    errcode = row.errcode as MatrixSendDiagnosticErrcode
  }

  return {
    roomId: row.roomId,
    operation: row.operation as MatrixSendDiagnosticOperation,
    phase: row.phase as MatrixSendDiagnosticPhase,
    outcome: row.outcome as MatrixSendDiagnosticOutcome,
    errorKind: row.errorKind as MatrixSendDiagnosticErrorKind,
    code: row.code as MatrixSendDiagnosticCode,
    attempts: row.attempts,
    elapsedMs: row.elapsedMs,
    eventStatus: row.eventStatus as MatrixSendDiagnosticEventStatus,
    ...(httpStatus !== undefined ? { httpStatus } : {}),
    ...(errcode !== undefined ? { errcode } : {})
  }
}
