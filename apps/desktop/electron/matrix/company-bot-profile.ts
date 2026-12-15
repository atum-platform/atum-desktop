import {
  COMPANY_BOT_PROFILE_SCHEMA_VERSION,
  COMPANY_BOT_RENAME_COOLDOWN_MAX_SECONDS,
  type CompanyBotProfileErrorOutcome,
  decodeCompanyBotErrorResponse,
  decodeCompanyBotHandleCheckResponse,
  decodeCompanyBotHandleWriteResponse,
  decodeCompanyBotProfileView,
  isValidCompanyBotHandleCheckQuery,
  isValidCompanyBotUuid,
  type MatrixCompanyBotHandleCheckResult,
  type MatrixCompanyBotHandleSetInput,
  type MatrixCompanyBotHandleSetResult,
  type MatrixCompanyBotProfileReadResult,
  type MatrixCompanyBotProfileUpdateInput,
  type MatrixCompanyBotProfileWriteResult,
  parseMatrixCompanyBotHandleSetInput,
  parseMatrixCompanyBotProfileUpdateInput
} from '../../shared/matrix-company-bot-profile'

import type { NativeGrant } from './authorization'
import { readDomainJson } from './domain'

const MAX_PROFILE_RESPONSE_BYTES = 256 * 1024
const MAX_HANDLE_RESPONSE_BYTES = 16_384
const MAX_WRITE_BODY_BYTES = 192 * 1024
const MAX_ERROR_RESPONSE_BYTES = 4_096
const MAX_BEARER_TOKEN_LENGTH = 16_384

const STATUS_ERROR_OUTCOME: Readonly<Record<number, CompanyBotProfileErrorOutcome>> = {
  400: 'invalid',
  401: 'unauthenticated',
  403: 'denied',
  404: 'not_found',
  409: 'conflict',
  429: 'rate_limited',
  503: 'unavailable'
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

function parseRetryAfterHeader(headers: Headers): number | undefined {
  const raw = headers.get('Retry-After')?.trim()

  if (!raw || !/^\d+$/u.test(raw)) {
    return undefined
  }

  const seconds = Number(raw)

  return Number.isSafeInteger(seconds) && seconds >= 1 && seconds <= COMPANY_BOT_RENAME_COOLDOWN_MAX_SECONDS
    ? seconds
    : undefined
}

async function mapBotProfileErrorResponse(
  response: Response
): Promise<{ readonly outcome: CompanyBotProfileErrorOutcome; readonly retryAfterSeconds?: number }> {
  const headerRetryAfter = response.status === 429 ? parseRetryAfterHeader(response.headers) : undefined
  const statusOutcome: CompanyBotProfileErrorOutcome = STATUS_ERROR_OUTCOME[response.status] ?? 'unavailable'

  if (!isJsonContentType(response.headers)) {
    await response.body?.cancel().catch(() => {})

    return {
      outcome: statusOutcome,
      ...(statusOutcome === 'rate_limited' && headerRetryAfter !== undefined
        ? { retryAfterSeconds: headerRetryAfter }
        : {})
    }
  }

  let outcome: CompanyBotProfileErrorOutcome = statusOutcome
  let retryAfterSeconds: number | undefined = statusOutcome === 'rate_limited' ? headerRetryAfter : undefined

  try {
    const raw = await readDomainJson(response, MAX_ERROR_RESPONSE_BYTES)
    const decoded = decodeCompanyBotErrorResponse(raw)

    if (decoded) {
      const code = decoded.error.code

      if (
        (response.status === 400 && (code === 'invalid' || code === 'name_reserved')) ||
        (response.status === 403 && code === 'denied') ||
        (response.status === 404 && code === 'not_found') ||
        (response.status === 409 &&
          (code === 'conflict' ||
            code === 'revision_conflict' ||
            code === 'handle_unavailable' ||
            code === 'handle_reserved')) ||
        (response.status === 429 && code === 'rename_too_soon') ||
        (response.status === 503 && code === 'unavailable')
      ) {
        outcome = code
        retryAfterSeconds = decoded.error.retryAfterSeconds ?? headerRetryAfter
      }
    }
  } catch {
    // Fall back to canonical HTTP status mapping when error body is unreadable.
  }

  return {
    outcome,
    ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {})
  }
}

export function buildCompanyBotProfileUrl(resource: string, companyId: string): string | null {
  const base = normalizeResourceBase(resource)

  if (!base || !isValidCompanyBotUuid(companyId)) {
    return null
  }

  return `${base}/companies/${encodeURIComponent(companyId)}/bot-profile`
}

