import { EventStatus, EventType, M_POLL_START, type MatrixEvent, MsgType, RelationType, type Room } from 'matrix-js-sdk'

import { validStopEvent } from '../../../../packages/device-protocol/stop-target'
import { BOT_API_MATRIX_RICH_KEY } from '../../shared/bot-api-rich'
import {
  MATRIX_REACTION_KEY_MAX,
  matrixAttachmentMsgtype,
  type MatrixBotApiMessage,
  type MatrixMessage,
  type MatrixReaction,
  sanitizeMatrixEventTransactionId
} from '../../shared/matrix'
import { isMatrixAgentStatusCode } from '../../shared/matrix-agent-status-copy'
import { plainRoom } from '../../shared/matrix-assistant-room'
import { MATRIX_CHECK_IN_NUDGE_KEY, parseMatrixCheckInNudge } from '../../shared/matrix-check-ins'
import {
  companyRoomTargetBinding,
  MATRIX_COMPANY_CHANNEL_TYPE,
  MATRIX_COMPANY_CONVERSATION_TYPE
} from '../../shared/matrix-company-channel-room'
import { MATRIX_COMPANY_FILE, matrixCompanyFileContent } from '../../shared/matrix-company-files'
import {
  matrixCompanyPresentationClaimed,
  matrixCompanyPresentationContent,
  type MatrixCompanyPresentationContent,
  matrixCompanyPresentationEdit,
  sameMatrixCompanyTurn
} from '../../shared/matrix-company-presentation'
import {
  MATRIX_COMPANY_PRIVATE_COS_STATE_EVENT,
  matrixCompanyPrivateCosRoomBinding
} from '../../shared/matrix-company-private-cos-claim'
import { matrixDecryptionReason } from '../../shared/matrix-decryption-reason'
import { matrixInterimMarker } from '../../shared/matrix-interim-marker'
import { parseMatrixPetReply } from '../../shared/matrix-pet-intent'
import { matrixProgressMarker, matrixProgressPresentation } from '../../shared/matrix-progress-marker'
import { matrixServedDevice } from '../../shared/matrix-served'
import { matrixGoogleRouteSwitch, matrixSubscriptionFallback } from '../../shared/matrix-subscription-fallback'
import { MATRIX_TRANSIENT_REDACTION_REASON } from '../../shared/matrix-transient-lines'
import { MATRIX_CRON_KEY, matrixTurnMarker } from '../../shared/matrix-turn'
import {
  indexWinningVoiceTranscripts,
  isVoiceTranscriptNoticeContent,
  type MatrixVoiceTranscript,
  selectWinningVoiceTranscript,
  toMatrixVoiceTranscript
} from '../../shared/matrix-voice-transcript'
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

/** People named on one reaction's tip, at most. */
const REACTION_SENDERS_MAX = 20

