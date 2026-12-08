import { EventEmitter } from 'node:events'

import { expect, it, vi } from 'vitest'

import type { MatrixSnapshot } from '../../shared/matrix'

import { MatrixCompanyPrivateCosNotificationAuthority } from './company-private-cos-notification-authority'
import { createMatrixNotifications } from './notifications'

function fixture() {
  const host = { identity: { userId: '@alice:test', deviceId: 'ONE' } }

  const current: { host?: typeof host; snapshot: MatrixSnapshot; focused: boolean; closing: boolean } = {
    host,
    focused: false,
    closing: false,
    snapshot: {
      state: 'ready',
      identity: host.identity,
      rooms: [{ id: '!room:test', name: 'private name', membership: 'join', encrypted: true }],
      messages: [],
      roomId: '!room:test',
      error: null,
      displayPreferences: {
        appearance: { value: 'system', writable: true },
        textSize: { value: 100, writable: true },
        language: { value: 'en', writable: true },
        notifications: { value: true, writable: true },
        sound: { value: true, writable: true },
        notificationPreviews: { value: true, writable: true }
      }
    }
  }

  const instances: Array<EventEmitter & { show: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> }> = []

  const create = vi.fn((_options: { title: string; subtitle?: string; body: string; silent: boolean }) => {
    const instance = Object.assign(new EventEmitter(), { show: vi.fn(), close: vi.fn() })
    instances.push(instance)

    return instance
  })

  const open = vi.fn()
  const privateCos = new MatrixCompanyPrivateCosNotificationAuthority()
  const scope = { accountKey: 'alice-account', generation: 1 }
  const notifications = createMatrixNotifications({
    current: () => current,
    create,
    open,
    privateCosBoundRoom: roomId => privateCos.has(scope, roomId)
  })
  const hint = { roomId: '!room:test', eventId: '$fresh', sound: true }
  const offer = (input: unknown = hint, role = 'human', from = host) => notifications.offer(role, from, input)

  return { current, host, create, open, instances, notifications, hint, offer, privateCos, scope }
}

it('creates a bounded native alert once, strips unknown fields, respects portable sound/previews, and selects only through its current host on click', () => {
  const f = fixture()
  f.offer({
    ...f.hint,
    title: 'Bob\x00\n',
    subtitle: 'Design\tTeam',
    body: 'See you at 3\r\n\x07',
    action: 'execute',
    hasReply: true
  })
  f.offer()
  expect(f.create).toHaveBeenCalledExactlyOnceWith({
    title: 'Bob',
    subtitle: 'Design Team',
    body: 'See you at 3',
    silent: false
  })
  expect(f.create.mock.calls[0]?.[0]).not.toHaveProperty('hasReply')
  expect(f.create.mock.calls[0]?.[0]).not.toHaveProperty('actions')
  expect(f.instances[0]!.show).toHaveBeenCalledOnce()
  f.instances[0]!.emit('click')
  expect(f.open).toHaveBeenCalledExactlyOnceWith(f.host, '!room:test')

  f.current.snapshot.displayPreferences!.sound!.value = false
  f.offer({ ...f.hint, eventId: '$silent' })
  expect(f.create).toHaveBeenLastCalledWith({ title: 'Atum', body: 'You have a new message.', silent: true })
})

it('falls back to the generic localized body whenever notificationPreviews is off or absent', () => {
  const f = fixture()
  f.current.snapshot.displayPreferences!.notificationPreviews = { value: false, writable: true }
  f.offer({ ...f.hint, title: 'Bob', subtitle: 'Design Team', body: 'Confidential text' })
  expect(f.create).toHaveBeenCalledExactlyOnceWith({
    title: 'Bob',
    subtitle: 'Design Team',
    body: 'You have a new message.',
    silent: false
  })

  f.current.snapshot.displayPreferences!.notificationPreviews = undefined
  f.current.snapshot.displayPreferences!.language = { value: 'vi', writable: true }
  f.offer({ ...f.hint, eventId: '$absent-pref', title: 'Bob', body: 'Still hidden' })
  expect(f.create).toHaveBeenLastCalledWith({
    title: 'Bob',
    body: 'Bạn có tin nhắn mới.',
    silent: false
  })
})