export function buildCompanyBotHandleUrl(resource: string, companyId: string): string | null {
  const base = normalizeResourceBase(resource)

  if (!base || !isValidCompanyBotUuid(companyId)) {
    return null
  }

  return `${base}/companies/${encodeURIComponent(companyId)}/bot-profile/handle`
}

export function buildCompanyBotHandleCheckUrl(
  resource: string,
  companyId: string,
  handle: string
): string | null {
  const base = normalizeResourceBase(resource)

  if (!base || !isValidCompanyBotUuid(companyId) || !isValidCompanyBotHandleCheckQuery(handle)) {
    return null
  }

  return `${base}/companies/${encodeURIComponent(companyId)}/bot-profile/handle/check?handle=${encodeURIComponent(handle)}`
}

/**
 * `GET /api/matrix/v1/companies/{companyId}/bot-profile`
 * Active workspace members read identity + agentState; only the owner receives `canEdit: true`
 * and `definition`. Non-owner views carrying `definition` are refused as invalid/unavailable.
 */
export async function requestCompanyBotProfileRead(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  companyId: string,
  signal: AbortSignal,
  fetcher: typeof fetch = fetch
): Promise<MatrixCompanyBotProfileReadResult> {
  if (!isValidCompanyBotUuid(companyId)) {
    return { outcome: 'invalid' }
  }

  const url = buildCompanyBotProfileUrl(resource, companyId)

  if (!url || signal.aborted) {
    return { outcome: 'unavailable' }
  }

  if (!isValidBearerToken(grant.accessToken)) {
    return { outcome: 'unauthenticated' }
  }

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
      signal
    })
  } catch {
    return { outcome: 'unavailable' }
  }

  if (response.status !== 200) {
    return mapBotProfileErrorResponse(response)
  }

  if (!isJsonContentType(response.headers)) {
    await response.body?.cancel().catch(() => {})

    return { outcome: 'unavailable' }
  }

  try {
    const raw = await readDomainJson(response, MAX_PROFILE_RESPONSE_BYTES)

    if (signal.aborted) {
      return { outcome: 'unavailable' }
    }

    const decoded = decodeCompanyBotProfileView(raw)

    if (!decoded || decoded.companyId !== companyId) {
      return { outcome: 'unavailable' }
    }

    return { outcome: 'ok', profile: decoded }
  } catch {
    return { outcome: 'unavailable' }
  }
}

export interface CompanyBotProfileWriteOptions {
  readonly homeserverName?: string | null
  readonly fetcher?: typeof fetch
}

/**
 * `POST /api/matrix/v1/companies/{companyId}/bot-profile`
 * Owner-only CAS write on `expectedProfileRevision`. Rejects HTTPS/HTTP/data/file `avatarMxc`
 * client-side before sending any request.
 */
export async function requestCompanyBotProfileWrite(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  input: MatrixCompanyBotProfileUpdateInput,
  signal: AbortSignal,
  options: CompanyBotProfileWriteOptions = {}
): Promise<MatrixCompanyBotProfileWriteResult> {
  const parsed = parseMatrixCompanyBotProfileUpdateInput(input, options.homeserverName)

  if (!parsed) {
    return { outcome: 'invalid' }
  }

  const url = buildCompanyBotProfileUrl(resource, parsed.companyId)

  if (!url || signal.aborted) {
    return { outcome: 'unavailable' }
  }

  if (!isValidBearerToken(grant.accessToken)) {
    return { outcome: 'unauthenticated' }
  }

  const serializedBody = JSON.stringify({
    schemaVersion: COMPANY_BOT_PROFILE_SCHEMA_VERSION,
    requestId: parsed.requestId,
    expectedProfileRevision: parsed.expectedProfileRevision,
    ...(parsed.expectedDefinitionRevision !== undefined
      ? { expectedDefinitionRevision: parsed.expectedDefinitionRevision }
      : {}),
    ...(parsed.displayName !== undefined ? { displayName: parsed.displayName } : {}),
    ...(parsed.avatarMxc !== undefined ? { avatarMxc: parsed.avatarMxc } : {}),
    ...(parsed.definition !== undefined ? { definition: parsed.definition } : {})
  })

  if (Buffer.byteLength(serializedBody, 'utf8') > MAX_WRITE_BODY_BYTES) {
    return { outcome: 'invalid' }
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
      body: serializedBody,
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal
    })
  } catch {
    return { outcome: 'unavailable' }
  }

  if (response.status !== 200) {
    return mapBotProfileErrorResponse(response)
  }

  if (!isJsonContentType(response.headers)) {
    await response.body?.cancel().catch(() => {})

    return { outcome: 'unavailable' }
  }

  try {
    const raw = await readDomainJson(response, MAX_PROFILE_RESPONSE_BYTES)

    if (signal.aborted) {
      return { outcome: 'unavailable' }
    }

    const decoded = decodeCompanyBotProfileView(raw)

    if (!decoded || decoded.companyId !== parsed.companyId || !decoded.canEdit) {
      return { outcome: 'unavailable' }
    }

    return { outcome: 'ok', profile: decoded }
  } catch {
    return { outcome: 'unavailable' }
  }
}

