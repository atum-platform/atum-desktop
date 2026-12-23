import { isMatrixIdentityFence, type MatrixIdentity } from '../../shared/matrix'
import {
  COMPANY_ONBOARDING_SCHEMA_VERSION,
  type CompanyOnboardingFailure,
  type CompanyOnboardingResult,
  type CompanyOnboardingRetryInput,
  decodeCompanyOnboardingErrorCode,
  decodeCompanyOnboardingStatusResponse,
  isValidCompanyOnboardingUuid,
  parseCompanyOnboardingGetInput,
  parseCompanyOnboardingRetryInput
} from '../../shared/matrix-company-onboarding'

import type { NativeGrant } from './authorization'
import { readDomainJson } from './domain'
import { matchesMatrixIdentity, requireMatrixCaller } from './ipc-policy'

const MAX_RESPONSE_BYTES = 64 * 1024
const MAX_ERROR_RESPONSE_BYTES = 4 * 1024
const MAX_BEARER_TOKEN_LENGTH = 16_384

export interface CompanyOnboardingRequestOptions {
  readonly signal: AbortSignal
  readonly fetcher?: typeof fetch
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

export function buildCompanyOnboardingUrl(resource: string, companyId: string): string | null {
  const base = normalizeResourceBase(resource)

  if (!base || !isValidCompanyOnboardingUuid(companyId)) {
    return null
  }

  return `${base}/companies/${encodeURIComponent(companyId)}/onboarding`
}

async function mapCompanyOnboardingErrorResponse(response: Response): Promise<CompanyOnboardingFailure> {
  if (!isJsonContentType(response.headers)) {
    await response.body?.cancel().catch(() => {})

    return {
      ok: false,
      error: decodeCompanyOnboardingErrorCode(null, response.status),
      status: response.status
    }
  }

  try {
    const raw = await readDomainJson(response, MAX_ERROR_RESPONSE_BYTES)

    return {
      ok: false,
      error: decodeCompanyOnboardingErrorCode(raw, response.status),
      status: response.status
    }
  } catch {
    return {
      ok: false,
      error: decodeCompanyOnboardingErrorCode(null, response.status),
      status: response.status
    }
  }
}

/**
 * `GET /api/matrix/v1/companies/{companyId}/onboarding`
 * Read-only S4 owner-DM onboarding convergence status. Never touches frozen `1.1`/`1.3`/`1.12` wires.
 */
export async function getCompanyOnboardingStatus(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  companyId: string,
  options: CompanyOnboardingRequestOptions
): Promise<CompanyOnboardingResult> {
  const parsedInput = parseCompanyOnboardingGetInput({ companyId })

  if (!parsedInput) {
    return { ok: false, error: 'invalid' }
  }

  const url = buildCompanyOnboardingUrl(resource, parsedInput.companyId)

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
      method: 'GET',
      headers: {
        Authorization: `Bearer ${grant.accessToken}`,
        Accept: 'application/json'
      },
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal: options.signal
    })
  } catch {
    return { ok: false, error: 'unavailable' }
  }

  if (response.status !== 200) {
    return mapCompanyOnboardingErrorResponse(response)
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

    const decoded = decodeCompanyOnboardingStatusResponse(raw, parsedInput.companyId)

    if (!decoded) {
      return { ok: false, error: 'unavailable' }
    }

    return { ok: true, view: decoded }
  } catch {
    return { ok: false, error: 'unavailable' }
  }
}

/**
 * `POST /api/matrix/v1/companies/{companyId}/onboarding`
 * Retries post-create owner-DM onboarding ONLY (`{ schemaVersion: 1, requestId, action: "retry" }`).
 * Never re-submits company creation.
 */
export async function retryCompanyOnboarding(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  input: CompanyOnboardingRetryInput,
  options: CompanyOnboardingRequestOptions
): Promise<CompanyOnboardingResult> {
  const parsedInput = parseCompanyOnboardingRetryInput(input)

  if (!parsedInput) {
    return { ok: false, error: 'invalid' }
  }

  const url = buildCompanyOnboardingUrl(resource, parsedInput.companyId)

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
      method: 'POST',
      headers: {
        Authorization: `Bearer ${grant.accessToken}`,
        Accept: 'application/json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        schemaVersion: COMPANY_ONBOARDING_SCHEMA_VERSION,
        requestId: parsedInput.requestId,
        action: 'retry'
      }),
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal: options.signal
    })
  } catch {
    return { ok: false, error: 'unavailable' }
  }

  if (response.status !== 200) {
    return mapCompanyOnboardingErrorResponse(response)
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

    const decoded = decodeCompanyOnboardingStatusResponse(raw, parsedInput.companyId)

    if (!decoded) {
      return { ok: false, error: 'unavailable' }
    }

    return { ok: true, view: decoded }
  } catch {
    return { ok: false, error: 'unavailable' }
  }
}

// ------------------------------------------------------------------ Closed Main-Process IPC Handlers

