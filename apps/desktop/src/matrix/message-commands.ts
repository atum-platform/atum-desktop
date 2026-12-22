import { EventStatus, EventType, type MatrixClient, type MatrixEvent, Method, MsgType, RelationType, type Room } from 'matrix-js-sdk'

import { APP_PANEL_CONTEXT_CONTENT_KEY, type AppPanelContextContent } from '../../shared/app-panel-context'
import { MATRIX_ASSISTANT_ROOM_TYPE } from '../../shared/matrix-assistant-room'
import { matrixRoomTypingUserIds } from '../../shared/matrix-typing'

import { latestSettledEvent, readThrough } from './read-receipts'

/**
 * Matrix's own message features, as the SDK host sends them (launch night: replies, edits,
 * deletion, reactions, typing and marking a chat unread). Each one is the standard event any
 * Matrix app understands; nothing here invents a format. Every command names its target by
 * room and event, and the target is re-read from this room's own timeline before anything is
 * sent: an id from another room, a local echo or a message that changed meanwhile is refused.
 */

/** The standard unread mark (Matrix 1.12) and the name apps used before it. */
export const MATRIX_MARKED_UNREAD = 'm.marked_unread'
export const MATRIX_MARKED_UNREAD_UNSTABLE = 'com.famedly.marked_unread'

/**
 * Mattermost's "Mark as Unread" return point: the message the person chose, kept in their private
 * room account data so every one of their devices comes back to it. It never rewinds a read receipt
 * (other people's view of what this account read) and it means nothing without the standard unread
 * mark beside it.
 */
export const MATRIX_UNREAD_FROM = 'io.atum.unread_from.v1'

const UNREAD_FROM_EVENT_ID = /^\$.{1,1023}$/u

/** How long the server shows "typing" after one notification, unless it is renewed. */
export const MATRIX_TYPING_TIMEOUT_MS = 30_000

/** Chronological SDK rooms already include their local echoes in the timeline. */
export function matrixPendingEvents(room: Room): MatrixEvent[] | undefined {
  try {
    return room.getPendingEvents()
  } catch {
    return undefined
  }
}

declare module 'matrix-js-sdk' {
  interface RoomAccountDataEvents {
    'm.marked_unread': { unread: boolean }
    'com.famedly.marked_unread': { unread: boolean }
  }
}

/** A message of this room, as the server has it: never a local echo, an edit or a deleted one. */
function serverMessage(room: Room, eventId: string): MatrixEvent {
  const event = room.findEventById(eventId)

  if (
    !event ||
    !eventId.startsWith('$') ||
    event.getId() !== eventId ||
    event.getRoomId() !== room.roomId ||
    event.status !== null ||
    event.getType() !== EventType.RoomMessage ||
    event.isRelation(RelationType.Replace) ||
    event.isRedacted() ||
    event.localRedactionEvent() ||
    event.isDecryptionFailure()
  ) {
    throw new Error('matrix_message_changed')
  }

  return event
}

function eventId(response: { event_id?: unknown } | undefined): string {
  if (typeof response?.event_id !== 'string' || !response.event_id.startsWith('$')) {
    throw new Error('matrix_send_failed')
  }

  return response.event_id
}

/** A text message that answers one of this room's messages (`m.in_reply_to`). */
export async function sendMatrixReply(
  client: MatrixClient,
  room: Room,
  body: string,
  replyTo: string,
  mentions?: readonly string[],
  roomMention = false,
  ...transactionId: [transactionId?: string]
) {
  serverMessage(room, replyTo)

  return eventId(
    await client.sendEvent(room.roomId, EventType.RoomMessage, {
      msgtype: MsgType.Text,
      body,
      'm.relates_to': { 'm.in_reply_to': { event_id: replyTo } },
      ...matrixMentions(mentions, roomMention)
    }, ...transactionId)
  )
}

/** A text message as sent: its words and, when it names anyone, standard intentional mentions
 * (`m.mentions.user_ids`). A message that names nobody carries no mentions at all. */
export function matrixMentions(mentions: readonly string[] | undefined, room = false) {
  const ids = [...new Set(mentions ?? [])]

  return ids.length || room ? { 'm.mentions': { user_ids: ids, ...(room ? { room: true } : {}) } } : {}
}

/** A new top-level text message, with its mentions when it names anyone. */
export async function sendMatrixText(
  client: MatrixClient,
  room: Room,
  body: string,
  mentions?: readonly string[],
  roomMention = false,
  ...transactionId: [transactionId?: string]
) {
  return eventId(
    await client.sendEvent(room.roomId, EventType.RoomMessage, {
      msgtype: MsgType.Text,
      body,
      ...matrixMentions(mentions, roomMention)
    }, ...transactionId)
  )
}

