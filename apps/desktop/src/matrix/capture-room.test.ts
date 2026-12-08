import {
  ClientEvent,
  createClient,
  EventType,
  type MatrixClient,
  MatrixEvent,
  MsgType,
  NotificationCountType,
  Room,
  RoomEvent,
  RoomStateEvent,
  SyncState
} from 'matrix-js-sdk'
import type * as MatrixSdk from 'matrix-js-sdk'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { MatrixSnapshot } from '../../shared/matrix'
import { MATRIX_ASSISTANT_ROOM_TYPE } from '../../shared/matrix-assistant-room'

import {
  captureRoomAccountDataId,
  hasCaptureRoomStateEvent,
  isCaptureRoom,
  MATRIX_CAPTURE_ROOM_EVENT_TYPE
} from './capture-room'
import { $matrixLastChatByAccount, matrixChatRoomToOpen, rememberMatrixLastChat } from './last-chat'
import { watchMatrixNotifications } from './notifications'
import { searchLoadedPrivateMessages, searchPersonalMessages } from './personal-message-search'
import { matrixChatRailBadge } from './rail-badges'
import { roomSelection } from './room-navigation'
import { filterMatrixRoster, projectMatrixRoster } from './roster-model'
import { startMatrixSdk } from './sdk'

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
const assistant = '@assistant:test'
const CAPTURE = '!capture:test'
const FRIEND = '!friend:test'
const ASSISTANT_ROOM = '!assistant:test'
const stops: Array<() => Promise<void>> = []

afterEach(async () => {
  for (const stop of stops.splice(0)) {
    await stop()
  }

  $matrixLastChatByAccount.set({})
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
})

interface RoomShape {
  name?: string
  membership?: 'join' | 'invite'
  roomType?: string
  encrypted?: boolean
  captureState?: { stateKey?: string; content?: Record<string, unknown>; redacted?: boolean }
  unreadTotal?: number
  unreadHighlight?: number
  peer?: string
}

function addRoom(client: MatrixClient, id: string, shape: RoomShape = {}) {
  const value = new Room(id, client, alice, { timelineSupport: true })

  const state = (type: string, content: object, stateKey = '', sender = alice) =>
    new MatrixEvent({ type, state_key: stateKey, sender, room_id: id, content })

  const events: MatrixEvent[] = [
    state(EventType.RoomCreate, {
      room_version: '11',
      ...(shape.roomType ? { type: shape.roomType } : {})
    }),
    state(EventType.RoomMember, { membership: shape.membership ?? 'join' }, alice, alice)
  ]

  if (shape.peer) {
    events.push(state(EventType.RoomMember, { membership: 'join' }, shape.peer, shape.peer))
  }

  if (shape.name) {
    events.push(state(EventType.RoomName, { name: shape.name }))
  }

  if (shape.encrypted) {
    events.push(state(EventType.RoomEncryption, { algorithm: 'm.megolm.v1.aes-sha2' }))
  }

  if (shape.captureState) {
    const marker = state(
      MATRIX_CAPTURE_ROOM_EVENT_TYPE,
      shape.captureState.content ?? {},
      shape.captureState.stateKey ?? ''
    )

    if (shape.captureState.redacted) {
      vi.spyOn(marker, 'isRedacted').mockReturnValue(true)
    }

    events.push(marker)
  }

  value.currentState.setStateEvents(events)
  value.updateMyMembership(shape.membership ?? 'join')

  if (shape.name) {
    value.name = shape.name
  }

  if (shape.unreadTotal !== undefined) {
    value.setUnreadNotificationCount(NotificationCountType.Total, shape.unreadTotal)
  }

  if (shape.unreadHighlight !== undefined) {
    value.setUnreadNotificationCount(NotificationCountType.Highlight, shape.unreadHighlight)
  }

  client.store.storeRoom(value)

  return value
}

function setAccountData(client: MatrixClient, type: string, content: Record<string, unknown>) {
  const event = new MatrixEvent({ type, content })
  client.store.storeAccountDataEvents([event])

  return event
}

