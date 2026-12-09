import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ProviderUpdatesSnapshot } from '../../../shared/matrix-provider-updates'

import { projectNativePlans, ProviderUpdateCoordinator, type ProviderUpdateWire } from './coordinator'

interface Row {
  instanceId: string
  driver: string
  behind?: boolean
  canUpdate?: boolean
  update?: string
}

const provider = ({ instanceId, driver, behind = false, canUpdate = true, update }: Row) => ({
  instanceId,
  driver,
  enabled: true,
  installed: true,
  versionAdvisory: { status: behind ? 'behind_latest' : 'current', canUpdate },
  ...(update ? { updateState: { status: update } } : {})
})

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => {resolve = done})

  return { promise, resolve }
}

function harness(initial: Row[], options: { online?: () => boolean } = {}) {
  let rows = initial
  let active = new Set<string>()
  const published: Array<ProviderUpdatesSnapshot | null> = []
  const updates: Array<{ provider: string; instanceId: string }> = []

  let updateResult: (target: { instanceId: string }) => Promise<{ ok: boolean; providers?: unknown[] }> = async target => {
    rows = rows.map(row => row.instanceId === target.instanceId ? { ...row, behind: false } : row)

    return {
      ok: true,
      providers: rows.map(row => ({ ...provider(row), ...(row.instanceId === target.instanceId ? { updateState: { status: 'succeeded' } } : {}) }))
    }
  }

  const wire: ProviderUpdateWire = {
    check: vi.fn(async () => rows.map(provider)),
    activeInstances: vi.fn(async () => active),
    update: vi.fn(async (target: { provider: string; instanceId: string }) => {
      updates.push(target)

      return updateResult(target)
    })
  }

  let wired: ProviderUpdateWire | undefined = wire

  const coordinator = new ProviderUpdateCoordinator({
    wire: () => wired,
    online: options.online ?? (() => true),
    publish: snapshot => published.push(snapshot),
    initialDelayMs: 1_000,
    checkIntervalMs: 60 * 60_000,
    idleRetryMs: 30_000,
    backoffBaseMs: 60_000,
    backoffMaxMs: 10 * 60_000,
    updatedHoldMs: 5_000
  })

  return {
    coordinator,
    wire,
    updates,
    published,
    setRows: (next: Row[]) => {rows = next},
    setActive: (ids: string[]) => {active = new Set(ids)},
    setUpdate: (next: typeof updateResult) => {updateResult = next},
    unwire: () => {wired = undefined},
    last: () => published.at(-1)
  }
}

const codexBehind: Row = { instanceId: 'codex', driver: 'codex', behind: true }
const claudeCurrent: Row = { instanceId: 'claudeAgent', driver: 'claudeAgent' }

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('projectNativePlans', () => {
  it('keeps only enabled, installed plans that T3 can update in one step', () => {
    const plans = projectNativePlans([
      provider(codexBehind),
      provider({ instanceId: 'claudeAgent', driver: 'claudeAgent', canUpdate: false }),
      { ...provider({ instanceId: 'antigravity', driver: 'antigravity' }), installed: false },
      provider({ instanceId: 'opencode', driver: 'opencode', update: 'running' }),
      provider({ instanceId: 'kiro', driver: 'kiro', behind: true })
    ])

    expect([...plans.keys()]).toEqual(['codex', 'opencode'])
    expect(plans.get('codex')).toMatchObject({ behind: true, running: false })
    expect(plans.get('opencode')).toMatchObject({ behind: false, running: true })
  })
})

