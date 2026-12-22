import { Direction, EventStatus, EventType, Filter, type MatrixClient, MatrixEvent, MsgType, type Room } from 'matrix-js-sdk'

import { canonicalJson } from '../../../../packages/device-protocol/canonical'
import type {
  MatrixCompanyAIFindPublishedRequest,
  MatrixCompanyAIJoinRequest,
  MatrixCompanyAIJoinResult,
  MatrixCompanyAIOnboardingWelcomeRequest,
  MatrixCompanyAIReadEventRequest,
  MatrixCompanyAISdkCommand,
  MatrixCompanyAIThreadMessageRequest,
  MatrixCompanyAIWatchCheckpoint,
  MatrixCompanyAIWatchDiagnostics,
  MatrixCompanyAIWatchHint,
  MatrixCompanyAIWatchRequest,
  MatrixCompanyAIWatchValue,
  MatrixCompanyPrivateCosGreetingProbeRequest,
  MatrixCompanyPrivateCosGreetingProbeValue,
  MatrixCompanyPrivateCosGreetingRequest,
  MatrixCompanyPrivateCosJoinResult,
  MatrixCompanyPrivateCosPublishRequest,
  MatrixCompanyPrivateCosQuestionRequest,
  MatrixCompanyPrivateCosScope,
  MatrixCompanyPrivateCosVerifiedEvent,
  MatrixCompanyPrivateCosWatchRequest
} from '../../shared/matrix-company-ai-sdk'
import { COMPANY_AI_WATCH_COUNTERS } from '../../shared/matrix-company-ai-sdk'
import { companyChannelRoomBinding, MATRIX_COMPANY_CHANNEL_TYPE } from '../../shared/matrix-company-channel-room'
import type { MatrixCompanyCitationOpenRequest, MatrixCompanyCitationOpenValue } from '../../shared/matrix-company-search'

import { privateCosJoinFailure } from './sdk-error-code'
import { sendWithTransaction } from './turn'

const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u
const ROOM_ID = /^![!-9;-~]{1,255}:[!-~]{1,255}$/u
const EVENT_ID = /^\$[!-~]{1,511}$/u
const USER_ID = /^@[!-9;-~]{1,255}:[!-~]{1,255}$/u
const TRANSACTION_ID = /^[A-Za-z0-9._~-]{8,128}$/u
const WELCOME_TRANSACTION_ID = /^atum-company-welcome-[a-f0-9]{32}$/u
const BOARD_LINK = /^https:\/\/atumplatform\.com\/#atum-board\/([a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})\/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}(?:\/card\/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})?$/u
const QUESTION_LIMIT = 4_000
const HISTORY_LIMIT = 8
const HISTORY_CHARACTERS = 12_000
const WATCH_LIMIT = 100
const WATCH_SEED_PAGES = 10
const WATCH_FETCHES_PER_SCAN = 4
const WATCH_EVENTS_PER_ROOM = 25
const PUBLICATION_SCAN_PAGES = 5
const PUBLICATION_SCAN_LIMIT = 50
const PUBLICATION_SKEW_MS = 5 * 60_000
const PRIVATE_COS_MARKER_KEYS = 'attemptId,classification,companyId,executorId,membershipIncarnation,v'
const WATCH_FILTER = Filter.fromJson(null, 'company-ai-watch', { room: { timeline: { types: [EventType.RoomMessage] } } })

const unavailable = (): never => { throw new Error('matrix_company_ai_unavailable') }
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)
const watchToken = (value: string): boolean =>
  value.length >= 1 && value.length <= 4_096 && [...value].every(c => c.codePointAt(0)! >= 32 && c.codePointAt(0) !== 127)
const pageToken = (value: unknown): string | null => (typeof value === 'string' && watchToken(value) ? value : null)
const bounded = (text: string, limit: number): string => { const chars = [...text]; return chars.length <= limit ? text : chars.slice(0, limit).join('') }
const escapeHtml = (value: string): string =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')

function textContent(event: MatrixEvent): string | null {
  if (event.isRedacted() || event.isDecryptionFailure() || event.getType() !== EventType.RoomMessage) { return null }
  const content = event.getContent()
  if (!record(content) || content.msgtype !== MsgType.Text || typeof content.body !== 'string') { return null }
  if (record(content['m.relates_to']) && content['m.relates_to'].rel_type === 'm.replace') { return null }
  return content.body
}

const relatedTo = (content: Record<string, unknown>): Record<string, unknown> | null => record(content['m.relates_to']) ? content['m.relates_to'] : null

const threadRootOf = (content: Record<string, unknown>): string | null => {
  const rel = relatedTo(content)
  return rel?.rel_type === 'm.thread' && typeof rel.event_id === 'string' && EVENT_ID.test(rel.event_id) ? rel.event_id : null
}

const replyToOf = (content: Record<string, unknown>): string | null => {
  const reply = relatedTo(content)?.['m.in_reply_to']
  return record(reply) && typeof reply.event_id === 'string' && EVENT_ID.test(reply.event_id) ? reply.event_id : null
}

function mentionedUserIds(content: Record<string, unknown>): string[] {
  const ids = record(content['m.mentions']) ? content['m.mentions'].user_ids : undefined
  return Array.isArray(ids) && ids.length <= 100 && ids.every(item => typeof item === 'string' && USER_ID.test(item)) && new Set(ids).size === ids.length
    ? (ids as string[])
    : []
}

function immutableRoomBinding(room: Room): { companyId: string; channelId: string } | null {
  const creation = room.currentState.getStateEvents(EventType.RoomCreate, '')
  const binding = creation && companyChannelRoomBinding(creation.getContent(), creation.getSender())
  return binding && room.getType() === MATRIX_COMPANY_CHANNEL_TYPE && creation.getRoomId() === room.roomId
    ? { companyId: binding.companyId, channelId: binding.channelId }
    : null
}

const roomBinding = (room: Room) => (room.getMyMembership() === 'join' ? immutableRoomBinding(room) : null)

function sameJson(left: unknown, right: unknown): boolean {
  if (left === right) { return true }
  if (!record(left) || !record(right)) { return false }
  const lk = Object.keys(left).sort()
  const rk = Object.keys(right).sort()
  return lk.length === rk.length && lk.every((k, i) => k === rk[i] && sameJson(left[k], right[k]))
}

function samePrivatePowerLevels(actual: unknown, expected: unknown): boolean {
  if (record(actual) && record(expected) && !('historical' in expected) && actual.historical === 100) {
    const { historical: _serverDefault, ...planned } = actual
    return sameJson(planned, expected)
  }
  return sameJson(actual, expected)
}

