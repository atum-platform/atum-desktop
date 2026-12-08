import { describe, expect, it, vi } from 'vitest'

import { InFlightReadCoalescer, type InFlightReadScope } from './in-flight-read-coalescer'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void

  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })

  return { promise, resolve, reject }
}

const SCOPE_A_GEN1: InFlightReadScope = { sessionKey: 'https://server-a.test|owner-a', generation: 1 }
const SCOPE_A_GEN2: InFlightReadScope = { sessionKey: 'https://server-a.test|owner-a', generation: 2 }
const SCOPE_B_GEN1: InFlightReadScope = { sessionKey: 'https://server-a.test|owner-b', generation: 1 }
const SCOPE_SERVER2_GEN1: InFlightReadScope = { sessionKey: 'https://server-b.test|owner-a', generation: 1 }

describe('InFlightReadCoalescer', () => {
  it('coalesces N concurrent reads for the same (key, sessionKey, generation) and removes the slot after settlement', async () => {
    const coalescer = new InFlightReadCoalescer()
    const first = deferred<string>()
    const second = deferred<string>()
    let calls = 0

    const load = vi.fn((_signal: AbortSignal) => {
      calls += 1

      return calls === 1 ? first.promise : second.promise
    })

    const waiters = Array.from({ length: 5 }, () =>
      coalescer.run('enrollments', SCOPE_A_GEN1, new AbortController().signal, load)
    )

    expect(load).toHaveBeenCalledTimes(1)
    first.resolve('batch-1')
    await expect(Promise.all(waiters)).resolves.toEqual(['batch-1', 'batch-1', 'batch-1', 'batch-1', 'batch-1'])

    // Zero TTL caching: the very next sequential read hits the loader again.
    const next = coalescer.run('enrollments', SCOPE_A_GEN1, new AbortController().signal, load)
    expect(load).toHaveBeenCalledTimes(2)
    second.resolve('batch-2')
    await expect(next).resolves.toBe('batch-2')
  })

  it('never shares in-flight promises across servers, accounts, generations, keys, or null scope', async () => {
    const coalescer = new InFlightReadCoalescer()
    const pending: Array<ReturnType<typeof deferred<string>>> = []

    const load = vi.fn((_signal: AbortSignal) => {
      const d = deferred<string>()
      pending.push(d)

      return d.promise
    })

    const p1 = coalescer.run('k1', SCOPE_A_GEN1, new AbortController().signal, load)
    const p2 = coalescer.run('k1', SCOPE_A_GEN2, new AbortController().signal, load)
    const p3 = coalescer.run('k1', SCOPE_B_GEN1, new AbortController().signal, load)
    const p4 = coalescer.run('k1', SCOPE_SERVER2_GEN1, new AbortController().signal, load)
    const p5 = coalescer.run('k2', SCOPE_A_GEN1, new AbortController().signal, load)
    const p6 = coalescer.run('k1', null, new AbortController().signal, load)
    const p7 = coalescer.run('k1', null, new AbortController().signal, load)

    expect(load).toHaveBeenCalledTimes(7)

    pending.forEach((d, index) => d.resolve(`v-${index + 1}`))
    await expect(Promise.all([p1, p2, p3, p4, p5, p6, p7])).resolves.toEqual([
      'v-1',
      'v-2',
      'v-3',
      'v-4',
      'v-5',
      'v-6',
      'v-7'
    ])
  })

  it('isolates peer aborts and aborts the shared request only when all waiters abort', async () => {
    const coalescer = new InFlightReadCoalescer()
    const d1 = deferred<string>()
    let sharedSignal1!: AbortSignal

    const abortA = new AbortController()
    const abortB = new AbortController()

    const waiterA = coalescer.run('k', SCOPE_A_GEN1, abortA.signal, signal => {
      sharedSignal1 = signal

      return d1.promise
    })

    const waiterB = coalescer.run('k', SCOPE_A_GEN1, abortB.signal, () => {
      throw new Error('should coalesce')
    })

    const reasonA = new DOMException('waiter A aborted', 'AbortError')
    abortA.abort(reasonA)

    await expect(waiterA).rejects.toBe(reasonA)
    expect(sharedSignal1.aborted).toBe(false)

    d1.resolve('ok-for-B')
    await expect(waiterB).resolves.toBe('ok-for-B')

    // Now test aborting ALL waiters: underlying shared AbortSignal aborts when ref-count hits 0.
    const d2 = deferred<string>()
    let sharedSignal2!: AbortSignal

    const abortC = new AbortController()
    const abortD = new AbortController()

    const waiterC = coalescer.run('k', SCOPE_A_GEN1, abortC.signal, signal => {
      sharedSignal2 = signal

      return d2.promise
    })

    const waiterD = coalescer.run('k', SCOPE_A_GEN1, abortD.signal, () => {
      throw new Error('should coalesce')
    })

    abortC.abort(new DOMException('C', 'AbortError'))
    await expect(waiterC).rejects.toMatchObject({ name: 'AbortError' })
    expect(sharedSignal2.aborted).toBe(false)

    abortD.abort(new DOMException('D', 'AbortError'))
    await expect(waiterD).rejects.toMatchObject({ name: 'AbortError' })
    expect(sharedSignal2.aborted).toBe(true)

    // Rejecting the abandoned underlying promise does not cause an unhandled rejection, and a new read starts fresh.
    d2.reject(new Error('late network abort'))
    await Promise.resolve()

    const loadFresh = vi.fn(async () => 'fresh-after-abort')
    await expect(coalescer.run('k', SCOPE_A_GEN1, new AbortController().signal, loadFresh)).resolves.toBe(
      'fresh-after-abort'
    )
    expect(loadFresh).toHaveBeenCalledTimes(1)
  })

  it('rejects an already-aborted caller immediately without disturbing an active shared request', async () => {
    const coalescer = new InFlightReadCoalescer()
    const d = deferred<string>()
    let sharedSignal!: AbortSignal

    const active = coalescer.run('k', SCOPE_A_GEN1, new AbortController().signal, signal => {
      sharedSignal = signal

      return d.promise
    })

    const already = new AbortController()
    already.abort(new DOMException('pre-aborted', 'AbortError'))

    await expect(
      coalescer.run('k', SCOPE_A_GEN1, already.signal, () => {
        throw new Error('should not start')
      })
    ).rejects.toMatchObject({ name: 'AbortError' })

    expect(sharedSignal.aborted).toBe(false)
    d.resolve('still-live')
    await expect(active).resolves.toBe('still-live')
  })

  it('invalidates active in-flight slots on generation bump or scope change even if the loader ignores abort', async () => {
    const coalescer = new InFlightReadCoalescer()
    const stale = deferred<string>()
    const fresh = deferred<string>()
    let staleSignal!: AbortSignal
    let staleCurrent!: () => boolean

    const preMutation = coalescer.run('k', SCOPE_A_GEN1, new AbortController().signal, (signal, isCurrent) => {
      staleSignal = signal
      staleCurrent = isCurrent

      return stale.promise
    })

    expect(staleCurrent()).toBe(true)
    coalescer.invalidate('k')

    expect(staleSignal.aborted).toBe(true)
    expect(staleCurrent()).toBe(false)
    await expect(preMutation).rejects.toMatchObject({ name: 'AbortError' })

    // Post-mutation caller starts a brand new request immediately.
    const postMutation = coalescer.run('k', SCOPE_A_GEN1, new AbortController().signal, () => fresh.promise)

    // Even if the stale promise resolves now, it cannot affect the post-mutation caller.
    stale.resolve('stale-value')
    fresh.resolve('fresh-value')
    await expect(postMutation).resolves.toBe('fresh-value')

    // syncScope aborts slots belonging to a previous scope.
    const oldScopeReq = deferred<string>()
    let oldScopeSignal!: AbortSignal

    const oldWaiter = coalescer.run('k', SCOPE_A_GEN1, new AbortController().signal, signal => {
      oldScopeSignal = signal

      return oldScopeReq.promise
    })

    coalescer.syncScope(SCOPE_B_GEN1)
    expect(oldScopeSignal.aborted).toBe(true)
    await expect(oldWaiter).rejects.toMatchObject({ name: 'AbortError' })
    oldScopeReq.resolve('late-old-account')
  })

  it('cleans up the slot on error/rejection so the next read retries cleanly', async () => {
    const coalescer = new InFlightReadCoalescer()
    const failing = deferred<string>()

    const w1 = coalescer.run('k', SCOPE_A_GEN1, new AbortController().signal, () => failing.promise)

    const w2 = coalescer.run('k', SCOPE_A_GEN1, new AbortController().signal, () => {
      throw new Error('should coalesce')
    })

    failing.reject(new Error('transient_503'))
    await expect(w1).rejects.toThrow('transient_503')
    await expect(w2).rejects.toThrow('transient_503')

    const retry = vi.fn(async () => 'recovered')
    await expect(coalescer.run('k', SCOPE_A_GEN1, new AbortController().signal, retry)).resolves.toBe('recovered')
    expect(retry).toHaveBeenCalledTimes(1)
  })
})
