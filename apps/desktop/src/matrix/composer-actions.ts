import type { MutableRefObject } from 'react'

import type { Locale } from '@/i18n'

import type { AppDescriptor } from '../../shared/app-catalog'
import {
  MATRIX_MAX_TURN_INPUTS,
  type MatrixAgentView,
  type MatrixInvocationResult,
  type MatrixMessage,
  matrixMessageTooLong,
  type MatrixRoom,
  type MatrixSnapshot
} from '../../shared/matrix'
import type { MatrixWindowFailureSource } from '../../shared/matrix-window-failure'

import { openBotApiButtonLink, safeBotApiButtonUrl } from './app-bots/bot-api-helpers'
import type { ChatChipTap } from './app-bots/chat-chips-strip'
import { addressedAppBotRecipients, appBotGroupMessageError, isEligibleAppBotQuote } from './app-bots/group-message'
import {
  aboutAppBot,
  isMatrixFounderRefusal,
  MATRIX_ASSISTANT_NOT_READY,
  MATRIX_CHANNEL_ARCHIVED,
  MATRIX_TOO_MANY_MENTIONS,
  matrixChatFailure,
  matrixFailureRetry,
  matrixFailureSubject,
  MatrixSendFailure,
  matrixSendFailure,
  matrixSendFailureRetryable,
  matrixSendHasPendingEvent,
  matrixSendTimedOut
} from './chat-error'
import type { ChatMemoryCheckOutcome, ChatMemoryHeldSend, ChatMemorySendIntent } from './chat-memory-hooks'
import { companyAIMentionUserIds } from './company-ai-mention-guard'
import type { CompanyAIView } from './company-desktop-adapter'
import { botApiSendablePhotos } from './composer-attachments'
import type { MatrixComposerController } from './composer-runtime'
import {
  clearMatrixDriveTaskSelectionsIfCurrent,
  matrixDriveTaskInputSelections,
  type MatrixDriveTaskSelectionState
} from './drive-selection'
import { groupReplyMentions, groupTypedMentions } from './group-assistants'
import {
  matrixBroadcastAudience,
  matrixBroadcastConfirmationKind,
  matrixBroadcastMentions,
  matrixBroadcastNeedsConfirmation,
  matrixHereMentionUserIds,
  type MatrixHumanMention,
  matrixHumanMentionUserIds,
  matrixSendMentionsFit
} from './matrix-mentions'
import type { PreparedMediaAttachment } from './media-prepare'
import { type MatrixPanelContext, panelContextIntent } from './panel-context'
import { matrixPresenceOnline } from './presence-store'
import type { MatrixSnapshotStore } from './snapshot-atoms'
import { runMatrixCommand } from './text-document-actions'
import { reportMatrixWindowFailure } from './window-failure'

export interface ComposerStagedAttachment {
  id: string
  file: File
  transactionId: string
  media?: 'image' | 'video'
  prepared?: PreparedMediaAttachment
  controller?: AbortController
}

export interface ComposerRoomMentionConfirmation {
  body: string
  broadcast: 'channel' | 'here'
  audience: number
  attachments: readonly ComposerStagedAttachment[]
  reply?: MatrixMessage
  resolve(sent: boolean): void
  task: boolean
}

export interface ComposerTimedOutTxn {
  accountUserId: string
  roomId: string
  threadRootId?: string
  body: string
  replyTo?: string
  transactionId: string
}

export interface ComposerBotRecipient {
  appId: string
  userId: string
  displayName: string
  handle: string
  joined: boolean
  ready: boolean
}

