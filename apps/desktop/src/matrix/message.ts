import { EventStatus, EventType, M_POLL_START, type MatrixEvent, MsgType, RelationType, type Room } from 'matrix-js-sdk'

import { validStopEvent } from '../../../../packages/device-protocol/stop-target'
import { BOT_API_MATRIX_RICH_KEY } from '../../shared/bot-api-rich'
import { MATRIX_REACTION_KEY_MAX, matrixAttachmentMsgtype, type MatrixBotApiMessage, type MatrixMessage, type MatrixReaction, sanitizeMatrixEventTransactionId } from '../../shared/matrix'
import { isMatrixAgentStatusCode } from '../../shared/matrix-agent-status-copy'
import { plainRoom } from '../../shared/matrix-assistant-room'
import { MATRIX_CHECK_IN_NUDGE_KEY, parseMatrixCheckInNudge } from '../../shared/matrix-check-ins'
import { companyRoomTargetBinding, MATRIX_COMPANY_CHANNEL_TYPE, MATRIX_COMPANY_CONVERSATION_TYPE } from '../../shared/matrix-company-channel-room'
import { MATRIX_COMPANY_FILE, matrixCompanyFileContent } from '../../shared/matrix-company-files'
import { matrixCompanyPresentationClaimed, matrixCompanyPresentationContent, type MatrixCompanyPresentationContent, matrixCompanyPresentationEdit, sameMatrixCompanyTurn } from '../../shared/matrix-company-presentation'
import { MATRIX_COMPANY_PRIVATE_COS_STATE_EVENT, matrixCompanyPrivateCosRoomBinding } from '../../shared/matrix-company-private-cos-claim'
import { matrixDecryptionReason } from '../../shared/matrix-decryption-reason'
import { matrixInterimMarker } from '../../shared/matrix-interim-marker'
import { parseMatrixPetReply } from '../../shared/matrix-pet-intent'
import { matrixProgressMarker, matrixProgressPresentation } from '../../shared/matrix-progress-marker'
import { matrixServedDevice } from '../../shared/matrix-served'
import { matrixGoogleRouteSwitch, matrixSubscriptionFallback } from '../../shared/matrix-subscription-fallback'
import { MATRIX_TRANSIENT_REDACTION_REASON } from '../../shared/matrix-transient-lines'
import { MATRIX_CRON_KEY, matrixTurnMarker } from '../../shared/matrix-turn'
import { indexWinningVoiceTranscripts, isVoiceTranscriptNoticeContent, type MatrixVoiceTranscript, selectWinningVoiceTranscript, toMatrixVoiceTranscript } from '../../shared/matrix-voice-transcript'
import { parseWorkConsentRequiredNotice } from '../../shared/matrix-work-consent-ask'
import { isWorkLearningProtocolEvent, isWorkQuestionRequest } from '../../shared/work-question'

import { isOfficialAppBotUser, parseBotApiMessage } from './app-bots/bot-api'
import { MATRIX_FORWARDED_KEY } from './forward-content'
import { matrixMentionProjection } from './matrix-mentions'
import { matrixPollView } from './poll/model'
import { matrixReplyRoot } from './reply-relation'
import { matrixRichMedia } from './rich-media'
import { withinPersonHtmlLimit } from './rich-text/limits'
import { parseCompanyBoardLink } from './team-space/board-link-target'
import { isVoiceTranscriptEvent } from './voice-transcript-events'

const REACTION_SENDERS_MAX = 20
const BOT_API_EVENT_KEYS = ['io.atum.bot_api', BOT_API_MATRIX_RICH_KEY] as const
const FORMATTED_TEXT_MSGTYPES = new Set(['m.text', 'm.notice', 'm.emote'])
const SERVED_ALLOWED_KEYS = new Set(['io.atum.served', 'io.atum.turn', 'io.atum.provenance', 'io.atum.pet'])

type Shown = { content: Record<string, unknown>; edited: boolean; editedAt?: number; replacementId?: string; replacementEncrypted?: true }

const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined

const relationOf = (event: MatrixEvent): Record<string, unknown> | undefined =>
  record(event.getWireContent()['m.relates_to']) ?? record(event.getOriginalContent()['m.relates_to'])

