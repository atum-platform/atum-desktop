import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto'

import { z } from 'zod'

import { isMatrixIdentityFence, type MatrixIdentity } from '../../shared/matrix'
import {
  COMPANY_BASE_MAC_CONTRACT_HEADER,
  COMPANY_BASE_MAC_CONTRACT_HEADER_VALUE,
  COMPANY_BASE_MAC_LIMITS,
  COMPANY_BASE_MAC_REFUSAL_STATUS,
  type CompanyBaseMacActorRole,
  companyBaseMacCanonicalJson,
  type CompanyBaseMacClearInput,
  type CompanyBaseMacClearResult,
  type CompanyBaseMacFailure,
  type CompanyBaseMacGetResult,
  companyBaseMacProofBytes,
  type CompanyBaseMacProofPayload,
  CompanyBaseMacProofPayloadSchema,
  type CompanyBaseMacRefusalCode,
  type CompanyBaseMacSetBody,
  CompanyBaseMacSetBodySchema,
  type CompanyBaseMacSetInput,
  type CompanyBaseMacSetRequest,
  CompanyBaseMacSetRequestSchema,
  type CompanyBaseMacSetResult,
  type CompanyBaseMacStatus,
  type CompanyBaseMacStatusView,
  decodeCompanyBaseMacClearResponse,
  decodeCompanyBaseMacErrorResponse,
  decodeCompanyBaseMacSetResponse,
  decodeCompanyBaseMacStatusResponse,
  isAllowedCompanyBaseMacEndpoint,
  isValidCompanyBaseMacUuid,
  parseCompanyBaseMacClearInput,
  parseCompanyBaseMacGetInput,
  parseCompanyBaseMacSetInput
} from '../../shared/matrix-company-base-mac'

import type { NativeGrant } from './authorization'
import type { DeviceSigner } from './device/device-key'
import { readDomainJson } from './domain'
import { matchesMatrixIdentity, requireMatrixCaller } from './ipc-policy'

const MAX_RESPONSE_BYTES = 64 * 1024
const MAX_ERROR_RESPONSE_BYTES = 4 * 1024
const MAX_BEARER_TOKEN_LENGTH = 16_384
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/u
const SIG64_B64U_RE = /^[A-Za-z0-9_-]{85}[AQgw]$/u
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex')
const ED25519_PEM_RE = /^-----BEGIN PUBLIC KEY-----\n[A-Za-z0-9+/=\n]{40,200}\n-----END PUBLIC KEY-----\n?$/u
const ENROLLMENT_ID_RE = /^[A-Za-z0-9:._-]{1,128}$/u

const STATUS_ERROR_FALLBACK: Readonly<Record<number, CompanyBaseMacRefusalCode>> = {
  400: 'invalid',
  401: 'unauthenticated',
  403: 'authority_denied',
  404: 'capability_off',
  409: 'epoch_conflict',
  426: 'contract_unsupported',
  429: 'rate_limited',
  503: 'unavailable'
}

export interface CompanyBaseMacLocalDeviceIdentity {
  readonly deviceServiceId: string
  readonly enrollmentEpoch: number
  readonly enrollmentId: string
}

export interface CompanyBaseMacLocalEnvironment {
  readonly environmentId: string
  readonly environmentKeyPem: string
  readonly endpoint: string
  /** Ed25519 signature (unpadded 64-byte base64url) over the raw 32-byte SHA-256 digest of proof bytes. */
  countersign(digestSha256: Uint8Array): Promise<string>
}

/**
 * Isolated local capability provider for Company Base Mac (`atum.company-base-mac/1`).
 * Strictly separate from Personal Work (0592) and Company Work (0646).
 */
export interface CompanyBaseMacLocalProvider {
  deviceIdentity(): CompanyBaseMacLocalDeviceIdentity | null
  deviceSigner(): DeviceSigner | null
  /** Read-only lookup of the attached company runtime. Status and clear must never provision or sign. */
  resolveEnvironment(companyId: string, signal: AbortSignal): Promise<CompanyBaseMacLocalEnvironment | null>
  ownerMacDisplayName?(deviceServiceId: string): Promise<string | null>
}

