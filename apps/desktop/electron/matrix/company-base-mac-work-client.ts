import { createPublicKey, verify } from 'node:crypto'

import { z } from 'zod'

import {
  COMPANY_BASE_MAC_CONTRACT,
  COMPANY_BASE_MAC_CONTRACT_HEADER,
  COMPANY_BASE_MAC_CONTRACT_HEADER_VALUE,
  isAllowedCompanyBaseMacEndpoint,
  isValidCompanyBaseMacUuid
} from '../../shared/matrix-company-base-mac'

import {
  companyBaseMacEnvironmentKeySha256,
  type CompanyBaseMacLocalEnvironment,
  normalizeCompanyBaseMacEnvironmentKeyPem
} from './company-base-mac'
import { readDomainJson } from './domain'

export const COMPANY_BASE_MAC_WORK_LOCAL_PREFIX = '/atum/company-base/v1/local' as const
export const COMPANY_BASE_MAC_WORK_GET_TIMEOUT_MS = 3_000
export const COMPANY_BASE_MAC_WORK_COUNTERSIGN_TIMEOUT_MS = 5_000
export const COMPANY_BASE_MAC_WORK_REVOKE_TIMEOUT_MS = 2_500

const MAX_LOCAL_RESPONSE_BYTES = 64 * 1024
const MAX_BEARER_TOKEN_LENGTH = 16_384
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u
const HEX64_RE = /^[0-9a-f]{64}$/u
const SIG64_B64U_RE = /^[A-Za-z0-9_-]{85}[AQgw]$/u
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/u
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['127.0.0.1', '::1', '[::1]', 'localhost'])

const uuidSchema = z.string().regex(UUID_RE)
const hex64Schema = z.string().regex(HEX64_RE)

const CompanyBaseMacWorkEnvironmentSchema = z.strictObject({
  companyId: uuidSchema,
  environmentId: uuidSchema.nullable(),
  environmentKeyPem: z.string().nullable(),
  environmentKeySha256: hex64Schema.nullable(),
  endpoint: z.string().nullable(),
  epoch: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  companySignedIn: z.boolean(),
  provider: z.enum(['codex', 'claude']).nullable(),
  ready: z.boolean(),
  reason: z.string().nullable()
})

const CompanyBaseMacWorkResolveResponseSchema = z.strictObject({
  ok: z.literal(true),
  contract: z.literal(COMPANY_BASE_MAC_CONTRACT),
  environment: CompanyBaseMacWorkEnvironmentSchema
})

const CompanyBaseMacWorkCountersignResponseSchema = z.strictObject({
  ok: z.literal(true),
  contract: z.literal(COMPANY_BASE_MAC_CONTRACT),
  environmentId: uuidSchema,
  environmentKeyPem: z.string(),
  environmentKeySha256: hex64Schema,
  signature: z.string().regex(SIG64_B64U_RE)
})

const CompanyBaseMacWorkRevokeResponseSchema = z.strictObject({
  ok: z.literal(true),
  contract: z.literal(COMPANY_BASE_MAC_CONTRACT),
  companyId: uuidSchema,
  previousEpoch: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  newEpoch: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  clearedPins: z.boolean(),
  cancelledTurns: z.array(z.unknown()),
  allAcknowledged: z.boolean(),
  unresolvedCount: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  environment: CompanyBaseMacWorkEnvironmentSchema
})

export interface CompanyBaseMacWorkControlTarget {
  readonly origin: string
  readonly token: string
}

export interface CompanyBaseMacWorkRevokeInput {
  readonly companyId: string
  readonly newEpoch: number
  readonly reason?: string
}

export interface CompanyBaseMacWorkClientOptions {
  /** Live loopback origin + local connector bearer token for the active Work sidecar, or null when offline. */
  readonly target: () => CompanyBaseMacWorkControlTarget | null
  readonly fetcher?: typeof fetch
  readonly allowedEndpointSuffixes?: readonly string[]
  readonly getTimeoutMs?: number
  readonly countersignTimeoutMs?: number
  readonly revokeTimeoutMs?: number
}

