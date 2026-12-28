import { DEFAULT_DESKTOP_LOCALE, isDesktopLocale } from '../../shared/desktop-locale'
import type { MatrixReadiness } from '../../shared/matrix'
import { matrixDeviceIsolationCopy } from '../../shared/matrix-device-isolation-copy'

import type { MatrixChatCopy } from './chat-copy'
import {
  failureCode,
  MATRIX_ASSISTANT_NOT_READY,
  matrixChatBasicFailureCopy,
  type MatrixChatFailure,
  matrixChatFailure
} from './chat-error-codes'
import { conversationCopy } from './conversation-copy'
import { founderCopy } from './founder/founder-copy'
import { messageLinkCopy } from './team-space/message-link-copy'
import { teamSpacePersonalChatCopy } from './team-space/personal-chat-copy'

export {
  aboutAppBot,
  isMatrixFounderRefusal,
  MATRIX_ASSISTANT_NOT_READY,
  MATRIX_CHANNEL_ARCHIVED,
  MATRIX_TOO_MANY_MENTIONS,
  MatrixAppBotFailure,
  matrixChatBasicFailureCopy,
  type MatrixChatFailure,
  matrixChatFailure,
  matrixFailureRetry,
  matrixFailureSubject,
  MatrixSendFailure
} from './chat-error-codes'

/** The SDK still owns the failed message and its original transaction. */
export function matrixSendHasPendingEvent(cause: unknown): boolean {
  return failureCode(cause) === 'matrix_send_failed_pending'
}

/** The host stopped waiting for the SDK, which may still hold and deliver the message. */
export function matrixSendTimedOut(cause: unknown): boolean {
  return failureCode(cause) === 'matrix_operation_timeout'
}

/** Main's refusals that mean the assistant really is in the middle of something else. */
const BUSY_CODES = new Set([
  'matrix_agent_busy',
  'matrix_agent_task_busy',
  'matrix_conversation_busy',
  'matrix_hermes_busy'
])

/** Refusals that only say "not now" (main's catch-all `matrix_not_ready`, the renderer's own
 * not-ready refusal, an assistant main could not reach): the chat itself says why. */
const NOT_NOW_CODES = new Set([
  'matrix_not_ready',
  MATRIX_ASSISTANT_NOT_READY,
  'matrix_agent_unavailable',
  'matrix_runtime_unavailable'
])

/** Failures where pressing Send again can work without the person changing anything first. */
const RETRYABLE_SEND = new Set<MatrixChatFailure>([
  'offline',
  'busy',
  'not_ready',
  'agent_unavailable',
  'assistant_cant_start',
  'assistant_unreachable',
  'generic'
])

/** The chat a send failed in, as far as its words go. */
export interface MatrixSendFailureContext {
  online?: boolean
  /** This is an assistant's chat: its readiness (the room's own agent) and where it answers. */
  assistant?: { readiness?: MatrixReadiness; cloud: boolean }
}

/** Preserve user-visible identity, state and recovery behavior across connection changes. */
export function matrixSendFailure(cause: unknown, { online = true, assistant }: MatrixSendFailureContext = {}): MatrixChatFailure {
  const failure = matrixChatFailure(cause, online)

  if (failure === 'offline') {
    return failure
  }

  const code = failureCode(cause)

  if (code && BUSY_CODES.has(code)) {
    return 'busy'
  }

  if (!code || !NOT_NOW_CODES.has(code)) {
    return failure
  }

  if (assistant && assistantCannotRun(assistant.readiness)) {
    return assistant.cloud ? 'assistant_unreachable' : 'assistant_cant_start'
  }

  return code === 'matrix_agent_unavailable' ? 'agent_unavailable' : 'not_ready'
}

const CANNOT_RUN_CODES = new Set(['setup_failed', 'hermes_unavailable', 'runtime_invalid', 'runtime_unavailable'])

function assistantCannotRun(readiness: MatrixReadiness | undefined): boolean {
  return Boolean(readiness && readiness.phase !== 'ready' && readiness.code && CANNOT_RUN_CODES.has(readiness.code))
}

/** Pressing Try again can help this failed send. */
export function matrixSendFailureRetryable(failure: MatrixChatFailure): boolean {
  return RETRYABLE_SEND.has(failure)
}

/** The sentence for a failure, in the window's language (`copy` is that language's chat copy).
 * `subject` names the official bot an `app_bot_*` failure is about (`aboutAppBot`). */
export function matrixChatFailureCopy(
  failure: MatrixChatFailure,
  copy: MatrixChatCopy,
  locale: string,
  subject?: string
): string {
  const basic = matrixChatBasicFailureCopy(failure, copy, locale, subject)

  if (basic !== null) {
    return basic
  }

  if (failure === 'identity_review') {
    return matrixDeviceIsolationCopy[isDesktopLocale(locale) ? locale : DEFAULT_DESKTOP_LOCALE].sendBlocked
  }

  if (failure === 'founder_unready' || failure === 'founder_recipient_unready') {
    const founder = founderCopy(locale)

    return failure === 'founder_unready' ? founder.unready : founder.recipientUnready
  }

  if (failure === 'channel_archived') {
    return teamSpacePersonalChatCopy(locale).archivedBanner
  }

  if (failure === 'message_link_membership' || failure === 'message_link_unavailable') {
    const link = messageLinkCopy(locale)

    return failure === 'message_link_membership' ? link.notMember : link.unavailable
  }

  return conversationCopy(locale).declineAndBlockPartial
}