/** A new top-level text message to an app's bot, naming the app page the person had open beside it. */
export async function sendMatrixPanelContextText(
  client: MatrixClient,
  room: Room,
  body: string,
  context: AppPanelContextContent,
  mentions?: readonly string[],
  ...transactionId: [transactionId?: string]
) {
  const content = {
    msgtype: MsgType.Text as const,
    body,
    ...matrixMentions(mentions),
    [APP_PANEL_CONTEXT_CONTENT_KEY]: context
  }

  return eventId(await client.sendEvent(room.roomId, EventType.RoomMessage, content, ...transactionId))
}

/**
 * Your own text message, changed for everyone (`m.replace`). The replacement carries only
 * what the message shows: its markers and its reply stay on the message as first sent.
 */
export async function editMatrixMessage(client: MatrixClient, room: Room, target: string, body: string, options: { savedStatus?: 'saved_to_drive' | 'saved_as_copy'; transactionId?: string } = {}) {
  if (options.savedStatus && !room.findEventById(target)) {
    await client.getEventTimeline(room.getUnfilteredTimelineSet(), target)
  }

  const candidate = room.findEventById(target)

  if (options.savedStatus && candidate) {
    await client.decryptEventIfNeeded(candidate)
  }

  const event = serverMessage(room, target)
  const text = body.trim()

  if (event.getSender() !== client.getSafeUserId() || event.getOriginalContent().msgtype !== MsgType.Text || !text) {
    throw new Error('matrix_message_changed')
  }

  const original = event.getOriginalContent()
  const result = original['io.atum.result']

  if (options.savedStatus && (!['saved_to_drive', 'saved_as_copy'].includes(options.savedStatus) || result?.status !== 'save_unconfirmed')) {
    throw new Error('matrix_message_changed')
  }

  // m.new_content replaces the visible content only; relations stay on the original event.
  const { 'm.relates_to': _relation, ...visible } = original
  const content = options.savedStatus
    ? { ...visible, msgtype: MsgType.Text as const, body: text, 'io.atum.result': { ...result, status: options.savedStatus } }
    : { msgtype: MsgType.Text as const, body: text }

  return eventId(
    await client.sendEvent(room.roomId, EventType.RoomMessage, {
      msgtype: MsgType.Text,
      // What an app without edits shows: the standard fallback.
      body: `* ${text}`,
      'm.new_content': content,
      'm.relates_to': { rel_type: RelationType.Replace, event_id: target }
    }, ...(options.transactionId ? [options.transactionId] as const : [] as const))
  )
}

/** Your own message, deleted for everyone (a standard redaction). */
export async function redactMatrixMessage(client: MatrixClient, room: Room, target: string) {
  const event = room.findEventById(target)

  if (
    !event ||
    !target.startsWith('$') ||
    event.getId() !== target ||
    event.getRoomId() !== room.roomId ||
    event.status !== null ||
    event.getSender() !== client.getSafeUserId() ||
    event.isRedacted() ||
    event.isRelation(RelationType.Replace) ||
    (event.getType() !== EventType.RoomMessage && !event.isDecryptionFailure())
  ) {
    throw new Error('matrix_message_changed')
  }

  await client.redactEvent(room.roomId, target)
}

/** This account's live reactions with one key on one message (normally one; never trusted to be). */
function ownReactions(client: MatrixClient, room: Room, target: string, key: string): MatrixEvent[] {
  const own = client.getSafeUserId()

  const mine = room.relations
    .getChildEventsForEvent(target, RelationType.Annotation, EventType.Reaction)
    ?.getAnnotationsBySender()?.[own]

  return [...(mine ?? [])].filter(
    reaction =>
      reaction.getRelation()?.key === key &&
      !reaction.isRedacted() &&
      !reaction.localRedactionEvent() &&
      reaction.status !== EventStatus.CANCELLED
  )
}

/**
 * Your reaction to a message (`m.annotation`): added once, or taken back. Taking it back
 * removes every reaction of yours with that key, so a double tap anywhere never leaves two.
 */
