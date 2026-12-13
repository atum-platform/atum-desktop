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
import { readDomainJson } from './domain'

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
const RETRY_AFTER_MAX_SECONDS = 86_400

function contactsBaseUrl(resource: string): string {
  return `${resource.replace(/\/+$/u, '')}/contacts`
}

function isJsonContentType(response: Response): boolean {
  const contentType = response.headers.get('content-type')

  return typeof contentType === 'string' && /^application\/json(?:\s*;|$)/iu.test(contentType)
}

function parseRetryAfter(headers: Headers): number | undefined {
  const raw = headers.get('Retry-After')?.trim()

  if (!raw || !/^\d+$/u.test(raw)) {
    return undefined
  }

  const seconds = Number(raw)

  return Number.isSafeInteger(seconds) && seconds >= 1 && seconds <= RETRY_AFTER_MAX_SECONDS
    ? seconds
    : undefined
}

async function readJsonSafely(response: Response, maxBytes: number): Promise<unknown | undefined> {
  if (!isJsonContentType(response)) {
    await response.body?.cancel()

    return undefined
  }

  try {
    return await readDomainJson(response, maxBytes)
  } catch {
    return undefined
  }
}

async function mapCommonErrorStatus(response: Response): Promise<PersonalContactCommonErrorResult> {
  const retryAfterSeconds = response.status === 429 ? parseRetryAfter(response.headers) : undefined

  await response.body?.cancel()

  if (response.status === 400) {
    return { outcome: 'invalid' }
  }

  if (response.status === 401) {
    return { outcome: 'unauthenticated' }
  }

  if (response.status === 403) {
    return { outcome: 'denied' }
  }

  if (response.status === 413) {
    return { outcome: 'too_large' }
  }

  if (response.status === 429) {
    return {
      outcome: 'rate_limited',
      ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {})
    }
  }

  return { outcome: 'unavailable' }
}