export interface CompanyBaseMacWorkClient {
  /** Read-only environment lookup against local `atum-work`. Never provisions or mutates; fails closed to null. */
  resolveEnvironment(companyId: string, signal: AbortSignal): Promise<CompanyBaseMacLocalEnvironment | null>
  /** Best-effort local epoch revocation after an authorized clear. Never throws and never blocks clear. */
  revokeEnvironment(input: CompanyBaseMacWorkRevokeInput, signal?: AbortSignal): Promise<boolean>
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

function isValidLocalBearerToken(token: unknown): token is string {
  return (
    typeof token === 'string' &&
    token.length > 0 &&
    token.length <= MAX_BEARER_TOKEN_LENGTH &&
    !hasDisallowedBearerChar(token)
  )
}

function decodeBase64Url(value: string): Buffer | null {
  if (typeof value !== 'string' || value.length === 0 || !BASE64URL_RE.test(value)) {
    return null
  }

  try {
    const bytes = Buffer.from(value, 'base64url')

    return bytes.toString('base64url') === value ? bytes : null
  } catch {
    return null
  }
}

function isJsonContentType(headers: Headers): boolean {
  const value = headers.get('content-type')

  return typeof value === 'string' && /^application\/json(?:\s*;|$)/iu.test(value)
}

function boundedSignal(signals: ReadonlyArray<AbortSignal | undefined>, timeoutMs: number): AbortSignal {
  const active: AbortSignal[] = [AbortSignal.timeout(timeoutMs)]

  for (const signal of signals) {
    if (signal) {
      active.push(signal)
    }
  }

  return active.length === 1 ? active[0]! : AbortSignal.any(active)
}

/**
 * Strictly validate and canonicalize a local `atum-work` loopback HTTP origin.
 * Rejects non-loopback hosts, HTTPS, userinfo, paths, queries, and fragments.
 */
export function normalizeCompanyBaseMacWorkOrigin(origin: unknown): string | null {
  if (typeof origin !== 'string' || origin.length === 0 || origin.length > 255) {
    return null
  }

  try {
    const parsed = new URL(origin)

    if (
      parsed.protocol !== 'http:' ||
      !LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase()) ||
      parsed.username ||
      parsed.password ||
      parsed.pathname !== '/' ||
      parsed.search ||
      parsed.hash
    ) {
      return null
    }

    return parsed.origin
  } catch {
    return null
  }
}

function resolveValidatedTarget(
  readTarget: () => CompanyBaseMacWorkControlTarget | null
): CompanyBaseMacWorkControlTarget | null {
  let raw: CompanyBaseMacWorkControlTarget | null

  try {
    raw = readTarget()
  } catch {
    return null
  }

  if (!raw) {
    return null
  }

  const origin = normalizeCompanyBaseMacWorkOrigin(raw.origin)

  if (!origin || !isValidLocalBearerToken(raw.token)) {
    return null
  }

  return { origin, token: raw.token }
}

/**
 * Fail-closed loopback client for `atum-work`'s isolated Company Base Mac local control routes
 * (`/atum/company-base/v1/local/*`, `atum.company-base-mac/1`).
 */
