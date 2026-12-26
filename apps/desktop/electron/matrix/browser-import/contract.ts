/**
 * The browser-import wire contract, as the owner's Mac needs it.
 *
 * VENDORED from `@atum/protocol` 0.7.36 (`packages/protocol/src/browser-import.ts`, atum-platform PR #654
 * `feat/browser-import-contract` at commit b849d062; packs `atum.cloud-execution/2.1` sha256 ece15ff7…2211c and
 * `atum.device-service/3` sha256 3b91faa1…bd513). Never change the bytes a helper produces: they are the
 * cross-repo contract (RFC 8785 JCS, digests, signature input).
 */
import { createHash } from 'node:crypto'

import { getDomain } from 'tldts'
import { z } from 'zod'

import { canonicalJson } from '../device/canonical'

export const CLOUD_EXECUTION_V21_PROFILE = 'atum.cloud-execution/2.1' as const
export const BROWSER_IMPORT_HPKE_INFO = 'atum.browser-import/v1' as const
export const BROWSER_IMPORT_MAX_TTL_MS = 900_000
export const BROWSER_IMPORT_MAX_FUTURE_SKEW_MS = 30_000
export const BROWSER_IMPORT_MAX_COOKIES = 20_000
export const BROWSER_IMPORT_MAX_COOKIE_VALUE_BYTES = 4_096
export const BROWSER_IMPORT_MAX_CIPHERTEXT_BYTES = 134_217_728
export const BROWSER_IMPORT_MAX_SITES = 1_000
export const BROWSER_IMPORT_DEFAULT_SKIP_CATEGORIES = ['banking', 'wallet', 'password_manager'] as const
/** `atum.device-service/3` signing domain; a controller or owner-client signature covers it first. */
export const DEVICE_SERVICE_V3_SIGNING_DOMAIN = 'atum.device-service.v3\0'
/** `device-service/3` `signing.maxSignedLifetimeMs`. */
export const SIGNED_MESSAGE_MAX_MS = 7_200_000

export type BrowserImportSiteCategory = (typeof BROWSER_IMPORT_DEFAULT_SKIP_CATEGORIES)[number]

export type BrowserImportSiteSelection =
  | { domain: string; category: 'standard'; disposition: 'included'; ownerOverride: false }
  | { domain: string; category: BrowserImportSiteCategory; disposition: 'skipped_default'; ownerOverride: false }
  | {
      domain: string
      category: BrowserImportSiteCategory
      disposition: 'included_owner_override'
      ownerOverride: true
    }

export interface BrowserCookie {
  name: string
  value: string
  domain: string
  path: string
  expires: number
  httpOnly: boolean
  secure: boolean
  sameSite: 'Strict' | 'Lax' | 'None'
}

export interface BrowserStorageStateBundle {
  siteSelections: BrowserImportSiteSelection[]
  cookies: BrowserCookie[]
  origins: never[]
}

export interface BrowserImportAgent {
  agentPrincipal: string
  profileIsolation: 'separate'
}

export interface BrowserImportAuthenticatedData {
  ownerUserId: string
  selectedAgents: BrowserImportAgent[]
  recipientBasis: 'primary_default' | 'owner_shared'
  computerId: string
  attachmentEpoch: number
  sitesDigest: string
  siteCount: number
  importId: string
  expiresAt: number
  createdAt: number
  hpkeKeyId: string
  contentType: 'playwright_storage_state_cookies_only'
  plaintextEncoding: 'RFC8785_JCS_UTF8'
}

export interface BrowserImportAdmission {
  importId: string
  ownerUserId: string
  approvedBy: string
  approvedAt: number
  source: { browser: 'chrome' | 'arc' | 'brave' | 'edge' | 'safari'; profileOrdinal: number }
  sitesDigest: string
  siteCount: number
  skippedSiteCount: number
  selectedAgents: BrowserImportAgent[]
  recipientBasis: 'primary_default' | 'owner_shared'
  recipient: { computerId: string; attachmentEpoch: number }
  expiresAt: number
  consent: 'explicit_owner_approval'
}

