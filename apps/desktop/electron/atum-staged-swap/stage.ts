import { execFile, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import type { BigIntStats } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

import semver from 'semver'

import { formatUpdateRequiredGb } from '../../shared/atum-update-flow'

import { cleanStaleStages, removeAtBackgroundPriority, retireBackup } from './cleanup'
import { rawFs, rawFsPromises } from './raw-fs'
import {
  ATUM_BUNDLE_ID,
  blockingProcesses,
  describeSnapshotDiff,
  ineligible,
  isNotarizedAssessment,
  isPinnedTeam,
  type Journal,
  parseProcesses,
  PINNED_REQUIREMENT,
  type ProcessRow,
  requiredStageBytes,
  safeArchivePath,
  safeArchivePaths,
  sameSigningTeam,
  type Snapshot,
  snapshotMatches,
  STAGED_PARENTS,
  type StagedWorkUpdate,
  type StageState,
  swapSync,
  transition,
  undoSwapSync
} from './state'
import {
  appendProgress,
  clearLaunchFailure,
  clearMarkers,
  legacyStageRoot,
  recordInstallFailure as persistInstallFailure,
  readPreparedStage,
  removeJournal,
  removePreparedStage,
  safeStageDirectory,
  stageRoot,
  writeJournal,
  writePreparedStage
} from './store'
import { spawnWaiter, type WaiterOptions } from './waiter'

export { legacyStageRoot, stageRoot } from './store'

export type RecheckOutcome =
  | { ok: true; reason?: undefined; error?: undefined }
  | { ok: false; reason: 'missing'; error: unknown }
  | { ok: false; reason: 'tampered'; error?: unknown }

/** Raised when the staged bundle or directory vanished on disk (ENOENT/ENOTDIR) and can be re-staged safely. */
export class StageMissingError extends Error {
  readonly code = 'stage_missing' as const

  constructor(message = 'The staged update directory is missing.', options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'StageMissingError'
  }
}

/** Raised when the staged bundle failed snapshot or integrity verification (must fail closed). */
export class StageTamperedError extends Error {
  readonly code = 'stage_tampered' as const

  constructor(message = 'The verified update changed before restart.', options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'StageTamperedError'
  }
}

/** True only when the staged bundle root or one of its ancestor directories vanished (never an in-bundle symlink/file error). */
function isMissingBundleError(error: unknown, bundle: string, home: string): boolean {
  if (!error || typeof error !== 'object') {return false}
  const err = error as NodeJS.ErrnoException

  if (err.code !== 'ENOENT' && err.code !== 'ENOTDIR') {return false}
  // A seal walk can lose an inner file, or realpath can encounter a dangling link.
  // Only an independently absent bundle, with no redirected ancestors, permits recovery.
  if (!safeStageDirectory(home, bundle)) {return false}
  try {
    rawFs.lstatSync(bundle)

    return false
  } catch (cause) {
    const code = (cause as NodeJS.ErrnoException).code

    return code === 'ENOENT' || code === 'ENOTDIR'
  }
}

const execute = promisify(execFile)

const STAGE_COMMAND_TIMEOUT_MS = 15 * 60_000
const STAGE_COMMAND_MAX_BUFFER = 32 * 1024 ** 2
const MAX_DIAGNOSTIC_STDERR = 8 * 1024
const MAX_ARCHIVE_LINE_BYTES = 65_536
const HASH_CHUNK_BYTES = 256 * 1024
const SNAPSHOT_HASH_CONCURRENCY = 16
const SNAPSHOT_DIR_CONCURRENCY = 32
const READ_NOFOLLOW_FLAGS = rawFs.constants.O_RDONLY | (rawFs.constants.O_NOFOLLOW ?? 0)
const BENIGN_NO_SUCH_QUARANTINE_XATTR = /: No such xattr: com\.apple\.quarantine$/u

export interface RunResult {
  stdout: string
  stderr: string
}

export type Run = (executable: string, args: string[]) => Promise<RunResult>

/** Active staging commands run unthrottled so unpacking and verification do not starve under PRIO_DARWIN_BG. */
export const runStageCommand: Run = (executable, args) =>
  execute(executable, args, { timeout: STAGE_COMMAND_TIMEOUT_MS, maxBuffer: STAGE_COMMAND_MAX_BUFFER })

/** Legacy background-priority runner retained for callers that explicitly want PRIO_DARWIN_BG throttling. */
export const runAtBackgroundPriority: Run = (executable, args) =>
  execute('/usr/sbin/taskpolicy', ['-b', executable, ...args], {
    timeout: STAGE_COMMAND_TIMEOUT_MS,
    maxBuffer: STAGE_COMMAND_MAX_BUFFER
  })

function isBenignNoSuchQuarantineLine(line: string): boolean {
  return BENIGN_NO_SUCH_QUARANTINE_XATTR.test(line.trim())
}

function isBenignNoSuchXattrText(text: string): boolean {
  const lines = text.split(/\r?\n/u).map(line => line.trim()).filter(Boolean)

  return lines.length > 0 && lines.every(isBenignNoSuchQuarantineLine)
}

/** Stream `unzip -Z -1` line-by-line in O(1) memory so large app archives never hit an execFile maxBuffer limit. */
export function verifyArchivePathsStream(
  zip: string,
  options: { command?: string; args?: string[]; timeoutMs?: number } = {}
): Promise<void> {
  return new Promise((resolve, reject) => {
    const command = options.command ?? '/usr/bin/unzip'
    const args = options.args ?? ['-Z', '-1', zip]
    const timeoutMs = options.timeoutMs ?? STAGE_COMMAND_TIMEOUT_MS
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let settled = false
    let count = 0
    let remainder = ''
    let stderr = ''

    const finish = (error?: Error) => {
      if (settled) {return}
      settled = true
      clearTimeout(timer)
      if (error) {reject(error)} else {resolve()}
    }

    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      finish(new Error(`Archive listing timed out after ${timeoutMs}ms`))
    }, timeoutMs)

    const checkLine = (line: string): boolean => {
      if (!safeArchivePath(line)) {
        child.kill('SIGKILL')
        finish(new Error('Unsafe archive paths'))

        return false
      }
      count++

      return true
    }

    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      if (settled) {return}
      let start = 0

      while (true) {
        const newline = chunk.indexOf('\n', start)

        if (newline === -1) {
          remainder += chunk.slice(start)
          if (remainder.length > MAX_ARCHIVE_LINE_BYTES) {
            child.kill('SIGKILL')
            finish(new Error('Unsafe archive paths'))
          }
          break
        }
        const line = remainder + chunk.slice(start, newline)

        remainder = ''
        start = newline + 1
        if (!checkLine(line)) {return}
      }
    })

    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      if (stderr.length < MAX_DIAGNOSTIC_STDERR) {
        stderr += chunk.slice(0, MAX_DIAGNOSTIC_STDERR - stderr.length)
      }
    })

    child.once('error', error => finish(error))
    child.once('close', (code, signal) => {
      if (settled) {return}
      if (code !== 0) {
        const detail = stderr.trim()

        finish(new Error(`${path.basename(command)} failed (${signal ?? `exit ${code}`})${detail ? `: ${detail}` : ''}`))

        return
      }
      if (remainder.length > 0 && !checkLine(remainder)) {return}
      if (count === 0) {
        finish(new Error('Unsafe archive paths'))

        return
      }
      finish()
    })
  })
}