/**
 * `GET /api/matrix/v1/companies/{companyId}/bot-profile/handle/check?handle=...`
 * Owner-only advisory availability check.
 */
export async function requestCompanyBotHandleCheck(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  companyId: string,
  handle: string,
  signal: AbortSignal,
  fetcher: typeof fetch = fetch
): Promise<MatrixCompanyBotHandleCheckResult> {
  if (!isValidCompanyBotUuid(companyId) || !isValidCompanyBotHandleCheckQuery(handle)) {
    return { outcome: 'invalid' }
  }

  const url = buildCompanyBotHandleCheckUrl(resource, companyId, handle)

  if (!url || signal.aborted) {
    return { outcome: 'unavailable' }
  }

  if (!isValidBearerToken(grant.accessToken)) {
    return { outcome: 'unauthenticated' }
  }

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
      signal
    })
  } catch {
    return { outcome: 'unavailable' }
  }

  if (response.status !== 200) {
    return mapBotProfileErrorResponse(response)
  }

  if (!isJsonContentType(response.headers)) {
    await response.body?.cancel().catch(() => {})

    return { outcome: 'unavailable' }
  }

  try {
    const raw = await readDomainJson(response, MAX_HANDLE_RESPONSE_BYTES)

    if (signal.aborted) {
      return { outcome: 'unavailable' }
    }

    const decoded = decodeCompanyBotHandleCheckResponse(raw)

    if (!decoded) {
      return { outcome: 'unavailable' }
    }

    return { outcome: 'ok', check: decoded }
  } catch {
    return { outcome: 'unavailable' }
  }
}

/**
 * `POST /api/matrix/v1/companies/{companyId}/bot-profile/handle`
 * Owner-only `@*_bot` assignment, rename (with 30-day voluntary cooldown), or pending company hold.
 */
export async function requestCompanyBotHandleSet(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  input: MatrixCompanyBotHandleSetInput,
  signal: AbortSignal,
  fetcher: typeof fetch = fetch
): Promise<MatrixCompanyBotHandleSetResult> {
  const parsed = parseMatrixCompanyBotHandleSetInput(input)

  if (!parsed) {
    return { outcome: 'invalid' }
  }

  const url = buildCompanyBotHandleUrl(resource, parsed.companyId)

  if (!url || signal.aborted) {
    return { outcome: 'unavailable' }
  }

  if (!isValidBearerToken(grant.accessToken)) {
    return { outcome: 'unauthenticated' }
  }

  const serializedBody = JSON.stringify({
    schemaVersion: COMPANY_BOT_PROFILE_SCHEMA_VERSION,
    requestId: parsed.requestId,
    handle: parsed.handle
  })

  let response: Response

  try {
    response = await fetcher(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${grant.accessToken}`,
        Accept: 'application/json',
        'Content-Type': 'application/json'
      },
      body: serializedBody,
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal
    })
  } catch {
    return { outcome: 'unavailable' }
  }

  if (response.status !== 200) {
    return mapBotProfileErrorResponse(response)
  }

  if (!isJsonContentType(response.headers)) {
    await response.body?.cancel().catch(() => {})

    return { outcome: 'unavailable' }
  }

  try {
    const raw = await readDomainJson(response, MAX_HANDLE_RESPONSE_BYTES)

    if (signal.aborted) {
      return { outcome: 'unavailable' }
    }

    const decoded = decodeCompanyBotHandleWriteResponse(raw)

    if (!decoded) {
      return { outcome: 'unavailable' }
    }

    return { outcome: 'ok', handle: decoded }
  } catch {
    return { outcome: 'unavailable' }
  }
}
