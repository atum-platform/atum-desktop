import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import * as controller from './first-run-controller'
import {
  $firstRunAsk,
  FIRST_RUN_GREETING_RETRY_MS,
  firstRunAskOpen,
  firstRunHoldsNotices,
  recordFirstRunConnectedGates,
  resetFirstRunAsk,
  runFirstRunAutoPass,
  settleFirstRunAsk,
  useFirstRunGreetingPhase
} from './first-run-controller'

afterEach(() => {
  vi.useRealTimers()
  resetFirstRunAsk()
})

describe('the first chat’s welcome', () => {
  it('asks once more after the wait, then goes quiet; Try again asks again', () => {
    vi.useFakeTimers()
    const resend = vi.fn(async () => {})
    const { result } = renderHook(() => useFirstRunGreetingPhase({ resend, waiting: true }))

    expect(result.current.phase).toBe('pending')
    act(() => void vi.advanceTimersByTime(FIRST_RUN_GREETING_RETRY_MS - 1))
    expect(resend).not.toHaveBeenCalled()
    act(() => void vi.advanceTimersByTime(1))
    expect(result.current.phase).toBe('retrying')
    expect(resend).toHaveBeenCalledOnce()
    act(() => void vi.advanceTimersByTime(FIRST_RUN_GREETING_RETRY_MS))
    expect(result.current.phase).toBe('quiet')
    act(() => void vi.advanceTimersByTime(FIRST_RUN_GREETING_RETRY_MS * 5))
    expect(resend).toHaveBeenCalledOnce()

    act(() => result.current.tryAgain())
    expect(result.current.phase).toBe('retrying')
    expect(resend).toHaveBeenCalledTimes(2)
  })

  it('does not count while no request is out, and goes quiet without a resend route', () => {
    vi.useFakeTimers()
    const idle = renderHook(() => useFirstRunGreetingPhase({ waiting: false }))

    act(() => void vi.advanceTimersByTime(FIRST_RUN_GREETING_RETRY_MS * 3))
    expect(idle.result.current.phase).toBe('pending')

    const noRoute = renderHook(() => useFirstRunGreetingPhase({ waiting: true }))

    act(() => void vi.advanceTimersByTime(FIRST_RUN_GREETING_RETRY_MS))
    expect(noRoute.result.current.phase).toBe('quiet')
  })

  it('holds other first-chat notices while the welcome is pending, the list has open rows, or the ask is still open', () => {
    expect(firstRunHoldsNotices({ firstRunHere: true, listOpen: false })).toBe(true)
    expect(firstRunHoldsNotices({ firstRunHere: false, listOpen: true })).toBe(true)
    expect(firstRunHoldsNotices({ firstRunHere: false, listOpen: false, askOpen: true })).toBe(true)
    expect(firstRunHoldsNotices({ firstRunHere: false, listOpen: false, askOpen: false })).toBe(false)
    expect(firstRunHoldsNotices({ firstRunHere: false, listOpen: false })).toBe(false)
  })
})

describe('the minute-one row (owner decision B2)', () => {
  it('has no multi-step Sure cascade, runner registry or runner wait any more', () => {
    for (const gone of ['FIRST_RUN_SURE_ORDER', 'FIRST_RUN_RUNNER_WAIT_MS', 'runFirstRunSure', 'registerFirstRunAskRunner', 'firstRunStage']) {
      expect(controller).not.toHaveProperty(gone)
    }
  })

  it('is open until answered: Connect Google settles it done, Not now later, and only once', () => {
    expect(firstRunAskOpen($firstRunAsk.get())).toBe(true)
    settleFirstRunAsk('later')
    expect($firstRunAsk.get().phase).toBe('later')
    settleFirstRunAsk('done')
    expect($firstRunAsk.get().phase).toBe('later')
    expect(firstRunAskOpen($firstRunAsk.get())).toBe(false)

    resetFirstRunAsk()
    settleFirstRunAsk('done')
    expect($firstRunAsk.get().phase).toBe('done')
  })

  it('runs the prompt-free pass once and respects Not now when Google becomes ready later', async () => {
    const connect = vi.fn(async () => {})
    await runFirstRunAutoPass(() => false, connect)
    await runFirstRunAutoPass(() => false, connect)
    settleFirstRunAsk('later')
    await runFirstRunAutoPass(() => true, connect)
    expect(connect).toHaveBeenCalledExactlyOnceWith(false)
  })

  it('runs late Google once if it becomes ready during the initial pass', async () => {
    let ready = false
    let finish!: () => void
    const initial = new Promise<void>(resolve => { finish = resolve })
    const connect = vi.fn(async (onlyGoogle: boolean) => {
      if (!onlyGoogle) {await initial}
    })

    const pass = runFirstRunAutoPass(() => ready, connect)
    ready = true
    finish()
    await pass

    expect(connect.mock.calls).toEqual([[false], [true]])
    expect($firstRunAsk.get()).toMatchObject({ phase: 'ask', autoPass: 'done' })
  })

  it('records connected gates without duplicates across phases and clears them on resetFirstRunAsk', () => {
    recordFirstRunConnectedGates(['team_spaces', 'folders'])
    recordFirstRunConnectedGates(['folders', 'messages'])
    settleFirstRunAsk('done')
    expect($firstRunAsk.get()).toMatchObject({ phase: 'done', connectedGates: ['team_spaces', 'folders', 'messages'] })

    resetFirstRunAsk()
    expect($firstRunAsk.get().connectedGates).toEqual([])
  })

  it('an auto pass that outlives its account never touches the next account’s row', async () => {
    let finish!: () => void
    const pass = runFirstRunAutoPass(() => false, () => new Promise<void>(resolve => { finish = resolve }))
    resetFirstRunAsk()
    finish()
    await pass

    expect($firstRunAsk.get()).toMatchObject({ phase: 'ask', autoPass: 'new' })
  })
})
