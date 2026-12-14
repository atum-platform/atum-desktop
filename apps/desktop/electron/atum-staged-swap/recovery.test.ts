import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { writeFileDurably } from '../work/session/files'
import { workAccountRoot, workSessionPaths } from '../work/session/paths'

import { cleanStaleStages, confirmHealthyStart, retireBackup } from './cleanup'
import { recoverAtStartup, recoverStagedSwap } from './recovery'
import {
  consumeFailureNotice,
  consumeFailureNoticeInRoots,
  isStockOnly,
  isStockOnlyInRoots,
  legacyStageRoot,
  markShown,
  markStarted,
  markStockOnly,
  readActiveJournal,
  readAnyInstallFailure,
  readInstallFailure,
  readJournal,
  readPreparedStage,
  recordInstallFailure,
  recordLaunchFailure,
  stagedSwapEnabled,
  stageRoot,
  stageRoots,
  writeFailureNotice,
  writeFileAtomicSync,
  writeJournal,
  writePreparedStage
} from './store'
import { temporaryRoots } from './test-fixtures'
import { selectedWorkUpdate, stagedWorkSelection, workHomesReadCurrentPin } from './work-selection'

const roots = temporaryRoots()

afterEach(roots.cleanup)

const ID = 'com.atum.matrix-candidate'

/** A disposable Applications folder, Caches staging root and update-handoff folder. */
async function world(options: { target?: boolean; backup?: boolean; journal?: boolean } = {}) {
  const home = await roots.make()
  const root = stageRoot(home, ID)
  const target = path.join(home, 'Applications', 'Atum.app')
  const backup = path.join(root, 'previous.app')
  const next = path.join(root, 'update-abc123', 'Atum.app')
  const handoffDirectory = path.join(home, 'userdata', 'update-handoff')

  const write = async (bundle: string, text: string) => {
    await fs.mkdir(bundle, { recursive: true })
    await fs.writeFile(path.join(bundle, 'version'), text)
  }

  await fs.mkdir(handoffDirectory, { recursive: true })
  await fs.mkdir(path.dirname(target), { recursive: true })
  await fs.mkdir(path.dirname(next), { recursive: true })

  // State after a finished swap: the new version sits in the target, the old one in the backup.
  if (options.target !== false) {await write(target, 'new')}

  if (options.backup !== false) {await write(backup, 'old')}

  if (options.journal !== false) {
    writeJournal(root, { v: 2, target, backup, next, fromVersion: '1.0.0', toVersion: '1.0.1', relaunch: true })
  }

  const calls = { open: [] as string[], terminate: [] as string[], exit: 0, verify: [] as string[] }

  const run = (self: string, extra: Partial<Parameters<typeof recoverStagedSwap>[0]> = {}) => recoverStagedSwap({
    home, id: ID, bundle: self, handoffDirectory, log: () => {},
    exit: () => {calls.exit++},
    open: async bundle => {calls.open.push(bundle)},
    verify: async bundle => {calls.verify.push(bundle)},
    terminate: async bundle => {calls.terminate.push(bundle)},
    ...extra
  })

  const text = (bundle: string) => fs.readFile(path.join(bundle, 'version'), 'utf8')

  return { home, root, target, backup, next, handoffDirectory, calls, run, text, write }
}

