import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import { writeFileDurably } from '../work/session/files'
import { workAccountRoot, workSessionPaths } from '../work/session/paths'
import { WorkSessionError } from '../work/session/redact'

import { confirmHealthyStart, retireBackup } from './cleanup'
import { finishStartup, waitForWorkResumeOwner, type WorkResumeBlock } from './first-launch'
import { recoverStagedSwap } from './recovery'
import { swapSync } from './state'
import {
  markerExists,
  markStarted,
  readInstallFailure,
  readJournal,
  readLaunchFailure,
  recordInstallFailure,
  recordLaunchFailure,
  removeJournal,
  stageRoot,
  writeJournal
} from './store'
import { temporaryRoots } from './test-fixtures'
import { selectedWorkUpdate, stagedWorkSelection } from './work-selection'

const roots = temporaryRoots()

afterEach(roots.cleanup)

const ID = 'com.atum.matrix-candidate'

/**
 * A virtual clock with a time-ordered timer queue: the earliest pending sleep fires next and advances the clock, one per
 * turn of the event loop (so a race settles, and cancels its other timers, before the next one fires). A cancelled
 * sleep resolves without advancing it. A 90 s wait takes no real time.
 */
function clock() {
  let now = 0
  let scheduled = false
  const timers: { at: number; resolve: () => void; signal?: AbortSignal }[] = []

  const tick = () => {
    scheduled = false

    for (const timer of timers.filter(each => each.signal?.aborted)) {
      timers.splice(timers.indexOf(timer), 1)
      timer.resolve()
    }

    if (!timers.length) {return}
    timers.sort((a, b) => a.at - b.at)
    const next = timers.shift()!

    now = Math.max(now, next.at)
    next.resolve()

    if (timers.length) {schedule()}
  }

  const schedule = () => {
    if (!scheduled) {
      scheduled = true
      setImmediate(tick)
    }
  }

  return {
    now: () => now,
    set: (value: number) => {now = value},
    sleep: (ms: number, signal?: AbortSignal) => new Promise<void>(resolve => {
      timers.push({ at: now + ms, resolve, signal })
      signal?.addEventListener('abort', schedule, { once: true })
      schedule()
    })
  }
}

/** The owner wait as main-work.ts wires it, with a virtual clock and counted reads. */
function ownerWait(time: ReturnType<typeof clock>, options: {
  local?: () => WorkResumeBlock | undefined
  ready?: () => WorkResumeBlock | undefined
  resolve?: () => Promise<void>
  log?: string[]
}) {
  const reads = vi.fn(options.resolve ?? (async () => {}))
  const { local: localBlock } = options

  return {
    reads,
    run: () => waitForWorkResumeOwner({
      localBlock: localBlock ?? (() => undefined),
      resolve: reads,
      ready: options.ready ?? (() => undefined),
      log: line => options.log?.push(line),
      ...time
    })
  }
}

/**
 * The state right after a paired Desktop + Work swap, before the new version proves itself: the new bundle in the
 * target, the signed backup, a journal carrying the Work plan, and the Work home still on the previous pin.
 */