/** Recursively strip `com.apple.quarantine` directly via spawn without buffering xattr listings in memory. */
export function stripQuarantineStream(
  bundle: string,
  options: { command?: string; args?: string[]; timeoutMs?: number } = {}
): Promise<void> {
  return new Promise((resolve, reject) => {
    const command = options.command ?? '/usr/bin/xattr'
    const args = options.args ?? ['-s', '-r', '-d', 'com.apple.quarantine', bundle]
    const timeoutMs = options.timeoutMs ?? STAGE_COMMAND_TIMEOUT_MS
    const child = spawn(command, args, { stdio: ['ignore', 'ignore', 'pipe'] })
    let settled = false
    let stderr = ''
    let stderrRemainder = ''
    let sawBenignXattr = false
    let sawNonBenignStderr = false

    const finish = (error?: Error) => {
      if (settled) {return}
      settled = true
      clearTimeout(timer)
      if (error) {reject(error)} else {resolve()}
    }

    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      finish(new Error(`xattr quarantine removal timed out after ${timeoutMs}ms`))
    }, timeoutMs)

    const inspectStderrLine = (line: string) => {
      const trimmed = line.trim()

      if (!trimmed) {return}
      if (isBenignNoSuchQuarantineLine(trimmed)) {sawBenignXattr = true} else {sawNonBenignStderr = true}
    }

    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      if (stderr.length < MAX_DIAGNOSTIC_STDERR) {
        stderr += chunk.slice(0, MAX_DIAGNOSTIC_STDERR - stderr.length)
      }
      let start = 0

      while (true) {
        const newline = chunk.indexOf('\n', start)

        if (newline === -1) {
          stderrRemainder += chunk.slice(start)
          break
        }
        inspectStderrLine(stderrRemainder + chunk.slice(start, newline))
        stderrRemainder = ''
        start = newline + 1
      }
    })

    child.once('error', error => finish(error))
    child.once('close', (code, signal) => {
      if (settled) {return}
      if (stderrRemainder) {inspectStderrLine(stderrRemainder)}
      if (signal === null && code !== null && (code === 0 || (sawBenignXattr && !sawNonBenignStderr))) {
        finish()

        return
      }
      const detail = stderr.trim()

      finish(new Error(`${path.basename(command)} failed (${signal ?? `exit ${code}`})${detail ? `: ${detail}` : ''}`))
    })
  })
}

async function removeStagedDirectory(directory: string): Promise<void> {
  try {
    await rawFsPromises.rm(directory, { recursive: true, force: true })
  } catch {
    await removeAtBackgroundPriority(directory).catch(() => false)
  }
}

