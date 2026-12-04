import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $firstRunPick, resetFirstRunForTests, setFirstRunAutoEnabled, settleFirstRunPickForTests } from '@/app/connections/first-run-store'
import { $work, resetWorkStoreForTests } from '@/app/work/store'

import type { MatrixMessage, MatrixRoom } from '../../shared/matrix'
import { WORK_STARTUP_PLAN_READY_WAIT_MS, WORK_STARTUP_PLAN_WAIT_MS } from '../../shared/matrix-work'

import {
  $firstRunGreetingFailed,
  $firstRunGreetingSent,
  firstRunGreetingSeed,
  firstRunGreetingSent,
  isFirstRunGreetingSeed,
  resetFirstRunGreetingForTests,
  sendFirstRunGreeting,
  withoutFirstRunGreetingSeed
} from './first-run-greeting'
import { FIRST_RUN_GREETING_WAIT_MS, FirstRunGreetingSender } from './first-run-greeting-sender'

function message(id: string, over: Partial<MatrixMessage> = {}): MatrixMessage {
  return {
    id,
    sender: '@owner:test',
    body: '',
    timestamp: 1,
    own: true,
    encrypted: true,
    decryptionFailed: false,
    pending: false,
    failed: false,
    attachment: false,
    ...over
  } as MatrixMessage
}

