import type { MatrixIdentity } from '../../shared/matrix'

import type { MatrixChatMemoryAction, MatrixChatMemoryResult } from './chat-memory'
import { matchesMatrixIdentity, parseMatrixChatMemoryIpc, requireMatrixCaller } from './ipc-policy'

export interface MatrixChatMemoryIpcContext {
  event: Parameters<typeof requireMatrixCaller>[0]
  ui: Parameters<typeof requireMatrixCaller>[1]
  uiUrl: string
  closing: boolean
  available(): boolean
  currentIdentity(): MatrixIdentity | null | undefined
  request(action: MatrixChatMemoryAction, expectedIdentity?: MatrixIdentity): Promise<MatrixChatMemoryResult>
}

function isSignedOutError(error: unknown): boolean {
  return error instanceof Error && error.message === 'matrix_domain_signed_out'
}

export async function handleMatrixChatMemoryRequest(
  rawRequest: unknown,
  context: MatrixChatMemoryIpcContext
): Promise<MatrixChatMemoryResult> {
  requireMatrixCaller(context.event, context.ui, context.uiUrl)

  if (context.closing) {
    return { outcome: 'unknown', reason: 'unavailable' }
  }

  let parsed: { action: MatrixChatMemoryAction; identity?: MatrixIdentity }

  try {
    parsed = parseMatrixChatMemoryIpc(rawRequest)
  } catch {
    return { outcome: 'invalid' }
  }

  if (!context.available() || !matchesMatrixIdentity(parsed.identity, context.currentIdentity())) {
    return { outcome: 'unauthorized' }
  }

  try {
    return await context.request(parsed.action, parsed.identity)
  } catch (error) {
    return isSignedOutError(error)
      ? { outcome: 'unauthorized' }
      : { outcome: 'unknown', reason: 'unavailable' }
  }
}
