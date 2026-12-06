import {
  decodePeerBotListResponse,
  decodePeerBotMutationResponse,
  decodePeerBotRevokeResponse,
  encodePeerBotRoomIdSegment,
  isValidPeerBotAgentMxid,
  isValidPeerBotAssistantId,
  isValidPeerBotDailyTurns,
  isValidPeerBotHumanMxid,
  isValidPeerBotMaxDepth,
  isValidPeerBotRequestId,
  isValidPeerBotRoomId,
  type MatrixPeerBotErrorCode,
  type MatrixPeerBotRequest,
  type MatrixPeerBotValue,
  normalizePeerBotScope
} from '../../shared/matrix-peer-bots'

import type { NativeGrant } from './authorization'
import { readDomainJson } from './domain'

export type MatrixPeerBotInternalErrorCode = MatrixPeerBotErrorCode | 'cancelled'

export class MatrixPeerBotError extends Error {
  constructor(
    readonly code: MatrixPeerBotInternalErrorCode,
    readonly retryAfterSeconds?: number
  ) {
    super(`matrix_peer_bot_${code}`)
  }
}

const MAX_LIST_BYTES = 262_144
const MAX_ITEM_BYTES = 16_384
const MAX_ERROR_BYTES = 2_048
const RETRY_AFTER_MAX_SECONDS = 86_400

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasAllowedKeys(
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[] = []
): boolean {
  const allowed = new Set([...required, ...optional])

  return (
    required.every(key => Object.hasOwn(value, key)) &&
    Object.keys(value).every(key => allowed.has(key))
  )
}

function parseRetryAfter(headers: Headers): number | undefined {
  const raw = headers.get('Retry-After')?.trim()

  if (!raw || !/^\d+$/.test(raw)) {
    return undefined
  }

  const seconds = Number(raw)

  return Number.isSafeInteger(seconds) && seconds >= 1 && seconds <= RETRY_AFTER_MAX_SECONDS
    ? seconds
    : undefined
}

async function readErrorEnvelope(response: Response): Promise<{ error?: string; reason?: string }> {
  if (!response.headers.get('content-type')?.startsWith('application/json')) {
    await response.body?.cancel()

    return {}
  }

  try {
    const body = await readDomainJson(response, MAX_ERROR_BYTES)

    if (!isPlainObject(body)) {
      return {}
    }

    const error = typeof body.error === 'string' ? body.error : undefined

    const reason =
      isPlainObject(body.details) && typeof body.details.reason === 'string' ? body.details.reason : undefined

    return { error, reason }
  } catch {
    return {}
  }
}

async function throwPeerBotHttpError(response: Response): Promise<never> {
  const retryAfter = response.status === 429 ? parseRetryAfter(response.headers) : undefined

  if (response.status === 403) {
    const { reason } = await readErrorEnvelope(response)

    if (reason === 'invite_denied') {
      throw new MatrixPeerBotError('invite_denied')
    }

    if (reason === 'room_audience_invalid') {
      throw new MatrixPeerBotError('room_audience_invalid')
    }

    throw new MatrixPeerBotError('denied')
  }

  if (response.status === 503) {
    const { error } = await readErrorEnvelope(response)

    if (error === 'matrix_503') {
      throw new MatrixPeerBotError('disabled')
    }

    throw new MatrixPeerBotError('unavailable')
  }

  await response.body?.cancel()

  if (response.status === 400) {
    throw new MatrixPeerBotError('invalid')
  }

  if (response.status === 401) {
    throw new MatrixPeerBotError('authentication')
  }

  if (response.status === 409) {
    throw new MatrixPeerBotError('conflict')
  }

  if (response.status === 429) {
    // Synapse-proxied 429s may omit Retry-After; preserve it when present, never fail if absent.
    throw new MatrixPeerBotError('rate_limited', retryAfter)
  }

  throw new MatrixPeerBotError('unavailable')
}

/**
 * Validates all 4 peer-bot actions (`list`, `propose`, `accept`, `revoke`) with closed key sets.
 * Rejects malformed UUIDs, room IDs, bot/self `peerOwnerMxid`, out-of-range caps, invalid
 * `requestId`, or any unexpected/authority keys before hitting the network.
 */