export interface BrowserImportEnvelope {
  authenticatedData: BrowserImportAuthenticatedData
  admissionDigest: string
  ciphertextDigest: string
  recipient: { computerId: string; attachmentEpoch: number }
  signer: { deviceServiceId: string; approvalKeyId: string }
  signatureAlgorithm: 'ECDSA_P256_SHA256_P1363'
  signature: string
  hpke: {
    mode: 'base'
    info: typeof BROWSER_IMPORT_HPKE_INFO
    aadEncoding: 'RFC8785_JCS_UTF8'
    kem: 'DHKEM_X25519_HKDF_SHA256'
    kdf: 'HKDF_SHA256'
    aead: 'AES_256_GCM'
    encapsulatedKey: string
    ciphertext: string
  }
  relayAccess: 'ciphertext_only'
}

export interface SignedMeta<Signer extends string> {
  requestId: string
  commandId: string
  signer: Signer
  signerKeyId: string
  sequence: number
  issuedAt: number
  expiresAt: number
  nonce: string
  signature: string
}

export interface BrowserImportRecipientKeyRecord {
  meta: SignedMeta<'platform_controller'>
  binding: { ownerUserId: string; agentPrincipal: string; computerId: string }
  attachmentEpoch: number
  hpkeKeyId: string
  hpkePublicKey: string
  kem: 'DHKEM_X25519_HKDF_SHA256'
  publishedAt: number
  pinning: 'computer_attachment_epoch'
}

export interface BrowserImportRecipientKeyReadRequest {
  meta: SignedMeta<'owner_client'>
  ownerUserId: string
  computerId: string
  attachmentEpoch: number
}

// ------------------------------------------------------------------ validation

export class BrowserImportContractError extends Error {
  constructor(
    readonly path: string,
    message: string
  ) {
    super(`${path}: ${message}`)
    this.name = 'BrowserImportContractError'
  }
}

const fail = (path: string, message: string): never => {
  throw new BrowserImportContractError(path, message)
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u
const USER_ID = /^@[!-9;-~]+:[!-~]+$/u
const SHA256_HEX = /^[0-9a-f]{64}$/u
const KEY_ID = /^[A-Za-z0-9_-]{43}$/u
const SIGNATURE = /^[A-Za-z0-9_-]{86}$/u
const BASE64URL = /^[A-Za-z0-9_-]+$/u
const REGISTRABLE_DOMAIN =
  /^(?![0-9]+(?:[.][0-9]+){3}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:[.][a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/u

function formatIssuePath(root: string, segments: readonly PropertyKey[]): string {
  let out = root

  for (const segment of segments) {
    out += typeof segment === 'number' ? `[${segment}]` : `.${String(segment)}`
  }

  return out
}

function parseContract<T>(schema: z.ZodType<T>, value: unknown, rootPath: string): T {
  const result = schema.safeParse(value)

  if (!result.success) {
    const issue = result.error.issues[0]
    const isUnknownKey = issue?.code === 'unrecognized_keys' && issue.keys.length > 0
    const path = formatIssuePath(rootPath, [...(issue?.path ?? []), ...(isUnknownKey ? [issue.keys[0]!] : [])])

    fail(path, isUnknownKey ? 'unknown key' : (issue?.message ?? 'invalid contract value'))
  }

  return result.data
}

const zUuid = z.string().regex(UUID)
const zUserId = z.string().min(4).max(1_024).regex(USER_ID)
const zSha256Hex = z.string().regex(SHA256_HEX)
const zKeyId = z.string().regex(KEY_ID)
const zSignature = z.string().regex(SIGNATURE)
const zEpoch = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)
const zTimestamp = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)

const zBase64url = (length?: number) =>
  z
    .string()
    .min(2)
    .regex(BASE64URL)
    .refine(v => v.length % 4 !== 1 && (length === undefined || v.length === length), 'invalid base64url')

const zSiteDomain = z
  .string()
  .min(3)
  .max(253)
  .regex(REGISTRABLE_DOMAIN)
  .refine(
    v => getDomain(v, { allowPrivateDomains: true }) === v,
    'site must be a Public Suffix List registrable domain, not a public suffix'
  )

/** A Public Suffix List registrable domain (eTLD+1), lowercase DNS: never a public suffix, IP or localhost. */
export function siteDomain(value: unknown, path = 'site'): string {
  return parseContract(zSiteDomain, value, path)
}

/** Chrome's `host_key` shape: lowercase DNS under a registrable suffix, a leading dot for domain cookies. */
export function isCookieDomain(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 3 &&
    value.length <= 254 &&
    REGISTRABLE_DOMAIN.test(value.startsWith('.') ? value.slice(1) : value)
  )
}