export async function reactToMatrixMessage(
  client: MatrixClient,
  room: Room,
  target: string,
  key: string,
  reacted: boolean
) {
  serverMessage(room, target)
  const existing = ownReactions(client, room, target, key)

  if (reacted) {
    if (existing.length === 0) {
      await client.sendEvent(room.roomId, EventType.Reaction, {
        'm.relates_to': { rel_type: RelationType.Annotation, event_id: target, key }
      })
    }

    return
  }

  for (const reaction of existing) {
    if (reaction.status === EventStatus.NOT_SENT || reaction.status === EventStatus.QUEUED) {
      client.cancelPendingEvent(reaction)
    } else if (reaction.status === null && reaction.getId()?.startsWith('$')) {
      await client.redactEvent(room.roomId, reaction.getId()!)
    }
  }
}

/** Who is typing in this joined chat now: never you, never someone you ignore. */
export function matrixTyping(room: Room, ownUserId: string, ignored: ReadonlySet<string>): string[] {
  return matrixRoomTypingUserIds(room, ownUserId, ignored)
}

/** Tell the chat you are typing, or stopped. Never in an assistant's room: nobody reads it there. */
export async function sendMatrixTyping(client: MatrixClient, room: Room, typing: boolean) {
  if (room.getType() === MATRIX_ASSISTANT_ROOM_TYPE || room.getMyMembership() !== 'join') {
    return
  }

  await client.sendTyping(room.roomId, typing, MATRIX_TYPING_TIMEOUT_MS)
}

/** The chat's unread mark: the standard name first, else the one apps used before it. */
export function matrixMarkedUnread(room: Room): boolean {
  const stable = room.getAccountData(MATRIX_MARKED_UNREAD)?.getContent()

  if (stable && typeof stable.unread === 'boolean') {
    return stable.unread
  }

  return room.getAccountData(MATRIX_MARKED_UNREAD_UNSTABLE)?.getContent()?.unread === true
}

/** The chosen return point, only while the chat is still marked unread. Malformed data is ignored. */
export function matrixUnreadFrom(room: Room): string | undefined {
  if (!matrixMarkedUnread(room)) {
    return undefined
  }

  const content = room.getAccountData(MATRIX_UNREAD_FROM)?.getContent()
  const eventId = content?.v === 1 ? content.event_id : undefined

  return typeof eventId === 'string' && UNREAD_FROM_EVENT_ID.test(eventId) ? eventId : undefined
}

/**
 * Mark a chat unread from one message on (Mattermost's post menu "Mark as Unread"): the private return
 * point, then the standard unread mark. The message must be a settled server message of this room.
 * No receipt is sent or rewound.
 */
export async function markMatrixRoomUnreadFrom(client: MatrixClient, room: Room, eventId: string) {
  const event = room.findEventById(eventId)

  if (!UNREAD_FROM_EVENT_ID.test(eventId) || !event || event.getId() !== eventId || event.getRoomId() !== room.roomId ||
    event.status !== null || event.getType() !== EventType.RoomMessage || event.isRedacted()) {
    throw new Error('matrix_message_changed')
  }

  await serializedUnread(room, async () => {
    await client.setRoomAccountData(room.roomId, MATRIX_UNREAD_FROM as never, { v: 1, event_id: eventId } as never)
    await client.setRoomAccountData(room.roomId, MATRIX_MARKED_UNREAD, { unread: true })
  })
}

/**
 * The two records (the mark and its return point) are separate Matrix account-data writes: they are not atomic, and
 * another device can write between them. This device at least never interleaves its own writes for a room.
 */
const unreadChains = new WeakMap<Room, Promise<void>>()

function serializedUnread(room: Room, write: () => Promise<void>): Promise<void> {
  const previous = unreadChains.get(room) ?? Promise.resolve()
  const result = previous.then(write, write)
  unreadChains.set(room, result.then(() => undefined, () => undefined))

  return result
}

/**
 * Clears this device made because a chat was opened, by room and the return point it consumed: the SDK tells this
 * visit's own clear (the frozen line stays for the visit) apart from another device's explicit clear (the line goes).
 */
export const matrixLocalUnreadClears = new Map<string, string | undefined>()

/**
 * Where the open chat's "new messages" line stands after sync changed the return point, during one visit:
 * - another device marked it unread at a message: the line moves there;
 * - the point went because this visit opened the chat (`ownClear`): the line stays for the visit (Mattermost);
 * - the point went because another device marked the chat read: the line goes here too.
 */
export function matrixUnreadLineAfterSync({ marked, ownClear, seen, shown }: {
  marked: string | undefined
  seen: string | undefined
  shown: string | undefined
  ownClear: boolean
}): { shown: string | undefined; consumedOwnClear?: true } {
  if (marked && marked !== shown && marked !== seen) {return { shown: marked }}

  if (!marked && seen && shown === seen) {
    return ownClear ? { shown, consumedOwnClear: true } : { shown: undefined }
  }

  return { shown }
}

