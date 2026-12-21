import {
  ClientEvent,
  createClient,
  EventType,
  type MatrixClient,
  MatrixEvent,
  MatrixEventEvent,
  MsgType,
  NotificationCountType,
  Room,
  RoomEvent,
  RoomMemberEvent,
  RoomStateEvent,
  SyncState,
  User,
  UserEvent
} from 'matrix-js-sdk'
import type * as MatrixSdk from 'matrix-js-sdk'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { MatrixMessage, MatrixRoom, MatrixSdkConfiguration, MatrixSnapshot } from '../../shared/matrix'
import {
  createMatrixSnapshotDecoder,
  type MatrixEphemeralUpdate,
  type MatrixSnapshotUpdate
} from '../../shared/matrix-snapshot-lanes'

import { conversationRoom } from './conversations'
import { startMatrixSdk } from './sdk'
import type { MatrixSdkHostPort } from './sdk-host-port'
import { serveMatrixSdk } from './sdk-host-serve'
import { createRoomProjectionCache, type RoomProjectionGuard } from './sdk-room-projection'

vi.mock('matrix-js-sdk', async importOriginal => {
  const actual = await importOriginal<typeof MatrixSdk>()

  return {
    ...actual,
    createClient: vi.fn(),
    IndexedDBStore: class extends actual.MemoryStore {
      async startup() {}
      async save() {}
    }
  }
})

const alice = '@alice:test'
const bob = '@bob:test'
const carol = '@carol:test'
const ROOM_A = '!room-a:test'
const ROOM_B = '!room-b:test'
const ROOM_C = '!room-c:test'
const stops: Array<() => Promise<void>> = []

afterEach(async () => {
  for (const stop of stops.splice(0)) {
    await stop()
  }

  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
})

function makeRoom(
  client: MatrixClient,
  id: string,
  options: { name?: string; peer?: string; encrypted?: boolean } = {}
) {
  const room = new Room(id, client, alice)
  const peer = options.peer ?? bob

  const state = (type: string, content: object, stateKey = '', sender = alice) =>
    new MatrixEvent({ type, state_key: stateKey, sender, room_id: id, content })

  room.currentState.setStateEvents([
    state(EventType.RoomCreate, { room_version: '11' }),
    ...(options.encrypted === false
      ? []
      : [state(EventType.RoomEncryption, { algorithm: 'm.megolm.v1.aes-sha2' })]),
    ...(options.name ? [state(EventType.RoomName, { name: options.name })] : []),
    state(EventType.RoomMember, { membership: 'join', displayname: 'Alice' }, alice, alice),
    state(EventType.RoomMember, { membership: 'join', displayname: peer === bob ? 'Bob' : 'Carol' }, peer, peer)
  ])
  room.updateMyMembership('join')
  room.recalculate()
  client.store.storeRoom(room)

  return room
}

async function decryptFixtureEvent(event: MatrixEvent, body: string) {
  await event.attemptDecryption({
    decryptEvent: async () => ({
      clearEvent: { type: EventType.RoomMessage, content: { msgtype: MsgType.Text, body } },
      senderCurve25519Key: 'fixture',
      claimedEd25519Key: 'fixture'
    })
  } as unknown as Parameters<MatrixEvent['attemptDecryption']>[0])
}

async function makeMessageEvent(roomId: string, eventId: string, sender: string, body: string, ts: number) {
  const event = new MatrixEvent({
    type: EventType.RoomMessageEncrypted,
    event_id: eventId,
    room_id: roomId,
    sender,
    origin_server_ts: ts,
    content: { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: `cipher-${eventId}` }
  })

  await decryptFixtureEvent(event, body)

  return event
}

