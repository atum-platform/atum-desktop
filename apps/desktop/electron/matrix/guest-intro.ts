import {
  decodeMatrixGuestIntroResponse,
  decodeMatrixGuestListResponse,
  decodeMatrixGuestSetResponse,
  isValidGuestAssistantId,
  isValidGuestHumanMxid,
  isValidGuestIntroMessage,
  isValidGuestMonthlyMicroUsd,
  isValidGuestRoomId,
  type MatrixGuestContact,
  type MatrixGuestIntroErrorCode,
  type MatrixGuestIntroRequest,
  type MatrixGuestSetRequest
} from '../../shared/matrix-guest-intro'

import type { NativeGrant } from './authorization'
import { fetchDomainJson, type FetchDomainJsonResult, parseRetryAfter } from './domain-http'

export type MatrixGuestIntroInternalErrorCode = MatrixGuestIntroErrorCode | 'cancelled'

export class MatrixGuestIntroError extends Error {
  constructor(
    readonly code: MatrixGuestIntroInternalErrorCode,
    readonly retryAfterSeconds?: number
  ) {
    super(`matrix_guest_intro_${code}`)
  }
}

const MAX_LIST_BYTES = 131_072
const MAX_ITEM_BYTES = 16_384
const MAX_ERROR_BYTES = 2_048

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasExactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const keys = Object.keys(value)

  return keys.length === expected.length && expected.every(key => Object.hasOwn(value, key))
}

function errorEnvelopeFields(value: unknown): { error?: string; reason?: string } {
  if (!isPlainObject(value)) {
    return {}
  }

  const details = isPlainObject(value.details) ? value.details : {}

  return {
    error: typeof value.error === 'string' ? value.error : undefined,
    reason: typeof details.reason === 'string' ? details.reason : undefined
  }
}

function throwGuestHttpError(fetched: FetchDomainJsonResult, allowIntroReasons: boolean): never {
  const { status, response, okJson, value } = fetched
  const retryAfter = status === 429 ? parseRetryAfter(response.headers) : undefined

  if (status === 403) {
    const { reason } = okJson ? errorEnvelopeFields(value) : {}

    if (allowIntroReasons && reason === 'invite_denied') {
      throw new MatrixGuestIntroError('invite_denied')
    }

    if (allowIntroReasons && reason === 'room_audience_invalid') {
      throw new MatrixGuestIntroError('room_audience_invalid')
    }

    throw new MatrixGuestIntroError('denied')
  }

  if (status === 503) {
    const { error } = okJson ? errorEnvelopeFields(value) : {}

    if (error === 'matrix_503') {
      throw new MatrixGuestIntroError('disabled')
    }

    throw new MatrixGuestIntroError('unavailable')
  }

  if (status === 400) {
    throw new MatrixGuestIntroError('invalid')
  }

  if (status === 401) {
    throw new MatrixGuestIntroError('authentication')
  }

  if (status === 429) {
    // Synapse-originated 429s on guests/intro may omit Retry-After; keep it optional.
    throw new MatrixGuestIntroError('rate_limited', retryAfter)
  }

  throw new MatrixGuestIntroError('unavailable')
}

async function fetchGuestJson(options: {
  url: string
  method: 'GET' | 'POST'
  token: string
  body?: Record<string, unknown>
  maxBytes: number
  signal: AbortSignal
  allowIntroReasons: boolean
}): Promise<unknown> {
  options.signal.throwIfAborted()
  let fetched: FetchDomainJsonResult

  try {
    fetched = await fetchDomainJson({
      url: options.url,
      method: options.method,
      token: options.token,
      ...(options.body !== undefined ? { body: options.body } : {}),
      credentials: 'omit',
      cache: 'no-store',
      signal: options.signal,
      readStatuses: [200, 403, 503],
      maxBytes: status => (status === 200 ? options.maxBytes : MAX_ERROR_BYTES),
      swallowJsonError: true
    })
  } catch {
    if (options.signal.aborted) {
      throw new MatrixGuestIntroError('cancelled')
    }

    throw new MatrixGuestIntroError('unavailable')
  }

  if (fetched.status !== 200) {
    throwGuestHttpError(fetched, options.allowIntroReasons)
  }

  if (!fetched.okJson) {
    throw new MatrixGuestIntroError('unavailable')
  }

  return fetched.value
}

export function parseMatrixGuestListRequest(value: unknown): { assistantId: string } {
  if (
    !isPlainObject(value) ||
    !hasExactKeys(value, ['assistantId']) ||
    !isValidGuestAssistantId(value.assistantId)
  ) {
    throw new MatrixGuestIntroError('invalid')
  }

  return { assistantId: value.assistantId }
}