function formatStageError(error: unknown): string {
  if (!error || typeof error !== 'object') {return String(error)}
  const record = error as { code?: unknown; message?: unknown; stderr?: unknown }
  const parts: string[] = []

  if (typeof record.code === 'string' || typeof record.code === 'number') {parts.push(`code=${record.code}`)}
  if (typeof record.message === 'string' && record.message.trim()) {
    parts.push(record.message.replace(/[\r\n]+/gu, ' ').trim().slice(0, 320))
  }
  if (typeof record.stderr === 'string' && record.stderr.trim()) {
    parts.push(`stderr=${record.stderr.replace(/[\r\n]+/gu, ' ').trim().slice(0, 256)}`)
  }

  return parts.length ? parts.join(' ') : String(error)
}

/** The system calls the staged swap makes, so tests can run the real code against disposable bundles. */
export interface StageTools {
  run: Run
  processes: () => Promise<ProcessRow[]>
  spawnWaiter: (options: WaiterOptions) => Promise<{ kill(): void }>
  gktoolPresent: () => Promise<boolean>
  macMajor: () => number
  /** The click-time stat-walk of the staged bundle (a test can make it slow). */
  seal: (bundle: string) => Promise<Snapshot>
  /** Validate archive paths before extraction; defaults to streaming `unzip -Z -1`. */
  verifyArchivePaths: (zip: string) => Promise<void>
  /** Recursively strip `com.apple.quarantine` without buffering xattr output. */
  stripQuarantine: (bundle: string) => Promise<void>
  /** Remove a failed or abandoned extraction directory. */
  removeDirectory: (directory: string) => Promise<void>
}

const realTools = (run: Run, useMockedRun: boolean): StageTools => ({
  run,
  processes: async () => parseProcesses((await run('/bin/ps', ['-ww', '-axo', 'pid=,ppid=,comm='])).stdout),
  spawnWaiter,
  seal: snapshot,
  gktoolPresent: () => rawFsPromises.access('/usr/bin/gktool').then(() => true, () => false),
  macMajor: () => {
    const darwin = Number(os.release().split('.')[0])

    return darwin >= 20 ? darwin - 9 : 0
  },
  verifyArchivePaths: useMockedRun
    ? async zip => {
      const listing = await run('/usr/bin/unzip', ['-Z', '-1', zip])

      if (!safeArchivePaths(listing.stdout)) {throw new Error('Unsafe archive paths')}
    }
    : zip => verifyArchivePathsStream(zip),
  stripQuarantine: useMockedRun
    ? async bundle => {
      try {
        await run('/usr/bin/xattr', ['-s', '-r', '-d', 'com.apple.quarantine', bundle])
      } catch (error) {
        const stderr = typeof (error as { stderr?: unknown } | null)?.stderr === 'string'
          ? (error as { stderr: string }).stderr
          : error instanceof Error ? error.message : ''

        if (!isBenignNoSuchXattrText(stderr)) {throw error}
      }
    }
    : bundle => stripQuarantineStream(bundle),
  removeDirectory: removeStagedDirectory
})

async function hashFileWithBuffer(file: string, buffer: Buffer): Promise<string> {
  const hash = createHash('sha256')
  const handle = await rawFsPromises.open(file, READ_NOFOLLOW_FLAGS)

  try {
    while (true) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, null)

      if (bytesRead <= 0) {break}
      hash.update(buffer.subarray(0, bytesRead))
    }
  } finally {
    await handle.close()
  }

  return hash.digest('hex')
}

function hashFileSync(file: string, buffer: Buffer): string {
  const hash = createHash('sha256')
  const fd = rawFs.openSync(file, READ_NOFOLLOW_FLAGS)

  try {
    while (true) {
      const read = rawFs.readSync(fd, buffer, 0, buffer.length, null)

      if (read <= 0) {break}
      hash.update(buffer.subarray(0, read))
    }
  } finally {
    rawFs.closeSync(fd)
  }

  return hash.digest('hex')
}

/** One seal entry per path. lstat never follows links. A regular file with a second hard link is refused:
 * the other name could be written from outside the bundle after the swap.
 * Omits `ctimeNs` because macOS spctl/syspolicyd/mds legitimately mutate ctime when attaching xattrs;
 * every regular file carries a SHA-256 content digest so backdated-mtime tampers on any interpreted script,
 * executable, library, or resource are caught through verification and swap. */
function sealEntry(stat: BigIntStats, link: string, digest = ''): string {
  const fields: Array<bigint | string> = [stat.dev, stat.ino, stat.mtimeNs, stat.size, stat.mode, stat.uid, stat.gid]

  if (stat.isFile()) {
    if (stat.nlink > 1n) {throw new Error('Staged hard link')}
    fields.push(stat.nlink)
  }

  return digest ? [...fields, link, digest].join(':') : [...fields, link].join(':')
}

const insideBundle = (destination: string, root: string) => destination === root || destination.startsWith(`${root}${path.sep}`)