describe('recovery after the two-rename gap', () => {
  it.each(['backup', 'next', 'other'] as const)('puts the backup back and reopens the app, whichever copy (%s) launches', async which => {
    const w = await world({ target: false })
    const selves = { backup: w.backup, next: w.next, other: path.join(w.home, 'Elsewhere.app') }

    await w.write(w.next, 'staged')
    expect(await w.run(selves[which])).toBe(true)
    expect(await w.text(w.target)).toBe('old')
    expect(w.calls.open).toEqual([w.target])
    expect(w.calls.exit).toBe(1)
    expect(w.calls.verify).toEqual([w.backup])
    expect(readJournal(w.home, w.root)).toBeNull()
    expect(isStockOnly(w.root, '1.0.1')).toBe(true)
  })

  it('says so once, and only to the version that was running', async () => {
    const w = await world({ target: false })

    await w.run(w.backup)
    expect(consumeFailureNotice(w.root, '1.0.0')).toBe(true)
    expect(consumeFailureNotice(w.root, '1.0.0')).toBe(false)
  })

  it('does not put back a backup that fails verification', async () => {
    const w = await world({ target: false })

    await expect(w.run(w.backup, { verify: async () => {throw new Error('bad signature')} })).rejects.toThrow('bad signature')
    await expect(fs.stat(w.target)).rejects.toThrow()
    expect(w.calls.exit).toBe(0)
  })

  it('survives a torn or hostile journal without throwing or touching anything', async () => {
    const w = await world({ target: false, journal: false })

    await fs.writeFile(path.join(w.root, 'journal.json'), '{"v":2,"target":"/Applic')
    expect(await w.run(w.backup)).toBe(false)
    await fs.writeFile(path.join(w.root, 'journal.json'), JSON.stringify({ v: 2, target: '/etc/passwd.app', backup: '/x', next: '/y', fromVersion: 'a', toVersion: 'b', relaunch: true }))
    expect(await w.run(w.backup)).toBe(false)
    expect(w.calls.open).toEqual([])
  })

  it('writes the journal without ever exposing a torn file', async () => {
    const dir = await roots.make()
    const file = path.join(dir, 'journal.json')

    writeFileAtomicSync(file, JSON.stringify({ a: 1 }))
    writeFileAtomicSync(file, JSON.stringify({ a: 2 }))
    expect(JSON.parse(await fs.readFile(file, 'utf8'))).toEqual({ a: 2 })
    expect((await fs.readdir(dir)).sort()).toEqual(['journal.json'])
  })
})

describe('recovery after the swap', () => {
  it.each([false, true])('uses the durable Work selection for shell recovery, even before the healthy marker (%s)', async committed => {
    const w = await world()
    const userData = path.dirname(w.handoffDirectory)
    const work = { id: randomUUID(), accountKey: 'a'.repeat(64), pin: '0.2.0' }
    const original = { ...readJournal(w.home, w.root)!, work }
    writeJournal(w.root, original)
    const state = workSessionPaths({ root: workAccountRoot(userData, work.accountKey) }).updateState
    const write = (id: string) => writeFileDurably(state, JSON.stringify({ version: 1, pin: work.pin, committed: [id] }))
    write(randomUUID())
    const selection = stagedWorkSelection({ home: w.home, root: w.root, original })
    if (committed) {selection.select(() => write(work.id))}

    expect(await w.run(w.backup, { workSelected: journal => selectedWorkUpdate(userData, journal) })).toBe(true)
    expect(await w.text(w.target)).toBe(committed ? 'new' : 'old')
    expect(w.calls.terminate).toEqual(committed ? [] : [w.target])
    if (!committed) {expect(() => selection.select(() => write(work.id))).toThrow('work_update_swap_changed')}
  })

  it('swaps the old app back when the backup runs and the new version never showed a window', async () => {
    const w = await world()

    expect(await w.run(w.backup)).toBe(true)
    expect(w.calls.terminate).toEqual([w.target])
    expect(await w.text(w.target)).toBe('old')
    const failed = (await fs.readdir(path.dirname(w.next))).filter(name => name.includes('.failed-'))

    expect(failed).toHaveLength(1)
    expect(await w.text(path.join(path.dirname(w.next), failed[0]))).toBe('new')
    expect(w.calls.open).toEqual([w.target])
    expect(isStockOnly(w.root, '1.0.1')).toBe(true)
    expect(readJournal(w.home, w.root)).toBeNull()
  })

  it('leaves a healthy update alone and just opens the real app when the backup is launched', async () => {
    const w = await world()

    markShown(w.handoffDirectory)
    expect(await w.run(w.backup)).toBe(true)
    expect(await w.text(w.target)).toBe('new')
    expect(await w.text(w.backup)).toBe('old')
    expect(w.calls.open).toEqual([w.target])
    expect(w.calls.terminate).toEqual([])
    expect(isStockOnly(w.root, '1.0.1')).toBe(false)
  })

  it('lets the new version run on its first launch, and while a slow one is still alive', async () => {
    const w = await world()

    expect(await w.run(w.target)).toBe(false)
    markStarted(w.handoffDirectory, process.pid)
    expect(await w.run(w.target)).toBe(false)
    expect(w.calls.exit).toBe(0)
  })

  it('rolls the new version back when an earlier launch of it died before showing a window', async () => {
    const w = await world()
    const gone = spawn('/usr/bin/true', [], { stdio: 'ignore' })

    await new Promise(resolve => gone.once('exit', resolve))
    markStarted(w.handoffDirectory, gone.pid!)
    expect(await w.run(w.target)).toBe(true)
    expect(w.calls.terminate).toEqual([])
    expect(await w.text(w.target)).toBe('old')
    expect(w.calls.open).toEqual([w.target])
  })

  it('drops a journal whose swap never started', async () => {
    const w = await world({ backup: false })

    expect(await w.run(w.target)).toBe(false)
    expect(readJournal(w.home, w.root)).toBeNull()
    expect(await w.text(w.target)).toBe('new')
  })
})

