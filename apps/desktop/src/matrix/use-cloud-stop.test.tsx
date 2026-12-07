import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { MatrixRoom, MatrixSnapshot } from '../../shared/matrix'

import type * as CloudStop from './cloud-stop'
import type { MatrixStopResult } from './cloud-stop'

const state = vi.hoisted(() => ({
  target: undefined as string | undefined,
  scheduled: undefined as { schedule: { job: string; execution: string } } | undefined,
  unanswered: { id: '$owner' } as { id: string } | null,
  run: undefined as undefined | (() => Promise<unknown>)
}))

vi.mock('./cloud-status', () => ({ cloudRoomAgent: () => ({}) }))
vi.mock('./no-reply-banner', () => ({ matrixUnansweredOwnerMessage: () => state.unanswered }))
vi.mock('./cloud-stop', async importOriginal => ({
  ...(await importOriginal<typeof CloudStop>()),
  matrixCloudStopTarget: () => state.target,
  matrixCloudStopScheduled: () => state.scheduled,
  executeMatrixStop: () => state.run?.()
}))

import { MATRIX_STOP_SETTLE_MS, useMatrixCloudStop } from './use-cloud-stop'

function deferred() {
  let settle!: (result: MatrixStopResult) => void
  let fail!: (error: Error) => void

  const promise = new Promise<MatrixStopResult>((resolve, reject) => {
    settle = resolve
    fail = reject
  })

  return { promise, settle, fail }
}

const room = { id: '!room:test', membership: 'join', agentPrincipal: 'agent' } as unknown as MatrixRoom
const other = { ...room, id: '!other:test' } as MatrixRoom

const snapshot = {
  agents: [{ principal: 'agent', userId: '@agent:test', runtime: 'hermes' }],
  localTurns: [],
  messages: []
} as unknown as MatrixSnapshot

function mount(target: string | undefined = '$owner') {
  state.target = target

  return renderHook(props => useMatrixCloudStop(props), {
    initialProps: { messages: [], room, snapshot, working: true } as Parameters<typeof useMatrixCloudStop>[0]
  })
}

function press(view: ReturnType<typeof mount>, request: ReturnType<typeof deferred>) {
  state.run = () => request.promise
  act(() => view.result.current.stop())
}

beforeEach(() => {
  state.target = undefined
  state.scheduled = undefined
  state.unanswered = { id: '$owner' }
  state.run = undefined
  ;(window as unknown as { atumMatrix: unknown }).atumMatrix = { cloudAgent: vi.fn() }
})

afterEach(() => {
  vi.useRealTimers()
})

