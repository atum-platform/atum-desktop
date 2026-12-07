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

export interface MatrixSendDiagnosticObservation {
  roomId: string
  operation: MatrixSendDiagnosticOperation
  phase: MatrixSendDiagnosticPhase
  outcome: MatrixSendDiagnosticOutcome
  errorKind: string
  code: string
  attempts: number
  elapsedMs: number
  eventStatus: MatrixSendDiagnosticEventStatus
  httpStatus?: number
  errcode?: string
}

const OPERATIONS = new Set<string>(MATRIX_SEND_DIAGNOSTIC_OPERATIONS)
const PHASES = new Set<string>(MATRIX_SEND_DIAGNOSTIC_PHASES)
const OUTCOMES = new Set<string>(MATRIX_SEND_DIAGNOSTIC_OUTCOMES)
const EVENT_STATUSES = new Set<string>(MATRIX_SEND_DIAGNOSTIC_EVENT_STATUSES)
const ERROR_KIND = /^[A-Za-z][A-Za-z0-9_]{0,63}$/
const CODE = /^(?:none|matrix_[a-z_]{1,80})$/
const ERRCODE = /^M_[A-Z0-9_]{1,60}$/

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

export function sanitizeMatrixSendErrorKind(value: unknown): string {
  return typeof value === 'string' && ERROR_KIND.test(value) ? value : 'UnknownError'
}

export function sanitizeMatrixSendErrcode(value: unknown): string | undefined {
  return typeof value === 'string' && ERRCODE.test(value) ? value : undefined
}

export function sanitizeMatrixSendHttpStatus(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 599
    ? value
    : undefined
}

export function sanitizeMatrixSendCode(value: unknown): string {
  return typeof value === 'string' && CODE.test(value) ? value : 'none'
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
    !ERROR_KIND.test(row.errorKind) ||
    typeof row.code !== 'string' ||
    !CODE.test(row.code) ||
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

  let errcode: string | undefined

  if (row.errcode !== undefined) {
    errcode = sanitizeMatrixSendErrcode(row.errcode)

    if (errcode === undefined) {
      return undefined
    }
  }

  return {
    roomId: row.roomId,
    operation: row.operation as MatrixSendDiagnosticOperation,
    phase: row.phase as MatrixSendDiagnosticPhase,
    outcome: row.outcome as MatrixSendDiagnosticOutcome,
    errorKind: row.errorKind,
    code: row.code,
    attempts: row.attempts,
    elapsedMs: row.elapsedMs,
    eventStatus: row.eventStatus as MatrixSendDiagnosticEventStatus,
    ...(httpStatus !== undefined ? { httpStatus } : {}),
    ...(errcode !== undefined ? { errcode } : {})
  }
}