function validPrivateCosScope(scope: MatrixCompanyPrivateCosScope): void {
  if (!ROOM_ID.test(scope.roomId) || !UUID.test(scope.companyId) || !UUID.test(scope.memberPrincipal) ||
      !UUID.test(scope.membershipIncarnation) || !UUID.test(scope.executorId) || !UUID.test(scope.attemptId) ||
      !USER_ID.test(scope.memberUserId) || !USER_ID.test(scope.agentUserId) || !USER_ID.test(scope.managerUserId) ||
      scope.memberUserId === scope.agentUserId) {
    throw new Error('matrix_private_cos_scope_invalid')
  }
}

function privateCosInvite(client: MatrixClient, scope: MatrixCompanyPrivateCosScope): Room {
  validPrivateCosScope(scope)
  const room = client.getRoom(scope.roomId)
  if (!room || room.roomId !== scope.roomId) { throw new Error('matrix_private_cos_room_missing') }
  if (room.getType() !== 'io.atum.assistant') { throw new Error('matrix_private_cos_room_type_invalid') }
  return room
}

function privateCosRoom(client: MatrixClient, scope: MatrixCompanyPrivateCosScope, membership: 'agent' | 'pair'): Room {
  const room = privateCosInvite(client, scope)
  const st = (type: string) => room.currentState.getStateEvents(type, '')?.getContent()
  const marker = st('io.atum.company_private_cos')
  if (!record(marker) || Object.keys(marker).sort().join(',') !== PRIVATE_COS_MARKER_KEYS ||
      marker.v !== 1 || marker.classification !== 'company_private_cos' ||
      marker.companyId !== scope.companyId || marker.membershipIncarnation !== scope.membershipIncarnation ||
      marker.executorId !== scope.executorId || marker.attemptId !== scope.attemptId ||
      !samePrivatePowerLevels(st(EventType.RoomPowerLevels), scope.powerLevels) ||
      !sameJson(st(EventType.RoomName), { name: scope.roomName }) ||
      !sameJson(st(EventType.RoomHistoryVisibility), { history_visibility: scope.historyVisibility }) ||
      !sameJson(st(EventType.RoomJoinRules), { join_rule: scope.joinRule }) ||
      !sameJson(st(EventType.RoomGuestAccess), { guest_access: scope.guestAccess }) ||
      room.currentState.getStateEvents(EventType.RoomEncryption, '') ||
      room.getMyMembership() !== 'join') {
    return unavailable()
  }
  const joined = room.getJoinedMembers().map(m => m.userId)
  if (!joined.includes(scope.agentUserId) || joined.some(id => id !== scope.memberUserId && id !== scope.agentUserId)) {
    return unavailable()
  }
  if (membership === 'pair' && (joined.length !== 2 || !joined.includes(scope.memberUserId))) {
    return unavailable()
  }
  return room
}

export function companyPrivateCosRecipient(room: Room, senderUserId: string): string | null {
  const marker = room.currentState.getStateEvents('io.atum.company_private_cos', '')?.getContent()
  const name = room.currentState.getStateEvents(EventType.RoomName, '')?.getContent()
  const members = room.getJoinedMembers().map(m => m.userId)
  if (room.getMyMembership() !== 'join' || room.getType() !== 'io.atum.assistant' ||
      room.currentState.getStateEvents(EventType.RoomEncryption, '') ||
      !record(marker) || Object.keys(marker).sort().join(',') !== PRIVATE_COS_MARKER_KEYS ||
      marker.v !== 1 || marker.classification !== 'company_private_cos' ||
      !UUID.test(String(marker.companyId)) || !UUID.test(String(marker.membershipIncarnation)) ||
      !UUID.test(String(marker.executorId)) || !UUID.test(String(marker.attemptId)) ||
      !sameJson(name, { name: 'Chief of Staff' }) || members.length !== 2 || !members.includes(senderUserId)) {
    return null
  }
  return members.find(id => id !== senderUserId) ?? null
}

async function waitForJoinedRoom(client: MatrixClient, roomId: string, active: () => boolean, confirmMs: number): Promise<Room | null> {
  const deadline = Date.now() + confirmMs
  for (;;) {
    if (!active()) { return unavailable() }
    const joined = client.getRoom(roomId)
    if (joined?.getMyMembership() === 'join') { return joined }
    if (Date.now() >= deadline) { return null }
    await new Promise(resolve => setTimeout(resolve, 100))
  }
}

export async function joinCompanyPrivateCosRoom(
  client: MatrixClient,
  scope: MatrixCompanyPrivateCosScope,
  active: () => boolean = () => true
): Promise<MatrixCompanyPrivateCosJoinResult> {
  if (!active()) { return unavailable() }
  if (client.getUserId() !== scope.agentUserId) { throw new Error('matrix_private_cos_identity_unavailable') }
  validPrivateCosScope(scope)
  if (!client.getRoom(scope.roomId)) { return 'join_pending' }
  const room = privateCosInvite(client, scope)

  const verifyOrQuarantine = async (target: Room, result: 'already_joined' | 'joined'): Promise<MatrixCompanyPrivateCosJoinResult> => {
    if (target.getJoinedMembers().some(m => m.userId === scope.managerUserId)) { return 'manager_pending' }
    try { privateCosRoom(client, scope, 'agent') } catch { await client.leave(scope.roomId); return 'quarantined' }
    return result
  }

  if (room.getMyMembership() === 'join') { return verifyOrQuarantine(room, 'already_joined') }
  if (room.getMyMembership() !== 'invite') { return 'not_invited' }
  const accepted = await client.joinRoom(scope.roomId).catch(error => { throw privateCosJoinFailure(error) })
  if (accepted.roomId !== scope.roomId) { throw new Error('matrix_private_cos_join_result_invalid') }
  const joined = await waitForJoinedRoom(client, scope.roomId, active, 5_000)
  return joined ? verifyOrQuarantine(joined, 'joined') : 'join_pending'
}

export async function leaveCompanyPrivateCosRoom(client: MatrixClient, scope: MatrixCompanyPrivateCosScope): Promise<true> {
  const room = privateCosInvite(client, scope)
  if (room.getMyMembership() === 'join' || room.getMyMembership() === 'invite') { await client.leave(scope.roomId) }
  return true
}