export interface CompanyBaseMacRequestOptions {
  readonly signal: AbortSignal
  readonly localProvider?: CompanyBaseMacLocalProvider
  readonly fetcher?: typeof fetch
  readonly nowMs?: () => number
  readonly randomBytes?: (size: number) => Buffer
  readonly allowedEndpointSuffixes?: readonly string[]
  readonly knownActorRole?: CompanyBaseMacActorRole
}

// ------------------------------------------------------------------ Crypto & Possession Proof Helpers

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

/**
 * Canonical SHA-256 hex digest of a set request body excluding `proof` and `environmentProof`.
 * Matches Platform `packages/protocol/src/company-base-mac.ts#companyBaseMacBodyDigest`.
 */
export function companyBaseMacBodyDigest(body: Record<string, unknown>): string {
  const { proof: _proof, environmentProof: _envProof, ...rest } = body

  return createHash('sha256').update(companyBaseMacCanonicalJson(rest), 'utf8').digest('hex')
}

/**
 * Validate and normalize an Ed25519 SPKI public key PEM to strict canonical form.
 */
export function normalizeCompanyBaseMacEnvironmentKeyPem(pem: string): string {
  if (typeof pem !== 'string') {
    throw new TypeError('invalid_environment_key_pem')
  }

  const cleaned = pem.replace(/\r\n/gu, '\n').trim()

  if (!cleaned) {
    throw new TypeError('invalid_environment_key_pem')
  }

  const key = createPublicKey(cleaned)

  if (key.asymmetricKeyType !== 'ed25519') {
    throw new TypeError('environment_key_not_ed25519')
  }

  const normalized = key.export({ type: 'spki', format: 'pem' }).toString().replace(/\r\n/gu, '\n').trim()

  if (!ED25519_PEM_RE.test(normalized)) {
    throw new TypeError('invalid_environment_key_pem')
  }

  return normalized
}

/**
 * Canonical SHA-256 hex digest of the Ed25519 SPKI DER public key.
 * Matches Platform `verifyCompanyBaseMacEnvironmentProof`.
 */
export function companyBaseMacEnvironmentKeySha256(pem: string): string {
  const normalized = normalizeCompanyBaseMacEnvironmentKeyPem(pem)
  const spkiDer = createPublicKey(normalized).export({ type: 'spki', format: 'der' })

  return createHash('sha256').update(spkiDer).digest('hex')
}

/**
 * Verify an enrolled Mac's device identity signature over `companyBaseMacProofBytes(payload)`.
 * Supports native P-256 SPKI (IEEE P1363 64-byte unpadded base64url) and Ed25519 SPKI (44-byte DER).
 */
export function verifyCompanyBaseMacDeviceSignature(
  identityKeySpkiB64u: string,
  proofBytes: Uint8Array,
  signatureB64u: string
): boolean {
  if (typeof signatureB64u !== 'string' || !SIG64_B64U_RE.test(signatureB64u)) {
    return false
  }

  const spkiBytes = decodeBase64Url(identityKeySpkiB64u)
  const sigBytes = decodeBase64Url(signatureB64u)

  if (!spkiBytes || !sigBytes || sigBytes.byteLength !== 64) {
    return false
  }

  try {
    if (
      spkiBytes.byteLength === 44 &&
      spkiBytes.subarray(0, ED25519_SPKI_PREFIX.byteLength).equals(ED25519_SPKI_PREFIX)
    ) {
      const key = createPublicKey({ key: spkiBytes, format: 'der', type: 'spki' })

      if (key.asymmetricKeyType !== 'ed25519') {
        return false
      }

      return verify(null, proofBytes, key, sigBytes)
    }

    const key = createPublicKey({ key: spkiBytes, format: 'der', type: 'spki' })

    if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') {
      return false
    }

    return verify('sha256', proofBytes, { key, dsaEncoding: 'ieee-p1363' }, sigBytes)
  } catch {
    return false
  }
}

