import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { constants, existsSync, statfsSync, statSync } from 'node:fs'
import { copyFile, lstat, mkdir, open, readdir, realpath, rename, rm } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'

import type { WebContents } from 'electron'
import semver from 'semver'

import type { WorkIncarnation, WorkStartOptions } from '../sidecar/process'

import { readJson, syncDirectoryAsync, writeFileDurably } from './files'
import type { WorkSessionPaths } from './paths'
import { redactPairingSecrets, WorkSessionError } from './redact'
import type { ResetCoordinator } from './reset'

/**
 * Main-owned update driver: plan §8.4's "G5b".
 *
 * T3's own launcher cannot be adopted for Work. It goes from its restore
 * straight to starting the child with no hook for a reset (S0-5 G2), and it
 * runs a `serve` child that prints the pairing token four times and a QR code
 * into a log main does not control (S0-5 C1). So main implements that same
 * contract and nothing else: stop, snapshot, trial, commit, or restore.
 *
 * Whatever happens, no credential issued before the update is honoured after
 * it: the home is reset BEFORE the snapshot (so the snapshot holds revoked
 * rows and a restore cannot revive an earlier session), and again after any
 * restore, before either version serves.
 */

/** A verified, packaged runtime directory. Its `work-runtime/t3` is the pinned server. */
export interface PinRef {
  version: string
  resources: string
  /** sha256 of `work-runtime/t3` as shipped, from the build's manifest: the binary's integrity. Release signing
   * timestamps `t3`, so two builds of the same Work release carry different values here. */
  sha256?: string
  /** sha256 of the Work release archive the runtime was staged from: the release's identity. Absent from manifests
   * written before it was recorded (legacy pins). */
  archiveSha256?: string
}

/** T3's trial context (S0-5 §3.6, `T3_SERVICE_LAUNCHER_CONTEXT`, protocol 4). */
export interface TrialContext {
  protocol: 4
  childVersion: string
  update: { id: string; fromVersion: string; targetVersion: string; dbPath: string; status: 'pending' }
}

/** Present when lane S's supervisor relays T3's launcher IPC (`prepared`, then `committed`). */
export interface TrialHandle {
  prepared: Promise<void>
  commit(): Promise<void>
}

export type UpdateIncarnation = WorkIncarnation

/**
 * One pin's host. `WorkHost` satisfies it. Without `trial` on the incarnation the
 * driver runs in "main-gated" mode: the new pin starts like any start, no view
 * is paired until main records the commit.
 */
export interface PinHost {
  current(): WorkIncarnation | undefined
  start(options: WorkStartOptions): Promise<UpdateIncarnation>
  stop(): Promise<void>
  bindOwnerView(incarnation: WorkIncarnation, contents: WebContents): () => void
}

export interface UpdateState {
  version: 1
  /** The committed pin: a downgrade below it is refused. */
  pin: string
  committed: string[]
}

export type UpdateOutcome =
  | { outcome: 'committed'; pin: PinRef; host: PinHost; incarnation: UpdateIncarnation }
  | { outcome: 'rolled_back'; reason: string; host: PinHost; incarnation?: UpdateIncarnation }
  | { outcome: 'refused'; reason: 'downgrade' | 'not_newer' | 'insufficient_space' | 'pin_unverified' | 'in_progress' }

export type Refusal = Extract<UpdateOutcome, { outcome: 'refused' }>

export interface UpdateDeps {
  paths: WorkSessionPaths
  coordinator: ResetCoordinator
  /** The pin that is committed and running or last ran. */
  currentPin(): PinRef
  hostFor(pin: PinRef): PinHost
  /** Stop whatever is running now (the live pin's host), awaiting teardown. */
  stopRunning(): Promise<void>
  freeBytes?(path: string): number
  verifyPin?(pin: PinRef): Promise<void>
  /** Event codes only. Never a URL, token or output. */
  log?(event: string): void
  /** How long main takes to answer `committed` before T3's child exits (30 s upstream). */
  commitWithinMs?: number
  prepareWithinMs?: number
}

const SQLITE_FILES = ['statev2.sqlite', 'statev2.sqlite-wal', 'statev2.sqlite-shm'] as const
const SPACE_MARGIN = 256 * 1024 * 1024

interface Manifest {
  id: string
  from: string
  to: string
  files: { name: string; sha256: string; size: number }[]
}

