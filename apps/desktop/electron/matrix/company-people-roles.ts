import {
  COMPANY_PEOPLE_ROLES_SCHEMA_VERSION,
  type CompanyPeopleRolesErrorCode,
  decodeCompanyMemberDescriptionConflictResponse,
  decodeCompanyMemberDescriptionPatchResponse,
  decodeCompanyPeopleRolesErrorResponse,
  decodeCompanyPeopleRolesResponse,
  isValidCompanyMemberRef,
  isValidCompanyPeopleRolesCompanyId,
  type MatrixCompanyMemberDescriptionPatchResult,
  type MatrixCompanyMemberDescriptionUpdateInput,
  type MatrixCompanyPeopleRolesReadResult,
  parseMatrixCompanyMemberDescriptionUpdateInput
} from '../../shared/matrix-company-people-roles'

import type { NativeGrant } from './authorization'
import { readDomainJson } from './domain'

const MAX_PEOPLE_ROLES_RESPONSE_BYTES = 2 * 1024 * 1024
const MAX_DESCRIPTION_RESPONSE_BYTES = 16_384
const MAX_PATCH_BODY_BYTES = 16_384
const MAX_ERROR_RESPONSE_BYTES = 2_048
const MAX_BEARER_TOKEN_LENGTH = 16_384
const RETRY_AFTER_MAX_SECONDS = 86_400

const STATUS_ERROR_CODE: Readonly<Record<number, CompanyPeopleRolesErrorCode>> = {
  400: 'invalid',
  401: 'unauthenticated',
  403: 'denied',
  404: 'not_found',
  413: 'too_large',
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

function parseRetryAfterSeconds(headers: Headers): number | undefined {
  const raw = headers.get('Retry-After')?.trim()

  if (!raw || !/^\d+$/u.test(raw)) {
    return undefined
  }

  const seconds = Number(raw)

  return Number.isSafeInteger(seconds) && seconds >= 1 && seconds <= RETRY_AFTER_MAX_SECONDS
    ? seconds
    : undefined
}

async function mapErrorResponse(
  response: Response
): Promise<{ readonly outcome: CompanyPeopleRolesErrorCode; readonly retryAfterSeconds?: number }> {
  const retryAfterSeconds = response.status === 429 ? parseRetryAfterSeconds(response.headers) : undefined
  const statusOutcome: CompanyPeopleRolesErrorCode = STATUS_ERROR_CODE[response.status] ?? 'unavailable'

  if (!isJsonContentType(response.headers)) {
    await response.body?.cancel().catch(() => {})

    return {
      outcome: statusOutcome,
      ...(statusOutcome === 'rate_limited' && retryAfterSeconds !== undefined ? { retryAfterSeconds } : {})
    }
  }

  let outcome: CompanyPeopleRolesErrorCode = statusOutcome

  try {
    const body = await readDomainJson(response, MAX_ERROR_RESPONSE_BYTES)
    const decoded = decodeCompanyPeopleRolesErrorResponse(body)

    if (decoded && decoded.error === statusOutcome) {
      outcome = decoded.error
    }
  } catch {
    // Fall back to canonical HTTP status mapping when error body is unreadable.
  }

  return {
    outcome,
    ...(outcome === 'rate_limited' && retryAfterSeconds !== undefined ? { retryAfterSeconds } : {})
  }
}

/**
 * Fixed-route builder for `GET /api/matrix/v1/companies/{companyId}/people-roles`.
 * Validates `companyId` before URL interpolation.
 */
export function buildCompanyPeopleRolesReadUrl(resource: string, companyId: string): string | null {
  const base = normalizeResourceBase(resource)

  if (!base || !isValidCompanyPeopleRolesCompanyId(companyId)) {
    return null
  }

  return `${base}/companies/${encodeURIComponent(companyId)}/people-roles`
}

/**
 * Fixed-route builder for `PATCH /api/matrix/v1/companies/{companyId}/people/{memberRef}/description`.
 * Validates `companyId` and `memberRef` before URL interpolation.
 */
export function buildCompanyMemberDescriptionPatchUrl(
  resource: string,
  companyId: string,
  memberRef: string
): string | null {
  const base = normalizeResourceBase(resource)

  if (!base || !isValidCompanyPeopleRolesCompanyId(companyId) || !isValidCompanyMemberRef(memberRef)) {
    return null
  }

  return `${base}/companies/${encodeURIComponent(companyId)}/people/${encodeURIComponent(memberRef)}/description`
}

/**
 * Reads Team Space People & Roles for one company using MAS human bearer only.
 * Fixed URL, `redirect: 'error'`, `credentials: 'omit'`, `cache: 'no-store'`.
 */
export async function requestCompanyPeopleRoles(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  companyId: string,
  signal: AbortSignal,
  fetcher: typeof fetch = fetch
): Promise<MatrixCompanyPeopleRolesReadResult> {
  if (!isValidCompanyPeopleRolesCompanyId(companyId)) {
    return { outcome: 'invalid' }
  }

  const url = buildCompanyPeopleRolesReadUrl(resource, companyId)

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
    return mapErrorResponse(response)
  }

  if (!isJsonContentType(response.headers)) {
    await response.body?.cancel().catch(() => {})

    return { outcome: 'unavailable' }
  }

  try {
    const raw = await readDomainJson(response, MAX_PEOPLE_ROLES_RESPONSE_BYTES)

    if (signal.aborted) {
      return { outcome: 'unavailable' }
    }

    const decoded = decodeCompanyPeopleRolesResponse(raw)

    if (!decoded || decoded.companyId !== companyId) {
      return { outcome: 'unavailable' }
    }

    return { outcome: 'ok', data: decoded }
  } catch {
    return { outcome: 'unavailable' }
  }
}

