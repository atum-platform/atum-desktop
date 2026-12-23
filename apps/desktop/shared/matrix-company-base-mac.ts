import { z } from 'zod'

import type { MatrixIdentity } from './matrix'

/**
 * Shared client contract for `atum.company-base-mac/1` (REQ-TEAMSPACE-SIMPLE-BASE-01 · Slice S3).
 *
 * Strictly separate from Personal Work (0592) and Company Work (0646).
 * Browser-safe: never imports Node-only crypto or Personal/Company Work modules.
 * Metadata only: every wire schema is `z.strictObject` so any leaked credential/secret fails closed.
 */
export const COMPANY_BASE_MAC_CONTRACT = 'atum.company-base-mac/1' as const
export const COMPANY_BASE_MAC_CONTRACT_HEADER = 'x-atum-company-base-mac-contract' as const
export const COMPANY_BASE_MAC_CONTRACT_HEADER_VALUE = '1' as const
export const COMPANY_BASE_MAC_PROOF_DOMAIN = 'atum.company-base-mac.v1\u0000PossessionProof\u0000' as const

export const COMPANY_BASE_MAC_LIMITS = Object.freeze({
  proofMaxTtlSeconds: 120,
  defaultProofTtlSeconds: 60,
  minExpirySeconds: 60,
  maxExpirySeconds: 30 * 86_400,
  defaultExpirySeconds: 14 * 86_400,
  grantMaxTtlSeconds: 120,
  defaultHeartbeatMaxAgeSeconds: 300,
  allowedEndpointSuffixes: ['.atumplatform.com'] as readonly string[]
} as const)

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u
const HEX64_RE = /^[0-9a-f]{64}$/u
const ENROLLMENT_ID_RE = /^[A-Za-z0-9:._-]{1,128}$/u
const NONCE_RE = /^[A-Za-z0-9_-]{22,128}$/u
// Unpadded base64url of a 64-byte signature (Ed25519 or ES256 IEEE P1363 r||s).
const SIG64_B64U_RE = /^[A-Za-z0-9_-]{85}[AQgw]$/u
const UTC_ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/u
const ENDPOINT_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u
const ED25519_PEM_RE = /^-----BEGIN PUBLIC KEY-----\n[A-Za-z0-9+/=\n]{40,200}\n-----END PUBLIC KEY-----\n?$/u
const ENDPOINT_WIRE_RE = /^https:\/\/[a-z0-9.-]+$/u

const uuidSchema = z.string().regex(UUID_RE)
const hex64Schema = z.string().regex(HEX64_RE)
const epochSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)
const positiveEpochSchema = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)
const enrollmentEpochSchema = z.number().int().min(1).max(999_999_999)

export function isValidCompanyBaseMacUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value)
}

/**
 * Independent canonical endpoint validation matching Platform `packages/protocol/src/company-base-mac.ts`.
 * Refuses arbitrary URLs, `.trycloudflare.com`, IPs, ports, userinfo, paths, queries, fragments,
 * uppercase, or non-allowed domain suffixes.
 */
export function isAllowedCompanyBaseMacEndpoint(
  endpoint: unknown,
  allowedSuffixes: readonly string[] = COMPANY_BASE_MAC_LIMITS.allowedEndpointSuffixes
): endpoint is string {
  if (typeof endpoint !== 'string' || endpoint.length < 12 || endpoint.length > 255) {
    return false
  }

  if (!endpoint.startsWith('https://')) {
    return false
  }

  const host = endpoint.slice('https://'.length)

  if (host.endsWith('.trycloudflare.com')) {
    return false
  }

  if (
    !host ||
    host.length > 253 ||
    host.includes('/') ||
    host.includes(':') ||
    host.includes('@') ||
    host.includes('?') ||
    host.includes('#') ||
    host.includes('\\') ||
    host.includes('%')
  ) {
    return false
  }

  const labels = host.split('.')

  if (labels.length < 3 || labels.some(label => !ENDPOINT_LABEL_RE.test(label))) {
    return false
  }

  return allowedSuffixes.some(suffix => {
    const normalized = suffix.trim().toLowerCase()

    return (
      normalized.startsWith('.') &&
      normalized.length > 2 &&
      !normalized.includes('..') &&
      host.endsWith(normalized) &&
      host.length > normalized.length
    )
  })
}