it('dismisses retained rich OS banners during reconcile() as soon as notificationPreviews turns off', () => {
  const f = fixture()
  const room = f.current.snapshot.rooms[0]!
  f.current.snapshot.rooms.push({ id: '!second:test', name: 'second', membership: 'join', encrypted: true })
  const second = f.current.snapshot.rooms[1]!
  room.unreadNotifications = 2
  second.unreadNotifications = 2

  f.offer({ ...f.hint, eventId: '$rich', title: 'Bob', body: 'Confidential preview text' })
  f.offer({ roomId: '!second:test', eventId: '$generic', sound: true, title: 'Carol' })
  const [richBanner, genericBanner] = f.instances

  f.notifications.reconcile()
  expect(richBanner!.close).not.toHaveBeenCalled()
  expect(genericBanner!.close).not.toHaveBeenCalled()

  // Turning previews off closes existing unread rich banners immediately while leaving generic ones intact.
  f.current.snapshot.displayPreferences!.notificationPreviews = { value: false, writable: true }
  f.notifications.reconcile()
  expect(richBanner!.close).toHaveBeenCalledOnce()
  expect(genericBanner!.close).not.toHaveBeenCalled()

  // Dismissed rich banner can no longer navigate; unread counts stay untouched.
  richBanner!.emit('click')
  expect(f.open).not.toHaveBeenCalled()
  expect(room.unreadNotifications).toBe(2)
})

it('applies URL redaction and safe-text sanitization to title and subtitle even when previews are off', () => {
  const f = fixture()
  f.current.snapshot.displayPreferences!.notificationPreviews = { value: false, writable: true }
  f.offer({
    ...f.hint,
    eventId: '$url-labels',
    title: 'Bob https://app.atum.test/j#secretToken0123456789ABCDEFGH',
    subtitle: 'Ops https://user:pass@127.0.0.1/auth?token=secret123',
    body: 'Hidden body'
  })

  expect(f.create).toHaveBeenCalledExactlyOnceWith({
    title: 'Bob https://app.atum.test',
    subtitle: 'Ops https://127.0.0.1',
    body: 'You have a new message.',
    silent: false
  })

  f.offer({
    ...f.hint,
    eventId: '$mxc-only-title',
    title: 'mxc://server.test/secret-media',
    subtitle: 'mxc://server.test/room-media'
  })

  expect(f.create).toHaveBeenLastCalledWith({
    title: 'Atum',
    body: 'You have a new message.',
    silent: false
  })
})

it.each(['agent', 'app:moon'])('refuses %s SDKs even with human-like payloads', role => {
  const f = fixture()
  f.offer(f.hint, role)
  expect(f.create).not.toHaveBeenCalled()
})

it.each([
  ['exact marker', {
    companyPrivateCos: {
      v: 1 as const,
      classification: 'company_private_cos' as const,
      companyId: '00000000-0000-4000-8000-87c6455cae48',
      membershipIncarnation: '00000000-0000-4000-8000-f6c6b8bb709f',
      executorId: '00000000-0000-4000-8000-8a4e23bab81e'
    }
  }],
  ['malformed marker claim', { companyPrivateCosClaim: true as const }]
] as const)('defence-in-depth refuses native alerts for a private-CoS %s', (_label, claim) => {
  const f = fixture()
  Object.assign(f.current.snapshot.rooms[0]!, claim)
  f.offer()
  expect(f.create).not.toHaveBeenCalled()
})

it('refuses a marker-lag room from its authenticated platform binding without renderer annotation', () => {
  const f = fixture()
  const companyId = '00000000-0000-4000-8000-87c6455cae48'
  const pair = {
    companyPrincipal: companyId,
    memberPrincipal: '00000000-0000-4000-8000-f6c6b8bb709f',
    membershipIncarnation: '00000000-0000-4000-8000-8a4e23bab81e'
  }

  f.privateCos.observe(f.scope, {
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
      roomId: f.hint.roomId,
      storeGeneration: 1,
      profileDigest: 'a'.repeat(64)
    }
  })

  expect(f.current.snapshot.rooms[0]).not.toHaveProperty('companyPrivateCosBound')
  f.offer()
  expect(f.create).not.toHaveBeenCalled()
})