/** A file's size as its event states it: a whole number of bytes, or nothing. */
function attachmentSize(info: unknown): number | undefined {
  const size = (info as { size?: unknown } | null | undefined)?.size

  return typeof size === 'number' && Number.isSafeInteger(size) && size >= 0 ? size : undefined
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

/** The relation an event carries: outside its ciphertext when encrypted, else in its content. */
function relationOf(event: MatrixEvent): Record<string, unknown> | undefined {
  return record(event.getWireContent()['m.relates_to']) ?? record(event.getOriginalContent()['m.relates_to'])
}

/** The immutable create binding is the only room-local authority for a protected file reference. */
export function companyChannelBinding(room: Room | undefined) {
  const creation = room?.currentState.getStateEvents(EventType.RoomCreate, '')

  return creation ? companyRoomTargetBinding(creation.getContent(), creation.getSender()) : undefined
}

/**
 * A company agent's working line or interim remark (agent-turns/1.6) as far as this room can check
 * it: a strict content (the accepted edit's full new content, when edited: `shownContent`) whose
 * identity is the original's and whose revision is above it; the event's own `m.thread` relation to the marker's root; the marker
 * naming this room; and its company and audience matching the room's immutable binding (a channel's
 * create binding, or a private Chief of Staff room's exact state marker). The renderer then requires
 * the sender to be the room's bound agent. Anything else is not company presentation.
 */
export function companyPresentationOf(
  event: MatrixEvent,
  original: Record<string, unknown>,
  content: Record<string, unknown>,
  edited: boolean,
  room: Room | undefined
): MatrixCompanyPresentationContent | undefined {
  const shown = matrixCompanyPresentationContent(content)
  const first = edited ? matrixCompanyPresentationContent(original) : shown

  if (
    !room ||
    !shown ||
    !first ||
    first.stream !== shown.stream ||
    !sameMatrixCompanyTurn(first.identity, shown.identity) ||
    (edited ? shown.identity.revision <= first.identity.revision : shown.identity.revision !== first.identity.revision)
  ) {
    return undefined
  }

  const relation = relationOf(event)
  const roomId = event.getRoomId() ?? room.roomId

  if (
    relation?.rel_type !== 'm.thread' ||
    relation.event_id !== shown.identity.threadRootEventId ||
    roomId !== room.roomId ||
    shown.identity.roomId !== roomId
  ) {
    return undefined
  }

  const audience = shown.identity.audience

  if (audience.kind === 'channel') {
    const binding = companyChannelBinding(room)

    return binding?.target.kind === 'channel' &&
      binding.companyId === shown.identity.companyId &&
      binding.target.channelId === audience.channelId
      ? shown
      : undefined
  }

  const marker = room.currentState.getStateEvents(MATRIX_COMPANY_PRIVATE_COS_STATE_EVENT, '')

  const binding = marker && !Array.isArray(marker)
    ? matrixCompanyPrivateCosRoomBinding(room.getType(), marker.getType(), marker.getStateKey(), marker.getContent())
    : undefined

  return binding?.companyId === shown.identity.companyId &&
    binding.membershipIncarnation === audience.membershipIncarnation
    ? shown
    : undefined
}

function privateCosGreetingLinks(
  event: MatrixEvent,
  content: Record<string, unknown>,
  room: Room | undefined
): Pick<MatrixMessage, 'privateCosAgentPill' | 'privateCosBoardLink'> | undefined {
  const marker = room?.currentState.getStateEvents(MATRIX_COMPANY_PRIVATE_COS_STATE_EVENT, '')

  if (!room || !marker || Array.isArray(marker) || !matrixCompanyPrivateCosRoomBinding(
    room.getType(),
    marker.getType(),
    marker.getStateKey(),
    marker.getContent()
  )) {
    return undefined
  }

  const userId = event.getSender()
  if (!userId || !/^@[!-9;-~]{1,255}:[!-~]{1,255}$/u.test(userId)) {
    return undefined
  }

  const label = '@Chief of Staff' as const
  const href = `https://matrix.to/#/${userId}`
  const anchor = `<a href="${href}">${label}</a>`
  const formatted = typeof content.formatted_body === 'string' ? content.formatted_body : ''
  const board = /<br><br><a href="([^"]+)">([^<>]{1,160})<\/a>$/u.exec(formatted)
  const boardHref = board?.[1]
  const boardTitle = board?.[2]

  return content.format === 'org.matrix.custom.html' &&
    formatted.includes(anchor) &&
    typeof content.body === 'string' &&
    content.body.includes(label) &&
    boardHref &&
    boardTitle &&
    parseCompanyBoardLink(boardHref) &&
    content.body.endsWith(`\n\n${boardTitle}: ${boardHref}`)
    ? {
        privateCosAgentPill: { userId, label, href },
        privateCosBoardLink: { title: boardTitle, href: boardHref }
      }
    : undefined
}

type Shown = {
  content: Record<string, unknown>
  edited: boolean
  editedAt?: number
  replacementId?: string
  /** True when the applied replacement event itself was encrypted (even if the original was plain). */
  replacementEncrypted?: true
}

/**
 * A deletion by the event's own sender with the agent-turns removal reason: a working line its
 * publisher cleared when the turn ended, not a real deletion (`MATRIX_TRANSIENT_REDACTION_REASON`).
 * Reads the redaction itself (`redacted_because`, or a local one still sending), which keeps its
 * reason after the line's content and markers are gone.
 */
export function removedWorkingLine(event: MatrixEvent): boolean {
  const local = event.localRedactionEvent()
  const remote = event.getRedactionEvent()

  const redaction = local
    ? { sender: local.getSender(), content: local.getContent() }
    : remote && 'sender' in remote
      ? { sender: remote.sender, content: remote.content }
      : undefined

  return (
    redaction !== undefined &&
    redaction.sender === event.getSender() &&
    redaction.content?.reason === MATRIX_TRANSIENT_REDACTION_REASON
  )
}

/** A replacement that may count at all: the original sender's, readable, not taken back, and
 * genuinely targeting this event with `m.replace` (even when server-bundled). */
