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

function backwardTimelineChain(timeline: EventTimeline): EventTimeline[] {
  const chain: EventTimeline[] = [timeline]
  const seen = new Set<EventTimeline>([timeline])
  let cursor = timeline
  while (typeof cursor.getNeighbouringTimeline === 'function') {
    const prev = cursor.getNeighbouringTimeline(Direction.Backward)
    if (!prev || seen.has(prev)) { break }
    seen.add(prev)
    chain.push(prev)
    cursor = prev
  }
  return chain
}

export function matrixBackwardTimeline(timeline: EventTimeline): EventTimeline {
  return backwardTimelineChain(timeline).at(-1)!
}

export function matrixContiguousTimelineEvents(timeline: EventTimeline): MatrixEvent[] {
  const chain = backwardTimelineChain(timeline)
  return chain.length === 1 ? timeline.getEvents() : chain.reverse().flatMap(part => part.getEvents())
}

const legacyAssistantReply = (event: MatrixEvent) => Boolean(event.getOriginalContent()['io.atum.result'])

/** Threads stay on their own timeline. Flat rooms still surface loaded replies. */
export function matrixRoomTimelineEvents(
  room: Room,
  timeline: EventTimeline = room.getLiveTimeline(),
  events: MatrixEvent[] = matrixContiguousTimelineEvents(timeline),
  directRooms?: ReadonlySet<string>
): MatrixEvent[] {
  const kind = matrixThreadRoomKind(room, directRooms)
  if (events.length === 0 || kind === 'team') { return events }
  if (kind === 'group') {
    events = events.filter(ev => ev.isThreadRoot || !ev.threadRootId || legacyAssistantReply(ev))
  }
  if (events.length === 0) { return events }
  const threads = room.getThreads()
  if (threads.length === 0) { return events }

  const oldest = events[0]!.getTs()
  const newest = timeline === room.getLiveTimeline() ? Infinity : (events.at(-1)?.getTs() ?? 0)
  const ids = new Set(events.flatMap(ev => ev.getId() ? [ev.getId()!] : []))
  const threadEvents = threads
    .flatMap(thread => thread.events)
    .filter(ev => {
      const id = ev.getId()
      const ok = (kind !== 'group' || legacyAssistantReply(ev)) && ev.getTs() >= oldest && ev.getTs() <= newest && (!id || !ids.has(id))
      if (ok && id) { ids.add(id) }
      return ok
    })
    .sort((a, b) => a.getTs() - b.getTs())

  if (threadEvents.length === 0) { return events }
  const merged: MatrixEvent[] = []
  let i = 0
  for (const ev of events) {
    while (threadEvents[i] && threadEvents[i]!.getTs() < ev.getTs()) { merged.push(threadEvents[i++]!) }
    merged.push(ev)
  }
  return merged.concat(threadEvents.slice(i))
}

export const MATRIX_THREAD_ATTENTION = 'io.atum.thread_attention.v1'
export const MATRIX_THREADS_MAX = 100
export const MATRIX_THREAD_REPLIES_MAX = 100
export const MATRIX_COMPANY_THREADS_MAX = 200
export const MATRIX_THREAD_LIST_PAGE = 25
export const MATRIX_THREAD_LIST_CONCURRENCY = 4
export const MATRIX_THREAD_ROOMS_PER_REQUEST = 8
export const MATRIX_COMPANY_FOLLOWED_THREADS_MAX = 1000
const MATRIX_THREAD_PREFERENCES_MAX = 1_000
const FOLLOWED_BUDGET_STEP = 100
const EVENT_ID = /^\$.{1,1023}$/u

interface ThreadAttention { followed: Set<string>; unfollowed: Set<string> }
interface FocusedThread { rootId: string; events: readonly MatrixEvent[] }

const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined

export function validThreadRootId(value: unknown): value is string {
  return typeof value === 'string' && EVENT_ID.test(value)
}