export function createCompanyBaseMacWorkClient(
  options: CompanyBaseMacWorkClientOptions
): CompanyBaseMacWorkClient {
  const fetcher = options.fetcher ?? fetch
  const getTimeoutMs = options.getTimeoutMs ?? COMPANY_BASE_MAC_WORK_GET_TIMEOUT_MS
  const countersignTimeoutMs = options.countersignTimeoutMs ?? COMPANY_BASE_MAC_WORK_COUNTERSIGN_TIMEOUT_MS
  const revokeTimeoutMs = options.revokeTimeoutMs ?? COMPANY_BASE_MAC_WORK_REVOKE_TIMEOUT_MS

  const resolveEnvironment: CompanyBaseMacWorkClient['resolveEnvironment'] = async (companyId, signal) => {
    if (!isValidCompanyBaseMacUuid(companyId) || signal.aborted) {
      return null
    }

    const target = resolveValidatedTarget(options.target)

    if (!target) {
      return null
    }

    const url = `${target.origin}${COMPANY_BASE_MAC_WORK_LOCAL_PREFIX}/environments/${encodeURIComponent(companyId)}`
    let response: Response

    try {
      response = await fetcher(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${target.token}`,
          Accept: 'application/json',
          [COMPANY_BASE_MAC_CONTRACT_HEADER]: COMPANY_BASE_MAC_CONTRACT_HEADER_VALUE
        },
        redirect: 'error',
        credentials: 'omit',
        cache: 'no-store',
        signal: boundedSignal([signal], getTimeoutMs)
      })
    } catch {
      return null
    }

    if (response.status !== 200 || !isJsonContentType(response.headers)) {
      await response.body?.cancel().catch(() => {})

      return null
    }

    let raw: unknown

    try {
      raw = await readDomainJson(response, MAX_LOCAL_RESPONSE_BYTES)
    } catch {
      return null
    }

    if (signal.aborted) {
      return null
    }

    const parsed = CompanyBaseMacWorkResolveResponseSchema.safeParse(raw)

    if (!parsed.success) {
      return null
    }

    const env = parsed.data.environment

    if (
      env.companyId !== companyId ||
      env.ready !== true ||
      env.companySignedIn !== true ||
      env.epoch < 1 ||
      env.environmentId === null ||
      env.environmentKeyPem === null ||
      env.environmentKeySha256 === null ||
      env.endpoint === null ||
      !isAllowedCompanyBaseMacEndpoint(env.endpoint, options.allowedEndpointSuffixes)
    ) {
      return null
    }

    let normalizedKeyPem: string
    let expectedKeySha256: string

    try {
      normalizedKeyPem = normalizeCompanyBaseMacEnvironmentKeyPem(env.environmentKeyPem)
      expectedKeySha256 = companyBaseMacEnvironmentKeySha256(normalizedKeyPem)
    } catch {
      return null
    }

    if (expectedKeySha256 !== env.environmentKeySha256) {
      return null
    }

    const expectedEnvironmentId = env.environmentId
    const expectedEndpoint = env.endpoint
    const expectedOrigin = target.origin
    const expectedToken = target.token
    const countersignUrl = `${expectedOrigin}${COMPANY_BASE_MAC_WORK_LOCAL_PREFIX}/environments/${encodeURIComponent(companyId)}/countersign`

    return {
      environmentId: expectedEnvironmentId,
      environmentKeyPem: normalizedKeyPem,
      endpoint: expectedEndpoint,
      countersign: async (digestSha256: Uint8Array, countersignSignal?: AbortSignal): Promise<string> => {
        if (!(digestSha256 instanceof Uint8Array) || digestSha256.byteLength !== 32) {
          throw new Error('company_base_mac_invalid_digest')
        }

        if (signal.aborted || countersignSignal?.aborted) {
          throw new Error('company_base_mac_aborted')
        }

        const liveTarget = resolveValidatedTarget(options.target)

        if (!liveTarget || liveTarget.origin !== expectedOrigin || liveTarget.token !== expectedToken) {
          throw new Error('company_base_mac_work_unavailable')
        }

        const digestBuffer = Buffer.from(digestSha256.buffer, digestSha256.byteOffset, digestSha256.byteLength)
        const digestHex = digestBuffer.toString('hex')

        const signResponse = await fetcher(countersignUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${expectedToken}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
            [COMPANY_BASE_MAC_CONTRACT_HEADER]: COMPANY_BASE_MAC_CONTRACT_HEADER_VALUE
          },
          body: JSON.stringify({ digestSha256: digestHex }),
          redirect: 'error',
          credentials: 'omit',
          cache: 'no-store',
          signal: boundedSignal([signal, countersignSignal], countersignTimeoutMs)
        })

        if (signResponse.status !== 200 || !isJsonContentType(signResponse.headers)) {
          await signResponse.body?.cancel().catch(() => {})
          throw new Error('company_base_mac_countersign_failed')
        }

        const signRaw = await readDomainJson(signResponse, MAX_LOCAL_RESPONSE_BYTES)

        if (signal.aborted || countersignSignal?.aborted) {
          throw new Error('company_base_mac_aborted')
        }

        const parsedSign = CompanyBaseMacWorkCountersignResponseSchema.safeParse(signRaw)

        if (!parsedSign.success) {
          throw new Error('company_base_mac_countersign_invalid')
        }

        const signed = parsedSign.data

        if (
          signed.environmentId !== expectedEnvironmentId ||
          signed.environmentKeySha256 !== expectedKeySha256
        ) {
          throw new Error('company_base_mac_countersign_mismatch')
        }

        const returnedKeyPem = normalizeCompanyBaseMacEnvironmentKeyPem(signed.environmentKeyPem)

        if (
          returnedKeyPem !== normalizedKeyPem ||
          companyBaseMacEnvironmentKeySha256(returnedKeyPem) !== expectedKeySha256
        ) {
          throw new Error('company_base_mac_countersign_mismatch')
        }

        const sigBytes = decodeBase64Url(signed.signature)

        if (!sigBytes || sigBytes.byteLength !== 64) {
          throw new Error('company_base_mac_countersign_invalid')
        }

        const publicKey = createPublicKey(normalizedKeyPem)

        if (!verify(null, digestBuffer, publicKey, sigBytes)) {
          throw new Error('company_base_mac_countersign_invalid')
        }

        return signed.signature
      }
    }
  }

  const revokeEnvironment: CompanyBaseMacWorkClient['revokeEnvironment'] = async (input, signal) => {
    if (
      !isValidCompanyBaseMacUuid(input.companyId) ||
      !Number.isSafeInteger(input.newEpoch) ||
      input.newEpoch < 1 ||
      (input.reason !== undefined && typeof input.reason !== 'string') ||
      signal?.aborted
    ) {
      return false
    }

    const target = resolveValidatedTarget(options.target)

    if (!target) {
      return false
    }

    const url = `${target.origin}${COMPANY_BASE_MAC_WORK_LOCAL_PREFIX}/environments/${encodeURIComponent(input.companyId)}/revoke`

    try {
      const response = await fetcher(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${target.token}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
          [COMPANY_BASE_MAC_CONTRACT_HEADER]: COMPANY_BASE_MAC_CONTRACT_HEADER_VALUE
        },
        body: JSON.stringify({
          newEpoch: input.newEpoch,
          ...(input.reason !== undefined ? { reason: input.reason } : {})
        }),
        redirect: 'error',
        credentials: 'omit',
        cache: 'no-store',
        signal: boundedSignal([signal], revokeTimeoutMs)
      })

      if (response.status !== 200 || !isJsonContentType(response.headers)) {
        await response.body?.cancel().catch(() => {})

        return false
      }

      const raw = await readDomainJson(response, MAX_LOCAL_RESPONSE_BYTES)
      const parsed = CompanyBaseMacWorkRevokeResponseSchema.safeParse(raw)

      return Boolean(
        parsed.success &&
          parsed.data.companyId === input.companyId &&
          parsed.data.newEpoch >= input.newEpoch
      )
    } catch {
      return false
    }
  }

  return {
    resolveEnvironment,
    revokeEnvironment
  }
}