// The staged swap is macOS-only (ditto bundles, Apple-silicon updates); its file-moving suites run on macOS.
describe.skipIf(process.platform !== 'darwin')('cleanup', () => {
  it('retains the previous reader for a dormant Work home until its pin moves', async () => {
    const w = await world()
    const userData = path.dirname(w.handoffDirectory)
    const paths = workSessionPaths({ root: workAccountRoot(userData, 'a'.repeat(64)) })
    await fs.mkdir(paths.userdata, { recursive: true })
    await fs.writeFile(paths.database, 'fixture')
    writeFileDurably(paths.updateState, JSON.stringify({ version: 1, pin: '0.1.0', committed: [] }))
    markShown(w.handoffDirectory)
    const options = {
      home: w.home, id: ID, bundle: w.target, handoffDirectory: w.handoffDirectory, log: () => {},
      canRetire: () => workHomesReadCurrentPin(userData, '0.2.0'),
      remove: async (...files: string[]) => {
        await Promise.all(files.map(file => fs.rm(file, { recursive: true, force: true })))
        return true
      }
    }
    expect(await retireBackup(options)).toBe(false)
    expect(await w.text(w.backup)).toBe('old')
    writeFileDurably(paths.updateState, JSON.stringify({ version: 1, pin: '0.2.0', committed: [] }))
    expect(await retireBackup(options)).toBe(true)
    await expect(w.text(w.backup)).rejects.toThrow()
  })

  it('deletes staged copies and an unrecoverable backup, but keeps what a live journal references', async () => {
    const w = await world({ journal: false })

    await w.write(path.join(w.root, 'update-zzz999', 'Atum.app'), 'stale')
    expect((await cleanStaleStages({ home: w.home, id: ID })).map(entry => path.basename(entry)).sort())
      .toEqual(['previous.app', 'update-abc123', 'update-zzz999'])
    expect(await fs.readdir(w.root)).toEqual([])

    const kept = await world()

    await kept.write(path.join(kept.root, 'update-zzz999', 'Atum.app'), 'stale')
    await cleanStaleStages({ home: kept.home, id: ID })
    expect((await fs.readdir(kept.root)).sort()).toEqual(['journal.json', 'previous.app', 'update-abc123'])
  })

  it('retires the rollback copy only once the new version has shown a window', async () => {
    const w = await world()
    const options = { home: w.home, id: ID, bundle: w.target, handoffDirectory: w.handoffDirectory, log: () => {} }

    expect(await retireBackup(options)).toBe(false)
    expect(await w.text(w.backup)).toBe('old')
    markShown(w.handoffDirectory)
    expect(await retireBackup({ ...options, bundle: path.join(w.home, 'Other.app') })).toBe(false)
    expect(await retireBackup(options)).toBe(true)
    await expect(fs.stat(w.backup)).rejects.toThrow()
    expect(readJournal(w.home, w.root)).toBeNull()
  })

  it('keeps the journal when the delete fails, so the next launch retries and staging is not stuck', async () => {
    const w = await world()

    markShown(w.handoffDirectory)
    const options = { home: w.home, id: ID, bundle: w.target, handoffDirectory: w.handoffDirectory, log: () => {} }

    expect(await retireBackup({ ...options, remove: async () => false })).toBe(false)
    expect(readJournal(w.home, w.root)).not.toBeNull()
    expect(await retireBackup(options)).toBe(true)
  })
})

