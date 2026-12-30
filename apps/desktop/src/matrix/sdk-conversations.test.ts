import { IDBFactory } from 'fake-indexeddb'
import {
  ClientEvent,
  ConditionKind,
  createClient,
  Direction,
  EventStatus,
  EventType,
  type IContent,
  type IPushRules,
  type MatrixClient,
  MatrixError,
  MatrixEvent,
  MatrixEventEvent,
  Method,
  NotificationCountType,
  PushRuleActionName,
  Room,
  RoomEvent,
  RoomMemberEvent,
  RoomStateEvent,
  RuleId,
  SyncState,
  ThreadEvent,
  TweakName
} from 'matrix-js-sdk'
import type * as MatrixSdk from 'matrix-js-sdk'
import { CryptoEvent, DecryptionFailureCode, EventShieldColour } from 'matrix-js-sdk/lib/crypto-api'
import { afterEach, expect, it, vi } from 'vitest'

import { matrixTurnsNeedingHost } from '../../electron/matrix/agent-routing'
import { assistantRooms } from '../../electron/matrix/assistant-policy'
import { MatrixCompanyPrivateCosNotificationAuthority } from '../../electron/matrix/company-private-cos-notification-authority'
import { matrixHostEndsTurns, matrixHostLiveness, matrixLeaseHostAction } from '../../electron/matrix/host-health'
import { MatrixExecutorLease } from '../../electron/matrix/lease'
import { createMatrixNotifications } from '../../electron/matrix/notifications'
import { MatrixRosterSnapshotCache } from '../../electron/matrix/roster-snapshot-cache'
import { CONVERSATION_STATE_TYPE, EarlierConversationError } from '../../shared/agent-conversation'
import { DEFAULT_DESKTOP_LOCALE, desktopLocaleFor } from '../../shared/desktop-locale'
import type { MatrixNotificationHint, MatrixSdkCommand, MatrixSnapshot } from '../../shared/matrix'
import { MATRIX_ASSISTANT_ROOM_TYPE } from '../../shared/matrix-assistant-room'
import {
  MATRIX_COMPANY_CHANNEL_BINDING,
  MATRIX_COMPANY_CHANNEL_ROOM_VERSION,
  MATRIX_COMPANY_CHANNEL_TYPE
} from '../../shared/matrix-company-channel-room'
import { MATRIX_DISPLAY_EVENTS } from '../../shared/matrix-display-preferences'
import { MATRIX_NOTES_SELF_ACCOUNT_DATA, MATRIX_NOTES_SELF_ROOM_TYPE } from '../../shared/matrix-notes-self'
import {
  defaultMatrixNotificationPolicy,
  MATRIX_NOTIFICATION_POLICY_ACCOUNT_DATA
} from '../../shared/matrix-notification-policy'
import { MATRIX_SYNC_GRACE_MS } from '../../shared/matrix-sync-health'
import { MATRIX_TRANSIENT_REDACTION_REASON } from '../../shared/matrix-transient-lines'
import { DEFAULT_CONTEXT_LIMITS } from '../../shared/room-participation'
import type { GroupRecentTarget } from '../../shared/room-participation/recent'

import { APP_BOT_DM_MARKER } from './app-bot-dm'
import { conversationRoom } from './conversations'
import { boundedMatrixFetch } from './media'
import { openPreviewSummaries } from './preview-summary-store'
import { READ_SETTLE_MS } from './read-receipts'
import { publicReaderLookup } from './read-state'
import { roomSelection, sortConversations } from './room-navigation'
import {
  MATRIX_ASSISTANT_INVITE_WAIT_MS,
  MATRIX_ASSISTANT_POST_CREATE_SETTLE_MS,
  startMatrixSdk
} from './sdk'
import { connectMatrixSdk } from './sdk-host-queue'
import { serveMatrixSdk } from './sdk-host-serve'
import { MATRIX_TIMELINE_KEY_RETRY_MS } from './timeline-key-retry'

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
const stops: Array<() => Promise<void>> = []

it('projects SDK backup availability without accepting trust, then closes on a failed read', async () => {
  const f = await fixture()
  const read = vi.fn().mockResolvedValue({ version: '1' })
  Object.assign(f.client.getCrypto()!, { getKeyBackupInfo: read })
  expect(f.latest().security?.backupAvailable).toBe(false)
  f.client.emit(CryptoEvent.KeyBackupStatus, true)
  await vi.waitFor(() => expect(f.latest().security?.backupAvailable).toBe(true))
  expect(f.client.getCrypto()!.globalBlacklistUnverifiedDevices).toBe(true)
  read.mockRejectedValue(new Error('synthetic_backup_unavailable'))
  f.client.emit(CryptoEvent.KeyBackupStatus, false)
  await vi.waitFor(() => expect(f.latest().security?.backupAvailable).toBe(false))
  expect(f.client.getCrypto()!.globalBlacklistUnverifiedDevices).toBe(true)
})

it('retires pending backup reads with the actual SDK session and never publishes a late result', async () => {
  const f = await fixture()
  const pending = deferred<{ version: string }>()
  const read = vi.fn(() => pending.promise)
  Object.assign(f.client.getCrypto()!, { getKeyBackupInfo: read })
  f.client.emit(CryptoEvent.KeyBackupStatus, true)
  await vi.waitFor(() => expect(read).toHaveBeenCalledOnce())
  await f.sdk.stop()
  const published = f.snapshots.length
  pending.resolve({ version: '1' })
  await pending.promise
  f.client.emit(CryptoEvent.KeyBackupStatus, true)
  await new Promise(resolve => setTimeout(resolve, 60))
  expect(read).toHaveBeenCalledOnce()
  expect(f.snapshots).toHaveLength(published)
})

it('projects one missing-key display retry through the actual SDK without changing its timeline or trust', async () => {
  vi.useFakeTimers()

  try {
    const f = await fixture()
    const selected = f.client.getRoom('!first:test')!

    const event = new MatrixEvent({
      type: EventType.RoomMessageEncrypted, event_id: '$missing', room_id: selected.roomId, sender: bob,
      content: { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'unchanged-fixture' }
    })

    vi.spyOn(event, 'isDecryptionFailure').mockReturnValue(true)
    vi.spyOn(event, 'decryptionFailureReason', 'get').mockReturnValue(DecryptionFailureCode.MEGOLM_UNKNOWN_INBOUND_SESSION_ID)
    await selected.addLiveEvents([event], { addToState: true })
    const decrypt = vi.spyOn(f.client, 'decryptEventIfNeeded').mockImplementation(retry => decryptReportFixture(retry))
    await f.sdk.command({ kind: 'select', roomId: selected.roomId })
    expect(f.latest().messages).toContainEqual(expect.objectContaining({ id: '$missing', decryptionReason: 'waiting_for_key', body: '' }))
    await vi.advanceTimersByTimeAsync(MATRIX_TIMELINE_KEY_RETRY_MS + 40)
    expect(f.latest().messages).toContainEqual(expect.objectContaining({ id: '$missing', decryptionFailed: false, body: 'private fixture body' }))
    expect(decrypt).toHaveBeenCalledOnce()
    expect(decrypt.mock.calls[0][0]).not.toBe(event)
    expect(decrypt.mock.calls[0][0].getWireContent()).toEqual(event.getWireContent())
    expect(selected.findEventById('$missing')).toBe(event)
    expect(event.isDecryptionFailure()).toBe(true)
    expect(f.client.getCrypto()!.globalBlacklistUnverifiedDevices).toBe(true)
    await vi.advanceTimersByTimeAsync(10 * MATRIX_TIMELINE_KEY_RETRY_MS)
    expect(decrypt).toHaveBeenCalledOnce()
    await f.sdk.stop()
  } finally {
    vi.useRealTimers()
  }
})

it('folds late-decrypted audio and its reference into one live row without another selection', async () => {
  vi.useFakeTimers()
  try {
    const f = await fixture()
    const selected = f.client.getRoom('!first:test')!
    const encrypted = (id: string, sender: string, ts: number) => {
      const event = new MatrixEvent({
        type: EventType.RoomMessageEncrypted, event_id: id, room_id: selected.roomId, sender,
        origin_server_ts: ts, content: { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: id }
      })
      vi.spyOn(event, 'isDecryptionFailure').mockReturnValue(true)
      vi.spyOn(event, 'decryptionFailureReason', 'get').mockReturnValue(DecryptionFailureCode.MEGOLM_UNKNOWN_INBOUND_SESSION_ID)
      return event
    }
    const audio = encrypted('$audio', alice, 1000)
    const notice = encrypted('$notice', bob, 1010)
    await selected.addLiveEvents([audio, notice], { addToState: true })
    vi.spyOn(f.client, 'decryptEventIfNeeded').mockImplementation(retry =>
      retry.getId() === '$audio'
        ? decryptReportFixture(retry, EventType.RoomMessage, 'memo.m4a', { msgtype: 'm.audio' })
        : decryptReportFixture(retry, EventType.RoomMessage, 'Hidden', {
            msgtype: 'm.notice',
            'm.relates_to': { rel_type: 'm.reference', event_id: '$audio' },
            'io.atum.voice_transcript': { v: 1, status: 'ready', text: 'Recovered' }
          })
    )
    await f.sdk.command({ kind: 'select', roomId: selected.roomId })
    await vi.advanceTimersByTimeAsync(MATRIX_TIMELINE_KEY_RETRY_MS + 40)
    expect(f.latest().messages.filter(message => ['$audio', '$notice'].includes(message.id))).toMatchObject([
      { id: '$audio', own: true, voiceTranscript: { status: 'ready', text: 'Recovered' } }
    ])
    expect(f.latest().rooms.find(room => room.id === selected.roomId)).toMatchObject({
      unread: false, preview: { kind: 'audio', at: 1000 }
    })
    await f.sdk.stop()
  } finally {
    vi.useRealTimers()
  }
})

async function groupRecentFixture() {
  const f = await fixture()

  const target: GroupRecentTarget = {
    roomId: '!first:test', ownerId: alice, viewerAgentId: '@assistant:test',
    ownAgentIds: ['@assistant:test'], excludeEventId: '$trigger', window: 'meeting', limits: DEFAULT_CONTEXT_LIMITS
  }

  const state = [
    { type: EventType.RoomCreate, state_key: '', content: {} },
    { type: EventType.RoomEncryption, state_key: '', content: { algorithm: 'm.megolm.v1.aes-sha2' } },
    { type: EventType.RoomHistoryVisibility, state_key: '', content: { history_visibility: 'joined' } },
    ...[alice, target.viewerAgentId].map(state_key => ({
      type: EventType.RoomMember, state_key, content: { membership: 'join' }
    }))
  ]

  const roomState = vi.spyOn(f.client, 'roomState').mockResolvedValue(state as never)

  const page = vi.spyOn(f.client, 'createMessagesRequest').mockResolvedValue({
    chunk: [{
      event_id: '$recent', room_id: target.roomId, sender: alice, origin_server_ts: 1000,
      type: EventType.RoomMessageEncrypted,
      content: { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'fixture' }
    }]
  } as never)

  Object.assign(f.client.getCrypto()!, {
    getUserDeviceInfo: vi.fn(async () => new Map([[alice, new Map([['DEVICE', {
      deviceId: 'DEVICE', getIdentityKey: () => 'fixture', getFingerprint: () => 'fixture'
    }]])]])),
    getDeviceVerificationStatus: vi.fn(async () => ({ isVerified: () => true })),
    getEncryptionInfoForEvent: vi.fn(async () => ({ shieldColour: EventShieldColour.NONE, shieldReason: null }))
  })
  vi.spyOn(f.client, 'decryptEventIfNeeded').mockImplementation(event => decryptReportFixture(event))

  return { ...f, target, state, roomState, page }
}

it('projects portable display settings through the actual SDK session and account-data event handlers', async () => {
  const f = await fixture()
  const identity = { userId: alice, deviceId: 'DEVICE' }
  expect(f.latest().displayPreferences?.appearance).toEqual({ value: 'system', writable: false })
  await expect(
    f.sdk.command({ kind: 'displayPreference', identity, field: 'appearance', value: 'dark' })
  ).rejects.toThrow('unavailable')
  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  const read = vi.spyOn(f.client.http, 'authedRequest').mockResolvedValue({ version: 1, value: 'system' } as never)
  await f.sdk.command({ kind: 'displayPreference', identity, field: 'appearance', value: 'dark' })
  expect(read).toHaveBeenCalledOnce()
  expect(f.client.setAccountDataRaw).toHaveBeenCalledWith(MATRIX_DISPLAY_EVENTS.appearance, {
    version: 1,
    value: 'dark'
  })
  expect(f.latest().displayPreferences?.appearance.value).toBe('system')
  const event = new MatrixEvent({ type: MATRIX_DISPLAY_EVENTS.appearance, content: { version: 1, value: 'dark' } })
  f.client.store.storeAccountDataEvents([event])
  f.client.emit(ClientEvent.AccountData, event, undefined)
  await vi.waitFor(() => expect(f.latest().displayPreferences?.appearance).toEqual({ value: 'dark', writable: true }))
  f.client.emit(ClientEvent.Sync, SyncState.Stopped, SyncState.Prepared)
  expect(f.latest().displayPreferences?.appearance).toEqual({ value: 'dark', writable: false })
  await expect(f.sdk.command({ kind: 'displayPreference', identity, field: 'textSize', value: 110 })).rejects.toThrow(
    'unavailable'
  )
  await f.sdk.stop()
  await expect(
    f.sdk.command({ kind: 'displayPreference', identity, field: 'appearance', value: 'light' })
  ).rejects.toThrow('stopped')
})

it('sends typing only while shared activity is on, following the synced privacy setting', async () => {
  const f = await fixture()
  const sendTyping = vi.spyOn(f.client, 'sendTyping').mockResolvedValue({})
  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  await f.sdk.command({ kind: 'typing', roomId: '!first:test', typing: true })
  expect(sendTyping).toHaveBeenCalledOnce()

  // Off: a typing signal is private too, so nothing leaves the device.
  const event = new MatrixEvent({
    type: MATRIX_DISPLAY_EVENTS.shareActivity,
    content: { version: 1, value: false }
  })

  f.client.store.storeAccountDataEvents([event])
  f.client.emit(ClientEvent.AccountData, event, undefined)
  await vi.waitFor(() => expect(f.latest().displayPreferences?.shareActivity?.value).toBe(false))
  await f.sdk.command({ kind: 'typing', roomId: '!first:test', typing: true })
  expect(sendTyping).toHaveBeenCalledOnce()

  // On again: the same signal goes out once more.
  const on = new MatrixEvent({ type: MATRIX_DISPLAY_EVENTS.shareActivity, content: { version: 1, value: true } })
  f.client.store.storeAccountDataEvents([on])
  f.client.emit(ClientEvent.AccountData, on, undefined)
  await vi.waitFor(() => expect(f.latest().displayPreferences?.shareActivity?.value).toBe(true))
  await f.sdk.command({ kind: 'typing', roomId: '!first:test', typing: true })
  expect(sendTyping).toHaveBeenCalledTimes(2)
  await f.sdk.stop()
})

it('projects portable language through the actual session, with sync authority and readiness/retirement refusal', async () => {
  const f = await fixture()
  const identity = { userId: alice, deviceId: 'DEVICE' }
  // Never chosen: the system's language where Atum speaks it, Vietnamese otherwise.
  const unchosen = desktopLocaleFor(navigator.languages) ?? DEFAULT_DESKTOP_LOCALE
  expect(f.latest().displayPreferences?.language).toEqual({ value: unchosen, writable: false })
  await expect(f.sdk.command({ kind: 'displayPreference', identity, field: 'language', value: 'en' })).rejects.toThrow(
    'unavailable'
  )
  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  vi.spyOn(f.client.http, 'authedRequest').mockResolvedValue({ version: 1, value: 'vi' } as never)
  await f.sdk.command({ kind: 'displayPreference', identity, field: 'language', value: 'en' })
  expect(f.client.setAccountDataRaw).toHaveBeenCalledWith(MATRIX_DISPLAY_EVENTS.language, { version: 1, value: 'en' })
  expect(f.latest().displayPreferences?.language?.value).toBe(unchosen)
  const event = new MatrixEvent({ type: MATRIX_DISPLAY_EVENTS.language, content: { version: 1, value: 'en' } })
  f.client.store.storeAccountDataEvents([event])
  f.client.emit(ClientEvent.AccountData, event, undefined)
  await vi.waitFor(() => expect(f.latest().displayPreferences?.language).toEqual({ value: 'en', writable: true }))
  f.client.emit(ClientEvent.Sync, SyncState.Stopped, SyncState.Prepared)
  expect(f.latest().displayPreferences?.language).toEqual({ value: 'en', writable: false })
  await expect(f.sdk.command({ kind: 'displayPreference', identity, field: 'language', value: 'ja' })).rejects.toThrow(
    'unavailable'
  )
  await f.sdk.stop()
  await expect(f.sdk.command({ kind: 'displayPreference', identity, field: 'language', value: 'ja' })).rejects.toThrow(
    'stopped'
  )
})

it('sends explicit app addressing using standard Matrix mentions, without replacing ordinary sends', async () => {
  const f = await fixture()
  const send = vi.spyOn(f.client, 'sendEvent').mockResolvedValue({ event_id: '$addressed' })
  await expect(
    f.sdk.command({ kind: 'sendAppMessage', roomId: '!first:test', body: 'Hello', userId: '@app:test' })
  ).resolves.toBe('$addressed')
  expect(send).toHaveBeenCalledWith('!first:test', EventType.RoomMessage, {
    msgtype: 'm.text',
    body: 'Hello',
    'm.mentions': { user_ids: ['@app:test'] }
  })
})

it('sends an addressed app-bot message and performs bot-device retirement and room-key rotation', async () => {
  const f = await fixture()
  const send = vi.spyOn(f.client, 'sendEvent').mockResolvedValue({ event_id: '$bot-addressed' })
  const room = f.client.getRoom('!first:test')!
  room.currentState.setStateEvents([new MatrixEvent({
    type: EventType.RoomMember,
    state_key: '@app-moon:test',
    room_id: room.roomId,
    event_id: '$join-moon',
    sender: '@app-moon:test',
    content: { membership: 'join' }
  })])

  const crypto = f.client.getCrypto() as unknown as {
    forceDiscardSession: ReturnType<typeof vi.fn>
    globalBlacklistUnverifiedDevices: boolean
    setDeviceVerified: ReturnType<typeof vi.fn>
  }

  crypto.forceDiscardSession = vi.fn().mockResolvedValue(undefined)
  crypto.setDeviceVerified = vi.fn().mockResolvedValue(undefined)

  expect(crypto.globalBlacklistUnverifiedDevices).toBe(true)
  await expect(
    f.sdk.command({ kind: 'sendAppBotMessage', roomId: '!first:test', body: 'Moon?', userId: '@app-moon:test' })
  ).resolves.toBe('$bot-addressed')
  await expect(f.sdk.command({ kind: 'retireDevice', userId: '@app-moon:test', deviceId: 'OLD' })).resolves.toBeNull()
  await expect(f.sdk.command({ kind: 'rotateOutboundKeys', roomId: '!first:test' })).resolves.toBeNull()

  expect(send).toHaveBeenCalledWith('!first:test', EventType.RoomMessage, {
    msgtype: 'm.text',
    body: 'Moon?',
    'm.mentions': { user_ids: ['@app-moon:test'] }
  })
  expect(crypto.setDeviceVerified).toHaveBeenCalledWith('@app-moon:test', 'OLD', false)
  expect(crypto.forceDiscardSession).toHaveBeenCalledWith('!first:test')
})

it('refuses to address an official bot that is not joined to the room', async () => {
  const f = await fixture()
  const send = vi.spyOn(f.client, 'sendEvent').mockResolvedValue({ event_id: '$should-not-send' })

  await expect(
    f.sdk.command({ kind: 'sendAppBotMessage', roomId: '!first:test', body: 'Moon?', userId: '@app-moon:test' })
  ).rejects.toThrow('matrix_app_bot_membership_required')
  expect(send).not.toHaveBeenCalled()
})
afterEach(async () => {
  for (const stop of stops.splice(0)) {
    await stop()
  }

  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
})

it('passes native disclosure transactions through the real agent SDK and rejects invalid overrides before key sharing', async () => {
  const agent = '@assistant:test'
  const f = await fixture(undefined, agent, 'DEVICE', false)
  const group = f.client.getRoom('!first:test')!
  group.currentState.setStateEvents([new MatrixEvent({
    type: EventType.RoomMember, state_key: agent, room_id: group.roomId, event_id: '$join-agent',
    sender: agent, content: { membership: 'join' }
  })])
  const send = vi.spyOn(f.client, 'sendEvent').mockResolvedValue({ event_id: '$disclosure' })
  const command = { kind: 'publishGroupNotice' as const, roomId: group.roomId, body: 'I’m an AI assistant.' }
  const first = `atum-gd-${'a'.repeat(64)}`
  const second = `atum-gd-${'b'.repeat(64)}`

  await expect(f.sdk.command({ ...command, transactionId: first })).resolves.toBe('$disclosure')
  expect(send).toHaveBeenLastCalledWith(group.roomId, EventType.RoomMessage,
    { msgtype: 'm.notice', body: command.body }, first)
  await f.sdk.command({ ...command, transactionId: second })
  expect(send).toHaveBeenLastCalledWith(group.roomId, EventType.RoomMessage,
    { msgtype: 'm.notice', body: command.body }, second)

  group.setBlacklistUnverifiedDevices(true)
  await expect(f.sdk.command({ ...command, transactionId: 'atum-gd-short' })).rejects.toThrow('matrix_command_invalid')
  expect(group.getBlacklistUnverifiedDevices()).toBe(true)
  expect(send).toHaveBeenCalledTimes(2)
  await f.sdk.stop()
  await expect(f.sdk.command({ ...command, transactionId: first })).rejects.toThrow('stopped')
})

function deferred<T>() {
  let resolve!: (value: T) => void

  const promise = new Promise<T>(done => {
    resolve = done
  })

  return { promise, resolve }
}

/** A joined room without encryption state: every chat 0.20 creates. */
function plainRoomFixture(client: MatrixClient, id: string) {
  const ownId = client.getSafeUserId()
  const value = new Room(id, client, ownId)
  value.currentState.setStateEvents([
    new MatrixEvent({
      type: EventType.RoomMember,
      state_key: ownId,
      room_id: id,
      sender: bob,
      content: { membership: 'join' }
    })
  ])
  value.updateMyMembership('join')
  client.store.storeRoom(value)

  return value
}

function notesRoomFixture(client: MatrixClient, id: string) {
  const ownId = client.getSafeUserId()
  const value = new Room(id, client, ownId)
  value.currentState.setStateEvents([
    new MatrixEvent({
      type: EventType.RoomCreate,
      state_key: '',
      room_id: id,
      sender: ownId,
      origin_server_ts: 1,
      content: { type: MATRIX_NOTES_SELF_ROOM_TYPE }
    }),
    new MatrixEvent({
      type: EventType.RoomMember,
      state_key: ownId,
      room_id: id,
      sender: ownId,
      content: { membership: 'join' }
    })
  ])
  value.updateMyMembership('join')
  client.store.storeRoom(value)

  return value
}

function room(client: MatrixClient, id: string, membership = 'join', direct = false) {
  const ownId = client.getSafeUserId()
  const value = new Room(id, client, ownId)
  value.currentState.setStateEvents([
    new MatrixEvent({
      type: EventType.RoomEncryption,
      state_key: '',
      room_id: id,
      sender: alice,
      content: { algorithm: 'm.megolm.v1.aes-sha2' }
    }),
    new MatrixEvent({
      type: EventType.RoomMember,
      state_key: ownId,
      room_id: id,
      sender: bob,
      content: { membership, is_direct: direct }
    })
  ])
  value.updateMyMembership(membership)
  client.store.storeRoom(value)

  return value
}

interface AssistantRoomShape {
  ownerId: string
  agentId: string
  creator: string
  ownerMembership: 'join' | 'invite'
  agentMembership: 'join' | 'invite'
}

function assistantRoomState(id: string, shape: AssistantRoomShape) {
  const member = (userId: string, membership: 'join' | 'invite') => ({
    type: EventType.RoomMember,
    state_key: userId,
    room_id: id,
    event_id: `$${membership}-${userId}`,
    sender: membership === 'invite' ? shape.creator : userId,
    origin_server_ts: 4,
    content: { membership, ...(membership === 'invite' ? { is_direct: true } : {}) }
  })

  return [
    {
      type: EventType.RoomCreate,
      state_key: '',
      room_id: id,
      event_id: '$create',
      sender: shape.creator,
      origin_server_ts: 1,
      content: { type: MATRIX_ASSISTANT_ROOM_TYPE }
    },
    {
      type: EventType.RoomHistoryVisibility,
      state_key: '',
      room_id: id,
      event_id: '$history',
      sender: shape.creator,
      origin_server_ts: 2,
      content: { history_visibility: 'invited' }
    },
    {
      type: EventType.RoomPowerLevels,
      state_key: '',
      room_id: id,
      event_id: '$power',
      sender: shape.creator,
      origin_server_ts: 3,
      content: { users: { [shape.ownerId]: 100, [shape.agentId]: 100 } }
    },
    member(shape.ownerId, shape.ownerMembership),
    member(shape.agentId, shape.agentMembership)
  ]
}

function holdAssistantRoom(client: MatrixClient, id: string, shape: AssistantRoomShape) {
  const value = new Room(id, client, client.getSafeUserId())
  value.currentState.setStateEvents(assistantRoomState(id, shape).map(event => new MatrixEvent(event)))
  value.updateMyMembership(
    client.getSafeUserId() === shape.ownerId ? shape.ownerMembership : shape.agentMembership
  )
  client.store.storeRoom(value)

  return value
}

function strippedAssistantInvite(
  client: MatrixClient,
  id: string,
  creator: string,
  options: { typed?: boolean; third?: boolean } = {}
) {
  const value = new Room(id, client, client.getSafeUserId())

  const event = (type: string, stateKey: string, content: Record<string, unknown>, sender: string) =>
    new MatrixEvent({ type, state_key: stateKey, content, sender, room_id: id } as never)

  value.currentState.setStateEvents([
    event(EventType.RoomCreate, '', options.typed === false ? {} : { type: MATRIX_ASSISTANT_ROOM_TYPE }, creator),
    event(EventType.RoomMember, creator, { membership: 'join' }, creator),
    event(EventType.RoomMember, bob, { membership: 'invite', is_direct: true }, creator),
    ...(options.third ? [event(EventType.RoomMember, '@third:test', { membership: 'join' }, '@third:test')] : [])
  ])
  value.updateMyMembership('invite')

  return value
}

it('projects a realistic stripped agent invite as hidden but keeps stranger, untyped and crowded invites', async () => {
  const actual = await vi.importActual<typeof MatrixSdk>('matrix-js-sdk')
  const client = actual.createClient({ baseUrl: 'https://matrix.test', userId: bob })
  const enrolled = strippedAssistantInvite(client, '!enrolled:test', alice)
  const stranger = strippedAssistantInvite(client, '!stranger:test', '@stranger:test')
  const untyped = strippedAssistantInvite(client, '!untyped:test', alice, { typed: false })
  const crowded = strippedAssistantInvite(client, '!crowded:test', alice, { third: true })
  const projected = [enrolled, stranger, untyped, crowded].map(room => conversationRoom(client, room))

  expect(
    assistantRooms(projected, undefined, [{ principal: 'agent-principal', userId: alice }], bob)
      .map(room => room.id)
      .sort()
  ).toEqual(['!crowded:test', '!stranger:test', '!untyped:test'])
})

async function fixture(
  fetcher?: typeof fetch,
  userId = alice,
  deviceId = 'DEVICE',
  selectInitial = true,
  notify: (hint: MatrixNotificationHint) => void = () => {},
  options?: { storage: IDBFactory; prepare?(client: MatrixClient): Promise<void>; baseUrl?: string }
) {
  const actual = await vi.importActual<typeof MatrixSdk>('matrix-js-sdk')

  const baseUrl = options?.baseUrl ?? 'https://matrix.test'
  const client = actual.createClient({
    baseUrl,
    userId,
    deviceId,
    ...(fetcher ? { fetchFn: boundedMatrixFetch(fetcher) } : {})
  })

  vi.mocked(createClient).mockReturnValue(client)
  vi.stubGlobal('indexedDB', options?.storage ?? {})
  vi.spyOn(client, 'initRustCrypto').mockResolvedValue(undefined)
  vi.spyOn(client, 'getCrypto').mockReturnValue({ globalBlacklistUnverifiedDevices: false } as unknown as ReturnType<
    MatrixClient['getCrypto']
  >)
  vi.spyOn(client, 'startClient').mockResolvedValue(undefined)
  vi.spyOn(client, 'stopClient').mockImplementation(() => {})
  vi.spyOn(client, 'getAccountDataFromServer').mockResolvedValue({})
  vi.spyOn(client, 'setAccountDataRaw').mockResolvedValue({})
  room(client, '!first:test')
  room(client, '!other:test')
  await options?.prepare?.(client)
  const snapshots: MatrixSnapshot[] = []

  const sdk = await startMatrixSdk(
    {
      baseUrl,
      userId,
      deviceId,
      accessToken: 'fixture',
      storageKey: btoa('0'.repeat(32))
    },
    vi.fn(),
    value => snapshots.push(value),
    undefined,
    notify
  )

  stops.push(sdk.stop)

  if (selectInitial) {
    await sdk.command({ kind: 'select', roomId: '!first:test' })
  }

  return { client, sdk, snapshots, latest: () => snapshots.at(-1)! }
}

it('blocks the current inviter through account data, then leaves the invitation, and reports partial failure cleanly', async () => {
  const f = await fixture()
  const invited = f.client.getRoom('!other:test')!
  invited.updateMyMembership('invite')
  invited.currentState.setStateEvents([
    new MatrixEvent({
      type: EventType.RoomMember,
      room_id: invited.roomId,
      state_key: bob,
      sender: bob,
      content: { membership: 'join', displayname: 'Bob' }
    }),
    new MatrixEvent({
      type: EventType.RoomMember,
      room_id: invited.roomId,
      state_key: alice,
      sender: bob,
      content: { membership: 'invite' }
    })
  ])
  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  expect(f.latest().rooms.find(room => room.id === invited.roomId)).toMatchObject({
    inviterId: bob,
    inviterName: 'Bob'
  })
  const read = vi.spyOn(f.client.http, 'authedRequest').mockResolvedValue({ ignored_users: {} })
  const leave = vi.spyOn(f.client, 'leave').mockResolvedValue({})

  await expect(f.sdk.command({ kind: 'declineAndBlock', roomId: invited.roomId, userId: '@wrong:test' })).rejects.toThrow()
  expect(read).not.toHaveBeenCalled()
  expect(leave).not.toHaveBeenCalled()

  read.mockRejectedValueOnce(new Error('offline'))
  await expect(f.sdk.command({ kind: 'declineAndBlock', roomId: invited.roomId, userId: bob })).rejects.toThrow('offline')
  expect(leave).not.toHaveBeenCalled()

  // If blocking succeeds and leave fails, surface the specific partial-failure error code.
  leave.mockRejectedValueOnce(new Error('leave_failed'))
  await expect(f.sdk.command({ kind: 'declineAndBlock', roomId: invited.roomId, userId: bob })).rejects.toThrow(
    'matrix_invitation_blocked_not_declined'
  )
  expect(f.client.setAccountDataRaw).toHaveBeenCalledWith(EventType.IgnoredUserList, { ignored_users: { [bob]: {} } })

  leave.mockClear()
  vi.mocked(f.client.setAccountDataRaw).mockClear()
  await f.sdk.command({ kind: 'declineAndBlock', roomId: invited.roomId, userId: bob })
  expect(f.client.setAccountDataRaw).toHaveBeenCalledWith(EventType.IgnoredUserList, { ignored_users: { [bob]: {} } })
  expect(leave).toHaveBeenCalledExactlyOnceWith(invited.roomId)
  expect(f.client.setAccountDataRaw).toHaveBeenCalledBefore(leave)
})

it('refuses declineAndBlock on assistant-typed room invitations', async () => {
  const f = await fixture()
  const invited = f.client.getRoom('!other:test')!
  invited.updateMyMembership('invite')
  invited.currentState.setStateEvents([
    new MatrixEvent({
      type: EventType.RoomCreate,
      room_id: invited.roomId,
      state_key: '',
      sender: bob,
      content: { type: MATRIX_ASSISTANT_ROOM_TYPE }
    }),
    new MatrixEvent({
      type: EventType.RoomMember,
      room_id: invited.roomId,
      state_key: alice,
      sender: bob,
      content: { membership: 'invite' }
    })
  ])
  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  const leave = vi.spyOn(f.client, 'leave').mockResolvedValue({})

  await expect(f.sdk.command({ kind: 'declineAndBlock', roomId: invited.roomId, userId: bob })).rejects.toThrow(
    'matrix_block_refused'
  )
  expect(f.client.setAccountDataRaw).not.toHaveBeenCalled()
  expect(leave).not.toHaveBeenCalled()
})

async function decryptReportFixture(
  event: MatrixEvent,
  type: string = EventType.RoomMessage,
  body = 'private fixture body',
  extra?: IContent
) {
  await event.attemptDecryption({
    decryptEvent: async () => ({
      clearEvent: { type, content: { msgtype: 'm.text', body, ...extra } },
      senderCurve25519Key: 'fixture',
      claimedEd25519Key: 'fixture'
    })
  } as unknown as Parameters<MatrixEvent['attemptDecryption']>[0])
}

it('watches threads only in the selected eligible room and detaches on switch or leave', async () => {
  const f = await fixture()

  const companyRoom = (id: string) => {
    const value = plainRoomFixture(f.client, id)
    vi.spyOn(value, 'getType').mockReturnValue(MATRIX_COMPANY_CHANNEL_TYPE)
    vi.spyOn(value, 'createThreadsTimelineSets').mockResolvedValue([{}, {}] as never)

    return value
  }

  const first = companyRoom('!company-one:test')
  const second = companyRoom('!company-two:test')

  await f.sdk.command({ kind: 'select', roomId: first.roomId })
  await vi.waitFor(() => expect(first.listenerCount(ThreadEvent.Update)).toBe(1))
  expect(first.listenerCount(RoomEvent.UnreadNotifications)).toBe(1)

  await f.sdk.command({ kind: 'select', roomId: second.roomId })
  await vi.waitFor(() => expect(second.listenerCount(ThreadEvent.Update)).toBe(1))
  expect(first.listenerCount(ThreadEvent.Update)).toBe(0)
  expect(first.listenerCount(RoomEvent.UnreadNotifications)).toBe(0)

  second.updateMyMembership('leave')
  f.client.emit(RoomEvent.MyMembership, second, 'leave', 'join')
  await vi.waitFor(() => expect(second.listenerCount(ThreadEvent.Update)).toBe(0))
  expect(second.listenerCount(RoomEvent.UnreadNotifications)).toBe(0)
})

it('projects synced pins in a human group and people DM and rechecks power before a stale write', async () => {
  const f = await fixture()
  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  const group = plainRoomFixture(f.client, '!group:test')
  const dm = plainRoomFixture(f.client, '!dm:test')
  f.client.store.storeAccountDataEvents([new MatrixEvent({
    type: EventType.Direct, content: { [bob]: [dm.roomId] }
  })])
  const send = vi.spyOn(f.client, 'sendStateEvent').mockResolvedValue({ event_id: '$new-pins' })
  const state = (target: Room, type: string, content: Record<string, unknown>) => new MatrixEvent({
    type, state_key: '', room_id: target.roomId, event_id: `$${type}`, sender: bob, content
  })

  for (const target of [group, dm]) {
    target.currentState.setStateEvents([
      state(target, EventType.RoomCreate, { creator: bob }),
      state(target, EventType.RoomPowerLevels, { users: { [alice]: 50, [bob]: 100 }, state_default: 50 }),
      state(target, EventType.RoomPinnedEvents, { pinned: ['$other-device'] })
    ])
    await target.addLiveEvents([new MatrixEvent({
      type: EventType.RoomMessage, event_id: '$decision', room_id: target.roomId, sender: bob,
      content: { msgtype: 'm.text', body: 'Decision' }
    })], { addToState: false })

    await f.sdk.command({ kind: 'select', roomId: target.roomId })
    expect(f.latest().pinnedMessages).toEqual({ canChange: true, entries: [{ eventId: '$other-device' }] })
    expect(f.latest().threads).toEqual(target === group ? [] : undefined)

    const pin = { kind: 'pinMessage' as const, roomId: target.roomId, eventId: '$decision', pinned: true }
    await f.sdk.command(pin)
    expect(send).toHaveBeenLastCalledWith(target.roomId, EventType.RoomPinnedEvents, { pinned: ['$other-device', '$decision'] }, '')

    // A later remote removal wins. The next write is based on the latest synced list.
    target.currentState.setStateEvents([state(target, EventType.RoomPinnedEvents, { pinned: [] })])
    await f.sdk.command(pin)
    expect(send).toHaveBeenLastCalledWith(target.roomId, EventType.RoomPinnedEvents, { pinned: ['$decision'] }, '')
    send.mockClear()

    target.currentState.setStateEvents([
      state(target, EventType.RoomPinnedEvents, { pinned: ['$decision'] }),
      state(target, EventType.RoomPowerLevels, { users: { [alice]: 0, [bob]: 100 }, state_default: 50 })
    ])
    f.client.emit(RoomStateEvent.Events, state(target, EventType.RoomPowerLevels, {}), target.currentState, null)
    await vi.waitFor(() => expect(f.latest().pinnedMessages).toMatchObject({
      canChange: false, entries: [{ eventId: '$decision', message: { body: 'Decision' } }]
    }))
    await expect(f.sdk.command({ ...pin, pinned: false })).rejects.toThrow('matrix_pin_forbidden')
    expect(send).not.toHaveBeenCalled()
  }
})