const attachmentSize = (info: unknown): number | undefined => {
  const size = (info as { size?: unknown } | null | undefined)?.size
  return typeof size === 'number' && Number.isSafeInteger(size) && size >= 0 ? size : undefined
}

const isInactiveEvent = (event: MatrixEvent): boolean =>
  event.isRedacted() || Boolean(event.localRedactionEvent()) || event.status === EventStatus.CANCELLED || event.status === EventStatus.NOT_SENT

const isMessageLikeType = (type: string | undefined) =>
  type === EventType.RoomMessage || type === EventType.Sticker || Boolean(type && M_POLL_START.matches(type))

const eventTransactionId = (event: MatrixEvent, own: boolean): string | undefined =>
  own ? sanitizeMatrixEventTransactionId(event.getTxnId()) ?? sanitizeMatrixEventTransactionId(event.getUnsigned()?.transaction_id) : undefined

const privateCosBinding = (room: Room | undefined) => {
  const marker = room?.currentState.getStateEvents(MATRIX_COMPANY_PRIVATE_COS_STATE_EVENT, '')
  return room && marker && !Array.isArray(marker)
    ? matrixCompanyPrivateCosRoomBinding(room.getType(), marker.getType(), marker.getStateKey(), marker.getContent())
    : undefined
}

/** The immutable create binding is the only room-local authority for a protected file reference. */
export function companyChannelBinding(room: Room | undefined) {
  const creation = room?.currentState.getStateEvents(EventType.RoomCreate, '')
  return creation ? companyRoomTargetBinding(creation.getContent(), creation.getSender()) : undefined
}

/** Strict company working line or interim remark (agent-turns/1.6) validated against room binding. */
export function companyPresentationOf(
  event: MatrixEvent, original: Record<string, unknown>, content: Record<string, unknown>, edited: boolean, room: Room | undefined
): MatrixCompanyPresentationContent | undefined {
  const shown = matrixCompanyPresentationContent(content)
  const first = edited ? matrixCompanyPresentationContent(original) : shown
  if (!room || !shown || !first || first.stream !== shown.stream || !sameMatrixCompanyTurn(first.identity, shown.identity) ||
    (edited ? shown.identity.revision <= first.identity.revision : shown.identity.revision !== first.identity.revision)) {
    return undefined
  }
  const relation = relationOf(event)
  const roomId = event.getRoomId() ?? room.roomId
  if (relation?.rel_type !== 'm.thread' || relation.event_id !== shown.identity.threadRootEventId || roomId !== room.roomId || shown.identity.roomId !== roomId) {
    return undefined
  }
  const { audience } = shown.identity
  if (audience.kind === 'channel') {
    const binding = companyChannelBinding(room)
    return binding?.target.kind === 'channel' && binding.companyId === shown.identity.companyId && binding.target.channelId === audience.channelId ? shown : undefined
  }
  const binding = privateCosBinding(room)
  return binding?.companyId === shown.identity.companyId && binding.membershipIncarnation === audience.membershipIncarnation ? shown : undefined
}

function privateCosGreetingLinks(
  event: MatrixEvent, content: Record<string, unknown>, room: Room | undefined
): Pick<MatrixMessage, 'privateCosAgentPill' | 'privateCosBoardLink'> | undefined {
  const userId = event.getSender()
  if (!privateCosBinding(room) || !userId || !/^@[!-9;-~]{1,255}:[!-~]{1,255}$/u.test(userId)) {
    return undefined
  }
  const label = '@Chief of Staff' as const
  const href = `https://matrix.to/#/${userId}`
  const formatted = typeof content.formatted_body === 'string' ? content.formatted_body : ''
  const [, boardHref, boardTitle] = /<br><br><a href="([^"]+)">([^<>]{1,160})<\/a>$/u.exec(formatted) ?? []
  return content.format === 'org.matrix.custom.html' && formatted.includes(`<a href="${href}">${label}</a>`) &&
    typeof content.body === 'string' && content.body.includes(label) && boardHref && boardTitle &&
    parseCompanyBoardLink(boardHref) && content.body.endsWith(`\n\n${boardTitle}: ${boardHref}`)
    ? { privateCosAgentPill: { userId, label, href }, privateCosBoardLink: { title: boardTitle, href: boardHref } }
    : undefined
}