/**
 * Updates descriptive fields (`title` / `reportsTo`) for one Team Space member using MAS human bearer only.
 * Fixed URL, `redirect: 'error'`, `credentials: 'omit'`, `cache: 'no-store'`.
 * Never retries writes on 401 or unknown outcomes.
 */
export async function requestCompanyMemberDescriptionPatch(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  input: MatrixCompanyMemberDescriptionUpdateInput,
  signal: AbortSignal,
  fetcher: typeof fetch = fetch
): Promise<MatrixCompanyMemberDescriptionPatchResult> {
  const parsed = parseMatrixCompanyMemberDescriptionUpdateInput(input)

  if (!parsed) {
    return { outcome: 'invalid' }
  }

  const url = buildCompanyMemberDescriptionPatchUrl(resource, parsed.companyId, parsed.memberRef)

  if (!url || signal.aborted) {
    return { outcome: 'unavailable' }
  }

  if (!isValidBearerToken(grant.accessToken)) {
    return { outcome: 'unauthenticated' }
  }

  const serializedBody = JSON.stringify({
    schemaVersion: COMPANY_PEOPLE_ROLES_SCHEMA_VERSION,
    expectedRevision: parsed.expectedRevision,
    ...(parsed.title !== undefined ? { title: parsed.title } : {}),
    ...(parsed.reportsTo !== undefined ? { reportsTo: parsed.reportsTo } : {})
  })

  if (Buffer.byteLength(serializedBody, 'utf8') > MAX_PATCH_BODY_BYTES) {
    return { outcome: 'too_large' }
  }

  let response: Response

  try {
    response = await fetcher(url, {
      method: 'PATCH',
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

  if (response.status === 200) {
    if (!isJsonContentType(response.headers)) {
      await response.body?.cancel().catch(() => {})

      return { outcome: 'unavailable' }
    }

    try {
      const raw = await readDomainJson(response, MAX_DESCRIPTION_RESPONSE_BYTES)

      if (signal.aborted) {
        return { outcome: 'unavailable' }
      }

      const decoded = decodeCompanyMemberDescriptionPatchResponse(raw)

      if (!decoded || decoded.companyId !== parsed.companyId || decoded.description.memberRef !== parsed.memberRef) {
        return { outcome: 'unavailable' }
      }

      return {
        outcome: 'ok',
        companyId: decoded.companyId,
        description: decoded.description
      }
    } catch {
      return { outcome: 'unavailable' }
    }
  }

  if (response.status === 409) {
    if (!isJsonContentType(response.headers)) {
      await response.body?.cancel().catch(() => {})

      return { outcome: 'unavailable' }
    }

    try {
      const raw = await readDomainJson(response, MAX_DESCRIPTION_RESPONSE_BYTES)

      if (signal.aborted) {
        return { outcome: 'unavailable' }
      }

      const decoded = decodeCompanyMemberDescriptionConflictResponse(raw)

      if (!decoded || decoded.current.memberRef !== parsed.memberRef) {
        return { outcome: 'unavailable' }
      }

      return {
        outcome: 'conflict',
        scope: 'description',
        current: decoded.current
      }
    } catch {
      return { outcome: 'unavailable' }
    }
  }

  return mapErrorResponse(response)
}
