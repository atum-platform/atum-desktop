import { afterEach, describe, expect, it, vi } from 'vitest'

import type { MatrixRoom, MatrixSnapshot } from '../../shared/matrix'
import { MATRIX_ASSISTANT_ROOM_TYPE } from '../../shared/matrix-assistant-room'

import { MatrixFirstRunWelcome } from './first-run-welcome'

const owner = { userId: '@minh:test', deviceId: 'MAC' }
const atum = { userId: '@atum:test', deviceId: 'ATUM' }

const chat = (dialogue?: MatrixRoom['dialogue']): MatrixRoom => ({
  id: '!first:test',
  name: 'Atum',
  membership: 'join',
  encrypted: true,
  assistant: true,
  roomType: MATRIX_ASSISTANT_ROOM_TYPE,
  participants: [
    { userId: owner.userId, membership: 'join' },
    { userId: atum.userId, membership: 'join' }
  ],
  ...(dialogue ? { dialogue } : {})
})

/** An account with no welcome record yet, as main publishes it after a complete sync. */
const unevaluated: MatrixSnapshot = {
  state: 'ready',
  identity: owner,
  assistant: atum,
  rooms: [],
  roomId: null,
  messages: [],
  error: null,
  firstRunMarker: 'unseen',
  firstRunWelcome: 'unseen',
  agents: [
    { principal: 'p-atum', userId: atum.userId, name: 'Atum', isDefault: true, ready: true, hermes: 'ready', atumModel: true }
  ]
}

function evaluator(write = vi.fn(async () => {})) {
  const lines: string[] = []
  let latest = unevaluated
  const flow = new MatrixFirstRunWelcome({ write, log: line => void lines.push(line), snapshot: () => latest })

  return { flow, write, lines, setLatest: (snapshot: MatrixSnapshot) => { latest = snapshot } }
}

afterEach(() => vi.useRealTimers())

