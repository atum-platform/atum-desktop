import opus from '@audio/encode-opus'
import { Attachment, EncryptedAttachment, initAsync } from '@matrix-org/matrix-sdk-crypto-wasm'
import { cleanup, render, screen } from '@testing-library/react'
import {
  ClientEvent,
  ConnectionError,
  createClient,
  EventStatus,
  EventType,
  type MatrixClient,
  MatrixError,
  MatrixEvent,
  NotificationCountType,
  PendingEventOrdering,
  Room,
  RoomEvent,
  RoomMemberEvent,
  RoomStateEvent,
  SyncState,
  User
} from 'matrix-js-sdk'
import type * as MatrixSdk from 'matrix-js-sdk'
import {
  FeatureSupport,
  FILTER_RELATED_BY_REL_TYPES,
  FILTER_RELATED_BY_SENDERS,
  Thread,
  THREAD_RELATION_TYPE
} from 'matrix-js-sdk/lib/models/thread'
import { SyncApi } from 'matrix-js-sdk/lib/sync'
import { createElement } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import { assistantRoomInvalidated } from '../../electron/matrix/assistant-policy'
import { appBotPhotoForRenderer } from '../../electron/matrix/bot-api-media'
import { parseMatrixCommand } from '../../electron/matrix/ipc-policy'
import type { AppDescriptor } from '../../shared/app-catalog'
import { MATRIX_MAX_FILE_BYTES, type MatrixMessage, type MatrixSdkConfiguration, type MatrixSnapshot } from '../../shared/matrix'
import { isAssistantRoom, MATRIX_ASSISTANT_ROOM_TYPE } from '../../shared/matrix-assistant-room'
import {
  MATRIX_COMPANY_CHANNEL_BINDING,
  MATRIX_COMPANY_CHANNEL_ROOM_VERSION,
  MATRIX_COMPANY_CHANNEL_TYPE
} from '../../shared/matrix-company-channel-room'
import { MATRIX_VOICE_TRANSCRIPTION_PROFILE } from '../../shared/matrix-rich-content'
import type { MatrixEphemeralUpdate } from '../../shared/matrix-snapshot-lanes'

import { APP_BOT_DM_MARKER } from './app-bot-dm'
import { authorizedBotApi } from './app-bots/bot-api'
import { MatrixBotApiPhotoView } from './app-bots/bot-photo'
import { readCompanyAIJoinedMembers, readCompanyAIQuestion } from './company-ai-sdk'
import { matrixMessage } from './message'
import { PLAIN_ANSWER_MS } from './plain-room'
import { MATRIX_ATTACHMENT_UPLOAD_TIMEOUT_MS, startMatrixSdk } from './sdk'
import { connectMatrixSdk, MATRIX_SDK_COMMAND_TIMEOUT_MS, matrixSdkCommandTimeout, MatrixSdkHost } from './sdk-host-queue'
import { serveMatrixSdk } from './sdk-host-serve'

// The 0.20 shave-down (owner decisions D1 and D2): agent, bot, people and group chats are plain
// Matrix rooms. These run the SDK commands over a real js-sdk client, as after a restart.

vi.mock('matrix-js-sdk', async importOriginal => {
  const actual = await importOriginal<typeof MatrixSdk>()

  return {
    ...actual,
    createClient: vi.fn(),
    IndexedDBStore: class extends actual.IndexedDBStore {
      async startup() {}
      async save() {}
    }
  }
})

beforeAll(() => initAsync())

const owner = '@owner:test'
const moon = '00000000-0000-4000-8000-e79acd97ac88'
const moonBot = '@app-moon:atumplatform.com'
const appBotPerson = '@person:atumplatform.com'
const demoza = '00000000-0000-4000-8000-f8cea4c3b21c'
const demozaBot = '@app-demoza:atumplatform.com'
const stops: Array<() => Promise<void>> = []

const memberResponse = (...members: Array<[string, string]>) => ({
  chunk: members.map(([state_key, membership]) => ({ state_key, content: { membership } }))
}) as never

afterEach(async () => {
  cleanup()
  await Promise.all(stops.splice(0).map(stop => stop()))
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

interface RoomOptions {
  pendingEventOrdering?: PendingEventOrdering
  membership?: string
  inviter?: string
  encrypted?: boolean
  type?: string
  members?: Record<string, string>
  /** More of the create event's content (an app group's binding). */
  create?: Record<string, unknown>
  /** The invitation marks a direct chat. */
  direct?: boolean
  /** Built like a room synced with lazy-loaded members (M-C2). */
  lazy?: boolean
  /** The server's room summary (`m.joined_member_count` / `m.invited_member_count`). */
  summary?: { joined: number; invited?: number }
}

/** A room this device holds. Plain unless `encrypted` (a room made before 0.20). */
function holdRoom(client: MatrixClient, id: string, options: RoomOptions = {}) {
  const userId = client.getSafeUserId()
  const membership = options.membership ?? 'join'
  const room = new Room(id, client, userId, {
    pendingEventOrdering: options.pendingEventOrdering,
    ...(options.lazy ? { lazyLoadMembers: true } : {})
  })
  room.currentState.setStateEvents([
    new MatrixEvent({
      type: EventType.RoomCreate,
      state_key: '',
      room_id: id,
      sender: options.inviter ?? userId,
      content: { ...(options.type ? { type: options.type } : {}), ...options.create }
    }),
    ...(options.encrypted
      ? [
          new MatrixEvent({
            type: EventType.RoomEncryption,
            state_key: '',
            room_id: id,
            sender: userId,
            content: { algorithm: 'm.megolm.v1.aes-sha2' }
          })
        ]
      : []),
    new MatrixEvent({
      type: EventType.RoomMember,
      state_key: userId,
      room_id: id,
      sender: membership === 'invite' ? (options.inviter ?? '@friend:test') : userId,
      content: { membership, ...(options.direct ? { is_direct: true } : {}) }
    }),
    ...Object.entries(options.members ?? {}).map(
      ([member, state]) =>
        new MatrixEvent({
          type: EventType.RoomMember,
          state_key: member,
          room_id: id,
          sender: member,
          content: { membership: state }
        })
    )
  ])
  room.updateMyMembership(membership)

  if (options.summary) {
    room.setSummary({
      'm.heroes': [],
      'm.joined_member_count': options.summary.joined,
      'm.invited_member_count': options.summary.invited ?? 0
    })
  }

  client.store.storeRoom(room)

  return room
}

async function sdkFor(
  userId: string,
  prepare: (client: MatrixClient) => void = () => {},
  mode?: 'app-bot',
  useConfiguredStore = false,
  configuration: Partial<MatrixSdkConfiguration> = {}
) {
  const actual = await vi.importActual<typeof MatrixSdk>('matrix-js-sdk')
  let client!: MatrixClient
  const join = vi.fn<MatrixClient['joinRoom']>(async roomId => client.getRoom(roomId)!)

  vi.stubGlobal('indexedDB', {})

  vi.mocked(createClient).mockImplementation(options => {
    client = actual.createClient({
      baseUrl: 'https://matrix.test',
      userId,
      deviceId: 'DEVICE',
      scheduler: options.scheduler,
      fetchFn: options.fetchFn,
      ...(useConfiguredStore ? { store: options.store } : {})
    })
    vi.spyOn(client, 'initRustCrypto').mockResolvedValue(undefined)
    vi.spyOn(client, 'getCrypto').mockReturnValue({
      globalBlacklistUnverifiedDevices: false,
      isEncryptionEnabledInRoom: async () => false
    } as unknown as ReturnType<MatrixClient['getCrypto']>)
    vi.spyOn(client, 'startClient').mockImplementation(async options => {
      // Preserve the real SDK's sync-option behavior while keeping all network I/O offline.
      Reflect.set(client, 'clientOpts', options ?? {})
    })
    vi.spyOn(client, 'stopClient').mockImplementation(() => {})
    vi.spyOn(client, 'getAccountDataFromServer').mockResolvedValue({})
    vi.spyOn(client, 'setAccountDataRaw').mockResolvedValue({})
    vi.spyOn(client, 'joinRoom').mockImplementation(join)
    prepare(client)

    return client
  })

  const offerAppBotEvent = vi.fn()
  const offerSendDiagnostic = vi.fn()
  const snapshots: MatrixSnapshot[] = []
  const ephemerals: MatrixEphemeralUpdate[] = []
  let rebuilds = 0

  const sdk = await startMatrixSdk(
    {
      baseUrl: 'https://matrix.test',
      userId,
      deviceId: 'DEVICE',
      accessToken: 'fixture',
      storageKey: btoa('0'.repeat(32)),
      ...(mode ? { mode } : { threadSupport: true }),
      ...configuration
    },
    vi.fn(),
    (value, ephemeral) => {
      snapshots.push(value)

      if (ephemeral) {
        ephemerals.push(ephemeral)
      } else {
        rebuilds++
      }
    },
    undefined,
    undefined,
    undefined,
    offerAppBotEvent,
    undefined,
    offerSendDiagnostic
  )

  stops.push(sdk.stop)
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)

  return {
    client,
    sdk,
    join,
    offerAppBotEvent,
    offerSendDiagnostic,
    latest: () => snapshots.at(-1)!,
    ephemerals,
    rebuilds: () => rebuilds
  }
}

describe('split delivery and lazy members on the person’s SDK (M-C2)', () => {
  const friend = '@friend:test'
  const agent = '@raymond:test'
  const stranger = '@stranger:test'
  const settle = () => new Promise(resolve => setTimeout(resolve, 80))
  const memberEvent = (roomId: string, userId: string) =>
    new MatrixEvent({ type: EventType.RoomMember, state_key: userId, room_id: roomId, sender: userId, content: { membership: 'join' } })
  const receipt = (roomId: string, eventId: string, userId: string) =>
    new MatrixEvent({ type: 'm.receipt', room_id: roomId, content: { [eventId]: { 'm.read': { [userId]: { ts: 1 } } } } })

  it('keeps classic /sync and initialSyncLimit 50, with lazy members only when main asked for the person’s SDK', async () => {
    const human = await sdkFor(owner, () => {}, undefined, false, { lazyLoadMembers: true })
    expect(human.client.startClient).toHaveBeenCalledWith(expect.objectContaining({ initialSyncLimit: 50, lazyLoadMembers: true }))

    const engine = await sdkFor(owner)
    expect(vi.mocked(engine.client.startClient).mock.calls[0]?.[0]).toMatchObject({ initialSyncLimit: 50 })
    expect(vi.mocked(engine.client.startClient).mock.calls[0]?.[0]).not.toHaveProperty('lazyLoadMembers')

    // Even a stray flag never turns it on for a hidden app-bot engine.
    const bot = await sdkFor(moonBot, () => {}, 'app-bot', false, { lazyLoadMembers: true })
    expect(vi.mocked(bot.client.startClient).mock.calls[0]?.[0]).not.toHaveProperty('lazyLoadMembers')
  })

  it('sends typing and other people’s receipts on the ephemeral lane with zero roster or timeline rebuilds', async () => {
    const roomId = '!typing:test'
    const f = await sdkFor(owner)
    const room = holdRoom(f.client, roomId, { members: { [friend]: 'join' } })
    // Offline homeserver: pagination answers at once, so nothing else republishes meanwhile.
    vi.spyOn(f.client.http, 'authedRequest').mockResolvedValue({ chunk: [] } as never)
    await f.sdk.command({ kind: 'select', roomId })
    await vi.waitFor(() => expect(f.latest().roomId).toBe(roomId))
    await settle()
    const rebuilds = f.rebuilds()

    const member = room.getMember(friend)!
    member.typing = true
    f.client.emit(RoomMemberEvent.Typing, new MatrixEvent({ type: 'm.typing', content: { user_ids: [friend] } }), member)

    await vi.waitFor(() => expect(f.ephemerals).toHaveLength(1))
    expect(f.ephemerals[0]).toEqual({ roomId, roomTyping: { [roomId]: [friend] }, typing: [friend] })
    expect(f.latest().typing).toEqual([friend])
    expect(f.latest().rooms.find(value => value.id === roomId)?.typing).toEqual([friend])
    expect(f.rebuilds()).toBe(rebuilds)

    member.typing = false
    f.client.emit(RoomMemberEvent.Typing, new MatrixEvent({ type: 'm.typing', content: { user_ids: [] } }), member)
    await vi.waitFor(() => expect(f.ephemerals).toHaveLength(2))
    expect(f.latest().rooms.find(value => value.id === roomId)).not.toHaveProperty('typing')

    // Another person's read receipt never re-projects the roster or the open timeline.
    f.client.emit(RoomEvent.Receipt, receipt(roomId, '$somewhere', friend), room)
    await settle()
    expect(f.rebuilds()).toBe(rebuilds)

    // My own receipt (another device of mine) moves unread state: one full pass.
    f.client.emit(RoomEvent.Receipt, receipt(roomId, '$somewhere', owner), room)
    await vi.waitFor(() => expect(f.rebuilds()).toBeGreaterThan(rebuilds))
  })

  it('marks a room partial until its members load, completing small rooms in the background', async () => {
    const roomId = '!lazy-small:test'
    const f = await sdkFor(owner, () => {}, undefined, false, { lazyLoadMembers: true })
    // The lazy sync sent two of three joined members: a silent stranger is missing.
    const room = holdRoom(f.client, roomId, { lazy: true, members: { [friend]: 'join' }, summary: { joined: 3 } })
    let finish!: () => void
    const load = vi.spyOn(room, 'loadMembersIfNeeded').mockImplementation(
      () =>
        new Promise<boolean>(resolve => {
          finish = () => {
            room.currentState.markOutOfBandMembersStarted()
            room.currentState.setOutOfBandMembers([memberEvent(roomId, stranger)])
            resolve(true)
          }
        })
    )

    f.client.emit(RoomEvent.Name, room)
    await vi.waitFor(() => expect(f.latest().rooms.find(value => value.id === roomId)).toMatchObject({ membersPartial: true }))
    expect(load).toHaveBeenCalledTimes(1)

    finish()
    await vi.waitFor(() => expect(f.latest().rooms.find(value => value.id === roomId)?.membersPartial).toBeUndefined())
    expect(f.latest().rooms.find(value => value.id === roomId)?.participants?.map(value => value.userId)).toContain(stranger)
  })

  it('leaves a large channel lazy until it is opened, then loads it first for the member list and @-mentions', async () => {
    const roomId = '!lazy-channel:test'
    const f = await sdkFor(owner, () => {}, undefined, false, { lazyLoadMembers: true })
    const room = holdRoom(f.client, roomId, { lazy: true, members: { [friend]: 'join' }, summary: { joined: 120 } })
    const load = vi.spyOn(room, 'loadMembersIfNeeded').mockImplementation(async () => {
      room.currentState.markOutOfBandMembersStarted()
      room.currentState.setOutOfBandMembers([memberEvent(roomId, stranger)])

      return true
    })

    f.client.emit(RoomEvent.Name, room)
    await vi.waitFor(() => expect(f.latest().rooms.find(value => value.id === roomId)).toMatchObject({ membersPartial: true }))
    expect(load).not.toHaveBeenCalled()

    await f.sdk.command({ kind: 'select', roomId })
    await vi.waitFor(() => expect(load).toHaveBeenCalledTimes(1))
    await vi.waitFor(() => expect(f.latest().members?.map(value => value.userId)).toContain(stranger))
    await vi.waitFor(() => expect(f.latest().rooms.find(value => value.id === roomId)?.membersPartial).toBeUndefined())
  })

  // Sol R1 P1 #4: matrix-js-sdk emits SYNCING -> SYNCING after every /sync response.
  it('does not rebuild on a steady SYNCING -> SYNCING after typing-only or receipt-only responses', async () => {
    const roomId = '!steady:test'
    const f = await sdkFor(owner)
    const room = holdRoom(f.client, roomId, { members: { [friend]: 'join' } })
    vi.spyOn(f.client.http, 'authedRequest').mockResolvedValue({ chunk: [] } as never)
    await f.sdk.command({ kind: 'select', roomId })
    f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Prepared)
    f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Syncing)
    await settle()
    const rebuilds = f.rebuilds()

    // A typing-only /sync response, then its trailing steady sync callback.
    const member = room.getMember(friend)!
    member.typing = true
    f.client.emit(RoomMemberEvent.Typing, new MatrixEvent({ type: 'm.typing', content: { user_ids: [friend] } }), member)
    f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Syncing)
    // A receipt-only response from someone else, then its steady sync callback.
    f.client.emit(RoomEvent.Receipt, receipt(roomId, '$somewhere', friend), room)
    f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Syncing)
    await settle()

    expect(f.rebuilds()).toBe(rebuilds)
    expect(f.ephemerals.length).toBeGreaterThan(0)

    // The server's unread counts arrive without a re-emitted event: a steady sync still shows them.
    room.setUnreadNotificationCount(NotificationCountType.Total, 4)
    f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Syncing)
    expect(f.rebuilds()).toBe(rebuilds + 1)
    expect(f.latest().rooms.find(value => value.id === roomId)?.unreadNotifications).toBe(4)

    // A real transition still rebuilds at once.
    f.client.emit(ClientEvent.Sync, SyncState.Reconnecting, SyncState.Syncing)
    expect(f.rebuilds()).toBe(rebuilds + 2)
  })

  it('withholds ready on start until its small rooms’ members load, so assistant chats never flap', async () => {
    const roomId = '!assistant-lazy:test'
    let finish!: () => void
    let room!: Room
    const f = await sdkFor(owner, client => {
      room = holdRoom(client, roomId, { lazy: true, type: MATRIX_ASSISTANT_ROOM_TYPE, members: { [agent]: 'join' } })
      vi.spyOn(room, 'loadMembersIfNeeded').mockImplementation(
        () =>
          new Promise<boolean>(resolve => {
            finish = () => {
              room.currentState.markOutOfBandMembersStarted()
              room.currentState.setOutOfBandMembers([])
              resolve(true)
            }
          })
      )
    }, undefined, false, { lazyLoadMembers: true })

    await vi.waitFor(() => expect(room.loadMembersIfNeeded).toHaveBeenCalled())
    await settle()
    expect(f.latest().state).toBe('connecting')
    expect(f.latest().rooms.find(value => value.id === roomId)).toMatchObject({ membersPartial: true })

    finish()
    await vi.waitFor(() => expect(f.latest().state).toBe('ready'))
    expect(f.latest().rooms.find(value => value.id === roomId)?.membersPartial).toBeUndefined()
  })

  // Sol R1 P1 #1: owner + assistant loaded, no server summary: the SDK's count fallback says 2 of 2.
  it('keeps a lazy two-member room partial without a summary, never private and never a Forward scope bypass', async () => {
    const companyId = '00000000-0000-4000-8000-8c031eadb7f3'
    const channelId = '00000000-0000-4000-8000-16b7785de2e4'
    let source!: Room
    let target!: Room
    const f = await sdkFor(owner, client => {
      source = holdRoom(client, '!company-lazy:test', {
        type: MATRIX_COMPANY_CHANNEL_TYPE,
        create: { room_version: MATRIX_COMPANY_CHANNEL_ROOM_VERSION, [MATRIX_COMPANY_CHANNEL_BINDING]: { companyId, channelId } }
      })
      target = holdRoom(client, '!assistant-two:test', { lazy: true, type: MATRIX_ASSISTANT_ROOM_TYPE, members: { [agent]: 'join' } })
      vi.spyOn(target, 'loadMembersIfNeeded').mockRejectedValue(new Error('members timed out'))
    }, undefined, false, { lazyLoadMembers: true })
    const send = vi.spyOn(f.client, 'sendEvent')

    // The SDK's own fallback: with no summary it counts the two members it holds.
    expect(target.getJoinedMemberCount()).toBe(2)
    expect(target.membersLoaded()).toBe(false)

    await vi.waitFor(() => expect(f.latest().rooms.find(value => value.id === target.roomId)).toBeDefined())
    const projected = f.latest().rooms.find(value => value.id === target.roomId)!
    expect(projected.membersPartial).toBe(true)
    expect(isAssistantRoom({ ...projected, plainAgent: true }, owner, agent)).toBe(false)
    expect(isAssistantRoom({ ...projected, plainAgent: true, membersPartial: undefined }, owner, agent)).toBe(true)

    await source.addLiveEvents([new MatrixEvent({
      type: EventType.RoomMessage, room_id: source.roomId, event_id: '$team', sender: owner,
      origin_server_ts: 1, content: { msgtype: 'm.text', body: 'Team only' }
    })], { addToState: false })
    await expect(f.sdk.command({ kind: 'forward', roomId: source.roomId, eventId: '$team',
      toRoomId: target.roomId, dialogNonce: 'lazy-scope' })).rejects.toThrow('matrix_forward_scope')
    expect(send).not.toHaveBeenCalled()
  })

  // Sol R1 P1 #2: the bot's membership has not arrived; an accurate summary says 2 joined.
  describe('Delete chat on an official bot’s chat before its members hydrate', () => {
    const botChat = (client: MatrixClient) => {
      const room = holdRoom(client, '!moon-lazy:test', { lazy: true, summary: { joined: 2 } })
      room.currentState.setStateEvents([new MatrixEvent({
        type: APP_BOT_DM_MARKER, state_key: '', room_id: room.roomId, sender: owner,
        content: { v: 1, app_id: moon, bot_user_id: moonBot }
      })])

      return room
    }

    it('hydrates first and hides the chat instead of leaving it', async () => {
      let room!: Room
      const f = await sdkFor(owner, client => {
        room = botChat(client)
        vi.spyOn(room, 'loadMembersIfNeeded').mockImplementation(async () => {
          room.currentState.markOutOfBandMembersStarted()
          room.currentState.setOutOfBandMembers([memberEvent(room.roomId, moonBot)])

          return true
        })
      }, undefined, false, { lazyLoadMembers: true })
      const leave = vi.spyOn(f.client, 'leave').mockResolvedValue({} as never)
      const forget = vi.spyOn(f.client, 'forget').mockResolvedValue({} as never)
      vi.spyOn(f.client, 'setRoomAccountData').mockResolvedValue({} as never)

      await expect(f.sdk.command({ kind: 'forget', roomId: room.roomId })).resolves.toEqual({ outcome: 'hidden', appId: moon })
      expect(leave).not.toHaveBeenCalled()
      expect(forget).not.toHaveBeenCalled()
    })

    it('refuses, and never leaves, when the members cannot be loaded', async () => {
      let room!: Room
      const f = await sdkFor(owner, client => {
        room = botChat(client)
        vi.spyOn(room, 'loadMembersIfNeeded').mockRejectedValue(new Error('members timed out'))
      }, undefined, false, { lazyLoadMembers: true })
      await vi.waitFor(() => expect(f.latest().state).toBe('ready'))
      const leave = vi.spyOn(f.client, 'leave').mockResolvedValue({} as never)
      const forget = vi.spyOn(f.client, 'forget').mockResolvedValue({} as never)

      await expect(f.sdk.command({ kind: 'forget', roomId: room.roomId })).rejects.toThrow('matrix_app_bot_syncing')
      expect(leave).not.toHaveBeenCalled()
      expect(forget).not.toHaveBeenCalled()
    })
  })

  // Sol R1 P1 #3: background slots held by stalled /members never delay the open room.
  it('opens a fourth room at once while three background /members loads are stalled', async () => {
    const stalled: Room[] = []
    const f = await sdkFor(owner, () => {}, undefined, false, { lazyLoadMembers: true })
    await vi.waitFor(() => expect(f.latest().state).toBe('ready'))

    for (const id of ['!s1:test', '!s2:test', '!s3:test']) {
      const room = holdRoom(f.client, id, { lazy: true, members: { [friend]: 'join' } })
      vi.spyOn(room, 'loadMembersIfNeeded').mockImplementation(() => new Promise<boolean>(() => {}))
      stalled.push(room)
    }
    const open = holdRoom(f.client, '!open-lazy:test', { lazy: true, members: { [friend]: 'join' } })
    const load = vi.spyOn(open, 'loadMembersIfNeeded').mockImplementation(async () => {
      open.currentState.markOutOfBandMembersStarted()
      open.currentState.setOutOfBandMembers([memberEvent(open.roomId, stranger)])

      return true
    })
    // The open room is queued behind the stalled ones as a background room first.
    f.client.emit(RoomEvent.Name, open)
    await vi.waitFor(() => expect(stalled.every(room => vi.mocked(room.loadMembersIfNeeded).mock.calls.length === 1)).toBe(true))
    expect(load).not.toHaveBeenCalled()

    vi.spyOn(f.client.http, 'authedRequest').mockResolvedValue({ chunk: [] } as never)
    await f.sdk.command({ kind: 'select', roomId: open.roomId })
    await vi.waitFor(() => expect(f.latest().members?.map(value => value.userId)).toContain(stranger))
    expect(load).toHaveBeenCalledTimes(1)
  })

  // Sol R2 P1 #3: a persistently failing /members on the open room never storms.
  it('tries a failing open room once per cooldown while projections continue, yet Forward still tries and fails closed', async () => {
    const companyId = '00000000-0000-4000-8000-8c031eadb7f3'
    const channelId = '00000000-0000-4000-8000-16b7785de2e4'
    const f = await sdkFor(owner, () => {}, undefined, false, { lazyLoadMembers: true })
    await vi.waitFor(() => expect(f.latest().state).toBe('ready'))
    const open = holdRoom(f.client, '!open-failing:test', { lazy: true, members: { [friend]: 'join' } })
    const load = vi.spyOn(open, 'loadMembersIfNeeded').mockRejectedValue(new Error('forbidden'))
    vi.spyOn(f.client.http, 'authedRequest').mockResolvedValue({ chunk: [] } as never)

    await f.sdk.command({ kind: 'select', roomId: open.roomId })
    for (let index = 0; index < 5; index++) {
      f.client.emit(RoomEvent.Name, open)
      await settle()
    }

    expect(load).toHaveBeenCalledTimes(1)
    expect(f.latest().rooms.find(value => value.id === open.roomId)).toMatchObject({ membersPartial: true })

    const source = holdRoom(f.client, '!company-failing:test', {
      type: MATRIX_COMPANY_CHANNEL_TYPE,
      create: { room_version: MATRIX_COMPANY_CHANNEL_ROOM_VERSION, [MATRIX_COMPANY_CHANNEL_BINDING]: { companyId, channelId } }
    })
    await source.addLiveEvents([new MatrixEvent({
      type: EventType.RoomMessage, room_id: source.roomId, event_id: '$failing', sender: owner,
      origin_server_ts: 1, content: { msgtype: 'm.text', body: 'Team only' }
    })], { addToState: false })
    await expect(f.sdk.command({ kind: 'forward', roomId: source.roomId, eventId: '$failing',
      toRoomId: open.roomId, dialogNonce: 'failing' })).rejects.toThrow('matrix_forward_scope')
    expect(load).toHaveBeenCalledTimes(2)
  })

  // Sol R2 P1 #4: the real pinned sync processor, on an open group room (thread listeners on).
  it('does not rebuild an open group room on typing-only or receipt-only /sync responses through the real SDK', async () => {
    const roomId = '!group-real:test'
    const third = '@third:test'
    const f = await sdkFor(owner)
    // The SDK's own /sync response processor (private in its types; driven here as SyncApi does).
    const sync = new SyncApi(f.client, { threadSupport: true }, {} as never) as unknown as {
      processSyncResponse(syncEventData: object, data: never): Promise<void>
    }
    const member = (userId: string) =>
      ({ type: EventType.RoomMember, state_key: userId, sender: userId, event_id: `$m-${userId}`, origin_server_ts: 1, content: { membership: 'join' } })
    const response = (batch: string, room: Record<string, unknown>) =>
      sync.processSyncResponse(
        { oldSyncToken: undefined, nextSyncToken: batch, catchingUp: false, fromCache: false },
        { next_batch: batch, rooms: { join: { [roomId]: { timeline: { events: [], limited: false }, ...room } } } } as never
      )
    const steady = () => f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Syncing)

    await response('s1', {
      state: { events: [
        { type: EventType.RoomCreate, state_key: '', sender: owner, event_id: '$create', origin_server_ts: 1, content: {} },
        member(owner), member(friend), member(third)
      ] },
      summary: { 'm.joined_member_count': 3, 'm.invited_member_count': 0 },
      unread_notifications: { notification_count: 0, highlight_count: 0 }
    })
    vi.spyOn(f.client.http, 'authedRequest').mockResolvedValue({ chunk: [] } as never)
    await f.sdk.command({ kind: 'select', roomId })
    f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Prepared)
    steady()
    await settle()
    await settle()
    const rebuilds = f.rebuilds()

    await response('s2', {
      ephemeral: { events: [{ type: 'm.typing', content: { user_ids: [friend] } }] },
      unread_notifications: { notification_count: 0, highlight_count: 0 }
    })
    steady()
    await response('s3', {
      ephemeral: { events: [{ type: 'm.receipt', content: { '$elsewhere': { 'm.read': { [friend]: { ts: 2 } } } } }] },
      unread_notifications: { notification_count: 0, highlight_count: 0 }
    })
    steady()
    await settle()

    expect(f.rebuilds()).toBe(rebuilds)
    expect(f.ephemerals.some(update => update.typing?.includes(friend))).toBe(true)

    // A real unread change (0 -> 1) still rebuilds.
    await response('s4', { unread_notifications: { notification_count: 1, highlight_count: 0 } })
    steady()
    await settle()
    expect(f.rebuilds()).toBeGreaterThan(rebuilds)
    expect(f.latest().rooms.find(value => value.id === roomId)?.unreadNotifications).toBe(1)
  })

  // Sol R3 P1 #1: a real SDK room, members not loaded, the assistant's membership is `leave`.
  it('ends the assistant run when the assistant left a room still loading its members', async () => {
    const rooms: Record<string, Room> = {}
    const f = await sdkFor(owner, client => {
      for (const [id, membership] of [['!left:test', 'leave'], ['!still:test', 'join']] as const) {
        const room = holdRoom(client, id, { lazy: true, type: MATRIX_ASSISTANT_ROOM_TYPE, members: { [agent]: membership } })
        vi.spyOn(room, 'loadMembersIfNeeded').mockImplementation(() => new Promise<boolean>(() => {}))
        rooms[id] = room
      }
    }, undefined, false, { lazyLoadMembers: true })

    await vi.waitFor(() => expect(f.latest().rooms.some(value => value.id === '!left:test')).toBe(true))
    expect(rooms['!left:test']!.membersLoaded()).toBe(false)
    const left = f.latest().rooms.find(value => value.id === '!left:test')!
    const still = f.latest().rooms.find(value => value.id === '!still:test')!

    // The projection drops the departed assistant from participants, but keeps the departure.
    expect(left).toMatchObject({ membersPartial: true, departedMembers: [agent] })
    expect(left.participants?.map(value => value.userId)).not.toContain(agent)
    expect(assistantRoomInvalidated([{ ...left, plainAgent: true }], left.id, owner, agent)).toBe(true)
    // Still joined, rest unknown: the run goes on.
    expect(still).not.toHaveProperty('departedMembers')
    expect(assistantRoomInvalidated([{ ...still, plainAgent: true }], still.id, owner, agent)).toBe(false)
  })

  it('never projects a partial room on an SDK without lazy members (agent and controller engines)', async () => {
    const roomId = '!full:test'
    const f = await sdkFor(owner)
    holdRoom(f.client, roomId, { members: { [friend]: 'join' }, summary: { joined: 3 } })
    f.client.emit(RoomEvent.Name, f.client.getRoom(roomId)!)

    await vi.waitFor(() => expect(f.latest().rooms.some(value => value.id === roomId)).toBe(true))
    expect(f.latest().rooms.find(value => value.id === roomId)).not.toHaveProperty('membersPartial')
  })
})

