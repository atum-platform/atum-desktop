import { execFile } from 'node:child_process'
import path from 'node:path'
import { promisify } from 'node:util'

import { rawFs, rawFsPromises } from './raw-fs'
import {
  isDetachedNonBlockingHelper,
  type Journal,
  launchDecision,
  type LaunchDecision,
  type LaunchFacts,
  parseProcesses,
  PINNED_REQUIREMENT,
  type ProcessRow,
  swapSync
} from './state'
import {
  acquireRecoveryLock,
  clearLaunchFailure,
  markerExists,
  markStockOnly,
  readActiveJournal,
  readJournal,
  readLaunchFailure,
  readPreparedStage,
  readStartedAt,
  readStartedPid,
  recordInstallFailure,
  removeJournal,
  removePreparedStage,
  stageRoot,
  writeFailureNotice
} from './store'
import { LIVE_LIMIT_SECONDS } from './waiter'

const execute = promisify(execFile)

export interface RecoveryOptions {
  home: string
  id: string
  /** This process's own bundle. Recovery works whichever copy is running. */
  bundle: string
  handoffDirectory: string
  workSelected?(journal: Journal): boolean
  exit: () => void
  log: (line: string) => void
  open?: (bundle: string) => Promise<void>
  /** Throws unless the bundle is our pinned team and identifier, and its seal holds. */
  verify?: (bundle: string) => Promise<void>
  /** Stop every process whose executable lives inside the bundle. */
  terminate?: (bundle: string) => Promise<void>
  alive?: (pid: number) => boolean
  now?: () => number
  /** The process table (`ps -ww -axo pid=,ppid=,comm=`), to check a recorded pid is really the new version. */
  processes?: () => Promise<ProcessRow[]>
}

const defaultProcesses = async (): Promise<ProcessRow[]> =>
  parseProcesses((await execute('/bin/ps', ['-ww', '-axo', 'pid=,ppid=,comm='], { timeout: 5000 })).stdout)

const defaultOpen = async (bundle: string) => {
  await execute('/usr/bin/open', ['-n', bundle], { timeout: 5000 })
}

const defaultVerify = async (bundle: string) => {
  await execute('/usr/bin/codesign', ['--verify', '--deep', '--strict', `-R=${PINNED_REQUIREMENT}`, bundle], { timeout: 180_000 })
}