it("projects a Team Space channel's joins and departures beside its messages, and none for an ordinary chat", async () => {
  const f = await fixture()
  const manager = '@manager:test'
  const channel = plainRoomFixture(f.client, '!channel:test')
  vi.spyOn(channel, 'createThreadsTimelineSets').mockResolvedValue([{}, {}] as never)

  channel.currentState.setStateEvents([
    new MatrixEvent({
      type: EventType.RoomCreate,
      state_key: '',
      room_id: channel.roomId,
      sender: manager,
      content: {
        type: MATRIX_COMPANY_CHANNEL_TYPE,
        room_version: MATRIX_COMPANY_CHANNEL_ROOM_VERSION,
        [MATRIX_COMPANY_CHANNEL_BINDING]: {
          companyId: '00000000-0000-4000-8000-8c031eadb7f3',
          channelId: '00000000-0000-4000-8000-01670d853f95'
        }
      }
    })
  ])

  // A homeserver's member event carries the membership before it in `unsigned`.
  const membership = (roomId: string, id: string, userId: string, state: string, before: string, sender = userId, name?: string) =>
    new MatrixEvent({
      type: EventType.RoomMember,
      state_key: userId,
      room_id: roomId,
      event_id: id,
      sender,
      origin_server_ts: 1_000,
      content: { membership: state, ...(name ? { displayname: name } : {}) },
      unsigned: { prev_content: { membership: before } }
    })

  const hello = new MatrixEvent({
    type: EventType.RoomMessage,
    room_id: channel.roomId,
    event_id: '$hello',
    sender: bob,
    origin_server_ts: 2_000,
    content: { msgtype: 'm.text', body: 'hello' }
  })

  await channel.addLiveEvents(
    [
      membership(channel.roomId, '$joined', bob, 'join', 'invite', bob, 'Bob'),
      hello,
      membership(channel.roomId, '$profile', bob, 'join', 'join', bob, 'Bob B.'),
      membership(channel.roomId, '$removed', bob, 'ban', 'join', manager)
    ],
    { addToState: false }
  )

  await f.sdk.command({ kind: 'select', roomId: channel.roomId })

  await vi.waitFor(() =>
    expect(f.latest().membershipLines).toEqual([
      expect.objectContaining({ id: '$joined', kind: 'joined', userId: bob, name: 'Bob' }),
      expect.objectContaining({ id: '$removed', kind: 'departed', userId: bob })
    ])
  )

  // They are lines beside the messages, never messages.
  expect(f.latest().messages.map(value => value.id)).toEqual(['$hello'])

  const ordinary = f.client.getRoom('!other:test')!
  await ordinary.addLiveEvents([membership(ordinary.roomId, '$other', bob, 'join', 'invite')], { addToState: false })
  await f.sdk.command({ kind: 'select', roomId: ordinary.roomId })
  await vi.waitFor(() => expect(f.latest().roomId).toBe(ordinary.roomId))
  expect(f.latest().membershipLines).toBeUndefined()
})

/** Real MatrixHttpApi serialization with a local fetch handler; no homeserver is contacted. */
async function reportHttpFixture(fetcher: typeof fetch) {
  const actual = await vi.importActual<typeof MatrixSdk>('matrix-js-sdk')

  const client = actual.createClient({
    baseUrl: 'https://matrix.test',
    userId: alice,
    accessToken: 'synthetic-report-token',
    fetchFn: boundedMatrixFetch(fetcher)
  })

  vi.mocked(createClient).mockReturnValue(client)
  vi.stubGlobal('indexedDB', {})
  vi.spyOn(client, 'initRustCrypto').mockResolvedValue(undefined)
  vi.spyOn(client, 'getCrypto').mockReturnValue({ globalBlacklistUnverifiedDevices: false } as unknown as ReturnType<
    MatrixClient['getCrypto']
  >)
  vi.spyOn(client, 'startClient').mockResolvedValue(undefined)
  vi.spyOn(client, 'stopClient').mockImplementation(() => {})
  vi.spyOn(client, 'getAccountDataFromServer').mockResolvedValue({})
  vi.spyOn(client, 'setAccountDataRaw').mockResolvedValue({})
  const selected = room(client, '!first:test')
  const snapshots: MatrixSnapshot[] = []

  const sdk = await startMatrixSdk(
    {
      baseUrl: 'https://matrix.test',
      userId: alice,
      deviceId: 'DEVICE',
      accessToken: 'synthetic-report-token',
      storageKey: btoa('0'.repeat(32))
    },
    vi.fn(),
    value => snapshots.push(value)
  )

  const event = new MatrixEvent({
    event_id: '$http-report',
    room_id: selected.roomId,
    type: EventType.RoomMessageEncrypted,
    sender: bob,
    content: { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'fixture' }
  })

  stops.push(sdk.stop)
  await decryptReportFixture(event)
  await selected.addLiveEvents([event], { addToState: true })
  await sdk.command({ kind: 'select', roomId: selected.roomId })
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)

  return { client, event, sdk, selected, snapshots }
}

it('publishes a trusted Google fence through the real SDK session and refuses offline, foreign and stopped calls', async () => {
  const f = await fixture()
  const identity = { userId: alice, deviceId: 'DEVICE' }
  await expect(f.sdk.command({ kind: 'publishGoogleFence', identity })).rejects.toThrow('stale')
  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  vi.spyOn(f.client.http, 'authedRequest').mockRejectedValue({ errcode: 'M_NOT_FOUND' })
  const result = await f.sdk.command({ kind: 'publishGoogleFence', identity })
  expect(result).toMatchObject({ v: 1, since: expect.any(Number) })
  expect(f.client.setAccountDataRaw).toHaveBeenCalledWith('io.atum.google_fence', result)
  await expect(f.sdk.command({ kind: 'publishGoogleFence', identity: { ...identity, deviceId: 'OTHER' } })).rejects.toThrow('stale')
  f.client.emit(ClientEvent.Sync, SyncState.Stopped, SyncState.Prepared)
  await expect(f.sdk.command({ kind: 'publishGoogleFence', identity })).rejects.toThrow('stale')
  await f.sdk.stop()
  await expect(f.sdk.command({ kind: 'publishGoogleFence', identity })).rejects.toThrow('stopped')
})

it('publishes a reconnecting sync as ready and degraded, not offline, and goes offline by itself past the grace (R4)', async () => {
  vi.useFakeTimers()

  try {
    const f = await fixture()
    f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
    f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Prepared)
    expect(f.latest()).toMatchObject({ state: 'ready' })
    expect(f.latest().degraded).toBeUndefined()

    // The router dropped: the long-poll fails; the host stays ready so no turn, lease or watch ends.
    f.client.emit(ClientEvent.Sync, SyncState.Reconnecting, SyncState.Syncing, { error: new Error('network') })
    expect(f.latest()).toMatchObject({ state: 'ready', degraded: true })
    await vi.advanceTimersByTimeAsync(16_000)
    expect(f.latest()).toMatchObject({ state: 'ready', degraded: true })

    // Back: the first response is applied while the state is CATCHUP.
    f.client.emit(ClientEvent.Sync, SyncState.Catchup, SyncState.Reconnecting, { catchingUp: true })
    expect(f.latest()).toMatchObject({ state: 'ready' })
    expect(f.latest().degraded).toBeUndefined()
    f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Catchup)
    expect(f.latest().degraded).toBeUndefined()

    // Failing with no further sync event: offline by itself once the grace runs out, never before.
    f.client.emit(ClientEvent.Sync, SyncState.Error, SyncState.Syncing, { error: new Error('502') })
    expect(f.latest()).toMatchObject({ state: 'ready', degraded: true })
    await vi.advanceTimersByTimeAsync(MATRIX_SYNC_GRACE_MS - 1_000)
    expect(f.latest()).toMatchObject({ state: 'ready', degraded: true })
    await vi.advanceTimersByTimeAsync(1_000)
    expect(f.latest().state).toBe('offline')
    expect(f.latest().degraded).toBeUndefined()

    f.client.emit(ClientEvent.Sync, SyncState.Catchup, SyncState.Error)
    expect(f.latest()).toMatchObject({ state: 'ready' })
    await f.sdk.stop()
  } finally {
    vi.useRealTimers()
  }
})

it('keeps a turn in flight and its lease through a reconnecting sync, and ends both once the sync is down past the grace (R4)', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(10_000_000)

  try {
    const f = await fixture()

    // Main's side of the seam, with the real lease and the real turn lookup: what the host
    // snapshot makes of a turn in flight and of the answering lease (electron/matrix/main.ts).
    const executorId = '00000000-0000-4000-8000-75c02539218c'

    const request = vi.fn(async (operation: 'acquire' | 'release') =>
      operation === 'release'
        ? { held: false }
        : { held: true, executorId, acquiredAt: Date.now(), expiresAt: Date.now() + 90_000 }
    )

    const lease = new MatrixExecutorLease({ request, random: () => 0.5 })
    const turn: { abort: AbortController; setup?: true } = { abort: new AbortController() }
    const agents = [{ role: 'agent' as const, invocation: turn }]

    const apply = (snapshot: MatrixSnapshot) => {
      if (matrixHostEndsTurns(matrixHostLiveness(snapshot))) {
        for (const each of matrixTurnsNeedingHost<typeof turn>('agent', agents)) {
          each.abort.abort()
        }
      }

      const action = matrixLeaseHostAction({
        enrolled: true,
        agent: { ready: true },
        human: { ready: snapshot.state === 'ready', degraded: snapshot.degraded === true }
      })

      if (action === 'release') {
        void lease.release()
      } else if (action === 'proceed') {
        lease.start(executorId)
      }
    }

    f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Prepared)
    apply(f.latest())
    await vi.advanceTimersByTimeAsync(0)
    expect(lease.current.state).toBe('held')
    const held = lease.held(executorId)!

    // A 16 s router blip, as on 2026-10-17: several renewals' worth of time passes with the sync
    // reconnecting, and the turn keeps running under the same lease session.
    f.client.emit(ClientEvent.Sync, SyncState.Reconnecting, SyncState.Syncing, { error: new Error('network') })
    apply(f.latest())
    await vi.advanceTimersByTimeAsync(16_000)
    expect(turn.abort.signal.aborted).toBe(false)
    expect(lease.current.state).toBe('held')
    expect(held.signal.aborted).toBe(false)

    f.client.emit(ClientEvent.Sync, SyncState.Catchup, SyncState.Reconnecting)
    apply(f.latest())
    f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Catchup)
    apply(f.latest())
    expect(turn.abort.signal.aborted).toBe(false)
    // The same lease session throughout: it was renewed, never given up and taken again.
    expect(lease.held(executorId)?.since).toBe(held.since)
    expect(held.signal.aborted).toBe(false)
    expect(request.mock.calls.filter(([operation]) => operation === 'release')).toEqual([])

    // The same sync failing past its grace is an outage: the turn ends and the lease is given up.
    f.client.emit(ClientEvent.Sync, SyncState.Error, SyncState.Syncing, { error: new Error('502') })
    apply(f.latest())
    const acquires = () => request.mock.calls.filter(([operation]) => operation === 'acquire').length
    const before = acquires()
    await vi.advanceTimersByTimeAsync(MATRIX_SYNC_GRACE_MS - 1_000)
    expect(turn.abort.signal.aborted).toBe(false)
    expect(lease.current.state).toBe('held')
    // It kept renewing in the background the whole time.
    expect(acquires()).toBeGreaterThan(before)

    await vi.advanceTimersByTimeAsync(1_000)
    expect(f.latest().state).toBe('offline')
    apply(f.latest())
    await vi.advanceTimersByTimeAsync(0)
    expect(turn.abort.signal.aborted).toBe(true)
    expect(lease.current.state).toBe('idle')
    expect(held.signal.aborted).toBe(true)
    await f.sdk.stop()
  } finally {
    vi.useRealTimers()
  }
})

it('publishes a stopped client as offline and a refused token as an error at once (R4)', async () => {
  const f = await fixture()
  f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Prepared)
  expect(f.latest().state).toBe('ready')

  f.client.emit(ClientEvent.Sync, SyncState.Stopped, SyncState.Syncing)
  expect(f.latest().state).toBe('offline')
  expect(f.latest().degraded).toBeUndefined()

  f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Stopped)
  f.client.emit(ClientEvent.Sync, SyncState.Error, SyncState.Syncing, {
    error: Object.assign(new Error('token refused'), { errcode: 'M_UNKNOWN_TOKEN' })
  })
  expect(f.latest().state).toBe('error')
  expect(f.latest().degraded).toBeUndefined()
})

it('offers native notifications through the actual SDK session and push rules, never initial history or retired delivery', async () => {
  const notify = vi.fn()
  const f = await fixture(undefined, alice, 'DEVICE', true, notify)
  f.client.pushRules = {
    global: {
      override: [
        {
          rule_id: 'fixture',
          default: false,
          enabled: true,
          conditions: [],
          actions: [PushRuleActionName.Notify, { set_tweak: TweakName.Sound, value: 'default' }]
        }
      ]
    }
  }

  const incoming = (id: string) =>
    new MatrixEvent({
      type: EventType.RoomMessage,
      event_id: id,
      room_id: '!other:test',
      sender: bob,
      content: { msgtype: 'm.text', body: 'private text' }
    })

  const timeline = (e: MatrixEvent, liveEvent = true) =>
    f.client.emit(RoomEvent.Timeline, e, f.client.getRoom('!other:test')!, false, false, {
      liveEvent,
      timeline: f.client.getRoom('!other:test')!.getLiveTimeline()
    })

  const history = incoming('$history')
  timeline(history)
  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  f.client.emit(MatrixEventEvent.Decrypted, history)
  timeline(incoming('$cached'), false)
  expect(notify).not.toHaveBeenCalled()
  const fresh = incoming('$fresh')
  timeline(fresh)
  timeline(fresh)
  f.client.emit(MatrixEventEvent.Decrypted, fresh)
  expect(notify).toHaveBeenCalledExactlyOnceWith({
    roomId: '!other:test',
    eventId: '$fresh',
    sound: true,
    title: 'bob',
    body: 'private text'
  })
  const off = new MatrixEvent({ type: MATRIX_DISPLAY_EVENTS.notifications, content: { version: 1, value: false } })
  f.client.store.storeAccountDataEvents([off])
  f.client.emit(ClientEvent.AccountData, off, undefined)
  timeline(incoming('$disabled'))
  expect(notify).toHaveBeenCalledOnce()
  await f.sdk.stop()
  timeline(incoming('$retired'))
  expect(notify).toHaveBeenCalledOnce()
})

it('round-trips room modes through SDK push rules and retires a legacy channel override once', async () => {
  const targetRoomId = '!attention:test'
  const policy = defaultMatrixNotificationPolicy('UTC')
  policy.channelOverrides[targetRoomId] = 'nothing'
  policy.threadOverrides[targetRoomId] = { $thread: 'nothing' }
  const accountData = new Map<string, IContent>([[MATRIX_NOTIFICATION_POLICY_ACCOUNT_DATA, policy]])

  const rules: IPushRules = {
    global: {
      override: [{
        rule_id: RuleId.IsUserMention,
        default: true,
        enabled: true,
        actions: [PushRuleActionName.Notify, { set_tweak: TweakName.Highlight, value: true }],
        conditions: [{ kind: ConditionKind.EventPropertyContains, key: 'content.m\\.mentions.user_ids', value: alice }]
      }],
      content: [{
        rule_id: 'important', default: false, enabled: true, pattern: 'urgent',
        actions: [PushRuleActionName.Notify]
      }],
      room: [],
      underride: [{
        rule_id: RuleId.Message, default: true, enabled: false, actions: [PushRuleActionName.Notify],
        conditions: [{ kind: ConditionKind.EventMatch, key: 'type', pattern: EventType.RoomMessage }]
      }]
    }
  }

  const fetcher: typeof fetch = async (input, init) => {
    const path = new URL(String(input)).pathname.replace('/_matrix/client/v3', '')
    const method = init?.method

    if (path === '/pushrules/' && method === 'GET') {
      return Response.json(rules)
    }

    const data = path.match(/^\/user\/[^/]+\/account_data\/(.+)$/u)?.[1]

    if (data && method === 'GET') {
      return accountData.has(data)
        ? Response.json(accountData.get(data))
        : Response.json({ errcode: 'M_NOT_FOUND' }, { status: 404 })
    }

    const rule = path.match(/^\/pushrules\/global\/(room|override)\/([^/]+)$/u)

    if (rule && (method === 'PUT' || method === 'DELETE')) {
      const kind = rule[1] as 'room' | 'override'
      const id = decodeURIComponent(rule[2]!)
      const current = rules.global[kind]!.filter(value => value.rule_id !== id)
      rules.global[kind] = method === 'PUT'
        ? [{ ...JSON.parse(String(init?.body)), rule_id: id, default: false, enabled: true }, ...current]
        : current

      return Response.json({})
    }

    throw new Error(`Unexpected fixture request: ${method} ${path}`)
  }

  const notify = vi.fn()
  const { client, sdk, latest } = await fixture(fetcher, alice, 'DEVICE', true, notify)
  const target = plainRoomFixture(client, targetRoomId)
  vi.spyOn(target, 'getType').mockReturnValue(MATRIX_COMPANY_CHANNEL_TYPE)

  const writes = vi.mocked(client.setAccountDataRaw).mockImplementation(async (type, content) => {
    accountData.set(type, content)

    return {}
  })

  const sync = (type: string, content: IContent | undefined) => {
    const event = new MatrixEvent({ type, content })
    client.store.storeAccountDataEvents([event])

    if (type === EventType.PushRules) {
      client.setPushRules(content as IPushRules)
    }

    client.emit(ClientEvent.AccountData, event, undefined)
  }

  const projected = () => latest().rooms.find(value => value.id === targetRoomId)

  const timeline = (eventId: string, content: Record<string, unknown> = {}) => {
    const event = new MatrixEvent({
      event_id: eventId, room_id: targetRoomId, type: EventType.RoomMessage, sender: bob,
      content: { msgtype: 'm.text', body: 'hello', ...content }
    })

    client.emit(RoomEvent.Timeline, event, target, false, false, { liveEvent: true, timeline: target.getLiveTimeline() })
  }

  const mention = { 'm.mentions': { user_ids: [alice] } }

  sync(MATRIX_NOTIFICATION_POLICY_ACCOUNT_DATA, policy)
  sync(EventType.PushRules, rules)
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  expect(projected()?.notificationMode).toEqual({ mode: 'inherit', defaultLevel: 'mentions' })
  timeline('$legacy-off', mention)
  expect(notify).not.toHaveBeenCalled()
  expect(writes).not.toHaveBeenCalled()

  await sdk.command({ kind: 'roomNotificationMode', roomId: targetRoomId, mode: 'mentions' })
  expect(rules.global.room).toEqual([expect.objectContaining({ rule_id: targetRoomId, actions: [] })])
  expect(projected()?.notificationMode?.mode).toBe('mentions')
  expect(writes).toHaveBeenCalledExactlyOnceWith(expect.any(String), expect.objectContaining({
    change: { scope: 'channel', roomId: targetRoomId, level: 'inherit' }
  }))
  const tombstoneType = writes.mock.calls[0]![0]
  sync(tombstoneType, accountData.get(tombstoneType))
  timeline('$plain')
  timeline('$mention', mention)
  timeline('$keyword', { body: 'urgent' })
  expect(notify.mock.calls.map(([hint]) => hint.eventId)).toEqual(['$mention', '$keyword'])

  // A native Off override created by another client is applied on the next account-data sync.
  rules.global.room = []
  rules.global.override!.unshift({
    rule_id: targetRoomId, default: false, enabled: true, actions: [],
    conditions: [{ kind: ConditionKind.EventMatch, key: 'room_id', pattern: targetRoomId }]
  })
  sync(EventType.PushRules, rules)
  await vi.waitFor(() => expect(projected()).toMatchObject({ muted: true, notificationMode: { mode: 'nothing' } }))
  timeline('$muted-mention', mention)
  timeline('$muted-keyword', { body: 'urgent' })
  expect(notify).toHaveBeenCalledTimes(2)

  await sdk.command({ kind: 'roomNotificationMode', roomId: targetRoomId, mode: 'all' })
  expect(projected()?.notificationMode?.mode).toBe('all')
  timeline('$quiet-thread', { ...mention, 'm.relates_to': { rel_type: 'm.thread', event_id: '$thread' } })
  expect(notify).toHaveBeenCalledTimes(2)
  timeline('$all')
  expect(notify).toHaveBeenLastCalledWith({
    roomId: targetRoomId,
    eventId: '$all',
    sound: false,
    title: 'bob',
    body: 'hello'
  })

  // Restore Default in the other client removes the room rule. The synced tombstone
  // keeps legacy Off retired even though the aggregate account record still has it.
  rules.global.room = []
  sync(EventType.PushRules, rules)
  await vi.waitFor(() => expect(projected()?.notificationMode).toEqual({ mode: 'inherit', defaultLevel: 'mentions' }))
  expect(latest().notificationPolicy?.channelOverrides[targetRoomId]).toBeUndefined()
  timeline('$default-plain')
  timeline('$default-mention', mention)
  expect(notify.mock.calls.map(([hint]) => hint.eventId)).toEqual(['$mention', '$keyword', '$all', '$default-mention'])

  await sdk.command({ kind: 'mute', roomId: targetRoomId, muted: true })
  expect(rules.global.override?.[0]).toMatchObject({
    rule_id: targetRoomId, actions: [], conditions: [{ kind: ConditionKind.EventMatch, key: 'room_id', pattern: targetRoomId }]
  })
  timeline('$quick-mute', mention)
  expect(notify).toHaveBeenCalledTimes(4)
  await sdk.command({ kind: 'mute', roomId: targetRoomId, muted: false })
  expect(projected()?.notificationMode?.mode).toBe('inherit')
  expect(writes).toHaveBeenCalledOnce()
})

it('suppresses a marker-lag room through the authenticated binding in both SDK and native main', async () => {
  const host = { identity: { userId: alice, deviceId: 'DEVICE' } }
  const scope = { accountKey: 'alice-account', generation: 1 }
  const authority = new MatrixCompanyPrivateCosNotificationAuthority()
  const create = vi.fn(() => ({ once: vi.fn(), show: vi.fn(), close: vi.fn() }))
  let f!: Awaited<ReturnType<typeof fixture>>
  const native = createMatrixNotifications({
    current: () => ({ host, snapshot: f.latest(), focused: false, closing: false }),
    create,
    open: vi.fn(),
    privateCosBoundRoom: roomId => authority.has(scope, roomId)
  })
  const hints = vi.fn((hint: MatrixNotificationHint) => native.offer('human', host, hint))

  f = await fixture(undefined, alice, 'DEVICE', true, hints)
  f.client.pushRules = { global: { override: [{
    rule_id: 'fixture',
    default: false,
    enabled: true,
    conditions: [],
    actions: [PushRuleActionName.Notify]
  }] } }
  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)

  const companyId = '00000000-0000-4000-8000-87c6455cae48'
  const pair = {
    companyPrincipal: companyId,
    memberPrincipal: '00000000-0000-4000-8000-f6c6b8bb709f',
    membershipIncarnation: '00000000-0000-4000-8000-8a4e23bab81e'
  }
  authority.observe(scope, {
    schemaVersion: 1,
    state: 'ready',
    pair,
    greetingState: 'published',
    binding: {
      scope: { pair, authorityEpoch: 1, contextEpoch: 1, homeGeneration: 1 },
      agentPrincipal: '00000000-0000-4000-8000-f9ae298d66d3',
      agentUserId: '@private-cos:atum.example',
      executorId: '00000000-0000-4000-8000-31ba7dd260e2',
      homeId: '00000000-0000-4000-8000-7886f5c6d975',
      roomId: '!other:test',
      storeGeneration: 1,
      profileDigest: 'a'.repeat(64)
    }
  })
  await f.sdk.command({
    kind: 'companyPrivateCosNotificationRooms',
    roomIds: authority.roomIds(scope)
  })

  expect(f.latest().rooms.find(room => room.id === '!other:test')).not.toHaveProperty('companyPrivateCosBound')
  const event = new MatrixEvent({
    type: EventType.RoomMessage,
    event_id: '$marker-lag',
    room_id: '!other:test',
    sender: bob,
    content: { msgtype: 'm.text', body: 'private text' }
  })
  const other = f.client.getRoom('!other:test')!
  f.client.emit(RoomEvent.Timeline, event, other, false, false, {
    liveEvent: true,
    timeline: other.getLiveTimeline()
  })

  expect(hints).not.toHaveBeenCalled()
  native.offer('human', host, { roomId: '!other:test', eventId: '$main-defence', sound: true })
  expect(create).not.toHaveBeenCalled()
})

it('publishes current room and preference facts before the native alert, not after the timeline debounce', async () => {
  const host = { identity: { userId: alice, deviceId: 'DEVICE' } }
  let f!: Awaited<ReturnType<typeof fixture>>
  const create = vi.fn(() => ({ once: vi.fn(), show: vi.fn(), close: vi.fn() }))

  const native = createMatrixNotifications({ current: () => ({ host, snapshot: f.latest(), focused: false, closing: false }),
    create, open: vi.fn() })

  f = await fixture(undefined, alice, 'DEVICE', true, hint => native.offer('human', host, hint))
  f.client.pushRules = { global: { override: [{ rule_id: 'fixture', default: false, enabled: true, conditions: [],
    actions: [PushRuleActionName.Notify, { set_tweak: TweakName.Sound, value: 'default' }] }] } }
  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  const newRoom = room(f.client, '!new:test')
  f.client.emit(ClientEvent.Room, newRoom)
  expect(f.latest().rooms.some(each => each.id === newRoom.roomId)).toBe(false)

  const event = new MatrixEvent({ type: EventType.RoomMessage, room_id: newRoom.roomId, sender: bob,
    event_id: '$first-in-new-room', content: { msgtype: 'm.text', body: 'private' } })

  f.client.emit(RoomEvent.Timeline, event, newRoom, false, false, { liveEvent: true, timeline: newRoom.getLiveTimeline() })
  expect(create).toHaveBeenCalledOnce()
  expect(f.latest().rooms.some(each => each.id === newRoom.roomId)).toBe(true)
  const silent = new MatrixEvent({ type: MATRIX_DISPLAY_EVENTS.sound, content: { version: 1, value: false } })
  f.client.store.storeAccountDataEvents([silent])
  f.client.emit(ClientEvent.AccountData, silent, undefined)
  f.client.emit(RoomEvent.Timeline, new MatrixEvent({ ...event.event, event_id: '$silent' }), newRoom, false, false,
    { liveEvent: true, timeline: newRoom.getLiveTimeline() })
  expect(create).toHaveBeenLastCalledWith(expect.objectContaining({ silent: true }))
})

it('reports "connecting" once started and before its first sync, then ready (G1-13)', async () => {
  // Main starts an agent's model check as soon as that agent's host has loaded, so this
  // first snapshot always arrives during the check. It must not end the check.
  const { client, snapshots } = await fixture(undefined, alice, 'DEVICE', false)
  expect(snapshots.map(each => each.state)).toEqual(['connecting'])
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  expect(snapshots.at(-1)!.state).toBe('ready')
})

it('keeps sync ready and the other rooms projected when the notes snapshot projection fails', async () => {
  const f = await fixture(undefined, alice, 'DEVICE', false)
  const before = f.latest().notesSelf
  const getAccountData = f.client.getAccountData.bind(f.client)
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

  vi.spyOn(f.client, 'getAccountData').mockImplementation(type => {
    if (type === MATRIX_NOTES_SELF_ACCOUNT_DATA) {
      throw new Error('secret provider detail')
    }

    return getAccountData(type)
  })

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)

  expect(f.latest()).toMatchObject({ state: 'ready', notesSelf: before })
  expect(f.latest().rooms.map(room => room.id).sort()).toEqual(['!first:test', '!other:test'])
  expect(warn).toHaveBeenCalledWith('[matrix] notes-self projection failed (snapshot)')
  expect(warn.mock.calls.flat().join(' ')).not.toContain('secret provider detail')
})

it('fails closed without destabilizing readiness when notes use and send projections fail', async () => {
  const f = await fixture(undefined, alice, 'DEVICE', false)
  const notes = notesRoomFixture(f.client, '!notes:test')
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)

  const getRooms = vi.spyOn(f.client, 'getRooms').mockImplementation(() => {
    throw new Error('secret room projection detail')
  })

  await expect(f.sdk.command({
    kind: 'draft',
    identity: { userId: alice, deviceId: 'DEVICE' },
    roomId: notes.roomId,
    text: 'private draft'
  })).rejects.toThrow('matrix_draft_room_unavailable')
  await expect(f.sdk.command({ kind: 'send', roomId: notes.roomId, body: 'private note' }))
    .rejects.toThrow('matrix_notes_self_unavailable')

  expect(warn).toHaveBeenCalledWith('[matrix] notes-self projection failed (can-use)')
  expect(warn).toHaveBeenCalledWith('[matrix] notes-self projection failed (assert-send)')
  expect(warn.mock.calls.flat().join(' ')).not.toContain('secret room projection detail')

  getRooms.mockRestore()
  f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Prepared)
  expect(f.latest().state).toBe('ready')
})

it('restores the last conversation only after initial sync, never over newer intent or on reconnect', async () => {
  const selection = roomSelection(localStorage, alice, 'DEVICE')
  selection.write('!other:test')
  const { client, sdk, latest } = await fixture(undefined, alice, 'DEVICE', false)
  expect(latest().roomId).toBeNull()
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  expect(latest().roomId).toBe('!other:test')
  await sdk.command({ kind: 'select', roomId: '!first:test' })
  expect(selection.read()).toBe('!first:test')
  selection.write('!other:test')
  client.emit(ClientEvent.Sync, SyncState.Stopped, SyncState.Prepared)
  client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Error)
  expect(latest().roomId).toBe('!first:test')
})

it.each(['leave', 'ban', 'missing', 'ignored-invite'])('does not restore a %s room', async kind => {
  const selection = roomSelection(localStorage, alice, 'DEVICE')
  selection.write('!other:test')
  const { client, latest } = await fixture(undefined, alice, 'DEVICE', false)

  if (kind === 'missing') {
    client.store.removeRoom('!other:test')
  } else if (kind === 'ignored-invite') {
    room(client, '!other:test', 'invite', true)
    vi.spyOn(client, 'isUserIgnored').mockReturnValue(true)
  } else {
    client.getRoom('!other:test')!.updateMyMembership(kind)
  }

  client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  expect(latest().roomId).toBeNull()
  expect(selection.read()).toBeNull()
})

it('an early explicit selection wins over restoration and leave clears the pointer', async () => {
  roomSelection(localStorage, alice, 'DEVICE').write('!other:test')
  const { client, sdk, latest } = await fixture()
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  expect(latest().roomId).toBe('!first:test')
  vi.spyOn(client, 'leave').mockResolvedValue({})
  await sdk.command({ kind: 'leave', roomId: '!first:test' })
  expect(roomSelection(localStorage, alice, 'DEVICE').read()).toBeNull()
})

it('uses standard tag-specific SDK writes and waits for real tags to change the projection', async () => {
  const { client, sdk, latest } = await fixture()
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  const add = vi.spyOn(client, 'setRoomTag').mockResolvedValue({})
  const remove = vi.spyOn(client, 'deleteRoomTag').mockResolvedValue({})
  const selected = client.getRoom('!first:test')!
  await sdk.command({ kind: 'favourite', roomId: selected.roomId, favourite: true })
  expect(add).toHaveBeenCalledExactlyOnceWith(selected.roomId, 'm.favourite')
  expect(latest().rooms.find(room => room.id === selected.roomId)?.favourite).toBe(false)
  selected.addTags(
    new MatrixEvent({ type: EventType.Tag, content: { tags: { 'm.favourite': { order: 0.25 }, 'u.work': {} } } })
  )
  client.emit(RoomEvent.AccountData, new MatrixEvent({ type: EventType.Tag }), selected)
  await vi.waitFor(() =>
    expect(latest().rooms.find(room => room.id === selected.roomId)).toMatchObject({
      favourite: true,
      favouriteOrder: 0.25
    })
  )
  await sdk.command({ kind: 'favourite', roomId: selected.roomId, favourite: false })
  expect(remove).toHaveBeenCalledExactlyOnceWith(selected.roomId, 'm.favourite')
  expect(selected.tags).toHaveProperty('u.work')
  remove.mockRejectedValue(new Error('M_FORBIDDEN'))
  await expect(sdk.command({ kind: 'favourite', roomId: selected.roomId, favourite: false })).rejects.toThrow(
    'M_FORBIDDEN'
  )
  expect(selected.tags).toHaveProperty('m.favourite')
})

it('marks low priority with the standard m.lowpriority tag, never both it and m.favourite', async () => {
  const { client, sdk, latest } = await fixture()
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  const add = vi.spyOn(client, 'setRoomTag').mockResolvedValue({})
  const remove = vi.spyOn(client, 'deleteRoomTag').mockResolvedValue({})
  const selected = client.getRoom('!first:test')!

  await sdk.command({ kind: 'lowPriority', roomId: selected.roomId, lowPriority: true })
  expect(add).toHaveBeenCalledExactlyOnceWith(selected.roomId, 'm.lowpriority')
  expect(remove).not.toHaveBeenCalled()
  // Sync, not the command, changes the projection.
  expect(latest().rooms.find(room => room.id === selected.roomId)?.lowPriority).toBeUndefined()
  selected.addTags(new MatrixEvent({ type: EventType.Tag, content: { tags: { 'm.lowpriority': {}, 'u.work': {} } } }))
  client.emit(RoomEvent.AccountData, new MatrixEvent({ type: EventType.Tag }), selected)
  await vi.waitFor(() => expect(latest().rooms.find(room => room.id === selected.roomId)?.lowPriority).toBe(true))

  // Pinning a low priority chat takes it out of low priority.
  add.mockClear()
  await sdk.command({ kind: 'favourite', roomId: selected.roomId, favourite: true })
  expect(add).toHaveBeenCalledExactlyOnceWith(selected.roomId, 'm.favourite')
  expect(remove).toHaveBeenCalledExactlyOnceWith(selected.roomId, 'm.lowpriority')

  // And marking a pinned chat low priority unpins it.
  selected.addTags(new MatrixEvent({ type: EventType.Tag, content: { tags: { 'm.favourite': {} } } }))
  add.mockClear()
  remove.mockClear()
  await sdk.command({ kind: 'lowPriority', roomId: selected.roomId, lowPriority: true })
  expect(add).toHaveBeenCalledExactlyOnceWith(selected.roomId, 'm.lowpriority')
  expect(remove).toHaveBeenCalledExactlyOnceWith(selected.roomId, 'm.favourite')

  remove.mockClear()
  await sdk.command({ kind: 'lowPriority', roomId: selected.roomId, lowPriority: false })
  expect(remove).toHaveBeenCalledExactlyOnceWith(selected.roomId, 'm.lowpriority')

  room(client, '!invited:test', 'invite')
  add.mockClear()

  for (const roomId of ['!missing:test', '!invited:test']) {
    await expect(sdk.command({ kind: 'lowPriority', roomId, lowPriority: true })).rejects.toThrow(
      'matrix_low_priority_unavailable'
    )
  }

  expect(add).not.toHaveBeenCalled()
})