describe('kill switch', () => {
  it('is on for missing, malformed and old settings, while an explicit false still opts out', async () => {
    const dir = await roots.make()
    const file = path.join(dir, 'updates.json')

    expect(stagedSwapEnabled(file)).toBe(true)
    await fs.writeFile(file, '{ not json')
    expect(stagedSwapEnabled(file)).toBe(true)

    for (const value of [
      {},
      { branch: 'main', updates: { channel: 'latest', lastVersion: '0.20.45', stockMigration: 1 } },
      { updates: { stagedSwap: 'true' } },
      { stagedSwap: false }
    ]) {
      await fs.writeFile(file, JSON.stringify(value))
      expect(stagedSwapEnabled(file)).toBe(true)
    }

    await fs.writeFile(file, JSON.stringify({ channel: 'latest', updates: { stagedSwap: false } }))
    expect(stagedSwapEnabled(file)).toBe(false)
  })
})

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** The pid of a process that has already exited. */
async function deadPid(): Promise<number> {
  const gone = spawn('/usr/bin/true', [], { stdio: 'ignore' })

  await new Promise(resolve => gone.once('exit', resolve))

  return gone.pid!
}

describe.skipIf(process.platform !== 'darwin')('a hidden login launch after an install on Quit (re-review F3)', () => {
  it('counts as healthy: the next launch keeps the update and the rollback copy is retired', async () => {
    const w = await world()

    // Quit-install state: markers cleared, journal and backup in place. The first launch is a hidden login item:
    // it owns the instance lock (started) and gets through start-up, but never puts a window up.
    markStarted(w.handoffDirectory, await deadPid())
    clearTimeout(confirmHealthyStart({ home: w.home, id: ID, bundle: w.target, handoffDirectory: w.handoffDirectory, log: () => {} }))
    // That process is now gone (logout, or the person quit it). The next, visible launch must not roll back.
    expect(await w.run(w.target)).toBe(false)
    expect(w.calls.exit).toBe(0)
    expect(await w.text(w.target)).toBe('new')
    expect(isStockOnly(w.root, '1.0.1')).toBe(false)
    expect(await retireBackup({ home: w.home, id: ID, bundle: w.target, handoffDirectory: w.handoffDirectory, log: () => {} })).toBe(true)
    await expect(fs.stat(w.backup)).rejects.toThrow()
    expect(readJournal(w.home, w.root)).toBeNull()
  })
})

describe('a hidden login launch with no staged swap pending', () => {
  it('writes nothing, so a switched-off Mac behaves as before', async () => {
    const w = await world({ journal: false })

    expect(confirmHealthyStart({ hidden: true, home: w.home, id: ID, bundle: w.target, handoffDirectory: w.handoffDirectory, log: () => {} })).toBeNull()
    expect(await fs.readdir(w.handoffDirectory)).toEqual([])
  })
})

describe('recovery is single-flight (re-review F4)', () => {
  it('runs once when the waiter-launched backup and the panel-launched new version recover at the same time; the loser leaves quietly', async () => {
    const w = await world()

    markStarted(w.handoffDirectory, await deadPid())

    const slowVerify = async (bundle: string) => {
      w.calls.verify.push(bundle)
      await sleep(80)
    }

    const results = await Promise.all([w.run(w.backup, { verify: slowVerify }), w.run(w.target, { verify: slowVerify })])

    expect(results).toEqual([true, true])
    expect(w.calls.verify).toEqual([w.backup])
    expect(w.calls.open).toEqual([w.target])
    expect(w.calls.exit).toBe(2)
    expect(await w.text(w.target)).toBe('old')
    expect((await fs.readdir(path.dirname(w.next))).filter(name => name.includes('.failed-'))).toHaveLength(1)
    expect(await fs.readdir(w.root)).not.toContain('recovery.lock')
  })

  it('does not touch anything while another live recovery holds the lock, and does not throw', async () => {
    const w = await world()

    await fs.writeFile(path.join(w.root, 'recovery.lock'), String(process.pid))
    expect(await w.run(w.backup)).toBe(true)
    expect(w.calls.exit).toBe(1)
    expect(w.calls.verify).toEqual([])
    expect(w.calls.open).toEqual([])
    expect(await w.text(w.target)).toBe('new')
    expect(readJournal(w.home, w.root)).not.toBeNull()
  })

  it('takes over a lock left by a crashed recovery, or one older than ten minutes', async () => {
    const dead = await world()

    await fs.writeFile(path.join(dead.root, 'recovery.lock'), String(await deadPid()))
    expect(await dead.run(dead.backup)).toBe(true)
    expect(await dead.text(dead.target)).toBe('old')

    const old = await world()

    await fs.writeFile(path.join(old.root, 'recovery.lock'), String(process.pid))
    expect(await old.run(old.backup, { now: () => Date.now() + 11 * 60_000 })).toBe(true)
    expect(await old.text(old.target)).toBe('old')
  })

  it('releases the lock when recovery fails, so a later launch can try again', async () => {
    const w = await world()

    await expect(w.run(w.backup, { verify: async () => {throw new Error('bad signature')} })).rejects.toThrow('bad signature')
    expect(await fs.readdir(w.root)).not.toContain('recovery.lock')
  })

  it('persists an install-failure record on rollback so the restored version breaks any restart loop', async () => {
    const w = await world()

    expect(await w.run(w.backup)).toBe(true)
    expect(await w.text(w.target)).toBe('old')
    const { readInstallFailure } = await import('./store')
    const failure = readInstallFailure(w.root)

    expect(failure).toMatchObject({ fromVersion: '1.0.0', toVersion: '1.0.1', attempts: 1 })
    expect(failure?.reason).toContain('restore-failed-update')

    // Restored 1.0.0 confirming healthy MUST keep the failure record intact; replacement 1.0.1 confirming healthy clears it.
    clearTimeout(confirmHealthyStart({
      home: w.home, id: ID, bundle: w.target, handoffDirectory: w.handoffDirectory, version: '1.0.0', log: () => {}
    }) ?? undefined)
    expect(readInstallFailure(w.root)).toMatchObject({ fromVersion: '1.0.0', toVersion: '1.0.1', attempts: 1 })

    clearTimeout(confirmHealthyStart({
      home: w.home, id: ID, bundle: w.target, handoffDirectory: w.handoffDirectory, version: '1.0.1', log: () => {}
    }) ?? undefined)
    expect(readInstallFailure(w.root)).toBeNull()
  })

  it('does not take the lock on a launch that has nothing to recover', async () => {
    const w = await world()

    expect(await w.run(w.target)).toBe(false)
    expect(await fs.readdir(w.root)).not.toContain('recovery.lock')
  })
})

