import path from 'node:path'

import { rawFs } from './raw-fs'
import { isUpdateDirectory, type Journal, parseJournal, STAGED_PARENTS } from './state'

const {
  appendFileSync,
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeSync
} = rawFs

function stagingPath(home: string, parent: 'Application Support' | 'Caches', id: string): string {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9.-]*$/u.test(id)) {throw new Error('Invalid staging identifier')}

  return path.join(home, 'Library', parent, id, 'staged-swap')
}

/** Everything the staged swap keeps on disk outside the bundles themselves (non-purgeable Application Support). */
export const stageRoot = (home: string, id: string) => stagingPath(home, 'Application Support', id)

/** Legacy purgeable Caches root used by builds <= 0.20.78; checked during upgrade transition and cleanup. */
export const legacyStageRoot = (home: string, id: string) => stagingPath(home, 'Caches', id)

/** Current non-volatile root first, followed by the legacy Caches root for 0.20.78 -> 0.20.79 transition safety. */
export const stageRoots = (home: string, id: string): readonly [string, string] => [
  stageRoot(home, id),
  legacyStageRoot(home, id)
]

/** Existing path components below the trusted home must be real directories, including during cleanup. */
export function safeStageDirectory(home: string, directory: string): boolean {
  const relative = path.relative(home, directory)

  if (relative.startsWith('..') || path.isAbsolute(relative)) {return false}
  let current = home

  for (const name of relative.split(path.sep)) {
    current = path.join(current, name)
    try {
      if (!rawFs.lstatSync(current).isDirectory()) {return false}
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'ENOENT'
    }
  }

  return true
}

const JOURNAL = 'journal.json'
const STOCK_ONLY = 'stock-only.json'
const NOTICE = 'notice.json'
const PREPARED = 'prepared.json'
const INSTALL_FAILURE = 'install-failure.json'

/** Write a file so a reader sees the old content or the new content, never a torn one. */
export function writeFileAtomicSync(file: string, content: string): void {
  const temporary = `${file}.${process.pid}.tmp`
  const handle = openSync(temporary, 'w', 0o600)

  try {
    writeSync(handle, content)
    fsyncSync(handle)
  } finally {
    closeSync(handle)
  }

  renameSync(temporary, file)
}

function readJson(file: string): unknown {
  try {return JSON.parse(readFileSync(file, 'utf8')) as unknown} catch {return null}
}

export function writeJournal(root: string, journal: Journal): void {
  mkdirSync(root, { recursive: true, mode: 0o700 })
  writeFileAtomicSync(path.join(root, JOURNAL), JSON.stringify(journal))
}

export function readJournal(home: string, root: string): Journal | null {
  if (!safeStageDirectory(home, root)) {return null}
  const journal = parseJournal(readJson(path.join(root, JOURNAL)), home, root)

  if (!journal || !safeStageDirectory(home, journal.backup) || !safeStageDirectory(home, journal.next)) {return null}
  const targetBase = path.dirname(journal.target) === '/Applications' ? '/' : home

  return safeStageDirectory(targetBase, journal.target) ? journal : null
}

export interface ActiveJournal {
  root: string
  journal: Journal
}

/** Check the current non-volatile root first, then the legacy Caches root for an in-flight 0.20.78 -> 0.20.79 swap. */
export function readActiveJournal(home: string, id: string): ActiveJournal | null {
  let stale: ActiveJournal | null = null

  for (const root of stageRoots(home, id)) {
    const journal = readJournal(home, root)

    if (!journal) {continue}
    if (existsSync(journal.backup)) {return { root, journal }}
    stale ??= { root, journal }
  }

  return stale
}

export function hasJournal(root: string): boolean {
  return existsSync(path.join(root, JOURNAL))
}

export function removeJournal(root: string): void {
  rmSync(path.join(root, JOURNAL), { force: true })
}

export interface PreparedStageMeta {
  v: 2
  version: string
  target: string
  bundle: string
  zipSize: number
  zipSha256: string
  at: number
}

