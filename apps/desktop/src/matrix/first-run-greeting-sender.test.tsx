import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { $firstRunPick, resetFirstRunForTests, settleFirstRunPickForTests } from '@/app/connections/first-run-store'
import { $work, resetWorkStoreForTests } from '@/app/work/store'

import { WORK_STARTUP_PLAN_READY_WAIT_MS, WORK_STARTUP_PLAN_WAIT_MS } from '../../shared/matrix-work'

import { firstRunGreetingSeed, resetFirstRunGreetingForTests } from './first-run-greeting'
import { FirstRunGreetingSender } from './first-run-greeting-sender'

const starting = { view: 'starting', plansReady: false, protons: 'ok' } as const
const probing = { ...starting, view: 'ready' } as const

beforeEach(() => {
  vi.useFakeTimers()
  resetWorkStoreForTests()
  resetFirstRunForTests()
  resetFirstRunGreetingForTests()
  window.localStorage.clear()
  $work.set(starting)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it('waits past 15 seconds for a paid plan when Work pairs at 12 seconds', async () => {
  const paid = { kind: 'plan', plan: 'codex', model: 'gpt-6.2-sol' } as const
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
