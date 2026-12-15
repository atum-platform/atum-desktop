import {
  Direction,
  type EventTimeline,
  EventType,
  type IEvent,
  type MatrixClient,
  type MatrixEvent,
  MsgType,
  NotificationCountType,
  ReceiptType,
  RelationType,
  type Room,
  THREAD_RELATION_TYPE,
  threadIdForReceipt
} from 'matrix-js-sdk'

import type { MatrixCompanyThread, MatrixMessage, MatrixRoom, MatrixThread } from '../../shared/matrix'
import { MATRIX_COMPANY_CHANNEL_TYPE, MATRIX_COMPANY_CONVERSATION_TYPE } from '../../shared/matrix-company-channel-room'

import { matrixEventThreadRoot } from './attention'
import { matrixThreadRoom, matrixThreadRoomKind } from './thread-room'
import { isVoiceTranscriptEvent, visibleNotificationCounts } from './voice-transcript-events'

/**
 * Backward pagination with `timelineSupport: true` can splice the live timeline onto an earlier
 * retained timeline via `setNeighbouringTimeline(prev, Direction.Backward)`. Return the oldest
 * timeline in that contiguous chain so pagination tokens and further backward fetches keep following it.
 */
export function matrixBackwardTimeline(timeline: EventTimeline): EventTimeline {
  let cursor = timeline
  const seen = new Set<EventTimeline>([cursor])

  while (typeof cursor.getNeighbouringTimeline === 'function') {
    const previous = cursor.getNeighbouringTimeline(Direction.Backward)

    if (!previous || seen.has(previous)) {
      break
    }

    seen.add(previous)
    cursor = previous
  }

  return cursor
}

/**
 * Events across `timeline` and any contiguous backward neighbours spliced onto it after
 * bridging a limited sync gap. Returns `timeline.getEvents()` directly in the common case
 * with no backward neighbour.
 */
export function matrixContiguousTimelineEvents(timeline: EventTimeline): MatrixEvent[] {
  if (typeof timeline.getNeighbouringTimeline !== 'function' || !timeline.getNeighbouringTimeline(Direction.Backward)) {
    return timeline.getEvents()
  }

  const chain: EventTimeline[] = [timeline]
  const seen = new Set<EventTimeline>([timeline])
  let cursor = timeline

  while (typeof cursor.getNeighbouringTimeline === 'function') {
    const previous = cursor.getNeighbouringTimeline(Direction.Backward)

    if (!previous || seen.has(previous)) {
      break
    }

    seen.add(previous)
    chain.push(previous)
    cursor = previous
  }

  return chain.reverse().flatMap(part => part.getEvents())
}

/** Threads stay on their own timeline. Flat rooms still surface loaded replies as before. */
export function matrixRoomTimelineEvents(
  room: Room,
  timeline: EventTimeline = room.getLiveTimeline(),
  events: MatrixEvent[] = matrixContiguousTimelineEvents(timeline),
  directRooms?: ReadonlySet<string>
): MatrixEvent[] {
  const kind = matrixThreadRoomKind(room, directRooms)

  if (events.length === 0 || kind === 'team') {
    return events
  }

  if (kind === 'group') {
    // Old assistant results used the thread relation for ordinary answers.
    events = events.filter(event => event.isThreadRoot || !event.threadRootId || legacyAssistantReply(event))
  }

  if (events.length === 0) {return events}

  const threads = room.getThreads()
  if (threads.length === 0) {return events}

  const oldest = events[0]!.getTs()
  const newest = timeline === room.getLiveTimeline() ? Infinity : (events.at(-1)?.getTs() ?? 0)
  const ids = new Set(events.flatMap(event => event.getId() ? [event.getId()!] : []))
  const threadEvents = threads
    .flatMap(thread => thread.events)
    .filter(event => {
      const id = event.getId()
      const eligible =
        (kind !== 'group' || legacyAssistantReply(event)) &&
        event.getTs() >= oldest &&
        event.getTs() <= newest &&
        (!id || !ids.has(id))

      if (eligible && id) {
        ids.add(id)
      }

      return eligible
    })
    .sort((left, right) => left.getTs() - right.getTs())

  if (threadEvents.length === 0) {return events}

  // Insert thread rows by time without sorting the SDK's main window. Its order is
  // authoritative, especially for chronological pending local echoes that can be out of time.
  const merged: MatrixEvent[] = []
  let threadIndex = 0

  for (const event of events) {
    while (threadEvents[threadIndex] && threadEvents[threadIndex]!.getTs() < event.getTs()) {
      merged.push(threadEvents[threadIndex]!)
      threadIndex++
    }

    merged.push(event)
  }

  return merged.concat(threadEvents.slice(threadIndex))
}

