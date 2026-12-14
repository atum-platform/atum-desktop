import { EventType, M_POLL_START, type MatrixEvent, MsgType, RelationType, type Room } from 'matrix-js-sdk'

import { MATRIX_ROOM_PREVIEW_MAX, type MatrixRoomPreview } from '../../shared/matrix'
import { matrixCompanyPresentationClaimed } from '../../shared/matrix-company-presentation'
import { matrixProgressMarker } from '../../shared/matrix-progress-marker'
import { isVoiceTranscriptNoticeContent } from '../../shared/matrix-voice-transcript'
import { isWorkLearningProtocolEvent } from '../../shared/work-question'

import { matrixMentionScanText } from './matrix-mentions'
import { companyPresentationOf, removedWorkingLine, shownContent } from './message'
import { isOpaqueMatrixId, matrixPersonName } from './person-name'
import { matrixPollStart } from './poll/model'
import { matrixRoomTimelineEvents } from './threads'

/**
 * What a chat's row in the chat list says about it (launch night, Element's room list): the
 * latest message as one line, and whether messages from others wait unread. Both read only
 * the live timeline the SDK already holds; neither is ever an authority for anything.
 */

/** How far back a row looks for what is still unread. */
const LOOK_BACK = 60

/** A sender's name in a preview, at most. */
const SENDER_MAX = 48

const MEDIA: Partial<Record<string, MatrixRoomPreview['kind']>> = {
  [MsgType.Image]: 'image',
  [MsgType.Video]: 'video',
  [MsgType.Audio]: 'audio'
}

function bounded(text: string, max: number): string {
  const chars = [...text]

  return chars.length <= max ? text : `${chars.slice(0, max - 1).join('').trimEnd()}…`
}

/** A reply's quoted fallback (`> <@who> what they said`, then a blank line) is not its words. */
function withoutReplyFallback(body: string): string {
  const lines = body.split('\n')
  let start = 0

  while (start < lines.length && lines[start]!.startsWith('>')) {
    start++
  }

  return start > 0 && start < lines.length && !lines[start]!.trim() ? lines.slice(start + 1).join('\n') : body
}

/**
 * One line of a message as it reads, without its markdown: an assistant's answer previews as
 * its words, never as `**`, `#`, list bullets, link syntax or code fences.
 */