async function pairedSwap() {
  const home = await roots.make()
  const root = stageRoot(home, ID)
  const target = path.join(home, 'Applications', 'Atum.app')
  const backup = path.join(root, 'previous.app')
  const next = path.join(root, 'update-abc123', 'Atum.app')
  const userData = path.join(home, 'userdata')
  const handoffDirectory = path.join(userData, 'update-handoff')
  const work = { id: randomUUID(), accountKey: 'a'.repeat(64), pin: '0.1.39' }

  const write = async (bundle: string, text: string) => {
    await fs.mkdir(bundle, { recursive: true })
    await fs.writeFile(path.join(bundle, 'version'), text)
  }

  await write(target, 'new')
  await write(backup, 'old')
  await fs.mkdir(path.dirname(next), { recursive: true })
  await fs.mkdir(handoffDirectory, { recursive: true })
  writeJournal(root, { v: 2, target, backup, next, fromVersion: '0.20.71', toVersion: '0.20.72', relaunch: true, work })
  const journal = readJournal(home, root)!
  const updateState = workSessionPaths({ root: workAccountRoot(userData, work.accountKey) }).updateState

  writeFileDurably(updateState, JSON.stringify({ version: 1, pin: '0.1.38', committed: [] }))
  // The new version owns the instance lock (main.ts markStarted) and is alive: this test process stands in for it.
  markStarted(handoffDirectory, process.pid)

  const commitWork = () => stagedWorkSelection({ home, root, original: readJournal(home, root)! })
    .select(() => writeFileDurably(updateState, JSON.stringify({ version: 1, pin: work.pin, committed: [work.id] })))

  const timers: (NodeJS.Timeout | null)[] = []

  const confirm = vi.fn(() => {
    timers.push(confirmHealthyStart({ home, id: ID, bundle: target, handoffDirectory, version: '0.20.72', log: () => {} }))
  })

  const quit = vi.fn()
  const log: string[] = []
  let retry: (() => Promise<void>) | undefined
  let closing = false

  onTestFinished(() => {for (const timer of timers) {if (timer) {clearTimeout(timer)}}})

  /** main.ts's `finishStartup` wiring, with the real journal, markers, Work selection and launch-failure record. */
  const startup = (resumeWork: () => Promise<unknown>, startChat: () => Promise<void> = async () => {}) => finishStartup({
    startChat,
    chatFailed: (_code, complete) => {retry = complete},
    resumeWork: async () => {await resumeWork()},
    workSelected: () => selectedWorkUpdate(userData, journal),
    confirm,
    rollBack: cause => {
      recordLaunchFailure(root, journal.toVersion, cause)

      if (!closing) {quit()}
    },
    unconfirmed: cause => recordLaunchFailure(root, journal.toVersion, cause),
    log: line => log.push(line)
  })

  /** What the update launcher does when the new version exits without `shown` (waiter.ts step 4). */
  const launcherGivesUp = () => fs.writeFile(path.join(handoffDirectory, 'gave-up'), '')

  /** The signed backup starting: by the launcher after it gave up, or by hand (a Dock bookmark). */
  const backupLaunch = (extra: Partial<Parameters<typeof recoverStagedSwap>[0]> = {}) => {
    const opened: string[] = []
    const exits = { count: 0 }

    return {
      opened, exits,
      result: recoverStagedSwap({
        home, id: ID, bundle: backup, handoffDirectory, log: line => log.push(line), workSelected: j => selectedWorkUpdate(userData, j),
        exit: () => {exits.count++}, open: async bundle => {opened.push(bundle)}, verify: async () => {}, terminate: async () => {},
        ...extra
      })
    }
  }

  const text = (bundle: string) => fs.readFile(path.join(bundle, 'version'), 'utf8')

  return {
    home, root, target, backup, next, userData, handoffDirectory, work, journal, commitWork, confirm, quit, log, write,
    startup, launcherGivesUp, backupLaunch, text,
    retry: () => retry,
    setClosing: (value: boolean) => {closing = value}
  }
}

