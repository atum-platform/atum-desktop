import {
  createClient,
  EventType,
  MatrixEvent,
  MatrixEventEvent,
  NotificationCountType,
  PushRuleActionName,
  Room,
  RoomEvent,
  TweakName
} from 'matrix-js-sdk'
import { expect, it, vi } from 'vitest'

import { MATRIX_COMPANY_CHANNEL_TYPE } from '../../shared/matrix-company-channel-room'
import { MATRIX_COMPANY_PRIVATE_COS_STATE_EVENT } from '../../shared/matrix-company-private-cos-claim'
import type { MatrixDisplayPreferences } from '../../shared/matrix-display-preferences'
import { defaultMatrixNotificationPolicy } from '../../shared/matrix-notification-policy'

import { buildMatrixNotificationPreviewBody, watchMatrixNotifications } from './notifications'

function fixture() {
  const client = createClient({ baseUrl: 'https://matrix.test', userId: '@alice:test' })
  const room = new Room('!room:test', client, '@alice:test')
  room.updateMyMembership('join')
  client.store.storeRoom(room)
  client.pushRules = {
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
  let ready = true
  const offer = vi.fn()
  const watcher = watchMatrixNotifications(client, () => ready, offer)

  const event = (
    id = '$fresh',
    fields = {},
    content: Record<string, unknown> = { msgtype: 'm.text', body: 'private' }
  ) =>
    new MatrixEvent({
      event_id: id,
      room_id: room.roomId,
      type: EventType.RoomMessage,
      sender: '@bob:test',
      content,
      ...fields
    })

  const timeline = (e: MatrixEvent, liveEvent = true, toStart = false, removed = false) =>
    client.emit(RoomEvent.Timeline, e, room, toStart, removed, { liveEvent, timeline: room.getLiveTimeline() })

  return { client, room, offer, watcher, event, timeline, ready: (value: boolean) => (ready = value) }
}

it('uses the actual SDK push processor, including mute and no-sound actions, and fails closed without preview opt-in', () => {
  const f = fixture()
  f.timeline(f.event())
  expect(f.offer).toHaveBeenCalledExactlyOnceWith({ roomId: '!room:test', eventId: '$fresh', sound: true, title: 'bob' })
  f.client.pushRules!.global.override![0]!.actions = [PushRuleActionName.DontNotify]
  f.timeline(f.event('$muted'))
  expect(f.offer).toHaveBeenCalledOnce()
  f.client.pushRules!.global.override![0]!.actions = [PushRuleActionName.Notify]
  f.timeline(f.event('$silent'))
  expect(f.offer).toHaveBeenLastCalledWith({ roomId: '!room:test', eventId: '$silent', sound: false, title: 'bob' })
  f.watcher.stop()
})

it('keeps invitations and invite-room timelines silent even with an audible push rule', () => {
  const f = fixture()
  f.room.updateMyMembership('invite')
  f.timeline(f.event('$invite', { type: EventType.RoomMember, state_key: '@alice:test' }, { membership: 'invite' }))
  f.timeline(f.event('$invite-room-message'))
  expect(f.offer).not.toHaveBeenCalled()
  f.watcher.stop()
})

it.each(['', 'unexpected-state-key'])(
  'suppresses a private-CoS notification claim under state key %j before offering it to native main',
  stateKey => {
    const f = fixture()
    f.room.currentState.setStateEvents([new MatrixEvent({
      type: MATRIX_COMPANY_PRIVATE_COS_STATE_EVENT,
      state_key: stateKey,
      sender: '@manager:test',
      room_id: f.room.roomId,
      content: {
        v: 1,
        classification: 'company_private_cos',
        companyId: '00000000-0000-4000-8000-87c6455cae48',
        membershipIncarnation: '00000000-0000-4000-8000-f6c6b8bb709f',
        executorId: '00000000-0000-4000-8000-8a4e23bab81e'
      }
    })])

    f.timeline(f.event(`$private-${stateKey || 'exact'}`))
    expect(f.offer).not.toHaveBeenCalled()
    f.watcher.stop()
  }
)

it('can only narrow an SDK delivery and leaves unread and highlight counts alone', () => {
  const f = fixture()
  f.watcher.stop()
  vi.spyOn(f.room, 'getType').mockReturnValue(MATRIX_COMPANY_CHANNEL_TYPE)
  f.client.pushRules!.global.override![0]!.actions = [PushRuleActionName.DontNotify]
  f.room.setUnreadNotificationCount(NotificationCountType.Total, 7)
  f.room.setUnreadNotificationCount(NotificationCountType.Highlight, 2)
  const policy = defaultMatrixNotificationPolicy('UTC')
  policy.channelOverrides[f.room.roomId] = 'all'
  const watcher = watchMatrixNotifications(f.client, () => true, f.offer, () => policy)

  f.timeline(f.event('$server-suppressed'))
  expect(f.offer).not.toHaveBeenCalled()

  f.client.pushRules!.global.override![0]!.actions = [PushRuleActionName.Notify]
  policy.channelOverrides[f.room.roomId] = 'nothing'
  f.timeline(f.event('$legacy-off'))
  expect(f.offer).not.toHaveBeenCalled()

  policy.channelOverrides[f.room.roomId] = 'mentions'
  f.timeline(f.event('$ordinary'))
  f.timeline(f.event('$mention', {}, {
    msgtype: 'm.text', body: 'Hello', 'm.mentions': { user_ids: ['@alice:test'] }
  }))
  expect(f.offer).toHaveBeenCalledExactlyOnceWith({
    roomId: f.room.roomId,
    eventId: '$mention',
    sound: false,
    title: 'bob'
  })
  expect(f.room.getUnreadNotificationCount(NotificationCountType.Total)).toBe(7)
  expect(f.room.getUnreadNotificationCount(NotificationCountType.Highlight)).toBe(2)
  watcher.stop()
})

it('excludes initial sync, cached/backfilled/paginated/removed events, own/local echoes, edits and non-messages', () => {
  const f = fixture()
  f.ready(false)
  const initial = f.event('$initial')
  f.timeline(initial)
  f.ready(true)
  f.client.emit(MatrixEventEvent.Decrypted, initial)
  f.timeline(f.event('$cache'), false)
  f.timeline(f.event('$page'), true, true)
  f.timeline(f.event('$removed'), true, false, true)
  f.timeline(f.event('$own', { sender: '@alice:test' }))
  f.timeline(f.event('~local'))
  f.timeline(f.event('$edit', {}, { 'm.relates_to': { rel_type: 'm.replace', event_id: '$old' } }))
  f.timeline(f.event('$state', { type: EventType.RoomName }))
  const redacted = f.event('$redacted')
  vi.spyOn(redacted, 'isRedacted').mockReturnValue(true)
  f.timeline(redacted)
  expect(f.offer).not.toHaveBeenCalled()
  f.watcher.stop()
})

it('checks current ignore and membership at admission and decryption, and removes its listeners on retirement', () => {
  const f = fixture()
  const ignored = vi.spyOn(f.client, 'isUserIgnored').mockReturnValue(true)
  f.timeline(f.event('$ignored'))
  ignored.mockReturnValue(false)
  f.room.updateMyMembership('leave')
  f.timeline(f.event('$left'))
  f.room.updateMyMembership('join')
  f.timeline(f.event('$allowed'))
  expect(f.offer).toHaveBeenCalledOnce()
  f.watcher.stop()
  f.timeline(f.event('$retired'))
  expect(f.offer).toHaveBeenCalledOnce()
  expect(f.client.listenerCount(RoomEvent.Timeline)).toBe(0)
  // The SDK's own decryption listener is not removed by our watcher.
  expect(f.client.listeners(MatrixEventEvent.Decrypted).length).toBe(1)
})

it('finishes delayed live decryption once, never delayed history, and never revives a stopped watcher', async () => {
  const f = fixture()

  const decrypt = async (event: MatrixEvent) =>
    event.attemptDecryption({
      decryptEvent: async () => ({
        clearEvent: { type: EventType.RoomMessage, content: { msgtype: 'm.text', body: 'private' } },
        senderCurve25519Key: 'fixture',
        claimedEd25519Key: 'fixture'
      })
    } as unknown as Parameters<MatrixEvent['attemptDecryption']>[0])

  const live = f.event('$live', { type: EventType.RoomMessageEncrypted })
  f.timeline(live)
  expect(f.offer).not.toHaveBeenCalled()
  await decrypt(live)
  f.client.emit(MatrixEventEvent.Decrypted, live)
  f.client.emit(MatrixEventEvent.Decrypted, live)
  f.timeline(live)
  expect(f.offer).toHaveBeenCalledExactlyOnceWith({ roomId: '!room:test', eventId: '$live', sound: true, title: 'bob' })
  const old = f.event('$old', { type: EventType.RoomMessageEncrypted })
  f.timeline(old, false)
  await decrypt(old)
  f.client.emit(MatrixEventEvent.Decrypted, old)
  const stopped = f.event('$stopped', { type: EventType.RoomMessageEncrypted })
  f.timeline(stopped)
  f.watcher.stop()
  await decrypt(stopped)
  f.client.emit(MatrixEventEvent.Decrypted, stopped)
  expect(f.offer).toHaveBeenCalledOnce()
})

it('populates rich title, subtitle, and sanitized preview body when previews are enabled, and omits subtitle for 1:1 DMs', () => {
  const f = fixture()
  f.watcher.stop()
  const prefs: MatrixDisplayPreferences = {
    appearance: { value: 'system', writable: true },
    textSize: { value: 100, writable: true },
    language: { value: 'en', writable: true },
    notifications: { value: true, writable: true },
    sound: { value: true, writable: true },
    notificationPreviews: { value: true, writable: true }
  }
  f.room.currentState.setStateEvents([
    new MatrixEvent({
      type: EventType.RoomMember,
      state_key: '@alice:test',
      sender: '@alice:test',
      room_id: f.room.roomId,
      content: { membership: 'join', displayname: 'Alice' }
    }),
    new MatrixEvent({
      type: EventType.RoomMember,
      state_key: '@bob:test',
      sender: '@bob:test',
      room_id: f.room.roomId,
      content: { membership: 'join', displayname: 'Bob\x00\nBuilder' }
    }),
    new MatrixEvent({
      type: EventType.RoomName,
      state_key: '',
      sender: '@alice:test',
      room_id: f.room.roomId,
      content: { name: 'Design\tTeam' }
    })
  ])
  f.room.name = 'Design\tTeam'

  // 1:1 DM: title is sender name, no subtitle
  const dmWatcher = watchMatrixNotifications(
    f.client,
    () => true,
    f.offer,
    undefined,
    undefined,
    { displayPreferences: () => prefs, directRooms: () => new Set([f.room.roomId]) }
  )
  f.timeline(f.event('$dm-1', {}, { msgtype: 'm.text', body: 'Hey\n\tthere\x07!' }))
  expect(f.offer).toHaveBeenLastCalledWith({
    roomId: '!room:test',
    eventId: '$dm-1',
    sound: true,
    title: 'Bob Builder',
    body: 'Hey there!'
  })
  dmWatcher.stop()

  // Multi-person group: title is sender name, subtitle is distinct room name
  f.room.currentState.setStateEvents([
    new MatrixEvent({
      type: EventType.RoomMember,
      state_key: '@carol:test',
      sender: '@carol:test',
      room_id: f.room.roomId,
      content: { membership: 'join', displayname: 'Carol' }
    })
  ])
  const groupWatcher = watchMatrixNotifications(
    f.client,
    () => true,
    f.offer,
    undefined,
    undefined,
    { displayPreferences: () => prefs, directRooms: () => new Set() }
  )
  f.timeline(f.event('$grp-1', {}, { msgtype: 'm.text', body: 'A'.repeat(300) }))
  const lastCall = f.offer.mock.calls.at(-1)?.[0]
  expect(lastCall).toMatchObject({
    roomId: '!room:test',
    eventId: '$grp-1',
    sound: true,
    title: 'Bob Builder',
    subtitle: 'Design Team'
  })
  expect([...lastCall.body].length).toBeLessThanOrEqual(240)

  // Localized attachment labels (English & Vietnamese)
  f.timeline(f.event('$img-1', {}, { msgtype: 'm.image', body: 'secret-token.jpg', url: 'mxc://test/media1' }))
  expect(f.offer).toHaveBeenLastCalledWith({
    roomId: '!room:test',
    eventId: '$img-1',
    sound: true,
    title: 'Bob Builder',
    subtitle: 'Design Team',
    body: 'Sent a photo'
  })

  prefs.language = { value: 'vi', writable: true }
  f.timeline(f.event('$aud-1', {}, { msgtype: 'm.audio', body: 'voice.ogg', url: 'mxc://test/media2' }))
  expect(f.offer).toHaveBeenLastCalledWith({
    roomId: '!room:test',
    eventId: '$aud-1',
    sound: true,
    title: 'Bob Builder',
    subtitle: 'Design Team',
    body: 'Đã gửi một tin nhắn thoại'
  })

  f.timeline(f.event('$file-1', {}, { msgtype: 'm.file', body: 'payroll.pdf', url: 'mxc://test/media3' }))
  expect(f.offer).toHaveBeenLastCalledWith({
    roomId: '!room:test',
    eventId: '$file-1',
    sound: true,
    title: 'Bob Builder',
    subtitle: 'Design Team',
    body: 'Đã gửi một tệp'
  })

  // Preview opt-out omits body while keeping title/subtitle
  prefs.notificationPreviews = { value: false, writable: true }
  f.timeline(f.event('$no-preview', {}, { msgtype: 'm.text', body: 'Top secret message' }))
  expect(f.offer).toHaveBeenLastCalledWith({
    roomId: '!room:test',
    eventId: '$no-preview',
    sound: true,
    title: 'Bob Builder',
    subtitle: 'Design Team'
  })
  groupWatcher.stop()
})

it('fails closed on decryption failure, encrypted payloads, Private CoS rooms, and URLs with tokens', () => {
  const f = fixture()
  const prefs: MatrixDisplayPreferences = {
    appearance: { value: 'system', writable: true },
    textSize: { value: 100, writable: true },
    language: { value: 'en', writable: true },
    notifications: { value: true, writable: true },
    sound: { value: true, writable: true },
    notificationPreviews: { value: true, writable: true }
  }

  // Decryption failure returns undefined body
  const failed = f.event('$utd', {}, { msgtype: 'm.text', body: 'Unable to decrypt' })
  vi.spyOn(failed, 'isDecryptionFailure').mockReturnValue(true)
  expect(buildMatrixNotificationPreviewBody(failed, { displayPreferences: prefs })).toBeUndefined()

  // Raw m.room.encrypted event or ciphertext fields return undefined body
  const encrypted = f.event('$enc', { type: EventType.RoomMessageEncrypted }, {
    algorithm: 'm.megolm.v1.aes-sha2',
    ciphertext: 'SECRET_CIPHERTEXT',
    session_id: 'sess-1'
  })
  expect(buildMatrixNotificationPreviewBody(encrypted, { displayPreferences: prefs })).toBeUndefined()

  const spoofedCipher = f.event('$spoof', {}, {
    msgtype: 'm.text',
    body: 'plain',
    ciphertext: 'SECRET_CIPHERTEXT'
  })
  expect(buildMatrixNotificationPreviewBody(spoofedCipher, { displayPreferences: prefs })).toBeUndefined()

  // Private CoS fails closed both in body builder and in live watcher
  const plain = f.event('$cos', {}, { msgtype: 'm.text', body: 'Confidential executive note' })
  expect(buildMatrixNotificationPreviewBody(plain, { displayPreferences: prefs, privateCos: true })).toBeUndefined()

  f.watcher.stop()
  const cosWatcher = watchMatrixNotifications(
    f.client,
    () => true,
    f.offer,
    undefined,
    id => id === f.room.roomId,
    { displayPreferences: () => prefs }
  )
  f.timeline(plain)
  expect(f.offer).not.toHaveBeenCalled()
  cosWatcher.stop()

  // URLs with tokens, fragments, credentials, or mxc:// are redacted (including balanced/nested parens)
  const withTokenUrl = f.event('$url', {}, {
    msgtype: 'm.text',
    body: 'Open https://app.atum.test/j#abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG or (see https://example.org/wiki/Foo_(bar_(baz))?token=secret123#frag). or mxc://srv/abc'
  })
  const preview = buildMatrixNotificationPreviewBody(withTokenUrl, { displayPreferences: prefs })
  expect(preview).toBe('Open https://app.atum.test or (see https://example.org). or')
  expect(preview).not.toContain('secret123')
  expect(preview).not.toContain('#frag')
  expect(preview).not.toContain('abcdefghijklmnopqrstuvwxyz')
  expect(preview).not.toContain('mxc://')
})

it('applies URL redaction and safe-text sanitization to sender and room labels even when previews are off', () => {
  const f = fixture()
  f.watcher.stop()
  const prefs: MatrixDisplayPreferences = {
    appearance: { value: 'system', writable: true },
    textSize: { value: 100, writable: true },
    language: { value: 'en', writable: true },
    notifications: { value: true, writable: true },
    sound: { value: true, writable: true },
    notificationPreviews: { value: false, writable: true }
  }

  f.room.currentState.setStateEvents([
    new MatrixEvent({
      type: EventType.RoomMember,
      state_key: '@alice:test',
      sender: '@alice:test',
      room_id: f.room.roomId,
      content: { membership: 'join', displayname: 'Alice' }
    }),
    new MatrixEvent({
      type: EventType.RoomMember,
      state_key: '@bob:test',
      sender: '@bob:test',
      room_id: f.room.roomId,
      content: {
        membership: 'join',
        displayname: 'Bob https://example.org/wiki/Foo_(bar)?token=secret#frag \u202e'
      }
    }),
    new MatrixEvent({
      type: EventType.RoomMember,
      state_key: '@carol:test',
      sender: '@carol:test',
      room_id: f.room.roomId,
      content: { membership: 'join', displayname: 'Carol' }
    })
  ])
  f.room.name = 'Room (https://example.org/wiki/A_(b_(c))?token=secret999) https://user:pass@127.0.0.1/join?k=1 mxc://srv/hidden'

  const watcher = watchMatrixNotifications(
    f.client,
    () => true,
    f.offer,
    undefined,
    undefined,
    { displayPreferences: () => prefs, directRooms: () => new Set() }
  )

  f.timeline(f.event('$label-sanitize', {}, { msgtype: 'm.text', body: 'Private body omitted' }))
  expect(f.offer).toHaveBeenCalledExactlyOnceWith({
    roomId: '!room:test',
    eventId: '$label-sanitize',
    sound: true,
    title: 'Bob https://example.org',
    subtitle: 'Room (https://example.org) https://127.0.0.1'
  })
  watcher.stop()
})