function usableReplacement(replacement: MatrixEvent | undefined, event: MatrixEvent): replacement is MatrixEvent {
  if (
    replacement === undefined ||
    replacement.getSender() !== event.getSender() ||
    replacement.isDecryptionFailure() ||
    replacement.isRedacted() ||
    replacement.status === EventStatus.CANCELLED ||
    replacement.getType() !== EventType.RoomMessage ||
    isVoiceTranscriptEvent(replacement) ||
    isVoiceTranscriptNoticeContent(replacement.getOriginalContent()['m.new_content'])
  ) {
    return false
  }

  const eventId = event.getId()
  const relation = relationOf(replacement)

  return Boolean(eventId) && relation?.rel_type === RelationType.Replace && relation.event_id === eventId
}

const settledCompanyContent = (content: MatrixCompanyPresentationContent) =>
  content.stream === 'progress' && content.progress.phase === 'settled'

/**
 * A company line's or remark's current content (agent-turns/1.6): every edit of its sender is read
 * whole (`matrixCompanyPresentationEdit`) and must keep the original's identity. Revisions only go up:
 * edits apply in revision order (of conflicting edits of one revision the lowest event ID counts, and a
 * retry of a revision already shown is ignored), however late one
 * arrives, so a later-sent lower revision never replaces a higher one. Settled is a terminal fence:
 * once the original or an accepted edit says settled, nothing after it is read, so a late edit never
 * resurrects the line. Without a valid edit the original shows unedited. This reads only the edits that
 * survive; a settled fact seen once outlives a later redaction of its edit in the renderer's turn memory
 * (`matrixHideEndedTransientLines`).
 */
function companyShownContent(event: MatrixEvent, original: Record<string, unknown>, room: Room | undefined): Shown {
  const first = matrixCompanyPresentationContent(original)
  const id = event.getId()

  if (!first || !id || settledCompanyContent(first)) {
    return { content: original, edited: false }
  }

  const sender = event.getSender()

  const candidates = new Set(
    room?.relations.getChildEventsForEvent(id, RelationType.Replace, EventType.RoomMessage)?.getRelations() ?? []
  )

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

      return next &&
        next.stream === first.stream &&
        sameMatrixCompanyTurn(first.identity, next.identity) &&
        next.identity.revision > first.identity.revision
        ? [
            {
              next,
              content: content['m.new_content'] as Record<string, unknown>,
              at: replacement.getTs(),
              id: replacement.getId() ?? '',
              encrypted: replacement.isEncrypted()
            }
          ]
        : []
    })
    // Conflicting edits of one revision: the lowest event ID wins, whatever their timestamps or the
    // order they arrived in, so every client shows the same one.
    .sort(
      (left, right) =>
        left.next.identity.revision - right.next.identity.revision ||
        (left.id < right.id ? -1 : left.id > right.id ? 1 : 0)
    )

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

  return shown
    ? {
        content: shown.content,
        edited: true,
        editedAt: shown.at,
        ...(shown.id ? { replacementId: shown.id } : {}),
        ...(shown.encrypted ? { replacementEncrypted: true as const } : {})
      }
    : { content: original, edited: false }
}

/**
 * What a message shows now: its sender's latest standard edit (`m.replace`), or what it said
 * first. The SDK applies a replacement only from the same sender, but a server's bundled
 * edit skips that check, so sender, relation, type and encryption state are checked here again;
 * a replacement still being decrypted, or without a text body, leaves the message as it was.
 * A company line or remark (agent-turns/1.6) follows its own edit rules (`companyShownContent`),
 * which need the room's relations.
 */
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
  const replacementId = replacement.getId()

  return next && typeof next.body === 'string' && typeof next.msgtype === 'string' && !matrixAttachmentMsgtype(original.msgtype)
    ? {
        content: next,
        edited: true,
        editedAt: replacement.getTs(),
        ...(replacementId ? { replacementId } : {}),
        ...(replacement.isEncrypted() ? { replacementEncrypted: true as const } : {})
      }
    : { content: original, edited: false }
}

const BOT_API_EVENT_KEYS = ['io.atum.bot_api', BOT_API_MATRIX_RICH_KEY] as const

const FORMATTED_TEXT_MSGTYPES = new Set(['m.text', 'm.notice', 'm.emote'])

/**
 * Someone else's Matrix HTML, for the renderer's typed reader (rich-text/matrix-html.ts): only
 * text messages whose `format` is exactly `org.matrix.custom.html`, from the content they show
 * now, within the people's size bound. Too large means the plain `body`, as before.
 */