it('does not write favourites for absent, invited, left or offline rooms', async () => {
  const { client, sdk } = await fixture()
  const add = vi.spyOn(client, 'setRoomTag')
  await expect(sdk.command({ kind: 'favourite', roomId: '!first:test', favourite: true })).rejects.toThrow()
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  room(client, '!invited:test', 'invite')
  room(client, '!left:test', 'leave')

  for (const roomId of ['!missing:test', '!invited:test', '!left:test']) {
    await expect(sdk.command({ kind: 'favourite', roomId, favourite: true })).rejects.toThrow(
      'matrix_favourite_unavailable'
    )
  }

  expect(add).not.toHaveBeenCalled()
})

it('a delayed create does not steal a newer room selection', async () => {
  const { client, sdk, latest } = await fixture()
  const pending = deferred<{ room_id: string }>()
  vi.spyOn(client, 'createRoom').mockReturnValue(pending.promise)
  const operation = sdk.command({ kind: 'create', name: 'New', invite: [] })
  await sdk.command({ kind: 'select', roomId: '!other:test' })
  pending.resolve({ room_id: '!new:test' })
  expect(await operation).toBe('!new:test')
  expect(latest().roomId).toBe('!other:test')
})

it('trusted assistant creation uses the same SDK lifecycle but adds the immutable room type', async () => {
  const { client, sdk, latest } = await fixture()
  vi.spyOn(client, 'getJoinedRooms').mockResolvedValue({ joined_rooms: [] })
  vi.spyOn(client, 'createRoom').mockResolvedValue({ room_id: '!assistant:test' })
  expect(await sdk.command({ kind: 'createAssistant', name: '', invite: [bob], direct: true })).toBe('!assistant:test')
  expect(client.createRoom).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ creation_content: { type: MATRIX_ASSISTANT_ROOM_TYPE } })
  )
  expect(latest().roomId).toBe('!assistant:test')
})

it('a controller bootstrap creates the typed room as the agent and grants its owner administration', async () => {
  const { client, sdk } = await fixture()
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  vi.spyOn(client, 'getJoinedRooms').mockResolvedValue({ joined_rooms: [] })
  const create = vi.spyOn(client, 'createRoom').mockResolvedValue({ room_id: '!phone-assistant:test' })
  await expect(sdk.command({ kind: 'ensureAssistantConversation', ownerId: bob }))
    .resolves.toBe('!phone-assistant:test')
  expect(create).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    invite: [bob],
    is_direct: true,
    creation_content: { type: MATRIX_ASSISTANT_ROOM_TYPE },
    power_level_content_override: { users: { [alice]: 100, [bob]: 100 } }
  }))
})

it('a controller bootstrap reuses its agent-created room while the owner is still invited', async () => {
  const { client, sdk } = await fixture()
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  vi.spyOn(client, 'getJoinedRooms').mockResolvedValue({ joined_rooms: ['!pending-phone-assistant:test'] })
  vi.spyOn(client, 'getRoom').mockReturnValue(null)
  vi.spyOn(client, 'roomState').mockResolvedValue([
    {
      type: EventType.RoomCreate, state_key: '', room_id: '!pending-phone-assistant:test',
      event_id: '$create', sender: alice, origin_server_ts: 1,
      content: { type: MATRIX_ASSISTANT_ROOM_TYPE }
    },
    {
      type: EventType.RoomHistoryVisibility, state_key: '', room_id: '!pending-phone-assistant:test',
      event_id: '$history', sender: alice, origin_server_ts: 2,
      content: { history_visibility: 'invited' }
    },
    {
      type: EventType.RoomPowerLevels, state_key: '', room_id: '!pending-phone-assistant:test',
      event_id: '$power', sender: alice, origin_server_ts: 3,
      content: { users: { [alice]: 100, [bob]: 100 } }
    },
    {
      type: EventType.RoomMember, state_key: alice, room_id: '!pending-phone-assistant:test',
      event_id: '$agent', sender: alice, origin_server_ts: 4,
      content: { membership: 'join' }
    },
    {
      type: EventType.RoomMember, state_key: bob, room_id: '!pending-phone-assistant:test',
      event_id: '$owner', sender: alice, origin_server_ts: 5,
      content: { membership: 'invite' }
    }
  ])
  const create = vi.spyOn(client, 'createRoom')

  await expect(sdk.command({ kind: 'ensureAssistantConversation', ownerId: bob }))
    .resolves.toBe('!pending-phone-assistant:test')
  expect(create).not.toHaveBeenCalled()
})

it('a controller bootstrap adopts an owner-created invitation instead of making the reverse room', async () => {
  const { client, sdk } = await fixture(undefined, alice, 'AGENT', false)
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  vi.spyOn(client, 'getJoinedRooms').mockResolvedValue({ joined_rooms: [] })
  holdAssistantRoom(client, '!owner-first:test', {
    ownerId: bob,
    agentId: alice,
    creator: bob,
    ownerMembership: 'join',
    agentMembership: 'invite'
  })
  vi.spyOn(client, 'joinRoom').mockImplementation(async roomId => {
    holdAssistantRoom(client, roomId, {
      ownerId: bob,
      agentId: alice,
      creator: bob,
      ownerMembership: 'join',
      agentMembership: 'join'
    })

    return client.getRoom(roomId)!
  })
  vi.spyOn(client, 'roomState').mockResolvedValue(
    assistantRoomState('!owner-first:test', {
      ownerId: bob,
      agentId: alice,
      creator: bob,
      ownerMembership: 'join',
      agentMembership: 'join'
    }) as never
  )
  const create = vi.spyOn(client, 'createRoom')

  await expect(sdk.command({ kind: 'ensureAssistantConversation', ownerId: bob }))
    .resolves.toBe('!owner-first:test')
  expect(client.joinRoom).toHaveBeenCalledExactlyOnceWith('!owner-first:test')
  expect(create).not.toHaveBeenCalled()
})

it('concurrent first-run creators converge on the controller room instead of leaving two rooms', async () => {
  const owner = await fixture(undefined, bob, 'OWNER', false)
  const agent = await fixture(undefined, alice, 'AGENT', false)
  owner.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  agent.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  vi.spyOn(owner.client, 'getJoinedRooms').mockResolvedValue({ joined_rooms: [] })
  vi.spyOn(agent.client, 'getJoinedRooms').mockResolvedValue({ joined_rooms: [] })
  const roomId = '!controller-wins:test'
  const ownerCreate = vi.spyOn(owner.client, 'createRoom')

  const agentCreate = vi.spyOn(agent.client, 'createRoom').mockImplementation(async () => {
    const invitation = {
      ownerId: bob,
      agentId: alice,
      creator: alice,
      ownerMembership: 'invite' as const,
      agentMembership: 'join' as const
    }

    holdAssistantRoom(owner.client, roomId, invitation)
    holdAssistantRoom(agent.client, roomId, invitation)

    return { room_id: roomId }
  })

  vi.spyOn(owner.client, 'joinRoom').mockImplementation(async joined => {
    holdAssistantRoom(owner.client, joined, {
      ownerId: bob,
      agentId: alice,
      creator: alice,
      ownerMembership: 'join',
      agentMembership: 'join'
    })

    return owner.client.getRoom(joined)!
  })
  vi.spyOn(owner.client, 'roomState').mockImplementation(async joined =>
    assistantRoomState(joined, {
      ownerId: bob,
      agentId: alice,
      creator: alice,
      ownerMembership: 'join',
      agentMembership: 'join'
    }) as never
  )

  const ownerOpening = owner.sdk.command({
    kind: 'createAssistant',
    name: '',
    invite: [alice],
    direct: true,
    adoptAgentInvite: true
  })

  const controllerBootstrap = agent.sdk.command({ kind: 'ensureAssistantConversation', ownerId: bob })

  await expect(Promise.all([ownerOpening, controllerBootstrap])).resolves.toEqual([roomId, roomId])
  expect(agentCreate).toHaveBeenCalledOnce()
  expect(ownerCreate).not.toHaveBeenCalled()
  expect(owner.client.joinRoom).toHaveBeenCalledExactlyOnceWith(roomId)
})

function ownerFirstRunSetup(
  fixtureValue: Awaited<ReturnType<typeof fixture>>,
  options: { arrivesAfterMs: number | null; history: 'empty' | 'messages' | 'fails' }
) {
  const { client } = fixtureValue
  vi.spyOn(client, 'getJoinedRooms').mockResolvedValue({ joined_rooms: [] })

  const create = vi.spyOn(client, 'createRoom').mockImplementation(async () => {
    if (options.arrivesAfterMs !== null) {
      setTimeout(() => {
        const invitation = holdAssistantRoom(client, '!controller:test', {
          ownerId: bob, agentId: alice, creator: alice,
          ownerMembership: 'invite', agentMembership: 'join'
        })

        client.emit(ClientEvent.Room, invitation)
      }, options.arrivesAfterMs)
    }

    return { room_id: '!owner:test' }
  })

  const join = vi.spyOn(client, 'joinRoom').mockImplementation(async roomId => {
    holdAssistantRoom(client, roomId, {
      ownerId: bob, agentId: alice, creator: alice,
      ownerMembership: 'join', agentMembership: 'join'
    })

    return client.getRoom(roomId)!
  })

  vi.spyOn(client, 'roomState').mockImplementation(async roomId =>
    assistantRoomState(roomId, {
      ownerId: bob, agentId: alice, creator: alice,
      ownerMembership: 'join', agentMembership: 'join'
    }) as never
  )

  const stateOnly = [
    { type: EventType.RoomMember, state_key: bob },
    { type: EventType.RoomMember, state_key: alice },
    { type: EventType.RoomHistoryVisibility, state_key: '' },
    { type: EventType.RoomCreate, state_key: '' }
  ]

  const history = vi.spyOn(client, 'createMessagesRequest').mockImplementation(async () => {
    if (options.history === 'fails') {throw new Error('network')}

    return { chunk: options.history === 'messages'
      ? [{ type: EventType.RoomMessage, event_id: '$message' }, ...stateOnly]
      : stateOnly } as never
  })

  const leave = vi.spyOn(client, 'leave').mockResolvedValue({} as never)

  return { create, history, join, leave }
}

const createFirstAssistant: MatrixSdkCommand = {
  kind: 'createAssistant', name: '', invite: [alice], direct: true, adoptAgentInvite: true
}

it('adopts a controller invite that crosses the post-create settle and leaves the empty owner room', async () => {
  const value = await fixture(undefined, bob, 'OWNER', false)
  value.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  const calls = ownerFirstRunSetup(value, { arrivesAfterMs: 300, history: 'empty' })
  await expect(value.sdk.command(createFirstAssistant)).resolves.toBe('!controller:test')
  expect(calls.create).toHaveBeenCalledOnce()
  expect(calls.join).toHaveBeenCalledExactlyOnceWith('!controller:test')
  expect(calls.leave).toHaveBeenCalledExactlyOnceWith('!owner:test')
  expect(value.latest().roomId).toBe('!controller:test')
})

it('keeps a crossing owner room that already has a message while selecting the controller room', async () => {
  const value = await fixture(undefined, bob, 'OWNER', false)
  value.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  const calls = ownerFirstRunSetup(value, { arrivesAfterMs: 300, history: 'messages' })
  await expect(value.sdk.command(createFirstAssistant)).resolves.toBe('!controller:test')
  expect(calls.leave).not.toHaveBeenCalled()
  expect(value.latest().roomId).toBe('!controller:test')
})

it('keeps a crossing owner room when its history cannot be read', async () => {
  const value = await fixture(undefined, bob, 'OWNER', false)
  value.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  const calls = ownerFirstRunSetup(value, { arrivesAfterMs: 300, history: 'fails' })
  await expect(value.sdk.command(createFirstAssistant)).resolves.toBe('!controller:test')
  expect(calls.leave).not.toHaveBeenCalled()
})

it('falls back to the owner room after the bounded roughly-two-second invite wait expires', async () => {
  const value = await fixture(undefined, bob, 'OWNER', false)
  value.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  const calls = ownerFirstRunSetup(value, { arrivesAfterMs: null, history: 'empty' })
  const started = Date.now()
  await expect(value.sdk.command(createFirstAssistant)).resolves.toBe('!owner:test')
  expect(calls.create).toHaveBeenCalledOnce()
  expect(Date.now() - started).toBeGreaterThanOrEqual(
    MATRIX_ASSISTANT_INVITE_WAIT_MS + MATRIX_ASSISTANT_POST_CREATE_SETTLE_MS - 100
  )
})

it('reconciles one invite arriving after the settle without leaving an active owner room', async () => {
  const value = await fixture(undefined, bob, 'OWNER', false)
  value.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  const calls = ownerFirstRunSetup(value, { arrivesAfterMs: 1_200, history: 'messages' })
  await expect(value.sdk.command(createFirstAssistant)).resolves.toBe('!owner:test')
  await vi.waitFor(() => expect(value.latest().roomId).toBe('!controller:test'), { timeout: 3_000 })
  expect(calls.join).toHaveBeenCalledExactlyOnceWith('!controller:test')
  expect(calls.leave).not.toHaveBeenCalled()
})

it('retries a stale invite join, then falls through to owner creation instead of failing first run', async () => {
  const value = await fixture(undefined, bob, 'OWNER', false)
  value.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  const calls = ownerFirstRunSetup(value, { arrivesAfterMs: null, history: 'empty' })
  holdAssistantRoom(value.client, '!stale-controller:test', {
    ownerId: bob, agentId: alice, creator: alice,
    ownerMembership: 'invite', agentMembership: 'join'
  })
  calls.join.mockRejectedValue(Object.assign(new Error('forbidden'), { errcode: 'M_FORBIDDEN' }))
  await expect(value.sdk.command(createFirstAssistant)).resolves.toBe('!owner:test')
  expect(calls.join.mock.calls.length).toBeGreaterThanOrEqual(3)
  expect(calls.create).toHaveBeenCalledOnce()
})

it('returns the already-created owner room when a crossing invite cannot be joined', async () => {
  const value = await fixture(undefined, bob, 'OWNER', false)
  value.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  const calls = ownerFirstRunSetup(value, { arrivesAfterMs: 300, history: 'empty' })
  calls.join.mockRejectedValue(new Error('temporary'))
  await expect(value.sdk.command(createFirstAssistant)).resolves.toBe('!owner:test')
  expect(calls.create).toHaveBeenCalledOnce()
  expect(calls.leave).not.toHaveBeenCalled()
  expect(value.latest().roomId).toBe('!owner:test')
})

it('does not fall back after joining a crossing invite whose full state cannot be validated', async () => {
  const value = await fixture(undefined, bob, 'OWNER', false)
  value.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  const calls = ownerFirstRunSetup(value, { arrivesAfterMs: 300, history: 'empty' })
  vi.mocked(value.client.roomState).mockRejectedValue(new Error('temporary'))
  await expect(value.sdk.command(createFirstAssistant)).rejects.toThrow('matrix_assistant_room_adoption_uncertain')
  expect(calls.create).toHaveBeenCalledOnce()
  expect(calls.leave).not.toHaveBeenCalled()
})

it('controller bootstrap keeps its joined main instead of adopting a newer pending owner invite', async () => {
  const value = await fixture(undefined, alice, 'AGENT', false)
  value.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  holdAssistantRoom(value.client, '!joined-main:test', {
    ownerId: bob, agentId: alice, creator: bob,
    ownerMembership: 'join', agentMembership: 'join'
  })
  holdAssistantRoom(value.client, '!pending-owner:test', {
    ownerId: bob, agentId: alice, creator: bob,
    ownerMembership: 'join', agentMembership: 'invite'
  })
  vi.spyOn(value.client, 'getJoinedRooms').mockResolvedValue({ joined_rooms: ['!joined-main:test'] })
  vi.spyOn(value.client, 'roomState').mockResolvedValue(
    assistantRoomState('!joined-main:test', {
      ownerId: bob, agentId: alice, creator: bob,
      ownerMembership: 'join', agentMembership: 'join'
    }) as never
  )
  const join = vi.spyOn(value.client, 'joinRoom')
  await expect(value.sdk.command({ kind: 'ensureAssistantConversation', ownerId: bob }))
    .resolves.toBe('!joined-main:test')
  expect(join).not.toHaveBeenCalled()
})

it('rejects a retired assistant invitation with no enrollment before sending any SDK invite', async () => {
  const { client, sdk } = await fixture()
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  vi.spyOn(client, 'roomState').mockResolvedValue([
    {
      type: EventType.RoomCreate,
      state_key: '',
      content: { type: MATRIX_ASSISTANT_ROOM_TYPE },
      event_id: '$create',
      sender: alice,
      room_id: '!first:test',
      origin_server_ts: 1
    }
  ])
  const invite = vi.spyOn(client, 'invite')
  await expect(sdk.command({ kind: 'inviteHuman', roomId: '!first:test', userId: bob })).rejects.toThrow(
    'matrix_private_assistant_room_required'
  )
  expect(invite).not.toHaveBeenCalled()
})

it('does not read room state or invite while offline', async () => {
  const { client, sdk } = await fixture()
  const read = vi.spyOn(client, 'roomState')
  const invite = vi.spyOn(client, 'invite')
  await expect(sdk.command({ kind: 'inviteHuman', roomId: '!first:test', userId: bob })).rejects.toThrow(
    'matrix_offline'
  )
  expect(read).not.toHaveBeenCalled()
  expect(invite).not.toHaveBeenCalled()
})

it('does not invite when readiness is lost during the full room-state read', async () => {
  const { client, sdk } = await fixture()
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  const pending = deferred<Awaited<ReturnType<MatrixClient['roomState']>>>()
  vi.spyOn(client, 'roomState').mockReturnValue(pending.promise)
  const invite = vi.spyOn(client, 'invite')
  const operation = sdk.command({ kind: 'inviteHuman', roomId: '!first:test', userId: bob })
  const rejected = expect(operation).rejects.toThrow('matrix_private_assistant_room_required')
  client.emit(ClientEvent.Sync, SyncState.Stopped, SyncState.Prepared)
  pending.resolve([])
  await rejected
  expect(invite).not.toHaveBeenCalled()
})

it('a delayed join preserves selection and records the incoming standard DM hint', async () => {
  const { client, sdk, latest } = await fixture()
  const invited = room(client, '!invite:test', 'invite', true)
  const pending = deferred<Room>()
  vi.spyOn(client, 'joinRoom').mockReturnValue(pending.promise)
  const operation = sdk.command({ kind: 'join', roomId: invited.roomId })
  await sdk.command({ kind: 'select', roomId: '!other:test' })
  pending.resolve(invited)
  await operation
  expect(latest().roomId).toBe('!other:test')
  await vi.waitFor(() =>
    expect(client.setAccountDataRaw).toHaveBeenCalledWith(EventType.Direct, { [bob]: [invited.roomId] })
  )
})

it('a background company invitation join does not select the room', async () => {
  const { client, sdk, latest } = await fixture()
  const invited = room(client, '!private-cos-invite:test', 'invite', true)
  vi.spyOn(client, 'joinRoom').mockResolvedValue(invited)
  await sdk.command({ kind: 'select', roomId: '!other:test' })

  await sdk.command({ kind: 'join', roomId: invited.roomId, select: false })

  expect(latest().roomId).toBe('!other:test')
})

it('leaving a previous room does not clear the newly selected room', async () => {
  const { client, sdk, latest } = await fixture()
  const pending = deferred<{}>()
  vi.spyOn(client, 'leave').mockReturnValue(pending.promise)
  const operation = sdk.command({ kind: 'leave', roomId: '!first:test' })
  await sdk.command({ kind: 'select', roomId: '!other:test' })
  pending.resolve({})
  await operation
  expect(latest().roomId).toBe('!other:test')
})

it('returns successful creation without waiting for optional DM metadata, then reports metadata failure', async () => {
  const { client, sdk, latest } = await fixture()
  vi.spyOn(client, 'createRoom').mockResolvedValue({ room_id: '!new:test' })
  const pending = deferred<Record<string, string[]>>()
  vi.mocked(client.getAccountDataFromServer).mockReturnValue(pending.promise)
  vi.mocked(client.setAccountDataRaw).mockRejectedValue(new Error('offline'))
  expect(await sdk.command({ kind: 'create', name: 'Bob', invite: [bob], direct: true })).toBe('!new:test')
  expect(latest().roomId).toBe('!new:test')
  expect(client.setAccountDataRaw).not.toHaveBeenCalled()
  pending.resolve({})
  await vi.waitFor(() => expect(latest().error).toBe('matrix_direct_mapping_pending'))
  expect(client.createRoom).toHaveBeenCalledTimes(1)
  await sdk.command({ kind: 'select', roomId: '!other:test' })
  expect(latest().error).toBeNull()
})

it.each([
  ['with only the owner’s assistants, shows its members the group’s history like any group', [], 'shared'],
  ['with people, shows its members the group’s history', [bob], 'shared']
])('makes a group %s', async (_name, people, history) => {
  const { client, sdk } = await fixture()
  const create = vi.spyOn(client, 'createRoom').mockResolvedValue({ room_id: '!new:test' })
  await sdk.command({ kind: 'createGroup', name: 'Plans', invite: people, agents: ['@gigi:test'] })
  const state = create.mock.calls[0][0].initial_state ?? []
  expect(state.some(each => each.type === EventType.RoomEncryption)).toBe(false)
  expect(state.find(each => each.type === EventType.RoomHistoryVisibility)?.content).toEqual({
    history_visibility: history
  })
})

it('does not publish or write pending metadata after the SDK is stopped', async () => {
  const { client, sdk, snapshots } = await fixture()
  vi.spyOn(client, 'createRoom').mockResolvedValue({ room_id: '!new:test' })
  const pending = deferred<Record<string, string[]>>()
  vi.mocked(client.getAccountDataFromServer).mockReturnValue(pending.promise)
  await sdk.command({ kind: 'create', name: 'Bob', invite: [bob], direct: true })
  await sdk.stop()
  const count = snapshots.length
  pending.resolve({})
  await pending.promise
  await Promise.resolve()
  expect(client.setAccountDataRaw).not.toHaveBeenCalled()
  expect(snapshots).toHaveLength(count)
  await expect(sdk.command({ kind: 'select', roomId: '!first:test' })).rejects.toThrow('matrix_sdk_stopped')
})

it('serializes this client’s optional DM writes without serializing room creation', async () => {
  const { client, sdk } = await fixture()
  // Keep the actual SDK read/setAccountData semantics: reads are cached after
  // sync, and HTTP PUT success is not yet a cache update.
  vi.mocked(client.getAccountDataFromServer).mockRestore()
  vi.spyOn(client, 'isInitialSyncComplete').mockReturnValue(true)
  client.clientRunning = true

  const echo = (content: Record<string, string[]>) => {
    const event = new MatrixEvent({ type: EventType.Direct, content })
    client.store.storeAccountDataEvents([event])
    client.emit(ClientEvent.AccountData, event, undefined)
  }

  vi.spyOn(client, 'createRoom')
    .mockResolvedValueOnce({ room_id: '!one:test' })
    .mockResolvedValueOnce({ room_id: '!two:test' })
  await sdk.command({ kind: 'create', name: 'Bob', invite: [bob], direct: true })
  await sdk.command({ kind: 'create', name: 'Carol', invite: ['@carol:test'], direct: true })
  expect(client.createRoom).toHaveBeenCalledTimes(2)
  // Drain already queued microtasks before deliberately delivering the sync echo.
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(client.setAccountDataRaw).toHaveBeenCalledTimes(1)
  echo({ [bob]: ['!one:test'] })
  await vi.waitFor(() => expect(client.setAccountDataRaw).toHaveBeenCalledTimes(2))
  const expected = { [bob]: ['!one:test'], '@carol:test': ['!two:test'] }
  expect(client.setAccountDataRaw).toHaveBeenLastCalledWith(EventType.Direct, expected)
  echo(expected)
})

it('uses the SDK encrypted-message permission and retains a kicked selected room as read-only', async () => {
  const { client, sdk, latest } = await fixture()
  const selected = client.getRoom('!first:test')!

  const powers = (encrypted: number, plaintext: number) =>
    selected.currentState.setStateEvents([
      new MatrixEvent({
        type: EventType.RoomPowerLevels,
        state_key: '',
        room_id: selected.roomId,
        sender: alice,
        content: { events: { [EventType.RoomMessageEncrypted]: encrypted, [EventType.RoomMessage]: plaintext } }
      })
    ])

  powers(50, 0)
  await sdk.command({ kind: 'select', roomId: selected.roomId })
  expect(latest().canSend).toBe(false)
  powers(0, 50)
  await sdk.command({ kind: 'select', roomId: selected.roomId })
  expect(latest().canSend).toBe(true)
  selected.updateMyMembership('leave')
  client.emit(RoomEvent.MyMembership, selected, 'leave', 'join')
  await vi.waitFor(() => expect(latest().canSend).toBe(false))
  expect(latest().roomId).toBeNull()
  expect(latest().rooms.find(value => value.id === selected.roomId)).toBeUndefined()
})

async function readFixture(fetcher?: typeof fetch) {
  const value = await fixture(fetcher)
  const selected = value.client.getRoom('!first:test')!
  selected.currentState.setStateEvents([
    new MatrixEvent({
      type: EventType.RoomMember,
      room_id: selected.roomId,
      state_key: bob,
      sender: bob,
      content: { membership: 'join' }
    })
  ])

  const first = new MatrixEvent({
    event_id: '$first',
    room_id: selected.roomId,
    type: EventType.RoomMessage,
    sender: alice,
    origin_server_ts: 200,
    content: { msgtype: 'm.text', body: 'First' }
  })

  const last = new MatrixEvent({
    event_id: '$last',
    room_id: selected.roomId,
    type: EventType.RoomMessage,
    sender: bob,
    origin_server_ts: 100,
    content: { msgtype: 'm.text', body: 'Last despite earlier clock' }
  })

  await selected.addLiveEvents([first, last], { addToState: true })
  const write = vi.spyOn(value.client, 'setRoomReadMarkersHttpRequest').mockResolvedValue({})
  value.client.emit(ClientEvent.Sync, SyncState.Syncing, null)

  let receiptTime = 0

  const receipt = (userId: string, eventId: string, synthetic = false, type = 'm.read') => {
    const event = new MatrixEvent({
      type: EventType.Receipt,
      content: { [eventId]: { [type]: { [userId]: { ts: ++receiptTime } } } }
    })

    selected.addReceipt(event, synthetic)
    value.client.emit(RoomEvent.Receipt, event, selected)
  }

  const marker = (eventId: string) => {
    const event = new MatrixEvent({ type: EventType.FullyRead, content: { event_id: eventId } })
    selected.addAccountData([event])
    value.client.emit(RoomEvent.AccountData, event, selected)
  }

  return { ...value, selected, first, last, write, receipt, marker }
}

function ignoreEcho(client: MatrixClient, users: string[]) {
  const event = new MatrixEvent({
    type: EventType.IgnoredUserList,
    content: {
      ignored_users: Object.fromEntries(users.map(id => [id, {}]))
    }
  })

  client.store.storeAccountDataEvents([event])
  client.emit(ClientEvent.AccountData, event, undefined)
}

it('freezes the fully-read marker for one room visit before receipts can advance it', async () => {
  const f = await readFixture()
  await f.sdk.command({ kind: 'select', roomId: '!other:test' })
  f.marker('$first')
  await f.sdk.command({ kind: 'select', roomId: f.selected.roomId })
  expect(f.latest().readMarkerEventId).toBe('$first')

  f.marker('$last')
  expect(f.latest().readMarkerEventId).toBe('$first')

  await f.sdk.command({ kind: 'select', roomId: '!other:test' })
  await f.sdk.command({ kind: 'select', roomId: f.selected.roomId })
  expect(f.latest().readMarkerEventId).toBe('$last')
})

it('projects Ignore over cached messages without changing history, send authority or other rooms', async () => {
  const { client, selected, latest } = await readFixture()

  const encrypted = new MatrixEvent({
    event_id: '$hidden-encrypted',
    room_id: selected.roomId,
    type: EventType.RoomMessageEncrypted,
    sender: bob,
    content: { algorithm: 'm.megolm.v1.aes-sha2' }
  })

  await selected.addLiveEvents([encrypted], { addToState: true })
  ignoreEcho(client, [bob])
  await vi.waitFor(() => expect(latest().ignoredUsers).toEqual([bob]))
  expect(latest().messages.map(message => message.id)).toEqual(['$first'])
  expect(latest().canSend).toBe(true)
  expect(latest().rooms.map(room => room.id)).toContain('!other:test')
  expect(selected.getLiveTimeline().getEvents()).toHaveLength(3)
  ignoreEcho(client, [])
  await vi.waitFor(() => expect(latest().messages.map(message => message.id)).toContain('$last'))
})

it('hides cached invitations from ignored senders, clears their selection, and restores without auto-opening', async () => {
  const { sdk, client, latest } = await fixture()
  const invited = room(client, '!invite:test', 'invite')
  await sdk.command({ kind: 'select', roomId: invited.roomId })
  ignoreEcho(client, [bob])
  await vi.waitFor(() => expect(latest().roomId).toBeNull())
  expect(latest().rooms.map(room => room.id)).not.toContain(invited.roomId)
  expect(client.getRoom(invited.roomId)).toBe(invited)
  const join = vi.spyOn(client, 'joinRoom')
  await expect(sdk.command({ kind: 'select', roomId: invited.roomId })).rejects.toThrow()
  await expect(sdk.command({ kind: 'join', roomId: invited.roomId })).rejects.toThrow()
  expect(join).not.toHaveBeenCalled()
  ignoreEcho(client, [])
  await vi.waitFor(() => expect(latest().rooms.map(room => room.id)).toContain(invited.roomId))
  expect(latest().roomId).toBeNull()
})

it('serializes ignore edits without optimistic account state, releases on failure, and refuses offline writes', async () => {
  const { sdk, client, latest } = await fixture()
  const command = { kind: 'ignore' as const, userId: bob, ignored: true }
  await expect(sdk.command(command)).rejects.toThrow('matrix_ignore_unavailable')
  client.emit(ClientEvent.Sync, SyncState.Syncing, null)
  const pending = deferred<{ ignored_users: {} }>()
  const read = vi.spyOn(client.http, 'authedRequest').mockReturnValue(pending.promise)
  const edit = sdk.command(command)
  await expect(sdk.command(command)).rejects.toThrow('matrix_ignore_unavailable')
  pending.resolve({ ignored_users: {} })
  await edit
  expect(latest().ignoredUsers).toEqual([])
  expect(client.setAccountDataRaw).toHaveBeenCalledExactlyOnceWith(EventType.IgnoredUserList, {
    ignored_users: { [bob]: {} }
  })
  read.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ ignored_users: { [bob]: {} } })
  await expect(sdk.command(command)).rejects.toThrow('offline')
  await sdk.command({ ...command, ignored: false })
  expect(client.setAccountDataRaw).toHaveBeenLastCalledWith(EventType.IgnoredUserList, { ignored_users: {} })
})

it('does not write a delayed old-account ignore edit or leak its snapshot into a new SDK', async () => {
  const old = await fixture()
  old.client.emit(ClientEvent.Sync, SyncState.Syncing, null)
  ignoreEcho(old.client, [bob])
  const pending = deferred<{ ignored_users: {} }>()
  vi.spyOn(old.client.http, 'authedRequest').mockReturnValue(pending.promise)
  const edit = old.sdk.command({ kind: 'ignore', userId: '@carol:test', ignored: true })
  const rejected = expect(edit).rejects.toThrow('matrix_sdk_stopped')
  await old.sdk.stop()
  const count = old.snapshots.length
  const next = await fixture(undefined, '@carol:test', 'CAROL_DEVICE')
  pending.resolve({ ignored_users: {} })
  await rejected
  expect(old.client.setAccountDataRaw).not.toHaveBeenCalled()
  expect(old.snapshots).toHaveLength(count)
  expect(next.latest().ignoredUsers).toEqual([])
  expect(next.latest().identity).toEqual({ userId: '@carol:test', deviceId: 'CAROL_DEVICE' })
})

it('reports only the original synced encrypted event with fixed SDK-owned abuse metadata', async () => {
  const { sdk, client } = await fixture()
  const selected = client.getRoom('!first:test')!

  const event = new MatrixEvent({
    event_id: '$reportable',
    room_id: selected.roomId,
    type: EventType.RoomMessageEncrypted,
    sender: bob,
    content: { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'ciphertext-only-fixture' }
  })

  await decryptReportFixture(event)
  await selected.addLiveEvents([event], { addToState: true })
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  const request = vi.spyOn(client.http, 'authedRequest').mockResolvedValue({})
  const decrypt = vi.spyOn(client, 'decryptEventIfNeeded')
  const command = { kind: 'reportEvent' as const, roomId: selected.roomId, eventId: event.getId()!, userId: bob }

  await expect(sdk.command(command)).resolves.toBeNull()
  expect(request).toHaveBeenCalledExactlyOnceWith(
    Method.Post,
    '/rooms/!first%3Atest/report/%24reportable',
    undefined,
    { reason: 'abuse', score: -100 },
    { prefix: '/_matrix/client/v3' }
  )
  expect(decrypt).not.toHaveBeenCalled()

  const self = new MatrixEvent({
    event_id: '$self',
    room_id: selected.roomId,
    type: EventType.RoomMessageEncrypted,
    sender: alice,
    content: { algorithm: 'm.megolm.v1.aes-sha2' }
  })

  const pending = new MatrixEvent({
    event_id: '$pending',
    room_id: selected.roomId,
    type: EventType.RoomMessageEncrypted,
    sender: bob,
    content: { algorithm: 'm.megolm.v1.aes-sha2' }
  })

  pending.setStatus(EventStatus.SENDING)

  const redacted = new MatrixEvent({
    event_id: '$redacted',
    room_id: selected.roomId,
    type: EventType.RoomMessageEncrypted,
    sender: bob,
    content: { algorithm: 'm.megolm.v1.aes-sha2' }
  })

  vi.spyOn(redacted, 'isRedacted').mockReturnValue(true)

  const undecryptable = new MatrixEvent({
    event_id: '$undecryptable',
    room_id: selected.roomId,
    type: EventType.RoomMessageEncrypted,
    sender: bob,
    content: { algorithm: 'm.megolm.v1.aes-sha2' }
  })

  vi.spyOn(undecryptable, 'isDecryptionFailure').mockReturnValue(true)

  const notYetDecrypted = new MatrixEvent({
    event_id: '$not-yet-decrypted', room_id: selected.roomId,
    type: EventType.RoomMessageEncrypted, sender: bob,
    content: { algorithm: 'm.megolm.v1.aes-sha2' }
  })

  const reaction = new MatrixEvent({
    event_id: '$reaction', room_id: selected.roomId,
    type: EventType.RoomMessageEncrypted, sender: bob,
    content: { algorithm: 'm.megolm.v1.aes-sha2' }
  })

  await decryptReportFixture(reaction, EventType.Reaction)

  for (const rejected of [self, pending, redacted, undecryptable]) {
    await decryptReportFixture(rejected)
  }

  await selected.addLiveEvents([self, pending, redacted, undecryptable, notYetDecrypted, reaction], { addToState: true })

  for (const rejected of [
    { eventId: '$missing', userId: bob },
    { eventId: '$reportable', userId: '@carol:test' },
    { eventId: '$self', userId: alice },
    { eventId: '$pending', userId: bob },
    { eventId: '$redacted', userId: bob },
    { eventId: '$undecryptable', userId: bob },
    { eventId: '$not-yet-decrypted', userId: bob },
    { eventId: '$reaction', userId: bob }
  ]) {
    await expect(sdk.command({ ...command, ...rejected })).rejects.toThrow('matrix_report_target_changed')
  }

  expect(request).toHaveBeenCalledOnce()
})