describe('retrying a failed send', () => {
  it('lets a retry reach a second room while the first room’s native send fails', async () => {
    const f = await sdkFor(owner)
    const first = holdRoom(f.client, '!first-retry:test', { pendingEventOrdering: PendingEventOrdering.Detached })
    const second = holdRoom(f.client, '!second-retry:test', { pendingEventOrdering: PendingEventOrdering.Detached })
    let firstStarted!: () => void
    let finishFirst!: () => void
    const firstRequest = new Promise<void>(resolve => { firstStarted = resolve })
    const releaseFirst = new Promise<void>(resolve => { finishFirst = resolve })
    const requestPaths: string[] = []
    let initialPhase = true
    const unavailable = () => new ConnectionError('private transport detail')

    vi.spyOn(f.client.http, 'authedRequest').mockImplementation(async (_method, path) => {
      if (!path.includes('/send/')) {
        return {}
      }

      requestPaths.push(path)

      if (initialPhase) {
        throw unavailable()
      }

      if (path.includes(encodeURIComponent(first.roomId))) {
        firstStarted()
        await releaseFirst
        throw unavailable()
      }

      return { event_id: '$second-delivered' }
    })

    await Promise.all([first, second].map(room =>
      expect(f.sdk.command({ kind: 'send', roomId: room.roomId, body: room.roomId }))
        .rejects.toThrow('matrix_send_failed_pending')
    ))

    initialPhase = false
    const firstEvent = first.getPendingEvents()[0]!
    const secondEvent = second.getPendingEvents()[0]!
    const retryPathsStart = requestPaths.length

    const retry = (room: Room, event: MatrixEvent) => f.sdk.command({
      kind: 'resend', roomId: room.roomId, eventId: event.getId()!
    })

    const firstResult = expect(retry(first, firstEvent)).rejects.toThrow('matrix_send_connection_failed')

    await firstRequest

    const secondResult = expect(retry(second, secondEvent)).resolves.toBe('$second-delivered')

    try {
      // Baseline queues the second event behind the first. Per-room scheduling reaches its PUT.
      await vi.waitFor(() => expect(
        secondEvent.status === EventStatus.QUEUED ||
        requestPaths.slice(retryPathsStart).some(path => path.includes(encodeURIComponent(second.roomId)))
      ).toBe(true))
    } finally {
      finishFirst()
      await Promise.all([firstResult, secondResult])
    }

    const retryPaths = requestPaths.slice(retryPathsStart)
    expect(retryPaths.some(path => path.includes(encodeURIComponent(first.roomId)))).toBe(true)
    expect(retryPaths.some(path => path.includes(encodeURIComponent(second.roomId)))).toBe(true)
  }, 15_000)

  it('keeps a staged file’s failed message in the pending list and retries that same message under its transaction', async () => {
    const roomId = '!attach-retry:test'
    const transactionId = 'atum-a-0b6f1c2e-6d0a-4f43-9d1e-2a4c8f0e7b11'
    const f = await sdkFor(owner)
    const room = holdRoom(f.client, roomId, { pendingEventOrdering: PendingEventOrdering.Detached })
    const upload = vi.spyOn(f.client, 'uploadContent').mockResolvedValue({ content_uri: 'mxc://test/once' } as never)
    const writes: string[] = []
    let failWrites = true

    vi.spyOn(f.client.http, 'authedRequest').mockImplementation(async (_method, path) => {
      if (!path.includes('/send/')) {
        return {}
      }

      writes.push(path)

      if (failWrites) {
        throw new ConnectionError('private transport detail')
      }

      return { event_id: '$file-delivered' }
    })

    const attach = () => f.sdk.command(parseMatrixCommand({
      kind: 'attach', roomId, name: 'notes.txt', bytes: new Uint8Array([1, 2, 3]), matrixTransactionId: transactionId
    }))

    // Uploaded, then the event send failed: the SDK keeps the message and its Try now owns it.
    await expect(attach()).rejects.toHaveProperty('message', 'matrix_send_failed_pending')
    const pending = room.getPendingEvents()

    expect(pending).toHaveLength(1)
    expect(pending[0]!.getTxnId()).toBe(transactionId)
    expect(pending[0]!.status).toBe(EventStatus.NOT_SENT)

    // A second attempt under the same transaction resends that message: no second upload, no second message.
    failWrites = false
    const writesBeforeRetry = writes.length
    await expect(attach()).resolves.toBe('$file-delivered')
    expect(upload).toHaveBeenCalledOnce()
    expect(writes).toHaveLength(writesBeforeRetry + 1)
    expect(new Set(writes).size).toBe(1)
    expect(writes[0]).toContain(encodeURIComponent(transactionId))
  })

  it('hands off a failed Team Space v2 companyFileSend to its pending transcript event while preserving v1 errors', async () => {
    const companyId = '00000000-0000-4000-8000-49e71e77e770'
    const channelId = '00000000-0000-4000-8000-349a589e80e1'
    const fileIdV2 = '00000000-0000-4000-8000-1b481f0c36d7'
    const fileIdV1 = '00000000-0000-4000-8000-1b481f0c36d8'
    const requestV2 = '00000000-0000-4000-8000-ba95bd789610'
    const requestV1 = '00000000-0000-4000-8000-abcb17778b70'
    const roomId = '!company-file-retry:test'
    const f = await sdkFor(owner)
    const room = holdRoom(f.client, roomId, { pendingEventOrdering: PendingEventOrdering.Detached })

    room.currentState.setStateEvents([new MatrixEvent({
      type: EventType.RoomCreate,
      state_key: '',
      room_id: roomId,
      event_id: '$company-create',
      sender: owner,
      content: {
        type: MATRIX_COMPANY_CHANNEL_TYPE,
        room_version: MATRIX_COMPANY_CHANNEL_ROOM_VERSION,
        [MATRIX_COMPANY_CHANNEL_BINDING]: { companyId, channelId }
      }
    })])

    const writes: string[] = []
    let failWrites = true

    vi.spyOn(f.client.http, 'authedRequest').mockImplementation(async (_method, path) => {
      if (!path.includes('/send/')) {
        return {}
      }

      writes.push(path)

      if (failWrites) {
        throw new ConnectionError('private transport detail')
      }

      return { event_id: '$company-file-delivered' }
    })

    // Team Space v2: upload and publish already finished before companyFileSend, so a failed pending
    // Matrix event must reject with matrix_send_failed_pending and hand retry ownership to resend.
    const txnV2 = `atum-cf-${requestV2}`

    await expect(f.sdk.command({
      kind: 'companyFileSend',
      roomId,
      requestId: requestV2,
      matrixTransactionId: txnV2,
      file: {
        v: 2,
        company_id: companyId,
        audience: { kind: 'channel', channel_id: channelId, visibility: 'private' },
        file_id: fileIdV2,
        revision: 1,
        name: 'plans.txt',
        content_type: 'text/plain',
        size: 3,
        sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
      }
    })).rejects.toHaveProperty('message', 'matrix_send_failed_pending')

    const pendingV2 = room.getPendingEvents().find(event => event.getTxnId() === txnV2)

    expect(pendingV2).toBeDefined()
    expect(pendingV2!.status).toBe(EventStatus.NOT_SENT)

    // Transcript Try now resends the exact pending event under the same atum-cf- transaction.
    failWrites = false
    const writesBeforeRetry = writes.length
    await expect(f.sdk.command({
      kind: 'resend',
      roomId,
      eventId: pendingV2!.getId()!
    })).resolves.toBe('$company-file-delivered')
    expect(writes).toHaveLength(writesBeforeRetry + 1)
    expect(new Set(writes).size).toBe(1)
    expect(writes[0]).toContain(encodeURIComponent(txnV2))

    // Legacy v1 still performs platform publish after companyFileSend, so main retains retry ownership.
    failWrites = true
    const txnV1 = `atum-cf-${requestV1}`

    await expect(f.sdk.command({
      kind: 'companyFileSend',
      roomId,
      requestId: requestV1,
      matrixTransactionId: txnV1,
      file: {
        v: 1,
        company_id: companyId,
        channel_id: channelId,
        file_id: fileIdV1,
        revision: 1,
        name: 'legacy.txt',
        content_type: 'text/plain',
        size: 3,
        sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
      }
    })).rejects.not.toHaveProperty('message', 'matrix_send_failed_pending')
  })

  it.each(['echo before HTTP failure', 'service limit then recovery', 'connection then recovery', 'missing transaction'] as const)(
    'uses the original event through the host seam: %s',
    async scenario => {
      const roomId = '!resend-host:test'
      const body = 'One delivery'
      const f = await sdkFor(owner)
      const room = holdRoom(f.client, roomId, { pendingEventOrdering: PendingEventOrdering.Detached })
      f.client.reEmitter.reEmit(room, [RoomEvent.LocalEchoUpdated])
      await f.sdk.command({ kind: 'select', roomId })

      const { port, queue } = connectMatrixSdk({
        configuration: vi.fn().mockResolvedValue({}),
        refresh: vi.fn(),
        snapshot: vi.fn()
      })

      await serveMatrixSdk(port, async () => f.sdk).started

      const command = (value: unknown) => queue.command(parseMatrixCommand(value))
      const writes: Array<{ path: string; content: unknown }> = []
      const delivered = new Set<string>()
      let phase: 'initial' | 'retry-fail' | 'deliver' = 'initial'

      const retryError = scenario === 'service limit then recovery'
        ? {
            cause: new MatrixError({ errcode: 'M_RESOURCE_LIMIT_EXCEEDED', error: 'private server detail' }, 403),
            code: 'matrix_send_server_limit'
          }
        : scenario === 'connection then recovery'
          ? { cause: new ConnectionError('private transport detail'), code: 'matrix_send_connection_failed' }
          : undefined

      vi.spyOn(f.client.http, 'authedRequest').mockImplementation(async (_method, path, _query, content) => {
        if (!path.includes('/send/')) {
          return {}
        }

        writes.push({ path, content })

        if (phase === 'initial') {
          if (!retryError) {
            delivered.add(path)
          }

          throw new ConnectionError('private transport detail')
        }

        if (phase === 'retry-fail' && retryError) {
          throw retryError.cause
        }

        delivered.add(path)

        if (scenario === 'echo before HTTP failure') {
          const pending = room.getPendingEvents()[0]!
          await room.addLiveEvents([new MatrixEvent({
            type: EventType.RoomMessage,
            room_id: roomId,
            event_id: '$delivered',
            sender: owner,
            content: pending.getContent(),
            unsigned: { transaction_id: pending.getTxnId() }
          })], { addToState: false })
          throw new ConnectionError('private transport detail after delivery')
        }

        return { event_id: '$delivered' }
      })

      try {
        await expect(command({ kind: 'send', roomId, body })).rejects.toHaveProperty('message', 'matrix_send_failed_pending')
        const pending = room.getPendingEvents()[0]!
        const eventId = pending.getId()!
        const resend = () => command({ kind: 'resend', roomId, eventId })
        const initialWriteCount = writes.length

        if (scenario === 'missing transaction') {
          // A malformed restored record can still appear in the Room's native pending list.
          vi.spyOn(pending, 'getTxnId').mockReturnValue(undefined)
          await expect(resend()).rejects.toHaveProperty('message', 'matrix_unsent_message_changed')
          expect(writes).toHaveLength(initialWriteCount)
          expect(pending.status).toBe(EventStatus.NOT_SENT)
          expect(delivered.size).toBe(1)

          return
        }

        if (retryError) {
          phase = 'retry-fail'
          const failure = resend()
          await expect(failure).rejects.toHaveProperty('message', retryError.code)
          await expect(failure).rejects.not.toHaveProperty('cause')
          expect(room.getPendingEvent(eventId)).toBe(pending)
          expect(pending.status).toBe(EventStatus.NOT_SENT)
        }

        phase = 'deliver'
        await expect(resend()).resolves.toBe('$delivered')
        expect(writes.every(entry => entry.path === writes[0]!.path)).toBe(true)
        expect(delivered.size).toBe(1)
        expect(f.latest().messages).toEqual([expect.objectContaining({ id: '$delivered', body, failed: false })])
      } finally {
        queue.close()
      }
    },
    15_000
  )

  it('auto-retries a transient ConnectionError on send with the same txnId and logs a safe recovery diagnostic', async () => {
    const roomId = '!transient-retry:test'
    const body = 'Sensitive user text that must never appear in diagnostics'
    const f = await sdkFor(owner)
    const room = holdRoom(f.client, roomId, { pendingEventOrdering: PendingEventOrdering.Detached })
    f.client.reEmitter.reEmit(room, [RoomEvent.LocalEchoUpdated])
    await f.sdk.command({ kind: 'select', roomId })

    const paths: string[] = []
    vi.spyOn(f.client.http, 'authedRequest').mockImplementation(async (_method, path) => {
      if (!path.includes('/send/')) {
        return {}
      }

      paths.push(path)

      if (paths.length <= 2) {
        throw new ConnectionError('fetch failed', new TypeError('Failed to fetch'))
      }

      return { event_id: '$recovered' }
    })

    await expect(f.sdk.command({ kind: 'send', roomId, body })).resolves.toBe('$recovered')
    expect(paths).toHaveLength(3)
    expect(new Set(paths).size).toBe(1)
    expect(f.latest().messages).toEqual([expect.objectContaining({ id: '$recovered', body, failed: false })])
    expect(f.offerSendDiagnostic).toHaveBeenCalledWith(
      expect.objectContaining({
        roomId,
        operation: 'send',
        phase: 'http',
        outcome: 'recovered_auto_retry',
        errorKind: 'connection',
        attempts: 3
      })
    )
    expect(JSON.stringify(f.offerSendDiagnostic.mock.calls)).not.toContain(body)
  })

  it('does not let an earlier NOT_SENT message wedge sending a new message in the same room', async () => {
    const roomId = '!unblock-second:test'
    const f = await sdkFor(owner)
    const room = holdRoom(f.client, roomId, { pendingEventOrdering: PendingEventOrdering.Detached })
    f.client.reEmitter.reEmit(room, [RoomEvent.LocalEchoUpdated])
    await f.sdk.command({ kind: 'select', roomId })

    let failFirst = true
    vi.spyOn(f.client.http, 'authedRequest').mockImplementation(async (_method, path, _query, content) => {
      if (!path.includes('/send/')) {
        return {}
      }

      const body = (content as { body?: string })?.body

      if (body === 'First message' && failFirst) {
        throw new MatrixError({ errcode: 'M_RESOURCE_LIMIT_EXCEEDED', error: 'limit' }, 403)
      }

      return { event_id: body === 'First message' ? '$first-delivered' : '$second-delivered' }
    })

    await expect(f.sdk.command({ kind: 'send', roomId, body: 'First message' })).rejects.toThrow('matrix_send_failed_pending')
    const firstPending = room.getPendingEvents()[0]!
    expect(firstPending.status).toBe(EventStatus.NOT_SENT)

    // Message #2 must NOT be wedged by Message #1's NOT_SENT status.
    await expect(f.sdk.command({ kind: 'send', roomId, body: 'Second message' })).resolves.toBe('$second-delivered')
    expect(f.offerSendDiagnostic).toHaveBeenCalledWith(
      expect.objectContaining({
        roomId,
        operation: 'send',
        phase: 'scheduler',
        outcome: 'recovered_unblocked',
        errorKind: 'blocked'
      })
    )

    // Message #1 stays retryable via Try now.
    failFirst = false
    await expect(f.sdk.command({ kind: 'resend', roomId, eventId: firstPending.getId()! })).resolves.toBe('$first-delivered')
  })

  it('auto-cancels failed non-bubble pending events so they cannot poison the room', async () => {
    const roomId = '!non-bubble-cleanup:test'
    const f = await sdkFor(owner)
    const room = holdRoom(f.client, roomId, { pendingEventOrdering: PendingEventOrdering.Detached })
    f.client.reEmitter.reEmit(room, [RoomEvent.LocalEchoUpdated])

    const pollVote = new MatrixEvent({
      event_id: `~${roomId}:vote-1`,
      room_id: roomId,
      sender: owner,
      type: 'org.matrix.msc3381.poll.response',
      content: { 'm.relates_to': { rel_type: 'm.reference', event_id: '$poll' } }
    })
    pollVote.setTxnId('vote-1')
    pollVote.setStatus(EventStatus.NOT_SENT)
    room.addPendingEvent(pollVote, 'vote-1')

    await vi.waitFor(() => expect(room.getPendingEvents()).toEqual([]))
  })

  it('clears stale pending state and returns the server event ID when Try now clicks an already-delivered message', async () => {
    const roomId = '!already-delivered:test'
    const f = await sdkFor(owner)
    const room = holdRoom(f.client, roomId, { pendingEventOrdering: PendingEventOrdering.Detached })
    f.client.reEmitter.reEmit(room, [RoomEvent.LocalEchoUpdated])
    await f.sdk.command({ kind: 'select', roomId })

    let puts = 0
    vi.spyOn(f.client.http, 'authedRequest').mockImplementation(async (_method, path) => {
      if (!path.includes('/send/')) {
        return {}
      }

      puts += 1
      throw new MatrixError({ errcode: 'M_FORBIDDEN', error: 'blocked' }, 403)
    })

    await expect(f.sdk.command({ kind: 'send', roomId, body: 'Hello Luna' })).rejects.toThrow('matrix_send_failed_pending')
    const pending = room.getPendingEvents()[0]!
    const localId = pending.getId()!
    const txnId = pending.getTxnId()!
    const putsAfterInitial = puts

    // Remote echo arrives in the live timeline (e.g. without clearing a stale pending entry).
    await room.addLiveEvents([
      new MatrixEvent({
        type: EventType.RoomMessage,
        room_id: roomId,
        event_id: '$delivered-by-sync',
        sender: owner,
        content: { msgtype: 'm.text', body: 'Hello Luna' },
        unsigned: { transaction_id: txnId }
      })
    ], { addToState: false })

    // Clicking Try now with the stale local ~... ID succeeds cleanly with zero extra PUTs.
    await expect(f.sdk.command({ kind: 'resend', roomId, eventId: localId })).resolves.toBe('$delivered-by-sync')
    expect(puts).toBe(putsAfterInitial)
    expect(f.latest().messages).toEqual([expect.objectContaining({ id: '$delivered-by-sync', failed: false })])
    expect(f.offerSendDiagnostic).toHaveBeenCalledWith(
      expect.objectContaining({
        roomId,
        operation: 'resend',
        outcome: 'recovered_already_delivered'
      })
    )
  })

  it('recovers an orphaned QUEUED event when Try now is clicked', async () => {
    const roomId = '!orphaned-queued:test'
    const f = await sdkFor(owner)
    const room = holdRoom(f.client, roomId, { pendingEventOrdering: PendingEventOrdering.Detached })
    f.client.reEmitter.reEmit(room, [RoomEvent.LocalEchoUpdated])
    await f.sdk.command({ kind: 'select', roomId })

    let fail = true
    vi.spyOn(f.client.http, 'authedRequest').mockImplementation(async (_method, path) => {
      if (!path.includes('/send/')) {
        return {}
      }

      if (fail) {
        throw new MatrixError({ errcode: 'M_FORBIDDEN', error: 'blocked' }, 403)
      }

      return { event_id: '$unwedged' }
    })

    await expect(f.sdk.command({ kind: 'send', roomId, body: 'Retry me' })).rejects.toThrow('matrix_send_failed_pending')
    const pending = room.getPendingEvents()[0]!
    // Simulate an event stuck in QUEUED while no longer present in MatrixScheduler's queue.
    room.updatePendingEvent(pending, EventStatus.QUEUED)
    expect(pending.status).toBe(EventStatus.QUEUED)

    fail = false
    await expect(f.sdk.command({ kind: 'resend', roomId, eventId: pending.getId()! })).resolves.toBe('$unwedged')
    expect(f.latest().messages).toEqual([expect.objectContaining({ id: '$unwedged', failed: false })])
  })

  it('joins an already in-flight resend instead of throwing matrix_unsent_message_changed', async () => {
    const roomId = '!in-flight-resend:test'
    const f = await sdkFor(owner)
    const room = holdRoom(f.client, roomId, { pendingEventOrdering: PendingEventOrdering.Detached })
    f.client.reEmitter.reEmit(room, [RoomEvent.LocalEchoUpdated])
    await f.sdk.command({ kind: 'select', roomId })

    let fail = true
    let resolveInFlight!: (res: { event_id: string }) => void
    let started!: () => void
    const inFlightStarted = new Promise<void>(resolve => { started = resolve })
    let puts = 0

    vi.spyOn(f.client.http, 'authedRequest').mockImplementation(async (_method, path) => {
      if (!path.includes('/send/')) {
        return {}
      }

      puts += 1

      if (fail) {
        throw new MatrixError({ errcode: 'M_FORBIDDEN', error: 'blocked' }, 403)
      }

      started()

      return new Promise(resolve => {
        resolveInFlight = resolve
      })
    })

    await expect(f.sdk.command({ kind: 'send', roomId, body: 'Once' })).rejects.toThrow('matrix_send_failed_pending')
    const pending = room.getPendingEvents()[0]!
    const localId = pending.getId()!
    const putsAfterInitial = puts

    fail = false
    const first = f.sdk.command({ kind: 'resend', roomId, eventId: localId })
    await inFlightStarted

    // A second overlapping Try now joins the in-flight settlement without sending a duplicate PUT.
    const second = f.sdk.command({ kind: 'resend', roomId, eventId: localId })
    resolveInFlight({ event_id: '$joined' })

    await expect(first).resolves.toBe('$joined')
    await expect(second).resolves.toBe('$joined')
    expect(puts).toBe(putsAfterInitial + 1)
  })

  it('emits privacy-safe send failure diagnostics without leaking message text or raw error text', async () => {
    const roomId = '!diag-privacy:test'
    const secretBody = 'Top secret client memo 998877'
    const secretErr = 'Bearer syt_super_secret_token_xyz'
    const f = await sdkFor(owner)
    holdRoom(f.client, roomId, { pendingEventOrdering: PendingEventOrdering.Detached })

    vi.spyOn(f.client.http, 'authedRequest').mockImplementation(async (_method, path) => {
      if (!path.includes('/send/')) {
        return {}
      }

      throw new MatrixError({ errcode: 'M_RESOURCE_LIMIT_EXCEEDED', error: secretErr }, 403)
    })

    await expect(f.sdk.command({ kind: 'send', roomId, body: secretBody })).rejects.toThrow('matrix_send_failed_pending')
    expect(f.offerSendDiagnostic).toHaveBeenCalledWith(
      expect.objectContaining({
        roomId,
        operation: 'send',
        phase: 'http',
        outcome: 'failed_pending',
        errorKind: 'matrix_error',
        httpStatus: 403,
        errcode: 'M_RESOURCE_LIMIT_EXCEEDED',
        code: 'matrix_send_failed_pending',
        eventStatus: 'not_sent'
      })
    )
    const serialized = JSON.stringify(f.offerSendDiagnostic.mock.calls)
    expect(serialized).not.toContain(secretBody)
    expect(serialized).not.toContain(secretErr)
  })

  it('never strands a queued successor in MatrixScheduler when message 1 echoes remotely before its HTTP response settles', async () => {
    const roomId = '!scheduler-no-strand:test'
    const f = await sdkFor(owner)
    const room = holdRoom(f.client, roomId, { pendingEventOrdering: PendingEventOrdering.Detached })
    f.client.reEmitter.reEmit(room, [RoomEvent.LocalEchoUpdated])
    await f.sdk.command({ kind: 'select', roomId })

    let resolveFirst!: (res: { event_id: string }) => void
    let firstPutStarted!: () => void
    const firstPut = new Promise<void>(resolve => { firstPutStarted = resolve })
    const sentBodies: string[] = []

    vi.spyOn(f.client.http, 'authedRequest').mockImplementation(async (_method, path, _query, content) => {
      if (!path.includes('/send/')) {
        return {}
      }

      const body = (content as { body?: string })?.body ?? ''
      sentBodies.push(body)

      if (body === 'First') {
        firstPutStarted()

        return new Promise(resolve => {
          resolveFirst = resolve
        })
      }

      return { event_id: `$delivered-${body.toLowerCase()}` }
    })

    // Message 1 starts SENDING; Message 2 queues behind it in the real MatrixScheduler.
    const send1 = f.sdk.command({ kind: 'send', roomId, body: 'First' })
    await firstPut
    const send2 = f.sdk.command({ kind: 'send', roomId, body: 'Second' })

    await vi.waitFor(() => expect(room.getPendingEvents()).toHaveLength(2))
    const [pending1, pending2] = room.getPendingEvents()
    expect(pending1!.status).toBe(EventStatus.SENDING)
    expect(pending2!.status).toBe(EventStatus.QUEUED)

    // Backwards pagination inserts message 1's remote echo into the live timeline BEFORE its HTTP PUT settles,
    // without calling handleRemoteEcho (so pending1 stays in pendingEventList and active in MatrixScheduler).
    const remoteEcho1 = new MatrixEvent({
      type: EventType.RoomMessage,
      room_id: roomId,
      event_id: '$delivered-first',
      sender: owner,
      origin_server_ts: Date.now(),
      content: { msgtype: 'm.text', body: 'First' },
      unsigned: { transaction_id: pending1!.getTxnId() }
    })
    room.addEventsToTimeline([remoteEcho1], true, false, room.getLiveTimeline())
    expect(room.getPendingEvent(pending1!.getId()!)).toBe(pending1)
    expect(pending1!.status).toBe(EventStatus.SENDING)

    // Sending message 3 runs pruneDeliveredPendingEvents while message 1 is still active in MatrixScheduler.
    const send3 = f.sdk.command({ kind: 'send', roomId, body: 'Third' })

    // Now message 1's original HTTP response settles. MatrixScheduler must pop message 1 (never message 2)
    // and dispatch both message 2 and message 3 cleanly.
    resolveFirst({ event_id: '$delivered-first' })

    await expect(send1).resolves.toBe('$delivered-first')
    await expect(send2).resolves.toBe('$delivered-second')
    await expect(send3).resolves.toBe('$delivered-third')
    expect(sentBodies).toEqual(['First', 'Second', 'Third'])

    // P1-1: Once HTTP 200 settles and MatrixScheduler pops message 1, the detached pending
    // event left in SENDING by Room.updatePendingEvent (room.ts:2975) must be reconciled and
    // removed so a subsequent timeline reset cannot resurrect a stale Sending bubble.
    expect(room.getPendingEvent(pending1!.getId()!)).toBeNull()
    expect(room.getPendingEvents().some(ev => ev.getTxnId() === pending1!.getTxnId())).toBe(false)
    room.resetLiveTimeline()
    await f.sdk.command({ kind: 'select', roomId })
    expect(f.latest().messages.some(message => message.body === 'First' && message.pending)).toBe(false)
  })

  it('retires a failed detached echo when pagination confirms delivery after the scheduler settled', async () => {
    const roomId = '!late-paginated-echo:test'
    const f = await sdkFor(owner)
    const room = holdRoom(f.client, roomId, { pendingEventOrdering: PendingEventOrdering.Detached })
    f.client.reEmitter.reEmit(room, [RoomEvent.LocalEchoUpdated, RoomEvent.Timeline, RoomEvent.TimelineReset])
    await f.sdk.command({ kind: 'select', roomId })
    vi.spyOn(f.client.http, 'authedRequest').mockImplementation(async (_method, path) => {
      if (path.includes('/send/')) {
        throw new MatrixError({ errcode: 'M_FORBIDDEN', error: 'blocked' }, 403)
      }

      return {}
    })

    await expect(f.sdk.command({ kind: 'send', roomId, body: 'Late confirmation' })).rejects.toThrow('matrix_send_failed_pending')
    const failed = room.getPendingEvents()[0]!
    expect(failed.status).toBe(EventStatus.NOT_SENT)
    room.addEventsToTimeline([new MatrixEvent({
      type: EventType.RoomMessage, room_id: roomId, event_id: '$late', sender: owner,
      origin_server_ts: Date.now(), content: { msgtype: 'm.text', body: 'Late confirmation' },
      unsigned: { transaction_id: failed.getTxnId() }
    })], true, false, room.getLiveTimeline())
    expect(room.getPendingEvents()).toHaveLength(0)
    room.resetLiveTimeline()
    await f.sdk.command({ kind: 'select', roomId })
    expect(f.latest().messages.some(message => message.failed)).toBe(false)
  })

  it('reconciles a detached SENDING event on HTTP 200 after own paginated remote echo so timeline reset shows no stale Sending bubble', async () => {
    const roomId = '!p1-1-paginated-sending:test'
    const f = await sdkFor(owner)
    const room = holdRoom(f.client, roomId, { pendingEventOrdering: PendingEventOrdering.Detached })
    f.client.reEmitter.reEmit(room, [RoomEvent.LocalEchoUpdated, RoomEvent.Timeline, RoomEvent.TimelineReset])
    await f.sdk.command({ kind: 'select', roomId })

    let resolvePut!: (res: { event_id: string }) => void
    let putStarted!: () => void
    const inFlight = new Promise<void>(resolve => { putStarted = resolve })

    vi.spyOn(f.client.http, 'authedRequest').mockImplementation(async (_method, path) => {
      if (!path.includes('/send/')) {
        return {}
      }

      putStarted()

      return new Promise(resolve => {
        resolvePut = resolve
      })
    })

    const sendPromise = f.sdk.command({ kind: 'send', roomId, body: 'Paginated echo race' })
    await inFlight

    const pending = room.getPendingEvents()[0]!
    const localId = pending.getId()!
    const txnId = pending.getTxnId()!
    expect(pending.status).toBe(EventStatus.SENDING)

    // Backwards pagination adds our own remote echo WITH its transaction_id while PUT is in flight.
    // Room.addEventsToTimeline does not call handleRemoteEcho, and Room.updatePendingEvent returns
    // early at room.ts:2975 when HTTP 200 arrives, leaving pending in EventStatus.SENDING.
    const paginatedEcho = new MatrixEvent({
      type: EventType.RoomMessage,
      room_id: roomId,
      event_id: '$paginated-echo-1',
      sender: owner,
      origin_server_ts: Date.now(),
      content: { msgtype: 'm.text', body: 'Paginated echo race' },
      unsigned: { transaction_id: txnId }
    })
    room.addEventsToTimeline([paginatedEcho], true, false, room.getLiveTimeline())

    // Still tracked by MatrixScheduler while PUT is in flight.
    expect(f.client.scheduler?.getQueueForEvent(pending)?.includes(pending)).toBe(true)

    resolvePut({ event_id: '$paginated-echo-1' })
    await expect(sendPromise).resolves.toBe('$paginated-echo-1')

    // MatrixScheduler popped it and post-settlement reconciliation removed the detached pending event.
    expect(f.client.scheduler?.getQueueForEvent(pending) ?? []).toHaveLength(0)
    expect(room.getPendingEvent(localId)).toBeNull()
    expect(room.getPendingEvents()).toHaveLength(0)

    // Resetting the live timeline must NOT resurface a stale Sending bubble.
    room.resetLiveTimeline()
    await f.sdk.command({ kind: 'select', roomId })
    expect(f.latest().messages).toEqual([])
  })

  it.each(['during_in_flight_put', 'during_retry_backoff'] as const)(
    'advances queued successor B cleanly when A is delivered via /sync before its PUT fails (%s)',
    async timing => {
      const roomId = `!p1-2-lost-ack-${timing}:test`
      const f = await sdkFor(owner)
      const room = holdRoom(f.client, roomId, { pendingEventOrdering: PendingEventOrdering.Detached })
      f.client.reEmitter.reEmit(room, [RoomEvent.LocalEchoUpdated])
      await f.sdk.command({ kind: 'select', roomId })

      const putCounts = { A: 0, B: 0 }
      let rejectPutA!: (err: unknown) => void
      let putAStarted!: () => void
      const firstPutA = new Promise<void>(resolve => { putAStarted = resolve })

      vi.spyOn(f.client.http, 'authedRequest').mockImplementation(async (_method, path, _query, content) => {
        if (!path.includes('/send/')) {
          return {}
        }

        const body = (content as { body?: string })?.body ?? ''

        if (body === 'Message A') {
          putCounts.A += 1

          if (putCounts.A === 1) {
            putAStarted()

            return new Promise((_resolve, reject) => {
              rejectPutA = reject
            })
          }

          throw new Error('originalProcFn must not dispatch a second PUT for already-reconciled A')
        }

        if (body === 'Message B') {
          putCounts.B += 1

          return { event_id: '$delivered-b' }
        }

        return { event_id: '$other' }
      })

      const sendA = f.sdk.command({ kind: 'send', roomId, body: 'Message A' })
      await firstPutA
      const sendB = f.sdk.command({ kind: 'send', roomId, body: 'Message B' })

      await vi.waitFor(() => expect(room.getPendingEvents()).toHaveLength(2))
      const [pendingA, pendingB] = room.getPendingEvents()
      expect(pendingA!.status).toBe(EventStatus.SENDING)
      expect(pendingB!.status).toBe(EventStatus.QUEUED)

      const deliverAViaSync = async () => {
        const remoteEchoA = new MatrixEvent({
          type: EventType.RoomMessage,
          room_id: roomId,
          event_id: '$synced-a',
          sender: owner,
          origin_server_ts: Date.now(),
          content: { msgtype: 'm.text', body: 'Message A' },
          unsigned: { transaction_id: pendingA!.getTxnId() }
        })
        await room.addLiveEvents([remoteEchoA], { addToState: false })
        expect(pendingA!.status).toBeNull()
        expect(pendingA!.getId()).toBe('$synced-a')
      }

      if (timing === 'during_in_flight_put') {
        // /sync reconciles A while A's PUT is still in flight; then A's PUT fails with ConnectionError.
        await deliverAViaSync()
        rejectPutA(new ConnectionError('lost ack after server accepted A'))
      } else {
        // A's PUT fails first (MatrixScheduler schedules its 150ms retry timer), then /sync delivers A
        // before the retry timer fires.
        rejectPutA(new ConnectionError('lost ack before retry timer'))
        await new Promise(resolve => setTimeout(resolve, 20))
        await deliverAViaSync()
      }

      await expect(sendA).resolves.toBe('$synced-a')
      await expect(sendB).resolves.toBe('$delivered-b')
      expect(putCounts).toEqual({ A: 1, B: 1 })
      expect(pendingB!.status).toBe(EventStatus.SENT)
      expect(pendingB!.getId()).toBe('$delivered-b')
      expect(room.getPendingEvents().map(ev => ev.getId())).toEqual(['$delivered-b'])
    },
    15_000
  )

  it('bounds queued successor B from enqueue time so hung PUT settles to NOT_SENT strictly before the 30s MatrixSdkHost IPC timeout', async () => {
    vi.useFakeTimers()

    const roomId = '!p1-3-queue-deadline:test'
    const recordedTimeouts: Array<{ body: string; timeoutMs: number }> = []
    const putsByBody: Record<string, string[]> = { A: [], B: [] }
    let resolveA2: (() => void) | undefined
    let hangB = true

    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms => {
      const controller = new AbortController()
      setTimeout(() => {
        controller.abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError'))
      }, ms)

      return controller.signal
    })

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url

      if (!url.includes('/send/')) {
        return Promise.resolve(new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }))
      }

      const bodyText = typeof init?.body === 'string' ? (JSON.parse(init.body) as { body?: string }).body ?? '' : ''
      const label = bodyText === 'Message A' ? 'A' : 'B'
      putsByBody[label]!.push(url)

      if (label === 'A') {
        if (putsByBody.A!.length === 1) {
          // A's first PUT hangs until its 10s per-attempt timeout aborts it.
          return new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true })
          })
        }

        // A's retry succeeds at 20.1s (9.95s after retry dispatch at 10.15s).
        return new Promise<Response>((resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true })
          resolveA2 = () =>
            resolve(
              new Response(JSON.stringify({ event_id: '$msg-a' }), {
                status: 200,
                headers: { 'content-type': 'application/json' }
              })
            )
        })
      }

      // Message B: hangs while hangB is true; succeeds on Try now once hangB is false.
      if (hangB) {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true })
        })
      }

      return Promise.resolve(
        new Response(JSON.stringify({ event_id: '$msg-b' }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      )
    })

    try {
      const f = await sdkFor(owner)
      const room = holdRoom(f.client, roomId, { pendingEventOrdering: PendingEventOrdering.Detached })
      f.client.reEmitter.reEmit(room, [RoomEvent.LocalEchoUpdated])
      await f.sdk.command({ kind: 'select', roomId })

      const host = new MatrixSdkHost((id, value) => {
        void f.sdk
          .command(value as Parameters<typeof f.sdk.command>[0])
          .then(
            res => host.result(id, true, res),
            err => host.result(id, false, err)
          )
      }, () => {})

      const t0 = Date.now()
      const commandA = host.command({ kind: 'send', roomId, body: 'Message A' }, MATRIX_SDK_COMMAND_TIMEOUT_MS)
      const commandB = host.command({ kind: 'send', roomId, body: 'Message B' }, MATRIX_SDK_COMMAND_TIMEOUT_MS)
      let errorB: Error | undefined
      let settledBAt = -1
      const observedB = commandB.catch((err: Error) => {
        errorB = err
        settledBAt = Date.now() - t0
      })

      // Flush initial enqueue & A's first PUT.
      await vi.advanceTimersByTimeAsync(1)
      expect(putsByBody.A).toHaveLength(1)
      expect(putsByBody.B).toHaveLength(0)

      // t = 10_000ms: A's first PUT times out -> schedules retry at 10_150ms.
      await vi.advanceTimersByTimeAsync(10_000)
      expect(putsByBody.A).toHaveLength(1)

      // t = 10_150ms: A's second PUT starts.
      await vi.advanceTimersByTimeAsync(150)
      expect(putsByBody.A).toHaveLength(2)

      // t = 20_100ms: A's second PUT succeeds -> MatrixScheduler dispatches B's first PUT!
      const timeoutsBeforeB = timeoutSpy.mock.calls.length
      await vi.advanceTimersByTimeAsync(9_949)
      resolveA2!()
      await vi.advanceTimersByTimeAsync(1)
      await expect(commandA).resolves.toBe('$msg-a')
      expect(putsByBody.B).toHaveLength(1)

      // Verify boundedMatrixFetch clamped B's per-attempt timeout to its remaining enqueue budget (~1_900ms, NOT 10_000ms).
      const bAttemptTimeout = timeoutSpy.mock.calls[timeoutsBeforeB]?.[0]
      recordedTimeouts.push({ body: 'B', timeoutMs: bAttemptTimeout ?? -1 })
      expect(bAttemptTimeout).toBeGreaterThan(0)
      expect(bAttemptTimeout).toBeLessThanOrEqual(2_000)

      // Advance to t = 22_050ms: B must abort and settle into NOT_SENT strictly before the 30s IPC timeout!
      await vi.advanceTimersByTimeAsync(2_000)
      await observedB
      expect(settledBAt).toBeGreaterThanOrEqual(21_900)
      expect(settledBAt).toBeLessThan(MATRIX_SDK_COMMAND_TIMEOUT_MS)
      expect(errorB?.message).toBe('matrix_send_failed_pending')

      const pendingB = room.getPendingEvents().find(ev => ev.getContent()?.body === 'Message B')!
      expect(pendingB).toBeDefined()
      expect(pendingB.status).toBe(EventStatus.NOT_SENT)
      const originalTxnB = pendingB.getTxnId()!

      // Advance well past the 30s IPC window: zero post-timeout retries may fire for B.
      await vi.advanceTimersByTimeAsync(15_000)
      expect(putsByBody.B).toHaveLength(1)

      // Clicking Try now gets a fresh wall-clock budget, reuses B's original txnId, and delivers cleanly.
      hangB = false
      const resendB = host.command({ kind: 'resend', roomId, eventId: pendingB.getId()! }, MATRIX_SDK_COMMAND_TIMEOUT_MS)
      await vi.advanceTimersByTimeAsync(10)
      await expect(resendB).resolves.toBe('$msg-b')
      expect(putsByBody.B).toHaveLength(2)
      expect(putsByBody.B[1]).toContain(encodeURIComponent(originalTxnB))
      host.close()
    } finally {
      timeoutSpy.mockRestore()
      fetchSpy.mockRestore()
      vi.useRealTimers()
    }
  })

  it('never lets a foreign sender transaction_id hide our own pending message bubble in snapshot()', async () => {
    const roomId = '!foreign-txn:test'
    const f = await sdkFor(owner)
    const room = holdRoom(f.client, roomId, { pendingEventOrdering: PendingEventOrdering.Detached })
    f.client.reEmitter.reEmit(room, [RoomEvent.LocalEchoUpdated])
    await f.sdk.command({ kind: 'select', roomId })

    vi.spyOn(f.client.http, 'authedRequest').mockImplementation(async (_method, path) => {
      if (!path.includes('/send/')) {
        return {}
      }

      throw new MatrixError({ errcode: 'M_FORBIDDEN', error: 'blocked' }, 403)
    })

    await expect(f.sdk.command({ kind: 'send', roomId, body: 'Mine pending' })).rejects.toThrow('matrix_send_failed_pending')
    const ownPending = room.getPendingEvents()[0]!
    const txnId = ownPending.getTxnId()!

    // Another user's delivered event carries an identical unsigned.transaction_id.
    const foreignEvent = new MatrixEvent({
      type: EventType.RoomMessage,
      room_id: roomId,
      event_id: '$foreign-1',
      sender: '@someone-else:test',
      origin_server_ts: Date.now(),
      content: { msgtype: 'm.text', body: 'Foreign message' },
      unsigned: { transaction_id: txnId }
    })
    room.addEventsToTimeline([foreignEvent], true, false, room.getLiveTimeline())
    await f.sdk.command({ kind: 'select', roomId })

    expect(room.getPendingEvent(ownPending.getId()!)).toBe(ownPending)
    expect(f.latest().messages).toContainEqual(
      expect.objectContaining({ id: ownPending.getId(), body: 'Mine pending', failed: true })
    )
  })

  it('aborts a hung /send/ PUT cleanly via boundedMatrixFetch, leaves NOT_SENT with original txnId, and recovers on Try now', async () => {
    const roomId = '!hung-send-put:test'
    const requestedUrls: string[] = []
    let hangSend = true

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url

      if (!url.includes('/send/')) {
        return Promise.resolve(new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }))
      }

      requestedUrls.push(url)

      if (hangSend) {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason), { once: true })
        })
      }

      return Promise.resolve(
        new Response(JSON.stringify({ event_id: '$recovered-after-hang' }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      )
    })

    const realAbortTimeout = AbortSignal.timeout.bind(AbortSignal)
    const timeoutCalls: number[] = []
    const timeoutSpy = vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms => {
      timeoutCalls.push(ms)

      return realAbortTimeout(ms === 10_000 ? 25 : ms)
    })

    try {
      const f = await sdkFor(owner)
      const room = holdRoom(f.client, roomId, { pendingEventOrdering: PendingEventOrdering.Detached })
      f.client.reEmitter.reEmit(room, [RoomEvent.LocalEchoUpdated])
      await f.sdk.command({ kind: 'select', roomId })

      await expect(f.sdk.command({ kind: 'send', roomId, body: 'Stalled message' })).rejects.toThrow(
        'matrix_send_failed_pending'
      )

      expect(timeoutCalls).toContain(10_000)
      const pending = room.getPendingEvents()[0]!
      expect(pending.status).toBe(EventStatus.NOT_SENT)
      const originalTxnId = pending.getTxnId()!
      expect(originalTxnId).toBeTruthy()
      expect(requestedUrls.every(url => url.endsWith(`/${encodeURIComponent(originalTxnId)}`))).toBe(true)
      expect(f.offerSendDiagnostic).toHaveBeenCalledWith(
        expect.objectContaining({
          roomId,
          operation: 'send',
          phase: 'http',
          outcome: 'failed_pending',
          errorKind: 'timeout',
          eventStatus: 'not_sent'
        })
      )

      // Once the network responds again, Try now reuses the exact original txnId and delivers cleanly.
      hangSend = false
      const writesBeforeRetry = requestedUrls.length
      await expect(f.sdk.command({ kind: 'resend', roomId, eventId: pending.getId()! })).resolves.toBe(
        '$recovered-after-hang'
      )
      expect(requestedUrls).toHaveLength(writesBeforeRetry + 1)
      expect(requestedUrls.at(-1)).toContain(encodeURIComponent(originalTxnId))
    } finally {
      timeoutSpy.mockRestore()
      fetchSpy.mockRestore()
    }
  }, 15_000)

  it.each(['offline', 'stop'] as const)(
    'never dispatches an already-scheduled MatrixScheduler retry timer after %s',
    async interruption => {
      const roomId = `!retry-after-${interruption}:test`
      const f = await sdkFor(owner)
      const room = holdRoom(f.client, roomId, { pendingEventOrdering: PendingEventOrdering.Detached })
      f.client.reEmitter.reEmit(room, [RoomEvent.LocalEchoUpdated])
      await f.sdk.command({ kind: 'select', roomId })

      const writes: string[] = []
      let failAttempt = true

      vi.spyOn(f.client.http, 'authedRequest').mockImplementation(async (_method, path) => {
        if (!path.includes('/send/')) {
          return {}
        }

        writes.push(path)

        if (failAttempt) {
          throw new ConnectionError('transient drop')
        }

        return { event_id: '$recovered-online' }
      })

      // Attempt 1 fails with ConnectionError; MatrixScheduler schedules its 150ms retry timer.
      const sendPromise = f.sdk.command({ kind: 'send', roomId, body: 'Do not retry offline' })
      await vi.waitFor(() => expect(writes).toHaveLength(1))

      // Transition offline or stop BEFORE the 150ms retry timer fires.
      if (interruption === 'offline') {
        f.client.emit(ClientEvent.Sync, SyncState.Stopped, SyncState.Prepared)
      } else {
        await f.sdk.stop()
      }

      // Wait past the scheduled retry window: the timer settles the event WITHOUT issuing a 2nd PUT.
      await expect(sendPromise).rejects.toThrow()
      await new Promise(resolve => setTimeout(resolve, 250))
      expect(writes).toHaveLength(1)

      if (interruption === 'offline') {
        const pending = room.getPendingEvents()[0]!
        expect(pending.status).toBe(EventStatus.NOT_SENT)
        const txnId = pending.getTxnId()!

        // Once back online, Try now recovers cleanly using the original txnId.
        failAttempt = false
        f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Stopped)
        await expect(f.sdk.command({ kind: 'resend', roomId, eventId: pending.getId()! })).resolves.toBe(
          '$recovered-online'
        )
        expect(writes).toHaveLength(2)
        expect(writes[1]).toBe(writes[0])
        expect(writes[1]).toContain(encodeURIComponent(txnId))
      }
    },
    15_000
  )

  it.each([
    'timeline reset', 'SDK restart', 'discard after restart', 'full local storage', 'thread restart'
  ] as const)('recovers a failed send through %s', async recovery => {
    const { IndexedDBStore } = await vi.importActual<typeof MatrixSdk>('matrix-js-sdk')
    const roomId = `!${recovery.replaceAll(' ', '-')}:test`
    const body = 'Keep the original message'
    const threadRootId = recovery === 'thread restart' ? '$root' : undefined

    const start = async (failOnce = false) => {
      const f = await sdkFor(owner, undefined, undefined, true)
      // Use the SDK's real pending-event serialization over the same storage on both starts.
      const options = vi.mocked(f.client.startClient).mock.calls[0]?.[0]
      const room = holdRoom(f.client, roomId, { pendingEventOrdering: options?.pendingEventOrdering })
      f.client.reEmitter.reEmit(room, [RoomEvent.LocalEchoUpdated])

      if (threadRootId) {
        await room.addLiveEvents([new MatrixEvent({
          type: EventType.RoomMessage, room_id: roomId, event_id: threadRootId, sender: owner,
          content: { msgtype: 'm.text', body: 'Original thread' }
        })], { addToState: false })
      }

      const request = vi.spyOn(f.client.http, 'authedRequest').mockImplementation(async (_method, path) => {
        if (path.includes('/send/')) {
          if (failOnce) {
            failOnce = false
            throw new MatrixError({ errcode: 'M_RESOURCE_LIMIT_EXCEEDED', error: 'ENOSPC: storage operation failed' }, 400)
          }

          return { event_id: '$sent' }
        }

        return {}
      })

      await f.sdk.command({ kind: 'select', roomId })

      return { ...f, room, request }
    }

    const messages = (snapshot: MatrixSnapshot) => threadRootId
      ? snapshot.threads?.find(thread => thread.root.id === threadRootId)?.replies
      : snapshot.messages

    try {
      const first = await start(true)
      const stored = Storage.prototype.setItem

      const storage = recovery === 'full local storage'
        ? vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
            if (key === `mx_pending_events_${roomId}`) {
              throw new DOMException('The disk is full', 'QuotaExceededError')
            }

            stored.call(this, key, value)
          })
        : undefined

      await expect(first.sdk.command({ kind: 'send', roomId, body, threadRootId })).rejects.toMatchObject({
        message: 'matrix_send_failed_pending',
        cause: expect.objectContaining({ message: expect.stringContaining('ENOSPC') })
      })
      await vi.waitFor(() => expect(messages(first.latest())).toEqual([
        expect.objectContaining({ body, failed: true })
      ]))
      storage?.mockRestore()

      const eventId = messages(first.latest())![0]!.id
      const failedPath = first.request.mock.calls.find(([, path]) => path.includes('/send/'))?.[1]
      expect(failedPath).toBeDefined()

      let current = first

      if (recovery === 'SDK restart' || recovery === 'discard after restart' || recovery === 'thread restart') {
        await first.sdk.stop()
        stops.pop()
        current = await start()
      } else {
        first.room.resetLiveTimeline()
      }

      await vi.waitFor(() => expect(messages(current.latest())).toEqual([
        expect.objectContaining({ id: eventId, body, failed: true })
      ]))

      if (recovery === 'discard after restart') {
        await expect(current.sdk.command({ kind: 'discard', roomId, eventId })).resolves.toBeNull()
        expect(current.latest().messages).toEqual([])
        expect(current.request.mock.calls.some(([, path]) => path.includes('/send/'))).toBe(false)
        await expect(current.client.store.getPendingEvents(roomId)).resolves.toEqual([])

        return
      }

      await expect(current.sdk.command({ kind: 'resend', roomId, eventId })).resolves.toBe('$sent')
      expect(current.request.mock.calls.filter(([, path]) => path.includes('/send/')).at(-1)?.[1]).toBe(failedPath)
      expect(messages(current.latest())).toEqual([expect.objectContaining({ id: '$sent', body, failed: false })])
      await expect(current.client.store.getPendingEvents(roomId)).resolves.toEqual([])
    } finally {
      await new IndexedDBStore({ indexedDB, localStorage }).setPendingEvents(roomId, [])
    }
  })
})

