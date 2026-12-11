import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AppDescriptor } from '../../../shared/app-catalog'
import type {
  AppBotChatChipsDismissResult,
  AppBotChatChipsResponse,
  AppStarterChip,
  BotApiNativeChatChip
} from '../../../shared/bot-api-chips'
import type { MatrixAppMenu } from '../../../shared/matrix'

import {
  CHAT_CHIPS_MESSAGE_DEBOUNCE_MS,
  CHAT_CHIPS_REVISION_DEBOUNCE_MS,
  type ChatChipsBridge,
  chatChipsComposerIdle,
  chatChipsRoomEligible,
  chatChipsScopeKey,
  pendingChatChipDismissals,
  resetChatChipDismissals,
  starterChipsShown,
  useAppBotChatChips,
  type UseAppBotChatChipsInput
} from './chat-chips'
import { chatChipsCopy, launchChatChipRoute, MatrixAppBotChatChips, serverChipTap, starterChipTap } from './chat-chips-strip'

// Deliberately an app this client has never heard of: nothing here may depend on which app it is.
const app = {
  app: 'zephyr-99',
  app_id: '00000000-0000-4000-8000-00000000a991',
  app_version_id: '00000000-0000-4000-8000-00000000b991',
  name: { en: 'Zephyr' },
  availability: 'available',
  link: { mode: 'none', state: 'never_linked' },
  bot: {
    v: 1,
    user_id: '@app-zephyr-99:chat.example',
    display_name: 'Zephyr',
    state: 'active',
    device: { device_id: 'BOT', ed25519: 'a'.repeat(43), curve25519: 'b'.repeat(43) },
    open_route_id: 'chat',
    transport_mode: 'bot_api'
  }
} as unknown as AppDescriptor

const ROOM = '!dm:chat.example'
const ACCOUNT = '@owner:chat.example\u0000DEV'
const NOW = 1_765_000_000_000

function chip(n: number, extra: Partial<BotApiNativeChatChip> = {}): BotApiNativeChatChip {
  return {
    instance_id: `chip_${String(n).padStart(20, '0')}`,
    id: `c${n}`,
    kind: 'reply',
    label: `Chip ${n}`,
    text: `Reply ${n}`,
    tone: 'neutral',
    expires_at: NOW + 60_000,
    dismissible: true,
    ...extra
  } as BotApiNativeChatChip
}

function state(revision: number, chips: BotApiNativeChatChip[], cleared = false): AppBotChatChipsResponse {
  return { profile: 'atum.chat-chips/1', revision, cleared, chips }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void

  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })

  return { promise, resolve, reject }
}

const flush = () => act(async () => {
  await Promise.resolve()
  await Promise.resolve()
})

let now = NOW

function bridgeWith(
  reads: Array<AppBotChatChipsResponse | Error | Promise<AppBotChatChipsResponse>>,
  dismissals: Array<AppBotChatChipsDismissResult | Error> = []
) {
  const bridge = {
    botChips: vi.fn(async () => {
      const next = reads.length > 1 ? reads.shift()! : reads[0]!

      if (next instanceof Error) {
        throw next
      }

      return next
    }),
    botChipsDismiss: vi.fn(async () => {
      const next = dismissals.shift() ?? { kind: 'dismissed' as const, revision: 99 }

      if (next instanceof Error) {
        throw next
      }

      return next
    })
  } satisfies ChatChipsBridge

  return bridge
}

function useChips(input: Partial<UseAppBotChatChipsInput> & { bridge: ChatChipsBridge }) {
  return renderHook(function UseChipsHarness(props: UseAppBotChatChipsInput) {
    return useAppBotChatChips(props)
  }, {
    initialProps: {
      accountKey: ACCOUNT,
      app,
      roomId: ROOM,
      eligible: true,
      latestBotMessageId: undefined,
      now: () => now,
      ...input
    }
  })
}

