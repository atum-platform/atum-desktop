import type { MatrixIdentity } from '../../shared/matrix'

import type { MatrixContactsAction, MatrixContactsResult } from './contacts'
import { matchesMatrixIdentity, parseMatrixContactsIpc, requireMatrixCaller } from './ipc-policy'

export interface MatrixContactsIpcContext {
  event: Parameters<typeof requireMatrixCaller>[0]
  ui: Parameters<typeof requireMatrixCaller>[1]
  uiUrl: string
  closing: boolean
  available(): boolean
  currentIdentity(): MatrixIdentity | null | undefined
  request(action: MatrixContactsAction, expectedIdentity?: MatrixIdentity): Promise<MatrixContactsResult>
}

function isSignedOutError(error: unknown): boolean {
  return error instanceof Error && error.message === 'matrix_domain_signed_out'
}

export async function handleMatrixContactsRequest(
  rawRequest: unknown,
  context: MatrixContactsIpcContext
): Promise<MatrixContactsResult> {
  requireMatrixCaller(context.event, context.ui, context.uiUrl)

  if (context.closing) {
    return { outcome: 'unavailable' }
  }

  let parsed: { action: MatrixContactsAction; identity?: MatrixIdentity }

  try {
    parsed = parseMatrixContactsIpc(rawRequest)
  } catch {
    return { outcome: 'invalid' }
  }

  if (!context.available() || !matchesMatrixIdentity(parsed.identity, context.currentIdentity())) {
    return { outcome: 'unauthenticated' }
  }

  try {
    return await context.request(parsed.action, parsed.identity)
  } catch (error) {
    return { outcome: isSignedOutError(error) ? 'unauthenticated' : 'unavailable' }
  }
}