/** Parallel full-tree stat + SHA-256 seal via unpatched `original-fs` (never recurses into `.asar`). */
export async function snapshot(bundle: string): Promise<Snapshot> {
  const entries: Snapshot = Object.create(null)
  const root = await rawFsPromises.realpath(bundle)
  const files: Array<{ relative: string; file: string; stat: BigIntStats }> = []
  const rootStat = await rawFsPromises.lstat(bundle, { bigint: true })

  if (rootStat.isSymbolicLink()) {
    const link = await rawFsPromises.readlink(bundle)

    if (!insideBundle(await rawFsPromises.realpath(bundle), root)) {throw new Error('Staged symlink escapes bundle')}
    entries[''] = sealEntry(rootStat, link)

    return entries
  }

  if (rootStat.isFile()) {
    if (rootStat.nlink > 1n) {throw new Error('Staged hard link')}
    const digest = await hashFileWithBuffer(bundle, Buffer.allocUnsafe(HASH_CHUNK_BYTES))

    entries[''] = sealEntry(rootStat, '', digest)

    return entries
  }

  entries[''] = sealEntry(rootStat, '')

  if (rootStat.isDirectory()) {
    const queue: string[] = ['']
    let active = 0
    let failed: unknown = null

    await new Promise<void>((resolve, reject) => {
      const pump = () => {
        if (failed) {return}
        while (active < SNAPSHOT_DIR_CONCURRENCY && queue.length > 0) {
          const dirRelative = queue.pop()!
          const dirPath = dirRelative ? path.join(bundle, dirRelative) : bundle

          active++
          void (async () => {
            try {
              const names = await rawFsPromises.readdir(dirPath)

              await Promise.all(names.map(async name => {
                const relative = dirRelative ? path.join(dirRelative, name) : name
                const file = path.join(dirPath, name)
                const stat = await rawFsPromises.lstat(file, { bigint: true })

                if (stat.isSymbolicLink()) {
                  const link = await rawFsPromises.readlink(file)

                  if (!insideBundle(await rawFsPromises.realpath(file), root)) {throw new Error('Staged symlink escapes bundle')}
                  entries[relative] = sealEntry(stat, link)

                  return
                }

                if (stat.isFile()) {
                  if (stat.nlink > 1n) {throw new Error('Staged hard link')}
                  entries[relative] = ''
                  files.push({ relative, file, stat })

                  return
                }

                entries[relative] = sealEntry(stat, '')
                if (stat.isDirectory()) {queue.push(relative)}
              }))
            } catch (error) {
              if (!failed) {
                failed = error
                reject(error)
              }

              return
            } finally {
              active--
            }

            if (failed) {return}
            if (queue.length > 0) {
              pump()
            } else if (active === 0) {
              resolve()
            }
          })()
        }
      }

      pump()
    })
  }

  if (files.length > 0) {
    let nextIndex = 0
    const workerCount = Math.min(SNAPSHOT_HASH_CONCURRENCY, files.length)

    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        const buffer = Buffer.allocUnsafe(HASH_CHUNK_BYTES)

        while (nextIndex < files.length) {
          const item = files[nextIndex++]
          const digest = await hashFileWithBuffer(item.file, buffer)

          entries[item.relative] = sealEntry(item.stat, '', digest)
        }
      })
    )
  }

  return entries
}

/** Synchronous full-tree twin of `snapshot` for the post-swap check: must not yield to the event loop. */
export function snapshotSync(bundle: string): Snapshot {
  const entries: Snapshot = Object.create(null)
  const root = rawFs.realpathSync(bundle)
  const buffer = Buffer.allocUnsafe(HASH_CHUNK_BYTES)

  function visit(relative: string): void {
    const file = relative ? path.join(bundle, relative) : bundle
    const stat = rawFs.lstatSync(file, { bigint: true })
    let link = ''
    let digest = ''

    if (stat.isSymbolicLink()) {
      link = rawFs.readlinkSync(file)

      if (!insideBundle(rawFs.realpathSync(file), root)) {throw new Error('Staged symlink escapes bundle')}
    } else if (stat.isFile()) {
      if (stat.nlink > 1n) {throw new Error('Staged hard link')}
      digest = hashFileSync(file, buffer)
    }

    entries[relative] = sealEntry(stat, link, digest)

    if (stat.isDirectory()) {
      for (const name of rawFs.readdirSync(file)) {visit(relative ? path.join(relative, name) : name)}
    }
  }

  visit('')

  return entries
}

export interface StagedSwapOptions {
  home: string
  id: string
  target: string
  version: string
  handoffDirectory: string
  /** The default-on `updates.stagedSwap` switch, read at download time and again at Restart. */
  enabled: () => boolean
  log: (line: string) => void
  canRetireBackup?(journal: Journal): boolean
  tools?: Partial<StageTools>
  /** Longest wait for the old bundle's processes. The updater's 10 s exit backstop is the outer limit. */
  processWaitMs?: number
}

export interface InstallMode {
  /** Restart reopens the app; an ordinary Quit swaps and leaves it closed. */
  relaunch: boolean
  work?: StagedWorkUpdate | null
}

export class StagedSwap {
  /** True once the launcher exists: it will reopen the target (or the backup) whatever happens next. */
  waiterRunning = false
  readonly root: string
  readonly legacyRoot: string
  private state: StageState = 'download'
  private bundle: string | null = null
  private seal: Snapshot | null = null
  private stagedVersion = ''
  private recheck: Promise<RecheckOutcome> | null = null
  private readonly tools: StageTools