/** True when the sender cleared their own transient working line (`MATRIX_TRANSIENT_REDACTION_REASON`). */
export function removedWorkingLine(event: MatrixEvent): boolean {
  const local = event.localRedactionEvent()
  const remote = event.getRedactionEvent()
  const redaction = local
    ? { sender: local.getSender(), content: local.getContent() }
    : remote && 'sender' in remote ? { sender: remote.sender, content: remote.content } : undefined
  return redaction !== undefined && redaction.sender === event.getSender() && redaction.content?.reason === MATRIX_TRANSIENT_REDACTION_REASON
}

function usableReplacement(replacement: MatrixEvent | undefined, event: MatrixEvent): replacement is MatrixEvent {
  if (!replacement || replacement.getSender() !== event.getSender() || replacement.isDecryptionFailure() || replacement.isRedacted() ||
    replacement.status === EventStatus.CANCELLED || replacement.getType() !== EventType.RoomMessage ||
    isVoiceTranscriptEvent(replacement) || isVoiceTranscriptNoticeContent(replacement.getOriginalContent()['m.new_content'])) {
    return false
  }
  const eventId = event.getId()
  const relation = relationOf(replacement)
  return Boolean(eventId) && relation?.rel_type === RelationType.Replace && relation.event_id === eventId
}

const settledCompanyContent = (content: MatrixCompanyPresentationContent) =>
  content.stream === 'progress' && content.progress.phase === 'settled'

const shownFromEdit = (content: Record<string, unknown>, at: number, id: string | undefined, encrypted: boolean): Shown => ({
  content,
  edited: true,
  editedAt: at,
  ...(id ? { replacementId: id } : {}),
  ...(encrypted ? { replacementEncrypted: true as const } : {})
})

function companyShownContent(event: MatrixEvent, original: Record<string, unknown>, room: Room | undefined): Shown {
  const first = matrixCompanyPresentationContent(original)
  const id = event.getId()
  if (!first || !id || settledCompanyContent(first)) {
    return { content: original, edited: false }
  }
  const candidates = new Set(room?.relations.getChildEventsForEvent(id, RelationType.Replace, EventType.RoomMessage)?.getRelations() ?? [])
  const latest = event.replacingEvent()
  if (latest) {
    candidates.add(latest)
  }
  const accepted = [...candidates]
    .flatMap(replacement => {
      if (!usableReplacement(replacement, event)) {
        return []
      }
      const content = replacement.getContent()
      const next = matrixCompanyPresentationEdit({ ...content, 'm.relates_to': relationOf(replacement) }, id)
      return next && next.stream === first.stream && sameMatrixCompanyTurn(first.identity, next.identity) && next.identity.revision > first.identity.revision
        ? [{ next, content: content['m.new_content'] as Record<string, unknown>, at: replacement.getTs(), id: replacement.getId() ?? '', encrypted: replacement.isEncrypted() }]
        : []
    })
    .sort((left, right) => left.next.identity.revision - right.next.identity.revision || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0))

  let shown: (typeof accepted)[number] | undefined
  for (const edit of accepted) {
    if (shown?.next.identity.revision === edit.next.identity.revision) {
      continue
    }
    shown = edit
    if (settledCompanyContent(edit.next)) {
      break
    }
  }
  return shown ? shownFromEdit(shown.content, shown.at, shown.id || undefined, shown.encrypted) : { content: original, edited: false }
}

/** Effective message content after validating same-sender `m.replace` edits via native SDK relations. */
export function shownContent(event: MatrixEvent, room?: Room): Shown {
  const original = event.getOriginalContent()
  if (matrixCompanyPresentationClaimed(original)) {
    return companyShownContent(event, original, room)
  }
  const replacement = event.replacingEvent() ?? undefined
  if (!usableReplacement(replacement, event)) {
    return { content: original, edited: false }
  }
  const next = record(replacement.getContent()['m.new_content'])
  return next && typeof next.body === 'string' && typeof next.msgtype === 'string' && !matrixAttachmentMsgtype(original.msgtype)
    ? shownFromEdit(next, replacement.getTs(), replacement.getId(), replacement.isEncrypted())
    : { content: original, edited: false }
}