const defaultAlive = (pid: number) => {
  try {
    process.kill(pid, 0)

    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

/** A launch that never showed a window may still own the instance lock. Retire only executables inside the
 * exact failed bundle, never this process or detached KeepAlive helpers, before the bundle is replaced. */
export async function terminateBundleProcesses(bundle: string): Promise<void> {
  const inside = async () => parseProcesses((await execute('/bin/ps', ['-ww', '-axo', 'pid=,ppid=,comm='], { timeout: 5000 })).stdout)
    .filter(row =>
      row.pid !== process.pid &&
      row.command.startsWith(`${bundle}/`) &&
      !isDetachedNonBlockingHelper(row.command.slice(bundle.length))
    )
    .map(row => row.pid)

  for (const pid of await inside()) {try {process.kill(pid, 'SIGTERM')} catch { /* exited */ }}
  await sleep(2000)

  for (const pid of await inside()) {try {process.kill(pid, 'SIGKILL')} catch { /* exited */ }}

  for (let attempt = 0; (await inside()).length; attempt++) {
    if (attempt > 30) {throw new Error('Failed replacement processes have not exited')}
    await sleep(100)
  }
}

const exists = (file: string) => rawFsPromises.lstat(file).then(() => true, () => false)

/** The swap kept the prepared-stage record (stage.ts install): it still names this exact version, target and
 * staging path, and that path is free, so the failed bundle can go back to it for a cheap re-verified retry. */
async function canKeepForRetry(home: string, root: string, journal: Journal): Promise<boolean> {
  const prepared = readPreparedStage(home, root)

  return Boolean(prepared && prepared.version === journal.toVersion && prepared.target === journal.target &&
    prepared.bundle === journal.next && !await exists(journal.next))
}

function which(self: string, journal: Journal): LaunchFacts['self'] {
  if (self === journal.target) {return 'target'}

  if (self === journal.backup) {return 'backup'}

  return self.startsWith(`${path.dirname(journal.next)}${path.sep}`) ? 'next' : 'other'
}

/**
 * Called before the single-instance lock and before any service starts.
 *
 * Keyed on the journal and the filesystem, so it works whichever copy launches: the signed backup (the
 * waiter's timeout, or a Dock bookmark that followed the first rename), the staged copy in Caches (Spotlight),
 * or the new version itself on a later launch. Returns true when it took over and called `exit`.
 *
 * Single-flight (re-review F4): when a launch finds work to do it takes `recovery.lock`. A second recovery that
 * finds the lock held leaves quietly (`exit`, return true, no throw): the first one restores the old app and
 * reopens it. The decision is taken again under the lock, because the first recovery may already have finished.
 */
export async function recoverStagedSwap(options: RecoveryOptions): Promise<boolean> {
  const active = readActiveJournal(options.home, options.id)

  if (!active) {return false}

  const root = active.root
  const alive = options.alive ?? defaultAlive

  const decide = async () => {
    const journal = readJournal(options.home, root)

    if (!journal) {return null}
    const self = await rawFsPromises.realpath(options.bundle).catch(() => options.bundle)
    const startedPid = readStartedPid(options.handoffDirectory)
    const startedAlive = startedPid !== null && alive(startedPid)
    const role = which(self, journal)
    const shown = markerExists(options.handoffDirectory, 'shown') || options.workSelected?.(journal) === true
    const gaveUp = markerExists(options.handoffDirectory, 'gave-up')

    const decision = launchDecision({
      self: role,
      targetExists: await exists(journal.target),
      backupExists: await exists(journal.backup),
      shown,
      startedPid,
      startedAlive,
      gaveUp,
      // Only asked when it decides anything: a backup, no healthy marker, no give-up, a live recorded pid.
      startingTarget: role === 'backup' && !shown && !gaveUp && startedAlive &&
        await startingTarget(options, journal, startedPid!)
    })

    return { journal, self, decision }
  }

  // Bring the starting new version forward and leave. Never under `recovery.lock`: holding it would refuse the new
  // version's durable Work selection (work-selection.ts) and make a waiter-opened backup leave without restoring.
  const redirect = async (journal: Journal) => {
    options.log('[updates] stage backup launched while the new version is still starting; leaving it alone')
    await (options.open ?? defaultOpen)(journal.target).catch(() => options.log('[updates] stage could not reopen the app'))
    options.exit()

    return true
  }

  // Nothing to do (a healthy new version, the usual case for a while after an update) takes no lock, and neither does
  // leaving a starting new version alone: it is decided read-only, from the journal, the markers and the process.
  const first = await decide()

  if (!first || first.decision === 'none') {return false}

  if (first.decision === 'leave-starting-target') {return redirect(first.journal)}

  const release = acquireRecoveryLock(root, alive, options.now)

  if (!release) {
    options.log('[updates] stage recovery already running; leaving it to finish')
    options.exit()

    return true
  }

  let redirectTo: Journal | undefined

  try {
    const current = await decide()

    if (!current || current.decision === 'none') {return false}

    // The new version started while the lock was taken: leave it, after releasing the lock.
    if (current.decision === 'leave-starting-target') {
      redirectTo = current.journal
    } else {
      return await recoverUnderLock(options, root, current)
    }
  } finally {
    release()
  }

  return redirect(redirectTo!)
}

/** The recorded start is the new version still starting: started within the launcher's live limit, and the pid is a
 * process whose executable lies inside the target bundle (not a recycled pid). Anything unverifiable is not. */
async function startingTarget(options: RecoveryOptions, journal: Journal, pid: number): Promise<boolean> {
  const at = readStartedAt(options.handoffDirectory)

  if (at === null || Math.abs((options.now ?? Date.now)() - at) > LIVE_LIMIT_SECONDS * 1000) {return false}

  try {
    const row = (await (options.processes ?? defaultProcesses)()).find(each => each.pid === pid)

    return Boolean(row?.command.startsWith(`${journal.target}${path.sep}`))
  } catch {
    return false
  }
}

async function recoverUnderLock(
  options: RecoveryOptions,
  root: string,
  { journal, self, decision }: { journal: Journal; self: string; decision: LaunchDecision }
): Promise<boolean> {
  const opener = options.open ?? defaultOpen
  // Reopening is best effort: with the bundle back in place the person can always open the app themselves.
  const open = (bundle: string) => opener(bundle).catch(() => options.log('[updates] stage could not reopen the app'))
  const now = options.now ?? Date.now

  if (decision === 'drop-stale-journal') {
    removeJournal(root)

    return false
  }

  if (decision === 'leave-healthy-backup') {
    // The new version already ran fine; this copy in Caches has no business running.
    await open(journal.target)
    options.exit()

    return true
  }

  // Both remaining decisions put the signed backup back at the target.
  await (options.verify ?? defaultVerify)(journal.backup)

  // Why the new version gave up: its own record when it quit on purpose, otherwise what the markers show. Read only:
  // the record is cleared after the restore and its outcome are recorded, so an interruption keeps it.
  const startedPid = readStartedPid(options.handoffDirectory)
  const primaryRoot = stageRoot(options.home, options.id)
  const recordedCause = readLaunchFailure(root, journal.toVersion) ??
    (root !== primaryRoot ? readLaunchFailure(primaryRoot, journal.toVersion) : null)

  const cause = recordedCause ?? (
    decision === 'restore-missing-target' ? 'swap_interrupted' : startedPid === null ? 'did_not_start' : 'not_confirmed_healthy'
  )

  let keptForRetry = false

  if (decision === 'restore-missing-target') {
    rawFs.renameSync(journal.backup, journal.target)
  } else {
    // Do not terminate ourselves: when the new version is the one running, exit() ends it.
    if (which(self, journal) !== 'target') {await (options.terminate ?? terminateBundleProcesses)(journal.target)}
    // The bytes that failed to launch are the same signed, verified bytes a retry would unpack again. Put them back
    // where the prepared-stage record points, so a retry re-verifies them (fresh seal + codesign + spctl, stage.ts
    // tryReusePreparedStage) instead of unpacking the archive again. Anything else keeps the `.failed-` name and is
    // swept with the next stage.
    // Caches can evict the empty extraction directory independently of the signed backup.
    await rawFsPromises.mkdir(path.dirname(journal.next), { recursive: true, mode: 0o700 })
    keptForRetry = await canKeepForRetry(options.home, root, journal)
    swapSync(journal.target, journal.backup, keptForRetry ? journal.next : `${journal.next}.failed-${now()}`)

    if (!keptForRetry) {
      try {removePreparedStage(root)} catch { /* The next stage drops a record that matches nothing. */ }
    }
  }

  markStockOnly(root, journal.toVersion, decision)
  recordInstallFailure(root, journal.fromVersion, journal.toVersion, `Rolled back after launch failure (${decision}: ${cause})`)
  writeFailureNotice(root, journal.fromVersion, journal.toVersion)
  removeJournal(root)
  clearLaunchFailure(root)
  if (root !== primaryRoot) {clearLaunchFailure(primaryRoot)}
  await open(journal.target)
  options.log(`[updates] stage restored previous bundle (${decision}) cause=${cause} kept_for_retry=${keptForRetry}`)
  options.exit()

  return true
}

export type StartupRecovery = 'continue' | 'exiting' | 'failed'

/**
 * What start-up does with recovery (re-review F5). 'exiting': recovery took over and called `exit`, so the caller
 * must not go on to take the instance lock or start anything. 'failed': a filesystem or permission failure; the
 * complete signed backup stays usable but updates pause. 'continue': nothing to recover.
 */
export async function recoverAtStartup(options: RecoveryOptions): Promise<StartupRecovery> {
  try {
    return await recoverStagedSwap(options) ? 'exiting' : 'continue'
  } catch {
    options.log('[updates] stage restore failed; running signed backup with updates paused')

    return 'failed'
  }
}
