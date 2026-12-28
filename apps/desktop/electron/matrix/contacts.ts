import {
  isValidPersonalContactId,
  parsePersonalContactConflictResponse,
  parsePersonalContactErrorResponse,
  parsePersonalContactLimitReachedResponse,
  parsePersonalContactListResponse,
  parsePersonalContactReadResponse,
  parsePersonalContactRemoveRequest,
  parsePersonalContactRemoveResponse,
  parsePersonalContactSaveRequest,
  parsePersonalContactSaveResponse,
  parsePersonalContactUpdateRequest,
  parsePersonalContactUpdateResponse,
  type PersonalContactCommonErrorResult,
  type PersonalContactListResult,
  type PersonalContactReadResult,
  type PersonalContactRemoveRequest,
  type PersonalContactRemoveResult,
  type PersonalContactSaveRequest,
  type PersonalContactSaveResult,
  type PersonalContactUpdateRequest,
  type PersonalContactUpdateResult
} from '../../shared/matrix-contacts'

import type { NativeGrant } from './authorization'
import { fetchDomainJson, type FetchDomainJsonResult, parseRetryAfter } from './domain-http'

export type MatrixContactsAction =
  | { op: 'list' }
  | { op: 'read'; contactId: string }
  | { op: 'save'; input: PersonalContactSaveRequest }
  | { op: 'update'; contactId: string; input: PersonalContactUpdateRequest }
  | { op: 'remove'; contactId: string; input: PersonalContactRemoveRequest }

export type MatrixContactsResult =
  | PersonalContactListResult
  | PersonalContactReadResult
  | PersonalContactSaveResult
  | PersonalContactUpdateResult
  | PersonalContactRemoveResult

// Up to 500 contacts, each with a <= 4000-byte note + alias + relationship + metadata.
const MAX_LIST_BYTES = 4 * 1024 * 1024
const MAX_ITEM_BYTES = 32_768
const MAX_ERROR_BYTES = 32_768

function contactsBaseUrl(resource: string): string {
  return `${resource.replace(/\/+$/u, '')}/contacts`
}

function mapCommonErrorStatus(fetched: FetchDomainJsonResult): PersonalContactCommonErrorResult {
  const retryAfterSeconds = fetched.status === 429 ? parseRetryAfter(fetched.response.headers) : undefined

  if (fetched.status === 400) {
    return { outcome: 'invalid' }
  }

  if (fetched.status === 401) {
    return { outcome: 'unauthenticated' }
  }

  if (fetched.status === 403) {
    return { outcome: 'denied' }
  }

  if (fetched.status === 413) {
    return { outcome: 'too_large' }
  }

  if (fetched.status === 429) {
    return {
      outcome: 'rate_limited',
      ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {})
    }
  }

  return { outcome: 'unavailable' }
}

function mapNotFoundStatus(
  fetched: FetchDomainJsonResult,
  allowSubjectUnavailable: boolean
): { outcome: 'not_found' } | { outcome: 'subject_unavailable' } | { outcome: 'unavailable' } {
  const parsed = parsePersonalContactErrorResponse(fetched.okJson ? fetched.value : undefined)

  if (!parsed) {
    return { outcome: 'unavailable' }
  }

  if (allowSubjectUnavailable && parsed.error === 'subject_unavailable') {
    return { outcome: 'subject_unavailable' }
  }

  if (parsed.error === 'not_found') {
    return { outcome: 'not_found' }
  }

  return { outcome: 'unavailable' }
}

function mapConflictStatus(
  fetched: FetchDomainJsonResult,
  allowLimitReached: boolean
):
  | Extract<PersonalContactSaveResult, { outcome: 'conflict' | 'limit_reached' }>
  | { outcome: 'unavailable' } {
  const body = fetched.okJson ? fetched.value : undefined
  const conflict = parsePersonalContactConflictResponse(body)

  if (conflict) {
    return {
      outcome: 'conflict',
      scope: conflict.scope,
      current: conflict.current,
      bookRevision: conflict.bookRevision
    }
  }

  if (allowLimitReached) {
    const limitReached = parsePersonalContactLimitReachedResponse(body)

    if (limitReached) {
      return {
        outcome: 'limit_reached',
        limit: limitReached.limit,
        bookRevision: limitReached.bookRevision
      }
    }
  }

  return { outcome: 'unavailable' }
}