beforeEach(() => {
  resetWorkStoreForTests()
  $work.set(null)
  resetFirstRunForTests()
  resetFirstRunGreetingForTests()
  window.localStorage.clear()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('first-run greeting intent', () => {
  it('builds the seed per the backend contract (locale, one-line name of at most 80 characters)', () => {
    expect(firstRunGreetingSeed('vi', 'Minh')).toBe('io.atum.first-run.greeting/1 vi Minh')
    expect(firstRunGreetingSeed('ja')).toBe('io.atum.first-run.greeting/1 en')
    const long = firstRunGreetingSeed('en', `An\nNguyen ${'x'.repeat(200)}`)
    expect(long.startsWith('io.atum.first-run.greeting/1 en An Nguyen ')).toBe(true)
    expect(isFirstRunGreetingSeed(long)).toBe(true)
    expect(isFirstRunGreetingSeed('io.atum.first-run.greeting/1 fr')).toBe(false)
    expect(isFirstRunGreetingSeed('hello')).toBe(false)
  })

  it('hides the owner’s seed from the chat and the chat list, and names the assistant’s answer', () => {
    const seed = 'io.atum.first-run.greeting/1 en An'
    const rooms = [{ id: '!a', name: 'Atum', membership: 'join', preview: { own: true, kind: 'text', text: seed, at: 1 } } as MatrixRoom]

    const view = withoutFirstRunGreetingSeed({
      rooms,
      assistant: { userId: '@atum:test', deviceId: 'agent' },
      messages: [message('$seed', { body: seed }), message('$reply', { own: false, sender: '@atum:test', body: 'Hi An.' })]
    })

    expect(view.messages.map(each => each.id)).toEqual(['$reply'])
    expect(view.rooms[0]?.preview).toBeUndefined()
    expect(view.firstRunGreetingReplyId).toBe('$reply')

    // Someone else's message that merely looks like a seed is not hidden; nothing to hide keeps the same object.
    const plain = { rooms: [], messages: [message('$x', { own: false, body: seed })] }
    expect(withoutFirstRunGreetingSeed(plain)).toBe(plain)
  })

  it('identifies the default assistant’s direct welcome through a retry and intervening messages', () => {
    const seed = firstRunGreetingSeed('en')
    const sender = '@atum:test'

    const view = withoutFirstRunGreetingSeed({
      rooms: [],
      agents: [{ principal: 'default', userId: sender, isDefault: true, ready: true, hermes: 'ready', atumModel: true, answering: 'cloud' }],
      messages: [
        message('$seed', { body: seed }),
        message('$status', { own: false, sender, notice: true, body: 'Starting up' }),
        message('$unrelated', { own: false, sender, body: 'An earlier update.' }),
        message('$retry', { body: seed }),
        message('$other', { own: false, sender: '@other:test', replyTo: '$retry', body: 'Hello' }),
        message('$welcome', { own: false, sender, replyTo: '$retry', body: 'Welcome to Atum.' })
      ]
    })

    expect(view.firstRunGreetingReplyId).toBe('$welcome')
    expect(view.messages.map(each => each.id)).toEqual(['$status', '$unrelated', '$other', '$welcome'])
  })

  it('leaves the welcome pending when the only other events are notices or unrelated replies', () => {
    const seed = firstRunGreetingSeed('en')
    const assistant = { userId: '@atum:test', deviceId: 'agent' }

    const view = withoutFirstRunGreetingSeed({
      rooms: [],
      assistant,
      messages: [
        message('$seed', { body: seed }),
        message('$notice', { own: false, sender: assistant.userId, notice: true, replyTo: '$seed', body: 'Starting up' }),
        message('$other-thread', { own: false, sender: assistant.userId, replyTo: '$older', body: 'An answer to an earlier turn.' }),
        message('$other', { own: false, sender: '@other:test', replyTo: '$seed', body: 'Welcome!' })
      ]
    })

    expect(view.firstRunGreetingReplyId).toBeUndefined()
  })

  it('sends once per room, and lets the next launch retry after a failed send', async () => {
    const send = vi.fn(async () => undefined)

    expect(await sendFirstRunGreeting('!a', 'io.atum.first-run.greeting/1 en', send)).toBe('sent')
    expect(await sendFirstRunGreeting('!a', 'io.atum.first-run.greeting/1 en', send)).toBe('skipped')
    expect(send).toHaveBeenCalledTimes(1)
    expect(firstRunGreetingSent('!a')).toBe(true)

    const failing = vi.fn(async () => Promise.reject(new Error('offline')))
    expect(await sendFirstRunGreeting('!b', 'io.atum.first-run.greeting/1 vi', failing)).toBe('failed')
    expect(firstRunGreetingSent('!b')).toBe(false)
    expect(await sendFirstRunGreeting('!b', 'io.atum.first-run.greeting/1 vi', send)).toBe('skipped')
    expect(await sendFirstRunGreeting('!b', 'io.atum.first-run.greeting/1 vi', send, true)).toBe('sent')
    expect(firstRunGreetingSent('!b')).toBe(true)
  })

  it('keeps the marker when an earlier send fails after its retry succeeds', async () => {
    const seed = firstRunGreetingSeed('en')
    let fail!: (error: Error) => void
    const initial = sendFirstRunGreeting('!overlap', seed, () => new Promise((_, reject) => { fail = reject }))
    expect(await sendFirstRunGreeting('!overlap', seed, async () => {}, true)).toBe('sent')
    fail(new Error('reply lost'))
    expect(await initial).toBe('failed')
    expect(firstRunGreetingSent('!overlap')).toBe(true)
  })

  it('publishes sent rooms reactively in $firstRunGreetingSent while in-flight and clears on failure or reset', async () => {
    const seed = firstRunGreetingSeed('en')
    const events: boolean[] = []
    const stop = $firstRunGreetingSent.listen(rooms => events.push(rooms.has('!hang')))

    let rejectSend!: (error: Error) => void
    const pending = sendFirstRunGreeting('!hang', seed, () => new Promise((_, reject) => { rejectSend = reject }))

    expect($firstRunGreetingSent.get().has('!hang')).toBe(true)
    expect(firstRunGreetingSent('!hang')).toBe(true)
    expect(events).toEqual([true])

    rejectSend(new Error('timeout'))
    expect(await pending).toBe('failed')
    expect($firstRunGreetingFailed.get().has('!hang')).toBe(true)
    expect($firstRunGreetingSent.get().has('!hang')).toBe(false)
    expect(firstRunGreetingSent('!hang')).toBe(false)
    expect(events).toEqual([true, false])

    expect(await sendFirstRunGreeting('!hang', seed, async () => {}, true)).toBe('sent')
    expect($firstRunGreetingSent.get().has('!hang')).toBe(true)

    resetFirstRunGreetingForTests()
    expect($firstRunGreetingSent.get().size).toBe(0)
    stop()
  })

  it('waits for the launch pick, then sends once even across re-renders', async () => {
    const send = vi.fn(async () => undefined)
    const view = render(<FirstRunGreetingSender roomId="!a" seed="io.atum.first-run.greeting/1 en" send={send} />)

    expect(send).not.toHaveBeenCalled()
    await act(async () => {
      settleFirstRunPickForTests({ kind: 'plan', plan: 'claude', model: 'claude-sonnet-5-5' })
    })
    view.rerender(<FirstRunGreetingSender roomId="!a" seed="io.atum.first-run.greeting/1 en" send={send} />)
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith('io.atum.first-run.greeting/1 en')
  })

  it('holds the welcome for the current Work decision after a prior fallback', async () => {
    vi.useFakeTimers()
    const send = vi.fn(async () => {})
    settleFirstRunPickForTests({ kind: 'atum' })
    $work.set({ view: 'starting', plansReady: false, planStatusRevision: 1, protons: 'ok' })
    render(<FirstRunGreetingSender roomId="!work:local" seed="io.atum.first-run.greeting/1 en" send={send} />)

    await vi.advanceTimersByTimeAsync(FIRST_RUN_GREETING_WAIT_MS)
    expect(send).not.toHaveBeenCalled()
    await act(async () => { $work.set({ view: 'ready', plansReady: true, planStatusRevision: 2, protons: 'ok' }) })
    expect(send).not.toHaveBeenCalled()
    await act(async () => { settleFirstRunPickForTests({ kind: 'plan', plan: 'codex', model: 'gpt-6.2-sol' }) })
    expect(send).toHaveBeenCalledOnce()
  })

  it('allows one fallback when Work starts late and exhausts its startup wait', async () => {
    vi.useFakeTimers()
    const send = vi.fn(async () => {})
    render(<FirstRunGreetingSender roomId="!late-work:local" seed="io.atum.first-run.greeting/1 en" send={send} />)

    await vi.advanceTimersByTimeAsync(100)
    $work.set({ view: 'starting', plansReady: false, protons: 'ok' })
    await vi.advanceTimersByTimeAsync(WORK_STARTUP_PLAN_WAIT_MS - 101)
    expect(send).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(send).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(WORK_STARTUP_PLAN_WAIT_MS)
    expect(send).toHaveBeenCalledOnce()
  })

  it('keeps a pre-enrollment fallback pending until the current Work plan settles', async () => {
    vi.useFakeTimers()

    try {
      const send = vi.fn(async () => {})
      const props = { roomId: '!enrolling:local', seed: firstRunGreetingSeed('en'), send }
      $work.set(null)
      settleFirstRunPickForTests({ kind: 'atum' })
      const view = render(<FirstRunGreetingSender {...props} enrollmentPending />)
      expect(send).not.toHaveBeenCalled()

      // The pending snapshot covers both enrollment and the gap before Work attaches.
      await vi.advanceTimersByTimeAsync(FIRST_RUN_GREETING_WAIT_MS + 100)
      expect(send).not.toHaveBeenCalled()
      await act(async () => {$work.set({ view: 'starting', plansReady: false, protons: 'ok' })})
      view.rerender(<FirstRunGreetingSender {...props} />)
      await act(async () => {$work.set({ view: 'ready', plansReady: true, planStatusRevision: 1, protons: 'ok' })})
      expect(send).not.toHaveBeenCalled()
      await act(async () => {settleFirstRunPickForTests({ kind: 'plan', plan: 'codex', model: 'gpt-6.2-sol' })})
      expect(send).toHaveBeenCalledOnce()
    } finally {vi.useRealTimers()}
  })

  it('waits for the first bridge read even when a free pick already settled', async () => {
    vi.useFakeTimers()

    try {
      const send = vi.fn(async () => {})
      $work.set(undefined)
      settleFirstRunPickForTests({ kind: 'atum' })
      render(<FirstRunGreetingSender roomId="!unread:local" seed={firstRunGreetingSeed('en')} send={send} />)
      await vi.advanceTimersByTimeAsync(1_000)
      expect(send).not.toHaveBeenCalled()

      act(() => $work.set({ view: 'ready', plansReady: true, protons: 'ok' }))
      expect(send).not.toHaveBeenCalled()
      act(() => settleFirstRunPickForTests({ kind: 'plan', plan: 'codex', model: 'gpt-6.2-sol' }))
      expect(send).toHaveBeenCalledOnce()
    } finally {vi.useRealTimers()}
  })

  it.each([true, false])('updates the pending enrollment deadline without restarting it (clears: %s)', async clears => {
    vi.useFakeTimers()

    try {
      const send = vi.fn(async () => {})
      const props = { roomId: '!pending-transition:local', seed: firstRunGreetingSeed('en'), send }
      const view = render(<FirstRunGreetingSender {...props} />)
      await vi.advanceTimersByTimeAsync(1_000)
      view.rerender(<FirstRunGreetingSender {...props} enrollmentPending />)
      act(() => settleFirstRunPickForTests({ kind: 'atum' }))
      await vi.advanceTimersByTimeAsync(WORK_STARTUP_PLAN_WAIT_MS - 1_001)
      expect(send).not.toHaveBeenCalled()

      if (clears) {view.rerender(<FirstRunGreetingSender {...props} />)}
      else {await vi.advanceTimersByTimeAsync(1)}
      expect(send).toHaveBeenCalledOnce()
    } finally {vi.useRealTimers()}
  })

  it('keeps the existing Work deadline when device enrollment never finishes', async () => {
    vi.useFakeTimers()
    const send = vi.fn(async () => {})
    $work.set(null)
    settleFirstRunPickForTests({ kind: 'atum' })
    render(<FirstRunGreetingSender enrollmentPending roomId="!device-offline:local" seed={firstRunGreetingSeed('en')} send={send} />)
    await vi.advanceTimersByTimeAsync(WORK_STARTUP_PLAN_WAIT_MS - 1)
    expect(send).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(send).toHaveBeenCalledOnce()
  })

  it('sends immediately when the route cannot use a cloud plan', async () => {
    vi.useFakeTimers()
    const send = vi.fn(async () => {})
    render(<FirstRunGreetingSender roomId="!local" seed="io.atum.first-run.greeting/1 en" send={send} waitingFor="nothing" />)

    expect(send).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(FIRST_RUN_GREETING_WAIT_MS)
    expect(send).toHaveBeenCalledOnce()
  })

  it('waits for a starting local runtime even if cloud picking is off', () => {
    vi.useFakeTimers()
    setFirstRunAutoEnabled(false)
    const props = { roomId: '!starting', seed: 'io.atum.first-run.greeting/1 en', send: vi.fn(async () => {}) }
    const view = render(<FirstRunGreetingSender {...props} waitingFor="local-runtime" />)
    expect(props.send).not.toHaveBeenCalled()
    view.rerender(<FirstRunGreetingSender {...props} waitingFor="nothing" />)
    expect(props.send).toHaveBeenCalledOnce()
  })

  it.each([true, false])('sends during enrollment when automatic selection is disabled (initially enabled: %s)', async enabled => {
    vi.useFakeTimers()
    setFirstRunAutoEnabled(enabled)
    const send = vi.fn(async () => {})
    render(<FirstRunGreetingSender enrollmentPending roomId="!manual" seed="io.atum.first-run.greeting/1 en" send={send} />)

    if (enabled) {
      expect(send).not.toHaveBeenCalled()
      act(() => setFirstRunAutoEnabled(false))
    }

    expect(send).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(FIRST_RUN_GREETING_WAIT_MS)
    expect(send).toHaveBeenCalledOnce()
  })

  it('goes anyway after a short wait when the pick is slow', async () => {
    vi.useFakeTimers()
    const send = vi.fn(async () => undefined)
    render(<FirstRunGreetingSender roomId="!c" seed="io.atum.first-run.greeting/1 en" send={send} />)

    await act(async () => {
      vi.advanceTimersByTime(FIRST_RUN_GREETING_WAIT_MS)
    })
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('waits past 15 seconds for a paid plan when Work pairs at 12 seconds', async () => {
    vi.useFakeTimers()
    const starting = { view: 'starting', plansReady: false, protons: 'ok' } as const
    const probing = { ...starting, view: 'ready' } as const
    const paid = { kind: 'plan', plan: 'codex', model: 'gpt-6.2-sol' } as const
    $work.set(starting)
    const routed = vi.fn()
    const seed = firstRunGreetingSeed('en')
    render(<FirstRunGreetingSender roomId="!paid:local" seed={seed} send={async body => routed(body, $firstRunPick.get())} />)
    settleFirstRunPickForTests({ kind: 'atum' })

    await vi.advanceTimersByTimeAsync(12_000)
    act(() => $work.set(probing))
    await vi.advanceTimersByTimeAsync(7_000)
    expect(routed).not.toHaveBeenCalled()

    act(() => $work.set({ ...probing, plansReady: true, planStatusRevision: 1 }))
    expect(routed).not.toHaveBeenCalled()
    act(() => settleFirstRunPickForTests(paid))
    expect(routed).toHaveBeenCalledExactlyOnceWith(seed, paid)
    await vi.advanceTimersByTimeAsync(WORK_STARTUP_PLAN_READY_WAIT_MS)
    expect(routed).toHaveBeenCalledOnce()
  })

  it.each([
    { state: 'starting', deadline: WORK_STARTUP_PLAN_WAIT_MS },
    { state: 'ready', deadline: WORK_STARTUP_PLAN_READY_WAIT_MS }
  ])('sends once at the fixed deadline when Work stays $state', async ({ state, deadline }) => {
    vi.useFakeTimers()
    const starting = { view: 'starting', plansReady: false, protons: 'ok' } as const
    const probing = { ...starting, view: 'ready' } as const
    $work.set(starting)
    const send = vi.fn(async () => {})
    const seed = firstRunGreetingSeed('en')
    render(<FirstRunGreetingSender roomId="!stalled:local" seed={seed} send={send} />)

    await vi.advanceTimersByTimeAsync(12_000)
    if (state === 'ready') {act(() => $work.set(probing))}
    await vi.advanceTimersByTimeAsync(deadline - 12_001)
    act(() => $work.set({ ...$work.get()!, planStatusRevision: 1 }))
    expect(send).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(send).toHaveBeenCalledExactlyOnceWith(seed)
    await vi.advanceTimersByTimeAsync(WORK_STARTUP_PLAN_READY_WAIT_MS)
    expect(send).toHaveBeenCalledOnce()
  })
})
