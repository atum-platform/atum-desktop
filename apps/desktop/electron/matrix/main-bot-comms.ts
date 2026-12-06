import type { MatrixIdentity } from '../../shared/matrix'
import type {
  MatrixAgentAttributionResult,
  MatrixVerifiedAgentAttribution
} from '../../shared/matrix-agent-attribution'
import type {
  MatrixGuestContact,
  MatrixGuestIntroRequest,
  MatrixGuestIntroResult,
  MatrixGuestListErrorCode,
  MatrixGuestListResult,
  MatrixGuestSetRequest,
  MatrixGuestSetResult
} from '../../shared/matrix-guest-intro'
import type {
  MatrixPeerBotRequest,
  MatrixPeerBotResponse,
  MatrixPeerBotValue
} from '../../shared/matrix-peer-bots'

import { MatrixAgentAttributionError } from './agent-attribution'
import { MatrixGuestIntroError } from './guest-intro'
import {
  matchesMatrixIdentity,
  parseMatrixAgentAttributionIpc,
  parseMatrixGuestIntroIpc,
  parseMatrixGuestListIpc,
  parseMatrixGuestSetIpc,
  parseMatrixPeerBotIpc,
  requireMatrixCaller
} from './ipc-policy'
import { MatrixPeerBotError } from './peer-bots'

export interface BotCommsIpcContext {
  event: Parameters<typeof requireMatrixCaller>[0]
  ui: Parameters<typeof requireMatrixCaller>[1]
  uiUrl: string
  closing: boolean
  available(): boolean
  currentIdentity(): MatrixIdentity | null | undefined
}

function isSignedOutError(error: unknown): boolean {
  return error instanceof Error && error.message === 'matrix_domain_signed_out'
}

export async function handleMatrixAgentAttributionRequest(
  rawRequest: unknown,
  context: BotCommsIpcContext & {
    lookup(
      mxids: readonly string[],
      expectedIdentity?: MatrixIdentity
    ): Promise<Readonly<Record<string, MatrixVerifiedAgentAttribution>>>
  }
): Promise<MatrixAgentAttributionResult> {
  requireMatrixCaller(context.event, context.ui, context.uiUrl)

  if (context.closing) {
    return { ok: false, code: 'unavailable' }
  }

  let parsed: { mxids: string[]; identity?: MatrixIdentity }

  try {
    parsed = parseMatrixAgentAttributionIpc(rawRequest)
  } catch {
    return { ok: false, code: 'invalid' }
  }

  if (!context.available() || !matchesMatrixIdentity(parsed.identity, context.currentIdentity())) {
    return { ok: false, code: 'authentication' }
  }

  try {
    const agents = await context.lookup(parsed.mxids, parsed.identity)

    return { ok: true, agents }
  } catch (error) {
    if (error instanceof MatrixAgentAttributionError) {
      if (error.code === 'cancelled') {
        return { ok: false, code: 'unavailable' }
      }

      return {
        ok: false,
        code: error.code,
        ...(error.retryAfterSeconds !== undefined ? { retryAfterSeconds: error.retryAfterSeconds } : {})
      }
    }

    return { ok: false, code: isSignedOutError(error) ? 'authentication' : 'unavailable' }
  }
}

function toGuestListErrorCode(code: MatrixGuestIntroError['code']): MatrixGuestListErrorCode {
  if (code === 'cancelled' || code === 'invite_denied' || code === 'room_audience_invalid') {
    return 'unavailable'
  }

  return code
}

export async function handleMatrixGuestListRequest(
  rawRequest: unknown,
  context: BotCommsIpcContext & {
    list(assistantId: string, expectedIdentity?: MatrixIdentity): Promise<readonly MatrixGuestContact[]>
  }
): Promise<MatrixGuestListResult> {
  requireMatrixCaller(context.event, context.ui, context.uiUrl)

  if (context.closing) {
    return { ok: false, code: 'unavailable' }
  }

  let parsed: { assistantId: string; identity?: MatrixIdentity }

  try {
    parsed = parseMatrixGuestListIpc(rawRequest)
  } catch {
    return { ok: false, code: 'invalid' }
  }

  if (!context.available() || !matchesMatrixIdentity(parsed.identity, context.currentIdentity())) {
    return { ok: false, code: 'authentication' }
  }

  try {
    const contacts = await context.list(parsed.assistantId, parsed.identity)

    return { ok: true, contacts }
  } catch (error) {
    if (error instanceof MatrixGuestIntroError) {
      return {
        ok: false,
        code: toGuestListErrorCode(error.code),
        ...(error.retryAfterSeconds !== undefined ? { retryAfterSeconds: error.retryAfterSeconds } : {})
      }
    }

    return { ok: false, code: isSignedOutError(error) ? 'authentication' : 'unavailable' }
  }
}