export function parseMatrixGuestIntroRequest(
  value: unknown,
  options?: { ownerMxid?: string; agentMxid?: string }
): MatrixGuestIntroRequest {
  if (
    !isPlainObject(value) ||
    !hasExactKeys(value, ['assistantId', 'mxid', 'monthlyMicroUsd', 'introMessage']) ||
    !isValidGuestAssistantId(value.assistantId) ||
    !isValidGuestHumanMxid(value.mxid, options) ||
    !isValidGuestMonthlyMicroUsd(value.monthlyMicroUsd) ||
    !isValidGuestIntroMessage(value.introMessage)
  ) {
    throw new MatrixGuestIntroError('invalid')
  }

  return {
    assistantId: value.assistantId,
    mxid: value.mxid,
    monthlyMicroUsd: value.monthlyMicroUsd,
    introMessage: value.introMessage.trim()
  }
}

export function parseMatrixGuestSetRequest(
  value: unknown,
  options?: { ownerMxid?: string; agentMxid?: string }
): MatrixGuestSetRequest {
  if (
    !isPlainObject(value) ||
    !hasExactKeys(value, ['assistantId', 'mxid', 'room', 'enabled', 'monthlyMicroUsd']) ||
    !isValidGuestAssistantId(value.assistantId) ||
    !isValidGuestHumanMxid(value.mxid, options) ||
    !isValidGuestRoomId(value.room) ||
    typeof value.enabled !== 'boolean' ||
    !isValidGuestMonthlyMicroUsd(value.monthlyMicroUsd)
  ) {
    throw new MatrixGuestIntroError('invalid')
  }

  return {
    assistantId: value.assistantId,
    mxid: value.mxid,
    room: value.room,
    enabled: value.enabled,
    monthlyMicroUsd: value.monthlyMicroUsd
  }
}

/** `GET ${resource}/agents/${assistantId}/guests` (Bearer-only, zero cookies, no query string). */
export async function requestMatrixGuestList(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  assistantId: string,
  signal: AbortSignal
): Promise<readonly MatrixGuestContact[]> {
  const input = parseMatrixGuestListRequest({ assistantId })
  const data = await fetchGuestJson({
    url: `${resource}/agents/${encodeURIComponent(input.assistantId)}/guests`,
    method: 'GET',
    token: grant.accessToken,
    maxBytes: MAX_LIST_BYTES,
    signal,
    allowIntroReasons: false
  })

  const decoded = decodeMatrixGuestListResponse(data)

  if (!decoded) {
    throw new MatrixGuestIntroError('unavailable')
  }

  return decoded
}

/**
 * `POST ${resource}/agents/${assistantId}/guests` with exact 4 keys `{ enabled, monthlyMicroUsd, mxid, room }`.
 */
export async function requestMatrixGuestSet(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  value: MatrixGuestSetRequest,
  signal: AbortSignal,
  options?: { ownerMxid?: string; agentMxid?: string }
): Promise<MatrixGuestContact> {
  const input = parseMatrixGuestSetRequest(value, options)
  const data = await fetchGuestJson({
    url: `${resource}/agents/${encodeURIComponent(input.assistantId)}/guests`,
    method: 'POST',
    token: grant.accessToken,
    body: {
      enabled: input.enabled,
      monthlyMicroUsd: input.monthlyMicroUsd,
      mxid: input.mxid,
      room: input.room
    },
    maxBytes: MAX_ITEM_BYTES,
    signal,
    allowIntroReasons: false
  })

  const decoded = decodeMatrixGuestSetResponse(data)

  if (!decoded) {
    throw new MatrixGuestIntroError('unavailable')
  }

  return decoded
}

/**
 * `POST ${resource}/agents/${assistantId}/guests/intro` with exact 3 keys `{ mxid, monthlyMicroUsd, introMessage }`.
 * Server-side idempotency (deterministic txnId + single-winner room bind) makes exact retries safe.
 */
export async function requestMatrixGuestIntro(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  value: MatrixGuestIntroRequest,
  signal: AbortSignal,
  options?: { ownerMxid?: string; agentMxid?: string }
): Promise<{ contact: MatrixGuestContact; room: string; introEventId: string }> {
  const input = parseMatrixGuestIntroRequest(value, options)
  const data = await fetchGuestJson({
    url: `${resource}/agents/${encodeURIComponent(input.assistantId)}/guests/intro`,
    method: 'POST',
    token: grant.accessToken,
    body: {
      mxid: input.mxid,
      monthlyMicroUsd: input.monthlyMicroUsd,
      introMessage: input.introMessage
    },
    maxBytes: MAX_ITEM_BYTES,
    signal,
    allowIntroReasons: true
  })

  const decoded = decodeMatrixGuestIntroResponse(data)

  if (!decoded) {
    throw new MatrixGuestIntroError('unavailable')
  }

  return decoded
}