async function mapNotFoundStatus(
  response: Response,
  allowSubjectUnavailable: boolean
): Promise<{ outcome: 'not_found' } | { outcome: 'subject_unavailable' } | { outcome: 'unavailable' }> {
  const body = await readJsonSafely(response, MAX_ERROR_BYTES)
  const parsed = parsePersonalContactErrorResponse(body)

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

async function mapConflictStatus(
  response: Response,
  allowLimitReached: boolean
): Promise<
  | Extract<PersonalContactSaveResult, { outcome: 'conflict' | 'limit_reached' }>
  | { outcome: 'unavailable' }
> {
  const body = await readJsonSafely(response, MAX_ERROR_BYTES)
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

async function sendContactsFetch(
  url: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  grant: Pick<NativeGrant, 'accessToken'>,
  signal: AbortSignal,
  body?: string
): Promise<Response | null> {
  if (signal.aborted) {
    return null
  }

  // Native domain admission: MAS human bearer only; never send cookies, origin,
  // or x-atum-{principal,controller,runtime-credential,executor} headers.
  const headers: Record<string, string> = {
    Authorization: `Bearer ${grant.accessToken}`,
    Accept: 'application/json',
    ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
  }

  try {
    return await fetch(url, {
      method,
      headers,
      ...(body !== undefined ? { body } : {}),
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal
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
  const response = await sendContactsFetch(contactsBaseUrl(resource), 'GET', grant, signal)

  if (!response) {
    return { outcome: 'unavailable' }
  }

  if (response.status === 200) {
    const data = await readJsonSafely(response, MAX_LIST_BYTES)

    if (signal.aborted) {
      return { outcome: 'unavailable' }
    }

    const parsed = parsePersonalContactListResponse(data)

    return parsed
      ? { outcome: 'ok', bookRevision: parsed.bookRevision, contacts: parsed.contacts }
      : { outcome: 'unavailable' }
  }

  if (response.status === 404) {
    const mapped = await mapNotFoundStatus(response, false)

    return mapped.outcome === 'not_found' ? mapped : { outcome: 'unavailable' }
  }

  return mapCommonErrorStatus(response)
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
  const response = await sendContactsFetch(url, 'GET', grant, signal)

  if (!response) {
    return { outcome: 'unavailable' }
  }

  if (response.status === 200) {
    const data = await readJsonSafely(response, MAX_ITEM_BYTES)

    if (signal.aborted) {
      return { outcome: 'unavailable' }
    }

    const parsed = parsePersonalContactReadResponse(data)

    return parsed && parsed.contact.contactId === contactId
      ? { outcome: 'ok', bookRevision: parsed.bookRevision, contact: parsed.contact }
      : { outcome: 'unavailable' }
  }

  if (response.status === 404) {
    const mapped = await mapNotFoundStatus(response, false)

    return mapped.outcome === 'not_found' ? mapped : { outcome: 'unavailable' }
  }

  return mapCommonErrorStatus(response)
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

  const response = await sendContactsFetch(
    contactsBaseUrl(resource),
    'POST',
    grant,
    signal,
    JSON.stringify(input)
  )

  if (!response) {
    return { outcome: 'unavailable' }
  }

  if (response.status === 201) {
    const data = await readJsonSafely(response, MAX_ITEM_BYTES)

    if (signal.aborted) {
      return { outcome: 'unavailable' }
    }

    const parsed = parsePersonalContactSaveResponse(data)

    return parsed
      ? { outcome: 'ok', bookRevision: parsed.bookRevision, contact: parsed.contact }
      : { outcome: 'unavailable' }
  }

  if (response.status === 409) {
    return mapConflictStatus(response, true)
  }

  if (response.status === 404) {
    return mapNotFoundStatus(response, true)
  }

  return mapCommonErrorStatus(response)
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
  const response = await sendContactsFetch(url, 'PATCH', grant, signal, JSON.stringify(input))

  if (!response) {
    return { outcome: 'unavailable' }
  }

  if (response.status === 200) {
    const data = await readJsonSafely(response, MAX_ITEM_BYTES)

    if (signal.aborted) {
      return { outcome: 'unavailable' }
    }

    const parsed = parsePersonalContactUpdateResponse(data)

    return parsed && parsed.contact.contactId === contactId
      ? { outcome: 'ok', bookRevision: parsed.bookRevision, contact: parsed.contact }
      : { outcome: 'unavailable' }
  }

  if (response.status === 409) {
    const mapped = await mapConflictStatus(response, false)

    return mapped.outcome === 'conflict' ? mapped : { outcome: 'unavailable' }
  }

  if (response.status === 404) {
    const mapped = await mapNotFoundStatus(response, false)

    return mapped.outcome === 'not_found' ? mapped : { outcome: 'unavailable' }
  }

  return mapCommonErrorStatus(response)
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
  const response = await sendContactsFetch(url, 'DELETE', grant, signal, JSON.stringify(input))

  if (!response) {
    return { outcome: 'unavailable' }
  }

  if (response.status === 200) {
    const data = await readJsonSafely(response, MAX_ITEM_BYTES)

    if (signal.aborted) {
      return { outcome: 'unavailable' }
    }

    const parsed = parsePersonalContactRemoveResponse(data)

    return parsed && parsed.contactId === contactId
      ? { outcome: 'ok', bookRevision: parsed.bookRevision, contactId: parsed.contactId, removed: true }
      : { outcome: 'unavailable' }
  }

  if (response.status === 409) {
    const mapped = await mapConflictStatus(response, false)

    return mapped.outcome === 'conflict' ? mapped : { outcome: 'unavailable' }
  }

  if (response.status === 404) {
    const mapped = await mapNotFoundStatus(response, false)

    return mapped.outcome === 'not_found' ? mapped : { outcome: 'unavailable' }
  }

  return mapCommonErrorStatus(response)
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
