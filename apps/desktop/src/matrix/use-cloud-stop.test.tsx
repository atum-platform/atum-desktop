import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { MatrixMessage, MatrixRoom, MatrixSnapshot } from '../../shared/matrix'

import type * as CloudStop from './cloud-stop'
import type { MatrixStopResult } from './cloud-stop'
import type * as NoReplyPredicate from './no-reply-predicate'

const state = vi.hoisted(() => ({
  target: undefined as string | undefined,
  scheduled: undefined as { schedule: { job: string; execution: string } } | undefined,
  unanswered: { id: '$owner' } as { id: string } | null,
  useRealTargeting: false,
  run: undefined as undefined | (() => Promise<unknown>)
}))

vi.mock('./cloud-status', () => ({ cloudRoomAgent: () => ({}) }))
vi.mock('./no-reply-predicate', async importOriginal => {
  const actual = await importOriginal<typeof NoReplyPredicate>()
  return {
    ...actual,
    matrixUnansweredOwnerMessage: (...args: Parameters<typeof NoReplyPredicate.matrixUnansweredOwnerMessage>) =>
      state.useRealTargeting ? actual.matrixUnansweredOwnerMessage(...args) : state.unanswered
  }
})
vi.mock('./cloud-stop', async importOriginal => {
  const actual = await importOriginal<typeof CloudStop>()
  return {
    ...actual,
    matrixCloudStopTarget: (...args: Parameters<typeof CloudStop.matrixCloudStopTarget>) =>
      state.useRealTargeting ? actual.matrixCloudStopTarget(...args) : state.target,
    matrixCloudStopScheduled: () => state.scheduled,
    executeMatrixStop: () => state.run?.()
  }
})

