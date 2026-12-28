const MAX_BEARER_TOKEN_LENGTH = 16_384
const DEFAULT_RETRY_AFTER_MAX_SECONDS = 86_400
const DEFAULT_RETRY_AFTER_MS = 60_000

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasDisallowedBearerChar(token: string): boolean {
  for (let index = 0; index < token.length; index += 1) {
    const code = token.charCodeAt(index)

    if (code <= 0x20 || code === 0x7f) {
      return true
    }
  }

  return /\s/u.test(token)
}

export function isValidBearerToken(token: unknown): token is string {
  return (
    typeof token === 'string' &&
    token.length > 0 &&
    token.length <= MAX_BEARER_TOKEN_LENGTH &&
    !hasDisallowedBearerChar(token)
  )
}

export function normalizeResourceBase(resource: string): string | null {
  try {
    const parsed = new URL(resource)
    const isLocal = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost'

    if (
      (parsed.protocol !== 'https:' && !(isLocal && parsed.protocol === 'http:')) ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash
    ) {
      return null
    }

    return parsed.href.replace(/\/+$/u, '')
  } catch {
    return null
  }
}

export function isJsonContentType(input: Headers | Response): boolean {
  const headers = 'headers' in input ? input.headers : input
  const value = headers.get('content-type')

  return typeof value === 'string' && /^application\/json(?:\s*;|$)/iu.test(value)
}

export function parseRetryAfter(
  headers: Headers,
  maxSeconds = DEFAULT_RETRY_AFTER_MAX_SECONDS
): number | undefined {
  const raw = headers.get('Retry-After')?.trim()

  if (!raw || !/^\d+$/u.test(raw)) {
    return undefined
  }

  const seconds = Number(raw)

  return Number.isSafeInteger(seconds) && seconds >= 1 && seconds <= maxSeconds
    ? seconds
    : undefined
}

export async function cancelResponseBody(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => {})
}

export async function readJsonSafely(response: Response, maxBytes: number): Promise<unknown | undefined> {
  if (!isJsonContentType(response.headers)) {
    await cancelResponseBody(response)

    return undefined
  }

  try {
    return await readDomainJson(response, maxBytes)
  } catch {
    return undefined
  }
}

export function parseRetryAfterMs(
  header: string | null,
  now = Date.now(),
  defaultMs = DEFAULT_RETRY_AFTER_MS,
  maxMs = DEFAULT_RETRY_AFTER_MAX_SECONDS * 1000
): number {
  const value = header?.trim() ?? ''

  const ms = /^\d{1,9}$/.test(value)
    ? Number(value) * 1000
    : /[a-z]/i.test(value) && Number.isFinite(Date.parse(value))
      ? Date.parse(value) - now
      : defaultMs

  return Math.min(maxMs, Math.max(1000, ms))
}

export async function readDomainErrorEnvelope(
  response: Response,
  maxBytes: number
): Promise<{ error?: string; reason?: string; details: Record<string, unknown> }> {
  const body = await readJsonSafely(response, maxBytes)

  if (!isPlainRecord(body)) {
    return { details: {} }
  }

  const details = isPlainRecord(body.details) ? body.details : {}

  return {
    error: typeof body.error === 'string' ? body.error : undefined,
    reason: typeof details.reason === 'string' ? details.reason : undefined,
    details
  }
}

export interface FetchDomainJsonOptions {
  url: string | URL
  method?: string
  token?: string
  headers?: Record<string, string>
  body?: unknown
  /** Pre-serialized JSON request body (used when callers already encoded the wire string). */
  rawBody?: BodyInit | null
  signal?: AbortSignal
  maxBytes: number | ((status: number) => number)
  cache?: RequestCache
  credentials?: RequestCredentials
  fetch?: typeof fetch
  /** Statuses whose JSON body should be read (default: `[200]`); `'ok'` reads 2xx, `'any'` reads every non-401 status, `'all'` reads every status including 401. */
  readStatuses?: readonly number[] | 'any' | 'all' | 'ok' | ((status: number) => boolean)
  /** When true, malformed or oversized JSON bodies return `{ status, response, okJson: false, jsonError: true }` instead of throwing. */
  swallowJsonError?: boolean
  /** When true, omit the default `Accept: application/json` header for callers with exact wire-header contracts. */
  omitAccept?: boolean
}

export interface FetchDomainJsonResult {
  status: number
  response: Response
  okJson: boolean
  jsonError?: boolean
  value?: unknown
}

/** Bounded response reader shared by the named domain operations. */
export async function readDomainJson(response: Response, maximum = 16_384): Promise<unknown> {
  const reader = response.body?.getReader()

  if (!reader) {
    throw new Error('matrix_domain_invalid')
  }

  let length = 0
  const chunks: Uint8Array[] = []

  try {
    while (true) {
      const { done, value } = await reader.read()

      if (done) {
        break
      }

      length += value.byteLength

      if (length > maximum) {
        throw new Error('matrix_domain_invalid')
      }

      chunks.push(value)
    }

    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } finally {
    await reader.cancel().catch(() => {})
  }
}

/**
 * Shared bounded JSON request helper for Atum domain APIs: enforces `redirect: 'error'`,
 * `Accept: application/json`, case-insensitive JSON content-type checks, bounded `readDomainJson`,
 * and guaranteed body cancellation on skipped or non-JSON responses.
 */
export async function fetchDomainJson(options: FetchDomainJsonOptions): Promise<FetchDomainJsonResult> {
  const requestFetch = options.fetch ?? fetch
  const hasRawBody = options.rawBody !== undefined
  const hasJsonBody = !hasRawBody && options.body !== undefined
  const headers: Record<string, string> = {
    ...(options.omitAccept ? {} : { Accept: 'application/json' }),
    ...(options.token !== undefined ? { Authorization: `Bearer ${options.token}` } : {}),
    ...(hasRawBody || hasJsonBody ? { 'Content-Type': 'application/json' } : {}),
    ...options.headers
  }

  const response = await requestFetch(options.url, {
    ...(options.method ? { method: options.method } : {}),
    headers,
    ...(hasRawBody ? { body: options.rawBody } : hasJsonBody ? { body: JSON.stringify(options.body) } : {}),
    ...(options.cache ? { cache: options.cache } : {}),
    ...(options.credentials ? { credentials: options.credentials } : {}),
    redirect: 'error',
    signal: options.signal
  })

  const accepted =
    options.readStatuses === 'all'
      ? true
      : typeof options.readStatuses === 'function'
        ? options.readStatuses(response.status)
        : response.status !== 401 &&
          (options.readStatuses === 'any' ||
            (options.readStatuses === 'ok'
              ? response.ok
              : (options.readStatuses ?? [200]).includes(response.status)))

  if (!accepted || !isJsonContentType(response)) {
    await cancelResponseBody(response)

    return { status: response.status, response, okJson: false }
  }

  const limit = typeof options.maxBytes === 'function' ? options.maxBytes(response.status) : options.maxBytes

  try {
    const value = await readDomainJson(response, limit)
    options.signal?.throwIfAborted()

    return { status: response.status, response, okJson: true, value }
  } catch (error) {
    if (options.swallowJsonError && !options.signal?.aborted) {
      return { status: response.status, response, okJson: false, jsonError: true }
    }

    throw error
  }
}
