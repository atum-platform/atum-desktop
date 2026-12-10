import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import { writeFileDurably } from '../work/session/files'
import { workAccountRoot, workSessionPaths } from '../work/session/paths'
import { WorkSessionError } from '../work/session/redact'

import { confirmHealthyStart } from './cleanup'
import {
  finishStartup,
  startupFailureCode,
  waitForWorkResumeOwner,
  type WorkResumeBlock,
  workResumeFailureOutcome
} from './first-launch'
import { recoverStagedSwap } from './recovery'
import { markerExists, markStarted, readInstallFailure, readJournal, recordLaunchFailure, stageRoot, writeJournal } from './store'
import { temporaryRoots } from './test-fixtures'
import { selectedWorkUpdate, stagedWorkSelection } from './work-selection'

const roots = temporaryRoots()

afterEach(roots.cleanup)

const ID = 'com.atum.matrix-candidate'

/** A virtual clock: `sleep` advances it, so a 6 s wait takes no real time. */
function clock() {
  let now = 0

  return { now: () => now, sleep: async (ms: number) => {now += ms} }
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

  for (const [bundle, text] of [[target, 'new'], [backup, 'old']] as const) {
    await fs.mkdir(bundle, { recursive: true })
    await fs.writeFile(path.join(bundle, 'version'), text)
  }

  await fs.mkdir(path.dirname(next), { recursive: true })
  await fs.mkdir(handoffDirectory, { recursive: true })
  writeJournal(root, { v: 2, target, backup, next, fromVersion: '0.20.71', toVersion: '0.20.72', relaunch: true, work })
  const journal = readJournal(home, root)!
  const updateState = workSessionPaths({ root: workAccountRoot(userData, work.accountKey) }).updateState

  writeFileDurably(updateState, JSON.stringify({ version: 1, pin: '0.1.38', committed: [] }))
  // The new version owns the instance lock (main.ts markStarted) and is alive: this test process stands in for it.
  markStarted(handoffDirectory, process.pid)

  const selection = stagedWorkSelection({ home, root, original: journal })
  /** What a committed Work trial does (update.ts run → planned.select). */
  const commitWork = () => selection.select(() => writeFileDurably(updateState, JSON.stringify({ version: 1, pin: work.pin, committed: [work.id] })))
  const timers: (NodeJS.Timeout | null)[] = []

  const confirm = vi.fn(() => {
    timers.push(confirmHealthyStart({ home, id: ID, bundle: target, handoffDirectory, version: '0.20.72', log: () => {} }))
  })

  const quit = vi.fn()
  const log: string[] = []

  /** main.ts's `finishStartup` wiring, with the real journal, markers, Work selection and launch-failure record. */
  const startup = (resumeWork: () => Promise<void>, startChat: () => Promise<void> = async () => {}) => finishStartup({
    startChat,
    chatFailed: () => {},
    resumeWork,
    workSelected: () => selectedWorkUpdate(userData, journal),
    confirm,
    rollBack: cause => {
      recordLaunchFailure(root, journal.toVersion, cause)
      quit()
    },
    unconfirmed: cause => recordLaunchFailure(root, journal.toVersion, cause),
    log: line => log.push(line)
  })

  /** The update launcher's next step when the new version exits without `shown`: open the signed backup. */
  const backupLaunch = () => recoverStagedSwap({
    home, id: ID, bundle: backup, handoffDirectory, log: line => log.push(line), workSelected: j => selectedWorkUpdate(userData, j),
    exit: () => {}, open: async () => {}, verify: async () => {}, terminate: async () => {}
  })

  const text = (bundle: string) => fs.readFile(path.join(bundle, 'version'), 'utf8')

  onTestFinished(() => {for (const timer of timers) {if (timer) {clearTimeout(timer)}}})

  return { home, root, target, backup, handoffDirectory, work, journal, commitWork, confirm, quit, log, startup, backupLaunch, text }
}

