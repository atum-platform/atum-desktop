/** Bounded automatic backoff delays (ms) for transient Agent Card / Desk read failures. */
export const TRANSIENT_READ_RETRY_DELAYS_MS = [2_000, 5_000, 12_000] as const

/** Minimum interval (ms) between automatic window `focus` / `online` revalidations. */
export const TRANSIENT_REVALIDATE_DEBOUNCE_MS = 1_000

const NON_RETRYABLE_ERROR_CODES = new Set([
  'authentication',
  'denied',
  'disabled',
  'forbidden',
  'invalid',
  'matrix_host_desk_invalid',
  'matrix_s1_authentication',
  'rate_limited',
  'unauthorized'
])

/**
 * Extracts a normalized error code from a store error code string or thrown Error
 * (including Electron IPC-wrapped messages like `Error invoking remote method '...': Error: <code>`).
 */
export function extractReadErrorCode(error: unknown): string {
  if (typeof error === 'string') {
    return error.trim().toLowerCase()
  }

  if (error && typeof error === 'object') {
    const code = (error as { code?: unknown }).code

    if (typeof code === 'string' && code.trim()) {
      return code.trim().toLowerCase()
    }

    const message = (error as { message?: unknown }).message

    if (typeof message === 'string' && message.trim()) {
      const trimmed = message.trim()
      const ipcMatch = /:\s*(?:Error:\s*)?([a-z0-9_]+)$/i.exec(trimmed)

      return (ipcMatch ? ipcMatch[1] : trimmed).toLowerCase()
    }
  }

  return ''
}

/**
 * True only for transient read failures (e.g. 502/503 during a cloud container restart).
 * Never auto-retries disabled, rate-limited, unauthorized, forbidden, or invalid errors.
 */
export function isTransientReadError(error: unknown): boolean {
  const code = extractReadErrorCode(error)

  return !NON_RETRYABLE_ERROR_CODES.has(code)
}