export const CompanyBaseMacEndpointSchema = z
  .string()
  .refine(value => isAllowedCompanyBaseMacEndpoint(value), 'invalid_endpoint')

export const COMPANY_BASE_MAC_STATES = ['unset', 'active', 'cleared'] as const
export const CompanyBaseMacStateSchema = z.enum(COMPANY_BASE_MAC_STATES)
export type CompanyBaseMacState = z.infer<typeof CompanyBaseMacStateSchema>

export const COMPANY_BASE_MAC_ACTOR_ROLES = ['owner', 'admin', 'member'] as const
export const CompanyBaseMacActorRoleSchema = z.enum(COMPANY_BASE_MAC_ACTOR_ROLES)
export type CompanyBaseMacActorRole = z.infer<typeof CompanyBaseMacActorRoleSchema>

export const COMPANY_BASE_MAC_CLEAR_REASONS = [
  'manual_clear',
  'replaced',
  'custodian_role_lost',
  'custodian_departed',
  'custodian_deleted',
  'company_retired',
  'device_revoked',
  'device_rotated',
  'device_reassigned',
  'expired'
] as const
export const CompanyBaseMacClearReasonSchema = z.enum(COMPANY_BASE_MAC_CLEAR_REASONS)
export type CompanyBaseMacClearReason = z.infer<typeof CompanyBaseMacClearReasonSchema>

export const COMPANY_BASE_MAC_REFUSAL_STATUS = Object.freeze({
  invalid: 400,
  invalid_expiry: 400,
  invalid_endpoint: 400,
  unauthenticated: 401,
  capability_off: 403,
  rollout_held: 403,
  authority_denied: 403,
  device_not_owned: 403,
  bad_proof: 403,
  custodian_invalid: 403,
  company_inactive: 403,
  grant_revoked: 403,
  grant_scope_mismatch: 403,
  grant_not_found: 404,
  proof_replayed: 409,
  epoch_conflict: 409,
  epoch_revoked: 409,
  base_mac_inactive: 409,
  base_mac_expired: 409,
  base_mac_stale_heartbeat: 409,
  device_inactive: 409,
  grant_replayed: 409,
  grant_expired: 409,
  contract_unsupported: 426,
  rate_limited: 429,
  unavailable: 503
} as const)

export type CompanyBaseMacRefusalCode = keyof typeof COMPANY_BASE_MAC_REFUSAL_STATUS
export type CompanyBaseMacErrorCode = CompanyBaseMacRefusalCode | 'local_device_not_ready'

export function isCompanyBaseMacRefusalCode(value: unknown): value is CompanyBaseMacRefusalCode {
  return typeof value === 'string' && Object.hasOwn(COMPANY_BASE_MAC_REFUSAL_STATUS, value)
}

/**
 * Metadata-only status projection. Strict object: any credential/secret key fails validation.
 */
export const CompanyBaseMacStatusSchema = z.strictObject({
  companyId: uuidSchema,
  state: CompanyBaseMacStateSchema,
  epoch: epochSchema,
  ready: z.boolean(),
  expired: z.boolean(),
  heartbeatFresh: z.boolean(),
  deviceServiceId: uuidSchema.nullable(),
  enrollmentEpoch: enrollmentEpochSchema.nullable(),
  enrollmentId: z.string().regex(ENROLLMENT_ID_RE).nullable(),
  environmentId: uuidSchema.nullable(),
  environmentKeySha256: hex64Schema.nullable(),
  endpoint: z.string().regex(ENDPOINT_WIRE_RE).nullable(),
  custodianPrincipal: uuidSchema.nullable(),
  expiresAt: z.string().regex(UTC_ISO_RE).nullable(),
  lastHeartbeatAt: z.string().regex(UTC_ISO_RE).nullable(),
  clearReason: CompanyBaseMacClearReasonSchema.nullable(),
  updatedBy: uuidSchema.nullable(),
  updatedAt: z.string().regex(UTC_ISO_RE).nullable()
})
export type CompanyBaseMacStatus = z.infer<typeof CompanyBaseMacStatusSchema>