it('refuses foreign host, malformed identifiers, missing projection, offline/closed/disabled/left and focused current room', () => {
  const f = fixture()
  f.offer(f.hint, 'human', { identity: f.host.identity })

  for (const input of [
    null,
    [],
    {},
    { ...f.hint, sound: 'yes' },
    { ...f.hint, roomId: 'bad' },
    { ...f.hint, eventId: '~local' },
    { ...f.hint, eventId: '$'.repeat(1025) }
  ]) {
    f.offer(input)
  }

  f.current.focused = true
  f.offer()
  f.current.focused = false
  f.current.snapshot.state = 'offline'
  f.offer()
  f.current.snapshot.state = 'ready'
  f.current.closing = true
  f.offer()
  f.current.closing = false
  f.current.snapshot.rooms[0]!.membership = 'leave'
  f.offer()
  f.current.snapshot.rooms[0]!.membership = 'join'
  const preferences = f.current.snapshot.displayPreferences!
  preferences.notifications!.value = false
  f.offer()
  preferences.notifications!.value = true
  f.current.snapshot.displayPreferences = undefined
  f.offer()
  expect(f.create).not.toHaveBeenCalled()
})

it.each(['account', 'device', 'host', 'stop', 'disabled', 'left', 'offline'])(
  'does not navigate after %s changes',
  change => {
    const f = fixture()
    f.offer()
    const banner = f.instances[0]!

    if (change === 'account') {
      f.current.snapshot.identity = { ...f.host.identity, userId: '@bob:test' }
    }

    if (change === 'device') {
      f.current.snapshot.identity = { ...f.host.identity, deviceId: 'TWO' }
    }

    if (change === 'host') {
      f.current.host = { identity: f.host.identity }
    }

    if (change === 'stop') {
      f.notifications.clear()
    }

    if (change === 'disabled') {
      f.current.snapshot.displayPreferences!.notifications!.value = false
    }

    if (change === 'left') {
      f.current.snapshot.rooms[0]!.membership = 'leave'
    }

    if (change === 'offline') {
      f.current.snapshot.state = 'offline'
    }

    f.notifications.reconcile()
    banner.emit('click')
    expect(f.open).not.toHaveBeenCalled()
  }
)

it('closes retained banners on host withdrawal and bounds handles without ending chat on unsupported/failed delivery', () => {
  const f = fixture()

  for (let i = 0; i < 10; i++) {
    f.offer({ ...f.hint, eventId: `$${i}` })
  }

  expect(f.instances[0]!.close).toHaveBeenCalledOnce()
  f.instances[0]!.emit('click')
  expect(f.open).not.toHaveBeenCalled()
  f.notifications.clear()
  expect(f.instances[9]!.close).toHaveBeenCalledOnce()
  f.create.mockImplementationOnce(() => {
    throw new Error('OS denied')
  })
  expect(() => f.offer({ ...f.hint, eventId: '$failed' })).not.toThrow()
  f.offer({ ...f.hint, eventId: '$new' })
  expect(f.instances.at(-1)!.show).toHaveBeenCalledOnce()
})

it('keeps an OS click harmless when the window closes during native focus/navigation', () => {
  const f = fixture()
  f.offer()
  f.open.mockImplementationOnce(() => { throw new Error('window destroyed') })
  expect(() => f.instances[0]!.emit('click')).not.toThrow()
})

it('supports background-room delivery, unsupported OS and missing sound/language without private previews', () => {
  const f = fixture()
  f.current.focused = true
  f.current.snapshot.roomId = '!other:test'
  f.current.snapshot.displayPreferences!.sound = undefined
  f.current.snapshot.displayPreferences!.language = undefined
  f.offer()
  expect(f.create).toHaveBeenCalledExactlyOnceWith({ title: 'Atum', body: 'Bạn có tin nhắn mới.', silent: true })
  f.create.mockReturnValueOnce(undefined as never)
  expect(() => f.offer({ ...f.hint, eventId: '$unsupported' })).not.toThrow()
  f.offer({ ...f.hint, eventId: '$working' })
  expect(f.instances.at(-1)!.show).toHaveBeenCalledOnce()
})

it('closes a banner once its conversation is read, here or on another device, and only that conversation’s', () => {
  const f = fixture()
  const room = f.current.snapshot.rooms[0]!
  f.current.snapshot.rooms.push({ id: '!second:test', name: 'second', membership: 'join', encrypted: true })
  const second = f.current.snapshot.rooms[1]!
  room.unreadNotifications = 1
  second.unreadNotifications = 1
  f.offer()
  f.offer({ ...f.hint, roomId: '!second:test', eventId: '$second' })
  const [banner, other] = f.instances

  f.notifications.reconcile()
  expect(banner!.close).not.toHaveBeenCalled()

  // The SDK's count for the room reaches zero once it is acknowledged (by any of this account's devices).
  room.unreadNotifications = 0
  f.notifications.reconcile()
  expect(banner!.close).toHaveBeenCalledOnce()
  expect(other!.close).not.toHaveBeenCalled()
  banner!.emit('click')
  expect(f.open).not.toHaveBeenCalled()
  other!.emit('click')
  expect(f.open).toHaveBeenCalledExactlyOnceWith(f.host, '!second:test')
})