export async function joinCompanyAIChannel(
  client: MatrixClient,
  command: MatrixCompanyAIJoinRequest,
  expectedUserId: string,
  active: () => boolean = () => true,
  confirmMs = 5_000
): Promise<MatrixCompanyAIJoinResult> {
  if (!active() || !UUID.test(command.companyId) || !UUID.test(command.channelId) ||
      !ROOM_ID.test(command.roomId) || !USER_ID.test(expectedUserId) || client.getUserId() !== expectedUserId) {
    return unavailable()
  }
  const bound = (r: Room | null) => {
    const b = r && immutableRoomBinding(r)
    return b?.companyId === command.companyId && b.channelId === command.channelId
  }
  const room = client.getRoom(command.roomId)
  if (!room) { return 'not_invited' }
  if (!bound(room)) { return unavailable() }
  if (room.getMyMembership() === 'join') { return 'already_joined' }
  if (room.getMyMembership() !== 'invite') { return 'not_invited' }
  if ((await client.joinRoom(command.roomId)).roomId !== command.roomId) { return unavailable() }
  const joined = await waitForJoinedRoom(client, command.roomId, active, confirmMs)
  return joined ? (bound(joined) ? 'joined' : unavailable()) : 'join_pending'
}

function companyRoom(client: MatrixClient, roomId: string, companyId: string): Room {
  if (!ROOM_ID.test(roomId)) { return unavailable() }
  const room = client.getRoom(roomId)
  return room && roomBinding(room)?.companyId === companyId ? room : unavailable()
}

function companyChannelRoom(client: MatrixClient, companyId: string, channelId: string): Room {
  if (!UUID.test(channelId)) { return unavailable() }
  for (const candidate of client.getRooms()) {
    const b = roomBinding(candidate)
    if (b?.companyId === companyId && b.channelId === channelId) { return candidate }
  }
  return unavailable()
}

function optionalExactEvent(room: Room, raw: unknown, eventId: string): MatrixEvent | null {
  if (!record(raw)) { return null }
  const event = new MatrixEvent(raw as never)
  return event.getId() === eventId && event.getRoomId() === room.roomId && textContent(event) !== null ? event : null
}

const exactEvent = (room: Room, raw: unknown, eventId: string): MatrixEvent => optionalExactEvent(room, raw, eventId) ?? unavailable()

const matrixEventMissing = (error: unknown): boolean => {
  const v = error as { errcode?: unknown; httpStatus?: unknown; statusCode?: unknown; message?: unknown } | null
  return v?.errcode === 'M_NOT_FOUND' || v?.httpStatus === 404 || v?.statusCode === 404 || v?.message === 'matrix_not_found'
}

interface WatchPosition { roomId: string; token: string; liveEventId: string | null; draining: boolean }

function watchPositions(checkpoint: MatrixCompanyAIWatchCheckpoint): { positions: Map<string, WatchPosition>; nextRoomId: string | null } {
  if (!record(checkpoint) || !Array.isArray(checkpoint.positions) || checkpoint.positions.length > 10_000 ||
      (checkpoint.nextRoomId !== undefined && checkpoint.nextRoomId !== null && (typeof checkpoint.nextRoomId !== 'string' || !ROOM_ID.test(checkpoint.nextRoomId)))) {
    return unavailable()
  }
  const positions = new Map<string, WatchPosition>()
  for (const v of checkpoint.positions) {
    if (!record(v) || !['roomId,token', 'draining,liveEventId,roomId,token'].includes(Object.keys(v).sort().join(',')) ||
        typeof v.roomId !== 'string' || !ROOM_ID.test(v.roomId) ||
        typeof v.token !== 'string' || !watchToken(v.token) || positions.has(v.roomId) ||
        (v.liveEventId !== undefined && v.liveEventId !== null && (typeof v.liveEventId !== 'string' || !EVENT_ID.test(v.liveEventId))) ||
        (v.draining !== undefined && typeof v.draining !== 'boolean')) {
      return unavailable()
    }
    positions.set(v.roomId, {
      roomId: v.roomId, token: v.token,
      liveEventId: typeof v.liveEventId === 'string' ? v.liveEventId : null,
      draining: v.draining ?? true
    })
  }
  return { positions, nextRoomId: checkpoint.nextRoomId ?? null }
}

const roomMovement = (room: Room): string | null => {
  const id = room.getLiveTimeline().getEvents().at(-1)?.getId()
  return id && EVENT_ID.test(id) ? id : null
}

async function seedWatchPosition(client: MatrixClient, roomId: string, catchupAfterMs: number, active: () => boolean, pageScanned?: () => void): Promise<string> {
  let from: string | null = null
  let boundary = pageToken(client.store.getSyncToken())
  for (let page = 0; page < WATCH_SEED_PAGES; page += 1) {
    if (!active()) { return unavailable() }
    const batch = await client.createMessagesRequest(roomId, from, WATCH_LIMIT, Direction.Backward, WATCH_FILTER)
    if (!Array.isArray(batch.chunk) || batch.chunk.length > WATCH_LIMIT) { return unavailable() }
    pageScanned?.()
    const end = pageToken(batch.end)
    boundary = end ?? pageToken(batch.start) ?? boundary
    const reached = batch.chunk.length < WATCH_LIMIT || batch.chunk.some(raw => {
      const at = new MatrixEvent(raw).getTs()
      return Number.isSafeInteger(at) && at <= catchupAfterMs
    })
    if (reached || !end) { return boundary ?? unavailable() }
    from = end
  }
  return boundary ?? unavailable()
}

async function forwardWatchPage(client: MatrixClient, room: Room, from: string, limit: number, active: () => boolean): Promise<{ events: MatrixEvent[]; token: string; draining: boolean }> {
  if (!active()) { return unavailable() }
  const batch = await client.createMessagesRequest(room.roomId, from, limit, Direction.Forward, WATCH_FILTER)
  if (!Array.isArray(batch.chunk) || batch.chunk.length > limit) { return unavailable() }
  const end = pageToken(batch.end)
  if (end && batch.chunk.length > 0 && end === from) { return unavailable() }
  const token = end ?? from
  if (!token) { return unavailable() }
  const events: MatrixEvent[] = []
  for (const raw of batch.chunk) {
    if (!active()) { return unavailable() }
    const event = new MatrixEvent(raw)
    if (event.getRoomId() !== room.roomId) { return unavailable() }
    if (event.isEncrypted()) { await client.decryptEventIfNeeded(event) }
    events.push(event)
  }
  return { events, token, draining: Boolean(end) }
}

