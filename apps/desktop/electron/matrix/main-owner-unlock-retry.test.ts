import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

import ts from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { MatrixSdkHost } from '../../src/matrix/sdk-host-queue'

import type { MatrixOwnerRecoveryPort } from './owner-recovery'
import { MatrixSecurityQueue } from './security-queue'

// Sol R1 P1 #5: snapshots are deduplicated and typing skips them (M-C2), so a failed silent unlock
// must retry on its own clock. These run the real main.ts functions against stand-ins.
const source = ts.createSourceFile(
  'main.ts',
  readFileSync(new URL('./main.ts', import.meta.url), 'utf8'),
  ts.ScriptTarget.Latest,
  true
)

const HELPERS = ['unlockOwner', 'clearOwnerUnlockRetry', 'resetOwnerUnlockRetry', 'ownerUnlockDue', 'ownerIdentityChanges', 'ownerRecoveryPort']

function helpers(context: object) {
  const declarations: string[] = []

  const visit = (node: ts.Node) => {
    if (ts.isFunctionDeclaration(node) && node.name && HELPERS.includes(node.name.text)) {
      declarations.push(node.getText(source))
    }

    ts.forEachChild(node, visit)
  }

  visit(source)
  expect(declarations).toHaveLength(HELPERS.length)

  const code = ts.transpileModule(`${declarations.join('\n')}\n({ ${HELPERS.join(', ')} })`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
  }).outputText

  const sandbox: Record<string, unknown> = {}
  Object.defineProperties(sandbox, Object.getOwnPropertyDescriptors(context))

  return runInNewContext(code, sandbox) as {
    unlockOwner(reason: string): Promise<unknown>
    resetOwnerUnlockRetry(quitting?: boolean): void
    ownerUnlockDue(host: unknown, view: unknown): boolean
    ownerRecoveryPort(host: unknown, current: () => void): MatrixOwnerRecoveryPort
  }
}

