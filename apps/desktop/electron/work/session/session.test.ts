import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { writeFileDurably } from './files'
import type { WorkPartitionWipeScope } from './partition'
import { partitionFor, type WorkSessionAccount } from './paths'
import { recordWorkPort } from './port-store'
import { WorkSession } from './session'
import type { FakeT3Home} from './test-support';
import { FakeHost, FakeView, removeAccount, tempAccount, type ViewMode } from './test-support'
import type { PinHost, TrialContext, UpdateIncarnation } from './update'

const roots: string[] = []

/** One shared WorkHost-shaped object that serves whichever account is active, like the real one. */
class SwitchHost implements PinHost {
  constructor(private readonly active: () => FakeHost) {}

  current() { return this.active().current() }
  start(options: { continuation: boolean; trial?: TrialContext }): Promise<UpdateIncarnation> { return this.active().start(options) }
  stop() { return this.active().stop() }
  bindOwnerView() { return this.active().bindOwnerView() }
}

function lab(names = ['A']) {
  const accounts = new Map<string, { account: WorkSessionAccount; home: FakeT3Home; host: FakeHost }>()
  const events: string[] = []

  for (const name of names) {
    const { account, home } = tempAccount(name)
    roots.push(account.root)
    accounts.set(name, { account, home, host: new FakeHost(home, events) })
  }

  let active = names[0]
  const cleared: string[] = []
  const clearedScopes: Array<{ partition: string; scope: WorkPartitionWipeScope }> = []
  const byRoot = (root: string) => [...accounts.values()].find(entry => entry.account.root === root)!

  const session = new WorkSession({
    account: () => accounts.get(active)?.account,
    host: new SwitchHost(() => accounts.get(active)!.host),
    authTools: paths => {
      const { home } = byRoot(paths.work.replace(/\/work$/u, ''))

      return { cli: home.cli(), grants: home.grants() }
    },
    clearPartition: async (partition, scope) => {
      cleared.push(partition)
      clearedScopes.push({ partition, scope })
    },
    homeRunning: paths => byRoot(paths.work.replace(/\/work$/u, '')).home.running,
    pairing: { timeoutMs: 120, pollMs: 15 }
  })


  return {
    session, events, cleared, clearedScopes, accounts,
    switchTo: (name: string) => void (active = name),
    entry: (name: string) => accounts.get(name)!
  }
}

const views = (home: FakeT3Home, ...modes: ViewMode[]) => {
  const made: FakeView[] = []
  const jar = {}

  return { made, create: () => { const view = new FakeView(home, modes[made.length] ?? modes.at(-1) ?? 'ok', jar); made.push(view);

 return view } }
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    removeAccount(root)
  }
})

describe('start goes through the marker first', () => {
  it('finishes an owed reset before the server starts, so nothing earlier is honoured at first readiness', async () => {
    const { session, entry } = lab()
    const { home, host } = entry('A')
    const cookie = home.issueSession()
    const hidden = home.createLink(true)
    let atStart: boolean | undefined
    host.onStart = () => void (atStart = !home.accepts(cookie) && !home.acceptsGrant(hidden))
    // A marker left by an interrupted update, with no restore involved.
    const { AuthResetMarkerStore } = await import('./marker')
    new AuthResetMarkerStore(home.paths.marker).begin('update')

    await session.start()

    expect(atStart).toBe(true)
    expect(host.starts).toBe(1)
  })

  it('does not start at all while a restore is unfinished', async () => {
    const { session, entry } = lab()
    const { home, host } = entry('A')
    const { AuthResetMarkerStore } = await import('./marker')
    new AuthResetMarkerStore(home.paths.marker).begin('update', 'started', 'snap')

    await expect(session.start()).rejects.toThrow()
    expect(host.starts).toBe(0)
    expect(session.held()).toBe(true)
  })

  it('does not let a pending start open the next account’s Work home', async () => {
    const { session, entry, switchTo } = lab(['A', 'B'])
    const pending = session.start()
    switchTo('B')

    await expect(pending).rejects.toThrow('work_account_changed')
    expect(entry('A').host.starts).toBe(0)
    expect(entry('B').host.starts).toBe(0)
    await session.start()
    expect(entry('B').host.starts).toBe(1)
  })

  it('stops a server whose home is not the one this account owns', async () => {
    const { session, entry } = lab()
    const { host } = entry('A')
    const real = host.start.bind(host)
    host.start = async options => ({ ...(await real(options)), home: '/somewhere/else' })

    await expect(session.start()).rejects.toThrow('work_home_mismatch')
    expect(host.current()).toBeUndefined()
  })
})