/**
 * Verify the Work environment Ed25519 countersignature over `SHA-256(companyBaseMacProofBytes(payload))`
 * and return the canonical SHA-256 hex digest of the Ed25519 SPKI DER public key, or null.
 */
export function verifyCompanyBaseMacEnvironmentSignature(
  environmentKeyPem: string,
  payload: CompanyBaseMacProofPayload,
  signatureB64u: string
): string | null {
  if (typeof signatureB64u !== 'string' || !SIG64_B64U_RE.test(signatureB64u)) {
    return null
  }

  const sigBytes = decodeBase64Url(signatureB64u)

  if (!sigBytes || sigBytes.byteLength !== 64) {
    return null
  }

  try {
    const normalized = normalizeCompanyBaseMacEnvironmentKeyPem(environmentKeyPem)
    const key = createPublicKey(normalized)
    const digest = createHash('sha256').update(companyBaseMacProofBytes(payload)).digest()

    if (!verify(null, digest, key, sigBytes)) {
      return null
    }

    const spkiDer = key.export({ format: 'der', type: 'spki' })

    return createHash('sha256').update(spkiDer).digest('hex')
  } catch {
    return null
  }
}

export interface BuildSignedCompanyBaseMacSetRequestInput {
  readonly companyId: string
  readonly expectedEpoch: number
  readonly expirySeconds?: number
  readonly device: CompanyBaseMacLocalDeviceIdentity
  readonly signer: DeviceSigner
  readonly environment: CompanyBaseMacLocalEnvironment
  readonly nowMs?: () => number
  readonly randomBytes?: (size: number) => Buffer
  readonly allowedEndpointSuffixes?: readonly string[]
}

export type BuildSignedCompanyBaseMacSetRequestResult =
  | { readonly ok: true; readonly request: CompanyBaseMacSetRequest }
  | { readonly ok: false; readonly error: CompanyBaseMacRefusalCode | 'local_device_not_ready' }

/**
 * Construct and locally verify a complete `POST /api/matrix/v1/companies/{companyId}/base-mac`
 * request carrying both the enrolled Mac possession proof and the Work environment countersignature.
 */
