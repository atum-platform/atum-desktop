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
import { readDomainJson } from './domain'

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
const RETRY_AFTER_MAX_SECONDS = 86_400

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasExactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const keys = Object.keys(value)

  return keys.length === expected.length && expected.every(key => Object.hasOwn(value, key))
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

async function throwGuestHttpError(response: Response, allowIntroReasons: boolean): Promise<never> {
  const retryAfter = response.status === 429 ? parseRetryAfter(response.headers) : undefined

  if (response.status === 403) {
    const { reason } = await readErrorEnvelope(response)

    if (allowIntroReasons && reason === 'invite_denied') {
      throw new MatrixGuestIntroError('invite_denied')
    }

    if (allowIntroReasons && reason === 'room_audience_invalid') {
      throw new MatrixGuestIntroError('room_audience_invalid')
    }

    throw new MatrixGuestIntroError('denied')
  }

  if (response.status === 503) {
    const { error } = await readErrorEnvelope(response)

    if (error === 'matrix_503') {
      throw new MatrixGuestIntroError('disabled')
    }

    throw new MatrixGuestIntroError('unavailable')
  }

  await response.body?.cancel()

  if (response.status === 400) {
    throw new MatrixGuestIntroError('invalid')
  }

  if (response.status === 401) {
    throw new MatrixGuestIntroError('authentication')
  }

  if (response.status === 429) {
    // Synapse-originated 429s on guests/intro may omit Retry-After; keep it optional.
    throw new MatrixGuestIntroError('rate_limited', retryAfter)
  }

  throw new MatrixGuestIntroError('unavailable')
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
  signal.throwIfAborted()

  let response: Response

  try {
    response = await fetch(`${resource}/agents/${encodeURIComponent(input.assistantId)}/guests`, {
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
    if (signal.aborted) {
      throw new MatrixGuestIntroError('cancelled')
    }

    throw new MatrixGuestIntroError('unavailable')
  }

  if (response.status !== 200) {
    await throwGuestHttpError(response, false)
  }

  if (!response.headers.get('content-type')?.startsWith('application/json')) {
    await response.body?.cancel()
    throw new MatrixGuestIntroError('unavailable')
  }

  let data: unknown

  try {
    data = await readDomainJson(response, MAX_LIST_BYTES)
  } catch {
    if (signal.aborted) {
      throw new MatrixGuestIntroError('cancelled')
    }

    throw new MatrixGuestIntroError('unavailable')
  }

  if (signal.aborted) {
    throw new MatrixGuestIntroError('cancelled')
  }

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
  signal.throwIfAborted()

  let response: Response

  try {
    response = await fetch(`${resource}/agents/${encodeURIComponent(input.assistantId)}/guests`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${grant.accessToken}`,
        Accept: 'application/json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        enabled: input.enabled,
        monthlyMicroUsd: input.monthlyMicroUsd,
        mxid: input.mxid,
        room: input.room
      }),
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal
    })
  } catch {
    if (signal.aborted) {
      throw new MatrixGuestIntroError('cancelled')
    }

    throw new MatrixGuestIntroError('unavailable')
  }

  if (response.status !== 200) {
    await throwGuestHttpError(response, false)
  }

  if (!response.headers.get('content-type')?.startsWith('application/json')) {
    await response.body?.cancel()
    throw new MatrixGuestIntroError('unavailable')
  }

  let data: unknown

  try {
    data = await readDomainJson(response, MAX_ITEM_BYTES)
  } catch {
    if (signal.aborted) {
      throw new MatrixGuestIntroError('cancelled')
    }

    throw new MatrixGuestIntroError('unavailable')
  }

  if (signal.aborted) {
    throw new MatrixGuestIntroError('cancelled')
  }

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
  signal.throwIfAborted()

  let response: Response

  try {
    response = await fetch(`${resource}/agents/${encodeURIComponent(input.assistantId)}/guests/intro`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${grant.accessToken}`,
        Accept: 'application/json',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        mxid: input.mxid,
        monthlyMicroUsd: input.monthlyMicroUsd,
        introMessage: input.introMessage
      }),
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal
    })
  } catch {
    if (signal.aborted) {
      throw new MatrixGuestIntroError('cancelled')
    }

    throw new MatrixGuestIntroError('unavailable')
  }

  if (response.status !== 200) {
    await throwGuestHttpError(response, true)
  }

  if (!response.headers.get('content-type')?.startsWith('application/json')) {
    await response.body?.cancel()
    throw new MatrixGuestIntroError('unavailable')
  }

  let data: unknown

  try {
    data = await readDomainJson(response, MAX_ITEM_BYTES)
  } catch {
    if (signal.aborted) {
      throw new MatrixGuestIntroError('cancelled')
    }

    throw new MatrixGuestIntroError('unavailable')
  }

  if (signal.aborted) {
    throw new MatrixGuestIntroError('cancelled')
  }

  const decoded = decodeMatrixGuestIntroResponse(data)

  if (!decoded) {
    throw new MatrixGuestIntroError('unavailable')
  }

  return decoded
}
