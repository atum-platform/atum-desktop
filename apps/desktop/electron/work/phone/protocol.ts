import { createHash, createPublicKey, verify } from 'node:crypto'

export const WORK_PHONE_CONTRACT = 'atum.work-phone/1' as const
export const WORK_PHONE_ASSERTION_TYP = 'atum-work-phone+jwt' as const
export const WORK_PHONE_SIGNED_DOMAIN_PREFIX = 'atum.work-phone.v1' as const
export const WORK_PHONE_DOOR_PREFIX = '/atum/phone/v1' as const
export const WORK_PHONE_ENV_FLAG = 'ATUM_WORK_PHONE_ENABLED' as const

export const WORK_PHONE_PURPOSES = ['read', 'reply', 'decide'] as const
export type WorkPhonePurpose = (typeof WORK_PHONE_PURPOSES)[number]

export const WORK_PHONE_SIGNED_DOMAINS = [
  'RegisterPhone',
  'MintRequest',
  'HostStatement',
  'ProjectAttestation',
  'Reply',
  'Answer',
  'Decision'
] as const
export type WorkPhoneSignedDomain = (typeof WORK_PHONE_SIGNED_DOMAINS)[number]

export const WORK_PHONE_CLASSIFICATIONS = ['personal', 'company', 'restricted'] as const
export type WorkPhoneClassification = (typeof WORK_PHONE_CLASSIFICATIONS)[number]

export const WORK_PHONE_CLASSIFICATION_BASES = [
  'company_host',
  'managed_mac',
  'company_claim',
  'owner_attested'
] as const
export type WorkPhoneClassificationBasis = (typeof WORK_PHONE_CLASSIFICATION_BASES)[number]

export const WORK_PHONE_LIMITS = Object.freeze({
  hostStatementTtlMs: 15 * 60_000,
  hostStatementRenewMs: 5 * 60_000,
  assertionMaxLifetimeSeconds: 60,
  clockSkewToleranceSeconds: 30,
  jwksCacheTtlMs: 10 * 60_000,
  scopePollMaxWaitMs: 25_000,
  pairingCodeDigits: 6,
  pairingCodeModulus: 1_000_000,
  maxActivePhonesPerOwner: 8
} as const)

export const LOWERCASE_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u
export const SHA256_HEX_RE = /^[0-9a-f]{64}$/u
export const BASE64URL_RE = /^[A-Za-z0-9_-]+$/u
export const KEY_ID_RE = /^[A-Za-z0-9_-]{43}$/u
export const P256_SIG_RE = /^[A-Za-z0-9_-]{86}$/u
export const PEM_PUBLIC_KEY_RE = /^-----BEGIN PUBLIC KEY-----\n[A-Za-z0-9+/=\n]+\n-----END PUBLIC KEY-----$/u
export const HTTPS_ORIGIN_RE = /^https:\/\/[a-z0-9][a-z0-9.-]{0,251}[a-z0-9](?::[0-9]{1,5})?$/u
export const TUNNEL_HOSTNAME_RE = /^[a-z0-9][a-z0-9.-]{0,251}[a-z0-9]$/u

/**
 * Feature flag gate for Desktop RD-7 Mobile Work phone access (§12, D-RD7).
 * Strictly OFF by default; requires explicit opt-in (`ATUM_WORK_PHONE_ENABLED=1` or `true`).
 */
export function isWorkPhoneEnabled(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  const raw = env[WORK_PHONE_ENV_FLAG]?.trim().toLowerCase()

  return raw === '1' || raw === 'true'
}

export function isWorkPhonePurpose(value: unknown): value is WorkPhonePurpose {
  return value === 'read' || value === 'reply' || value === 'decide'
}

export function isLowercaseUuid(value: unknown): value is string {
  return typeof value === 'string' && LOWERCASE_UUID_RE.test(value)
}

export function isSha256Hex(value: unknown): value is string {
  return typeof value === 'string' && SHA256_HEX_RE.test(value)
}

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

export function sha256Bytes(input: Uint8Array | string): Buffer {
  return createHash('sha256').update(input).digest()
}

export function sha256Hex(input: Uint8Array | string): string {
  return sha256Bytes(input).toString('hex')
}

/** Key ID: unpadded base64url SHA-256 of the SPKI DER bytes (43 characters). */
export function workPhoneKeyId(spkiDer: Uint8Array): string {
  return sha256Bytes(spkiDer).toString('base64url')
}

export function workPhoneKeyIdFromB64u(spkiB64u: string): string | null {
  const der = decodeStrictBase64Url(spkiB64u)

  return der ? workPhoneKeyId(der) : null
}

