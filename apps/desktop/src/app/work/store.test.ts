import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { bindFirstRunAccount } from '@/app/connections/first-run-store'

import type { MatrixWorkBridge, MatrixWorkProjection } from '../../../shared/matrix-work'

import {
  $work,
  $workActive,
  $workBootstrapRevision,
  connectWorkBridge,
  resetWorkStoreForTests,
  setWorkActive,
  useWorkPlanAvailabilitySettled,
  useWorkPlansSettled,
  WORK_PLAN_AVAILABILITY_WAIT_MS,
  WORK_PLANS_GRACE_MS,
  workOnRail,
  workPlanAvailabilitySettled,
  workPlansSettled
} from './store'

const READY: MatrixWorkProjection = { view: 'ready', protons: 'ok' }

function bridge(read: () => Promise<MatrixWorkProjection | null>) {
  let listener: ((projection: MatrixWorkProjection | null) => void) | undefined
  const unsubscribe = vi.fn()

  const value = {
    read: vi.fn(read),
    subscribe: vi.fn((next: (projection: MatrixWorkProjection | null) => void) => {
      listener = next

      return unsubscribe
    })
  } as unknown as MatrixWorkBridge

  return { value, unsubscribe, emit: (projection: MatrixWorkProjection | null) => listener?.(projection) }
}

afterEach(() => {
  bindFirstRunAccount(null)
  resetWorkStoreForTests()
  vi.useRealTimers()
})