export function writePreparedStage(root: string, meta: PreparedStageMeta): void {
  try {
    mkdirSync(root, { recursive: true, mode: 0o700 })
    writeFileAtomicSync(path.join(root, PREPARED), JSON.stringify(meta))
  } catch { /* Reuse cache is an optimization; staging still succeeds without it. */ }
}

export function readPreparedStage(home: string, root: string): PreparedStageMeta | null {
  const raw = readJson(path.join(root, PREPARED))

  if (!raw || typeof raw !== 'object') {return null}
  const value = raw as Record<string, unknown>
  const { v, version, target, bundle, zipSize, zipSha256, at } = value

  if (v !== 2 || typeof version !== 'string' || typeof target !== 'string' || typeof bundle !== 'string' ||
    typeof zipSize !== 'number' || !Number.isFinite(zipSize) || zipSize < 0 ||
    typeof zipSha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(zipSha256) ||
    typeof at !== 'number' || !Number.isFinite(at)) {return null}

  if (!target.endsWith('.app') || !STAGED_PARENTS(home).includes(path.dirname(target))) {return null}

  if (!bundle.endsWith('.app') || path.dirname(path.dirname(bundle)) !== root || !isUpdateDirectory(path.basename(path.dirname(bundle)))) {
    return null
  }

  return { v: 2, version, target, bundle, zipSize, zipSha256, at }
}

export function removePreparedStage(root: string): void {
  rmSync(path.join(root, PREPARED), { force: true })
}

export interface InstallFailureRecord {
  fromVersion: string
  toVersion: string
  reason: string
  attempts: number
  at: number
}

/** Persist why an update swap failed so the next launch surfaces an actionable error instead of looping. */
export function recordInstallFailure(
  root: string,
  fromVersion: string,
  toVersion: string,
  reason: string
): InstallFailureRecord | null {
  try {
    mkdirSync(root, { recursive: true, mode: 0o700 })
    const previous = readInstallFailure(root)

    const attempts = previous && previous.fromVersion === fromVersion && previous.toVersion === toVersion
      ? previous.attempts + 1
      : 1

    const record: InstallFailureRecord = {
      fromVersion,
      toVersion,
      reason: reason.replace(/[\r\n]+/gu, ' ').trim().slice(0, 512),
      attempts,
      at: Date.now()
    }

    writeFileAtomicSync(path.join(root, INSTALL_FAILURE), JSON.stringify(record))

    return record
  } catch {
    return null
  }
}

export function readInstallFailure(root: string): InstallFailureRecord | null {
  const raw = readJson(path.join(root, INSTALL_FAILURE))

  if (!raw || typeof raw !== 'object') {return null}
  const value = raw as Record<string, unknown>
  const { fromVersion, toVersion, reason, attempts, at } = value

  if (typeof fromVersion !== 'string' || typeof toVersion !== 'string' || typeof reason !== 'string' ||
    typeof attempts !== 'number' || !Number.isInteger(attempts) || attempts < 1 ||
    typeof at !== 'number' || !Number.isFinite(at)) {return null}

  return { fromVersion, toVersion, reason, attempts, at }
}

export function clearInstallFailure(root: string): void {
  rmSync(path.join(root, INSTALL_FAILURE), { force: true })
}

/** Read the newest install-failure record across the current and legacy staging roots. */
export function readAnyInstallFailure(roots: readonly string[]): InstallFailureRecord | null {
  let latest: InstallFailureRecord | null = null

  for (const root of roots) {
    const record = readInstallFailure(root)

    if (record && (!latest || record.at > latest.at)) {
      latest = record
    }
  }

  return latest
}

export function clearInstallFailureInRoots(roots: readonly string[]): void {
  for (const root of roots) {clearInstallFailure(root)}
}

const LAUNCH_FAILURE = 'launch-failure.json'
/** Codes only (`work:work_update_owner_unavailable reason=device_unenrolled waited_ms=90000`): never a message that
 * could carry a path or a secret. */
const LAUNCH_FAILURE_CAUSE = /^[a-z][a-z0-9_:.= -]{0,159}$/u

