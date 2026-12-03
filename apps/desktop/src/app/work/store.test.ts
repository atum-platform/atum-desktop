import { afterEach, describe, expect, it, vi } from 'vitest'

import type { MatrixWorkBridge, MatrixWorkProjection } from '../../../shared/matrix-work'

import { $work, $workActive, connectWorkBridge, resetWorkStoreForTests, setWorkActive, workOnRail, workPlansSettled } from './store'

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

afterEach(() => resetWorkStoreForTests())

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
})
