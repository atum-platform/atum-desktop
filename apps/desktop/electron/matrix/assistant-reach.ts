import {
  type AssistantReachBlockInput,
  type AssistantReachBlockReceipt,
  type AssistantReachBlocksResponse,
  type AssistantReachErrorCode,
  type AssistantReachPolicy,
  type AssistantReachUnblockInput,
  type AssistantReachUnblockResponse,
  type AssistantReachUpdateInput,
  type ContactAssistantStart,
  type ContactAssistantStartInput,
  decodeAssistantReachBlockReceipt,
  decodeAssistantReachBlocksResponse,
  decodeAssistantReachPolicy,
  decodeAssistantReachUnblockResponse,
  decodeContactAssistantStart,
  isValidAssistantReachAssistantId,
  parseAssistantReachBlockInput,
  parseAssistantReachUnblockInput,
  parseAssistantReachUpdateInput,
  parseContactAssistantStartInput
} from '../../shared/matrix-assistant-reach'

import type { NativeGrant } from './authorization'
import { readDomainJson } from './domain'

/**
 * D2 native client for Platform #1220's assistant reach routes (see `shared/matrix-assistant-reach.ts`).
 * Bearer only, zero cookies, no redirects, no query string; every body is built here from validated
 * fields, never forwarded from the renderer.
 */
export type AssistantReachInternalErrorCode = AssistantReachErrorCode | 'cancelled'

export class AssistantReachError extends Error {
  constructor(
    readonly code: AssistantReachInternalErrorCode,
    readonly retryAfterSeconds?: number,
    readonly allocatedMicroUsd?: number
  ) {
    super(`matrix_assistant_reach_${code}`)
  }
}

const MAX_POLICY_BYTES = 32_768
const MAX_BLOCKS_BYTES = 262_144
const MAX_RECEIPT_BYTES = 4_096
const MAX_ERROR_BYTES = 2_048
const RETRY_AFTER_MAX_SECONDS = 86_400

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function retryAfter(headers: Headers): number | undefined {
  const raw = headers.get('Retry-After')?.trim()

  if (!raw || !/^\d+$/.test(raw)) {
    return undefined
  }

  const seconds = Number(raw)

  return Number.isSafeInteger(seconds) && seconds >= 1 && seconds <= RETRY_AFTER_MAX_SECONDS ? seconds : undefined
}

async function errorEnvelope(response: Response): Promise<{ error?: string; details: Record<string, unknown> }> {
  if (!response.headers.get('content-type')?.startsWith('application/json')) {
    await response.body?.cancel()

    return { details: {} }
  }

  try {
    const body = await readDomainJson(response, MAX_ERROR_BYTES)

    if (!isPlainObject(body)) {
      return { details: {} }
    }

    return {
      error: typeof body.error === 'string' ? body.error : undefined,
      details: isPlainObject(body.details) ? body.details : {}
    }
  } catch {
    return { details: {} }
  }
}

const REFUSALS_409: ReadonlySet<string> = new Set([
  'funding_required',
  'payment_selection_required',
  'assistant_not_ready',
  'budget_below_allocated'
])

/** Shell's `{error: 'matrix_<status>', details: {reason, ...}}` envelope, as one closed code. */
export async function assistantReachHttpError(response: Response): Promise<AssistantReachError> {
  const status = response.status

  if (status === 409) {
    const { details } = await errorEnvelope(response)
    const reason = typeof details.reason === 'string' && REFUSALS_409.has(details.reason) ? details.reason : 'conflict'
    const allocated = details.allocatedMicroUsd

    return new AssistantReachError(
      reason as AssistantReachErrorCode,
      undefined,
      reason === 'budget_below_allocated' && typeof allocated === 'number' && Number.isSafeInteger(allocated) && allocated >= 0
        ? allocated
        : undefined
    )
  }

  if (status === 503) {
    const { error, details } = await errorEnvelope(response)

    return new AssistantReachError(error === 'matrix_503' && !Object.keys(details).length ? 'disabled' : 'unavailable')
  }

  const after = status === 429 ? retryAfter(response.headers) : undefined
  await response.body?.cancel()

  switch (status) {
    case 400:
      return new AssistantReachError('invalid')

    case 401:
      return new AssistantReachError('authentication')

    case 403:
      return new AssistantReachError('denied')

    // An older Shell has no route; a newer one with the flag off still answers 503.
    case 404:

    case 405:

    case 501:
      return new AssistantReachError('unsupported')

    case 429:
      return new AssistantReachError('rate_limited', after)

    default:
      return new AssistantReachError('unavailable')
  }
}