it('reports a plain message in a plain room, and still refuses plaintext in an encrypted room', async () => {
  const { sdk, client } = await fixture()
  const plain = plainRoomFixture(client, '!plain:test')
  // The crypto store's own record (plain-room.ts): the plain room was never encrypted; the
  // unsynced one is encrypted there though its encryption state has not synced yet.
  const unsynced = plainRoomFixture(client, '!unsynced:test')
  Object.assign(client.getCrypto()!, {
    isEncryptionEnabledInRoom: async (roomId: string) => roomId !== plain.roomId
  })

  const message = new MatrixEvent({
    event_id: '$plain-report',
    room_id: plain.roomId,
    type: EventType.RoomMessage,
    sender: bob,
    content: { msgtype: 'm.text', body: 'plain fixture' }
  })

  await plain.addLiveEvents([message], { addToState: true })
  const encrypted = client.getRoom('!first:test')!

  const downgraded = new MatrixEvent({
    event_id: '$plaintext-in-encrypted',
    room_id: encrypted.roomId,
    type: EventType.RoomMessage,
    sender: bob,
    content: { msgtype: 'm.text', body: 'plaintext fixture' }
  })

  await encrypted.addLiveEvents([downgraded], { addToState: true })

  const injected = new MatrixEvent({
    event_id: '$plaintext-in-unsynced',
    room_id: unsynced.roomId,
    type: EventType.RoomMessage,
    sender: bob,
    content: { msgtype: 'm.text', body: 'plaintext fixture' }
  })

  await unsynced.addLiveEvents([injected], { addToState: true })
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  const request = vi.spyOn(client.http, 'authedRequest').mockResolvedValue({})

  await expect(
    sdk.command({ kind: 'reportEvent', roomId: plain.roomId, eventId: '$plain-report', userId: bob })
  ).resolves.toBeNull()
  expect(request).toHaveBeenCalledExactlyOnceWith(
    Method.Post,
    '/rooms/!plain%3Atest/report/%24plain-report',
    undefined,
    { reason: 'abuse', score: -100 },
    { prefix: '/_matrix/client/v3' }
  )
  await expect(
    sdk.command({ kind: 'reportEvent', roomId: encrypted.roomId, eventId: '$plaintext-in-encrypted', userId: bob })
  ).rejects.toThrow('matrix_report_target_changed')
  await expect(
    sdk.command({ kind: 'reportEvent', roomId: unsynced.roomId, eventId: '$plaintext-in-unsynced', userId: bob })
  ).rejects.toThrow('matrix_report_target_changed')
  expect(request).toHaveBeenCalledOnce()
})

it('marks a crypto-known encrypted room lacking m.room.encryption as encrypted in snapshots and strips its cached preview', async () => {
  const f = await fixture()
  const plain = plainRoomFixture(f.client, '!plain-cache:test')
  const unsynced = plainRoomFixture(f.client, '!unsynced-cache:test')
  Object.assign(f.client.getCrypto()!, {
    isEncryptionEnabledInRoom: async (roomId: string) => roomId === unsynced.roomId
  })

  await plain.addLiveEvents(
    [
      new MatrixEvent({
        event_id: '$plain-msg',
        room_id: plain.roomId,
        type: EventType.RoomMessage,
        sender: bob,
        origin_server_ts: 100,
        content: { msgtype: 'm.text', body: 'Plain visible preview' }
      })
    ],
    { addToState: false }
  )
  await unsynced.addLiveEvents(
    [
      new MatrixEvent({
        event_id: '$unsynced-msg',
        room_id: unsynced.roomId,
        type: EventType.RoomMessage,
        sender: bob,
        origin_server_ts: 200,
        content: { msgtype: 'm.text', body: 'Secret crypto-known preview' }
      })
    ],
    { addToState: false }
  )

  expect(unsynced.hasEncryptionStateEvent()).toBe(false)
  expect(plain.hasEncryptionStateEvent()).toBe(false)

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)

  // Confirmed plain flips to encrypted: false once the crypto store answers; the crypto-known
  // encrypted room stays encrypted: true even without a synced m.room.encryption state event.
  await vi.waitFor(() => {
    expect(f.latest().rooms.find(room => room.id === plain.roomId)?.encrypted).toBe(false)
    expect(f.latest().rooms.find(room => room.id === unsynced.roomId)?.encrypted).toBe(true)
  })

  const data = new Map<string, string>()
  const cache = new MatrixRosterSnapshotCache(
    {
      getItem: key => data.get(key) ?? null,
      setItem: (key, value) => {
        data.set(key, value)
      },
      removeItem: key => {
        data.delete(key)
      }
    },
    0
  )

  const snapshot: MatrixSnapshot = {
    ...f.latest(),
    state: 'ready',
    homeserver: 'https://matrix.test',
    identity: { userId: alice, deviceId: 'DEVICE' }
  }

  expect(
    cache.save(snapshot, [
      {
        roomId: unsynced.roomId,
        slot: 'chat',
        name: 'Unsynced encrypted chat',
        preview: { kind: 'text', own: false, at: 200, text: 'Secret crypto-known preview', sender: 'Bob' }
      },
      {
        roomId: plain.roomId,
        slot: 'chat',
        name: 'Plain chat',
        preview: { kind: 'text', own: false, at: 100, text: 'Plain visible preview', sender: 'Bob' }
      }
    ])
  ).toBe(true)
  cache.flush()

  const persisted = data.get('roster-v2') ?? ''
  expect(persisted).not.toContain('Secret crypto-known preview')
  expect(persisted).toContain('Plain visible preview')

  const restored = cache.view({ ...snapshot, state: 'connecting', rooms: [] })
  expect(restored).toEqual([
    {
      roomId: unsynced.roomId,
      slot: 'chat',
      name: 'Unsynced encrypted chat',
      encrypted: true,
      preview: { kind: 'text', own: false, at: 200 }
    },
    {
      roomId: plain.roomId,
      slot: 'chat',
      name: 'Plain chat',
      preview: { kind: 'text', own: false, at: 100, text: 'Plain visible preview', sender: 'Bob' }
    }
  ])
})

it('serializes a report through the installed MatrixHttpApi with only fixed SDK-owned metadata', async () => {
  const requests: Array<{ url: string; method: string; body: string; authorization: string | null }> = []

  const { event, sdk, selected } = await reportHttpFixture(async (input, init) => {
    const request = new Request(input, init)
    requests.push({
      url: request.url,
      method: request.method,
      body: await request.text(),
      authorization: request.headers.get('authorization')
    })

    return new Response('{}', { headers: { 'content-type': 'application/json' } })
  })

  await expect(
    sdk.command({ kind: 'reportEvent', roomId: selected.roomId, eventId: event.getId()!, userId: bob })
  ).resolves.toBeNull()
  expect(requests).toEqual([
    {
      url: 'https://matrix.test/_matrix/client/v3/rooms/!first%3Atest/report/%24http-report',
      method: 'POST',
      body: JSON.stringify({ reason: 'abuse', score: -100 }),
      authorization: 'Bearer synthetic-report-token'
    }
  ])
  const body = JSON.parse(requests[0]!.body) as Record<string, unknown>
  expect(body).toEqual({ reason: 'abuse', score: -100 })
  expect(body).not.toHaveProperty('text')
  expect(body).not.toHaveProperty('account')
})

it('does not retry a rejected MatrixHttpApi report request', async () => {
  const requests: string[] = []

  const { event, sdk, selected } = await reportHttpFixture(async (input, init) => {
    const request = new Request(input, init)
    requests.push(`${request.method} ${request.url}`)

    return new Response(JSON.stringify({ errcode: 'M_FORBIDDEN', error: 'denied by local fixture' }), {
      status: 403,
      headers: { 'content-type': 'application/json' }
    })
  })

  await expect(
    sdk.command({ kind: 'reportEvent', roomId: selected.roomId, eventId: event.getId()!, userId: bob })
  ).rejects.toThrow()
  expect(requests).toEqual(['POST https://matrix.test/_matrix/client/v3/rooms/!first%3Atest/report/%24http-report'])
})

it('does not resolve an old account report after that SDK has stopped', async () => {
  const old = await fixture()
  const selected = old.client.getRoom('!first:test')!

  const event = new MatrixEvent({
    event_id: '$old-account-report',
    room_id: selected.roomId,
    type: EventType.RoomMessageEncrypted,
    sender: bob,
    content: { algorithm: 'm.megolm.v1.aes-sha2' }
  })

  await decryptReportFixture(event)
  await selected.addLiveEvents([event], { addToState: true })
  old.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  const network = deferred<{}>()
  vi.spyOn(old.client.http, 'authedRequest').mockReturnValue(network.promise)

  const report = old.sdk.command({
    kind: 'reportEvent',
    roomId: selected.roomId,
    eventId: event.getId()!,
    userId: bob
  })

  await old.sdk.stop()
  const snapshotCount = old.snapshots.length
  const next = await fixture(undefined, '@carol:test', 'CAROL_DEVICE')
  network.resolve({})

  await expect(report).rejects.toThrow('matrix_sdk_stopped')
  expect(old.snapshots).toHaveLength(snapshotCount)
  expect(next.latest().identity).toEqual({ userId: '@carol:test', deviceId: 'CAROL_DEVICE' })
})

async function reportUserFixture() {
  const f = await fixture()
  const selected = f.client.getRoom('!first:test')!
  selected.currentState.setStateEvents([
    new MatrixEvent({
      type: EventType.RoomMember,
      state_key: bob,
      room_id: selected.roomId,
      sender: bob,
      content: { membership: 'join' }
    })
  ])

  const message = (id: string, sender: string) =>
    new MatrixEvent({
      event_id: id,
      room_id: selected.roomId,
      type: EventType.RoomMessageEncrypted,
      sender,
      content: { algorithm: 'm.megolm.v1.aes-sha2' }
    })

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)

  return { ...f, message, selected }
}

it('reports a person with the Matrix user report and only their id and the reason', async () => {
  const { client, sdk, selected } = await reportUserFixture()
  const request = vi.spyOn(client.http, 'authedRequest').mockResolvedValue({})

  await expect(
    sdk.command({ kind: 'reportUser', roomId: selected.roomId, userId: bob, reason: 'spam links' })
  ).resolves.toBeNull()
  await expect(sdk.command({ kind: 'reportUser', roomId: selected.roomId, userId: bob })).resolves.toBeNull()
  expect(request.mock.calls).toEqual([
    [Method.Post, '/users/%40bob%3Atest/report', undefined, { reason: 'spam links' }, { prefix: '/_matrix/client/v3' }],
    [Method.Post, '/users/%40bob%3Atest/report', undefined, { reason: 'abuse' }, { prefix: '/_matrix/client/v3' }]
  ])

  // Never yourself, someone not in this chat, or a chat you are not in.
  for (const command of [
    { roomId: selected.roomId, userId: alice },
    { roomId: selected.roomId, userId: '@carol:test' }
  ]) {
    await expect(sdk.command({ kind: 'reportUser', ...command })).rejects.toThrow('matrix_report_target_changed')
  }

  await expect(sdk.command({ kind: 'reportUser', roomId: '!missing:test', userId: bob })).rejects.toThrow()
  expect(request).toHaveBeenCalledTimes(2)
})

it('without user reports, reports that person’s latest message here instead', async () => {
  const { client, sdk, message, selected } = await reportUserFixture()
  const older = message('$older', bob)
  const latest = message('$latest', bob)
  const own = message('$own', alice)

  for (const event of [older, latest, own]) {
    await decryptReportFixture(event)
  }

  await selected.addLiveEvents([older, latest, own], { addToState: true })

  const request = vi
    .spyOn(client.http, 'authedRequest')
    .mockRejectedValueOnce(Object.assign(new Error('Unrecognized request'), { errcode: 'M_UNRECOGNIZED', httpStatus: 404 }))
    .mockResolvedValue({})

  await expect(
    sdk.command({ kind: 'reportUser', roomId: selected.roomId, userId: bob, reason: 'harassment' })
  ).resolves.toBeNull()
  expect(request.mock.calls[1]).toEqual([
    Method.Post,
    '/rooms/!first%3Atest/report/%24latest',
    undefined,
    { reason: 'harassment', score: -100 },
    { prefix: '/_matrix/client/v3' }
  ])
  expect(request).toHaveBeenCalledTimes(2)
})

it('a refused user report is not retried as a message report; nothing to fall back on says so', async () => {
  const { client, sdk, selected } = await reportUserFixture()

  const request = vi
    .spyOn(client.http, 'authedRequest')
    .mockRejectedValueOnce(Object.assign(new Error('denied'), { errcode: 'M_FORBIDDEN', httpStatus: 403 }))

  await expect(sdk.command({ kind: 'reportUser', roomId: selected.roomId, userId: bob })).rejects.toThrow('denied')
  expect(request).toHaveBeenCalledOnce()

  // An older server, and no message from them to report.
  request.mockRejectedValueOnce(Object.assign(new Error('Unrecognized'), { errcode: 'M_UNRECOGNIZED', httpStatus: 404 }))
  await expect(sdk.command({ kind: 'reportUser', roomId: selected.roomId, userId: bob })).rejects.toThrow(
    'matrix_report_unavailable'
  )
  expect(request).toHaveBeenCalledTimes(2)
})

it('sends the person’s own reason with a message report', async () => {
  const { client, sdk, message, selected } = await reportUserFixture()
  const event = message('$reasoned', bob)
  await decryptReportFixture(event)
  await selected.addLiveEvents([event], { addToState: true })
  const request = vi.spyOn(client.http, 'authedRequest').mockResolvedValue({})

  await sdk.command({ kind: 'reportEvent', roomId: selected.roomId, eventId: '$reasoned', userId: bob, reason: 'scam' })
  expect(request).toHaveBeenCalledExactlyOnceWith(
    Method.Post,
    '/rooms/!first%3Atest/report/%24reasoned',
    undefined,
    { reason: 'scam', score: -100 },
    { prefix: '/_matrix/client/v3' }
  )
})

it('projects only real public receipts on the exact message they name, never a send, private receipt or unknown event', async () => {
  const { selected, first, last, receipt, latest } = await readFixture()
  expect(publicReaderLookup(selected)(first.getId()!)).toEqual([]) // only the SDK's own synthesized receipt exists
  receipt(bob, '$last', true)
  expect(publicReaderLookup(selected)(first.getId()!)).toEqual([])
  expect(publicReaderLookup(selected)(last.getId()!)).toEqual([]) // Bob wrote it
  receipt(bob, '$last', false, 'm.read.private')
  expect(publicReaderLookup(selected)(first.getId()!)).toEqual([])
  // An unknown event proves nothing about this one.
  receipt(bob, '$unknown')
  expect(publicReaderLookup(selected)(first.getId()!)).toEqual([])

  // Exactly where Bob's public receipt sits.
  receipt(bob, '$first')
  expect(publicReaderLookup(selected)(first.getId()!)).toEqual([bob])
  await vi.waitFor(() => expect(latest().messages[0].readBy).toEqual([bob]))

  // A later receipt moves the avatar; it never smears over every earlier message.
  receipt(bob, '$last')
  expect(selected.getReadReceiptForUserId(bob, true)?.eventId).toBe('$last')
  expect(selected.getJoinedMembers().map(member => member.userId)).toContain(bob)
  expect(publicReaderLookup(selected)(first.getId()!)).toEqual([])
  await vi.waitFor(() => expect(latest().messages[0].readBy).toEqual([]))
})

it('loads a room member avatar through authenticated media, and refuses anyone outside the room', async () => {
  const { sdk, client } = await fixture()
  const selected = client.getRoom('!first:test')!
  selected.currentState.setStateEvents([
    new MatrixEvent({
      type: EventType.RoomMember,
      room_id: selected.roomId,
      state_key: bob,
      sender: bob,
      content: { membership: 'join', avatar_url: 'mxc://matrix.test/bob' }
    })
  ])
  selected.currentState.setStateEvents([
    new MatrixEvent({
      type: EventType.RoomMember,
      room_id: selected.roomId,
      state_key: alice,
      sender: alice,
      content: { membership: 'join' }
    })
  ])

  const authed = vi
    .spyOn(client.http, 'authedRequest')
    .mockResolvedValue(new Blob([Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])]))

  client.emit(ClientEvent.Sync, SyncState.Prepared, null)

  await expect(sdk.command({ kind: 'memberAvatar', roomId: selected.roomId, userId: bob })).resolves.toEqual({
    userId: bob,
    avatarUrl: 'data:image/png;base64,iVBORw0KGgo='
  })
  expect(authed).toHaveBeenCalledWith(
    'GET',
    '/media/download/matrix.test/bob',
    undefined,
    undefined,
    expect.objectContaining({ prefix: '/_matrix/client/v1', rawResponseBody: true })
  )

  await expect(
    sdk.command({ kind: 'memberAvatar', roomId: selected.roomId, userId: '@stranger:test' })
  ).rejects.toThrow('matrix_member_avatar_unavailable')
})

it("projects an assistant's receipt on your message as read by it, past the SDK's own receipt for its later answer", async () => {
  // Bob answered after Alice's message, so the SDK keeps a made-up receipt for him on that answer.
  const { selected, first, receipt, latest } = await readFixture()
  expect(publicReaderLookup(selected)(first.getId()!)).toEqual([])

  // Exactly what an agent sends once it took the message up (agent-turns v1.1 P2): a public
  // `m.read` with no `thread_id`, on that message itself.
  receipt(bob, '$first')
  expect(publicReaderLookup(selected)(first.getId()!)).toEqual([bob])
  await vi.waitFor(() => expect(latest().messages[0].readBy).toEqual([bob]))
})

it('acknowledges the conversation on screen through the actual SDK session, publicly by default, and nothing else', async () => {
  const { sdk, client, selected, latest, write, marker, receipt } = await readFixture()
  const network = vi.spyOn(client.http, 'authedRequest')
  selected.setUnreadNotificationCount(NotificationCountType.Total, 2)
  client.emit(ClientEvent.Sync, SyncState.Syncing, null)
  expect(latest().rooms[0].unreadNotifications).toBe(2)
  // Selecting is not reading: nothing is sent until the window says the transcript is on screen.
  await sdk.command({ kind: 'select', roomId: selected.roomId })
  await new Promise(resolve => setTimeout(resolve, READ_SETTLE_MS * 2))
  expect(write).not.toHaveBeenCalled()
  expect(network).not.toHaveBeenCalled()

  await expect(sdk.command({ kind: 'attend', roomId: selected.roomId })).resolves.toBeNull()
  await vi.waitFor(() => expect(write).toHaveBeenCalledExactlyOnceWith(selected.roomId, '$last', '$last', undefined))
  // Sync, not the request, clears the count: the projection waits for the server.
  expect(latest().rooms[0].unreadNotifications).toBe(2)
  marker('$last')
  receipt(alice, '$last')
  selected.setUnreadNotificationCount(NotificationCountType.Total, 0)
  client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Syncing)
  await vi.waitFor(() => expect(latest().rooms[0].unreadNotifications).toBe(0))

  // A reply arriving while it stays on screen is acknowledged in turn, undecryptable or not.
  const reply = new MatrixEvent({
    event_id: '$reply',
    room_id: selected.roomId,
    type: EventType.RoomMessageEncrypted,
    sender: bob,
    content: { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'fixture' }
  })

  await selected.addLiveEvents([reply], { addToState: true })
  client.emit(RoomEvent.Timeline, reply, selected, false, false, { liveEvent: true, timeline: selected.getLiveTimeline() })
  await vi.waitFor(() => expect(write).toHaveBeenLastCalledWith(selected.roomId, '$reply', '$reply', undefined))

  // Off screen (another room, a background window) or offline: messages stay unread.
  await sdk.command({ kind: 'attend', roomId: null })

  const unseen = new MatrixEvent({
    event_id: '$unseen',
    room_id: selected.roomId,
    type: EventType.RoomMessage,
    sender: bob,
    content: { msgtype: 'm.text', body: 'Later' }
  })

  await selected.addLiveEvents([unseen], { addToState: true })
  client.emit(RoomEvent.Timeline, unseen, selected, false, false, { liveEvent: true, timeline: selected.getLiveTimeline() })
  await sdk.command({ kind: 'select', roomId: '!other:test' })
  await sdk.command({ kind: 'attend', roomId: selected.roomId })
  await new Promise(resolve => setTimeout(resolve, READ_SETTLE_MS * 2))
  expect(write).toHaveBeenCalledTimes(2)

  await sdk.command({ kind: 'select', roomId: selected.roomId })
  client.emit(ClientEvent.Sync, SyncState.Stopped, SyncState.Syncing)
  await sdk.command({ kind: 'attend', roomId: null })
  await sdk.command({ kind: 'attend', roomId: selected.roomId })
  await new Promise(resolve => setTimeout(resolve, READ_SETTLE_MS * 2))
  expect(write).toHaveBeenCalledTimes(2)
  client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Error)
  await vi.waitFor(() => expect(write).toHaveBeenLastCalledWith(selected.roomId, '$unseen', '$unseen', undefined))

  // A stopped session sends nothing more, whatever arrives.
  await sdk.stop()
  await selected.addLiveEvents(
    [
      new MatrixEvent({
        event_id: '$after-stop',
        room_id: selected.roomId,
        type: EventType.RoomMessage,
        sender: bob,
        content: { msgtype: 'm.text', body: 'After' }
      })
    ],
    { addToState: true }
  )
  await new Promise(resolve => setTimeout(resolve, READ_SETTLE_MS * 2))
  expect(write).toHaveBeenCalledTimes(3)
})

it('keeps receipt projection to the shown messages', async () => {
  const { sdk, selected, latest, marker, receipt } = await readFixture()
  await selected.addLiveEvents(
    Array.from(
      { length: 400 },
      (_, index) =>
        new MatrixEvent({
          event_id: `$long${index}`,
          room_id: selected.roomId,
          type: EventType.RoomMessage,
          sender: alice,
          content: { msgtype: 'm.text', body: `Message ${index}` }
        })
    ),
    { addToState: true }
  )
  marker('$first')
  receipt(bob, '$long399')
  await sdk.command({ kind: 'select', roomId: selected.roomId })
  expect(latest().messages).toHaveLength(200)
  // The avatar sits under the message Bob's receipt names, not under all 400.
  expect(latest().messages.filter(message => message.readBy?.includes(bob)).map(message => message.id)).toEqual([
    '$long399'
  ])
})

it.each(['empty', 'state-only', 'cleared working lines'] as const)('backfills a selected assistant chat with a %s sync tail', async tail => {
  const f = await fixture()
  Object.assign(f.client.getCrypto()!, { isEncryptionEnabledInRoom: async () => false })

  const selected = holdAssistantRoom(f.client, '!assistant:test', {
    creator: alice, ownerId: alice, agentId: bob, ownerMembership: 'join', agentMembership: 'join'
  })

  const event = (id: string, type: EventType, content: IContent, timestamp: number) => ({
    type, event_id: id, room_id: selected.roomId, sender: bob, origin_server_ts: timestamp, content
  })

  if (tail === 'state-only') {
    await selected.addLiveEvents([
      new MatrixEvent({ ...event('$topic', EventType.RoomTopic, { topic: 'Current topic' }, 5), state_key: '' })
    ], { addToState: true })
  } else if (tail === 'cleared working lines') {
    const status = event('$status', EventType.RoomMessage, {}, 5)
    const clear = event('$clear', EventType.RoomRedaction, { reason: MATRIX_TRANSIENT_REDACTION_REASON }, 6)
    await selected.addLiveEvents([
      new MatrixEvent(status),
      new MatrixEvent({ ...clear, redacts: status.event_id })
    ], { addToState: true })
  }
  selected.getLiveTimeline().setPaginationToken('before-tail', Direction.Backward)

  const oldAnswer = event('$old-answer', EventType.RoomMessage, { msgtype: 'm.text', body: 'Earlier answer' }, 2)
  const olderState = { ...event('$older-state', EventType.RoomTopic, { topic: 'Older state' }, 4), state_key: '' }

  const messages = vi.spyOn(f.client, 'createMessagesRequest')
    .mockResolvedValueOnce({
      chunk: [olderState],
      start: 'before-tail', end: 'before-state'
    })
    .mockResolvedValueOnce({ chunk: [oldAnswer], start: 'before-state', end: 'before-answer' })

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  expect(f.latest().rooms.find(room => room.id === selected.roomId)).toBeDefined()
  expect(f.latest().rooms.find(room => room.id === selected.roomId)?.preview).toBeUndefined()
  expect(messages).not.toHaveBeenCalled()
  await f.sdk.command({ kind: 'select', roomId: selected.roomId })

  await vi.waitFor(() => {
    expect(f.latest().roomId).toBe(selected.roomId)
    expect(f.latest().messages).toContainEqual(expect.objectContaining({ id: '$old-answer', body: 'Earlier answer' }))
    expect(f.latest().rooms.find(room => room.id === selected.roomId)?.preview?.text).toBe('Earlier answer')
  })
  expect(messages.mock.calls.map(([id, token]) => [id, token])).toEqual([
    [selected.roomId, 'before-tail'], [selected.roomId, 'before-state']
  ])
  // The server still has another token; finding a visible message is enough.
  expect(selected.getLiveTimeline().getPaginationToken(Direction.Backward)).toBe('before-answer')
})

it('does not request scrollback when a new assistant chat already reaches room creation', async () => {
  const f = await fixture()
  Object.assign(f.client.getCrypto()!, { isEncryptionEnabledInRoom: async () => false })
  const shape = { creator: alice, ownerId: alice, agentId: bob, ownerMembership: 'join', agentMembership: 'join' } as const
  const room = holdAssistantRoom(f.client, '!new-assistant:test', shape)
  await room.addLiveEvents(assistantRoomState(room.roomId, shape).map(event => new MatrixEvent(event)), { addToState: true })
  room.getLiveTimeline().setPaginationToken('at-creation', Direction.Backward)
  const messages = vi.spyOn(f.client, 'createMessagesRequest')

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  await f.sdk.command({ kind: 'select', roomId: room.roomId })

  expect(f.latest().messages).toEqual([])
  expect(messages).not.toHaveBeenCalled()
})

it('preserves a room preview and timestamp across a limited timeline reset and refreshes via bounded backfill', async () => {
  const f = await fixture()
  Object.assign(f.client.getCrypto()!, { isEncryptionEnabledInRoom: async () => false })
  const chat = f.client.getRoom('!other:test')!
  const newer = f.client.getRoom('!first:test')!
  await newer.addLiveEvents([
    new MatrixEvent(previewEvent(newer.roomId, '$other-conversation', 1600, 'A newer conversation'))
  ], { addToState: true })
  const rankedRooms = () => sortConversations(f.latest().rooms).map(room => room.id)

  await chat.addLiveEvents([
    new MatrixEvent({
      type: EventType.RoomMessage,
      event_id: '$poon-initial',
      room_id: chat.roomId,
      sender: bob,
      origin_server_ts: 1000,
      content: { msgtype: 'm.text', body: 'See you tomorrow' }
    })
  ], { addToState: true })

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  await vi.waitFor(() => {
    expect(f.latest().rooms.find(item => item.id === chat.roomId)?.preview).toMatchObject({
      kind: 'text',
      text: 'See you tomorrow',
      at: 1000
    })
  })

  const backfill = deferred<Awaited<ReturnType<MatrixClient['createMessagesRequest']>>>()
  const messages = vi.spyOn(f.client, 'createMessagesRequest').mockReturnValueOnce(backfill.promise)

  // Simulate a limited /sync reset leaving only a non-previewable member state event.
  chat.resetLiveTimeline('before-gap', null)
  await chat.addLiveEvents([
    new MatrixEvent({
      type: EventType.RoomMember,
      event_id: '$poon-avatar',
      room_id: chat.roomId,
      state_key: bob,
      sender: bob,
      origin_server_ts: 2000,
      content: { membership: 'join', displayname: 'Poon Nguyen' }
    })
  ], { addToState: true })
  f.client.emit(RoomEvent.TimelineReset, chat, chat.getUnfilteredTimelineSet(), true)
  f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Prepared)

  // Preview text and timestamp stay visible rather than wiping to empty while backfill is pending.
  const preserved = f.latest().rooms.find(item => item.id === chat.roomId)
  expect(preserved?.preview).toMatchObject({ kind: 'text', text: 'See you tomorrow', at: 1000 })
  expect(preserved?.lastActiveAt).toBe(1000)
  expect(rankedRooms()).toEqual([newer.roomId, chat.roomId])

  await vi.waitFor(() =>
    expect(messages).toHaveBeenCalledWith(chat.roomId, 'before-gap', expect.any(Number), Direction.Backward, undefined)
  )

  backfill.resolve({
    chunk: [
      {
        type: EventType.RoomMessage,
        event_id: '$poon-latest',
        room_id: chat.roomId,
        sender: bob,
        origin_server_ts: 1900,
        content: { msgtype: 'm.text', body: 'Dinner at 7?' }
      }
    ],
    start: 'before-gap',
    end: 'before-latest'
  })

  await vi.waitFor(() => {
    const recovered = f.latest().rooms.find(item => item.id === chat.roomId)
    expect(recovered?.preview).toMatchObject({ kind: 'text', text: 'Dinner at 7?', at: 1900 })
    expect(recovered?.lastActiveAt).toBe(1900)
    expect(rankedRooms()).toEqual([chat.roomId, newer.roomId])
  })
})

it('backfills unselected assistant and human chat previews without opening them while skipping brand-new empty rooms', async () => {
  const f = await fixture()
  Object.assign(f.client.getCrypto()!, { isEncryptionEnabledInRoom: async () => false })

  const assistant = holdAssistantRoom(f.client, '!alfred:test', {
    creator: alice, ownerId: alice, agentId: bob, ownerMembership: 'join', agentMembership: 'join'
  })
  const working = {
    type: EventType.RoomMessage, event_id: '$work-1', room_id: assistant.roomId, sender: bob, origin_server_ts: 500, content: {}
  }
  await assistant.addLiveEvents([
    new MatrixEvent(working),
    new MatrixEvent({
      type: EventType.RoomRedaction, event_id: '$work-clear', room_id: assistant.roomId, sender: bob,
      origin_server_ts: 501, redacts: working.event_id, content: { reason: MATRIX_TRANSIENT_REDACTION_REASON }
    })
  ], { addToState: true })
  assistant.getLiveTimeline().setPaginationToken('alfred-before', Direction.Backward)

  const human = f.client.getRoom('!other:test')!
  await human.addLiveEvents([
    new MatrixEvent({
      type: EventType.Reaction, event_id: '$react-only', room_id: human.roomId, sender: bob, origin_server_ts: 600,
      content: { 'm.relates_to': { rel_type: 'm.annotation', event_id: '$older', key: '👍' } }
    })
  ], { addToState: true })
  human.getLiveTimeline().setPaginationToken('human-before', Direction.Backward)

  const brandNew = room(f.client, '!fresh:test')
  brandNew.currentState.setStateEvents([
    new MatrixEvent({ type: EventType.RoomCreate, event_id: '$fresh-create', room_id: brandNew.roomId, state_key: '', sender: alice, origin_server_ts: 700, content: { creator: alice } })
  ])
  await brandNew.addLiveEvents([
    new MatrixEvent({ type: EventType.RoomCreate, event_id: '$fresh-create', room_id: brandNew.roomId, state_key: '', sender: alice, origin_server_ts: 700, content: { creator: alice } })
  ], { addToState: true })
  brandNew.getLiveTimeline().setPaginationToken('fresh-at-create', Direction.Backward)

  const messages = vi.spyOn(f.client, 'createMessagesRequest').mockImplementation(async (targetRoomId, from) => {
    if (targetRoomId === assistant.roomId && from === 'alfred-before') {
      return {
        chunk: [{
          type: EventType.RoomMessage, event_id: '$alfred-msg', room_id: assistant.roomId, sender: bob,
          origin_server_ts: 450, content: { msgtype: 'm.text', body: 'Agenda is ready' }
        }],
        start: 'alfred-before',
        end: 'alfred-older'
      }
    }

    if (targetRoomId === human.roomId && from === 'human-before') {
      return {
        chunk: [{
          type: EventType.RoomMessage, event_id: '$poon-msg', room_id: human.roomId, sender: bob,
          origin_server_ts: 550, content: { msgtype: 'm.text', body: 'On my way' }
        }],
        start: 'human-before',
        end: 'human-older'
      }
    }

    return { chunk: [], start: from ?? '', end: undefined }
  })

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)

  await vi.waitFor(() => {
    expect(f.latest().rooms.find(item => item.id === assistant.roomId)?.preview).toMatchObject({
      kind: 'text', text: 'Agenda is ready', at: 450
    })
    expect(f.latest().rooms.find(item => item.id === human.roomId)?.preview).toMatchObject({
      kind: 'text', text: 'On my way', at: 550
    })
  })

  expect(f.latest().rooms.find(item => item.id === brandNew.roomId)?.preview).toBeUndefined()
  expect(messages.mock.calls.some(([targetRoomId]) => targetRoomId === brandNew.roomId)).toBe(false)
})

it('backfills a selected non-assistant chat with a non-previewable tail on open', async () => {
  const f = await fixture()
  Object.assign(f.client.getCrypto()!, { isEncryptionEnabledInRoom: async () => false })
  const chat = f.client.getRoom('!other:test')!

  await chat.addLiveEvents([
    new MatrixEvent({
      type: EventType.RoomTopic,
      event_id: '$topic-only',
      room_id: chat.roomId,
      state_key: '',
      sender: bob,
      origin_server_ts: 900,
      content: { topic: 'Lunch' }
    })
  ], { addToState: true })
  chat.getLiveTimeline().setPaginationToken('chat-before-tail', Direction.Backward)

  vi.spyOn(f.client, 'createMessagesRequest').mockResolvedValueOnce({
    chunk: [
      {
        type: EventType.RoomMessage,
        event_id: '$chat-older',
        room_id: chat.roomId,
        sender: bob,
        origin_server_ts: 850,
        content: { msgtype: 'm.text', body: 'See you at noon' }
      }
    ],
    start: 'chat-before-tail',
    end: 'chat-older-end'
  })

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  await f.sdk.command({ kind: 'select', roomId: chat.roomId })

  await vi.waitFor(() => {
    expect(f.latest().roomId).toBe(chat.roomId)
    expect(f.latest().messages).toContainEqual(expect.objectContaining({ id: '$chat-older', body: 'See you at noon' }))
    expect(f.latest().rooms.find(item => item.id === chat.roomId)?.preview).toMatchObject({
      kind: 'text',
      text: 'See you at noon',
      at: 850
    })
  })
})

it('invalidates remembered previews on redaction or ignore and preserves E2EE roster cache stripping after encrypted backfill', async () => {
  const f = await fixture()
  const encrypted = f.client.getRoom('!other:test')!
  encrypted.currentState.setStateEvents([
    new MatrixEvent({
      type: EventType.RoomEncryption,
      event_id: '$enc-state',
      room_id: encrypted.roomId,
      state_key: '',
      sender: alice,
      origin_server_ts: 100,
      content: { algorithm: 'm.megolm.v1.aes-sha2' }
    })
  ])

  const decrypt = vi.spyOn(f.client, 'decryptEventIfNeeded').mockImplementation(async event => {
    if (event.getId() === '$enc-secret') {
      await decryptReportFixture(event, EventType.RoomMessage, 'Top secret E2EE words')
    }
  })

  // Start with a non-previewable tail on an encrypted room so background backfill runs and decrypts it.
  encrypted.getLiveTimeline().setPaginationToken('enc-before', Direction.Backward)
  vi.spyOn(f.client, 'createMessagesRequest').mockResolvedValueOnce({
    chunk: [
      {
        type: EventType.RoomMessageEncrypted,
        event_id: '$enc-secret',
        room_id: encrypted.roomId,
        sender: bob,
        origin_server_ts: 1200,
        content: { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'cipher-fixture' }
      }
    ],
    start: 'enc-before',
    end: 'enc-older'
  })

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)

  await vi.waitFor(() => {
    expect(f.latest().rooms.find(item => item.id === encrypted.roomId)?.preview).toMatchObject({
      kind: 'text',
      text: 'Top secret E2EE words',
      at: 1200
    })
  })
  expect(decrypt).toHaveBeenCalled()

  // Main's roster cache must still strip encrypted preview text and sender at rest.
  const data = new Map<string, string>()
  const cache = new MatrixRosterSnapshotCache(
    {
      getItem: key => data.get(key) ?? null,
      setItem: (key, value) => {
        data.set(key, value)
      },
      removeItem: key => {
        data.delete(key)
      }
    },
    0
  )

  const liveEncrypted = f.latest().rooms.find(item => item.id === encrypted.roomId)!
  const readySnapshot: MatrixSnapshot = {
    ...f.latest(),
    state: 'ready',
    homeserver: 'https://matrix.test',
    identity: { userId: alice, deviceId: 'DEVICE' }
  }

  expect(
    cache.save(readySnapshot, [
      {
        roomId: encrypted.roomId,
        slot: 'chat',
        name: 'Encrypted chat',
        encrypted: true,
        preview: liveEncrypted.preview
      }
    ])
  ).toBe(true)
  cache.flush()

  const persisted = data.get('roster-v2') ?? ''
  expect(persisted).not.toContain('Top secret E2EE words')
  expect(persisted).not.toContain('Bob')
  expect(cache.view({ ...readySnapshot, state: 'connecting', rooms: [] })).toEqual([
    {
      roomId: encrypted.roomId,
      slot: 'chat',
      name: 'Encrypted chat',
      encrypted: true,
      preview: { kind: 'text', own: false, at: 1200 }
    }
  ])

  // If the remembered event is later redacted after a limited reset discards the old timeline,
  // matrix-js-sdk delivers only the raw m.room.redaction on RoomEvent.Timeline (no RoomEvent.Redaction).
  f.client.reEmitter.reEmit(encrypted, [RoomEvent.Timeline, RoomEvent.TimelineReset, RoomEvent.Redaction])
  const sdkRedaction = vi.fn()
  encrypted.on(RoomEvent.Redaction, sdkRedaction)
  encrypted.resetLiveTimeline('enc-after-redact', null)
  await encrypted.addLiveEvents([
    new MatrixEvent({
      type: EventType.RoomRedaction,
      event_id: '$redact-secret',
      room_id: encrypted.roomId,
      sender: bob,
      origin_server_ts: 1300,
      redacts: '$enc-secret',
      content: {}
    })
  ], { addToState: true })

  expect(sdkRedaction).not.toHaveBeenCalled()
  await vi.waitFor(() => {
    expect(f.latest().rooms.find(item => item.id === encrypted.roomId)?.preview).toEqual({ own: false, kind: 'deleted', at: 1200 })
  })
})