export const CompanyBaseMacStatusResponseSchema = z.strictObject({
  ok: z.literal(true),
  actorRole: CompanyBaseMacActorRoleSchema,
  status: CompanyBaseMacStatusSchema
})
export type CompanyBaseMacStatusResponse = z.infer<typeof CompanyBaseMacStatusResponseSchema>

export const CompanyBaseMacProofPayloadSchema = z.strictObject({
  operation: z.literal('company_base_mac_set'),
  companyId: uuidSchema,
  deviceServiceId: uuidSchema,
  enrollmentId: z.string().regex(ENROLLMENT_ID_RE),
  enrollmentEpoch: enrollmentEpochSchema,
  environmentId: uuidSchema,
  environmentKeySha256: hex64Schema,
  expectedEpoch: epochSchema,
  endpoint: z.string().regex(ENDPOINT_WIRE_RE),
  bodyDigest: hex64Schema,
  nonce: z.string().regex(NONCE_RE),
  expiresAt: z.number().int().min(1)
})
export type CompanyBaseMacProofPayload = z.infer<typeof CompanyBaseMacProofPayloadSchema>

export const CompanyBaseMacDeviceProofSchema = z.strictObject({
  payload: CompanyBaseMacProofPayloadSchema,
  signature: z.string().regex(SIG64_B64U_RE)
})
export type CompanyBaseMacDeviceProof = z.infer<typeof CompanyBaseMacDeviceProofSchema>

export const CompanyBaseMacEnvironmentProofSchema = z.strictObject({
  environmentKeyPem: z.string().regex(ED25519_PEM_RE),
  signature: z.string().regex(SIG64_B64U_RE)
})
export type CompanyBaseMacEnvironmentProof = z.infer<typeof CompanyBaseMacEnvironmentProofSchema>

export const CompanyBaseMacSetBodySchema = z.strictObject({
  deviceServiceId: uuidSchema,
  enrollmentId: z.string().regex(ENROLLMENT_ID_RE),
  enrollmentEpoch: enrollmentEpochSchema,
  environmentId: uuidSchema,
  endpoint: z.string().regex(ENDPOINT_WIRE_RE),
  expectedEpoch: epochSchema,
  expiresAt: z.number().int().min(1)
})
export type CompanyBaseMacSetBody = z.infer<typeof CompanyBaseMacSetBodySchema>

export const CompanyBaseMacSetRequestSchema = CompanyBaseMacSetBodySchema.extend({
  proof: CompanyBaseMacDeviceProofSchema,
  environmentProof: CompanyBaseMacEnvironmentProofSchema
})
export type CompanyBaseMacSetRequest = z.infer<typeof CompanyBaseMacSetRequestSchema>

export const CompanyBaseMacRevocationSummarySchema = z.strictObject({
  changed: z.boolean(),
  clearedEpoch: positiveEpochSchema.nullable(),
  newEpoch: epochSchema,
  revokedGrants: z.number().int().min(0),
  cancelledInflightGrants: z.number().int().min(0),
  cancelledTurns: z.number().int().min(0)
})
export type CompanyBaseMacRevocationSummary = z.infer<typeof CompanyBaseMacRevocationSummarySchema>

export const CompanyBaseMacSetResponseSchema = z.strictObject({
  ok: z.literal(true),
  status: CompanyBaseMacStatusSchema,
  replaced: CompanyBaseMacRevocationSummarySchema.nullable()
})
export type CompanyBaseMacSetResponse = z.infer<typeof CompanyBaseMacSetResponseSchema>