/**
 * Why the new version's first launch gave up, written by that launch just before it quits. The recovery that
 * restores the backup names it in the install-failure record instead of a generic "launch failure". Cleared when a
 * swap starts (stage.ts install) and when a launch proves healthy (cleanup.ts confirmHealthyStart), so a retry never
 * inherits an earlier attempt's cause.
 */
export function recordLaunchFailure(root: string, toVersion: string, cause: string): void {
  if (!LAUNCH_FAILURE_CAUSE.test(cause)) {return}

  try {
    mkdirSync(root, { recursive: true, mode: 0o700 })
    writeFileAtomicSync(path.join(root, LAUNCH_FAILURE), JSON.stringify({ toVersion, cause, at: Date.now() }))
  } catch { /* The rollback matters more than its explanation. */ }
}

/** The recorded cause for this exact version, or null. Reads only: recovery clears it after the restore. Never throws. */
export function readLaunchFailure(root: string, toVersion: string): string | null {
  const value = readJson(path.join(root, LAUNCH_FAILURE)) as { toVersion?: unknown; cause?: unknown } | null

  return value?.toVersion === toVersion && typeof value.cause === 'string' && LAUNCH_FAILURE_CAUSE.test(value.cause)
    ? value.cause
    : null
}

/** Best effort, never throws: a diagnostics file must never stop a swap, a restore or a healthy start. */
export function clearLaunchFailure(root: string): void {
  try {rmSync(path.join(root, LAUNCH_FAILURE), { force: true })} catch { /* Diagnostics only. */ }
}

export function appendProgress(root: string, line: string): void {
  try {appendFileSync(path.join(root, 'progress.log'), `${line}\n`, { mode: 0o600 })} catch { /* Reassurance only. */ }
}

/** The kill switch. Staging is the normal updater; only an explicit boolean opt-out turns it off.
 * Missing, legacy, or malformed settings therefore receive the safe prepared-swap path. */
export function stagedSwapEnabled(updatesFile: string): boolean {
  const value = readJson(updatesFile) as { updates?: { stagedSwap?: unknown } } | null

  return value?.updates?.stagedSwap !== false
}

/** A version that must go through stock Squirrel: staging failed for it, so do not try it again. */
export function markStockOnly(root: string, version: string, reason: string): void {
  try {
    mkdirSync(root, { recursive: true, mode: 0o700 })
    writeFileAtomicSync(path.join(root, STOCK_ONLY), JSON.stringify({ version, reason, at: Date.now() }))
  } catch { /* Best effort; the next failure marks it again. */ }
}

/** The T3 updater has no stock Squirrel fallback. Retire its old marker only after a healthy launch. */
export function clearLegacyMarkers(root: string, runningVersion: string): void {
  try {
    consumeFailureNotice(root, runningVersion)
    rmSync(path.join(root, STOCK_ONLY), { force: true })
  } catch { /* Old diagnostics must never interrupt confirmation. */ }
}

export function isStockOnly(root: string, version: string): boolean {
  return (readJson(path.join(root, STOCK_ONLY)) as { version?: unknown } | null)?.version === version
}

export function isStockOnlyInRoots(roots: readonly string[], version: string): boolean {
  return roots.some(root => isStockOnly(root, version))
}

/** "The update did not finish", shown once. Written by the instance that survived a failed update. */
export function writeFailureNotice(root: string, fromVersion: string, toVersion: string): void {
  try {
    mkdirSync(root, { recursive: true, mode: 0o700 })
    writeFileAtomicSync(path.join(root, NOTICE), JSON.stringify({ fromVersion, toVersion, at: Date.now() }))
  } catch { /* The message is secondary to the rollback. */ }
}

/** Read and delete the notice: the person hears about a failure once, then updates carry on. */
export function consumeFailureNotice(root: string, runningVersion: string): boolean {
  const file = path.join(root, NOTICE)
  const notice = readJson(file) as { fromVersion?: unknown } | null

  if (notice === null) {return false}
  rmSync(file, { force: true })

  return notice.fromVersion === runningVersion
}