export async function watchCompanyAI(
  client: MatrixClient,
  command: MatrixCompanyAIWatchRequest,
  active: () => boolean = () => true
): Promise<MatrixCompanyAIWatchValue> {
  if (!active() || !UUID.test(command.companyId) || !USER_ID.test(command.agentUserId) ||
      !Number.isSafeInteger(command.catchupAfterMs) || command.catchupAfterMs < 0) {
    return unavailable()
  }
  const prior = watchPositions(command.checkpoint)
  const hints: Array<MatrixCompanyAIWatchHint & { at: number }> = []
  const diagnostics = Object.fromEntries(COMPANY_AI_WATCH_COUNTERS.map(k => [k, 0])) as MatrixCompanyAIWatchDiagnostics
  const rooms: Room[] = []

  for (const room of client.getRooms()) {
    diagnostics.rooms += 1
    if (room.getMyMembership() !== 'join') { continue }
    diagnostics.joined += 1
    const binding = roomBinding(room)
    if (!binding) { diagnostics.unbound += 1; continue }
    if (binding.companyId !== command.companyId) { diagnostics.otherCompany += 1; continue }
    diagnostics.bound += 1
    if (room.currentState.getStateEvents(EventType.RoomEncryption, '')) { return unavailable() }
    rooms.push(room)
  }

  rooms.sort((a, b) => a.roomId.localeCompare(b.roomId))
  const roomIds = new Set(rooms.map(r => r.roomId))
  const positions = new Map([...prior.positions].filter(([id]) => roomIds.has(id)))
  const start = Math.max(0, prior.nextRoomId ? rooms.findIndex(r => r.roomId > prior.nextRoomId!) : 0)
  let fetches = 0
  let lastVisited = prior.nextRoomId
  let nextRoomId: string | null = null

  for (const room of rooms.slice(start)) {
    const previous = positions.get(room.roomId)
    const liveEventId = roomMovement(room)
    const moved = !previous || previous.draining || previous.liveEventId !== liveEventId
    if (moved && fetches >= WATCH_FETCHES_PER_SCAN) { nextRoomId = lastVisited; break }
    if (!previous) {
      diagnostics.seeded += 1
      fetches += 1
      positions.set(room.roomId, {
        roomId: room.roomId,
        token: await seedWatchPosition(client, room.roomId, command.catchupAfterMs, active, () => { diagnostics.seedPages += 1 }),
        liveEventId, draining: true
      })
      lastVisited = room.roomId
      continue
    }
    if (!moved) { diagnostics.unchanged += 1; lastVisited = room.roomId; continue }
    fetches += 1
    const page = await forwardWatchPage(client, room, previous.token, WATCH_EVENTS_PER_ROOM, active)
    diagnostics.pages += 1
    if (page.token !== previous.token) { diagnostics.checkpointMoved += 1 }
    positions.set(room.roomId, { roomId: room.roomId, token: page.token, liveEventId, draining: page.draining })
    lastVisited = room.roomId

    for (const event of page.events) {
      const eventId = event.getId()
      const at = event.getTs()
      const content = event.getContent()
      diagnostics.scanned += 1
      if (!eventId || !EVENT_ID.test(eventId) || !Number.isSafeInteger(at)) { diagnostics.invalid += 1; continue }
      if (event.getSender() === command.agentUserId) { diagnostics.self += 1; continue }
      if (textContent(event) === null) { diagnostics.nonText += 1; continue }
      if (!mentionedUserIds(content).includes(command.agentUserId)) { diagnostics.notMentioned += 1; continue }
      const rel = relatedTo(content)
      if ((rel?.rel_type !== undefined && rel.rel_type !== 'm.thread') || (rel?.rel_type === 'm.thread' && threadRootOf(content) === null)) {
        diagnostics.relation += 1; continue
      }
      diagnostics.matched += 1
      hints.push({ roomId: room.roomId, eventId, at, atMs: at })
    }
  }

  hints.sort((a, b) => a.at - b.at || a.eventId.localeCompare(b.eventId))
  return {
    schemaVersion: 2,
    diagnostics,
    hints: hints.map(({ roomId, eventId, atMs }) => ({ roomId, eventId, atMs })),
    checkpoint: { positions: [...positions.values()].sort((a, b) => a.roomId.localeCompare(b.roomId)), nextRoomId }
  }
}

export async function watchCompanyPrivateCos(
  client: MatrixClient,
  command: MatrixCompanyPrivateCosWatchRequest,
  active: () => boolean = () => true
): Promise<{ schemaVersion: 2; events: MatrixCompanyPrivateCosVerifiedEvent[]; checkpoint: MatrixCompanyAIWatchCheckpoint; pairJoined: boolean }> {
  if (!active() || !Number.isSafeInteger(command.catchupAfterMs) || command.catchupAfterMs < 0) { return unavailable() }
  const prior = watchPositions(command.checkpoint)
  const room = privateCosRoom(client, command, 'agent')
  const members = room.getJoinedMembers().map(m => m.userId).sort()
  const expected = [command.memberUserId, command.agentUserId].sort()
  if (members.length !== 2 || members[0] !== expected[0] || members[1] !== expected[1]) {
    return { schemaVersion: 2, events: [], checkpoint: command.checkpoint, pairJoined: false }
  }
  const previous = prior.positions.get(room.roomId)
  const liveEventId = roomMovement(room)
  if (!previous) {
    return {
      schemaVersion: 2, events: [], pairJoined: true,
      checkpoint: { positions: [{ roomId: room.roomId, token: await seedWatchPosition(client, room.roomId, command.catchupAfterMs, active), liveEventId, draining: true }], nextRoomId: null }
    }
  }
  if (!previous.draining && previous.liveEventId === liveEventId) {
    return { schemaVersion: 2, events: [], checkpoint: { positions: [previous], nextRoomId: null }, pairJoined: true }
  }
  const page = await forwardWatchPage(client, room, previous.token, WATCH_EVENTS_PER_ROOM, active)
  const selected = page.events.flatMap(event => {
    const eventId = event.getId()
    const sender = event.getSender()
    const content = event.getContent()
    if (!eventId || !EVENT_ID.test(eventId) || sender !== command.memberUserId ||
        textContent(event) === null || !mentionedUserIds(content).includes(command.agentUserId) ||
        relatedTo(content)?.rel_type === 'm.replace') {
      return []
    }
    return [{
      roomId: room.roomId, eventId, senderUserId: sender, mentionedAgentUserId: command.agentUserId,
      original: true as const, eventType: 'm.room.message' as const, messageType: 'm.text' as const,
      at: event.getTs(), atMs: event.getTs()
    }]
  }).sort((a, b) => a.at - b.at || a.eventId.localeCompare(b.eventId))

  return {
    schemaVersion: 2,
    events: selected.map(({ at: _at, ...ev }) => ev),
    checkpoint: { positions: [{ roomId: room.roomId, token: page.token, liveEventId, draining: page.draining }], nextRoomId: null },
    pairJoined: true
  }
}