export async function buildSignedCompanyBaseMacSetRequest(
  input: BuildSignedCompanyBaseMacSetRequestInput
): Promise<BuildSignedCompanyBaseMacSetRequestResult> {
  const allowedSuffixes = input.allowedEndpointSuffixes ?? COMPANY_BASE_MAC_LIMITS.allowedEndpointSuffixes
  const expirySeconds = input.expirySeconds ?? COMPANY_BASE_MAC_LIMITS.defaultExpirySeconds

  if (!isValidCompanyBaseMacUuid(input.companyId)) {
    return { ok: false, error: 'invalid' }
  }

  if (
    !Number.isSafeInteger(input.expectedEpoch) ||
    input.expectedEpoch < 0 ||
    !Number.isSafeInteger(expirySeconds)
  ) {
    return { ok: false, error: 'invalid' }
  }

  if (
    expirySeconds <= COMPANY_BASE_MAC_LIMITS.minExpirySeconds ||
    expirySeconds > COMPANY_BASE_MAC_LIMITS.maxExpirySeconds
  ) {
    return { ok: false, error: 'invalid_expiry' }
  }

  if (!isAllowedCompanyBaseMacEndpoint(input.environment.endpoint, allowedSuffixes)) {
    return { ok: false, error: 'invalid_endpoint' }
  }

  if (
    !isValidCompanyBaseMacUuid(input.device.deviceServiceId) ||
    !Number.isSafeInteger(input.device.enrollmentEpoch) ||
    input.device.enrollmentEpoch < 1 ||
    !ENROLLMENT_ID_RE.test(input.device.enrollmentId) ||
    !isValidCompanyBaseMacUuid(input.environment.environmentId)
  ) {
    return { ok: false, error: 'local_device_not_ready' }
  }

  let normalizedEnvPem: string
  let environmentKeySha256: string

  try {
    normalizedEnvPem = normalizeCompanyBaseMacEnvironmentKeyPem(input.environment.environmentKeyPem)
    environmentKeySha256 = companyBaseMacEnvironmentKeySha256(normalizedEnvPem)
  } catch {
    return { ok: false, error: 'bad_proof' }
  }

  const nowSec = Math.floor((input.nowMs ?? Date.now)() / 1000)
  const expiresAt = nowSec + expirySeconds
  const proofExpiresAt = nowSec + COMPANY_BASE_MAC_LIMITS.defaultProofTtlSeconds

  if (nowSec < 1 || !Number.isSafeInteger(expiresAt) || !Number.isSafeInteger(proofExpiresAt)) {
    return { ok: false, error: 'invalid_expiry' }
  }

  const nonceBytes = (input.randomBytes ?? randomBytes)(24)

  if (nonceBytes.byteLength !== 24) {
    return { ok: false, error: 'unavailable' }
  }

  const nonce = nonceBytes.toString('base64url')

  const bodyWithoutProofs: CompanyBaseMacSetBody = CompanyBaseMacSetBodySchema.parse({
    deviceServiceId: input.device.deviceServiceId,
    enrollmentId: input.device.enrollmentId,
    enrollmentEpoch: input.device.enrollmentEpoch,
    environmentId: input.environment.environmentId,
    endpoint: input.environment.endpoint,
    expectedEpoch: input.expectedEpoch,
    expiresAt
  })

  const bodyDigest = companyBaseMacBodyDigest(bodyWithoutProofs)

  const payload: CompanyBaseMacProofPayload = CompanyBaseMacProofPayloadSchema.parse({
    operation: 'company_base_mac_set',
    companyId: input.companyId,
    deviceServiceId: bodyWithoutProofs.deviceServiceId,
    enrollmentId: bodyWithoutProofs.enrollmentId,
    enrollmentEpoch: bodyWithoutProofs.enrollmentEpoch,
    environmentId: bodyWithoutProofs.environmentId,
    environmentKeySha256,
    expectedEpoch: bodyWithoutProofs.expectedEpoch,
    endpoint: bodyWithoutProofs.endpoint,
    bodyDigest,
    nonce,
    expiresAt: proofExpiresAt
  })

  const proofBytes = companyBaseMacProofBytes(payload)
  const proofDigest = createHash('sha256').update(proofBytes).digest()

  let keys: Awaited<ReturnType<DeviceSigner['publicKeys']>> | null
  let deviceSig: Awaited<ReturnType<DeviceSigner['signIdentity']>>
  let envSig: string

  try {
    const readKeys = input.signer.existingKeys ? input.signer.existingKeys() : input.signer.publicKeys()

    ;[keys, deviceSig, envSig] = await Promise.all([
      readKeys,
      input.signer.signIdentity(proofBytes),
      input.environment.countersign(proofDigest)
    ])
  } catch {
    return { ok: false, error: 'bad_proof' }
  }

  if (!keys || !verifyCompanyBaseMacDeviceSignature(keys.identity.spki, proofBytes, deviceSig.sig)) {
    return { ok: false, error: 'bad_proof' }
  }

  const verifiedEnvSha256 = verifyCompanyBaseMacEnvironmentSignature(normalizedEnvPem, payload, envSig)

  if (!verifiedEnvSha256 || verifiedEnvSha256 !== environmentKeySha256) {
    return { ok: false, error: 'bad_proof' }
  }

  const assembled = CompanyBaseMacSetRequestSchema.safeParse({
    ...bodyWithoutProofs,
    proof: {
      payload,
      signature: deviceSig.sig
    },
    environmentProof: {
      environmentKeyPem: normalizedEnvPem,
      signature: envSig
    }
  })

  if (!assembled.success) {
    return { ok: false, error: 'bad_proof' }
  }

  return { ok: true, request: assembled.data }
}

// ------------------------------------------------------------------ HTTP Client Helpers

function hasDisallowedBearerChar(token: string): boolean {
  for (let index = 0; index < token.length; index += 1) {
    const code = token.charCodeAt(index)

    if (code <= 0x20 || code === 0x7f) {
      return true
    }
  }

  return /\s/u.test(token)
}