describe('owner view', () => {
  it('pairs the first view, allows one view at a time, and gives a later view the same session without a grant', async () => {
    const { session, entry } = lab()
    const { home, host } = entry('A')
    const { made, create } = views(home)

    const first = await session.openOwnerView(create)
    expect(first.state).toBe('paired')
    expect(host.starts).toBe(1)

    await expect(session.openOwnerView(create)).rejects.toThrow('work_view_exists')

    made[0].close()
    const second = await session.openOwnerView(create)

    expect(second.state).toBe('reused')
    expect(host.starts).toBe(1) // no restart, no second grant
    expect(made[1].seen).toEqual([`${host.current()!.origin}/`])
  })

  it('after a pairing timeout past a minted session: stops, resets on the stopped home, and pairs again from a fresh grant', async () => {
    const { session, entry, cleared, events } = lab()
    const { home, host } = entry('A')
    // Each attempt gets its own partition jar here, because the failed one is wiped and a new view starts clean.
    const made: FakeView[] = []

    const create = () => {
      const view = new FakeView(home, made.length === 0 ? 'mint_then_hang' : 'ok', {})
      made.push(view)

      return view
    }

    const opened = await session.openOwnerView(create)

    expect(opened.state).toBe('paired')
    expect(home.accepts(made[0].cookie)).toBe(false) // the minted cookie is dead
    expect(home.accepts(made[1].cookie)).toBe(true)
    expect(host.starts).toBe(2)
    expect(events.filter(event => event.startsWith('stop') || event.startsWith('start'))).toEqual([
      'start:0.1.11:nocont', 'stop:0.1.11', 'start:0.1.11:nocont'
    ])
    expect(cleared).toContain(partitionFor('A'))
  })

  it('gives up after a second failure and leaves nothing paired or running with a live grant', async () => {
    const { session, entry } = lab()
    const { home } = entry('A')
    const { create } = views(home, 'mint_then_hang')

    const opened = await session.openOwnerView(create)

    expect(opened).toEqual({ state: 'failed', reason: 'timeout' })
    expect(home.sessionCount()).toBe(0)
  })
})

describe('account switch and switch-back', () => {
  it('retires A completely, keeps B apart, and refuses every old A credential on switch-back', async () => {
    const { session, entry, switchTo, cleared } = lab(['A', 'B'])
    const a = entry('A')
    const aViews = views(a.home)
    await session.openOwnerView(aViews.create)
    const oldCookie = aViews.made[0].cookie
    const strayBearer = a.home.issueSession()
    const strayGrant = a.home.createLink(false)

    await session.retire(a.account)

    expect(aViews.made[0].closed).toBe(true)
    expect(cleared).toContain(partitionFor('A'))
    expect(a.host.current()).toBeUndefined()
    expect([a.home.accepts(oldCookie), a.home.accepts(strayBearer), a.home.acceptsGrant(strayGrant)]).toEqual([false, false, false])

    switchTo('B')
    const bViews = views(entry('B').home)
    expect((await session.openOwnerView(bViews.create)).state).toBe('paired')
    expect(entry('B').home.accepts(bViews.made[0].cookie)).toBe(true)

    await session.retire(entry('B').account)
    switchTo('A')
    const back = views(a.home)

    expect((await session.openOwnerView(back.create)).state).toBe('paired')
    expect(a.home.accepts(back.made[0].cookie)).toBe(true)
    expect(a.home.accepts(oldCookie)).toBe(false)
    expect(a.host.starts).toBe(2)
  })

  it('stops the server before the reset runs, so a cached signing key cannot survive it', async () => {
    const { session, entry } = lab()
    const a = entry('A')
    await session.start()
    a.home.running = true // the fake server is up

    // retire() awaits stop() (which clears `running`) before resetting; a reset on a live home would throw.
    await expect(session.retire(a.account)).resolves.toMatchObject({ signingKeyRemoved: true })
  })
})