function personFormattedBody(content: Record<string, unknown>): string | undefined {
  const html = content.formatted_body
  return content.format === 'org.matrix.custom.html' && typeof html === 'string' && html.trim() !== '' &&
    typeof content.msgtype === 'string' && FORMATTED_TEXT_MSGTYPES.has(content.msgtype) && withinPersonHtmlLimit(html)
    ? html
    : undefined
}

/** Shared Bot API event validation used across transcript projection, link previews, and notifications. */
export function parseMatrixBotApiEvent(event: MatrixEvent, ownUserId: string | null | undefined, room?: Room): {
  original: Record<string, unknown>; shown: Shown; botApi: MatrixBotApiMessage | undefined; botApiClaimed: boolean
} {
  const original = event.getOriginalContent()
  const shown = shownContent(event, room)
  const sender = event.getSender()
  const own = Boolean(ownUserId && sender === ownUserId)
  const botApiClaimed = !own && isOfficialAppBotUser(sender) &&
    [original, shown.content].some(value => value && typeof value === 'object' && BOT_API_EVENT_KEYS.some(key => key in value))
  const botApi = !own
    ? parseBotApiMessage({
        sender,
        own: false,
        content: original,
        formattedBody: original.format === 'org.matrix.custom.html' ? original.formatted_body : undefined,
        richContent: event.isEncrypted() || shown.replacementEncrypted ? undefined : shown.content
      })
    : undefined
  return { original, shown, botApi, botApiClaimed }
}

/** Message reactions from native `room.relations`, deduplicated per sender and sorted by count. */
export function matrixReactions(
  room: Room | undefined, eventId: string, ownUserId: string | null, ignored: ReadonlySet<string>
): MatrixReaction[] | undefined {
  const annotations = room?.relations.getChildEventsForEvent(eventId, RelationType.Annotation, EventType.Reaction)?.getSortedAnnotationsByKey()
  if (!annotations?.length) {
    return undefined
  }
  const reactions: MatrixReaction[] = []
  for (const [key, events] of annotations) {
    if (typeof key !== 'string' || !key.trim() || [...key].length > MATRIX_REACTION_KEY_MAX) {
      continue
    }
    const senders = new Set<string>()
    for (const reaction of events) {
      const sender = reaction.getSender()
      if (sender && !ignored.has(sender) && !isInactiveEvent(reaction)) {
        senders.add(sender)
      }
    }
    if (senders.size > 0) {
      reactions.push({ key, count: senders.size, own: Boolean(ownUserId && senders.has(ownUserId)), senders: [...senders].slice(0, REACTION_SENDERS_MAX) })
    }
  }
  return reactions.length ? reactions.sort((left, right) => right.count - left.count) : undefined
}

function voiceTranscriptEnvelope(event: MatrixEvent, targetRoomId: string | undefined, ignored: ReadonlySet<string>): Record<string, unknown> | undefined {
  const sender = event.getSender()
  const eventRoomId = event.getRoomId()
  if (isInactiveEvent(event) || event.isDecryptionFailure() || (sender && ignored.has(sender)) || (targetRoomId && eventRoomId && eventRoomId !== targetRoomId)) {
    return undefined
  }
  const original = event.getOriginalContent()
  if (!isVoiceTranscriptNoticeContent(original) || event.isRelation(RelationType.Replace) || event.isRelation(RelationType.Thread)) {
    return undefined
  }
  const stateKey = event.getStateKey()
  return { ...event.event, type: event.getType(), ...(stateKey !== undefined ? { state_key: stateKey } : {}), content: original }
}

const roomTimelineEvents = (room: Room | undefined): MatrixEvent[] => {
  if (!room) {
    return []
  }
  const sets = typeof room.getTimelineSets === 'function' ? room.getTimelineSets() : undefined
  return sets?.length ? sets.flatMap(set => set.getTimelines().flatMap(timeline => timeline.getEvents())) : (room.getLiveTimeline?.().getEvents() ?? [])
}

const referenceRelationEvents = (room: Room | undefined, targetEventId: string): MatrixEvent[] =>
  !room?.relations || !targetEventId.startsWith('$')
    ? []
    : [EventType.RoomMessage, EventType.RoomMessageEncrypted].flatMap(
        type => room.relations.getChildEventsForEvent(targetEventId, RelationType.Reference, type)?.getRelations() ?? []
      )