  constructor(private readonly options: StagedSwapOptions) {
    this.root = stageRoot(options.home, options.id)
    this.legacyRoot = legacyStageRoot(options.home, options.id)
    const customRun = options.tools?.run

    this.tools = { ...realTools(customRun ?? runStageCommand, Boolean(customRun)), ...options.tools }
  }

  get ready(): boolean {
    return this.bundle !== null && this.state === 'ready'
  }

  private move(state: StageState | 'failure') {
    this.state = transition(this.state, state)
    const line = `[updates] stage state=${this.state}`

    this.options.log(line)
    appendProgress(this.root, line)
  }

  private async timed<T>(phase: string, run: () => Promise<T>): Promise<T> {
    const start = performance.now()

    try {return await run()} finally {this.options.log(`[updates] stage phase=${phase} ms=${Math.round(performance.now() - start)}`)}
  }

  private async metadata(bundle: string): Promise<Record<string, unknown>> {
    const plist = path.join(bundle, 'Contents', 'Info.plist')

    return JSON.parse((await this.tools.run('/usr/bin/plutil', ['-convert', 'json', '-o', '-', plist])).stdout)
  }

  private async cleanupDirectory(directory: string): Promise<void> {
    try {
      await this.tools.removeDirectory(directory)
    } catch (cleanupError) {
      this.options.log(`[updates] stage cleanup failed dir=${directory} error=${formatStageError(cleanupError)}`)
    }
  }

  /** Sweep, then decide whether staging is allowed at all. Throws a reason; the caller falls back to stock. */
  private async assertEligible(zip: string, version: string): Promise<{ uid: number; gid: number }> {
    const target = this.options.target
    const parent = path.dirname(target)

    if (!STAGED_PARENTS(this.options.home).includes(parent)) {throw new Error('Unsupported staged target parent')}

    if (!semver.valid(version) || !semver.gt(version, this.options.version)) {throw new Error('Staged version must increase')}

    const [old, parentStat, cache, archive] = await Promise.all([
      rawFsPromises.stat(target), rawFsPromises.stat(parent), rawFsPromises.stat(this.root), rawFsPromises.stat(zip)
    ])
    const disk = await rawFsPromises.statfs(this.root)
    const size = Number((await this.tools.run('/usr/bin/du', ['-sk', target])).stdout.trim().split(/\s/u)[0]) * 1024

    const reason = ineligible({
      enabled: this.options.enabled(),
      macMajor: this.tools.macMajor(),
      gktool: await this.tools.gktoolPresent(),
      translocated: target.includes('/AppTranslocation/') || await rawFsPromises.realpath(target) !== target,
      writable: await rawFsPromises.access(parent, rawFs.constants.W_OK).then(() => true, () => false) &&
        await rawFsPromises.access(target, rawFs.constants.W_OK).then(() => true, () => false),
      sameVolume: parentStat.dev === cache.dev,
      freeBytes: Number(disk.bavail) * Number(disk.bsize),
      bundleBytes: size,
      zipBytes: archive.size
    })

    if (reason === 'disk' && Number.isFinite(size) && size > 0 && Number.isFinite(archive.size) && archive.size >= 0) {
      const requiredBytes = requiredStageBytes(size, archive.size)
      const gb = formatUpdateRequiredGb(requiredBytes)

      throw Object.assign(new Error(`Staged swap ineligible: disk (needs ${gb} GB free)`), { requiredBytes })
    }

    if (reason) {throw new Error(`Staged swap ineligible: ${reason}`)}

    return { uid: old.uid, gid: old.gid }
  }

  private async tryReusePreparedStage(version: string, zipSize: number, zipSha256: string): Promise<boolean> {
    const cached = readPreparedStage(this.options.home, this.root)

    if (!cached || cached.version !== version || cached.target !== this.options.target ||
      cached.zipSize !== zipSize || cached.zipSha256 !== zipSha256) {
      return false
    }

    try {
      const stat = await rawFsPromises.lstat(cached.bundle)

      if (stat.isSymbolicLink() || !stat.isDirectory() || await rawFsPromises.realpath(cached.bundle) !== cached.bundle) {
        return false
      }

      // Never trust a cached seal from user-writable Application Support: take a fresh content seal, run full pinned
      // codesign + spctl verification, and confirm nothing changed during verification.
      const sealed = await this.timed('reuse-snapshot', () => snapshot(cached.bundle))

      await this.timed('reuse-verify', () => this.verify(cached.bundle, version))

      const verified = await this.timed('reuse-verify-snapshot', () => snapshot(cached.bundle))

      if (!snapshotMatches(sealed, verified)) {
        const diff = describeSnapshotDiff(sealed, verified)

        this.options.log(`[updates] stage snapshot mismatch phase=reuse-verify count=${diff.total} paths=${diff.sample.join(', ')}`)

        return false
      }

      this.move('stage')
      this.move('verify')
      this.seal = sealed
      this.bundle = cached.bundle
      this.move('ready')
      this.options.log(`[updates] stage reused verified bundle version=${version} dir=${path.basename(path.dirname(cached.bundle))}`)

      return true
    } catch (error) {
      this.options.log(`[updates] stage reuse rejected version=${version} error=${formatStageError(error)}`)

      return false
    }
  }