async function sha256FileAsync(path: string, copy?: { size: number }): Promise<string> {
  const hash = createHash('sha256')
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK)

  try {
    const info = await file.stat()

    if (!info.isFile()) {throw new WorkSessionError('work_file_invalid')}

    if (copy) {
      if (info.size !== copy.size) {throw new WorkSessionError('work_snapshot_corrupt')}
      await file.sync()
    }
    for await (const chunk of file.createReadStream({ autoClose: false })) {
      hash.update(chunk as Buffer)
    }

    return hash.digest('hex')
  } finally {
    await file.close()
  }
}

export async function verifyPinDigest(pin: PinRef): Promise<void> {
  const executable = join(pin.resources, 'work-runtime', 't3')

  if (!pin.sha256) {
    throw new WorkSessionError('work_pin_unverified')
  }

  let digest: string

  try {
    digest = await sha256FileAsync(executable)
  } catch {
    throw new WorkSessionError('work_pin_unverified')
  }

  if (digest !== pin.sha256) {
    throw new WorkSessionError('work_pin_unverified')
  }
}

/** Why a Desktop swap cannot carry the running Work home over to the Work runtime the new build ships. */
export type WorkPinSwapRefusal =
  /** The new build ships an older Work release than the one running. */
  | 'work_update_pin_downgrade'
  /** Same Work version, but staged from a different release archive: not the same release. */
  | 'work_update_pin_incompatible'
  /** Same Work version and a different server binary, and one side records no archive identity to prove it is the
   * same release (a legacy pin): refused, exactly as before archive identity existed. */
  | 'work_update_pin_legacy_mismatch'

/**
 * Release identity, not binary bytes, decides whether a same-version Work runtime is the same release. Release signing
 * re-signs `t3` with a timestamp on every Desktop build, so the same Work archive yields a different shipped digest
 * each time. The binary's integrity is a separate check (`verifyPinDigest` on the target, against its own manifest).
 *
 * - newer version: allowed (the first launch runs Work's normal trial update);
 * - same version, identical binary: allowed (unchanged from before);
 * - same version, both pins record the archive: allowed only when it is the same archive;
 * - same version, either pin without an archive identity: only the identical binary is accepted (conservative).
 */
export function workPinSwapRefusal(current: PinRef, target: PinRef): WorkPinSwapRefusal | undefined {
  if (semver.lt(target.version, current.version)) {return 'work_update_pin_downgrade'}

  if (target.version !== current.version) {return undefined}

  if (current.archiveSha256 && target.archiveSha256) {
    return current.archiveSha256 === target.archiveSha256 ? undefined : 'work_update_pin_incompatible'
  }

  if (current.sha256 !== undefined && current.sha256 === target.sha256) {return undefined}

  return 'work_update_pin_legacy_mismatch'
}

export interface WorkUpdateSelection {
  id: string
  select(write: () => void): void
}

export class UpdateDriver {
  private running = false

  constructor(private readonly deps: UpdateDeps) {}

  readState(): UpdateState | undefined {
    const raw = readJson(this.deps.paths.updateState) as Partial<UpdateState> | undefined

    return raw && raw.version === 1 && typeof raw.pin === 'string' && Array.isArray(raw.committed)
      ? (raw as UpdateState)
      : undefined
  }

  /** Record the pin that is running today, so a later downgrade can be refused. */
  adopt(pin: PinRef): void {
    if (!this.readState()) {
      this.writeState({ version: 1, pin: pin.version, committed: [] })
    }
  }

  /**
   * Every refusal that can be known BEFORE anything stops: an update already running, a downgrade, the same version, a pin
   * that fails its digest, too little disk. Nothing
   * is touched by it, so a caller can answer a refusal without closing a view or restarting the server.
   */
  preflight(target: PinRef): Promise<Refusal | undefined> {
    return this.running || this.deps.coordinator.pending()
      ? Promise.resolve({ outcome: 'refused', reason: 'in_progress' })
      : this.checks(target)
  }

  private async checks(target: PinRef): Promise<Refusal | undefined> {
    const { deps } = this
    const current = deps.currentPin()
    // The pin running today is the baseline a later downgrade is refused against.
    const committedPin = this.readState()?.pin ?? current.version

    if (semver.lt(target.version, committedPin)) {
      return { outcome: 'refused', reason: 'downgrade' }
    }

    if (!semver.gt(target.version, committedPin)) {
      return { outcome: 'refused', reason: 'not_newer' }
    }

    try {
      await (deps.verifyPin ?? verifyPinDigest)(target)
    } catch {
      return { outcome: 'refused', reason: 'pin_unverified' }
    }

    if (!this.enoughSpace()) {
      return { outcome: 'refused', reason: 'insufficient_space' }
    }

    return undefined
  }