export async function handleMatrixGuestIntroRequest(
  rawRequest: unknown,
  context: BotCommsIpcContext & {
    send(
      input: MatrixGuestIntroRequest,
      expectedIdentity?: MatrixIdentity
    ): Promise<{ contact: MatrixGuestContact; room: string; introEventId: string }>
  }
): Promise<MatrixGuestIntroResult> {
  requireMatrixCaller(context.event, context.ui, context.uiUrl)

  if (context.closing) {
    return { ok: false, code: 'unavailable' }
  }

  let parsed: { input: MatrixGuestIntroRequest; identity?: MatrixIdentity }

  try {
    parsed = parseMatrixGuestIntroIpc(rawRequest)
  } catch {
    return { ok: false, code: 'invalid' }
  }

  if (!context.available() || !matchesMatrixIdentity(parsed.identity, context.currentIdentity())) {
    return { ok: false, code: 'authentication' }
  }

  try {
    const result = await context.send(parsed.input, parsed.identity)

    return { ok: true, ...result }
  } catch (error) {
    if (error instanceof MatrixGuestIntroError) {
      if (error.code === 'cancelled') {
        return { ok: false, code: 'unavailable' }
      }

      return {
        ok: false,
        code: error.code,
        ...(error.retryAfterSeconds !== undefined ? { retryAfterSeconds: error.retryAfterSeconds } : {})
      }
    }

    return { ok: false, code: isSignedOutError(error) ? 'authentication' : 'unavailable' }
  }
}

export async function handleMatrixGuestSetRequest(
  rawRequest: unknown,
  context: BotCommsIpcContext & {
    set(input: MatrixGuestSetRequest, expectedIdentity?: MatrixIdentity): Promise<MatrixGuestContact>
  }
): Promise<MatrixGuestSetResult> {
  requireMatrixCaller(context.event, context.ui, context.uiUrl)

  if (context.closing) {
    return { ok: false, code: 'unavailable' }
  }

  let parsed: { input: MatrixGuestSetRequest; identity?: MatrixIdentity }

  try {
    parsed = parseMatrixGuestSetIpc(rawRequest)
  } catch {
    return { ok: false, code: 'invalid' }
  }

  if (!context.available() || !matchesMatrixIdentity(parsed.identity, context.currentIdentity())) {
    return { ok: false, code: 'authentication' }
  }

  try {
    const contact = await context.set(parsed.input, parsed.identity)

    return { ok: true, contact }
  } catch (error) {
    if (error instanceof MatrixGuestIntroError) {
      return {
        ok: false,
        code: toGuestListErrorCode(error.code),
        ...(error.retryAfterSeconds !== undefined ? { retryAfterSeconds: error.retryAfterSeconds } : {})
      }
    }

    return { ok: false, code: isSignedOutError(error) ? 'authentication' : 'unavailable' }
  }
}

export async function handleMatrixPeerBotRequest(
  rawRequest: unknown,
  context: BotCommsIpcContext & {
    request(input: MatrixPeerBotRequest, expectedIdentity?: MatrixIdentity): Promise<MatrixPeerBotValue>
  }
): Promise<MatrixPeerBotResponse> {
  requireMatrixCaller(context.event, context.ui, context.uiUrl)

  if (context.closing) {
    return { ok: false, code: 'unavailable' }
  }

  let parsed: { input: MatrixPeerBotRequest; identity?: MatrixIdentity }

  try {
    parsed = parseMatrixPeerBotIpc(rawRequest)
  } catch {
    return { ok: false, code: 'invalid' }
  }

  if (!context.available() || !matchesMatrixIdentity(parsed.identity, context.currentIdentity())) {
    return { ok: false, code: 'authentication' }
  }

  try {
    const value = await context.request(parsed.input, parsed.identity)

    return { ok: true, value }
  } catch (error) {
    if (error instanceof MatrixPeerBotError) {
      if (error.code === 'cancelled') {
        return { ok: false, code: 'unavailable' }
      }

      return {
        ok: false,
        code: error.code,
        ...(error.retryAfterSeconds !== undefined ? { retryAfterSeconds: error.retryAfterSeconds } : {})
      }
    }

    return { ok: false, code: isSignedOutError(error) ? 'authentication' : 'unavailable' }
  }
}