export const CompanyBaseMacClearRequestSchema = z.strictObject({
  expectedEpoch: epochSchema.optional()
})
export type CompanyBaseMacClearRequest = z.infer<typeof CompanyBaseMacClearRequestSchema>

export const CompanyBaseMacClearResponseSchema = z.strictObject({
  ok: z.literal(true),
  alreadyCleared: z.boolean(),
  status: CompanyBaseMacStatusSchema,
  revocation: CompanyBaseMacRevocationSummarySchema.optional()
})
export type CompanyBaseMacClearResponse = z.infer<typeof CompanyBaseMacClearResponseSchema>

export const CompanyBaseMacErrorResponseSchema = z.strictObject({
  error: z.string().refine(isCompanyBaseMacRefusalCode, 'unknown_refusal_code'),
  currentEpoch: epochSchema.optional()
})
export type CompanyBaseMacErrorResponse = z.infer<typeof CompanyBaseMacErrorResponseSchema>

/**
 * Reject lone UTF-16 surrogates to match Platform's `companyWorkCanonicalJson`.
 */
function assertUnicodeScalars(value: string): void {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)

    if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(index + 1)

      if (!(next >= 0xdc00 && next <= 0xdfff)) {
        throw new TypeError('invalid_unicode_scalar')
      }

      index += 1
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      throw new TypeError('invalid_unicode_scalar')
    }
  }
}

/**
 * Deterministic canonical JSON identical to Platform's `companyWorkCanonicalJson`:
 * sorted plain object keys, safe integers only, valid Unicode scalars.
 */
export function companyBaseMacCanonicalJson(value: unknown): string {
  if (value === null || typeof value === 'boolean') {
    return JSON.stringify(value)
  }

  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new TypeError('companyBaseMacCanonicalJson permits safe integers only')
    }

    return JSON.stringify(value)
  }

  if (typeof value === 'string') {
    assertUnicodeScalars(value)

    return JSON.stringify(value)
  }

  if (Array.isArray(value)) {
    return `[${Array.from(value, item => companyBaseMacCanonicalJson(item)).join(',')}]`
  }

  if (typeof value === 'object') {
    const proto = Object.getPrototypeOf(value)

    if (proto !== Object.prototype && proto !== null) {
      throw new TypeError('canonical JSON requires a plain object')
    }

    const record = value as Record<string, unknown>
    const keys = Object.keys(record).sort()

    for (const key of keys) {
      assertUnicodeScalars(key)
    }

    return `{${keys.map(key => `${JSON.stringify(key)}:${companyBaseMacCanonicalJson(record[key])}`).join(',')}}`
  }

  throw new TypeError('unsupported value in companyBaseMacCanonicalJson')
}

/**
 * Exact domain-separated bytes signed by the enrolled Mac identity key and countersigned
 * (over SHA-256) by the Work environment Ed25519 key.
 */
export function companyBaseMacProofBytes(payload: CompanyBaseMacProofPayload): Uint8Array {
  return new TextEncoder().encode(
    COMPANY_BASE_MAC_PROOF_DOMAIN + companyBaseMacCanonicalJson(CompanyBaseMacProofPayloadSchema.parse(payload))
  )
}

// ------------------------------------------------------------------ Closed IPC Input Parsers

const CompanyBaseMacGetInputSchema = z.strictObject({
  companyId: uuidSchema
})

export type CompanyBaseMacGetInput = z.infer<typeof CompanyBaseMacGetInputSchema>

const CompanyBaseMacSetInputSchema = z.strictObject({
  companyId: uuidSchema,
  expectedEpoch: epochSchema,
  expirySeconds: z
    .number()
    .int()
    .gt(COMPANY_BASE_MAC_LIMITS.minExpirySeconds)
    .lte(COMPANY_BASE_MAC_LIMITS.maxExpirySeconds)
    .optional()
})

export type CompanyBaseMacSetInput = z.infer<typeof CompanyBaseMacSetInputSchema>

const CompanyBaseMacClearInputSchema = z.strictObject({
  companyId: uuidSchema,
  expectedEpoch: epochSchema.optional()
})