describe('ordinary send transactionId identity (L2a)', () => {
  it('passes caller transactionId to sendEvent, surfaces it across pending/failed/resend/delivered snapshots, and supports discard', async () => {
    const roomId = '!txnid-lifecycle:test'
    const txnId = 'atum-m-11111111-2222-4333-8444-aaaa5555bbbb'
    const f = await sdkFor(owner)
    const room = holdRoom(f.client, roomId, { pendingEventOrdering: PendingEventOrdering.Detached })
    f.client.reEmitter.reEmit(room, [RoomEvent.LocalEchoUpdated])
    await f.sdk.command({ kind: 'select', roomId })

    let releaseFirst!: () => void
    const firstBlocked = new Promise<void>(resolve => { releaseFirst = resolve })
    let failSend = true
    const sendPaths: string[] = []

    vi.spyOn(f.client.http, 'authedRequest').mockImplementation(async (_method, path) => {
      if (!path.includes('/send/')) {
        return {}
      }

      sendPaths.push(path)

      if (failSend) {
        await firstBlocked
        throw new MatrixError({ errcode: 'M_FORBIDDEN', error: 'blocked' }, 403)
      }

      return { event_id: '$txnid-delivered' }
    })

    const sending = f.sdk.command({ kind: 'send', roomId, body: 'Hello txn', transactionId: txnId })

    // While in flight (SENDING), the snapshot pending row already carries the caller transactionId.
    await vi.waitFor(() => {
      expect(f.latest().messages).toContainEqual(
        expect.objectContaining({
          body: 'Hello txn',
          pending: true,
          failed: false,
          transactionId: txnId
        })
      )
    })

    releaseFirst()
    await expect(sending).rejects.toThrow('matrix_send_failed_pending')
    expect(sendPaths[0]).toContain(`/send/m.room.message/${encodeURIComponent(txnId)}`)

    // Once failed (NOT_SENT), the bubble retains the same transactionId.
    const failedRow = f.latest().messages.find(message => message.transactionId === txnId)
    expect(failedRow).toMatchObject({
      body: 'Hello txn',
      pending: false,
      failed: true,
      transactionId: txnId
    })

    // Resending that pending event reuses the exact transactionId and surfaces it when delivered.
    failSend = false
    await expect(f.sdk.command({ kind: 'resend', roomId, eventId: failedRow!.id })).resolves.toBe('$txnid-delivered')
    expect(sendPaths[1]).toBe(sendPaths[0])

    await room.addLiveEvents(
      [
        new MatrixEvent({
          type: EventType.RoomMessage,
          room_id: roomId,
          event_id: '$txnid-delivered',
          sender: owner,
          origin_server_ts: Date.now(),
          content: { msgtype: 'm.text', body: 'Hello txn' },
          unsigned: { transaction_id: txnId }
        })
      ],
      { addToState: false }
    )
    await vi.waitFor(() => {
      expect(f.latest().messages).toEqual([
        expect.objectContaining({
          id: '$txnid-delivered',
          body: 'Hello txn',
          sent: true,
          pending: false,
          failed: false,
          transactionId: txnId
        })
      ])
    })

    // Discard on a second failed send cancels that exact pending event cleanly.
    const discardTxnId = 'atum-m-66666666-7777-4888-8999-aaaaaaaaaaaa'
    failSend = true
    await expect(
      f.sdk.command({ kind: 'send', roomId, body: 'Discard me', transactionId: discardTxnId })
    ).rejects.toThrow('matrix_send_failed_pending')
    const toDiscard = f.latest().messages.find(message => message.transactionId === discardTxnId)
    expect(toDiscard).toMatchObject({ failed: true, transactionId: discardTxnId })

    await expect(f.sdk.command({ kind: 'discard', roomId, eventId: toDiscard!.id })).resolves.toBeNull()
    expect(f.latest().messages.find(message => message.transactionId === discardTxnId)).toBeUndefined()
  })

  it('keeps slow-send, NOT_SENT retry, and already-delivered send bound to one event per transactionId without duplicates', async () => {
    const roomId = '!txnid-idempotent:test'
    const inFlightTxnId = 'atum-m-aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
    const f = await sdkFor(owner)
    const room = holdRoom(f.client, roomId, { pendingEventOrdering: PendingEventOrdering.Detached })
    f.client.reEmitter.reEmit(room, [RoomEvent.LocalEchoUpdated])
    await f.sdk.command({ kind: 'select', roomId })

    let resolveInFlight!: (value: { event_id: string }) => void
    let inFlightStarted!: () => void
    const started = new Promise<void>(resolve => { inFlightStarted = resolve })
    let puts = 0
    let failNext = false

    vi.spyOn(f.client.http, 'authedRequest').mockImplementation(async (_method, path) => {
      if (!path.includes('/send/')) {
        return {}
      }

      puts += 1

      if (path.includes(inFlightTxnId)) {
        inFlightStarted()

        return new Promise(resolve => {
          resolveInFlight = resolve
        })
      }

      if (failNext) {
        throw new MatrixError({ errcode: 'M_FORBIDDEN', error: 'blocked' }, 403)
      }

      return { event_id: '$retried-once' }
    })

    // 1. Overlapping send with the same transactionId joins the in-flight event (1 PUT total).
    const first = f.sdk.command({ kind: 'send', roomId, body: 'Slow message', transactionId: inFlightTxnId })
    await started
    const second = f.sdk.command({ kind: 'send', roomId, body: 'Slow message', transactionId: inFlightTxnId })

    resolveInFlight({ event_id: '$slow-delivered' })
    await expect(first).resolves.toBe('$slow-delivered')
    await expect(second).resolves.toBe('$slow-delivered')
    expect(puts).toBe(1)

    // 2. Synced event without unsigned.transaction_id still preserves transactionId via reconciliation.
    await room.addLiveEvents(
      [
        new MatrixEvent({
          type: EventType.RoomMessage,
          room_id: roomId,
          event_id: '$slow-delivered',
          sender: owner,
          origin_server_ts: Date.now(),
          content: { msgtype: 'm.text', body: 'Slow message' }
        })
      ],
      { addToState: false }
    )
    // A subsequent send with the same transactionId returns the delivered ID with 0 extra PUTs.
    await expect(
      f.sdk.command({ kind: 'send', roomId, body: 'Slow message', transactionId: inFlightTxnId })
    ).resolves.toBe('$slow-delivered')
    expect(puts).toBe(1)

    // 3. Re-sending with the same transactionId while NOT_SENT reuses that pending event (no duplicate pending event).
    const retryTxnId = 'atum-m-bbbbbbbb-cccc-4ddd-8eee-ffffffffffff'
    failNext = true
    await expect(
      f.sdk.command({ kind: 'send', roomId, body: 'Retry once', transactionId: retryTxnId })
    ).rejects.toThrow('matrix_send_failed_pending')
    expect(room.getPendingEvents().filter(event => event.getTxnId() === retryTxnId)).toHaveLength(1)
    const putsAfterFail = puts

    failNext = false
    await expect(
      f.sdk.command({ kind: 'send', roomId, body: 'Retry once', transactionId: retryTxnId })
    ).resolves.toBe('$retried-once')
    expect(puts).toBe(putsAfterFail + 1)
    expect(room.getPendingEvents().filter(event => event.getTxnId() === retryTxnId)).toHaveLength(1)
    expect(room.getPendingEvents().find(event => event.getTxnId() === retryTxnId)).toMatchObject({
      status: EventStatus.SENT
    })
    expect(f.latest().messages).toContainEqual(
      expect.objectContaining({ id: '$retried-once', body: 'Retry once', failed: false, pending: false, transactionId: retryTxnId })
    )

    // Remote echo reconciles and clears the pending entry while keeping transactionId on the delivered row.
    await room.addLiveEvents(
      [
        new MatrixEvent({
          type: EventType.RoomMessage,
          room_id: roomId,
          event_id: '$retried-once',
          sender: owner,
          origin_server_ts: Date.now(),
          content: { msgtype: 'm.text', body: 'Retry once' },
          unsigned: { transaction_id: retryTxnId }
        })
      ],
      { addToState: false }
    )
    await vi.waitFor(() => {
      expect(room.getPendingEvents().filter(event => event.getTxnId() === retryTxnId)).toHaveLength(0)
      expect(f.latest().messages).toContainEqual(
        expect.objectContaining({ id: '$retried-once', sent: true, failed: false, transactionId: retryTxnId })
      )
    })
  })

  it('forwards transactionId on thread replies and rejects invalid transactionId on direct SDK send', async () => {
    const roomId = '!txnid-thread:test'
    const txnId = 'atum-m-12345678-90ab-4cde-8f01-23456789abcd'
    const f = await sdkFor(owner, undefined, undefined, true)
    const options = vi.mocked(f.client.startClient).mock.calls[0]?.[0]
    const room = holdRoom(f.client, roomId, {
      pendingEventOrdering: options?.pendingEventOrdering
    })
    f.client.reEmitter.reEmit(room, [RoomEvent.LocalEchoUpdated])
    const root = new MatrixEvent({
      type: EventType.RoomMessage,
      room_id: roomId,
      event_id: '$thread-root',
      sender: owner,
      origin_server_ts: 1,
      content: { msgtype: 'm.text', body: 'Root' }
    })
    await room.addLiveEvents([root], { addToState: false })
    await f.sdk.command({ kind: 'select', roomId })

    // Invalid transactionId is rejected before any network request.
    const requestSpy = vi.spyOn(f.client.http, 'authedRequest').mockResolvedValue({ event_id: '$thread-reply' })
    await expect(
      f.sdk.command({ kind: 'send', roomId, body: 'Bad', transactionId: 'atum-q-0123456789' })
    ).rejects.toThrow('matrix_command_invalid')
    expect(requestSpy).not.toHaveBeenCalled()

    await expect(
      f.sdk.command({ kind: 'send', roomId, body: 'Thread reply', threadRootId: '$thread-root', transactionId: txnId })
    ).resolves.toBe('$thread-reply')
    expect(requestSpy.mock.calls.find(([, path]) => path.includes('/send/'))?.[1]).toContain(
      `/send/m.room.message/${encodeURIComponent(txnId)}`
    )
    await vi.waitFor(() => {
      expect(f.latest().threads?.find(thread => thread.root.id === '$thread-root')?.replies).toContainEqual(
        expect.objectContaining({ id: '$thread-reply', body: 'Thread reply', transactionId: txnId })
      )
    })
  })

  it('deduplicates an in-flight detached thread reply once its remote echo lands in the thread timeline', async () => {
    const roomId = '!txnid-thread-dedup:test'
    const txnId = 'atum-m-abcdef12-3456-4789-8abc-def012345678'
    const f = await sdkFor(owner, undefined, undefined, true)
    const options = vi.mocked(f.client.startClient).mock.calls[0]?.[0]
    const room = holdRoom(f.client, roomId, {
      pendingEventOrdering: options?.pendingEventOrdering
    })
    f.client.reEmitter.reEmit(room, [RoomEvent.LocalEchoUpdated])
    const root = new MatrixEvent({
      type: EventType.RoomMessage,
      room_id: roomId,
      event_id: '$thread-root',
      sender: owner,
      origin_server_ts: 1,
      content: { msgtype: 'm.text', body: 'Root' }
    })
    const existingReply = new MatrixEvent({
      type: EventType.RoomMessage,
      room_id: roomId,
      event_id: '$thread-first',
      sender: '@friend:test',
      origin_server_ts: 2,
      content: {
        msgtype: 'm.text',
        body: 'First reply',
        'm.relates_to': { rel_type: 'm.thread', event_id: '$thread-root', is_falling_back: true, 'm.in_reply_to': { event_id: '$thread-root' } }
      }
    })
    await room.addLiveEvents([root, existingReply], { addToState: false })
    await f.sdk.command({ kind: 'select', roomId })

    let resolvePut!: (value: { event_id: string }) => void
    vi.spyOn(f.client.http, 'authedRequest').mockImplementation(async (_method, path) => {
      if (!path.includes('/send/')) {
        return {}
      }

      return new Promise(resolve => {
        resolvePut = resolve
      })
    })

    const sending = f.sdk.command({
      kind: 'send',
      roomId,
      body: 'No double thread reply',
      threadRootId: '$thread-root',
      transactionId: txnId
    })

    await vi.waitFor(() => {
      const replies = f.latest().threads?.find(thread => thread.root.id === '$thread-root')?.replies ?? []
      expect(replies.filter(reply => reply.body === 'No double thread reply')).toHaveLength(1)
    })

    // Remote echo lands in the thread timeline while the detached local echo is still in room.getPendingEvents()
    // (simulating a transient window where txnToEvent did not clear the pending entry before the snapshot runs).
    const thread = room.getThread('$thread-root')!
    const remoteEcho = new MatrixEvent({
      type: EventType.RoomMessage,
      room_id: roomId,
      event_id: '$thread-delivered',
      sender: owner,
      origin_server_ts: Date.now(),
      content: {
        msgtype: 'm.text',
        body: 'No double thread reply',
        'm.relates_to': { rel_type: 'm.thread', event_id: '$thread-root', is_falling_back: true, 'm.in_reply_to': { event_id: '$thread-first' } }
      },
      unsigned: { transaction_id: txnId }
    })
    await thread.addEvent(remoteEcho, false, true)
    room.emit(RoomEvent.Timeline, remoteEcho, room, false, false, { liveEvent: true, timeline: thread.timelineSet.getLiveTimeline() })

    await vi.waitFor(() => {
      const replies = f.latest().threads?.find(thread => thread.root.id === '$thread-root')?.replies ?? []
      expect(replies.filter(reply => reply.body === 'No double thread reply')).toEqual([
        expect.objectContaining({ id: '$thread-delivered', transactionId: txnId })
      ])
    })

    resolvePut({ event_id: '$thread-delivered' })
    await expect(sending).resolves.toBe('$thread-delivered')
  })

  it('preserves body and transactionId when sending a plain text message starting with $', async () => {
    const roomId = '!txnid-dollar-body:test'
    const txnId = 'atum-m-11111111-2222-4333-8444-55555555aaaa'
    const f = await sdkFor(owner, undefined, undefined, true)
    const options = vi.mocked(f.client.startClient).mock.calls[0]?.[0]
    const room = holdRoom(f.client, roomId, {
      pendingEventOrdering: options?.pendingEventOrdering
    })
    f.client.reEmitter.reEmit(room, [RoomEvent.LocalEchoUpdated])
    await f.sdk.command({ kind: 'select', roomId })

    const writes: Array<{ path: string; body?: unknown }> = []
    vi.spyOn(f.client.http, 'authedRequest').mockImplementation(async (_method, path, _query, content) => {
      if (!path.includes('/send/')) {
        return {}
      }

      writes.push({ path, body: content })

      return { event_id: '$dollar-sent' }
    })

    await expect(
      f.sdk.command({ kind: 'send', roomId, body: '$100', transactionId: txnId })
    ).resolves.toBe('$dollar-sent')

    expect(writes).toHaveLength(1)
    expect(writes[0]!.path).toContain(`/send/m.room.message/${encodeURIComponent(txnId)}`)
    expect(writes[0]!.body).toMatchObject({ msgtype: 'm.text', body: '$100' })
    await vi.waitFor(() => {
      expect(f.latest().messages).toContainEqual(
        expect.objectContaining({ id: '$dollar-sent', body: '$100', transactionId: txnId })
      )
    })
  })
})