export interface CompanyOnboardingIpcContext {
  readonly event: Parameters<typeof requireMatrixCaller>[0]
  readonly ui: Parameters<typeof requireMatrixCaller>[1]
  readonly uiUrl: string
  readonly enabled: boolean
  readonly closing: boolean
  readonly isClosing?: () => boolean
  available(): boolean
  currentIdentity(): MatrixIdentity | null | undefined
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasOnlyKeys(record: Record<string, unknown>, allowed: readonly string[]): boolean {
  const allow = new Set(allowed)

  return Object.keys(record).every(key => allow.has(key))
}

function parseOptionalIdentity(value: unknown): MatrixIdentity | undefined {
  if (value === undefined) {
    return undefined
  }

  if (!isMatrixIdentityFence(value)) {
    throw new Error('matrix_command_invalid')
  }

  return { userId: value.userId, deviceId: value.deviceId }
}

function isClosed(context: CompanyOnboardingIpcContext): boolean {
  return context.closing || context.isClosing?.() === true
}

function isSignedOutError(error: unknown): boolean {
  return error instanceof Error && error.message === 'matrix_domain_signed_out'
}

/** Closed IPC handler for `kind: 'companyOnboardingGet'`. */
export async function handleCompanyOnboardingGet(
  rawRequest: unknown,
  context: CompanyOnboardingIpcContext & {
    get(companyId: string, expectedIdentity?: MatrixIdentity): Promise<CompanyOnboardingResult>
  }
): Promise<CompanyOnboardingResult> {
  requireMatrixCaller(context.event, context.ui, context.uiUrl)

  if (isClosed(context)) {
    return { ok: false, error: 'unavailable' }
  }

  if (!context.enabled) {
    return { ok: false, error: 'capability_off' }
  }

  let companyId: string
  let identity: MatrixIdentity | undefined

  try {
    if (
      !isPlainRecord(rawRequest) ||
      rawRequest.kind !== 'companyOnboardingGet' ||
      !hasOnlyKeys(rawRequest, ['kind', 'companyId', 'identity'])
    ) {
      return { ok: false, error: 'invalid' }
    }

    const parsed = parseCompanyOnboardingGetInput({ companyId: rawRequest.companyId })

    if (!parsed) {
      return { ok: false, error: 'invalid' }
    }

    companyId = parsed.companyId
    identity = parseOptionalIdentity(rawRequest.identity)
  } catch {
    return { ok: false, error: 'invalid' }
  }

  const currentIdentity = context.currentIdentity()

  if (!context.available() || !currentIdentity || !matchesMatrixIdentity(identity, currentIdentity)) {
    return { ok: false, error: 'unauthenticated' }
  }

  try {
    const result = await context.get(companyId, currentIdentity)

    if (isClosed(context) || !matchesMatrixIdentity(currentIdentity, context.currentIdentity())) {
      return { ok: false, error: 'unavailable' }
    }

    return result
  } catch (error) {
    return { ok: false, error: isSignedOutError(error) ? 'unauthenticated' : 'unavailable' }
  }
}

/** Closed IPC handler for `kind: 'companyOnboardingRetry'`. */
export async function handleCompanyOnboardingRetry(
  rawRequest: unknown,
  context: CompanyOnboardingIpcContext & {
    retry(input: CompanyOnboardingRetryInput, expectedIdentity?: MatrixIdentity): Promise<CompanyOnboardingResult>
  }
): Promise<CompanyOnboardingResult> {
  requireMatrixCaller(context.event, context.ui, context.uiUrl)

  if (isClosed(context)) {
    return { ok: false, error: 'unavailable' }
  }

  if (!context.enabled) {
    return { ok: false, error: 'capability_off' }
  }

  let input: CompanyOnboardingRetryInput
  let identity: MatrixIdentity | undefined

  try {
    if (
      !isPlainRecord(rawRequest) ||
      rawRequest.kind !== 'companyOnboardingRetry' ||
      !hasOnlyKeys(rawRequest, ['kind', 'companyId', 'requestId', 'identity'])
    ) {
      return { ok: false, error: 'invalid' }
    }

    const parsed = parseCompanyOnboardingRetryInput({
      companyId: rawRequest.companyId,
      requestId: rawRequest.requestId
    })

    if (!parsed) {
      return { ok: false, error: 'invalid' }
    }

    input = parsed
    identity = parseOptionalIdentity(rawRequest.identity)
  } catch {
    return { ok: false, error: 'invalid' }
  }

  const currentIdentity = context.currentIdentity()

  if (!context.available() || !currentIdentity || !matchesMatrixIdentity(identity, currentIdentity)) {
    return { ok: false, error: 'unauthenticated' }
  }

  try {
    const result = await context.retry(input, currentIdentity)

    if (isClosed(context) || !matchesMatrixIdentity(currentIdentity, context.currentIdentity())) {
      return { ok: false, error: 'unavailable' }
    }

    return result
  } catch (error) {
    return { ok: false, error: isSignedOutError(error) ? 'unauthenticated' : 'unavailable' }
  }
}