describe('the Work store', () => {
  it('has no Work, and so no rail entry, without a bridge', () => {
    connectWorkBridge(undefined)

    expect($work.get()).toBeNull()
    expect(workOnRail($work.get())).toBe(false)
  })

  it('treats a read that fails as no Work on this build', async () => {
    connectWorkBridge(bridge(async () => Promise.reject(new Error('No handler registered'))).value)
    await vi.waitFor(() => expect($work.get()).toBeNull())
  })

  it('follows main and stops following on disconnect', async () => {
    const work = bridge(async () => READY)
    const disconnect = connectWorkBridge(work.value)

    await vi.waitFor(() => expect($work.get()).toEqual(READY))
    expect(workOnRail($work.get())).toBe(true)
    work.emit({ ...READY, view: 'off' })
    expect($work.get()?.view).toBe('off')

    disconnect()
    expect(work.unsubscribe).toHaveBeenCalled()
    work.emit(null)
    expect($work.get()?.view).toBe('off')
  })

  it.each(['old snapshot', 'failure'])('keeps a provider update ahead of a late initial %s', async outcome => {
    const work = bridge(async () => {
      if (outcome === 'failure') {throw new Error('unavailable')}
      return { ...READY, view: 'starting' }
    })
    const disconnect = connectWorkBridge(work.value)
    const ready = { ...READY, plansReady: true, planStatusRevision: 2 }
    work.emit(ready)
    await Promise.resolve()
    expect($work.get()).toBe(ready)
    disconnect()
  })

  it('closes the band when the page closes', () => {
    setWorkActive(true)
    setWorkActive(false)

    expect($workActive.get()).toBe(false)
  })

  it('holds plan facts back only while a Work known to be starting has not heard from its providers', () => {
    const at = (view: MatrixWorkProjection['view'], plansReady?: boolean): MatrixWorkProjection => ({
      view, protons: 'ok', ...(plansReady === undefined ? {} : { plansReady })
    })

    expect(workPlansSettled(undefined)).toBe(true)
    expect(workPlansSettled(null)).toBe(true)
    expect(workPlansSettled(at('starting', false))).toBe(false)
    expect(workPlansSettled(at('ready', false))).toBe(false)
    expect(workPlansSettled(at('ready', true))).toBe(true)
    expect(workPlansSettled(at('off', false))).toBe(true)
    expect(workPlansSettled(at('unavailable', false))).toBe(true)
    // An older main without the field: the ready view settles it.
    expect(workPlansSettled(at('starting'))).toBe(false)
    expect(workPlansSettled(at('ready'))).toBe(true)
  })

  it('keeps plan availability pending through Work\'s first publication attempt, not a fixed time (P0 2026-12-10)', () => {
    expect(workPlanAvailabilitySettled({ ...READY, plansReady: true, publicationPending: true })).toBe(false)
    expect(workPlanAvailabilitySettled({ ...READY, plansReady: true })).toBe(true)
    expect(workPlanAvailabilitySettled({ ...READY, view: 'starting', plansReady: false })).toBe(false)
    expect(workPlanAvailabilitySettled({ ...READY, view: 'unavailable', publicationPending: true })).toBe(true)
    expect(workPlanAvailabilitySettled({ ...READY, view: 'off', publicationPending: true })).toBe(true)
    expect(workPlanAvailabilitySettled(null)).toBe(true)
  })

  it('bounds the availability wait at 120 s, re-reading when it runs out, apart from the 4 s names grace', () => {
    vi.useFakeTimers()
    expect(WORK_PLAN_AVAILABILITY_WAIT_MS).toBe(120_000)
    $work.set({ ...READY, plansReady: true, publicationPending: true })
    const names = renderHook(useWorkPlansSettled)
    const availability = renderHook(useWorkPlanAvailabilitySettled)
    const revision = $workBootstrapRevision.get()

    act(() => void vi.advanceTimersByTime(62_000))
    expect(names.result.current).toBe(true)
    expect(availability.result.current).toBe(false)

    act(() => void vi.advanceTimersByTime(WORK_PLAN_AVAILABILITY_WAIT_MS - 62_000))
    expect(availability.result.current).toBe(true)
    expect($workBootstrapRevision.get()).toBe(revision + 1)
  })

  it('(R3) clears the bounded wait when availability settles on its own: no second re-read at 120 s', () => {
    vi.useFakeTimers()
    $work.set({ ...READY, plansReady: true, publicationPending: true })
    renderHook(useWorkPlanAvailabilitySettled)
    const revision = $workBootstrapRevision.get()

    act(() => $work.set({ ...READY, plansReady: true }))
    expect($workBootstrapRevision.get()).toBe(revision + 1)

    act(() => void vi.advanceTimersByTime(WORK_PLAN_AVAILABILITY_WAIT_MS))
    expect($workBootstrapRevision.get()).toBe(revision + 1)
  })

  it('settles the moment the publication attempt settles, and re-reads; a later Work restart waits afresh', () => {
    vi.useFakeTimers()
    $work.set({ ...READY, plansReady: true, publicationPending: true })
    const { result } = renderHook(useWorkPlanAvailabilitySettled)
    const revision = $workBootstrapRevision.get()

    act(() => $work.set({ ...READY, plansReady: true }))
    expect(result.current).toBe(true)
    expect($workBootstrapRevision.get()).toBe(revision + 1)

    // Work starts again in the same window: the wait is not inherited as already over.
    act(() => $work.set({ ...READY, view: 'starting', plansReady: false }))
    expect(result.current).toBe(false)
    act(() => void vi.advanceTimersByTime(WORK_PLAN_AVAILABILITY_WAIT_MS - 1))
    expect(result.current).toBe(false)
  })

  it('clears the old clock on account change, even when the next Work is still starting', () => {
    vi.useFakeTimers()
    bindFirstRunAccount('@first:test')
    $work.set({ ...READY, view: 'starting', plansReady: false })
    const { result } = renderHook(useWorkPlansSettled)

    act(() => {
      vi.advanceTimersByTime(WORK_PLANS_GRACE_MS - 1)
      bindFirstRunAccount('@second:test')
    })
    act(() => void vi.advanceTimersByTime(1))
    expect(result.current).toBe(false)

    act(() => void vi.advanceTimersByTime(WORK_PLANS_GRACE_MS - 1))
    expect(result.current).toBe(true)

    act(() => bindFirstRunAccount('@third:test'))
    expect(result.current).toBe(false)
  })

  it('caps first-ever cold grace at 4 s and subscribes to main->renderer bootstrap-updated push invalidation', () => {
    expect(WORK_PLANS_GRACE_MS).toBe(4_000)

    let onBootstrap: ((event: { revision: number; reason: 'bootstrap' }) => void) | undefined
    const unsubscribeBootstrap = vi.fn()
    const base = bridge(async () => READY)
    const workBridge = {
      ...base.value,
      onBootstrapUpdated: vi.fn((listener: (event: { revision: number; reason: 'bootstrap' }) => void) => {
        onBootstrap = listener

        return unsubscribeBootstrap
      })
    } as unknown as MatrixWorkBridge

    const disconnect = connectWorkBridge(workBridge)
    expect($workBootstrapRevision.get()).toBe(0)
    onBootstrap?.({ revision: 3, reason: 'bootstrap' })
    expect($workBootstrapRevision.get()).toBe(1)

    disconnect()
    expect(unsubscribeBootstrap).toHaveBeenCalledOnce()
  })
})