it('does not mistake a count that has not arrived yet for a read conversation', () => {
  const f = fixture()
  const room = f.current.snapshot.rooms[0]!
  f.offer()
  const banner = f.instances[0]!

  f.notifications.reconcile()
  expect(banner.close).not.toHaveBeenCalled()
  room.unreadNotifications = 2
  f.notifications.reconcile()
  expect(banner.close).not.toHaveBeenCalled()
  room.unreadNotifications = 0
  f.notifications.reconcile()
  expect(banner.close).toHaveBeenCalledOnce()
})

it('DND suppresses banners across personal DMs, groups, assistants, and Team space without suppressing unread counts', () => {
  const f = fixture()
  const owner = f.current.snapshot.identity!.userId
  f.current.snapshot.presence = {
    users: [{ userId: owner, state: 'online', status: { dnd: true, expiresAt: Date.now() + 60_000 } }]
  }

  // Team space channel
  f.current.snapshot.rooms[0]!.companyChannel = { companyId: 'company', channelId: 'channel' }
  f.current.snapshot.rooms[0]!.unreadNotifications = 2
  f.offer({ ...f.hint, eventId: '$company-channel' })
  expect(f.create).not.toHaveBeenCalled()
  expect(f.current.snapshot.rooms[0]!.unreadNotifications).toBe(2)

  // Personal DM
  delete f.current.snapshot.rooms[0]!.companyChannel
  f.current.snapshot.rooms[0]!.direct = true
  f.offer({ ...f.hint, eventId: '$personal-dm' })
  expect(f.create).not.toHaveBeenCalled()

  // People group
  f.current.snapshot.rooms[0]!.direct = false
  f.offer({ ...f.hint, eventId: '$people-group' })
  expect(f.create).not.toHaveBeenCalled()

  // Assistant room
  f.current.snapshot.rooms[0]!.assistant = true
  f.offer({ ...f.hint, eventId: '$assistant' })
  expect(f.create).not.toHaveBeenCalled()

  // Team space conversation
  f.current.snapshot.rooms[0]!.assistant = false
  f.current.snapshot.rooms[0]!.companyConversation = { companyId: 'company', conversationId: 'dm' }
  f.offer({ ...f.hint, eventId: '$company-dm' })
  expect(f.create).not.toHaveBeenCalled()
})

it('expired DND does not suppress personal DM or Team space banners and needs no clearing write', () => {
  const f = fixture()
  const owner = f.current.snapshot.identity!.userId
  f.current.snapshot.presence = {
    users: [{ userId: owner, state: 'away', status: { dnd: true, expiresAt: Date.now() - 1 } }]
  }
  f.current.snapshot.rooms[0]!.direct = true
  f.offer({ ...f.hint, eventId: '$personal-expired' })
  expect(f.create).toHaveBeenCalledOnce()

  f.current.snapshot.rooms[0]!.direct = false
  f.current.snapshot.rooms[0]!.companyChannel = { companyId: 'company', channelId: 'channel' }
  f.offer({ ...f.hint, eventId: '$channel-expired' })
  expect(f.create).toHaveBeenCalledTimes(2)
})