it('preserves the new live timeline cursor when a limited reset lands during in-flight background and selected backfill', async () => {
  const f = await fixture()
  Object.assign(f.client.getCrypto()!, { isEncryptionEnabledInRoom: async () => false })
  const bgRoom = f.client.getRoom('!other:test')!
  const selectedRoom = f.client.getRoom('!first:test')!
  f.client.reEmitter.reEmit(bgRoom, [RoomEvent.Timeline, RoomEvent.TimelineReset])
  f.client.reEmitter.reEmit(selectedRoom, [RoomEvent.Timeline, RoomEvent.TimelineReset])

  await bgRoom.addLiveEvents([
    new MatrixEvent({
      type: EventType.RoomTopic,
      event_id: '$bg-topic-1',
      room_id: bgRoom.roomId,
      state_key: '',
      sender: bob,
      origin_server_ts: 100,
      content: { topic: 'Initial' }
    })
  ], { addToState: true })
  bgRoom.getLiveTimeline().setPaginationToken('bg-old-token', Direction.Backward)

  await selectedRoom.addLiveEvents([
    new MatrixEvent({
      type: EventType.RoomTopic,
      event_id: '$sel-topic-1',
      room_id: selectedRoom.roomId,
      state_key: '',
      sender: bob,
      origin_server_ts: 100,
      content: { topic: 'Initial' }
    })
  ], { addToState: true })
  selectedRoom.getLiveTimeline().setPaginationToken('sel-old-token', Direction.Backward)

  const bgOldRequest = deferred<Awaited<ReturnType<MatrixClient['createMessagesRequest']>>>()
  const selOldRequest = deferred<Awaited<ReturnType<MatrixClient['createMessagesRequest']>>>()
  const bgNewCalled = deferred<void>()
  const selNewCalled = deferred<void>()

  const messages = vi.spyOn(f.client, 'createMessagesRequest').mockImplementation(async (targetRoomId, from) => {
    if (targetRoomId === bgRoom.roomId && from === 'bg-old-token') {
      return bgOldRequest.promise
    }

    if (targetRoomId === bgRoom.roomId && from === 'bg-new-token') {
      bgNewCalled.resolve(undefined)

      return {
        chunk: [
          {
            type: EventType.RoomMessage,
            event_id: '$bg-recovered',
            room_id: bgRoom.roomId,
            sender: bob,
            origin_server_ts: 400,
            content: { msgtype: 'm.text', body: 'Recovered after reset' }
          }
        ],
        start: 'bg-new-token',
        end: 'bg-older-token'
      }
    }

    if (targetRoomId === selectedRoom.roomId && from === 'sel-old-token') {
      return selOldRequest.promise
    }

    if (targetRoomId === selectedRoom.roomId && from === 'sel-new-token') {
      selNewCalled.resolve(undefined)

      return {
        chunk: [
          {
            type: EventType.RoomMessage,
            event_id: '$sel-recovered',
            room_id: selectedRoom.roomId,
            sender: bob,
            origin_server_ts: 450,
            content: { msgtype: 'm.text', body: 'Selected transcript recovered' }
          }
        ],
        start: 'sel-new-token',
        end: 'sel-older-token'
      }
    }

    return { chunk: [], start: from ?? '', end: undefined }
  })

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  await f.sdk.command({ kind: 'select', roomId: selectedRoom.roomId })

  await vi.waitFor(() => {
    expect(messages).toHaveBeenCalledWith(bgRoom.roomId, 'bg-old-token', expect.any(Number), Direction.Backward, undefined)
    expect(messages).toHaveBeenCalledWith(
      selectedRoom.roomId,
      'sel-old-token',
      expect.any(Number),
      Direction.Backward,
      undefined
    )
  })

  // Limited /sync resets both rooms while their old-timeline backfills are still in flight.
  bgRoom.resetLiveTimeline('bg-new-token', null)
  await bgRoom.addLiveEvents([
    new MatrixEvent({
      type: EventType.RoomTopic,
      event_id: '$bg-topic-2',
      room_id: bgRoom.roomId,
      state_key: '',
      sender: bob,
      origin_server_ts: 500,
      content: { topic: 'After gap' }
    })
  ], { addToState: true })

  selectedRoom.resetLiveTimeline('sel-new-token', null)
  await selectedRoom.addLiveEvents([
    new MatrixEvent({
      type: EventType.RoomTopic,
      event_id: '$sel-topic-2',
      room_id: selectedRoom.roomId,
      state_key: '',
      sender: bob,
      origin_server_ts: 500,
      content: { topic: 'After gap' }
    })
  ], { addToState: true })

  // The stale requests for the discarded old timelines now resolve with empty chunks.
  bgOldRequest.resolve({ chunk: [], start: 'bg-old-token', end: undefined })
  selOldRequest.resolve({ chunk: [], start: 'sel-old-token', end: undefined })

  // Neither new live timeline may have its valid backward cursor overwritten with null.
  await Promise.resolve()
  expect(bgRoom.getLiveTimeline().getPaginationToken(Direction.Backward)).not.toBeNull()
  expect(selectedRoom.getLiveTimeline().getPaginationToken(Direction.Backward)).not.toBeNull()

  await bgNewCalled.promise
  await selNewCalled.promise

  await vi.waitFor(() => {
    expect(f.latest().rooms.find(item => item.id === bgRoom.roomId)?.preview).toMatchObject({
      kind: 'text',
      text: 'Recovered after reset',
      at: 400
    })
    expect(f.latest().messages).toContainEqual(
      expect.objectContaining({ id: '$sel-recovered', body: 'Selected transcript recovered' })
    )
  })
  expect(bgRoom.getLiveTimeline().getPaginationToken(Direction.Backward)).toBe('bg-older-token')
  expect(selectedRoom.getLiveTimeline().getPaginationToken(Direction.Backward)).toBe('sel-older-token')
})

it('evicts remembered previews via real SDK redactions for both edit events and discarded-timeline originals', async () => {
  const f = await fixture()
  Object.assign(f.client.getCrypto()!, { isEncryptionEnabledInRoom: async () => false })
  const editedChat = new Room('!edited-retained:test', f.client, alice, { timelineSupport: true })
  editedChat.currentState.setStateEvents([
    new MatrixEvent({
      type: EventType.RoomMember,
      state_key: alice,
      room_id: editedChat.roomId,
      sender: bob,
      content: { membership: 'join' }
    })
  ])
  editedChat.updateMyMembership('join')
  f.client.store.storeRoom(editedChat)
  const originalChat = room(f.client, '!orig-redact:test')
  f.client.reEmitter.reEmit(editedChat, [RoomEvent.Timeline, RoomEvent.TimelineReset, RoomEvent.Redaction])
  f.client.reEmitter.reEmit(originalChat, [RoomEvent.Timeline, RoomEvent.TimelineReset, RoomEvent.Redaction])

  const original = new MatrixEvent({
    type: EventType.RoomMessage,
    event_id: '$msg-orig',
    room_id: editedChat.roomId,
    sender: bob,
    origin_server_ts: 1000,
    content: { msgtype: 'm.text', body: 'Original words' }
  })
  const edit = new MatrixEvent({
    type: EventType.RoomMessage,
    event_id: '$msg-edit',
    room_id: editedChat.roomId,
    sender: bob,
    origin_server_ts: 1050,
    content: {
      msgtype: 'm.text',
      body: '* Edited secret',
      'm.new_content': { msgtype: 'm.text', body: 'Edited secret' },
      'm.relates_to': { rel_type: 'm.replace', event_id: '$msg-orig' }
    }
  })
  await editedChat.addLiveEvents([original, edit], { addToState: true })
  original.makeReplaced(edit)

  await originalChat.addLiveEvents([
    new MatrixEvent({
      type: EventType.RoomMessage,
      event_id: '$discarded-orig',
      room_id: originalChat.roomId,
      sender: bob,
      origin_server_ts: 1100,
      content: { msgtype: 'm.text', body: 'Original secret to delete' }
    })
  ], { addToState: true })

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  await vi.waitFor(() => {
    expect(f.latest().rooms.find(item => item.id === editedChat.roomId)?.preview).toMatchObject({
      kind: 'text',
      text: 'Edited secret',
      at: 1000
    })
    expect(f.latest().rooms.find(item => item.id === originalChat.roomId)?.preview).toMatchObject({
      kind: 'text',
      text: 'Original secret to delete',
      at: 1100
    })
  })

  // Hold backfill pending so we can observe remembered-preview eviction directly before any backfill completes.
  const editBackfill = deferred<Awaited<ReturnType<MatrixClient['createMessagesRequest']>>>()
  const origBackfill = deferred<Awaited<ReturnType<MatrixClient['createMessagesRequest']>>>()
  const discardedEditBackfill = deferred<Awaited<ReturnType<MatrixClient['createMessagesRequest']>>>()
  vi.spyOn(f.client, 'createMessagesRequest').mockImplementation(async targetRoomId => {
    if (targetRoomId === editedChat.roomId) {
      return editBackfill.promise
    }

    if (targetRoomId === originalChat.roomId) {
      return origBackfill.promise
    }

    if (targetRoomId === '!discarded-edit:test') {
      return discardedEditBackfill.promise
    }

    return { chunk: [], start: '', end: undefined }
  })

  // (a) Limited sync keeps old timeline in memory (forward token present) so SDK applies edit redaction,
  // AND (b) limited sync discards old timeline (null forward token) so SDK never emits RoomEvent.Redaction.
  const editRedactionEmitted = vi.fn()
  const origRedactionEmitted = vi.fn()
  editedChat.on(RoomEvent.Redaction, editRedactionEmitted)
  originalChat.on(RoomEvent.Redaction, origRedactionEmitted)

  editedChat.resetLiveTimeline('edited-after-gap', 'edited-old-fwd')
  originalChat.resetLiveTimeline('orig-after-gap', null)

  // Both remembered previews stay visible across the reset before redactions arrive.
  await vi.waitFor(() => {
    expect(f.latest().rooms.find(item => item.id === editedChat.roomId)?.preview).toMatchObject({
      kind: 'text',
      text: 'Edited secret'
    })
    expect(f.latest().rooms.find(item => item.id === originalChat.roomId)?.preview).toMatchObject({
      kind: 'text',
      text: 'Original secret to delete'
    })
  })

  // Drive raw m.room.redaction events through the real Room timeline path (never emit RoomEvent.Redaction manually).
  await editedChat.addLiveEvents([
    new MatrixEvent({
      type: EventType.RoomRedaction,
      event_id: '$redact-edit',
      room_id: editedChat.roomId,
      sender: bob,
      origin_server_ts: 2000,
      redacts: '$msg-edit',
      content: {}
    })
  ], { addToState: true })

  // Room v11 form (content.redacts) on a discarded timeline where RoomEvent.Redaction is NOT emitted.
  await originalChat.addLiveEvents([
    new MatrixEvent({
      type: EventType.RoomRedaction,
      event_id: '$redact-discarded-orig',
      room_id: originalChat.roomId,
      sender: bob,
      origin_server_ts: 2100,
      content: { redacts: '$discarded-orig' }
    })
  ], { addToState: true })

  expect(editRedactionEmitted).toHaveBeenCalledTimes(1)
  expect(origRedactionEmitted).not.toHaveBeenCalled()

  await vi.waitFor(() => {
    expect(f.latest().rooms.find(item => item.id === editedChat.roomId)?.preview).toMatchObject({ text: 'Original words', at: 1000 })
    expect(f.latest().rooms.find(item => item.id === originalChat.roomId)?.preview).toEqual({ own: false, kind: 'deleted', at: 1100 })
  })

  // Also cover edit redaction when the limited sync discarded the old timeline (raw Timeline path only).
  const discardedEditChat = room(f.client, '!discarded-edit:test')
  f.client.reEmitter.reEmit(discardedEditChat, [RoomEvent.Timeline, RoomEvent.TimelineReset, RoomEvent.Redaction])
  const discardedEditOrig = new MatrixEvent({
    type: EventType.RoomMessage,
    event_id: '$msg-orig-2',
    room_id: discardedEditChat.roomId,
    sender: bob,
    origin_server_ts: 1150,
    content: { msgtype: 'm.text', body: 'Original words 2' }
  })
  const discardedEdit = new MatrixEvent({
    type: EventType.RoomMessage,
    event_id: '$msg-edit-2',
    room_id: discardedEditChat.roomId,
    sender: bob,
    origin_server_ts: 1160,
    content: {
      msgtype: 'm.text',
      body: '* Edited secret 2',
      'm.new_content': { msgtype: 'm.text', body: 'Edited secret 2' },
      'm.relates_to': { rel_type: 'm.replace', event_id: '$msg-orig-2' }
    }
  })
  await discardedEditChat.addLiveEvents([discardedEditOrig, discardedEdit], { addToState: true })
  discardedEditOrig.makeReplaced(discardedEdit)

  await vi.waitFor(() => {
    expect(f.latest().rooms.find(item => item.id === discardedEditChat.roomId)?.preview).toMatchObject({
      kind: 'text',
      text: 'Edited secret 2'
    })
  })

  const discardedEditRedactionEmitted = vi.fn()
  discardedEditChat.on(RoomEvent.Redaction, discardedEditRedactionEmitted)
  discardedEditChat.resetLiveTimeline('discarded-edit-gap', null)
  await discardedEditChat.addLiveEvents([
    new MatrixEvent({
      type: EventType.RoomRedaction,
      event_id: '$redact-edit-2',
      room_id: discardedEditChat.roomId,
      sender: bob,
      origin_server_ts: 2200,
      redacts: '$msg-edit-2',
      content: {}
    })
  ], { addToState: true })

  expect(discardedEditRedactionEmitted).not.toHaveBeenCalled()
  await vi.waitFor(() => {
    expect(f.latest().rooms.find(item => item.id === discardedEditChat.roomId)?.preview).toMatchObject({ text: 'Original words 2', at: 1150 })
  })

  editBackfill.resolve({
    chunk: [
      {
        type: EventType.RoomMessage,
        event_id: '$msg-orig',
        room_id: editedChat.roomId,
        sender: bob,
        origin_server_ts: 1000,
        content: { msgtype: 'm.text', body: 'Original words' }
      }
    ],
    start: 'edited-after-gap',
    end: 'edited-older'
  })
  origBackfill.resolve({ chunk: [], start: 'orig-after-gap', end: undefined })
  discardedEditBackfill.resolve({ chunk: [], start: 'discarded-edit-gap', end: undefined })

  await vi.waitFor(() => {
    const recovered = f.latest().rooms.find(item => item.id === editedChat.roomId)?.preview
    expect(recovered).toMatchObject({ text: 'Original words', at: 1000 })
  })
})

it('clears remembered preview for an unselected room when membership leaves, resets, and rejoins', async () => {
  const f = await fixture()
  Object.assign(f.client.getCrypto()!, { isEncryptionEnabledInRoom: async () => false })
  const chat = f.client.getRoom('!other:test')!
  f.client.reEmitter.reEmit(chat, [RoomEvent.Timeline, RoomEvent.TimelineReset, RoomEvent.MyMembership])

  await chat.addLiveEvents([
    new MatrixEvent({
      type: EventType.RoomMessage,
      event_id: '$before-leave',
      room_id: chat.roomId,
      sender: bob,
      origin_server_ts: 1000,
      content: { msgtype: 'm.text', body: 'Stale pre-leave preview' }
    })
  ], { addToState: true })

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  await vi.waitFor(() => {
    expect(f.latest().rooms.find(item => item.id === chat.roomId)?.preview).toMatchObject({
      kind: 'text',
      text: 'Stale pre-leave preview',
      at: 1000
    })
  })

  // Hold any post-rejoin backfill pending so a stale remembered preview would be exposed immediately.
  const rejoinBackfill = deferred<Awaited<ReturnType<MatrixClient['createMessagesRequest']>>>()
  vi.spyOn(f.client, 'createMessagesRequest').mockReturnValue(rejoinBackfill.promise)

  // Unselected room leaves -> resets live timeline -> rejoins with no previewable events yet.
  chat.updateMyMembership('leave')
  chat.resetLiveTimeline('after-rejoin-gap', null)
  await chat.addLiveEvents([
    new MatrixEvent({
      type: EventType.RoomMember,
      event_id: '$rejoin-member',
      room_id: chat.roomId,
      state_key: alice,
      sender: alice,
      origin_server_ts: 2000,
      content: { membership: 'join' }
    })
  ], { addToState: true })
  chat.updateMyMembership('join')

  await vi.waitFor(() => {
    const rejoined = f.latest().rooms.find(item => item.id === chat.roomId)
    expect(rejoined?.membership).toBe('join')
    expect(rejoined?.preview).toBeUndefined()
  })

  rejoinBackfill.resolve({ chunk: [], start: 'after-rejoin-gap', end: undefined })
})

async function threadSupportFixture(selectInitial = true) {
  const actual = await vi.importActual<typeof MatrixSdk>('matrix-js-sdk')

  const client = actual.createClient({
    baseUrl: 'https://matrix.test',
    userId: alice,
    deviceId: 'DEVICE',
    timelineSupport: true
  })

  vi.mocked(createClient).mockReturnValue(client)
  vi.stubGlobal('indexedDB', {})
  vi.spyOn(client, 'initRustCrypto').mockResolvedValue(undefined)
  vi.spyOn(client, 'getCrypto').mockReturnValue({
    globalBlacklistUnverifiedDevices: false,
    isEncryptionEnabledInRoom: async () => false
  } as unknown as ReturnType<MatrixClient['getCrypto']>)
  vi.spyOn(client, 'startClient').mockImplementation(async opts => {
    ;(client as unknown as { clientOpts: unknown }).clientOpts = opts ?? {}
  })
  vi.spyOn(client, 'stopClient').mockImplementation(() => {})
  vi.spyOn(client, 'getAccountDataFromServer').mockResolvedValue({})
  vi.spyOn(client, 'setAccountDataRaw').mockResolvedValue({})

  const createSupportedRoom = (id: string, membership = 'join', encrypted = true) => {
    const value = new Room(id, client, alice, { timelineSupport: true })
    value.currentState.setStateEvents([
      new MatrixEvent({
        type: EventType.RoomCreate,
        state_key: '',
        room_id: id,
        sender: alice,
        origin_server_ts: 1,
        content: { creator: alice }
      }),
      ...(encrypted
        ? [
            new MatrixEvent({
              type: EventType.RoomEncryption,
              state_key: '',
              room_id: id,
              sender: alice,
              origin_server_ts: 2,
              content: { algorithm: 'm.megolm.v1.aes-sha2' }
            })
          ]
        : []),
      new MatrixEvent({
        type: EventType.RoomMember,
        state_key: alice,
        room_id: id,
        sender: alice,
        origin_server_ts: 3,
        content: { membership }
      }),
      new MatrixEvent({
        type: EventType.RoomMember,
        state_key: bob,
        room_id: id,
        sender: bob,
        origin_server_ts: 4,
        content: { membership: 'join' }
      })
    ])
    value.updateMyMembership(membership)
    client.store.storeRoom(value)
    client.reEmitter.reEmit(value, [RoomEvent.Timeline, RoomEvent.TimelineReset, RoomEvent.Redaction, RoomEvent.MyMembership])

    return value
  }

  createSupportedRoom('!first:test')
  createSupportedRoom('!other:test')
  const snapshots: MatrixSnapshot[] = []

  const sdk = await startMatrixSdk(
    {
      baseUrl: 'https://matrix.test',
      userId: alice,
      deviceId: 'DEVICE',
      accessToken: 'fixture',
      storageKey: btoa('0'.repeat(32)),
      threadSupport: true
    },
    vi.fn(),
    value => snapshots.push(value)
  )

  stops.push(sdk.stop)

  if (selectInitial) {
    await sdk.command({ kind: 'select', roomId: '!first:test' })
  }

  return { client, sdk, snapshots, latest: () => snapshots.at(-1)!, createSupportedRoom }
}

it('ingests and decrypts older threaded replies during backward pagination with threadSupport enabled', async () => {
  const f = await threadSupportFixture(false)
  expect(f.client.supportsThreads()).toBe(true)

  // Group room (3 joined members, not in m.direct): legacy assistant replies with io.atum.result
  // surface in the flat transcript via threads.ts, while ordinary group thread replies stay in room threads.
  const group = f.createSupportedRoom('!group-threaded:test', 'join', true)
  group.currentState.setStateEvents([
    new MatrixEvent({
      type: EventType.RoomMember,
      state_key: '@carol:test',
      room_id: group.roomId,
      sender: '@carol:test',
      origin_server_ts: 5,
      content: { membership: 'join' }
    })
  ])
  await group.addLiveEvents(
    [
      new MatrixEvent({
        type: EventType.RoomMessage,
        event_id: '$group-latest',
        room_id: group.roomId,
        sender: alice,
        origin_server_ts: 5000,
        content: { msgtype: 'm.text', body: 'Latest group message' }
      })
    ],
    { addToState: true }
  )
  group.getLiveTimeline().setPaginationToken('group-older', Direction.Backward)

  // Flat DM room (listed in m.direct): limited sync leaves only a topic event; background backfill
  // recovers an encrypted older threaded reply into room.getThreads() and the roster preview.
  const dm = f.createSupportedRoom('!dm-threaded:test', 'join', true)
  f.client.store.storeAccountDataEvents([
    new MatrixEvent({
      type: EventType.Direct,
      content: { [bob]: [dm.roomId] }
    })
  ])
  await dm.addLiveEvents(
    [
      new MatrixEvent({
        type: EventType.RoomTopic,
        event_id: '$dm-topic',
        room_id: dm.roomId,
        state_key: '',
        sender: bob,
        origin_server_ts: 6000,
        content: { topic: 'DM topic' }
      })
    ],
    { addToState: true }
  )
  dm.getLiveTimeline().setPaginationToken('dm-older', Direction.Backward)

  const decrypt = vi.spyOn(f.client, 'decryptEventIfNeeded').mockImplementation(async event => {
    if (event.getId() === '$legacy-assistant-reply') {
      await event.attemptDecryption({
        decryptEvent: async () => ({
          clearEvent: {
            type: EventType.RoomMessage,
            content: {
              msgtype: 'm.text',
              body: 'Legacy assistant threaded summary',
              'io.atum.result': { ok: true },
              'm.relates_to': { rel_type: 'm.thread', event_id: '$group-root' }
            }
          },
          senderCurve25519Key: 'fixture',
          claimedEd25519Key: 'fixture'
        })
      } as unknown as Parameters<MatrixEvent['attemptDecryption']>[0])
    } else if (event.getId() === '$dm-thread-reply') {
      await event.attemptDecryption({
        decryptEvent: async () => ({
          clearEvent: {
            type: EventType.RoomMessage,
            content: {
              msgtype: 'm.text',
              body: 'Encrypted DM threaded answer',
              'm.relates_to': { rel_type: 'm.thread', event_id: '$dm-root' }
            }
          },
          senderCurve25519Key: 'fixture',
          claimedEd25519Key: 'fixture'
        })
      } as unknown as Parameters<MatrixEvent['attemptDecryption']>[0])
    }
  })

  const messages = vi.spyOn(f.client, 'createMessagesRequest').mockImplementation(async (targetRoomId, from) => {
    if (targetRoomId === group.roomId && from === 'group-older') {
      return {
        chunk: [
          // Unsafe entry matching matrix-js-sdk's noUnsafeEventProps guard must be skipped cleanly.
          {
            type: EventType.RoomMessage,
            event_id: '$unsafe',
            room_id: group.roomId,
            sender: '__proto__',
            origin_server_ts: 1700,
            content: { msgtype: 'm.text', body: 'Ignored unsafe event' }
          },
          {
            type: EventType.RoomMessage,
            event_id: '$group-normal-reply',
            room_id: group.roomId,
            sender: '@carol:test',
            origin_server_ts: 1600,
            content: {
              msgtype: 'm.text',
              body: 'Regular group thread reply',
              'm.relates_to': { rel_type: 'm.thread', event_id: '$group-root' }
            }
          },
          {
            type: EventType.RoomMessageEncrypted,
            event_id: '$legacy-assistant-reply',
            room_id: group.roomId,
            sender: bob,
            origin_server_ts: 1500,
            content: {
              algorithm: 'm.megolm.v1.aes-sha2',
              ciphertext: 'fixture',
              'm.relates_to': { rel_type: 'm.thread', event_id: '$group-root' }
            }
          },
          {
            type: EventType.RoomMessage,
            event_id: '$group-root',
            room_id: group.roomId,
            sender: alice,
            origin_server_ts: 1000,
            content: { msgtype: 'm.text', body: 'Ask assistant in group' }
          }
        ],
        start: 'group-older',
        end: undefined
      }
    }

    if (targetRoomId === dm.roomId && from === 'dm-older') {
      return {
        chunk: [
          {
            type: EventType.RoomMessageEncrypted,
            event_id: '$dm-thread-reply',
            room_id: dm.roomId,
            sender: bob,
            origin_server_ts: 2500,
            content: {
              algorithm: 'm.megolm.v1.aes-sha2',
              ciphertext: 'fixture',
              'm.relates_to': { rel_type: 'm.thread', event_id: '$dm-root' }
            }
          },
          {
            type: EventType.RoomMessage,
            event_id: '$dm-root',
            room_id: dm.roomId,
            sender: alice,
            origin_server_ts: 2000,
            content: { msgtype: 'm.text', body: 'DM root question' }
          }
        ],
        start: 'dm-older',
        end: undefined
      }
    }

    return { chunk: [], start: from ?? '', end: undefined }
  })

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  await f.sdk.command({ kind: 'select', roomId: group.roomId })

  // Concurrent pagination calls on the same target timeline deduplicate to a single /messages request.
  await Promise.all([
    f.sdk.command({ kind: 'paginateTimeline', roomId: group.roomId }),
    f.sdk.command({ kind: 'paginateTimeline', roomId: group.roomId })
  ])

  expect(messages.mock.calls.filter(([id, from]) => id === group.roomId && from === 'group-older')).toHaveLength(1)
  expect(group.getThread('$group-root')?.events.map(event => event.getId())).toEqual(
    expect.arrayContaining(['$group-root', '$legacy-assistant-reply', '$group-normal-reply'])
  )
  expect(f.latest().messages.map(message => message.id)).toEqual(['$group-root', '$legacy-assistant-reply', '$group-latest'])
  expect(f.latest().messages.find(message => message.id === '$legacy-assistant-reply')?.body).toBe(
    'Legacy assistant threaded summary'
  )

  // Unselected flat DM recovers its encrypted threaded reply into room.getThreads() and the roster preview.
  await vi.waitFor(() => {
    expect(dm.getThread('$dm-root')?.events.map(event => event.getId())).toEqual(
      expect.arrayContaining(['$dm-root', '$dm-thread-reply'])
    )
    expect(f.latest().rooms.find(item => item.id === dm.roomId)?.preview).toMatchObject({
      kind: 'text',
      text: 'Encrypted DM threaded answer',
      at: 2500
    })
  })
  expect(decrypt).toHaveBeenCalledWith(expect.objectContaining({ event: expect.objectContaining({ event_id: '$legacy-assistant-reply' }) }))
  expect(decrypt).toHaveBeenCalledWith(expect.objectContaining({ event: expect.objectContaining({ event_id: '$dm-thread-reply' }) }))
})

it('preserves the replacement live timeline cursor when an in-flight empty response resolves across a limited reset with threadSupport enabled', async () => {
  const f = await threadSupportFixture(true)
  expect(f.client.supportsThreads()).toBe(true)

  const bgRoom = f.client.getRoom('!other:test')!
  await bgRoom.addLiveEvents(
    [
      new MatrixEvent({
        type: EventType.RoomTopic,
        event_id: '$ts-bg-topic',
        room_id: bgRoom.roomId,
        state_key: '',
        sender: bob,
        origin_server_ts: 100,
        content: { topic: 'Initial' }
      })
    ],
    { addToState: true }
  )
  const oldTimeline = bgRoom.getLiveTimeline()
  oldTimeline.setPaginationToken('ts-old-token', Direction.Backward)

  const oldRequest = deferred<Awaited<ReturnType<MatrixClient['createMessagesRequest']>>>()
  const newRequest = deferred<Awaited<ReturnType<MatrixClient['createMessagesRequest']>>>()
  const newCalled = deferred<void>()

  const messages = vi.spyOn(f.client, 'createMessagesRequest').mockImplementation(async (targetRoomId, from) => {
    if (targetRoomId === bgRoom.roomId && from === 'ts-old-token') {
      return oldRequest.promise
    }

    if (targetRoomId === bgRoom.roomId && from === 'ts-new-token') {
      newCalled.resolve(undefined)

      return newRequest.promise
    }

    return { chunk: [], start: from ?? '', end: undefined }
  })

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  await vi.waitFor(() => {
    expect(messages).toHaveBeenCalledWith(bgRoom.roomId, 'ts-old-token', expect.any(Number), Direction.Backward, undefined)
  })

  // Limited sync replaces room.getLiveTimeline() with a fresh valid backward token while oldRequest is in flight.
  bgRoom.resetLiveTimeline('ts-new-token', null)
  const replacementTimeline = bgRoom.getLiveTimeline()
  expect(replacementTimeline).not.toBe(oldTimeline)

  // Stale empty response finishes on oldTimeline; replacementTimeline's cursor must remain intact.
  oldRequest.resolve({ chunk: [], start: 'ts-old-token', end: undefined })
  await newCalled.promise

  expect(oldTimeline.getPaginationToken(Direction.Backward)).toBe('ts-old-token')
  expect(replacementTimeline.getPaginationToken(Direction.Backward)).toBe('ts-new-token')

  newRequest.resolve({
    chunk: [
      {
        type: EventType.RoomMessage,
        event_id: '$ts-recovered',
        room_id: bgRoom.roomId,
        sender: bob,
        origin_server_ts: 400,
        content: { msgtype: 'm.text', body: 'Recovered on replacement timeline' }
      }
    ],
    start: 'ts-new-token',
    end: undefined
  })

  await vi.waitFor(() => {
    expect(f.latest().rooms.find(item => item.id === bgRoom.roomId)?.preview).toMatchObject({
      kind: 'text',
      text: 'Recovered on replacement timeline',
      at: 400
    })
  })
})

it('evicts remembered previews via ClientEvent.Event when threadSupport drops redactions for discarded targets', async () => {
  const f = await threadSupportFixture(true)
  expect(f.client.supportsThreads()).toBe(true)

  const origV10 = f.createSupportedRoom('!ts-orig-v10:test', 'join', false)
  const origV11 = f.createSupportedRoom('!ts-orig-v11:test', 'join', false)
  const editV10 = f.createSupportedRoom('!ts-edit-v10:test', 'join', false)
  const editV11 = f.createSupportedRoom('!ts-edit-v11:test', 'join', false)

  await origV10.addLiveEvents(
    [
      new MatrixEvent({
        type: EventType.RoomMessage,
        event_id: '$ts-orig-v10',
        room_id: origV10.roomId,
        sender: bob,
        origin_server_ts: 1000,
        content: { msgtype: 'm.text', body: 'Secret v10 original' }
      })
    ],
    { addToState: true }
  )

  await origV11.addLiveEvents(
    [
      new MatrixEvent({
        type: EventType.RoomMessage,
        event_id: '$ts-orig-v11',
        room_id: origV11.roomId,
        sender: bob,
        origin_server_ts: 1010,
        content: { msgtype: 'm.text', body: 'Secret v11 original' }
      })
    ],
    { addToState: true }
  )

  const editOrig10 = new MatrixEvent({
    type: EventType.RoomMessage,
    event_id: '$ts-edit-orig-v10',
    room_id: editV10.roomId,
    sender: bob,
    origin_server_ts: 1020,
    content: { msgtype: 'm.text', body: 'Original before v10 edit' }
  })

  const edit10 = new MatrixEvent({
    type: EventType.RoomMessage,
    event_id: '$ts-edit-v10',
    room_id: editV10.roomId,
    sender: bob,
    origin_server_ts: 1025,
    content: {
      msgtype: 'm.text',
      body: '* Secret v10 edit',
      'm.new_content': { msgtype: 'm.text', body: 'Secret v10 edit' },
      'm.relates_to': { rel_type: 'm.replace', event_id: '$ts-edit-orig-v10' }
    }
  })

  await editV10.addLiveEvents([editOrig10, edit10], { addToState: true })
  editOrig10.makeReplaced(edit10)

  const editOrig11 = new MatrixEvent({
    type: EventType.RoomMessage,
    event_id: '$ts-edit-orig-v11',
    room_id: editV11.roomId,
    sender: bob,
    origin_server_ts: 1030,
    content: { msgtype: 'm.text', body: 'Original before v11 edit' }
  })

  const edit11 = new MatrixEvent({
    type: EventType.RoomMessage,
    event_id: '$ts-edit-v11',
    room_id: editV11.roomId,
    sender: bob,
    origin_server_ts: 1035,
    content: {
      msgtype: 'm.text',
      body: '* Secret v11 edit',
      'm.new_content': { msgtype: 'm.text', body: 'Secret v11 edit' },
      'm.relates_to': { rel_type: 'm.replace', event_id: '$ts-edit-orig-v11' }
    }
  })

  await editV11.addLiveEvents([editOrig11, edit11], { addToState: true })
  editOrig11.makeReplaced(edit11)

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  await vi.waitFor(() => {
    expect(f.latest().rooms.find(item => item.id === origV10.roomId)?.preview?.text).toBe('Secret v10 original')
    expect(f.latest().rooms.find(item => item.id === origV11.roomId)?.preview?.text).toBe('Secret v11 original')
    expect(f.latest().rooms.find(item => item.id === editV10.roomId)?.preview?.text).toBe('Secret v10 edit')
    expect(f.latest().rooms.find(item => item.id === editV11.roomId)?.preview?.text).toBe('Secret v11 edit')
  })

  // Hold backfill pending so eviction is verified strictly on the live redaction path.
  const holdBackfill = deferred<Awaited<ReturnType<MatrixClient['createMessagesRequest']>>>()
  vi.spyOn(f.client, 'createMessagesRequest').mockReturnValue(holdBackfill.promise)

  // Limited sync discards the original timelines.
  origV10.resetLiveTimeline('v10-orig-gap', null)
  origV11.resetLiveTimeline('v11-orig-gap', null)
  editV10.resetLiveTimeline('v10-edit-gap', null)
  editV11.resetLiveTimeline('v11-edit-gap', null)

  await vi.waitFor(() => {
    expect(f.latest().rooms.find(item => item.id === origV10.roomId)?.preview?.text).toBe('Secret v10 original')
    expect(f.latest().rooms.find(item => item.id === origV11.roomId)?.preview?.text).toBe('Secret v11 original')
    expect(f.latest().rooms.find(item => item.id === editV10.roomId)?.preview?.text).toBe('Secret v10 edit')
    expect(f.latest().rooms.find(item => item.id === editV11.roomId)?.preview?.text).toBe('Secret v11 edit')
  })

  const origV10Timeline = vi.fn()
  const origV10Redaction = vi.fn()
  const editV10Timeline = vi.fn()
  const editV10Redaction = vi.fn()
  const origV11Redaction = vi.fn()
  const editV11Redaction = vi.fn()
  origV10.on(RoomEvent.Timeline, origV10Timeline)
  origV10.on(RoomEvent.Redaction, origV10Redaction)
  editV10.on(RoomEvent.Timeline, editV10Timeline)
  editV10.on(RoomEvent.Redaction, editV10Redaction)
  origV11.on(RoomEvent.Redaction, origV11Redaction)
  editV11.on(RoomEvent.Redaction, editV11Redaction)

  const redactions = [
    {
      targetRoom: origV10,
      event: new MatrixEvent({
        type: EventType.RoomRedaction,
        event_id: '$ts-redact-orig-v10',
        room_id: origV10.roomId,
        sender: bob,
        origin_server_ts: 2000,
        redacts: '$ts-orig-v10',
        content: {}
      })
    },
    {
      targetRoom: origV11,
      event: new MatrixEvent({
        type: EventType.RoomRedaction,
        event_id: '$ts-redact-orig-v11',
        room_id: origV11.roomId,
        sender: bob,
        origin_server_ts: 2010,
        content: { redacts: '$ts-orig-v11' }
      })
    },
    {
      targetRoom: editV10,
      event: new MatrixEvent({
        type: EventType.RoomRedaction,
        event_id: '$ts-redact-edit-v10',
        room_id: editV10.roomId,
        sender: bob,
        origin_server_ts: 2020,
        redacts: '$ts-edit-v10',
        content: {}
      })
    },
    {
      targetRoom: editV11,
      event: new MatrixEvent({
        type: EventType.RoomRedaction,
        event_id: '$ts-redact-edit-v11',
        room_id: editV11.roomId,
        sender: bob,
        origin_server_ts: 2030,
        content: { redacts: '$ts-edit-v11' }
      })
    }
  ]

  // Reproduce SyncApi: addLiveEvents runs first (with threadSupport: true, legacy redactions for discarded
  // targets are dropped by Room.eventShouldLiveIn so neither RoomEvent.Timeline nor RoomEvent.Redaction fires).
  for (const { targetRoom, event } of redactions) {
    await targetRoom.addLiveEvents([event], { addToState: true })
  }

  expect(origV10Timeline).not.toHaveBeenCalled()
  expect(origV10Redaction).not.toHaveBeenCalled()
  expect(editV10Timeline).not.toHaveBeenCalled()
  expect(editV10Redaction).not.toHaveBeenCalled()
  expect(origV11Redaction).not.toHaveBeenCalled()
  expect(editV11Redaction).not.toHaveBeenCalled()

  // SyncApi then emits ClientEvent.Event for every synced timeline event regardless of eventShouldLiveIn.
  for (const { event } of redactions) {
    f.client.emit(ClientEvent.Event, event)
  }

  await vi.waitFor(() => {
    expect(f.latest().rooms.find(item => item.id === origV10.roomId)?.preview?.kind).toBe('deleted')
    expect(f.latest().rooms.find(item => item.id === origV11.roomId)?.preview?.kind).toBe('deleted')
    expect(f.latest().rooms.find(item => item.id === editV10.roomId)?.preview?.kind).toBe('text')
    expect(f.latest().rooms.find(item => item.id === editV11.roomId)?.preview?.kind).toBe('text')
  })

  holdBackfill.resolve({ chunk: [], start: 'gap', end: undefined })
  expect(f.client.listenerCount(ClientEvent.Event)).toBe(1)
  await f.sdk.stop()
  expect(f.client.listenerCount(ClientEvent.Event)).toBe(0)
})