async function sdkFixture(setup: (client: MatrixClient) => void) {
  const actual = await vi.importActual<typeof MatrixSdk>('matrix-js-sdk')

  const client = actual.createClient({
    baseUrl: 'https://matrix.test',
    userId: alice,
    deviceId: 'DEVICE',
    timelineSupport: true,
    fetchFn: vi.fn(async () => Response.json({ chunk: [] })) as unknown as typeof globalThis.fetch
  })

  vi.mocked(createClient).mockReturnValue(client)
  vi.stubGlobal('indexedDB', {})
  vi.spyOn(client, 'initRustCrypto').mockResolvedValue(undefined)
  vi.spyOn(client, 'getCrypto').mockReturnValue({
    globalBlacklistUnverifiedDevices: false,
    isEncryptionEnabledInRoom: async (id: string) => Boolean(client.getRoom(id)?.hasEncryptionStateEvent())
  } as unknown as ReturnType<MatrixClient['getCrypto']>)
  vi.spyOn(client, 'startClient').mockResolvedValue(undefined)
  vi.spyOn(client, 'stopClient').mockImplementation(() => {})
  vi.spyOn(client, 'getAccountDataFromServer').mockResolvedValue({})
  vi.spyOn(client, 'setAccountDataRaw').mockResolvedValue({})
  setup(client)

  const snapshots: MatrixSnapshot[] = []

  const sdk = await startMatrixSdk(
    {
      baseUrl: 'https://matrix.test',
      userId: alice,
      deviceId: 'DEVICE',
      accessToken: 'fixture',
      storageKey: btoa('0'.repeat(32))
    },
    vi.fn(),
    value => snapshots.push(value),
    undefined,
    () => {}
  )

  stops.push(sdk.stop)

  return { client, sdk, snapshots, latest: () => snapshots.at(-1)! }
}

describe('capture room classification helpers', () => {
  it('matches room_id and roomId account data shapes and safely ignores absent or malformed data', async () => {
    const actual = await vi.importActual<typeof MatrixSdk>('matrix-js-sdk')
    const client = actual.createClient({ baseUrl: 'https://matrix.test', userId: alice, deviceId: 'DEVICE' })

    expect(captureRoomAccountDataId(client)).toBeNull()

    setAccountData(client, MATRIX_CAPTURE_ROOM_EVENT_TYPE, { room_id: CAPTURE })
    expect(captureRoomAccountDataId(client)).toBe(CAPTURE)

    setAccountData(client, MATRIX_CAPTURE_ROOM_EVENT_TYPE, { roomId: '!alt-capture:test' })
    expect(captureRoomAccountDataId(client)).toBe('!alt-capture:test')

    for (const malformed of [
      null,
      undefined,
      'not-an-object',
      ['!array:test'],
      {},
      { room_id: '' },
      { room_id: 'no-bang:test' },
      { room_id: '!' },
      { room_id: '!has space:test' },
      { room_id: `!${'a'.repeat(1025)}` },
      { room_id: 42 },
      { roomId: 'invalid' }
    ]) {
      const stubClient = {
        getAccountData: () => ({ getContent: () => malformed }) as unknown as MatrixEvent
      }

      expect(captureRoomAccountDataId(stubClient)).toBeNull()
    }

    const throwingClient = {
      getAccountData: () => {
        throw new Error('corrupt store')
      }
    }

    expect(captureRoomAccountDataId(throwingClient)).toBeNull()
  })

  it('detects io.atum.capture_room state events on empty or custom state keys while ignoring redacted/absent ones', async () => {
    const actual = await vi.importActual<typeof MatrixSdk>('matrix-js-sdk')
    const client = actual.createClient({ baseUrl: 'https://matrix.test', userId: alice, deviceId: 'DEVICE' })

    const plain = addRoom(client, FRIEND)
    const emptyContent = addRoom(client, '!cap-empty:test', { captureState: { stateKey: '', content: {} } })
    const customKey = addRoom(client, '!cap-key:test', { captureState: { stateKey: 'voice', content: { v: 1 } } })
    const redacted = addRoom(client, '!cap-redacted:test', { captureState: { stateKey: '', redacted: true } })

    expect(hasCaptureRoomStateEvent(plain)).toBe(false)
    expect(hasCaptureRoomStateEvent(emptyContent)).toBe(true)
    expect(hasCaptureRoomStateEvent(customKey)).toBe(true)
    expect(hasCaptureRoomStateEvent(redacted)).toBe(false)
    expect(isCaptureRoom(client, plain)).toBe(false)
    expect(isCaptureRoom(client, emptyContent)).toBe(true)
    expect(isCaptureRoom(client, customKey)).toBe(true)
    expect(isCaptureRoom(client, redacted)).toBe(false)
  })
})

