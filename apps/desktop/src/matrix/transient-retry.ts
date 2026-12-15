/** Bounded automatic backoff delays (ms) for transient Agent Card / Desk read failures. */
export const TRANSIENT_READ_RETRY_DELAYS_MS = [2_000, 5_000, 12_000] as const

/** Minimum interval (ms) between automatic window `focus` / `online` revalidations. */
export const TRANSIENT_REVALIDATE_DEBOUNCE_MS = 1_000

const NON_RETRYABLE_ERROR_CODES = new Set([
  'authentication',
  'conflict',
  'denied',
  'disabled',
  'forbidden',
  'invalid',
  'invite_denied',
  'matrix_domain_connection_required',
  'matrix_domain_invalid',
  'matrix_host_desk_invalid',
  'matrix_s1_authentication',
  'matrix_s1_cancelled',
  'rate_limited',
  'room_audience_invalid',
  'signed_out',
  'unauthorized'
])

/**
 * Extracts a normalized error code from a store error code string or thrown Error
 * (including Electron IPC-wrapped messages like `Error invoking remote method '...': Error: <code>`).
 */
export function extractReadErrorCode(error: unknown): string {
  if (typeof error === 'string') {
    const trimmed = error.trim()
    const ipcMatch = /:\s*(?:Error:\s*)?([a-z0-9_]+)$/i.exec(trimmed)

    return (ipcMatch ? ipcMatch[1] : trimmed).toLowerCase()
  }

  if (error && typeof error === 'object') {
    const code = (error as { code?: unknown }).code

    if (typeof code === 'string' && code.trim()) {
      return code.trim().toLowerCase()
    }

    const message = (error as { message?: unknown }).message

    if (typeof message === 'string' && message.trim()) {
      return extractReadErrorCode(message)
    }
  }

  return ''
}

/** Keep rejected IPC reads within the list contracts without turning policy failures into outages. */
export function listReadFailure(error: unknown): 'authentication' | 'denied' | 'disabled' | 'invalid' | 'rate_limited' | 'unavailable' {
  const code = extractReadErrorCode(error)
  if (code === 'disabled' || code === 'rate_limited' || code === 'invalid') {return code}
  if (code === 'authentication' || code === 'matrix_s1_authentication' || code === 'unauthorized') {return 'authentication'}

  return isTransientReadError(code) ? 'unavailable' : 'denied'
}

/**
 * True only for transient read failures (e.g. 502/503 during a cloud container restart).
 * Never auto-retries disabled, rate-limited, unauthorized, forbidden, or invalid errors.
 */
export function isTransientReadError(error: unknown): boolean {
  const code = extractReadErrorCode(error)

  return !NON_RETRYABLE_ERROR_CODES.has(code)
}
