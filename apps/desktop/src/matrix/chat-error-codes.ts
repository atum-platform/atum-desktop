import { type AppBotFailure, appBotFailure, appBotFailureCopy } from '../../shared/matrix-app-bot-failure'

import type { MatrixChatCopy } from './chat-copy'

/** What a failed action says, by what the person can do about it. */
export type MatrixChatFailure =
  | 'identity_review'
  | 'busy'
  | 'generic'
  | 'agent_unavailable'
  | 'cloud_only'
  | 'not_ready'
  | 'offline'
  | 'unsent_message_changed'
  | 'send_connection_failed'
  | 'send_server_limit'
  | 'too_long'
  /** `@here` would name more people than one message carries: nothing went out, nobody was dropped. */
  | 'too_many_mentions'
  | 'attachment_limit'
  | 'company_file_preparing'
  | 'company_file_denied'
  | 'company_file_unsupported'
  | 'company_file_changed'
  | 'company_file_unavailable'
  | 'message_link_membership'
  | 'message_link_unavailable'
  /** A post to a channel the platform has archived: nothing went out, whatever Matrix says about this person's power. */
  | 'channel_archived'
  /** A message to the founder that would reach no device of theirs: nothing went out. */
  | 'founder_unready'
  /** The founder's reply to someone whose devices it cannot reach: nothing went out. */
  | 'founder_recipient_unready'
  /** A message to an assistant whose own setup on this Mac is failing (it is not just starting): nothing went out. */
  | 'assistant_cant_start'
  /** A message to an assistant that answers in the cloud and cannot be reached: nothing went out. */
  | 'assistant_unreachable'
  /** Decline & block ignored the inviter (hiding their invites) before leaving the room failed. */
  | 'invitation_blocked_not_declined'
  /** An official bot (Moon, Andy) whose chat did not open or whose message did not go, for a
   * reason the person can act on (shared/matrix-app-bot-failure.ts). */
  | `app_bot_${AppBotFailure}`

/** The renderer's own refusal: a send reached the message box while the assistant is not
 * ready (starting, stopped or paused). Nothing went out; words from the box went back in it. */
export const MATRIX_ASSISTANT_NOT_READY = 'matrix_assistant_not_ready'

/** The renderer's own refusal: `@here` (with any named people) would name more than one message carries. */
export const MATRIX_TOO_MANY_MENTIONS = 'matrix_too_many_mentions'

/** The renderer's own refusal: a post reached the box of a channel the platform has archived. Nothing went out. */
export const MATRIX_CHANNEL_ARCHIVED = 'matrix_channel_archived'

export function failureCode(cause: unknown): string | undefined {
  const text = cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : ''

  return /\bmatrix_[a-z_]+/.exec(text)?.[0]
}

/**
 * Main refuses with a closed code inside the error message (`Error invoking remote method
 * 'matrix:ui': Error: matrix_not_ready`). Only a few codes tell the person something they
 * can act on; everything else is "that didn't work", never a code or the server's words.
 */
export function matrixChatFailure(cause: unknown, online = true): MatrixChatFailure {
  if (!online) {
    return 'offline'
  }

  // A send already read against its chat (`matrixSendFailure`) says what it was read as.
  if (cause instanceof MatrixSendFailure) {
    return cause.failure
  }

  const text = cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : ''
  const code = failureCode(cause)

  if (code === 'matrix_offline' || /\b(?:Failed to fetch|NetworkError|ERR_INTERNET_DISCONNECTED)\b/.test(text)) {
    return 'offline'
  }

  if (code === 'matrix_identity_review_required') {
    return 'identity_review'
  }

  if (code === 'matrix_unsent_message_changed') {
    return 'unsent_message_changed'
  }

  if (code === 'matrix_send_connection_failed') {
    return 'send_connection_failed'
  }

  if (code === 'matrix_send_server_limit') {
    return 'send_server_limit'
  }

  if (code === 'matrix_agent_unavailable') {
    return 'agent_unavailable'
  }

  if (code === 'matrix_cloud_agent_unsupported') {
    return 'cloud_only'
  }

  if (code === 'matrix_message_too_long') {
    return 'too_long'
  }

  if (code === MATRIX_TOO_MANY_MENTIONS) {
    return 'too_many_mentions'
  }

  if (code === 'matrix_attachment_limit') {
    return 'attachment_limit'
  }

  if (code === 'matrix_company_file_preparing') {
    return 'company_file_preparing'
  }

  if (code === 'matrix_company_file_denied' || code === 'matrix_company_file_missing') {
    return 'company_file_denied'
  }

  if (code === 'matrix_company_file_unsupported') {
    return 'company_file_unsupported'
  }

  if (code === 'matrix_company_file_conflict' || code === 'matrix_company_file_version_conflict') {
    return 'company_file_changed'
  }

  if (code?.startsWith('matrix_company_file_')) {
    return 'company_file_unavailable'
  }

  if (code === 'matrix_message_link_membership') {
    return 'message_link_membership'
  }

  if (code === 'matrix_message_link_unavailable') {
    return 'message_link_unavailable'
  }

  if (code === MATRIX_CHANNEL_ARCHIVED) {
    return 'channel_archived'
  }

  // The Founder chat's two refusals (founder/sdk-founder-chat.ts).
  if (code === 'matrix_founder_unready') {
    return 'founder_unready'
  }

  if (code === 'matrix_founder_recipient_unready') {
    return 'founder_recipient_unready'
  }

  if (code === 'matrix_invitation_blocked_not_declined') {
    return 'invitation_blocked_not_declined'
  }

  const bot = appBotFailure(code)

  if (bot) {
    return `app_bot_${bot}`
  }

  return code === 'matrix_not_ready' ? 'busy' : code === MATRIX_ASSISTANT_NOT_READY ? 'not_ready' : 'generic'
}