function collectVoiceEnvelopes(
  room: Room | undefined, ignored: ReadonlySet<string>, targetRoomId: string | undefined,
  lists: readonly (readonly MatrixEvent[])[], project?: (event: MatrixEvent) => MatrixEvent, audioIds?: Set<string>
): Record<string, unknown>[] {
  const seen = new Set<MatrixEvent>()
  const envelopes: Record<string, unknown>[] = []
  const visit = (raw: MatrixEvent) => {
    const projected = project ? project(raw) : raw
    if (seen.has(projected)) {
      return
    }
    seen.add(projected)
    const envelope = voiceTranscriptEnvelope(projected, targetRoomId, ignored)
    if (envelope) {
      envelopes.push(envelope)
    }
    if (audioIds) {
      const id = projected.getId()
      if (id?.startsWith('$') && !projected.isDecryptionFailure() && !projected.isRedacted() && !projected.localRedactionEvent() &&
        projected.getType() === EventType.RoomMessage && projected.getOriginalContent().msgtype === MsgType.Audio) {
        audioIds.add(id)
      }
    }
  }
  lists.forEach(list => list.forEach(visit))
  audioIds?.forEach(audioId => referenceRelationEvents(room, audioId).forEach(visit))
  return envelopes
}

/** Room-wide `atum.voice-transcript/1` index folding timeline events and SDK `m.reference` relations. */
export function indexMatrixVoiceTranscripts(
  room: Room | undefined, ignored: ReadonlySet<string>,
  options?: { events?: readonly MatrixEvent[]; projectEvent?: (event: MatrixEvent) => MatrixEvent }
): Map<string, MatrixVoiceTranscript> {
  const lists = options?.events ? [options.events, roomTimelineEvents(room)] : [roomTimelineEvents(room)]
  return indexWinningVoiceTranscripts(collectVoiceEnvelopes(room, ignored, room?.roomId, lists, options?.projectEvent, new Set()))
}

function resolveMatrixVoiceTranscriptForEvent(event: MatrixEvent, room: Room | undefined, ignored: ReadonlySet<string>): MatrixVoiceTranscript | undefined {
  const id = event.getId()
  if (!id?.startsWith('$')) {
    return undefined
  }
  const winner = selectWinningVoiceTranscript(
    collectVoiceEnvelopes(room, ignored, room?.roomId ?? event.getRoomId(), [referenceRelationEvents(room, id), roomTimelineEvents(room)]),
    { targetEventId: id }
  )
  return winner ? toMatrixVoiceTranscript(winner) : undefined
}

