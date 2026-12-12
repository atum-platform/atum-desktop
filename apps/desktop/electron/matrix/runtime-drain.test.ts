import { describe, expect, it, vi } from 'vitest'

import { drainMatrixRuntimes, matrixShutdownCause } from './runtime-drain'

function agent(room = true) {
  let finish!: () => void
  const pending = new Promise<void>(resolve => {
    finish = resolve
  })
  const value = {
    operation: false,
    invocation: room ? { abort: new AbortController(), roomId: '!room:test', pending } : { abort: new AbortController(), pending },
    lease: { drain: vi.fn(() => true), release: vi.fn(async () => {}) },
    listener: { drainAndStop: vi.fn() }
  }

  return { value, finish }
}

describe('runtime drain', () => {
  it('drains and awaits one admitted room turn before quit teardown', async () => {
    const f = agent()
    let settled = false
    const draining = drainMatrixRuntimes([f.value], { holdOperations: true, reason: 'cancelled' })
    void draining.then(() => {
      settled = true
    })

    expect(f.value.operation).toBe(true)
    expect(f.value.listener.drainAndStop).toHaveBeenCalledWith('cancelled')
    expect(f.value.lease.drain).toHaveBeenCalledOnce()
    expect(f.value.lease.release).not.toHaveBeenCalled()
    await Promise.resolve()
    expect(settled).toBe(false)
    f.finish()
    await expect(draining).resolves.toMatchObject({ timedOut: false })
    expect(settled).toBe(true)
  })

  it('releases an idle or setup-only lease without awaiting it', async () => {
    const f = agent(false)
    await expect(drainMatrixRuntimes([f.value], { holdOperations: true, reason: 'cancelled' })).resolves.toMatchObject({
      timedOut: false
    })
    expect(f.value.operation).toBe(true)
    expect(f.value.listener.drainAndStop).toHaveBeenCalledWith('cancelled')
    expect(f.value.lease.drain).not.toHaveBeenCalled()
    expect(f.value.lease.release).toHaveBeenCalledOnce()
  })

  it('contains a rejected admitted turn while every runtime still drains', async () => {
    const good = agent()
    const rejected = {
      ...agent().value,
      invocation: { abort: new AbortController(), roomId: '!other:test', pending: Promise.reject(new Error('turn failed')) }
    }
    const draining = drainMatrixRuntimes([good.value, rejected], {
      holdOperations: true,
      reason: 'cancelled'
    })
    good.finish()
    await expect(draining).resolves.toMatchObject({ timedOut: false })
    expect(rejected.lease.drain).toHaveBeenCalledOnce()
  })

  it('bounds quit drain and aborts the admitted slot into normal settlement', async () => {
    vi.useFakeTimers()
    const f = agent()

    try {
      const draining = drainMatrixRuntimes([f.value], {
        holdOperations: true,
        reason: 'cancelled',
        timeoutMs: 100
      })
      await vi.advanceTimersByTimeAsync(100)
      await expect(draining).resolves.toMatchObject({ timedOut: true })
      expect(f.value.invocation.abort.signal.aborted).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('contains one broken runtime and still drains the rest', async () => {
    const broken = agent(false).value
    const healthy = agent(false).value
    broken.listener.drainAndStop.mockImplementation(() => {
      throw new Error('retired')
    })
    broken.lease.release.mockImplementation(() => {
      throw new Error('broken lease')
    })
    await expect(
      drainMatrixRuntimes([broken, healthy], { holdOperations: true, reason: 'cancelled' })
    ).resolves.toMatchObject({ timedOut: false })
    expect(healthy.listener.drainAndStop).toHaveBeenCalledOnce()
    expect(healthy.lease.release).toHaveBeenCalledOnce()
  })
})

describe('update shutdown safety (judged after abort and teardown)', () => {
  const clean = [['sdk', { status: 'fulfilled', value: undefined }]] as const

  it('a turn that crosses the drain deadline, then settles after the abort, still updates on a clean shutdown', async () => {
    vi.useFakeTimers()
    const f = agent()
    f.value.invocation.abort.signal.addEventListener('abort', () => setTimeout(() => f.finish(), 50))

    try {
      const draining = drainMatrixRuntimes([f.value], { holdOperations: true, reason: 'cancelled', timeoutMs: 100 })
      await vi.advanceTimersByTimeAsync(100)
      const drained = await draining
      expect(drained.timedOut).toBe(true)
      const judged = matrixShutdownCause(drained, clean, 1_000)
      await vi.advanceTimersByTimeAsync(50)
      await expect(judged).resolves.toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not update when an aborted turn never settles', async () => {
    vi.useFakeTimers()
    const f = agent()

    try {
      const draining = drainMatrixRuntimes([f.value], { holdOperations: true, reason: 'cancelled', timeoutMs: 100 })
      await vi.advanceTimersByTimeAsync(100)
      const judged = matrixShutdownCause(await draining, clean, 1_000)
      await vi.advanceTimersByTimeAsync(1_000)
      // Named, so the next launch says why the update didn't install.
      await expect(judged).resolves.toBe('turn')
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not update when a service failed to stop, even if every turn drained in time', async () => {
    const f = agent()
    const draining = drainMatrixRuntimes([f.value], { holdOperations: true, reason: 'cancelled', timeoutMs: 100 })
    f.finish()
    const drained = await draining
    expect(drained.timedOut).toBe(false)
    await expect(matrixShutdownCause(drained, [...clean, ['work', { status: 'rejected', reason: new Error('work') }]])).resolves.toBe('work')
    await expect(matrixShutdownCause(drained, clean)).resolves.toBeNull()
  })
})