/** One of the Founder chat's refusals: it comes before any message is made, so nothing went
 * out and the chat has nothing to retry. */
export function isMatrixFounderRefusal(failure: MatrixChatFailure): boolean {
  return failure === 'founder_unready' || failure === 'founder_recipient_unready'
}

/**
 * Formats failures backed by already-eager `chat-copy` / `app-chat-copy`, returning `null` for
 * specialized failures whose copy tables live in lazy `chat-error.ts`.
 */
export function matrixChatBasicFailureCopy(
  failure: MatrixChatFailure,
  copy: MatrixChatCopy,
  locale: string,
  subject?: string
): string | null {
  if (failure.startsWith('app_bot_')) {
    return appBotFailureCopy(failure.slice('app_bot_'.length) as AppBotFailure, locale, subject)
  }

  if (failure === 'assistant_cant_start' || failure === 'assistant_unreachable') {
    const name = subject?.trim()

    if (!name) {
      return copy.errorAgentUnavailable
    }

    return failure === 'assistant_cant_start' ? copy.errorAssistantCantStart(name) : copy.errorAssistantUnreachable(name)
  }

  if (failure === 'unsent_message_changed') {
    return copy.retryMessageUnavailable
  }

  if (failure === 'send_connection_failed') {
    return copy.retryMessageConnection
  }

  if (failure === 'send_server_limit') {
    return copy.retryMessageServerLimit
  }

  if (
    failure === 'identity_review' ||
    failure === 'founder_unready' ||
    failure === 'founder_recipient_unready' ||
    failure === 'channel_archived' ||
    failure === 'message_link_membership' ||
    failure === 'message_link_unavailable' ||
    failure === 'invitation_blocked_not_declined'
  ) {
    return null
  }

  return {
    busy: copy.errorBusy,
    generic: copy.errorGeneric,
    agent_unavailable: copy.errorAgentUnavailable,
    cloud_only: copy.errorCloudOnly,
    not_ready: copy.errorNotReady,
    offline: copy.errorOffline,
    too_long: copy.errorTooLong,
    too_many_mentions: copy.errorTooManyMentions,
    attachment_limit: copy.errorAttachmentLimit,
    company_file_preparing: copy.companyFilePreparing,
    company_file_denied: copy.companyFileDenied,
    company_file_unsupported: copy.companyFileUnsupported,
    company_file_changed: copy.companyFileChanged,
    company_file_unavailable: copy.companyFileUnavailable
  }[
    failure as
      | 'busy'
      | 'generic'
      | 'agent_unavailable'
      | 'cloud_only'
      | 'not_ready'
      | 'offline'
      | 'too_long'
      | 'too_many_mentions'
      | 'attachment_limit'
      | 'company_file_preparing'
      | 'company_file_denied'
      | 'company_file_unsupported'
      | 'company_file_changed'
      | 'company_file_unavailable'
  ]
}

/** A failure that names the official bot it was about, so its sentence can ("Moon is paused
 * for now"), and the way to try again: the same action, from the window's failure band. Its
 * message is the original's, so `matrixChatFailure` reads the same code. */
export class MatrixAppBotFailure extends Error {
  constructor(
    cause: unknown,
    readonly subject: string,
    readonly retry?: () => void
  ) {
    super(cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : '', { cause })
    this.name = 'MatrixAppBotFailure'
  }
}

/** Names the official bot a failure was about and how to try again; any failure can be wrapped,
 * and only an `app_bot_*` failure uses the name. */
export function aboutAppBot(cause: unknown, subject: string | undefined, retry?: () => void): unknown {
  return subject?.trim() || retry ? new MatrixAppBotFailure(cause, subject?.trim() ?? '', retry) : cause
}

/** The bot or assistant a failure names (`aboutAppBot`, `MatrixSendFailure`), if any. */
export function matrixFailureSubject(cause: unknown): string | undefined {
  return (cause instanceof MatrixAppBotFailure || cause instanceof MatrixSendFailure) && cause.subject
    ? cause.subject
    : undefined
}

/** What the person can press to try the failed action again (`aboutAppBot`, `MatrixSendFailure`), if it can be. */
export function matrixFailureRetry(cause: unknown): (() => void) | undefined {
  return cause instanceof MatrixAppBotFailure || cause instanceof MatrixSendFailure ? cause.retry : undefined
}

/**
 * A failed send, already read against its chat (`matrixSendFailure`): what it says, the
 * assistant it names, and Try again (sends what the box holds). Its message is the original's,
 * so the window's diagnostic line keeps main's own code.
 */
export class MatrixSendFailure extends Error {
  constructor(
    cause: unknown,
    readonly failure: MatrixChatFailure,
    readonly subject?: string,
    readonly retry?: () => void
  ) {
    super(cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : '', { cause })
    this.name = 'MatrixSendFailure'
  }
}
