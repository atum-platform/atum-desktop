import { describe, expect, it } from 'vitest'

import { RESTART_REFUSAL, securityAfterDrain, updateRestartGate } from '../atum-staged-swap/restart-refusal'

import { MatrixSecurityQueue, SECURITY_DEFERRED, securityCommand } from './security-queue'

const flush = async () => {
  for (let i = 0; i < 10; i++) {await Promise.resolve()}
}

function deferred<T = void>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((done, fail) => {resolve = done; reject = fail})

  return { promise, resolve, reject }
}

describe('MatrixSecurityQueue: an update quit never cuts off a security write (Sol R2 P1 #1)', () => {
  it('runs one write at a time and counts it while queued or running', async () => {
    const queue = new MatrixSecurityQueue()
    const first = deferred()
    const order: string[] = []

    const a = queue.run(async () => {order.push('a'); await first.promise})
    const b = queue.run(async () => {order.push('b')})

    await flush()
    expect(order).toEqual(['a'])
    expect(queue.pending).toBe(2)

    first.resolve()
    await Promise.all([a, b])
    expect(order).toEqual(['a', 'b'])
    expect(queue.pending).toBe(0)
  })

  it('once the update quit begins, new work does not start and is not counted, so Restart never waits on it', async () => {
    const queue = new MatrixSecurityQueue()
    let started = false

    queue.beginUpdateQuit()
    const trust = queue.run(async () => {
      started = true

      return 'trusted'
    })

    await flush()
    expect(started).toBe(false)
    expect(queue.pending).toBe(0)
    expect(updateRestartGate({ accountWrite: false, securityWrite: queue.pending > 0, agents: [] })).toBeNull()

    // The quit is refused: the deferred work runs as if just asked for.
    queue.endUpdateQuit()
    await expect(trust).resolves.toBe('trusted')
    expect(started).toBe(true)
  })

  it('a write already running when the quit begins finishes, and is counted until it does', async () => {
    const queue = new MatrixSecurityQueue()
    const write = deferred()
    let finished = false

    const running = queue.run(async () => {await write.promise; finished = true})

    await flush()
    queue.beginUpdateQuit()
    expect(queue.pending).toBe(1)
    expect(updateRestartGate({ accountWrite: false, securityWrite: queue.pending > 0, agents: [] }))
      .toBe(RESTART_REFUSAL.securityBusy)

    write.resolve()
    await running
    expect(finished).toBe(true)
    expect(queue.pending).toBe(0)
  })

  it('work queued before the quit whose turn comes after it waits like new work: no deadlock behind the latch', async () => {
    const queue = new MatrixSecurityQueue()
    const write = deferred()
    let laterStarted = false

    const running = queue.run(async () => {await write.promise})
    const later = queue.run(async () => {laterStarted = true})

    await flush()
    queue.beginUpdateQuit()
    expect(queue.pending).toBe(2)

    write.resolve()
    await running
    await flush()
    // The running write finished; the queued one never started and no longer counts, so the restart may go ahead.
    expect(laterStarted).toBe(false)
    expect(queue.pending).toBe(0)

    queue.endUpdateQuit()
    await later
    expect(laterStarted).toBe(true)
  })

  it('a safe point reached after the quit began (first-Mac recovery) defers without counting a failure', async () => {
    const queue = new MatrixSecurityQueue()
    let runs = 0
    let recoveryMade = false

    // ensureAgentTrust: started before the quit, reaches the recovery step after it.
    const gate = deferred()

    const trust = queue.run(async () => {
      runs++
      await gate.promise

      if (queue.quitting) {throw new Error(SECURITY_DEFERRED)}

      recoveryMade = true
    })

    await flush()
    queue.beginUpdateQuit()
    gate.resolve()
    await flush()
    expect(recoveryMade).toBe(false)
    expect(queue.failures).toBe(0)
    expect(queue.pending).toBe(0)

    queue.endUpdateQuit()
    await trust
    expect(runs).toBe(2)
    expect(recoveryMade).toBe(true)
  })

  it('counts a failed write, in the queue or outside it (device isolation), for a Restart waiting on one (Sol R2 P1 #2)', async () => {
    const queue = new MatrixSecurityQueue()

    await expect(queue.run(async () => {throw new Error('matrix_recovery_stale')})).rejects.toThrow('matrix_recovery_stale')
    expect(queue.failures).toBe(1)

    queue.failed()
    expect(queue.failures).toBe(2)
  })

  it('owner-reader cross-signing in the queue holds Restart while it runs (it used to pass every check)', async () => {
    const queue = new MatrixSecurityQueue()
    const crossSign = deferred()

    const signing = queue.run(() => crossSign.promise)

    await flush()
    expect(updateRestartGate({ accountWrite: false, securityWrite: queue.pending > 0, agents: [] }))
      .toBe(RESTART_REFUSAL.securityBusy)

    crossSign.resolve()
    await signing
    expect(updateRestartGate({ accountWrite: false, securityWrite: queue.pending > 0, agents: [] })).toBeNull()
  })
})