function isValidBearerToken(token: unknown): token is string {
  return (
    typeof token === 'string' &&
    token.length > 0 &&
    token.length <= MAX_BEARER_TOKEN_LENGTH &&
    !hasDisallowedBearerChar(token)
  )
}

function normalizeResourceBase(resource: string): string | null {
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

function isJsonContentType(headers: Headers): boolean {
  const value = headers.get('content-type')

  return typeof value === 'string' && /^application\/json(?:\s*;|$)/iu.test(value)
}

export function buildCompanyBaseMacUrl(resource: string, companyId: string): string | null {
  const base = normalizeResourceBase(resource)

  if (!base || !isValidCompanyBaseMacUuid(companyId)) {
    return null
  }

  return `${base}/companies/${encodeURIComponent(companyId)}/base-mac`
}

async function mapCompanyBaseMacErrorResponse(response: Response): Promise<CompanyBaseMacFailure> {
  const fallback: CompanyBaseMacRefusalCode = STATUS_ERROR_FALLBACK[response.status] ?? 'unavailable'

  if (!isJsonContentType(response.headers)) {
    await response.body?.cancel().catch(() => {})

    return { ok: false, error: fallback, status: response.status }
  }

  try {
    const raw = await readDomainJson(response, MAX_ERROR_RESPONSE_BYTES)
    const decoded = decodeCompanyBaseMacErrorResponse(raw)

    if (decoded && COMPANY_BASE_MAC_REFUSAL_STATUS[decoded.error] === response.status) {
      return {
        ok: false,
        error: decoded.error,
        status: response.status,
        ...(decoded.currentEpoch !== undefined ? { currentEpoch: decoded.currentEpoch } : {})
      }
    }
  } catch {
    // Fall back to canonical HTTP status mapping when error body is unreadable.
  }

  return { ok: false, error: fallback, status: response.status }
}

async function buildStatusView(
  actorRole: CompanyBaseMacActorRole,
  status: CompanyBaseMacStatus,
  { localProvider, signal, allowedEndpointSuffixes }: CompanyBaseMacRequestOptions,
  signedEnvironment?: CompanyBaseMacLocalEnvironment
): Promise<CompanyBaseMacStatusView> {
  const localDevice = localProvider?.deviceIdentity() ?? null
  const localDeviceServiceId = localDevice?.deviceServiceId ?? null
  let localMacReady = false

  // A missing Work runtime disables set/switch only. Keep a successful read or clear intact.
  try {
    if (localDevice && localProvider?.deviceSigner()) {
      const environment = signedEnvironment ?? await localProvider.resolveEnvironment(status.companyId, signal)

      localMacReady = Boolean(
        !signal.aborted && environment && isValidCompanyBaseMacUuid(environment.environmentId) &&
        isAllowedCompanyBaseMacEndpoint(environment.endpoint, allowedEndpointSuffixes)
      )
    }
  } catch {
    localMacReady = false
  }

  const isThisMac =
    status.state === 'active' &&
    status.deviceServiceId !== null &&
    localDeviceServiceId !== null &&
    status.deviceServiceId === localDeviceServiceId

  let activeDeviceDisplayName: string | null = null

  if (status.state === 'active' && status.deviceServiceId && localProvider?.ownerMacDisplayName) {
    try {
      const name = await localProvider.ownerMacDisplayName(status.deviceServiceId)

      activeDeviceDisplayName = typeof name === 'string' && name.trim().length > 0 ? name.trim() : null
    } catch {
      activeDeviceDisplayName = null
    }
  }

  return {
    actorRole,
    canManage: actorRole === 'owner' || actorRole === 'admin',
    status,
    isThisMac,
    localDeviceServiceId,
    localMacReady,
    activeDeviceDisplayName
  }
}

async function companyBaseMacFetch<T>(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  companyId: string,
  method: 'GET' | 'POST' | 'DELETE',
  body: unknown | undefined,
  options: CompanyBaseMacRequestOptions,
  decode: (raw: unknown) => T | null | undefined
): Promise<{ ok: true; data: T } | CompanyBaseMacFailure> {
  const url = buildCompanyBaseMacUrl(resource, companyId)

  if (!url || options.signal.aborted) {
    return { ok: false, error: 'unavailable' }
  }

  if (!isValidBearerToken(grant.accessToken)) {
    return { ok: false, error: 'unauthenticated' }
  }

  const fetcher = options.fetcher ?? fetch
  let response: Response

  try {
    response = await fetcher(url, {
      method,
      headers: {
        Authorization: `Bearer ${grant.accessToken}`,
        Accept: 'application/json',
        [COMPANY_BASE_MAC_CONTRACT_HEADER]: COMPANY_BASE_MAC_CONTRACT_HEADER_VALUE,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal: options.signal
    })
  } catch {
    return { ok: false, error: 'unavailable' }
  }

  if (response.status !== 200) {
    return mapCompanyBaseMacErrorResponse(response)
  }

  if (!isJsonContentType(response.headers)) {
    await response.body?.cancel().catch(() => {})

    return { ok: false, error: 'unavailable' }
  }

  try {
    const raw = await readDomainJson(response, MAX_RESPONSE_BYTES)

    if (options.signal.aborted) {
      return { ok: false, error: 'unavailable' }
    }

    const decoded = decode(raw)

    return decoded ? { ok: true, data: decoded } : { ok: false, error: 'unavailable' }
  } catch {
    return { ok: false, error: 'unavailable' }
  }
}

// ------------------------------------------------------------------ Controller Operations

/**
 * `GET /api/matrix/v1/companies/{companyId}/base-mac`
 * Reads metadata-only Company Base Mac status (never secrets/credentials).
 */
export async function getCompanyBaseMacStatus(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  companyId: string,
  options: CompanyBaseMacRequestOptions
): Promise<CompanyBaseMacGetResult> {
  const parsedInput = parseCompanyBaseMacGetInput({ companyId })

  if (!parsedInput) {
    return { ok: false, error: 'invalid' }
  }

  const res = await companyBaseMacFetch(resource, grant, parsedInput.companyId, 'GET', undefined, options, raw =>
    decodeCompanyBaseMacStatusResponse(raw, parsedInput.companyId)
  )

  if (!('data' in res)) {
    return res
  }

  return { ok: true, view: await buildStatusView(res.data.actorRole, res.data.status, options) }
}

/**
 * `POST /api/matrix/v1/companies/{companyId}/base-mac`
 * Signs a fresh enrolled-Mac possession proof + Work environment countersignature and sets this Mac
 * as the company's Base Mac.
 */
export async function setCompanyBaseMac(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  input: CompanyBaseMacSetInput,
  options: CompanyBaseMacRequestOptions
): Promise<CompanyBaseMacSetResult> {
  const parsedInput = parseCompanyBaseMacSetInput(input)

  if (!parsedInput) {
    return { ok: false, error: 'invalid' }
  }

  if (!buildCompanyBaseMacUrl(resource, parsedInput.companyId) || options.signal.aborted) {
    return { ok: false, error: 'unavailable' }
  }

  if (!isValidBearerToken(grant.accessToken)) {
    return { ok: false, error: 'unauthenticated' }
  }

  const device = options.localProvider?.deviceIdentity() ?? null
  const signer = options.localProvider?.deviceSigner() ?? null

  if (!device || !signer || !options.localProvider) {
    return { ok: false, error: 'local_device_not_ready' }
  }

  let environment: CompanyBaseMacLocalEnvironment | null

  try {
    environment = await options.localProvider.resolveEnvironment(parsedInput.companyId, options.signal)
  } catch {
    return { ok: false, error: 'local_device_not_ready' }
  }

  if (!environment || options.signal.aborted) {
    return { ok: false, error: options.signal.aborted ? 'unavailable' : 'local_device_not_ready' }
  }

  const signed = await buildSignedCompanyBaseMacSetRequest({
    companyId: parsedInput.companyId,
    expectedEpoch: parsedInput.expectedEpoch,
    ...(parsedInput.expirySeconds !== undefined ? { expirySeconds: parsedInput.expirySeconds } : {}),
    device,
    signer,
    environment,
    ...(options.nowMs ? { nowMs: options.nowMs } : {}),
    ...(options.randomBytes ? { randomBytes: options.randomBytes } : {}),
    ...(options.allowedEndpointSuffixes ? { allowedEndpointSuffixes: options.allowedEndpointSuffixes } : {})
  })

  if ('error' in signed) {
    return { ok: false, error: signed.error }
  }

  const res = await companyBaseMacFetch(resource, grant, parsedInput.companyId, 'POST', signed.request, options, raw =>
    decodeCompanyBaseMacSetResponse(raw, parsedInput.companyId)
  )

  if (!('data' in res)) {
    return res
  }

  const actorRole: CompanyBaseMacActorRole = options.knownActorRole === 'admin' ? 'admin' : 'owner'

  return {
    ok: true,
    view: await buildStatusView(actorRole, res.data.status, options, environment),
    replaced: res.data.replaced
  }
}

/**
 * `DELETE /api/matrix/v1/companies/{companyId}/base-mac`
 * Clears the company's Base Mac. Works even when the previous Base Mac is offline or this Mac is not enrolled.
 */
export async function clearCompanyBaseMac(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  input: CompanyBaseMacClearInput,
  options: CompanyBaseMacRequestOptions
): Promise<CompanyBaseMacClearResult> {
  const parsedInput = parseCompanyBaseMacClearInput(input)

  if (!parsedInput) {
    return { ok: false, error: 'invalid' }
  }

  const body = parsedInput.expectedEpoch !== undefined ? { expectedEpoch: parsedInput.expectedEpoch } : undefined
  const res = await companyBaseMacFetch(resource, grant, parsedInput.companyId, 'DELETE', body, options, raw =>
    decodeCompanyBaseMacClearResponse(raw, parsedInput.companyId)
  )

  if (!('data' in res)) {
    return res
  }

  const actorRole: CompanyBaseMacActorRole = options.knownActorRole === 'admin' ? 'admin' : 'owner'

  return {
    ok: true,
    view: await buildStatusView(actorRole, res.data.status, options),
    alreadyCleared: res.data.alreadyCleared,
    ...(res.data.revocation !== undefined ? { revocation: res.data.revocation } : {})
  }
}

// ------------------------------------------------------------------ Closed Main-Process IPC Handlers

export interface CompanyBaseMacIpcContext {
  readonly event: Parameters<typeof requireMatrixCaller>[0]
  readonly ui: Parameters<typeof requireMatrixCaller>[1]
  readonly uiUrl: string
  readonly enabled: boolean
  readonly closing: boolean
  readonly isClosing?: () => boolean
  available(): boolean
  currentIdentity(): MatrixIdentity | null | undefined
}

const zOptionalIdentity = z
  .unknown()
  .optional()
  .transform((value, ctx): MatrixIdentity | undefined => {
    if (value === undefined) {
      return undefined
    }

    if (!isMatrixIdentityFence(value)) {
      ctx.addIssue({ code: 'custom' })

      return z.NEVER
    }

    return { userId: value.userId, deviceId: value.deviceId }
  })

const GetIpcSchema = z.strictObject({
  kind: z.literal('companyBaseMacGet'),
  companyId: z.unknown(),
  identity: zOptionalIdentity
})

const SetIpcSchema = z.strictObject({
  kind: z.literal('companyBaseMacSet'),
  companyId: z.unknown(),
  expectedEpoch: z.unknown(),
  expirySeconds: z.unknown().optional(),
  identity: zOptionalIdentity
})

const ClearIpcSchema = z.strictObject({
  kind: z.literal('companyBaseMacClear'),
  companyId: z.unknown(),
  expectedEpoch: z.unknown().optional(),
  identity: zOptionalIdentity
})

const isClosed = (context: CompanyBaseMacIpcContext): boolean => context.closing || context.isClosing?.() === true
const isSignedOutError = (error: unknown): boolean => error instanceof Error && error.message === 'matrix_domain_signed_out'

async function runCompanyBaseMacIpc<TPayload, TResult extends CompanyBaseMacFailure | { readonly ok: true }>(
  rawRequest: unknown,
  context: CompanyBaseMacIpcContext,
  parse: (raw: unknown) => { payload: TPayload; identity: MatrixIdentity | undefined } | null,
  run: (payload: TPayload, currentIdentity: MatrixIdentity) => Promise<TResult>
): Promise<TResult | CompanyBaseMacFailure> {
  requireMatrixCaller(context.event, context.ui, context.uiUrl)

  if (isClosed(context)) {
    return { ok: false, error: 'unavailable' }
  }

  if (!context.enabled) {
    return { ok: false, error: 'capability_off' }
  }

  const parsed = parse(rawRequest)

  if (!parsed) {
    return { ok: false, error: 'invalid' }
  }

  const currentIdentity = context.currentIdentity()

  if (!context.available() || !currentIdentity || !matchesMatrixIdentity(parsed.identity, currentIdentity)) {
    return { ok: false, error: 'unauthenticated' }
  }

  try {
    const result = await run(parsed.payload, currentIdentity)

    if (isClosed(context) || !matchesMatrixIdentity(currentIdentity, context.currentIdentity())) {
      return { ok: false, error: 'unavailable' }
    }

    return result
  } catch (error) {
    return { ok: false, error: isSignedOutError(error) ? 'unauthenticated' : 'unavailable' }
  }
}

/** Closed IPC handler for `kind: 'companyBaseMacGet'`. */
export function handleCompanyBaseMacGet(
  rawRequest: unknown,
  context: CompanyBaseMacIpcContext & {
    get(companyId: string, expectedIdentity?: MatrixIdentity): Promise<CompanyBaseMacGetResult>
  }
): Promise<CompanyBaseMacGetResult> {
  return runCompanyBaseMacIpc(
    rawRequest,
    context,
    raw => {
      const outer = GetIpcSchema.safeParse(raw)
      const inner = outer.success ? parseCompanyBaseMacGetInput({ companyId: outer.data.companyId }) : null

      return outer.success && inner ? { payload: inner.companyId, identity: outer.data.identity } : null
    },
    (companyId, identity) => context.get(companyId, identity)
  )
}

/** Closed IPC handler for `kind: 'companyBaseMacSet'`. */
export function handleCompanyBaseMacSet(
  rawRequest: unknown,
  context: CompanyBaseMacIpcContext & {
    set(input: CompanyBaseMacSetInput, expectedIdentity?: MatrixIdentity): Promise<CompanyBaseMacSetResult>
  }
): Promise<CompanyBaseMacSetResult> {
  return runCompanyBaseMacIpc(
    rawRequest,
    context,
    raw => {
      const outer = SetIpcSchema.safeParse(raw)

      if (!outer.success) {
        return null
      }

      const inner = parseCompanyBaseMacSetInput({
        companyId: outer.data.companyId,
        expectedEpoch: outer.data.expectedEpoch,
        ...(outer.data.expirySeconds !== undefined ? { expirySeconds: outer.data.expirySeconds } : {})
      })

      return inner ? { payload: inner, identity: outer.data.identity } : null
    },
    (input, identity) => context.set(input, identity)
  )
}

/** Closed IPC handler for `kind: 'companyBaseMacClear'`. */
export function handleCompanyBaseMacClear(
  rawRequest: unknown,
  context: CompanyBaseMacIpcContext & {
    clear(input: CompanyBaseMacClearInput, expectedIdentity?: MatrixIdentity): Promise<CompanyBaseMacClearResult>
  }
): Promise<CompanyBaseMacClearResult> {
  return runCompanyBaseMacIpc(
    rawRequest,
    context,
    raw => {
      const outer = ClearIpcSchema.safeParse(raw)

      if (!outer.success) {
        return null
      }

      const inner = parseCompanyBaseMacClearInput({
        companyId: outer.data.companyId,
        ...(outer.data.expectedEpoch !== undefined ? { expectedEpoch: outer.data.expectedEpoch } : {})
      })

      return inner ? { payload: inner, identity: outer.data.identity } : null
    },
    (input, identity) => context.clear(input, identity)
  )
}