function harness() {
  const host = { identity: { userId: '@owner:test', deviceId: 'DEV' } }

  const vars = {
    ownerUnlock: undefined as unknown,
    ownerUnlockRunning: undefined as Promise<unknown> | undefined,
    ownerUnlockRetryAt: 0,
    ownerUnlockRetryTimer: undefined as ReturnType<typeof setTimeout> | undefined,
    closing: false,
    ownerUnlockQuitting: false,
    state: { state: 'ready', security: { storage: 'present' }, identity: host.identity } as Record<string, unknown>
  }

  const hosts = new Map([['human', host]])

  const unlockOwnerNow = vi.fn(async () => {
    throw new Error('matrix_offline')
  })

  const context = {
    hosts,
    unlockOwnerNow,
    serializeSecurity: (work: () => Promise<unknown>) => work(),
    console: { warn: vi.fn() },
    Error,
    get Date() {
      return globalThis.Date
    },
    setTimeout: (...args: Parameters<typeof setTimeout>) => setTimeout(...args),
    clearTimeout: (timer: ReturnType<typeof setTimeout> | undefined) => clearTimeout(timer)
  }

  for (const key of Object.keys(vars) as Array<keyof typeof vars>) {
    Object.defineProperty(context, key, {
      get: () => vars[key],
      set: (value: never) => {
        vars[key] = value
      }
    })
  }

  return { vars, hosts, unlockOwnerNow, ...helpers(context) }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('silent unlock retry (M-C2, Sol R1 P1 #5)', () => {
  it('holds a timed-out setup in the security queue until the SDK actually finishes', async () => {
    vi.useFakeTimers()
    let replyId = ''
    const queue = new MatrixSdkHost(id => {replyId = id}, () => {})
    const securityQueue = new MatrixSecurityQueue()
    const host = { queue, identity: { userId: '@owner:test', deviceId: 'DEV' } }

    const port = helpers({
      ownerBinding: () => ({ issuer: 'https://auth.test', subject: 'subject', userId: host.identity.userId }),
      ownerKeys: {}, securityQueue
    }).ownerRecoveryPort(host, () => {})

    const result = securityQueue.run(() => port.command({ kind: 'ownerRecoverySetup', key: 'synthetic', id: 'id' }))
    const failed = expect(result).rejects.toThrow('matrix_operation_timeout')

    await vi.advanceTimersByTimeAsync(120_001)
    expect(securityQueue.pending).toBe(1)
    queue.result(replyId, true, 'id')
    await failed
    expect(securityQueue.pending).toBe(0)
    expect(securityQueue.failures).toBe(1)
  })

  it('checks for an interrupted setup after sync even before a default exists, then waits for a change', () => {
    const f = harness()
    const host = f.hosts.get('human')
    const empty = { state: 'ready', security: { storage: 'absent' } }

    expect(f.ownerUnlockDue(host, { state: 'ready', security: {} })).toBe(false)
    expect(f.ownerUnlockDue(host, empty)).toBe(true)
    f.vars.ownerUnlock = { host, result: { state: 'no_recovery' }, identity: 0 }
    expect(f.ownerUnlockDue(host, empty)).toBe(false)
    expect(f.ownerUnlockDue(host, f.vars.state)).toBe(true)
  })

  it('retries a transient failure 30 s later with no further snapshot', async () => {
    vi.useFakeTimers()
    const f = harness()

    await f.unlockOwner('sync')
    expect(f.unlockOwnerNow).toHaveBeenCalledTimes(1)
    expect(f.vars.ownerUnlockRetryTimer).toBeDefined()

    f.unlockOwnerNow.mockResolvedValueOnce({ state: 'unlocked' } as never)
    await vi.advanceTimersByTimeAsync(29_999)
    expect(f.unlockOwnerNow).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1)
    expect(f.unlockOwnerNow).toHaveBeenCalledTimes(2)

    // It succeeded (main records the result in ownerUnlock): no further timer.
    f.vars.ownerUnlock = { host: f.hosts.get('human'), result: { state: 'unlocked' }, identity: 0 }
    await vi.advanceTimersByTimeAsync(120_000)
    expect(f.unlockOwnerNow).toHaveBeenCalledTimes(2)
    expect(f.vars.ownerUnlockRetryTimer).toBeUndefined()
  })

  it('keeps retrying on its schedule while the failure lasts', async () => {
    vi.useFakeTimers()
    const f = harness()

    await f.unlockOwner('sync')
    await vi.advanceTimersByTimeAsync(30_000)
    await vi.advanceTimersByTimeAsync(30_000)

    expect(f.unlockOwnerNow).toHaveBeenCalledTimes(3)
  })

  it('never retries for a host that was replaced, on sign-out, or while quitting', async () => {
    vi.useFakeTimers()

    for (const end of ['replaced', 'signed_out', 'closing'] as const) {
      const f = harness()
      await f.unlockOwner('sync')

      if (end === 'replaced') {
        f.hosts.set('human', { identity: { userId: '@other:test', deviceId: 'D2' } })
      } else if (end === 'signed_out') {
        f.vars.state = { state: 'signed_out', identity: null }
      } else {
        f.vars.closing = true
      }

      await vi.advanceTimersByTimeAsync(30_000)
      expect(f.unlockOwnerNow).toHaveBeenCalledTimes(1)
    }
  })

  // Sol R2 P1 #5: host A fails, host B replaces it before 30 s, host B reaches ready.
  it('lets a replacement host unlock as soon as it is ready, then arm its own retry', async () => {
    vi.useFakeTimers()
    const f = harness()
    const hostA = f.hosts.get('human')

    await f.unlockOwner('sync')
    expect(f.vars.ownerUnlockRetryAt).toBeGreaterThan(Date.now())

    // main registers host B (startHost: hosts.set + resetOwnerUnlockRetry for the human role).
    const hostB = { identity: { userId: '@owner:test', deviceId: 'DEV' } }
    f.hosts.set('human', hostB)
    f.resetOwnerUnlockRetry()
    expect(f.vars.ownerUnlockRetryTimer).toBeUndefined()

    // Host B's ready snapshot is not suppressed by host A's cooldown.
    expect(f.ownerUnlockDue(hostB, f.vars.state)).toBe(true)
    await f.unlockOwner('sync')
    expect(f.unlockOwnerNow).toHaveBeenCalledTimes(2)
    expect(f.unlockOwnerNow.mock.calls[1]).toEqual([hostB, expect.any(Function)])

    // Host B failed too: its own retry fires on schedule.
    await vi.advanceTimersByTimeAsync(30_000)
    expect(f.unlockOwnerNow).toHaveBeenCalledTimes(3)
    expect(hostA).not.toBe(hostB)
  })

  it('leaves no cooldown for the successor when a replaced host’s unlock fails late', async () => {
    vi.useFakeTimers()
    const f = harness()
    let fail!: (error: Error) => void
    f.unlockOwnerNow.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject }))

    const running = f.unlockOwner('sync')
    const hostB = { identity: { userId: '@owner:test', deviceId: 'DEV' } }
    f.hosts.set('human', hostB)
    f.resetOwnerUnlockRetry()
    // Host B's own attempt (the handoff) succeeds.
    f.unlockOwnerNow.mockResolvedValueOnce({ state: 'unlocked' } as never)
    fail(new Error('matrix_offline'))
    await running
    await vi.advanceTimersByTimeAsync(0)

    // Host A's failure left no cooldown and no timer; host B was tried at once, and succeeded.
    expect(f.unlockOwnerNow.mock.calls.map(call => (call as unknown[])[0])).toEqual([expect.anything(), hostB])
    expect(f.vars.ownerUnlockRetryAt).toBe(0)
    expect(f.vars.ownerUnlockRetryTimer).toBeUndefined()
  })

  it('cancels a pending retry at once on sign-out and on quit: no stray callback', async () => {
    vi.useFakeTimers()

    for (const end of ['signOut', 'quit'] as const) {
      const f = harness()
      await f.unlockOwner('sync')
      expect(f.vars.ownerUnlockRetryTimer).toBeDefined()

      if (end === 'quit') {
        f.vars.closing = true
      }

      f.resetOwnerUnlockRetry()
      expect(f.vars.ownerUnlockRetryTimer).toBeUndefined()
      expect(vi.getTimerCount()).toBe(0)

      await vi.advanceTimersByTimeAsync(30_000)
      expect(f.unlockOwnerNow).toHaveBeenCalledTimes(1)
    }
  })

  it('wires the reset into host registration, sign-out and both quit paths', () => {
    const text = source.getFullText()

    expect(text).toMatch(/hosts\.set\(role, host\)\n\n {2}if \(role === 'human'\) \{\n {4}resetOwnerUnlockRetry\(\)/)
    expect(text).toMatch(/case 'signOut': \{[^}]*?resetOwnerUnlockRetry\(\)/)
    expect(text.match(/closing = true\n\s+resetOwnerUnlockRetry\(\)/g)).toHaveLength(2)
  })

  // Sol R3 P1 #5: host B became ready while host A's unlock was still in flight.
  it('hands off to a replacement host whose ready trigger was absorbed by the old host’s unlock', async () => {
    vi.useFakeTimers()
    const f = harness()
    let failA!: (error: Error) => void
    f.unlockOwnerNow.mockImplementationOnce(() => new Promise((_resolve, reject) => { failA = reject }))

    const runningA = f.unlockOwner('sync')
    const hostB = { identity: { userId: '@owner:test', deviceId: 'DEV' } }
    f.hosts.set('human', hostB)
    f.resetOwnerUnlockRetry()
    // B's ready snapshot asks while A's unlock still runs: absorbed, no second attempt yet.
    expect(f.ownerUnlockDue(hostB, f.vars.state)).toBe(false)
    void f.unlockOwner('sync')
    expect(f.unlockOwnerNow).toHaveBeenCalledTimes(1)

    failA(new Error('matrix_offline'))
    await runningA
    await vi.advanceTimersByTimeAsync(0)

    // B is unlocked straight away, not stranded with no attempt and no timer.
    expect(f.unlockOwnerNow).toHaveBeenCalledTimes(2)
    expect(f.unlockOwnerNow.mock.calls[1]).toEqual([hostB, expect.any(Function)])
    // B failed too: its own retry is armed and fires.
    expect(f.vars.ownerUnlockRetryTimer).toBeDefined()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(f.unlockOwnerNow).toHaveBeenCalledTimes(3)
  })

  it('stops every unlock path from the first line of a quit, through its asynchronous drain', async () => {
    vi.useFakeTimers()
    const f = harness()
    await f.unlockOwner('sync')
    expect(f.vars.ownerUnlockRetryTimer).toBeDefined()

    // The quit handler's first statement, before any await.
    f.resetOwnerUnlockRetry(true)
    expect(vi.getTimerCount()).toBe(0)

    // The drain runs (closing is still false): nothing fires, starts, or re-arms meanwhile.
    await f.unlockOwner('sync')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(f.unlockOwnerNow).toHaveBeenCalledTimes(1)
    expect(f.vars.ownerUnlockRetryTimer).toBeUndefined()
  })

  it('arms nothing when an unlock that began before the quit fails during the drain', async () => {
    vi.useFakeTimers()
    const f = harness()
    let fail!: (error: Error) => void
    f.unlockOwnerNow.mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject }))

    const running = f.unlockOwner('sync')
    f.resetOwnerUnlockRetry(true)
    fail(new Error('matrix_offline'))
    await running
    await vi.advanceTimersByTimeAsync(60_000)

    expect(f.unlockOwnerNow).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('resets before the quit handler’s first await', () => {
    const text = source.getFullText()
    const start = text.indexOf('createMatrixQuitHandler(\n      async () => {')
    const body = text.slice(start, start + 2_000)

    expect(start).toBeGreaterThan(0)
    expect(body.indexOf('resetOwnerUnlockRetry(true)')).toBeGreaterThan(0)
    expect(body.indexOf('resetOwnerUnlockRetry(true)')).toBeLessThan(body.indexOf('await '))
  })
})
