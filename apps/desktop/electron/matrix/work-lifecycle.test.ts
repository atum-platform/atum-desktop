import { describe, expect, it, vi } from 'vitest'

import { WORK_STARTUP_PLAN_READY_WAIT_MS, WORK_STARTUP_PLAN_WAIT_MS } from '../../shared/matrix-work'
import type { WorkSurfaceParts } from '../work/surface'

import { MatrixWorkLifecycle, type MatrixWorkLifecyclePorts, type WorkAccount, workAccountFor } from './work-lifecycle'

const LUNA: WorkAccount = { key: 'k1', generation: 1, root: '/w/k1', accountId: '67000000-0000-4000-8000-0000000000a1' }

function gate() {
  let release!: () => void
  const pending = new Promise<void>(resolve => {release = resolve})

  return { pending, release }
}

function lab(initial: WorkAccount | null = LUNA, firstRun?: WorkAccount) {
  const events: string[] = []
  const state = { account: initial ?? undefined as WorkAccount | undefined, prepareFails: false }

  const parts = (account: WorkAccount) => ({ account } as unknown as WorkSurfaceParts)

  const ports: MatrixWorkLifecyclePorts = {
    account: () => state.account,
    deviceServiceId: () => state.account && 'mac',
    prepareFirstRun: () => firstRun,
    startFirstRun: () => void events.push('warm'),
    retireFirstRun: async account => void events.push(`retire-warm:${account.key}.${account.generation}`),
    prepare: async () => {
      events.push('prepare')

      if (state.prepareFails) {
        throw new Error('services_down')
      }
    },
    retire: async account => void events.push(`retire:${account.key}.${account.generation}`),
    quit: async () => void events.push('quit'),
    attach: value => void events.push(value ? `attach:${(value as unknown as { account: WorkAccount }).account.key}` : 'detach'),
    parts,
    log: line => void events.push(`log:${line}`)
  }

  return { lifecycle: new MatrixWorkLifecycle(ports), events, state, ports }
}

describe('workAccountFor', () => {
  const base = { scope: { accountKey: 'abc', generation: 3 }, ownerPrincipal: 'p', deviceServiceId: 'd', rootFor: (key: string) => `/root/${key}` }

  it('names the account for Work only when the Matrix account, its owner principal and this Mac\'s enrollment all exist', () => {
    expect(workAccountFor(base)).toEqual({ key: 'abc', generation: 3, root: '/root/abc', accountId: 'p' })
    expect(workAccountFor({ ...base, scope: null })).toBeUndefined()
    expect(workAccountFor({ ...base, ownerPrincipal: undefined })).toBeUndefined()
    expect(workAccountFor({ ...base, deviceServiceId: undefined })).toBeUndefined()
  })
})