export function parseMatrixPeerBotRequest(
  value: unknown,
  options?: { ownerMxid?: string }
): MatrixPeerBotRequest {
  if (!isPlainObject(value) || typeof value.action !== 'string') {
    throw new MatrixPeerBotError('invalid')
  }

  if (value.action === 'list') {
    if (!hasAllowedKeys(value, ['action', 'assistantId']) || !isValidPeerBotAssistantId(value.assistantId)) {
      throw new MatrixPeerBotError('invalid')
    }

    return { action: 'list', assistantId: value.assistantId }
  }

  if (value.action === 'propose') {
    if (
      !hasAllowedKeys(
        value,
        ['action', 'assistantId', 'requestId', 'peerOwnerMxid'],
        ['peerAgentMxid', 'dailyTurns', 'maxDepth', 'scope']
      ) ||
      !isValidPeerBotAssistantId(value.assistantId) ||
      !isValidPeerBotRequestId(value.requestId) ||
      !isValidPeerBotHumanMxid(value.peerOwnerMxid, options)
    ) {
      throw new MatrixPeerBotError('invalid')
    }

    let peerAgentMxid: string | null | undefined

    if (value.peerAgentMxid !== undefined) {
      if (value.peerAgentMxid === null) {
        peerAgentMxid = null
      } else if (isValidPeerBotAgentMxid(value.peerAgentMxid)) {
        peerAgentMxid = value.peerAgentMxid
      } else {
        throw new MatrixPeerBotError('invalid')
      }
    }

    let dailyTurns: number | undefined

    if (value.dailyTurns !== undefined) {
      if (!isValidPeerBotDailyTurns(value.dailyTurns)) {
        throw new MatrixPeerBotError('invalid')
      }

      dailyTurns = value.dailyTurns
    }

    let maxDepth: number | undefined

    if (value.maxDepth !== undefined) {
      if (!isValidPeerBotMaxDepth(value.maxDepth)) {
        throw new MatrixPeerBotError('invalid')
      }

      maxDepth = value.maxDepth
    }

    let scope: string | null | undefined

    if (value.scope !== undefined) {
      const normalized = normalizePeerBotScope(value.scope)

      if (!normalized.ok) {
        throw new MatrixPeerBotError('invalid')
      }

      scope = normalized.value
    }

    return {
      action: 'propose',
      assistantId: value.assistantId,
      requestId: value.requestId,
      peerOwnerMxid: value.peerOwnerMxid,
      ...(peerAgentMxid !== undefined ? { peerAgentMxid } : {}),
      ...(dailyTurns !== undefined ? { dailyTurns } : {}),
      ...(maxDepth !== undefined ? { maxDepth } : {}),
      ...(scope !== undefined ? { scope } : {})
    }
  }

  if (value.action === 'accept') {
    if (
      !hasAllowedKeys(value, ['action', 'assistantId', 'roomId'], ['dailyTurns', 'scope']) ||
      !isValidPeerBotAssistantId(value.assistantId) ||
      !isValidPeerBotRoomId(value.roomId)
    ) {
      throw new MatrixPeerBotError('invalid')
    }

    let dailyTurns: number | undefined

    if (value.dailyTurns !== undefined) {
      if (!isValidPeerBotDailyTurns(value.dailyTurns)) {
        throw new MatrixPeerBotError('invalid')
      }

      dailyTurns = value.dailyTurns
    }

    let scope: string | null | undefined

    if (value.scope !== undefined) {
      const normalized = normalizePeerBotScope(value.scope)

      if (!normalized.ok) {
        throw new MatrixPeerBotError('invalid')
      }

      scope = normalized.value
    }

    return {
      action: 'accept',
      assistantId: value.assistantId,
      roomId: value.roomId,
      ...(dailyTurns !== undefined ? { dailyTurns } : {}),
      ...(scope !== undefined ? { scope } : {})
    }
  }

  if (value.action === 'revoke') {
    if (
      !hasAllowedKeys(value, ['action', 'assistantId', 'roomId', 'leaveRoom']) ||
      !isValidPeerBotAssistantId(value.assistantId) ||
      !isValidPeerBotRoomId(value.roomId) ||
      typeof value.leaveRoom !== 'boolean'
    ) {
      throw new MatrixPeerBotError('invalid')
    }

    return {
      action: 'revoke',
      assistantId: value.assistantId,
      roomId: value.roomId,
      leaveRoom: value.leaveRoom
    }
  }

  throw new MatrixPeerBotError('invalid')
}