describe('waiting for the Work owner on the first launch after an update', () => {
  it('waits out an owner and a device enrollment that are not ready yet, then resumes', async () => {
    const time = clock()
    const log: string[] = []
    const block = (): WorkResumeBlock | undefined => time.now() < 2_000 ? 'owner_unresolved' : time.now() < 6_000 ? 'device_unenrolled' : undefined

    const waited = await waitForWorkResumeOwner({ block: async () => block(), closing: () => false, log: line => log.push(line), ...time })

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

    expect(await waitForWorkResumeOwner({ block: async () => undefined, closing: () => false, log: line => log.push(line), ...clock() })).toBe(0)
    expect(log).toEqual([])
  })

  it.each([
    ['signed_out', 'work_update_owner_unavailable'],
    ['account_changed', 'work_update_owner_unavailable'],
    ['work_off', 'work_update_owner_unavailable'],
    ['pin_mismatch', 'work_update_pin_mismatch']
  ] as const)('does not wait for a block that will not clear by itself (%s)', async (reason, code) => {
    const block = vi.fn(async () => reason)
    const log: string[] = []

    await expect(waitForWorkResumeOwner({ block, closing: () => false, log: line => log.push(line), ...clock() })).rejects.toThrow(code)
    expect(block).toHaveBeenCalledTimes(1)
    expect(log).toEqual([`[atum-work] update resume_unavailable reason=${reason} waited_ms=0`])
  })

  it('gives up at its bound, well inside the launcher’s 300 s live limit, and says why', async () => {
    const time = clock()
    const log: string[] = []

    await expect(waitForWorkResumeOwner({ block: async () => 'device_unenrolled', closing: () => false, log: line => log.push(line), ...time }))
      .rejects.toThrow('work_update_owner_unavailable')
    expect(time.now()).toBe(90_000)
    expect(log.at(-1)).toBe('[atum-work] update resume_unavailable reason=device_unenrolled waited_ms=90000')
  })

  it('stops waiting when the app is quitting', async () => {
    let closing = false
    const time = clock()

    await expect(waitForWorkResumeOwner({
      block: async () => {closing = time.now() > 1_000;

 return 'owner_unresolved'}, closing: () => closing, log: () => {}, ...time
    })).rejects.toThrow('work_update_owner_unavailable')
    expect(time.now()).toBeLessThan(5_000)
  })
})