const utf8Bytes = (value: string) => new TextEncoder().encode(value).byteLength

/** Why the contract would refuse this cookie, or null. The importer drops such a cookie instead of failing. */
export function cookieViolation(cookie: BrowserCookie): string | null {
  if (cookie.name.length < 1 || cookie.name.length > 4_096) {
    return 'name'
  }

  if (utf8Bytes(cookie.value) > BROWSER_IMPORT_MAX_COOKIE_VALUE_BYTES) {
    return 'value_too_large'
  }

  if (!isCookieDomain(cookie.domain)) {
    return 'domain'
  }

  if (cookie.path.length < 1 || cookie.path.length > 4_096) {
    return 'path'
  }

  if (!Number.isInteger(cookie.expires) || cookie.expires < -1 || cookie.expires > 253_402_300_799) {
    return 'expires'
  }

  if (cookie.name.startsWith('__Host-') && (!cookie.secure || cookie.path !== '/' || cookie.domain.startsWith('.'))) {
    return 'host_prefix'
  }

  return null
}

const CookieSchema: z.ZodType<BrowserCookie> = z
  .strictObject({
    name: z.string().min(1).max(4_096),
    value: z.string(),
    domain: z.string().min(3).max(254),
    path: z.string().min(1).max(4_096),
    expires: z.number().int().min(-1).max(253_402_300_799),
    httpOnly: z.boolean(),
    secure: z.boolean(),
    sameSite: z.enum(['Strict', 'Lax', 'None'])
  })
  .superRefine((cookie, ctx) => {
    const violation = cookieViolation(cookie)

    if (violation) {
      ctx.addIssue({ code: 'custom', path: [violation], message: 'the contract refuses this cookie' })
    }
  })

const SkipCategorySchema = z.enum(BROWSER_IMPORT_DEFAULT_SKIP_CATEGORIES)

const SiteSelectionSchema: z.ZodType<BrowserImportSiteSelection> = z.discriminatedUnion('disposition', [
  z.strictObject({
    domain: zSiteDomain,
    category: z.literal('standard'),
    disposition: z.literal('included'),
    ownerOverride: z.literal(false)
  }),
  z.strictObject({
    domain: zSiteDomain,
    category: SkipCategorySchema,
    disposition: z.literal('skipped_default'),
    ownerOverride: z.literal(false)
  }),
  z.strictObject({
    domain: zSiteDomain,
    category: SkipCategorySchema,
    disposition: z.literal('included_owner_override'),
    ownerOverride: z.literal(true)
  })
])

const SiteSelectionsSchema = z
  .array(SiteSelectionSchema)
  .min(1)
  .max(BROWSER_IMPORT_MAX_SITES)
  .refine(rows => new Set(rows.map(({ domain }) => domain)).size === rows.length, 'sites must be unique by domain')

export function parseSiteSelection(value: unknown, path = 'siteSelection'): BrowserImportSiteSelection {
  return parseContract(SiteSelectionSchema, value, path)
}

const BundleSchema: z.ZodType<BrowserStorageStateBundle> = z.strictObject({
  siteSelections: SiteSelectionsSchema,
  cookies: z.array(CookieSchema).max(BROWSER_IMPORT_MAX_COOKIES),
  origins: z.array(z.never()).length(0, 'origins and localStorage are not imported')
})

export function parseBundle(value: unknown): BrowserStorageStateBundle {
  return parseContract(BundleSchema, value, 'bundle')
}

const AgentsSchema = z
  .array(z.strictObject({ agentPrincipal: zUuid, profileIsolation: z.literal('separate') }))
  .min(1)
  .max(32)
  .refine(rows => new Set(rows.map(({ agentPrincipal }) => agentPrincipal)).size === rows.length, 'agents must be unique')

const RecipientBasisSchema = z.enum(['primary_default', 'owner_shared'])
const RecipientSchema = z.strictObject({ computerId: zUuid, attachmentEpoch: zEpoch })

