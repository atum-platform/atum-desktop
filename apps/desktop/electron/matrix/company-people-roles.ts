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
import { isJsonContentType, isValidBearerToken, normalizeResourceBase, parseRetryAfter, readJsonSafely } from './domain-http'

const MAX_PEOPLE_ROLES_RESPONSE_BYTES = 2 * 1024 * 1024
const MAX_DESCRIPTION_RESPONSE_BYTES = 16_384
const MAX_PATCH_BODY_BYTES = 16_384
const MAX_ERROR_RESPONSE_BYTES = 2_048

const STATUS_ERROR_CODE: Readonly<Record<number, CompanyPeopleRolesErrorCode>> = {
  400: 'invalid',
  401: 'unauthenticated',
  403: 'denied',
  404: 'not_found',
  413: 'too_large',
  429: 'rate_limited',
  503: 'unavailable'
}

async function mapErrorResponse(
  response: Response
): Promise<{ readonly outcome: CompanyPeopleRolesErrorCode; readonly retryAfterSeconds?: number }> {
  const retryAfterSeconds = response.status === 429 ? parseRetryAfter(response.headers) : undefined
  const statusOutcome: CompanyPeopleRolesErrorCode = STATUS_ERROR_CODE[response.status] ?? 'unavailable'
  const body = await readJsonSafely(response, MAX_ERROR_RESPONSE_BYTES)
  let outcome: CompanyPeopleRolesErrorCode = statusOutcome

  if (body !== undefined) {
    const decoded = decodeCompanyPeopleRolesErrorResponse(body)

    if (decoded && decoded.error === statusOutcome) {
      outcome = decoded.error
    }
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