function validIdList(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.length > MATRIX_THREAD_PREFERENCES_MAX || !value.every(validThreadRootId)) { return undefined }
  const unique = [...new Set(value)]
  return unique.length === value.length ? unique : undefined
}

export function matrixThreadAttention(room: Room): ThreadAttention {
  const value = record(room.getAccountData(MATRIX_THREAD_ATTENTION)?.getContent())
  if (!value || Object.keys(value).sort().join(',') !== 'followed,unfollowed,v' || value.v !== 1) {
    return { followed: new Set(), unfollowed: new Set() }
  }
  const followed = validIdList(value.followed)
  const unfollowed = validIdList(value.unfollowed)
  if (!followed || !unfollowed || followed.some(id => unfollowed.includes(id))) {
    return { followed: new Set(), unfollowed: new Set() }
  }
  return { followed: new Set(followed), unfollowed: new Set(unfollowed) }
}

const relation = (event: MatrixEvent) =>
  record(event.getWireContent()['m.relates_to']) ?? record(event.getOriginalContent()['m.relates_to'])

function requireServerMessage(room: Room, eventId: string): MatrixEvent {
  const event = room.findEventById(eventId)
  if (
    !validThreadRootId(eventId) || !event || event.getId() !== eventId || event.getRoomId() !== room.roomId ||
    event.status != null || event.getType() !== EventType.RoomMessage || event.isRelation(RelationType.Replace) ||
    event.isRedacted() || event.localRedactionEvent() || event.isDecryptionFailure()
  ) {
    throw new Error('matrix_message_changed')
  }
  return event
}

function requireThreadRoom(room: Room, writable = false): void {
  if (!matrixThreadRoom(room) || room.getMyMembership() !== 'join' || (writable && !room.maySendMessage())) {
    throw new Error('matrix_thread_unavailable')
  }
}

function requireThreadRoot(room: Room, rootId: string): MatrixEvent {
  const root = requireServerMessage(room, rootId)
  if (relation(root)?.rel_type === RelationType.Thread) { throw new Error('matrix_message_changed') }
  return root
}

export function requireFlatThreadTarget(room: Room, rootId: string, replyTo = rootId): void {
  requireThreadRoot(room, rootId)
  const target = requireServerMessage(room, replyTo)
  if (replyTo === rootId) { return }
  const related = relation(target)
  if (related?.rel_type !== RelationType.Thread || related.event_id !== rootId) {
    throw new Error('matrix_message_changed')
  }
}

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
  if (!body.trim()) { throw new Error('matrix_command_invalid') }
  requireThreadRoom(room, true)
  requireFlatThreadTarget(room, rootId, replyTo)
  const rel = replyTo
    ? { 'm.in_reply_to': { event_id: replyTo } }
    : room.getThread(rootId)
      ? undefined
      : { rel_type: RelationType.Thread, event_id: rootId, is_falling_back: true, 'm.in_reply_to': { event_id: rootId } }
  const userIds = [...new Set(mentions ?? [])]
  const res = await client.sendMessage(room.roomId, rootId, {
    msgtype: MsgType.Text,
    body,
    ...(rel ? { 'm.relates_to': rel } : {}),
    ...(userIds.length || roomMention ? { 'm.mentions': { user_ids: userIds, ...(roomMention ? { room: true } : {}) } } : {})
  }, ...transactionId)
  if (!validThreadRootId(res?.event_id)) { throw new Error('matrix_send_failed') }
  return res.event_id
}

const followChains = new WeakMap<Room, Promise<void>>()
const unsyncedFollows = new WeakMap<Room, { rootId: string; followed: boolean }[]>()