describe('what the Stop control says after an owner Stop', () => {
  it('says Stopping while the request is out', () => {
    const view = mount()
    press(view, deferred())
    expect(view.result.current).toMatchObject({ stopping: true, refused: false, requested: true })
  })

  it.each([null, { id: '$queued' }])('clears a progress-only target after settlement with unanswered %j', unanswered => {
    state.unanswered = unanswered
    const view = mount('$from-progress')
    expect(view.result.current).toMatchObject({ shown: true, ready: true, target: '$from-progress' })

    state.target = undefined
    view.rerender({ messages: [], room, snapshot, working: false })
    expect(view.result.current).toMatchObject({ shown: false, ready: false })
  })

  it('settles as today once the agent confirms the turn stopped', async () => {
    const view = mount()
    const request = deferred()
    press(view, request)
    await act(async () => request.settle('stopped'))
    expect(view.result.current).toMatchObject({ stopping: false, refused: false, requested: true })
  })

  it('keeps saying Stopping, never stopped, until the final arrives', async () => {
    const view = mount()
    const request = deferred()
    press(view, request)
    await act(async () => request.settle('stopping'))
    expect(view.result.current).toMatchObject({ stopping: true, refused: false })

    // The turn's final clears the target this Stop named.
    state.target = undefined
    state.unanswered = null
    view.rerender({ messages: [], room, snapshot, working: false })
    expect(view.result.current.stopping).toBe(false)
    expect(view.result.current.refused).toBe(false)
  })

  it('settles quietly when no final arrives in a short while and the agent is no longer working', async () => {
    vi.useFakeTimers()
    const view = mount()
    const request = deferred()
    press(view, request)
    await act(async () => request.settle('stopping'))
    view.rerender({ messages: [], room, snapshot, working: false })
    act(() => vi.advanceTimersByTime(MATRIX_STOP_SETTLE_MS - 1))
    expect(view.result.current.stopping).toBe(true)
    act(() => vi.advanceTimersByTime(1))
    expect(view.result.current).toMatchObject({ stopping: false, refused: false, requested: true, ready: false })
  })

  it('re-arms Stop when the turn is still working after the wait, and a second press asks again', async () => {
    vi.useFakeTimers()
    const view = mount()
    const first = deferred()
    const run = vi.fn(() => first.promise)
    state.run = run
    act(() => view.result.current.stop())
    await act(async () => first.settle('stopping'))
    act(() => vi.advanceTimersByTime(MATRIX_STOP_SETTLE_MS - 1))
    expect(view.result.current).toMatchObject({ stopping: true, requested: true, ready: false })
    act(() => vi.advanceTimersByTime(1))
    expect(view.result.current).toMatchObject({ stopping: false, refused: false, requested: false, ready: true })

    const second = deferred()
    run.mockImplementation(() => second.promise)
    act(() => view.result.current.stop())
    expect(run).toHaveBeenCalledTimes(2)
    expect(view.result.current).toMatchObject({ stopping: true, requested: true, ready: false })
  })

  it('reads working when the wait ends, not when Stop was pressed', async () => {
    vi.useFakeTimers()
    const view = mount()
    view.rerender({ messages: [], room, snapshot, working: false })
    const request = deferred()
    press(view, request)
    await act(async () => request.settle('stopping'))
    // The typing signal comes back: the turn is still running.
    view.rerender({ messages: [], room, snapshot, working: true })
    act(() => vi.advanceTimersByTime(MATRIX_STOP_SETTLE_MS))
    expect(view.result.current).toMatchObject({ stopping: false, requested: false, ready: true })
  })

  it('never lets an old wait clobber a newer Stop on another turn', async () => {
    vi.useFakeTimers()
    const view = mount('$first')
    const first = deferred()
    press(view, first)
    await act(async () => first.settle('stopping'))
    act(() => vi.advanceTimersByTime(MATRIX_STOP_SETTLE_MS - 1))

    state.target = '$second'
    view.rerender({ messages: [], room, snapshot, working: true })
    const second = deferred()
    press(view, second)
    act(() => vi.advanceTimersByTime(1))
    expect(view.result.current).toMatchObject({ target: '$second', stopping: true, requested: true, ready: false })
  })

  it('shows the failure copy when Stop fails or gets no answer, and allows another try', async () => {
    const view = mount()
    const request = deferred()
    press(view, request)
    await act(async () => request.fail(new Error('matrix_host_stop_unconfirmed')))
    expect(view.result.current).toMatchObject({ stopping: false, refused: true, requested: false })
  })

  it('asks once per turn', () => {
    const view = mount()
    const run = vi.fn(() => deferred().promise)
    state.run = run
    act(() => view.result.current.stop())
    act(() => view.result.current.stop())
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('allows another attempt when the schedule interruption remains unconfirmed', async () => {
    vi.useFakeTimers()
    state.scheduled = { schedule: { job: 'routine', execution: 'fire-a' } }
    const view = mount(undefined)
    const request = deferred()
    press(view, request)
    await act(async () => request.settle('stopping'))
    expect(view.result.current).toMatchObject({ stopping: true, stopped: false, ready: false })
    act(() => vi.advanceTimersByTime(MATRIX_STOP_SETTLE_MS))
    expect(view.result.current).toMatchObject({ stopping: false, stopped: false, ready: true })
    const retry = deferred()
    press(view, retry)
    await act(async () => retry.settle('stopped'))
    expect(view.result.current).toMatchObject({ stopped: true, requested: true, ready: false })
  })

  it('scopes an interrupted receipt to its exact run even when the job is the same', async () => {
    state.scheduled = { schedule: { job: 'routine', execution: 'fire-a' } }
    const view = mount(undefined)
    const first = deferred()
    press(view, first)
    state.scheduled = { schedule: { job: 'routine', execution: 'fire-b' } }
    view.rerender({ messages: [], room, snapshot, working: true })
    await act(async () => first.settle('stopped'))
    expect(view.result.current).toMatchObject({ stopping: false, stopped: false, ready: true })
    const second = deferred()
    press(view, second)
    await act(async () => second.settle('settled'))
    expect(view.result.current).toMatchObject({ stopped: false, requested: true, ready: false })
  })

  it('forgets a Stopping state when the chat changes', async () => {
    const view = mount()
    const request = deferred()
    press(view, request)
    await act(async () => request.settle('stopping'))
    view.rerender({ messages: [], room: other, snapshot, working: true })
    expect(view.result.current.stopping).toBe(false)
  })

  it('releases the Stop button on a dead turn when Stop is refused, keeping the refusal notice until a new message or room change', async () => {
    state.unanswered = { id: '$dead' }
    const view = mount('$dead')
    // Typing expires: turn is dead (`working: false`), still held via latch / local turn.
    state.target = undefined
    view.rerender({ messages: [], room, snapshot, working: false })
    expect(view.result.current).toMatchObject({ shown: true, ready: true, target: '$dead' })

    const request = deferred()
    press(view, request)
    await act(async () => request.fail(new Error('matrix_host_stop_refused')))

    expect(view.result.current).toMatchObject({
      shown: false,
      ready: false,
      stopping: false,
      refused: true,
      dismissedEvents: ['$dead']
    })

    // Sending a new message clears the refusal notice while keeping the dead turn dismissed.
    view.rerender({
      messages: [
        {
          id: '$next',
          sender: '@owner:test',
          body: 'Try again',
          timestamp: 2,
          own: true,
          encrypted: true,
          decryptionFailed: false,
          pending: false,
          failed: false,
          attachment: false
        }
      ],
      room,
      snapshot,
      working: false
    })
    expect(view.result.current).toMatchObject({
      shown: false,
      refused: false,
      dismissedEvents: ['$dead']
    })
  })

  it('releases the Stop button immediately when a manual turn settles as finished', async () => {
    const view = mount('$done')
    const request = deferred()
    press(view, request)
    await act(async () => request.settle('settled'))

    expect(view.result.current).toMatchObject({
      shown: false,
      ready: false,
      stopping: false,
      refused: false,
      requested: true,
      dismissedEvents: ['$done']
    })
  })

  it('releases the Stop button when Stop confirms stopped and the turn is no longer working', async () => {
    const view = mount('$dead')
    view.rerender({ messages: [], room, snapshot, working: false })
    const request = deferred()
    press(view, request)
    await act(async () => request.settle('stopped'))

    expect(view.result.current).toMatchObject({
      shown: false,
      ready: false,
      stopping: false,
      refused: false,
      requested: true,
      dismissedEvents: ['$dead']
    })
  })

  it('releases the Stop button on refusal when only an optimistic handed-off cloud turn holds working=true', async () => {
    const handoffSnapshot = {
      ...snapshot,
      typing: [],
      localTurns: [
        {
          turnId: 'turn-1',
          roomId: room.id,
          text: 'Hello',
          createdAt: 1,
          state: 'handed_off',
          route: 'cloud',
          questionEventId: '$dead',
          synced: { question: true, answer: false }
        }
      ]
    } as unknown as MatrixSnapshot

    state.target = '$dead'
    const view = renderHook(props => useMatrixCloudStop(props), {
      initialProps: { messages: [], room, snapshot: handoffSnapshot, working: true } as Parameters<typeof useMatrixCloudStop>[0]
    })
    const request = deferred()
    press(view, request)
    await act(async () => request.fail(new Error('matrix_host_stop_refused')))

    expect(view.result.current).toMatchObject({
      shown: false,
      ready: false,
      refused: true,
      dismissedEvents: ['$dead']
    })
  })

  it('unblocks the composer when an unconfirmed Stop settles quietly after the wait', async () => {
    vi.useFakeTimers()
    const view = mount('$dead')
    const request = deferred()
    press(view, request)
    await act(async () => request.settle('stopping'))
    view.rerender({ messages: [], room, snapshot, working: false })
    act(() => vi.advanceTimersByTime(MATRIX_STOP_SETTLE_MS))
    expect(view.result.current).toMatchObject({
      shown: false,
      stopping: false,
      refused: false,
      requested: true,
      ready: false,
      dismissedEvents: ['$dead']
    })
  })
})