/** The return point as the server holds it now; `undefined` when unreadable (then nothing is reconciled). */
async function serverUnreadFrom(client: MatrixClient, room: Room): Promise<{ eventId: string | undefined } | undefined> {
  try {
    const raw = await client.http.authedRequest<{ event_id?: unknown } | undefined>(
      Method.Get,
      `/user/${encodeURIComponent(client.getSafeUserId())}/rooms/${encodeURIComponent(room.roomId)}/account_data/${MATRIX_UNREAD_FROM}`
    )

    return { eventId: typeof raw?.event_id === 'string' ? raw.event_id : undefined }
  } catch (error) {
    return (error as { errcode?: string } | null)?.errcode === 'M_NOT_FOUND' ? { eventId: undefined } : undefined
  }
}

/**
 * Mark a chat unread, or read. Read clears the mark under both names (an app reading only the
 * older one would keep it unread). `acknowledge` (Mark as read) also acknowledges the newest
 * message privately, so its unread count clears on every device without changing what other
 * people see; a chat opened on screen leaves that to the read receipts (read-receipts.ts).
 */
/** The return point written now, if any (`undefined` when there is none). */
export function matrixUnreadFromWritten(room: Room): string | undefined {
  const eventId = room.getAccountData(MATRIX_UNREAD_FROM)?.getContent()?.event_id

  return typeof eventId === 'string' ? eventId : undefined
}

/**
 * `consumes` fences a clear made because the chat was opened: it names the return point that visit
 * saw (`undefined` for none). If another device has since marked the chat unread again at another
 * message, nothing is cleared: that newer mark is not this visit's to consume.
 */
export function markMatrixRoomUnread(
  client: MatrixClient,
  room: Room,
  unread: boolean,
  options: { acknowledge?: boolean; consumes?: { eventId: string | undefined } } = {}
): Promise<void> {
  return serializedUnread(room, () => markMatrixRoomUnreadNow(client, room, unread, options))
}

async function markMatrixRoomUnreadNow(
  client: MatrixClient,
  room: Room,
  unread: boolean,
  { acknowledge = true, consumes }: { acknowledge?: boolean; consumes?: { eventId: string | undefined } } = {}
) {
  if (unread) {
    if (typeof room.getAccountData(MATRIX_UNREAD_FROM)?.getContent()?.event_id === 'string') {
      await client.setRoomAccountData(room.roomId, MATRIX_UNREAD_FROM as never, { v: 1 } as never)
    }

    await client.setRoomAccountData(room.roomId, MATRIX_MARKED_UNREAD, { unread: true })

    return
  }

  const fenced = () => consumes !== undefined && matrixUnreadFromWritten(room) !== consumes.eventId

  if (fenced()) {
    return
  }

  if (consumes) {matrixLocalUnreadClears.set(room.roomId, consumes.eventId)}

  if (room.getAccountData(MATRIX_MARKED_UNREAD)?.getContent()?.unread === true) {
    await client.setRoomAccountData(room.roomId, MATRIX_MARKED_UNREAD, { unread: false })
  }

  if (room.getAccountData(MATRIX_MARKED_UNREAD_UNSTABLE)?.getContent()?.unread === true) {
    await client.setRoomAccountData(room.roomId, MATRIX_MARKED_UNREAD_UNSTABLE, { unread: false })
  }

  // The return point goes with the mark: a later plain "Mark as unread" must not reuse an old message.
  // A point another device wrote meanwhile stays (its mark follows it).
  if (matrixUnreadFromWritten(room) !== undefined && !fenced()) {
    await client.setRoomAccountData(room.roomId, MATRIX_UNREAD_FROM as never, { v: 1 } as never)
  }

  // A visit's clear can race a newer Mark as unread from another device that settled between the check above and
  // these writes. The server's return point says so: if it now names another message than the one this visit
  // consumed, that newer mark is put back rather than lost to a stale clear.
  if (consumes && typeof client.http?.authedRequest === 'function') {
    const now = await serverUnreadFrom(client, room)

    if (now?.eventId && now.eventId !== consumes.eventId) {
      await client.setRoomAccountData(room.roomId, MATRIX_MARKED_UNREAD, { unread: true })

      return
    }
  }

  const latest = acknowledge ? latestSettledEvent(room)?.getId() : undefined

  if (latest && !readThrough(room, client.getSafeUserId(), latest)) {
    await client.setRoomReadMarkersHttpRequest(room.roomId, latest, undefined, latest)
  }
}