export async function setMatrixThreadFollow(client: MatrixClient, room: Room, rootId: string, followed: boolean): Promise<void> {
  requireThreadRoom(room)
  requireThreadRoot(room, rootId)
  const write = async () => {
    const synced = matrixThreadAttention(room)
    const yes = new Set(synced.followed)
    const no = new Set(synced.unfollowed)
    const pending = (unsyncedFollows.get(room) ?? []).filter(c => !(c.followed ? synced.followed.has(c.rootId) : synced.unfollowed.has(c.rootId)))
    for (const c of [...pending, { rootId, followed }]) {
      if (c.followed) { yes.add(c.rootId); no.delete(c.rootId) } else { no.add(c.rootId); yes.delete(c.rootId) }
    }
    if (yes.size > MATRIX_THREAD_PREFERENCES_MAX || no.size > MATRIX_THREAD_PREFERENCES_MAX) { throw new Error('matrix_thread_limit') }
    await client.setRoomAccountData(room.roomId, MATRIX_THREAD_ATTENTION as never, { v: 1, followed: [...yes].sort(), unfollowed: [...no].sort() } as never)
    unsyncedFollows.set(room, [...pending.filter(c => c.rootId !== rootId), { rootId, followed }].slice(-50))
  }
  const prev = followChains.get(room) ?? Promise.resolve()
  const result = prev.then(write, write)
  followChains.set(room, result.then(() => undefined, () => undefined))
  return result
}

function bundledLatestReply(client: MatrixClient, room: Room, root: MatrixEvent | undefined, rootId: string): MatrixEvent | undefined {
  const raw = root?.getServerAggregatedRelation<{ latest_event?: Partial<IEvent> }>(THREAD_RELATION_TYPE.name)?.latest_event
  if (!raw || typeof raw.event_id !== 'string' || !raw.event_id.startsWith('$')) { return undefined }
  const event = client.getEventMapper()({ ...raw, room_id: room.roomId })
  return threadIdForReceipt(event) === rootId ? event : undefined
}

export async function readMatrixThread(client: MatrixClient, room: Room, rootId: string): Promise<void> {
  requireThreadRoom(room)
  requireThreadRoot(room, rootId)
  const thread = room.getThread(rootId)
  const held = thread ? [...thread.events].reverse().find(ev => ev.status == null && ev.getId()?.startsWith('$') && threadIdForReceipt(ev) === rootId) : undefined
  const bundled = bundledLatestReply(client, room, thread?.rootEvent ?? room.findEventById(rootId), rootId)
  const latest = held && bundled ? (bundled.getTs() > held.getTs() ? bundled : held) : held ?? bundled
  if (!latest) { throw new Error('matrix_thread_unavailable') }
  await client.sendReadReceipt(latest, ReceiptType.ReadPrivate)
  thread?.setUnread(NotificationCountType.Total, 0)
  thread?.setUnread(NotificationCountType.Highlight, 0)
}

function mentioned(event: MatrixEvent, userId: string): boolean {
  if (isVoiceTranscriptEvent(event)) { return false }
  const mentions = record(event.getOriginalContent()['m.mentions'])
  return Array.isArray(mentions?.user_ids) && mentions.user_ids.includes(userId)
}

export async function followMatrixThreadsOnOfflineMentions(client: MatrixClient, room: Room): Promise<number> {
  const userId = client.getSafeUserId()
  if (matrixThreadRoomKind(room) !== 'team' || room.getMyMembership() !== 'join') { return 0 }
  let followed = 0
  for (const thread of room.getThreads()) {
    const mention = [...thread.events].reverse().find(ev => ev.getSender() !== userId && !ev.isRedacted() && mentioned(ev, userId) && matrixEventThreadRoot(ev) === thread.id)
    if (!mention?.getId() || matrixThreadAttention(room).followed.has(thread.id) || room.hasUserReadEvent(userId, mention.getId()!)) { continue }
    await setMatrixThreadFollow(client, room, thread.id, true)
    followed += 1
  }
  return followed
}

export async function followMatrixThreadOnMention(client: MatrixClient, room: Room, event: MatrixEvent): Promise<boolean> {
  const userId = client.getSafeUserId()
  const rootId = matrixEventThreadRoot(event)
  if (!rootId || event.getSender() === userId || event.isRedacted() || !mentioned(event, userId) ||
    matrixThreadRoomKind(room) !== 'team' || room.getMyMembership() !== 'join' || matrixThreadAttention(room).followed.has(rootId)) {
    return false
  }
  await setMatrixThreadFollow(client, room, rootId, true)
  return true
}