describe('joining', () => {
  it('accepts a person’s invitation to a plain chat, and still refuses an ignored inviter', async () => {
    const f = await sdkFor(owner, client => {
      holdRoom(client, '!people:test', { membership: 'invite', inviter: '@friend:test' })
      holdRoom(client, '!encrypted:test', { membership: 'invite', inviter: '@friend:test', encrypted: true })
      holdRoom(client, '!ignored:test', { membership: 'invite', inviter: '@pest:test' })
      vi.spyOn(client, 'isUserIgnored').mockImplementation(userId => userId === '@pest:test')
    })

    await expect(f.sdk.command({ kind: 'join', roomId: '!people:test' })).resolves.toBeNull()
    await expect(f.sdk.command({ kind: 'join', roomId: '!encrypted:test' })).resolves.toBeNull()
    await expect(f.sdk.command({ kind: 'join', roomId: '!ignored:test' })).rejects.toThrow(
      'matrix_encrypted_invite_required'
    )
    expect(f.join.mock.calls.map(([roomId]) => roomId)).toEqual(['!people:test', '!encrypted:test'])
  })

  it('lets an agent join its plain chat, a plain group or app group, never a plain room of another kind', async () => {
    const agent = '@agent:test'
    const appGroup = { 'io.atum.app_group': { app: agent } }

    const f = await sdkFor(agent, client => {
      holdRoom(client, '!assistant:test', { membership: 'invite', inviter: owner, type: 'io.atum.assistant' })
      holdRoom(client, '!group:test', { membership: 'invite', inviter: owner })
      holdRoom(client, '!app-group:test', {
        membership: 'invite',
        inviter: owner,
        type: 'io.atum.app_group.v1',
        create: appGroup
      })
      holdRoom(client, '!other:test', { membership: 'invite', inviter: owner, type: 'io.atum.company.project' })
      holdRoom(client, '!old:test', {
        membership: 'invite',
        inviter: owner,
        encrypted: true,
        type: 'io.atum.assistant'
      })
    })

    const join = (roomId: string, scope: 'assistant' | 'group' | 'app') =>
      f.sdk.command({ kind: 'joinAgentRoom', roomId, ownerId: owner, scope })

    await expect(join('!assistant:test', 'assistant')).resolves.toBeNull()
    await expect(join('!group:test', 'group')).resolves.toBeNull()
    await expect(join('!old:test', 'assistant')).resolves.toBeNull()
    await expect(join('!app-group:test', 'app')).resolves.toBeNull()
    await expect(join('!other:test', 'app')).rejects.toThrow('matrix_encrypted_invite_required')
    expect(f.join.mock.calls.map(([roomId]) => roomId)).toEqual([
      '!assistant:test',
      '!group:test',
      '!old:test',
      '!app-group:test'
    ])
  })

  it('takes a plain invitation only as what it was admitted as, and only from the owner', async () => {
    const agent = '@agent:test'

    const f = await sdkFor(agent, client => {
      // A plain untyped room: never the agent's own chat.
      holdRoom(client, '!untyped:test', { membership: 'invite', inviter: owner })
      // A plain group someone else invited the agent to.
      holdRoom(client, '!stranger-group:test', { membership: 'invite', inviter: '@friend:test' })
      // A direct chat of two, made as one: never a group.
      holdRoom(client, '!direct:test', { membership: 'invite', inviter: owner, direct: true })
      // An app group bound to another app, and one without the owner's binding.
      holdRoom(client, '!foreign-app-group:test', {
        membership: 'invite',
        inviter: owner,
        type: 'io.atum.app_group.v1',
        create: { 'io.atum.app_group': { app: '@other-app:test' } }
      })
      holdRoom(client, '!unbound-app-group:test', { membership: 'invite', inviter: owner, type: 'io.atum.app_group.v1' })
      // An assistant room offered as a group or an app room.
      holdRoom(client, '!assistant:test', { membership: 'invite', inviter: owner, type: 'io.atum.assistant' })
      // An app's plain pair invited by someone other than the owner.
      holdRoom(client, '!stranger-pair:test', { membership: 'invite', inviter: '@friend:test' })
    })

    const refused = (roomId: string, scope: 'assistant' | 'group' | 'app') =>
      expect(f.sdk.command({ kind: 'joinAgentRoom', roomId, ownerId: owner, scope })).rejects.toThrow(
        'matrix_encrypted_invite_required'
      )

    await refused('!untyped:test', 'assistant')
    await refused('!stranger-group:test', 'group')
    await refused('!direct:test', 'group')
    await refused('!foreign-app-group:test', 'app')
    await refused('!unbound-app-group:test', 'app')
    await refused('!unbound-app-group:test', 'group')
    await refused('!assistant:test', 'group')
    await refused('!assistant:test', 'app')
    await refused('!stranger-pair:test', 'app')
    expect(f.join).not.toHaveBeenCalled()

    // The same untyped room is the app's pair, from the owner.
    await expect(
      f.sdk.command({ kind: 'joinAgentRoom', roomId: '!untyped:test', ownerId: owner, scope: 'app' })
    ).resolves.toBeNull()
  })
})

describe('saving a file', () => {
  const file = (type: string, content: Record<string, unknown>) => ({
    type,
    room_id: '!room:test',
    event_id: '$file',
    sender: '@friend:test',
    origin_server_ts: 1,
    content
  })

  it('downloads a plain file from a plain chat as sent', async () => {
    const f = await sdkFor(owner, client => holdRoom(client, '!room:test'))
    vi.spyOn(f.client, 'fetchRoomEvent').mockResolvedValue(
      file(EventType.RoomMessage, { msgtype: 'm.file', body: 'notes.txt', url: 'mxc://test/notes' }) as never
    )

    const download = vi
      .spyOn(f.client.http, 'authedRequest')
      .mockResolvedValue(new Blob([new Uint8Array([1, 2, 3])]) as never)

    await expect(f.sdk.command({ kind: 'download', roomId: '!room:test', eventId: '$file' })).resolves.toEqual({
      name: 'notes.txt',
      bytes: new Uint8Array([1, 2, 3])
    })
    expect(download.mock.calls[0]![1]).toBe('/media/download/test/notes')
  })

  it('never downloads a plain file from an encrypted chat (no downgrade)', async () => {
    const f = await sdkFor(owner, client => holdRoom(client, '!room:test', { encrypted: true }))
    vi.spyOn(f.client, 'fetchRoomEvent').mockResolvedValue(
      file(EventType.RoomMessage, { msgtype: 'm.file', body: 'notes.txt', url: 'mxc://test/notes' }) as never
    )
    const download = vi.spyOn(f.client.http, 'authedRequest')

    await expect(f.sdk.command({ kind: 'download', roomId: '!room:test', eventId: '$file' })).rejects.toThrow(
      'matrix_file_unavailable'
    )
    expect(download).not.toHaveBeenCalled()
  })

  it('never downloads a plain file where the crypto store knows the room is encrypted, though its state has not synced', async () => {
    const f = await sdkFor(owner, client => {
      holdRoom(client, '!room:test')
      vi.mocked(client.getCrypto).mockReturnValue({
        globalBlacklistUnverifiedDevices: false,
        isEncryptionEnabledInRoom: async () => true
      } as unknown as ReturnType<MatrixClient['getCrypto']>)
    })

    vi.spyOn(f.client, 'fetchRoomEvent').mockResolvedValue(
      file(EventType.RoomMessage, { msgtype: 'm.file', body: 'notes.txt', url: 'mxc://test/notes' }) as never
    )
    const download = vi.spyOn(f.client.http, 'authedRequest')

    await expect(f.sdk.command({ kind: 'download', roomId: '!room:test', eventId: '$file' })).rejects.toThrow(
      'matrix_file_unavailable'
    )
    expect(download).not.toHaveBeenCalled()
  })
})

describe('showing a plain file', () => {
  it('shows it once the crypto store answers, and asks again after an answer that did not come', async () => {
    const answers = [
      Promise.reject(new Error('store busy')),
      Promise.reject(new Error('store busy')),
      Promise.resolve(false)
    ]
    answers[0]!.catch(() => {})
    answers[1]!.catch(() => {})
    const asked = vi.fn((_roomId: string) => answers.shift() ?? Promise.resolve(false))

    const f = await sdkFor(owner, client => {
      holdRoom(client, '!room:test')
      vi.mocked(client.getCrypto).mockReturnValue({
        globalBlacklistUnverifiedDevices: false,
        isEncryptionEnabledInRoom: asked
      } as unknown as ReturnType<MatrixClient['getCrypto']>)
    })

    // SyncState.Prepared already projected the room fail-closed as encrypted and failed its first lookup.
    await vi.waitFor(() => expect(asked).toHaveBeenCalledTimes(1))
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(f.latest().rooms.find(room => room.id === '!room:test')?.encrypted).toBe(true)

    await f.client.getRoom('!room:test')!.addLiveEvents(
      [
        new MatrixEvent({
          type: EventType.RoomMessage,
          room_id: '!room:test',
          event_id: '$file',
          sender: '@friend:test',
          origin_server_ts: 1,
          content: { msgtype: 'm.file', body: 'notes.txt', url: 'mxc://test/notes' }
        })
      ],
      { addToState: false }
    )

    const shown = () => f.latest().messages.find(message => message.id === '$file')?.attachment

    // Counted as encrypted while the store has not answered, and after it failed to.
    await f.sdk.command({ kind: 'select', roomId: '!room:test' })
    expect(shown()).toBe(false)
    await vi.waitFor(() => expect(asked).toHaveBeenCalledTimes(2))
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(shown()).toBe(false)

    // The next projection asks again; the store's answer shows the file.
    await f.sdk.command({ kind: 'select', roomId: '!room:test' })
    await vi.waitFor(() => expect(shown()).toBe(true))
    expect(f.latest().rooms.find(room => room.id === '!room:test')?.encrypted).toBe(false)
    expect(asked).toHaveBeenCalledTimes(3)
  })

  it('never shows it where the crypto store has the room as encrypted, and does not ask again', async () => {
    const asked = vi.fn(async (_roomId: string) => true)

    const f = await sdkFor(owner, client => {
      holdRoom(client, '!room:test')
      vi.mocked(client.getCrypto).mockReturnValue({
        globalBlacklistUnverifiedDevices: false,
        isEncryptionEnabledInRoom: asked
      } as unknown as ReturnType<MatrixClient['getCrypto']>)
    })

    await f.client.getRoom('!room:test')!.addLiveEvents(
      [
        new MatrixEvent({
          type: EventType.RoomMessage,
          room_id: '!room:test',
          event_id: '$file',
          sender: '@friend:test',
          origin_server_ts: 1,
          content: { msgtype: 'm.file', body: 'notes.txt', url: 'mxc://test/notes' }
        })
      ],
      { addToState: false }
    )

    await f.sdk.command({ kind: 'select', roomId: '!room:test' })
    await vi.waitFor(() => expect(asked).toHaveBeenCalledTimes(1))
    await new Promise(resolve => setTimeout(resolve, 60))
    await f.sdk.command({ kind: 'select', roomId: '!room:test' })
    expect(f.latest().messages.find(message => message.id === '$file')?.attachment).toBe(false)
    expect(asked).toHaveBeenCalledTimes(1)
  })
})