/** Display projection of one timeline event. Markers are correlation, never authority. */
export function matrixMessage(
  event: MatrixEvent, ownUserId: string | null, ignored: ReadonlySet<string>, room?: Room,
  petLive = false, plainConfirmed = false, groupThreads = false, voiceTranscripts?: ReadonlyMap<string, MatrixVoiceTranscript>
): MatrixMessage | null {
  const sender = event.getSender() ?? ''
  if (ignored.has(sender) || event.isRelation(RelationType.Replace) || isVoiceTranscriptEvent(event)) {
    return null
  }
  const id = event.getId() ?? ''
  const own = sender === ownUserId
  const transactionId = eventTransactionId(event, own)
  const eventType = event.getType()

  if (event.isRedacted() || Boolean(event.localRedactionEvent())) {
    if (!isMessageLikeType(eventType) && event.getWireType() !== EventType.RoomMessageEncrypted) {
      return null
    }
    return {
      id, sender, body: '', timestamp: event.getTs(), own, encrypted: event.isEncrypted(),
      decryptionFailed: false, pending: false, failed: false, attachment: false, redacted: true,
      ...(transactionId ? { transactionId } : {}),
      ...(removedWorkingLine(event) ? { transientRemoved: true as const } : {})
    }
  }

  const failed = event.isDecryptionFailure()
  if (!isMessageLikeType(eventType) && !failed) {
    return null
  }
  const original = event.getOriginalContent()
  if (!failed && eventType === EventType.RoomMessage && isWorkLearningProtocolEvent(original)) {
    return null
  }

  const parsedBotApi = failed ? undefined : parseMatrixBotApiEvent(event, ownUserId, room)
  const { content, edited, editedAt, replacementId } = parsedBotApi?.shown ?? { content: original, edited: false, editedAt: undefined, replacementId: undefined }
  const mentions = failed ? undefined : matrixMentionProjection(content['m.mentions'])
  const privateCosGreeting = failed ? undefined : privateCosGreetingLinks(event, content, room)
  const botApi = parsedBotApi?.botApi
  const botApiClaimed = parsedBotApi?.botApiClaimed ?? false
  const turn = failed ? undefined : matrixTurnMarker(original)
  const relation = relationOf(event)
  const resultFor = matrixReplyRoot(original) ?? (relation ? matrixReplyRoot({ 'm.relates_to': relation }) : undefined)

  const standardThread = !failed && relation?.rel_type === 'm.thread' && typeof relation.event_id === 'string' && !original['io.atum.result']
  const thread = standardThread && (groupThreads || room?.getType() === MATRIX_COMPANY_CHANNEL_TYPE || room?.getType() === MATRIX_COMPANY_CONVERSATION_TYPE)
  const threadRootId = thread ? (relation.event_id as string) : undefined
  const threadReply = thread ? record(relation?.['m.in_reply_to']) : undefined
  const replyTo = thread ? (relation.is_falling_back !== true && typeof threadReply?.event_id === 'string' ? threadReply.event_id : undefined) : resultFor

  const binding = companyChannelBinding(room)
  const protectedFile = failed ? undefined : binding
    ? matrixCompanyFileContent(original, {
        companyId: binding.companyId,
        target: binding.target.kind === 'channel' ? { kind: 'channel', channelId: binding.target.channelId } : { kind: 'conversation', conversationId: binding.target.conversationId }
      })
    : Object.hasOwn(original, MATRIX_COMPANY_FILE) ? null : undefined

  const poll = failed ? undefined : matrixPollView(event, ownUserId, room)
  if (eventType && M_POLL_START.matches(eventType) && !poll) {
    return null
  }
  const plainMedia = room !== undefined && plainRoom(room) && plainConfirmed && !event.isEncrypted()
  const rich = failed || !eventType ? undefined : matrixRichMedia(eventType, original, { plain: plainMedia })
  const file = protectedFile !== undefined
    ? Boolean(protectedFile)
    : !failed && (matrixAttachmentMsgtype(original.msgtype) || rich?.kind === 'video' || rich?.kind === 'voice' || rich?.kind === 'sticker') &&
      (Boolean(original.file) || (plainMedia && typeof original.url === 'string'))
  const size = file ? attachmentSize(original.info) : undefined

  const voiceTranscript =
    !failed && eventType === EventType.RoomMessage && original.msgtype === MsgType.Audio && !event.isState() &&
    (!room || event.getRoomId() === room.roomId) && relation?.rel_type !== RelationType.Thread &&
    record(original['m.relates_to'])?.rel_type !== RelationType.Thread && (!event.threadRootId || event.isThreadRoot) && id.startsWith('$')
      ? (voiceTranscripts ? voiceTranscripts.get(id) : resolveMatrixVoiceTranscriptForEvent(event, room, ignored))
      : undefined

  const reactions = id.startsWith('$') ? matrixReactions(room, id, ownUserId, ignored) : undefined
  const incoming = !failed && !own
  const cloud = record(content['io.atum.result'])
  const cloudStatus = incoming && content.msgtype === 'm.notice' && cloud && isMatrixAgentStatusCode(cloud.status)
    ? { code: cloud.status, ...(cloud.status === 'resuming_on_device' && validStopEvent(cloud.stopEvent) ? { stopEvent: cloud.stopEvent } : {}) }
    : undefined
  const checkIn = incoming && original[MATRIX_CRON_KEY] ? parseMatrixCheckInNudge(original[MATRIX_CHECK_IN_NUDGE_KEY]) : undefined
  const petCommands = !failed && !edited ? parseMatrixPetReply(original) : undefined

  const companyClaimed = !failed && matrixCompanyPresentationClaimed(content)
  const company = companyClaimed && !own ? companyPresentationOf(event, original, content, edited, room) : undefined
  const progress = incoming && content.msgtype === 'm.notice'
    ? (companyClaimed ? (company?.stream === 'progress' ? company.progress : undefined) : matrixProgressMarker(content))
    : undefined
  if (progress && 'schedule' in progress && progress.schedule && edited) {
    const originalSchedule = matrixProgressMarker(original)?.schedule
    if (originalSchedule?.job !== progress.schedule.job || originalSchedule.execution !== progress.schedule.execution) {
      delete progress.schedule
    }
  }
  const presentation = progress ? matrixProgressPresentation(content, progress) : undefined
  const interim = incoming && (companyClaimed ? company?.stream === 'interim' : matrixInterimMarker(content))
  const subscriptionFallback = incoming ? matrixSubscriptionFallback(original) : undefined

  // Final server-held answer attribution (`io.atum.served`, REQ-MULTIMAC-T3-FAILOVER-01).
  const inReplyTo = relation ? record(relation['m.in_reply_to']) : undefined
  const servedOn =
    incoming && turn && resultFor?.startsWith('$') && resultFor.length > 1 &&
    relation && Object.keys(relation).length === 1 && inReplyTo && Object.keys(inReplyTo).length === 1 &&
    original.msgtype === 'm.text' && typeof original.body === 'string' && original.body.trim() &&
    original['m.new_content'] === undefined &&
    Object.keys(original).every(key => !key.startsWith('io.atum.') || SERVED_ALLOWED_KEYS.has(key)) &&
    eventType === EventType.RoomMessage && event.status === null && id.startsWith('$') && !edited &&
    !event.replacingEvent() && !progress && !interim && !companyClaimed && !botApiClaimed &&
    original[MATRIX_FORWARDED_KEY] === undefined
      ? matrixServedDevice(original)
      : undefined

  const googleSwitch = incoming && !subscriptionFallback ? matrixGoogleRouteSwitch(original) : undefined
  const workConsentRequired = incoming && !subscriptionFallback && !googleSwitch ? parseWorkConsentRequiredNotice(original) : undefined
  const formattedBody = incoming && !botApiClaimed && !isOfficialAppBotUser(sender) && !companyClaimed &&
    !progress && !privateCosGreeting && !poll && !file ? personFormattedBody(content) : undefined

  const out: MatrixMessage = {
    id, sender, body: poll?.question ?? (typeof content.body === 'string' && !failed ? content.body : ''),
    timestamp: event.getTs(), own, encrypted: event.isEncrypted(), decryptionFailed: failed,
    pending: event.status === 'sending' || event.status === 'queued' || event.status === 'encrypting',
    failed: event.status === 'not_sent', attachment: file
  }
  const optional: Partial<MatrixMessage> = {
    decryptionReason: failed ? matrixDecryptionReason(event.decryptionFailureReason) : undefined,
    sent: own && event.status === null && id.startsWith('$') ? true : undefined,
    transactionId, voiceTranscript, attachmentSize: size, mentions, formattedBody, turn, progress, presentation,
    subscriptionFallback, servedOn, googleSwitch, workConsentRequired, reactions, checkIn, cloudStatus, botApi,
    rich: poll ? { kind: 'poll', poll } : rich && (rich.kind === 'location' || (file && !protectedFile)) ? rich : undefined,
    companyFile: protectedFile ? true : undefined,
    replyTo: !failed ? replyTo : undefined,
    ...(privateCosGreeting ?? {}),
    resultFor: original['io.atum.result'] || (turn && !own) ? resultFor : undefined,
    edited: edited && !progress ? true : undefined,
    editedAt: edited && !progress ? editedAt : undefined,
    editEventId: replacementId,
    interim: interim ? true : undefined,
    company: company ? { ...company.identity, revisedAt: editedAt ?? event.getTs() } : undefined,
    forwarded: !failed && original[MATRIX_FORWARDED_KEY] === true ? true : undefined,
    askedFromWork: !failed && isWorkQuestionRequest(original) ? true : undefined,
    thread: thread ? true : undefined,
    threadRootId,
    inThread: standardThread ? true : undefined,
    flatThreadRootId: standardThread && !thread && own ? (relation.event_id as string) : undefined,
    notice: !failed && original.msgtype === 'm.notice' ? true : undefined,
    petIntents: petCommands ? { commands: petCommands, live: petLive } : undefined,
    botApiClaimed: botApiClaimed ? true : undefined
  }
  for (const [key, value] of Object.entries(optional)) {
    if (value !== undefined) {
      (out as unknown as Record<string, unknown>)[key] = value
    }
  }
  return out
}