it('waits for real encrypted scrollback before exposing the room-start search target', async () => {
  const f = await fixture()
  const selected = f.client.getRoom('!first:test')!
  await selected.addLiveEvents(
    Array.from(
      { length: 50 },
      (_, offset) =>
        new MatrixEvent({
          event_id: `$history${550 + offset}`,
          room_id: selected.roomId,
          type: EventType.RoomMessage,
          sender: offset % 2 ? bob : alice,
          origin_server_ts: 550 + offset,
          content: { msgtype: 'm.text', body: `Message ${550 + offset}` }
        })
    ),
    { addToState: true }
  )
  selected.getLiveTimeline().setPaginationToken('older-550', Direction.Backward)

  let nextOldest = 550

  const paginate = vi.spyOn(f.client, 'paginateEventTimeline').mockImplementation(async (timeline, opts) => {
    const limit = opts?.limit ?? 30
    const start = Math.max(0, nextOldest - limit)

    const page = Array.from({ length: nextOldest - start }, (_, offset) => nextOldest - offset - 1).map(
      index =>
        new MatrixEvent({
          event_id: `$history${index}`,
          room_id: selected.roomId,
          type: EventType.RoomMessageEncrypted,
          sender: index % 2 ? bob : alice,
          origin_server_ts: index,
          content: { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: `fixture-${index}` }
        })
    )

    selected.addEventsToTimeline(page, true, true, timeline)
    nextOldest = start
    timeline.setPaginationToken(nextOldest === 0 ? null : `older-${nextOldest}`, Direction.Backward)

    return nextOldest > 0
  })

  const finalDecryptStarted = deferred<void>()
  const releaseFinalDecrypt = deferred<void>()

  const decrypt = vi.spyOn(f.client, 'decryptEventIfNeeded').mockImplementation(async event => {
    await Promise.resolve()

    if (event.getId() === '$history20') {
      finalDecryptStarted.resolve(undefined)
      await releaseFinalDecrypt.promise
    }

    const index = Number(event.getId()?.replace('$history', ''))
    await decryptReportFixture(event, EventType.RoomMessage, `Message ${index}${index === 20 ? ' unique-needle' : ''}`)
  })

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  await f.sdk.command({ kind: 'select', roomId: selected.roomId })
  expect(f.latest().messages).toHaveLength(50)

  for (let page = 1; page <= 10; page++) {
    await expect(f.sdk.command({ kind: 'paginateTimeline', roomId: selected.roomId })).resolves.toMatchObject({
      loaded: 50,
      hasMore: true,
      capped: false
    })
  }

  expect(f.latest().messages).toHaveLength(550)
  const finalPage = f.sdk.command({ kind: 'paginateTimeline', roomId: selected.roomId })
  await finalDecryptStarted.promise
  let settled = false
  void finalPage.then(() => {
    settled = true
  })
  await Promise.resolve()
  expect(settled).toBe(false)

  releaseFinalDecrypt.resolve(undefined)
  await expect(finalPage).resolves.toMatchObject({ loaded: 50, visible: 600, hasMore: false, capped: false })
  expect(f.latest().messages).toHaveLength(600)
  expect(f.latest().messages[0]?.id).toBe('$history0')
  expect(f.latest().messages.find(message => message.id === '$history20')?.body).toContain('unique-needle')
  expect(paginate).toHaveBeenCalledTimes(11)
  expect(decrypt).toHaveBeenCalledTimes(550)
})

it('reveals cached history after the server token reaches the room start', async () => {
  const f = await fixture()
  const selected = f.client.getRoom('!first:test')!
  await selected.addLiveEvents(
    Array.from(
      { length: 260 },
      (_, index) =>
        new MatrixEvent({
          event_id: `$cached${index}`,
          room_id: selected.roomId,
          type: EventType.RoomMessage,
          sender: index % 2 ? bob : alice,
          origin_server_ts: index,
          content: { msgtype: 'm.text', body: `Cached ${index}` }
        })
    ),
    { addToState: true }
  )
  selected.getLiveTimeline().setPaginationToken(null, Direction.Backward)
  const paginate = vi.spyOn(f.client, 'paginateEventTimeline')

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  await f.sdk.command({ kind: 'select', roomId: selected.roomId })
  expect(f.latest().messages[0]?.id).toBe('$cached60')

  await expect(f.sdk.command({ kind: 'paginateTimeline', roomId: selected.roomId })).resolves.toMatchObject({
    loaded: 0,
    visible: 250,
    hasMore: true,
    capped: false
  })
  expect(f.latest().messages[0]?.id).toBe('$cached10')

  await expect(f.sdk.command({ kind: 'paginateTimeline', roomId: selected.roomId })).resolves.toMatchObject({
    loaded: 0,
    visible: 260,
    hasMore: false,
    capped: false
  })
  expect(f.latest().messages[0]?.id).toBe('$cached0')
  expect(paginate).not.toHaveBeenCalled()
})

it('caps an in-memory transcript at 40 steps and resets the bound with a new live timeline', async () => {
  const f = await fixture()
  const selected = f.client.getRoom('!first:test')!
  await selected.addLiveEvents(
    Array.from(
      { length: 600 },
      (_, index) =>
        new MatrixEvent({
          event_id: `$history${index}`,
          room_id: selected.roomId,
          type: EventType.RoomMessage,
          sender: index % 2 ? bob : alice,
          origin_server_ts: index,
          content: { msgtype: 'm.text', body: `Message ${index}` }
        })
    ),
    { addToState: true }
  )
  selected.getLiveTimeline().setPaginationToken('older', Direction.Backward)
  const paginate = vi.spyOn(f.client, 'paginateEventTimeline').mockResolvedValue(true)

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  await f.sdk.command({ kind: 'select', roomId: selected.roomId })
  expect(f.latest().messages).toHaveLength(200)
  expect(f.latest().messages[0]?.id).toBe('$history400')

  for (let page = 1; page <= 8; page++) {
    await expect(f.sdk.command({ kind: 'paginateTimeline', roomId: selected.roomId })).resolves.toMatchObject({
      visible: Math.min(600, 200 + page * 50),
      hasMore: true,
      capped: false
    })
  }

  expect(f.latest().messages).toHaveLength(600)
  expect(f.latest().messages[0]?.id).toBe('$history0')

  let capped: unknown

  for (let page = 8; page < 40; page++) {
    capped = await f.sdk.command({ kind: 'paginateTimeline', roomId: selected.roomId })
  }

  expect(capped).toMatchObject({ visible: 600, hasMore: false, capped: true })
  expect(paginate).toHaveBeenCalledTimes(32)
  await expect(f.sdk.command({ kind: 'paginateTimeline', roomId: selected.roomId })).resolves.toMatchObject({
    visible: 600,
    hasMore: false,
    capped: true
  })
  expect(paginate).toHaveBeenCalledTimes(32)

  selected.resetLiveTimeline('reset-older', null)
  await selected.addLiveEvents(
    Array.from(
      { length: 50 },
      (_, index) =>
        new MatrixEvent({
          event_id: `$reset${index}`,
          room_id: selected.roomId,
          type: EventType.RoomMessage,
          sender: alice,
          origin_server_ts: index,
          content: { msgtype: 'm.text', body: `Reset ${index}` }
        })
    ),
    { addToState: true }
  )

  await expect(f.sdk.command({ kind: 'paginateTimeline', roomId: selected.roomId })).resolves.toMatchObject({
    visible: 50,
    hasMore: true,
    capped: false
  })
  expect(paginate).toHaveBeenCalledTimes(33)
})

it.each(['versions', 'headers', 'body'] as const)(
  'aborts a stalled %s read request and acknowledges again by itself',
  async phase => {
    const deadlines: AbortController[] = []
    vi.spyOn(AbortSignal, 'timeout').mockImplementation(ms => {
      expect(ms).toBe(10_000)
      const controller = new AbortController()
      deadlines.push(controller)

      return controller.signal
    })
    let stall = true

    const fetcher: typeof fetch = vi.fn(async (input, init) => {
      const versions = String(input).endsWith('/versions')

      if (stall && (phase === 'versions' ? versions : !versions)) {
        if (phase === 'body') {
          return new Response(
            new ReadableStream({
              start(controller) {
                init!.signal!.addEventListener(
                  'abort',
                  () => controller.error(new DOMException('Aborted', 'AbortError')),
                  { once: true }
                )
              }
            })
          )
        }

        return new Promise<Response>((_resolve, reject) => {
          init!.signal!.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), {
            once: true
          })
        })
      }

      if (!versions) {
        posted.push(JSON.parse(String(init!.body)))
      }

      return new Response(JSON.stringify(versions ? { versions: ['v1.4'], unstable_features: {} } : {}))
    })

    const posted: unknown[] = []
    const { sdk, write } = await readFixture(fetcher)
    write.mockRestore() // actual SDK discovery + read_markers + HTTP + bounded fetch
    await sdk.command({ kind: 'attend', roomId: '!first:test' })
    await vi.waitFor(() => expect(deadlines).toHaveLength(phase === 'versions' ? 1 : 2))
    stall = false
    deadlines.at(-1)!.abort()
    // The aborted receipt is retried on its own, publicly: the read marker and m.read only.
    await vi.waitFor(() => expect(posted).toEqual([{ 'm.fully_read': '$last', 'm.read': '$last' }]), {
      timeout: 5_000
    })
  }
)

it('sends one encrypted-room task promise through the actual SDK after a full private-room read', async () => {
  const { client, sdk } = await fixture()
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)

  const privateState = [
    { type: EventType.RoomCreate, state_key: '', content: { type: MATRIX_ASSISTANT_ROOM_TYPE } },
    { type: EventType.RoomEncryption, state_key: '', content: { algorithm: 'm.megolm.v1.aes-sha2' } },
    { type: EventType.RoomHistoryVisibility, state_key: '', content: { history_visibility: 'joined' } },
    { type: EventType.RoomMember, state_key: alice, content: { membership: 'join' } },
    { type: EventType.RoomMember, state_key: bob, content: { membership: 'join' } }
  ].map(e => ({ ...e, sender: alice, event_id: '$state', room_id: '!first:test', origin_server_ts: 1 }))

  vi.spyOn(client, 'getJoinedRooms').mockResolvedValue({ joined_rooms: ['!first:test'] })
  const state = vi.spyOn(client, 'roomState').mockResolvedValue(privateState)
  const send = vi.spyOn(client, 'sendEvent').mockResolvedValue({ event_id: '$task' })
  const taskFiles = { version: 1 as const, requestIds: ['00000000-0000-4000-8000-11e594f48195'] }
  expect(
    await sdk.command({ kind: 'sendTaskFiles', roomId: '!first:test', body: 'Use my notes', userId: bob, taskFiles })
  ).toBe('$task')
  expect(state).toHaveBeenCalledWith('!first:test')
  expect(send).toHaveBeenCalledExactlyOnceWith('!first:test', EventType.RoomMessage, {
    msgtype: 'm.text',
    body: 'Use my notes',
    'io.atum.task-files': taskFiles
  })
  state.mockResolvedValueOnce([...privateState, { ...privateState[4], state_key: '@foreign:test' }])
  await expect(
    sdk.command({ kind: 'sendTaskFiles', roomId: '!first:test', body: 'Use my notes', userId: bob, taskFiles })
  ).rejects.toThrow('private_assistant')
  expect(send).toHaveBeenCalledTimes(1)
})

it('deletes a chat through the actual SDK session: leaves, then forgets that room only, and lets go of it', async () => {
  roomSelection(localStorage, alice, 'DEVICE').write('!first:test')
  const { client, sdk, latest } = await fixture()
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  const order: string[] = []

  const leave = vi.spyOn(client, 'leave').mockImplementation(async roomId => {
    order.push(`leave ${roomId}`)

    return {}
  })

  const forget = vi.spyOn(client.http, 'authedRequest').mockImplementation(async (_method, path) => {
    order.push(`request ${path}`)

    return {} as never
  })

  await sdk.command({ kind: 'forget', roomId: '!first:test' })
  // The server forgets only a room you have left: leave first, then forget, that room alone.
  expect(order).toEqual(['leave !first:test', `request /rooms/${encodeURIComponent('!first:test')}/forget`])
  expect(leave).toHaveBeenCalledExactlyOnceWith('!first:test')
  expect(forget).toHaveBeenCalledOnce()
  // Gone from this client and from the chats, with nothing left selected or restored.
  expect(client.getRoom('!first:test')).toBeNull()
  expect(latest().rooms.map(room => room.id)).toEqual(['!other:test'])
  expect(latest().roomId).toBeNull()
  expect(roomSelection(localStorage, alice, 'DEVICE').read()).toBeNull()

  // A room this client does not have is refused, never guessed at.
  await expect(sdk.command({ kind: 'forget', roomId: '!first:test' })).rejects.toThrow('membership_required')
  await expect(sdk.command({ kind: 'forget', roomId: '!unknown:test' })).rejects.toThrow('membership_required')
  expect(leave).toHaveBeenCalledOnce()
})

it("leaves and forgets a retired agent's chat through the actual SDK session, only after a full room read", async () => {
  const { client, sdk, latest } = await fixture()
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)

  const pair = [
    { type: EventType.RoomCreate, state_key: '', content: { type: MATRIX_ASSISTANT_ROOM_TYPE } },
    { type: EventType.RoomMember, state_key: alice, content: { membership: 'join' } },
    { type: EventType.RoomMember, state_key: bob, content: { membership: 'leave' } }
  ].map(e => ({ ...e, sender: alice, event_id: '$state', room_id: '!first:test', origin_server_ts: 1 }))

  const roomState = vi
    .spyOn(client, 'roomState')
    .mockResolvedValueOnce([...pair, { ...pair[1]!, state_key: '@friend:test' }])
    .mockResolvedValue(pair)

  const leave = vi.spyOn(client, 'leave').mockResolvedValue({})
  const forget = vi.spyOn(client.http, 'authedRequest').mockResolvedValue({} as never)
  const command = { kind: 'forgetAgentRoom', roomId: '!first:test', ownerId: alice, agentId: bob } as const

  // A friend was once in it: it stays, untouched.
  await expect(sdk.command(command)).resolves.toBe('kept')
  expect(leave).not.toHaveBeenCalled()
  expect(forget).not.toHaveBeenCalled()
  expect(client.getRoom('!first:test')).not.toBeNull()

  // Only the two of them: left, forgotten, gone from the chats and from the selection.
  await expect(sdk.command(command)).resolves.toBe('forgotten')
  expect(roomState).toHaveBeenCalledTimes(2)
  expect(leave).toHaveBeenCalledExactlyOnceWith('!first:test')
  expect(forget).toHaveBeenCalledOnce()
  expect(client.getRoom('!first:test')).toBeNull()
  expect(latest().rooms.map(room => room.id)).toEqual(['!other:test'])
  expect(latest().roomId).toBeNull()

  // Already gone: refused, never guessed at.
  await expect(sdk.command(command)).rejects.toThrow('membership_required')
  expect(roomState).toHaveBeenCalledTimes(2)
})

it("does not keep a retired agent's chat for good when sync drops while its state is read", async () => {
  const { client, sdk } = await fixture()
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)

  const pair = [
    { type: EventType.RoomCreate, state_key: '', content: { type: MATRIX_ASSISTANT_ROOM_TYPE } },
    { type: EventType.RoomMember, state_key: alice, content: { membership: 'join' } },
    { type: EventType.RoomMember, state_key: bob, content: { membership: 'leave' } }
  ].map(e => ({ ...e, sender: alice, event_id: '$state', room_id: '!first:test', origin_server_ts: 1 }))

  vi.spyOn(client, 'roomState').mockImplementationOnce(async () => {
    client.emit(ClientEvent.Sync, SyncState.Stopped, SyncState.Prepared)

    return pair
  })

  const leave = vi.spyOn(client, 'leave').mockResolvedValue({})
  const command = { kind: 'forgetAgentRoom', roomId: '!first:test', ownerId: alice, agentId: bob } as const

  // A failure that may pass, so main tries again; never "kept", which main never asks again.
  await expect(sdk.command(command)).rejects.toThrow('matrix_sdk_stopped')
  expect(leave).not.toHaveBeenCalled()
  expect(client.getRoom('!first:test')).not.toBeNull()
})

it('forgets a chat already left without leaving again, and keeps another open chat selected', async () => {
  const { client, sdk, latest } = await fixture()
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  client.getRoom('!other:test')!.updateMyMembership('leave')
  const leave = vi.spyOn(client, 'leave').mockResolvedValue({})
  vi.spyOn(client.http, 'authedRequest').mockResolvedValue({} as never)

  await sdk.command({ kind: 'forget', roomId: '!other:test' })
  expect(leave).not.toHaveBeenCalled()
  expect(client.getRoom('!other:test')).toBeNull()
  expect(latest().roomId).toBe('!first:test')
})

it('refuses to delete a chat while the chats are not ready', async () => {
  const { client, sdk } = await fixture()
  const leave = vi.spyOn(client, 'leave').mockResolvedValue({})

  await expect(sdk.command({ kind: 'forget', roomId: '!first:test' })).rejects.toThrow('membership_required')
  expect(leave).not.toHaveBeenCalled()
})

it('sends a reply through the actual SDK only to a message of the selected room, and a plain send unchanged', async () => {
  const { client, sdk } = await fixture()
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  const selected = client.getRoom('!first:test')!
  await selected.addLiveEvents(
    [
      new MatrixEvent({
        type: EventType.RoomMessage,
        room_id: selected.roomId,
        event_id: '$question',
        sender: bob,
        origin_server_ts: 1,
        content: { msgtype: 'm.text', body: 'Dinner?' }
      })
    ],
    { addToState: false }
  )
  const send = vi.spyOn(client, 'sendEvent').mockResolvedValue({ event_id: '$reply' })
  const plain = vi.spyOn(client, 'sendTextMessage').mockResolvedValue({ event_id: '$plain' })

  expect(await sdk.command({ kind: 'send', roomId: selected.roomId, body: 'Yes', replyTo: '$question' })).toBe('$reply')
  expect(send).toHaveBeenCalledExactlyOnceWith(selected.roomId, EventType.RoomMessage, {
    msgtype: 'm.text',
    body: 'Yes',
    'm.relates_to': { 'm.in_reply_to': { event_id: '$question' } }
  })
  await expect(sdk.command({ kind: 'send', roomId: '!other:test', body: 'Yes', replyTo: '$question' })).rejects.toThrow(
    'matrix_message_changed'
  )
  expect(await sdk.command({ kind: 'send', roomId: selected.roomId, body: 'Plain' })).toBe('$plain')
  expect(plain).toHaveBeenCalledExactlyOnceWith(selected.roomId, 'Plain')
  expect(send).toHaveBeenCalledTimes(1)
})

it('adds the private Chief of Staff agent mention to an ordinary plain-room message',async()=>{
  const {client,sdk}=await fixture()
  client.emit(ClientEvent.Sync,SyncState.Prepared,null)
  const target=new Room('!private-cos:test',client,alice)

  const state=(type:string,stateKey:string,content:Record<string,unknown>,sender=alice)=>new MatrixEvent({
    type,state_key:stateKey,room_id:target.roomId,sender,content
  } as never)

  target.currentState.setStateEvents([
    state(EventType.RoomCreate,'',{type:'io.atum.assistant'}),
    state(EventType.RoomName,'',{name:'Chief of Staff'}),
    state('io.atum.company_private_cos','',{v:1,classification:'company_private_cos',
      companyId:'00000000-0000-4000-8000-435c1d9ce575',
      membershipIncarnation:'00000000-0000-4000-8000-e860663e054f',
      executorId:'00000000-0000-4000-8000-876425eb0072',
      attemptId:'00000000-0000-4000-8000-77b665e3862d'}),
    state(EventType.RoomMember,alice,{membership:'join'}),
    state(EventType.RoomMember,bob,{membership:'join'},bob)
  ])
  target.updateMyMembership('join');client.store.storeRoom(target)
  await sdk.command({kind:'select',roomId:target.roomId})
  const send=vi.spyOn(client,'sendEvent').mockResolvedValue({event_id:'$private'})
  const plain=vi.spyOn(client,'sendTextMessage').mockResolvedValue({event_id:'$plain'})

  await expect(sdk.command({kind:'send',roomId:target.roomId,body:'Please help'})).resolves.toBe('$private')
  expect(send).toHaveBeenCalledWith(target.roomId,EventType.RoomMessage,{
    msgtype:'m.text',body:'Please help','m.mentions':{user_ids:[bob]}
  })
  await target.addLiveEvents([new MatrixEvent({type:EventType.RoomMessage,room_id:target.roomId,
    event_id:'$private-question',sender:bob,origin_server_ts:1,content:{msgtype:'m.text',body:'Question'}})],
  {addToState:false})
  await expect(sdk.command({kind:'send',roomId:target.roomId,body:'Reply',replyTo:'$private-question'}))
    .resolves.toBe('$private')
  expect(send).toHaveBeenLastCalledWith(target.roomId,EventType.RoomMessage,{
    msgtype:'m.text',body:'Reply','m.relates_to':{'m.in_reply_to':{event_id:'$private-question'}},
    'm.mentions':{user_ids:[bob]}})
  expect(plain).not.toHaveBeenCalled()
})

it('projects native typing in open and background human, agent, bot and group chats', async () => {
  const { client, sdk, latest } = await fixture(undefined, alice, 'DEVICE', false)
  const human = client.getRoom('!first:test')!
  const group = client.getRoom('!other:test')!
  const agentId = '@assistant:test'
  const botId = '@app-moon:test'
  const otherPerson = '@linh:test'
  const ignored = '@ignored:test'

  const agent = holdAssistantRoom(client, '!agent:test', {
    ownerId: alice, agentId, creator: agentId, ownerMembership: 'join', agentMembership: 'join'
  })

  const bot = plainRoomFixture(client, '!bot:test')
  bot.currentState.setStateEvents([new MatrixEvent({
    type: APP_BOT_DM_MARKER, state_key: '', room_id: bot.roomId, sender: alice,
    content: { v: 1, app_id: '00000000-0000-4000-8000-e79acd97ac88', bot_user_id: botId }
  })])
  const invite = room(client, '!invite:test', 'invite')

  const addMembers = (target: Room, ...ids: string[]) => {
    target.currentState.setStateEvents(ids.map(userId => new MatrixEvent({
      type: EventType.RoomMember,
      state_key: userId,
      room_id: target.roomId,
      sender: userId,
      content: { membership: 'join' }
    })))
  }

  addMembers(human, bob)
  addMembers(bot, botId)
  addMembers(group, bob, otherPerson, ignored)
  addMembers(invite, bob)
  client.store.storeAccountDataEvents([
    new MatrixEvent({ type: EventType.Direct, content: { [bob]: [human.roomId] } }),
    new MatrixEvent({ type: EventType.IgnoredUserList, content: { ignored_users: { [ignored]: {} } } })
  ])

  const watched = [human, agent, bot, group, invite]

  for (const target of watched) {
    // These rooms were created without sync. Use the SDK's usual member-to-client forwarding.
    for (const member of target.getMembers()) {
      client.reEmitter.reEmit(member, [RoomMemberEvent.Typing])
    }
  }

  const sendTyping = (target: Room, userIds: string[]) => target.addEphemeralEvents([new MatrixEvent({
    type: 'm.typing', room_id: target.roomId, content: { user_ids: userIds }
  })])

  const projected = (target: Room) => latest().rooms.find(value => value.id === target.roomId)
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  await sdk.command({ kind: 'select', roomId: human.roomId })
  expect(projected(human)).toMatchObject({ direct: true })
  expect(projected(agent)).toMatchObject({ roomType: MATRIX_ASSISTANT_ROOM_TYPE })
  expect(projected(bot)?.appBot).toMatchObject({ botUserId: botId })
  expect(projected(group)).toMatchObject({ direct: false })
  expect(projected(invite)).toMatchObject({ membership: 'invite' })
  expect(latest().rooms.every(value => !Object.hasOwn(value, 'typing'))).toBe(true)

  const revision = latest().rosterPrivateHistoryRevision
  sendTyping(human, [bob, alice])
  sendTyping(agent, [agentId])
  sendTyping(bot, [botId])
  sendTyping(group, [alice, bob, otherPerson, ignored])
  sendTyping(invite, [bob])
  await vi.waitFor(() => {
    expect(projected(human)?.typing).toEqual([bob])
    expect(projected(agent)?.typing).toEqual([agentId])
    expect(projected(bot)?.typing).toEqual([botId])
    expect(projected(group)?.typing).toEqual([bob, otherPerson])
    expect(projected(invite)).not.toHaveProperty('typing')
    expect(latest().roomId).toBe(human.roomId)
    expect(latest().typing).toEqual([bob])
  })
  expect(latest().rosterPrivateHistoryRevision).toBe(revision)

  for (const target of [agent, bot, group]) {
    await sdk.command({ kind: 'select', roomId: target.roomId })
    expect(latest().roomId).toBe(target.roomId)
    expect(latest().typing).toEqual(projected(target)?.typing)
  }

  for (const target of watched) {
    sendTyping(target, [])
  }

  await vi.waitFor(() => {
    for (const target of watched) {
      expect(projected(target)).not.toHaveProperty('typing')
    }

    expect(latest().typing).toEqual([])
  })
})

it('clears room.typing and snapshot.typing after the owner leaves the selected room', async () => {
  const { client, sdk, latest } = await fixture(undefined, alice, 'DEVICE', false)
  const group = client.getRoom('!other:test')!

  group.currentState.setStateEvents([
    new MatrixEvent({
      type: EventType.RoomMember,
      state_key: bob,
      room_id: group.roomId,
      sender: bob,
      content: { membership: 'join' }
    })
  ])
  for (const member of group.getMembers()) {
    client.reEmitter.reEmit(member, [RoomMemberEvent.Typing])
  }

  client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  await sdk.command({ kind: 'select', roomId: group.roomId })

  group.addEphemeralEvents([
    new MatrixEvent({ type: 'm.typing', room_id: group.roomId, content: { user_ids: [bob] } })
  ])

  await vi.waitFor(() => {
    expect(latest().roomId).toBe(group.roomId)
    expect(latest().typing).toEqual([bob])
    expect(latest().rooms.find(value => value.id === group.roomId)?.typing).toEqual([bob])
  })

  group.updateMyMembership('leave')
  client.emit(RoomEvent.MyMembership, group, 'leave', 'join')

  await vi.waitFor(() => {
    expect(latest().typing).toEqual([])
    expect(latest().roomId).toBeNull()
    expect(latest().rooms.find(value => value.id === group.roomId)).toBeUndefined()
  })
})

it('projects a chat marked unread from SDK account data', async () => {
  const { client, latest } = await fixture()
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  const other = client.getRoom('!other:test')!
  other.addAccountData([new MatrixEvent({ type: 'm.marked_unread', content: { unread: true } })])
  client.emit(RoomEvent.AccountData, new MatrixEvent({ type: 'm.marked_unread' }), other)
  await vi.waitFor(() => expect(latest().rooms.find(room => room.id === '!other:test')?.markedUnread).toBe(true))
  expect(latest().rooms.find(room => room.id === '!first:test')).not.toHaveProperty('markedUnread')
})

it("clears a chat's unread mark once it is on screen, without acknowledging anything else", async () => {
  const { client, sdk } = await fixture()
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  const selected = client.getRoom('!first:test')!
  selected.addAccountData([new MatrixEvent({ type: 'm.marked_unread', content: { unread: true } })])
  const write = vi.spyOn(client, 'setRoomAccountData').mockResolvedValue({})

  await sdk.command({ kind: 'attend', roomId: selected.roomId })
  await vi.waitFor(() =>
    expect(write).toHaveBeenCalledExactlyOnceWith(selected.roomId, 'm.marked_unread', { unread: false })
  )
  await sdk.command({ kind: 'attend', roomId: null })
  expect(write).toHaveBeenCalledOnce()
})

it("writes the owner's personal background through room account data", async () => {
  const { client, sdk } = await fixture()
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  const selected = client.getRoom('!first:test')!

  const look = {
    v: 1 as const,
    background: { kind: 'pack' as const, pack_id: '00000000-0000-4000-8000-177920da9661' }
  }

  const write = vi.spyOn(client, 'setRoomAccountData').mockResolvedValue({})

  await sdk.command({ kind: 'chatLook', roomId: selected.roomId, look })
  expect(write).toHaveBeenCalledExactlyOnceWith(selected.roomId, 'io.atum.chat.look', look)
})

it('writes canonical v2 through the actual SDK while preserving other assistant choices', async () => {
  const { client, sdk } = await fixture()
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  const selected = client.getRoom('!first:test')!
  const principal = '00000000-0000-4000-8000-bd7662a5eeb4'
  const override = { v: 2, source: 'connection', connectionId: 'personal-key', model: 'gpt-6-luna' }
  selected.addAccountData([new MatrixEvent({ type: 'io.atum.model', content: {
    v: 2, source: 'atum', model: 'nhat-thuc', agents: { [principal]: override }
  } })])
  const write = vi.spyOn(client, 'setRoomAccountData').mockResolvedValue({})
  await sdk.command({ kind: 'setModel', roomId: selected.roomId, effort: 'high' })
  expect(write).toHaveBeenCalledExactlyOnceWith(selected.roomId, 'io.atum.model', {
    v: 2, source: 'atum', model: 'nhat-thuc', effort: 'high', agents: { [principal]: override }
  })
})

it('migrates the released effort-only account data without losing the selected level', async () => {
  const { client, sdk } = await fixture()
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  const selected = client.getRoom('!first:test')!
  selected.addAccountData([new MatrixEvent({ type: 'io.atum.model', content: { effort: 'high' } })])
  const write = vi.spyOn(client, 'setRoomAccountData').mockResolvedValue({})
  await sdk.command({ kind: 'setModel', roomId: selected.roomId, model: 'nhat-thuc' })
  expect(write).toHaveBeenCalledExactlyOnceWith(selected.roomId, 'io.atum.model', {
    v: 2, source: 'atum', model: 'nhat-thuc', effort: 'high'
  })
})

it('refuses malformed/connection rewrites before any SDK account-data write', async () => {
  const { client, sdk } = await fixture()
  client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  const selected = client.getRoom('!first:test')!
  const write = vi.spyOn(client, 'setRoomAccountData').mockResolvedValue({})

  for (const content of [{ v: 99, model: 'nguyet-thuc' }, { v: 2, source: 'connection', connectionId: 'personal-key', model: 'gpt-6-luna' }]) {
    selected.addAccountData([new MatrixEvent({ type: 'io.atum.model', content })])
    await expect(sdk.command({ kind: 'setModel', roomId: selected.roomId, effort: 'high' })).rejects.toThrow('matrix_model_choice_invalid')
  }

  expect(write).not.toHaveBeenCalled()
})

/** Actual SDK dispatch + server reader + serve/clone/queue, with only HTTP/crypto boot mocked. */
async function conversationSdkFixture() {
  const f = await fixture(undefined, alice, 'DEVICE', false)
  const ids = ['!earlier:test', '!main:test', '!stray:test']
  const states = new Map<string, Array<Record<string, unknown>>>()

  for (const id of ids) {
    const marker = id === ids[2] ? [] : [{
      type: CONVERSATION_STATE_TYPE, state_key: '', room_id: id, sender: alice,
      content: { v: 1, role: id === ids[1] ? 'main' : 'earlier', main: ids[1], at: 1 }
    }]

    const state = [
      { type: EventType.RoomCreate, content: { type: MATRIX_ASSISTANT_ROOM_TYPE } },
      { type: EventType.RoomEncryption, content: { algorithm: 'm.megolm.v1.aes-sha2' } },
      { type: EventType.RoomHistoryVisibility, content: { history_visibility: 'joined' } },
      { type: EventType.RoomMember, state_key: alice, content: { membership: 'join' } },
      { type: EventType.RoomMember, state_key: bob, content: { membership: 'join' } }
    ].map(event => ({ state_key: '', room_id: id, sender: alice, ...event }))

    states.set(id, [...state, ...marker])
    const r = room(f.client, id)
    r.currentState.setStateEvents(states.get(id)!.map(event => new MatrixEvent(event)))
  }

  vi.spyOn(f.client.http, 'authedRequest').mockImplementation(async (_method, path) => {
    if (path === '/joined_rooms') { return { joined_rooms: ids } }
    const id = decodeURIComponent(path.split('/')[2]!)

    if (states.has(id) && path.endsWith('/state')) { return states.get(id) }
    throw new Error('unexpected conversation proof HTTP route')
  })

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)

  const connected = connectMatrixSdk({
    configuration: async () => ({ baseUrl: 'https://matrix.test', userId: alice, deviceId: 'DEVICE', accessToken: 'fixture', storageKey: btoa('0'.repeat(32)) }),
    refresh: async () => ({ ok: false, reauthenticate: false }),
    snapshot: () => {}
  })

  await serveMatrixSdk(connected.port, async () => f.sdk).started
  stops.push(async () => connected.queue.close())

  return { ...f, ...connected, states, ids }
}

it('preserves actual Earlier and stray refusals through the SDK command, serve, clone and queue', async () => {
  const f = await conversationSdkFixture()
  const send = vi.spyOn(f.client, 'sendEvent')

  for (const roomId of [f.ids[0], f.ids[2]]) {
    const command = { kind: 'readAssistantRoom', roomId, ownerId: alice, agentId: bob, forTurn: true }
    const error = await f.queue.command(command).catch(error => error)
    expect(error).toBeInstanceOf(EarlierConversationError)
    expect(error).toMatchObject({ code: 'matrix_earlier_conversation', roomId, main: f.ids[1] })
    await expect(f.queue.command({ ...command, forTurn: false })).resolves.toBeUndefined()
  }

  await expect(f.queue.command({ kind: 'readAssistantRoom', roomId: f.ids[1], ownerId: alice, agentId: bob, forTurn: true })).resolves.toBeUndefined()
  expect(send).not.toHaveBeenCalled()
})