describe('update through the session', () => {
  it('reserves the home before preflight and reclaims once without letting another update wipe credentials', async () => {
    const { entry, events } = lab()
    const { account, home, host } = entry('A')
    const next = new FakeHost(home, events, '0.1.12')
    const target = { version: '0.1.12', resources: '/p2' }
    const npm = join(home.paths.home, 'caches', 'npm')
    const tarball = join(npm, 'runtime.tgz')
    mkdirSync(npm, { recursive: true })
    writeFileSync(tarball, 'payload')
    const clearPartition = vi.fn(async () => { expect(existsSync(tarball)).toBe(false) })
    let release!: () => void
    const verified = new Promise<void>(resolve => { release = resolve })
    const verifyPin = vi.fn(() => verified)
    const session = new WorkSession({
      account: () => account, host, clearPartition,
      authTools: () => ({ cli: home.cli(), grants: home.grants() }),
      homeRunning: () => home.running,
      update: {
        currentPin: () => ({ version: '0.1.11', resources: '/p1' }),
        hostFor: () => next,
        freeBytes: () => existsSync(tarball) ? 0 : 1e12,
        verifyPin
      }
    })

    const first = session.update(target)
    await vi.waitFor(() => expect(verifyPin).toHaveBeenCalledOnce())
    const second = session.update(target)
    const held = session.held()
    await expect(session.start()).rejects.toThrow('work_update_in_progress')
    release()
    const outcomes = await Promise.all([first, second])
    expect(held).toBe(true)
    expect(outcomes).toMatchObject([{ outcome: 'committed' }, { outcome: 'refused', reason: 'in_progress' }])
    expect(clearPartition).toHaveBeenCalledOnce()
    expect(next.starts).toBe(1)
    expect(session.held()).toBe(false)
  })

  it('does not start a trial for an outgoing account after the asynchronous snapshot', async () => {
    const { entry } = lab(['A', 'B'])
    const { account, home, host } = entry('A')
    let active = account
    const next = new FakeHost(home, [], '0.1.12')
    const session = new WorkSession({
      account: () => active, host,
      authTools: () => ({ cli: home.cli(), grants: home.grants() }),
      clearPartition: async () => undefined,
      homeRunning: () => home.running,
      update: {
        currentPin: () => ({ version: '0.1.11', resources: '/p1' }),
        hostFor: () => next,
        freeBytes: () => 1e12,
        verifyPin: async () => undefined,
        log: event => {
          if (event === 'update_reset_before_snapshot') {active = entry('B').account}
        }
      }
    })

    await expect(session.update({ version: '0.1.12', resources: '/p2' })).rejects.toThrow('work_account_changed')
    expect(next.starts).toBe(0)
    await session.retire(account)
    expect(existsSync(home.paths.marker)).toBe(false)
    expect(existsSync(home.paths.snapshot)).toBe(false)
  })

  it('stops a trial that commits during sign-out before resetting its home', async () => {
    const { entry } = lab()
    const { account, home, host } = entry('A')
    const next = new FakeHost(home, [], '0.1.12')
    let prepare!: () => void
    const prepared = new Promise<void>(resolve => { prepare = resolve })
    next.trialMode = () => ({ prepared, commit: async () => undefined })
    const session = new WorkSession({
      account: () => account, host,
      authTools: () => ({ cli: home.cli(), grants: home.grants() }),
      clearPartition: async () => undefined,
      homeRunning: () => home.running,
      update: {
        currentPin: () => ({ version: '0.1.11', resources: '/p1' }),
        hostFor: () => next,
        freeBytes: () => 1e12,
        verifyPin: async () => undefined
      }
    })

    const updating = session.update({ version: '0.1.12', resources: '/p2' })
    await vi.waitFor(() => expect(next.starts).toBe(1))
    const retiring = session.retire(account, 'sign-out')
    prepare()
    await Promise.all([updating, retiring])
    expect(next.current()).toBeUndefined()
    expect(home.running).toBe(false)
    expect(existsSync(home.paths.marker)).toBe(false)
  })

  it('closes the view and clears the partition first, then pairs the committed pin from its own grant', async () => {
    const { entry, cleared, events } = lab()
    const { account, home, host } = entry('A')
    const v2 = new FakeHost(home, events, '0.1.12')

    const session = new WorkSession({
      account: () => account,
      host,
      authTools: () => ({ cli: home.cli(), grants: home.grants() }),
      clearPartition: async partition => void cleared.push(partition),
      homeRunning: () => home.running,
      update: {
        currentPin: () => ({ version: '0.1.11', resources: '/p1' }),
        hostFor: pin => (pin.version === '0.1.12' ? v2 : host),
        freeBytes: () => 1e12,
        verifyPin: async () => undefined
      },
      pairing: { timeoutMs: 120, pollMs: 15 }
    })

    const first = views(home)
    await session.openOwnerView(first.create)
    const before = home.issueSession()

    const outcome = await session.update({ version: '0.1.12', resources: '/p2' })

    expect(outcome.outcome).toBe('committed')
    expect(first.made[0].closed).toBe(true)
    expect(cleared).toContain(partitionFor('A'))
    expect(home.accepts(before)).toBe(false)
    expect(home.accepts(first.made[0].cookie)).toBe(false)
    expect(session.held()).toBe(false)

    const after = views(home)
    expect((await session.openOwnerView(after.create)).state).toBe('paired')
    expect(v2.starts).toBe(1) // the trial's server is the one serving now
    expect(host.starts).toBe(1)
  })

  it('a refusal known up front (a downgrade) is answered BEFORE the view, the partition or the server are touched', async () => {
    const { entry, cleared } = lab()
    const { account, home, host } = entry('A')

    const session = new WorkSession({
      account: () => account,
      host,
      authTools: () => ({ cli: home.cli(), grants: home.grants() }),
      clearPartition: async partition => void cleared.push(partition),
      homeRunning: () => home.running,
      update: {
        currentPin: () => ({ version: '0.1.11', resources: '/p1' }),
        hostFor: () => host,
        freeBytes: () => 1e12,
        verifyPin: async () => undefined
      },
      pairing: { timeoutMs: 120, pollMs: 15 }
    })

    const first = views(home)
    await session.openOwnerView(first.create)
    const started = host.starts
    const cookie = first.made[0].cookie

    expect(await session.update({ version: '0.1.0', resources: '/p2' })).toEqual({ outcome: 'refused', reason: 'downgrade' })

    // nothing moved: the same view, the same server, no reset (the cookie still works), no partition cleared
    expect(first.made[0].closed).toBe(false)
    expect(cleared).toEqual([])
    expect(host.starts).toBe(started)
    expect(home.accepts(cookie)).toBe(true)
    expect(session.held()).toBe(false)
  })

  it('a pin this build ships that is newer than the committed one goes through the driver before the home opens', async () => {
    const { entry, events } = lab()
    const { account, home, host } = entry('A')
    const v2 = new FakeHost(home, events, '0.1.12')
    let shipped = { version: '0.1.11', resources: '/p1' }

    const session = new WorkSession({
      account: () => account,
      host,
      authTools: () => ({ cli: home.cli(), grants: home.grants() }),
      clearPartition: async () => undefined,
      homeRunning: () => home.running,
      update: { currentPin: () => shipped, hostFor: pin => (pin.version === '0.1.12' ? v2 : host), freeBytes: () => 1e12, verifyPin: async () => undefined },
      pairing: { timeoutMs: 120, pollMs: 15 }
    })

    await session.start() // first run: the shipped pin is the baseline
    await host.stop()
    expect(host.starts).toBe(1)

    // the app was replaced by a build that ships 0.1.12
    shipped = { version: '0.1.12', resources: '/p2' }
    const before = home.issueSession()
    const incarnation = await session.start()

    expect(v2.starts).toBe(1) // the trial was the start
    expect(host.starts).toBe(1) // the old binary never ran again, and the new one never started outside the driver
    expect(incarnation.home).toBe(home.paths.home)
    expect(home.accepts(before)).toBe(false) // the update reset the home first
    expect(session.held()).toBe(false)
  })

  it('an installed upgrade whose trial fails ends stopped: the restored database is untouched and no binary starts after the restore', async () => {
    const { entry, events } = lab()
    const { account, home, host } = entry('A')
    const v2 = new FakeHost(home, events, '0.1.12')
    let shipped = { version: '0.1.11', resources: '/p1' }

    const session = new WorkSession({
      account: () => account,
      host,
      authTools: () => ({ cli: home.cli(), grants: home.grants() }),
      clearPartition: async () => undefined,
      homeRunning: () => home.running,
      // The previous binary is not part of the new build: only the shipped pin has a host that is not the old one.
      update: { currentPin: () => shipped, hostFor: pin => (pin.version === '0.1.12' ? v2 : host), freeBytes: () => 1e12, verifyPin: async () => undefined },
      pairing: { timeoutMs: 120, pollMs: 15 }
    })

    writeFileSync(`${home.paths.database}-wal`, 'wal-before')
    await session.start() // the home last committed 0.1.11
    await host.stop()

    // The app was replaced by a build that ships 0.1.12, whose migration fails (and would fail again on a second start).
    shipped = { version: '0.1.12', resources: '/p2' }

    v2.migrate = h => {
      writeFileSync(`${h.paths.database}-wal`, 'wal-after-migration')

      throw new Error('migration_failed')
    }

    events.length = 0
    // The summary code keeps the trial's own reason, so the first launch can record it.
    await expect(session.start()).rejects.toMatchObject({ code: 'work_update_rolled_back', detail: 'migration_failed' })

    // exactly one start of the new binary, the failed trial; nothing after the restore
    expect(events.filter(event => event.startsWith('start:'))).toEqual(['start:0.1.12:nocont:trial'])
    expect(events.at(-1)).toBe('stop:0.1.12')
    expect(readFileSync(`${home.paths.database}-wal`, 'utf8')).toBe('wal-before')
    expect(home.running).toBe(false)
    expect(host.starts).toBe(1)
    expect(session.held()).toBe(false)
  })

  it('a shipped pin below the committed one never starts', async () => {
    const { entry, events } = lab()
    const { account, home, host } = entry('A')
    const v2 = new FakeHost(home, events, '0.1.12')
    let shipped = { version: '0.1.11', resources: '/p1' }

    const session = new WorkSession({
      account: () => account,
      host,
      authTools: () => ({ cli: home.cli(), grants: home.grants() }),
      clearPartition: async () => undefined,
      homeRunning: () => home.running,
      update: { currentPin: () => shipped, hostFor: pin => (pin.version === '0.1.12' ? v2 : host), freeBytes: () => 1e12, verifyPin: async () => undefined },
      pairing: { timeoutMs: 120, pollMs: 15 }
    })

    // the home last committed 0.1.11
    shipped = { version: '0.1.11', resources: '/p1' }
    await session.start()
    await host.stop()

    shipped = { version: '0.1.12', resources: '/p2' }
    expect(v2.starts).toBe(0)
    expect(host.starts).toBe(1)

    shipped = { version: '0.1.10', resources: '/p0' }
    await expect(session.start()).rejects.toMatchObject({ code: 'work_pin_downgrade' })
    expect(host.starts).toBe(1)
  })
})

