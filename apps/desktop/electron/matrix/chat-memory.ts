import {
  type ChatMemoryCommonFailure,
  type ChatMemoryListResult,
  type ChatMemoryPutRequest,
  type ChatMemoryPutResult,
  type ChatMemoryRoomReadResult,
  type ChatMemoryUnknownReason,
  isValidChatMemoryRoomId,
  parseChatMemoryErrorResponse,
  parseChatMemoryListResponse,
  parseChatMemoryPutRequest,
  parseChatMemoryRoom
} from '../../shared/matrix-chat-memory'

import type { NativeGrant } from './authorization'
import { fetchDomainJson, type FetchDomainJsonResult } from './domain-http'

export type MatrixChatMemoryAction =
  | { op: 'list' }
  | { op: 'readRoom'; roomId: string }
  | { op: 'set'; input: ChatMemoryPutRequest }

export type MatrixChatMemoryResult =
  | ChatMemoryListResult
  | ChatMemoryRoomReadResult
  | ChatMemoryPutResult

const MAX_LIST_BYTES = 2 * 1024 * 1024
const MAX_ROOM_BYTES = 32_768
const MAX_ERROR_BYTES = 32_768

function chatMemoryBaseUrl(resource: string): string {
  return `${resource.replace(/\/+$/u, '')}/chat-memory`
}

async function sendChatMemoryJson(
  url: string,
  method: 'GET' | 'PUT',
  grant: Pick<NativeGrant, 'accessToken'>,
  signal: AbortSignal,
  maxSuccessBytes: number,
  readStatuses: readonly number[],
  body?: unknown
): Promise<
  | { fetched: FetchDomainJsonResult; failureReason?: undefined }
  | { fetched: null; failureReason: ChatMemoryUnknownReason }