beforeEach(() => {
  now = NOW
  resetChatChipDismissals()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('visibility gates', () => {
  const room = { encrypted: false, direct: true, membership: 'join' } as const
  const base = { app, room, thread: false, accountReady: true }

  it('reads only in a plain, verified one-to-one app bot DM', () => {
    expect(chatChipsRoomEligible(base)).toBe(true)
    expect(chatChipsRoomEligible({ ...base, app: undefined })).toBe(false)
    expect(chatChipsRoomEligible({ ...base, room: { ...room, encrypted: true } })).toBe(false)
    expect(chatChipsRoomEligible({ ...base, room: { ...room, encryptionPending: true } })).toBe(false)
    expect(chatChipsRoomEligible({ ...base, room: { ...room, direct: false } })).toBe(false)
    expect(chatChipsRoomEligible({ ...base, room: { ...room, membership: 'invite' } })).toBe(false)
    expect(chatChipsRoomEligible({ ...base, room: { ...room, assistant: true } as never })).toBe(false)
    expect(chatChipsRoomEligible({ ...base, thread: true })).toBe(false)
    expect(chatChipsRoomEligible({ ...base, accountReady: false })).toBe(false)
    expect(chatChipsRoomEligible({ ...base, app: { ...app, bot: { ...app.bot!, state: 'suspended' } } as unknown as AppDescriptor })).toBe(false)
    expect(chatChipsRoomEligible({ ...base, app: { ...app, availability: 'unavailable' } as AppDescriptor })).toBe(false)
  })

  it('steps aside for a draft, files, reply/edit, voice, or a busy composer', () => {
    const idle = { composerReady: true, mode: false, voice: false, draft: '', staged: false }

    expect(chatChipsComposerIdle(idle)).toBe(true)
    expect(chatChipsComposerIdle({ ...idle, composerReady: false })).toBe(false)
    expect(chatChipsComposerIdle({ ...idle, mode: true })).toBe(false)
    expect(chatChipsComposerIdle({ ...idle, voice: true })).toBe(false)
    expect(chatChipsComposerIdle({ ...idle, draft: 'h' })).toBe(false)
    expect(chatChipsComposerIdle({ ...idle, draft: ' ' })).toBe(false)
    expect(chatChipsComposerIdle({ ...idle, staged: true })).toBe(false)
  })

  it('shows starter chips only for a never-set server state with positive zero-own-message evidence', () => {
    const starters = [{ id: 's', label: { vi: 'V', en: 'E' }, action: { kind: 'route', route_id: 'home' } }] as AppStarterChip[]

    expect(starterChipsShown(state(0, []), starters, true)).toBe(true)
    expect(starterChipsShown(state(0, [], true), starters, true)).toBe(false)
    expect(starterChipsShown(state(1, []), starters, true)).toBe(false)
    expect(starterChipsShown(state(0, []), starters, false)).toBe(false)
    expect(starterChipsShown(null, starters, true)).toBe(false)
    expect(starterChipsShown(state(0, []), undefined, true)).toBe(false)
  })
})

describe('MatrixAppBotChatChips strip', () => {
  it('names the strip and its dismiss buttons in the locked copy', () => {
    const { unmount } = render(
      <MatrixAppBotChatChips chips={[chip(1), chip(2, { dismissible: false })]} locale="en" onDismiss={vi.fn()} onTap={vi.fn()} />
    )

    expect(screen.getByRole('group', { name: 'Suggested actions' })).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Dismiss suggestion' })).toHaveLength(1)
    unmount()

    render(<MatrixAppBotChatChips chips={[chip(1)]} locale="vi" onDismiss={vi.fn()} onTap={vi.fn()} />)
    expect(screen.getByRole('group', { name: 'Gợi ý thao tác' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Ẩn gợi ý' })).toBeTruthy()
    expect(chatChipsCopy('ja')).toEqual(chatChipsCopy('en'))
  })

  it('carries tone and icon, and taps or dismisses only what was pressed', () => {
    const onTap = vi.fn()
    const onDismiss = vi.fn()
    const accent = chip(1, { tone: 'accent', icon: 'sparkle' })

    const { container } = render(
      <MatrixAppBotChatChips chips={[accent, chip(2, { tone: 'subtle' })]} locale="en" onDismiss={onDismiss} onTap={onTap} />
    )

    expect(container.querySelector('[data-tone="accent"] svg')).toBeTruthy()
    expect(container.querySelector('[data-tone="subtle"]')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Chip 1' }))
    expect(onTap).toHaveBeenCalledWith({ kind: 'reply', text: 'Reply 1' })
    expect(onDismiss).not.toHaveBeenCalled()
    fireEvent.click(screen.getAllByRole('button', { name: 'Dismiss suggestion' })[1]!)
    expect(onDismiss).toHaveBeenCalledWith(expect.objectContaining({ instance_id: chip(2).instance_id }))
  })

  it('shows localized starter chips only when there are no server chips, never dismissible', () => {
    const starters: AppStarterChip[] = [
      { id: 'start', label: { vi: 'Bắt đầu', en: 'Start' }, action: { kind: 'reply', text: { vi: 'Chào', en: 'Hello' } } }
    ]

    const onTap = vi.fn()
    const { rerender } = render(<MatrixAppBotChatChips chips={[]} locale="vi" onDismiss={vi.fn()} onTap={onTap} starters={starters} />)

    fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu' }))
    expect(onTap).toHaveBeenCalledWith({ kind: 'reply', text: 'Chào' })
    expect(screen.queryByRole('button', { name: 'Ẩn gợi ý' })).toBeNull()

    rerender(<MatrixAppBotChatChips chips={[chip(1)]} locale="vi" onDismiss={vi.fn()} onTap={onTap} starters={starters} />)
    expect(screen.queryByRole('button', { name: 'Bắt đầu' })).toBeNull()
  })

  it('renders nothing with nothing to suggest', () => {
    const { container } = render(<MatrixAppBotChatChips chips={[]} locale="en" onDismiss={vi.fn()} onTap={vi.fn()} />)

    expect(container.innerHTML).toBe('')
  })
})

describe('tap actions', () => {
  it('maps each kind to a draft fill, a route or a link: a reply never sends', () => {
    expect(serverChipTap(chip(1))).toEqual({ kind: 'reply', text: 'Reply 1' })
    expect(
      serverChipTap(chip(2, { kind: 'route', route_id: 'inbox', start_param: 'unread', url: 'https://x.example/i' } as never))
    ).toEqual({ kind: 'route', routeId: 'inbox', startParam: 'unread', url: 'https://x.example/i' })
    expect(serverChipTap(chip(3, { kind: 'url', url: 'https://x.example/h' } as never))).toEqual({
      kind: 'url',
      url: 'https://x.example/h'
    })
    expect(
      starterChipTap({ id: 's', label: { vi: 'V', en: 'E' }, action: { kind: 'route', route_id: 'home' } }, 'en')
    ).toEqual({ kind: 'route', routeId: 'home' })
  })

  const menu = (ids: string[]) =>
    vi.fn(async () => ({ app, routes: ids.map(id => ({ id, label: { vi: id, en: id }, icon: 'x', session: 'required' })) }) as MatrixAppMenu)

  it('opens a declared route in the app panel with its start param', async () => {
    const openAppRoute = vi.fn()
    const openUrl = vi.fn()

    await launchChatChipRoute(
      { kind: 'route', routeId: 'inbox', startParam: 'unread', url: 'https://x.example/i' },
      { app, menu: menu(['inbox']), openAppRoute, openUrl }
    )

    expect(openAppRoute).toHaveBeenCalledWith(app.app_id, 'inbox', 'unread')
    expect(openUrl).not.toHaveBeenCalled()
  })

  it('falls back to the safe HTTPS url when the route is undeclared, unreadable or the bot unusable', async () => {
    for (const options of [
      { app, menu: menu(['other']) },
      { app, menu: vi.fn(async () => { throw new Error('offline') }) },
      { app: { ...app, bot: { ...app.bot!, device: null } } as unknown as AppDescriptor, menu: menu(['inbox']) }
    ]) {
      const openAppRoute = vi.fn()
      const openUrl = vi.fn()

      await launchChatChipRoute({ kind: 'route', routeId: 'inbox', url: 'https://x.example/i' }, { ...options, openAppRoute, openUrl })
      expect(openAppRoute).not.toHaveBeenCalled()
      expect(openUrl).toHaveBeenCalledWith('https://x.example/i')
    }
  })

  it('opens nothing for an undeclared route without a safe url, and drops a bad start param', async () => {
    const openAppRoute = vi.fn()
    const openUrl = vi.fn()

    await launchChatChipRoute({ kind: 'route', routeId: 'gone' }, { app, menu: menu(['inbox']), openAppRoute, openUrl })
    await launchChatChipRoute({ kind: 'route', routeId: 'x', url: 'http://insecure.example' }, { app, menu: menu([]), openAppRoute, openUrl })
    expect(openUrl).not.toHaveBeenCalled()
    await launchChatChipRoute({ kind: 'route', routeId: 'inbox', startParam: 'bad param!' }, { app, menu: menu(['inbox']), openAppRoute, openUrl })
    expect(openAppRoute).toHaveBeenCalledWith(app.app_id, 'inbox', undefined)
  })
})

describe('useAppBotChatChips', () => {
  it('reads once on an eligible DM open and never outside one', async () => {
    const bridge = bridgeWith([state(1, [chip(1)])])
    const { result } = useChips({ bridge })

    await flush()
    expect(bridge.botChips).toHaveBeenCalledWith(app.app_id, ROOM)
    expect(result.current.chips.map(each => each.id)).toEqual(['c1'])

    const outside = bridgeWith([state(1, [chip(1)])])
    useChips({ bridge: outside, eligible: false })
    await flush()
    expect(outside.botChips).not.toHaveBeenCalled()
  })

  it('keeps ordinary chat untouched when the endpoint is unavailable', async () => {
    const bridge = bridgeWith([new Error('matrix_app_bot_chips_unavailable')])
    const { result } = useChips({ bridge })

    await flush()
    expect(result.current.state).toBeNull()
    expect(result.current.chips).toEqual([])
  })

  it('leaves chat untouched on a bridge without chips methods, or one that throws synchronously', async () => {
    const missing = useChips({ bridge: {} as unknown as ChatChipsBridge })
    await flush()
    expect(missing.result.current.chips).toEqual([])

    const throwing = {
      botChips: vi.fn(() => {
        throw new TypeError('not wired')
      }),
      botChipsDismiss: vi.fn()
    } as unknown as ChatChipsBridge
    const thrown = useChips({ bridge: throwing })
    await flush()
    expect(thrown.result.current.state).toBeNull()
  })

  it('drops a stale answer overtaken by a newer read, and an answer for another room', async () => {
    const first = deferred<AppBotChatChipsResponse>()
    const second = deferred<AppBotChatChipsResponse>()
    const bridge = bridgeWith([first.promise, second.promise])
    const { result, rerender } = useChips({ bridge })

    act(() => result.current.refresh())
    await act(async () => second.resolve(state(2, [chip(2)])))
    await act(async () => first.resolve(state(1, [chip(1)])))
    expect(result.current.chips.map(each => each.id)).toEqual(['c2'])

    const late = deferred<AppBotChatChipsResponse>()
    bridge.botChips.mockImplementationOnce(() => late.promise)
    bridge.botChips.mockImplementationOnce(async () => state(5, [chip(5)]))
    act(() => result.current.refresh())
    rerender({ bridge, accountKey: ACCOUNT, app, roomId: '!other:chat.example', eligible: true, latestBotMessageId: undefined, now: () => now })
    await flush()
    await act(async () => late.resolve(state(9, [chip(9)])))
    expect(result.current.chips.map(each => each.id)).toEqual(['c5'])
  })

  it('reads once after a burst of bot messages settles', async () => {
    vi.useFakeTimers()
    const bridge = bridgeWith([state(1, [])])
    const { rerender } = useChips({ bridge, latestBotMessageId: '$a' })
    await flush()
    expect(bridge.botChips).toHaveBeenCalledTimes(1)

    const props = { bridge, accountKey: ACCOUNT, app, roomId: ROOM, eligible: true, now: () => now }
    rerender({ ...props, latestBotMessageId: '$b' })
    rerender({ ...props, latestBotMessageId: '$c' })
    act(() => vi.advanceTimersByTime(CHAT_CHIPS_MESSAGE_DEBOUNCE_MS - 1))
    expect(bridge.botChips).toHaveBeenCalledTimes(1)
    act(() => vi.advanceTimersByTime(1))
    expect(bridge.botChips).toHaveBeenCalledTimes(2)
  })

  describe('the bot’s chips signal revision', () => {
    const props = { accountKey: ACCOUNT, app, roomId: ROOM, eligible: true, latestBotMessageId: undefined, now: () => now }

    it('reads once when it rises above the revision held, and never for the same or a lower one', async () => {
      vi.useFakeTimers()
      const bridge = bridgeWith([state(3, []), state(5, [chip(5)])])
      const { result, rerender } = useChips({ bridge, signalRevision: 3 })
      await flush()
      expect(bridge.botChips).toHaveBeenCalledTimes(1)

      for (const signalRevision of [3, 2, undefined]) {
        rerender({ ...props, bridge, signalRevision })
        await act(async () => vi.advanceTimersByTimeAsync(CHAT_CHIPS_REVISION_DEBOUNCE_MS * 4))
      }

      expect(bridge.botChips).toHaveBeenCalledTimes(1)

      rerender({ ...props, bridge, signalRevision: 5 })
      await act(async () => vi.advanceTimersByTimeAsync(CHAT_CHIPS_REVISION_DEBOUNCE_MS))
      expect(bridge.botChips).toHaveBeenCalledTimes(2)
      expect(result.current.chips.map(each => each.id)).toEqual(['c5'])

      await act(async () => vi.advanceTimersByTimeAsync(CHAT_CHIPS_REVISION_DEBOUNCE_MS * 10))
      expect(bridge.botChips).toHaveBeenCalledTimes(2)
    })

    it('coalesces a burst of revisions into one read', async () => {
      vi.useFakeTimers()
      const bridge = bridgeWith([state(1, []), state(9, [])])
      const { rerender } = useChips({ bridge })
      await flush()

      for (const signalRevision of [2, 4, 7, 9]) {
        rerender({ ...props, bridge, signalRevision })
        await act(async () => vi.advanceTimersByTimeAsync(CHAT_CHIPS_REVISION_DEBOUNCE_MS - 1))
      }

      expect(bridge.botChips).toHaveBeenCalledTimes(1)
      await act(async () => vi.advanceTimersByTimeAsync(1))
      expect(bridge.botChips).toHaveBeenCalledTimes(2)
      await act(async () => vi.advanceTimersByTimeAsync(CHAT_CHIPS_REVISION_DEBOUNCE_MS * 10))
      expect(bridge.botChips).toHaveBeenCalledTimes(2)
    })

    it('does not poll a Shell that has not caught up with the signal yet', async () => {
      vi.useFakeTimers()
      const bridge = bridgeWith([state(1, [])])
      const { rerender } = useChips({ bridge })
      await flush()

      rerender({ ...props, bridge, signalRevision: 4 })
      await act(async () => vi.advanceTimersByTimeAsync(CHAT_CHIPS_REVISION_DEBOUNCE_MS * 20))
      expect(bridge.botChips).toHaveBeenCalledTimes(2)

      rerender({ ...props, bridge, signalRevision: 5 })
      await act(async () => vi.advanceTimersByTimeAsync(CHAT_CHIPS_REVISION_DEBOUNCE_MS * 20))
      expect(bridge.botChips).toHaveBeenCalledTimes(3)
    })

    it('still reads once for a newer signal after the first read failed', async () => {
      vi.useFakeTimers()
      const bridge = bridgeWith([new Error('matrix_app_bot_chips_unavailable'), new Error('again'), state(4, [chip(4)])])
      const { result, rerender } = useChips({ bridge })
      await flush()
      expect(bridge.botChips).toHaveBeenCalledTimes(1)
      expect(result.current.state).toBeNull()

      // Each revision asks once, even when that read fails too: no loop.
      rerender({ ...props, bridge, signalRevision: 3 })
      await act(async () => vi.advanceTimersByTimeAsync(CHAT_CHIPS_REVISION_DEBOUNCE_MS * 10))
      expect(bridge.botChips).toHaveBeenCalledTimes(2)

      rerender({ ...props, bridge, signalRevision: 4 })
      await act(async () => vi.advanceTimersByTimeAsync(CHAT_CHIPS_REVISION_DEBOUNCE_MS * 10))
      expect(bridge.botChips).toHaveBeenCalledTimes(3)
      expect(result.current.chips.map(each => each.id)).toEqual(['c4'])
    })

    it('waits for the first read, and asks nothing more when it already carries the revision', async () => {
      vi.useFakeTimers()
      const first = deferred<AppBotChatChipsResponse>()
      const bridge = bridgeWith([first.promise])
      useChips({ bridge, signalRevision: 6 })
      await act(async () => vi.advanceTimersByTimeAsync(CHAT_CHIPS_REVISION_DEBOUNCE_MS * 4))
      expect(bridge.botChips).toHaveBeenCalledTimes(1)

      await act(async () => first.resolve(state(6, [])))
      await act(async () => vi.advanceTimersByTimeAsync(CHAT_CHIPS_REVISION_DEBOUNCE_MS * 4))
      expect(bridge.botChips).toHaveBeenCalledTimes(1)
    })
  })

  it('reads again when the window comes forward, at most once per gap', async () => {
    const bridge = bridgeWith([state(1, [])])
    useChips({ bridge })
    await flush()

    act(() => {
      window.dispatchEvent(new Event('focus'))
    })
    expect(bridge.botChips).toHaveBeenCalledTimes(1)
    now += 15_000
    act(() => {
      window.dispatchEvent(new Event('focus'))
    })
    expect(bridge.botChips).toHaveBeenCalledTimes(2)
    act(() => {
      window.dispatchEvent(new Event('online'))
    })
    expect(bridge.botChips).toHaveBeenCalledTimes(3)
  })

  it('filters expired chips and lets one leave at its expiry without a read', async () => {
    vi.useFakeTimers()
    const bridge = bridgeWith([state(1, [chip(1, { expires_at: NOW - 1 }), chip(2, { expires_at: NOW + 1000 }), chip(3)])])
    const { result } = useChips({ bridge })
    await flush()
    expect(result.current.chips.map(each => each.id)).toEqual(['c2', 'c3'])

    now = NOW + 1001
    act(() => vi.advanceTimersByTime(1002))
    expect(result.current.chips.map(each => each.id)).toEqual(['c3'])
    expect(bridge.botChips).toHaveBeenCalledTimes(1)
  })

  it('hides a dismissed chip at once and confirms it against the read revision', async () => {
    const bridge = bridgeWith([state(4, [chip(1), chip(2)])], [{ kind: 'dismissed', revision: 5 }])
    const { result } = useChips({ bridge })
    await flush()

    act(() => result.current.dismiss(result.current.chips[0]!))
    expect(result.current.chips.map(each => each.id)).toEqual(['c2'])
    expect(bridge.botChipsDismiss).toHaveBeenCalledWith(app.app_id, {
      roomId: ROOM,
      instanceId: chip(1).instance_id,
      expectedRevision: 4
    })
    await flush()
    expect(result.current.chips.map(each => each.id)).toEqual(['c2'])
    expect(result.current.state?.revision).toBe(5)
    expect(pendingChatChipDismissals(chatChipsScopeKey(ACCOUNT, app.app, ROOM))).toEqual([])
  })

  it('never dismisses a chip the bot did not allow', async () => {
    const bridge = bridgeWith([state(4, [chip(1, { dismissible: false })])])
    const { result } = useChips({ bridge })
    await flush()

    act(() => result.current.dismiss(result.current.chips[0]!))
    expect(bridge.botChipsDismiss).not.toHaveBeenCalled()
    expect(result.current.chips).toHaveLength(1)
  })

  it('re-reads cleanly on revision_mismatch and lets the intent go when the chip is gone', async () => {
    const bridge = bridgeWith(
      [state(4, [chip(1), chip(2)]), state(6, [chip(2)])],
      [{ kind: 'revision_mismatch', revision: 6 }]
    )

    const { result } = useChips({ bridge })
    await flush()

    act(() => result.current.dismiss(result.current.chips[0]!))
    await flush()
    await flush()
    expect(bridge.botChips).toHaveBeenCalledTimes(2)
    expect(result.current.state?.revision).toBe(6)
    expect(result.current.chips.map(each => each.id)).toEqual(['c2'])
    expect(pendingChatChipDismissals(chatChipsScopeKey(ACCOUNT, app.app, ROOM))).toEqual([])
  })

  it('re-sends a still-present dismissal against the newer revision after a mismatch, without flicker', async () => {
    const bridge = bridgeWith(
      [state(4, [chip(1)]), state(6, [chip(1)])],
      [{ kind: 'revision_mismatch', revision: 6 }, { kind: 'dismissed', revision: 7 }]
    )

    const { result } = useChips({ bridge })
    await flush()

    act(() => result.current.dismiss(result.current.chips[0]!))
    await flush()
    await flush()
    expect(result.current.chips).toEqual([])
    expect(bridge.botChipsDismiss).toHaveBeenLastCalledWith(app.app_id, expect.objectContaining({ expectedRevision: 6 }))
    await flush()
    expect(result.current.chips).toEqual([])
  })

  it('keeps an offline dismissal pending, hidden on the next read, and reconciles it', async () => {
    const bridge = bridgeWith([state(4, [chip(1), chip(2)])], [new Error('offline')])
    const scope = chatChipsScopeKey(ACCOUNT, app.app, ROOM)
    const { result } = useChips({ bridge })
    await flush()

    act(() => result.current.dismiss(result.current.chips[0]!))
    await flush()
    expect(pendingChatChipDismissals(scope)).toEqual([chip(1).instance_id])
    expect(result.current.chips.map(each => each.id)).toEqual(['c2'])

    // Back online: the chip is still there, so it stays hidden and the dismissal goes again.
    bridge.botChips.mockResolvedValueOnce(state(4, [chip(1), chip(2)]))
    act(() => {
      window.dispatchEvent(new Event('online'))
    })
    await flush()
    expect(result.current.chips.map(each => each.id)).toEqual(['c2'])
    expect(bridge.botChipsDismiss).toHaveBeenCalledTimes(2)
    await flush()
    expect(pendingChatChipDismissals(scope)).toEqual([])

    // A reopened DM in the same account starts hidden from any intent still pending.
    bridge.botChipsDismiss.mockRejectedValueOnce(new Error('offline'))
    act(() => result.current.dismiss(result.current.chips[0]!))
    await flush()
    const reopened = useChips({ bridge: bridgeWith([state(4, [chip(2), chip(3)])], [new Error('offline')]) })
    await flush()
    expect(reopened.result.current.chips.map(each => each.id)).toEqual(['c3'])
  })

  it('lets pending intents go when the account switches or signs out', async () => {
    const bridge = bridgeWith([state(4, [chip(1)])], [new Error('offline')])
    const scope = chatChipsScopeKey(ACCOUNT, app.app, ROOM)
    const { result, rerender } = useChips({ bridge })
    await flush()

    act(() => result.current.dismiss(result.current.chips[0]!))
    await flush()
    expect(pendingChatChipDismissals(scope)).toHaveLength(1)

    const reads = bridge.botChips.mock.calls.length
    rerender({ bridge, accountKey: '@other:chat.example\u0000DEV2', app, roomId: ROOM, eligible: true, latestBotMessageId: undefined, now: () => now })
    await flush()
    expect(pendingChatChipDismissals(scope)).toEqual([])
    expect(bridge.botChips).toHaveBeenCalledTimes(reads + 1)

    rerender({ bridge, accountKey: '', app, roomId: ROOM, eligible: true, latestBotMessageId: undefined, now: () => now })
    await flush()
    expect(bridge.botChips).toHaveBeenCalledTimes(reads + 1)
  })

  it('fences a delayed in-flight GET against a confirmed dismissal so the chip cannot return', async () => {
    const delayedRead = deferred<AppBotChatChipsResponse>()
    const bridge: ChatChipsBridge & { botChips: ReturnType<typeof vi.fn>; botChipsDismiss: ReturnType<typeof vi.fn> } = {
      botChips: vi.fn()
        .mockResolvedValueOnce(state(4, [chip(1)]))
        .mockImplementationOnce(() => delayedRead.promise),
      botChipsDismiss: vi.fn().mockResolvedValueOnce({ kind: 'dismissed', revision: 5 })
    }
    const { result } = useChips({ bridge })
    await flush()
    expect(result.current.chips.map(each => each.id)).toEqual(['c1'])

    // Start a refresh GET while the user dismisses; POST confirms revision 5 BEFORE the GET resolves.
    act(() => result.current.refresh())
    act(() => result.current.dismiss(result.current.chips[0]!))
    await flush()
    expect(result.current.chips).toEqual([])
    expect(result.current.state?.revision).toBe(5)

    // Delayed GET arrives with stale revision 4 containing chip 1: MUST be ignored!
    delayedRead.resolve(state(4, [chip(1)]))
    await flush()
    expect(result.current.chips).toEqual([])
    expect(result.current.state?.revision).toBe(5)
  })

  it('reconciles a server not_dismissed (dismissed:false) response with a fresh read', async () => {
    const bridge = bridgeWith(
      [state(4, [chip(1)]), state(4, [chip(1)])],
      [{ kind: 'not_dismissed', revision: 4 }]
    )
    const scope = chatChipsScopeKey(ACCOUNT, app.app, ROOM)
    const { result } = useChips({ bridge })
    await flush()

    act(() => result.current.dismiss(result.current.chips[0]!))
    await flush()
    expect(pendingChatChipDismissals(scope)).toEqual([])
    expect(bridge.botChips).toHaveBeenCalledTimes(2)
    expect(result.current.chips.map(each => each.id)).toEqual(['c1'])
  })
})

describe('app-agnostic by construction', () => {
  it('names no app, slug or per-app branch in any chips source', () => {
    for (const file of [
      'shared/bot-api-chips.ts',
      'src/matrix/app-bots/chat-chips.ts',
      'src/matrix/app-bots/chat-chips-strip.tsx',
      'src/matrix/app-bots/chat-chips.css'
    ]) {
      const source = readFileSync(resolve(process.cwd(), file), 'utf8')

      expect(source, file).not.toMatch(/\b(moon|andy|skinexa|river|zephyr)\b/iu)
      expect(source, file).not.toMatch(/\.app\s*===\s*['"]/u)
      expect(source, file).not.toMatch(/app_id\s*===\s*['"]/u)
    }
  })
})
