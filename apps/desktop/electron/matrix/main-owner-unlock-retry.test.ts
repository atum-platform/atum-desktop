import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

import ts from 'typescript'
import { afterEach, describe, expect, it, vi } from 'vitest'

// Sol R1 P1 #5: snapshots are deduplicated and typing skips them (M-C2), so a failed silent unlock
// must retry on its own clock. These run the real main.ts functions against stand-ins.
const source = ts.createSourceFile(
  'main.ts',
  readFileSync(new URL('./main.ts', import.meta.url), 'utf8'),
  ts.ScriptTarget.Latest,
  true
)

const HELPERS = ['unlockOwner', 'clearOwnerUnlockRetry', 'ownerUnlockDue', 'ownerIdentityChanges']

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

  return runInNewContext(code, sandbox) as { unlockOwner(reason: string): Promise<unknown> }
}

function harness() {
  const host = { identity: { userId: '@owner:test', deviceId: 'DEV' } }

  const vars = {
    ownerUnlock: undefined as unknown,
    ownerUnlockRunning: undefined as Promise<unknown> | undefined,
    ownerUnlockRetryAt: 0,
    ownerUnlockRetryTimer: undefined as ReturnType<typeof setTimeout> | undefined,
    closing: false,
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
})