export interface ComposerSendContext {
  snapshot: MatrixSnapshot
  snapshotRef: MutableRefObject<MatrixSnapshot>
  snapshotStore: MatrixSnapshotStore
  room: MatrixRoom
  threadRootId?: string
  locale: Locale
  assistantName: string
  cloudAssistant: boolean
  cloudAnswering: boolean
  listening: boolean
  paused: boolean
  channelArchived: boolean
  channelUnknown: boolean
  companyChannel: boolean
  companyFiles: boolean
  teamSpaceBox: boolean
  mentionRoomAllowed: boolean
  filesEligible: boolean
  photosOnly: boolean
  botApiRoom: boolean
  directIntakeApp: AppDescriptor | undefined
  appReady: boolean
  recipient: string
  recipientBot: AppDescriptor['bot'] | null
  botRecipients: readonly ComposerBotRecipient[]
  agentRecipients: readonly MatrixAgentView[]
  agentName(agent: MatrixAgentView): string
  groupMentionRecipients: ReadonlyArray<{ userId: string; name: string }>
  companyAI: CompanyAIView | undefined
  excludedMentionUsers: ReadonlySet<string>
  humanMentionCandidates: readonly MatrixHumanMention[]
  selectedHumanMentions: ReadonlySet<string>
  includeBotQuote: boolean
  hasTaskFiles: boolean
  taskSelections: ReadonlyArray<{ mode: string }>
  taskStatus: 'checking' | 'idle' | 'ready' | 'unavailable'
  driveSelection: MatrixDriveTaskSelectionState
  mountedRef: MutableRefObject<boolean>
  composer: MutableRefObject<MatrixComposerController | null>
  stagedRef: MutableRefObject<readonly ComposerStagedAttachment[]>
  timedOutSendTxnRef: MutableRefObject<ComposerTimedOutTxn | null>
  roomMentionConfirmed: MutableRefObject<boolean>
  roomMentionConfirmationRef: MutableRefObject<ComposerRoomMentionConfirmation | null>
  retryBoxRef: MutableRefObject<() => void>
  chatMemory: {
    view: { room: { state: string; generation: number } | null }
    held: ChatMemoryHeldSend | null
    heldNow(): boolean
    isCurrent(): boolean
  }
  chatMemoryRelease(body: string, intent?: ChatMemorySendIntent, source?: 'box' | 'retry' | 'voice'): Promise<boolean>
  acceptTurn(eventId: unknown): void
  unstage(id: string): void
  updateDraftText(text: string): void
  setSending(sending: boolean): void
  setResult(result: MatrixInvocationResult | null): void
  setAppResult(result: { roomId: string; eventId: string; appId: string; result: MatrixInvocationResult } | null): void
  setTaskNotice(notice: 'files_unavailable' | 'delivery_unknown' | null): void
  setTaskStatus(status: 'checking' | 'idle' | 'ready' | 'unavailable'): void
  setRoomMentionConfirmation(confirmation: ComposerRoomMentionConfirmation | null): void
  fail(cause?: unknown, source?: MatrixWindowFailureSource): void
  onSent?: () => void
}

const NO_STAGED: readonly ComposerStagedAttachment[] = []

function snapshotHasOwnTransaction(
  current: MatrixSnapshot,
  targetRoomId: string,
  targetThreadRootId: string | undefined,
  txnId: string
): boolean {
  if (current.roomId !== targetRoomId) {
    return false
  }

  if (targetThreadRootId && current.threads?.find(e => e.root.id === targetThreadRootId)?.replies.some(m => m.own && m.transactionId === txnId)) {
    return true
  }

  return current.messages.some(m => m.own && m.transactionId === txnId)
}

export function failComposerSend(
  ctx: Pick<ComposerSendContext, 'assistantName' | 'cloudAnswering' | 'cloudAssistant' | 'fail' | 'retryBoxRef' | 'room' | 'snapshot'>,
  error: unknown
): void {
  const failure = matrixSendFailure(error, {
    online: ctx.snapshot.state !== 'offline',
    assistant: ctx.room.assistant ? { readiness: ctx.snapshot.readiness, cloud: ctx.cloudAssistant || ctx.cloudAnswering } : undefined
  })

  const subject = matrixFailureSubject(error) ?? (ctx.room.assistant ? ctx.assistantName : undefined)
  ctx.fail(
    new MatrixSendFailure(
      error,
      failure,
      subject,
      matrixSendFailureRetryable(failure) ? () => ctx.retryBoxRef.current() : matrixFailureRetry(error)
    ),
    'chat.send'
  )
}