it('quiet hours suppress personal DM, people group, and Team space banners and resume on expiry while preserving unread counts and reconcile', () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-10-30T15:30:00Z')) // 22:30 in Vietnam

  try {
    const f = fixture()
    f.current.snapshot.notificationPolicy = {
      version: 1,
      accountLevel: 'all',
      quietHours: {
        enabled: true,
        startMinute: 22 * 60,
        endMinute: 7 * 60,
        timeZone: 'Asia/Ho_Chi_Minh'
      },
      channelOverrides: {},
      threadOverrides: {},
      writable: true
    }

    // Personal DM during quiet hours
    f.current.snapshot.rooms[0]!.direct = true
    f.current.snapshot.rooms[0]!.unreadNotifications = 4
    f.current.snapshot.rooms[0]!.highlights = 1
    f.offer({ ...f.hint, eventId: '$personal-quiet', title: 'Bob', body: 'Late ping' })
    expect(f.create).not.toHaveBeenCalled()
    expect(f.current.snapshot.rooms[0]).toMatchObject({ unreadNotifications: 4, highlights: 1 })

    // People group during quiet hours
    f.current.snapshot.rooms[0]!.direct = false
    f.offer({ ...f.hint, eventId: '$group-quiet', title: 'Bob', subtitle: 'Family', body: 'Night chat' })
    expect(f.create).not.toHaveBeenCalled()

    // Team space channel during quiet hours
    f.current.snapshot.rooms[0]!.companyChannel = { companyId: 'company', channelId: 'channel' }
    f.offer({ ...f.hint, eventId: '$team-quiet', title: 'Bob', subtitle: '#general', body: 'Deploy' })
    expect(f.create).not.toHaveBeenCalled()
    expect(f.current.snapshot.messages).toEqual([])

    // Quiet hours end at 07:05 Vietnam (00:05 UTC next day) -> personal DM and group alerts resume
    vi.setSystemTime(new Date('2026-10-31T00:05:00Z'))
    delete f.current.snapshot.rooms[0]!.companyChannel
    f.current.snapshot.rooms[0]!.direct = true
    f.offer({ ...f.hint, eventId: '$personal-morning', title: 'Bob', body: 'Good morning' })
    expect(f.create).toHaveBeenCalledExactlyOnceWith({
      title: 'Bob',
      body: 'Good morning',
      silent: false
    })

    // Reconcile still dismisses the banner once the room is read
    f.current.snapshot.rooms[0]!.unreadNotifications = 0
    f.notifications.reconcile()
    expect(f.instances[0]!.close).toHaveBeenCalledOnce()
  } finally {
    vi.useRealTimers()
  }
})

it('applies a verified catalog bot’s Bot API silent and push_preview wishes in a plain room only', () => {
  const f = fixture()
  const botUser = '@app-any-catalog-app:test'
  const room = f.current.snapshot.rooms[0]!
  room.encrypted = false
  f.current.snapshot.apps = {
    state: 'ready',
    connections: {},
    apps: [{ app: 'any-catalog-app', app_id: 'id', bot: { user_id: botUser } } as never]
  }

  const botHint = (eventId: string, botApi: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
    ...f.hint,
    eventId,
    title: 'Bot',
    body: 'Full message text',
    botApi,
    ...extra
  })

  f.offer(botHint('$silent', { sender: botUser, silent: true, pushPreview: 'Summary ready' }))
  expect(f.create).toHaveBeenLastCalledWith({ title: 'Bot', body: 'Summary ready', silent: true })

  // Default notify keeps the person's own sound; no push_preview keeps the ordinary preview.
  f.offer(botHint('$default', { sender: botUser, silent: false }))
  expect(f.create).toHaveBeenLastCalledWith({ title: 'Bot', body: 'Full message text', silent: false })

  // Previews off: the push_preview never shows either.
  f.current.snapshot.displayPreferences!.notificationPreviews = { value: false, writable: true }
  f.offer(botHint('$hidden', { sender: botUser, silent: true, pushPreview: 'Summary ready' }))
  expect(f.create).toHaveBeenLastCalledWith({ title: 'Bot', body: 'You have a new message.', silent: true })
  f.current.snapshot.displayPreferences!.notificationPreviews = { value: true, writable: true }

  // A sender that is not a catalog bot, or an encrypted room: the wishes are ignored entirely.
  f.offer(botHint('$spoof', { sender: '@app-impostor:test', silent: true, pushPreview: 'Spoofed' }))
  expect(f.create).toHaveBeenLastCalledWith({ title: 'Bot', body: 'Full message text', silent: false })
  room.encrypted = true
  f.offer(botHint('$sealed', { sender: botUser, silent: true, pushPreview: 'Sealed' }))
  expect(f.create).toHaveBeenLastCalledWith({ title: 'Bot', body: 'Full message text', silent: false })
  room.encrypted = false

  // A malformed wish is dropped alone, and its preview text is sanitized like any other.
  f.offer(botHint('$malformed', { sender: botUser, silent: 'yes', pushPreview: 'x' }))
  expect(f.create).toHaveBeenLastCalledWith({ title: 'Bot', body: 'Full message text', silent: false })
  f.offer(botHint('$clean', { sender: botUser, silent: false, pushPreview: 'Ready\x07 now' }))
  expect(f.create).toHaveBeenLastCalledWith({ title: 'Bot', body: 'Ready now', silent: false })
})