describe('MatrixWorkLifecycle', () => {
  it('builds Work once per account: services, then the page’s parts', async () => {
    const { events, lifecycle } = lab()

    await lifecycle.activate()
    await lifecycle.activate()
    await lifecycle.activate()

    expect(events).toEqual(['prepare', 'attach:k1'])
    expect(lifecycle.boundAccount()).toEqual(LUNA)
  })

  it('draws nothing before there is an enrolled account, and starts once there is', async () => {
    const { events, lifecycle, state } = lab(null)

    await lifecycle.activate()
    expect(events).toEqual([])

    state.account = LUNA
    await lifecycle.activate()
    expect(events).toEqual(['prepare', 'attach:k1'])
  })

  it('starts a private runtime once and attaches its view only after enrollment', async () => {
    vi.useFakeTimers()

    try {
      const { events, lifecycle, state } = lab(null, LUNA)
      await lifecycle.activate()
      await lifecycle.activate()
      await vi.advanceTimersByTimeAsync(WORK_STARTUP_PLAN_WAIT_MS + 4_000)
      expect(events).toEqual(['warm'])
      expect(lifecycle.boundAccount()).toBeUndefined()
      expect(lifecycle.preparingAccount()).toEqual(LUNA)

      state.account = LUNA
      await lifecycle.activate()
      await vi.advanceTimersByTimeAsync(WORK_STARTUP_PLAN_READY_WAIT_MS)
      expect(events).toEqual(['warm', 'prepare', 'attach:k1'])
      expect(lifecycle.preparingAccount()).toBeUndefined()
      expect(lifecycle.boundAccount()).toEqual(LUNA)
      await lifecycle.quit()
    } finally {vi.useRealTimers()}
  })

  it('retires a private runtime when this Mac remains unenrolled through the first-welcome wait', async () => {
    vi.useFakeTimers()

    try {
      const { events, lifecycle } = lab(null, LUNA)
      await lifecycle.activate()
      await vi.advanceTimersByTimeAsync(WORK_STARTUP_PLAN_READY_WAIT_MS - 1)
      expect(events).toEqual(['warm'])
      expect(lifecycle.boundAccount()).toBeUndefined()
      await vi.advanceTimersByTimeAsync(1)
      expect(events).toEqual(['warm', 'retire-warm:k1.1'])
      expect(lifecycle.preparingAccount()).toBeUndefined()
    } finally {vi.useRealTimers()}
  })

  it('retires a prepared runtime on sign-out even before Work had a view', async () => {
    const { events, lifecycle } = lab(null, LUNA)
    await lifecycle.activate()
    expect(await lifecycle.retire()).toBe(true)
    expect(await lifecycle.retire()).toBe(false)
    expect(events).toEqual(['warm', 'retire-warm:k1.1'])
  })

  it('an account change retires the old one (page detached first) before the new one is built', async () => {
    const { events, lifecycle, state } = lab()
    await lifecycle.activate()
    events.length = 0

    state.account = { ...LUNA, key: 'k2', root: '/w/k2' }
    await lifecycle.activate()

    expect(events).toEqual(['detach', 'retire:k1.1', 'prepare', 'attach:k2'])
  })

  it('a new generation of the same account is a different Work: the old server stops first', async () => {
    const { events, lifecycle, state } = lab()
    await lifecycle.activate()
    events.length = 0

    state.account = { ...LUNA, generation: 2 }
    await lifecycle.activate()

    expect(events.slice(0, 2)).toEqual(['detach', 'retire:k1.1'])
    expect(events.at(-1)).toBe('attach:k1')
  })

  it('sign-out: the page detaches before the mount retires, and a second retire does nothing', async () => {
    const { events, lifecycle, state } = lab()
    await lifecycle.activate()
    events.length = 0

    state.account = undefined
    const first = await lifecycle.retire()
    const second = await lifecycle.retire()

    expect(events).toEqual(['detach', 'retire:k1.1'])
    expect(first).toBe(true)
    expect(second).toBe(false)
    expect(lifecycle.boundAccount()).toBeUndefined()
  })

  it('a sign-out that arrives while the account is still being bound waits for the bind and binds nothing', async () => {
    const { events, lifecycle, state, ports } = lab()
    const prepare = ports.prepare
    let release!: () => void
    const gate = new Promise<void>(resolve => (release = resolve))

    ports.prepare = async current => {
      await prepare(current)
      await gate
    }

    const binding = lifecycle.activate()
    await Promise.resolve()
    await Promise.resolve()
    const ending = lifecycle.retire()
    state.account = undefined
    release()
    await Promise.all([binding, ending])

    // the account signed out while services started: it is never bound, so there is nothing to retire
    expect(events).toEqual(['prepare'])
    expect(lifecycle.boundAccount()).toBeUndefined()
  })

  it('a start the services refuse leaves nothing attached, and the next activation tries again', async () => {
    const { events, lifecycle, state } = lab()

    state.prepareFails = true
    await lifecycle.activate()
    expect(events).toEqual(['prepare', 'log:[atum-work] bind_failed services_down'])
    expect(lifecycle.boundAccount()).toBeUndefined()

    state.prepareFails = false
    events.length = 0
    await lifecycle.activate()
    expect(events).toEqual(['prepare', 'attach:k1'])
  })

  it('an account that signed out while services started is never bound', async () => {
    const { events, lifecycle, state, ports } = lab()
    const prepare = ports.prepare

    ports.prepare = async current => {
      await prepare(current)
      state.account = undefined
    }

    await lifecycle.activate()
    expect(events).toEqual(['prepare'])
    expect(lifecycle.boundAccount()).toBeUndefined()
  })

  it('retires the original enrollment again after failed cleanup, before opening another account', async () => {
    const { lifecycle, events, ports, state } = lab()
    let device = 'old'
    ports.deviceServiceId = () => device
    const retire = vi.fn(ports.retire).mockRejectedValueOnce(new Error('stop_failed'))
    ports.retire = retire
    await lifecycle.activate()
    device = 'new'
    state.account = { ...LUNA, key: 'k2', root: '/w/k2' }

    await lifecycle.activate()
    expect(lifecycle.boundAccount()).toBeUndefined()
    expect(events.at(-1)).toContain('stop_failed')
    await lifecycle.activate()

    expect(retire.mock.calls).toEqual([[LUNA, 'old'], [LUNA, 'old']])
    expect(events.slice(-3)).toEqual(['retire:k1.1', 'prepare', 'attach:k2'])
  })

  it('keeps a failed first-run stop private and retries it before enrollment', async () => {
    const { lifecycle, ports, events, state } = lab(null, LUNA)
    const retire = vi.fn(ports.retireFirstRun!).mockRejectedValueOnce(new Error('stop_failed'))
    ports.retireFirstRun = retire
    await lifecycle.activate()
    await expect(lifecycle.retire()).rejects.toThrow('stop_failed')
    expect(lifecycle.preparingAccount()).toBeUndefined()
    state.account = LUNA
    await lifecycle.activate()
    expect(events).toEqual(['warm', 'retire-warm:k1.1', 'prepare', 'attach:k1'])
  })

  it('detaches immediately and waits for explicit retirement before preparing another owner', async () => {
    const { lifecycle, ports, events, state } = lab()
    const entered = gate()
    const wait = gate()

    ports.retire = async () => {
      entered.release()
      await wait.pending
      events.push('stopped')
    }

    await lifecycle.activate()
    const closing = lifecycle.retire()
    const atSignOut = lifecycle.boundAccount()
    await entered.pending
    state.account = { ...LUNA, key: 'k2', root: '/w/k2' }
    const opening = lifecycle.activate()
    await new Promise(resolve => setImmediate(resolve))
    wait.release()
    await Promise.all([closing, opening])
    expect(events).toEqual(['prepare', 'attach:k1', 'detach', 'stopped', 'prepare', 'attach:k2'])
    expect(atSignOut).toBeUndefined()
  })

  it('ignores an old activation after sign-out even when the account getter still names the old owner', async () => {
    const { lifecycle, events, ports } = lab()
    const entered = gate()
    const wait = gate()

    ports.prepare = () => {
      entered.release()

      return wait.pending
    }

    const opening = lifecycle.activate()
    await entered.pending
    const retiring = lifecycle.retire()
    wait.release()
    await Promise.all([opening, retiring])
    expect(events).not.toContain('attach:k1')
  })

  it('retires an interrupted recovery using the device it started for', async () => {
    const { lifecycle, ports } = lab()
    const entered = gate()
    const wait = gate()
    const retire = vi.fn(ports.retire)

    ports.retire = retire

    ports.prepare = async () => {
      entered.release()
      await wait.pending

      return true
    }

    const binding = lifecycle.activate()
    await entered.pending
    const retiring = lifecycle.retire('replacement')
    wait.release()
    const [, stopped] = await Promise.all([binding, retiring])
    expect(stopped).toBe(true)
    expect(retire.mock.calls).toEqual([[LUNA, 'mac']])
    expect(lifecycle.boundAccount()).toBeUndefined()
  })

  it('warms the next unenrolled owner after retiring the previous one', async () => {
    const { lifecycle, ports, events } = lab(null, LUNA)
    const next = { ...LUNA, key: 'k2', root: '/w/k2' }

    await lifecycle.activate()
    ports.prepareFirstRun = () => next
    await lifecycle.activate()
    expect(lifecycle.preparingAccount()).toBe(next)
    expect(events).toEqual(['warm', 'retire-warm:k1.1', 'warm'])
    await lifecycle.retire()
  })

  it('does not warm an intermediate owner after a slow stop', async () => {
    const { lifecycle, ports, state, events } = lab()
    await lifecycle.activate()
    state.account = { ...LUNA, generation: 2 }

    ports.retire = async () => {state.account = undefined}
    await lifecycle.activate()
    expect(events).toEqual(['prepare', 'attach:k1', 'detach'])
  })

  it('drains an in-flight prepare before stopping once on quit', async () => {
    const { lifecycle, ports, events } = lab()
    const entered = gate()
    const wait = gate()

    ports.prepare = async () => {
      entered.release()
      await wait.pending
      events.push('prepared')
    }

    const opening = lifecycle.activate()
    await entered.pending
    const closing = Promise.all([lifecycle.quit(), lifecycle.quit()])
    wait.release()
    await Promise.all([opening, closing])
    expect(events.filter(value => value !== 'detach')).toEqual(['prepared', 'quit'])
  })

  it('quit is not a revocation: detach and close, with no retire, and nothing binds afterwards', async () => {
    const { events, lifecycle } = lab()
    await lifecycle.activate()
    events.length = 0

    await lifecycle.quit()
    await lifecycle.activate()

    expect(events).toEqual(['detach', 'quit'])
  })
})
