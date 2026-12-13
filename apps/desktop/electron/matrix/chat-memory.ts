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
import { readDomainJson } from './domain'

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

function isJsonContentType(response: Response): boolean {
  const contentType = response.headers.get('content-type')

  return typeof contentType === 'string' && /^application\/json(?:\s*;|$)/iu.test(contentType)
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

async function sendChatMemoryFetch(
  url: string,
  method: 'GET' | 'PUT',
  grant: Pick<NativeGrant, 'accessToken'>,
  signal: AbortSignal,
  body?: string
): Promise<{ response: Response; failureReason?: undefined } | { response: null; failureReason: ChatMemoryUnknownReason }> {
  if (signal.aborted) {
    return { response: null, failureReason: 'timeout' }
  }

  // Native domain admission: MAS human bearer only; never send cookies, origin,
  // or x-atum-{principal,controller,runtime-credential,executor} headers.
  const headers: Record<string, string> = {
    Authorization: `Bearer ${grant.accessToken}`,
    Accept: 'application/json',
    ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
  }

  try {
    const response = await fetch(url, {
      method,
      headers,
      ...(body !== undefined ? { body } : {}),
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal
    })

    return { response }
  } catch (error) {
    const isTimeout =
      signal.aborted ||
      (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError'))

    return { response: null, failureReason: isTimeout ? 'timeout' : 'network' }
  }
}

async function mapCommonErrorStatus(response: Response): Promise<ChatMemoryCommonFailure> {
  if (response.status === 400) {
    const data = await readJsonSafely(response, MAX_ERROR_BYTES)
    const parsed = parseChatMemoryErrorResponse(data)
    const message = parsed?.error === 'invalid' ? parsed.message : undefined

    return { outcome: 'invalid', ...(message ? { message } : {}) }
  }

  if (response.status === 401) {
    const data = await readJsonSafely(response, MAX_ERROR_BYTES)
    const parsed = parseChatMemoryErrorResponse(data)
    const message = parsed?.error === 'unauthorized' ? parsed.message : undefined

    return { outcome: 'unauthorized', ...(message ? { message } : {}) }
  }

  if (response.status === 403) {
    const data = await readJsonSafely(response, MAX_ERROR_BYTES)
    const parsed = parseChatMemoryErrorResponse(data)
    const message = parsed?.error === 'not_owner_room' ? parsed.message : undefined

    return { outcome: 'not_owner_room', ...(message ? { message } : {}) }
  }

  if (response.status === 503) {
    const data = await readJsonSafely(response, MAX_ERROR_BYTES)
    const parsed = parseChatMemoryErrorResponse(data)
    const message = parsed?.error === 'unavailable' ? parsed.message : undefined

    return { outcome: 'unknown', reason: 'unavailable', ...(message ? { message } : {}) }
  }

  await response.body?.cancel()

  // §9.2: Any 5xx or unexpected failure is classified as `unknown`, never "did not apply".
  return { outcome: 'unknown', reason: 'server_error' }
}

async function mapIneligibleStatus(
  response: Response,
  expectedRoomId: string
): Promise<Extract<ChatMemoryRoomReadResult, { outcome: 'ineligible' | 'unknown' }>> {
  const data = await readJsonSafely(response, MAX_ERROR_BYTES)
  const parsed = parseChatMemoryErrorResponse(data)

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

async function mapConflictStatus(
  response: Response,
  expectedRoomId: string
): Promise<Extract<ChatMemoryPutResult, { outcome: 'generation_conflict' | 'enforcement_unavailable' | 'unknown' }>> {
  const data = await readJsonSafely(response, MAX_ERROR_BYTES)
  const parsed = parseChatMemoryErrorResponse(data)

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

/** `GET /api/matrix/v1/chat-memory` */
export async function requestChatMemoryList(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  signal: AbortSignal
): Promise<ChatMemoryListResult> {
  const sent = await sendChatMemoryFetch(chatMemoryBaseUrl(resource), 'GET', grant, signal)

  if (!sent.response) {
    return { outcome: 'unknown', reason: sent.failureReason }
  }

  const { response } = sent

  if (response.status === 200) {
    const data = await readJsonSafely(response, MAX_LIST_BYTES)

    if (signal.aborted) {
      return { outcome: 'unknown', reason: 'timeout' }
    }

    const parsed = parseChatMemoryListResponse(data)

    return parsed
      ? { outcome: 'ok', revision: parsed.revision, rooms: parsed.rooms }
      : { outcome: 'unknown', reason: 'malformed' }
  }

  return mapCommonErrorStatus(response)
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
  const sent = await sendChatMemoryFetch(url, 'GET', grant, signal)

  if (!sent.response) {
    return { outcome: 'unknown', reason: sent.failureReason }
  }

  const { response } = sent

  if (response.status === 200) {
    const data = await readJsonSafely(response, MAX_ROOM_BYTES)

    if (signal.aborted) {
      return { outcome: 'unknown', reason: 'timeout' }
    }

    const parsed = parseChatMemoryRoom(data)

    return parsed && parsed.roomId === roomId
      ? { outcome: 'ok', room: parsed }
      : { outcome: 'unknown', reason: 'malformed' }
  }

  if (response.status === 422) {
    return mapIneligibleStatus(response, roomId)
  }

  return mapCommonErrorStatus(response)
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

  const sent = await sendChatMemoryFetch(
    chatMemoryBaseUrl(resource),
    'PUT',
    grant,
    signal,
    JSON.stringify(wireBody)
  )

  if (!sent.response) {
    return { outcome: 'unknown', reason: sent.failureReason }
  }

  const { response } = sent

  if (response.status === 200) {
    const data = await readJsonSafely(response, MAX_ROOM_BYTES)

    if (signal.aborted) {
      return { outcome: 'unknown', reason: 'timeout' }
    }

    const parsed = parseChatMemoryRoom(data)

    return parsed && parsed.roomId === input.roomId
      ? { outcome: 'ok', room: parsed }
      : { outcome: 'unknown', reason: 'malformed' }
  }

  if (response.status === 409) {
    return mapConflictStatus(response, input.roomId)
  }

  if (response.status === 422) {
    return mapIneligibleStatus(response, input.roomId)
  }

  return mapCommonErrorStatus(response)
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