function personFormattedBody(content: Record<string, unknown>): string | undefined {
  const html = content.formatted_body

  if (
    content.format !== 'org.matrix.custom.html' ||
    typeof html !== 'string' ||
    html.trim() === '' ||
    typeof content.msgtype !== 'string' ||
    !FORMATTED_TEXT_MSGTYPES.has(content.msgtype)
  ) {
    return undefined
  }

  return withinPersonHtmlLimit(html) ? html : undefined
}

/**
 * Shared Bot API event validation used across transcript projection, link previews, and OS
 * notifications: validates any replacement's sender, `m.replace` relation and encryption state via
 * `shownContent`, validates v1 metadata including `formatted_body`, and reads `io.atum.bot_api.rich`
 * only when neither the original event nor its replacement was encrypted.
 */
export function parseMatrixBotApiEvent(
  event: MatrixEvent,
  ownUserId: string | null | undefined,
  room?: Room
): {
  original: Record<string, unknown>
  shown: Shown
  botApi: MatrixBotApiMessage | undefined
  botApiClaimed: boolean
} {
  const original = event.getOriginalContent()
  const shown = shownContent(event, room)
  const sender = event.getSender()
  const own = Boolean(ownUserId && sender === ownUserId)

  const botApiClaimed =
    !own &&
    isOfficialAppBotUser(sender) &&
    [original, shown.content].some(
      value => value && typeof value === 'object' && BOT_API_EVENT_KEYS.some(key => key in value)
    )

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

/**
 * A message's reactions: one count per person per key, whatever their apps sent (a second
 * identical reaction, or one still being taken back, never counts twice), most used first.
 */
export function matrixReactions(
  room: Room | undefined,
  eventId: string,
  ownUserId: string | null,
  ignored: ReadonlySet<string>
): MatrixReaction[] | undefined {
  const annotations = room?.relations
    .getChildEventsForEvent(eventId, RelationType.Annotation, EventType.Reaction)
    ?.getSortedAnnotationsByKey()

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

      if (
        !sender ||
        ignored.has(sender) ||
        reaction.isRedacted() ||
        reaction.localRedactionEvent() ||
        reaction.status === EventStatus.CANCELLED ||
        reaction.status === EventStatus.NOT_SENT
      ) {
        continue
      }

      senders.add(sender)
    }

    if (senders.size > 0) {
      reactions.push({
        key,
        count: senders.size,
        own: Boolean(ownUserId && senders.has(ownUserId)),
        senders: [...senders].slice(0, REACTION_SENDERS_MAX)
      })
    }
  }

  // Stable: equal counts keep the order people first reacted in.
  return reactions.length ? reactions.sort((left, right) => right.count - left.count) : undefined
}

function voiceTranscriptEnvelope(
  event: MatrixEvent,
  targetRoomId: string | undefined,
  ignored: ReadonlySet<string>
): Record<string, unknown> | undefined {
  if (
    event.isRedacted() ||
    Boolean(event.localRedactionEvent()) ||
    event.isDecryptionFailure() ||
    event.status === EventStatus.CANCELLED ||
    event.status === EventStatus.NOT_SENT
  ) {
    return undefined
  }

  const sender = event.getSender()

  if (sender && ignored.has(sender)) {
    return undefined
  }

  const eventRoomId = event.getRoomId()

  if (targetRoomId && eventRoomId && eventRoomId !== targetRoomId) {
    return undefined
  }

  const original = event.getOriginalContent()

  if (!isVoiceTranscriptNoticeContent(original) || event.isRelation(RelationType.Replace) || event.isRelation(RelationType.Thread)) {
    return undefined
  }

  // Preserve extra envelope fields for the contract's recursive forbidden-key check.
  // Use the original decrypted content, never the SDK's effective (edited) content.
  const stateKey = event.getStateKey()
  return {
    ...event.event,
    type: event.getType(),
    ...(stateKey !== undefined ? { state_key: stateKey } : {}),
    content: original
  }
}

function collectRoomTimelineEvents(room: Room | undefined): MatrixEvent[] {
  if (!room) {
    return []
  }

  const sets = typeof room.getTimelineSets === 'function' ? room.getTimelineSets() : undefined

  if (sets?.length) {
    return sets.flatMap(set => set.getTimelines().flatMap(timeline => timeline.getEvents()))
  }

  return room.getLiveTimeline?.().getEvents() ?? []
}

function collectReferenceRelationEvents(room: Room | undefined, targetEventId: string): MatrixEvent[] {
  if (!room?.relations || !targetEventId.startsWith('$')) {
    return []
  }

  const messageRefs =
    room.relations
      .getChildEventsForEvent(targetEventId, RelationType.Reference, EventType.RoomMessage)
      ?.getRelations() ?? []
  const encryptedRefs =
    room.relations
      .getChildEventsForEvent(targetEventId, RelationType.Reference, EventType.RoomMessageEncrypted)
      ?.getRelations() ?? []

  return [...messageRefs, ...encryptedRefs]
}