describe('the first launch after a paired Desktop + Work update', () => {
  it('(1) an owner that is not ready for six seconds does not quit the app: Work commits and the launch is confirmed', async () => {
    const w = await pairedSwap()
    const time = clock()
    const owner = (): WorkResumeBlock | undefined => time.now() < 6_000 ? 'device_unenrolled' : undefined

    const result = await w.startup(async () => {
      await waitForWorkResumeOwner({ block: async () => owner(), closing: () => false, log: line => w.log.push(line), ...time })
      w.commitWork()
    })

    expect(result).toBe('confirmed')
    expect(w.quit).not.toHaveBeenCalled()
    expect(w.confirm).toHaveBeenCalledTimes(1)
    expect(markerExists(w.handoffDirectory, 'shown')).toBe(true)
    expect(selectedWorkUpdate(path.join(w.home, 'userdata'), w.journal)).toBe(true)
    // A later backup launch (a Dock bookmark) leaves the healthy update alone.
    expect(await w.backupLaunch()).toBe(true)
    expect(await w.text(w.target)).toBe('new')
    expect(readInstallFailure(w.root)).toBeNull()
  })

  it('(2) a Work update that genuinely fails still rolls both halves back, and the record names the real cause', async () => {
    const w = await pairedSwap()

    const result = await w.startup(async () => {throw new WorkSessionError('work_update_rolled_back')})

    expect(result).toBe('rolling-back')
    expect(w.quit).toHaveBeenCalledTimes(1)
    expect(w.confirm).not.toHaveBeenCalled()
    expect(w.log).toContain('[updates] first launch: Work update failed code=work_update_rolled_back; quitting so the previous version is restored')
    expect(await w.backupLaunch()).toBe(true)
    expect(await w.text(w.target)).toBe('old')
    expect(readInstallFailure(w.root)).toMatchObject({
      fromVersion: '0.20.71', toVersion: '0.20.72',
      reason: 'Rolled back after launch failure (restore-failed-update: work:work_update_rolled_back)'
    })
  })

  it('(2) a build whose Work pin does not match the plan rolls back too', async () => {
    const w = await pairedSwap()

    expect(await w.startup(async () => {
      await waitForWorkResumeOwner({ block: async () => 'pin_mismatch', closing: () => false, log: () => {}, ...clock() })
    })).toBe('rolling-back')
    expect(await w.backupLaunch()).toBe(true)
    expect(readInstallFailure(w.root)?.reason).toContain('work:work_update_pin_mismatch')
  })

  it('an owner that never becomes available keeps this version and leaves Work on its previous pin for later', async () => {
    const w = await pairedSwap()

    expect(await w.startup(async () => {
      await waitForWorkResumeOwner({ block: async () => 'owner_unresolved', closing: () => false, log: () => {}, ...clock() })
    })).toBe('confirmed')
    expect(w.quit).not.toHaveBeenCalled()
    expect(w.log).toContain('[updates] first launch: Work update deferred code=work_update_owner_unavailable; keeping this version, Work updates when it next starts')
    expect(markerExists(w.handoffDirectory, 'shown')).toBe(true)
    // Work is untouched and may still take the update through the same planned selection while the swap is kept.
    expect(selectedWorkUpdate(path.join(w.home, 'userdata'), w.journal)).toBe(false)
    w.commitWork()
    expect(selectedWorkUpdate(path.join(w.home, 'userdata'), w.journal)).toBe(true)
  })

  it('a Work failure after Work already selected the new pin keeps this version (the previous one could not run it)', async () => {
    const w = await pairedSwap()

    w.commitWork()
    expect(await w.startup(async () => {throw new WorkSessionError('work_update_activation_unconfirmed')})).toBe('confirmed')
    expect(w.quit).not.toHaveBeenCalled()
    expect(w.confirm).toHaveBeenCalledTimes(1)
  })

  it('(3) a chat-engine error with a Work update pending neither quits nor resumes Work; the launcher stays the judge', async () => {
    const w = await pairedSwap()
    const resumeWork = vi.fn(async () => {})

    expect(await w.startup(resumeWork, async () => {throw new Error('matrix_operation_failed')})).toBe('unconfirmed')
    expect(w.quit).not.toHaveBeenCalled()
    expect(resumeWork).not.toHaveBeenCalled()
    expect(w.confirm).not.toHaveBeenCalled()
    expect(w.log).toContain('[Matrix] startup failed code=matrix_operation_failed')
    // If the launch never proves itself and the launcher restores the backup, the record says why.
    expect(await w.backupLaunch()).toBe(true)
    expect(readInstallFailure(w.root)?.reason).toBe('Rolled back after launch failure (restore-failed-update: matrix:matrix_operation_failed)')
  })

  it('an ordinary launch with nothing pending is confirmed and logs nothing about updates', async () => {
    const w = await pairedSwap()

    expect(await w.startup(async () => {})).toBe('confirmed')
    expect(w.log).toEqual([])
  })
})

describe('startup failure codes', () => {
  it('keeps plain codes and never passes a message that could carry a path or a secret', () => {
    expect(startupFailureCode(new Error('work_update_rolled_back'))).toBe('work_update_rolled_back')
    expect(startupFailureCode(new Error('ENOENT: no such file, open /private/var/example/secret'))).toBe('unexpected_error')
    expect(startupFailureCode('token=abc')).toBe('unexpected_error')
    expect(startupFailureCode(undefined)).toBe('unexpected_error')
  })

  it('rolls back only for failures of the Work update itself', () => {
    expect(workResumeFailureOutcome('work_update_owner_unavailable', false)).toBe('defer-work')
    expect(workResumeFailureOutcome('work_update_owner_changed', false)).toBe('roll-back')
    expect(workResumeFailureOutcome('work_update_rolled_back', false)).toBe('roll-back')
    expect(workResumeFailureOutcome('work_update_rolled_back', true)).toBe('keep')
  })
})