async function sdkFixture(setup: (client: MatrixClient) => void) {
  const actual = await vi.importActual<typeof MatrixSdk>('matrix-js-sdk')
  const client = actual.createClient({ baseUrl: 'https://matrix.test', userId: alice, deviceId: 'DEVICE' })
  vi.mocked(createClient).mockReturnValue(client)
  vi.stubGlobal('indexedDB', {})
  vi.spyOn(client, 'initRustCrypto').mockResolvedValue(undefined)
  vi.spyOn(client, 'getCrypto').mockReturnValue({
    globalBlacklistUnverifiedDevices: false,
    isEncryptionEnabledInRoom: vi.fn(async () => true)
  } as unknown as ReturnType<MatrixClient['getCrypto']>)
  vi.spyOn(client, 'startClient').mockResolvedValue(undefined)
  vi.spyOn(client, 'stopClient').mockImplementation(() => {})
  vi.spyOn(client, 'decryptEventIfNeeded').mockResolvedValue(undefined)
  vi.spyOn(client, 'createMessagesRequest').mockResolvedValue({ chunk: [] } as never)
  vi.spyOn(client, 'getAccountDataFromServer').mockResolvedValue({})
  vi.spyOn(client, 'setAccountDataRaw').mockResolvedValue({})
  setup(client)

  const snapshots: Array<{ snapshot: MatrixSnapshot; ephemeral?: MatrixEphemeralUpdate }> = []

  const sdk = await startMatrixSdk(
    {
      baseUrl: 'https://matrix.test',
      userId: alice,
      deviceId: 'DEVICE',
      accessToken: 'fixture',
      storageKey: btoa('0'.repeat(32))
    },
    vi.fn(),
    (snapshot, ephemeral) => snapshots.push({ snapshot, ephemeral }),
    undefined,
    () => {}
  )

  stops.push(sdk.stop)

  const latest = () => snapshots.at(-1)!.snapshot
  const roomOf = (id: string, snap = latest()) => snap.rooms.find(item => item.id === id)

  return { client, sdk, snapshots, latest, roomOf }
}