function legacyAssistantReply(event: MatrixEvent): boolean {
  return Boolean(event.getOriginalContent()['io.atum.result'])
}

/** Per-user room account data. It changes attention, never channel access. */
export const MATRIX_THREAD_ATTENTION = 'io.atum.thread_attention.v1'
export const MATRIX_THREADS_MAX = 100
export const MATRIX_THREAD_REPLIES_MAX = 100
/** The renderer never retains more company threads than the inbox can page through. */
export const MATRIX_COMPANY_THREADS_MAX = 200
const MATRIX_THREAD_PREFERENCES_MAX = 1_000

const EVENT_ID = /^\$.{1,1023}$/u

interface ThreadAttention {
  followed: Set<string>
  unfollowed: Set<string>
}

interface FocusedThread {
  rootId: string
  events: readonly MatrixEvent[]
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function ids(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.length > MATRIX_THREAD_PREFERENCES_MAX || !value.every(validThreadRootId)) {
    return undefined
  }

  const unique = [...new Set(value)]

  return unique.length === value.length ? unique : undefined
}

export function validThreadRootId(value: unknown): value is string {
  return typeof value === 'string' && EVENT_ID.test(value)
}

/** Malformed preference data fails closed to defaults; it never hides a thread or grants access. */
export function matrixThreadAttention(room: Room): ThreadAttention {
  return parseThreadAttention(room.getAccountData(MATRIX_THREAD_ATTENTION)?.getContent())
}

function parseThreadAttention(content: unknown): ThreadAttention {
  const value = record(content)

  if (!value || Object.keys(value).sort().join(',') !== 'followed,unfollowed,v' || value.v !== 1) {
    return { followed: new Set(), unfollowed: new Set() }
  }

  const followed = ids(value.followed)
  const unfollowed = ids(value.unfollowed)

  if (!followed || !unfollowed || followed.some(id => unfollowed.includes(id))) {
    return { followed: new Set(), unfollowed: new Set() }
  }

  return { followed: new Set(followed), unfollowed: new Set(unfollowed) }
}