async function sendContactsJson(
  url: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  grant: Pick<NativeGrant, 'accessToken'>,
  signal: AbortSignal,
  successStatus: 200 | 201,
  maxSuccessBytes: number,
  readStatuses: readonly number[],
  body?: unknown
): Promise<FetchDomainJsonResult | null> {
  if (signal.aborted) {
    return null
  }

  // Native domain admission: MAS human bearer only; never send cookies, origin,
  // or x-atum-{principal,controller,runtime-credential,executor} headers.
  try {
    return await fetchDomainJson({
      url,
      method,
      token: grant.accessToken,
      ...(body !== undefined ? { body } : {}),
      credentials: 'omit',
      cache: 'no-store',
      signal,
      readStatuses,
      swallowJsonError: true,
      maxBytes: status => (status === successStatus ? maxSuccessBytes : MAX_ERROR_BYTES)
    })
  } catch {
    return null
  }
}

/** `GET /api/matrix/v1/contacts` */
export async function requestPersonalContactList(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  signal: AbortSignal
): Promise<PersonalContactListResult> {
  const fetched = await sendContactsJson(
    contactsBaseUrl(resource),
    'GET',
    grant,
    signal,
    200,
    MAX_LIST_BYTES,
    [200, 404]
  )

  if (!fetched) {
    return { outcome: 'unavailable' }
  }

  if (fetched.status === 200) {
    const parsed = parsePersonalContactListResponse(fetched.okJson ? fetched.value : undefined)

    return parsed
      ? { outcome: 'ok', bookRevision: parsed.bookRevision, contacts: parsed.contacts }
      : { outcome: 'unavailable' }
  }

  if (fetched.status === 404) {
    const mapped = mapNotFoundStatus(fetched, false)

    return mapped.outcome === 'not_found' ? mapped : { outcome: 'unavailable' }
  }

  return mapCommonErrorStatus(fetched)
}

/** `GET /api/matrix/v1/contacts/{contactId}` */
export async function requestPersonalContactRead(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  contactId: string,
  signal: AbortSignal
): Promise<PersonalContactReadResult> {
  if (!isValidPersonalContactId(contactId)) {
    return { outcome: 'invalid' }
  }

  const url = `${contactsBaseUrl(resource)}/${encodeURIComponent(contactId)}`
  const fetched = await sendContactsJson(url, 'GET', grant, signal, 200, MAX_ITEM_BYTES, [200, 404])

  if (!fetched) {
    return { outcome: 'unavailable' }
  }

  if (fetched.status === 200) {
    const parsed = parsePersonalContactReadResponse(fetched.okJson ? fetched.value : undefined)

    return parsed && parsed.contact.contactId === contactId
      ? { outcome: 'ok', bookRevision: parsed.bookRevision, contact: parsed.contact }
      : { outcome: 'unavailable' }
  }

  if (fetched.status === 404) {
    const mapped = mapNotFoundStatus(fetched, false)

    return mapped.outcome === 'not_found' ? mapped : { outcome: 'unavailable' }
  }

  return mapCommonErrorStatus(fetched)
}

/** `POST /api/matrix/v1/contacts` */
export async function requestPersonalContactSave(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  value: PersonalContactSaveRequest,
  signal: AbortSignal
): Promise<PersonalContactSaveResult> {
  const input = parsePersonalContactSaveRequest(value)

  if (!input) {
    return { outcome: 'invalid' }
  }

  const fetched = await sendContactsJson(
    contactsBaseUrl(resource),
    'POST',
    grant,
    signal,
    201,
    MAX_ITEM_BYTES,
    [201, 404, 409],
    input
  )

  if (!fetched) {
    return { outcome: 'unavailable' }
  }

  if (fetched.status === 201) {
    const parsed = parsePersonalContactSaveResponse(fetched.okJson ? fetched.value : undefined)

    return parsed
      ? { outcome: 'ok', bookRevision: parsed.bookRevision, contact: parsed.contact }
      : { outcome: 'unavailable' }
  }

  if (fetched.status === 409) {
    return mapConflictStatus(fetched, true)
  }

  if (fetched.status === 404) {
    return mapNotFoundStatus(fetched, true)
  }

  return mapCommonErrorStatus(fetched)
}