export type CompanyBaseMacClearInput = z.infer<typeof CompanyBaseMacClearInputSchema>

export function parseCompanyBaseMacGetInput(value: unknown): CompanyBaseMacGetInput | null {
  const parsed = CompanyBaseMacGetInputSchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

export function parseCompanyBaseMacSetInput(value: unknown): CompanyBaseMacSetInput | null {
  const parsed = CompanyBaseMacSetInputSchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

export function parseCompanyBaseMacClearInput(value: unknown): CompanyBaseMacClearInput | null {
  const parsed = CompanyBaseMacClearInputSchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

// ------------------------------------------------------------------ Strict Wire Decoders

export function decodeCompanyBaseMacStatusResponse(
  raw: unknown,
  expectedCompanyId: string
): CompanyBaseMacStatusResponse | null {
  const parsed = CompanyBaseMacStatusResponseSchema.safeParse(raw)

  if (!parsed.success || parsed.data.status.companyId !== expectedCompanyId) {
    return null
  }

  return parsed.data
}

export function decodeCompanyBaseMacSetResponse(
  raw: unknown,
  expectedCompanyId: string
): CompanyBaseMacSetResponse | null {
  const parsed = CompanyBaseMacSetResponseSchema.safeParse(raw)

  if (!parsed.success || parsed.data.status.companyId !== expectedCompanyId) {
    return null
  }

  return parsed.data
}

export function decodeCompanyBaseMacClearResponse(
  raw: unknown,
  expectedCompanyId: string
): CompanyBaseMacClearResponse | null {
  const parsed = CompanyBaseMacClearResponseSchema.safeParse(raw)

  if (!parsed.success || parsed.data.status.companyId !== expectedCompanyId) {
    return null
  }

  return parsed.data
}

export function decodeCompanyBaseMacErrorResponse(raw: unknown): CompanyBaseMacErrorResponse | null {
  const parsed = CompanyBaseMacErrorResponseSchema.safeParse(raw)

  return parsed.success ? parsed.data : null
}

// ------------------------------------------------------------------ Renderer-Facing Metadata Types

/**
 * Metadata-only projection passed to the renderer. Never carries credentials, tokens, or private keys.
 */
export interface CompanyBaseMacStatusView {
  readonly actorRole: CompanyBaseMacActorRole
  readonly canManage: boolean
  readonly status: CompanyBaseMacStatus
  readonly isThisMac: boolean
  readonly localDeviceServiceId: string | null
  readonly localMacReady: boolean
  readonly activeDeviceDisplayName: string | null
}

export interface CompanyBaseMacFailure {
  readonly ok: false
  readonly error: CompanyBaseMacErrorCode
  readonly status?: number
  readonly currentEpoch?: number
}

export type CompanyBaseMacGetResult =
  | { readonly ok: true; readonly view: CompanyBaseMacStatusView }
  | CompanyBaseMacFailure

export type CompanyBaseMacSetResult =
  | {
      readonly ok: true
      readonly view: CompanyBaseMacStatusView
      readonly replaced: CompanyBaseMacRevocationSummary | null
    }
  | CompanyBaseMacFailure

export type CompanyBaseMacClearResult =
  | {
      readonly ok: true
      readonly view: CompanyBaseMacStatusView
      readonly alreadyCleared: boolean
      readonly revocation?: CompanyBaseMacRevocationSummary
    }
  | CompanyBaseMacFailure

/** Renderer-facing bridge exposed on `window.atumMatrix.companyBaseMac`. */
export interface MatrixCompanyBaseMacBridge {
  get(companyId: string, identity?: MatrixIdentity): Promise<CompanyBaseMacGetResult>
  set(
    companyId: string,
    input: { expectedEpoch: number; expirySeconds?: number },
    identity?: MatrixIdentity
  ): Promise<CompanyBaseMacSetResult>
  clear(
    companyId: string,
    input?: { expectedEpoch?: number },
    identity?: MatrixIdentity
  ): Promise<CompanyBaseMacClearResult>
}
