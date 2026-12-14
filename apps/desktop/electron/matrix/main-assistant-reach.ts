import type { MatrixIdentity } from '../../shared/matrix'
import type {
  AssistantReachBlockInput,
  AssistantReachBlockReceipt,
  AssistantReachBlockResult,
  AssistantReachBlocksResponse,
  AssistantReachBlocksResult,
  AssistantReachFailure,
  AssistantReachPolicy,
  AssistantReachReadResult,
  AssistantReachUnblockInput,
  AssistantReachUnblockResponse,
  AssistantReachUnblockResult,
  AssistantReachUpdateInput,
  AssistantReachUpdateResult,
  ContactAssistantStart,
  ContactAssistantStartInput,
  ContactAssistantStartResult
} from '../../shared/matrix-assistant-reach'

import { AssistantReachError } from './assistant-reach'
import {
  matchesMatrixIdentity,
  type MatrixAssistantReachIpcRequest,
  parseMatrixAssistantReachIpc,
  requireMatrixCaller
} from './ipc-policy'

export interface AssistantReachIpcContext {
  event: Parameters<typeof requireMatrixCaller>[0]
  ui: Parameters<typeof requireMatrixCaller>[1]
  uiUrl: string
  closing: boolean
  available(): boolean
  currentIdentity(): MatrixIdentity | null | undefined
  read(assistantId: string, expectedIdentity?: MatrixIdentity): Promise<AssistantReachPolicy>
  update(input: AssistantReachUpdateInput, expectedIdentity?: MatrixIdentity): Promise<AssistantReachPolicy>
  block(input: AssistantReachBlockInput, expectedIdentity?: MatrixIdentity): Promise<AssistantReachBlockReceipt>
  listBlocks(assistantId: string, expectedIdentity?: MatrixIdentity): Promise<AssistantReachBlocksResponse>
  unblock(input: AssistantReachUnblockInput, expectedIdentity?: MatrixIdentity): Promise<AssistantReachUnblockResponse>
  startContactAssistant(input: ContactAssistantStartInput, expectedIdentity?: MatrixIdentity): Promise<ContactAssistantStart>
}

function failure(error: unknown): AssistantReachFailure {
  if (error instanceof AssistantReachError) {
    return {
      ok: false,
      code: error.code === 'cancelled' ? 'unavailable' : error.code,
      ...(error.retryAfterSeconds !== undefined ? { retryAfterSeconds: error.retryAfterSeconds } : {}),
      ...(error.allocatedMicroUsd !== undefined ? { allocatedMicroUsd: error.allocatedMicroUsd } : {})
    }
  }

  const signedOut = error instanceof Error && error.message === 'matrix_domain_signed_out'

  return { ok: false, code: signedOut ? 'authentication' : 'unavailable' }
}

/**
 * `kind: 'assistant-reach'`: the trusted UI only, a closed envelope, the account it was asked for, and one
 * closed answer. Nothing is sent while the window closes or for another account.
 */
export async function handleAssistantReachRequest(
  rawRequest: unknown,
  context: AssistantReachIpcContext
): Promise<
  | AssistantReachReadResult
  | AssistantReachUpdateResult
  | AssistantReachBlockResult
  | AssistantReachBlocksResult
  | AssistantReachUnblockResult
  | ContactAssistantStartResult
> {
  requireMatrixCaller(context.event, context.ui, context.uiUrl)

  if (context.closing) {
    return { ok: false, code: 'unavailable' }
  }

  let parsed: MatrixAssistantReachIpcRequest

  try {
    parsed = parseMatrixAssistantReachIpc(rawRequest)
  } catch {
    return { ok: false, code: 'invalid' }
  }

  if (!context.available() || !matchesMatrixIdentity(parsed.identity, context.currentIdentity())) {
    return { ok: false, code: 'authentication' }
  }

  try {
    if (parsed.op === 'read') {
      return { ok: true, policy: await context.read(parsed.assistantId, parsed.identity) }
    }

    if (parsed.op === 'update') {
      return { ok: true, policy: await context.update(parsed.input, parsed.identity) }
    }

    if (parsed.op === 'block') {
      return { ok: true, receipt: await context.block(parsed.input, parsed.identity) }
    }

    if (parsed.op === 'list-blocks') {
      const response = await context.listBlocks(parsed.assistantId, parsed.identity)

      return { ok: true, blocks: response.blocks }
    }

    if (parsed.op === 'start-contact-assistant') {
      return { ok: true, start: await context.startContactAssistant(parsed.input, parsed.identity) }
    }

    return { ok: true, receipt: await context.unblock(parsed.input, parsed.identity) }
  } catch (error) {
    return failure(error)
  }
}