describe('securityCommand: device approval’s cross-signing write is a security write (Sol R3 P1 #1)', () => {
  it('approveOwnDevice runs in the queue: counted while in flight, so Restart waits on it', async () => {
    const queue = new MatrixSecurityQueue()
    const signing = deferred<null>()
    const sent: string[] = []

    const approve = securityCommand(queue, 'approveOwnDevice', () => {
      sent.push('approveOwnDevice')

      return signing.promise
    })

    await flush()
    expect(sent).toEqual(['approveOwnDevice'])
    expect(queue.pending).toBe(1)
    expect(updateRestartGate({ accountWrite: false, securityWrite: queue.pending > 0, agents: [] }))
      .toBe(RESTART_REFUSAL.securityBusy)

    signing.resolve(null)
    await approve
    expect(queue.pending).toBe(0)
  })

  it('once an update quit begins, the cross-signing write does not start and is not counted; a refused quit runs it', async () => {
    const queue = new MatrixSecurityQueue()
    const sent: string[] = []

    queue.beginUpdateQuit()
    const approve = securityCommand(queue, 'approveOwnDevice', async () => {
      sent.push('approveOwnDevice')

      return null
    })

    await flush()
    expect(sent).toEqual([])
    expect(queue.pending).toBe(0)

    queue.endUpdateQuit()
    await expect(approve).resolves.toBeNull()
    expect(sent).toEqual(['approveOwnDevice'])
  })

  it('a failed cross-signing write counts as a failed security write', async () => {
    const queue = new MatrixSecurityQueue()

    await expect(securityCommand(queue, 'approveOwnDevice', async () => {throw new Error('matrix_cross_sign_failed')}))
      .rejects.toThrow('matrix_cross_sign_failed')
    await flush()
    expect(queue.failures).toBe(1)
  })

  it('the comparison and the key exchange stay outside: never counted, never held by the latch', async () => {
    const queue = new MatrixSecurityQueue()
    const comparison = deferred<null>()

    queue.beginUpdateQuit()
    const start = securityCommand(queue, 'verificationStart', () => comparison.promise)
    const read = securityCommand(queue, 'ownerRecoveryToDeviceRead', async () => [])

    await expect(read).resolves.toEqual([])
    expect(queue.pending).toBe(0)
    comparison.resolve(null)
    await expect(start).resolves.toBeNull()
  })
})

describe('securityAfterDrain: the last check before the SDK stops (Sol R2 P1 #1)', () => {
  const bound = (startedAt = 0) => ({
    attempt: { anyway: true, startedAt, cancelled: true },
    currentOwner: () => true,
    failuresBefore: 0
  })

  const clock = () => {
    let now = 0

    return { now: () => now, sleep: async (ms: number) => {now += ms}, pollMs: 1_000 }
  }

  it('goes ahead when no security write is in flight, even after Later: a drained quit cannot be stopped', async () => {
    await expect(securityAfterDrain(bound(), () => ({ gate: null, failures: 0 }), clock())).resolves.toBeNull()
  })

  it('ignores a sign-in: only security writes are rechecked here', async () => {
    await expect(securityAfterDrain(bound(), () => ({ gate: RESTART_REFUSAL.accountBusy, failures: 0 }), clock()))
      .resolves.toBeNull()
  })

  it('waits for a security write that started during the drain, then goes ahead', async () => {
    const time = clock()
    const writes = () => ({ gate: time.now() < 3_000 ? RESTART_REFUSAL.securityBusy : null, failures: 0 })

    await expect(securityAfterDrain(bound(), writes, time)).resolves.toBeNull()
    expect(time.now()).toBe(3_000)
  })

  it('within what is left of the one-minute ceiling: past it, the install is skipped and named `security`', async () => {
    const time = clock()

    // The press was 50 s ago: 10 s are left.
    await expect(securityAfterDrain(bound(-50_000), () => ({ gate: RESTART_REFUSAL.securityBusy, failures: 0 }), time))
      .resolves.toBe('security')
    expect(time.now()).toBe(10_000)
  })

  it('a security write that failed during the drain is named `security` too', async () => {
    await expect(securityAfterDrain(bound(), () => ({ gate: null, failures: 1 }), clock())).resolves.toBe('security')
  })

  it('an account revoked during the drain is named `owner`: the install is skipped, never adopted (Sol R3 P1 #3)', async () => {
    let active = true

    // The session revocation landed during the drain (account.ts): the account the attempt was bound to is gone.
    const revoked = { ...bound(), currentOwner: () => active }
    active = false
    await expect(securityAfterDrain(revoked, () => ({ gate: null, failures: 0 }), clock())).resolves.toBe('owner')
  })

  it('an account that changes while the check waits on a security write is named `owner` too', async () => {
    const time = clock()
    const changing = { ...bound(), currentOwner: () => time.now() < 2_000 }
    const writes = () => ({ gate: time.now() < 3_000 ? RESTART_REFUSAL.securityBusy : null, failures: 0 })

    await expect(securityAfterDrain(changing, writes, time)).resolves.toBe('owner')
  })
})