  async prepare(zip: string, version: string): Promise<void> {
    this.state = 'download'
    this.bundle = null
    this.seal = null
    this.recheck = null
    this.stagedVersion = version
    if (!safeStageDirectory(this.options.home, this.root)) {throw new Error('Invalid staging directory')}
    await rawFsPromises.mkdir(this.root, { recursive: true, mode: 0o700 })

    const cached = readPreparedStage(this.options.home, this.root)
    const keepDirectory = cached && cached.version === version && cached.target === this.options.target
      ? path.dirname(cached.bundle)
      : null

    // Sweep stale 1.9 GB copies immediately, preserving only a candidate prepared stage for this exact version.
    await cleanStaleStages({ home: this.options.home, id: this.options.id, keepDirectory }).catch(() => [])

    // A rollback copy that proved itself is retired now; a failed delete is retried and never blocks for good.
    await retireBackup({
      home: this.options.home, id: this.options.id, bundle: this.options.target,
      handoffDirectory: this.options.handoffDirectory, canRetire: this.options.canRetireBackup, log: this.options.log
    }).catch(() => false)

    if (await rawFsPromises.lstat(path.join(this.root, 'previous.app')).then(() => true, () => false) ||
      await rawFsPromises.lstat(path.join(this.legacyRoot, 'previous.app')).then(() => true, () => false)) {
      throw new Error('Rollback copy still retained')
    }

    let owner: { uid: number; gid: number }

    try {
      owner = await this.assertEligible(zip, version)
    } catch (error) {
      if (keepDirectory) {
        removePreparedStage(this.root)
        await cleanStaleStages({ home: this.options.home, id: this.options.id }).catch(() => [])
      }
      throw error
    }

    const zipStat = await rawFsPromises.stat(zip)
    const zipSha256 = await this.timed('zip-digest', () => hashFileWithBuffer(zip, Buffer.allocUnsafe(HASH_CHUNK_BYTES)))

    if (keepDirectory && await this.tryReusePreparedStage(version, zipStat.size, zipSha256)) {
      return
    }

    if (keepDirectory) {
      removePreparedStage(this.root)
      await cleanStaleStages({ home: this.options.home, id: this.options.id }).catch(() => [])
    }

    // Unique extraction directory, never merge an archive into an earlier app tree.
    const directory = await rawFsPromises.mkdtemp(path.join(this.root, 'update-'))
    let phase = 'unpack'

    try {
      const bundle = await this.unpack(zip, directory)

      this.move('stage')
      phase = 'normalize'
      await this.timed('normalize', () => this.normalize(bundle, owner))
      // Prewarm first: anything it legitimately touches is part of the baseline, not a difference.
      phase = 'prewarm'
      await this.timed('prewarm', () => this.tools.run('/usr/bin/gktool', ['scan', bundle]))

      // The seal is taken before any verification and must still match after it, so the bytes that were
      // verified are the bytes that get installed.
      phase = 'snapshot'
      const sealed = await this.timed('snapshot', () => snapshot(bundle))

      this.move('verify')
      phase = 'verify'
      await this.timed('verify', () => this.verify(bundle, version))

      phase = 'verify-snapshot'
      const verified = await this.timed('verify-snapshot', () => snapshot(bundle))

      if (!snapshotMatches(sealed, verified)) {
        const diff = describeSnapshotDiff(sealed, verified)

        this.options.log(`[updates] stage snapshot mismatch phase=verify count=${diff.total} paths=${diff.sample.join(', ')}`)
        throw new Error('Staged bundle changed during verification')
      }
      this.seal = sealed
      this.bundle = bundle
      writePreparedStage(this.root, {
        v: 2,
        version,
        target: this.options.target,
        bundle,
        zipSize: zipStat.size,
        zipSha256,
        at: Date.now()
      })
      this.move('ready')
    } catch (error) {
      const failureLine = `[updates] stage failure phase=${phase} error=${formatStageError(error)}`

      this.options.log(failureLine)
      appendProgress(this.root, failureLine)
      this.move('failure')
      removePreparedStage(this.root)
      await this.cleanupDirectory(directory)
      throw error
    }
  }

  private async unpack(zip: string, directory: string): Promise<string> {
    return this.timed('unpack', async () => {
      await this.tools.verifyArchivePaths(zip)
      await this.tools.run('/usr/bin/ditto', ['-x', '-k', zip, directory])
      const apps = (await rawFsPromises.readdir(directory)).filter(name => name.endsWith('.app'))

      if (apps.length !== 1) {throw new Error('Archive must contain exactly one app')}
      const bundle = path.join(directory, apps[0])

      if ((await rawFsPromises.lstat(bundle)).isSymbolicLink() || await rawFsPromises.realpath(bundle) !== bundle) {
        throw new Error('Invalid staged root')
      }

      return bundle
    })
  }