describe('SDK snapshot, selection, unread, and roster exclusion', () => {
  it('hides capture rooms by state event without leaving/deleting on the server and excludes unread badges and roster search', async () => {
    const f = await sdkFixture(client => {
      addRoom(client, CAPTURE, {
        name: 'Voice capture',
        captureState: { stateKey: '', content: { v: 1 } },
        unreadTotal: 5,
        unreadHighlight: 2
      })
      addRoom(client, FRIEND, { name: 'Alice & Bob', peer: bob })
    })

    const leave = vi.spyOn(f.client, 'leave')
    const forget = vi.spyOn(f.client, 'forget')

    f.client.emit(ClientEvent.Sync, SyncState.Prepared, null, { fromCache: false })

    const snapshot = f.latest()
    expect(snapshot.rooms.map(room => room.id)).toEqual([FRIEND])
    expect(snapshot.departedRoomIds).toContain(CAPTURE)
    expect(leave).not.toHaveBeenCalled()
    expect(forget).not.toHaveBeenCalled()

    // Unread/highlight counts on the hidden capture room never badge the Chats rail.
    expect(matrixChatRailBadge(snapshot.rooms, 0, { waiting: 'waiting', new: 'new' })).toBeUndefined()

    // Roster search for "Voice capture" finds nothing.
    const roster = projectMatrixRoster(snapshot)
    const filtered = filterMatrixRoster(roster, 'Voice capture', 'Atum')
    expect(filtered.rest).toEqual([])
    expect(filtered.groups).toEqual([])
    expect(filtered.requests).toEqual([])

    // Direct select and search-result select both refuse the capture room.
    await expect(f.sdk.command({ kind: 'select', roomId: CAPTURE })).rejects.toThrow('matrix_room_missing')
    await expect(
      f.sdk.command({ kind: 'selectSearchEvent', scope: 'plain', roomId: CAPTURE, eventId: '$ev1' })
    ).rejects.toThrow('matrix_room_missing')
  })

  it('hides capture rooms by user account data (room_id and roomId) and deselects live arrivals', async () => {
    const f = await sdkFixture(client => {
      addRoom(client, CAPTURE, { name: 'Voice capture' })
      addRoom(client, FRIEND, { name: 'Bob', peer: bob })
    })

    f.client.emit(ClientEvent.Sync, SyncState.Prepared, null, { fromCache: false })
    await f.sdk.command({ kind: 'select', roomId: CAPTURE })
    expect(f.latest().roomId).toBe(CAPTURE)
    expect(f.latest().rooms.map(room => room.id).sort()).toEqual([CAPTURE, FRIEND].sort())

    // Account data arrives pointing at CAPTURE with snake_case `room_id`.
    const accountEvent = setAccountData(f.client, MATRIX_CAPTURE_ROOM_EVENT_TYPE, { room_id: CAPTURE })
    f.client.emit(ClientEvent.AccountData, accountEvent)

    await vi.waitFor(() => {
      expect(f.latest().rooms.map(room => room.id)).toEqual([FRIEND])
      expect(f.latest().roomId).toBeNull()
    })

    expect(roomSelection(localStorage, alice, 'DEVICE').read()).toBeNull()

    // Also verify camelCase `roomId` account data hides the room it points to.
    const camelEvent = setAccountData(f.client, MATRIX_CAPTURE_ROOM_EVENT_TYPE, { roomId: FRIEND })
    f.client.emit(ClientEvent.AccountData, camelEvent)

    await vi.waitFor(() => {
      expect(f.latest().rooms.map(room => room.id)).toEqual([CAPTURE])
    })
  })

  it('deselects immediately when io.atum.capture_room state event arrives live on the currently open room', async () => {
    const f = await sdkFixture(client => {
      addRoom(client, CAPTURE, { name: 'Voice capture' })
      addRoom(client, FRIEND, { name: 'Bob', peer: bob })
    })

    f.client.emit(ClientEvent.Sync, SyncState.Prepared, null, { fromCache: false })
    await f.sdk.command({ kind: 'select', roomId: CAPTURE })
    expect(f.latest().roomId).toBe(CAPTURE)

    const captureRoom = f.client.getRoom(CAPTURE)!

    const marker = new MatrixEvent({
      type: MATRIX_CAPTURE_ROOM_EVENT_TYPE,
      state_key: '',
      sender: alice,
      room_id: CAPTURE,
      content: {}
    })

    captureRoom.currentState.setStateEvents([marker])
    f.client.emit(RoomStateEvent.Events, marker, captureRoom.currentState, null)

    await vi.waitFor(() => {
      expect(f.latest().roomId).toBeNull()
      expect(f.latest().rooms.map(room => room.id)).toEqual([FRIEND])
    })
  })

  it('never restores a persisted capture room selection and falls back to the next eligible room', async () => {
    roomSelection(localStorage, alice, 'DEVICE').write(CAPTURE)
    rememberMatrixLastChat(alice, CAPTURE)

    const f = await sdkFixture(client => {
      addRoom(client, CAPTURE, { name: 'Voice capture', captureState: { stateKey: '', content: {} } })
      addRoom(client, ASSISTANT_ROOM, { name: 'Atum', roomType: MATRIX_ASSISTANT_ROOM_TYPE, peer: assistant })
      addRoom(client, FRIEND, { name: 'Bob', peer: bob })
    })

    f.client.emit(ClientEvent.Sync, SyncState.Prepared, null, { fromCache: false })

    const snapshot: MatrixSnapshot = {
      ...f.latest(),
      assistant: { userId: assistant, deviceId: 'ASSISTANT_DEVICE' }
    }

    expect(snapshot.roomId).toBeNull()
    expect(roomSelection(localStorage, alice, 'DEVICE').read()).toBeNull()
    expect(snapshot.rooms.map(room => room.id).sort()).toEqual([ASSISTANT_ROOM, FRIEND].sort())
    expect(matrixChatRoomToOpen(snapshot)).toBe(ASSISTANT_ROOM)
  })
})