describe('ProviderUpdateCoordinator', () => {
  it('stays silent until started, then updates an idle plan with T3’s own update and confirms it', async () => {
    const h = harness([codexBehind, claudeCurrent])

    expect(h.coordinator.snapshot()).toBeNull()
    h.coordinator.start()
    await vi.advanceTimersByTimeAsync(1_000)

    expect(h.updates).toEqual([{ provider: 'codex', instanceId: 'codex' }])
    expect(h.published.some(each => each?.plans.find(plan => plan.plan === 'codex')?.state === 'updating')).toBe(true)
    expect(h.coordinator.snapshot()?.plans).toEqual([
      { plan: 'codex', state: 'updated' },
      { plan: 'claude', state: 'up_to_date' }
    ])

    await vi.advanceTimersByTimeAsync(5_100)
    expect(h.last()?.plans[0]).toEqual({ plan: 'codex', state: 'up_to_date' })
  })

  it('waits while a turn runs on any instance sharing the plan’s installation, and updates once idle', async () => {
    const h = harness([codexBehind, { instanceId: 'codex-work', driver: 'codex' }])

    h.setActive(['codex-work'])
    h.coordinator.start()
    await vi.advanceTimersByTimeAsync(1_000)

    expect(h.updates).toEqual([])
    expect(h.coordinator.snapshot()?.plans).toEqual([{ plan: 'codex', state: 'waiting_for_turn' }])

    // Still busy on the next look: never interrupts.
    await vi.advanceTimersByTimeAsync(30_000)
    expect(h.updates).toEqual([])

    h.setActive([])
    await vi.advanceTimersByTimeAsync(30_000)
    expect(h.updates).toEqual([{ provider: 'codex', instanceId: 'codex' }])
    expect(h.coordinator.snapshot()?.plans[0].state).toBe('updated')
  })

  it('treats an unreadable thread list as busy', async () => {
    const h = harness([codexBehind])

    vi.mocked(h.wire.activeInstances).mockResolvedValue(undefined)
    h.coordinator.start()
    await vi.advanceTimersByTimeAsync(1_000)

    expect(h.updates).toEqual([])
    expect(h.coordinator.snapshot()?.plans[0].state).toBe('waiting_for_turn')
  })

  it('runs one cycle at a time: manual requests during an update coalesce into one follow-up', async () => {
    const h = harness([codexBehind])
    const gate = deferred<{ ok: boolean; providers?: unknown[] }>()

    h.setUpdate(() => gate.promise)
    h.coordinator.start()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(h.updates).toHaveLength(1)

    await h.coordinator.act('update')
    await h.coordinator.act('check')
    await h.coordinator.act('update', 'codex')
    expect(h.updates).toHaveLength(1)
    expect(h.wire.check).toHaveBeenCalledTimes(1)

    h.setRows([{ ...codexBehind, behind: false }])
    gate.resolve({ ok: true, providers: [provider({ ...codexBehind, behind: false })] })
    await vi.advanceTimersByTimeAsync(0)

    expect(h.wire.check).toHaveBeenCalledTimes(2)
    expect(h.updates).toHaveLength(1)
  })

  it('backs off after a failure, retries on its own, and a manual retry goes now', async () => {
    const h = harness([codexBehind])

    h.setUpdate(async () => ({ ok: false }))
    h.coordinator.start()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(h.coordinator.snapshot()?.plans[0].state).toBe('failed')
    expect(h.updates).toHaveLength(1)

    await vi.advanceTimersByTimeAsync(59_000)
    expect(h.updates).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(h.updates).toHaveLength(2)

    // Second failure: the wait doubles to 2 minutes; a manual retry does not wait.
    await h.coordinator.act('retry', 'codex')
    await vi.advanceTimersByTimeAsync(0)
    expect(h.updates).toHaveLength(3)
  })

  it('reports T3’s own failed update as failed even when the call answered', async () => {
    const h = harness([codexBehind])

    h.setUpdate(async () => ({ ok: true, providers: [{ ...provider(codexBehind), updateState: { status: 'failed' } }] }))
    h.coordinator.start()
    await vi.advanceTimersByTimeAsync(1_000)

    expect(h.coordinator.snapshot()?.plans[0].state).toBe('failed')
  })

  it('never reports T3’s `unchanged` as Updated: it stays retryable, with backoff', async () => {
    const h = harness([codexBehind])

    // T3 could not verify the installed version (or still sees it behind).
    h.setUpdate(async () => ({ ok: true, providers: [{ ...provider(codexBehind), updateState: { status: 'unchanged' } }] }))
    h.coordinator.start()
    await vi.advanceTimersByTimeAsync(1_000)

    expect(h.coordinator.snapshot()?.plans[0].state).toBe('failed')
    expect(h.published.some(each => each?.plans[0]?.state === 'updated')).toBe(false)
    expect(h.updates).toHaveLength(1)

    // Backed off, then retried on its own.
    await vi.advanceTimersByTimeAsync(59_000)
    expect(h.updates).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(h.updates).toHaveLength(2)

    // Even with no updateState, a plan still behind afterwards is not "Updated".
    h.setUpdate(async () => ({ ok: true, providers: [provider(codexBehind)] }))
    await h.coordinator.act('retry', 'codex')
    await vi.advanceTimersByTimeAsync(0)
    expect(h.updates).toHaveLength(3)
    expect(h.coordinator.snapshot()?.plans[0].state).toBe('failed')
  })

  it('re-checks the network right before the installer: going offline mid-check never starts an update', async () => {
    let online = true
    const h = harness([codexBehind], { online: () => online })

    // The network drops while the idle check is in flight.
    vi.mocked(h.wire.activeInstances).mockImplementation(async () => {
      online = false

      return new Set<string>()
    })
    h.coordinator.start()
    await vi.advanceTimersByTimeAsync(1_000)

    expect(h.updates).toEqual([])
    expect(h.coordinator.snapshot()).toEqual({ plans: [{ plan: 'codex', state: 'available' }], checking: false, offline: true })

    // Back online: the same plan updates.
    vi.mocked(h.wire.activeInstances).mockResolvedValue(new Set())
    online = true
    h.coordinator.networkOnline()
    await vi.advanceTimersByTimeAsync(0)
    expect(h.updates).toEqual([{ provider: 'codex', instanceId: 'codex' }])
    expect(h.coordinator.snapshot()?.offline).toBe(false)
  })

  it('waits offline without calling Work, and resumes when the network is back', async () => {
    let online = false
    const h = harness([codexBehind], { online: () => online })

    h.coordinator.start()
    await vi.advanceTimersByTimeAsync(1_000)

    expect(h.wire.check).not.toHaveBeenCalled()
    expect(h.coordinator.snapshot()).toEqual({ plans: [], checking: false, offline: true })

    online = true
    h.coordinator.networkOnline()
    await vi.advanceTimersByTimeAsync(0)
    expect(h.updates).toEqual([{ provider: 'codex', instanceId: 'codex' }])
    expect(h.coordinator.snapshot()?.offline).toBe(false)
  })

  it('does nothing while Work is not running for the account', async () => {
    const h = harness([codexBehind])

    h.unwire()
    h.coordinator.start()
    await vi.advanceTimersByTimeAsync(120_000)

    expect(h.wire.check).not.toHaveBeenCalled()
    expect(h.coordinator.snapshot()).toBeNull()
  })

  it('stops cleanly: aborts the update in flight, forgets the account and starts nothing after', async () => {
    const h = harness([codexBehind])
    const gate = deferred<{ ok: boolean; providers?: unknown[] }>()
    let signal: AbortSignal | undefined

    vi.mocked(h.wire.update).mockImplementation(async (_target, aborted) => {
      signal = aborted

      return gate.promise
    })
    h.coordinator.start()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(signal?.aborted).toBe(false)

    h.coordinator.stop()
    expect(signal?.aborted).toBe(true)
    expect(h.last()).toBeNull()
    expect(h.coordinator.snapshot()).toBeNull()

    gate.resolve({ ok: true, providers: [provider({ ...codexBehind, behind: false })] })
    await vi.advanceTimersByTimeAsync(24 * 60 * 60_000)
    expect(h.wire.check).toHaveBeenCalledTimes(1)
    expect(h.coordinator.snapshot()).toBeNull()
    expect(await h.coordinator.act('update')).toBeNull()
  })

  it('shows an update T3 started elsewhere as updating and looks again soon', async () => {
    const h = harness([{ ...codexBehind, update: 'running' }])

    h.coordinator.start()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(h.updates).toEqual([])
    expect(h.coordinator.snapshot()?.plans[0].state).toBe('updating')

    h.setRows([{ ...codexBehind, behind: false }])
    await vi.advanceTimersByTimeAsync(30_000)
    expect(h.coordinator.snapshot()?.plans[0].state).toBe('up_to_date')
  })
})