/**
 * Room-wide `atum.voice-transcript/1` index folding both the loaded timeline
 * (including late-decrypted events projected via `projectEvent`) and the SDK's
 * `m.reference` relations index.
 */
export function indexMatrixVoiceTranscripts(
  room: Room | undefined,
  ignored: ReadonlySet<string>,
  options?: {
    events?: readonly MatrixEvent[]
    projectEvent?: (event: MatrixEvent) => MatrixEvent
  }
): Map<string, MatrixVoiceTranscript> {
  const project = options?.projectEvent
  const seen = new Set<MatrixEvent>()
  const envelopes: Record<string, unknown>[] = []
  const targetRoomId = room?.roomId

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
  }

  const audioIds = new Set<string>()
  const scanEvents = (list: readonly MatrixEvent[]) => {
    for (const raw of list) {
      visit(raw)

      const projected = project ? project(raw) : raw
      const id = projected.getId()

      if (
        id?.startsWith('$') &&
        !projected.isDecryptionFailure() &&
        !projected.isRedacted() &&
        !projected.localRedactionEvent() &&
        projected.getType() === EventType.RoomMessage &&
        projected.getOriginalContent().msgtype === MsgType.Audio
      ) {
        audioIds.add(id)
      }
    }
  }

  if (options?.events) {
    scanEvents(options.events)
  }

  scanEvents(collectRoomTimelineEvents(room))

  for (const audioId of audioIds) {
    for (const rel of collectReferenceRelationEvents(room, audioId)) {
      visit(rel)
    }
  }

  return indexWinningVoiceTranscripts(envelopes)
}

function resolveMatrixVoiceTranscriptForEvent(
  event: MatrixEvent,
  room: Room | undefined,
  ignored: ReadonlySet<string>,
  projectEvent?: (event: MatrixEvent) => MatrixEvent
): MatrixVoiceTranscript | undefined {
  const id = event.getId()

  if (!id?.startsWith('$')) {
    return undefined
  }

  const targetRoomId = room?.roomId ?? event.getRoomId()
  const seen = new Set<MatrixEvent>()
  const envelopes: Record<string, unknown>[] = []

  const visit = (raw: MatrixEvent) => {
    const projected = projectEvent ? projectEvent(raw) : raw

    if (seen.has(projected)) {
      return
    }

    seen.add(projected)

    const envelope = voiceTranscriptEnvelope(projected, targetRoomId, ignored)

    if (envelope) {
      envelopes.push(envelope)
    }
  }

  for (const rel of collectReferenceRelationEvents(room, id)) {
    visit(rel)
  }

  for (const timelineEvent of collectRoomTimelineEvents(room)) {
    visit(timelineEvent)
  }

  const winner = selectWinningVoiceTranscript(envelopes, { targetEventId: id })

  return winner ? toMatrixVoiceTranscript(winner) : undefined
}

/**
 * Display projection of one timeline event. Markers are correlation, never authority.
 *
 * `plainConfirmed`: the SDK's decision for this room by the crypto store as well as the synced
 * state (plain-room.ts `confirmedPlainRoom`, computed asynchronously and passed in). A plain media
 * URL shows as a file only with it; until it is known the room counts as encrypted.
 */
function eventTransactionId(event: MatrixEvent, own: boolean): string | undefined {
  if (!own) {
    return undefined
  }

  return (
    sanitizeMatrixEventTransactionId(event.getTxnId()) ??
    sanitizeMatrixEventTransactionId(event.getUnsigned()?.transaction_id)
  )
}