> {
  if (signal.aborted) {
    return { fetched: null, failureReason: 'timeout' }
  }

  // Native domain admission: MAS human bearer only; never send cookies, origin,
  // or x-atum-{principal,controller,runtime-credential,executor} headers.
  try {
    const fetched = await fetchDomainJson({
      url,
      method,
      token: grant.accessToken,
      ...(body !== undefined ? { body } : {}),
      credentials: 'omit',
      cache: 'no-store',
      signal,
      readStatuses: status => readStatuses.includes(status),
      swallowJsonError: true,
      maxBytes: status => (status === 200 ? maxSuccessBytes : MAX_ERROR_BYTES)
    })

    return { fetched }
  } catch (error) {
    const isTimeout =
      signal.aborted ||
      (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError'))

    return { fetched: null, failureReason: isTimeout ? 'timeout' : 'network' }
  }
}

function mapCommonErrorStatus(fetched: FetchDomainJsonResult): ChatMemoryCommonFailure {
  if (fetched.status === 400 || fetched.status === 401 || fetched.status === 403) {
    const parsed = parseChatMemoryErrorResponse(fetched.okJson ? fetched.value : undefined)
    const outcome = fetched.status === 400 ? 'invalid' : fetched.status === 401 ? 'unauthorized' : 'not_owner_room'

    if (parsed?.error !== outcome) {
      return { outcome: 'unknown', reason: 'malformed' }
    }

    return { outcome, ...(parsed.message ? { message: parsed.message } : {}) }
  }

  if (fetched.status === 503) {
    const parsed = parseChatMemoryErrorResponse(fetched.okJson ? fetched.value : undefined)
    const message = parsed?.error === 'unavailable' ? parsed.message : undefined

    return { outcome: 'unknown', reason: 'unavailable', ...(message ? { message } : {}) }
  }

  // §9.2: Any 5xx or unexpected failure is classified as `unknown`, never "did not apply".
  return { outcome: 'unknown', reason: 'server_error' }
}

function mapIneligibleStatus(
  fetched: FetchDomainJsonResult,
  expectedRoomId: string
): Extract<ChatMemoryRoomReadResult, { outcome: 'ineligible' | 'unknown' }> {
  const parsed = parseChatMemoryErrorResponse(fetched.okJson ? fetched.value : undefined)

  if (!parsed || parsed.error !== 'ineligible') {
    return { outcome: 'unknown', reason: 'malformed' }
  }

  if (parsed.room && parsed.room.roomId !== expectedRoomId) {
    return { outcome: 'unknown', reason: 'malformed' }
  }

  return {
    outcome: 'ineligible',
    reason: parsed.reason,
    ...(parsed.room ? { room: parsed.room } : {})
  }
}

function mapConflictStatus(
  fetched: FetchDomainJsonResult,
  expectedRoomId: string
): Extract<ChatMemoryPutResult, { outcome: 'generation_conflict' | 'enforcement_unavailable' | 'unknown' }> {
  const parsed = parseChatMemoryErrorResponse(fetched.okJson ? fetched.value : undefined)

  if (!parsed) {
    return { outcome: 'unknown', reason: 'malformed' }
  }

  if (parsed.error === 'generation_conflict') {
    return parsed.room.roomId === expectedRoomId
      ? { outcome: 'generation_conflict', room: parsed.room }
      : { outcome: 'unknown', reason: 'malformed' }
  }

  if (parsed.error === 'enforcement_unavailable') {
    return {
      outcome: 'enforcement_unavailable',
      ...(parsed.message ? { message: parsed.message } : {})
    }
  }

  return { outcome: 'unknown', reason: 'malformed' }
}

const COMMON_READ_STATUSES = [200, 400, 401, 403, 503] as const
const ROOM_READ_STATUSES = [200, 400, 401, 403, 422, 503] as const
const SET_READ_STATUSES = [200, 400, 401, 403, 409, 422, 503] as const

/** `GET /api/matrix/v1/chat-memory` */
export async function requestChatMemoryList(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  signal: AbortSignal
): Promise<ChatMemoryListResult> {
  const sent = await sendChatMemoryJson(
    chatMemoryBaseUrl(resource),
    'GET',
    grant,
    signal,
    MAX_LIST_BYTES,
    COMMON_READ_STATUSES
  )

  if (!sent.fetched) {
    return { outcome: 'unknown', reason: sent.failureReason }
  }

  const { fetched } = sent

  if (fetched.status === 200) {
    const parsed = parseChatMemoryListResponse(fetched.okJson ? fetched.value : undefined)

    return parsed
      ? { outcome: 'ok', revision: parsed.revision, rooms: parsed.rooms }
      : { outcome: 'unknown', reason: 'malformed' }
  }

  return mapCommonErrorStatus(fetched)
}

/**
 * `GET /api/matrix/v1/chat-memory?roomId=<canonicalRoomId>`
 *
 * Always performs a fresh network roundtrip (`cache: 'no-store'`), never cached or replayed.
 * Required as authoritative input to §9.2 protected send authorization.
 */
export async function requestChatMemoryRoom(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  roomId: string,
  signal: AbortSignal
): Promise<ChatMemoryRoomReadResult> {
  if (!isValidChatMemoryRoomId(roomId)) {
    return { outcome: 'invalid' }
  }

  const url = `${chatMemoryBaseUrl(resource)}?roomId=${encodeURIComponent(roomId)}`
  const sent = await sendChatMemoryJson(url, 'GET', grant, signal, MAX_ROOM_BYTES, ROOM_READ_STATUSES)

  if (!sent.fetched) {
    return { outcome: 'unknown', reason: sent.failureReason }
  }

  const { fetched } = sent

  if (fetched.status === 200) {
    const parsed = parseChatMemoryRoom(fetched.okJson ? fetched.value : undefined)

    return parsed && parsed.roomId === roomId
      ? { outcome: 'ok', room: parsed }
      : { outcome: 'unknown', reason: 'malformed' }
  }

  if (fetched.status === 422) {
    return mapIneligibleStatus(fetched, roomId)
  }

  return mapCommonErrorStatus(fetched)
}

/**
 * `PUT /api/matrix/v1/chat-memory`
 *
 * Strict 5-field wire body (`v`, `roomId`, `excluded`, `expectedGeneration`, `requestId`).
 * Rejects any extra field (including `owner` per T6.7) before issuing a network call.
 */
export async function requestChatMemorySet(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  value: ChatMemoryPutRequest,
  signal: AbortSignal
): Promise<ChatMemoryPutResult> {
  const input = parseChatMemoryPutRequest(value)

  if (!input) {
    return { outcome: 'invalid' }
  }

  const wireBody: ChatMemoryPutRequest = {
    v: input.v,
    roomId: input.roomId,
    excluded: input.excluded,
    expectedGeneration: input.expectedGeneration,
    requestId: input.requestId
  }

  const sent = await sendChatMemoryJson(
    chatMemoryBaseUrl(resource),
    'PUT',
    grant,
    signal,
    MAX_ROOM_BYTES,
    SET_READ_STATUSES,
    wireBody
  )

  if (!sent.fetched) {
    return { outcome: 'unknown', reason: sent.failureReason }
  }

  const { fetched } = sent

  if (fetched.status === 200) {
    const parsed = parseChatMemoryRoom(fetched.okJson ? fetched.value : undefined)

    return parsed && parsed.roomId === input.roomId
      ? { outcome: 'ok', room: parsed }
      : { outcome: 'unknown', reason: 'malformed' }
  }

  if (fetched.status === 409) {
    return mapConflictStatus(fetched, input.roomId)
  }

  if (fetched.status === 422) {
    return mapIneligibleStatus(fetched, input.roomId)
  }

  return mapCommonErrorStatus(fetched)
}

/** Fixed-operation dispatcher for `atum.chat-memory/1`. */
export async function requestChatMemory(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  action: MatrixChatMemoryAction,
  signal: AbortSignal
): Promise<MatrixChatMemoryResult> {
  switch (action.op) {
    case 'list':
      return requestChatMemoryList(resource, grant, signal)

    case 'readRoom':
      return requestChatMemoryRoom(resource, grant, action.roomId, signal)

    case 'set':
      return requestChatMemorySet(resource, grant, action.input, signal)
  }
}