  /** Permissions, ownership, time and quarantine, before the seal. The trust checks come after. */
  private async normalize(bundle: string, owner: { uid: number; gid: number }): Promise<void> {
    await rawFsPromises.chmod(bundle, 0o755)
    const touched = new Date()

    await rawFsPromises.utimes(bundle, touched, touched)
    await rawFsPromises.chown(bundle, owner.uid, owner.gid)
    await this.tools.stripQuarantine(bundle)
  }

  private async verify(bundle: string, version: string): Promise<void> {
    const target = this.options.target
    const run = this.tools.run

    const [currentSignature, newSignature, requirement, current, next] = await Promise.all([
      run('/usr/bin/codesign', ['-dv', '--verbose=4', target]),
      run('/usr/bin/codesign', ['-dv', '--verbose=4', bundle]),
      run('/usr/bin/codesign', ['-d', '-r-', target]),
      this.metadata(target),
      this.metadata(bundle)
    ])

    const designated = /^designated => (.+)$/mu.exec(requirement.stdout + requirement.stderr)?.[1]

    const identified = next.CFBundleIdentifier === ATUM_BUNDLE_ID && next.CFBundleIdentifier === current.CFBundleIdentifier &&
      next.CFBundleIdentifier === this.options.id

    const integrity = next.ElectronAsarIntegrity

    if (!designated || !identified || next.CFBundleShortVersionString !== version ||
      !isPinnedTeam(newSignature.stderr) || !sameSigningTeam(currentSignature.stderr, newSignature.stderr) ||
      !integrity || typeof integrity !== 'object' || !Object.keys(integrity).length ||
      !/flags=.*\bruntime\b/u.test(newSignature.stderr)) {
      throw new Error('Staged app identity or hardened runtime mismatch')
    }

    // Both the installed app's own requirement and the pinned team and identifier must hold.
    await run('/usr/bin/codesign', [
      '--verify', '--deep', '--strict', '--all-architectures', `-R=(${designated}) and (${PINNED_REQUIREMENT})`, bundle
    ])

    // Notarization without Xcode or Command Line Tools: spctl reads the stapled ticket offline.
    const assessment = await run('/usr/sbin/spctl', ['-a', '-vv', '-t', 'exec', bundle])

    if (!isNotarizedAssessment(`${assessment.stdout}\n${assessment.stderr}`)) {throw new Error('Staged app is not notarized')}
  }

  /** Remove the prepared copy (a tamper or a switch-off). Never touches a rollback copy. */
  async abandon(): Promise<void> {
    const bundle = this.bundle

    this.bundle = null
    this.seal = null
    if (!safeStageDirectory(this.options.home, this.root)) {return}
    try {removePreparedStage(this.root)} catch { /* Never mask the failed seal. */ }
    if (!bundle) {return}
    const directory = path.dirname(bundle)

    if (path.dirname(directory) === this.root) {await this.cleanupDirectory(directory)}
  }

  /** Record a durable install failure before exiting so the next launch breaks any restart loop. */
  recordInstallFailure(error: unknown): void {
    const detail = formatStageError(error)
    const line = `[updates] stage install failure from=${this.options.version} to=${this.stagedVersion || 'unknown'} error=${detail}`

    this.options.log(line)
    appendProgress(this.root, line)
    if (this.stagedVersion) {
      persistInstallFailure(this.root, this.options.version, this.stagedVersion, detail)
    }
  }

  async recheckPrepared(expectedVersion: string): Promise<RecheckOutcome> {
    if (!this.options.enabled() || !this.ready || expectedVersion !== this.stagedVersion) {
      throw new Error('The verified update is no longer available.')
    }
    this.recheck = null
    this.beginRestart()

    return await this.recheck!
  }

  async assertPrepared(expectedVersion: string): Promise<void> {
    const outcome = await this.recheckPrepared(expectedVersion)

    if (outcome.ok) {return}

    if (outcome.reason === 'missing') {
      this.bundle = null
      this.seal = null
      try {removePreparedStage(this.root)} catch { /* A missing stage does not need its cache record. */ }
      throw new StageMissingError('The staged update directory is missing.', { cause: outcome.error })
    }

    // Actual tamper / snapshot mismatch: fail closed and abandon the tampered copy immediately.
    await this.abandon()
    throw new StageTamperedError('The verified update changed before restart.', { cause: outcome.error })
  }

  preparedResources(): string {
    if (!this.bundle || !this.ready) {throw new Error('The verified update is no longer available.')}

    return path.join(this.bundle, 'Contents', 'Resources')
  }

  /** Start the stat-walk at the click so it overlaps the teardown instead of following it. */
  beginRestart(): void {
    if (this.bundle && this.seal && !this.recheck) {
      const bundle = this.bundle
      const seal = this.seal

      this.recheck = this.timed('recheck', async (): Promise<RecheckOutcome> => {
        if (!safeStageDirectory(this.options.home, bundle)) {throw new Error('Invalid staging directory')}
        const current = await this.tools.seal(bundle)
        const matched = snapshotMatches(seal, current)

        if (!matched) {
          const diff = describeSnapshotDiff(seal, current)

          this.options.log(`[updates] stage snapshot mismatch phase=recheck count=${diff.total} paths=${diff.sample.join(', ')}`)

          return { ok: false, reason: 'tampered' }
        }

        return { ok: true }
      }).catch((error: unknown): RecheckOutcome => {
        const missing = isMissingBundleError(error, bundle, this.options.home)

        this.options.log(`[updates] stage recheck failed reason=${missing ? 'missing' : 'tampered'}: ${formatStageError(error)}`)

        return { ok: false, reason: missing ? 'missing' : 'tampered', error }
      })
    }
  }