const AuthenticatedDataSchema: z.ZodType<BrowserImportAuthenticatedData> = z
  .strictObject({
    ownerUserId: zUserId,
    selectedAgents: AgentsSchema,
    recipientBasis: RecipientBasisSchema,
    computerId: zUuid,
    attachmentEpoch: zEpoch,
    sitesDigest: zKeyId,
    siteCount: z.number().int().min(1).max(BROWSER_IMPORT_MAX_SITES),
    importId: zUuid,
    expiresAt: zTimestamp,
    createdAt: zTimestamp,
    hpkeKeyId: zKeyId,
    contentType: z.literal('playwright_storage_state_cookies_only'),
    plaintextEncoding: z.literal('RFC8785_JCS_UTF8')
  })
  .superRefine((data, ctx) => {
    if (data.recipientBasis === 'primary_default' && data.selectedAgents.length !== 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['selectedAgents'],
        message: 'primary_default addresses exactly the primary agent'
      })
    }
  })

export function parseAuthenticatedData(value: unknown): BrowserImportAuthenticatedData {
  return parseContract(AuthenticatedDataSchema, value, 'authenticatedData')
}

const AdmissionSchema: z.ZodType<BrowserImportAdmission> = z
  .strictObject({
    importId: zUuid,
    ownerUserId: zUserId,
    approvedBy: zUserId,
    approvedAt: zTimestamp,
    source: z.strictObject({
      browser: z.enum(['chrome', 'arc', 'brave', 'edge', 'safari']),
      profileOrdinal: z.number().int().min(1).max(1_024)
    }),
    sitesDigest: zKeyId,
    siteCount: z.number().int().min(1).max(BROWSER_IMPORT_MAX_SITES),
    skippedSiteCount: z.number().int().min(0).max(BROWSER_IMPORT_MAX_SITES),
    selectedAgents: AgentsSchema,
    recipientBasis: RecipientBasisSchema,
    recipient: RecipientSchema,
    expiresAt: zTimestamp,
    consent: z.literal('explicit_owner_approval')
  })
  .superRefine((admission, ctx) => {
    if (admission.approvedBy !== admission.ownerUserId) {
      ctx.addIssue({ code: 'custom', path: ['approvedBy'], message: 'only the owner may approve import' })
    }

    if (admission.expiresAt <= admission.approvedAt) {
      ctx.addIssue({ code: 'custom', path: ['expiresAt'], message: 'consent expiry must follow approval' })
    }

    if (admission.skippedSiteCount > admission.siteCount) {
      ctx.addIssue({ code: 'custom', path: ['skippedSiteCount'], message: 'skipped count cannot exceed site count' })
    }

    if (admission.recipientBasis === 'primary_default' && admission.selectedAgents.length !== 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['selectedAgents'],
        message: 'primary_default addresses exactly the primary agent'
      })
    }
  })

export function parseAdmission(value: unknown): BrowserImportAdmission {
  return parseContract(AdmissionSchema, value, 'admission')
}

/** Lowercase hex SHA-256 of the bytes a base64url string decodes to. */
function ciphertextDigestOf(ciphertext: string): string {
  return createHash('sha256').update(Buffer.from(ciphertext, 'base64url')).digest('hex')
}

const EnvelopeSchema: z.ZodType<BrowserImportEnvelope> = z
  .strictObject({
    authenticatedData: AuthenticatedDataSchema,
    admissionDigest: zSha256Hex,
    ciphertextDigest: zSha256Hex,
    recipient: RecipientSchema,
    signer: z.strictObject({ deviceServiceId: zUuid, approvalKeyId: zKeyId }),
    signatureAlgorithm: z.literal('ECDSA_P256_SHA256_P1363'),
    signature: zSignature,
    hpke: z.strictObject({
      mode: z.literal('base'),
      info: z.literal(BROWSER_IMPORT_HPKE_INFO),
      aadEncoding: z.literal('RFC8785_JCS_UTF8'),
      kem: z.literal('DHKEM_X25519_HKDF_SHA256'),
      kdf: z.literal('HKDF_SHA256'),
      aead: z.literal('AES_256_GCM'),
      encapsulatedKey: zBase64url(43),
      ciphertext: zBase64url().refine(
        v => Math.floor((v.length * 3) / 4) <= BROWSER_IMPORT_MAX_CIPHERTEXT_BYTES,
        'ciphertext exceeds 128 MiB'
      )
    }),
    relayAccess: z.literal('ciphertext_only')
  })
  .superRefine((envelope, ctx) => {
    const aad = envelope.authenticatedData

    if (aad.expiresAt <= aad.createdAt) {
      ctx.addIssue({
        code: 'custom',
        path: ['authenticatedData', 'expiresAt'],
        message: 'import expiry must follow creation'
      })
    }

    if (aad.expiresAt > aad.createdAt + BROWSER_IMPORT_MAX_TTL_MS) {
      ctx.addIssue({
        code: 'custom',
        path: ['authenticatedData', 'expiresAt'],
        message: 'import lifetime exceeds limit'
      })
    }

    if (envelope.recipient.computerId !== aad.computerId) {
      ctx.addIssue({
        code: 'custom',
        path: ['recipient', 'computerId'],
        message: 'recipient computer must be bound in authenticated data'
      })
    }

    if (envelope.recipient.attachmentEpoch !== aad.attachmentEpoch) {
      ctx.addIssue({
        code: 'custom',
        path: ['recipient', 'attachmentEpoch'],
        message: 'recipient epoch must be bound in authenticated data'
      })
    }

    if (ciphertextDigestOf(envelope.hpke.ciphertext) !== envelope.ciphertextDigest) {
      ctx.addIssue({ code: 'custom', path: ['ciphertextDigest'], message: 'ciphertext digest mismatch' })
    }
  })

