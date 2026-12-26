import { readDomainJson } from './domain'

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

export async function readJsonSafely(response: Response, maxBytes: number): Promise<unknown | undefined> {
  if (!isJsonContentType(response.headers)) {
    await response.body?.cancel().catch(() => {})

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