describe('createRoomProjectionCache unit behavior', () => {
  const makeGuard = (room: Room, overrides: Partial<RoomProjectionGuard> = {}): RoomProjectionGuard => ({
    room,
    membership: 'join',
    name: room.name,
    liveTimeline: room.getLiveTimeline(),
    liveEventCount: 0,
    liveLastEventId: undefined,
    pendingCount: 0,
    unreadTotal: 0,
    unreadHighlight: 0,
    plainVerdict: false,
    plainNeedsAsk: false,
    hasEncryptionState: true,
    membersPartial: false,
    direct: false,
    replaced: false,
    appBot: undefined,
    companyPrivateCosAgent: undefined,
    threadCount: 0,
    joinedMemberCount: 2,
    invitedMemberCount: 0,
    favouriteTag: false,
    favouriteOrder: undefined,
    lowPriorityTag: false,
    markedUnread: false,
    modelAccountData: undefined,
    titleAccountData: undefined,
    lookAccountData: undefined,
    legacyMovedAccountData: undefined,
    readyForDecrypt: true,
    ...overrides
  })

  const makeProjected = (id: string, extra: Partial<MatrixRoom> = {}): MatrixRoom => ({
    id,
    name: id,
    membership: 'join',
    encrypted: true,
    participants: [{ userId: alice, membership: 'join' }],
    ...extra
  })

  it('reuses exact MatrixRoom and array references for clean rooms and no-op dirty re-projections', async () => {
    const actual = await vi.importActual<typeof MatrixSdk>('matrix-js-sdk')
    const client = actual.createClient({ baseUrl: 'https://matrix.test', userId: alice, deviceId: 'DEVICE' })
    const roomA = makeRoom(client, ROOM_A, { name: 'Alpha' })
    const roomB = makeRoom(client, ROOM_B, { name: 'Beta' })

    const cache = createRoomProjectionCache()
    const guardA = makeGuard(roomA)
    const guardB = makeGuard(roomB)

    const projA = cache.commitProjected(ROOM_A, guardA, makeProjected(ROOM_A, { name: 'Alpha' }), false, false)
    const projB = cache.commitProjected(ROOM_B, guardB, makeProjected(ROOM_B, { name: 'Beta' }), false, false)
    const firstList = cache.finalizeRooms([projA, projB], new Set([ROOM_A, ROOM_B]))
    const rev1 = cache.roomsRevision()

    // Clean pass: exact references returned.
    expect(cache.getReusable(ROOM_A, guardA, () => undefined)?.projected).toBe(projA)
    expect(cache.getReusable(ROOM_B, guardB, () => undefined)?.projected).toBe(projB)
    const secondList = cache.finalizeRooms([projA, projB], new Set([ROOM_A, ROOM_B]))
    expect(secondList).toBe(firstList)
    expect(cache.roomsRevision()).toBe(rev1)

    // No-op dirty event on roomB: structurally identical projection keeps exact reference.
    cache.markRoomDirty(ROOM_B)
    expect(cache.getReusable(ROOM_B, guardB, () => undefined)).toBeUndefined()
    expect(cache.getReusable(ROOM_A, guardA, () => undefined)?.projected).toBe(projA)
    const projBNoop = cache.commitProjected(ROOM_B, guardB, makeProjected(ROOM_B, { name: 'Beta' }), false, false)
    expect(projBNoop).toBe(projB)
    expect(cache.finalizeRooms([projA, projBNoop], new Set([ROOM_A, ROOM_B]))).toBe(firstList)
    expect(cache.roomsRevision()).toBe(rev1)

    // Real change on roomB: roomB gets a new reference, roomA stays identical, revisions advance.
    cache.markRoomDirty(ROOM_B)
    const projBUpdated = cache.commitProjected(
      ROOM_B,
      guardB,
      makeProjected(ROOM_B, { name: 'Beta Renamed' }),
      false,
      false
    )
    expect(projBUpdated).not.toBe(projB)
    const thirdList = cache.finalizeRooms([projA, projBUpdated], new Set([ROOM_A, ROOM_B]))
    expect(thirdList).not.toBe(firstList)
    expect(thirdList[0]).toBe(projA)
    expect(thirdList[1]).toBe(projBUpdated)
    expect(cache.roomsRevision()).toBeGreaterThan(rev1)
  })

  it('observeUnreadCounts dirties only the room whose count changed and evictRoom dirties upgrade links', async () => {
    const actual = await vi.importActual<typeof MatrixSdk>('matrix-js-sdk')
    const client = actual.createClient({ baseUrl: 'https://matrix.test', userId: alice, deviceId: 'DEVICE' })
    const roomA = makeRoom(client, ROOM_A, { name: 'Alpha' })
    const roomB = makeRoom(client, ROOM_B, { name: 'Beta' })

    const cache = createRoomProjectionCache()
    cache.commitProjected(
      ROOM_A,
      makeGuard(roomA),
      makeProjected(ROOM_A, { successor: { roomId: ROOM_B, state: 'open' } }),
      false,
      false
    )
    cache.commitProjected(ROOM_B, makeGuard(roomB), makeProjected(ROOM_B), false, false)
    cache.finalizeRooms(
      [cache.cachedEntry(ROOM_A)!.projected, cache.cachedEntry(ROOM_B)!.projected],
      new Set([ROOM_A, ROOM_B])
    )

    expect(cache.observeUnreadCounts([roomA, roomB])).toBe(true)
    cache.finalizeRooms(
      [cache.cachedEntry(ROOM_A)!.projected, cache.cachedEntry(ROOM_B)!.projected],
      new Set([ROOM_A, ROOM_B])
    )

    // No change -> returns false and dirties nothing.
    expect(cache.observeUnreadCounts([roomA, roomB])).toBe(false)
    expect(cache.isRoomDirty(ROOM_A)).toBe(false)
    expect(cache.isRoomDirty(ROOM_B)).toBe(false)

    // Only roomB unread changes -> only roomB dirtied.
    roomB.setUnreadNotificationCount(NotificationCountType.Total, 3)
    expect(cache.observeUnreadCounts([roomA, roomB])).toBe(true)
    expect(cache.isRoomDirty(ROOM_A)).toBe(false)
    expect(cache.isRoomDirty(ROOM_B)).toBe(true)

    // Evicting roomB dirties roomA because roomA's successor pointed at roomB.
    cache.evictRoom(ROOM_B)
    expect(cache.isRoomDirty(ROOM_A)).toBe(true)
  })

  it('stabilizeMessages preserves MatrixMessage references on append and array identity when unchanged', () => {
    const cache = createRoomProjectionCache()
    const msg = (id: string, body: string): MatrixMessage =>
      ({
        id,
        sender: alice,
        body,
        timestamp: 1,
        own: true,
        encrypted: true,
        decryptionFailed: false,
        pending: false,
        failed: false,
        attachment: false,
        readBy: []
      }) as MatrixMessage

    const first = cache.stabilizeMessages(ROOM_A, [msg('$1', 'hello'), msg('$2', 'world')])
    const rev1 = cache.messagesRevision()

    // Identical content in freshly allocated objects -> exact same array & elements.
    const same = cache.stabilizeMessages(ROOM_A, [msg('$1', 'hello'), msg('$2', 'world')])
    expect(same).toBe(first)
    expect(cache.messagesRevision()).toBe(rev1)

    // Appending a 3rd message preserves exact object identity for $1 and $2.
    const appended = cache.stabilizeMessages(ROOM_A, [msg('$1', 'hello'), msg('$2', 'world'), msg('$3', 'new')])
    expect(appended).not.toBe(first)
    expect(appended[0]).toBe(first[0])
    expect(appended[1]).toBe(first[1])
    expect(appended[2]?.id).toBe('$3')
    expect(cache.messagesRevision()).toBeGreaterThan(rev1)
  })
})