type MatrixSdkThread = ReturnType<Room['getThreads']>[number]

function projectMatrixThreads(
  room: Room,
  userId: string,
  project: (event: MatrixEvent) => MatrixMessage | null,
  sdkThreads: readonly Pick<MatrixSdkThread, 'events' | 'hasCurrentUserParticipated' | 'id' | 'length' | 'replyToEvent' | 'rootEvent'>[],
  attention: ThreadAttention,
  group = false,
  focus?: FocusedThread,
  pendingByRoot?: ReadonlyMap<string, readonly MatrixEvent[]>,
  keepFollowed = 0
): MatrixThread[] {
  const threads = sdkThreads
    .flatMap(thread => {
      const rootEvent = thread.rootEvent ?? room.findEventById(thread.id)
      const root = rootEvent ? project(rootEvent) : null
      if (!root || !validThreadRootId(root.id)) { return [] }

      const pending = pendingByRoot?.get(root.id) ?? []
      const children = thread.events.filter(ev => ev.getId() !== root.id)
      const events = children.filter(ev => !isVoiceTranscriptEvent(ev) && (!group || !legacyAssistantReply(ev))).sort((a, b) => a.getTs() - b.getTs())
      const replyCount = thread.length - (children.length - events.length)
      const focused = focus?.rootId === root.id ? focus.events : undefined
      if (group && replyCount <= 0 && !events.length && !focused && !pending.length) { return [] }

      const replies = (focused ? focused.filter(ev => ev.getId() !== root.id) : events.slice(-MATRIX_THREAD_REPLIES_MAX))
        .concat(pending)
        .map(ev => {
          const msg = project(ev)
          return msg?.redacted && !msg.thread ? { ...msg, thread: true as const, threadRootId: root.id } : msg
        })
        .filter((msg): msg is MatrixMessage => msg?.thread === true)
      const { highlights, unreadNotifications } = visibleNotificationCounts(room, userId, children, undefined, root.id)
      const automatic = thread.hasCurrentUserParticipated || rootEvent?.getSender() === userId ||
        Boolean(rootEvent && mentioned(rootEvent, userId)) || events.some(ev => mentioned(ev, userId))
      const followed = attention.unfollowed.has(root.id) ? false : attention.followed.has(root.id) || automatic
      const lastReply = thread.replyToEvent
      const lastActivityAt = lastReply && !isVoiceTranscriptEvent(lastReply) && (!group || !legacyAssistantReply(lastReply))
        ? lastReply.getTs()
        : replies.at(-1)?.timestamp ?? root.timestamp
      const participantIds = [...new Set([root.sender, ...replies.map(r => r.sender)])].slice(0, 100)

      return [{
        root, replies, participantIds,
        replyCount: Math.max(replyCount, focused || pending.length ? replies.length : 0),
        lastActivityAt, unread: unreadNotifications > 0, highlights, followed
      }]
    })
    .sort((a, b) => b.lastActivityAt - a.lastActivityAt || a.root.id.localeCompare(b.root.id))

  if (keepFollowed > 0) {
    const kept = new Set([...threads.slice(0, MATRIX_THREADS_MAX), ...threads.filter(t => t.followed).slice(0, keepFollowed)])
    return threads.filter(t => kept.has(t))
  }
  const focusedIndex = focus ? threads.findIndex(t => t.root.id === focus.rootId) : -1
  return focusedIndex >= MATRIX_THREADS_MAX
    ? [...threads.slice(0, MATRIX_THREADS_MAX - 1), threads[focusedIndex]!]
    : threads.slice(0, MATRIX_THREADS_MAX)
}