function requireServerMessage(room: Room, eventId: string): MatrixEvent {
  const event = room.findEventById(eventId)

  if (
    !validThreadRootId(eventId) ||
    !event ||
    event.getId() !== eventId ||
    event.getRoomId() !== room.roomId ||
    event.status != null ||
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

function requireThreadRoom(room: Room, writable = false): void {
  if (!matrixThreadRoom(room) ||
    room.getMyMembership() !== 'join' || writable && !room.maySendMessage()) {
    throw new Error('matrix_thread_unavailable')
  }
}

function relation(event: MatrixEvent): Record<string, unknown> | undefined {
  return record(event.getWireContent()['m.relates_to']) ?? record(event.getOriginalContent()['m.relates_to'])
}

function requireThreadRoot(room: Room, rootId: string): MatrixEvent {
  const root = requireServerMessage(room, rootId)

  if (relation(root)?.rel_type === RelationType.Thread) {
    throw new Error('matrix_message_changed')
  }

  return root
}

/**
 * Require a server-backed flat thread target. This is deliberately shared by
 * text and protected-file sends: a reply may name its root or an existing
 * direct child of that root, never another thread's child as a new root.
 */
export function requireFlatThreadTarget(room: Room, rootId: string, replyTo = rootId): void {
  requireThreadRoot(room, rootId)
  const target = requireServerMessage(room, replyTo)

  if (replyTo === rootId) {
    return
  }

  const related = relation(target)

  if (related?.rel_type !== RelationType.Thread || related.event_id !== rootId) {
    throw new Error('matrix_message_changed')
  }
}

function responseEventId(value: { event_id?: unknown } | undefined): string {
  if (!validThreadRootId(value?.event_id)) {
    throw new Error('matrix_send_failed')
  }

  return value.event_id
}

function matrixMentions(mentions: readonly string[] | undefined, room = false) {
  const userIds = [...new Set(mentions ?? [])]

  return userIds.length || room ? { 'm.mentions': { user_ids: userIds, ...(room ? { room: true } : {}) } } : {}
}

/** Send one flat standard Matrix thread reply. Nested threads are never created. */
export async function sendMatrixThreadReply(
  client: MatrixClient,
  room: Room,
  body: string,
  rootId: string,
  replyTo?: string,
  mentions?: readonly string[],
  roomMention = false,
  ...transactionId: [transactionId?: string]
): Promise<string> {
  if (!body.trim()) {
    throw new Error('matrix_command_invalid')
  }

  requireThreadRoom(room, true)

  requireFlatThreadTarget(room, rootId, replyTo)

  // Until the first reply creates an SDK Thread, the SDK has no last reply to use as a
  // fallback. Anchor that first fallback to the root. Subsequent sends use the SDK's target.
  const relation = replyTo
    ? { 'm.in_reply_to': { event_id: replyTo } }
    : room.getThread(rootId)
      ? undefined
      : { rel_type: RelationType.Thread, event_id: rootId, is_falling_back: true, 'm.in_reply_to': { event_id: rootId } }

  return responseEventId(
    await client.sendMessage(room.roomId, rootId, {
      msgtype: MsgType.Text,
      body,
      ...(relation ? { 'm.relates_to': relation } : {}),
      ...matrixMentions(mentions, roomMention)
    }, ...transactionId)
  )
}

/** One follow write at a time per room on this device, so a mention and a Follow/Unfollow never overwrite each other. */
const followChains = new WeakMap<Room, Promise<void>>()
/** This device's follow changes that sync has not reflected yet, re-applied on top of every later write. */
const unsyncedFollows = new WeakMap<Room, { rootId: string; followed: boolean }[]>()

export async function setMatrixThreadFollow(
  client: MatrixClient,
  room: Room,
  rootId: string,
  followed: boolean
): Promise<void> {
  requireThreadRoom(room)
  requireThreadRoot(room, rootId)

  // Writes on this device are applied in order, and each one carries this device's earlier changes that sync has not
  // echoed yet, so two mentions, or a mention racing Follow/Unfollow, keep both. Across devices, Matrix room account
  // data stays last-write-wins: an attention preference only, which changes no content access or receipt.
  const write = async () => {
    const synced = matrixThreadAttention(room)
    const yes = new Set(synced.followed)
    const no = new Set(synced.unfollowed)
    const echoed = (change: { rootId: string; followed: boolean }) =>
      change.followed ? synced.followed.has(change.rootId) : synced.unfollowed.has(change.rootId)
    const pending = (unsyncedFollows.get(room) ?? []).filter(change => !echoed(change))

    for (const change of [...pending, { rootId, followed }]) {
      if (change.followed) {
        yes.add(change.rootId)
        no.delete(change.rootId)
      } else {
        no.add(change.rootId)
        yes.delete(change.rootId)
      }
    }

    if (yes.size > MATRIX_THREAD_PREFERENCES_MAX || no.size > MATRIX_THREAD_PREFERENCES_MAX) {
      throw new Error('matrix_thread_limit')
    }

    await client.setRoomAccountData(
      room.roomId,
      MATRIX_THREAD_ATTENTION as never,
      {
        v: 1,
        followed: [...yes].sort(),
        unfollowed: [...no].sort()
      } as never
    )

    unsyncedFollows.set(room, [...pending.filter(change => change.rootId !== rootId), { rootId, followed }].slice(-50))
  }

  const previous = followChains.get(room) ?? Promise.resolve()
  const result = previous.then(write, write)
  followChains.set(room, result.then(() => undefined, () => undefined))

  return result
}

export async function readMatrixThread(client: MatrixClient, room: Room, rootId: string): Promise<void> {
  requireThreadRoom(room)
  requireThreadRoot(room, rootId)
  const thread = room.getThread(rootId)

  // The newest reply this device holds, or the server's own record of the thread's latest reply bundled on its
  // root (an inbox row may know only the root), whichever is newer: a stale local reply never stands in for newer
  // ones. With neither, nothing can be acknowledged: say so, so the row keeps its unread state on every device
  // instead of clearing it locally.
  const held = thread ? [...thread.events]
    .reverse()
    .find(event => event.status == null && event.getId()?.startsWith('$') && threadIdForReceipt(event) === rootId) : undefined

  const bundled = bundledLatestReply(client, room, thread?.rootEvent ?? room.findEventById(rootId), rootId)
  const latest = held && bundled ? (bundled.getTs() > held.getTs() ? bundled : held) : held ?? bundled

  if (!latest) {
    throw new Error('matrix_thread_unavailable')
  }

  // Match the room transcript: clear server unread state across this person's devices
  // without publishing when they read the thread to other members.
  await client.sendReadReceipt(latest, ReceiptType.ReadPrivate)

  thread?.setUnread(NotificationCountType.Total, 0)
  thread?.setUnread(NotificationCountType.Highlight, 0)
}

/**
 * Mentions that arrived while this device was away: an unread mention (after this person's receipt) in a thread
 * they do not follow follows it, as a live one does. A mention already read before an Unfollow stays unfollowed.
 */
export async function followMatrixThreadsOnOfflineMentions(client: MatrixClient, room: Room): Promise<number> {
  const userId = client.getSafeUserId()

  if (matrixThreadRoomKind(room) !== 'team' || room.getMyMembership() !== 'join') {return 0}

  let followed = 0

  for (const thread of room.getThreads()) {
    const mention = [...thread.events].reverse().find(event => event.getSender() !== userId && !event.isRedacted() &&
      mentioned(event, userId) && matrixEventThreadRoot(event) === thread.id)

    if (!mention?.getId() || matrixThreadAttention(room).followed.has(thread.id) ||
      room.hasUserReadEvent(userId, mention.getId()!)) {continue}

    await setMatrixThreadFollow(client, room, thread.id, true)
    followed += 1
  }

  return followed
}

/** The thread's latest reply as the server bundles it on the root (`m.relations` → `m.thread`). */
function bundledLatestReply(client: MatrixClient, room: Room, root: MatrixEvent | undefined, rootId: string): MatrixEvent | undefined {
  const bundle = root?.getServerAggregatedRelation<{ latest_event?: Partial<IEvent> }>(THREAD_RELATION_TYPE.name)
  const raw = bundle?.latest_event

  if (!raw || typeof raw.event_id !== 'string' || !raw.event_id.startsWith('$')) {
    return undefined
  }

  const event = client.getEventMapper()({ ...raw, room_id: room.roomId })

  return threadIdForReceipt(event) === rootId ? event : undefined
}

/**
 * Mattermost follows a thread for you when someone mentions you in it, also after you unfollowed it
 * (an explicit unfollow lasts until the next mention). A reply's mention leaves this device's thread
 * window as it grows, so it is written down when it arrives: the root goes into the followed list
 * of `io.atum.thread_attention.v1`, the same record an explicit Follow writes. Returns whether it wrote.
 */
export async function followMatrixThreadOnMention(client: MatrixClient, room: Room, event: MatrixEvent): Promise<boolean> {
  const userId = client.getSafeUserId()
  const rootId = matrixEventThreadRoot(event)

  if (!rootId || event.getSender() === userId || event.isRedacted() || !mentioned(event, userId) ||
    matrixThreadRoomKind(room) !== 'team' || room.getMyMembership() !== 'join' ||
    matrixThreadAttention(room).followed.has(rootId)) {
    return false
  }

  await setMatrixThreadFollow(client, room, rootId, true)

  return true
}

function mentioned(event: MatrixEvent, userId: string): boolean {
  if (isVoiceTranscriptEvent(event)) {return false}
  const content = event.getOriginalContent()
  const mentions = record(content['m.mentions'])

  return Array.isArray(mentions?.user_ids) && mentions.user_ids.includes(userId)
}

type MatrixSdkThread = ReturnType<Room['getThreads']>[number]

interface CompanyThreadStamp {
  eventCount: number
  highlights: number
  participated: boolean
  lastEventId?: string
  length: number
  replyEventId?: string
  rootEvent?: MatrixEvent
  thread: MatrixSdkThread
  unread: number
}

interface CompanyThreadRoomCache {
  attention: string
  cacheKey: string
  stamps: CompanyThreadStamp[]
  threads: MatrixThread[]
  userId: string
}

const companyThreadRoomCache = new WeakMap<Room, CompanyThreadRoomCache>()

function threadAttentionKey(attention: ThreadAttention): string {
  return `${[...attention.followed].sort().join('\0')}\u0001${[...attention.unfollowed].sort().join('\0')}`
}

function companyThreadStamps(room: Room, threads: readonly MatrixSdkThread[]): CompanyThreadStamp[] {
  return threads.map(thread => ({
    thread,
    rootEvent: thread.rootEvent,
    eventCount: thread.events.length,
    length: thread.length,
    participated: thread.hasCurrentUserParticipated,
    ...(thread.events.at(-1)?.getId() ? { lastEventId: thread.events.at(-1)!.getId()! } : {}),
    ...(thread.replyToEvent?.getId() ? { replyEventId: thread.replyToEvent.getId()! } : {}),
    unread: room.getThreadUnreadNotificationCount(thread.id, NotificationCountType.Total),
    highlights: room.getThreadUnreadNotificationCount(thread.id, NotificationCountType.Highlight)
  }))
}

function sameCompanyThreadStamps(
  left: readonly CompanyThreadStamp[],
  right: readonly CompanyThreadStamp[]
): boolean {
  return left.length === right.length && left.every((stamp, index) => {
    const other = right[index]

    return other?.thread === stamp.thread && other.rootEvent === stamp.rootEvent &&
      other.eventCount === stamp.eventCount && other.length === stamp.length &&
      other.participated === stamp.participated && other.lastEventId === stamp.lastEventId &&
      other.replyEventId === stamp.replyEventId && other.unread === stamp.unread &&
      other.highlights === stamp.highlights
  })
}

function projectMatrixThreads(
  room: Room,
  userId: string,
  project: (event: MatrixEvent) => MatrixMessage | null,
  sdkThreads: readonly Pick<MatrixSdkThread, 'events' | 'hasCurrentUserParticipated' | 'id' | 'length' | 'replyToEvent' | 'rootEvent'>[],
  attention: ThreadAttention,
  group = false,
  focus?: FocusedThread,
  pendingByRoot?: ReadonlyMap<string, readonly MatrixEvent[]>,
  /** The company inbox keeps followed threads past the room's newest-threads cap (up to this many). */
  keepFollowed = 0
): MatrixThread[] {
  const threads = sdkThreads
    .flatMap(thread => {
      const rootEvent = thread.rootEvent ?? room.findEventById(thread.id)
      const root = rootEvent ? project(rootEvent) : null

      if (!root || !validThreadRootId(root.id)) {
        return []
      }

      const pending = pendingByRoot?.get(root.id) ?? []
      const children = thread.events
        .filter(event => event.getId() !== root.id)
      const events = children.filter(event => !isVoiceTranscriptEvent(event) && (!group || !legacyAssistantReply(event)))
        .sort((left, right) => left.getTs() - right.getTs())
      const replyCount = thread.length - (children.length - events.length)
      const focused = focus?.rootId === root.id ? focus.events : undefined

      if (group && replyCount <= 0 && !events.length && !focused && !pending.length) {
        return []
      }
      const replies = (focused ? focused.filter(event => event.getId() !== root.id) : events.slice(-MATRIX_THREAD_REPLIES_MAX))
        .concat(pending)
        .map(event => {
          const message = project(event)

          // Homeservers may redact the relation itself. The SDK thread that supplied this
          // non-root event is still authoritative for its display placement, so keep the
          // tombstone in the thread rather than making the reply count lie.
          return message?.redacted && !message.thread
            ? { ...message, thread: true as const, threadRootId: root.id }
            : message
        })
        .filter((message): message is MatrixMessage => message?.thread === true)
      const { highlights, unreadNotifications } = visibleNotificationCounts(room, userId, children, undefined, root.id)
      const unread = unreadNotifications > 0
      // Mattermost follows a thread for you when you start it, reply in it, or are mentioned in it.
      const automatic =
        thread.hasCurrentUserParticipated ||
        rootEvent?.getSender() === userId ||
        Boolean(rootEvent && mentioned(rootEvent, userId)) ||
        events.some(event => mentioned(event, userId))
      const followed = attention.unfollowed.has(root.id) ? false : attention.followed.has(root.id) || automatic
      const lastReply = thread.replyToEvent
      const lastActivityAt = lastReply && !isVoiceTranscriptEvent(lastReply) && (!group || !legacyAssistantReply(lastReply))
        ? lastReply.getTs()
        : replies.at(-1)?.timestamp ?? root.timestamp
      const participantIds = [...new Set([root.sender, ...replies.map(reply => reply.sender)])].slice(0, 100)

      return [
        { root, replies, participantIds, replyCount: Math.max(replyCount, focused || pending.length ? replies.length : 0),
          lastActivityAt, unread, highlights, followed }
      ]
    })
    .sort((left, right) => right.lastActivityAt - left.lastActivityAt || left.root.id.localeCompare(right.root.id))

  const focusedIndex = focus ? threads.findIndex(thread => thread.root.id === focus.rootId) : -1

  if (keepFollowed > 0) {
    const kept = new Set([...threads.slice(0, MATRIX_THREADS_MAX), ...threads.filter(thread => thread.followed).slice(0, keepFollowed)])

    return threads.filter(thread => kept.has(thread))
  }

  return focusedIndex >= MATRIX_THREADS_MAX
    ? [...threads.slice(0, MATRIX_THREADS_MAX - 1), threads[focusedIndex]!]
    : threads.slice(0, MATRIX_THREADS_MAX)
}

/** Bounded display projection of the room's known server threads. */
export function matrixThreads(
  room: Room,
  userId: string,
  project: (event: MatrixEvent) => MatrixMessage | null,
  focus?: FocusedThread,
  pending: readonly MatrixEvent[] = []
): MatrixThread[] {
  const attention = matrixThreadAttention(room)
  const sdkThreads = room.getThreads()
  const pendingByRoot = new Map<string, MatrixEvent[]>()

  for (const event of pending) {
    const related = relation(event)
    const rootId = related?.rel_type === RelationType.Thread && related.event_id

    if (typeof rootId === 'string' && !legacyAssistantReply(event)) {
      const events = pendingByRoot.get(rootId) ?? []
      events.push(event)
      pendingByRoot.set(rootId, events)
    }
  }

  // The first reply in a thread has no server thread until its send succeeds.
  const pendingOnly = [...pendingByRoot.keys()]
    .filter(id => !room.getThread(id))
    .map(id => ({
      id, events: [], length: 0, hasCurrentUserParticipated: false,
      rootEvent: room.findEventById(id), replyToEvent: null
    }))

  return projectMatrixThreads(room, userId, project, [...sdkThreads, ...pendingOnly], attention,
    matrixThreadRoomKind(room) === 'group', focus, pendingByRoot)
}

function cachedCompanyRoomThreads(
  room: Room,
  userId: string,
  project: (event: MatrixEvent) => MatrixMessage | null,
  cacheKey: string
): MatrixThread[] {
  const sdkThreads = room.getThreads()
  const attention = matrixThreadAttention(room)
  const stamps = companyThreadStamps(room, sdkThreads)
  const attentionKey = threadAttentionKey(attention)
  const previous = companyThreadRoomCache.get(room)

  if (previous?.cacheKey === cacheKey && previous.userId === userId &&
      previous.attention === attentionKey && sameCompanyThreadStamps(previous.stamps, stamps)) {
    return previous.threads
  }

  const threads = projectMatrixThreads(room, userId, project, sdkThreads, attention, false, undefined, undefined,
    MATRIX_COMPANY_FOLLOWED_THREADS_MAX)
  companyThreadRoomCache.set(room, { attention: attentionKey, cacheKey, stamps, threads, userId })

  return threads
}

/**
 * Project one stable company-wide thread list from rooms already present in the SDK. Both the
 * public room projection and the native room must still say `join`; this deliberately performs
 * no pagination or history request and never includes an ordinary personal room.
 */
export function matrixCompanyThreads(
  rooms: readonly MatrixRoom[],
  nativeRoom: (roomId: string) => Room | null,
  userId: string,
  project: (event: MatrixEvent, room: Room) => MatrixMessage | null,
  limit = MATRIX_COMPANY_THREADS_MAX,
  cacheKey = '',
  /** How many followed threads a company keeps: it grows as the person pages older threads (see the continuation). */
  followedBudget: (companyId: string) => number = () => MATRIX_COMPANY_THREADS_MAX
): MatrixCompanyThread[] {
  const capped = Math.max(0, Math.min(Math.floor(limit), MATRIX_COMPANY_THREADS_MAX))
  const threads: MatrixCompanyThread[] = []

  for (const projected of rooms) {
    const binding = projected.companyChannel ?? projected.companyConversation

    if (projected.membership !== 'join' || !binding) {
      continue
    }

    const room = nativeRoom(projected.id)

    if (!room || room.getMyMembership() !== 'join' ||
      ![MATRIX_COMPANY_CHANNEL_TYPE, MATRIX_COMPANY_CONVERSATION_TYPE].includes(room.getType() ?? '')) {
      continue
    }

    threads.push(...cachedCompanyRoomThreads(room, userId, event => project(event, room), cacheKey).map(thread => ({
      ...thread,
      companyId: binding.companyId,
      roomId: projected.id
    })))
  }

  const newestFirst = (left: MatrixCompanyThread, right: MatrixCompanyThread) =>
    right.lastActivityAt - left.lastActivityAt || left.root.id.localeCompare(right.root.id) ||
    left.roomId.localeCompare(right.roomId)

  // Each company keeps its own newest threads, and the threads it follows are kept on their own
  // budget: a busy workspace, or busy unfollowed rooms, never crowd out an older followed thread
  // (Mattermost's Threads view is the followed list).
  const byCompany = new Map<string, MatrixCompanyThread[]>()

  for (const thread of threads.sort(newestFirst)) {
    byCompany.set(thread.companyId, [...byCompany.get(thread.companyId) ?? [], thread])
  }

  return [...byCompany.entries()].flatMap(([companyId, list]) => {
    const followed = Math.max(capped, Math.min(Math.floor(followedBudget(companyId)), MATRIX_COMPANY_FOLLOWED_THREADS_MAX))
    const kept = new Set([...list.slice(0, capped), ...list.filter(thread => thread.followed).slice(0, followed)])

    return list.filter(thread => kept.has(thread))
  }).sort(newestFirst)
}

const threadListsLoaded = new WeakSet<Room>()

/** One older page of a room's thread list per request (Mattermost's Threads view pages as you scroll). */
export const MATRIX_THREAD_LIST_PAGE = 25

/** Rooms paged at once by one "Load older threads": a large company never fans out every room at once. */
export const MATRIX_THREAD_LIST_CONCURRENCY = 4

/** Rooms one "Load older threads" pages at most: the work per click is bounded however many rooms a company has. */
export const MATRIX_THREAD_ROOMS_PER_REQUEST = 8

/** The most followed threads one company keeps in the projection, however far the person pages. */
export const MATRIX_COMPANY_FOLLOWED_THREADS_MAX = 1000

/** How much each page of older threads raises a company's followed budget. */
const FOLLOWED_BUDGET_STEP = 100

/**
 * The Threads view's continuation, per company: which rooms still have older threads and where the next request
 * starts, and how many followed threads the projection keeps for it. Each request pages a bounded slice of rooms
 * (rotating through them), and raises the followed budget so a newly loaded older followed root is reachable.
 */
export function companyThreadContinuation(roomsPerRequest = MATRIX_THREAD_ROOMS_PER_REQUEST) {
  const state = new Map<string, { round: Set<string>; exhausted: Set<string>; pages: number }>()

  return {
    budget(companyId: string): number {
      return MATRIX_COMPANY_THREADS_MAX + (state.get(companyId)?.pages ?? 0) * FOLLOWED_BUDGET_STEP
    },

    /** Forget a company's continuation (another account, or the company left). */
    reset(companyId?: string): void {
      if (companyId) {state.delete(companyId)} else {state.clear()}
    },

    async page(
      companyId: string,
      rooms: readonly Room[],
      load: (room: Room) => Promise<boolean>,
      concurrency = MATRIX_THREAD_LIST_CONCURRENCY
    ): Promise<{ hasMore: boolean }> {
      const held = state.get(companyId) ?? { round: new Set<string>(), exhausted: new Set<string>(), pages: 0 }
      state.set(companyId, held)
      const open = rooms.filter(room => !held.exhausted.has(room.roomId))

      if (open.length === 0) {return { hasMore: false }}

      // Rooms not yet asked in this round first; a new round starts once every open room was asked.
      if (open.every(room => held.round.has(room.roomId))) {held.round.clear()}

      const slice = open.filter(room => !held.round.has(room.roomId)).slice(0, Math.max(1, roomsPerRequest))
      slice.forEach(room => held.round.add(room.roomId))
      const answered = new Map<string, boolean>()

      const result = await loadOlderCompanyMatrixThreads(slice, async room => {
        const more = await load(room)
        answered.set(room.roomId, more)

        return more
      }, concurrency)

      for (const [roomId, more] of answered) {
        if (!more) {held.exhausted.add(roomId)}
      }

      held.pages += 1

      return { hasMore: result.hasMore || open.some(room => !held.exhausted.has(room.roomId) && !answered.has(room.roomId)) }
    }
  }
}

/**
 * Bring older threads of one joined Team Space room into the SDK through the standard `/threads` list:
 * the first call loads the room's thread list, later calls page it backwards. Returns whether the
 * server has more. Content access is the room's own; nothing here widens it.
 *
 * The SDK's list reads are no-ops until the room's thread timeline sets exist, and its one-time
 * `fetchRoomThreads` would then mark the room ready with nothing loaded. So the sets are created
 * first, a room is remembered only after a load that really ran, and a failure is thrown for the
 * caller to retry rather than read as "no more".
 */
export async function loadOlderMatrixThreads(client: MatrixClient, room: Room): Promise<boolean> {
  if (matrixThreadRoomKind(room) !== 'team' || room.getMyMembership() !== 'join') {
    throw new Error('matrix_thread_unavailable')
  }

  // Without server thread support there is no list to page: the synced threads are all there is.
  if (!client.supportsThreads()) {
    return false
  }

  const sets = await room.createThreadsTimelineSets()

  if (!sets) {
    throw new Error('matrix_thread_list_unavailable')
  }

  const timeline = () => sets[0].getLiveTimeline()
  const more = () => Boolean(timeline().getPaginationToken(Direction.Backward))

  // The SDK loads a room's thread list once (a no-op afterwards); later requests page it.
  if (!threadListsLoaded.has(room)) {
    await room.fetchRoomThreads()
    threadListsLoaded.add(room)

    return more()
  }

  if (!more()) {
    return false
  }

  await client.paginateEventTimeline(timeline(), { backwards: true, limit: MATRIX_THREAD_LIST_PAGE })

  return more()
}

/**
 * One "Load older threads" across a company's admitted rooms: a few rooms at a time, each with its
 * own continuation. A room that failed stays pageable (more remain) so the next click retries it;
 * only when every room failed does the request fail as a whole.
 */
export async function loadOlderCompanyMatrixThreads(
  rooms: readonly Room[],
  load: (room: Room) => Promise<boolean>,
  concurrency = MATRIX_THREAD_LIST_CONCURRENCY
): Promise<{ hasMore: boolean }> {
  let next = 0
  let failed = 0
  let more = false

  const worker = async () => {
    while (next < rooms.length) {
      const room = rooms[next++]!

      try {
        more = (await load(room)) || more
      } catch {
        failed += 1
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(Math.max(1, concurrency), rooms.length) }, worker))

  if (rooms.length && failed === rooms.length) {
    throw new Error('matrix_thread_list_unavailable')
  }

  return { hasMore: more || failed > 0 }
}