it('shares recovery and pin setup when background warmup overlaps first open', async () => {
  const { session } = lab()
  const first = session.start()
  const second = session.start()
  expect(second).toBe(first)
  const [a, b] = await Promise.all([first, second])
  expect(a).toBe(b)
})

it('joins background startup before a sign-out restart stops and resets the server', async () => {
  const { session, entry } = lab()
  const { host } = entry('A')
  const original = host.start.bind(host)
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const start = vi.spyOn(host, 'start').mockImplementationOnce(async options => {
    await gate
    return original(options)
  })
  const stop = vi.spyOn(host, 'stop')
  const warming = session.start()
  await vi.waitFor(() => expect(start).toHaveBeenCalled())
  const restarting = session.restart('sign-out')
  await Promise.resolve()
  expect(stop).not.toHaveBeenCalled()
  release()
  await warming
  await restarting
  expect(stop).toHaveBeenCalledOnce()
  expect(host.starts).toBe(2)
})


it('awaits background startup before an explicit update preflights and replaces the pin', async () => {
  const { entry } = lab()
  const { account, home, host } = entry('A')
  const next = new FakeHost(home, [], '0.1.12')
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  const original = host.start.bind(host)
  const starting = vi.spyOn(host, 'start').mockImplementationOnce(async options => {
    await pending
    return original(options)
  })
  const stop = vi.spyOn(host, 'stop')
  const session = new WorkSession({
    account: () => account, host,
    authTools: () => ({ cli: home.cli(), grants: home.grants() }),
    clearPartition: async () => undefined,
    homeRunning: () => home.running,
    update: {
      currentPin: () => ({ version: '0.1.11', resources: '/p1' }),
      hostFor: pin => pin.version === '0.1.12' ? next : host,
      freeBytes: () => 1e12,
      verifyPin: async () => undefined
    }
  })
  const warm = session.start()
  await vi.waitFor(() => expect(starting).toHaveBeenCalled())
  const update = session.update({ version: '0.1.12', resources: '/p2' })
  await Promise.resolve()
  expect(stop).not.toHaveBeenCalled()
  release()
  await warm
  expect(await update).toMatchObject({ outcome: 'committed' })
  expect(next.starts).toBe(1)
})