import { useMatrixCloudStop } from './use-cloud-stop'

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
  state.useRealTargeting = false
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

  // M-G3: S2's immediate `m.typing: false` ends the turn's working state; no client timer waits.
  // A legacy typing signal lapses (~30 s) while the turn still runs: that is not the turn's end.
  it('drops Stopping on a lapsed typing signal but keeps Stop retryable on the same unanswered turn', async () => {
    vi.useFakeTimers()
    const view = mount()
    const first = deferred()
    const run = vi.fn(() => first.promise)
    state.run = run
    act(() => view.result.current.stop())
    await act(async () => first.settle('stopping'))
    expect(view.result.current.stopping).toBe(true)

    view.rerender({ messages: [], room, snapshot, working: false })
    expect(view.result.current).toMatchObject({
      shown: true, stopping: false, refused: false, requested: false, ready: true, target: '$owner', dismissedEvents: []
    })
    expect(vi.getTimerCount()).toBe(0)

    view.rerender({ messages: [], room, snapshot, working: true })
    expect(view.result.current).toMatchObject({ shown: true, stopping: false, ready: true, target: '$owner' })

    const second = deferred()
    run.mockImplementation(() => second.promise)
    act(() => view.result.current.stop())
    expect(run).toHaveBeenCalledTimes(2)
    expect(view.result.current).toMatchObject({ stopping: true, requested: true, ready: false })
  })

  // S2 replies directly with the settled notice when there was no progress line to edit, and
  // `m.typing: false` can land on the update before it.
  it('settles the same turn when S2\'s settled reply lands after typing already dropped', async () => {
    state.useRealTargeting = true

    const question: MatrixMessage = {
      id: '$active', sender: '@owner:test', body: 'Keep working', timestamp: 1, own: true,
      encrypted: true, decryptionFailed: false, pending: false, failed: false, attachment: false
    }

    const view = renderHook(props => useMatrixCloudStop(props), {
      initialProps: { messages: [question], room, snapshot: { ...snapshot, messages: [question] }, working: true } as Parameters<typeof useMatrixCloudStop>[0]
    })

    expect(view.result.current).toMatchObject({ shown: true, ready: true, target: '$active', awaiting: true })

    const request = deferred()
    press(view, request)
    await act(async () => request.settle('stopping'))
    view.rerender({ messages: [question], room, snapshot: { ...snapshot, messages: [question] }, working: false })
    expect(view.result.current).toMatchObject({
      shown: true, stopping: false, requested: false, ready: true, target: '$active', dismissedEvents: []
    })

    const settled: MatrixMessage = {
      ...question, id: '$settled', sender: '@agent:test', own: false, notice: true, body: ' ', timestamp: 2, replyTo: '$active',
      progress: { profile: 'atum.agent-turns/1.3', scope: 'owner_private', phase: 'settled', kind: 'settled', revision: 1 }
    }

    view.rerender({ messages: [question, settled], room, snapshot: { ...snapshot, messages: [question, settled] }, working: false })
    expect(view.result.current).toMatchObject({ shown: false, stopping: false, refused: false, dismissedEvents: ['$active'], awaiting: false })
  })

  it('settles at once when the host answers nothing_running, without a banner', async () => {
    const view = mount()
    const request = deferred()
    press(view, request)
    await act(async () => request.settle('settled'))
    expect(view.result.current).toMatchObject({
      shown: false, stopping: false, refused: false, stopped: false, ready: false, dismissedEvents: ['$owner']
    })
  })

  // `stop_requested` is retryable at the host: a second press sends a fresh request.
  it('keeps an unconfirmed Stop pressable while the turn works, and a second press asks again', async () => {
    const view = mount()
    const first = deferred()
    const run = vi.fn(() => first.promise)
    state.run = run
    act(() => view.result.current.stop())
    expect(view.result.current).toMatchObject({ stopping: true, requested: true, ready: false })
    await act(async () => first.settle('stopping'))
    expect(view.result.current).toMatchObject({ stopping: true, refused: false, requested: false, ready: true })

    const second = deferred()
    run.mockImplementation(() => second.promise)
    act(() => view.result.current.stop())
    expect(run).toHaveBeenCalledTimes(2)
    expect(view.result.current).toMatchObject({ stopping: true, requested: true, ready: false })
    await act(async () => second.settle('stopped'))
    expect(view.result.current).toMatchObject({ stopping: false, refused: false, requested: true, ready: false })
  })

  it('reads working when the answer arrives, not when Stop was pressed', async () => {
    const view = mount()
    view.rerender({ messages: [], room, snapshot, working: false })
    const request = deferred()
    press(view, request)
    // The typing signal comes back before the answer: the turn is still running.
    view.rerender({ messages: [], room, snapshot, working: true })
    await act(async () => request.settle('stopping'))
    expect(view.result.current).toMatchObject({ shown: true, stopping: true, requested: false, ready: true })
  })

  it('never lets an older press clobber a newer Stop on another turn', async () => {
    const view = mount('$first')
    const first = deferred()
    press(view, first)

    state.target = '$second'
    view.rerender({ messages: [], room, snapshot, working: true })
    const second = deferred()
    press(view, second)
    await act(async () => first.settle('stopped'))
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

  it('allows another attempt at once when the schedule interruption remains unconfirmed', async () => {
    state.scheduled = { schedule: { job: 'routine', execution: 'fire-a' } }
    const view = mount(undefined)
    const request = deferred()
    press(view, request)
    await act(async () => request.settle('stopping'))
    expect(view.result.current).toMatchObject({ stopping: true, stopped: false, ready: true })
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

  it('keeps an unconfirmed Stop on a quiet unanswered turn until a retry settles it', async () => {
    const view = mount('$dead')
    const request = deferred()
    press(view, request)
    await act(async () => request.settle('stopping'))
    view.rerender({ messages: [], room, snapshot, working: false })
    expect(view.result.current).toMatchObject({ shown: true, stopping: false, ready: true, dismissedEvents: [] })

    // The retry finds nothing running (`nothing_running`): the composer is free again.
    const retry = deferred()
    press(view, retry)
    await act(async () => retry.settle('settled'))
    expect(view.result.current).toMatchObject({
      shown: false,
      stopping: false,
      refused: false,
      requested: true,
      ready: false,
      dismissedEvents: ['$dead']
    })
  })

  it('keeps Stop shown and ready on transient refusal when a confirmed owner-private progress line is live after typing expires', async () => {
    state.useRealTargeting = true
    const messages: MatrixMessage[] = [
      {
        id: '$active',
        sender: '@owner:test',
        body: 'Keep working',
        timestamp: 1,
        own: true,
        encrypted: true,
        decryptionFailed: false,
        pending: false,
        failed: false,
        attachment: false
      },
      {
        id: '$progress',
        sender: '@agent:test',
        body: 'Still working · 2 minutes',
        timestamp: 2,
        own: false,
        notice: true,
        replyTo: '$active',
        encrypted: true,
        decryptionFailed: false,
        pending: false,
        failed: false,
        attachment: false,
        progress: {
          profile: 'atum.agent-turns/1.3',
          scope: 'owner_private',
          phase: 'working',
          kind: 'heartbeat',
          revision: 1
        }
      }
    ]
    const view = renderHook(props => useMatrixCloudStop(props), {
      initialProps: {
        messages,
        room,
        snapshot: { ...snapshot, typing: [], messages },
        working: false
      } as Parameters<typeof useMatrixCloudStop>[0]
    })

    expect(view.result.current).toMatchObject({ shown: true, ready: true, target: '$active' })

    const request = deferred()
    press(view, request)
    await act(async () => request.fail(new Error('matrix_host_stop_refused')))

    expect(view.result.current).toMatchObject({
      shown: true,
      ready: true,
      stopping: false,
      refused: true,
      target: '$active',
      dismissedEvents: []
    })
  })

  it('keeps Stop pressable while a confirmed progress line is live, then settles on the settled marker', async () => {
    state.useRealTargeting = true
    const messages: MatrixMessage[] = [
      {
        id: '$active',
        sender: '@owner:test',
        body: 'Keep working',
        timestamp: 1,
        own: true,
        encrypted: true,
        decryptionFailed: false,
        pending: false,
        failed: false,
        attachment: false
      },
      {
        id: '$progress',
        sender: '@agent:test',
        body: 'Still working · 2 minutes',
        timestamp: 2,
        own: false,
        notice: true,
        replyTo: '$active',
        encrypted: true,
        decryptionFailed: false,
        pending: false,
        failed: false,
        attachment: false,
        progress: {
          profile: 'atum.agent-turns/1.3',
          scope: 'owner_private',
          phase: 'working',
          kind: 'heartbeat',
          revision: 1
        }
      }
    ]
    const view = renderHook(props => useMatrixCloudStop(props), {
      initialProps: {
        messages,
        room,
        snapshot: { ...snapshot, typing: [], messages },
        working: false
      } as Parameters<typeof useMatrixCloudStop>[0]
    })

    const request = deferred()
    press(view, request)
    await act(async () => request.settle('stopping'))
    expect(view.result.current).toMatchObject({
      shown: true, stopping: true, requested: false, refused: false, ready: true, target: '$active', dismissedEvents: []
    })

    // S2's immediate terminal edit: `io.atum.progress` settled (agent-turns/1.3, owner_private).
    const settled: MatrixMessage[] = [
      messages[0]!,
      { ...messages[1]!, body: ' ', progress: { ...messages[1]!.progress!, phase: 'settled', kind: 'settled', revision: 2 } }
    ]

    view.rerender({ messages: settled, room, snapshot: { ...snapshot, typing: [], messages: settled }, working: false })
    expect(view.result.current).toMatchObject({
      shown: false, stopping: false, refused: false, dismissedEvents: ['$active']
    })
  })

  it('dismisses two stale handed-off turns in sequence without cycling back to the first', async () => {
    state.useRealTargeting = true
    const messages: MatrixMessage[] = [
      {
        id: '$stale-a',
        sender: '@owner:test',
        body: 'First stale turn',
        timestamp: 1,
        own: true,
        turn: 'turn-a',
        encrypted: true,
        decryptionFailed: false,
        pending: false,
        failed: false,
        attachment: false
      },
      {
        id: '$stale-b',
        sender: '@owner:test',
        body: 'Second stale turn',
        timestamp: 2,
        own: true,
        turn: 'turn-b',
        encrypted: true,
        decryptionFailed: false,
        pending: false,
        failed: false,
        attachment: false
      }
    ]
    const staleSnapshot = {
      ...snapshot,
      typing: [],
      messages,
      localTurns: [
        {
          turnId: 'turn-a',
          roomId: room.id,
          text: 'First stale turn',
          createdAt: 1,
          state: 'handed_off',
          route: 'cloud',
          questionEventId: '$stale-a',
          synced: { question: true, answer: false }
        },
        {
          turnId: 'turn-b',
          roomId: room.id,
          text: 'Second stale turn',
          createdAt: 2,
          state: 'handed_off',
          route: 'cloud',
          questionEventId: '$stale-b',
          synced: { question: true, answer: false }
        }
      ]
    } as unknown as MatrixSnapshot

    const view = renderHook(props => useMatrixCloudStop(props), {
      initialProps: { messages, room, snapshot: staleSnapshot, working: true } as Parameters<typeof useMatrixCloudStop>[0]
    })

    expect(view.result.current).toMatchObject({ shown: true, ready: true, target: '$stale-a' })

    const first = deferred()
    press(view, first)
    await act(async () => first.fail(new Error('matrix_host_stop_refused')))

    expect(view.result.current).toMatchObject({
      shown: true,
      ready: true,
      target: '$stale-b',
      dismissedEvents: ['$stale-a']
    })

    const second = deferred()
    press(view, second)
    await act(async () => second.fail(new Error('matrix_host_stop_refused')))

    expect(view.result.current).toMatchObject({
      shown: false,
      ready: false,
      stopping: false,
      refused: true,
      dismissedEvents: ['$stale-a', '$stale-b']
    })
    expect(view.result.current.target).toBeUndefined()
  })

  it('never resurrects a dismissed dead turn when a follow-up arrives with active typing', async () => {
    state.useRealTargeting = true
    const turnA: MatrixMessage = {
      id: '$dead-a',
      sender: '@owner:test',
      body: 'Old dead turn',
      timestamp: 1,
      own: true,
      turn: 'turn-a',
      encrypted: true,
      decryptionFailed: false,
      pending: false,
      failed: false,
      attachment: false
    }
    const deadSnapshot = {
      ...snapshot,
      typing: [],
      messages: [turnA],
      localTurns: [
        {
          turnId: 'turn-a',
          roomId: room.id,
          text: 'Old dead turn',
          createdAt: 1,
          state: 'handed_off',
          route: 'cloud',
          questionEventId: '$dead-a',
          notice: 'home_quiet',
          synced: { question: true, answer: false }
        }
      ]
    } as unknown as MatrixSnapshot

    const view = renderHook(props => useMatrixCloudStop(props), {
      initialProps: {
        messages: [turnA],
        room,
        snapshot: deadSnapshot,
        working: false
      } as Parameters<typeof useMatrixCloudStop>[0]
    })

    expect(view.result.current).toMatchObject({ shown: true, ready: true, target: '$dead-a' })

    const request = deferred()
    press(view, request)
    await act(async () => request.fail(new Error('matrix_host_stop_refused')))

    expect(view.result.current).toMatchObject({
      shown: false,
      ready: false,
      refused: true,
      dismissedEvents: ['$dead-a']
    })

    const turnB: MatrixMessage = {
      id: '$follow-up-b',
      sender: '@owner:test',
      body: 'New question',
      timestamp: 2,
      own: true,
      turn: 'turn-b',
      encrypted: true,
      decryptionFailed: false,
      pending: false,
      failed: false,
      attachment: false
    }
    const followUpMessages = [turnA, turnB]
    const followUpSnapshot = {
      ...deadSnapshot,
      typing: ['@agent:test'],
      messages: followUpMessages,
      localTurns: [
        ...deadSnapshot.localTurns!,
        {
          turnId: 'turn-b',
          roomId: room.id,
          text: 'New question',
          createdAt: 2,
          state: 'handed_off',
          route: 'cloud',
          questionEventId: '$follow-up-b',
          synced: { question: true, answer: false }
        }
      ]
    } as unknown as MatrixSnapshot

    view.rerender({
      messages: followUpMessages,
      room,
      snapshot: followUpSnapshot,
      working: true
    })

    expect(view.result.current).toMatchObject({
      shown: true,
      ready: true,
      refused: false,
      target: '$follow-up-b',
      dismissedEvents: ['$dead-a']
    })
  })

  it('releases Stop and records dismissal once typing and progress clear after a live refusal', async () => {
    state.useRealTargeting = true
    const turnA: MatrixMessage = {
      id: '$live-then-dead',
      sender: '@owner:test',
      body: 'Long turn that later died silently',
      timestamp: 1,
      own: true,
      turn: 'turn-live',
      encrypted: true,
      decryptionFailed: false,
      pending: false,
      failed: false,
      attachment: false
    }
    const liveProgress: MatrixMessage = {
      id: '$progress-live',
      sender: '@agent:test',
      body: 'Working…',
      timestamp: 2,
      own: false,
      encrypted: true,
      decryptionFailed: false,
      pending: false,
      failed: false,
      attachment: false,
      replyTo: '$live-then-dead',
      progress: { scope: 'owner_private', phase: 'thinking' }
    } as unknown as MatrixMessage
    const liveMessages = [turnA, liveProgress]
    const liveSnapshot = {
      ...snapshot,
      typing: ['@agent:test'],
      messages: liveMessages,
      localTurns: [
        {
          turnId: 'turn-live',
          roomId: room.id,
          text: 'Long turn that later died silently',
          createdAt: 1,
          state: 'handed_off',
          route: 'cloud',
          questionEventId: '$live-then-dead',
          synced: { question: true, answer: false }
        }
      ]
    } as unknown as MatrixSnapshot

    const view = renderHook(props => useMatrixCloudStop(props), {
      initialProps: {
        messages: liveMessages,
        room,
        snapshot: liveSnapshot,
        working: true
      } as Parameters<typeof useMatrixCloudStop>[0]
    })

    // Stop is refused while the turn is genuinely live (typing + confirmed progress).
    const request = deferred()
    press(view, request)
    await act(async () => request.fail(new Error('matrix_host_stop_refused')))

    expect(view.result.current).toMatchObject({
      shown: true,
      ready: true,
      refused: true,
      target: '$live-then-dead',
      dismissedEvents: []
    })

    // Later, typing expires and the progress line disappears (dead handed-off turn remains).
    const deadMessages = [turnA]
    const deadSnapshot = {
      ...liveSnapshot,
      typing: [],
      messages: deadMessages
    } as unknown as MatrixSnapshot

    view.rerender({
      messages: deadMessages,
      room,
      snapshot: deadSnapshot,
      working: false
    })

    expect(view.result.current).toMatchObject({
      shown: false,
      ready: false,
      refused: true,
      dismissedEvents: ['$live-then-dead']
    })
  })
})