describe('start-up result (re-review F5)', () => {
  it('says "exiting" when recovery took over, so the caller never goes on to take the instance lock', async () => {
    const w = await world({ target: false })
    const exits: string[] = []
    const base = { home: w.home, id: ID, handoffDirectory: w.handoffDirectory, log: () => {}, open: async () => {}, verify: async () => {}, terminate: async () => {} }

    expect(await recoverAtStartup({ ...base, bundle: w.backup, exit: () => {exits.push('exit')} })).toBe('exiting')
    expect(exits).toEqual(['exit'])
  })

  it('says "continue" with no journal, and "failed" (updates paused) only when recovery really threw', async () => {
    const quiet = await world({ journal: false })
    const base = { handoffDirectory: quiet.handoffDirectory, log: () => {}, exit: () => {throw new Error('must not exit')} }

    expect(await recoverAtStartup({ ...base, home: quiet.home, id: ID, bundle: quiet.target })).toBe('continue')

    const broken = await world({ target: false })

    expect(await recoverAtStartup({
      ...base, home: broken.home, id: ID, bundle: broken.backup, handoffDirectory: broken.handoffDirectory,
      open: async () => {}, verify: async () => {throw new Error('bad signature')}
    })).toBe('failed')
  })

  it('a recovery that lost the race exits quietly and is never reported as a failure that pauses updates', async () => {
    const w = await world()

    await fs.writeFile(path.join(w.root, 'recovery.lock'), String(process.pid))
    const exits: string[] = []

    expect(await recoverAtStartup({
      home: w.home, id: ID, bundle: w.backup, handoffDirectory: w.handoffDirectory, log: () => {}, exit: () => {exits.push('exit')},
      open: async () => {}, verify: async () => {}, terminate: async () => {}
    })).toBe('exiting')
    expect(exits).toEqual(['exit'])
  })
})