describe('waiting for the Work owner on the first launch after an update', () => {
  it('(1) waits out an owner and a device enrollment that are not ready yet, then resumes', async () => {
    const time = clock()
    const log: string[] = []

    const { run } = ownerWait(time, {
      log, ready: () => time.now() < 2_000 ? 'owner_unresolved' : time.now() < 6_000 ? 'device_unenrolled' : undefined
    })

    const waited = await run()

    expect(waited).toBeGreaterThanOrEqual(6_000)
    expect(waited).toBeLessThan(12_000)
    expect(log).toEqual([
      '[atum-work] update resume_waiting reason=owner_unresolved waited_ms=0',
      expect.stringMatching(/^\[atum-work\] update resume_waiting reason=device_unenrolled waited_ms=\d+$/u),
      expect.stringMatching(/^\[atum-work\] update resume_ready waited_ms=\d+$/u)
    ])
  })

  it('stays silent when everything is ready at once', async () => {
    const log: string[] = []

    expect(await ownerWait(clock(), { log }).run()).toBe(0)
    expect(log).toEqual([])
  })

  it('(2) gives up at the absolute 90 s deadline and names what was missing', async () => {
    const time = clock()
    const log: string[] = []

    await expect(ownerWait(time, { log, ready: () => 'device_unenrolled' }).run()).rejects.toMatchObject({
      message: 'work_update_owner_unavailable', block: 'device_unenrolled', waitedMs: 90_000
    })
    expect(time.now()).toBe(90_000)
    expect(log.at(-1)).toBe('[atum-work] update resume_unavailable reason=device_unenrolled waited_ms=90000')
  })

  it('(2) a read still in flight at the deadline does not extend it, and its late success is not accepted', async () => {
    const time = clock()
    let late!: () => void
    const hung = new Promise<void>(resolve => {late = resolve})
    const ready = vi.fn((): WorkResumeBlock | undefined => 'owner_unresolved')
    const started: number[] = []

    // Reads answer at once until 80 s; the next one, started well before the deadline, never answers in time.
    const { run } = ownerWait(time, { ready, resolve: () => {
      started.push(time.now())

      return time.now() < 80_000 ? Promise.resolve() : hung
    } })

    await expect(run()).rejects.toMatchObject({ block: 'owner_unresolved', waitedMs: 90_000 })
    expect(time.now()).toBe(90_000)
    // The hung read really was in flight: started before the deadline, and the deadline still held.
    expect(started.at(-1)).toBeGreaterThanOrEqual(80_000)
    expect(started.at(-1)).toBeLessThan(90_000)
    const looked = ready.mock.calls.length

    ready.mockReturnValue(undefined)
    late()
    await hung
    expect(ready).toHaveBeenCalledTimes(looked)
  })

  it('(R3-6) a read that settles just after the deadline is not accepted', async () => {
    const time = clock()
    let answered = false

    const { run } = ownerWait(time, {
      ready: () => answered ? undefined : 'owner_unresolved',
      resolve: async () => {
        if (time.now() >= 85_000) {
          time.set(90_001)
          answered = true
        }
      }
    })

    await expect(run()).rejects.toMatchObject({ block: 'owner_unresolved', waitedMs: 90_001 })
  })

  it('(R3-6) a quit committed while the owner read is still pending ends the wait promptly as `quitting`', async () => {
    const time = clock()
    const log: string[] = []

    const { run } = ownerWait(time, {
      log,
      local: () => time.now() >= 1_000 ? 'quitting' : undefined,
      resolve: () => new Promise<void>(() => undefined)
    })

    await expect(run()).rejects.toMatchObject({ block: 'quitting' })
    expect(time.now()).toBeLessThan(2_000)
    expect(log.at(-1)).toMatch(/^\[atum-work\] update resume_unavailable reason=quitting waited_ms=1\d{3}$/u)
  })

  it.each([
    ['quitting', 'work_update_owner_unavailable'],
    ['signed_out', 'work_update_owner_unavailable'],
    ['account_changed', 'work_update_owner_unavailable'],
    ['work_off', 'work_update_owner_unavailable'],
    ['pin_mismatch', 'work_update_pin_mismatch']
  ] as const)('(3) fails at once on a local block (%s), before any network read', async (block, code) => {
    const log: string[] = []
    const { run, reads } = ownerWait(clock(), { log, local: () => block, ready: () => 'owner_unresolved' })

    await expect(run()).rejects.toThrow(code)
    expect(reads).not.toHaveBeenCalled()
    expect(log).toEqual([`[atum-work] update resume_unavailable reason=${block} waited_ms=0`])
  })

  it('(3) an account change during the read wins over the read’s result', async () => {
    let local: WorkResumeBlock | undefined
    const ready = vi.fn((): WorkResumeBlock | undefined => undefined)
    const { run } = ownerWait(clock(), { local: () => local, ready, resolve: async () => {local = 'account_changed'} })

    await expect(run()).rejects.toMatchObject({ block: 'account_changed' })
    expect(ready).not.toHaveBeenCalled()
  })
})