/**
 * Executes a validated peer-bot HTTP request against the fixed domain base.
 * Sends `Idempotency-Key` header matching body `requestId` on `propose`, strictly
 * percent-encodes `!room:host` on `accept`/`revoke`, and normalizes `dailyTurns` -> `myDailyTurns`.
 */
export async function requestMatrixPeerBots(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  value: MatrixPeerBotRequest,
  signal: AbortSignal,
  options?: { ownerMxid?: string }
): Promise<MatrixPeerBotValue> {
  const input = parseMatrixPeerBotRequest(value, options)
  signal.throwIfAborted()

  const assistantSegment = encodeURIComponent(input.assistantId)

  const headers: Record<string, string> = {
    Authorization: `Bearer ${grant.accessToken}`,
    Accept: 'application/json'
  }

  let url: string
  let method: 'GET' | 'POST'
  let body: string | undefined
  let maxBytes: number

  if (input.action === 'list') {
    url = `${resource}/agents/${assistantSegment}/peer-bots`
    method = 'GET'
    maxBytes = MAX_LIST_BYTES
  } else if (input.action === 'propose') {
    url = `${resource}/agents/${assistantSegment}/peer-bots`
    method = 'POST'
    headers['Content-Type'] = 'application/json'
    headers['Idempotency-Key'] = input.requestId
    body = JSON.stringify({
      peerOwnerMxid: input.peerOwnerMxid,
      requestId: input.requestId,
      ...(input.peerAgentMxid !== undefined ? { peerAgentMxid: input.peerAgentMxid } : {}),
      ...(input.dailyTurns !== undefined ? { dailyTurns: input.dailyTurns } : {}),
      ...(input.maxDepth !== undefined ? { maxDepth: input.maxDepth } : {}),
      ...(input.scope !== undefined ? { scope: input.scope } : {})
    })
    maxBytes = MAX_ITEM_BYTES
  } else if (input.action === 'accept') {
    const roomSegment = encodePeerBotRoomIdSegment(input.roomId)
    url = `${resource}/agents/${assistantSegment}/peer-bots/${roomSegment}/accept`
    method = 'POST'
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify({
      ...(input.dailyTurns !== undefined ? { dailyTurns: input.dailyTurns } : {}),
      ...(input.scope !== undefined ? { scope: input.scope } : {})
    })
    maxBytes = MAX_ITEM_BYTES
  } else {
    const roomSegment = encodePeerBotRoomIdSegment(input.roomId)
    url = `${resource}/agents/${assistantSegment}/peer-bots/${roomSegment}/revoke`
    method = 'POST'
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify({ leaveRoom: input.leaveRoom })
    maxBytes = MAX_ITEM_BYTES
  }

  let response: Response

  try {
    response = await fetch(url, {
      method,
      headers,
      ...(body !== undefined ? { body } : {}),
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal
    })
  } catch {
    if (signal.aborted) {
      throw new MatrixPeerBotError('cancelled')
    }

    throw new MatrixPeerBotError('unavailable')
  }

  if (response.status !== 200) {
    await throwPeerBotHttpError(response)
  }

  if (!response.headers.get('content-type')?.startsWith('application/json')) {
    await response.body?.cancel()
    throw new MatrixPeerBotError('unavailable')
  }

  let data: unknown

  try {
    data = await readDomainJson(response, maxBytes)
  } catch {
    if (signal.aborted) {
      throw new MatrixPeerBotError('cancelled')
    }

    throw new MatrixPeerBotError('unavailable')
  }

  if (signal.aborted) {
    throw new MatrixPeerBotError('cancelled')
  }

  if (input.action === 'list') {
    const rooms = decodePeerBotListResponse(data)

    if (!rooms) {
      throw new MatrixPeerBotError('unavailable')
    }

    return { kind: 'list', rooms }
  }

  if (input.action === 'propose') {
    const room = decodePeerBotMutationResponse(data, 'initiator')

    if (!room) {
      throw new MatrixPeerBotError('unavailable')
    }

    return { kind: 'propose', room }
  }

  if (input.action === 'accept') {
    const room = decodePeerBotMutationResponse(data, 'peer')

    if (!room) {
      throw new MatrixPeerBotError('unavailable')
    }

    return { kind: 'accept', room }
  }

  const revoked = decodePeerBotRevokeResponse(data)

  if (!revoked) {
    throw new MatrixPeerBotError('unavailable')
  }

  return { kind: 'revoke', revoked }
}