export async function runSendMatrixMessage(
  ctx: ComposerSendContext,
  body: string,
  staging: readonly ComposerStagedAttachment[],
  {
    task = true,
    reply,
    botApiReply,
    intent,
    page
  }: {
    task?: boolean
    reply?: MatrixMessage
    botApiReply?: { appId: string; sourceEventId: string }
    intent?: ChatMemorySendIntent
    page?: MatrixPanelContext
  } = {}
): Promise<boolean> {
  const attachments = ctx.filesEligible ? staging : ctx.photosOnly ? botApiSendablePhotos(staging) : NO_STAGED

  const rejectSend = (err?: unknown, asSendFailure = false) => {
    if (body.trim() && !ctx.composer.current?.getState().text.trim()) {
      ctx.composer.current?.setText(body)
    }

    if (err !== undefined) {
      if (asSendFailure) {
        failComposerSend(ctx, err)
      } else {
        ctx.fail(err)
      }
    }

    return false
  }

  if ((!body.trim() && attachments.length === 0) || (ctx.directIntakeApp && !ctx.appReady)) {
    return false
  }

  if (attachments.some(a => a.media && !a.prepared) || ctx.channelUnknown) {
    return rejectSend()
  }

  if (ctx.channelArchived) {
    return rejectSend(new Error(MATRIX_CHANNEL_ARCHIVED))
  }

  const turnInputs = attachments.length + (task && ctx.hasTaskFiles ? ctx.taskSelections.filter(s => s.mode === 'read').length : 0)

  if (turnInputs > MATRIX_MAX_TURN_INPUTS) {
    return rejectSend(new Error('matrix_attachment_limit'))
  }

  if (ctx.paused) {
    return rejectSend(new Error(MATRIX_ASSISTANT_NOT_READY), true)
  }

  if (body.trim() && matrixMessageTooLong(body)) {
    return rejectSend(new Error('matrix_message_too_long'))
  }

  const broadcastAllowed = ctx.companyChannel && ctx.mentionRoomAllowed
  const broadcast = matrixBroadcastMentions(body, broadcastAllowed)
  const roomMention = broadcast.channel || broadcast.all
  const broadcastAudience = ctx.teamSpaceBox
    ? matrixBroadcastAudience(ctx.snapshot.members, ctx.snapshot.identity?.userId, ctx.excludedMentionUsers)
    : []

  const humanMentionIds = ctx.teamSpaceBox
    ? [
        ...new Set([
          ...matrixHumanMentionUserIds(body, ctx.humanMentionCandidates, ctx.selectedHumanMentions),
          ...matrixHereMentionUserIds(
            body,
            broadcastAllowed,
            broadcastAudience.map(userId => ({ userId })),
            userId => matrixPresenceOnline(userId)
          )
        ])
      ]
    : []

  if (!matrixSendMentionsFit(humanMentionIds)) {
    return rejectSend(new Error(MATRIX_TOO_MANY_MENTIONS))
  }

  if (matrixBroadcastNeedsConfirmation(broadcast, broadcastAudience.length) && !ctx.roomMentionConfirmed.current) {
    if (ctx.roomMentionConfirmationRef.current) {
      return false
    }

    return new Promise<boolean>(resolve => {
      const confirmation: ComposerRoomMentionConfirmation = {
        body,
        broadcast: matrixBroadcastConfirmationKind(broadcast),
        audience: broadcastAudience.length,
        attachments,
        reply,
        resolve,
        task
      }
      ctx.roomMentionConfirmationRef.current = confirmation
      ctx.setRoomMentionConfirmation(confirmation)
    })
  }

  const driveTask = task && ctx.hasTaskFiles && !botApiReply
  const deferredCheck = attachments.length > 0 || driveTask

  if (
    deferredCheck
      ? ctx.chatMemory.heldNow() || !ctx.chatMemory.isCurrent() || (ctx.chatMemory.held && !intent)
      : !(await ctx.chatMemoryRelease(body, intent, task ? 'box' : 'retry'))
  ) {
    return deferredCheck ? rejectSend() : false
  }

  ctx.setSending(true)
  ctx.setResult(null)
  ctx.setAppResult(null)
  ctx.setTaskNotice(null)

  let taskSendStarted = false
  const appBridge = window.atumMatrix.apps
  const addressedBotTargets =
    ctx.room.direct || ctx.recipient ? [] : addressedAppBotRecipients(body, reply?.sender, ctx.botRecipients, ctx.groupMentionRecipients)
  const addressedBotTarget = addressedBotTargets.length === 1 ? addressedBotTargets[0] : undefined
  const addressedBotFull = addressedBotTarget ? ctx.botRecipients.find(b => b.appId === addressedBotTarget.appId) : undefined
  const addressedBotProblem = addressedBotTarget
    ? appBotGroupMessageError({ body, attachment: attachments.length > 0, edited: false, decryptable: true })
    : null
  const routedBotTarget =
    !ctx.threadRootId && !ctx.botApiRoom && addressedBotFull?.ready && appBridge && !addressedBotProblem
      ? addressedBotFull
      : undefined

  const legacyBotRoute =
    routedBotTarget && appBridge
      ? {
          appId: routedBotTarget.appId,
          botUserId: routedBotTarget.userId,
          displayName: ctx.snapshot.apps?.apps.find(a => a.app_id === routedBotTarget.appId)?.bot?.display_name,
          allowQuote: true
        }
      : ctx.recipient && !ctx.botApiRoom
        ? {
            appId: ctx.recipient,
            botUserId: ctx.recipientBot?.user_id,
            displayName: ctx.recipientBot?.display_name,
            allowQuote: Boolean(ctx.recipientBot && !ctx.room.direct)
          }
        : undefined

  const matrixTxnSend =
    Boolean(botApiReply) || ctx.botApiRoom || (!legacyBotRoute && !(ctx.room.assistant && !ctx.listening && !ctx.cloudAssistant))
  const accountUserId = ctx.snapshot.identity?.userId ?? ''

  const isActiveComposer = () => ctx.mountedRef.current && (ctx.snapshotRef.current.identity?.userId ?? '') === accountUserId

  const priorTimedOut = ctx.timedOutSendTxnRef.current

  const reuseTimedOutTxn =
    matrixTxnSend &&
    priorTimedOut !== null &&
    priorTimedOut.accountUserId === accountUserId &&
    priorTimedOut.roomId === ctx.room.id &&
    priorTimedOut.threadRootId === ctx.threadRootId &&
    priorTimedOut.body === body &&
    priorTimedOut.replyTo === reply?.id

  const transactionId = reuseTimedOutTxn ? priorTimedOut.transactionId : `atum-m-${crypto.randomUUID()}`
  ctx.timedOutSendTxnRef.current = null

  const restore = () => {
    if (!isActiveComposer()) {
      return
    }

    const typed = ctx.composer.current?.getState().text ?? ''
    const words = [body, typed].filter(p => p.trim()).join('\n')
    ctx.composer.current?.setText(words)
    ctx.updateDraftText(words)
  }

  let wordsStarted = false

  try {
    for (const attachment of attachments) {
      const { file, prepared: readyMedia, transactionId: fileTxn } =
        ctx.stagedRef.current.find(e => e.id === attachment.id) ?? attachment
      const prepared = ctx.teamSpaceBox ? undefined : readyMedia

      try {
        const bytes = prepared?.bytes ?? new Uint8Array(await file.arrayBuffer())

        if (!isActiveComposer() || !ctx.stagedRef.current.some(e => e.id === attachment.id) || !(await ctx.chatMemoryRelease(body, intent))) {
          return false
        }

        const attached = await runMatrixCommand({
          kind: 'attach',
          roomId: ctx.room.id,
          name: prepared?.name ?? file.name,
          contentType: prepared?.contentType ?? (file.type || 'application/octet-stream'),
          bytes,
          ...(prepared?.media ? { media: prepared.media } : {}),
          matrixTransactionId: fileTxn,
          ...(ctx.companyFiles && ctx.threadRootId ? { threadRootId: ctx.threadRootId, replyTo: reply?.id ?? ctx.threadRootId } : {})
        })

        if (!isActiveComposer()) {
          return false
        }

        ctx.acceptTurn(attached)
      } catch (error) {
        if (isActiveComposer() && matrixSendHasPendingEvent(error)) {
          ctx.unstage(attachment.id)
        }

        throw error
      }

      ctx.unstage(attachment.id)

      if (intent?.kind === 'unprotected' && ctx.chatMemory.held?.intendedGeneration) {
        intent = { kind: 'protected', intendedGeneration: ctx.chatMemory.held.intendedGeneration }
      }
    }

    if (attachments.length > 0 && !body.trim()) {
      if (isActiveComposer()) {
        ctx.onSent?.()
      }

      return true
    }

    if (attachments.length > 0 && !driveTask && !(await ctx.chatMemoryRelease(body, intent))) {
      return false
    }

    if (!isActiveComposer()) {
      return false
    }

    wordsStarted = true

    if (driveTask) {
      const bridge = window.atumMatrix.drive

      if (!bridge || ctx.taskStatus !== 'ready' || ctx.driveSelection.revision === null || (await bridge.taskStatus(ctx.room.id)).state !== 'ready') {
        if (isActiveComposer()) {
          ctx.setTaskStatus('unavailable')
          ctx.composer.current?.setText(body)
          ctx.fail()
        }

        return false
      }

      if (!isActiveComposer() || !(await ctx.chatMemoryRelease(body, intent))) {
        return false
      }

      taskSendStarted = true
      const sent = await bridge.sendTask({
        roomId: ctx.room.id,
        body,
        revision: ctx.driveSelection.revision,
        selections: matrixDriveTaskInputSelections(ctx.driveSelection)
      })

      if (!isActiveComposer()) {
        return false
      }

      if (sent.state === 'not_sent') {
        ctx.setTaskStatus('unavailable')
        ctx.composer.current?.setText(body)
        ctx.fail()

        return false
      }

      if (sent.state === 'sent') {
        ctx.acceptTurn(sent.eventId)
      }

      clearMatrixDriveTaskSelectionsIfCurrent(ctx.driveSelection)
      ctx.setTaskNotice(
        sent.state === 'grant_failed_after_ack' ? 'files_unavailable' : sent.state === 'send_unknown' ? 'delivery_unknown' : null
      )
    } else if (legacyBotRoute && !botApiReply) {
      if (!appBridge || (ctx.recipient && !routedBotTarget && !ctx.appReady)) {
        throw new Error('matrix_app_unavailable')
      }

      const quote =
        legacyBotRoute.allowQuote &&
        reply &&
        reply.sender !== legacyBotRoute.botUserId &&
        ctx.includeBotQuote &&
        isEligibleAppBotQuote({
          body: reply.body,
          attachment: reply.attachment,
          edited: Boolean(reply.edited),
          decryptable: !reply.decryptionFailed,
          redacted: Boolean(reply.redacted)
        })
          ? reply.id
          : undefined

      const sent = await (legacyBotRoute.allowQuote && (reply?.id || quote)
        ? appBridge.send(legacyBotRoute.appId, ctx.room.id, body, ctx.locale, reply?.id, quote)
        : appBridge.send(legacyBotRoute.appId, ctx.room.id, body, ctx.locale)
      ).catch((error: unknown) => {
        throw legacyBotRoute.displayName ? aboutAppBot(error, legacyBotRoute.displayName) : error
      })

      if (!isActiveComposer()) {
        return false
      }

      ctx.setAppResult({ ...sent, roomId: ctx.room.id, appId: legacyBotRoute.appId })
    } else if (!botApiReply && ctx.room.assistant && !ctx.listening) {
      const sent = reply
        ? await window.atumMatrix.sendAssistant(ctx.room.id, body, ctx.locale, transactionId, reply.id)
        : matrixTxnSend
          ? await window.atumMatrix.sendAssistant(ctx.room.id, body, ctx.locale, transactionId)
          : await window.atumMatrix.sendAssistant(ctx.room.id, body, ctx.locale)

      if (!isActiveComposer()) {
        return false
      }

      if (sent.result.state === 'published') {
        ctx.acceptTurn(sent.eventId)
      }

      ctx.setResult(sent.result)
    } else {
      const mentions = botApiReply
        ? []
        : [
            ...new Set([
              ...(groupReplyMentions(reply, ctx.agentRecipients) ?? []),
              ...groupTypedMentions(body, ctx.agentRecipients.map(a => ({ userId: a.userId, name: ctx.agentName(a) }))),
              ...companyAIMentionUserIds(body, ctx.companyAI),
              ...humanMentionIds,
              ...addressedBotTargets.map(t => t.userId)
            ])
          ]

      if (!matrixSendMentionsFit(mentions)) {
        throw new Error(MATRIX_TOO_MANY_MENTIONS)
      }

      const sent = await runMatrixCommand({
        kind: 'send',
        roomId: ctx.room.id,
        body,
        transactionId,
        ...(botApiReply
          ? { botApiReply }
          : {
              ...(reply ? { replyTo: reply.id } : {}),
              ...(ctx.threadRootId ? { threadRootId: ctx.threadRootId } : {}),
              ...(mentions.length ? { mentions } : {}),
              ...(roomMention ? { roomMention: true } : {}),
              ...(page && !reply && !ctx.threadRootId && !roomMention && !driveTask && !reuseTimedOutTxn && attachments.length === 0
                ? { panelContext: panelContextIntent(page) }
                : {})
            })
      })

      if (!isActiveComposer()) {
        return false
      }

      if (!botApiReply) {
        ctx.acceptTurn(sent)
      }
    }

    if (!isActiveComposer()) {
      return false
    }

    ctx.timedOutSendTxnRef.current = null
    ctx.onSent?.()

    return true
  } catch (error) {
    if (!isActiveComposer()) {
      return false
    }

    const sdkOwnsSend =
      matrixSendHasPendingEvent(error) ||
      (matrixTxnSend &&
        wordsStarted &&
        matrixSendTimedOut(error) &&
        snapshotHasOwnTransaction(ctx.snapshotStore.$snapshot.get(), ctx.room.id, ctx.threadRootId, transactionId))

    if (sdkOwnsSend) {
      if (!wordsStarted && body.trim() && !ctx.composer.current?.getState().text.trim()) {
        restore()
      }

      reportMatrixWindowFailure('chat.send', error, ctx.snapshot.state !== 'offline', true)

      return false
    }

    if (!botApiReply && matrixTxnSend && wordsStarted && matrixSendTimedOut(error)) {
      ctx.timedOutSendTxnRef.current = {
        accountUserId,
        roomId: ctx.room.id,
        threadRootId: ctx.threadRootId,
        body,
        replyTo: reply?.id,
        transactionId
      }
    }

    if (task && ctx.hasTaskFiles) {
      if (taskSendStarted) {
        clearMatrixDriveTaskSelectionsIfCurrent(ctx.driveSelection)
        ctx.setTaskNotice('delivery_unknown')
      } else {
        ctx.setTaskStatus('unavailable')
        restore()
        ctx.fail()
      }

      return false
    }

    if (!botApiReply && (task || !ctx.composer.current?.getState().text.trim())) {
      restore()
    }

    if (isMatrixFounderRefusal(matrixChatFailure(error)) || (ctx.snapshot.deviceIsolation?.value === 'signed' && !taskSendStarted)) {
      ctx.fail(error, 'chat.send')

      return false
    }

    failComposerSend(ctx, error)

    return false
  } finally {
    if (isActiveComposer()) {
      ctx.setSending(false)
    }
  }
}