describe('the first launch after a paired Desktop + Work update', () => {
  it('(1) readiness at +6 s: no quit, Work commits, the launch is confirmed', async () => {
    const w = await pairedSwap()
    const time = clock()
    const { run } = ownerWait(time, { ready: () => time.now() < 6_000 ? 'device_unenrolled' : undefined })

    await w.startup(async () => {
      await run()
      w.commitWork()
    })

    expect(w.quit).not.toHaveBeenCalled()
    expect(w.confirm).toHaveBeenCalledTimes(1)
    expect(markerExists(w.handoffDirectory, 'shown')).toBe(true)
    expect(selectedWorkUpdate(w.userData, w.journal)).toBe(true)
    const late = w.backupLaunch()

    expect(await late.result).toBe(true)
    expect(await w.text(w.target)).toBe('new')
  })

  it('(2) readiness never arrives: quits at the deadline, and the rollback records exactly why', async () => {
    const w = await pairedSwap()
    const time = clock()
    const { run } = ownerWait(time, { ready: () => 'device_unenrolled' })

    await w.startup(run)

    expect(w.quit).toHaveBeenCalledTimes(1)
    expect(w.confirm).not.toHaveBeenCalled()
    expect(markerExists(w.handoffDirectory, 'shown')).toBe(false)
    await w.launcherGivesUp()
    expect(await w.backupLaunch().result).toBe(true)
    expect(await w.text(w.target)).toBe('old')
    expect(readInstallFailure(w.root)?.reason).toBe(
      'Rolled back after launch failure (restore-failed-update: work:work_update_owner_unavailable reason=device_unenrolled waited_ms=90000)'
    )
    // No Desktop N+1 is left on a Work home at the previous pin: the pair went back together.
    expect(readJournal(w.home, w.root)).toBeNull()
  })

  it('(3) a sign-out during the wait rolls back at once, without a network read', async () => {
    const w = await pairedSwap()
    const { run, reads } = ownerWait(clock(), { local: () => 'signed_out' })

    await w.startup(run)

    expect(reads).not.toHaveBeenCalled()
    expect(w.quit).toHaveBeenCalledTimes(1)
    expect(readLaunchFailure(w.root, '0.20.72')).toBe('work:work_update_owner_unavailable reason=signed_out waited_ms=0')
  })

  it('a person quitting during the wait: the launch is not confirmed, the cause is recorded, and no second quit is asked for', async () => {
    const w = await pairedSwap()

    w.setClosing(true)
    await w.startup(ownerWait(clock(), { local: () => 'quitting' }).run)

    expect(w.quit).not.toHaveBeenCalled()
    expect(w.confirm).not.toHaveBeenCalled()
    expect(readLaunchFailure(w.root, '0.20.72')).toBe('work:work_update_owner_unavailable reason=quitting waited_ms=0')
  })

  it('(4) a chat-engine error, then a successful Try again with Work pending, finishes start-up: shown, no rollback', async () => {
    const w = await pairedSwap()
    const resumeWork = vi.fn(async () => {w.commitWork()})

    await w.startup(resumeWork, async () => {throw new Error('matrix_operation_failed')})

    expect(w.log).toContain('[Matrix] startup failed code=matrix_operation_failed')
    expect(resumeWork).not.toHaveBeenCalled()
    expect(w.confirm).not.toHaveBeenCalled()
    expect(w.quit).not.toHaveBeenCalled()
    expect(readLaunchFailure(w.root, '0.20.72')).toBe('matrix:matrix_operation_failed')

    // Try again started the engine (main.ts 'retry'): the same completion runs, once.
    await w.retry()!()
    await w.retry()!()
    expect(resumeWork).toHaveBeenCalledTimes(1)
    expect(w.confirm).toHaveBeenCalledTimes(1)
    expect(markerExists(w.handoffDirectory, 'shown')).toBe(true)
    // The earlier cause is gone, and a later backup launch leaves the healthy update in place.
    expect(readLaunchFailure(w.root, '0.20.72')).toBeNull()
    expect(await w.backupLaunch().result).toBe(true)
    expect(await w.text(w.target)).toBe('new')
  })

  it('(8) a genuine Work failure before selection rolls both halves back and records the specific code', async () => {
    const w = await pairedSwap()

    await w.startup(async () => {throw new WorkSessionError('work_update_rolled_back', 'work_trial_deadline')})

    expect(w.quit).toHaveBeenCalledTimes(1)
    await w.launcherGivesUp()
    expect(await w.backupLaunch().result).toBe(true)
    expect(await w.text(w.target)).toBe('old')
    expect(readInstallFailure(w.root)?.reason).toBe(
      'Rolled back after launch failure (restore-failed-update: work:work_update_rolled_back cause=work_trial_deadline)'
    )
  })

  it('(8) a build whose Work pin does not match the plan rolls back too', async () => {
    const w = await pairedSwap()

    await w.startup(ownerWait(clock(), { local: () => 'pin_mismatch' }).run)

    expect(w.quit).toHaveBeenCalledTimes(1)
    expect(readLaunchFailure(w.root, '0.20.72')).toBe('work:work_update_pin_mismatch reason=pin_mismatch waited_ms=0')
  })

  it('a Work failure after Work already selected the new pin keeps this version (the previous one could not run it)', async () => {
    const w = await pairedSwap()

    w.commitWork()
    await w.startup(async () => {throw new WorkSessionError('work_update_activation_unconfirmed')})

    expect(w.quit).not.toHaveBeenCalled()
    expect(w.confirm).toHaveBeenCalledTimes(1)
  })

  it('an ordinary launch with nothing pending is confirmed and logs nothing about updates', async () => {
    const w = await pairedSwap()

    await w.startup(async () => {})
    expect(w.confirm).toHaveBeenCalledTimes(1)
    expect(w.log).toEqual([])
  })
})