export async function readCompanyPrivateCosQuestion(
  client: MatrixClient,
  command: MatrixCompanyPrivateCosQuestionRequest,
  active: () => boolean = () => true
): Promise<{ text: string; seed: Array<{ role: 'user' | 'assistant'; content: string }> }> {
  if (!active() || !EVENT_ID.test(command.eventId)) { return unavailable() }
  const room = privateCosRoom(client, command, 'pair')
  const trigger = exactEvent(room, await client.fetchRoomEvent(room.roomId, command.eventId), command.eventId)
  if (!active() || trigger.getSender() !== command.memberUserId || !mentionedUserIds(trigger.getContent()).includes(command.agentUserId)) {
    return unavailable()
  }
  const text = bounded(textContent(trigger) ?? '', QUESTION_LIMIT)
  const seed: Array<{ role: 'user' | 'assistant'; content: string }> = []
  let total = 0
  for (const ev of room.getLiveTimeline().getEvents().filter(e => e.getId() !== command.eventId && textContent(e) !== null).sort((a, b) => b.getTs() - a.getTs())) {
    const body = bounded(textContent(ev) ?? '', QUESTION_LIMIT)
    if (total + body.length > HISTORY_CHARACTERS) { break }
    total += body.length
    seed.unshift({ role: ev.getSender() === command.agentUserId ? 'assistant' : 'user', content: body })
    if (seed.length === HISTORY_LIMIT) { break }
  }
  return { text, seed }
}

async function sendConfirmedEvent(client: MatrixClient, roomId: string, transactionId: string, content: Record<string, unknown>): Promise<string> {
  const eventId = await sendWithTransaction(client, roomId, transactionId, () =>
    client.sendEvent(roomId, EventType.RoomMessage, content as never, transactionId))
  return typeof eventId === 'string' && EVENT_ID.test(eventId) ? eventId : unavailable()
}

export async function publishCompanyPrivateCos(client: MatrixClient, command: MatrixCompanyPrivateCosPublishRequest): Promise<string> {
  if (!EVENT_ID.test(command.eventId) || !TRANSACTION_ID.test(command.transactionId) || command.text.length < 1 || command.text.length > 65_536) {
    return unavailable()
  }
  const room = privateCosRoom(client, command, 'pair')
  const trigger = exactEvent(room, await client.fetchRoomEvent(room.roomId, command.eventId), command.eventId)
  if (trigger.getSender() !== command.memberUserId) { return unavailable() }
  return sendConfirmedEvent(client, room.roomId, command.transactionId, {
    msgtype: MsgType.Text, body: command.text, 'm.relates_to': { 'm.in_reply_to': { event_id: command.eventId } }
  })
}

export async function publishCompanyPrivateCosGreeting(client: MatrixClient, command: MatrixCompanyPrivateCosGreetingRequest): Promise<string> {
  if (!TRANSACTION_ID.test(command.transactionId) || command.text.length < 1 || command.text.length > 4_096 ||
      command.mention.userId !== command.memberUserId || command.agentPill.userId !== command.agentUserId ||
      command.agentPill.displayName !== 'Chief of Staff' || command.agentPill.label !== '@Chief of Staff' ||
      command.agentPill.href !== `https://matrix.to/#/${command.agentUserId}` || !command.text.includes(command.agentPill.label) ||
      !['company_board_card', 'company_board'].includes(command.link.kind) || command.link.companyId !== command.companyId ||
      !UUID.test(command.link.boardId) || command.link.title.length < 1 ||
      (command.link.kind === 'company_board_card' && (!UUID.test(command.link.cardId) || command.link.url !== `https://atumplatform.com/#atum-board/${command.companyId}/${command.link.boardId}/card/${command.link.cardId}`)) ||
      (command.link.kind === 'company_board' && command.link.url !== `https://atumplatform.com/#atum-board/${command.companyId}/${command.link.boardId}`) ||
      !['en', 'vi'].includes(command.locale)) {
    return unavailable()
  }
  const room = privateCosRoom(client, command, 'pair')
  const pill = `<a href="${escapeHtml(command.agentPill.href)}">${escapeHtml(command.agentPill.label)}</a>`
  const body = `${command.text}\n\n${command.link.title}: ${command.link.url}`
  const formatted_body = `${escapeHtml(command.text).replace(escapeHtml(command.agentPill.label), pill)}<br><br><a href="${escapeHtml(command.link.url)}">${escapeHtml(command.link.title)}</a>`
  return sendConfirmedEvent(client, room.roomId, command.transactionId, {
    msgtype: MsgType.Text, body, format: 'org.matrix.custom.html', formatted_body, 'm.mentions': { user_ids: [command.memberUserId] }
  })
}

// --- S5 MUST-KEEP: Historical Private CoS greeting probe (keep untouched until recovery drains) ---
const GREETING_PROBE_PAGES = 20
const GREETING_PROBE_LIMIT = 100

const PRIVATE_COS_WELCOME_TEXTS = [
  'Welcome! I’m your private Chief of Staff—ask @Chief of Staff here, or open your company board.',
  'Chào mừng bạn! Tôi là Chief of Staff riêng của bạn—hãy hỏi @Chief of Staff tại đây hoặc mở bảng công ty.'
] as const

function privateCosWelcome(event: MatrixEvent, command: MatrixCompanyPrivateCosGreetingProbeRequest): boolean {
  const body = event.getSender() === command.agentUserId ? textContent(event) : null
  const content = event.getContent()
  const mentions = mentionedUserIds(content)
  const board = `https://atumplatform.com/#atum-board/${command.companyId}/${command.boardId}`

  return body !== null && mentions.length === 1 && mentions[0] === command.memberUserId &&
    typeof content.formatted_body === 'string' &&
    content.formatted_body.includes(`<a href="https://matrix.to/#/${command.agentUserId}">@Chief of Staff</a>`) &&
    PRIVATE_COS_WELCOME_TEXTS.some(text => body.startsWith(`${text}\n\n`)) &&
    [board, `${board}/card/${command.cardId}`].some(link => body.endsWith(`: ${link}`))
}