export function matrixPreviewLine(body: string, max = MATRIX_ROOM_PREVIEW_MAX): string {
  const lines = body
    .replace(/\r\n?/gu, '\n')
    .split('\n')
    // A code fence's markers say nothing; a table's divider row neither.
    .filter(line => !/^\s*(?:```|~~~)/u.test(line) && !/^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/u.test(line))
    .map(line =>
      line
        .replace(/^\s{0,3}#{1,6}\s+/u, '')
        .replace(/^\s*(?:>\s?)+/u, '')
        .replace(/^\s*(?:[-*+]|\d{1,3}[.)])\s+(?:\[[ xX]\]\s+)?/u, '')
        .replace(/\|/gu, ' ')
    )

  const line = lines
    .join(' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/gu, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/gu, '$1')
    .replace(/<(https?:\/\/[^>\s]+)>/gu, '$1')
    .replace(/<\/?[a-z][^>]*>/giu, ' ')
    .replace(/(\*\*|__|~~)(\S(?:.*?\S)?)\1/gu, '$2')
    .replace(/(^|[^\p{L}\p{N}*])\*(\S(?:[^*]*?\S)?)\*(?![\p{L}\p{N}*])/gu, '$1$2')
    .replace(/`+([^`]+)`+/gu, '$1')
    .replace(/\s+/gu, ' ')
    .trim()

  return bounded(line, max)
}

/** The name a room knows a person by, an early readable ID's handle part when they never
 * set one, else nothing (the row then shows the message alone): never an ID (ledger AC8). */
function senderName(room: Room, userId: string): string | undefined {
  const name = matrixPersonName(room.getMember(userId)?.name, userId)
  const known = name ?? (isOpaqueMatrixId(userId) ? undefined : /^@([^:]+):/u.exec(userId)?.[1])

  return known ? bounded(known, SENDER_MAX) : undefined
}

function isHiddenWorkLearningEvent(event: MatrixEvent): boolean {
  return (
    event.getType() === EventType.RoomMessage &&
    !event.isDecryptionFailure() &&
    isWorkLearningProtocolEvent(event.getOriginalContent())
  )
}

function isHiddenVoiceTranscriptEvent(event: MatrixEvent): boolean {
  if (event.isDecryptionFailure() || event.isRedacted() || event.localRedactionEvent()) {
    return false
  }

  return (
    isVoiceTranscriptNoticeContent(event.getOriginalContent()) ||
    isVoiceTranscriptNoticeContent(event.getContent())
  )
}

/** An event a person sees as a message: a room message, a sticker, or one not decrypted (yet,
 * or once deleted, when an encrypted event no longer says what it was). Decrypted, an event
 * is what it says it is: a reaction or a call event is never a message. */
function messageLike(event: MatrixEvent): boolean {
  if (isHiddenWorkLearningEvent(event) || isHiddenVoiceTranscriptEvent(event)) {
    return false
  }

  const type = event.getType()

  return type === EventType.RoomMessage || type === EventType.Sticker || type === EventType.RoomMessageEncrypted || M_POLL_START.matches(type)
}

function previewOf(
  event: MatrixEvent,
  room: Room,
  ownUserId: string,
  ignored: ReadonlySet<string>,
  companyAgent: string | undefined,
  originalOnly = false
): { preview: MatrixRoomPreview; replacementId?: string } | null {
  const sender = event.getSender()
  const original = event.getOriginalContent()
  const relation = original['m.relates_to'] as { rel_type?: unknown; 'm.in_reply_to'?: unknown } | undefined

  // An edit is not a message of its own (the message it changes shows its words), and a
  // reaction only decorates one. Some encrypted events only reveal their relation after decrypting.
  if (!sender || ignored.has(sender) || event.isRelation(RelationType.Replace) ||
      relation?.rel_type === RelationType.Replace || !messageLike(event)) {
    return null
  }

  const own = sender === ownUserId
  const name = own ? undefined : senderName(room, sender)
  const base = { own, ...(name ? { sender: name } : {}), at: event.getTs() }

  if (event.isRedacted() || event.localRedactionEvent()) {
    // An agent's working line, cleared when its turn ended, was never a message: the row keeps
    // the message before it, as the transcript does.
    return removedWorkingLine(event) ? null : { preview: { ...base, kind: 'deleted' } }
  }

  // Not decrypted (yet): Element says "Waiting for this message"; the row says the same.
  if (event.isDecryptionFailure() || event.getType() === EventType.RoomMessageEncrypted) {
    return { preview: { ...base, kind: 'unreadable' } }
  }

  if (event.getType() === EventType.Sticker) {
    return { preview: { ...base, kind: 'sticker' } }
  }

  if (M_POLL_START.matches(event.getType())) {
    const text = matrixPollStart(event)?.question.text
    return text ? { preview: { ...base, kind: 'text', text: matrixPreviewLine(text) } } : null
  }

  const { content, edited, replacementId } = originalOnly ? { content: original, edited: false } : shownContent(event, room)
  // A company-claimed content is read only as company presentation (never as a personal marker), and
  // skips the preview only when the room-local projection admits it and the agent the platform binds to
  // the room (`companyAgent`, never inferred from who is in it) sent it.
  const claimed = matrixCompanyPresentationClaimed(original)

  const companyLine =
    claimed &&
    !own &&
    companyAgent !== undefined &&
    sender === companyAgent &&
    companyPresentationOf(event, original, content, edited, room)?.stream === 'progress'

  // The agent's one progress line (agent-turns/1.3, or a company agent's 1.6 line) is never a chat's
  // preview: the row keeps the last message until the answer arrives.
  if (!own && (claimed ? companyLine : matrixProgressMarker(original) || matrixProgressMarker(content))) {
    return null
  }

  const body = typeof content.body === 'string' ? content.body : ''
  // A photo's or a recording's body is a file name nobody chose: the row names what it is.
  const media = typeof content.msgtype === 'string' ? MEDIA[content.msgtype] : undefined

  if (media) {
    return { preview: { ...base, kind: media }, ...(replacementId ? { replacementId } : {}) }
  }

  if (content.msgtype === MsgType.File) {
    const name = matrixPreviewLine(body)

    return {
      preview: { ...base, kind: 'file', ...(name ? { text: name } : {}) },
      ...(replacementId ? { replacementId } : {})
    }
  }

  const text = matrixPreviewLine(relation?.['m.in_reply_to'] ? withoutReplyFallback(body) : body)

  // A message with no words (an empty body) says nothing worth a row's line.
  return text ? { preview: { ...base, kind: 'text', text }, ...(replacementId ? { replacementId } : {}) } : null
}

export interface MatrixRoomPreviewMatch {
  preview: MatrixRoomPreview
  event: MatrixEvent
  eventId?: string
  sender?: string
  replacementId?: string
  replacement?: MatrixEvent
  original?: MatrixRoomPreview
}

/**
 * The latest message a person would see in this chat, together with its source event.
 * Scans the entire loaded timeline so long bursts of non-previewable tail events (cleared
 * working lines, redactions, reactions, edits, state or hidden protocol events) never drop
 * an already-loaded message preview.
 */
export function matrixRoomPreviewMatch(
  room: Room,
  ownUserId: string,
  ignored: ReadonlySet<string> = new Set(),
  events: MatrixEvent[] = matrixRoomTimelineEvents(room),
  companyAgent?: string,
  projectEvent?: (event: MatrixEvent) => MatrixEvent,
  redacted?: ReadonlySet<string>,
  accept?: (match: MatrixRoomPreviewMatch) => boolean
): MatrixRoomPreviewMatch | undefined {
  for (let index = events.length - 1; index >= 0; index--) {
    const raw = events[index]!
    const event = projectEvent ? projectEvent(raw) : raw
    const eventId = event.getId() ?? raw.getId()
    if (eventId && redacted?.has(eventId)) {
      continue
    }

    let matched = previewOf(event, room, ownUserId, ignored, companyAgent)
    if (matched?.replacementId && redacted?.has(matched.replacementId)) {
      matched = previewOf(event, room, ownUserId, ignored, companyAgent, true)
    }

    if (matched) {
      const { preview, replacementId } = matched
      const sender = event.getSender()
      const replacement = replacementId && (event.replacingEvent()?.getId() === replacementId
        ? event.replacingEvent() ?? undefined
        : room.findEventById?.(replacementId) ?? (eventId
          ? room.relations.getChildEventsForEvent(eventId, RelationType.Replace, EventType.RoomMessage)
            ?.getRelations().find(edit => edit.getId() === replacementId)
          : undefined))
      const original = replacementId ? previewOf(event, room, ownUserId, ignored, companyAgent, true)?.preview : undefined

      const match = {
        preview,
        event,
        ...(eventId ? { eventId } : {}),
        ...(sender ? { sender } : {}),
        ...(replacementId ? { replacementId } : {}),
        ...(replacement ? { replacement } : {}),
        ...(original ? { original } : {})
      }

      if (!accept || accept(match)) {
        return match
      }
    }
  }

  return undefined
}

/**
 * The latest message a person would see in this chat, as its row previews it. `companyAgent` is the
 * company agent the platform binds to this room (a private Chief of Staff room's), when known: only its
 * working lines (agent-turns/1.6) are skipped; without it every company line previews as a message.
 */
export function matrixRoomPreview(
  room: Room,
  ownUserId: string,
  ignored: ReadonlySet<string> = new Set(),
  events: MatrixEvent[] = matrixRoomTimelineEvents(room),
  companyAgent?: string,
  projectEvent?: (event: MatrixEvent) => MatrixEvent
): MatrixRoomPreview | undefined {
  return matrixRoomPreviewMatch(room, ownUserId, ignored, events, companyAgent, projectEvent)?.preview
}

/**
 * Whether anyone has spoken in this chat, from the history this device holds: `started` as soon as
 * any message of either side is there (an answer this device cannot read yet included, a deleted
 * one too, an edit or a reply to one nobody can see), `none` only when the loaded history begins at
 * the room's creation and holds no message, and nothing when the loaded part cannot say (the
 * rest of a long history is not here). The first run asks it once to tell a new account from
 * one that already talks to its assistant; "cannot say" is never read as "new".
 */
export function matrixRoomDialogue(
  room: Room,
  events: MatrixEvent[] = matrixRoomTimelineEvents(room)
): 'started' | 'none' | undefined {
  if (events.some(messageLike)) {
    return 'started'
  }

  return events[0]?.getType() === EventType.RoomCreate ? 'none' : undefined
}

/**
 * Messages from others wait unread, whether or not they notified (Element's "activity": a
 * muted chat still has some). The newest event this account has read — its receipt, public or
 * private, or something it sent after — settles it; anything newer from someone else that a
 * person would see as a message makes the chat unread.
 */
export function matrixRoomUnread(
  room: Room,
  ownUserId: string,
  ignored: ReadonlySet<string> = new Set(),
  events: MatrixEvent[] = matrixRoomTimelineEvents(room),
  projectEvent?: (event: MatrixEvent) => MatrixEvent
): boolean {
  for (let index = events.length - 1; index >= Math.max(0, events.length - LOOK_BACK); index--) {
    const raw = events[index]!
    const event = projectEvent ? projectEvent(raw) : raw
    const id = event.getId() ?? raw.getId()

    if (id && room.hasUserReadEvent(ownUserId, id)) {
      return false
    }

    const sender = event.getSender()

    if (
      sender &&
      sender !== ownUserId &&
      !ignored.has(sender) &&
      messageLike(event) &&
      !event.isRelation(RelationType.Replace) &&
      !event.isRedacted()
    ) {
      return true
    }
  }

  return false
}

/** How far back a muted room's own mentions are looked for: the same loaded tail the unread dot reads. */
export const MATRIX_MUTED_MENTION_LOOK_BACK = 200

const HERE_TOKEN = /(^|[\s([{])@here(?=$|[\s.,!?;:)\]}])/iu

/**
 * Mattermost's muted channel: no alert anywhere and no unread weight, but a message that names this
 * person directly still shows its mention badge ("doesn't appear bold ... unless you're @mentioned in
 * that channel directly"). Matrix's mute (an override with no actions) also removes the server's
 * highlight count, so the badge is counted here from the messages after this account's own receipt.
 * Channel-wide mentions (`m.mentions.room`, and `@here`'s online audience) are ignored, as Mattermost
 * ignores them in a muted channel by default. Display only: nothing is acknowledged or sent.
 */
export function matrixMutedDirectMentions(
  room: Room,
  ownUserId: string,
  ignored: ReadonlySet<string> = new Set(),
  events: MatrixEvent[] = matrixRoomTimelineEvents(room),
  projectEvent?: (event: MatrixEvent) => MatrixEvent
): number {
  let count = 0

  for (let index = events.length - 1; index >= Math.max(0, events.length - MATRIX_MUTED_MENTION_LOOK_BACK); index--) {
    const raw = events[index]!
    const event = projectEvent ? projectEvent(raw) : raw
    const id = event.getId() ?? raw.getId()

    // Each message on its own receipt (the main timeline's or its thread's): a read in one thread
    // never hides a still-unread direct mention elsewhere.
    if (id && room.hasUserReadEvent(ownUserId, id)) {
      continue
    }

    const sender = event.getSender()

    if (!sender || sender === ownUserId || ignored.has(sender) || event.getType() !== EventType.RoomMessage ||
      isHiddenWorkLearningEvent(event) || isHiddenVoiceTranscriptEvent(event) || event.isRelation(RelationType.Replace) || event.isRedacted()) {
      continue
    }

    const { content } = shownContent(event)
    const mentions = content['m.mentions'] as { user_ids?: unknown } | undefined
    const named = Array.isArray(mentions?.user_ids) && mentions.user_ids.includes(ownUserId)
    // `@here` names its online audience in the same list. A message with a live `@here` (not one quoted
    // in code) counts as direct only when it also links this person by name, as the composer's pills do.
    const body = typeof content.body === 'string' ? content.body : ''
    const here = HERE_TOKEN.test(matrixMentionScanText(body))
    const linked = [body, typeof content.formatted_body === 'string' ? content.formatted_body : '']
      .some(text => text.includes(`matrix.to/#/${encodeURIComponent(ownUserId)}`) || text.includes(`matrix.to/#/${ownUserId}`))
    // A client that names this person in plain text (`@localpart` or the full user ID) without a link still names
    // them directly: the `@here` audience in the same list does not hide that.
    const localpart = ownUserId.slice(1).split(':', 1)[0] ?? ''
    const scanned = matrixMentionScanText(body)
    const spelled = scanned.includes(ownUserId) || (localpart.length > 0 &&
      new RegExp(`(^|[\\s([{])@${localpart.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}(?=$|[\\s.,!?;:)\\]}])`, 'iu').test(scanned))

    if (named && (!here || linked || spelled)) {
      count++
    }
  }

  return count
}