/** The process table with this test process standing in for the new version: its executable inside `bundle`. */
const runningFrom = (bundle: string) => async () => [{ pid: process.pid, ppid: 1, command: path.join(bundle, 'Contents', 'MacOS', 'Atum') }]

describe('(5) the signed backup launched while the new version is still waiting', () => {
  it('(R3-5) leaves a verified, recently started new version alone when the launcher has not given up', async () => {
    const w = await pairedSwap()
    const launch = w.backupLaunch({ processes: runningFrom(w.target) })

    expect(await launch.result).toBe(true)
    expect(await w.text(w.target)).toBe('new')
    expect(await w.text(w.backup)).toBe('old')
    expect(readJournal(w.home, w.root)).not.toBeNull()
    expect(launch.opened).toEqual([w.target])
    expect(launch.exits.count).toBe(1)
    expect(readInstallFailure(w.root)).toBeNull()
  })

  it('restores once the launcher gave up, even while the new version is still alive', async () => {
    const w = await pairedSwap()

    await w.launcherGivesUp()
    expect(await w.backupLaunch().result).toBe(true)
    expect(await w.text(w.target)).toBe('old')
  })

  it('restores when the new version is not running', async () => {
    const w = await pairedSwap()

    expect(await w.backupLaunch({ alive: () => false }).result).toBe(true)
    expect(await w.text(w.target)).toBe('old')
    expect(readInstallFailure(w.root)?.reason).toBe('Rolled back after launch failure (restore-failed-update: not_confirmed_healthy)')
  })

  it('restores when nothing ever started', async () => {
    const w = await pairedSwap()

    await fs.rm(path.join(w.handoffDirectory, 'started'))
    expect(await w.backupLaunch().result).toBe(true)
    expect(await w.text(w.target)).toBe('old')
    expect(readInstallFailure(w.root)?.reason).toBe('Rolled back after launch failure (restore-failed-update: did_not_start)')
  })

  it('(R3-3) restores when the recorded start is older than the launcher’s live limit (a hung manual launch after a reboot)', async () => {
    const w = await pairedSwap()

    markStarted(w.handoffDirectory, process.pid, Date.now() - 301_000)
    expect(await w.backupLaunch({ processes: runningFrom(w.target) }).result).toBe(true)
    expect(await w.text(w.target)).toBe('old')
  })

  it('(R3-4) restores when the live pid is not the new version (a recycled pid)', async () => {
    const w = await pairedSwap()

    expect(await w.backupLaunch({ processes: runningFrom(path.join(w.home, 'Elsewhere', 'Other.app')) }).result).toBe(true)
    expect(await w.text(w.target)).toBe('old')
  })

  it('restores when the process table cannot be read', async () => {
    const w = await pairedSwap()

    expect(await w.backupLaunch({ processes: async () => {throw new Error('ps failed')} }).result).toBe(true)
    expect(await w.text(w.target)).toBe('old')
  })

  it('(R3-1) the redirect holds no recovery lock: Work can durably select the new pin while it is in progress', async () => {
    const w = await pairedSwap()
    let finish!: () => void
    const opening = new Promise<void>(resolve => {finish = resolve})
    let entered!: () => void
    const inOpen = new Promise<void>(resolve => {entered = resolve})
    const launch = w.backupLaunch({ processes: runningFrom(w.target), open: async () => {entered(); await opening} })

    await inOpen
    expect(() => w.commitWork()).not.toThrow()
    expect(selectedWorkUpdate(w.userData, w.journal)).toBe(true)
    finish()
    expect(await launch.result).toBe(true)
    expect(await w.text(w.target)).toBe('new')
  })

  it('(R3-2) a backup the launcher opens (gave-up) during another backup’s redirect still restores', async () => {
    const w = await pairedSwap()
    let finish!: () => void
    const opening = new Promise<void>(resolve => {finish = resolve})
    let entered!: () => void
    const inOpen = new Promise<void>(resolve => {entered = resolve})
    const manual = w.backupLaunch({ processes: runningFrom(w.target), open: async () => {entered(); await opening} })

    await inOpen
    await w.launcherGivesUp()
    expect(await w.backupLaunch({ processes: runningFrom(w.target) }).result).toBe(true)
    expect(await w.text(w.target)).toBe('old')
    finish()
    await manual.result
  })
})

