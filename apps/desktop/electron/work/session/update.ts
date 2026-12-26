import { createHash, randomUUID } from 'node:crypto'
import {
  createReadStream,
  existsSync,
  mkdirSync,
  rmSync,
  statfsSync,
  statSync
} from 'node:fs'
import { copyFile, lstat, mkdir, readdir, rename, rm, rmdir, stat, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

import type { WebContents } from 'electron'
import semver from 'semver'

import type { WorkIncarnation, WorkStartOptions } from '../sidecar/process'

import { readJson, writeFileDurably } from './files'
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

async function sha256FileAsync(path: string): Promise<string> {
  const hash = createHash('sha256')
  const stream = createReadStream(path)

  for await (const chunk of stream) {
    hash.update(chunk as Buffer)
  }

  return hash.digest('hex')
}

export async function verifyPinDigest(pin: PinRef): Promise<void> {
  const executable = join(pin.resources, 'work-runtime', 't3')

  if (!pin.sha256 || !existsSync(executable)) {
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
    return this.running ? Promise.resolve({ outcome: 'refused', reason: 'in_progress' }) : this.checks(target)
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
    const homeDir = this.deps.paths.home
    const cachesDir = join(homeDir, 'caches')
    const npmDir = join(cachesDir, 'npm')

    for (const dir of [homeDir, cachesDir, npmDir]) {
      let info

      try {
        info = await lstat(dir)
      } catch {
        return 0
      }

      if (info.isSymbolicLink() || !info.isDirectory()) {
        return 0
      }
    }

    const reclaimed = await removeDirectoryEntries(npmDir)

    if (reclaimed.removed > 0) {
      this.deps.log?.('update_reclaimed_npm_cache')
    }

    return reclaimed.bytes
  }

  async update(target: PinRef, planned?: WorkUpdateSelection): Promise<UpdateOutcome> {
    const { deps } = this

    // Taken before the first await: a second call during the checks is refused as in progress.
    if (this.running) {
      return { outcome: 'refused', reason: 'in_progress' }
    }

    this.running = true

    try {
      // The pin running today is the baseline a later downgrade is refused against, even when this call is refused.
      this.adopt(deps.currentPin())
      let refusal = await this.checks(target)

      if (refusal?.reason === 'insufficient_space') {
        const reclaimed = await this.reclaimTransientCaches()

        if (reclaimed > 0) {
          refusal = await this.checks(target)
        }
      }

      if (refusal) {
        return refusal
      }

      const running = deps.currentPin()
      // The committed runtime and the binary this build ships are different things on an installed upgrade: durable state names
      // the older committed version, `currentPin()` already returns the newly shipped binary. Only when they are the same version
      // is the previous binary available to start again.
      const committed = this.readState()?.pin ?? running.version
      const previous = running.version === committed ? running : undefined

      return await deps.coordinator.exclusive(() => this.run({ fromVersion: committed, previous }, target, planned))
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
        rmSync(this.deps.paths.snapshot, { recursive: true, force: true })

        return 'clean'
      }

      if (marker.restore === 'none' || marker.restore === 'done') {
        // The snapshot was never completed, or the restore already finished.
        rmSync(this.deps.paths.snapshot, { recursive: true, force: true })

        return 'reset_only'
      }

      if (marker.snapshotId && this.readState()?.committed.includes(marker.snapshotId)) {
        // Crashed after the commit was recorded, before the marker was cleared.
        // The reset still runs (one re-pair); nothing is restored.
        this.deps.coordinator.markers.advance('done')
        rmSync(this.deps.paths.snapshot, { recursive: true, force: true })

        return 'committed'
      }

      this.deps.coordinator.markers.advance('started')
      await this.restoreSnapshot(marker.snapshotId)
      this.deps.coordinator.markers.advance('done')
      // The restore is complete and recorded: the snapshot holds plain-text rows and is no longer needed.
      rmSync(this.deps.paths.snapshot, { recursive: true, force: true })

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
    rmSync(paths.snapshot, { recursive: true, force: true })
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

    await failed.stop().catch(() => undefined)
    coordinator.markers.advance('started')
    await this.restoreSnapshot(marker?.snapshotId)
    coordinator.markers.advance('done')
    rmSync(deps.paths.snapshot, { recursive: true, force: true })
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
    mkdirSync(paths.work, { recursive: true, mode: 0o700 })

    const size = SQLITE_FILES.reduce((sum, name) => {
      const file = join(paths.userdata, name)

      return sum + (existsSync(file) ? statSync(file).size : 0)
    }, 0)

    return (this.deps.freeBytes ?? defaultFreeBytes)(paths.work) >= size * 2 + SPACE_MARGIN
  }

  private async takeSnapshot(id: string, from: string, to: string): Promise<void> {
    const { paths } = this.deps
    await rm(paths.snapshot, { recursive: true, force: true })
    await mkdir(paths.snapshot, { recursive: true, mode: 0o700 })
    const files: Manifest['files'] = []

    for (const name of SQLITE_FILES) {
      const source = join(paths.userdata, name)

      if (existsSync(source)) {
        const target = join(paths.snapshot, name)
        await copyFile(source, target)
        const [sha256, stats] = await Promise.all([sha256FileAsync(target), stat(target)])
        files.push({ name, sha256, size: stats.size })
      }
    }

    const manifest: Manifest = { id, from, to, files }
    writeFileDurably(join(paths.snapshot, 'manifest.json'), JSON.stringify(manifest))
  }

  /** Idempotent: removes the live files first, so a stale WAL never meets a restored main file. */
  private async restoreSnapshot(snapshotId: string | undefined): Promise<void> {
    const { paths } = this.deps
    const manifest = readJson(join(paths.snapshot, 'manifest.json')) as Manifest | undefined

    if (!manifest || manifest.id !== snapshotId) {
      throw new WorkSessionError('work_snapshot_missing')
    }

    for (const entry of manifest.files) {
      let digest: string

      try {
        digest = await sha256FileAsync(join(paths.snapshot, entry.name))
      } catch {
        throw new WorkSessionError('work_snapshot_corrupt')
      }

      if (digest !== entry.sha256) {
        throw new WorkSessionError('work_snapshot_corrupt')
      }
    }

    for (const name of SQLITE_FILES) {
      await rm(join(paths.userdata, name), { force: true })
    }

    await mkdir(paths.userdata, { recursive: true, mode: 0o700 })

    for (const entry of manifest.files) {
      const temporary = join(paths.userdata, `${entry.name}.restore`)
      await copyFile(join(paths.snapshot, entry.name), temporary)
      await rename(temporary, join(paths.userdata, entry.name))
    }
  }

  private writeState(state: UpdateState): void {
    writeFileDurably(this.deps.paths.updateState, JSON.stringify(state))
  }
}

async function removeDirectoryEntries(dir: string): Promise<{ bytes: number; removed: number }> {
  let entries: string[]

  try {
    entries = await readdir(dir)
  } catch {
    return { bytes: 0, removed: 0 }
  }

  let bytes = 0
  let removed = 0

  for (const name of entries) {
    const entryPath = join(dir, name)
    let info

    try {
      info = await lstat(entryPath)
    } catch {
      continue
    }

    if (info.isSymbolicLink()) {
      try {
        await unlink(entryPath)
        removed += 1
      } catch {
        // Best-effort: skip locked or vanished entries without following symlink targets.
      }
    } else if (info.isDirectory()) {
      const child = await removeDirectoryEntries(entryPath)
      bytes += child.bytes
      removed += child.removed

      try {
        await rmdir(entryPath)
        removed += 1
      } catch {
        // Directory may still hold a locked file or have already disappeared.
      }
    } else {
      try {
        await unlink(entryPath)
        bytes += info.size
        removed += 1
      } catch {
        // Best-effort: skip locked or vanished files.
      }
    }
  }

  return { bytes, removed }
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