export function matrixMessage(
  event: MatrixEvent,
  ownUserId: string | null,
  ignored: ReadonlySet<string>,
  room?: Room,
  petLive = false,
  plainConfirmed = false,
  groupThreads = false,
  voiceTranscripts?: ReadonlyMap<string, MatrixVoiceTranscript>
): MatrixMessage | null {
  if (ignored.has(event.getSender() ?? '')) {
    return null
  }

  // An edit is not a message of its own: it changes the one it replaces (below), as a
  // reaction decorates one. Neither ever shows as a bubble, even unreadable.
  if (event.isRelation(RelationType.Replace) || isVoiceTranscriptEvent(event)) {
    return null
  }

  const deleted = event.isRedacted() || Boolean(event.localRedactionEvent())

  if (deleted) {
    // A deleted message keeps its place as one quiet line. Once deleted, an encrypted event
    // no longer says what it was, but reactions and redactions are never encrypted: an
    // encrypted event that was deleted was a message.
    if (event.getType() !== EventType.RoomMessage && event.getType() !== EventType.Sticker &&
      !M_POLL_START.matches(event.getType()) && event.getWireType() !== EventType.RoomMessageEncrypted) {
      return null
    }

    const own = event.getSender() === ownUserId
    const transactionId = eventTransactionId(event, own)

    return {
      id: event.getId() ?? '',
      sender: event.getSender() ?? '',
      body: '',
      timestamp: event.getTs(),
      own,
      encrypted: event.isEncrypted(),
      decryptionFailed: false,
      pending: false,
      failed: false,
      ...(transactionId ? { transactionId } : {}),
      attachment: false,
      redacted: true,
      ...(removedWorkingLine(event) ? { transientRemoved: true as const } : {})
    }
  }

  const failed = event.isDecryptionFailure()

  const eventType = event.getType()
  if (eventType !== EventType.RoomMessage && eventType !== EventType.Sticker && !M_POLL_START.matches(eventType) && !failed) {
    return null
  }

  // Markers and relations come from the message as first sent; only what it shows follows
  // its sender's latest edit.
  const original = event.getOriginalContent()

  if (!failed && eventType === EventType.RoomMessage && isWorkLearningProtocolEvent(original)) {
    return null
  }
  const parsedBotApi = failed ? undefined : parseMatrixBotApiEvent(event, ownUserId, room)
  const { content, edited, editedAt, replacementId } = parsedBotApi
    ? parsedBotApi.shown
    : { content: original, edited: false, editedAt: undefined, replacementId: undefined }
  const mentions = failed ? undefined : matrixMentionProjection(content['m.mentions'])
  const privateCosGreeting = failed ? undefined : privateCosGreetingLinks(event, content, room)
  // Versioned bot-api presentation metadata is read from a bot's own event only. The renderer
  // rechecks the sender against the signed catalog before it draws a photo or formatted text; a
  // human or any other member carrying the key never becomes bot UI.
  const botApi = parsedBotApi?.botApi
  const botApiClaimed = parsedBotApi?.botApiClaimed ?? false
  // A handed-off question's marker correlates too: its sending Mac shows it once.
  const turn = failed ? undefined : matrixTurnMarker(original)
  const relation = relationOf(event)
  const resultFor = matrixReplyRoot(original) ?? (relation ? matrixReplyRoot({ 'm.relates_to': relation }) : undefined)

  // Old assistant results used the thread relation for flat answers. Keep them in the main chat.
  const standardThread =
    !failed && relation?.rel_type === 'm.thread' && typeof relation.event_id === 'string' && !original['io.atum.result']

  const thread = standardThread &&
    (groupThreads || [MATRIX_COMPANY_CHANNEL_TYPE, MATRIX_COMPANY_CONVERSATION_TYPE].includes(room?.getType() ?? ''))
  const threadRootId = thread ? (relation.event_id as string) : undefined
  const threadReply = thread ? record(relation?.['m.in_reply_to']) : undefined
  const replyTo = thread
    ? relation.is_falling_back !== true && typeof threadReply?.event_id === 'string' ? threadReply.event_id : undefined
    : resultFor

  // A protected company reference is never Matrix media. Its marker opts out of
  // ordinary attachment handling even when malformed, so a marker plus mxc URL or
  // encrypted descriptor cannot downgrade into a downloadable Matrix file.
  const binding = companyChannelBinding(room)

  const protectedFile = !failed
    ? binding
      ? matrixCompanyFileContent(original, {
          companyId: binding.companyId,
          target: binding.target.kind === 'channel'
            ? { kind: 'channel', channelId: binding.target.channelId }
            : { kind: 'conversation', conversationId: binding.target.conversationId }
        })
      : Object.hasOwn(original, MATRIX_COMPANY_FILE)
        ? null
        : undefined
    : undefined

  // An encrypted descriptor (`file`), or a plain mxc URL only for a plain event in a room without
  // encryption (0.20 chats; what phones and Element X send there), by its synced state and its
  // crypto store both. Plain media in an encrypted room is never shown as a file (no downgrade).
  const poll = failed ? undefined : matrixPollView(event, ownUserId, room)
  if (eventType && M_POLL_START.matches(eventType) && !poll) {
    return null
  }
  const plainMedia =
    room !== undefined &&
    plainRoom(room) &&
    plainConfirmed &&
    !event.isEncrypted()
  const rich = failed || !eventType ? undefined : matrixRichMedia(eventType, original, { plain: plainMedia })
  const file =
    protectedFile !== undefined
      ? Boolean(protectedFile)
      : !failed &&
        (matrixAttachmentMsgtype(original.msgtype) ||
          rich?.kind === 'video' ||
          rich?.kind === 'voice' ||
          rich?.kind === 'sticker') &&
        (Boolean(original.file) || (plainMedia && typeof original.url === 'string'))

  const size = file ? attachmentSize(original.info) : undefined
  const id = event.getId() ?? ''
  const voiceTranscript =
    !failed &&
    eventType === EventType.RoomMessage &&
    original.msgtype === MsgType.Audio &&
    !event.isState() &&
    (!room || event.getRoomId() === room.roomId) &&
    relation?.rel_type !== RelationType.Thread &&
    record(original['m.relates_to'])?.rel_type !== RelationType.Thread &&
    (!event.threadRootId || event.isThreadRoot) &&
    id.startsWith('$')
      ? voiceTranscripts
        ? voiceTranscripts.get(id)
        : resolveMatrixVoiceTranscriptForEvent(event, room, ignored)
      : undefined
  const reactions = id.startsWith('$') ? matrixReactions(room, id, ownUserId, ignored) : undefined
  const own = event.getSender() === ownUserId
  const transactionId = eventTransactionId(event, own)
  const cloud = record(content['io.atum.result'])

  const cloudStatus =
    !failed && !own && content.msgtype === 'm.notice' && cloud && isMatrixAgentStatusCode(cloud.status)
      ? {
          code: cloud.status,
          ...(cloud.status === 'resuming_on_device' && validStopEvent(cloud.stopEvent)
            ? { stopEvent: cloud.stopEvent }
            : {})
        }
      : undefined

  // A check-in's card: only a scheduled post (its cron marker) that carries a valid nudge.
  const checkIn =
    !failed && !own && original[MATRIX_CRON_KEY]
      ? parseMatrixCheckInNudge(original[MATRIX_CHECK_IN_NUDGE_KEY])
      : undefined

  const petCommands = !failed && !edited ? parseMatrixPetReply(original) : undefined

  // A content claiming the company profile (agent-turns/1.6) is read only as company presentation,
  // never as a personal marker: dispatch is by exact profile and scope.
  const companyClaimed = !failed && matrixCompanyPresentationClaimed(content)
  const company = companyClaimed && !own ? companyPresentationOf(event, original, content, edited, room) : undefined

  // The agent's one progress line (agent-turns/1.3, or 1.6 for a company agent), from its latest
  // content. Only the agent itself can edit it, so a stranger's copy of the marker is never read as one.
  const progress =
    !failed && !own && content.msgtype === 'm.notice'
      ? companyClaimed
        ? company?.stream === 'progress' ? company.progress : undefined
        : matrixProgressMarker(content)
      : undefined
  if (progress && 'schedule' in progress && progress.schedule && edited) {
    const originalSchedule = matrixProgressMarker(original)?.schedule
    if (originalSchedule?.job !== progress.schedule.job || originalSchedule.execution !== progress.schedule.execution) {
      delete progress.schedule
    }
  }

  // Its descriptor (agent-turns/1.5 A12), a sibling of the marker in the same latest content.
  const presentation = progress ? matrixProgressPresentation(content, progress) : undefined

  // The agent's interim remark (agent-turns/1.4, or 1.6): a real message that is not the answer.
  const interim = !failed && !own && (companyClaimed ? company?.stream === 'interim' : matrixInterimMarker(content))

  // The agent's fallback notice (agent-turns/1.7): it marks the answer it replies to, never shown itself.
  const subscriptionFallback = !failed && !own ? matrixSubscriptionFallback(original) : undefined

  // Only a final answer as it was first sent, that the server holds: never an echo, edit, forward, progress or remark.
  const servedOn =
    !failed && !own && turn && resultFor?.startsWith('$') && resultFor.length > 1 &&
    relation && Object.keys(relation).length === 1 && record(relation['m.in_reply_to']) &&
    Object.keys(record(relation['m.in_reply_to']) ?? {}).length === 1 &&
    original.msgtype === 'm.text' && typeof original.body === 'string' && original.body.trim() &&
    original['m.new_content'] === undefined &&
    Object.keys(original).every(key => !key.startsWith('io.atum.') ||
      ['io.atum.served', 'io.atum.turn', 'io.atum.provenance', 'io.atum.pet'].includes(key)) &&
    eventType === EventType.RoomMessage && event.status === null && id.startsWith('$') && !edited &&
    !event.replacingEvent() && !progress && !interim && !companyClaimed && !botApiClaimed &&
    original[MATRIX_FORWARDED_KEY] === undefined
      ? matrixServedDevice(original)
      : undefined

  // The once-per-conversation Google switch line (S2): drawn as one quiet line, not a bubble.
  const googleSwitch = !failed && !own && !subscriptionFallback ? matrixGoogleRouteSwitch(original) : undefined
  // Structured Work consent prompt (`work_consent_required`): surfaced only in owner-private assistant DMs.
  const workConsentRequired =
    !failed && !own && !subscriptionFallback && !googleSwitch ? parseWorkConsentRequiredNotice(original) : undefined
  // A catalog bot's HTML is read only through its authorized Bot API envelope, a company line or
  // the Chief of Staff greeting through their own projections; everyone else's through the
  // renderer's typed Matrix HTML reader.
  const formattedBody =
    !failed && !own && !botApiClaimed && !isOfficialAppBotUser(event.getSender()) && !companyClaimed &&
    !progress && !privateCosGreeting && !poll && !file
      ? personFormattedBody(content)
      : undefined

  return {
    id,
    sender: event.getSender() ?? '',
    body: poll?.question ?? (typeof content.body === 'string' && !failed ? content.body : ''),
    timestamp: event.getTs(),
    own,
    encrypted: event.isEncrypted(),
    decryptionFailed: failed,
    ...(failed ? { decryptionReason: matrixDecryptionReason(event.decryptionFailureReason) } : {}),
    pending: event.status === 'sending' || event.status === 'queued' || event.status === 'encrypting',
    failed: event.status === 'not_sent',
    // Sent: the server has it (its own event ID) and nothing about it is still in flight.
    ...(own && event.status === null && id.startsWith('$') ? { sent: true as const } : {}),
    ...(transactionId ? { transactionId } : {}),
    // Keep the ordinary file projection too. The renderer prefers an authenticated bot-api
    // photo, but can fall back to this card when catalog/device authorization is unavailable.
    attachment: file,
    ...(rich && (rich.kind === 'location' || file && !protectedFile) ? { rich } : {}),
    ...(poll ? { rich: { kind: 'poll' as const, poll } } : {}),
    ...(voiceTranscript ? { voiceTranscript } : {}),
    ...(protectedFile ? { companyFile: true as const } : {}),
    ...(size !== undefined ? { attachmentSize: size } : {}),
    ...(!failed && replyTo ? { replyTo } : {}),
    ...(mentions ? { mentions } : {}),
    ...(privateCosGreeting ?? {}),
    ...(formattedBody ? { formattedBody } : {}),
    // Current answers are ordinary rich replies carrying `io.atum.result`; a question that
    // replies to something is never an answer, even with its turn marker.
    ...((original['io.atum.result'] || (turn && !own)) && resultFor ? { resultFor } : {}),
    ...(turn ? { turn } : {}),
    // A progress line is edited by design: it never reads "(đã sửa)".
    ...(edited && !progress ? { edited: true, editedAt } : {}),
    ...(replacementId ? { editEventId: replacementId } : {}),
    ...(progress ? { progress } : {}),
    ...(presentation ? { presentation } : {}),
    ...(interim ? { interim: true as const } : {}),
    ...(company ? { company: { ...company.identity, revisedAt: editedAt ?? event.getTs() } } : {}),
    ...(subscriptionFallback ? { subscriptionFallback } : {}),
    ...(servedOn ? { servedOn } : {}),
    ...(googleSwitch ? { googleSwitch } : {}),
    ...(workConsentRequired ? { workConsentRequired } : {}),
    ...(!failed && original[MATRIX_FORWARDED_KEY] === true ? { forwarded: true as const } : {}),
    ...(!failed && isWorkQuestionRequest(original) ? { askedFromWork: true as const } : {}),
    ...(thread ? { thread: true, threadRootId } : {}),
    ...(standardThread ? { inThread: true as const } : {}),
    ...(standardThread && !thread && own ? { flatThreadRootId: relation.event_id as string } : {}),
    ...(!failed && original.msgtype === 'm.notice' ? { notice: true } : {}),
    ...(reactions ? { reactions } : {}),
    ...(checkIn ? { checkIn } : {}),
    ...(cloudStatus ? { cloudStatus } : {}),
    ...(petCommands ? { petIntents: { commands: petCommands, live: petLive } } : {}),
    ...(botApi ? { botApi } : {}),
    ...(botApiClaimed ? { botApiClaimed: true as const } : {})
  }
}