export function matrixThreads(
  room: Room,
  userId: string,
  project: (event: MatrixEvent) => MatrixMessage | null,
  focus?: FocusedThread,
  pending: readonly MatrixEvent[] = []
): MatrixThread[] {
  const pendingByRoot = new Map<string, MatrixEvent[]>()
  for (const event of pending) {
    const rel = relation(event)
    if (rel?.rel_type === RelationType.Thread && typeof rel.event_id === 'string' && !legacyAssistantReply(event)) {
      const list = pendingByRoot.get(rel.event_id) ?? []
      list.push(event)
      pendingByRoot.set(rel.event_id, list)
    }
  }
  const pendingOnly = [...pendingByRoot.keys()]
    .filter(id => !room.getThread(id))
    .map(id => ({ id, events: [], length: 0, hasCurrentUserParticipated: false, rootEvent: room.findEventById(id), replyToEvent: null }))

  return projectMatrixThreads(
    room, userId, project, [...room.getThreads(), ...pendingOnly],
    matrixThreadAttention(room), matrixThreadRoomKind(room) === 'group', focus, pendingByRoot
  )
}

const companyThreadCache = new WeakMap<Room, { key: string; threads: MatrixThread[] }>()

function cachedCompanyRoomThreads(room: Room, userId: string, project: (ev: MatrixEvent) => MatrixMessage | null, cacheKey: string): MatrixThread[] {
  const sdkThreads = room.getThreads()
  const attention = matrixThreadAttention(room)
  const key = [
    cacheKey, userId, [...attention.followed].sort().join(','), [...attention.unfollowed].sort().join(','),
    ...sdkThreads.map(t => `${t.id}:${t.events.length}:${t.length}:${t.hasCurrentUserParticipated ? 1 : 0}:${t.events.at(-1)?.getId() ?? ''}:${t.replyToEvent?.getId() ?? ''}:${room.getThreadUnreadNotificationCount(t.id, NotificationCountType.Total)}:${room.getThreadUnreadNotificationCount(t.id, NotificationCountType.Highlight)}`)
  ].join('\0')
  const prev = companyThreadCache.get(room)
  if (prev?.key === key) { return prev.threads }
  const threads = projectMatrixThreads(room, userId, project, sdkThreads, attention, false, undefined, undefined, MATRIX_COMPANY_FOLLOWED_THREADS_MAX)
  companyThreadCache.set(room, { key, threads })
  return threads
}

export function matrixCompanyThreads(
  rooms: readonly MatrixRoom[],
  nativeRoom: (roomId: string) => Room | null,
  userId: string,
  project: (event: MatrixEvent, room: Room) => MatrixMessage | null,
  limit = MATRIX_COMPANY_THREADS_MAX,
  cacheKey = '',
  followedBudget: (companyId: string) => number = () => MATRIX_COMPANY_THREADS_MAX
): MatrixCompanyThread[] {
  const capped = Math.max(0, Math.min(Math.floor(limit), MATRIX_COMPANY_THREADS_MAX))
  const threads: MatrixCompanyThread[] = []
  for (const projected of rooms) {
    const binding = projected.companyChannel ?? projected.companyConversation
    if (projected.membership !== 'join' || !binding) { continue }
    const room = nativeRoom(projected.id)
    if (!room || room.getMyMembership() !== 'join' || ![MATRIX_COMPANY_CHANNEL_TYPE, MATRIX_COMPANY_CONVERSATION_TYPE].includes(room.getType() ?? '')) { continue }
    const roomThreads = cachedCompanyRoomThreads(room, userId, ev => project(ev, room), cacheKey)
    threads.push(...roomThreads.map(t => ({ ...t, companyId: binding.companyId, roomId: projected.id })))
  }

  const newestFirst = (a: MatrixCompanyThread, b: MatrixCompanyThread) =>
    b.lastActivityAt - a.lastActivityAt || a.root.id.localeCompare(b.root.id) || a.roomId.localeCompare(b.roomId)
  const byCompany = new Map<string, MatrixCompanyThread[]>()
  for (const t of threads.sort(newestFirst)) {
    const list = byCompany.get(t.companyId) ?? []
    list.push(t)
    byCompany.set(t.companyId, list)
  }
  return [...byCompany.entries()].flatMap(([companyId, list]) => {
    const followed = Math.max(capped, Math.min(Math.floor(followedBudget(companyId)), MATRIX_COMPANY_FOLLOWED_THREADS_MAX))
    const kept = new Set([...list.slice(0, capped), ...list.filter(t => t.followed).slice(0, followed)])
    return list.filter(t => kept.has(t))
  }).sort(newestFirst)
}