function assertUnicodeScalars(value: string): void {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)

    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1)

      if (!(next >= 0xdc00 && next <= 0xdfff)) {
        throw new TypeError('lone high surrogate in string')
      }

      i += 1
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      throw new TypeError('lone low surrogate in string')
    }
  }
}

/**
 * Deterministic sorted-key JSON with no whitespace and NO Unicode normalization (§4, §7.1, §9.5).
 * Matches frozen `spec/work-phone/v1` and Swift `JSONEncoder` (`.sortedKeys`, `.withoutEscapingSlashes`).
 */
export function workPhoneSortedJson(value: unknown): string {
  if (value === null || typeof value === 'boolean') {
    return JSON.stringify(value)
  }

  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new TypeError('workPhoneSortedJson permits safe integers only')
    }

    return JSON.stringify(value)
  }

  if (typeof value === 'string') {
    assertUnicodeScalars(value)

    return JSON.stringify(value)
  }

  if (Array.isArray(value)) {
    return `[${value.map(item => workPhoneSortedJson(item)).join(',')}]`
  }

  if (typeof value === 'object') {
    const record = value as Record<string, unknown>

    const keys = Object.keys(record)
      .filter(key => record[key] !== undefined)
      .sort()

    for (const key of keys) {
      assertUnicodeScalars(key)
    }

    return `{${keys.map(key => `${JSON.stringify(key)}:${workPhoneSortedJson(record[key])}`).join(',')}}`
  }

  throw new TypeError('unsupported value in workPhoneSortedJson')
}

/**
 * Exact signed-bytes construction for every `atum.work-phone/1` signature domain:
 * `"atum.work-phone.v1\0<Domain>\0"` + sorted-key JSON.
 */
export function workPhoneSignedBytes(domain: WorkPhoneSignedDomain, payload: unknown): Buffer {
  return Buffer.from(`${WORK_PHONE_SIGNED_DOMAIN_PREFIX}\u0000${domain}\u0000${workPhoneSortedJson(payload)}`, 'utf8')
}

/**
 * Normalize an Ed25519 SPKI public key PEM to match `CloudLink.ts:628` and `spec/work-route/v1.7`.
 * Throws if the PEM is not a valid Ed25519 SPKI public key.
 */
export function normalizeEnvironmentPublicKeyPem(pem: string): string {
  if (typeof pem !== 'string') {
    throw new TypeError('invalid_environment_key_pem')
  }

  const cleaned = pem.replace(/\r\n/gu, '\n').trim()

  if (cleaned.length === 0) {
    throw new TypeError('invalid_environment_key_pem')
  }

  const key = createPublicKey(cleaned)

  if (key.asymmetricKeyType !== 'ed25519') {
    throw new TypeError('environment_key_not_ed25519')
  }

  const normalized = key.export({ type: 'spki', format: 'pem' }).toString().replace(/\r\n/gu, '\n').trim()

  if (!PEM_PUBLIC_KEY_RE.test(normalized) || normalized.length < 64 || normalized.length > 4096) {
    throw new TypeError('invalid_environment_key_pem')
  }

  return normalized
}

/** Derive the canonical 43-char base64url SHA-256 key ID from an Ed25519 SPKI PEM. */
export function environmentKeyIdFromPem(pem: string): string {
  const normalized = normalizeEnvironmentPublicKeyPem(pem)
  const der = createPublicKey(normalized).export({ type: 'spki', format: 'der' })

  return workPhoneKeyId(der)
}

/** Validate that a base64url string encodes a P-256 SPKI public key. */
export function isValidP256SpkiB64u(spkiB64u: string): boolean {
  const der = decodeStrictBase64Url(spkiB64u)

  if (!der) {
    return false
  }

  try {
    const key = createPublicKey({ key: der, format: 'der', type: 'spki' })

    return key.asymmetricKeyType === 'ec' && key.asymmetricKeyDetails?.namedCurve === 'prime256v1'
  } catch {
    return false
  }
}

/** Verify an ES256 (P-256, SHA-256) IEEE P1363 signature (64 bytes raw / 86 base64url chars). Never throws. */
export function verifyWorkPhoneDeviceSignature(
  spkiB64u: string,
  signedBytes: Uint8Array,
  signatureB64u: string
): boolean {
  if (typeof signatureB64u !== 'string' || !P256_SIG_RE.test(signatureB64u)) {
    return false
  }

  const der = decodeStrictBase64Url(spkiB64u)
  const sig = decodeStrictBase64Url(signatureB64u)

  if (!der || !sig || sig.length !== 64) {
    return false
  }

  try {
    const key = createPublicKey({ key: der, format: 'der', type: 'spki' })

    if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') {
      return false
    }

    return verify('sha256', signedBytes, { key, dsaEncoding: 'ieee-p1363' }, sig)
  } catch {
    return false
  }
}