function probeWireEvent(raw: unknown, roomId: string): raw is Record<string, unknown> {
  return record(raw) && typeof raw.event_id === 'string' && EVENT_ID.test(raw.event_id) && raw.room_id === roomId &&
    typeof raw.sender === 'string' && typeof raw.type === 'string' && record(raw.content)
}

export async function probeCompanyPrivateCosGreeting(
  client: MatrixClient,
  command: MatrixCompanyPrivateCosGreetingProbeRequest,
  active: () => boolean = () => true
): Promise<MatrixCompanyPrivateCosGreetingProbeValue> {
  if (!active() || client.getUserId() !== command.agentUserId || !UUID.test(command.boardId) ||
      !UUID.test(command.cardId)) {return unavailable()}

  const room = privateCosRoom(client, command, 'agent')

  const filter = Filter.fromJson(null, 'company-private-cos-greeting-probe',
    {room: {timeline: {types: [EventType.RoomMessage], senders: [command.agentUserId]}}})

  const seen = new Set<string>()
  let from: string | null = null

  for (let page = 0; page < GREETING_PROBE_PAGES; page += 1) {
    if (!active()) {return unavailable()}

    const batch = await client.createMessagesRequest(room.roomId, from, GREETING_PROBE_LIMIT, Direction.Forward, filter)
      .catch(() => null)

    if (!active()) {return unavailable()}

    if (batch === null) {return {state: 'incomplete', reason: 'request_failed'}}

    if (!record(batch) || !Array.isArray(batch.chunk) || batch.chunk.length > GREETING_PROBE_LIMIT ||
        batch.end !== undefined && pageToken(batch.end) === null) {return {state: 'incomplete', reason: 'invalid_response'}}

    const start = pageToken(batch.start)
    const end = pageToken(batch.end)

    if (!start || !end && batch.chunk.length > 0) {return {state: 'incomplete', reason: 'missing_token'}}

    if (from !== null && start !== from || end !== null && (end === start || seen.has(end))) {
      return {state: 'incomplete', reason: 'invalid_response'}
    }

    seen.add(start)

    for (const raw of batch.chunk) {
      if (!probeWireEvent(raw, room.roomId)) {return {state: 'incomplete', reason: 'invalid_response'}}

      if (privateCosWelcome(new MatrixEvent(raw as never), command)) {return {state: 'found', eventId: raw.event_id as string}}
    }

    if (!end) {return {state: 'absent'}}
    from = end
  }

  return {state: 'incomplete', reason: 'page_cap'}
}
// --- End S5 historical greeting probe ---

export async function readCompanyAIEvent(
  client: MatrixClient,
  command: MatrixCompanyAIReadEventRequest,
  active: () => boolean = () => true
): Promise<unknown> {
  if (!active() || !UUID.test(command.companyId) || !EVENT_ID.test(command.eventId)) { return unavailable() }
  const room = client.getRoom(command.roomId)
  const binding = room && roomBinding(room)
  if (!room || binding?.companyId !== command.companyId) { return null }

  const fetchOptional = async (id: string) => {
    try { return optionalExactEvent(room, await client.fetchRoomEvent(room.roomId, id), id) }
    catch (error) { if (matrixEventMissing(error)) { return null } throw error }
  }
  const event = await fetchOptional(command.eventId)
  if (!event) { return null }
  if (!active()) { return unavailable() }
  const content = event.getContent()
  const sender = event.getSender()
  if (!sender || !USER_ID.test(sender)) { return null }

  const threadRootEventId = threadRootOf(content)
  let root: Record<string, unknown> | null = null
  if (threadRootEventId) {
    const rootEvent = await fetchOptional(threadRootEventId)
    if (!rootEvent || threadRootOf(rootEvent.getContent()) !== null) { return null }
    root = { roomId: room.roomId, eventId: threadRootEventId, eventType: 'm.room.message', messageType: 'm.text', original: true, relation: 'top_level' }
  }
  return {
    schemaVersion: 1, roomBinding: binding, roomId: room.roomId, eventId: command.eventId,
    senderUserId: sender, senderKind: 'human', eventType: 'm.room.message', messageType: 'm.text',
    original: true, relation: threadRootEventId ? 'thread' : 'top_level',
    threadRootEventId: threadRootEventId ?? command.eventId, inReplyToEventId: replyToOf(content),
    mentionedUserIds: mentionedUserIds(content), mentionsRoom: false, root
  }
}

export async function readCompanyAIQuestion(
  client: MatrixClient,
  command: { companyId: string; channelId: string; threadRootEventId: string; triggerEventId: string },
  agentUserId: string,
  active: () => boolean = () => true
): Promise<{ text: string; history: Array<{ role: 'user' | 'assistant'; text: string; senderUserId?: string }> }> {
  if (!active() || !UUID.test(command.companyId) || !EVENT_ID.test(command.threadRootEventId) ||
      !EVENT_ID.test(command.triggerEventId) || !USER_ID.test(agentUserId)) {
    return unavailable()
  }
  const room = companyChannelRoom(client, command.companyId, command.channelId)
  const rootId = command.threadRootEventId
  const root = exactEvent(room, await client.fetchRoomEvent(room.roomId, rootId), rootId)
  if (threadRootOf(root.getContent()) !== null) { return unavailable() }
  const trigger = exactEvent(room, await client.fetchRoomEvent(room.roomId, command.triggerEventId), command.triggerEventId)
  if (command.triggerEventId !== rootId && threadRootOf(trigger.getContent()) !== rootId) { return unavailable() }
  if (!active()) { return unavailable() }

  const text = bounded(textContent(trigger) ?? '', QUESTION_LIMIT)
  const all = [...new Map([...room.getLiveTimeline().getEvents(), ...(room.getThread?.(rootId)?.events ?? [])].map(e => [e.getId(), e])).values()]
    .filter(e => e.getId() !== command.triggerEventId && e.getId() !== rootId && (textContent(e) ?? '').length > 0 && threadRootOf(e.getContent()) === rootId && e.getSender() !== null)
    .sort((a, b) => b.getTs() - a.getTs())
  const history: Array<{ role: 'user' | 'assistant'; text: string; senderUserId?: string }> = []
  let total = 0
  for (const ev of all) {
    const body = bounded(textContent(ev) ?? '', QUESTION_LIMIT)
    if (total + body.length > HISTORY_CHARACTERS) { break }
    total += body.length
    const ours = ev.getSender() === agentUserId
    history.unshift({ role: ours ? 'assistant' : 'user', text: body, ...(!ours ? { senderUserId: ev.getSender()! } : {}) })
    if (history.length === HISTORY_LIMIT) { break }
  }
  return { text, history }
}