async function send(
  url: string,
  init: { method: 'GET' | 'PUT' | 'POST'; body?: string },
  grant: Pick<NativeGrant, 'accessToken'>,
  signal: AbortSignal,
  maxBytes: number
): Promise<unknown> {
  signal.throwIfAborted()
  let response: Response

  try {
    response = await fetch(url, {
      method: init.method,
      headers: {
        Authorization: `Bearer ${grant.accessToken}`,
        Accept: 'application/json',
        ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {})
      },
      ...(init.body !== undefined ? { body: init.body } : {}),
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal
    })
  } catch {
    throw new AssistantReachError(signal.aborted ? 'cancelled' : 'unavailable')
  }

  if (response.status !== 200) {
    throw await assistantReachHttpError(response)
  }

  if (!response.headers.get('content-type')?.startsWith('application/json')) {
    await response.body?.cancel()
    throw new AssistantReachError('unavailable')
  }

  let data: unknown

  try {
    data = await readDomainJson(response, maxBytes)
  } catch {
    throw new AssistantReachError(signal.aborted ? 'cancelled' : 'unavailable')
  }

  if (signal.aborted) {
    throw new AssistantReachError('cancelled')
  }

  return data
}

function policyUrl(resource: string, assistantId: string): string {
  return `${resource}/agents/${encodeURIComponent(assistantId)}/access-policy`
}

/** `GET ${resource}/agents/${assistantId}/access-policy`. */
export async function requestAssistantReachRead(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  assistantId: string,
  signal: AbortSignal
): Promise<AssistantReachPolicy> {
  if (!isValidAssistantReachAssistantId(assistantId)) {
    throw new AssistantReachError('invalid')
  }

  const policy = decodeAssistantReachPolicy(
    await send(policyUrl(resource, assistantId), { method: 'GET' }, grant, signal, MAX_POLICY_BYTES)
  )

  if (!policy) {
    throw new AssistantReachError('unavailable')
  }

  return policy
}

/**
 * `PUT ${resource}/agents/${assistantId}/access-policy`. Only the reach keys and the two keys Shell requires
 * are sent; the stranger and directory fields are D3's and stay as stored.
 */
export async function requestAssistantReachUpdate(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  value: AssistantReachUpdateInput,
  signal: AbortSignal
): Promise<AssistantReachPolicy> {
  const input = parseAssistantReachUpdateInput(value)

  if (!input) {
    throw new AssistantReachError('invalid')
  }

  const body = JSON.stringify({
    expectedRevision: input.expectedRevision,
    audienceMode: input.audienceMode,
    contactsReach: input.contactsReach,
    ...(input.contactMonthlyMicroUsd !== undefined ? { contactMonthlyMicroUsd: input.contactMonthlyMicroUsd } : {}),
    ...(input.contactsMonthlyBudgetMicroUsd !== undefined
      ? { contactsMonthlyBudgetMicroUsd: input.contactsMonthlyBudgetMicroUsd }
      : {})
  })

  const policy = decodeAssistantReachPolicy(
    await send(policyUrl(resource, input.assistantId), { method: 'PUT', body }, grant, signal, MAX_POLICY_BYTES)
  )

  // A write that answers without the reach fields did not apply them (Shell's reach switch is off).
  if (!policy || !policy.supported) {
    throw new AssistantReachError(policy ? 'disabled' : 'unavailable')
  }

  return policy
}