const threadListsLoaded = new WeakSet<Room>()

export function companyThreadContinuation(roomsPerRequest = MATRIX_THREAD_ROOMS_PER_REQUEST) {
  const state = new Map<string, { round: Set<string>; exhausted: Set<string>; pages: number }>()
  return {
    budget: (companyId: string) => MATRIX_COMPANY_THREADS_MAX + (state.get(companyId)?.pages ?? 0) * FOLLOWED_BUDGET_STEP,
    reset: (companyId?: string) => { if (companyId) { state.delete(companyId) } else { state.clear() } },
    async page(companyId: string, rooms: readonly Room[], load: (room: Room) => Promise<boolean>, concurrency = MATRIX_THREAD_LIST_CONCURRENCY): Promise<{ hasMore: boolean }> {
      const held = state.get(companyId) ?? { round: new Set<string>(), exhausted: new Set<string>(), pages: 0 }
      state.set(companyId, held)
      const open = rooms.filter(r => !held.exhausted.has(r.roomId))
      if (open.length === 0) { return { hasMore: false } }
      if (open.every(r => held.round.has(r.roomId))) { held.round.clear() }
      const slice = open.filter(r => !held.round.has(r.roomId)).slice(0, Math.max(1, roomsPerRequest))
      slice.forEach(r => held.round.add(r.roomId))
      const answered = new Map<string, boolean>()
      const result = await loadOlderCompanyMatrixThreads(slice, async r => { const more = await load(r); answered.set(r.roomId, more); return more }, concurrency)
      for (const [id, more] of answered) { if (!more) { held.exhausted.add(id) } }
      held.pages += 1
      return { hasMore: result.hasMore || open.some(r => !held.exhausted.has(r.roomId) && !answered.has(r.roomId)) }
    }
  }
}

export async function loadOlderMatrixThreads(client: MatrixClient, room: Room): Promise<boolean> {
  if (matrixThreadRoomKind(room) !== 'team' || room.getMyMembership() !== 'join') { throw new Error('matrix_thread_unavailable') }
  if (!client.supportsThreads()) { return false }
  const sets = await room.createThreadsTimelineSets()
  if (!sets) { throw new Error('matrix_thread_list_unavailable') }
  const timeline = () => sets[0].getLiveTimeline()
  const more = () => Boolean(timeline().getPaginationToken(Direction.Backward))
  if (!threadListsLoaded.has(room)) { await room.fetchRoomThreads(); threadListsLoaded.add(room); return more() }
  if (!more()) { return false }
  await client.paginateEventTimeline(timeline(), { backwards: true, limit: MATRIX_THREAD_LIST_PAGE })
  return more()
}

export async function loadOlderCompanyMatrixThreads(
  rooms: readonly Room[],
  load: (room: Room) => Promise<boolean>,
  concurrency = MATRIX_THREAD_LIST_CONCURRENCY
): Promise<{ hasMore: boolean }> {
  let next = 0, failed = 0, more = false
  const worker = async () => {
    while (next < rooms.length) {
      const room = rooms[next++]!
      try { more = (await load(room)) || more } catch { failed += 1 }
    }
  }
  await Promise.all(Array.from({ length: Math.min(Math.max(1, concurrency), rooms.length) }, worker))
  if (rooms.length && failed === rooms.length) { throw new Error('matrix_thread_list_unavailable') }
  return { hasMore: more || failed > 0 }
}