it('dispatches the actual marker reader and projects owner-checked marker changes', async () => {
  const f = await conversationSdkFixture()
  await expect(f.queue.command({ kind: 'readConversationMarker', roomId: f.ids[0], ownerId: alice, agentId: bob })).resolves.toEqual({ role: 'earlier', main: f.ids[1], at: 1 })
  const r = f.client.getRoom(f.ids[1])!
  const event = r.currentState.getStateEvents(CONVERSATION_STATE_TYPE, '')!
  f.client.emit(RoomStateEvent.Events, event, r.currentState, null)
  await vi.waitFor(() => expect(f.latest().rooms.find(room => room.id === f.ids[1])).toMatchObject({ conversation: { role: 'main', main: f.ids[1], at: 1 }, conversationOwnerId: alice }))
  const forged = new MatrixEvent({ ...event.event, sender: bob })
  r.currentState.setStateEvents([forged])
  f.client.emit(RoomStateEvent.Events, forged, r.currentState, event)
  await vi.waitFor(() => expect(f.latest().rooms.find(room => room.id === f.ids[1])?.conversation).toBeNull())
})

it('retains the unavailable closed code on the actual SDK path and sends no task file from Earlier', async () => {
  const f = await conversationSdkFixture()
  const send = vi.spyOn(f.client, 'sendEvent')
  await expect(f.queue.command({ kind: 'sendTaskFiles', roomId: f.ids[0], userId: bob, body: 'Use my notes', taskFiles: { version: 1, requestIds: ['00000000-0000-4000-8000-11e594f48195'] } })).rejects.toMatchObject({ code: 'matrix_earlier_conversation', main: f.ids[1] })
  expect(send).not.toHaveBeenCalled()
  vi.spyOn(f.client, 'getJoinedRooms').mockRejectedValue(new Error('private network response'))
  // Previous complete election is retained; a fresh SDK client has no such election.
  const fresh = await conversationSdkFixture()
  vi.spyOn(fresh.client, 'getJoinedRooms').mockRejectedValue(new Error('private network response'))
  await expect(fresh.queue.command({ kind: 'readAssistantRoom', roomId: fresh.ids[1], ownerId: alice, agentId: bob, forTurn: true })).rejects.toMatchObject({ message: 'matrix_conversation_unavailable' })
})


it('reuses an existing main for repeated assistant first-contact commands without creating another room', async () => {
  const { client, sdk, latest } = await fixture()
  vi.spyOn(client, 'getJoinedRooms').mockResolvedValue({ joined_rooms: ['!first:test'] })
  vi.spyOn(client, 'roomState').mockResolvedValue([
    { type: EventType.RoomCreate, state_key: '', content: { type: MATRIX_ASSISTANT_ROOM_TYPE } },
    { type: EventType.RoomEncryption, state_key: '', content: { algorithm: 'm.megolm.v1.aes-sha2' } },
    { type: EventType.RoomHistoryVisibility, state_key: '', content: { history_visibility: 'joined' } },
    ...[alice, bob].map(state_key => ({ type: EventType.RoomMember, state_key, content: { membership: 'join' } })),
    { type: CONVERSATION_STATE_TYPE, state_key: '', content: { v: 1, role: 'main', main: '!first:test', at: 1 } }
  ].map(event => ({ ...event, sender: alice, room_id: '!first:test', event_id: '$state', origin_server_ts: 1 })) as never)
  const create = vi.spyOn(client, 'createRoom')

  for (let attempt = 0; attempt < 2; attempt++) {
    await expect(sdk.command({ kind: 'createAssistant', name: '', invite: [bob], direct: true })).resolves.toBe('!first:test')
  }

  expect(create).not.toHaveBeenCalled()
  expect(latest().roomId).toBe('!first:test')
})

it("forwards main's quiet agent verification through the SDK to the native security domain", async () => {
  const f = await fixture()
  const request = { pending: false, cancel: vi.fn().mockResolvedValue(undefined) }
  const crypto = f.client.getCrypto() as unknown as { requestDeviceVerification: ReturnType<typeof vi.fn> }
  crypto.requestDeviceVerification = vi.fn().mockResolvedValue(request)

  // Main sends this to the human host during agent trust; an unhandled kind would return
  // undefined and leave the handshake waiting for a request that was never made.
  await expect(
    f.sdk.command({ kind: 'agentVerificationStart', userId: '@agent:test', deviceId: 'AGENT' })
  ).resolves.toBeNull()
  expect(crypto.requestDeviceVerification).toHaveBeenCalledWith('@agent:test', 'AGENT')
})

it.skipIf(!process.env.ATUM_BENCH_ROOM)('benchmarks selected-room projection with real SDK room state', async () => {
  const f = await fixture()
  const room = f.client.getRoom('!first:test')!
  const users = Array.from({ length: 200 }, (_, i) => '@reader' + i + ':test')
  room.currentState.setStateEvents(users.map(user => new MatrixEvent({
    type: EventType.RoomMember, room_id: room.roomId, state_key: user, sender: user, content: { membership: 'join' }
  })))
  const events = Array.from({ length: 200 }, (_, i) => new MatrixEvent({
    type: EventType.RoomMessage, room_id: room.roomId, event_id: '$bench' + i,
    sender: i % 2 ? alice : bob, origin_server_ts: 1000 + i, content: { msgtype: 'm.text', body: String(i) }
  }))
  await room.addLiveEvents(events, { addToState: true })
  for (const [i, user] of users.entries()) {
    room.addReceipt(new MatrixEvent({ type: EventType.Receipt, content: {
      '$bench199': { 'm.read': { [user]: { ts: i + 1 } } }
    } }))
  }
  const samples: number[] = []
  for (let i = 0; i < 35; i++) {
    const before = performance.now()
    await f.sdk.command({ kind: 'select', roomId: room.roomId })
    samples.push(performance.now() - before)
    expect(f.latest().messages.at(-1)?.readBy).toEqual(users)
  }
  process.stdout.write(`Room selection median ms ${samples.slice(5).sort((a, b) => a - b)[15]}\n`)
})

it('refreshes the roster and thread preview when the account adds or clears a direct chat', async () => {
  const f = await fixture()
  const target = f.client.getRoom('!first:test')!
  target.currentState.setStateEvents([new MatrixEvent({
    type: EventType.RoomCreate, room_id: target.roomId, state_key: '', sender: alice, content: { creator: alice }
  })])
  await target.addLiveEvents([new MatrixEvent({
    type: EventType.RoomMessage, event_id: '$root', room_id: target.roomId, sender: alice,
    origin_server_ts: 1000, content: { msgtype: 'm.text', body: 'Root' }
  })], { addToState: true })
  const reply = new MatrixEvent({
    type: EventType.RoomMessage, event_id: '$reply', room_id: target.roomId, sender: bob,
    origin_server_ts: 2000, content: { msgtype: 'm.text', body: 'Reply',
      'm.relates_to': { rel_type: 'm.thread', event_id: '$root' } }
  })
  vi.spyOn(f.client, 'supportsThreads').mockReturnValue(true)
  target.createThread('$root', target.findEventById('$root'), [reply], false)

  for (const listed of [false, true, false]) {
    f.client.store.storeAccountDataEvents([new MatrixEvent({
      type: EventType.Direct, content: { [bob]: listed ? [target.roomId, target.roomId, null] : [], malformed: target.roomId }
    })])
    await f.sdk.command({ kind: 'select', roomId: '!other:test' })
    expect(f.latest().rooms.find(item => item.id === target.roomId)).toMatchObject({
      direct: listed, preview: { text: listed ? 'Reply' : 'Root' }
    })
  }
})

it.skipIf(!process.env.ATUM_BENCH_ROSTER)('measures roster snapshot publication across account sizes', async () => {
  const f = await fixture()
  const direct: Record<string, string[]> = {}
  let count = 0
  for (const size of [10, 100, 500, 1000]) {
    while (count < size) {
      const id = '!roster' + count + ':test'
      const selected = room(f.client, id)
      selected.currentState.setStateEvents([new MatrixEvent({
        type: EventType.RoomCreate, room_id: id, state_key: '', sender: alice, content: { creator: alice }
      })])
      await selected.addLiveEvents([new MatrixEvent({
        type: EventType.RoomMessage, room_id: id, event_id: '$latest' + count, sender: alice,
        origin_server_ts: 1000 + count, content: { msgtype: 'm.text', body: 'Fixture' }
      })], { addToState: true })
      direct['@peer' + count + ':test'] = [id]
      count++
    }
    f.client.store.storeAccountDataEvents([new MatrixEvent({ type: EventType.Direct, content: { ...direct } })])
    const samples: number[] = []
    for (let iteration = 0; iteration < 12; iteration++) {
      f.snapshots.length = 0
      const start = performance.now()
      await f.sdk.command({ kind: 'select', roomId: '!first:test' })
      samples.push(performance.now() - start)
      expect(f.latest().rooms.filter(item => item.direct)).toHaveLength(size)
    }
    process.stdout.write(`Direct rooms ${size}, median ms ${samples.slice(3).toSorted((a, b) => a - b)[4]}\n`)
  }
}, 60_000)

const previewAssistant = (client: MatrixClient, id: string) => holdAssistantRoom(client, id, {
  creator: client.getSafeUserId(), ownerId: client.getSafeUserId(), agentId: bob,
  ownerMembership: 'join', agentMembership: 'join'
})

function previewEvent(roomId: string, id: string, time: number, body: string, sender = bob) {
  return {
    room_id: roomId, event_id: id, sender, origin_server_ts: time,
    type: EventType.RoomMessage, content: { msgtype: 'm.text', body }
  }
}

function incidentNoise(roomId: string) {
  const workingPairs = Array.from({ length: 30 }, (_, i) => {
    const root = previewEvent(roomId, `$working-${i}`, 2000 + i * 2, '')
    const redaction = {
      ...previewEvent(roomId, `$working-clear-${i}`, root.origin_server_ts + 1, ''),
      type: EventType.RoomRedaction, redacts: root.event_id,
      content: { reason: MATRIX_TRANSIENT_REDACTION_REASON }, unsigned: {}
    }
    return [
      { ...root, content: {}, unsigned: { redacted_because: redaction } },
      redaction
    ]
  }).flat()

  const edits = Array.from({ length: 36 }, (_, i) => ({
    ...previewEvent(roomId, `$progress-edit-${i}`, 2100 + i, '* Working'),
    content: {
      msgtype: 'm.notice', body: '* Working', 'm.new_content': { msgtype: 'm.notice', body: 'Working' },
      'm.relates_to': { rel_type: 'm.replace', event_id: `$working-${i % 30}` }
    }
  }))

  return [...workingPairs, ...edits, ...Array.from({ length: 105 }, (_, i) => ({
    ...previewEvent(roomId, `$receipt-noise-${i}`, 2200 + i, ''),
    type: EventType.RoomTopic, state_key: '', content: { topic: 'Fixture' }
  }))]
}

it('resumes beyond three pages of working pairs and progress edits even with a visible selected transcript', async () => {
  const f = await fixture()
  const chat = previewAssistant(f.client, '!preview-deep:test')
  Object.assign(f.client.getCrypto()!, { isEncryptionEnabledInRoom: async () => false })
  await chat.addLiveEvents([new MatrixEvent({
    ...previewEvent(chat.roomId, '$current-progress', 3000, 'Working…'),
    content: {
      msgtype: 'm.notice', body: 'Working…',
      'io.atum.progress': { profile: 'atum.agent-turns/1.3', scope: 'owner_private', phase: 'working', kind: 'interim', revision: 0 }
    }
  })], { addToState: true })
  // The room can show transcript content and still lack a roster candidate.
  const events = [previewEvent(chat.roomId, '$deep-answer', 1234, 'The earlier answer'), ...incidentNoise(chat.roomId)]
  const noise = events.slice(1)
  await chat.addLiveEvents(noise.slice(-50).map(event => new MatrixEvent(event)), { addToState: true })
  chat.getLiveTimeline().setPaginationToken('p0', Direction.Backward)
  const pages = events.slice(0, -50).reverse()

  const requests = vi.spyOn(f.client, 'createMessagesRequest').mockImplementation(async (id, from) => {
    if (id !== chat.roomId) {
      return { start: '', chunk: [] }
    }
    const index = Number(from?.slice(1))
    return { start: from!, end: `p${index + 1}`, chunk: pages.slice(index * 50, (index + 1) * 50) }
  })

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  await f.sdk.command({ kind: 'select', roomId: chat.roomId })
  expect(f.latest().messages.some(message => message.id === '$current-progress')).toBe(true)
  await vi.waitFor(() => expect(f.latest().rooms.find(item => item.id === chat.roomId)?.preview)
    .toMatchObject({ kind: 'text', text: 'The earlier answer', at: 1234 }), { timeout: 5000 })
  expect(requests.mock.calls.filter(([id]) => id === chat.roomId).map(([, from]) => from)).toEqual(['p0', 'p1', 'p2', 'p3'])
  expect(chat.findEventById('$deep-answer')?.getTs()).toBe(1234)
})

it('restores four assistant summaries from IndexedDB before first live sync and keeps the pair across repeated restarts', async () => {
  const storage = new IDBFactory()
  const names = ['Raymond', 'Alfred', 'Axe', 'Wendy']
  const ids = names.map((_, i) => `!assistant-preview-${i}:test`)
  const prepare = (restoring: boolean) => async (client: MatrixClient) => {
    Object.assign(client.getCrypto()!, { isEncryptionEnabledInRoom: async () => false })
    vi.spyOn(client, 'createMessagesRequest').mockResolvedValue({ start: '', chunk: [] })
    for (const [i, id] of ids.entries()) {
      const chat = previewAssistant(client, id)
      const raw = restoring ? incidentNoise(id).slice(-50) : [previewEvent(id, `$answer-${i}`, 1000 + i, `${names[i]} answer`)]
      await chat.addLiveEvents(raw.map(event => new MatrixEvent(event)), { addToState: true })
    }
  }
  const assertPreviews = (snapshot: MatrixSnapshot) => {
    for (const [i, id] of ids.entries()) {
      expect(snapshot.rooms.find(item => item.id === id)?.preview)
        .toMatchObject({ kind: 'text', text: `${names[i]} answer`, at: 1000 + i })
    }
  }

  const original = await fixture(undefined, alice, 'DURABLE', false, undefined, { storage, prepare: prepare(false) })
  original.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  await vi.waitFor(async () => {
    assertPreviews(original.latest())
    const saved = await openPreviewSummaries(storage, { baseUrl: 'https://matrix.test', userId: alice, deviceId: 'DURABLE' })
    try {
      expect(ids.every(id => saved?.records.get(id)?.encrypted === false)).toBe(true)
    } finally {
      await saved?.close()
    }
  })
  await original.sdk.stop()

  for (let restart = 0; restart < 2; restart++) {
    const restored = await fixture(undefined, alice, 'DURABLE', false, undefined, { storage, prepare: prepare(true) })
    assertPreviews(restored.latest())
    restored.client.emit(ClientEvent.Sync, SyncState.Prepared, null, { fromCache: true })
    restored.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Prepared)
    for (const snapshot of restored.snapshots) {
      assertPreviews(snapshot)
    }
    await restored.sdk.stop()
  }

  const disk = await openPreviewSummaries(storage, { baseUrl: 'https://matrix.test', userId: alice, deviceId: 'DURABLE' })
  expect(disk?.records.get(ids[0]!)?.summary).toMatchObject({ rootId: '$answer-0', preview: { at: 1000, text: 'Raymond answer' } })
  await disk?.close()

  for (const [user, device, baseUrl] of [
    ['@carol:test', 'DURABLE', 'https://matrix.test'],
    [alice, 'ANOTHER-DEVICE', 'https://matrix.test'],
    [alice, 'DURABLE', 'https://other-matrix.test']
  ] as const) {
    const other = await fixture(undefined, user, device, false, undefined, { storage, prepare: prepare(true), baseUrl })
    expect(other.latest().rooms.find(item => item.id === ids[0])?.preview).toBeUndefined()
    await other.sdk.stop()
  }
})

it('acquires history without a cursor on an uninitialized joined timeline, and stops at creation', async () => {
  const f = await fixture()
  const waiting = previewAssistant(f.client, '!without-cursor:test')
  const empty = previewAssistant(f.client, '!proven-empty:test')
  Object.assign(f.client.getCrypto()!, { isEncryptionEnabledInRoom: async () => false })
  await empty.addLiveEvents([empty.currentState.getStateEvents(EventType.RoomCreate, '')!], { addToState: false })
  const messages = vi.spyOn(f.client, 'createMessagesRequest').mockImplementation(async (id, from) => ({
    start: from ?? 'head',
    chunk: id === waiting.roomId ? [previewEvent(id, '$from-head', 500, 'From the head')] : []
  }))
  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)

  await vi.waitFor(() => expect(f.latest().rooms.find(item => item.id === waiting.roomId)?.preview)
    .toMatchObject({ text: 'From the head', at: 500 }))
  expect(messages.mock.calls.map(([id, from]) => [id, from])).toEqual([[waiting.roomId, null]])
})

it.each(['selected', 'unselected'])('pauses preview recovery behind an unreadable newest event in a %s room', async mode => {
  vi.useFakeTimers()
  try {
    const f = await fixture()
    const id = mode === 'selected' ? '!first:test' : '!other:test'
    const chat = f.client.getRoom(id)!
    const event = new MatrixEvent({
      ...previewEvent(id, '$without-key', 2000, ''),
      type: EventType.RoomMessageEncrypted,
      content: { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'fixture' }
    })
    vi.spyOn(event, 'isDecryptionFailure').mockReturnValue(true)
    await chat.addLiveEvents([event], { addToState: true })
    chat.getLiveTimeline().setPaginationToken('older', Direction.Backward)
    const page = vi.spyOn(f.client, 'createMessagesRequest')
      .mockImplementation(async (_id, from) => ({ start: from!, end: `${from}-next`, chunk: [] }))

    f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
    await vi.advanceTimersByTimeAsync(60_000)

    expect(f.latest().rooms.find(room => room.id === id)?.preview).toMatchObject({ kind: 'unreadable', at: 2000 })
    expect(page).not.toHaveBeenCalled()
  } finally {
    vi.useRealTimers()
  }
})

it('treats a repeated server history token as exhausted', async () => {
  vi.useFakeTimers()
  try {
    const f = await fixture()
    const chat = f.client.getRoom('!other:test')!
    chat.getLiveTimeline().setPaginationToken('stationary', Direction.Backward)
    const page = vi.spyOn(f.client, 'createMessagesRequest')
      .mockResolvedValue({ start: 'stationary', end: 'stationary', chunk: [] })

    f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
    await vi.advanceTimersByTimeAsync(60_000)

    expect(page).toHaveBeenCalledExactlyOnceWith(chat.roomId, 'stationary', expect.any(Number), Direction.Backward, undefined)
    expect(chat.getLiveTimeline().getPaginationToken(Direction.Backward)).toBeNull()
  } finally {
    vi.useRealTimers()
  }
})

it('keeps encrypted preview words out of IndexedDB and re-arms after ciphertext decrypts to an edit', async () => {
  const storage = new IDBFactory()
  const id = '!other:test'
  const cipher = (eventId: string, at: number) => ({
    ...previewEvent(id, eventId, at, ''),
    type: EventType.RoomMessageEncrypted, content: { algorithm: 'm.megolm.v1.aes-sha2', ciphertext: 'fixture' }
  })
  const prepare = (restoring: boolean) => async (client: MatrixClient) => {
    const room = client.getRoom(id)!
    const event = new MatrixEvent(restoring ? cipher('$pending-edit', 2200) : cipher('$private-root', 1000))
    if (!restoring) {
      await decryptReportFixture(event, EventType.RoomMessage, 'Decrypted preview body')
    }
    await room.addLiveEvents([event], { addToState: true })
  }
  const original = await fixture(undefined, alice, 'PRIVATE', false, undefined, { storage, prepare: prepare(false) })
  expect(original.latest().rooms.find(room => room.id === id)?.preview)
    .toMatchObject({ text: 'Decrypted preview body', at: 1000 })
  await original.sdk.stop()

  const disk = await openPreviewSummaries(storage, { baseUrl: 'https://matrix.test', userId: alice, deviceId: 'PRIVATE' })
  expect(disk?.records.get(id)).toMatchObject({
    encrypted: true, summary: { rootId: '$private-root', preview: { kind: 'text', own: false, at: 1000 } }
  })
  expect(JSON.stringify(disk?.records.get(id))).not.toContain('Decrypted preview body')
  expect(disk?.records.get(id)?.summary?.preview.sender).toBeUndefined()
  await disk?.close()

  const restored = await fixture(undefined, alice, 'PRIVATE', false, undefined, { storage, prepare: prepare(true) })
  const chat = restored.client.getRoom(id)!
  const edit = chat.findEventById('$pending-edit')!
  const decode = deferred<void>()
  vi.spyOn(restored.client, 'decryptEventIfNeeded').mockImplementation(async event => {
    if (event === edit) {
      await decode.promise
      await decryptReportFixture(event, EventType.RoomMessage, '* Working', {
        'm.relates_to': { rel_type: 'm.replace', event_id: '$unrelated-progress' },
        'm.new_content': { msgtype: 'm.notice', body: 'Working' }
      })
      restored.client.emit(MatrixEventEvent.Decrypted, edit)
    } else {
      await decryptReportFixture(event, EventType.RoomMessage, 'Decrypted preview body')
    }
  })
  const requests = vi.spyOn(restored.client, 'createMessagesRequest').mockImplementation(async (roomId, from) => ({
    start: from ?? 'head',
    ...(from === null ? { end: 'older' } : {}),
    chunk: from === 'older' && roomId === id ? [cipher('$private-root', 1000)] : []
  }))

  restored.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  expect(restored.latest().rooms.find(room => room.id === id)?.preview)
    .toEqual({ kind: 'unreadable', own: false, at: 1000 })
  decode.resolve()
  await vi.waitFor(() => expect(restored.latest().rooms.find(room => room.id === id)?.preview)
    .toMatchObject({ text: 'Decrypted preview body', at: 1000 }))
  expect(requests.mock.calls.map(([, from]) => from)).toEqual([null, 'older'])
  expect(restored.snapshots.every(snapshot => snapshot.rooms.find(room => room.id === id)?.preview?.at === 1000)).toBe(true)
})

it('honors rate limiting and retries offline history without publishing an older fallback over a known preview', async () => {
  // Measure scheduled delays without rounding the host clock at timer boundaries.
  vi.useFakeTimers()

  try {
    const f = await fixture()
    const chat = f.client.getRoom('!other:test')!
    await chat.addLiveEvents([new MatrixEvent(previewEvent(chat.roomId, '$newest', 1500, 'Current preview'))], { addToState: true })
    f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
    chat.resetLiveTimeline('limited', null)
    // No usable newer reply until after a 429, a transport failure, and an older page.
    const times: number[] = []
    const page = vi.spyOn(f.client, 'createMessagesRequest').mockImplementation(async (_id, from) => {
      times.push(Date.now())
      if (times.length === 1) {
        throw new MatrixError({ errcode: 'M_LIMIT_EXCEEDED', retry_after_ms: 800 }, 429)
      }
      if (times.length === 2) {
        throw new Error('offline')
      }
      if (from === 'limited') {
        return { start: 'limited', end: 'older', chunk: [previewEvent(chat.roomId, '$stale', 1000, 'Older page')] }
      }
      return { start: 'older', chunk: [] }
    })
    f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Prepared)
    await vi.advanceTimersByTimeAsync(5000)
    expect(page).toHaveBeenCalledTimes(4)
    expect(times[1]! - times[0]!).toBeGreaterThanOrEqual(800)
    expect(times[2]! - times[1]!).toBeGreaterThanOrEqual(1000)
    expect(f.snapshots.filter(snapshot => snapshot.state === 'ready').every(snapshot => {
      const preview = snapshot.rooms.find(room => room.id === chat.roomId)?.preview
      return preview?.text === 'Current preview' && preview.at === 1500
    })).toBe(true)
  } finally {
    vi.useRealTimers()
  }
})

it('fences old pagination at ignore and membership loss, then reacquires after unignore and rejoin', async () => {
  const storage = new IDBFactory()
  const f = await fixture(undefined, alice, 'FENCED', false, undefined, { storage })
  const chat = f.client.getRoom('!other:test')!
  const getPreview = () => f.latest().rooms.find(room => room.id === chat.roomId)?.preview
  await chat.addLiveEvents([new MatrixEvent(previewEvent(chat.roomId, '$before-ignore', 100, 'Before ignore'))], { addToState: true })
  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  expect(getPreview()?.text).toBe('Before ignore')

  const ignoredPage = deferred<Awaited<ReturnType<MatrixClient['createMessagesRequest']>>>()
  const leftPage = deferred<Awaited<ReturnType<MatrixClient['createMessagesRequest']>>>()
  const requests = vi.spyOn(f.client, 'createMessagesRequest').mockReturnValueOnce(ignoredPage.promise)
    .mockResolvedValueOnce({ start: 'before-ignore', chunk: [previewEvent(chat.roomId, '$new-authoritative', 300, 'Recovered after unignore')] })
    .mockReturnValueOnce(leftPage.promise)
    .mockResolvedValue({ start: 'rejoined', chunk: [] })

  chat.resetLiveTimeline('before-ignore', null)
  f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Prepared)
  await vi.waitFor(() => expect(requests).toHaveBeenCalledTimes(1))

  ignoreEcho(f.client, [bob])
  await vi.waitFor(() => expect(getPreview()).toBeUndefined())
  ignoreEcho(f.client, [])
  ignoredPage.resolve({ start: 'before-ignore', chunk: [previewEvent(chat.roomId, '$stale-ignored', 200, 'Stale ignored page')] })
  await vi.waitFor(() => expect(getPreview()).toMatchObject({ text: 'Recovered after unignore', at: 300 }))
  expect(chat.findEventById('$stale-ignored')).toBeUndefined()

  chat.resetLiveTimeline('before-leave', null)
  f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Prepared)
  await vi.waitFor(() => expect(requests).toHaveBeenCalledTimes(3))
  f.client.reEmitter.reEmit(chat, [RoomEvent.MyMembership])
  chat.updateMyMembership('leave')
  chat.resetLiveTimeline('rejoined', null)
  chat.updateMyMembership('join')
  leftPage.resolve({ start: 'before-leave', chunk: [previewEvent(chat.roomId, '$stale-left', 400, 'Stale before rejoin')] })
  await vi.waitFor(() => {
    expect(requests).toHaveBeenCalledTimes(4)
    expect(getPreview()).toBeUndefined()
  })
  expect(chat.findEventById('$stale-left')).toBeUndefined()
  await f.sdk.stop()

  const disk = await openPreviewSummaries(storage, { baseUrl: 'https://matrix.test', userId: alice, deviceId: 'FENCED' })
  expect(disk?.records.has(chat.roomId)).toBe(false)
  await disk?.close()
})

it('runs two preview workers and starts the selected and visible rooms before more recent offscreen rooms', async () => {
  const f = await fixture()
  const selected = f.client.getRoom('!first:test')!
  const visible = f.client.getRoom('!other:test')!
  const unshown = room(f.client, '!offscreen:test')
  for (const [index, target] of [selected, visible, unshown].entries()) {
    await target.addLiveEvents([new MatrixEvent({
      ...previewEvent(target.roomId, `$topic-${index}`, index + 10, ''),
      type: EventType.RoomTopic, state_key: '', content: { topic: 'Fixture' }
    })], { addToState: true })
    target.getLiveTimeline().setPaginationToken('gap', Direction.Backward)
  }
  const pending = deferred<Awaited<ReturnType<MatrixClient['createMessagesRequest']>>>()
  const requests = vi.spyOn(f.client, 'createMessagesRequest').mockReturnValue(pending.promise)
  await f.sdk.command({ kind: 'rosterPreviewViewport', roomIds: [visible.roomId] })
  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  await vi.waitFor(() => expect(requests).toHaveBeenCalledTimes(2))
  expect(requests.mock.calls.map(([id]) => id)).toEqual([selected.roomId, visible.roomId])
  pending.resolve({ start: 'gap', chunk: [] })
  await vi.waitFor(() => expect(requests.mock.calls.map(([id]) => id)).toEqual([selected.roomId, visible.roomId, unshown.roomId]))
})

it('preserves selected room messages across a limited sync TimelineReset until backfill resolves or proves history start', async () => {
  const f = await fixture()
  Object.assign(f.client.getCrypto()!, { isEncryptionEnabledInRoom: async () => false })
  const chat = previewAssistant(f.client, '!open-limited:test')
  await chat.addLiveEvents([new MatrixEvent(previewEvent(chat.roomId, '$m1', 1000, 'Before gap'))], { addToState: true })
  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  await f.sdk.command({ kind: 'select', roomId: chat.roomId })
  await vi.waitFor(() => expect(f.latest().messages.map(m => m.id)).toEqual(['$m1']))

  const pending = deferred<Awaited<ReturnType<MatrixClient['createMessagesRequest']>>>()
  const requests = vi.spyOn(f.client, 'createMessagesRequest').mockReturnValueOnce(pending.promise)

  // Limited sync replaces the live timeline leaving only a non-transcript topic event.
  chat.resetLiveTimeline('gap-token', null)
  await chat.addLiveEvents([new MatrixEvent({
    ...previewEvent(chat.roomId, '$topic-after-gap', 2000, ''),
    type: EventType.RoomTopic, state_key: '', content: { topic: 'Gap topic' }
  })], { addToState: true })
  f.client.emit(RoomEvent.TimelineReset, chat, chat.getUnfilteredTimelineSet(), true)
  f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Prepared)

  // Transcript must NOT flash empty while backfill is in flight.
  expect(f.latest().messages).toContainEqual(expect.objectContaining({ id: '$m1', body: 'Before gap' }))
  await vi.waitFor(() => expect(requests).toHaveBeenCalledWith(chat.roomId, 'gap-token', expect.any(Number), Direction.Backward, undefined))

  pending.resolve({
    start: 'gap-token',
    end: 'older',
    chunk: [previewEvent(chat.roomId, '$m2', 1900, 'Recovered after gap')]
  })
  await vi.waitFor(() => expect(f.latest().messages).toContainEqual(expect.objectContaining({ id: '$m2', body: 'Recovered after gap' })))

  // A second limited sync whose backfill proves history start is empty releases the retained copy.
  requests.mockResolvedValueOnce({ start: 'gap-2', chunk: [] })
  chat.resetLiveTimeline('gap-2', null)
  f.client.emit(RoomEvent.TimelineReset, chat, chat.getUnfilteredTimelineSet(), true)
  f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Prepared)
  await vi.waitFor(() => expect(f.latest().messages).toEqual([]))
})

it('treats progress lines and subscriptionFallback notices as non-visible so empty timeline recovery still runs', async () => {
  const f = await fixture()
  Object.assign(f.client.getCrypto()!, { isEncryptionEnabledInRoom: async () => false })
  const chat = previewAssistant(f.client, '!hidden-lines:test')
  await chat.addLiveEvents([
    new MatrixEvent({
      ...previewEvent(chat.roomId, '$progress-only', 3000, 'Working…'),
      content: {
        msgtype: 'm.notice',
        body: 'Working…',
        'io.atum.progress': { profile: 'atum.agent-turns/1.3', scope: 'owner_private', phase: 'working', kind: 'interim', revision: 0 }
      }
    }),
    new MatrixEvent({
      ...previewEvent(chat.roomId, '$fallback-only', 3001, ''),
      content: {
        msgtype: 'm.notice',
        body: '',
        'm.relates_to': { 'm.in_reply_to': { event_id: '$real-answer' } },
        'io.atum.presentation': { version: 1, code: 'subscription_fallback', args: { plan: 'chatgpt', reason: 'offline', servedBy: 'nguyet-thuc' } }
      }
    })
  ], { addToState: true })
  chat.getLiveTimeline().setPaginationToken('before-hidden', Direction.Backward)

  const requests = vi.spyOn(f.client, 'createMessagesRequest').mockResolvedValueOnce({
    start: 'before-hidden',
    end: 'older',
    chunk: [previewEvent(chat.roomId, '$real-answer', 2500, 'Actual transcript answer')]
  })

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  await f.sdk.command({ kind: 'select', roomId: chat.roomId })

  await vi.waitFor(() =>
    expect(f.latest().messages).toContainEqual(expect.objectContaining({ id: '$real-answer', body: 'Actual transcript answer' }))
  )
  expect(requests).toHaveBeenCalledWith(chat.roomId, 'before-hidden', expect.any(Number), Direction.Backward, undefined)
})

it('reaches the first message beyond sparse pages and stops at that message', async () => {
  const f = await fixture()
  Object.assign(f.client.getCrypto()!, { isEncryptionEnabledInRoom: async () => false })
  const chat = previewAssistant(f.client, '!sparse-tail:test')
  chat.getLiveTimeline().setPaginationToken('1', Direction.Backward)
  const cursors: string[] = []
  vi.spyOn(f.client, 'createMessagesRequest').mockImplementation(async (id, from) => {
    if (id !== chat.roomId || !from) { return { start: '', chunk: [] } }
    cursors.push(from)
    return {
      start: from, end: String(Number(from) + 1),
      chunk: from === '7' ? [previewEvent(id, '$answer', 900, 'Recovered history')] : []
    }
  })
  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  await f.sdk.command({ kind: 'select', roomId: chat.roomId })
  await vi.waitFor(() => expect(f.latest().messages.map(m => m.id)).toContain('$answer'))
  expect(cursors).toEqual(['1', '2', '3', '4', '5', '6', '7'])
})

it('retries recoverEmptyTimeline after transient errors with bounded backoff, handles null pre-init cursors, and does not skip behind preview backfill', async () => {
  const f = await fixture()
  Object.assign(f.client.getCrypto()!, { isEncryptionEnabledInRoom: async () => false })
  const chat = previewAssistant(f.client, '!retry-null-cursor:test')
  // No backward pagination token yet (null pre-init), and room is also a preview backfill candidate.
  await chat.addLiveEvents([new MatrixEvent({
    ...previewEvent(chat.roomId, '$topic', 1000, ''),
    type: EventType.RoomTopic, state_key: '', content: { topic: 'Empty tail' }
  })], { addToState: true })

  let calls = 0
  const requests = vi.spyOn(f.client, 'createMessagesRequest').mockImplementation(async (id, from) => {
    if (id !== chat.roomId) {
      return { start: from ?? '', chunk: [] }
    }
    calls++
    if (calls === 1) {
      throw new Error('transient_network_failure')
    }
    return {
      start: from ?? 'head',
      end: 'older',
      chunk: [previewEvent(chat.roomId, '$recovered-after-retry', 900, 'Recovered after transient failure')]
    }
  })

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  await f.sdk.command({ kind: 'select', roomId: chat.roomId })

  await vi.waitFor(
    () =>
      expect(f.latest().messages).toContainEqual(
        expect.objectContaining({ id: '$recovered-after-retry', body: 'Recovered after transient failure' })
      ),
    { timeout: 5000 }
  )
  expect(requests.mock.calls.filter(([id]) => id === chat.roomId).length).toBeGreaterThanOrEqual(2)
  expect(requests).toHaveBeenCalledWith(chat.roomId, null, expect.any(Number), Direction.Backward, undefined)
})

it('does not wipe saved selection on a pre-PREPARED SYNCING transition or cached PREPARED before rooms arrive', async () => {
  const selection = roomSelection(localStorage, alice, 'DEVICE')
  selection.write('!delayed-agent:test')
  const { client, latest } = await fixture(undefined, alice, 'DEVICE', false)
  // Start with no rooms loaded yet.
  client.store.removeRoom('!first:test')
  client.store.removeRoom('!other:test')

  // Pre-PREPARED SYNCING sees getRoom('!delayed-agent:test') === null -> must NOT wipe selection!
  client.emit(ClientEvent.Sync, SyncState.Syncing, null)
  expect(latest().roomId).toBeNull()
  expect(selection.read()).toBe('!delayed-agent:test')

  // Cached PREPARED missing the room also must NOT wipe selection!
  client.emit(ClientEvent.Sync, SyncState.Prepared, null, { fromCache: true })
  expect(latest().roomId).toBeNull()
  expect(selection.read()).toBe('!delayed-agent:test')

  // Once the room arrives and live sync completes, selection restores cleanly!
  previewAssistant(client, '!delayed-agent:test')
  client.emit(ClientEvent.Sync, SyncState.Prepared, null, { fromCache: false })
  expect(latest().roomId).toBe('!delayed-agent:test')
  expect(selection.read()).toBe('!delayed-agent:test')
})