/**
 * Hop 1 (0.20.72 -> fixed): the swap, the launcher and the backup's recovery are 0.20.72 code. These fixtures do what
 * 0.20.72 does: its install removes `prepared.json` and clears only `started` and `shown`; its launcher writes no
 * `gave-up`; its recovery ignores `launch-failure.json`, renames the failed bundle `.failed-<ts>` and records a generic
 * reason. Only the fixed new process's own behaviour (the wait, the logging, the completion) applies.
 */
describe('(6) mixed-version first hop: the old side is 0.20.72', () => {
  /** 0.20.72's recovery in its backup (no `gave-up` check, cause file ignored and left in place). */
  const oldSideRecover = async (w: Awaited<ReturnType<typeof pairedSwap>>) => {
    swapSync(w.target, w.backup, `${w.next}.failed-${Date.now()}`)
    recordInstallFailure(w.root, '0.20.71', '0.20.72', 'Rolled back after launch failure (restore-failed-update)')
    removeJournal(w.root)
  }

  /** 0.20.72 staging the same version again and swapping it in (fresh journal, no `prepared.json`, cause file kept). */
  const oldSideRetry = async (w: Awaited<ReturnType<typeof pairedSwap>>) => {
    await w.write(w.next, 'new')
    await fs.rm(path.join(w.handoffDirectory, 'shown'), { force: true })
    swapSync(w.target, w.next, w.backup)
    writeJournal(w.root, { ...w.journal })
    markStarted(w.handoffDirectory, process.pid)
  }

  it('success path: the fixed build confirms, clears a stale cause and the old side’s leftovers retire normally', async () => {
    const w = await pairedSwap()

    recordLaunchFailure(w.root, '0.20.72', 'work:work_update_owner_unavailable reason=owner_unresolved waited_ms=90000')
    await w.write(`${w.next}.failed-1`, 'stale')
    const time = clock()
    const { run } = ownerWait(time, { ready: () => time.now() < 6_000 ? 'owner_unresolved' : undefined })

    await w.startup(async () => {
      await run()
      w.commitWork()
    })

    expect(w.quit).not.toHaveBeenCalled()
    expect(markerExists(w.handoffDirectory, 'shown')).toBe(true)
    expect(readLaunchFailure(w.root, '0.20.72')).toBeNull()
    // Work moved, so the backup and the whole staging directory (with the `.failed-` leftover) retire.
    expect(await retireBackup({
      home: w.home, id: ID, bundle: w.target, handoffDirectory: w.handoffDirectory, log: () => {},
      canRetire: journal => selectedWorkUpdate(w.userData, journal),
      remove: async (...paths) => {for (const each of paths) {await fs.rm(each, { recursive: true, force: true })}

 return true}
    })).toBe(true)
    await expect(fs.stat(path.dirname(w.next))).rejects.toThrow()
    expect(readJournal(w.home, w.root)).toBeNull()
  })

  it('rollback, then retry: the old side ignores the cause; the fixed build’s next launch is not blamed for it', async () => {
    const w = await pairedSwap()

    await w.startup(async () => {throw new WorkSessionError('work_update_rolled_back', 'work_trial_deadline')})
    expect(w.quit).toHaveBeenCalledTimes(1)
    await oldSideRecover(w)
    expect(await w.text(w.target)).toBe('old')
    // The old side left the cause file behind and kept no prepared stage: nothing to reuse on hop 1.
    expect(readLaunchFailure(w.root, '0.20.72')).toContain('work_trial_deadline')
    await expect(fs.stat(path.join(w.root, 'prepared.json'))).rejects.toThrow()

    await oldSideRetry(w)
    w.quit.mockClear()
    w.confirm.mockClear()
    const time = clock()
    const { run } = ownerWait(time, { ready: () => time.now() < 3_000 ? 'device_unenrolled' : undefined })

    const again = await pairedStartup(w, async () => {
      await run()
      w.commitWork()
    })

    expect(again.quit).not.toHaveBeenCalled()
    expect(markerExists(w.handoffDirectory, 'shown')).toBe(true)
    expect(readLaunchFailure(w.root, '0.20.72')).toBeNull()
    expect(await w.text(w.target)).toBe('new')
  })

  it('hop 2 tolerance: a fixed backup ignores a stale cause recorded for another version and a missing prepared stage', async () => {
    const w = await pairedSwap()

    recordLaunchFailure(w.root, '0.20.70', 'work:work_update_rolled_back cause=work_trial_deadline')
    await w.launcherGivesUp()
    expect(await w.backupLaunch().result).toBe(true)
    expect(await w.text(w.target)).toBe('old')
    expect(readInstallFailure(w.root)?.reason).toBe('Rolled back after launch failure (restore-failed-update: not_confirmed_healthy)')
    expect((await fs.readdir(path.dirname(w.next))).some(name => name.includes('.failed-'))).toBe(true)
  })
})