export function parseEnvelope(value: unknown): BrowserImportEnvelope {
  return parseContract(EnvelopeSchema, value, 'envelope')
}

const signedMetaSchema = <Signer extends string>(signer: Signer): z.ZodType<SignedMeta<Signer>> =>
  z.strictObject({
    requestId: zUuid,
    commandId: zUuid,
    signer: z.literal(signer),
    signerKeyId: zKeyId,
    sequence: zEpoch,
    issuedAt: zTimestamp,
    expiresAt: zTimestamp,
    nonce: zKeyId,
    signature: zSignature
  })

const RecipientKeyRecordSchema: z.ZodType<BrowserImportRecipientKeyRecord> = z.strictObject({
  meta: signedMetaSchema('platform_controller'),
  binding: z.strictObject({ ownerUserId: zUserId, agentPrincipal: zUuid, computerId: zUuid }),
  attachmentEpoch: zEpoch,
  hpkeKeyId: zKeyId,
  hpkePublicKey: zBase64url(43),
  kem: z.literal('DHKEM_X25519_HKDF_SHA256'),
  publishedAt: zTimestamp,
  pinning: z.literal('computer_attachment_epoch')
})

const RecipientKeyReadRequestSchema: z.ZodType<BrowserImportRecipientKeyReadRequest> = z.strictObject({
  meta: signedMetaSchema('owner_client'),
  ownerUserId: zUserId,
  computerId: zUuid,
  attachmentEpoch: zEpoch
})

/** Shape only: `decideBrowserImportRecipientKey` applies the key-id rule in the contract's own order. */
export function parseRecipientKeyRecordShape(value: unknown): BrowserImportRecipientKeyRecord {
  return parseContract(RecipientKeyRecordSchema, value, 'recipientKey')
}

/** Shape plus the rule that the key id hashes the raw public key. */
export function parseRecipientKeyRecord(value: unknown): BrowserImportRecipientKeyRecord {
  const record = parseRecipientKeyRecordShape(value)

  if (browserImportHpkeKeyId(record.hpkePublicKey) !== record.hpkeKeyId) {
    fail('recipientKey.hpkeKeyId', 'HPKE key id must hash the raw public key')
  }

  return record
}

export function parseRecipientKeyReadRequest(value: unknown): BrowserImportRecipientKeyReadRequest {
  return parseContract(RecipientKeyReadRequestSchema, value, 'recipientKeyRead')
}

// ------------------------------------------------------------------ canonical bytes

function requireUnicodeScalarString(value: string): void {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)

    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1)

      if (next < 0xdc00 || next > 0xdfff) {
        throw new TypeError('JCS requires Unicode scalar strings')
      }

      index += 1
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      throw new TypeError('JCS requires Unicode scalar strings')
    }
  }
}