describe('startMatrixSdk incremental room projection', () => {
  it('keeps the latest public receipt on retained messages during a limited sync gap', async () => {
    vi.useFakeTimers()
    const f = await sdkFixture(client => { makeRoom(client, ROOM_A) })
    const room = f.client.getRoom(ROOM_A)!
    const sent = await makeMessageEvent(ROOM_A, '$sent', alice, 'Hello', 10_000)
    await room.addLiveEvents([sent], { addToState: true })
    f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
    await f.sdk.command({ kind: 'select', roomId: ROOM_A })
    await vi.advanceTimersByTimeAsync(50)
    expect(f.latest().messages[0]?.readBy).toEqual([])

    const receipt = new MatrixEvent({
      type: EventType.Receipt, room_id: ROOM_A,
      content: { '$sent': { 'm.read': { [bob]: { ts: 11_000 } } } }
    })
    room.addReceipt(receipt)
    f.client.emit(RoomEvent.Receipt, receipt, room)
    await vi.advanceTimersByTimeAsync(50)
    expect(f.snapshots.at(-1)?.ephemeral?.readBy).toEqual({ '$sent': [bob] })

    room.resetLiveTimeline('gap')
    vi.spyOn(f.client, 'createMessagesRequest').mockImplementation(() => new Promise(() => {}))
    f.client.emit(RoomEvent.TimelineReset, room, room.getUnfilteredTimelineSet(), true)
    await vi.advanceTimersByTimeAsync(50)
    expect(f.latest().messages[0]).toMatchObject({ id: '$sent', readBy: [bob] })
  })

  it('withdraws the join action when a newly observed replacement does not confirm its predecessor', async () => {
    vi.useFakeTimers()
    const f = await sdkFixture(client => {
      const old = makeRoom(client, ROOM_A)
      old.currentState.setStateEvents([new MatrixEvent({
        type: EventType.RoomTombstone, room_id: ROOM_A, state_key: '', sender: alice,
        content: { replacement_room: ROOM_B }
      })])
    })
    f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
    await vi.advanceTimersByTimeAsync(50)
    expect(f.roomOf(ROOM_A)?.successor).toEqual({ roomId: ROOM_B, state: 'join', backlink: 'pending' })

    const unrelated = makeRoom(f.client, ROOM_B)
    f.client.emit(ClientEvent.Room, unrelated)
    await vi.advanceTimersByTimeAsync(50)
    expect(f.roomOf(ROOM_A)?.successor).toEqual({ roomId: ROOM_B, state: 'unconfirmed' })
  })

  it('withdraws the history link when a hidden predecessor loses its tombstone', async () => {
    vi.useFakeTimers()
    const f = await sdkFixture(client => {
      const old = makeRoom(client, ROOM_A)
      const replacement = makeRoom(client, ROOM_B)
      old.currentState.setStateEvents([new MatrixEvent({
        type: EventType.RoomTombstone, room_id: ROOM_A, state_key: '', sender: alice,
        content: { replacement_room: ROOM_B }
      })])
      replacement.currentState.setStateEvents([new MatrixEvent({
        type: EventType.RoomCreate, room_id: ROOM_B, state_key: '', sender: alice,
        content: { room_version: '11', predecessor: { room_id: ROOM_A } }
      })])
    })
    f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
    await vi.advanceTimersByTimeAsync(50)
    expect(f.roomOf(ROOM_A)).toBeUndefined()
    expect(f.roomOf(ROOM_B)?.predecessor).toEqual({ roomId: ROOM_A })

    const old = f.client.getRoom(ROOM_A)!
    const cleared = new MatrixEvent({
      type: EventType.RoomTombstone, room_id: ROOM_A, state_key: '', sender: alice, content: {}
    })
    old.currentState.setStateEvents([cleared])
    f.client.emit(RoomStateEvent.Events, cleared, old.currentState, null)
    await vi.advanceTimersByTimeAsync(50)
    expect(f.roomOf(ROOM_A)).toBeDefined()
    expect(f.roomOf(ROOM_B)?.predecessor).toBeUndefined()
  })

  it('retains exact object identity (===) for untouched rooms on timeline, receipt, decrypt, redaction, typing, and state events', async () => {
    vi.useFakeTimers()

    const f = await sdkFixture(client => {
      makeRoom(client, ROOM_A, { name: 'Alpha', peer: bob })
      makeRoom(client, ROOM_B, { name: 'Beta', peer: bob })
      makeRoom(client, ROOM_C, { name: 'Gamma', peer: carol })
    })

    f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
    const initialSnap = f.latest()
    const initialA = f.roomOf(ROOM_A, initialSnap)!
    const initialB = f.roomOf(ROOM_B, initialSnap)!
    const initialC = f.roomOf(ROOM_C, initialSnap)!

    // 1. Selecting a room preserves exact rooms array & room object references.
    await f.sdk.command({ kind: 'select', roomId: ROOM_A })
    expect(f.latest().rooms).toBe(initialSnap.rooms)
    expect(f.roomOf(ROOM_A)).toBe(initialA)
    expect(f.roomOf(ROOM_B)).toBe(initialB)
    expect(f.roomOf(ROOM_C)).toBe(initialC)

    // 2. Timeline event in room B: room B updates; rooms A & C keep exact === identity.
    const roomB = f.client.getRoom(ROOM_B)!
    const msg1 = await makeMessageEvent(ROOM_B, '$b1', bob, 'Hello from Beta', 10_000)
    await roomB.addLiveEvents([msg1], { addToState: true })
    f.client.emit(RoomEvent.Timeline, msg1, roomB, false, false, { liveEvent: true, timeline: roomB.getLiveTimeline() })
    await vi.advanceTimersByTimeAsync(50)

    const afterTimeline = f.latest()
    expect(f.roomOf(ROOM_A, afterTimeline)).toBe(initialA)
    expect(f.roomOf(ROOM_C, afterTimeline)).toBe(initialC)
    expect(f.roomOf(ROOM_B, afterTimeline)).not.toBe(initialB)
    expect(f.roomOf(ROOM_B, afterTimeline)?.preview?.text).toBe('Hello from Beta')
    const afterTimelineB = f.roomOf(ROOM_B, afterTimeline)!

    // 3. Typing in room B (ephemeral lane), followed by timeline event in room C:
    //    room B keeps its typing indicator AND room A still keeps exact === identity!
    const bobInB = roomB.getMember(bob)!
    bobInB.typing = true
    f.client.emit(RoomMemberEvent.Typing, new MatrixEvent({ type: EventType.Typing, content: { user_ids: [bob] } }), bobInB)
    await vi.advanceTimersByTimeAsync(50)

    const afterTyping = f.latest()
    expect(f.roomOf(ROOM_A, afterTyping)).toBe(initialA)
    expect(f.roomOf(ROOM_C, afterTyping)).toBe(initialC)
    expect(f.roomOf(ROOM_B, afterTyping)?.typing).toEqual([bob])
    const typingB = f.roomOf(ROOM_B, afterTyping)!

    const roomC = f.client.getRoom(ROOM_C)!
    const msgC = await makeMessageEvent(ROOM_C, '$c1', carol, 'Hi from Gamma', 11_000)
    await roomC.addLiveEvents([msgC], { addToState: true })
    f.client.emit(RoomEvent.Timeline, msgC, roomC, false, false, { liveEvent: true, timeline: roomC.getLiveTimeline() })
    await vi.advanceTimersByTimeAsync(50)

    const afterRoomC = f.latest()
    expect(f.roomOf(ROOM_A, afterRoomC)).toBe(initialA)
    expect(f.roomOf(ROOM_B, afterRoomC)).toBe(typingB)
    expect(f.roomOf(ROOM_B, afterRoomC)?.typing).toEqual([bob])
    expect(f.roomOf(ROOM_C, afterRoomC)?.preview?.text).toBe('Hi from Gamma')
    const updatedC = f.roomOf(ROOM_C, afterRoomC)!

    // Clear typing in room B.
    bobInB.typing = false
    f.client.emit(RoomMemberEvent.Typing, new MatrixEvent({ type: EventType.Typing, content: { user_ids: [] } }), bobInB)
    await vi.advanceTimersByTimeAsync(50)
    expect(f.roomOf(ROOM_B)?.typing).toBeUndefined()
    expect(f.roomOf(ROOM_A)).toBe(initialA)
    expect(f.roomOf(ROOM_C)).toBe(updatedC)

    // 4. Own read receipt in room B: room B updates unread, rooms A & C keep === identity.
    const receiptEvent = new MatrixEvent({
      type: EventType.Receipt,
      room_id: ROOM_B,
      content: { '$b1': { 'm.read': { [alice]: { ts: 12_000 } } } }
    })
    roomB.addReceipt(receiptEvent)
    f.client.emit(RoomEvent.Receipt, receiptEvent, roomB)
    await vi.advanceTimersByTimeAsync(50)

    expect(f.roomOf(ROOM_A)).toBe(initialA)
    expect(f.roomOf(ROOM_C)).toBe(updatedC)
    expect(f.roomOf(ROOM_B)?.unread).toBe(false)
    expect(f.roomOf(ROOM_B)).not.toBe(afterTimelineB)

    // 5. Decryption event in room B: room B re-projects; rooms A & C keep === identity.
    const encryptedEvent = new MatrixEvent({
      type: EventType.RoomMessageEncrypted,
      event_id: '$b2',
      room_id: ROOM_B,
      sender: bob,
      origin_server_ts: 13_000,
      content: { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'cipher' }
    })
    await roomB.addLiveEvents([encryptedEvent], { addToState: true })
    f.client.emit(RoomEvent.Timeline, encryptedEvent, roomB, false, false, {
      liveEvent: true,
      timeline: roomB.getLiveTimeline()
    })
    await vi.advanceTimersByTimeAsync(50)
    // Preview reconciliation preserves the last readable preview until decryption succeeds.
    expect(f.roomOf(ROOM_B)?.preview?.text).toBe('Hello from Beta')
    expect(f.roomOf(ROOM_A)).toBe(initialA)
    expect(f.roomOf(ROOM_C)).toBe(updatedC)

    await decryptFixtureEvent(encryptedEvent, 'Decrypted secret')
    f.client.emit(MatrixEventEvent.Decrypted, encryptedEvent)
    await vi.advanceTimersByTimeAsync(50)

    expect(f.roomOf(ROOM_B)?.preview?.text).toBe('Decrypted secret')
    expect(f.roomOf(ROOM_A)).toBe(initialA)
    expect(f.roomOf(ROOM_C)).toBe(updatedC)

    // 6. Redaction in room B: room B updates preview; rooms A & C keep === identity.
    const redaction = new MatrixEvent({
      type: EventType.RoomRedaction,
      event_id: '$red1',
      room_id: ROOM_B,
      sender: bob,
      origin_server_ts: 14_000,
      redacts: '$b2',
      content: {}
    })
    encryptedEvent.makeRedacted(redaction, roomB)
    f.client.emit(RoomEvent.Redaction, redaction, roomB)
    await vi.advanceTimersByTimeAsync(50)

    expect(f.roomOf(ROOM_B)?.preview?.text).not.toBe('Decrypted secret')
    expect(f.roomOf(ROOM_A)).toBe(initialA)
    expect(f.roomOf(ROOM_C)).toBe(updatedC)

    // 7. Room name / state / membership / power-level change in room B: room B updates; rooms A & C keep === identity.
    const renameEvent = new MatrixEvent({
      type: EventType.RoomName,
      state_key: '',
      sender: alice,
      room_id: ROOM_B,
      content: { name: 'Beta 2.0' }
    })
    roomB.currentState.setStateEvents([renameEvent])
    roomB.recalculate()
    f.client.emit(RoomEvent.Name, roomB)
    await vi.advanceTimersByTimeAsync(50)

    expect(f.roomOf(ROOM_B)?.name).toBe('Beta 2.0')
    expect(f.roomOf(ROOM_A)).toBe(initialA)
    expect(f.roomOf(ROOM_C)).toBe(updatedC)

    // Topic state event in room B via RoomStateEvent.Events -> updates room B, rooms A & C keep === identity.
    const topicEventB = new MatrixEvent({
      type: EventType.RoomTopic,
      state_key: '',
      sender: alice,
      room_id: ROOM_B,
      content: { topic: 'Beta topic' }
    })
    roomB.currentState.setStateEvents([topicEventB])
    f.client.emit(RoomStateEvent.Events, topicEventB, roomB.currentState, null)
    await vi.advanceTimersByTimeAsync(50)

    expect(f.roomOf(ROOM_B)?.topic).toBe('Beta topic')
    expect(f.roomOf(ROOM_A)).toBe(initialA)
    expect(f.roomOf(ROOM_C)).toBe(updatedC)

    // Membership change in room B via RoomStateEvent.Members -> updates room B, rooms A & C keep === identity.
    const dave = '@dave:test'
    const daveMemberEvent = new MatrixEvent({
      type: EventType.RoomMember,
      state_key: dave,
      sender: dave,
      room_id: ROOM_B,
      content: { membership: 'join', displayname: 'Dave' }
    })
    roomB.currentState.setStateEvents([daveMemberEvent])
    f.client.emit(RoomStateEvent.Members, daveMemberEvent, roomB.currentState, roomB.getMember(dave)!)
    await vi.advanceTimersByTimeAsync(50)

    expect(f.roomOf(ROOM_B)?.participants?.some(p => p.userId === dave)).toBe(true)
    expect(f.roomOf(ROOM_A)).toBe(initialA)
    expect(f.roomOf(ROOM_C)).toBe(updatedC)

    // 8. Steady SYNCING -> SYNCING with unread count change ONLY on room B:
    //    room B updates, rooms A & C keep === identity!
    f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Prepared)
    const afterFirstSyncingA = f.roomOf(ROOM_A)!
    const afterFirstSyncingC = f.roomOf(ROOM_C)!
    roomB.setUnreadNotificationCount(NotificationCountType.Total, 5)
    f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Syncing)

    expect(f.roomOf(ROOM_B)?.unreadNotifications).toBe(5)
    expect(f.roomOf(ROOM_A)).toBe(afterFirstSyncingA)
    expect(f.roomOf(ROOM_C)).toBe(afterFirstSyncingC)
  })

  it('invalidates rooms on user displayname/avatar change and sync reset, matching full projection 100%', async () => {
    vi.useFakeTimers()

    const f = await sdkFixture(client => {
      makeRoom(client, ROOM_A, { name: 'Alpha', peer: bob })
      makeRoom(client, ROOM_B, { peer: bob })
      makeRoom(client, ROOM_C, { name: 'Gamma', peer: carol })
      const directEvent = new MatrixEvent({
        type: EventType.Direct,
        content: { [bob]: [ROOM_B], [carol]: [ROOM_C] }
      })
      client.store.storeAccountDataEvents([directEvent])
    })

    f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
    const initialC = f.roomOf(ROOM_C)!

    // Peer (Bob) avatar & displayName update: rooms containing Bob invalidate, Carol's room stays ===.
    const roomB = f.client.getRoom(ROOM_B)!
    const bobMemberEvent = new MatrixEvent({
      type: EventType.RoomMember,
      state_key: bob,
      sender: bob,
      room_id: ROOM_B,
      content: { membership: 'join', displayname: 'Bobby', avatar_url: 'mxc://matrix.test/bob-avatar' }
    })
    roomB.currentState.setStateEvents([bobMemberEvent])
    roomB.recalculate()
    const bobUser = new User(bob)
    bobUser.displayName = 'Bobby'
    bobUser.avatarUrl = 'mxc://matrix.test/bob-avatar'
    f.client.emit(UserEvent.DisplayName, undefined, bobUser)
    f.client.emit(UserEvent.AvatarUrl, undefined, bobUser)
    await vi.advanceTimersByTimeAsync(50)

    expect(f.roomOf(ROOM_B)?.name).toBe('Bobby')
    expect(f.roomOf(ROOM_B)?.peerAvatarMxc).toBe('mxc://matrix.test/bob-avatar')
    expect(f.roomOf(ROOM_C)).toBe(initialC)

    // Sync reset (RECONNECTING -> PREPARED) invalidates all rooms and produces 100% parity with fresh conversationRoom().
    const roomC = f.client.getRoom(ROOM_C)!
    const topicEvent = new MatrixEvent({
      type: EventType.RoomTopic,
      state_key: '',
      sender: alice,
      room_id: ROOM_C,
      content: { topic: 'Updated after reconnect' }
    })
    roomC.currentState.setStateEvents([topicEvent])

    f.client.emit(ClientEvent.Sync, SyncState.Reconnecting, SyncState.Syncing)
    f.client.emit(ClientEvent.Sync, SyncState.Prepared, SyncState.Reconnecting)

    const projectedC = f.roomOf(ROOM_C)!
    expect(projectedC.topic).toBe('Updated after reconnect')

    // Compare against a fresh full conversationRoom() projection for every room.
    const directRooms = new Set([ROOM_B, ROOM_C])
    for (const id of [ROOM_A, ROOM_B, ROOM_C]) {
      const native = f.client.getRoom(id)!
      const expected = conversationRoom(f.client, native, { directRooms, plainConfirmed: false })
      const actualRoom = f.roomOf(id)!
      expect(actualRoom.name).toBe(expected.name)
      expect(actualRoom.topic).toBe(expected.topic)
      expect(actualRoom.peerAvatarMxc).toBe(expected.peerAvatarMxc)
      expect(actualRoom.unreadNotifications).toBe(expected.unreadNotifications)
      expect(actualRoom.membership).toBe(expected.membership)
      expect(actualRoom.participants).toEqual(expected.participants)
    }
  })

  it('delivers lanes end-to-end through serveMatrixSdk without invoking JSON.stringify', async () => {
    vi.useFakeTimers()

    const actual = await vi.importActual<typeof MatrixSdk>('matrix-js-sdk')
    const client = actual.createClient({ baseUrl: 'https://matrix.test', userId: alice, deviceId: 'DEVICE' })
    vi.mocked(createClient).mockReturnValue(client)
    vi.stubGlobal('indexedDB', {})
    vi.spyOn(client, 'initRustCrypto').mockResolvedValue(undefined)
    vi.spyOn(client, 'getCrypto').mockReturnValue({
      globalBlacklistUnverifiedDevices: false,
      isEncryptionEnabledInRoom: vi.fn(async () => true)
    } as unknown as ReturnType<MatrixClient['getCrypto']>)
    vi.spyOn(client, 'startClient').mockResolvedValue(undefined)
    vi.spyOn(client, 'stopClient').mockImplementation(() => {})
    vi.spyOn(client, 'decryptEventIfNeeded').mockResolvedValue(undefined)
    vi.spyOn(client, 'createMessagesRequest').mockResolvedValue({ chunk: [] } as never)
    vi.spyOn(client, 'getAccountDataFromServer').mockResolvedValue({})
    vi.spyOn(client, 'setAccountDataRaw').mockResolvedValue({})

    const roomA = makeRoom(client, ROOM_A, { name: 'Alpha', peer: bob })
    const roomB = makeRoom(client, ROOM_B, { name: 'Beta', peer: carol })

    const updates: MatrixSnapshotUpdate[] = []
    const decoder = createMatrixSnapshotDecoder()
    const host: MatrixSdkHostPort = {
      configuration: async () =>
        ({
          baseUrl: 'https://matrix.test',
          userId: alice,
          deviceId: 'DEVICE',
          accessToken: 'fixture',
          storageKey: btoa('0'.repeat(32))
        }) as MatrixSdkConfiguration,
      refresh: vi.fn(),
      snapshot: vi.fn(),
      snapshotUpdate: update => {
        updates.push(update)
        decoder.apply(update)
      },
      invocation: vi.fn(),
      commands: () => {},
      result: vi.fn()
    }

    const { started } = serveMatrixSdk(host)
    const sdk = await started
    stops.push(sdk.stop)

    client.emit(ClientEvent.Sync, SyncState.Prepared, null)
    await sdk.command({ kind: 'select', roomId: ROOM_A })

    const stringifySpy = vi.spyOn(JSON, 'stringify')

    try {
      const beforeRoomA = decoder.current()!.rooms.find(r => r.id === ROOM_A)!

      // Timeline event in room B
      const msgB = await makeMessageEvent(ROOM_B, '$b-lane', carol, 'Lane check', 20_000)
      await roomB.addLiveEvents([msgB], { addToState: true })
      client.emit(RoomEvent.Timeline, msgB, roomB, false, false, { liveEvent: true, timeline: roomB.getLiveTimeline() })
      await vi.advanceTimersByTimeAsync(50)

      // Timeline event in open room A
      const msgA = await makeMessageEvent(ROOM_A, '$a-lane', bob, 'Open room check', 21_000)
      await roomA.addLiveEvents([msgA], { addToState: true })
      client.emit(RoomEvent.Timeline, msgA, roomA, false, false, { liveEvent: true, timeline: roomA.getLiveTimeline() })
      await vi.advanceTimersByTimeAsync(50)

      // Typing in room B (ephemeral lane)
      const carolInB = roomB.getMember(carol)!
      carolInB.typing = true
      client.emit(RoomMemberEvent.Typing, new MatrixEvent({ type: EventType.Typing, content: { user_ids: [carol] } }), carolInB)
      await vi.advanceTimersByTimeAsync(50)

      const decoded = decoder.current()!
      expect(decoded.rooms.find(r => r.id === ROOM_B)?.preview?.text).toBe('Lane check')
      expect(decoded.rooms.find(r => r.id === ROOM_B)?.typing).toEqual([carol])
      expect(decoded.messages.some(m => m.id === '$a-lane' && m.body === 'Open room check')).toBe(true)
      expect(updates.some(u => u.kind === 'delta' && Boolean(u.roster))).toBe(true)
      expect(updates.some(u => u.kind === 'delta' && Boolean(u.openRoom))).toBe(true)
      expect(updates.some(u => u.kind === 'delta' && Boolean(u.ephemeral))).toBe(true)
      expect(beforeRoomA.id).toBe(ROOM_A)
      expect(stringifySpy).not.toHaveBeenCalled()
    } finally {
      stringifySpy.mockRestore()
    }
  })
})