/** A second start-up of the same swap (a fresh process), with fresh spies. */
async function pairedStartup(w: Awaited<ReturnType<typeof pairedSwap>>, resumeWork: () => Promise<void>) {
  const quit = vi.fn()
  const timers: (NodeJS.Timeout | null)[] = []

  onTestFinished(() => {for (const timer of timers) {if (timer) {clearTimeout(timer)}}})
  await finishStartup({
    startChat: async () => {},
    chatFailed: () => {},
    resumeWork,
    workSelected: () => selectedWorkUpdate(w.userData, w.journal),
    confirm: () => {timers.push(confirmHealthyStart({ home: w.home, id: ID, bundle: w.target, handoffDirectory: w.handoffDirectory, version: '0.20.72', log: () => {} }))},
    rollBack: cause => {recordLaunchFailure(w.root, '0.20.72', cause); quit()},
    unconfirmed: () => {},
    log: () => {}
  })

  return { quit }
}

describe('(7) the cause record', () => {
  it('a diagnostics file that cannot be read or removed never stops the restore', async () => {
    const w = await pairedSwap()
    const blocked = path.join(w.root, 'launch-failure.json')

    // A directory where the file should be: reading fails and removing it throws.
    await fs.mkdir(path.join(blocked, 'inside'), { recursive: true })
    await w.launcherGivesUp()
    expect(await w.backupLaunch().result).toBe(true)
    expect(await w.text(w.target)).toBe('old')
    expect(readInstallFailure(w.root)?.reason).toBe('Rolled back after launch failure (restore-failed-update: not_confirmed_healthy)')
  })

  it('an interruption after the cause is read and before the renames keeps it for the next attempt', async () => {
    const w = await pairedSwap()

    recordLaunchFailure(w.root, '0.20.72', 'work:work_update_rolled_back cause=work_trial_deadline')
    await w.launcherGivesUp()
    // Stopping the new version's processes runs after the cause is read and before either rename.
    // (A death between the renames and the install-failure write is a known, deferred gap: see the doc.)
    await expect(w.backupLaunch({ terminate: async () => {throw new Error('could not stop')} }).result).rejects.toThrow('could not stop')
    expect(readLaunchFailure(w.root, '0.20.72')).toBe('work:work_update_rolled_back cause=work_trial_deadline')
    expect(await w.text(w.target)).toBe('new')

    expect(await w.backupLaunch().result).toBe(true)
    expect(readInstallFailure(w.root)?.reason).toContain('work:work_update_rolled_back cause=work_trial_deadline')
    expect(readLaunchFailure(w.root, '0.20.72')).toBeNull()
  })

  it('a healthy start clears an earlier attempt’s cause, so a later failure is never blamed on it', async () => {
    const w = await pairedSwap()

    recordLaunchFailure(w.root, '0.20.72', 'matrix:matrix_operation_failed')
    await w.startup(async () => {})
    expect(readLaunchFailure(w.root, '0.20.72')).toBeNull()
  })
})