/** RFC 8785 JSON Canonicalization: sorted keys, no whitespace, no Unicode normalization. */
export function jcsJson(value: unknown): string {
  if (value === null || typeof value === 'boolean') {
    return JSON.stringify(value)
  }

  if (typeof value === 'string') {
    requireUnicodeScalarString(value)

    return JSON.stringify(value)
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new TypeError('JCS forbids non-finite numbers')
    }

    return JSON.stringify(value)
  }

  if (Array.isArray(value)) {
    return `[${value.map(jcsJson).join(',')}]`
  }

  if (typeof value !== 'object' || value === undefined) {
    throw new TypeError('value is not JSON')
  }

  const object = value as Record<string, unknown>
  const keys = Object.keys(object).sort()

  for (const key of keys) {
    requireUnicodeScalarString(key)
  }

  return `{${keys.map(key => `${JSON.stringify(key)}:${jcsJson(object[key])}`).join(',')}}`
}

const sha256 = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest()
const utf8 = (value: string) => new TextEncoder().encode(value)

/** RFC 8785 JCS UTF-8 bytes used verbatim as the HPKE AAD. */
export function browserImportAadBytes(authenticatedData: BrowserImportAuthenticatedData): Uint8Array {
  return utf8(jcsJson(parseAuthenticatedData(authenticatedData)))
}

/** SHA-256 hex of RFC 8785 JCS UTF-8 for the complete consent/admission record. */
export function browserImportAdmissionDigest(admission: BrowserImportAdmission): string {
  return sha256(utf8(jcsJson(parseAdmission(admission)))).toString('hex')
}

/** SHA-256 over JCS [{site,decision}] sorted by site, as unpadded base64url. */
export function browserImportSitesDigest(siteSelections: readonly BrowserImportSiteSelection[]): string {
  const selections = parseContract(SiteSelectionsSchema, siteSelections, 'siteSelections')

  const rows = selections
    .map(({ domain, disposition }) => ({ site: domain, decision: disposition }))
    .sort((left, right) => (left.site < right.site ? -1 : left.site > right.site ? 1 : 0))

  return sha256(utf8(jcsJson(rows))).toString('base64url')
}

/** Canonical plaintext bytes sealed by the browser-import HPKE envelope. */
export function browserImportBundleBytes(bundle: BrowserStorageStateBundle): Uint8Array {
  return utf8(jcsJson(parseBundle(bundle)))
}

/** base64url(SHA-256(raw X25519 public key)). */
export function browserImportHpkeKeyId(hpkePublicKey: string): string {
  return sha256(Buffer.from(parseContract(zBase64url(43), hpkePublicKey, 'hpkePublicKey'), 'base64url')).toString(
    'base64url'
  )
}

/**
 * The P-256 approval-key signature input: `utf8('atum.browser-import/v1\0') || aad || 0x00 || raw32(admissionDigest)
 * || raw32(ciphertextDigest)`. An envelope satisfies the parameter, as do its parts before it is signed.
 */
export function browserImportSignatureBytes(parts: {
  authenticatedData: BrowserImportAuthenticatedData
  admissionDigest: string
  ciphertextDigest: string
}): Uint8Array {
  return Buffer.concat([
    utf8(`${BROWSER_IMPORT_HPKE_INFO}\0`),
    browserImportAadBytes(parts.authenticatedData),
    Uint8Array.of(0),
    Buffer.from(parseContract(zSha256Hex, parts.admissionDigest, 'admissionDigest'), 'hex'),
    Buffer.from(parseContract(zSha256Hex, parts.ciphertextDigest, 'ciphertextDigest'), 'hex')
  ])
}

/**
 * `device-service/3` signed bytes for a message carrying a `meta`: the domain, the message name and a NUL, then
 * the canonical body with `meta.signature` removed (`cloudDeviceSignedBytes` in `@atum/protocol`).
 */
export function cloudDeviceSignedBytes(message: string, value: { meta: { signature: string } }): Uint8Array {
  const { signature: _signature, ...meta } = value.meta

  return utf8(`${DEVICE_SERVICE_V3_SIGNING_DOMAIN}${message}\0${canonicalJson({ ...value, meta })}`)
}

// ------------------------------------------------------------------ recipient key trust

export interface BrowserImportRecipientKeyContext {
  authenticatedOwnerUserId: string | null
  ownerUserId: string
  computerId: string
  attachmentEpoch: number
  pinnedControllerKeyIds: readonly string[]
  verifiedSignature: { valid: boolean; signerKeyId: string }
}