/**
 * Verify a HostStatement `environmentSig` (§7.1): Ed25519 signature over the raw 32-byte
 * `SHA-256(signedBytes)` digest using the environment's normalized SPKI public key PEM. Never throws.
 */
export function verifyWorkPhoneEnvironmentSignature(
  environmentKeyPem: string,
  signedBytes: Uint8Array,
  environmentSigB64u: string
): boolean {
  const sig = decodeStrictBase64Url(environmentSigB64u)

  if (!sig || sig.length !== 64) {
    return false
  }

  try {
    const normalized = normalizeEnvironmentPublicKeyPem(environmentKeyPem)
    const key = createPublicKey(normalized)
    const digest = sha256Bytes(signedBytes)

    return verify(null, digest, key, sig)
  } catch {
    return false
  }
}

function uuidTo16Bytes(uuid: string): Buffer {
  if (!isLowercaseUuid(uuid)) {
    throw new TypeError(`invalid lowercase UUID: ${uuid}`)
  }

  return Buffer.from(uuid.replace(/-/gu, ''), 'hex')
}

function toSpkiBytes(input: Uint8Array | string, label: string): Buffer {
  if (typeof input === 'string') {
    const decoded = decodeStrictBase64Url(input)

    if (!decoded) {
      throw new TypeError(`invalid base64url SPKI for ${label}`)
    }

    return decoded
  }

  if (input.length === 0) {
    throw new TypeError(`empty SPKI for ${label}`)
  }

  return Buffer.from(input)
}

/** Fixed-width 6-digit zero-padded pairing display (`uint32 mod 1,000,000`, §7.2 P2). */
export function formatWorkPhonePairingCode(uint32Value: number): string {
  if (!Number.isInteger(uint32Value) || uint32Value < 0 || uint32Value > 0xffffffff) {
    throw new RangeError('uint32Value must be an unsigned 32-bit integer')
  }

  return String(uint32Value % WORK_PHONE_LIMITS.pairingCodeModulus).padStart(
    WORK_PHONE_LIMITS.pairingCodeDigits,
    '0'
  )
}

export interface WorkPhonePairingCodeInput {
  phoneIdentitySpki: Uint8Array | string
  phoneApprovalSpki: Uint8Array | string
  macIdentitySpki: Uint8Array | string
  deviceServiceId: string
  enrollmentEpoch: number
}

export interface WorkPhonePairingCodeResult {
  code: string
  digestHex: string
  uint32Be: number
}

/**
 * Exact cross-language pairing code derivation (§7.2, P2):
 * `d = SHA-256("atum.work-phone.v1\0PairingCode\0" || phoneIdentitySpki || phoneApprovalSpki || macIdentitySpki || uuid16(deviceServiceId) || uint32be(enrollmentEpoch))`
 * `code = String(uint32_be(d[0..4]) % 1_000_000).padStart(6, '0')`
 */
export function computeWorkPhonePairingCode(input: WorkPhonePairingCodeInput): WorkPhonePairingCodeResult {
  if (
    !Number.isInteger(input.enrollmentEpoch) ||
    input.enrollmentEpoch < 0 ||
    input.enrollmentEpoch > 0xffffffff
  ) {
    throw new RangeError('enrollmentEpoch must be a uint32')
  }

  const prefix = Buffer.from(`${WORK_PHONE_SIGNED_DOMAIN_PREFIX}\u0000PairingCode\u0000`, 'utf8')
  const phoneIdentity = toSpkiBytes(input.phoneIdentitySpki, 'phoneIdentitySpki')
  const phoneApproval = toSpkiBytes(input.phoneApprovalSpki, 'phoneApprovalSpki')
  const macIdentity = toSpkiBytes(input.macIdentitySpki, 'macIdentitySpki')
  const uuidBytes = uuidTo16Bytes(input.deviceServiceId)
  const epochBytes = Buffer.allocUnsafe(4)
  epochBytes.writeUInt32BE(input.enrollmentEpoch, 0)

  const preimage = Buffer.concat([prefix, phoneIdentity, phoneApproval, macIdentity, uuidBytes, epochBytes])
  const digest = sha256Bytes(preimage)
  const uint32Be = digest.readUInt32BE(0)

  return {
    code: formatWorkPhonePairingCode(uint32Be),
    digestHex: digest.toString('hex'),
    uint32Be
  }
}