describe('sending a file', () => {
  const bytes = new Uint8Array([7, 8, 9, 10])

  /** The homeserver: uploads keep their bytes, sends keep their content, and both read back. */
  function homeserver(client: MatrixClient) {
    const media = new Map<string, Uint8Array>()
    const events = new Map<string, Record<string, unknown>>()

    const upload = vi.spyOn(client, 'uploadContent').mockImplementation((async (blob: Blob) => {
      const uri = `mxc://test/media${media.size + 1}`
      media.set(uri, new Uint8Array(await blob.arrayBuffer()))

      return { content_uri: uri }
    }) as never)

    const send = vi.spyOn(client, 'sendEvent').mockImplementation((async (
      roomId: string,
      type: string,
      content: Record<string, unknown>
    ) => {
      const eventId = `$sent${events.size + 1}`
      events.set(eventId, {
        type,
        room_id: roomId,
        event_id: eventId,
        sender: client.getSafeUserId(),
        origin_server_ts: 1,
        content
      })

      return { event_id: eventId }
    }) as never)

    vi.spyOn(client, 'fetchRoomEvent').mockImplementation((async (_roomId: string, eventId: string) =>
      events.get(eventId)) as never)
    vi.spyOn(client.http, 'authedRequest').mockImplementation((async (_method: string, path: string) => {
      const [, server, id] = /^\/media\/download\/([^/]+)\/(.+)$/.exec(path)!

      return new Blob([new Uint8Array(media.get(`mxc://${server}/${id}`)!)])
    }) as never)

    return { upload, send, media }
  }

  it('uploads the bytes as they are into a plain chat, with a plain URL and its info, and reads it back', async () => {
    const f = await sdkFor(owner, client => holdRoom(client, '!room:test'))
    const server = homeserver(f.client)

    const eventId = await f.sdk.command({ kind: 'attach', roomId: '!room:test', name: 'notes.txt', bytes })

    expect(server.send.mock.calls[0]![2]).toEqual({
      msgtype: 'm.file',
      body: 'notes.txt',
      filename: 'notes.txt',
      url: 'mxc://test/media1',
      info: { mimetype: 'application/octet-stream', size: 4 }
    })
    expect(server.media.get('mxc://test/media1')).toEqual(bytes)
    await expect(f.sdk.command({ kind: 'download', roomId: '!room:test', eventId: eventId as string })).resolves.toEqual({
      name: 'notes.txt',
      bytes
    })
  })

  it.each([false, true])('sends native voice metadata and protects media in an encrypted room (%s)', async encrypted => {
    const f = await sdkFor(owner, client => holdRoom(client, '!room:test', { encrypted }))
    const server = homeserver(f.client)
    const encoder = await opus({ sampleRate: 48_000 })
    const pcm = Float32Array.from({ length: 24_000 }, (_, i) => Math.sin(i / 10) / 4)
    const pages = [encoder.encode([pcm]), encoder.flush()]
    encoder.free()
    const voiceBytes = new Uint8Array(pages[0]!.length + pages[1]!.length)
    voiceBytes.set(pages[0]!)
    voiceBytes.set(pages[1]!, pages[0]!.length)
    const voiceNote = { duration: 500, waveform: [20, 240, 35] }

    const eventId = await f.sdk.command({
      kind: 'attach', roomId: '!room:test', voiceNote, name: 'Voice note.ogg', bytes: voiceBytes
    }) as string
    const content = server.send.mock.calls[0]![2]
    expect(content).toMatchObject({
      msgtype: 'm.audio',
      body: 'Voice note.ogg',
      info: { mimetype: 'audio/ogg', duration: 500, size: voiceBytes.length },
      'org.matrix.msc3245.voice': {},
      'org.matrix.msc1767.audio': voiceNote
    })
    const uploaded = server.media.get('mxc://test/media1')!
    if (!encrypted) {
      expect(uploaded).toEqual(voiceBytes)
      await expect(f.sdk.command({ kind: 'download', roomId: '!room:test', eventId, inline: true })).resolves.toEqual({
        name: 'Voice note.ogg', bytes: voiceBytes
      })
      return
    }

    expect(content).not.toHaveProperty('url')
    expect(uploaded).not.toEqual(voiceBytes)
    const file = new EncryptedAttachment(uploaded, JSON.stringify((content as unknown as { file: unknown }).file))
    try {
      expect(Attachment.decrypt(file)).toEqual(voiceBytes)
    } finally {
      file.free()
    }
  })

  it('rejects WebM bytes pretending to be an Ogg voice note before upload', async () => {
    const f = await sdkFor(owner, client => holdRoom(client, '!room:test'))
    const server = homeserver(f.client)
    await expect(f.sdk.command({
      kind: 'attach', roomId: '!room:test', name: 'Voice note.ogg', voiceNote: { duration: 800, waveform: [] },
      bytes: new Uint8Array([26, 69, 223, 163])
    })).rejects.toThrow('matrix_file_invalid')
    expect(server.upload).not.toHaveBeenCalled()
  })

  it('uploads plain m.image and m.video with thumbnails and info in a plain chat and downloads them inline', async () => {
    const f = await sdkFor(owner, client => holdRoom(client, '!room:test'))
    const server = homeserver(f.client)
    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x01, 0x02])
    const thumbBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x03, 0x04])
    const videoBytes = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70])

    const imageEventId = (await f.sdk.command({
      kind: 'attach',
      roomId: '!room:test',
      name: 'sunset.jpg',
      contentType: 'image/jpeg',
      bytes: jpegBytes,
      media: {
        kind: 'image',
        mimeType: 'image/jpeg',
        width: 2560,
        height: 1440,
        thumbnail: { bytes: thumbBytes, mimeType: 'image/jpeg', width: 800, height: 450 }
      }
    })) as string

    expect(server.send.mock.calls[0]![2]).toEqual({
      msgtype: 'm.image',
      body: 'sunset.jpg',
      filename: 'sunset.jpg',
      url: 'mxc://test/media1',
      info: {
        mimetype: 'image/jpeg',
        size: jpegBytes.byteLength,
        w: 2560,
        h: 1440,
        thumbnail_url: 'mxc://test/media2',
        thumbnail_info: { mimetype: 'image/jpeg', size: thumbBytes.byteLength, w: 800, h: 450 }
      }
    })
    expect(server.media.get('mxc://test/media1')).toEqual(jpegBytes)
    expect(server.media.get('mxc://test/media2')).toEqual(thumbBytes)
    await expect(
      f.sdk.command({ kind: 'download', roomId: '!room:test', eventId: imageEventId, inline: true })
    ).resolves.toEqual({ name: 'sunset.jpg', bytes: jpegBytes })

    const videoEventId = (await f.sdk.command({
      kind: 'attach',
      roomId: '!room:test',
      name: 'clip.mp4',
      contentType: 'video/mp4',
      bytes: videoBytes,
      media: {
        kind: 'video',
        mimeType: 'video/mp4',
        width: 1920,
        height: 1080,
        duration: 8500,
        thumbnail: { bytes: thumbBytes, mimeType: 'image/jpeg', width: 800, height: 450 }
      }
    })) as string

    expect(server.send.mock.calls[1]![2]).toEqual({
      msgtype: 'm.video',
      body: 'clip.mp4',
      filename: 'clip.mp4',
      url: 'mxc://test/media3',
      info: {
        mimetype: 'video/mp4',
        size: videoBytes.byteLength,
        w: 1920,
        h: 1080,
        duration: 8500,
        thumbnail_url: 'mxc://test/media4',
        thumbnail_info: { mimetype: 'image/jpeg', size: thumbBytes.byteLength, w: 800, h: 450 }
      }
    })
    await expect(
      f.sdk.command({ kind: 'download', roomId: '!room:test', eventId: videoEventId, inline: true })
    ).resolves.toEqual({ name: 'clip.mp4', bytes: videoBytes })
  })

  it.each([
    {
      label: 'image',
      name: 'secret.jpg',
      payload: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x11, 0x22, 0x33]),
      media: {
        kind: 'image' as const,
        mimeType: 'image/jpeg',
        width: 1600,
        height: 900
      },
      expectedMsgtype: 'm.image'
    },
    {
      label: 'video',
      name: 'secret.mp4',
      payload: new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]),
      media: {
        kind: 'video' as const,
        mimeType: 'video/mp4',
        width: 1280,
        height: 720,
        duration: 3200
      },
      expectedMsgtype: 'm.video'
    }
  ])(
    'encrypts both payload and thumbnail for $label in an encrypted room and round-trips inline download + roomSharedThumbnail',
    async ({ name, payload, media, expectedMsgtype }) => {
      const f = await sdkFor(owner, client => holdRoom(client, '!enc:test', { encrypted: true }))
      const server = homeserver(f.client)
      const thumbBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0xaa, 0xbb, 0xcc, 0xdd])

      const sentClearContent = new Map<string, Record<string, unknown>>()
      server.send.mockImplementation((async (roomId: string, _type: string, content: Record<string, unknown>) => {
        const eventId = `$enc${sentClearContent.size + 1}`
        sentClearContent.set(eventId, content)

        return { event_id: eventId }
      }) as never)

      vi.spyOn(f.client, 'fetchRoomEvent').mockImplementation((async (roomId: string, eventId: string) => ({
        type: EventType.RoomMessageEncrypted,
        room_id: roomId,
        event_id: eventId,
        sender: owner,
        origin_server_ts: 1,
        content: { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'cipher' }
      })) as never)
      vi.spyOn(f.client, 'decryptEventIfNeeded').mockImplementation((async (ev: MatrixEvent) => {
        const clear = sentClearContent.get(ev.getId()!)
        if (clear) {
          ;(ev as unknown as { clearEvent: unknown }).clearEvent = {
            type: EventType.RoomMessage,
            content: clear
          }
        }
      }) as never)

      const eventId = (await f.sdk.command({
        kind: 'attach',
        roomId: '!enc:test',
        name,
        contentType: media.mimeType,
        bytes: payload,
        media: {
          ...media,
          thumbnail: { bytes: thumbBytes, mimeType: 'image/jpeg', width: 640, height: 360 }
        }
      })) as string

      const content = sentClearContent.get(eventId)!
      const info = content.info as Record<string, unknown>
      expect(content.msgtype).toBe(expectedMsgtype)
      expect(content).not.toHaveProperty('url')
      expect(info).not.toHaveProperty('thumbnail_url')
      expect(content.file).toMatchObject({ url: 'mxc://test/media1' })
      expect(info.thumbnail_file).toMatchObject({ url: 'mxc://test/media2' })
      expect(info.thumbnail_info).toEqual({
        mimetype: 'image/jpeg',
        size: thumbBytes.byteLength,
        w: 640,
        h: 360
      })

      // Ciphertext uploaded to homeserver must not equal plaintext bytes.
      expect(server.media.get('mxc://test/media1')).not.toEqual(payload)
      expect(server.media.get('mxc://test/media2')).not.toEqual(thumbBytes)

      // Inline download decrypts the main payload.
      await expect(
        f.sdk.command({ kind: 'download', roomId: '!enc:test', eventId, inline: true })
      ).resolves.toEqual({ name, bytes: payload })

      // roomSharedThumbnail decrypts info.thumbnail_file and returns a CSP-safe JPEG data: URL.
      const thumbDataUrl = (await f.sdk.command({
        kind: 'roomSharedThumbnail',
        roomId: '!enc:test',
        eventId
      })) as string | null
      expect(thumbDataUrl).toBe(`data:image/jpeg;base64,${Buffer.from(thumbBytes).toString('base64')}`)
    }
  )

  it('keeps inline download blocked for company-file events and generic m.file events', async () => {
    const f = await sdkFor(owner, client => holdRoom(client, '!room:test'))
    vi.spyOn(f.client, 'fetchRoomEvent').mockResolvedValueOnce({
      type: EventType.RoomMessage,
      room_id: '!room:test',
      event_id: '$company-img',
      sender: owner,
      origin_server_ts: 1,
      content: {
        msgtype: 'm.image',
        body: 'deck.png',
        url: 'mxc://test/company',
        'io.atum.company_file': { v: 2, file_id: 'f1' }
      }
    } as never)

    await expect(
      f.sdk.command({ kind: 'download', roomId: '!room:test', eventId: '$company-img', inline: true })
    ).rejects.toThrow('matrix_file_unavailable')

    vi.spyOn(f.client, 'fetchRoomEvent').mockResolvedValueOnce({
      type: EventType.RoomMessage,
      room_id: '!room:test',
      event_id: '$generic-file',
      sender: owner,
      origin_server_ts: 1,
      content: { msgtype: 'm.file', body: 'notes.txt', url: 'mxc://test/notes' }
    } as never)

    await expect(
      f.sdk.command({ kind: 'download', roomId: '!room:test', eventId: '$generic-file', inline: true })
    ).rejects.toThrow('matrix_file_unavailable')
  })

  it.each(['before_thumbnail', 'before_send'] as const)(
    'aborts plaintext media send and restarts encrypted when m.room.encryption arrives %s',
    async racePoint => {
      const f = await sdkFor(owner, client => holdRoom(client, '!race:test', { encrypted: false }))
      const server = homeserver(f.client)
      const room = f.client.getRoom('!race:test')!
      const payload = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x12, 0x34, 0x56])
      const thumbBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x78, 0x9a, 0xbc])
      const activateAtUpload = racePoint === 'before_thumbnail' ? 1 : 2
      let uploadCalls = 0
      const uploadedTypes: string[] = []

      const activateEncryption = () => {
        room.currentState.setStateEvents([
          new MatrixEvent({
            type: EventType.RoomEncryption,
            room_id: '!race:test',
            state_key: '',
            sender: owner,
            content: { algorithm: 'm.megolm.v1.aes-sha2' }
          })
        ])
      }

      server.upload.mockImplementation((async (blob: Blob, options?: { type?: string }) => {
        uploadCalls += 1
        uploadedTypes.push(options?.type ?? blob.type)
        const uri = `mxc://test/media${uploadCalls}`
        server.media.set(uri, new Uint8Array(await blob.arrayBuffer()))

        if (uploadCalls === activateAtUpload) {
          activateEncryption()
        }

        return { content_uri: uri }
      }) as never)

      await f.sdk.command({
        kind: 'attach',
        roomId: '!race:test',
        name: 'race.jpg',
        contentType: 'image/jpeg',
        bytes: payload,
        media: {
          kind: 'image',
          mimeType: 'image/jpeg',
          width: 1200,
          height: 800,
          thumbnail: { bytes: thumbBytes, mimeType: 'image/jpeg', width: 600, height: 400 }
        }
      })

      // Plaintext sendEvent must never run; only one encrypted sendEvent may be emitted.
      expect(server.send).toHaveBeenCalledTimes(1)
      const sentContent = server.send.mock.calls[0]![2] as unknown as Record<string, unknown>
      const sentInfo = sentContent.info as Record<string, unknown>
      expect(sentContent.msgtype).toBe('m.image')
      expect(sentContent).not.toHaveProperty('url')
      expect(sentInfo).not.toHaveProperty('thumbnail_url')

      const fileDesc = sentContent.file as { url: string }
      const thumbDesc = sentInfo.thumbnail_file as { url: string }
      expect(fileDesc?.url).toMatch(/^mxc:\/\/test\/media\d+$/)
      expect(thumbDesc?.url).toMatch(/^mxc:\/\/test\/media\d+$/)

      if (racePoint === 'before_thumbnail') {
        // 1 initial plain main upload + 2 restarted encrypted uploads (never a plain thumbnail upload!).
        expect(uploadCalls).toBe(3)
        expect(uploadedTypes).toEqual(['image/jpeg', 'application/octet-stream', 'application/octet-stream'])
      } else {
        // 2 initial plain uploads (main + thumb) + 2 restarted encrypted uploads (never a plain sendEvent!).
        expect(uploadCalls).toBe(4)
        expect(uploadedTypes).toEqual([
          'image/jpeg',
          'image/jpeg',
          'application/octet-stream',
          'application/octet-stream'
        ])
      }

      // Uploaded ciphertext at the sent descriptors decrypts back to the exact original and thumbnail bytes.
      const encMain = new EncryptedAttachment(server.media.get(fileDesc.url)!, JSON.stringify(fileDesc))
      const encThumb = new EncryptedAttachment(server.media.get(thumbDesc.url)!, JSON.stringify(thumbDesc))

      try {
        expect(Attachment.decrypt(encMain)).toEqual(payload)
        expect(Attachment.decrypt(encThumb)).toEqual(thumbBytes)
      } finally {
        encThumb.free()
        encMain.free()
      }
    }
  )

  it('never uploads plaintext media when m.room.encryption arrives during the pending crypto-store check', async () => {
    const f = await sdkFor(owner, client => holdRoom(client, '!store-race:test', { encrypted: false }))
    const server = homeserver(f.client)
    const room = f.client.getRoom('!store-race:test')!
    const payload = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0xaa, 0xbb])
    const thumbBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0xcc, 0xdd])
    const uploadedTypes: string[] = []
    let resolveStore!: (encrypted: boolean) => void

    const crypto = f.client.getCrypto()!
    vi.spyOn(crypto, 'isEncryptionEnabledInRoom').mockImplementationOnce(
      () =>
        new Promise<boolean>(resolve => {
          resolveStore = resolve
        })
    )

    server.upload.mockImplementation((async (blob: Blob, options?: { type?: string }) => {
      uploadedTypes.push(options?.type ?? blob.type)
      const uri = `mxc://test/media${uploadedTypes.length}`
      server.media.set(uri, new Uint8Array(await blob.arrayBuffer()))

      return { content_uri: uri }
    }) as never)

    const pending = f.sdk.command({
      kind: 'attach',
      roomId: '!store-race:test',
      name: 'photo.jpg',
      contentType: 'image/jpeg',
      bytes: payload,
      media: {
        kind: 'image',
        mimeType: 'image/jpeg',
        width: 800,
        height: 600,
        thumbnail: { bytes: thumbBytes, mimeType: 'image/jpeg', width: 400, height: 300 }
      }
    })

    // Wait until isEncryptionEnabledInRoom has been called, then flip room encryption mid-await.
    await vi.waitFor(() => expect(resolveStore).toBeTypeOf('function'))
    room.currentState.setStateEvents([
      new MatrixEvent({
        type: EventType.RoomEncryption,
        room_id: '!store-race:test',
        state_key: '',
        sender: owner,
        content: { algorithm: 'm.megolm.v1.aes-sha2' }
      })
    ])
    resolveStore(false)

    await pending

    // Zero plaintext uploads: both main and thumbnail went straight through encrypted upload.
    expect(uploadedTypes).toEqual(['application/octet-stream', 'application/octet-stream'])
    expect(server.send).toHaveBeenCalledTimes(1)
    const sentContent = server.send.mock.calls[0]![2] as unknown as Record<string, unknown>
    expect(sentContent).not.toHaveProperty('url')
    expect((sentContent.info as Record<string, unknown>)).not.toHaveProperty('thumbnail_url')
    expect(sentContent.file).toMatchObject({ url: 'mxc://test/media1' })
    expect((sentContent.info as Record<string, unknown>).thumbnail_file).toMatchObject({ url: 'mxc://test/media2' })
  })

  it.each(['before_thumbnail_upload', 'before_send_event'] as const)(
    'closes the post-await microtask gap with a synchronous guard right %s',
    async stage => {
      const f = await sdkFor(owner, client => holdRoom(client, '!sync-guard:test', { encrypted: false }))
      const server = homeserver(f.client)
      const room = f.client.getRoom('!sync-guard:test')!
      const payload = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x21, 0x22])
      const thumbBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x31, 0x32])
      const uploadedTypes: string[] = []
      const armAfterUpload = stage === 'before_thumbnail_upload' ? 1 : 2
      let armed = false
      let checksAfterArmed = 0

      const realHasEncryption = room.hasEncryptionStateEvent.bind(room)
      vi.spyOn(room, 'hasEncryptionStateEvent').mockImplementation(() => {
        if (armed) {
          checksAfterArmed += 1

          // Let the 3 checks inside `isStillPlainRoom()` pass (pre-store, post-store, helper return),
          // then flip room encryption right before the synchronous call-site guard executes.
          if (checksAfterArmed === 4) {
            armed = false
            room.currentState.setStateEvents([
              new MatrixEvent({
                type: EventType.RoomEncryption,
                room_id: '!sync-guard:test',
                state_key: '',
                sender: owner,
                content: { algorithm: 'm.megolm.v1.aes-sha2' }
              })
            ])
          }
        }

        return realHasEncryption()
      })

      server.upload.mockImplementation((async (blob: Blob, options?: { type?: string }) => {
        uploadedTypes.push(options?.type ?? blob.type)
        const uri = `mxc://test/media${uploadedTypes.length}`
        server.media.set(uri, new Uint8Array(await blob.arrayBuffer()))

        if (uploadedTypes.length === armAfterUpload) {
          armed = true
        }

        return { content_uri: uri }
      }) as never)

      await f.sdk.command({
        kind: 'attach',
        roomId: '!sync-guard:test',
        name: 'guard.jpg',
        contentType: 'image/jpeg',
        bytes: payload,
        media: {
          kind: 'image',
          mimeType: 'image/jpeg',
          width: 1000,
          height: 800,
          thumbnail: { bytes: thumbBytes, mimeType: 'image/jpeg', width: 500, height: 400 }
        }
      })

      expect(server.send).toHaveBeenCalledTimes(1)
      const sentContent = server.send.mock.calls[0]![2] as unknown as Record<string, unknown>
      const sentInfo = sentContent.info as Record<string, unknown>
      expect(sentContent).not.toHaveProperty('url')
      expect(sentInfo).not.toHaveProperty('thumbnail_url')

      if (stage === 'before_thumbnail_upload') {
        expect(uploadedTypes).toEqual(['image/jpeg', 'application/octet-stream', 'application/octet-stream'])
      } else {
        expect(uploadedTypes).toEqual([
          'image/jpeg',
          'image/jpeg',
          'application/octet-stream',
          'application/octet-stream'
        ])
      }

      const fileDesc = sentContent.file as { url: string }
      const thumbDesc = sentInfo.thumbnail_file as { url: string }
      const encMain = new EncryptedAttachment(server.media.get(fileDesc.url)!, JSON.stringify(fileDesc))
      const encThumb = new EncryptedAttachment(server.media.get(thumbDesc.url)!, JSON.stringify(thumbDesc))

      try {
        expect(Attachment.decrypt(encMain)).toEqual(payload)
        expect(Attachment.decrypt(encThumb)).toEqual(thumbBytes)
      } finally {
        encThumb.free()
        encMain.free()
      }
    }
  )

  it('gates assistant upload with synced, per-provider Matrix account data', async () => {
    const assistant = '@agent:test'
    const roomId = '!assistant:test'
    const type = 'io.atum.assistant'
    const f = await sdkFor(owner, client => holdRoom(client, roomId, { type, members: { [assistant]: 'join' } }))
    const server = homeserver(f.client)
    vi.spyOn(f.client, 'getJoinedRooms').mockResolvedValue({ joined_rooms: [roomId] })
    vi.spyOn(f.client, 'roomState').mockResolvedValue([
      { type: EventType.RoomCreate, state_key: '', sender: owner, content: { type } },
      { type: EventType.RoomHistoryVisibility, state_key: '', content: { history_visibility: 'joined' } },
      { type: EventType.RoomMember, state_key: owner, content: { membership: 'join' } },
      { type: EventType.RoomMember, state_key: assistant, content: { membership: 'join' } }
    ] as never)
    vi.spyOn(f.client, 'isVersionSupported').mockResolvedValue(true)
    let provider = 'groq'
    const grants = new Map<string, unknown>()
    const requests = vi.mocked(f.client.http.authedRequest).mockImplementation(async (method, path, _, body) => {
      if (path === '/profile/%40agent%3Atest') {
        return { [MATRIX_VOICE_TRANSCRIPTION_PROFILE]: provider }
      }
      expect(path).toMatch(/^\/user\/%40owner%3Atest\/account_data\/io\.atum\.voice_transcription_consent\.[a-f0-9]{64}$/)
      if (method === 'PUT') {
        grants.set(path, body)
        return {}
      }
      if (!grants.has(path)) {
        throw new MatrixError({ errcode: 'M_NOT_FOUND' })
      }
      return grants.get(path)
    })

    const bytes = new Uint8Array(48)
    const encoder = new TextEncoder()
    bytes.set(encoder.encode('OggS'))
    bytes[26] = 1
    bytes.set(encoder.encode('OpusHead'), 28)
    const send = (transcriptionProvider?: 'groq') => f.sdk.command({
      kind: 'attach', roomId, name: 'Voice note.ogg', bytes,
      voiceNote: { duration: 500, waveform: [] }, voiceNoteAssistant: assistant,
      ...(transcriptionProvider ? { transcriptionProvider } : {})
    })

    await expect(send()).resolves.toEqual({ kind: 'transcriptionRequired', provider: 'groq' })
    expect(server.upload).not.toHaveBeenCalled()
    expect(grants.size).toBe(0)
    await expect(send('groq')).resolves.toBe('$sent1')
    expect([...grants.values()]).toEqual([{ allowed: true }])
    expect(server.send.mock.calls[0]?.[2]).toHaveProperty(MATRIX_VOICE_TRANSCRIPTION_PROFILE, 'groq')
    await expect(send()).resolves.toBe('$sent2')

    provider = 'openai'
    await expect(send('groq')).resolves.toEqual({ kind: 'transcriptionRequired', provider: 'openai' })
    await expect(send()).resolves.toEqual({ kind: 'transcriptionRequired', provider: 'openai' })
    expect(server.upload).toHaveBeenCalledTimes(2)
    expect(requests.mock.calls.filter(([method]) => method === 'PUT')).toHaveLength(1)

    provider = ''
    await expect(send()).resolves.toEqual({ kind: 'transcriptionUnavailable' })
    expect(server.upload).toHaveBeenCalledTimes(2)
  })

  it('gates an OpenRouter assistant on its own grant, never on another provider’s', async () => {
    const assistant = '@agent:test'
    const roomId = '!assistant:test'
    const type = 'io.atum.assistant'
    const f = await sdkFor(owner, client => holdRoom(client, roomId, { type, members: { [assistant]: 'join' } }))
    const server = homeserver(f.client)
    vi.spyOn(f.client, 'getJoinedRooms').mockResolvedValue({ joined_rooms: [roomId] })
    vi.spyOn(f.client, 'roomState').mockResolvedValue([
      { type: EventType.RoomCreate, state_key: '', sender: owner, content: { type } },
      { type: EventType.RoomHistoryVisibility, state_key: '', content: { history_visibility: 'joined' } },
      { type: EventType.RoomMember, state_key: owner, content: { membership: 'join' } },
      { type: EventType.RoomMember, state_key: assistant, content: { membership: 'join' } }
    ] as never)
    vi.spyOn(f.client, 'isVersionSupported').mockResolvedValue(true)
    const grantPath = async (provider: string) => {
      const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([assistant, provider])))
      const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')

      return `/user/%40owner%3Atest/account_data/io.atum.voice_transcription_consent.${hex}`
    }
    let provider = 'openrouter'
    // This assistant already has OpenAI, local and Groq allowed. None of them may stand in for OpenRouter.
    const grants = new Map<string, unknown>(await Promise.all(
      ['openai', 'local', 'groq'].map(async other => [await grantPath(other), { allowed: true }] as const)
    ))
    const requests = vi.mocked(f.client.http.authedRequest).mockImplementation(async (method, path, _, body) => {
      if (path === '/profile/%40agent%3Atest') {
        return { [MATRIX_VOICE_TRANSCRIPTION_PROFILE]: provider }
      }
      expect(path).toMatch(/^\/user\/%40owner%3Atest\/account_data\/io\.atum\.voice_transcription_consent\.[a-f0-9]{64}$/)
      if (method === 'PUT') {
        grants.set(path, body)
        return {}
      }
      if (!grants.has(path)) {
        throw new MatrixError({ errcode: 'M_NOT_FOUND' })
      }
      return grants.get(path)
    })
    const puts = () => requests.mock.calls.filter(([method]) => method === 'PUT').map(([, path]) => path)

    const bytes = new Uint8Array(48)
    const encoder = new TextEncoder()
    bytes.set(encoder.encode('OggS'))
    bytes[26] = 1
    bytes.set(encoder.encode('OpusHead'), 28)
    const send = (transcriptionProvider?: 'openai' | 'openrouter') => f.sdk.command({
      kind: 'attach', roomId, name: 'Voice note.ogg', bytes,
      voiceNote: { duration: 500, waveform: [] }, voiceNoteAssistant: assistant,
      ...(transcriptionProvider ? { transcriptionProvider } : {})
    })

    await expect(send()).resolves.toEqual({ kind: 'transcriptionRequired', provider: 'openrouter' })
    await expect(send('openai')).resolves.toEqual({ kind: 'transcriptionRequired', provider: 'openrouter' })
    expect(server.upload).not.toHaveBeenCalled()
    expect(puts()).toEqual([])

    await expect(send('openrouter')).resolves.toBe('$sent1')
    expect(puts()).toEqual([await grantPath('openrouter')])
    expect(grants.get(await grantPath('openrouter'))).toEqual({ allowed: true })
    expect(server.send.mock.calls[0]?.[2]).toHaveProperty(MATRIX_VOICE_TRANSCRIPTION_PROFILE, 'openrouter')
    await expect(send()).resolves.toBe('$sent2')
    expect(puts()).toHaveLength(1)

    provider = 'future_unknown'
    const before = requests.mock.calls.length
    await expect(send('openrouter')).resolves.toEqual({ kind: 'transcriptionUnavailable' })
    expect(requests.mock.calls.slice(before).filter(([, path]) => String(path).includes('/account_data/'))).toEqual([])
    expect(server.upload).toHaveBeenCalledTimes(2)
  })

  it('sends a static Matrix location with a readable fallback and pinned asset type', async () => {
    const f = await sdkFor(owner, client => holdRoom(client, '!room:test'))
    const server = homeserver(f.client)
    await f.sdk.command({ kind: 'locationSend', roomId: '!room:test', geoUri: 'geo:10.5,106.4' })
    expect(server.send.mock.calls[0]![2]).toMatchObject({
      msgtype: 'm.location',
      body: 'Location: 10.5,106.4',
      geo_uri: 'geo:10.5,106.4',
      'org.matrix.msc3488.location': { uri: 'geo:10.5,106.4' },
      'org.matrix.msc3488.asset': { type: 'm.pin' }
    })
  })

  it('keeps the encrypted descriptor in an encrypted chat, never plain media there', async () => {
    const f = await sdkFor(owner, client => holdRoom(client, '!room:test', { encrypted: true }))
    const server = homeserver(f.client)

    await f.sdk.command({ kind: 'attach', roomId: '!room:test', name: 'notes.txt', bytes })

    const content = server.send.mock.calls[0]![2] as unknown as Record<string, unknown>
    expect(content).not.toHaveProperty('url')
    expect(content.file).toMatchObject({ url: 'mxc://test/media1', v: 'v2' })
    expect(server.media.get('mxc://test/media1')).not.toEqual(bytes)
  })
  it('keeps encrypted media in a room whose encryption state is missing here but the crypto store remembers', async () => {
    const f = await sdkFor(owner, client => holdRoom(client, '!room:test'))
    const server = homeserver(f.client)
    const remembered = vi.fn(async (roomId: string) => roomId === '!room:test')
    vi.mocked(f.client.getCrypto).mockReturnValue({
      globalBlacklistUnverifiedDevices: false,
      isEncryptionEnabledInRoom: remembered
    } as unknown as ReturnType<MatrixClient['getCrypto']>)

    await f.sdk.command({ kind: 'attach', roomId: '!room:test', name: 'notes.txt', bytes })

    const content = server.send.mock.calls[0]![2] as unknown as Record<string, unknown>
    expect(remembered).toHaveBeenCalledWith('!room:test')
    expect(content).not.toHaveProperty('url')
    expect(content.file).toMatchObject({ url: 'mxc://test/media1', v: 'v2' })
    expect(server.media.get('mxc://test/media1')).not.toEqual(bytes)
  })

  it('prepares a document over the host queue as the attachment’s own encrypted file, uploaded without its name and never sent', async () => {
    const f = await sdkFor(owner, client => holdRoom(client, '!room:test', { encrypted: true }))
    const server = homeserver(f.client)
    const sealed: Array<Record<string, unknown>> = []
    // The crypto backend's seam only: what it is asked to encrypt is the event, and its answer is the wire form.
    Reflect.set(f.client, 'cryptoBackend', {
      encryptEvent: async (event: MatrixEvent) => {
        sealed.push(event.getContent())
        event.makeEncrypted(EventType.RoomMessageEncrypted, { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'sealed' }, 'curve', 'ed')
      }
    })
    const { port, queue } = connectMatrixSdk({ configuration: vi.fn().mockResolvedValue({}), refresh: vi.fn(), snapshot: vi.fn() })
    await serveMatrixSdk(port, async () => f.sdk).started
    const command = { kind: 'prepareDocument', roomId: '!room:test', name: 'Quarterly plan.pdf', bytes }

    expect(matrixSdkCommandTimeout(command)).toBeGreaterThan(MATRIX_ATTACHMENT_UPLOAD_TIMEOUT_MS)
    await expect(queue.command(command, matrixSdkCommandTimeout(command))).resolves.toEqual({
      eventType: 'm.room.encrypted',
      content: { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'sealed' }
    })

    // One upload: ciphertext, typed as opaque bytes, with no name anywhere in the request. Nothing was sent.
    expect(server.send).not.toHaveBeenCalled()
    expect(server.upload).toHaveBeenCalledTimes(1)
    const [blob, options] = server.upload.mock.calls[0]! as unknown as [Blob, Record<string, unknown>]
    expect(blob.type).toBe('application/octet-stream')
    expect(options).toMatchObject({ type: 'application/octet-stream', includeFilename: false })
    expect(Object.keys(options).sort()).toEqual(['abortController', 'includeFilename', 'type'])
    const uploaded = server.media.get('mxc://test/media1')!
    const file = new EncryptedAttachment(uploaded, JSON.stringify(sealed[0]!.file))
    try {
      expect(Attachment.decrypt(file)).toEqual(bytes)
    } finally {
      file.free()
    }

    // The same event an ordinary attachment is in this room, which still goes out as before.
    await f.sdk.command({ kind: 'attach', roomId: '!room:test', name: 'Quarterly plan.pdf', bytes })
    const shape = ({ file: descriptor, ...rest }: Record<string, unknown>) => ({ ...rest, file: Object.keys(descriptor as object).sort() })
    expect(server.send).toHaveBeenCalledTimes(1)
    expect(shape(sealed[0]!)).toEqual(shape(server.send.mock.calls[0]![2] as unknown as Record<string, unknown>))
    expect(sealed).toHaveLength(1)
    queue.close()
  })

  it('refuses to prepare a document for a chat that is not encrypted before anything is uploaded, and is no renderer command', async () => {
    const f = await sdkFor(owner, client => holdRoom(client, '!room:test'))
    const server = homeserver(f.client)
    const command = { kind: 'prepareDocument' as const, roomId: '!room:test', name: 'Quarterly plan.pdf', bytes }

    await expect(f.sdk.command(command)).rejects.toThrow('matrix_encrypted_room_required')
    await expect(f.sdk.command({ ...command, roomId: '!elsewhere:test' })).rejects.toThrow('matrix_encrypted_room_required')
    expect(server.upload).not.toHaveBeenCalled()
    expect(server.send).not.toHaveBeenCalled()
    expect(() => parseMatrixCommand(command)).toThrow('matrix_command_invalid')
  })

  it('lets a progressing 5 MiB upload run past the old 30-second command deadline and posts it once', async () => {
    const f = await sdkFor(owner, client => holdRoom(client, '!room:test'))
    const payload = new Uint8Array(5 * 1024 * 1024)
    const send = vi.spyOn(f.client, 'sendEvent').mockResolvedValue({ event_id: '$sent' } as never)

    const upload = vi.spyOn(f.client, 'uploadContent').mockImplementation(
      ((_blob: Blob, options: Parameters<MatrixClient['uploadContent']>[1]) =>
        new Promise(resolve => {
          // matrix-js-sdk's XHR path refreshes its own 30-second inactivity timer on
          // progress. This upload remains active beyond 30 seconds but below Atum's
          // absolute upload bound.
          setTimeout(() => resolve({ content_uri: 'mxc://test/slow' }), 31_000)
          expect(options?.abortController?.signal.aborted).toBe(false)
        })) as never
    )

    vi.useFakeTimers()

    try {
      const pending = f.sdk.command({ kind: 'attach', roomId: '!room:test', name: 'report.pdf', bytes: payload })
      await vi.advanceTimersByTimeAsync(31_000)

      await expect(pending).resolves.toBe('$sent')
      expect(upload).toHaveBeenCalledOnce()
      expect((upload.mock.calls[0]![0] as Blob).size).toBe(payload.byteLength)
      expect(send).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })

  it('gives a Bot API photo the bounded upload deadline before publishing m.image', async () => {
    const roomId = '!bot-api:test'
    const f = await sdkFor(moonBot, client => {
      holdRoom(client, roomId, { members: { [appBotPerson]: 'join' } })
      vi.spyOn(client, 'members').mockResolvedValue(memberResponse([moonBot, 'join'], [appBotPerson, 'join']))
    }, 'app-bot')
    const payload = new Uint8Array([0x89, 0x50, 0x4e, 0x47])
    const send = vi.spyOn(f.client, 'sendEvent').mockResolvedValue({ event_id: '$bot-photo' } as never)
    const upload = vi.spyOn(f.client, 'uploadContent').mockImplementation(
      ((_blob: Blob, options: Parameters<MatrixClient['uploadContent']>[1]) =>
        new Promise(resolve => {
          setTimeout(() => resolve({ content_uri: 'mxc://test/bot-photo' }), 31_000)
          expect(options?.abortController?.signal.aborted).toBe(false)
        })) as never
    )

    vi.useFakeTimers()
    try {
      const pending = f.sdk.command({
        kind: 'appBotApiSend',
        roomId,
        directPerson: appBotPerson,
        body: 'receipt',
        transactionId: 'atum-bot-0123456789abcdef',
        metadata: {
          version: 'io.atum.bot_api/1',
          bot_id: moon,
          public_message_id: 55,
          photo: { file_ref: 'mref_0123456789abcdef', width: 1, height: 1, mime_type: 'image/png' }
        },
        photo: { bytes_base64: Buffer.from(payload).toString('base64'), mime_type: 'image/png', width: 1, height: 1 }
      })
      await vi.advanceTimersByTimeAsync(31_000)

      await expect(pending).resolves.toBe('$bot-photo')
      expect(upload).toHaveBeenCalledOnce()
      expect(send).toHaveBeenCalledWith(
        roomId,
        EventType.RoomMessage,
        expect.objectContaining({ msgtype: 'm.image', url: 'mxc://test/bot-photo' }),
        'atum-bot-0123456789abcdef'
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('re-checks the private audience after Bot API photo upload', async () => {
    const roomId = '!bot-api-photo-changed:test'
    const third = '@third:atumplatform.com'
    const f = await sdkFor(moonBot, client => {
      holdRoom(client, roomId, { members: { [appBotPerson]: 'join' } })
      vi.spyOn(client, 'members')
        .mockResolvedValueOnce(memberResponse([moonBot, 'join'], [appBotPerson, 'join']))
        .mockResolvedValueOnce(memberResponse([moonBot, 'join'], [appBotPerson, 'join']))
        .mockResolvedValueOnce(memberResponse([moonBot, 'join'], [appBotPerson, 'join'], [third, 'join']))
    }, 'app-bot')
    const upload = vi.spyOn(f.client, 'uploadContent').mockResolvedValue({ content_uri: 'mxc://test/private-photo' })
    const send = vi.spyOn(f.client, 'sendEvent').mockResolvedValue({ event_id: '$must-not-send' } as never)

    await expect(f.sdk.command({
      kind: 'appBotApiSend',
      roomId,
      directPerson: appBotPerson,
      body: 'receipt',
      transactionId: 'atum-bot-photo-audience-change',
      metadata: { version: 'io.atum.bot_api/1', bot_id: moon, public_message_id: 59 },
      photo: {
        bytes_base64: Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64'),
        mime_type: 'image/png',
        width: 1,
        height: 1
      }
    })).rejects.toThrow('matrix_app_bot_audience_changed')

    expect(upload).toHaveBeenCalledOnce()
    expect(send).not.toHaveBeenCalled()
  })

  it('publishes a Bot API message only while the admitted direct audience is unchanged', async () => {
    const roomId = '!bot-api-direct:test'
    const f = await sdkFor(moonBot, client => {
      holdRoom(client, roomId, { members: { [appBotPerson]: 'join' } })
      vi.spyOn(client, 'members').mockResolvedValue(memberResponse([moonBot, 'join'], [appBotPerson, 'join']))
    }, 'app-bot')
    const send = vi.spyOn(f.client, 'sendEvent').mockResolvedValue({ event_id: '$bot-message' } as never)

    await expect(f.sdk.command({
      kind: 'appBotApiSend',
      roomId,
      directPerson: appBotPerson,
      body: 'private answer',
      transactionId: 'atum-bot-unchanged-audience',
      metadata: { version: 'io.atum.bot_api/1', bot_id: moon, public_message_id: 56 }
    })).resolves.toBe('$bot-message')

    expect(f.client.members).toHaveBeenCalledTimes(2)
    expect(send).toHaveBeenCalledOnce()
  })

  it('refuses when a member joins between the retry check and Bot API publication', async () => {
    const roomId = '!bot-api-changed:test'
    const third = '@third:atumplatform.com'
    const f = await sdkFor(moonBot, client => {
      holdRoom(client, roomId, { members: { [appBotPerson]: 'join' } })
      vi.spyOn(client, 'members')
        .mockResolvedValueOnce(memberResponse([moonBot, 'join'], [appBotPerson, 'join']))
        .mockResolvedValueOnce(memberResponse([moonBot, 'join'], [appBotPerson, 'join'], [third, 'join']))
    }, 'app-bot')
    const send = vi.spyOn(f.client, 'sendEvent').mockResolvedValue({ event_id: '$must-not-send' } as never)

    await expect(f.sdk.command({
      kind: 'appBotApiSend',
      roomId,
      directPerson: appBotPerson,
      body: 'private answer',
      transactionId: 'atum-bot-changed-audience',
      metadata: { version: 'io.atum.bot_api/1', bot_id: moon, public_message_id: 57 }
    })).rejects.toThrow('matrix_app_bot_audience_changed')

    expect(send).not.toHaveBeenCalled()
  })

  it('refuses Bot API publication when current membership cannot be established', async () => {
    const roomId = '!bot-api-unknown:test'
    const f = await sdkFor(moonBot, client => {
      holdRoom(client, roomId, { members: { [appBotPerson]: 'join' } })
      vi.spyOn(client, 'members').mockRejectedValue(new Error('homeserver unavailable'))
    }, 'app-bot')
    const send = vi.spyOn(f.client, 'sendEvent').mockResolvedValue({ event_id: '$must-not-send' } as never)

    await expect(f.sdk.command({
      kind: 'appBotApiSend',
      roomId,
      directPerson: appBotPerson,
      body: 'private answer',
      transactionId: 'atum-bot-unknown-audience',
      metadata: { version: 'io.atum.bot_api/1', bot_id: moon, public_message_id: 58 }
    })).rejects.toThrow('matrix_app_bot_audience_unknown')

    expect(send).not.toHaveBeenCalled()
  })

  it('publishes validated io.atum.bot_api.rich sibling content and rejects mismatched or oversize rich payloads', async () => {
    const roomId = '!bot-api-rich:test'
    const f = await sdkFor(moonBot, client => {
      holdRoom(client, roomId, { members: { [appBotPerson]: 'join' } })
      vi.spyOn(client, 'members').mockResolvedValue(memberResponse([moonBot, 'join'], [appBotPerson, 'join']))
    }, 'app-bot')
    const send = vi.spyOn(f.client, 'sendEvent').mockResolvedValue({ event_id: '$rich-ok' } as never)

    const validRich = {
      version: 'io.atum.bot_api.rich/1',
      bot_id: moon,
      public_message_id: 61,
      notify: 'silent',
      link_preview: { mode: 'off' }
    }

    await expect(f.sdk.command({
      kind: 'appBotApiSend',
      roomId,
      directPerson: appBotPerson,
      body: 'rich answer',
      transactionId: 'atum-bot-rich-valid-00001',
      metadata: { version: 'io.atum.bot_api/1', bot_id: moon, public_message_id: 61 },
      rich: validRich
    })).resolves.toBe('$rich-ok')

    expect(send).toHaveBeenCalledWith(
      roomId,
      EventType.RoomMessage,
      expect.objectContaining({
        msgtype: 'm.text',
        'io.atum.bot_api': { version: 'io.atum.bot_api/1', bot_id: moon, public_message_id: 61 },
        'io.atum.bot_api.rich': validRich
      }),
      'atum-bot-rich-valid-00001'
    )

    // Mismatched public_message_id is rejected before send.
    await expect(f.sdk.command({
      kind: 'appBotApiSend',
      roomId,
      directPerson: appBotPerson,
      body: 'rich mismatch',
      transactionId: 'atum-bot-rich-mismatch-01',
      metadata: { version: 'io.atum.bot_api/1', bot_id: moon, public_message_id: 62 },
      rich: { ...validRich, public_message_id: 999 }
    })).rejects.toThrow('matrix_app_bot_message_invalid')

    // Oversize rich payload (> 48 KiB) is rejected before send.
    await expect(f.sdk.command({
      kind: 'appBotApiSend',
      roomId,
      directPerson: appBotPerson,
      body: 'rich oversize',
      transactionId: 'atum-bot-rich-oversize-01',
      metadata: { version: 'io.atum.bot_api/1', bot_id: moon, public_message_id: 63 },
      rich: { ...validRich, public_message_id: 63, text_html: 'x'.repeat(50 * 1024) }
    })).rejects.toThrow('matrix_app_bot_message_invalid')

    expect(send).toHaveBeenCalledTimes(1)
  })

  it('aborts a bounded upload before event send and ignores its late success', async () => {
    const f = await sdkFor(owner, client => holdRoom(client, '!room:test'))
    const send = vi.spyOn(f.client, 'sendEvent').mockResolvedValue({ event_id: '$late' } as never)
    let signal: AbortSignal | undefined

    const upload = vi.spyOn(f.client, 'uploadContent').mockImplementation(((
      _blob: Blob,
      options: Parameters<MatrixClient['uploadContent']>[1]
    ) => {
      signal = options?.abortController?.signal

      // Deliberately ignore abort like a hostile/buggy transport. The wrapper's race
      // must still reject and this late media success must never reach sendEvent.
      return new Promise(resolve =>
        setTimeout(() => resolve({ content_uri: 'mxc://test/late' }), MATRIX_ATTACHMENT_UPLOAD_TIMEOUT_MS + 5_000)
      )
    }) as never)

    vi.useFakeTimers()

    try {
      const pending = f.sdk.command({ kind: 'attach', roomId: '!room:test', name: 'report.pdf', bytes })
      const failed = expect(pending).rejects.toThrow('matrix_send_failed')
      await vi.advanceTimersByTimeAsync(MATRIX_ATTACHMENT_UPLOAD_TIMEOUT_MS)
      await failed

      expect(signal?.aborted).toBe(true)
      expect(send).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(5_000)
      expect(upload).toHaveBeenCalledOnce()
      expect(send).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('maps homeserver upload rejection 413 to the closed file-size refusal without posting an event', async () => {
    const f = await sdkFor(owner, client => holdRoom(client, '!room:test'))
    const send = vi.spyOn(f.client, 'sendEvent')
    vi.spyOn(f.client, 'uploadContent').mockRejectedValue(
      Object.assign(new Error('private homeserver response'), { httpStatus: 413, errcode: 'M_TOO_LARGE' })
    )

    await expect(f.sdk.command({ kind: 'attach', roomId: '!room:test', name: 'report.pdf', bytes })).rejects.toThrow(
      'matrix_file_invalid'
    )
    expect(send).not.toHaveBeenCalled()
  })

  it('refuses a genuine oversize file before upload or event send', async () => {
    const f = await sdkFor(owner, client => holdRoom(client, '!room:test'))
    const upload = vi.spyOn(f.client, 'uploadContent')
    const send = vi.spyOn(f.client, 'sendEvent')

    await expect(
      f.sdk.command({
        kind: 'attach',
        roomId: '!room:test',
        name: 'too-large.pdf',
        bytes: new Uint8Array(MATRIX_MAX_FILE_BYTES + 1)
      })
    ).rejects.toThrow('matrix_file_invalid')
    expect(upload).not.toHaveBeenCalled()
    expect(send).not.toHaveBeenCalled()
  })

  it('forwards visible content once with relations and mentions stripped', async () => {
    let source!: Room
    const f = await sdkFor(owner, client => {
      source = holdRoom(client, '!source:test')
      holdRoom(client, '!target:test')
    })
    const server = homeserver(f.client)
    await source.addLiveEvents([new MatrixEvent({
      type: EventType.RoomMessage, room_id: source.roomId, event_id: '$source', sender: owner,
      origin_server_ts: 1, content: {
        msgtype: 'm.text', body: 'Forward me',
        'm.relates_to': { 'm.in_reply_to': { event_id: '$parent' } },
        'm.mentions': { user_ids: ['@agent:test'] },
        'io.atum.turn': 'drop'
      }
    })], { addToState: false })
    const command = { kind: 'forward' as const, roomId: source.roomId, eventId: '$source',
      toRoomId: '!target:test', dialogNonce: 'dialog' }

    await expect(f.sdk.command(command)).resolves.toBe('$sent1')
    expect(server.send).toHaveBeenCalledOnce()
    expect(server.send.mock.calls[0]![3]).toMatch(/^atum-fw-[A-Za-z0-9_-]{32}$/u)
    expect(server.send.mock.calls[0]![2]).toEqual({
      msgtype: 'm.text', body: 'Forward me', 'io.atum.forwarded': true
    })
  })

  it('keeps encrypted media encrypted and re-encrypts plain media for an encrypted target', async () => {
    let source!: Room
    const f = await sdkFor(owner, client => {
      source = holdRoom(client, '!source:test')
      holdRoom(client, '!target:test', { encrypted: true })
    })
    const server = homeserver(f.client)
    const plain = new Uint8Array([1, 2, 3])
    server.media.set('mxc://test/plain', plain)
    await source.addLiveEvents([new MatrixEvent({
      type: EventType.RoomMessage, room_id: source.roomId, event_id: '$plain', sender: owner,
      origin_server_ts: 1, content: {
        msgtype: 'm.file', body: 'notes.txt', url: 'mxc://test/plain', info: { mimetype: 'text/plain', size: 3 }
      }
    })], { addToState: false })

    await f.sdk.command({ kind: 'forward', roomId: source.roomId, eventId: '$plain',
      toRoomId: '!target:test', dialogNonce: 'plain' })
    const content = server.send.mock.calls[0]![2] as unknown as Record<string, unknown>
    expect(content).not.toHaveProperty('url')
    expect(content.file).toMatchObject({ url: 'mxc://test/media2', v: 'v2' })
    expect(server.media.get('mxc://test/media2')).not.toEqual(plain)
  })

  it('refuses a company message sent to a personal room even when the renderer asks', async () => {
    const companyId = '00000000-0000-4000-8000-8c031eadb7f3'
    const channelId = '00000000-0000-4000-8000-16b7785de2e4'
    let source!: Room
    const f = await sdkFor(owner, client => {
      source = holdRoom(client, '!company:test', {
        type: MATRIX_COMPANY_CHANNEL_TYPE,
        create: {
          room_version: MATRIX_COMPANY_CHANNEL_ROOM_VERSION,
          [MATRIX_COMPANY_CHANNEL_BINDING]: { companyId, channelId }
        }
      })
      holdRoom(client, '!personal:test')
    })
    const send = vi.spyOn(f.client, 'sendEvent')
    await source.addLiveEvents([new MatrixEvent({
      type: EventType.RoomMessage, room_id: source.roomId, event_id: '$company', sender: owner,
      origin_server_ts: 1, content: { msgtype: 'm.text', body: 'Team only' }
    })], { addToState: false })

    await expect(f.sdk.command({ kind: 'forward', roomId: source.roomId, eventId: '$company',
      toRoomId: '!personal:test', dialogNonce: 'scope' })).rejects.toThrow('matrix_forward_scope')
    expect(send).not.toHaveBeenCalled()
  })
})

describe('an official bot’s host', () => {
  const bot = (prepare: (client: MatrixClient) => void = () => {}) => sdkFor(moonBot, prepare, 'app-bot')

  const message = (type: string, content: Record<string, unknown> = { msgtype: 'm.text', body: 'xin chào' }) => ({
    type,
    room_id: '!dm:test',
    event_id: '$message',
    sender: owner,
    origin_server_ts: 2_000,
    content
  })

  it('hears a live plain message in a plain chat, never a plaintext one in an encrypted chat', async () => {
    const f = await bot(client => {
      holdRoom(client, '!dm:test')
      holdRoom(client, '!old:test', { encrypted: true })
      // Encrypted, but its encryption state has not synced here yet; the crypto store knows.
      holdRoom(client, '!lag:test')
      vi.mocked(client.getCrypto).mockReturnValue({
        globalBlacklistUnverifiedDevices: false,
        isEncryptionEnabledInRoom: async (roomId: string) => roomId === '!lag:test'
      } as unknown as ReturnType<MatrixClient['getCrypto']>)
    })

    await f.sdk.command({ kind: 'appBotWatch', watch: true })

    const live = (roomId: string, eventId: string) =>
      f.client.emit(
        RoomEvent.Timeline,
        new MatrixEvent({ ...message(EventType.RoomMessage), room_id: roomId, event_id: eventId }),
        f.client.getRoom(roomId)!,
        false,
        false,
        { liveEvent: true, timeline: f.client.getRoom(roomId)!.getLiveTimeline() }
      )

    live('!lag:test', '$lagged')
    live('!old:test', '$forged')
    live('!dm:test', '$plain')
    await vi.waitFor(() => expect(f.offerAppBotEvent).toHaveBeenCalled())
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(f.offerAppBotEvent.mock.calls).toEqual([[{ roomId: '!dm:test', eventId: '$plain' }]])
  })

  it('passes a live plain message on while the crypto store has not answered, for the pipeline to read again', async () => {
    const f = await bot(client => {
      holdRoom(client, '!dm:test')
      vi.mocked(client.getCrypto).mockReturnValue({
        globalBlacklistUnverifiedDevices: false,
        isEncryptionEnabledInRoom: () => new Promise<boolean>(() => {})
      } as unknown as ReturnType<MatrixClient['getCrypto']>)
    })

    await f.sdk.command({ kind: 'appBotWatch', watch: true })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    try {
      f.client.emit(
        RoomEvent.Timeline,
        new MatrixEvent({ ...message(EventType.RoomMessage), event_id: '$plain' }),
        f.client.getRoom('!dm:test')!,
        false,
        false,
        { liveEvent: true, timeline: f.client.getRoom('!dm:test')!.getLiveTimeline() }
      )
      await vi.advanceTimersByTimeAsync(PLAIN_ANSWER_MS)
    } finally {
      vi.useRealTimers()
    }

    expect(f.offerAppBotEvent.mock.calls).toEqual([[{ roomId: '!dm:test', eventId: '$plain' }]])
  })

  it('lists plain and encrypted rooms alike after a restart', async () => {
    const f = await bot(client => {
      holdRoom(client, '!dm:test')
      holdRoom(client, '!old:test', { encrypted: true })
      holdRoom(client, '!invite:test', { membership: 'invite', inviter: owner })
    })

    const rooms = (await f.sdk.command({ kind: 'appBotRooms' })) as Array<{ roomId: string }>
    expect(rooms.map(room => room.roomId).sort()).toEqual(['!dm:test', '!invite:test', '!old:test'])
  })

  it('reads a plain message in a plain chat with its words and the stand-in device', async () => {
    const f = await bot(client => holdRoom(client, '!dm:test'))
    vi.spyOn(f.client, 'fetchRoomEvent').mockResolvedValue(message(EventType.RoomMessage) as never)

    await expect(
      f.sdk.command({ kind: 'appBotReadEvent', roomId: '!dm:test', eventId: '$message' })
    ).resolves.toMatchObject({
      sender: owner,
      senderDevice: 'unencrypted',
      encrypted: false,
      decrypted: false,
      content: { msgtype: 'm.text', body: 'xin chào' }
    })
  })

  it('withholds a plaintext message’s words and device in an encrypted chat (no downgrade)', async () => {
    const f = await bot(client => holdRoom(client, '!dm:test', { encrypted: true }))
    vi.spyOn(f.client, 'fetchRoomEvent').mockResolvedValue(message(EventType.RoomMessage) as never)

    await expect(
      f.sdk.command({ kind: 'appBotReadEvent', roomId: '!dm:test', eventId: '$message' })
    ).resolves.toMatchObject({
      senderDevice: null,
      encrypted: false,
      content: {}
    })
  })

  it('asks the server whether a room it does not hold yet is plain, and treats a failed answer as encrypted', async () => {
    const f = await bot()
    vi.spyOn(f.client, 'fetchRoomEvent').mockResolvedValue(message(EventType.RoomMessage) as never)

    const state = vi
      .spyOn(f.client, 'getStateEvent')
      .mockRejectedValueOnce(Object.assign(new Error('not found'), { errcode: 'M_NOT_FOUND' }))
      .mockRejectedValueOnce(new Error('network'))

    await expect(
      f.sdk.command({ kind: 'appBotReadEvent', roomId: '!dm:test', eventId: '$message' })
    ).resolves.toMatchObject({
      senderDevice: 'unencrypted',
      content: { body: 'xin chào' }
    })
    await expect(
      f.sdk.command({ kind: 'appBotReadEvent', roomId: '!dm:test', eventId: '$message' })
    ).resolves.toMatchObject({
      senderDevice: null,
      content: {}
    })
    expect(state).toHaveBeenCalledWith('!dm:test', EventType.RoomEncryption, '')
  })

  it('catches up on plain messages in a plain chat, and only ciphertext in an encrypted one', async () => {
    const page = {
      chunk: [message(EventType.RoomMessage), { ...message(EventType.RoomMessageEncrypted), event_id: '$cipher' }]
    }

    const plain = await bot(client => holdRoom(client, '!dm:test'))
    vi.spyOn(plain.client, 'createMessagesRequest').mockResolvedValue(page as never)
    await expect(
      plain.sdk.command({ kind: 'appBotScan', roomId: '!dm:test', since: 1_000, pageCap: 1 })
    ).resolves.toEqual({ hints: [{ roomId: '!dm:test', eventId: '$message', timestamp: 2_000 }], complete: true })
    await plain.sdk.stop()

    const encrypted = await bot(client => holdRoom(client, '!dm:test', { encrypted: true }))
    vi.spyOn(encrypted.client, 'createMessagesRequest').mockResolvedValue(page as never)
    await expect(
      encrypted.sdk.command({ kind: 'appBotScan', roomId: '!dm:test', since: 1_000, pageCap: 1 })
    ).resolves.toEqual({ hints: [{ roomId: '!dm:test', eventId: '$cipher', timestamp: 2_000 }], complete: true })
  })

  it('takes only ciphertext, and reports the room encrypted, where the crypto store knows it is though its state has not synced', async () => {
    const page = {
      chunk: [message(EventType.RoomMessage), { ...message(EventType.RoomMessageEncrypted), event_id: '$cipher' }]
    }

    const f = await bot(client => {
      holdRoom(client, '!dm:test')
      vi.mocked(client.getCrypto).mockReturnValue({
        globalBlacklistUnverifiedDevices: false,
        isEncryptionEnabledInRoom: async () => true
      } as unknown as ReturnType<MatrixClient['getCrypto']>)
    })
    vi.spyOn(f.client, 'createMessagesRequest').mockResolvedValue(page as never)
    await expect(
      f.sdk.command({ kind: 'appBotScan', roomId: '!dm:test', since: 1_000, pageCap: 1 })
    ).resolves.toEqual({ hints: [{ roomId: '!dm:test', eventId: '$cipher', timestamp: 2_000 }], complete: true })
    await expect(f.sdk.command({ kind: 'appBotInviteState', roomId: '!dm:test' })).resolves.toMatchObject({
      membership: 'join',
      encrypted: true
    })
  })

  it('reports a plain chat as plain once the crypto store agrees', async () => {
    const f = await bot(client => holdRoom(client, '!dm:test'))
    await expect(f.sdk.command({ kind: 'appBotInviteState', roomId: '!dm:test' })).resolves.toMatchObject({
      membership: 'join',
      encrypted: false
    })
  })

  // A busy bot host (its store committing, twenty rooms rescanning) can leave the crypto store's
  // answer past `PLAIN_ANSWER_MS`. That is no answer: never a scan of ciphertext only (which would
  // skip the room's plain messages and let the host move its cursor past them), never a plain
  // message withheld as if the room were encrypted, never a room reported encrypted.
  it('reports a scan incomplete, a read failed and the room unknown while the crypto store has not answered', async () => {
    let answer: (encrypted: boolean) => void = () => {}
    const asked = vi.fn((_roomId: string) => new Promise<boolean>(resolve => (answer = resolve)))

    const f = await bot(client => {
      holdRoom(client, '!dm:test')
      vi.mocked(client.getCrypto).mockReturnValue({
        globalBlacklistUnverifiedDevices: false,
        isEncryptionEnabledInRoom: asked
      } as unknown as ReturnType<MatrixClient['getCrypto']>)
    })

    const page = vi
      .spyOn(f.client, 'createMessagesRequest')
      .mockResolvedValue({ chunk: [message(EventType.RoomMessage)] } as never)

    vi.spyOn(f.client, 'fetchRoomEvent').mockResolvedValue(message(EventType.RoomMessage) as never)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

    try {
      const scan = f.sdk.command({ kind: 'appBotScan', roomId: '!dm:test', since: 1_000, pageCap: 1 })
      const read = f.sdk.command({ kind: 'appBotReadEvent', roomId: '!dm:test', eventId: '$message' })
      const state = f.sdk.command({ kind: 'appBotInviteState', roomId: '!dm:test' })
      read.catch(() => {})
      await vi.advanceTimersByTimeAsync(PLAIN_ANSWER_MS)

      await expect(scan).resolves.toEqual({ hints: [], complete: false })
      expect(page).not.toHaveBeenCalled()
      await expect(read).rejects.toThrow()
      expect((await state) as Record<string, unknown>).toMatchObject({ membership: 'join', encrypted: undefined })
    } finally {
      vi.useRealTimers()
    }

    // Once the store answers, the same room is scanned and read as the plain chat it is.
    asked.mockResolvedValue(false)
    answer(false)
    await expect(
      f.sdk.command({ kind: 'appBotScan', roomId: '!dm:test', since: 1_000, pageCap: 1 })
    ).resolves.toEqual({ hints: [{ roomId: '!dm:test', eventId: '$message', timestamp: 2_000 }], complete: true })
    await expect(
      f.sdk.command({ kind: 'appBotReadEvent', roomId: '!dm:test', eventId: '$message' })
    ).resolves.toMatchObject({ senderDevice: 'unencrypted', content: { body: 'xin chào' } })
    await expect(f.sdk.command({ kind: 'appBotInviteState', roomId: '!dm:test' })).resolves.toMatchObject({
      encrypted: false
    })
  })

  // A bot that answers only in plain chats may publish no devices; the read-back after a restart
  // still has to find its own replies, so it never sends a plain reply twice.
  it('lists its own recent replies even when it has published no devices', async () => {
    const f = await bot(client => holdRoom(client, '!dm:test'))
    vi.spyOn(f.client, 'createMessagesRequest').mockResolvedValue({
      chunk: [
        { ...message(EventType.RoomMessage), event_id: '$reply', sender: moonBot },
        message(EventType.RoomMessage)
      ]
    } as never)

    await expect(
      f.sdk.command({ kind: 'appBotRecent', roomId: '!dm:test', untilTs: 1_000, pageCap: 1, botDevices: [] })
    ).resolves.toEqual({ eventIds: ['$reply'], complete: true })
  })

  it('finds the person’s plain direct chat for a notice', async () => {
    const f = await bot(client => {
      const dm = holdRoom(client, '!dm:test')
      dm.addAccountData([
        new MatrixEvent({
          type: 'io.atum.app_bot.state',
          content: { v: 2, classification: 'direct', direct_person: owner }
        })
      ])
    })

    const create = vi.spyOn(f.client, 'createRoom')

    await expect(f.sdk.command({ kind: 'appBotDirectRoomWith', userId: owner })).resolves.toBe('!dm:test')
    expect(create).not.toHaveBeenCalled()
  })
})

describe('a bot’s buttons in the person’s plain chat', () => {
  const notice = (sender = moonBot, type: string = EventType.RoomMessage) => ({
    type,
    room_id: '!moon:test',
    event_id: '$notice',
    sender,
    origin_server_ts: 1,
    content: {
      msgtype: 'm.notice',
      body: 'Set up Moon',
      'io.atum.app_bot': {
        v: 1,
        app_id: moon,
        kind: 'notice',
        turn_id: null,
        code: 'needs_setup',
        action: { app: 'moon', kind: 'open_setup' }
      }
    }
  })

  const evidence = {
    kind: 'appBotDisplayEvidence' as const,
    appId: moon,
    app: 'moon',
    guest: false,
    userId: moonBot,
    roomId: '!moon:test',
    eventId: '$notice',
    devices: []
  }

  it('shows the bot’s plain notice actions, with no device pin', async () => {
    const f = await sdkFor(owner, client => holdRoom(client, '!moon:test', { members: { [moonBot]: 'join' } }))
    vi.spyOn(f.client, 'fetchRoomEvent').mockResolvedValue(notice() as never)

    await expect(f.sdk.command(evidence)).resolves.toEqual({
      appId: moon,
      kind: 'notice',
      authenticated: true,
      code: 'needs_setup',
      action: { kind: 'open_setup', app: 'moon' }
    })
  })

  it('returns authenticated display evidence for an official bot-api message', async () => {
    const f = await sdkFor(owner, client => holdRoom(client, '!moon:test', { members: { [moonBot]: 'join' } }))
    vi.spyOn(f.client, 'fetchRoomEvent').mockResolvedValue({
      type: EventType.RoomMessage,
      room_id: '!moon:test',
      event_id: '$notice',
      sender: moonBot,
      origin_server_ts: 1,
      content: {
        msgtype: 'm.text',
        body: 'Hello',
        'io.atum.bot_api': {
          version: 'io.atum.bot_api/1',
          bot_id: moon,
          public_message_id: 42
        }
      }
    } as never)

    await expect(f.sdk.command(evidence)).resolves.toEqual({
      appId: moon,
      kind: 'bot_api',
      authenticated: true,
      botId: moon,
      publicMessageId: 42
    })
  })

  it('never shows actions from someone else, or a plaintext notice in an encrypted chat', async () => {
    const plain = await sdkFor(owner, client => holdRoom(client, '!moon:test'))
    vi.spyOn(plain.client, 'fetchRoomEvent').mockResolvedValue(notice('@stranger:test') as never)
    await expect(plain.sdk.command(evidence)).resolves.toBeNull()
    await plain.sdk.stop()

    const encrypted = await sdkFor(owner, client => holdRoom(client, '!moon:test', { encrypted: true }))
    vi.spyOn(encrypted.client, 'fetchRoomEvent').mockResolvedValue(notice() as never)
    await expect(encrypted.sdk.command(evidence)).resolves.toBeNull()
  })

  it('accepts a guest-enabled bot’s canonical actions from only its own official bot identity', async () => {
    const f = await sdkFor(owner, client =>
      holdRoom(client, '!demoza:test', { members: { [demozaBot]: 'join' } })
    )
    const fetchEvent = vi.spyOn(f.client, 'fetchRoomEvent')
    const demozaEvidence = {
      kind: 'appBotDisplayEvidence' as const,
      appId: demoza,
      app: 'demoza',
      guest: true,
      userId: demozaBot,
      roomId: '!demoza:test',
      eventId: '$demoza-notice',
      devices: []
    }
    const demozaNotice = (code: string, action: Record<string, unknown>, sender = demozaBot) => ({
      type: EventType.RoomMessage,
      room_id: '!demoza:test',
      event_id: '$demoza-notice',
      sender,
      origin_server_ts: 1,
      content: {
        msgtype: 'm.notice',
        body: 'Demoza notice',
        'io.atum.app_bot': {
          v: 1,
          app_id: demoza,
          kind: 'notice',
          turn_id: null,
          code,
          action
        }
      }
    })

    for (const [code, action] of [
      ['guest_limit_reached', { kind: 'connect_account', app: 'demoza' }],
      ['quota_unavailable', { kind: 'retry_later' }],
      ['busy', { kind: 'wait' }],
      ['outcome_unknown', { kind: 'acknowledge_unknown' }]
    ] as const) {
      fetchEvent.mockResolvedValueOnce(demozaNotice(code, action) as never)
      await expect(f.sdk.command(demozaEvidence)).resolves.toMatchObject({
        appId: demoza,
        kind: 'notice',
        authenticated: true,
        code,
        action
      })
    }

    fetchEvent.mockResolvedValueOnce(
      demozaNotice('guest_limit_reached', { kind: 'connect_account', app: 'moon' }) as never
    )
    await expect(f.sdk.command(demozaEvidence)).resolves.toBeNull()

    fetchEvent.mockResolvedValueOnce(
      demozaNotice('quota_unavailable', { kind: 'retry_later' }, moonBot) as never
    )
    await expect(f.sdk.command(demozaEvidence)).resolves.toBeNull()
  })

  describe('an app the client has no code for', () => {
    const acme = '00000000-0000-4000-8000-e2f66bfade22'
    const acmeBot = '@app-acme:atumplatform.com'

    const acmeEvidence = (guest: boolean) => ({
      kind: 'appBotDisplayEvidence' as const,
      appId: acme,
      app: 'acme',
      guest,
      userId: acmeBot,
      roomId: '!acme:test',
      eventId: '$acme-notice',
      devices: []
    })

    const acmeNotice = (code: string, action: Record<string, unknown> | null, extra: Record<string, unknown> = {}) => ({
      type: EventType.RoomMessage,
      room_id: '!acme:test',
      event_id: '$acme-notice',
      sender: acmeBot,
      origin_server_ts: 1,
      content: {
        msgtype: 'm.notice',
        body: 'Acme notice',
        'io.atum.app_bot': { v: 1, app_id: acme, kind: 'notice', turn_id: null, code, action, ...extra }
      }
    })

    const room = () =>
      sdkFor(owner, client => holdRoom(client, '!acme:test', { members: { [acmeBot]: 'join' } }))

    it('shows the buttons its bot sends in the plain chat, from the identity its catalog names', async () => {
      const f = await room()
      const fetchEvent = vi.spyOn(f.client, 'fetchRoomEvent')

      for (const action of [
        { kind: 'open_setup', app: 'acme' },
        { kind: 'open_bot_dm', app: 'acme' },
        { kind: 'open_app_route', app: 'acme', route_id: 'chat' }
      ]) {
        fetchEvent.mockResolvedValueOnce(acmeNotice('needs_setup', action) as never)
        await expect(f.sdk.command(acmeEvidence(false))).resolves.toEqual({
          appId: acme,
          kind: 'notice',
          authenticated: true,
          code: 'needs_setup',
          action
        })
      }
    })

    it('believes a direct-only app’s leaving notice, and leaves a notice code it does not know as ordinary text', async () => {
      const f = await room()
      const fetchEvent = vi.spyOn(f.client, 'fetchRoomEvent')

      for (const code of ['direct_only_leaving', 'groups_unavailable', 'andy_leaving', 'andy_group_declined', 'now_group']) {
        fetchEvent.mockResolvedValueOnce(acmeNotice(code, null) as never)
        await expect(f.sdk.command(acmeEvidence(false))).resolves.toEqual({
          appId: acme,
          kind: 'notice',
          authenticated: true,
          code,
          action: null
        })
      }

      // An unknown code yields no authenticated notice, so the chat shows the event's own body as
      // ordinary text instead of translating a code this Atum cannot read.
      for (const code of ['direct_only_joining', 'future_notice', '__proto__', '']) {
        const raw = acmeNotice(code, null)
        fetchEvent.mockResolvedValueOnce(raw as never)
        await expect(f.sdk.command(acmeEvidence(false))).resolves.toBeNull()
        const event = new MatrixEvent(raw)
        const message = matrixMessage(event, owner, new Set(), f.client.getRoom(raw.room_id)!, false, true)
        expect(message?.body).toBe(raw.content.body)
        expect(message?.appBot).toBeUndefined()
      }
    })

    it('gives a guest-enabled bot the same recovery actions Demoza has, and no other bot', async () => {
      const f = await room()
      const fetchEvent = vi.spyOn(f.client, 'fetchRoomEvent')

      for (const [code, action] of [
        ['guest_limit_reached', { kind: 'connect_account', app: 'acme' }],
        ['quota_unavailable', { kind: 'retry_later' }],
        ['busy', { kind: 'wait' }],
        ['outcome_unknown', { kind: 'acknowledge_unknown' }]
      ] as const) {
        fetchEvent.mockResolvedValueOnce(acmeNotice(code, action) as never)
        await expect(f.sdk.command(acmeEvidence(true))).resolves.toMatchObject({ authenticated: true, code, action })

        // The same notice from a bot the catalog does not call guest-enabled is not believed.
        fetchEvent.mockResolvedValueOnce(acmeNotice(code, action) as never)
        await expect(f.sdk.command(acmeEvidence(false))).resolves.toBeNull()
      }
    })

    it('refuses an action that names another app, another sender or another bot identity', async () => {
      const f = await room()
      const fetchEvent = vi.spyOn(f.client, 'fetchRoomEvent')

      // A command refused before any read leaves the next event unread, so each case sets its own.
      fetchEvent.mockResolvedValue(acmeNotice('needs_setup', { kind: 'open_setup', app: 'moon' }) as never)
      await expect(f.sdk.command(acmeEvidence(false))).resolves.toBeNull()

      fetchEvent.mockResolvedValue({ ...acmeNotice('needs_setup', null), sender: moonBot } as never)
      await expect(f.sdk.command(acmeEvidence(false))).resolves.toBeNull()

      // The catalog's app and bot must agree: acme's id with Moon's identity is nobody's bot, even
      // when that very identity is the one that sent the notice.
      fetchEvent.mockResolvedValue({ ...acmeNotice('needs_setup', null), sender: moonBot } as never)
      await expect(f.sdk.command({ ...acmeEvidence(false), userId: moonBot })).resolves.toBeNull()

      fetchEvent.mockResolvedValue(acmeNotice('needs_setup', null, { app_id: moon }) as never)
      await expect(f.sdk.command(acmeEvidence(false))).resolves.toBeNull()

      // And the same notice, sent by the right bot for the right app, is believed.
      fetchEvent.mockResolvedValue(acmeNotice('needs_setup', null) as never)
      await expect(f.sdk.command(acmeEvidence(false))).resolves.toMatchObject({ authenticated: true, action: null })
    })

    // The platform may add fields to what a bot sends; an older Atum reads what gives authority
    // (kind, app, route, code, ids) and ignores the rest, which does not survive the read.
    it('believes a notice with fields it does not know, in the metadata and in the action, and strips them', async () => {
      const f = await room()
      const fetchEvent = vi.spyOn(f.client, 'fetchRoomEvent')

      for (const [code, action, guest, expected] of [
        ['needs_setup', { kind: 'open_setup', app: 'acme', style: 'quiet' }, false, { kind: 'open_setup', app: 'acme' }],
        ['needs_setup', { kind: 'open_bot_dm', app: 'acme', x: 1 }, false, { kind: 'open_bot_dm', app: 'acme' }],
        [
          'needs_intake',
          { kind: 'open_app_route', app: 'acme', route_id: 'intake', badge: 3 },
          false,
          { kind: 'open_app_route', app: 'acme', route_id: 'intake' }
        ],
        ['guest_limit_reached', { kind: 'connect_account', app: 'acme', cta: 'y' }, true, { kind: 'connect_account', app: 'acme' }],
        ['quota_unavailable', { kind: 'retry_later', after_ms: 5000 }, true, { kind: 'retry_later' }],
        ['busy', { kind: 'wait', app: 'acme' }, true, { kind: 'wait' }]
      ] as const) {
        fetchEvent.mockResolvedValue(acmeNotice(code, action, { future_meta: { a: 1 } }) as never)

        await expect(f.sdk.command(acmeEvidence(guest))).resolves.toEqual({
          appId: acme,
          kind: 'notice',
          authenticated: true,
          code,
          action: expected
        })
      }
    })

    it('still refuses a notice that names another app, a kind or route that is not one, or a recovery action for the wrong code', async () => {
      const f = await room()
      const fetchEvent = vi.spyOn(f.client, 'fetchRoomEvent')

      for (const [code, action, guest] of [
        ['needs_setup', { kind: 'open_setup', app: 'moon', style: 'quiet' }, false],
        ['needs_setup', { kind: 'delete_everything', app: 'acme' }, false],
        ['needs_intake', { kind: 'open_app_route', app: 'acme', route_id: 'Bad Route!' }, false],
        ['needs_intake', { kind: 'open_app_route', app: 'acme' }, false],
        ['needs_intake', { kind: 'open_app_route', app: 'acme', route_id: 7 }, false],
        ['busy', { kind: 'retry_later' }, true],
        ['quota_unavailable', { kind: 'wait', after_ms: 1 }, true],
        ['busy', { kind: 'wait', app: 'moon' }, true],
        ['guest_limit_reached', { kind: 'connect_account', app: 'acme', cta: 'y' }, false]
      ] as const) {
        fetchEvent.mockResolvedValue(acmeNotice(code, action, { future_meta: true }) as never)

        await expect(f.sdk.command(acmeEvidence(guest)), `${code} ${JSON.stringify(action)}`).resolves.toBeNull()
      }
    })

    it('believes a reply with fields it does not know, and still reads its turn and parts strictly', async () => {
      const f = await room()
      const fetchEvent = vi.spyOn(f.client, 'fetchRoomEvent')
      const turn = '00000000-0000-4000-8000-5c28b2022dca'

      const reply = (change: Record<string, unknown>) => ({
        type: EventType.RoomMessage,
        room_id: '!acme:test',
        event_id: '$acme-notice',
        sender: acmeBot,
        origin_server_ts: 1,
        content: {
          msgtype: 'm.text',
          body: 'Hello',
          'io.atum.app_bot': { v: 1, app_id: acme, kind: 'reply', turn_id: turn, part: 1, parts: 2, ...change }
        }
      })

      fetchEvent.mockResolvedValue(reply({ future: { a: 1 } }) as never)
      await expect(f.sdk.command(acmeEvidence(false))).resolves.toEqual({
        appId: acme,
        kind: 'reply',
        authenticated: true,
        turnId: turn,
        part: 1,
        parts: 2
      })

      for (const change of [
        { turn_id: 'not-a-uuid' },
        { turn_id: '0192f4a0-7c3b-7d4e-8a1b-2c3d4e5f6a7b' },
        { part: 0 },
        { part: 3 },
        { parts: 5 },
        { part: 1.5 },
        { app_id: moon }
      ]) {
        fetchEvent.mockResolvedValue(reply(change) as never)
        await expect(f.sdk.command(acmeEvidence(false)), JSON.stringify(change)).resolves.toBeNull()
      }
    })
  })
})

describe('bot-api media', () => {
  it('downloads one photo and derives a caption only when body differs from an explicit filename', async () => {
    const f = await sdkFor(owner, client => holdRoom(client, '!moon:test', { members: { [moonBot]: 'join' } }))
    const fetchEvent = vi.spyOn(f.client, 'fetchRoomEvent').mockResolvedValue({
      type: EventType.RoomMessage,
      room_id: '!moon:test',
      event_id: '$photo',
      sender: moonBot,
      origin_server_ts: 1,
      content: {
        msgtype: 'm.image', body: 'A useful caption', filename: 'IMG_1234.PNG', url: 'mxc://matrix.test/photo',
        info: { mimetype: 'image/png', w: 2, h: 3 }
      }
    } as never)
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
    vi.spyOn(f.client.http, 'authedRequest').mockResolvedValue(new Blob([bytes]) as never)

    await expect(f.sdk.command({ kind: 'appBotReadMedia', roomId: '!moon:test', eventId: '$photo' })).resolves.toEqual({
      bytes, mxc: 'mxc://matrix.test/photo', mimeType: 'image/png', width: 2, height: 3,
      caption: 'A useful caption'
    })
    fetchEvent.mockResolvedValue({
      type: EventType.RoomMessage, room_id: '!moon:test', event_id: '$photo', sender: moonBot, origin_server_ts: 1,
      content: { msgtype: 'm.image', body: 'IMG_1234.PNG', filename: 'IMG_1234.PNG', url: 'mxc://matrix.test/photo', info: { mimetype: 'image/png', w: 2, h: 3 } }
    } as never)
    await expect(f.sdk.command({ kind: 'appBotReadMedia', roomId: '!moon:test', eventId: '$photo' })).resolves.not.toHaveProperty('caption')
    fetchEvent.mockResolvedValue({
      type: EventType.RoomMessage, room_id: '!moon:test', event_id: '$photo', sender: moonBot, origin_server_ts: 1,
      content: { msgtype: 'm.image', body: 'IMG_1234.PNG', url: 'mxc://matrix.test/photo', info: { mimetype: 'image/png', w: 2, h: 3 } }
    } as never)
    await expect(f.sdk.command({ kind: 'appBotReadMedia', roomId: '!moon:test', eventId: '$photo' })).resolves.not.toHaveProperty('caption')
    expect(f.client.http.authedRequest).toHaveBeenCalledWith(
      'GET', '/media/download/matrix.test/photo', undefined, undefined,
      { prefix: '/_matrix/client/v1', rawResponseBody: true, localTimeoutMs: expect.any(Number) }
    )
  })

  it('returns Matrix member display names to the app-bot host boundary', async () => {
    const f = await sdkFor(moonBot, client => {
      holdRoom(client, '!moon:test', { members: { [owner]: 'join' } })
      vi.spyOn(client, 'members').mockResolvedValue({
        chunk: [
          { state_key: owner, content: { membership: 'join', displayname: 'Minh' } },
          { state_key: moonBot, content: { membership: 'join', displayname: 'Moon' } }
        ]
      } as never)
    }, 'app-bot')

    await expect(f.sdk.command({ kind: 'appBotMembers', roomId: '!moon:test' })).resolves.toEqual([
      { userId: owner, membership: 'join', displayName: 'Minh' },
      { userId: moonBot, membership: 'join', displayName: 'Moon' }
    ])
  })

  it('renders an encrypted bot-api photo only after pinned evidence and an authenticated media read', async () => {
    const roomId = '!moon:test'
    const eventId = '$encrypted-photo'
    const device = { deviceId: 'MOON_1', ed25519: 'ed25519', curve25519: 'curve25519', retiredAt: null }
    const photoBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
    const encryptedPhoto = Attachment.encrypt(photoBytes)
    const encryptedBytes = new Uint8Array(encryptedPhoto.encryptedData)
    const file = { ...JSON.parse(encryptedPhoto.mediaEncryptionInfo!), url: 'mxc://matrix.test/photo' }
    encryptedPhoto.free()

    const clearContent = {
      msgtype: 'm.image',
      body: 'Inspect this',
      file,
      info: { mimetype: 'image/png', w: 2, h: 3 },
      'io.atum.bot_api': {
        version: 'io.atum.bot_api/1',
        bot_id: moon,
        public_message_id: 42,
        photo: {
          file_ref: 'mref_0123456789abcdef',
          width: 2,
          height: 3,
          mime_type: 'image/png',
          caption: 'Inspect this'
        },
        fallback_text: 'Inspect this'
      }
    }
    const wire = () => ({
      type: EventType.RoomMessageEncrypted,
      room_id: roomId,
      event_id: eventId,
      sender: moonBot,
      origin_server_ts: 1,
      content: {
        algorithm: 'm.megolm.v1.aes-sha2',
        ciphertext: 'fixture',
        device_id: device.deviceId,
        session_id: 'fixture'
      }
    })

    const f = await sdkFor(owner, client => {
      holdRoom(client, roomId, { encrypted: true, members: { [moonBot]: 'join' } })
      vi.mocked(client.getCrypto).mockReturnValue({
        globalBlacklistUnverifiedDevices: false,
        isEncryptionEnabledInRoom: async () => true,
        getEncryptionInfoForEvent: async () => ({ shieldColour: 0, shieldReason: null })
      } as unknown as ReturnType<MatrixClient['getCrypto']>)
    })
    vi.spyOn(f.client, 'fetchRoomEvent').mockImplementation(async () => wire() as never)
    vi.spyOn(f.client, 'decryptEventIfNeeded').mockImplementation(async event => {
      await event.attemptDecryption({
        decryptEvent: async () => ({
          clearEvent: { type: EventType.RoomMessage, content: clearContent },
          senderCurve25519Key: device.curve25519,
          claimedEd25519Key: device.ed25519
        })
      } as unknown as Parameters<MatrixEvent['attemptDecryption']>[0])
    })
    vi.spyOn(f.client.http, 'authedRequest').mockResolvedValue(new Blob([encryptedBytes]) as never)

    const evidence = await f.sdk.command({
      kind: 'appBotDisplayEvidence',
      appId: moon,
      app: 'moon',
      guest: false,
      userId: moonBot,
      roomId,
      eventId,
      devices: [device]
    })
    expect(evidence).toEqual({
      appId: moon,
      kind: 'bot_api',
      authenticated: true,
      botId: moon,
      publicMessageId: 42
    })

    const event = new MatrixEvent(wire() as never)
    await f.client.decryptEventIfNeeded(event)
    const projected = matrixMessage(event, owner, new Set(), f.client.getRoom(roomId)!, false, false)
    expect(projected?.botApi?.photo).toBeDefined()

    const message = { ...projected!, appBot: evidence as MatrixMessage['appBot'] }
    const app = { app_id: moon, bot: { user_id: moonBot } } as AppDescriptor
    const authorized = authorizedBotApi(app, message, true)
    expect(authorized?.photo).toBeDefined()

    const media = await f.sdk.command({ kind: 'appBotReadMedia', roomId, eventId })
    const renderedPhoto = appBotPhotoForRenderer(media)
    expect(renderedPhoto).not.toBeNull()

    render(
      createElement(
        I18nProvider,
        {
          configClient: null,
          initialLocale: 'en',
          children: createElement(MatrixBotApiPhotoView, {
            appId: moon,
            body: message.body,
            caption: authorized!.photo!.caption,
            eventId,
            locale: 'en',
            media: async () => renderedPhoto,
            photo: authorized!.photo!,
            roomId
          })
        }
      )
    )

    const image = await screen.findByRole('img', { name: 'Inspect this' })
    expect(image).toHaveProperty('src', renderedPhoto!.url)
    expect(f.client.http.authedRequest).toHaveBeenCalledWith(
      'GET', '/media/download/matrix.test/photo', undefined, undefined,
      { prefix: '/_matrix/client/v1', rawResponseBody: true, localTimeoutMs: expect.any(Number) }
    )
  })
})

describe('standard threads in the owner window', () => {
  it('projects a historical group thread hit beside the unchanged room timeline', async () => {
    let room!: Room
    const f = await sdkFor(owner, client => { room = holdRoom(client, '!group:test') })
    const event = (eventId: string, ts: number, threadRootId?: string) => new MatrixEvent({
      type: EventType.RoomMessage, room_id: room.roomId, event_id: eventId, sender: owner, origin_server_ts: ts,
      content: { msgtype: 'm.text', body: eventId,
        ...(threadRootId ? { 'm.relates_to': { rel_type: 'm.thread', event_id: threadRootId } } : {}) }
    })
    const root = event('$root', 1)
    const hit = event('$hit', 2, '$root')

    await room.addLiveEvents([root, event('$room-latest', 3)], { addToState: false })
    const thread = room.createThread('$root', root, [], true)
    const context = thread.timelineSet.addTimeline()
    thread.timelineSet.addEventsToTimeline([hit], false, false, context)
    expect(thread.events).not.toContain(hit)

    await f.sdk.command({ kind: 'select', roomId: room.roomId })
    const liveIds = f.latest().messages.map(message => message.id)
    const liveThreads = f.latest().threads

    expect(liveThreads).toMatchObject([{ root: { id: '$root' }, replies: [] }])

    await expect(f.sdk.command({
      kind: 'selectSearchEvent', scope: 'plain', roomId: room.roomId, eventId: '$hit', threadRootId: '$root'
    })).resolves.toBe('$root')
    expect(f.latest().messages.map(message => message.id)).toEqual(liveIds)
    expect(f.latest().threads).toMatchObject([{ root: { id: '$root' }, replies: [{ id: '$hit', thread: true }] }])

    await f.sdk.command({ kind: 'select', roomId: room.roomId })
    expect(f.latest().threads).toEqual(liveThreads)
    expect(f.latest()).not.toHaveProperty('historyFocused')
  })

  it('shows another client’s personal-DM reply inline and acknowledges it only once that transcript is attended', async () => {
    const friend = '@friend:test'
    let room!: Room
    const f = await sdkFor(owner, client => {
      room = holdRoom(client, '!personal-thread:test', { direct: true, members: { [friend]: 'join' } })
    })
    const write = vi.spyOn(f.client, 'setRoomReadMarkersHttpRequest').mockResolvedValue({})
    const root = new MatrixEvent({
      type: EventType.RoomMessage,
      room_id: room.roomId,
      event_id: '$personal-root',
      sender: owner,
      origin_server_ts: 10,
      content: { msgtype: 'm.text', body: 'Where should we meet?' }
    })
    const reply = new MatrixEvent({
      type: EventType.RoomMessage,
      room_id: room.roomId,
      event_id: '$personal-reply',
      sender: friend,
      origin_server_ts: 20,
      content: {
        msgtype: 'm.text',
        body: 'At the cafe.',
        'm.relates_to': {
          rel_type: 'm.thread',
          event_id: '$personal-root',
          is_falling_back: true,
          'm.in_reply_to': { event_id: '$personal-root' }
        }
      }
    })

    await room.addLiveEvents([root, reply], { addToState: false })
    await vi.waitFor(() => expect(room.getThread('$personal-root')?.events.map(event => event.getId())).toEqual([
      '$personal-root',
      '$personal-reply'
    ]))
    expect(room.getLiveTimeline().getEvents().map(event => event.getId())).toEqual(['$personal-root'])

    await f.sdk.command({ kind: 'select', roomId: room.roomId })
    expect(f.latest().messages.map(message => message.id)).toEqual(['$personal-root', '$personal-reply'])
    expect(f.latest().messages[1]).toMatchObject({
      id: '$personal-reply',
      body: 'At the cafe.',
      replyTo: '$personal-root'
    })
    expect(f.latest().messages[1]).not.toHaveProperty('thread')
    expect(f.latest()).not.toHaveProperty('threads')
    expect(write).not.toHaveBeenCalled()

    await expect(f.sdk.command({
      kind: 'selectSearchEvent', scope: 'plain', roomId: room.roomId,
      eventId: '$personal-reply', threadRootId: '$personal-root'
    })).resolves.toBeNull()
    expect(f.latest().messages.map(message => message.id)).toContain('$personal-reply')
    expect(f.latest()).not.toHaveProperty('threads')

    await f.sdk.command({ kind: 'select', roomId: room.roomId })
    await f.sdk.command({ kind: 'attend', roomId: room.roomId })
    await vi.waitFor(() => expect(write).toHaveBeenCalledExactlyOnceWith(
      room.roomId,
      '$personal-reply',
      '$personal-reply',
      undefined
    ))
  })
})

describe('a company channel this person is invited to (OB1)', () => {
  const companyId = '00000000-0000-4000-8000-e8de92db6f7b'
  const channelId = '00000000-0000-4000-8000-a4cf5981107a'
  const manager = '@company-manager:test'
  const channel = (membership: string) => ({
    membership,
    inviter: manager,
    type: MATRIX_COMPANY_CHANNEL_TYPE,
    create: { room_version: MATRIX_COMPANY_CHANNEL_ROOM_VERSION, [MATRIX_COMPANY_CHANNEL_BINDING]: { companyId, channelId } }
  })

  it('reads fresh joined members only from the exact bound channel and fails on a private sibling', async () => {
    const f = await sdkFor(owner, client => { holdRoom(client, '!roster:test', channel('join')) })
    const members = vi.spyOn(f.client, 'members').mockResolvedValue({chunk: [
      {type: EventType.RoomMember, room_id: '!roster:test', state_key: owner,
        content: {membership: 'join', displayname: 'Alice'}},
      {type: EventType.RoomMember, room_id: '!roster:test', state_key: '@invited:test', content: {membership: 'invite'}},
      {type: EventType.RoomMember, room_id: '!private:test', state_key: '@private:test', content: {membership: 'join'}}
    ]} as never)
    expect(await readCompanyAIJoinedMembers(f.client, {companyId, channelId}, () => true))
      .toEqual([{userId: owner, displayName: 'Alice'}])
    expect(members).toHaveBeenCalledWith('!roster:test', 'join')
    await expect(readCompanyAIJoinedMembers(f.client,
      {companyId, channelId: '00000000-0000-4000-8000-551fde9a8877'}, () => true)).rejects.toThrow()
    expect(members).toHaveBeenCalledTimes(1)
  })

  it('gives a stuck Matrix membership read its own five-second deadline', async () => {
    const f = await sdkFor(owner, client => { holdRoom(client, '!roster:test', channel('join')) })
    vi.spyOn(f.client, 'members').mockImplementation(() => new Promise(() => {}))
    vi.useFakeTimers()
    try {
      const read = readCompanyAIJoinedMembers(f.client, {companyId, channelId}, () => true)
      const rejected = expect(read).rejects.toThrow('matrix_roster_timeout')
      await vi.advanceTimersByTimeAsync(5_000)
      await rejected
    } finally { vi.useRealTimers() }
  })

  it('shows a CoS status or answer as one thread on its channel mention after live sync and room reselection', async () => {
    let room!: Room
    const f = await sdkFor(owner, client => {
      room = holdRoom(client, '!cos:test', channel('join'))
    })
    vi.spyOn(f.client, 'fetchRoomEvent').mockImplementation(async (_roomId, eventId) => ({
      type: 'm.room.message', room_id: room.roomId, event_id: eventId, sender: owner,
      origin_server_ts: 1, content: { msgtype: 'm.text', body: '@Chief of Staff hi' }
    }))
    await f.sdk.command({ kind: 'select', roomId: room.roomId })
    const root = new MatrixEvent({ type: EventType.RoomMessage, room_id: room.roomId,
      event_id: '$mention', sender: owner, origin_server_ts: 1,
      content: { msgtype: 'm.text', body: '@Chief of Staff hi' } })
    const reply = new MatrixEvent({ type: EventType.RoomMessage, room_id: room.roomId,
      event_id: '$status', sender: '@cos:test', origin_server_ts: 2,
      content: { msgtype: 'm.text', body: "Company AI couldn't confirm this answer.",
        'm.relates_to': { rel_type: 'm.thread', event_id: '$mention', is_falling_back: true,
          'm.in_reply_to': { event_id: '$mention' } } } })
    await room.addLiveEvents([root, reply], { addToState: false })
    await vi.waitFor(() => expect(room.getThread('$mention')?.events.some(event => event.getId() === '$status')).toBe(true))
    f.client.emit(RoomEvent.Timeline, reply, room, false, false, { liveEvent: true, timeline: room.getLiveTimeline() })
    await f.sdk.command({ kind: 'select', roomId: room.roomId })
    expect(f.latest().messages.map(message => message.id)).toContain('$mention')
    expect(f.latest().messages.map(message => message.id)).not.toContain('$status')
    expect(f.latest().threads).toContainEqual(expect.objectContaining({
      root: expect.objectContaining({ id: '$mention' }), replyCount: 1,
      replies: [expect.objectContaining({ id: '$status', sender: '@cos:test',
        body: "Company AI couldn't confirm this answer.", thread: true })]
    }))
    const question = await readCompanyAIQuestion(f.client, { companyId, channelId,
      threadRootEventId: '$mention', triggerEventId: '$mention' }, '@cos:test')
    expect(question.history).toContainEqual({role: 'assistant', text: "Company AI couldn't confirm this answer."})

  })

  it('keeps CoS intake on both a channel mention and its in-thread follow-up when SDK threads are on', async () => {
    const cos = '@cos:test'
    let room!: Room
    const f = await sdkFor(cos, client => {
      room = holdRoom(client, '!cos-watch:test', channel('join'))
    })
    const mention = new MatrixEvent({
      type: EventType.RoomMessage,
      room_id: room.roomId,
      event_id: '$m1',
      sender: owner,
      origin_server_ts: 1,
      content: { msgtype: 'm.text', body: '@Chief of Staff hi', 'm.mentions': { user_ids: [cos] } }
    })
    const followUp = new MatrixEvent({
      type: EventType.RoomMessage,
      room_id: room.roomId,
      event_id: '$f1',
      sender: owner,
      origin_server_ts: 2,
      content: {
        msgtype: 'm.text',
        body: '@Chief of Staff and then?',
        'm.mentions': { user_ids: [cos] },
        'm.relates_to': {
          rel_type: 'm.thread',
          event_id: '$m1',
          is_falling_back: true,
          'm.in_reply_to': { event_id: '$m1' }
        }
      }
    })

    await room.addLiveEvents([mention, followUp], { addToState: false })
    await vi.waitFor(() => expect(room.getThread('$m1')?.events.some(event => event.getId() === '$f1')).toBe(true))
    expect(room.getLiveTimeline().getEvents().map(event => event.getId())).toContain('$m1')
    expect(room.getLiveTimeline().getEvents().map(event => event.getId())).not.toContain('$f1')
    vi.spyOn(f.client,'createMessagesRequest').mockResolvedValue({start:'seed-token',end:'next-token',
      chunk:[mention.getEffectiveEvent(),followUp.getEffectiveEvent()]} as never)

    await expect(f.sdk.command({kind:'companyAIWatch',companyId,agentUserId:cos,
      checkpoint:{positions:[{roomId:room.roomId,token:'seed-token'}]},catchupAfterMs:0})).resolves.toMatchObject({
      schemaVersion: 2,
      hints: [
        {roomId:room.roomId,eventId:'$m1',atMs:1},
        {roomId:room.roomId,eventId:'$f1',atMs:2}
      ],
      checkpoint:{positions:[{roomId:room.roomId,token:'next-token',liveEventId:'$m1',draining:true}],nextRoomId:null}
    })
  })

  it('projects a server-supported CoS reply through the SDK production thread fetch path', async () => {
    const previousSupport = Thread.hasServerSideSupport
    const previousRelatedBySenders = FILTER_RELATED_BY_SENDERS.name
    const previousRelatedByRelTypes = FILTER_RELATED_BY_REL_TYPES.name
    const previousThreadRelation = THREAD_RELATION_TYPE.name
    Thread.setServerSideSupport(FeatureSupport.Stable)

    try {
      let room!: Room
      const f = await sdkFor(owner, client => {
        room = holdRoom(client, '!cos-server-thread:test', channel('join'))
      })
      const rootWire = {
        type: EventType.RoomMessage,
        room_id: room.roomId,
        event_id: '$server-mention',
        sender: owner,
        origin_server_ts: 10,
        unsigned: {},
        content: { msgtype: 'm.text', body: '@Chief of Staff hi' }
      }
      const replyWire = {
        type: EventType.RoomMessage,
        room_id: room.roomId,
        event_id: '$server-reply',
        sender: '@cos:test',
        origin_server_ts: 20,
        unsigned: {},
        content: {
          msgtype: 'm.text',
          body: 'Here is the answer.',
          'm.relates_to': {
            rel_type: 'm.thread',
            event_id: '$server-mention',
            is_falling_back: true,
            'm.in_reply_to': { event_id: '$server-mention' }
          }
        }
      }
      const fetchRoot = vi.spyOn(f.client, 'fetchRoomEvent').mockResolvedValue(rootWire)
      const fetchRelations = vi.spyOn(f.client, 'fetchRelations').mockResolvedValue({ chunk: [replyWire] })
      vi.spyOn(f.client, 'getOrCreateFilter').mockResolvedValue('thread-filter')

      await room.addLiveEvents([new MatrixEvent(rootWire), new MatrixEvent(replyWire)], { addToState: false })
      await vi.waitFor(() => expect(room.getThread('$server-mention')?.initialEventsFetched).toBe(true))
      await f.sdk.command({ kind: 'select', roomId: room.roomId })

      expect(fetchRoot).toHaveBeenCalledWith(room.roomId, '$server-mention')
      expect(fetchRelations).toHaveBeenCalled()
      expect(f.latest().threads).toContainEqual(expect.objectContaining({
        root: expect.objectContaining({ id: '$server-mention' }),
        replyCount: 1,
        replies: [expect.objectContaining({ id: '$server-reply', body: 'Here is the answer.', thread: true })]
      }))
    } finally {
      Thread.setServerSideSupport(previousSupport)
      FILTER_RELATED_BY_SENDERS.setPreferUnstable(previousRelatedBySenders === FILTER_RELATED_BY_SENDERS.unstable)
      FILTER_RELATED_BY_REL_TYPES.setPreferUnstable(previousRelatedByRelTypes === FILTER_RELATED_BY_REL_TYPES.unstable)
      THREAD_RELATION_TYPE.setPreferUnstable(previousThreadRelation === THREAD_RELATION_TYPE.unstable)
    }
  })

  it('updates a channel root’s thread line live (count, repliers, last reply, unread) on the Stable server path', async () => {
    const previousSupport = Thread.hasServerSideSupport
    const previousRelatedBySenders = FILTER_RELATED_BY_SENDERS.name
    const previousRelatedByRelTypes = FILTER_RELATED_BY_REL_TYPES.name
    const previousThreadRelation = THREAD_RELATION_TYPE.name
    Thread.setServerSideSupport(FeatureSupport.Stable)

    try {
      let room!: Room
      const f = await sdkFor(owner, client => {
        room = holdRoom(client, '!cos-live-line:test', channel('join'))
      })
      const wire = (eventId: string, sender: string, ts: number, body: string, threaded: boolean) => ({
        type: EventType.RoomMessage,
        room_id: room.roomId,
        event_id: eventId,
        sender,
        origin_server_ts: ts,
        unsigned: {},
        content: {
          msgtype: 'm.text',
          body,
          ...(threaded
            ? { 'm.relates_to': { rel_type: 'm.thread', event_id: '$line-root', is_falling_back: true,
                'm.in_reply_to': { event_id: '$line-root' } } }
            : {})
        }
      })
      const rootWire = wire('$line-root', owner, 10, '@Chief of Staff any project updates?', false)
      const cosWire = wire('$line-cos', '@cos:test', 20, 'No project updates yet.', true)
      const ownWire = wire('$line-own', owner, 30, 'Thanks, check again tomorrow.', true)
      const serverReplies: Array<typeof cosWire> = [cosWire]
      vi.spyOn(f.client, 'fetchRoomEvent').mockResolvedValue(rootWire)
      vi.spyOn(f.client, 'fetchRelations').mockImplementation(async () => ({ chunk: [...serverReplies].reverse() }))
      vi.spyOn(f.client, 'getOrCreateFilter').mockResolvedValue('thread-filter')
      const receipt = vi.spyOn(f.client, 'sendReadReceipt').mockResolvedValue({})

      await f.sdk.command({ kind: 'select', roomId: room.roomId })
      await room.addLiveEvents([new MatrixEvent(rootWire), new MatrixEvent(cosWire)], { addToState: false })
      await vi.waitFor(() => expect(room.getThread('$line-root')?.initialEventsFetched).toBe(true))

      // The CoS answer is a line under the root, never its own channel row.
      await vi.waitFor(() => expect(f.latest().threads).toContainEqual(expect.objectContaining({
        root: expect.objectContaining({ id: '$line-root' }),
        replyCount: 1,
        lastActivityAt: 20,
        replies: [expect.objectContaining({ id: '$line-cos', sender: '@cos:test', thread: true })]
      })))
      expect(f.latest().messages.map(message => message.id)).toEqual(['$line-root'])

      // A new reply arrives over sync: no manual re-emit, the projection republishes by itself.
      serverReplies.push(ownWire)
      await room.addLiveEvents([new MatrixEvent(ownWire)], { addToState: false })
      await vi.waitFor(() => expect(f.latest().threads?.find(thread => thread.root.id === '$line-root')).toMatchObject({
        replyCount: 2,
        lastActivityAt: 30,
        participantIds: [owner, '@cos:test']
      }))
      expect(f.latest().threads?.find(thread => thread.root.id === '$line-root')?.replies.map(reply => reply.sender))
        .toEqual(['@cos:test', owner])
      expect(f.latest().messages.map(message => message.id)).toEqual(['$line-root'])

      // Unread thread replies mark the line; reading the thread clears it.
      room.setThreadUnreadNotificationCount('$line-root', NotificationCountType.Total, 1)
      await vi.waitFor(() => expect(f.latest().threads?.find(thread => thread.root.id === '$line-root')?.unread).toBe(true))
      await f.sdk.command({ kind: 'threadRead', roomId: room.roomId, rootId: '$line-root' })
      expect(receipt.mock.calls.map(([event, type]) => [event?.getId(), type])).toEqual([['$line-own', 'm.read.private']])
      await vi.waitFor(() => expect(f.latest().threads?.find(thread => thread.root.id === '$line-root')?.unread).toBe(false))
    } finally {
      Thread.setServerSideSupport(previousSupport)
      FILTER_RELATED_BY_SENDERS.setPreferUnstable(previousRelatedBySenders === FILTER_RELATED_BY_SENDERS.unstable)
      FILTER_RELATED_BY_REL_TYPES.setPreferUnstable(previousRelatedByRelTypes === FILTER_RELATED_BY_REL_TYPES.unstable)
      THREAD_RELATION_TYPE.setPreferUnstable(previousThreadRelation === THREAD_RELATION_TYPE.unstable)
    }
  })

  it('keeps a legacy tagged Atum answer visible while SDK standard threads are enabled', async () => {
    let room!: Room
    const f = await sdkFor(owner, client => { room = holdRoom(client, '!legacy:test') })
    const root = new MatrixEvent({ type: EventType.RoomMessage, room_id: room.roomId,
      event_id: '$question', sender: owner, origin_server_ts: 1,
      content: { msgtype: 'm.text', body: 'hello' } })
    const reply = new MatrixEvent({ type: EventType.RoomMessage, room_id: room.roomId,
      event_id: '$old-answer', sender: '@agent:test', origin_server_ts: 2,
      content: { msgtype: 'm.text', body: 'older answer', 'io.atum.result': { invocation: 'old', transaction: 'old' },
        'm.relates_to': { rel_type: 'm.thread', event_id: '$question',
          'm.in_reply_to': { event_id: '$question' } } } })
    await room.addLiveEvents([root, reply], { addToState: false })
    await vi.waitFor(() => expect(room.getThread('$question')?.events.some(event => event.getId() === '$old-answer')).toBe(true))
    await f.sdk.command({ kind: 'select', roomId: room.roomId })
    expect(f.latest().messages).toContainEqual(expect.objectContaining({ id: '$old-answer', body: 'older answer' }))
  })

  it('is listed as that company’s channel while invited, accepts the invitation, and opens', async () => {
    const f = await sdkFor(owner, client => {
      holdRoom(client, '!chung:test', channel('invite'))
    })

    expect(f.latest().rooms.find(room => room.id === '!chung:test')).toMatchObject({
      membership: 'invite',
      roomType: MATRIX_COMPANY_CHANNEL_TYPE,
      companyChannel: { companyId, channelId }
    })

    await expect(f.sdk.command({ kind: 'join', roomId: '!chung:test' })).resolves.toBeNull()
    expect(f.join).toHaveBeenCalledWith('!chung:test')
    await expect(f.sdk.command({ kind: 'select', roomId: '!chung:test' })).resolves.toBeNull()
    expect(f.latest()).toMatchObject({ roomId: '!chung:test', destination: { kind: 'room', roomId: '!chung:test' } })
  })

  it('opens a joined channel with a message still sending under chronological pending-event ordering', async () => {
    let chung!: Room
    const f = await sdkFor(owner, client => {
      chung = holdRoom(client, '!chung:test', channel('join'))
    })
    // Chronological ordering (the client's default) keeps local echoes in the live timeline, where
    // Room.getPendingEvents() throws; nothing on the open path may ask for it.
    expect(() => chung.getPendingEvents()).toThrow(/chronological/)
    const echo = new MatrixEvent({
      type: EventType.RoomMessage, room_id: chung.roomId, sender: owner, content: { msgtype: 'm.text', body: 'Chào cả nhà' }
    })
    echo.setTxnId('txn-1')
    echo.setStatus(EventStatus.SENDING)
    chung.addPendingEvent(echo, 'txn-1')

    await expect(f.sdk.command({ kind: 'select', roomId: '!chung:test' })).resolves.toBeNull()
    expect(f.latest().roomId).toBe('!chung:test')
    expect(f.latest().messages.map(message => message.body)).toContain('Chào cả nhà')
  })

  it('keeps the create-event manager out of channel members, counts and presence', async () => {
    const human = '@linh:test'
    const f = await sdkFor(owner, client => {
      holdRoom(client, '!chung:test', {
        ...channel('join'),
        members: { [human]: 'join', [manager]: 'join' }
      })

      for (const [userId, displayname] of [[human, 'Linh'], [manager, 'Atum Team Space']] as const) {
        const user = new User(userId)
        user.setPresenceEvent(new MatrixEvent({
          type: EventType.Presence,
          sender: userId,
          content: { presence: 'online', displayname }
        }))
        client.store.storeUser(user)
      }
    })

    const projected = f.latest().rooms.find(room => room.id === '!chung:test')!
    expect(projected.companyChannel).toEqual({ companyId, channelId, managerUserId: manager })
    expect(projected.participants?.map(member => member.userId)).toEqual([owner, human])
    expect(f.latest().presence?.users.map(user => user.userId)).toContain(human)
    expect(f.latest().presence?.users.map(user => user.userId)).not.toContain(manager)

    await f.sdk.command({ kind: 'select', roomId: '!chung:test' })
    expect(f.latest().members?.map(member => member.userId)).toEqual([owner, human])
  })
})

it('deletes a personal chat with one leave then forget and refreshes the roster', async () => {
  const id = '!delete:test'
  const f = await sdkFor(owner, client => holdRoom(client, id))
  const leave = vi.spyOn(f.client, 'leave').mockImplementation(async () => {
    f.client.getRoom(id)!.updateMyMembership('leave')
    return {}
  })
  const forget = vi.spyOn(f.client, 'forget').mockImplementation(async () => {
    f.client.store.removeRoom(id)
    return {}
  })
  await f.sdk.command({ kind: 'select', roomId: id })
  await f.sdk.command({ kind: 'forget', roomId: id })
  expect(leave).toHaveBeenCalledExactlyOnceWith(id)
  expect(forget).toHaveBeenCalledExactlyOnceWith(id, true)
  expect(leave.mock.invocationCallOrder[0]).toBeLessThan(forget.mock.invocationCallOrder[0]!)
  expect(f.latest().rooms.some(room => room.id === id)).toBe(false)
  expect(f.latest().roomId).toBeNull()
})

describe('a group’s shared name and topic', () => {
  /** A joined people group whose power levels give `ownerPower` against the state default of 50. */
  function holdGroup(client: MatrixClient, id: string, ownerPower: number, options: RoomOptions = {}) {
    const room = holdRoom(client, id, { members: { '@bob:test': 'join' }, ...options })
    room.currentState.setStateEvents([
      new MatrixEvent({
        type: EventType.RoomPowerLevels,
        state_key: '',
        room_id: id,
        sender: '@bob:test',
        content: { users: { [owner]: ownerPower, '@bob:test': 100 }, users_default: 0, state_default: 50 }
      }),
      new MatrixEvent({ type: EventType.RoomName, state_key: '', room_id: id, sender: '@bob:test', content: { name: 'Friends' } }),
      new MatrixEvent({
        type: EventType.RoomTopic,
        state_key: '',
        room_id: id,
        sender: '@bob:test',
        content: { topic: '  Plans\nfor   Saturday ' }
      })
    ])
    // Sync recalculates the room's name from its state; the fixture does as sync would.
    room.recalculate()

    return room
  }

  it('projects the topic and whether this account may change name and topic', async () => {
    const f = await sdkFor(owner, client => {
      holdGroup(client, '!admin:test', 100)
      holdGroup(client, '!member:test', 0)
    })

    await vi.waitFor(() => expect(f.latest().rooms.length).toBeGreaterThanOrEqual(2))
    const rooms = new Map(f.latest().rooms.map(room => [room.id, room]))
    expect(rooms.get('!admin:test')).toMatchObject({ name: 'Friends', topic: 'Plans for Saturday', canName: true, canTopic: true })
    expect(rooms.get('!member:test')).toMatchObject({ name: 'Friends', topic: 'Plans for Saturday' })
    expect(rooms.get('!member:test')).not.toHaveProperty('canName')
    expect(rooms.get('!member:test')).not.toHaveProperty('canTopic')
  })

  it('follows a new name and topic from sync into the projection', async () => {
    let room: Room

    const f = await sdkFor(owner, client => {
      room = holdGroup(client, '!group:test', 0)
    })

    const renamed = [
      new MatrixEvent({ type: EventType.RoomName, state_key: '', room_id: '!group:test', sender: '@bob:test', content: { name: 'Weekend trip' } }),
      new MatrixEvent({ type: EventType.RoomTopic, state_key: '', room_id: '!group:test', sender: '@bob:test', content: { topic: '' } })
    ]

    room!.currentState.setStateEvents(renamed)
    room!.recalculate()
    f.client.emit(RoomStateEvent.Events, renamed[1]!, room!.currentState, null)

    await vi.waitFor(() =>
      expect(f.latest().rooms.find(value => value.id === '!group:test')).toMatchObject({ name: 'Weekend trip' })
    )
    // An empty topic is no topic.
    expect(f.latest().rooms.find(value => value.id === '!group:test')).not.toHaveProperty('topic')
  })

  it('sends the standard room name and topic, and drops your private name that would hide the new one', async () => {
    const f = await sdkFor(owner, client => {
      const room = holdGroup(client, '!group:test', 100)
      room.addAccountData([new MatrixEvent({ type: 'io.atum.title', content: { title: 'Mine' } })])
    })

    const name = vi.spyOn(f.client, 'setRoomName').mockResolvedValue({ event_id: '$name' })
    const topic = vi.spyOn(f.client, 'setRoomTopic').mockResolvedValue({ event_id: '$topic' })
    const accountData = vi.spyOn(f.client, 'setRoomAccountData').mockResolvedValue({})

    await expect(f.sdk.command({ kind: 'groupName', roomId: '!group:test', name: 'Weekend trip' })).resolves.toBeNull()
    expect(name).toHaveBeenCalledExactlyOnceWith('!group:test', 'Weekend trip')
    expect(accountData).toHaveBeenCalledExactlyOnceWith('!group:test', 'io.atum.title', {})

    await expect(f.sdk.command({ kind: 'groupTopic', roomId: '!group:test', topic: '' })).resolves.toBeNull()
    expect(topic).toHaveBeenCalledExactlyOnceWith('!group:test', '')
    expect(accountData).toHaveBeenCalledOnce()
  })

  it('refuses a room whose power levels do not allow it, and every chat that is not a personal group', async () => {
    const f = await sdkFor(owner, client => {
      holdGroup(client, '!member:test', 0)
      holdGroup(client, '!assistant:test', 100, { type: 'io.atum.assistant' })
      holdGroup(client, '!dm:test', 100)
      holdGroup(client, '!left:test', 100, { membership: 'leave' })
      client.store.storeAccountDataEvents([
        new MatrixEvent({ type: EventType.Direct, content: { '@bob:test': ['!dm:test'] } })
      ])
    })

    const name = vi.spyOn(f.client, 'setRoomName').mockResolvedValue({ event_id: '$name' })
    const topic = vi.spyOn(f.client, 'setRoomTopic').mockResolvedValue({ event_id: '$topic' })

    for (const roomId of ['!member:test', '!assistant:test', '!dm:test', '!left:test', '!missing:test']) {
      await expect(f.sdk.command({ kind: 'groupName', roomId, name: 'Trip' })).rejects.toThrow(
        'matrix_group_details_unavailable'
      )
      await expect(f.sdk.command({ kind: 'groupTopic', roomId, topic: 'Trip' })).rejects.toThrow(
        'matrix_group_details_unavailable'
      )
    }

    expect(name).not.toHaveBeenCalled()
    expect(topic).not.toHaveBeenCalled()
  })
})

describe('an official bot’s read receipt and chips signal', () => {
  const bot = (prepare: (client: MatrixClient) => void = () => {}) => sdkFor(moonBot, prepare, 'app-bot')

  const raw = (eventId: string, ts: number, roomId = '!dm:test') => ({
    type: EventType.RoomMessage,
    room_id: roomId,
    event_id: eventId,
    sender: owner,
    origin_server_ts: ts,
    content: { msgtype: 'm.text', body: 'xin chào' }
  })

  /** The server's events by id, as `GET /rooms/{room}/event/{event}` answers. */
  const serve = (client: MatrixClient, events: Array<ReturnType<typeof raw>>) =>
    vi.spyOn(client, 'fetchRoomEvent').mockImplementation(async (roomId, eventId) => {
      const found = events.find(event => event.event_id === eventId && event.room_id === roomId)

      if (!found) {
        throw new MatrixError({ errcode: 'M_NOT_FOUND', error: 'Event not found' }, 404)
      }

      return found as never
    })

  const botReceipt = (room: Room, eventId: string) =>
    room.addReceipt(new MatrixEvent({
      type: 'm.receipt',
      room_id: room.roomId,
      content: { [eventId]: { 'm.read': { [moonBot]: { ts: 1 } } } }
    }))

  describe('appBotRead', () => {
    it('is refused outside an app-bot session', async () => {
      const f = await sdkFor(owner, client => holdRoom(client, '!dm:test'))
      const http = vi.spyOn(f.client.http, 'authedRequest').mockResolvedValue({} as never)

      await expect(f.sdk.command({ kind: 'appBotRead', roomId: '!dm:test', eventId: '$message' })).rejects.toThrow(
        'matrix_app_bot_mode_required'
      )
      expect(http).not.toHaveBeenCalled()
    })

    it('refuses malformed ids, a room it has not joined, and an event of another room', async () => {
      const f = await bot(client => {
        holdRoom(client, '!dm:test')
        holdRoom(client, '!invite:test', { membership: 'invite', inviter: owner })
        holdRoom(client, '!other:test')
      })

      serve(f.client, [raw('$message', 2_000), raw('$elsewhere', 2_000, '!other:test')])
      const http = vi.spyOn(f.client.http, 'authedRequest').mockResolvedValue({} as never)

      for (const [roomId, eventId] of [['dm:test', '$message'], ['!dm', '$message'], ['!dm:test', 'message'], ['!dm:test', '$a b'], ['!dm:test', '$']]) {
        await expect(f.sdk.command({ kind: 'appBotRead', roomId: roomId!, eventId: eventId! })).rejects.toThrow(
          'matrix_app_bot_read_invalid'
        )
      }

      for (const roomId of ['!invite:test', '!missing:test']) {
        await expect(f.sdk.command({ kind: 'appBotRead', roomId, eventId: '$message' })).rejects.toThrow(
          'matrix_app_bot_read_not_joined'
        )
      }

      await expect(f.sdk.command({ kind: 'appBotRead', roomId: '!dm:test', eventId: '$elsewhere' })).rejects.toThrow(
        'matrix_app_bot_read_event_not_found'
      )
      expect(http).not.toHaveBeenCalled()
    })

    it('refuses an event the server places in another room than the one named', async () => {
      const f = await bot(client => holdRoom(client, '!dm:test'))
      vi.spyOn(f.client, 'fetchRoomEvent').mockResolvedValue(raw('$message', 2_000, '!other:test') as never)
      const http = vi.spyOn(f.client.http, 'authedRequest').mockResolvedValue({} as never)

      await expect(f.sdk.command({ kind: 'appBotRead', roomId: '!dm:test', eventId: '$message' })).rejects.toThrow(
        'matrix_app_bot_read_event_not_found'
      )
      expect(http).not.toHaveBeenCalled()
    })

    it('sends one public, unthreaded m.read on exactly that event, with nothing in the live timeline', async () => {
      const f = await bot(client => holdRoom(client, '!dm:test'))
      serve(f.client, [raw('$message', 2_000)])
      expect(f.client.getRoom('!dm:test')!.getLiveTimeline().getEvents()).toHaveLength(0)
      const http = vi.spyOn(f.client.http, 'authedRequest').mockResolvedValue({} as never)
      const accountData = vi.spyOn(f.client, 'setRoomAccountData')
      const readMarkers = vi.spyOn(f.client, 'setRoomReadMarkersHttpRequest')
      const receipt = vi.spyOn(f.client, 'sendReceipt')

      await expect(f.sdk.command({ kind: 'appBotRead', roomId: '!dm:test', eventId: '$message' })).resolves.toBe('$message')

      expect(http.mock.calls).toEqual([
        ['POST', '/rooms/!dm%3Atest/receipt/m.read/%24message', undefined, {}, { prefix: '/_matrix/client/v3' }]
      ])
      expect(accountData).not.toHaveBeenCalled()
      expect(f.client.setAccountDataRaw).not.toHaveBeenCalled()
      expect(readMarkers).not.toHaveBeenCalled()
      expect(receipt).not.toHaveBeenCalled()
    })

    it('sends nothing for the exact event its receipt names, and leaves an older one to the server', async () => {
      let room!: Room

      const f = await bot(client => {
        room = holdRoom(client, '!dm:test')
      })

      serve(f.client, [raw('$older', 1_000), raw('$current', 2_000), raw('$newer', 3_000)])
      botReceipt(room, '$current')
      const http = vi.spyOn(f.client.http, 'authedRequest').mockResolvedValue({} as never)

      await expect(f.sdk.command({ kind: 'appBotRead', roomId: '!dm:test', eventId: '$current' })).resolves.toBe('$current')
      expect(http).not.toHaveBeenCalled()

      // The homeserver keeps unthreaded receipts monotonic: an older one is sent and ignored there.
      await expect(f.sdk.command({ kind: 'appBotRead', roomId: '!dm:test', eventId: '$older' })).resolves.toBe('$older')
      await expect(f.sdk.command({ kind: 'appBotRead', roomId: '!dm:test', eventId: '$newer' })).resolves.toBe('$newer')
      // Just sent, before its sync echo: the same event again is nothing to send.
      await expect(f.sdk.command({ kind: 'appBotRead', roomId: '!dm:test', eventId: '$newer' })).resolves.toBe('$newer')
      expect(http.mock.calls.map(call => call[1])).toEqual([
        '/rooms/!dm%3Atest/receipt/m.read/%24older',
        '/rooms/!dm%3Atest/receipt/m.read/%24newer'
      ])
    })

    it('reports a refused receipt with a closed code', async () => {
      const f = await bot(client => holdRoom(client, '!dm:test'))
      serve(f.client, [raw('$message', 2_000)])
      vi.spyOn(f.client.http, 'authedRequest').mockRejectedValue(new MatrixError({ errcode: 'M_FORBIDDEN' }, 403))

      await expect(f.sdk.command({ kind: 'appBotRead', roomId: '!dm:test', eventId: '$message' })).rejects.toThrow(
        'matrix_app_bot_read_not_joined'
      )
    })
  })

  describe('appBotChipsSignal', () => {
    const request = (patch: Record<string, unknown> = {}) =>
      ({ kind: 'appBotChipsSignal', roomId: '!dm:test', revision: 7, ...patch }) as never

    const STATE = '/rooms/!dm%3Atest/state/m.room.encryption/'

    /** The homeserver: its answer for the room's encryption state, and the raw send. */
    const homeserver = (client: MatrixClient, encryption: () => Promise<unknown>) => {
      const sendEvent = vi.spyOn(client, 'sendEvent').mockResolvedValue({ event_id: '$wrong-path' })

      const http = vi.spyOn(client.http, 'authedRequest').mockImplementation(async (method, path) => {
        if (method === 'GET' && path.includes('/state/m.room.encryption/')) {
          return encryption() as never
        }

        if (method === 'PUT' && path.includes('/send/io.atum.chat_chips/')) {
          return { event_id: '$signal' } as never
        }

        throw new Error(`unexpected ${method} ${path}`)
      })

      return { http, sendEvent, sends: () => http.mock.calls.filter(call => call[0] === 'PUT') }
    }

    const plainOnServer = () => Promise.reject(new MatrixError({ errcode: 'M_NOT_FOUND', error: 'not found' }, 404))

    it('is refused outside an app-bot session', async () => {
      const f = await sdkFor(owner, client => holdRoom(client, '!dm:test'))
      const server = homeserver(f.client, plainOnServer)

      await expect(f.sdk.command(request())).rejects.toThrow('matrix_app_bot_mode_required')
      expect(server.http).not.toHaveBeenCalled()
    })

    it('refuses a bad room id, a bad revision, or any extra field', async () => {
      const f = await bot(client => holdRoom(client, '!dm:test'))
      const server = homeserver(f.client, plainOnServer)

      for (const patch of [
        { roomId: 'dm:test' },
        { roomId: '!dm' },
        { revision: 0 },
        { revision: -1 },
        { revision: 1.5 },
        { revision: 2_147_483_648 },
        { revision: '7' },
        { revision: undefined },
        { content: { revision: 7 } },
        { body: 'hi' },
        { msgtype: 'm.notice' }
      ]) {
        await expect(f.sdk.command(request(patch))).rejects.toThrow('matrix_app_bot_chips_signal_invalid')
      }

      expect(server.http).not.toHaveBeenCalled()
    })

    it('asks the homeserver, then PUTs exactly one plain io.atum.chat_chips event with exactly { revision }', async () => {
      const f = await bot(client => holdRoom(client, '!dm:test'))
      const server = homeserver(f.client, plainOnServer)
      const state = vi.spyOn(f.client, 'sendStateEvent')

      await expect(f.sdk.command(request({ revision: 2_147_483_647 }))).resolves.toBe('$signal')

      expect(server.http.mock.calls.map(call => call[0])).toEqual(['GET', 'PUT'])
      expect(server.http.mock.calls[0]![1]).toBe(STATE)
      expect(server.sends()).toHaveLength(1)
      expect(server.sends()[0]![1]).toMatch(/^\/rooms\/!dm%3Atest\/send\/io\.atum\.chat_chips\/[^/]+$/u)
      expect(server.sends()[0]![3]).toEqual({ revision: 2_147_483_647 })
      expect(Object.keys(server.sends()[0]![3] as object)).toEqual(['revision'])
      expect(server.sendEvent).not.toHaveBeenCalled()
      expect(state).not.toHaveBeenCalled()
    })

    it('refuses when the homeserver says the room is encrypted although this client still sees it plain', async () => {
      const f = await bot(client => holdRoom(client, '!dm:test'))
      const server = homeserver(f.client, async () => ({ algorithm: 'm.megolm.v1.aes-sha2' }))

      await expect(f.sdk.command(request())).rejects.toThrow('matrix_app_bot_signal_encrypted')
      expect(server.sends()).toHaveLength(0)
      expect(server.sendEvent).not.toHaveBeenCalled()
    })

    it('refuses when the homeserver cannot say: another error, or no answer in time', async () => {
      const f = await bot(client => holdRoom(client, '!dm:test'))
      let answer: () => Promise<unknown> = () => Promise.reject(new MatrixError({ errcode: 'M_FORBIDDEN' }, 403))
      const server = homeserver(f.client, () => answer())

      await expect(f.sdk.command(request())).rejects.toThrow('matrix_app_bot_chips_signal_unavailable')
      answer = () => Promise.reject(new MatrixError({ errcode: 'M_UNKNOWN' }, 500))
      await expect(f.sdk.command(request())).rejects.toThrow('matrix_app_bot_chips_signal_unavailable')
      // The client's own local timeout, as `localTimeoutMs` raises it.
      answer = () => Promise.reject(new Error('timeout'))
      await expect(f.sdk.command(request())).rejects.toThrow('matrix_app_bot_chips_signal_unavailable')
      // A 404 that is not M_NOT_FOUND (an endpoint the server does not have) is not "plain".
      answer = () => Promise.reject(new MatrixError({ errcode: 'M_UNRECOGNIZED' }, 404))
      await expect(f.sdk.command(request())).rejects.toThrow('matrix_app_bot_chips_signal_unavailable')

      expect(server.http.mock.calls.every(call => call[0] === 'GET')).toBe(true)
      expect(server.http.mock.calls.every(call => (call[4] as { localTimeoutMs?: number }).localTimeoutMs === 5_000)).toBe(true)
      expect(server.sends()).toHaveLength(0)
    })

    it('refuses an encrypted room, or one whose encryption the crypto store has not answered, without asking the server', async () => {
      const f = await bot(client => {
        holdRoom(client, '!old:test', { encrypted: true })
        // No encryption state synced yet, but the crypto store knows it is encrypted.
        holdRoom(client, '!lag:test')
        // The crypto store never answers in time.
        holdRoom(client, '!unknown:test')
        vi.mocked(client.getCrypto).mockReturnValue({
          globalBlacklistUnverifiedDevices: false,
          isEncryptionEnabledInRoom: (roomId: string) =>
            roomId === '!unknown:test' ? new Promise<boolean>(() => {}) : Promise.resolve(roomId === '!lag:test')
        } as unknown as ReturnType<MatrixClient['getCrypto']>)
      })

      const server = homeserver(f.client, plainOnServer)

      await expect(f.sdk.command(request({ roomId: '!old:test' }))).rejects.toThrow('matrix_app_bot_signal_encrypted')
      await expect(f.sdk.command(request({ roomId: '!lag:test' }))).rejects.toThrow('matrix_app_bot_signal_encrypted')

      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

      try {
        const unknown = f.sdk.command(request({ roomId: '!unknown:test' }))
        const refused = expect(unknown).rejects.toThrow('matrix_app_bot_signal_encrypted')
        await vi.advanceTimersByTimeAsync(PLAIN_ANSWER_MS)
        await refused
      } finally {
        vi.useRealTimers()
      }

      expect(server.http).not.toHaveBeenCalled()
      expect(server.sendEvent).not.toHaveBeenCalled()
    })

    it('refuses a room it has not joined and reports a refused send with a closed code', async () => {
      const f = await bot(client => {
        holdRoom(client, '!dm:test')
        holdRoom(client, '!invite:test', { membership: 'invite', inviter: owner })
      })

      const http = vi.spyOn(f.client.http, 'authedRequest').mockImplementation(async method => {
        throw method === 'GET'
          ? new MatrixError({ errcode: 'M_NOT_FOUND' }, 404)
          : new MatrixError({ errcode: 'M_FORBIDDEN' }, 403)
      })

      await expect(f.sdk.command(request({ roomId: '!invite:test' }))).rejects.toThrow('matrix_app_bot_chips_signal_not_joined')
      expect(http).not.toHaveBeenCalled()
      await expect(f.sdk.command(request())).rejects.toThrow('matrix_app_bot_chips_signal_forbidden')
      expect(http.mock.calls.map(call => call[0])).toEqual(['GET', 'PUT'])
    })
  })

  describe('the person’s chat and the chips signal', () => {
    const signal = (eventId: string, sender: string, content: Record<string, unknown>, ts = 3_000) =>
      new MatrixEvent({ type: 'io.atum.chat_chips', room_id: '!moon:test', event_id: eventId, sender, origin_server_ts: ts, content })

    const botChat = (client: MatrixClient) => {
      const room = holdRoom(client, '!moon:test', { members: { [moonBot]: 'join' } })
      room.currentState.setStateEvents([
        new MatrixEvent({
          type: APP_BOT_DM_MARKER, state_key: '', room_id: room.roomId, sender: owner,
          content: { v: 1, app_id: moon, bot_user_id: moonBot }
        })
      ])

      return room
    }

    const projected = (f: Awaited<ReturnType<typeof sdkFor>>) => f.latest().rooms.find(room => room.id === '!moon:test')

    it('projects the highest plain revision the declared bot sent, and nothing from anyone else', async () => {
      let room!: Room

      const f = await sdkFor(owner, client => {
        room = botChat(client)
      })

      await vi.waitFor(() => expect(projected(f)?.appBot).toBeDefined())
      expect(projected(f)).not.toHaveProperty('chatChipsRevision')

      await room.addLiveEvents([
        signal('$s1', moonBot, { revision: 4 }, 3_000),
        signal('$s2', moonBot, { revision: 9 }, 3_001),
        signal('$s3', moonBot, { revision: 6 }, 3_002),
        // Not the declared bot, not exactly `{ revision }`, or not a revision: never counted.
        signal('$x1', owner, { revision: 50 }, 3_003),
        signal('$x2', moonBot, { revision: 60, body: 'hi' }, 3_004),
        signal('$x3', moonBot, { revision: 0 }, 3_005),
        signal('$x4', moonBot, { revision: '70' }, 3_006)
      ], { addToState: false })

      await vi.waitFor(() => expect(projected(f)).toMatchObject({ chatChipsRevision: 9 }))
    })

    it('ignores a signal in a room that is not the bot’s chat, and an encrypted one', async () => {
      let plain!: Room
      let chat!: Room

      const f = await sdkFor(owner, client => {
        chat = botChat(client)
        plain = holdRoom(client, '!plain:test', { members: { [moonBot]: 'join' } })
      })

      await vi.waitFor(() => expect(projected(f)?.appBot).toBeDefined())
      await plain.addLiveEvents([
        new MatrixEvent({ type: 'io.atum.chat_chips', room_id: '!plain:test', event_id: '$p', sender: moonBot, content: { revision: 3 } })
      ], { addToState: false })
      // As if it had arrived encrypted and been decrypted.
      const decrypted = signal('$e', moonBot, { revision: 5 })
      vi.spyOn(decrypted, 'isEncrypted').mockReturnValue(true)
      await chat.addLiveEvents([decrypted], { addToState: false })
      await f.sdk.command({ kind: 'select', roomId: '!moon:test' })

      await vi.waitFor(() => expect(f.latest().roomId).toBe('!moon:test'))
      expect(projected(f)).not.toHaveProperty('chatChipsRevision')
      expect(f.latest().rooms.find(room => room.id === '!plain:test')).not.toHaveProperty('chatChipsRevision')
    })

    it('never shows the signal in the transcript, the chat list preview or as unread', async () => {
      let room!: Room

      const f = await sdkFor(owner, client => {
        room = botChat(client)
      })

      await room.addLiveEvents([
        new MatrixEvent({
          type: EventType.RoomMessage, room_id: '!moon:test', event_id: '$hello', sender: moonBot,
          origin_server_ts: 2_000, content: { msgtype: 'm.text', body: 'Xin chào' }
        })
      ], { addToState: false })
      room.addReceipt(new MatrixEvent({
        type: 'm.receipt',
        room_id: '!moon:test',
        content: { $hello: { 'm.read': { [owner]: { ts: 2_001 } } } }
      }))
      room.setUnreadNotificationCount(NotificationCountType.Total, 0)
      await f.sdk.command({ kind: 'select', roomId: '!moon:test' })
      await vi.waitFor(() => expect(f.latest().messages.map(message => message.id)).toEqual(['$hello']))

      await room.addLiveEvents([signal('$signal', moonBot, { revision: 2 })], { addToState: false })

      await vi.waitFor(() => expect(projected(f)).toMatchObject({ chatChipsRevision: 2 }))
      expect(f.latest().messages.map(message => message.id)).toEqual(['$hello'])
      expect(projected(f)?.preview).toMatchObject({ kind: 'text', text: 'Xin chào' })
      expect(projected(f)?.unread).toBe(false)
      expect(projected(f)?.unreadNotifications ?? 0).toBe(0)
    })
  })
})