describe('legacy 0.20.78 -> 0.20.79 Caches transition safety', () => {
  it('honors and rolls back an in-flight journal written by 0.20.78 in legacyStageRoot', async () => {
    const home = await roots.make()
    const target = path.join(home, 'Applications', 'Atum.app')
    const legacyRoot = legacyStageRoot(home, ID)
    const backup = path.join(legacyRoot, 'previous.app')
    const nextDir = path.join(legacyRoot, 'update-leg078')
    const next = path.join(nextDir, 'Atum.app')
    const handoffDirectory = path.join(home, 'userdata', 'update-handoff')

    await fs.mkdir(path.join(target, 'Contents'), { recursive: true })
    await fs.writeFile(path.join(target, 'Contents', 'version'), '0.20.79')
    await fs.mkdir(path.join(backup, 'Contents'), { recursive: true })
    await fs.writeFile(path.join(backup, 'Contents', 'version'), '0.20.78')
    // The empty update directory has already been evicted. Only the journal and backup remain.
    await fs.mkdir(handoffDirectory, { recursive: true })
    writeJournal(legacyRoot, { v: 2, target, backup, next, fromVersion: '0.20.78', toVersion: '0.20.79', relaunch: true })
    recordLaunchFailure(legacyRoot, '0.20.79', 'work:work_update_rolled_back')
    const primary = stageRoot(home, ID)

    // A journal written before an interrupted rename must not hide the live rollback.
    writeJournal(primary, {
      v: 2, target, backup: path.join(primary, 'previous.app'), next: path.join(primary, 'update-abc123', 'Atum.app'),
      fromVersion: '0.20.79', toVersion: '0.20.80', relaunch: true
    })

    expect(readActiveJournal(home, ID)).toMatchObject({ root: legacyRoot, journal: { fromVersion: '0.20.78', toVersion: '0.20.79' } })

    const opened: string[] = []
    const exited: boolean[] = []

    expect(await recoverStagedSwap({
      home,
      id: ID,
      bundle: backup,
      handoffDirectory,
      open: async bundle => {opened.push(bundle)},
      verify: async () => {},
      terminate: async () => {},
      exit: () => {exited.push(true)},
      log: () => {}
    })).toBe(true)

    expect(await fs.readFile(path.join(target, 'Contents', 'version'), 'utf8')).toBe('0.20.78')
    expect(opened).toEqual([target])
    expect(exited).toEqual([true])
    expect(readJournal(home, legacyRoot)).toBeNull()
    expect(isStockOnlyInRoots(stageRoots(home, ID), '0.20.79')).toBe(true)
    expect(readAnyInstallFailure(stageRoots(home, ID))).toMatchObject({
      fromVersion: '0.20.78',
      toVersion: '0.20.79',
      attempts: 1
    })
    expect(readAnyInstallFailure(stageRoots(home, ID))?.reason).toContain('work:work_update_rolled_back')
    expect(consumeFailureNoticeInRoots(stageRoots(home, ID), '0.20.78')).toBe(true)
    expect(consumeFailureNoticeInRoots(stageRoots(home, ID), '0.20.78')).toBe(false)
  })

  it('retires a healthy 0.20.78 -> 0.20.79 backup in legacyStageRoot and clears legacy failure/prepared files', async () => {
    const home = await roots.make()
    const target = path.join(home, 'Applications', 'Atum.app')
    const legacyRoot = legacyStageRoot(home, ID)
    const backup = path.join(legacyRoot, 'previous.app')
    const nextDir = path.join(legacyRoot, 'update-leg079')
    const next = path.join(nextDir, 'Atum.app')
    const handoffDirectory = path.join(home, 'userdata', 'update-handoff')

    await fs.mkdir(target, { recursive: true })
    await fs.mkdir(backup, { recursive: true })
    await fs.mkdir(nextDir, { recursive: true })
    await fs.mkdir(handoffDirectory, { recursive: true })
    writeJournal(legacyRoot, { v: 2, target, backup, next, fromVersion: '0.20.78', toVersion: '0.20.79', relaunch: true })
    writePreparedStage(legacyRoot, {
      v: 2,
      version: '0.20.79',
      target,
      bundle: next,
      zipSize: 1234,
      zipSha256: 'a'.repeat(64),
      at: Date.now()
    })
    recordInstallFailure(legacyRoot, '0.20.78', '0.20.79', 'prior failure')
    writeFailureNotice(legacyRoot, '0.20.78', '0.20.79')
    markStockOnly(legacyRoot, '0.20.79', 'old failure')
    recordLaunchFailure(legacyRoot, '0.20.79', 'work:old')

    clearTimeout(confirmHealthyStart({
      home, id: ID, bundle: target, handoffDirectory, version: '0.20.79', log: () => {}
    }) ?? undefined)

    expect(readInstallFailure(legacyRoot)).toBeNull()
    expect(isStockOnly(legacyRoot, '0.20.79')).toBe(false)
    expect(await fs.readdir(legacyRoot)).not.toContain('notice.json')
    expect(await fs.readdir(legacyRoot)).not.toContain('launch-failure.json')
    expect(await retireBackup({
      home,
      id: ID,
      bundle: target,
      handoffDirectory,
      remove: async (...paths) => {
        for (const p of paths) {await fs.rm(p, { recursive: true, force: true })}

        return true
      },
      log: () => {}
    })).toBe(true)

    expect(readJournal(home, legacyRoot)).toBeNull()
    expect(readPreparedStage(home, legacyRoot)).toBeNull()
    await expect(fs.stat(backup)).rejects.toThrow()
    await expect(fs.stat(nextDir)).rejects.toThrow()
  })

  it('sweeps an orphaned cache on healthy startup without waiting for another download', async () => {
    const w = await world({ journal: false, backup: false })
    const legacy = legacyStageRoot(w.home, ID)
    const orphan = path.join(legacy, 'update-abc123')
    let removed!: (paths: string[]) => void
    const done = new Promise<string[]>(resolve => {removed = resolve})

    await fs.mkdir(orphan, { recursive: true })
    const timer = confirmHealthyStart({
      ...w, id: ID, bundle: w.target, version: '0.20.79', log: () => {},
      remove: async (...paths) => {removed(paths); return true}
    })

    clearTimeout(timer ?? undefined)
    expect(await done).toEqual([orphan])
  })

  it('never follows a redirected staging root or discards a rollback with an unsafe journal path', async () => {
    const w = await world()
    const legacy = legacyStageRoot(w.home, ID)
    const external = await roots.make()

    await fs.mkdir(path.join(external, 'update-xyz123'))
    await fs.mkdir(path.dirname(legacy), { recursive: true })
    await fs.symlink(external, legacy)
    await fs.rmdir(path.dirname(w.next))
    await fs.symlink(external, path.dirname(w.next))
    expect(readActiveJournal(w.home, ID)).toBeNull()
    expect(await cleanStaleStages({ home: w.home, id: ID, remove: async () => true })).toEqual([])
    expect(await w.text(w.backup)).toBe('old')
  })

  it('cleans stale legacy update-* dirs and prepared.json once no legacy journal is active, while protecting an active legacy journal', async () => {
    const home = await roots.make()
    const target = path.join(home, 'Applications', 'Atum.app')
    const legacyRoot = legacyStageRoot(home, ID)
    const activeDir = path.join(legacyRoot, 'update-act111')
    const staleDir = path.join(legacyRoot, 'update-old222')
    const backup = path.join(legacyRoot, 'previous.app')

    await fs.mkdir(target, { recursive: true })
    await fs.mkdir(path.join(activeDir, 'Atum.app'), { recursive: true })
    await fs.mkdir(path.join(staleDir, 'Atum.app'), { recursive: true })
    await fs.mkdir(backup, { recursive: true })
    writeJournal(legacyRoot, {
      v: 2, target, backup, next: path.join(activeDir, 'Atum.app'), fromVersion: '0.20.78', toVersion: '0.20.79', relaunch: true
    })
    writePreparedStage(legacyRoot, {
      v: 2, version: '0.20.79', target, bundle: path.join(activeDir, 'Atum.app'), zipSize: 100, zipSha256: 'b'.repeat(64), at: Date.now()
    })

    const remove = async (...paths: string[]) => {
      for (const p of paths) {await fs.rm(p, { recursive: true, force: true })}

      return true
    }

    // While the legacy journal is active, only the unreferenced stale dir is removed.
    const firstDoomed = await cleanStaleStages({ home, id: ID, remove })

    expect(firstDoomed).toEqual([staleDir])
    await expect(fs.stat(activeDir)).resolves.toBeTruthy()
    await expect(fs.stat(backup)).resolves.toBeTruthy()

    // Once the legacy journal is gone, cleanStaleStages removes remaining legacy update-*, orphaned previous.app, and prepared.json.
    await fs.rm(path.join(legacyRoot, 'journal.json'), { force: true })
    const secondDoomed = await cleanStaleStages({ home, id: ID, remove })

    expect(secondDoomed.sort()).toEqual([activeDir, backup].sort())
    expect(readPreparedStage(home, legacyRoot)).toBeNull()
    await expect(fs.stat(activeDir)).rejects.toThrow()
    await expect(fs.stat(backup)).rejects.toThrow()
  })
})