export async function runSaveComposerEdit(input: {
  body: string
  editing: { kind: 'edit'; message: MatrixMessage; reask: boolean }
  intent?: ChatMemorySendIntent
  channelUnknown: boolean
  channelArchived: boolean
  paused: boolean
  roomId: string
  modeRef: MutableRefObject<{ kind: 'reply'; message: MatrixMessage } | { kind: 'edit'; message: MatrixMessage; reask: boolean } | null>
  composer: MutableRefObject<MatrixComposerController | null>
  chatMemory: {
    view: { room: { state: string; generation: number } | null }
    held: { intendedGeneration: number | null } | null
    isCurrent(): boolean
  }
  chatMemoryRelease(body: string, intent?: ChatMemorySendIntent): Promise<boolean>
  sendRef: MutableRefObject<
    (
      body: string,
      staging: readonly ComposerStagedAttachment[],
      options?: { task?: boolean; intent?: ChatMemorySendIntent }
    ) => Promise<boolean>
  >
  leaveEdit(): void
  setSending(sending: boolean): void
  fail(cause?: unknown): void
  onSent?: () => void
}): Promise<void> {
  if (input.body.trim() === input.editing.message.body.trim()) {
    input.leaveEdit()

    return
  }

  if (input.channelUnknown) {
    input.composer.current?.setText(input.body)

    return
  }

  if (input.channelArchived) {
    input.composer.current?.setText(input.body)
    input.fail(new Error(MATRIX_CHANNEL_ARCHIVED))

    return
  }

  if (input.editing.reask && input.paused) {
    input.composer.current?.setText(input.body)
    input.fail(new Error(MATRIX_ASSISTANT_NOT_READY))

    return
  }

  if (!(await input.chatMemoryRelease(input.body, input.intent)) || input.modeRef.current !== input.editing) {
    return
  }

  input.setSending(true)

  try {
    await runMatrixCommand({ kind: 'edit', roomId: input.roomId, eventId: input.editing.message.id, body: input.body })

    if (input.modeRef.current !== input.editing || !input.chatMemory.isCurrent()) {
      return
    }

    input.leaveEdit()
    input.onSent?.()

    if (input.editing.reask) {
      const originalRoom = input.chatMemory.view.room
      const generation = input.chatMemory.held?.intendedGeneration ?? (originalRoom?.state === 'excluded' ? originalRoom.generation : null)
      await input.sendRef.current(input.body, [], {
        task: false,
        intent: generation ? { kind: 'protected', intendedGeneration: generation } : undefined
      }).catch(() => false)
    }
  } catch (error) {
    if (input.modeRef.current === input.editing) {
      input.composer.current?.setText(input.body)
    }

    input.fail(error)
  } finally {
    input.setSending(false)
  }
}

export function runTapChatChip(input: {
  tap: ChatChipTap
  composerApp: AppDescriptor | undefined
  sending: boolean
  composer: MutableRefObject<MatrixComposerController | null>
  updateDraftText(text: string): void
  focusInput(): void
  onAppAction?: (appId: string, routeId: string, startParam?: string) => void
}): void {
  const { tap } = input

  if (!input.composerApp || input.sending) {
    return
  }

  if (tap.kind === 'reply') {
    input.composer.current?.setText(tap.text)
    input.updateDraftText(tap.text)
    input.focusInput()

    return
  }

  if (tap.kind === 'url') {
    const safe = safeBotApiButtonUrl(tap.url)

    if (safe) {
      openBotApiButtonLink(safe)
    }

    return
  }

  const app = input.composerApp
  void import('./app-bots/chat-chips-strip').then(module =>
    module.launchChatChipRoute(tap, {
      app,
      menu: appId => window.atumMatrix.apps?.menu(appId) ?? Promise.reject(new Error('matrix_app_unavailable')),
      openAppRoute: input.onAppAction,
      openUrl: openBotApiButtonLink
    })
  )
}

export type ComposerChatMemoryCheckOutcome = ChatMemoryCheckOutcome