it('does not scrub plain 0.20 agent room previews to encrypted/unreadable or skip preview backfill while plainVerdicts is asking', async () => {
  const storage = new IDBFactory()
  const roomId = '!plain-asking:test'
  const asking = deferred<boolean>()
  const backfill = deferred<Awaited<ReturnType<MatrixClient['createMessagesRequest']>>>()

  // Seed a durable plain preview in IndexedDB before restart.
  const seed = await openPreviewSummaries(storage, { baseUrl: 'https://matrix.test', userId: alice, deviceId: 'ASKING' })
  await seed?.write(roomId, {
    encrypted: false,
    redactions: [],
    summary: {
      rootId: '$saved-plain',
      senderId: bob,
      preview: { kind: 'text', own: false, text: 'Plain saved preview', sender: 'Bob', at: 1000 }
    }
  })
  await seed?.close()

  const backfillRoomId = '!plain-asking-backfill:test'
  const f = await fixture(undefined, alice, 'ASKING', false, undefined, {
    storage,
    prepare: async client => {
      Object.assign(client.getCrypto()!, { isEncryptionEnabledInRoom: () => asking.promise })
      const savedRoom = previewAssistant(client, roomId)
      await savedRoom.addLiveEvents([new MatrixEvent(previewEvent(roomId, '$saved-plain', 1000, 'Plain saved preview'))], { addToState: true })

      const needBackfill = previewAssistant(client, backfillRoomId)
      await needBackfill.addLiveEvents([new MatrixEvent({
        ...previewEvent(backfillRoomId, '$topic-only', 2000, ''),
        type: EventType.RoomTopic, state_key: '', content: { topic: 'Waiting' }
      })], { addToState: true })
      needBackfill.getLiveTimeline().setPaginationToken('asking-gap', Direction.Backward)
    }
  })
  const requests = vi.spyOn(f.client, 'createMessagesRequest').mockReturnValueOnce(backfill.promise)

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)

  // While plainVerdicts is still 'asking', IndexedDB must NOT be overwritten with encrypted: true!
  const midDisk = await openPreviewSummaries(storage, { baseUrl: 'https://matrix.test', userId: alice, deviceId: 'ASKING' })
  try {
    expect(midDisk?.records.get(roomId)).toMatchObject({
      encrypted: false,
      summary: { rootId: '$saved-plain', preview: { kind: 'text', text: 'Plain saved preview', at: 1000 } }
    })
  } finally {
    await midDisk?.close()
  }

  // Preview backfill must NOT be skipped while plainVerdicts === 'asking'!
  await vi.waitFor(() =>
    expect(requests).toHaveBeenCalledWith(backfillRoomId, 'asking-gap', expect.any(Number), Direction.Backward, undefined)
  )

  backfill.resolve({
    start: 'asking-gap',
    end: 'older',
    chunk: [previewEvent(backfillRoomId, '$backfilled', 1800, 'Recovered while asking')]
  })
  asking.resolve(false)

  await vi.waitFor(() => {
    expect(f.latest().rooms.find(r => r.id === backfillRoomId)?.preview).toMatchObject({
      kind: 'text',
      text: 'Recovered while asking',
      at: 1800
    })
  })
})

it('does not wipe rememberedPreviews when m.direct toggles for an assistant room', async () => {
  const f = await fixture()
  Object.assign(f.client.getCrypto()!, { isEncryptionEnabledInRoom: async () => false })
  const assistant = previewAssistant(f.client, '!assistant-direct:test')
  await assistant.addLiveEvents([new MatrixEvent(previewEvent(assistant.roomId, '$a1', 1000, 'Persistent agent preview'))], { addToState: true })
  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)

  await vi.waitFor(() =>
    expect(f.latest().rooms.find(r => r.id === assistant.roomId)?.preview).toMatchObject({
      kind: 'text',
      text: 'Persistent agent preview',
      at: 1000
    })
  )

  // Reset timeline so only rememberedPreviews can supply the preview, then toggle m.direct on and off!
  vi.spyOn(f.client, 'createMessagesRequest').mockReturnValue(new Promise(() => {}))
  assistant.resetLiveTimeline('limited', null)
  f.client.emit(RoomEvent.TimelineReset, assistant, assistant.getUnfilteredTimelineSet(), true)

  const setDirect = (roomIds: string[]) => {
    const directEvent = new MatrixEvent({ type: EventType.Direct, content: { [bob]: roomIds } })
    f.client.store.storeAccountDataEvents([directEvent])
    f.client.emit(ClientEvent.AccountData, directEvent, undefined)
  }

  setDirect([assistant.roomId])
  f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Prepared)
  expect(f.latest().rooms.find(r => r.id === assistant.roomId)?.preview).toMatchObject({
    kind: 'text',
    text: 'Persistent agent preview',
    at: 1000
  })

  setDirect([])
  f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Prepared)
  expect(f.latest().rooms.find(r => r.id === assistant.roomId)?.preview).toMatchObject({
    kind: 'text',
    text: 'Persistent agent preview',
    at: 1000
  })
})

it('blocks redaction edit-restore from leaking plaintext to IndexedDB while plainVerdicts is asking, scrubs on encrypted verdict, and flushes pending previews on plain verdict even after TimelineReset', async () => {
  const storage = new IDBFactory()
  const encryptedRoomId = '!asking-redact-enc:test'
  const plainResetRoomId = '!asking-reset-plain:test'
  const verdicts = new Map<string, ReturnType<typeof deferred<boolean>>>([
    [encryptedRoomId, deferred<boolean>()],
    [plainResetRoomId, deferred<boolean>()]
  ])

  const f = await fixture(undefined, alice, 'REDACT_GATE', false, undefined, {
    storage,
    prepare: async client => {
      Object.assign(client.getCrypto()!, {
        isEncryptionEnabledInRoom: (id: string) => verdicts.get(id)?.promise ?? Promise.resolve(false)
      })

      const encRoom = previewAssistant(client, encryptedRoomId)
      client.reEmitter.reEmit(encRoom, [RoomEvent.Timeline, RoomEvent.TimelineReset, RoomEvent.Redaction])
      await encRoom.addLiveEvents([
        new MatrixEvent(previewEvent(encryptedRoomId, '$orig-secret', 1000, 'Secret original body')),
        new MatrixEvent({
          ...previewEvent(encryptedRoomId, '$edit-secret', 1050, '* Secret edited body'),
          content: {
            msgtype: 'm.text',
            body: '* Secret edited body',
            'm.new_content': { msgtype: 'm.text', body: 'Secret edited body' },
            'm.relates_to': { rel_type: 'm.replace', event_id: '$orig-secret' }
          }
        })
      ], { addToState: true })

      const plainRoom = previewAssistant(client, plainResetRoomId)
      await plainRoom.addLiveEvents([
        new MatrixEvent(previewEvent(plainResetRoomId, '$plain-before-reset', 2000, 'Plain survives reset before verdict'))
      ], { addToState: true })
    }
  })
  vi.spyOn(f.client, 'createMessagesRequest').mockReturnValue(new Promise(() => {}))

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)

  // Redact the edit in encRoom while plainVerdicts is STILL 'asking' (restores original plaintext in memory).
  const encRoom = f.client.getRoom(encryptedRoomId)!
  encRoom.resetLiveTimeline('enc-gap', null)
  await encRoom.addLiveEvents([
    new MatrixEvent({
      type: EventType.RoomRedaction,
      event_id: '$redact-edit-asking',
      room_id: encryptedRoomId,
      sender: bob,
      origin_server_ts: 1100,
      redacts: '$edit-secret',
      content: {}
    })
  ], { addToState: true })

  // Discard the live timeline of plainResetRoom BEFORE plainVerdicts settles!
  const plainResetRoom = f.client.getRoom(plainResetRoomId)!
  plainResetRoom.resetLiveTimeline('plain-gap', null)
  f.client.emit(RoomEvent.TimelineReset, plainResetRoom, plainResetRoom.getUnfilteredTimelineSet(), true)
  f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Prepared)

  // IndexedDB must NOT contain plaintext for either room while verdicts are still pending!
  const midDisk = await openPreviewSummaries(storage, { baseUrl: 'https://matrix.test', userId: alice, deviceId: 'REDACT_GATE' })
  try {
    expect(midDisk?.records.get(encryptedRoomId)).toBeUndefined()
    expect(midDisk?.records.get(plainResetRoomId)).toBeUndefined()
  } finally {
    await midDisk?.close()
  }

  // Resolve encryptedRoomId as encrypted (true) and plainResetRoomId as plain (false).
  verdicts.get(encryptedRoomId)!.resolve(true)
  verdicts.get(plainResetRoomId)!.resolve(false)

  await vi.waitFor(async () => {
    const afterDisk = await openPreviewSummaries(storage, { baseUrl: 'https://matrix.test', userId: alice, deviceId: 'REDACT_GATE' })
    try {
      // Encrypted room was scrubbed to unreadable metadata only (zero plaintext ever written).
      expect(afterDisk?.records.get(encryptedRoomId)).toMatchObject({
        encrypted: true,
        summary: { rootId: '$orig-secret', preview: { kind: 'unreadable', at: 1000 } }
      })
      expect(afterDisk?.records.get(encryptedRoomId)?.summary?.preview.text).toBeUndefined()
      // Plain room flushed its pending preview to IndexedDB even though TimelineReset removed the live event!
      expect(afterDisk?.records.get(plainResetRoomId)).toMatchObject({
        encrypted: false,
        summary: {
          rootId: '$plain-before-reset',
          preview: { kind: 'text', text: 'Plain survives reset before verdict', at: 2000 }
        }
      })
    } finally {
      await afterDisk?.close()
    }
  })
})

it('keeps state connecting on an empty cache-only PREPARED frame before live sync so cached roster is never wiped', async () => {
  const f = await fixture(undefined, alice, 'EMPTY_CACHE', false)
  f.client.store.removeRoom('!first:test')
  f.client.store.removeRoom('!other:test')

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null, { fromCache: true })
  expect(f.latest().state).toBe('connecting')
  expect(f.latest().rooms).toEqual([])

  previewAssistant(f.client, '!live-room:test')
  f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Prepared, { fromCache: false })
  expect(f.latest().state).toBe('ready')
  expect(f.latest().cacheOnly).toBeUndefined()
  expect(f.latest().rooms.map(r => r.id)).toEqual(['!live-room:test'])
})

it('resets empty-timeline error cap when sync recovers after a temporary outage and drops retained messages whose edit event is redacted during reset', async () => {
  vi.useFakeTimers()
  try {
    const f = await fixture()
    Object.assign(f.client.getCrypto()!, { isEncryptionEnabledInRoom: async () => false })
    const chat = previewAssistant(f.client, '!outage-and-edit-redact:test')
    f.client.reEmitter.reEmit(chat, [RoomEvent.Timeline, RoomEvent.TimelineReset, RoomEvent.Redaction])
    await chat.addLiveEvents([
      new MatrixEvent(previewEvent(chat.roomId, '$root-edited', 1000, 'Original text')),
      new MatrixEvent({
        ...previewEvent(chat.roomId, '$edit-to-redact', 1050, '* Edited secret'),
        content: {
          msgtype: 'm.text',
          body: '* Edited secret',
          'm.new_content': { msgtype: 'm.text', body: 'Edited secret' },
          'm.relates_to': { rel_type: 'm.replace', event_id: '$root-edited' }
        }
      })
    ], { addToState: true })

    f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
    await f.sdk.command({ kind: 'select', roomId: chat.roomId })
    await vi.advanceTimersByTimeAsync(50)
    expect(f.latest().messages).toContainEqual(expect.objectContaining({ id: '$root-edited', body: 'Edited secret' }))

    // Simulate a limited sync + 5 consecutive transient outage failures (hitting EMPTY_TIMELINE_MAX_RETRIES).
    let calls = 0
    let failRequests = true
    vi.spyOn(f.client, 'createMessagesRequest').mockImplementation(async (id, from) => {
      if (id !== chat.roomId) {
        return { start: from ?? '', chunk: [] }
      }
      calls++
      if (failRequests) {
        throw new Error('temporary_outage')
      }
      return {
        start: from ?? 'gap',
        end: 'older',
        chunk: [previewEvent(chat.roomId, '$after-outage', 1000, 'Recovered after outage')]
      }
    })

    chat.resetLiveTimeline('outage-gap', null)
    f.client.emit(RoomEvent.TimelineReset, chat, chat.getUnfilteredTimelineSet(), true)
    f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Prepared)

    // Retained message is visible during reset, then a redaction of its EDIT event arrives -> MUST drop redacted edit!
    expect(f.latest().messages).toContainEqual(expect.objectContaining({ id: '$root-edited', body: 'Edited secret' }))
    f.client.emit(
      ClientEvent.Event,
      new MatrixEvent({
        type: EventType.RoomRedaction,
        event_id: '$redact-the-edit',
        room_id: chat.roomId,
        sender: bob,
        origin_server_ts: 1200,
        redacts: '$edit-to-redact',
        content: {}
      })
    )
    await vi.advanceTimersByTimeAsync(50)
    expect(f.latest().messages.some(m => m.body === 'Edited secret')).toBe(false)

    await vi.advanceTimersByTimeAsync(20_000)
    expect(calls).toBeGreaterThanOrEqual(5)

    // While still latched in the cooldown window, a plain non-recovery tick does not spin immediately.
    failRequests = false
    const callsBeforeReconnect = calls
    await vi.advanceTimersByTimeAsync(50)
    expect(calls).toBe(callsBeforeReconnect)
    expect(f.latest().messages.some(m => m.id === '$after-outage')).toBe(false)

    // Outage ends: sync transitions through Reconnecting -> healthy Syncing -> error cap resets
    // immediately (well before cooldown) and recovers the transcript!
    f.client.emit(ClientEvent.Sync, SyncState.Reconnecting, SyncState.Syncing, { error: new Error('net') })
    f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Reconnecting)
    await vi.advanceTimersByTimeAsync(50)
    expect(f.latest().messages).toContainEqual(expect.objectContaining({ id: '$after-outage', body: 'Recovered after outage' }))
  } finally {
    vi.useRealTimers()
  }
})

it('clears selected room, retained messages, and saved selection on remote kick or ban', async () => {
  const selection = roomSelection(localStorage, alice, 'KICK_TEST')
  const f = await fixture(undefined, alice, 'KICK_TEST', false)
  Object.assign(f.client.getCrypto()!, { isEncryptionEnabledInRoom: async () => false })
  const chat = previewAssistant(f.client, '!kicked-room:test')
  await chat.addLiveEvents([new MatrixEvent(previewEvent(chat.roomId, '$m1', 1000, 'Before kick'))], { addToState: true })
  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  await f.sdk.command({ kind: 'select', roomId: chat.roomId })
  expect(selection.read()).toBe(chat.roomId)

  // Remote kick/ban arrives via MyMembership.
  chat.updateMyMembership('ban')
  f.client.emit(RoomEvent.MyMembership, chat, 'ban', 'join')
  await vi.waitFor(() => {
    expect(f.latest().roomId).toBeNull()
    expect(f.latest().messages).toEqual([])
    expect(f.latest().rooms.find(r => r.id === chat.roomId)).toBeUndefined()
    expect(selection.read()).toBeNull()
  })
})

it('prevents preview backfill from overlapping an in-flight recoverEmptyTimeline on the selected room', async () => {
  vi.useFakeTimers()
  try {
    const f = await fixture()
    Object.assign(f.client.getCrypto()!, { isEncryptionEnabledInRoom: async () => false })
    const selected = previewAssistant(f.client, '!selected-no-overlap:test')
    await selected.addLiveEvents([new MatrixEvent({
      ...previewEvent(selected.roomId, '$topic', 1000, ''),
      type: EventType.RoomTopic, state_key: '', content: { topic: 'Empty tail' }
    })], { addToState: true })
    selected.getLiveTimeline().setPaginationToken('sel-gap', Direction.Backward)

    const page1 = deferred<Awaited<ReturnType<MatrixClient['createMessagesRequest']>>>()
    let selectedCalls = 0
    vi.spyOn(f.client, 'createMessagesRequest').mockImplementation(async (id, from) => {
      if (id === selected.roomId) {
        selectedCalls++
        if (selectedCalls === 1) {
          return page1.promise
        }
        return {
          start: from ?? 'next',
          chunk: [previewEvent(selected.roomId, '$found', 900, 'Recovered once')]
        }
      }
      return { start: from ?? '', chunk: [] }
    })

    f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
    await f.sdk.command({ kind: 'select', roomId: selected.roomId })
    await vi.advanceTimersByTimeAsync(50)
    expect(selectedCalls).toBe(1)

    // Advance past PREVIEW_BACKFILL_DELAY_MS while recoverEmptyTimeline is still in flight:
    // preview backfill must skip the selected room instead of starting a duplicate worker.
    await vi.advanceTimersByTimeAsync(500)
    expect(selectedCalls).toBe(1)

    // Resolve first page with no messages and a second token -> recoverEmptyTimeline fetches page 2 cleanly once.
    page1.resolve({ start: 'sel-gap', end: 'sel-page-2', chunk: [] })
    await vi.advanceTimersByTimeAsync(50)
    expect(selectedCalls).toBe(2)
    expect(f.latest().messages).toContainEqual(expect.objectContaining({ id: '$found', body: 'Recovered once' }))
  } finally {
    vi.useRealTimers()
  }
})

it('never writes plaintext to IndexedDB on edit redaction when m.room.encryption arrives before pending crypto verdict completes (R2 P1-2)', async () => {
  const storage = new IDBFactory()
  const roomId = '!enc-arrives-before-verdict:test'
  const verdict = deferred<boolean>()

  const f = await fixture(undefined, alice, 'R2_P1_2', false, undefined, {
    storage,
    prepare: async client => {
      Object.assign(client.getCrypto()!, {
        isEncryptionEnabledInRoom: (id: string) => (id === roomId ? verdict.promise : Promise.resolve(false))
      })

      const target = previewAssistant(client, roomId)
      client.reEmitter.reEmit(target, [RoomEvent.Timeline, RoomEvent.TimelineReset, RoomEvent.Redaction])
      await target.addLiveEvents([
        new MatrixEvent(previewEvent(roomId, '$orig-r2', 1000, 'Secret original R2')),
        new MatrixEvent({
          ...previewEvent(roomId, '$edit-r2', 1050, '* Secret edited R2'),
          content: {
            msgtype: 'm.text',
            body: '* Secret edited R2',
            'm.new_content': { msgtype: 'm.text', body: 'Secret edited R2' },
            'm.relates_to': { rel_type: 'm.replace', event_id: '$orig-r2' }
          }
        })
      ], { addToState: true })
    }
  })
  vi.spyOn(f.client, 'createMessagesRequest').mockReturnValue(new Promise(() => {}))

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)

  // Confirm preview is in memory only while plainVerdicts is still 'asking' (nothing written to IndexedDB).
  const beforeDisk = await openPreviewSummaries(storage, { baseUrl: 'https://matrix.test', userId: alice, deviceId: 'R2_P1_2' })
  try {
    expect(beforeDisk?.records.get(roomId)).toBeUndefined()
  } finally {
    await beforeDisk?.close()
  }

  // m.room.encryption arrives in room state BEFORE the pending crypto verdict settles!
  const target = f.client.getRoom(roomId)!
  target.currentState.setStateEvents([
    new MatrixEvent({
      type: EventType.RoomEncryption,
      event_id: '$enc-state-arrived',
      room_id: roomId,
      sender: alice,
      state_key: '',
      origin_server_ts: 1080,
      content: { algorithm: 'm.megolm.v1.aes-sha2' }
    })
  ])
  expect(target.hasEncryptionStateEvent()).toBe(true)

  // Reset timeline and redact the edit BEFORE verdict resolves.
  target.resetLiveTimeline('r2-enc-gap', null)
  await target.addLiveEvents([
    new MatrixEvent({
      type: EventType.RoomRedaction,
      event_id: '$redact-edit-r2',
      room_id: roomId,
      sender: bob,
      origin_server_ts: 1100,
      redacts: '$edit-r2',
      content: {}
    })
  ], { addToState: true })

  // IndexedDB must NEVER receive plaintext ('Secret original R2' or 'Secret edited R2')!
  await vi.waitFor(async () => {
    const afterRedactionDisk = await openPreviewSummaries(storage, { baseUrl: 'https://matrix.test', userId: alice, deviceId: 'R2_P1_2' })
    try {
      const record = afterRedactionDisk?.records.get(roomId)
      expect(record).toBeDefined()
      expect(record?.encrypted).toBe(true)
      expect(record?.summary?.preview.kind).toBe('unreadable')
      expect(record?.summary?.preview.text).toBeUndefined()
      expect(record?.summary?.preview.sender).toBeUndefined()
      expect(record?.summary?.original).toBeUndefined()
      expect(JSON.stringify(record)).not.toContain('Secret original R2')
      expect(JSON.stringify(record)).not.toContain('Secret edited R2')
    } finally {
      await afterRedactionDisk?.close()
    }
  })

  // Resolving the delayed crypto verdict afterward keeps IndexedDB cleanly scrubbed.
  verdict.resolve(true)
  await vi.waitFor(async () => {
    const finalDisk = await openPreviewSummaries(storage, { baseUrl: 'https://matrix.test', userId: alice, deviceId: 'R2_P1_2' })
    try {
      const record = finalDisk?.records.get(roomId)
      expect(record?.encrypted).toBe(true)
      expect(record?.summary?.preview.text).toBeUndefined()
      expect(JSON.stringify(record)).not.toContain('Secret original R2')
    } finally {
      await finalDisk?.close()
    }
  })
})

it('keeps state connecting across empty cache-only PREPARED and pre-live-sync RECONNECTING/SYNCING so cold-launch saved roster stays visible (R2 P1-3)', async () => {
  const f = await fixture(undefined, alice, 'R2_P1_3', false)
  f.client.store.removeRoom('!first:test')
  f.client.store.removeRoom('!other:test')

  // Empty cached PREPARED -> stays connecting.
  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null, { fromCache: true })
  expect(f.latest().state).toBe('connecting')
  expect(f.latest().rooms).toEqual([])

  // Subsequent RECONNECTING before first live sync must STILL stay connecting (never ready + cacheOnly).
  f.client.emit(ClientEvent.Sync, SyncState.Reconnecting, SyncState.Prepared, { error: new Error('network blip') })
  expect(f.latest().state).toBe('connecting')
  expect(f.latest().degraded).toBeUndefined()
  expect(f.latest().cacheOnly).toBeUndefined()
  expect(f.latest().rooms).toEqual([])

  // Pre-live-sync empty SYNCING (fromCache) also stays connecting.
  f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Reconnecting, { fromCache: true })
  expect(f.latest().state).toBe('connecting')

  // Once live sync delivers rooms, state becomes ready cleanly.
  previewAssistant(f.client, '!live-after-reconnect:test')
  f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Reconnecting, { fromCache: false })
  expect(f.latest().state).toBe('ready')
  expect(f.latest().cacheOnly).toBeUndefined()
  expect(f.latest().rooms.map(r => r.id)).toEqual(['!live-after-reconnect:test'])
})

it('publishes departedRoomIds when a room is remotely banned/left so main never re-injects it during cacheOnly merges (R2 P1-4)', async () => {
  const f = await fixture(undefined, alice, 'R2_P1_4', false)
  Object.assign(f.client.getCrypto()!, { isEncryptionEnabledInRoom: async () => false })
  const chat = previewAssistant(f.client, '!departed-r2:test')
  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null, { fromCache: true })
  await f.sdk.command({ kind: 'select', roomId: chat.roomId })

  chat.updateMyMembership('ban')
  f.client.emit(RoomEvent.MyMembership, chat, 'ban', 'join')
  await vi.waitFor(() => {
    expect(f.latest().roomId).toBeNull()
    expect(f.latest().departedRoomIds).toContain(chat.roomId)
  })
})

it('uses authoritative Room encryption state and fails closed on client.getRoom() miss during recordRedaction (R3 P1-2)', async () => {
  const storage = new IDBFactory()
  const authEncRoomId = '!r3-auth-room-miss:test'
  const unconfirmedMissRoomId = '!r3-unconfirmed-miss:test'
  const verdicts = new Map<string, ReturnType<typeof deferred<boolean>>>([
    [authEncRoomId, deferred<boolean>()],
    [unconfirmedMissRoomId, deferred<boolean>()]
  ])

  const f = await fixture(undefined, alice, 'R3_P1_2', false, undefined, {
    storage,
    prepare: async client => {
      Object.assign(client.getCrypto()!, {
        isEncryptionEnabledInRoom: (id: string) => verdicts.get(id)?.promise ?? Promise.resolve(false)
      })

      for (const [id, origId, editId, origText, editText] of [
        [authEncRoomId, '$r3-orig-1', '$r3-edit-1', 'Auth secret original', 'Auth secret edited'],
        [unconfirmedMissRoomId, '$r3-orig-2', '$r3-edit-2', 'Miss secret original', 'Miss secret edited']
      ] as const) {
        const target = previewAssistant(client, id)
        client.reEmitter.reEmit(target, [RoomEvent.Timeline, RoomEvent.TimelineReset, RoomEvent.Redaction])
        await target.addLiveEvents([
          new MatrixEvent(previewEvent(id, origId, 1000, origText)),
          new MatrixEvent({
            ...previewEvent(id, editId, 1050, `* ${editText}`),
            content: {
              msgtype: 'm.text',
              body: `* ${editText}`,
              'm.new_content': { msgtype: 'm.text', body: editText },
              'm.relates_to': { rel_type: 'm.replace', event_id: origId }
            }
          })
        ], { addToState: true })
      }
    }
  })
  vi.spyOn(f.client, 'createMessagesRequest').mockReturnValue(new Promise(() => {}))

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)

  const authRoom = f.client.getRoom(authEncRoomId)!
  authRoom.currentState.setStateEvents([
    new MatrixEvent({
      type: EventType.RoomEncryption,
      event_id: '$r3-enc-state',
      room_id: authEncRoomId,
      sender: alice,
      state_key: '',
      origin_server_ts: 1080,
      content: { algorithm: 'm.megolm.v1.aes-sha2' }
    })
  ])

  // Simulate client.getRoom() missing BOTH rooms while recordRedaction runs:
  // 1) authEncRoomId passes its authoritative encrypted Room directly via RoomEvent.Redaction.
  // 2) unconfirmedMissRoomId arrives via ClientEvent.Event with room === undefined.
  const realGetRoom = f.client.getRoom.bind(f.client)
  const getRoomSpy = vi.spyOn(f.client, 'getRoom').mockImplementation(id => {
    if (id === authEncRoomId || id === unconfirmedMissRoomId) {
      return null
    }

    return realGetRoom(id)
  })

  try {
    f.client.emit(
      RoomEvent.Redaction,
      new MatrixEvent({
        type: EventType.RoomRedaction,
        event_id: '$r3-redact-auth',
        room_id: authEncRoomId,
        sender: bob,
        origin_server_ts: 1100,
        redacts: '$r3-edit-1',
        content: {}
      }),
      authRoom
    )

    f.client.emit(
      ClientEvent.Event,
      new MatrixEvent({
        type: EventType.RoomRedaction,
        event_id: '$r3-redact-miss',
        room_id: unconfirmedMissRoomId,
        sender: bob,
        origin_server_ts: 1100,
        redacts: '$r3-edit-2',
        content: {}
      })
    )

    await vi.waitFor(async () => {
      const disk = await openPreviewSummaries(storage, { baseUrl: 'https://matrix.test', userId: alice, deviceId: 'R3_P1_2' })
      try {
        // Authoritative encrypted Room scrubbed and persisted metadata-only (zero plaintext!).
        const authRecord = disk?.records.get(authEncRoomId)
        expect(authRecord).toBeDefined()
        expect(authRecord?.encrypted).toBe(true)
        expect(authRecord?.summary?.preview.kind).toBe('unreadable')
        expect(authRecord?.summary?.preview.text).toBeUndefined()
        expect(authRecord?.summary?.preview.sender).toBeUndefined()
        expect(authRecord?.summary?.original).toBeUndefined()
        expect(JSON.stringify(authRecord)).not.toContain('Auth secret original')
        expect(JSON.stringify(authRecord)).not.toContain('Auth secret edited')

        // Room lookup miss with no confirmed plain verdict failed closed: zero plaintext written to IndexedDB!
        expect(disk?.records.get(unconfirmedMissRoomId)).toBeUndefined()
      } finally {
        await disk?.close()
      }
    })
  } finally {
    getRoomSpy.mockRestore()
  }
})

it('invalidates a previously persisted edit preview in IndexedDB when redaction arrives during a room lookup miss (R4 P1-A)', async () => {
  const storage = new IDBFactory()
  const roomId = '!r4-persisted-edit-miss:test'

  const f = await fixture(undefined, alice, 'R4_P1_A', false, undefined, {
    storage,
    prepare: async client => {
      Object.assign(client.getCrypto()!, {
        isEncryptionEnabledInRoom: async () => false
      })

      const target = previewAssistant(client, roomId)
      client.reEmitter.reEmit(target, [RoomEvent.Timeline, RoomEvent.TimelineReset, RoomEvent.Redaction])
      await target.addLiveEvents([
        new MatrixEvent(previewEvent(roomId, '$r4-orig', 1000, 'Original before edit')),
        new MatrixEvent({
          ...previewEvent(roomId, '$r4-edit', 1050, '* Persisted edited secret'),
          content: {
            msgtype: 'm.text',
            body: '* Persisted edited secret',
            'm.new_content': { msgtype: 'm.text', body: 'Persisted edited secret' },
            'm.relates_to': { rel_type: 'm.replace', event_id: '$r4-orig' }
          }
        })
      ], { addToState: true })
    }
  })
  vi.spyOn(f.client, 'createMessagesRequest').mockReturnValue(new Promise(() => {}))

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)

  // Confirm the plain edit preview was persisted to IndexedDB first.
  await vi.waitFor(async () => {
    const seeded = await openPreviewSummaries(storage, { baseUrl: 'https://matrix.test', userId: alice, deviceId: 'R4_P1_A' })
    try {
      expect(seeded?.records.get(roomId)?.summary?.preview.text).toBe('Persisted edited secret')
    } finally {
      await seeded?.close()
    }
  })

  // Simulate client.getRoom() missing the room while the redaction of $r4-edit arrives.
  const realGetRoom = f.client.getRoom.bind(f.client)
  const getRoomSpy = vi.spyOn(f.client, 'getRoom').mockImplementation(id => (id === roomId ? null : realGetRoom(id)))

  try {
    f.client.emit(
      ClientEvent.Event,
      new MatrixEvent({
        type: EventType.RoomRedaction,
        event_id: '$r4-redact-edit',
        room_id: roomId,
        sender: bob,
        origin_server_ts: 1100,
        redacts: '$r4-edit',
        content: {}
      })
    )
  } finally {
    getRoomSpy.mockRestore()
  }

  // Stop the SDK (simulating restart) and verify IndexedDB no longer contains the redacted edit text.
  await f.sdk.stop()
  const afterRestartDisk = await openPreviewSummaries(storage, { baseUrl: 'https://matrix.test', userId: alice, deviceId: 'R4_P1_A' })
  try {
    const record = afterRestartDisk?.records.get(roomId)
    expect(record?.summary).toBeUndefined()
    expect(record?.redactions).toContain('$r4-edit')
    expect(JSON.stringify(record)).not.toContain('Persisted edited secret')
  } finally {
    await afterRestartDisk?.close()
  }
})

it('keeps a late message out of the preview after the room redaction history fills up', async () => {
  const storage = new IDBFactory()
  const roomId = '!preview-redaction-rollover:test'
  const deviceId = 'ROLLOVER'
  const f = await fixture(undefined, alice, deviceId, false, undefined, {
    storage,
    prepare: async client => {
      Object.assign(client.getCrypto()!, { isEncryptionEnabledInRoom: async () => false })
      const room = previewAssistant(client, roomId)
      client.reEmitter.reEmit(room, [RoomEvent.Timeline, RoomEvent.Redaction])
      await room.addLiveEvents([new MatrixEvent(previewEvent(roomId, '$visible', 1000, 'Visible'))], { addToState: true })
    }
  })
  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  const preview = () => f.latest().rooms.find(r => r.id === roomId)?.preview?.text
  await vi.waitFor(() => expect(preview()).toBe('Visible'))

  for (let i = 0; i <= 32; i++) {
    f.client.emit(ClientEvent.Event, new MatrixEvent({
      type: EventType.RoomRedaction, room_id: roomId, sender: bob, event_id: `$remove-${i}`,
      origin_server_ts: 3000 + i, redacts: `$late-${i}`, content: {}
    }))
  }
  await f.client.getRoom(roomId)!.addLiveEvents([
    new MatrixEvent(previewEvent(roomId, '$late-32', 2000, 'Deleted message'))
  ], { addToState: true })
  f.client.emit(ClientEvent.Sync, SyncState.Syncing, SyncState.Prepared)
  expect(preview()).toBe('Visible')
  await f.sdk.stop()
  const disk = await openPreviewSummaries(storage, { baseUrl: 'https://matrix.test', userId: alice, deviceId })
  try {
    const record = disk?.records.get(roomId)
    expect(record?.redactions).toHaveLength(32)
    expect(record?.redactions).toContain('$late-32')
    expect(record?.redactions).not.toContain('$late-0')
    expect(JSON.stringify(record)).not.toContain('Deleted message')
  } finally {
    await disk?.close()
  }
})

it('scrubs an older persisted IndexedDB preview and persists the redaction ID when a newer deferred in-memory preview is pending (R5 P1)', async () => {
  const storage = new IDBFactory()
  const roomId = '!r5-older-durable-redacted:test'
  const verdict = deferred<boolean>()

  // Seed Event A in IndexedDB as a persisted plain preview from a prior session.
  const seed = await openPreviewSummaries(storage, { baseUrl: 'https://matrix.test', userId: alice, deviceId: 'R5_P1' })
  await seed?.write(roomId, {
    encrypted: false,
    redactions: [],
    summary: {
      rootId: '$event-a',
      senderId: bob,
      preview: { kind: 'text', own: false, text: 'Older persisted Event A secret', sender: 'Bob', at: 1000 }
    }
  })
  await seed?.close()

  // Restart SDK with pending encryption verdict so Event B advances in-memory preview ONLY (deferred from disk).
  const f = await fixture(undefined, alice, 'R5_P1', false, undefined, {
    storage,
    prepare: async client => {
      Object.assign(client.getCrypto()!, {
        isEncryptionEnabledInRoom: (id: string) => (id === roomId ? verdict.promise : Promise.resolve(false))
      })

      const target = previewAssistant(client, roomId)
      client.reEmitter.reEmit(target, [RoomEvent.Timeline, RoomEvent.TimelineReset, RoomEvent.Redaction])
      await target.addLiveEvents([
        new MatrixEvent(previewEvent(roomId, '$event-b', 2000, 'Newer deferred Event B'))
      ], { addToState: true })
    }
  })
  vi.spyOn(f.client, 'createMessagesRequest').mockReturnValue(new Promise(() => {}))

  f.client.emit(ClientEvent.Sync, SyncState.Prepared, null)
  expect(f.latest().rooms.find(r => r.id === roomId)?.preview).toMatchObject({
    kind: 'text',
    text: 'Newer deferred Event B',
    at: 2000
  })

  // Confirm IndexedDB STILL holds Event A before the redaction arrives.
  const midDisk = await openPreviewSummaries(storage, { baseUrl: 'https://matrix.test', userId: alice, deviceId: 'R5_P1' })
  try {
    expect(midDisk?.records.get(roomId)?.summary?.preview.text).toBe('Older persisted Event A secret')
  } finally {
    await midDisk?.close()
  }

  // Redact Event A during a client.getRoom() lookup miss while in-memory preview holds Event B!
  const realGetRoom = f.client.getRoom.bind(f.client)
  const getRoomSpy = vi.spyOn(f.client, 'getRoom').mockImplementation(id => (id === roomId ? null : realGetRoom(id)))

  try {
    f.client.emit(
      ClientEvent.Event,
      new MatrixEvent({
        type: EventType.RoomRedaction,
        event_id: '$r5-redact-a',
        room_id: roomId,
        sender: bob,
        origin_server_ts: 2100,
        redacts: '$event-a',
        content: {}
      })
    )
  } finally {
    getRoomSpy.mockRestore()
  }

  // Stop the SDK (restart) and verify Event A text is completely gone from IndexedDB and $event-a is recorded in redactions!
  await f.sdk.stop()
  const afterRestartDisk = await openPreviewSummaries(storage, { baseUrl: 'https://matrix.test', userId: alice, deviceId: 'R5_P1' })
  try {
    const record = afterRestartDisk?.records.get(roomId)
    expect(record?.summary).toBeUndefined()
    expect(record?.redactions).toContain('$event-a')
    expect(JSON.stringify(record)).not.toContain('Older persisted Event A secret')
  } finally {
    await afterRestartDisk?.close()
  }
})