/** Consume any pending failure notice across current and legacy staging roots. */
export function consumeFailureNoticeInRoots(roots: readonly string[], runningVersion: string): boolean {
  let matched = false

  for (const root of roots) {
    if (consumeFailureNotice(root, runningVersion)) {matched = true}
  }

  return matched
}

/** Liveness signal for the waiter: written once the new version owns the instance lock. The file holds the pid and
 * nothing else: every waiter, including one an older version already started, runs `kill -0 "$(cat started)"`, so any
 * extra content makes a live start look dead and rolls a healthy launch back. When it started is the file's own
 * modification time (the write is atomic), which recovery uses to bound how long a start counts as "still starting". */
export function markStarted(handoffDirectory: string, pid: number, now: number = Date.now()): void {
  try {
    mkdirSync(handoffDirectory, { recursive: true, mode: 0o700 })
    const file = path.join(handoffDirectory, 'started')

    writeFileAtomicSync(file, String(pid))
    utimesSync(file, now / 1000, now / 1000)
  } catch { /* Without it the waiter falls back to its shorter no-start deadline. */ }
}

export function markShown(handoffDirectory: string): void {
  try {
    mkdirSync(handoffDirectory, { recursive: true, mode: 0o700 })
    writeFileAtomicSync(path.join(handoffDirectory, 'shown'), String(Date.now()))
  } catch { /* The update handoff also writes this marker when it owns a record. */ }
}

export function readStartedPid(handoffDirectory: string): number | null {
  try {
    const pid = Number.parseInt(readFileSync(path.join(handoffDirectory, 'started'), 'utf8'), 10)

    return Number.isInteger(pid) && pid > 0 ? pid : null
  } catch {
    return null
  }
}

/**
 * `started`: the new version owns the instance lock (its pid). `shown`: it proved itself (cleanup.ts
 * confirmHealthyStart). `gave-up`: the update launcher stopped waiting for it (timeout, or it exited unshown) and is
 * about to open the signed backup (waiter.ts). Only `gave-up` lets a backup that finds the new version alive roll it back.
 */
export type HandoffMarker = 'started' | 'shown' | 'gave-up'

/** When the recorded start happened: the marker's own modification time (see `markStarted`). */
export function readStartedAt(handoffDirectory: string): number | null {
  try {
    return statSync(path.join(handoffDirectory, 'started')).mtimeMs
  } catch {
    return null
  }
}

export const markerExists = (handoffDirectory: string, name: HandoffMarker) => existsSync(path.join(handoffDirectory, name))

export function clearMarkers(handoffDirectory: string): void {
  for (const name of ['started', 'shown', 'gave-up']) {rmSync(path.join(handoffDirectory, name), { force: true })}
}

const RECOVERY_LOCK = 'recovery.lock'
/** A recovery takes seconds (the deep codesign of the backup is the longest part). Older than this is a leftover. */
const RECOVERY_LOCK_STALE_MS = 10 * 60_000

/**
 * Single-flight lock for recovery (re-review F4). The waiter's backup launch and the handoff panel's reopen of the
 * new version can both decide to restore at once; only one may run. Created with O_EXCL, holding the owner's pid,
 * so a crashed owner's lock is recognised as dead and taken over.
 *
 * Returns a release function, or null when another live recovery holds the lock. A lock that cannot be created
 * for any other reason never blocks recovery: the complete signed backup matters more than the lock.
 */
export function acquireRecoveryLock(root: string, alive: (pid: number) => boolean, now: () => number = Date.now, strict = false): (() => void) | null {
  const file = path.join(root, RECOVERY_LOCK)

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const handle = openSync(file, 'wx', 0o600)

      try {writeSync(handle, String(process.pid))} finally {closeSync(handle)}

      return () => rmSync(file, { force: true })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {return strict ? null : () => {}}

      try {
        const holder = Number.parseInt(readFileSync(file, 'utf8'), 10)
        const fresh = now() - statSync(file).mtimeMs < RECOVERY_LOCK_STALE_MS

        if (Number.isInteger(holder) && holder > 0 && alive(holder) && fresh) {return null}
      } catch { /* Unreadable or just released: treat as stale and try once more. */ }

      rmSync(file, { force: true })
    }
  }

  return null
}