describe('notification and message search exclusion', () => {
  it('suppresses live notifications from capture rooms while notifying for ordinary rooms', async () => {
    const actual = await vi.importActual<typeof MatrixSdk>('matrix-js-sdk')
    const client = actual.createClient({ baseUrl: 'https://matrix.test', userId: alice, deviceId: 'DEVICE' })

    const captureByState = addRoom(client, CAPTURE, { name: 'Voice capture', captureState: { stateKey: '' } })
    const captureByData = addRoom(client, '!capture-data:test', { name: 'Voice capture 2' })
    const friend = addRoom(client, FRIEND, { name: 'Bob', peer: bob })
    setAccountData(client, MATRIX_CAPTURE_ROOM_EVENT_TYPE, { room_id: captureByData.roomId })

    vi.spyOn(client, 'getPushActionsForEvent').mockReturnValue({ notify: true, tweaks: {} })
    const offer = vi.fn()
    const watcher = watchMatrixNotifications(client, () => true, offer)

    const emitMsg = (room: Room, id: string) => {
      const event = new MatrixEvent({
        type: EventType.RoomMessage,
        room_id: room.roomId,
        event_id: id,
        sender: bob,
        origin_server_ts: Date.now(),
        content: { msgtype: MsgType.Text, body: 'hello' }
      })

      client.emit(RoomEvent.Timeline, event, room, false, false, { liveEvent: true, timeline: room.getLiveTimeline() })
    }

    emitMsg(captureByState, '$cap1')
    emitMsg(captureByData, '$cap2')
    emitMsg(friend, '$ok1')

    expect(offer).toHaveBeenCalledTimes(1)
    expect(offer).toHaveBeenCalledWith(expect.objectContaining({ roomId: FRIEND, eventId: '$ok1' }))
    watcher.stop()
  })

  it('excludes capture rooms (state event and account data) from server and local loaded message search', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
    const actual = await vi.importActual<typeof MatrixSdk>('matrix-js-sdk')

    const client = actual.createClient({
      baseUrl: 'https://matrix.example.test',
      userId: alice,
      accessToken: 'test-only',
      fetchFn: fetch,
      timelineSupport: true
    })

    const encrypted = new Set<string>()
    vi.spyOn(client, 'getCrypto').mockReturnValue({
      isEncryptionEnabledInRoom: async (id: string) => encrypted.has(id)
    } as never)

    addRoom(client, FRIEND, { name: 'Bob', peer: bob })
    addRoom(client, CAPTURE, { name: 'Voice capture', captureState: { stateKey: '', content: {} } })
    const captureByData = addRoom(client, '!capture-data:test', { name: 'Voice capture 2' })
    setAccountData(client, MATRIX_CAPTURE_ROOM_EVENT_TYPE, { room_id: captureByData.roomId })

    const rawMsg = (roomId: string, eventId: string, body: string) => ({
      type: EventType.RoomMessage,
      room_id: roomId,
      event_id: eventId,
      sender: bob,
      origin_server_ts: 100,
      content: { msgtype: MsgType.Text, body }
    })

    fetch.mockResolvedValueOnce(
      Response.json({
        search_categories: {
          room_events: {
            count: 3,
            highlights: [],
            results: [
              { result: rawMsg(FRIEND, '$friend-hit', 'meeting notes') },
              { result: rawMsg(CAPTURE, '$cap-state-hit', 'meeting notes') },
              { result: rawMsg(captureByData.roomId, '$cap-data-hit', 'meeting notes') }
            ]
          }
        }
      })
    )

    const serverPage = await searchPersonalMessages(
      client,
      [FRIEND, CAPTURE, captureByData.roomId],
      'meeting',
      () => true
    )

    expect(fetch).toHaveBeenCalledOnce()
    expect(JSON.parse(String(fetch.mock.calls[0]?.[1]?.body)).search_categories.room_events.filter.rooms).toEqual([
      FRIEND
    ])
    expect(serverPage.results.map(hit => hit.eventId)).toEqual(['$friend-hit'])

    // Encrypted / device-loaded search also excludes capture rooms.
    const encryptedFriend = addRoom(client, '!enc-friend:test', { encrypted: true })

    const encryptedCapture = addRoom(client, '!enc-cap:test', {
      encrypted: true,
      captureState: { stateKey: '' }
    })

    encrypted.add(encryptedFriend.roomId)
    encrypted.add(encryptedCapture.roomId)

    const addEncryptedEvent = async (room: Room, eventId: string, body: string) => {
      const event = new MatrixEvent({
        type: EventType.RoomMessageEncrypted,
        room_id: room.roomId,
        event_id: eventId,
        sender: bob,
        origin_server_ts: 200,
        content: { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'fixture' }
      })

      vi.spyOn(event, 'getType').mockReturnValue(EventType.RoomMessage)
      vi.spyOn(event, 'getContent').mockReturnValue({ msgtype: MsgType.Text, body })
      await room.addLiveEvents([event], { addToState: false })
    }

    await addEncryptedEvent(encryptedFriend, '$enc-friend-hit', 'secret transcript')
    await addEncryptedEvent(encryptedCapture, '$enc-cap-hit', 'secret transcript')

    const devicePage = searchLoadedPrivateMessages(
      client,
      [encryptedFriend.roomId, encryptedCapture.roomId],
      'transcript'
    )

    expect(devicePage.results.map(hit => hit.eventId)).toEqual(['$enc-friend-hit'])

    // In-flight arrival of io.atum.capture_room during /search discards hits from that room.
    const inFlightRoom = addRoom(client, '!in-flight-cap:test', { name: 'Pending capture' })
    let respond!: (value: Response) => void
    fetch.mockReturnValueOnce(new Promise(resolve => { respond = resolve }))

    const pending = searchPersonalMessages(client, [FRIEND, inFlightRoom.roomId], 'meeting', () => true)
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
    inFlightRoom.currentState.setStateEvents([
      new MatrixEvent({
        type: MATRIX_CAPTURE_ROOM_EVENT_TYPE,
        state_key: '',
        sender: alice,
        room_id: inFlightRoom.roomId,
        content: {}
      })
    ])
    respond(
      Response.json({
        search_categories: {
          room_events: {
            count: 2,
            highlights: [],
            results: [
              { result: rawMsg(FRIEND, '$friend-after', 'meeting notes') },
              { result: rawMsg(inFlightRoom.roomId, '$in-flight-hit', 'meeting notes') }
            ]
          }
        }
      })
    )

    const inFlightPage = await pending
    expect(inFlightPage.results.map(hit => hit.eventId)).toEqual(['$friend-after'])
  })
})
