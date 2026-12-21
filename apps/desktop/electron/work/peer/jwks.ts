import { createPublicKey, type KeyObject } from 'node:crypto'

export const LOWERCASE_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u

const BASE64URL_RE = /^[A-Za-z0-9_-]+$/u
const JWKS_CACHE_TTL_MS = 10 * 60_000

const B64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
const B64URL_LOOKUP = new Int16Array(128).fill(-1)

for (let i = 0; i < B64URL_ALPHABET.length; i += 1) {
  B64URL_LOOKUP[B64URL_ALPHABET.charCodeAt(i)] = i
}

/** Strict unpadded base64url decoder rejecting invalid chars, bad length, or non-canonical trailing bits. */
export function decodeStrictBase64Url(value: string): Buffer | null {
  if (typeof value !== 'string' || value.length === 0 || !BASE64URL_RE.test(value)) {
    return null
  }

  const rem = value.length % 4

  if (rem === 1) {
    return null
  }

  const out = Buffer.allocUnsafe(Math.floor((value.length * 3) / 4))
  let outIndex = 0
  let i = 0

  for (; i + 3 < value.length; i += 4) {
    const a = B64URL_LOOKUP[value.charCodeAt(i)] ?? -1
    const b = B64URL_LOOKUP[value.charCodeAt(i + 1)] ?? -1
    const c = B64URL_LOOKUP[value.charCodeAt(i + 2)] ?? -1
    const d = B64URL_LOOKUP[value.charCodeAt(i + 3)] ?? -1

    if ((a | b | c | d) < 0) {
      return null
    }

    const n = (a << 18) | (b << 12) | (c << 6) | d
    out[outIndex++] = (n >>> 16) & 0xff
    out[outIndex++] = (n >>> 8) & 0xff
    out[outIndex++] = n & 0xff
  }

  if (rem === 2) {
    const a = B64URL_LOOKUP[value.charCodeAt(i)] ?? -1
    const b = B64URL_LOOKUP[value.charCodeAt(i + 1)] ?? -1

    if ((a | b) < 0 || (b & 0x0f) !== 0) {
      return null
    }

    out[outIndex++] = (a << 2) | (b >>> 4)
  } else if (rem === 3) {
    const a = B64URL_LOOKUP[value.charCodeAt(i)] ?? -1
    const b = B64URL_LOOKUP[value.charCodeAt(i + 1)] ?? -1
    const c = B64URL_LOOKUP[value.charCodeAt(i + 2)] ?? -1

    if ((a | b | c) < 0 || (c & 0x03) !== 0) {
      return null
    }

    out[outIndex++] = (a << 2) | (b >>> 4)
    out[outIndex++] = ((b & 0x0f) << 4) | (c >>> 2)
  }

  return out
}

interface Ed25519Jwk {
  kty: 'OKP'
  crv: 'Ed25519'
  x: string
  kid: string
  alg?: 'EdDSA'
  use?: 'sig'
}

function parseEd25519Jwk(value: unknown): { kid: string; key: KeyObject } | null {
  if (!value || typeof value !== 'object') {
    return null
  }

  const candidate = value as Record<string, unknown>

  if (
    candidate.kty !== 'OKP' ||
    candidate.crv !== 'Ed25519' ||
    typeof candidate.kid !== 'string' ||
    candidate.kid.length === 0 ||
    candidate.kid.length > 256 ||
    typeof candidate.x !== 'string' ||
    (candidate.alg !== undefined && candidate.alg !== 'EdDSA') ||
    (candidate.use !== undefined && candidate.use !== 'sig')
  ) {
    return null
  }

  const rawX = decodeStrictBase64Url(candidate.x)

  if (!rawX || rawX.length !== 32) {
    return null
  }

  try {
    const key = createPublicKey({
      key: { kty: 'OKP', crv: 'Ed25519', x: candidate.x },
      format: 'jwk'
    })

    if (key.asymmetricKeyType !== 'ed25519') {
      return null
    }

    return { kid: candidate.kid, key }
  } catch {
    return null
  }
}

export interface PeerJwksCacheOptions {
  jwksUrl: string
  fetch?: typeof fetch
  now?: () => number
  cacheTtlMs?: number
  /** Peer JWTs require an unambiguous signing key set with explicit alg and use. */
  strict?: boolean
}

/** Pinned Ed25519 JWKS cache: 10-minute TTL with at most one refetch on an unknown `kid`. */
export class PeerJwksCache {
  private readonly request: typeof fetch
  private readonly now: () => number
  private readonly cacheTtlMs: number
  private cachedKeys = new Map<string, KeyObject>()
  private fetchedAt = -Infinity
  private inFlight?: Promise<ReadonlyMap<string, KeyObject>>

  constructor(private readonly options: PeerJwksCacheOptions) {
    this.request = options.fetch ?? fetch
    this.now = options.now ?? Date.now
    this.cacheTtlMs = options.cacheTtlMs ?? JWKS_CACHE_TTL_MS
  }

  async getKey(kid: string, signal?: AbortSignal): Promise<KeyObject | undefined> {
    if (typeof kid !== 'string' || kid.length === 0 || kid.length > 256) {
      return undefined
    }

    const fresh = this.now() - this.fetchedAt < this.cacheTtlMs

    if (fresh) {
      const existing = this.cachedKeys.get(kid)

      if (existing) {
        return existing
      }

      const refreshed = await this.refresh(signal)

      return refreshed.get(kid)
    }

    const keys = await this.refresh(signal)

    return keys.get(kid)
  }

  clear(): void {
    this.cachedKeys = new Map<string, KeyObject>()
    this.fetchedAt = -Infinity
  }

  private async refresh(signal?: AbortSignal): Promise<ReadonlyMap<string, KeyObject>> {
    if (this.inFlight) {
      return this.inFlight
    }

    const fetchPromise = (async () => {
      const timeoutSignal = AbortSignal.timeout(5_000)
      const combined = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal

      const response = await this.request(this.options.jwksUrl, {
        method: 'GET',
        credentials: 'omit',
        redirect: 'error',
        headers: { accept: 'application/json' },
        signal: combined
      })

      if (!response.ok) {
        throw new Error('peer_jwks_unavailable')
      }

      const body = (await response.json()) as { keys?: unknown }

      if (!body || typeof body !== 'object' || !Array.isArray(body.keys)) {
        throw new Error('peer_jwks_invalid')
      }

      const next = new Map<string, KeyObject>()

      for (const item of body.keys) {
        const parsed = parseEd25519Jwk(item)

        if (
          this.options.strict &&
          (!parsed ||
            next.has(parsed.kid) ||
            (item as Ed25519Jwk).alg !== 'EdDSA' ||
            (item as Ed25519Jwk).use !== 'sig' ||
            'd' in item)
        ) {
          throw new Error('invalid_signing_key')
        }

        if (parsed) {
          next.set(parsed.kid, parsed.key)
        }
      }

      this.cachedKeys = next
      this.fetchedAt = this.now()

      return next
    })().finally(() => {
      if (this.inFlight === fetchPromise) {
        this.inFlight = undefined
      }
    })

    this.inFlight = fetchPromise

    return fetchPromise
  }
}