  /**
   * Reclaims transient, regenerable npm tarballs under `<home>/caches/npm` when disk space is tight.
   * Never touches sibling files in `caches/`, `userdata/`, `secrets/`, or `update/`, and never follows symlinks.
   */
  async reclaimTransientCaches(): Promise<number> {
    const { paths } = this.deps
    const root = dirname(paths.work)
    const cwd = join(paths.home, 'caches', 'npm')

    try {
      // Check the child's actual working directory after chdir. Only the parent of the
      // account root may contain system aliases (e.g. macOS /var). All operations stay
      // relative to that pinned directory, even if a parent is replaced during cleanup.
      const expected = join(await realpath(dirname(root)), basename(root), 'work', 'server', 'caches', 'npm')
      const { stdout } = await promisify(execFile)('/bin/sh', ['-c', `
        cd -P . && [ "$PWD" = "$1" ] || exit 1
        /usr/bin/du -skx .
        /usr/bin/find -P . -xdev -mindepth 1 \\( -type f -o -type d -o -type l \\) -delete
        /usr/bin/du -skx .
      `, 'work-cache', expected], { cwd, env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' } })
      const [before, after] = stdout.trim().split('\n').map(line => Number.parseInt(line, 10))
      const bytes = (before - after) * 1024
      if (bytes > 0) {this.deps.log?.('update_reclaimed_npm_cache')}

      return bytes > 0 ? bytes : 0
    } catch {
      // Missing, redirected, locked or partially cleaned cache. The disk check decides.
      return 0
    }
  }

  async update(target: PinRef, planned?: WorkUpdateSelection, beforeStop?: () => Promise<void>): Promise<UpdateOutcome> {
    const { deps } = this

    // Taken before the first await: a second call during the checks is refused as in progress.
    if (this.running) {
      return { outcome: 'refused', reason: 'in_progress' }
    }

    this.running = true

    try {
      return await deps.coordinator.exclusive(async (): Promise<UpdateOutcome> => {
        if (deps.coordinator.pending()) {return { outcome: 'refused', reason: 'in_progress' }}
        // A shipped upgrade has a newer binary than the committed version. Only the
        // committed version is eligible to run again after rollback.
        const running = deps.currentPin()
        this.adopt(running)
        const committed = this.readState()?.pin ?? running.version
        const previous = running.version === committed ? running : undefined
        const refusal = await this.checks(target)
        if (refusal?.reason === 'insufficient_space') {
          await this.reclaimTransientCaches()
          if (!this.enoughSpace()) {return refusal}
        } else if (refusal) {
          return refusal
        }

        await beforeStop?.()
        return this.run({ fromVersion: committed, previous }, target, planned)
      })
    } finally {
      this.running = false
    }
  }

  /**
   * Finish an update that a crash interrupted, BEFORE any start. After it the
   * marker is at `none` (reset only), or `done` (restore finished): the caller's
   * `coordinator.reconcile()` then runs the reset and clears the marker.
   * Returns what it found.
   */
  recover(): Promise<'clean' | 'reset_only' | 'restored' | 'committed'> {
    return this.deps.coordinator.exclusive(async () => {
      const marker = this.deps.coordinator.markers.read()

      if (!marker) {
        await rm(this.deps.paths.snapshot, { recursive: true, force: true })

        return 'clean'
      }

      if (marker.restore === 'none' || marker.restore === 'done') {
        // The snapshot was never completed, or the restore already finished.
        await rm(this.deps.paths.snapshot, { recursive: true, force: true })

        return 'reset_only'
      }

      if (marker.snapshotId && this.readState()?.committed.includes(marker.snapshotId)) {
        // Crashed after the commit was recorded, before the marker was cleared.
        // The reset still runs (one re-pair); nothing is restored.
        this.deps.coordinator.markers.advance('done')
        await rm(this.deps.paths.snapshot, { recursive: true, force: true })

        return 'committed'
      }

      await this.deps.coordinator.assertStopped()
      this.deps.coordinator.markers.advance('started')
      await this.restoreSnapshot(marker.snapshotId)
      this.deps.coordinator.markers.advance('done')
      // The restore is complete and recorded: the snapshot holds plain-text rows and is no longer needed.
      await rm(this.deps.paths.snapshot, { recursive: true, force: true })

      return 'restored'
    })
  }

  private async run(current: { fromVersion: string; previous: PinRef | undefined }, target: PinRef, planned?: WorkUpdateSelection): Promise<UpdateOutcome> {
    const { deps } = this
    const { coordinator, paths } = deps
    const log = (event: string) => deps.log?.(redactPairingSecrets(event))

    // 1. Quiesce, then reset BEFORE the snapshot and before any update exists.
    await deps.stopRunning()
    coordinator.markers.begin('update', 'none')
    await coordinator.resetHome()
    log('update_reset_before_snapshot')

    // 2. Snapshot the stopped home. The manifest is written last; the marker
    //    moves to `pending` only once the snapshot is durable.
    const snapshotId = planned?.id ?? randomUUID()
    await this.takeSnapshot(snapshotId, current.fromVersion, target.version)
    coordinator.markers.advance('pending', snapshotId)
    log('update_snapshot_taken')

    // 3. Trial. Nothing is paired, no view is handed a grant; Work stays
    //    closed (the caller holds `updateInProgress`) until commit.
    const host = deps.hostFor(target)
    let incarnation: UpdateIncarnation | undefined

    let selected = false

    try {
      incarnation = await host.start({
        continuation: Boolean(planned),
        resources: target.resources,
        trial: {
          protocol: 4,
          childVersion: target.version,
          update: {
            id: snapshotId,
            fromVersion: current.fromVersion,
            targetVersion: target.version,
            dbPath: paths.database,
            status: 'pending'
          }
        }
      })

      if (planned && !incarnation.trial) {throw new WorkSessionError('work_trial_required')}
      if (incarnation.trial) {
        const { trial } = incarnation
        await withDeadline(trial.prepared, deps.prepareWithinMs ?? 20_000)
        log('update_trial_prepared')
      }

      const state = this.readState()
      const select = () => {
        this.writeState({ version: 1, pin: target.version, committed: [...(state?.committed ?? []), snapshotId] })
        selected = true
      }
      if (planned) {planned.select(select)} else {select()}

      if (incarnation.trial) {
        await withDeadline(incarnation.trial.commit(), deps.commitWithinMs ?? 25_000)
      }
    } catch (error) {
      if (selected) {
        // The child may have received committed and started effects before the
        // relay failed. Leave the snapshot marker for forward recovery.
        await host.stop()
        log('update_selected_ack_failed')
        throw new WorkSessionError('work_update_activation_unconfirmed')
      }
      log('update_trial_failed')

      return this.rollback(host, current.previous, redactPairingSecrets(error instanceof Error ? error.message : 'trial_failed'))
    }

    coordinator.markers.clear()
    await rm(paths.snapshot, { recursive: true, force: true })
    log('update_committed')

    return { outcome: 'committed', pin: target, host, incarnation }
  }

  /**
   * Restore, reset, and start the previous pin when this build still has it. The trial server is stopped first (awaited), the
   * snapshot is repeated from the top if this is itself interrupted, and the reset runs on the stopped, restored home.
   *
   * With no previous binary (an installed upgrade replaced it), nothing is started: the restored home stays stopped and the
   * next start tries the update again. Starting the failed new binary here would run the very migration that just failed on the
   * restored database, in the window before the caller could stop it.
   */
  private async rollback(failed: PinHost, previous: PinRef | undefined, reason: string): Promise<UpdateOutcome> {
    const { deps } = this
    const { coordinator } = deps
    const marker = coordinator.markers.read()

    await failed.stop()
    await coordinator.assertStopped()
    coordinator.markers.advance('started')
    await this.restoreSnapshot(marker?.snapshotId)
    coordinator.markers.advance('done')
    await rm(deps.paths.snapshot, { recursive: true, force: true })
    await coordinator.finish()
    deps.log?.('update_rolled_back')

    if (!previous) {
      return { outcome: 'rolled_back', reason, host: failed }
    }

    const host = deps.hostFor(previous)

    try {
      return { outcome: 'rolled_back', reason, host, incarnation: await host.start({ continuation: false, resources: previous.resources }) }
    } catch {
      return { outcome: 'rolled_back', reason, host }
    }
  }

  private enoughSpace(): boolean {
    const { paths } = this.deps

    const size = SQLITE_FILES.reduce((sum, name) => {
      const file = join(paths.userdata, name)

      return sum + (statSync(file, { throwIfNoEntry: false })?.size ?? 0)
    }, 0)

    // Probe the containing volume without creating a home during read-only preflight.
    let volume = paths.work
    while (!existsSync(volume) && dirname(volume) !== volume) {volume = dirname(volume)}

    return (this.deps.freeBytes ?? defaultFreeBytes)(volume) >= size * 2 + SPACE_MARGIN
  }

  private async takeSnapshot(id: string, from: string, to: string): Promise<void> {
    const { paths } = this.deps
    await rm(paths.snapshot, { recursive: true, force: true })
    await mkdir(paths.snapshot, { recursive: true, mode: 0o700 })
    const files: Manifest['files'] = []

    try {
      for (const name of SQLITE_FILES) {
        const source = join(paths.userdata, name)
        const info = await lstat(source).catch(error => {
          if (error.code !== 'ENOENT') {throw error}
          return undefined
        })
        if (!info) {continue}
        if (!info.isFile()) {throw new WorkSessionError('work_snapshot_failed')}

        const target = join(paths.snapshot, name)
        await copyFile(source, target, constants.COPYFILE_EXCL)
        files.push({ name, sha256: await sha256FileAsync(target, info), size: info.size })
      }

      const manifest: Manifest = { id, from, to, files }
      writeFileDurably(join(paths.snapshot, 'manifest.json'), JSON.stringify(manifest))
      await syncDirectoryAsync(paths.update)
    } catch (error) {
      // No pending marker yet. Drop incomplete copies now so a low-disk retry can proceed.
      await rm(paths.snapshot, { recursive: true, force: true }).catch(() => undefined)
      throw error
    }
  }

  /** Stage and verify the entire set before changing live files. The marker covers every rename. */
  private async restoreSnapshot(snapshotId: string | undefined): Promise<void> {
    const { paths } = this.deps
    const manifest = readJson(join(paths.snapshot, 'manifest.json')) as Manifest | undefined

    if (!snapshotId || !manifest || manifest.id !== snapshotId) {
      throw new WorkSessionError('work_snapshot_missing')
    }

    // An omitted file must never be interpreted as an instruction to erase the live database.
    const unlisted = new Set<string>(SQLITE_FILES)

    if (!Array.isArray(manifest.files) || manifest.files.some(entry => !unlisted.delete(entry?.name)) ||
        (await readdir(paths.snapshot)).some(name => unlisted.has(name))) {
      throw new WorkSessionError('work_snapshot_corrupt')
    }

    await mkdir(paths.userdata, { recursive: true, mode: 0o700 })
    const staged = new Map<string, string>()

    try {
      for (const entry of manifest.files) {
        const source = join(paths.snapshot, entry.name)
        const info = await lstat(source).catch(() => undefined)
        if (!info?.isFile() || info.size !== entry.size) {throw new WorkSessionError('work_snapshot_corrupt')}
        const temporary = join(paths.userdata, `${entry.name}.restore`)
        await rm(temporary, { force: true })
        staged.set(entry.name, temporary)
        await copyFile(source, temporary, constants.COPYFILE_EXCL)
        if (await sha256FileAsync(temporary, entry) !== entry.sha256) {
          throw new WorkSessionError('work_snapshot_corrupt')
        }
      }

      for (const name of SQLITE_FILES) {
        const temporary = staged.get(name)
        const live = join(paths.userdata, name)
        if (temporary) {await rename(temporary, live)}
        else {await rm(live, { force: true })} // Never combine an old WAL with a restored database.
      }
      await syncDirectoryAsync(paths.userdata)
    } finally {
      for (const temporary of staged.values()) {
        await rm(temporary, { force: true }).catch(() => undefined)
      }
    }
  }

  private writeState(state: UpdateState): void {
    writeFileDurably(this.deps.paths.updateState, JSON.stringify(state))
  }
}

function defaultFreeBytes(path: string): number {
  const stats = statfsSync(path)

  return stats.bavail * stats.bsize
}

async function withDeadline<T>(promise: Promise<T>, ms: number): Promise<T> {
  const controller = new AbortController()

  try {
    return await Promise.race([
      promise,
      delay(ms, undefined, { signal: controller.signal, ref: false }).then(() => {
        throw new WorkSessionError('work_trial_deadline')
      })
    ])
  } finally {
    controller.abort()
  }
}