  /** Wait for the old bundle's own runtime children, ignoring Electron's helpers (they die with the main process). */
  async waitForBundleProcesses(): Promise<void> {
    const started = Date.now()
    const limit = this.options.processWaitMs ?? 5000

    while (true) {
      const live = blockingProcesses(await this.tools.processes(), this.options.target, process.pid)

      if (!live.length) {return}

      if (Date.now() - started > limit) {
        throw new Error(
          `Old bundle processes still running: ${live.map(row => `${row.command} (pid=${row.pid} ppid=${row.ppid})`).join(', ')}`
        )
      }
      await new Promise(resolve => setTimeout(resolve, 100))
    }
  }

  /**
   * Main-process authority only; call after teardown. On success the swap is done and the caller exits at once.
   * On a thrown AggregateError the old bundle was not put back and the launcher restores it from the backup.
   * On any other throw the installed bundle is intact.
   */
  async install(mode: InstallMode): Promise<void> {
    // The re-check starts at the click and overlaps the teardown. It is awaited only after the launcher exists.
    this.beginRestart()

    if (!this.bundle || !this.seal || !this.recheck) {throw new Error('Staged tamper snapshot changed')}

    const { target, handoffDirectory, version } = this.options
    const bundle = this.bundle
    const backup = path.join(this.root, 'previous.app')

    // The updater's 10 s exit backstop is already armed. From here on, any exit is safe: stale markers must not
    // satisfy the launcher; then the journal, written atomically; then the launcher itself, before any slow wait,
    // so Restart can never close Atum with nothing left to reopen it (re-review F2).
    try {
      if (!safeStageDirectory(this.options.home, bundle)) {throw new StageTamperedError()}
      clearMarkers(handoffDirectory)
      // A new attempt starts with no cause: a retry never inherits the previous attempt's reason.
      clearLaunchFailure(this.root)
      writeJournal(this.root, {
        v: 2, target, backup, next: bundle, fromVersion: version, toVersion: this.stagedVersion, relaunch: mode.relaunch,
        ...(mode.work !== undefined ? { work: mode.work } : {})
      })
      await this.tools.spawnWaiter({
        parentPid: process.pid, target, backup, relaunch: mode.relaunch,
        startedMarker: path.join(handoffDirectory, 'started'), shownMarker: path.join(handoffDirectory, 'shown'),
        gaveUpMarker: path.join(handoffDirectory, 'gave-up')
      })
      this.waiterRunning = true

      // The installed app is still untouched; if this fails the launcher simply reopens it.
      const recheckOutcome = await this.recheck

      if (!recheckOutcome.ok) {
        if (recheckOutcome.reason === 'missing') {
          throw new StageMissingError('Staged bundle disappeared before swap', { cause: recheckOutcome.error })
        }
        throw new StageTamperedError('Staged tamper snapshot changed', { cause: recheckOutcome.error })
      }
      await this.waitForBundleProcesses()
      if (!safeStageDirectory(this.options.home, bundle)) {throw new StageTamperedError()}
    } catch (error) {
      this.dropJournal()
      throw error
    }

    // Nothing may run between the two renames, nor between them and the exit: no await from here to return.
    this.move('swap')

    try {
      swapSync(target, bundle, backup)
    } catch (error) {
      if (!(error instanceof AggregateError)) {this.dropJournal()}
      throw error
    }

    // The staged tree was only ever checked in a user-writable folder. Now that it sits in the target, where
    // other teams' code cannot write, confirm nothing moved.
    let intact = false

    try {
      const afterSwap = snapshotSync(target)

      intact = snapshotMatches(this.seal, afterSwap, [''])
      if (!intact) {
        const diff = describeSnapshotDiff(this.seal, afterSwap, [''])

        this.options.log(`[updates] stage snapshot mismatch phase=post-swap count=${diff.total} paths=${diff.sample.join(', ')}`)
      }
    } catch (error) {
      this.options.log(`[updates] stage post-swap snapshot failed: ${formatStageError(error)}`)
      intact = false
    }

    if (!intact) {
      undoSwapSync(target, bundle, backup)
      this.dropJournal()
      throw new Error('Staged tamper snapshot changed after swap')
    }

    // The prepared-stage record is kept: it names the staging path the bundle came from, which is where launch
    // recovery puts the bundle back if this version is rolled back, so a retry re-verifies those bytes instead of
    // unpacking the archive again (recovery.ts canKeepForRetry). While nothing is there it matches nothing, and the
    // next stage of any other version drops it (cleanup.ts cleanStaleStages).
    this.move('relaunch')
  }

  private dropJournal(): void {
    if (!safeStageDirectory(this.options.home, this.root)) {return}
    try {removeJournal(this.root)} catch { /* A stale journal is harmless: launch recovery drops it. */ }
  }
}