const companyThreadContent = (rootId: string, replyToId: string, text: string) => ({
  msgtype: MsgType.Text,
  body: text,
  'm.relates_to': { rel_type: 'm.thread', event_id: rootId, is_falling_back: true, 'm.in_reply_to': { event_id: replyToId } }
})

async function requireFlatCompanyTarget(client: MatrixClient, room: Room, rootId: string, replyToId: string): Promise<void> {
  if (!EVENT_ID.test(rootId) || !EVENT_ID.test(replyToId)) { return unavailable() }
  const root = exactEvent(room, await client.fetchRoomEvent(room.roomId, rootId), rootId)
  if (threadRootOf(root.getContent()) !== null) { return unavailable() }
  if (replyToId === rootId) { return }
  const reply = exactEvent(room, await client.fetchRoomEvent(room.roomId, replyToId), replyToId)
  if (threadRootOf(reply.getContent()) !== rootId) { return unavailable() }
}

export async function publishCompanyThread(
  client: MatrixClient,
  command: { companyId: string; roomId: string; threadRootEventId: string; triggerEventId: string; transactionId: string; text: string }
): Promise<string> {
  if (!UUID.test(command.companyId) || !EVENT_ID.test(command.threadRootEventId) || !EVENT_ID.test(command.triggerEventId) ||
      !TRANSACTION_ID.test(command.transactionId) || command.text.length < 1 || command.text.length > 65_536) {
    return unavailable()
  }
  const room = companyRoom(client, command.roomId, command.companyId)
  await requireFlatCompanyTarget(client, room, command.threadRootEventId, command.triggerEventId)
  return sendConfirmedEvent(client, room.roomId, command.transactionId, companyThreadContent(command.threadRootEventId, command.triggerEventId, command.text))
}

const unsignedTransaction = (event: MatrixEvent): string | null => {
  const u = event.getUnsigned() as Record<string, unknown> | undefined
  return u && typeof u.transaction_id === 'string' ? u.transaction_id : null
}

export async function findCompanyThread(
  client: MatrixClient,
  command: MatrixCompanyAIFindPublishedRequest,
  active: () => boolean = () => true
): Promise<string | null> {
  if (!active() || !UUID.test(command.companyId) || !ROOM_ID.test(command.roomId) ||
      !EVENT_ID.test(command.threadRootEventId) || !EVENT_ID.test(command.triggerEventId) ||
      !TRANSACTION_ID.test(command.transactionId) || command.text.length < 1 || command.text.length > 65_536 ||
      !Number.isSafeInteger(command.sinceMs) || command.sinceMs < 0) {
    return unavailable()
  }
  const room = companyRoom(client, command.roomId, command.companyId)
  const userId = client.getUserId()
  const cutoff = command.sinceMs - PUBLICATION_SKEW_MS
  let covered = false
  let uncertain = false

  const inspect = (event: MatrixEvent): string | undefined => {
    const at = event.getTs()
    if (Number.isSafeInteger(at) && at < cutoff) { covered = true }
    if (!userId || event.getSender() !== userId) { return undefined }
    if (event.isDecryptionFailure() || event.getType() === EventType.RoomMessageEncrypted) {
      uncertain ||= !Number.isSafeInteger(at) || at >= cutoff
      return undefined
    }
    const id = event.getId()
    const content = event.getOriginalContent()
    const marked = textContent(event) === command.text && threadRootOf(content) === command.threadRootEventId && replyToOf(content) === command.triggerEventId
    return event.getType() === EventType.RoomMessage && !event.isRedacted() && (event.status === null || event.status === EventStatus.SENT) &&
      typeof id === 'string' && id.startsWith('$') && (marked || unsignedTransaction(event) === command.transactionId) ? id : undefined
  }

  for (const event of [...room.getLiveTimeline().getEvents()].reverse()) {
    if (!active()) { return unavailable() }
    const found = inspect(event)
    if (found) { return found }
  }
  let from: string | undefined
  for (let page = 0; page < PUBLICATION_SCAN_PAGES; page++) {
    if (!active()) { return unavailable() }
    const batch = await client.relations(room.roomId, command.threadRootEventId, 'm.thread', EventType.RoomMessage, { from, limit: PUBLICATION_SCAN_LIMIT, dir: Direction.Backward })
    for (const event of batch.events) {
      if (!active()) { return unavailable() }
      const found = inspect(event)
      if (found) { return found }
    }
    if (!batch.nextBatch || batch.events.length === 0) { covered = true; break }
    from = batch.nextBatch
  }
  if (covered && !uncertain) { return null }
  throw new Error('matrix_company_ai_lookup_unconfirmed')
}

export async function publishCompanyThreadMessage(client: MatrixClient, command: MatrixCompanyAIThreadMessageRequest): Promise<string> {
  if (!UUID.test(command.companyId) || !EVENT_ID.test(command.threadRootEventId) ||
      !TRANSACTION_ID.test(command.transactionId) || command.text.length < 1 || command.text.length > 65_536 ||
      !Array.isArray(command.mentions) || command.mentions.length < 1 || command.mentions.length > 100 ||
      command.mentions.some(id => !USER_ID.test(id)) || new Set(command.mentions).size !== command.mentions.length) {
    return unavailable()
  }
  const room = companyChannelRoom(client, command.companyId, command.channelId)
  await requireFlatCompanyTarget(client, room, command.threadRootEventId, command.threadRootEventId)
  return sendConfirmedEvent(client, room.roomId, command.transactionId, {
    ...companyThreadContent(command.threadRootEventId, command.threadRootEventId, command.text),
    'm.mentions': { user_ids: command.mentions }
  })
}

export async function publishCompanyOnboardingWelcome(client: MatrixClient, command: MatrixCompanyAIOnboardingWelcomeRequest): Promise<string> {
  const link = BOARD_LINK.exec(command.boardLink)
  if (!UUID.test(command.companyId) || !WELCOME_TRANSACTION_ID.test(command.transactionId) ||
      [...command.body].length < 1 || [...command.body].length > 240 || link?.[1] !== command.companyId) {
    return unavailable()
  }
  const room = companyRoom(client, command.roomId, command.companyId)
  return sendConfirmedEvent(client, room.roomId, command.transactionId, {
    msgtype: MsgType.Text, body: command.body, format: 'org.matrix.custom.html',
    formatted_body: `<a href="${command.boardLink}">${escapeHtml(command.body)}</a>`
  })
}