export type BrowserImportRecipientKeyRefusal =
  | 'owner_unauthenticated'
  | 'wrong_owner'
  | 'wrong_computer'
  | 'stale_attachment_epoch'
  | 'unpinned_controller_key'
  | 'forged_controller_signature'
  | 'hpke_key_id_mismatch'

export type BrowserImportRecipientKeyDecision =
  | { outcome: 'accepted'; reason: 'owner_authenticated_controller_key'; hpkeKeyId: string; hpkePublicKey: string }
  | { outcome: 'refused'; reason: BrowserImportRecipientKeyRefusal }

/** The Mac's admission of a recipient key, in the contract's order (`decideBrowserImportRecipientKey`). */
export function decideBrowserImportRecipientKey(
  requestValue: unknown,
  recordValue: unknown,
  context: BrowserImportRecipientKeyContext
): BrowserImportRecipientKeyDecision {
  const request = parseRecipientKeyReadRequest(requestValue)
  const record = parseRecipientKeyRecordShape(recordValue)

  const refuse = (reason: BrowserImportRecipientKeyRefusal): BrowserImportRecipientKeyDecision => ({
    outcome: 'refused',
    reason
  })

  if (context.authenticatedOwnerUserId === null) {
    return refuse('owner_unauthenticated')
  }

  if (context.authenticatedOwnerUserId !== context.ownerUserId || request.ownerUserId !== context.ownerUserId) {
    return refuse('wrong_owner')
  }

  if (request.computerId !== context.computerId) {
    return refuse('wrong_computer')
  }

  if (request.attachmentEpoch !== context.attachmentEpoch) {
    return refuse('stale_attachment_epoch')
  }

  if (!context.pinnedControllerKeyIds.includes(record.meta.signerKeyId)) {
    return refuse('unpinned_controller_key')
  }

  if (!context.verifiedSignature.valid || context.verifiedSignature.signerKeyId !== record.meta.signerKeyId) {
    return refuse('forged_controller_signature')
  }

  if (record.binding.ownerUserId !== context.ownerUserId) {
    return refuse('wrong_owner')
  }

  if (record.binding.computerId !== context.computerId) {
    return refuse('wrong_computer')
  }

  if (record.attachmentEpoch !== context.attachmentEpoch) {
    return refuse('stale_attachment_epoch')
  }

  if (browserImportHpkeKeyId(record.hpkePublicKey) !== record.hpkeKeyId) {
    return refuse('hpke_key_id_mismatch')
  }

  return {
    outcome: 'accepted',
    reason: 'owner_authenticated_controller_key',
    hpkeKeyId: record.hpkeKeyId,
    hpkePublicKey: record.hpkePublicKey
  }
}

// ------------------------------------------------------------------ site filter

export interface BrowserImportVerifiedSites {
  sitesDigest: string
  siteCount: number
  skippedSiteCount: number
  includedSites: string[]
  skippedSites: string[]
}

const normalizedCookieDomain = (domain: string) => (domain.startsWith('.') ? domain.slice(1) : domain)
const domainWithinSite = (domain: string, site: string) => domain === site || domain.endsWith(`.${site}`)

/**
 * The cloud's post-decryption cookie gate, mirrored so the Mac selects exactly what the cloud will keep: a cookie
 * is allowed when its domain equals or sits below an included site and below no skipped one.
 */
export function isBrowserCookieDomainAllowed(cookieDomain: string, sites: BrowserImportVerifiedSites): boolean {
  const domain = normalizedCookieDomain(cookieDomain)

  if (sites.skippedSites.some(site => domainWithinSite(domain, site))) {
    return false
  }

  return sites.includedSites.some(site => domainWithinSite(domain, site))
}

/** The verified include/skip set the Mac derives from its own selections (the cloud recomputes it after decrypt). */
export function verifiedSitesOf(siteSelections: readonly BrowserImportSiteSelection[]): BrowserImportVerifiedSites {
  const selections = parseContract(SiteSelectionsSchema, siteSelections, 'siteSelections')
  const skipped = selections.filter(({ disposition }) => disposition === 'skipped_default')

  return {
    sitesDigest: browserImportSitesDigest(selections),
    siteCount: selections.length,
    skippedSiteCount: skipped.length,
    includedSites: selections
      .filter(({ disposition }) => disposition !== 'skipped_default')
      .map(({ domain }) => domain),
    skippedSites: skipped.map(({ domain }) => domain)
  }
}