describe("an account's welcome, evaluated once", () => {
  it('opens the welcome for a new account', () => {
    const { flow, write } = evaluator()

    flow.observe({ ...unevaluated, rooms: [chat('none')] })
    expect(write).toHaveBeenCalledExactlyOnceWith(owner, 'open')
  })

  it('writes done for an existing account, so its history never gets a welcome above it', () => {
    const { flow, write } = evaluator()

    // No folder answer and a week of chat: the cloud-first account from before the welcome existed.
    flow.observe({ ...unevaluated, rooms: [chat('started')] })
    expect(write).toHaveBeenCalledExactlyOnceWith(owner, 'done')
  })

  it('writes done for an account that already answered the folder offer', () => {
    const { flow, write } = evaluator()

    flow.observe({ ...unevaluated, firstRunMarker: 'answered' })
    expect(write).toHaveBeenCalledExactlyOnceWith(owner, 'done')
  })

  it('writes nothing while the verdict is unknown, and nothing for an account that has a record', () => {
    const { flow, write } = evaluator()

    // A chat whose loaded history cannot say; the marker not known yet; offline; no primary yet.
    flow.observe({ ...unevaluated, rooms: [chat()] })
    flow.observe({ ...unevaluated, firstRunMarker: 'unknown' })
    flow.observe({ ...unevaluated, state: 'offline' })
    flow.observe({ ...unevaluated, assistant: undefined })
    flow.observe({ ...unevaluated, firstRunWelcome: 'unknown' })

    for (const firstRunWelcome of ['open', 'done', 'dismissed'] as const) {
      flow.observe({ ...unevaluated, firstRunWelcome, rooms: [chat('started')] })
    }

    expect(write).not.toHaveBeenCalled()
  })

  it('is one write however many snapshots arrive while it is under way', async () => {
    let finish = () => {}

    const { flow, write } = evaluator(
      vi.fn(
        () =>
          new Promise<void>(resolve => {
            finish = resolve
          })
      )
    )

    flow.observe(unevaluated)
    flow.observe(unevaluated)
    flow.observe(unevaluated)
    expect(write).toHaveBeenCalledOnce()
    finish()
    await vi.waitFor(() => expect(write).toHaveBeenCalledOnce())
  })

  it('tries a failed write again only after a pause, and on to the same account', async () => {
    vi.useFakeTimers()
    const write = vi.fn(async () => Promise.reject(new Error('offline')))
    const { flow, lines } = evaluator(write)

    flow.observe(unevaluated)
    await vi.advanceTimersByTimeAsync(0)
    expect(lines[0]).toContain('could not be evaluated yet')

    flow.observe(unevaluated)
    expect(write).toHaveBeenCalledOnce()

    await vi.advanceTimersByTimeAsync(1_000)
    expect(write).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(4_999)
    expect(write).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(write).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(29_999)
    expect(write).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(1)
    expect(write).toHaveBeenCalledTimes(4)

    flow.reset()
  })

  it('retries a transient welcome write even when no further snapshot is published', async () => {
    vi.useFakeTimers()
    const attempt = vi.fn(async () => {})
    attempt.mockRejectedValueOnce(new Error('offline'))
    const flow = new MatrixFirstRunWelcome({
      write: attempt, log: () => {}, snapshot: () => unevaluated
    })

    flow.observe(unevaluated)
    await vi.advanceTimersByTimeAsync(999)
    expect(attempt).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(1)
    expect(attempt).toHaveBeenCalledTimes(2)
    expect(attempt).toHaveBeenLastCalledWith(owner, 'open')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(attempt).toHaveBeenCalledTimes(2)
  })

  it('forgets a failure and work under way when the account signs out', async () => {
    const write = vi.fn(async () => Promise.reject(new Error('offline')))
    const { flow, lines } = evaluator(write)

    flow.observe(unevaluated)
    await vi.waitFor(() => expect(lines.length).toBeGreaterThan(0))
    flow.reset()
    flow.observe(unevaluated)
    expect(write).toHaveBeenCalledTimes(2)
    flow.reset()
  })

  it.each([
    { name: 'a welcome recorded on another device', snapshot: { ...unevaluated, firstRunWelcome: 'done' as const } },
    { name: 'an offline account', snapshot: { ...unevaluated, state: 'offline' as const } },
    { name: 'a replaced account', snapshot: { ...unevaluated, identity: { ...owner, userId: '@other:test' } } }
  ])('uses the current snapshot and stops retrying for $name', async ({ snapshot }) => {
    vi.useFakeTimers()
    const write = vi.fn(async () => Promise.reject(new Error('offline')))
    const { flow, setLatest } = evaluator(write)

    flow.observe(unevaluated)
    await vi.advanceTimersByTimeAsync(0)
    setLatest(snapshot)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(write).toHaveBeenCalledOnce()
  })

  it('resumes a deferred retry when the owner comes back online', async () => {
    vi.useFakeTimers()
    const write = vi.fn(async () => {})
    write.mockRejectedValueOnce(new Error('offline'))
    const { flow, setLatest } = evaluator(write)
    flow.observe(unevaluated)
    setLatest({ ...unevaluated, state: 'offline' })
    await vi.advanceTimersByTimeAsync(1_000)
    expect(write).toHaveBeenCalledOnce()

    setLatest(unevaluated)
    flow.observe(unevaluated)
    expect(write).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(write).toHaveBeenCalledTimes(2)
  })

  it('leaves a new evaluation alone when an old write finishes after sign-out', async () => {
    vi.useFakeTimers()
    let rejectOld!: (error: Error) => void
    const write = vi.fn(async () => {})
    write.mockImplementationOnce(() => new Promise<void>((_, reject) => { rejectOld = reject }))
    const { flow, lines } = evaluator(write)

    flow.observe(unevaluated)
    flow.reset()
    flow.observe(unevaluated)
    rejectOld(new Error('superseded'))
    await vi.advanceTimersByTimeAsync(30_000)

    expect(write).toHaveBeenCalledTimes(2)
    expect(lines).toEqual(['[Matrix] first run: the welcome is open for a new account'])
  })

  it('logs the verdict without anything from the account’s chats', async () => {
    const { flow, lines } = evaluator()

    flow.observe({ ...unevaluated, rooms: [chat('started')] })
    await vi.waitFor(() => expect(lines.length).toBe(1))
    expect(lines[0]).toMatch(/not offered: the account already exists/)
    expect(lines[0]).not.toContain(owner.userId)
  })
})