export async function openCompanyCitation(
  client: MatrixClient,
  command: MatrixCompanyCitationOpenRequest,
  active: () => boolean = () => true
): Promise<MatrixCompanyCitationOpenValue> {
  if (!active() || !UUID.test(command.companyId) || !UUID.test(command.channelId) || !EVENT_ID.test(command.eventId)) { return unavailable() }
  const room = companyRoom(client, command.roomId, command.companyId)
  if (roomBinding(room)?.channelId !== command.channelId) { return unavailable() }
  const event = exactEvent(room, await client.fetchRoomEvent(room.roomId, command.eventId), command.eventId)
  if (!active()) { return unavailable() }
  const threadRootEventId = threadRootOf(event.getContent())
  if (threadRootEventId) {
    const root = exactEvent(room, await client.fetchRoomEvent(room.roomId, threadRootEventId), threadRootEventId)
    if (threadRootOf(root.getContent()) !== null) { return unavailable() }
  }
  return { threadRootEventId }
}

export async function readCompanyAIJoinedMembers(client: MatrixClient, input: { companyId: string; channelId: string }, active: () => boolean) {
  if (!active() || !UUID.test(input.companyId)) { return unavailable() }
  const room = companyChannelRoom(client, input.companyId, input.channelId)
  let timer: ReturnType<typeof setTimeout> | undefined
  const result = await Promise.race([
    client.members(room.roomId, 'join'),
    new Promise<never>((_, reject) => { timer = setTimeout(() => reject(Error('matrix_roster_timeout')), 5_000) })
  ]).finally(() => clearTimeout(timer))
  if (!active() || companyChannelRoom(client, input.companyId, input.channelId) !== room) { return unavailable() }
  return result.chunk
    .filter(m => m.room_id === room.roomId && m.type === EventType.RoomMember && m.content.membership === 'join' && typeof m.state_key === 'string')
    .map(m => ({ userId: m.state_key!, displayName: typeof m.content.displayname === 'string' ? m.content.displayname.slice(0, 1024) : null }))
}

export async function publishCompanyPresentation(
  client: MatrixClient,
  command: Extract<MatrixCompanyAISdkCommand, { kind: 'companyPresentation' }>
): Promise<string> {
  const { identity, operation, triggerEventId } = command
  if (!/^atum-company-presentation-[a-f0-9]{64}$/u.test(operation.transactionId) || !EVENT_ID.test(identity.threadRootEventId) || !EVENT_ID.test(triggerEventId)) {
    return unavailable()
  }
  if (identity.audience.kind === 'private' && (!command.privateScope ||
      command.privateScope.companyId !== identity.companyId || command.privateScope.memberPrincipal !== identity.audience.memberPrincipal ||
      command.privateScope.membershipIncarnation !== identity.audience.membershipIncarnation)) {
    return unavailable()
  }
  const room = identity.audience.kind === 'channel'
    ? companyChannelRoom(client, identity.companyId, identity.audience.channelId)
    : command.privateScope ? privateCosRoom(client, command.privateScope, 'pair') : unavailable()
  if (room.roomId !== identity.roomId) { return unavailable() }
  await requireFlatCompanyTarget(client, room, identity.threadRootEventId, triggerEventId)

  if (operation.targetEventId) {
    const raw = await client.fetchRoomEvent(room.roomId, operation.targetEventId)
    if (!record(raw)) { return unavailable() }
    const original = new MatrixEvent(raw as never)
    if (original.getId() !== operation.targetEventId || original.getRoomId() !== room.roomId || original.getType() !== EventType.RoomMessage || original.isDecryptionFailure()) {
      return unavailable()
    }
    if (operation.operation === 'redact' && original.getSender() === client.getUserId() && original.isRedacted()) { return operation.targetEventId }
    const content = original.getContent()
    const marker = content['io.atum.progress'] ?? content['io.atum.company']
    if (operation.operation === 'redact' && (!content['io.atum.progress'] ||
        content['m.relates_to']?.rel_type !== 'm.thread' || content['m.relates_to']?.event_id !== identity.threadRootEventId ||
        content['m.relates_to']?.['m.in_reply_to']?.event_id !== triggerEventId)) {
      return unavailable()
    }
    if (original.getSender() !== client.getUserId() || !marker || marker.profile !== 'atum.agent-turns/1.6' ||
        Object.entries(identity).some(([k, v]) => canonicalJson(marker[k]) !== canonicalJson(v))) {
      return unavailable()
    }
  }
  if (command.readOnly && !command.reconcile) { return unavailable() }
  if (operation.operation === 'redact') {
    if (command.readOnly) { throw Error('matrix_company_presentation_lookup_unconfirmed') }
    if (!operation.targetEventId) { return unavailable() }
    await client.redactEvent(room.roomId, operation.targetEventId, operation.transactionId)
    return operation.targetEventId
  }
  if (command.reconcile) {
    let from: string | undefined
    let uncertain = false
    let covered = false
    for (let page = 0; page < PUBLICATION_SCAN_PAGES; page++) {
      const batch = await client.relations(room.roomId, operation.targetEventId ?? identity.threadRootEventId,
        operation.operation === 'edit' ? 'm.replace' : 'm.thread', EventType.RoomMessage, { from, limit: PUBLICATION_SCAN_LIMIT, dir: Direction.Backward })
      for (const ev of batch.events) {
        if (ev.getSender() !== client.getUserId()) { continue }
        if (ev.isDecryptionFailure() || ev.getType() === EventType.RoomMessageEncrypted) { uncertain = true; continue }
        if (canonicalJson(ev.getOriginalContent()) === canonicalJson(operation.content) || unsignedTransaction(ev) === operation.transactionId) {
          const id = ev.getId()
          if (id && EVENT_ID.test(id)) { return id }
        }
      }
      if (!batch.nextBatch) { covered = true; break }
      from = batch.nextBatch
    }
    if (!covered || uncertain) { throw Error('matrix_company_presentation_lookup_unconfirmed') }
  }
  if (command.readOnly) { throw Error('matrix_company_presentation_lookup_absent') }
  return sendConfirmedEvent(client, room.roomId, operation.transactionId, operation.content as Record<string, unknown>)
}