/** `POST ${resource}/agents/${assistantId}/contacts/block` with `{visitorMxid, blockAllAssistants, leaveRoom: true}`. */
export async function requestAssistantContactBlock(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  value: AssistantReachBlockInput,
  signal: AbortSignal,
  options?: { ownerMxid?: string }
): Promise<AssistantReachBlockReceipt> {
  const input = parseAssistantReachBlockInput(value, options?.ownerMxid)

  if (!input) {
    throw new AssistantReachError('invalid')
  }

  const body = JSON.stringify({
    visitorMxid: input.visitorMxid,
    blockAllAssistants: input.blockAllAssistants,
    leaveRoom: true
  })

  const receipt = decodeAssistantReachBlockReceipt(
    await send(
      `${resource}/agents/${encodeURIComponent(input.assistantId)}/contacts/block`,
      { method: 'POST', body },
      grant,
      signal,
      MAX_RECEIPT_BYTES
    ),
    input
  )

  // Only a matching positive receipt is a block (Shell's own rule); anything else is not reported as done.
  if (!receipt) {
    throw new AssistantReachError('unavailable')
  }

  return receipt
}

/** `GET ${resource}/agents/${assistantId}/contacts/blocks` (Platform #1229). */
export async function requestAssistantContactBlocks(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  assistantId: string,
  signal: AbortSignal
): Promise<AssistantReachBlocksResponse> {
  if (!isValidAssistantReachAssistantId(assistantId)) {
    throw new AssistantReachError('invalid')
  }

  const decoded = decodeAssistantReachBlocksResponse(
    await send(
      `${resource}/agents/${encodeURIComponent(assistantId)}/contacts/blocks`,
      { method: 'GET' },
      grant,
      signal,
      MAX_BLOCKS_BYTES
    )
  )

  if (!decoded) {
    throw new AssistantReachError('unavailable')
  }

  return decoded
}

/**
 * `POST ${resource}/agents/${assistantId}/contacts/unblock` (Platform #1229) with strict allowed keys ONLY:
 * `{visitorMxid, unblockAllAssistants?}`. Returns the authoritative post-unblock status from Shell.
 */
export async function requestAssistantContactUnblock(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  value: AssistantReachUnblockInput,
  signal: AbortSignal,
  options?: { ownerMxid?: string }
): Promise<AssistantReachUnblockResponse> {
  const input = parseAssistantReachUnblockInput(value, options?.ownerMxid)

  if (!input) {
    throw new AssistantReachError('invalid')
  }

  const body = JSON.stringify({
    visitorMxid: input.visitorMxid,
    ...(input.unblockAllAssistants !== undefined ? { unblockAllAssistants: input.unblockAllAssistants } : {})
  })

  const receipt = decodeAssistantReachUnblockResponse(
    await send(
      `${resource}/agents/${encodeURIComponent(input.assistantId)}/contacts/unblock`,
      { method: 'POST', body },
      grant,
      signal,
      MAX_RECEIPT_BYTES
    ),
    input.visitorMxid,
    input.unblockAllAssistants
  )

  if (!receipt) {
    throw new AssistantReachError('unavailable')
  }

  return receipt
}

/**
 * `POST ${resource}/public-agents/start` with exactly `{ownerMxid}` (REQ-CONTACTS-MESSAGE-ASSISTANT-01): open or
 * reuse a chat with a saved contact's assistant. Refused before any request for oneself, an assistant or an app.
 * Shell's `403`/`404` stay `denied`/`unsupported` here; the renderer shows both with one neutral line.
 */
export async function requestContactAssistantStart(
  resource: string,
  grant: Pick<NativeGrant, 'accessToken'>,
  value: ContactAssistantStartInput,
  signal: AbortSignal,
  options?: { ownerMxid?: string }
): Promise<ContactAssistantStart> {
  const input = parseContactAssistantStartInput(value, options?.ownerMxid)

  if (!input) {
    throw new AssistantReachError('invalid')
  }

  const start = decodeContactAssistantStart(
    await send(
      `${resource}/public-agents/start`,
      { method: 'POST', body: JSON.stringify({ ownerMxid: input.ownerMxid }) },
      grant,
      signal,
      MAX_RECEIPT_BYTES
    ),
    input.ownerMxid
  )

  if (!start) {
    throw new AssistantReachError('unavailable')
  }

  return start
}