describe('W1a view-state recovery ordering and scoped wipes', () => {
  it('runs prepareViewStateRecovery before any view creation and before a pending runtime update wipe on first launch', async () => {
    const { entry, events } = lab()
    const { account, home, host } = entry('A')
    const v2 = new FakeHost(home, events, '0.1.36')
    const order: string[] = []

    const session = new WorkSession({
      account: () => account,
      host,
      authTools: () => ({ cli: home.cli(), grants: home.grants() }),
      prepareViewStateRecovery: () => { order.push('prepare-recovery') },
      clearPartition: async (_partition, scope) => { order.push(`clear:${scope}`) },
      homeRunning: () => home.running,
      update: {
        currentPin: () => ({ version: '0.1.35', resources: '/p1' }),
        hostFor: pin => (pin.version === '0.1.36' ? v2 : host),
        freeBytes: () => 1e12,
        verifyPin: async () => undefined
      }
    })

    // First launch triggers start -> prepareViewStateRecovery runs before host.start.
    await session.start()
    expect(order).toEqual(['prepare-recovery'])

    // Explicit runtime update refreshes recovery capture and clears partition with 'credentials' scope.
    const outcome = await session.update({ version: '0.1.36', resources: '/p2' })
    expect(outcome.outcome).toBe('committed')
    expect(order).toEqual(['prepare-recovery', 'prepare-recovery', 'clear:credentials'])
  })

  it('shipped-pin update (closeViews: false) runs recovery capture first and then wipes credentials before starting the new pin', async () => {
    const { entry, events } = lab()
    const { account, home, host } = entry('A')
    const v2 = new FakeHost(home, events, '0.1.36')
    let shipped = { version: '0.1.35', resources: '/p1' }
    const order: string[] = []

    v2.onStart = () => { order.push('v2-start') }

    const session = new WorkSession({
      account: () => account,
      host,
      authTools: () => ({ cli: home.cli(), grants: home.grants() }),
      prepareViewStateRecovery: () => { order.push('prepare-recovery') },
      clearPartition: async (_partition, scope) => { order.push(`clear:${scope}`) },
      homeRunning: () => home.running,
      update: {
        currentPin: () => shipped,
        hostFor: pin => (pin.version === '0.1.36' ? v2 : host),
        freeBytes: () => 1e12,
        verifyPin: async () => undefined
      }
    })

    // First launch adopts 0.1.35 baseline.
    await session.start()
    await host.stop()
    order.length = 0

    // App restarts with newly shipped 0.1.36 pin -> applyShippedPin runs with closeViews: false.
    shipped = { version: '0.1.36', resources: '/p2' }
    const incarnation = await session.start()
    expect(incarnation.home).toBe(home.paths.home)
    expect(order).toEqual(['prepare-recovery', 'clear:credentials', 'v2-start'])
  })

  it('refused shipped-pin update (low disk) does NOT call clearPartition', async () => {
    const { entry, events } = lab()
    const { account, home, host } = entry('A')
    const v2 = new FakeHost(home, events, '0.1.36')
    let shipped = { version: '0.1.35', resources: '/p1' }
    let freeBytes = 1e12
    const cleared: string[] = []

    const session = new WorkSession({
      account: () => account,
      host,
      authTools: () => ({ cli: home.cli(), grants: home.grants() }),
      clearPartition: async (partition, scope) => { cleared.push(`${partition}:${scope}`) },
      homeRunning: () => home.running,
      update: {
        currentPin: () => shipped,
        hostFor: pin => (pin.version === '0.1.36' ? v2 : host),
        freeBytes: () => freeBytes,
        verifyPin: async () => undefined
      }
    })

    // First launch adopts 0.1.35 baseline.
    await session.start()
    await host.stop()
    expect(cleared).toEqual([])

    // Low disk refuses the shipped-pin update BEFORE any credential wipe runs.
    shipped = { version: '0.1.36', resources: '/p2' }
    freeBytes = 0
    await expect(session.start()).rejects.toMatchObject({ code: 'work_update_insufficient_space' })
    expect(cleared).toEqual([])
    expect(v2.starts).toBe(0)
  })

  it('shipped-pin start() reclaims work/server/caches/npm on insufficient_space, logs update_reclaimed_npm_cache, and succeeds when space becomes sufficient', async () => {
    const { entry, events } = lab()
    const { account, home, host } = entry('A')
    const v2 = new FakeHost(home, events, '0.1.53')
    let shipped = { version: '0.1.52', resources: '/p1' }
    const logs: string[] = []
    const cachesDir = join(home.paths.home, 'caches')
    const npmDir = join(cachesDir, 'npm')
    const tarball = join(npmDir, 'codex-cache.tgz')
    const antigravity = join(cachesDir, 'antigravity.json')

    const session = new WorkSession({
      account: () => account,
      host,
      authTools: () => ({ cli: home.cli(), grants: home.grants() }),
      clearPartition: async () => undefined,
      homeRunning: () => home.running,
      update: {
        currentPin: () => shipped,
        hostFor: pin => (pin.version === '0.1.53' ? v2 : host),
        freeBytes: () => (existsSync(tarball) ? 1024 : 1e12),
        verifyPin: async () => undefined,
        log: event => void logs.push(event)
      }
    })

    // First launch adopts 0.1.52 baseline.
    await session.start()
    await host.stop()

    // Populate transient npm cache + sibling cache file.
    mkdirSync(npmDir, { recursive: true })
    writeFileSync(tarball, 'z'.repeat(4096))
    writeFileSync(antigravity, '{"ok":true}')

    // Shipped 0.1.53 initially hits insufficient_space, reclaims caches/npm, re-checks free space, and commits.
    shipped = { version: '0.1.53', resources: '/p2' }
    const incarnation = await session.start()

    expect(incarnation.home).toBe(home.paths.home)
    expect(v2.starts).toBe(1)
    expect(logs).toContain('update_reclaimed_npm_cache')
    expect(existsSync(tarball)).toBe(false)
    expect(readFileSync(antigravity, 'utf8')).toBe('{"ok":true}')
    expect(existsSync(home.paths.database)).toBe(true)
  })

  it('refreshes prepareViewStateRecovery on same-process restart instead of latching stale initial capture', async () => {
    const { entry } = lab()
    const { account, home, host } = entry('A')
    let captures = 0

    const session = new WorkSession({
      account: () => account,
      host,
      authTools: () => ({ cli: home.cli(), grants: home.grants() }),
      prepareViewStateRecovery: () => { captures += 1 },
      clearPartition: async () => undefined,
      homeRunning: () => home.running
    })

    await session.start()
    expect(captures).toBe(1)

    await session.restart('pairing-failed')
    expect(captures).toBe(2)
  })

  it('runs prepareViewStateRecovery before clearPartition even when update() is called before start(), and clears markers on retire()', async () => {
    const { entry, events } = lab()
    const { account, home, host } = entry('A')
    const v2 = new FakeHost(home, events, '0.1.36')
    const order: string[] = []
    recordWorkPort(home.paths.port, 54300)
    writeFileDurably(home.paths.viewStateImport, JSON.stringify({ version: 1, targetOrigin: 'http://127.0.0.1:54300', importedOrigins: [], updatedAt: '2026-12-08T00:00:00.000Z' }))

    const session = new WorkSession({
      account: () => account,
      host,
      authTools: () => ({ cli: home.cli(), grants: home.grants() }),
      prepareViewStateRecovery: () => { order.push('prepare-recovery') },
      clearViewStateRecovery: () => { order.push('clear-recovery') },
      clearPartition: async (_partition, scope) => { order.push(`clear:${scope}`) },
      homeRunning: () => home.running,
      update: {
        currentPin: () => ({ version: '0.1.35', resources: '/p1' }),
        hostFor: pin => (pin.version === '0.1.36' ? v2 : host),
        freeBytes: () => 1e12,
        verifyPin: async () => undefined
      }
    })

    await session.update({ version: '0.1.36', resources: '/p2' })
    expect(order).toEqual(['prepare-recovery', 'clear:credentials'])

    await session.retire(account, 'sign-out')
    expect(order).toEqual(['prepare-recovery', 'clear:credentials', 'clear:all', 'clear-recovery'])
    expect(existsSync(home.paths.port)).toBe(false)
    expect(existsSync(home.paths.viewStateImport)).toBe(false)
  })
})