/** `PATCH /api/matrix/v1/contacts/{contactId}` */
export async function requestPersonalContactUpdate(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  contactId: string,
  value: PersonalContactUpdateRequest,
  signal: AbortSignal
): Promise<PersonalContactUpdateResult> {
  if (!isValidPersonalContactId(contactId)) {
    return { outcome: 'invalid' }
  }

  const input = parsePersonalContactUpdateRequest(value)

  if (!input) {
    return { outcome: 'invalid' }
  }

  const url = `${contactsBaseUrl(resource)}/${encodeURIComponent(contactId)}`
  const fetched = await sendContactsJson(url, 'PATCH', grant, signal, 200, MAX_ITEM_BYTES, [200, 404, 409], input)

  if (!fetched) {
    return { outcome: 'unavailable' }
  }

  if (fetched.status === 200) {
    const parsed = parsePersonalContactUpdateResponse(fetched.okJson ? fetched.value : undefined)

    return parsed && parsed.contact.contactId === contactId
      ? { outcome: 'ok', bookRevision: parsed.bookRevision, contact: parsed.contact }
      : { outcome: 'unavailable' }
  }

  if (fetched.status === 409) {
    const mapped = mapConflictStatus(fetched, false)

    return mapped.outcome === 'conflict' ? mapped : { outcome: 'unavailable' }
  }

  if (fetched.status === 404) {
    const mapped = mapNotFoundStatus(fetched, false)

    return mapped.outcome === 'not_found' ? mapped : { outcome: 'unavailable' }
  }

  return mapCommonErrorStatus(fetched)
}

/** `DELETE /api/matrix/v1/contacts/{contactId}` */
export async function requestPersonalContactRemove(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  contactId: string,
  value: PersonalContactRemoveRequest,
  signal: AbortSignal
): Promise<PersonalContactRemoveResult> {
  if (!isValidPersonalContactId(contactId)) {
    return { outcome: 'invalid' }
  }

  const input = parsePersonalContactRemoveRequest(value)

  if (!input) {
    return { outcome: 'invalid' }
  }

  const url = `${contactsBaseUrl(resource)}/${encodeURIComponent(contactId)}`
  const fetched = await sendContactsJson(url, 'DELETE', grant, signal, 200, MAX_ITEM_BYTES, [200, 404, 409], input)

  if (!fetched) {
    return { outcome: 'unavailable' }
  }

  if (fetched.status === 200) {
    const parsed = parsePersonalContactRemoveResponse(fetched.okJson ? fetched.value : undefined)

    return parsed && parsed.contactId === contactId
      ? { outcome: 'ok', bookRevision: parsed.bookRevision, contactId: parsed.contactId, removed: true }
      : { outcome: 'unavailable' }
  }

  if (fetched.status === 409) {
    const mapped = mapConflictStatus(fetched, false)

    return mapped.outcome === 'conflict' ? mapped : { outcome: 'unavailable' }
  }

  if (fetched.status === 404) {
    const mapped = mapNotFoundStatus(fetched, false)

    return mapped.outcome === 'not_found' ? mapped : { outcome: 'unavailable' }
  }

  return mapCommonErrorStatus(fetched)
}

/** Fixed-operation dispatcher for `atum.contacts/1`. */
export async function requestPersonalContacts(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  action: MatrixContactsAction,
  signal: AbortSignal
): Promise<MatrixContactsResult> {
  switch (action.op) {
    case 'list':
      return requestPersonalContactList(resource, grant, signal)

    case 'read':
      return requestPersonalContactRead(resource, grant, action.contactId, signal)

    case 'save':
      return requestPersonalContactSave(resource, grant, action.input, signal)

    case 'update':
      return requestPersonalContactUpdate(resource, grant, action.contactId, action.input, signal)

    case 'remove':
      return requestPersonalContactRemove(resource, grant, action.contactId, action.input, signal)
  }
}
