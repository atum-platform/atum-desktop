import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync
} from 'node:fs'
import { cp, type FileHandle, lstat, mkdir, open, readdir, realpath, rmdir, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

import {
  MATRIX_DRIVE_UPLOAD_LIMITS,
  type MatrixDriveUploadItem,
  validDriveUploadSegment
} from '../../shared/matrix-drive'
import type {
  MatrixDriveIssue,
  MatrixDrivePreview,
  MatrixDriveProblem,
  MatrixDriveProgress,
  MatrixDriveQuota,
  MatrixDriveRow,
  MatrixDriveSearchResult,
  MatrixDriveState,
  MatrixDriveView
} from '../../shared/matrix-drive'
import { consumerFileImageMime, consumerFileOpenKind } from '../atum-consumer-files'
import type { EncryptedStore } from '../encrypted-store'

import { MATRIX_DRIVE_CHAIN_WAIT_MS } from './drive-chain'
import { type MatrixDriveEngine, spawnMatrixDriveEngine } from './drive-engine'
import {
  MATRIX_DRIVE_FACT_FEATURES,
  type MatrixDriveEngineFeature,
  matrixDriveFrameFeatures,
  MatrixDriveFrameReader,
  type MatrixDriveSync,
  validateMatrixDriveFrame
} from './drive-engine-frames'
import { createDriveLocalOnlyMatcher } from './drive-exclusions'
import {
  matrixDriveChosenRoot,
  type MatrixDriveFolderChoice,
  matrixDriveFolderIssue,
  matrixDriveFolderProblem,
  matrixDrivePrepareFolder,
  matrixDriveResolveDirectory,
  matrixDriveRootEnrolled
} from './drive-folder'
import { executeNativeDriveImport } from './drive-import-native'
import { searchDriveNames } from './drive-search'
import { isDrivePathVisible } from './drive-visibility'
import { raceWithTimeoutNative, sleepUnref } from './native-timers'

type ConnectMode = 'manual' | 'launch' | 'choose' | 'automatic' | 'retry' | 'chained'

const turnedOn = (mode: ConnectMode) => mode === 'manual' || mode === 'launch' || mode === 'choose'

interface ChainedAuthorization {
  key: string
  revision: number
  resolve(url: string | undefined): void
  settled: boolean
  timedOut: boolean
  timer: ReturnType<typeof setTimeout>
}

export const MATRIX_DRIVE_AUTOMATIC_SIGN_IN_MS = 10 * 60_000

/** Display label for a Drive folder: `~/…` inside home, basename elsewhere. */
export function matrixDriveFolderLocation(root: string, home: string = homedir()): string {
  const relative = path.relative(home, root)

  return !relative || relative.startsWith('..') || path.isAbsolute(relative)
    ? path.basename(root)
    : '~/' + relative.split(path.sep).join('/')
}

type ConnectStage = 'hello' | 'start' | 'authorizing' | 'authorize' | 'connected'

export const MATRIX_DRIVE_SETUP_HOLD_MS = 45_000
export const MATRIX_DRIVE_SETUP_CLASSIFY_MS = 40_000
const signInWindowMs = MATRIX_DRIVE_SETUP_HOLD_MS + 180_000
export const MATRIX_DRIVE_OPEN_RECHECK_MS = 60_000
export const MATRIX_DRIVE_SETUP_RETRY_MS = [15_000, 30_000, 60_000] as const
export const MATRIX_DRIVE_RENEWAL_SETTLED_MS = 5_000
export const MATRIX_DRIVE_MAX_RECOVERY_ATTEMPTS = 5

export function matrixDriveFirstConnectProblem(
  stage: 'authorizing' | 'authorize' | 'connected',
  reachable: boolean,
  elapsedMs: number
): MatrixDriveProblem {
  if (!reachable) { return 'network' }
  if (elapsedMs >= MATRIX_DRIVE_SETUP_CLASSIFY_MS && (stage !== 'authorize' || elapsedMs <= signInWindowMs)) {
    return 'setting_up'
  }
  if (stage === 'authorizing') { return 'network' }

  return stage === 'authorize' && elapsedMs > signInWindowMs ? 'sign_in' : 'not_allowed'
}

async function probeDriveEndpoint(origin: string, pathname: string, request: typeof fetch): Promise<Response | undefined> {
  try {
    return await request(new URL(pathname, origin), {
      method: 'GET',
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal: AbortSignal.timeout(5_000)
    })
  } catch {
    return undefined
  }
}

/** Anonymous `GET /status.php` reachability probe (no credentials, no redirect). */
export async function matrixDriveReachable(origin: string, request: typeof fetch = fetch): Promise<boolean> {
  const response = await probeDriveEndpoint(origin, '/status.php', request)
  await response?.body?.cancel().catch(() => {})

  return response?.ok === true
}

/** Anonymous `GET /atum/open` probe (`{"open": true}` while allowlist is everyone). */
export async function matrixDriveOpen(origin: string, request: typeof fetch = fetch): Promise<boolean> {
  const response = await probeDriveEndpoint(origin, '/atum/open', request)

  if (!response?.ok) {
    await response?.body?.cancel().catch(() => {})

    return false
  }

  try {
    return ((await response.json()) as { open?: unknown })?.open === true
  } catch {
    return false
  }
}

type AutomaticStop = 'off' | 'refused' | 'folder'
const automaticStopped = new Set<string>(['off', 'refused', 'folder'] satisfies AutomaticStop[])
const setupStopped = (value: string | null) => value !== 'off' && automaticStopped.has(value ?? '')

const MANIFEST_BUDGET_MS = 60_000

/** Bounded named timer registry: replaces separate `setTimeout` fields with one clear/set/unref surface. */
class BoundedTimers<K extends string> {
  private readonly active = new Map<K, ReturnType<typeof setTimeout>>()

  has(key: K): boolean {
    return this.active.has(key)
  }

  set(key: K, ms: number, fn: () => void, unref = true): void {
    this.clear(key)
    const timer = setTimeout(() => {
      this.active.delete(key)
      fn()
    }, ms)
    if (unref) { timer.unref?.() }
    this.active.set(key, timer)
  }

  clear(key: K): void {
    const timer = this.active.get(key)
    if (timer) {
      clearTimeout(timer)
      this.active.delete(key)
    }
  }
}

async function pathMissing(target: string): Promise<boolean> {
  try {
    await lstat(target)

    return false
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT'
  }
}

async function isPlainRealDirAsync(dir: string): Promise<boolean> {
  try {
    const [stat, real] = await Promise.all([lstat(dir), realpath(dir)])

    return stat.isDirectory() && !stat.isSymbolicLink() && real === dir
  } catch {
    return false
  }
}

function matchesBindingDirectory(binding: Binding): boolean {
  const stat = lstatSync(binding.root)

  return (
    !stat.isSymbolicLink() &&
    stat.isDirectory() &&
    stat.dev === binding.dev &&
    stat.ino === binding.ino &&
    realpathSync(binding.root) === binding.root
  )
}

async function matchesBindingDirectoryAsync(binding: Binding): Promise<boolean> {
  const [stat, real] = await Promise.all([lstat(binding.root), realpath(binding.root)])

  return (
    !stat.isSymbolicLink() &&
    stat.isDirectory() &&
    stat.dev === binding.dev &&
    stat.ino === binding.ino &&
    real === binding.root
  )
}

function isValidHelloFrame(message: Record<string, unknown>, issuer: string, origin: string): boolean {
  return (
    message.kind === 'hello' &&
    message.protocol === 1 &&
    message.issuer === issuer &&
    typeof message.origin === 'string' &&
    message.origin.replace(/\/$/, '') === origin
  )
}

function raceWithTimeout<T>(pending: Promise<T>, ms: number, fallback: T): Promise<T> {
  return raceWithTimeoutNative(pending, ms, fallback)
}

interface Owner {
  issuer: string
  subject: string
  generation: number
}
interface Binding {
  root: string
  dev: number
  ino: number
}
// Limit queued filesystem operations so a superseded listing can yield to the next one.
const LIST_STAT_BATCH = 16

interface Row {
  path: string
  kind: 'file' | 'folder'
  dev: number
  ino: number
}
interface PreviewLease {
  row: Row
  kind: MatrixDrivePreview['kind']
}
type MetadataMode = 'read' | 'replace' | 'create'
interface MetadataResult {
  resource: {
    storage: string
    space: string
    opaque: string
  }
  etag?: string
  size?: number
}
interface PendingMetadata {
  validating?: boolean
  resolve: (result: MetadataResult) => void
  reject: () => void
  timer: ReturnType<typeof setTimeout>
  revision: number
  process: ChildProcessWithoutNullStreams
  /** The view row's ID, or null for a root-relative path from {@link MatrixDrive.manifestFor}. */
  id: string | null
  mode: MetadataMode
  row: Row
  root: Binding
  personalSpace: string
}

const maxTaskFileBytes = 5 * 1024 * 1024
const maxPreviewImageBytes = 16 * 1024 * 1024
const maxPreviewTextBytes = 512 * 1024

/** `root()` refusing a saved root whose approved identity or owner marker no longer holds. */
function isRootChanged(error: unknown): boolean {
  return error instanceof Error && error.message === 'matrix_drive_root_changed'
}

function printable(value: unknown, maximum: number): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= maximum &&
    [...value].every(character => character.charCodeAt(0) >= 0x21 && character.charCodeAt(0) <= 0x7e)
  )
}

const states = new Set<MatrixDriveState>([
  'disconnected',
  'authorizing',
  'connecting',
  'syncing',
  'ready',
  'offline',
  'paused',
  'reauthenticate',
  'error',
  'cleanup_failed'
])

/** One owner's native sync process and local directory. No renderer-selected paths. */
export class MatrixDrive {
  private owner: Owner | null = null
  private key = ''
  private revision = 0
  private recoveryDue = false
  private recoveryAt = 0
  private recoveryAttempts = 0

  private state: MatrixDriveState = 'disconnected'
  private offlineSince?: number
  private readonly timers = new BoundedTimers<'offline' | 'setup' | 'autoRetry' | 'progress'>()
  private problem?: MatrixDriveProblem
  private binding?: Binding
  private openFolder = ''
  private folderToken = randomUUID()

  private get folder(): string {
    return this.openFolder
  }

  private set folder(folder: string) {
    if (folder !== this.openFolder) {
      this.openFolder = folder
      this.folderToken = randomUUID()
    }
  }
  private rows = new Map<string, Row>()
  private searchRows = new Map<string, Row>()
  private searchRequest?: { id: string; controller: AbortController }
  private searchResult?: MatrixDriveView['searchResult']
  private fileStatuses = new Map<string, NonNullable<MatrixDriveRow['syncStatus']>>()
  private previews = new Map<string, PreviewLease>()
  private process?: ChildProcessWithoutNullStreams
  private taskFiles = false
  private metadataPending = new Map<string, PendingMetadata>()
  private metadataPreparing = new Map<() => void, ChildProcessWithoutNullStreams>()
  private view: MatrixDriveView = { state: 'disconnected', revision: 0, rows: [], canGoBack: false, truncated: false }
  private busy = false
  private listing = 0
  private cleanup: Promise<boolean> = Promise.resolve(true)
  private pendingTransition: Promise<void> = Promise.resolve()
  private autoChecking?: { key: string; revision: number }
  private disconnecting?: Promise<MatrixDriveView>
  private disconnectBeganChanged = false
  private setupRetries = 0
  private diagnosis = 0
  private autoDecided = ''
  private chained?: ChainedAuthorization
  private disposed = false
  private autoWaiting = { key: '', until: 0 }
  private signInUrl?: string
  private credential?: { accessToken: string; expiresAt?: number }
  private rootRebinds = 0
  private signInHeld = false
  private unattended = false
  private lastSyncAt?: number
  private acceptedFeatures: MatrixDriveEngineFeature[] = []
  private facts: {
    progress?: MatrixDriveProgress
    sync?: MatrixDriveSync
    quota?: MatrixDriveQuota
    exclusions?: string[]
    localOnly?: ReturnType<typeof createDriveLocalOnlyMatcher>
  } = {}
  private displayedProgress?: MatrixDriveProgress
  private progressPublishedAt = Number.NEGATIVE_INFINITY
  private issueIds = new Map<MatrixDriveIssue['code'], string>()

  private engine?: MatrixDriveEngine
  private readonly engineReady?: Promise<void>
  private pendingAutoConnect = false

  constructor(
    private readonly options: {
      owner(): Owner | null
      engine?: MatrixDriveEngine
      enginePromise?: Promise<MatrixDriveEngine | undefined>
      store: Pick<EncryptedStore, 'getItem' | 'setItem'>
      userData: string
      chooseFolder(): Promise<string | undefined>
      chooseUpload?(kind: 'files' | 'folder'): Promise<string[] | undefined>
      defaultFolder?: string
      reachable?(): Promise<boolean>
      open?(): Promise<boolean>
      openExternal(url: string): Promise<unknown>
      returned?(): void
      credential?(
        refused: string | undefined,
        owner?: { issuer: string; subject: string }
      ): Promise<{ accessToken: string; expiresAt?: number } | null>
      openPath(file: string): Promise<string>
      shareFolder?(folder: string): void
      python?(): string | undefined
      closeNativePreview?(token: string): void
      changed(view: MatrixDriveView): void
      spawn?: typeof spawnMatrixDriveEngine
      log?(line: string): void
    }
  ) {
    this.engine = options.engine

    if (!this.engine && options.enginePromise) {
      this.engineReady = options.enginePromise.then(engine => {
        if (this.disposed || !engine) {return}
        this.engine = engine

        if (this.owner && this.state === 'unavailable' && this.current(this.revision)) {
          this.state = 'disconnected'
          this.finishActivation()
          if (this.pendingAutoConnect) {
            this.pendingAutoConnect = false
            this.autoConnect()
          }
        }
      }).catch(() => {
        this.log('engine activation failed')
      })
    }
  }

  private log(line: string): void {
    this.options.log?.(`[Matrix] drive ${line}`)
  }

  private identity(): { issuer: string; subject: string; origin: string } {
    return { issuer: this.owner!.issuer, subject: this.owner!.subject, origin: this.engine!.origin }
  }

  private trackTransition(task: () => Promise<void>): Promise<void> {
    const next = this.pendingTransition.then(task, task).catch(() => {})
    this.pendingTransition = next

    return next
  }

  /** Async marker open for IPC and lifecycle hot paths. */
  private async openBindingMarkerAsync(root: string): Promise<FileHandle | null> {
    const file = path.join(root, '.atum-drive-binding.json')
    const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)

    try {
      if ((await handle.stat()).isFile()) {
        return handle
      }
    } catch {
      // Treated as not a regular file below.
    }

    await handle.close().catch(() => {})

    return null
  }

  private async hasSavedBindingMarkerAsync(): Promise<boolean> {
    if (!this.binding || !this.owner || !this.engine) {
      return false
    }

    try {
      await this.bindingSpaceAsync(this.binding, this.owner)

      return true
    } catch {
      return false
    }
  }

  /** Synchronous marker open used only by synchronous `bindingSpace` / `importTarget` guards. */
  private openBindingMarkerSync(root: string): number | null {
    const file = path.join(root, '.atum-drive-binding.json')

    if (!lstatSync(file).isFile()) {
      return null
    }

    const handle = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)

    try {
      if (fstatSync(handle).isFile()) {
        return handle
      }
    } catch {
      // Treated as not a regular file below.
    }

    closeSync(handle)

    return null
  }

  private hasSavedBindingMarkerSync(): boolean {
    if (!this.binding || !this.owner || !this.engine) {
      return false
    }

    try {
      this.bindingSpace(this.binding, this.owner)

      return true
    } catch {
      return false
    }
  }

  /** Why the saved folder can't become a new Drive folder; undefined when it still can. */
  private async savedFolderProblem(): Promise<MatrixDriveProblem | undefined> {
    try {
      const root = await this.rootAsync(false)

      return await matrixDriveFolderProblem(root, this.identity())
    } catch {
      return 'folder_unavailable'
    }
  }

  private async savedFolderEnrolled(): Promise<boolean> {
    return Boolean(this.binding && (await matrixDriveRootEnrolled(this.binding.root, this.identity())))
  }

  /** A valid owner marker at the saved path never overrides the filesystem identity the person
   * approved. A replacement carrying a copied marker waits for explicit re-selection instead. */
  private async savedFolderIdentityChanged(): Promise<boolean> {
    if (!this.binding || !this.owner || !this.engine) {
      return false
    }

    try {
      await this.rootAsync(false)

      return false
    } catch {
      return await this.savedFolderEnrolled()
    }
  }

  private async savedRootChangeAsync(revision = this.revision): Promise<'identity' | 'missing' | 'marker' | undefined> {
    const { binding, owner } = this

    if (!binding || !owner || !this.engine || !this.current(revision)) { return undefined }

    try {
      await lstat(binding.root)
    } catch {
      return 'missing'
    }

    if (!this.current(revision) || this.binding !== binding || this.owner !== owner) { return undefined }

    try {
      if (!(await matchesBindingDirectoryAsync(binding))) { return 'identity' }
    } catch {
      return 'missing'
    }

    if (!this.current(revision) || this.binding !== binding || this.owner !== owner) { return undefined }

    try {
      await this.bindingSpaceAsync(binding, owner)
    } catch {
      return 'marker'
    }

    return undefined
  }

  private savedRootChange(): 'identity' | 'missing' | 'marker' | undefined {
    const { binding, owner } = this

    if (!binding || !owner || !this.engine) { return undefined }

    try {
      lstatSync(binding.root)
    } catch {
      return 'missing'
    }

    try {
      if (!matchesBindingDirectory(binding)) { return 'identity' }
    } catch {
      return 'missing'
    }

    try {
      this.bindingSpace(binding, owner)
    } catch {
      return 'marker'
    }

    return undefined
  }

  private savedRootChanged(): boolean {
    const change = this.savedRootChange()

    return change === 'marker' ? !this.onlyMarkerMissing() : change === 'identity' || change === 'missing'
  }

  private async rebindOwnDefaultFolder(revision = this.revision): Promise<boolean> {
    const binding = this.binding
    const folder = this.options.defaultFolder

    if (
      !binding || !folder || this.rootRebinds > 0 ||
      binding.root !== path.resolve(folder) || (await this.savedRootChangeAsync(revision)) !== 'identity' ||
      !this.current(revision) || this.binding !== binding
    ) {
      return false
    }

    const directory = await matrixDriveResolveDirectory(folder)

    if (!this.current(revision) || !directory || directory.root !== binding.root || this.binding !== binding) {
      return false
    }

    this.binding = { root: directory.root, dev: directory.dev, ino: directory.ino }
    this.rootRebinds += 1
    this.options.store.setItem('drive-root:' + this.key, JSON.stringify(this.binding))

    return true
  }

  private connectInBackground(mode: ConnectMode, revision: number): void {
    void this.connect(mode).catch(() => {
      if (this.current(revision)) {
        this.state = 'error'
        this.publish()
      }
    })
  }

  private detachEngine(child = this.process): ChildProcessWithoutNullStreams | undefined {
    this.cancelMetadata(child)
    this.process = undefined
    this.taskFiles = false

    return child
  }

  private reconnectAfterRebind(): void {
    const revision = this.revision
    queueMicrotask(() => {
      if (this.current(revision) && !this.busy && !this.disconnecting && this.state === 'disconnected' && !this.problem) {
        this.connectInBackground('automatic', revision)
      }
    })
  }

  private canAutoRebindDefault(change: 'identity' | 'missing' | 'marker' | undefined): boolean {
    const binding = this.binding
    const folder = this.options.defaultFolder

    return Boolean(
      change === 'identity' &&
      binding &&
      folder &&
      this.rootRebinds === 0 &&
      binding.root === path.resolve(folder)
    )
  }

  private beginFolderRecovery(): void {
    this.clearLocalBrowseState()
    this.clearFacts()
    const child = this.detachEngine()
    this.state = 'disconnected'
    child?.kill('SIGTERM')
  }

  private finishFolderRecovery(
    source: 'launch' | 'connect' | 'runtime',
    change: 'identity' | 'missing' | 'marker' | undefined,
    rebound: boolean,
    alreadyBegun = false
  ): boolean {
    const first = !rebound && this.problem !== 'folder_changed'
    if (!alreadyBegun) {
      this.beginFolderRecovery()
    }

    if (rebound) {
      this.problem = undefined
      this.log(`saved default folder rebound automatically source=${source} reason=${change}`)
    } else {
      this.problem = 'folder_changed'
      if (first) {
        this.log(`saved folder changed source=${source}; waiting for the person reason=${change ?? 'unknown'}`)
      }
    }

    if (rebound && source === 'runtime') { this.reconnectAfterRebind() }

    return rebound
  }

  private async waitForFolderRecovery(
    source: 'launch' | 'connect' | 'runtime',
    revision = this.revision,
    alreadyBegun = false
  ): Promise<boolean> {
    const change = await this.savedRootChangeAsync(revision)

    if (!this.current(revision)) {
      return false
    }

    if (!this.canAutoRebindDefault(change)) {
      return this.finishFolderRecovery(source, change, false, alreadyBegun)
    }

    if (!alreadyBegun) {
      this.beginFolderRecovery()
    }

    const rebound = await this.rebindOwnDefaultFolder(revision)

    if (!this.current(revision)) {
      return false
    }

    return this.finishFolderRecovery(source, change, rebound, true)
  }

  private async refuseFolderAsync(
    problem: MatrixDriveProblem,
    source: 'picker' | 'default' | 'saved' | 'engine',
    revision = this.revision
  ): Promise<MatrixDriveView> {
    if (source !== 'picker') {
      await this.forgetSavedFolderAsync(revision)

      if (!this.current(revision)) { return this.view }
    }

    this.folder = ''
    this.problem = problem
    this.state = 'disconnected'
    this.log(`folder refused problem=${problem} source=${source}`)

    return this.publish()
  }

  private async forgetSavedFolderAsync(revision = this.revision): Promise<void> {
    if (!this.binding) { return }

    const key = this.key
    const configDir = path.join(this.options.userData, 'drive-engine', key)
    let needsCleanup: boolean
    try {
      needsCleanup = (await readdir(configDir)).length > 0
    } catch (error) {
      needsCleanup = (error as NodeJS.ErrnoException).code !== 'ENOENT'
    }

    if (!this.current(revision)) { return }
    // Never release the saved root before its engine cleanup obligation is recorded.
    if (needsCleanup) { this.options.store.setItem('drive-cleanup:' + key, 'pending') }
    this.clearLocalBrowseState()
    this.binding = undefined
    this.clearFacts()
    this.options.store.setItem('drive-root:' + key, '')
    this.options.store.setItem('drive-enabled:' + key, '')
  }

  activate(active = true): void {
    if (this.disposed) { return }

    const next = active ? this.options.owner() : null
    const key = next ? createHash('sha256').update(JSON.stringify([next.issuer, next.subject])).digest('hex') : ''

    if (key === this.key && next?.generation === this.owner?.generation) { return }
    if (key && key === this.key && next && this.owner) { this.owner = next; return }

    if (this.chained) { this.settleChained(this.chained) }

    this.revision++
    this.autoDecided = ''
    this.rootRebinds = 0
    this.stopSetupRetry()
    this.setupRetries = 0
    this.recoveryAttempts = 0
    const previousOwner = this.owner
    const previousKey = this.key
    const child = this.detachEngine()

    if (previousOwner && previousKey) {
      const stopped = child
        ? new Promise<void>(resolve => {
            const timer = setTimeout(() => { child.kill('SIGKILL'); resolve() }, 12_000).unref()
            child.once('close', () => { clearTimeout(timer); resolve() })
            child.kill('SIGTERM')
          })
        : Promise.resolve()

      const needsCleanup =
        child ||
        this.options.store.getItem('drive-enabled:' + previousKey) ||
        this.options.store.getItem('drive-cleanup:' + previousKey)

      if (!this.disconnecting && needsCleanup) {
        this.options.store.setItem('drive-enabled:' + previousKey, '')
        this.options.store.setItem('drive-cleanup:' + previousKey, 'pending')
        this.cleanup = this.cleanup
          .then(async () => {
            await stopped
            const clean = await this.forgetStored(previousOwner, previousKey)
            if (clean) { this.options.store.setItem('drive-cleanup:' + previousKey, '') }

            return clean
          })
          .catch(() => false)
      } else {
        this.cleanup = this.cleanup.then(async clean => { await stopped; return clean })
      }
    }

    this.owner = next
    this.key = key
    this.pendingAutoConnect = false
    this.clearLocalBrowseState()
    this.binding = undefined
    this.problem = undefined
    this.signInUrl = undefined
    this.signInHeld = false
    this.clearFacts()
    this.lastSyncAt = undefined
    this.state = this.engine && next ? 'disconnected' : 'unavailable'

    if (key) {
      try {
        const raw = this.options.store.getItem('drive-root:' + key)

        if (raw) {
          const binding = JSON.parse(raw) as Binding

          if (
            typeof binding.root !== 'string' ||
            !path.isAbsolute(binding.root) ||
            !Number.isSafeInteger(binding.dev) ||
            !Number.isSafeInteger(binding.ino)
          ) {
            throw new Error()
          }

          this.binding = binding
        }
      } catch {
        this.state = 'error'
      }
    }

    this.finishActivation()
  }

  private finishActivation(): void {
    const key = this.key
    const revision = this.revision

    const scheduleLaunchConnect = () => {
      if (
        this.binding &&
        this.engine &&
        this.state !== 'error' &&
        !this.problem &&
        this.options.store.getItem('drive-enabled:' + key) === 'yes'
      ) {
        queueMicrotask(() => {
          if (this.current(revision) && !this.busy && !this.disconnecting && this.state === 'disconnected') {
            this.connectInBackground('launch', revision)
          }
        })
      }
    }

    if (!key || !this.engine) {
      this.publish()

      return
    }

    const needsUnusedCleanup = Boolean(this.binding && this.options.store.getItem('drive-enabled:' + key) !== 'yes')
    let needsIdentityCheck = false

    if (this.binding) {
      try {
        this.root(false)
      } catch {
        needsIdentityCheck = true
      }
    }

    if (!needsUnusedCleanup && !needsIdentityCheck) {
      this.restoreAutomaticStop()
      this.publish()
      scheduleLaunchConnect()

      return
    }

    this.restoreAutomaticStop()
    this.publish()

    void this.trackTransition(async () => {
      if (!this.current(revision) || this.key !== key || !this.engine) {
        return
      }

      // A first run that ended (a quit, a crash) before Drive set the folder up leaves nothing
      // bound: nothing reconnects into it, and an empty ~/Atum/Drive is not left behind.
      if (this.binding && this.options.store.getItem('drive-enabled:' + key) !== 'yes') {
        await this.releaseUnusedDefault(revision)
      }

      if (!this.current(revision) || this.key !== key || !this.engine) {
        return
      }

      if (this.binding && (await this.savedFolderIdentityChanged())) {
        if (!this.current(revision)) {
          return
        }

        await this.waitForFolderRecovery('launch', revision)
      }

      if (!this.current(revision) || this.key !== key || !this.engine) {
        return
      }

      this.restoreAutomaticStop()
      this.publish()
      scheduleLaunchConnect()
    })
  }

  private canAutoStart(key: string, respectOff: boolean): boolean {
    const auto = this.options.store.getItem('drive-auto:' + key)

    return Boolean(
      key &&
      !this.disposed &&
      this.autoDecided !== key &&
      this.owner &&
      this.engine &&
      this.options.defaultFolder &&
      !this.busy &&
      !this.disconnecting &&
      this.state === 'disconnected' &&
      !this.problem &&
      !(respectOff ? automaticStopped.has(auto ?? '') : setupStopped(auto)) &&
      this.options.store.getItem('drive-enabled:' + key) !== 'yes'
    )
  }

  autoConnect(): void {
    this.activate()
    const key = this.key

    if (!this.engine && this.options.enginePromise && key && !this.disposed && this.owner) {
      this.pendingAutoConnect = true

      return
    }

    if (!key || this.disposed || this.autoDecided === key || !this.owner || !this.engine || !this.options.defaultFolder ||
      this.busy || this.disconnecting || this.state !== 'disconnected' || this.problem) {
      return
    }

    if (setupStopped(this.options.store.getItem('drive-auto:' + key)) || this.options.store.getItem('drive-enabled:' + key) === 'yes') {
      this.autoDecided = key

      return
    }

    const revision = this.revision
    if (this.autoChecking?.key === key && this.autoChecking.revision === revision) {
      return
    }

    const start = (why: string) => {
      this.autoDecided = key
      this.timers.clear('autoRetry')
      this.log(`connect started automatically: ${why}`)
      this.connectInBackground('automatic', revision)
    }

    this.autoChecking = { key, revision }

    void (async () => {
      try {
        await this.pendingTransition

        if (!this.current(revision) || !this.canAutoStart(key, false)) {
          return
        }

        if (await this.enrolledHere()) {
          if (this.current(revision) && this.canAutoStart(key, false)) {
            start('set up here before')
          }

          return
        }

        if (!this.current(revision) || !this.canAutoStart(key, false)) {
          return
        }

        if (this.autoWaiting.key === key && Date.now() < this.autoWaiting.until) {
          return
        }

        this.autoWaiting = { key, until: Date.now() + MATRIX_DRIVE_OPEN_RECHECK_MS }
        const open = this.options.open ? this.options.open().catch(() => false) : Promise.resolve(true)
        const isOpen = await open

        if (!isOpen) {
          this.log("first connect waits: Drive's server has not answered yet")

          if (!this.disposed && this.autoDecided !== key) {
            this.timers.set('autoRetry', MATRIX_DRIVE_OPEN_RECHECK_MS, () => this.autoConnect())
          }

          return
        }

        if (this.current(revision) && this.canAutoStart(key, false)) {
          start('Drive is open')
        }
      } finally {
        if (this.autoChecking?.key === key && this.autoChecking.revision === revision) {
          this.autoChecking = undefined
        }
      }
    })()
  }

  async prepareChainedAuthorization(): Promise<string | undefined> {
    this.activate()
    if (!this.engine && this.engineReady) {
      const revision = this.revision
      await this.engineReady
      if (this.disposed || !this.current(revision)) { return undefined }
    }
    const key = this.key

    if (!this.options.open || !this.canAutoStart(key, true)) { return undefined }

    const revision = this.revision
    const deadline = Date.now() + MATRIX_DRIVE_CHAIN_WAIT_MS
    const open = await raceWithTimeout(this.options.open().catch(() => false), MATRIX_DRIVE_CHAIN_WAIT_MS, false)

    if (!open || !this.current(revision) || !this.canAutoStart(key, true)) { return undefined }

    this.autoDecided = key
    this.log('connect started in the sign-in trip')

    return new Promise<string | undefined>(resolve => {
      const attempt: ChainedAuthorization = {
        key,
        revision,
        resolve,
        settled: false,
        timedOut: false,
        timer: setTimeout(() => {
          if (this.chained !== attempt || attempt.settled) { return }
          attempt.timedOut = true
          this.settleChained(attempt, undefined, true)
          this.log('sign-in trip timed out; continuing automatically')
        }, Math.max(0, deadline - Date.now()))
      }

      attempt.timer.unref?.()
      this.chained = attempt

      void this.connect('chained').catch(() => {
        this.settleChained(attempt)

        if (this.current(revision)) {
          this.state = 'error'
          this.endFirstConnect()
          this.publish()
        }
      })
    })
  }

  /** Cancel only the Drive hop owned by the current account browser trip. */
  cancelChainedAuthorization(): void {
    const attempt = this.chained

    if (!attempt) {
      return
    }

    this.settleChained(attempt)
    this.autoDecided = attempt.key

    void this.disconnect()
      .then(view => {
        if (view.state === 'disconnected' && !this.disconnecting) {
          this.endFirstConnect()
          this.publish()
        }
      })
      .catch(() => {})
  }

  private settleChained(attempt: ChainedAuthorization, url?: string, keep = false): void {
    if (!attempt.settled) {
      attempt.settled = true
      clearTimeout(attempt.timer)
      attempt.resolve(url)
    }

    if (!keep && this.chained === attempt) {
      this.chained = undefined
    }
  }

  /**
   * Whether Drive was set up on this Mac for this account before: the saved folder, or
   * `~/Atum/Drive` when none is saved, carries the engine's binding for this owner and Drive. Only
   * says whether to try; the connect checks the folder again before it binds or starts anything.
   */
  private async enrolledHere(): Promise<boolean> {
    if (this.binding) {
      return this.savedFolderEnrolled()
    }

    const folder = this.options.defaultFolder

    try {
      return Boolean(
        folder &&
        path.isAbsolute(folder) &&
        !(await lstat(folder)).isSymbolicLink() &&
        (await matrixDriveRootEnrolled(await realpath(folder), this.identity()))
      )
    } catch {
      return false
    }
  }

  /** Nothing turns Drive on by itself again here until the person's own Turn on. The reason that
   * stopped it is kept beside it: it is what the status row says after a relaunch. */
  private stopAutomatic(reason: AutomaticStop): void {
    if (!this.key) {
      return
    }

    this.options.store.setItem('drive-auto:' + this.key, reason)

    if (reason !== 'off' && this.problem && (this.problem === 'not_allowed' || matrixDriveFolderIssue(this.problem))) {
      this.options.store.setItem('drive-stop:' + this.key, this.problem)
    } else {
      this.options.store.setItem('drive-stop:' + this.key, '')
    }
  }

  private clearAutomaticStop(): void {
    if (!this.key) {
      return
    }

    this.options.store.setItem('drive-auto:' + this.key, '')
    this.options.store.setItem('drive-stop:' + this.key, '')
  }

  private restoreAutomaticStop(): void {
    if (!this.key || !this.engine || this.state !== 'disconnected' || this.problem ||
      this.options.store.getItem('drive-enabled:' + this.key) === 'yes') {
      return
    }

    const stop = this.options.store.getItem('drive-auto:' + this.key)

    if (stop !== 'refused' && stop !== 'folder') { return }

    const stored = this.options.store.getItem('drive-stop:' + this.key)
    const problem: MatrixDriveProblem =
      stored === 'not_allowed' || (stored && matrixDriveFolderIssue(stored as MatrixDriveProblem))
        ? (stored as MatrixDriveProblem)
        : stop === 'refused'
          ? 'not_allowed'
          : 'folder_refused'

    this.problem = problem
    this.log(`automatic stop restored ${stop} problem=${problem}`)
  }

  private async releaseUnusedDefault(revision = this.revision, allowDisposed = false): Promise<void> {
    const binding = this.binding
    const folder = this.options.defaultFolder

    if (!binding || !folder || !path.isAbsolute(folder) || !this.owner || !this.key || !this.engine) { return }

    try {
      if (await this.savedFolderEnrolled()) { return }
      if ((!allowDisposed && !this.current(revision)) || this.binding !== binding) { return }
      const stat = await lstat(folder)
      if ((!allowDisposed && !this.current(revision)) || this.binding !== binding) { return }

      if (stat.isSymbolicLink() || !stat.isDirectory() || (await realpath(folder)) !== binding.root ||
        stat.dev !== binding.dev || stat.ino !== binding.ino) {
        return
      }

      if ((!allowDisposed && !this.current(revision)) || this.binding !== binding) { return }
      await rmdir(folder)
    } catch {
      return
    }

    if ((!allowDisposed && !this.current(revision)) || this.binding !== binding) { return }
    this.binding = undefined
    this.clearFacts()
    this.options.store.setItem('drive-root:' + this.key, '')
    this.log('default folder released')
  }

  private stopSetupRetry(): void {
    this.diagnosis++
    this.timers.clear('setup')
  }

  private current(revision: number): boolean {
    const next = this.options.owner()

    return (
      revision === this.revision &&
      Boolean(next && this.owner && next.issuer === this.owner.issuer && next.subject === this.owner.subject)
    )
  }

  private clearFacts(): void {
    this.fileStatuses.clear()
    this.timers.clear('offline')
    this.timers.clear('progress')
    this.offlineSince = undefined

    if (this.acceptedFeatures.includes('sync')) { this.lastSyncAt = undefined }

    this.acceptedFeatures = []
    this.facts = {}
    this.displayedProgress = undefined
    this.progressPublishedAt = Number.NEGATIVE_INFINITY
    this.issueIds.clear()
  }

  private publishFacts(): void {
    const view: MatrixDriveView = { ...this.view, rows: this.view.rows.map(row => this.rowFacts(row, this.rows.get(row.id))) }
    delete view.fileStatusAvailable
    delete view.searchResult
    for (const key of ['progress', 'quota', 'issues', 'factsStale', 'lastSyncAt'] as const) { delete view[key] }

    if (this.acceptedFeatures.includes('file_status')) { view.fileStatusAvailable = true }
    if (this.searchResult) {
      this.searchResult = { ...this.searchResult, rows: this.searchResult.rows.map(row => this.rowFacts(row, this.searchRows.get(row.id))) }
      view.searchResult = this.searchResult
    }
    if (this.lastSyncAt) { view.lastSyncAt = this.lastSyncAt }

    if (this.acceptedFeatures.length) {
      if (this.displayedProgress) { view.progress = structuredClone(this.displayedProgress) }
      if (this.facts.quota) { view.quota = { ...this.facts.quota } }

      const issues: MatrixDriveIssue[] = []
      const add = (code: MatrixDriveIssue['code'], count?: number) => {
        if (!this.issueIds.has(code)) { this.issueIds.set(code, randomUUID()) }
        issues.push({ id: this.issueIds.get(code)!, code, ...(count ? { count } : {}) })
      }

      if (this.facts.quota?.state === 'exceeded') { add('drive_full') }
      if (this.facts.sync?.conflicts) { add('conflicts', this.facts.sync.conflicts) }
      if (this.facts.sync?.errors) { add('errors', this.facts.sync.errors) }
      if (this.facts.sync?.excluded) { add('excluded', this.facts.sync.excluded) }
      if (this.state === 'reauthenticate') { add('signed_out') }

      view.issues = issues
      if (!this.process || !['ready', 'syncing'].includes(this.state)) { view.factsStale = true }
    }

    this.view = view
    this.options.changed(view)
  }

  private receiveFact(child: ChildProcessWithoutNullStreams, revision: number, message: Record<string, unknown>): void {
    validateMatrixDriveFrame(message, {
      phase: 'started',
      offered: this.acceptedFeatures,
      accepted: this.acceptedFeatures,
      issuer: this.owner!.issuer,
      origin: this.engine!.origin,
      previousProgress: this.facts.progress,
      lastSyncAt: this.facts.sync?.lastSyncAt
    })
    this.root()

    if (message.kind === 'progress') {
      const { active, files, bytes, etaSeconds, direction } = message as unknown as MatrixDriveProgress
      this.facts.progress = { active, files: { ...files }, bytes: { ...bytes }, etaSeconds, direction }

      const publishProgress = () => {
        this.displayedProgress = this.facts.progress
        this.progressPublishedAt = Date.now()
        this.publishFacts()
      }

      const flush = () => {
        if (!this.current(revision) || this.process !== child) { return }

        try {
          this.root()
        } catch (error) {
          if (isRootChanged(error)) {
            const change = this.savedRootChange()

            if (!this.canAutoRebindDefault(change)) {
              this.finishFolderRecovery('runtime', change, false)
              this.publish()

              return
            }

            this.beginFolderRecovery()
            this.publish()

            void this.trackTransition(async () => {
              if (!this.current(revision)) { return }
              await this.waitForFolderRecovery('runtime', revision, true)
              if (this.current(revision)) { this.publish() }
            })

            return
          }

          this.clearFacts()
          this.detachEngine(child)
          this.state = 'error'
          child.kill('SIGTERM')
          this.publish()

          return
        }

        publishProgress()
      }

      const wait = Math.max(0, 500 - (Date.now() - this.progressPublishedAt))

      if (!wait) {
        publishProgress()
      } else if (!this.timers.has('progress')) {
        this.timers.set('progress', wait, flush)
      }
    } else if (message.kind === 'sync') {
      const { lastSyncAt, conflicts, errors, excluded } = message as unknown as MatrixDriveSync
      this.facts.sync = { lastSyncAt, conflicts, errors, excluded }
      this.lastSyncAt = lastSyncAt || undefined
      this.publishFacts()
    } else if (message.kind === 'quota') {
      const { total, used, remaining, state } = message as unknown as MatrixDriveQuota
      this.facts.quota = { total, used, remaining, state }
      this.publishFacts()
    } else if (message.kind === 'exclusions') {
      this.facts.exclusions = [...(message.patterns as string[])]
      delete this.facts.localOnly
      this.publishFacts()
    } else if (message.kind === 'file_status') {
      const relative = message.path as string

      if (message.state === 'clear') {
        this.fileStatuses.delete(relative)
      } else {
        if (!this.fileStatuses.has(relative) && this.fileStatuses.size >= 20_000) {
          throw new Error('file_status_limit')
        }

        this.fileStatuses.set(relative, message.state as NonNullable<MatrixDriveRow['syncStatus']>)
      }

      this.publishFacts()
    }
  }

  /** Native import callers receive only current enrolled facts, never stale presentation data. */
  importQuota(): MatrixDriveQuota | undefined {
    return this.importTarget() && this.process && ['ready', 'syncing'].includes(this.state) && this.facts.quota
      ? { ...this.facts.quota }
      : undefined
  }

  importExclusions(): readonly string[] | undefined {
    return this.importTarget() && this.process && ['ready', 'syncing'].includes(this.state) && this.facts.exclusions
      ? [...this.facts.exclusions]
      : undefined
  }

  private publish(): MatrixDriveView {
    const localRoot = this.localBrowseRoot()

    const signIn =
      Boolean(this.signInUrl && this.process) && ['authorizing', 'connecting', 'reauthenticate'].includes(this.state)

    this.view = {
      ...this.view,
      // Raw engine state still gates imports and stale facts during the grace period.
      state: this.state === 'offline' && this.offlineSince !== undefined &&
        Date.now() - this.offlineSince < 10_000 ? 'connecting' : this.state,
      revision: this.revision,
      problem: this.problem,
      rootLabel: this.binding ? path.basename(this.binding.root) : undefined,
      rootLocation: this.binding ? matrixDriveFolderLocation(this.binding.root) : undefined,
      folderLabel: this.folder ? path.basename(this.folder) : undefined,
      folderId: localRoot ? this.folderToken : undefined,
      canGoBack: Boolean(this.folder),
      // The engine state is presentation-only here. A verified enrolled root remains a usable
      // local cache while its sync process reconnects, asks to sign in, or reports an error.
      canBrowseLocally: Boolean(localRoot),
      listingStatus: localRoot ? (this.view.listingStatus ?? 'loading') : undefined,
      listedAt: localRoot ? this.view.listedAt : undefined,
      rows: localRoot ? this.view.rows : [],
      truncated: localRoot ? this.view.truncated : false,
      waitingForBrowser: signIn && !this.signInHeld ? true : undefined,
      signInNeeded: signIn && this.signInHeld ? true : undefined,
      lastSyncAt: this.lastSyncAt
    }

    for (const key of [
      'problem',
      'rootLabel',
      'rootLocation',
      'listingStatus',
      'listedAt',
      'waitingForBrowser',
      'signInNeeded',
      'lastSyncAt'
    ] as const) {
      if (this.view[key] === undefined) {
        delete this.view[key]
      }
    }

    this.publishFacts()

    return this.view
  }

  private validateBindingMarker(marker: Record<string, unknown>, binding: Binding, owner: Owner): string {
    if (
      marker.version !== 1 ||
      marker.canonicalRoot !== binding.root ||
      marker.issuer !== owner.issuer ||
      marker.subject !== owner.subject ||
      marker.origin !== this.engine?.origin ||
      marker.journal !== '.atum-drive-journal.db' ||
      typeof marker.space !== 'string' ||
      !marker.space.includes('$')
    ) {
      throw new Error('matrix_drive_root_changed')
    }

    return marker.space
  }

  private async bindingSpaceAsync(binding: Binding, owner: Owner): Promise<string> {
    let handle: FileHandle | null

    try {
      handle = await this.openBindingMarkerAsync(binding.root)
    } catch {
      throw new Error('matrix_drive_root_changed')
    }

    if (handle === null) {
      throw new Error('matrix_drive_root_changed')
    }

    let marker: Record<string, unknown>

    try {
      const stat = await handle.stat()

      if (!stat.isFile() || stat.size > 16_384) {
        throw new Error('matrix_drive_root_changed')
      }

      const bytes = Buffer.alloc(16_385)
      const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0)

      if (bytesRead > 16_384) {
        throw new Error('matrix_drive_root_changed')
      }

      marker = JSON.parse(bytes.subarray(0, bytesRead).toString('utf8')) as Record<string, unknown>
    } finally {
      await handle.close().catch(() => {})
    }

    return this.validateBindingMarker(marker, binding, owner)
  }

  private bindingSpace(binding: Binding, owner: Owner): string {
    // A marker that is not a regular file (a FIFO, a link, a directory), or that cannot be
    // opened at all (a missing marker), is a boundary that no longer holds; it is never opened
    // loosely, so it cannot block this process.
    let handle: number | null

    try {
      handle = this.openBindingMarkerSync(binding.root)
    } catch {
      throw new Error('matrix_drive_root_changed')
    }

    if (handle === null) {
      throw new Error('matrix_drive_root_changed')
    }

    let marker: Record<string, unknown>

    try {
      const stat = fstatSync(handle)

      if (!stat.isFile() || stat.size > 16_384) {
        throw new Error('matrix_drive_root_changed')
      }

      const bytes = Buffer.alloc(16_385)
      const length = readSync(handle, bytes, 0, bytes.length, 0)

      if (length > 16_384) {
        throw new Error('matrix_drive_root_changed')
      }

      marker = JSON.parse(bytes.subarray(0, length).toString('utf8')) as Record<string, unknown>
    } finally {
      closeSync(handle)
    }

    return this.validateBindingMarker(marker, binding, owner)
  }

  private async rootAsync(enrolled = true): Promise<string> {
    const { binding, owner, revision } = this

    if (!binding || !owner || !this.current(revision)) { throw new Error('matrix_drive_unavailable') }

    if (enrolled) {
      const [matches] = await Promise.all([
        matchesBindingDirectoryAsync(binding),
        this.bindingSpaceAsync(binding, owner)
      ])

      if (!matches) { throw new Error('matrix_drive_root_changed') }
      if (!this.current(revision) || this.binding !== binding || this.owner !== owner) { throw new Error('matrix_drive_unavailable') }
    } else {
      if (!(await matchesBindingDirectoryAsync(binding))) { throw new Error('matrix_drive_root_changed') }
      if (!this.current(revision) || this.binding !== binding || this.owner !== owner) { throw new Error('matrix_drive_unavailable') }
    }

    return binding.root
  }

  private root(enrolled = true): string {
    const { binding, owner } = this

    if (!binding || !owner || !this.current(this.revision)) { throw new Error('matrix_drive_unavailable') }
    if (!matchesBindingDirectory(binding)) { throw new Error('matrix_drive_root_changed') }
    if (enrolled) { this.bindingSpace(binding, owner) }

    return binding.root
  }

  private async localBrowseRootAsync(listing?: number): Promise<string | undefined> {
    if (
      !this.binding ||
      !this.owner ||
      !['authorizing', 'connecting', 'syncing', 'ready', 'offline', 'paused', 'reauthenticate', 'error'].includes(this.state)
    ) {
      return undefined
    }

    const { revision, binding } = this
    const wasBrowsable = Boolean(this.view.canBrowseLocally || this.rows.size)

    try {
      return await this.rootAsync()
    } catch {
      if (!this.current(revision) || binding !== this.binding || (listing !== undefined && listing !== this.listing)) {
        return undefined
      }

      if (wasBrowsable && (this.view.canBrowseLocally || this.rows.size)) {
        await this.invalidateLocalRootAsync(revision, listing)
      } else if (!this.view.canBrowseLocally && !this.rows.size) {
        this.openFolder = ''
        this.folderToken = randomUUID()
      }

      return undefined
    }
  }

  private localBrowseRoot(): string | undefined {
    if (
      !this.binding ||
      !this.owner ||
      !['authorizing', 'connecting', 'syncing', 'ready', 'offline', 'paused', 'reauthenticate', 'error'].includes(this.state)
    ) {
      return undefined
    }

    try {
      return this.root()
    } catch {
      if (this.view.canBrowseLocally || this.rows.size) {
        this.invalidateLocalRoot()
      } else {
        this.openFolder = ''
        this.folderToken = randomUUID()
      }

      return undefined
    }
  }

  private clearLocalBrowseState(): void {
    this.cancelSearch()
    this.listing++
    this.openFolder = ''
    this.folderToken = randomUUID()
    this.rows.clear()
    this.closePreviews()
    this.view = { ...this.view, canBrowseLocally: false, rows: [], truncated: false, canGoBack: false }
    delete this.view.folderId
    delete this.view.folderLabel
    delete this.view.listingStatus
    delete this.view.listedAt
  }

  private async invalidateLocalRootAsync(revision: number, listing?: number): Promise<void> {
    const binding = this.binding
    const current = () => this.current(revision) && binding === this.binding && (listing === undefined || listing === this.listing)

    if (await this.onlyMarkerMissingAsync()) {
      if (!current()) { return }

      this.clearLocalBrowseState()
      this.clearFacts()
      const child = this.detachEngine()
      this.state = 'error'
      child?.kill('SIGTERM')

      return
    }

    if (!current()) { return }

    const change = await this.savedRootChangeAsync(revision)

    if (!current()) { return }

    if (!this.canAutoRebindDefault(change)) {
      this.finishFolderRecovery('runtime', change, false)

      return
    }

    this.beginFolderRecovery()
    void this.trackTransition(async () => {
      if (!this.current(revision)) { return }
      await this.waitForFolderRecovery('runtime', revision, true)
      if (this.current(revision)) { this.publish() }
    })
  }

  private invalidateLocalRoot(): void {
    if (this.onlyMarkerMissing()) {
      this.clearLocalBrowseState()
      this.clearFacts()
      const child = this.detachEngine()
      this.state = 'error'
      child?.kill('SIGTERM')

      return
    }

    const change = this.savedRootChange()

    if (!this.canAutoRebindDefault(change)) {
      this.finishFolderRecovery('runtime', change, false)

      return
    }

    // Stop the engine and drop the listing now, before the rebind is queued. Every caller publishes
    // next, and publishing looks the folder up again: left for the queued step, that second look would
    // queue a second recovery, which finds the folder already rebound and asks the person to choose.
    const revision = this.revision
    this.beginFolderRecovery()
    void this.trackTransition(async () => {
      if (!this.current(revision)) { return }
      await this.waitForFolderRecovery('runtime', revision, true)
      if (this.current(revision)) { this.publish() }
    })
  }

  /** The person picked the saved folder itself while only its owner marker is missing. */
  private async pickedSavedRootWithoutMarkerAsync(selected: string): Promise<boolean> {
    const binding = this.binding

    if (!binding || !(await this.onlyMarkerMissingAsync())) {
      return false
    }

    try {
      return (await realpath(selected)) === binding.root
    } catch {
      return false
    }
  }

  /** Async check that the saved root still has its approved identity and only its owner marker is missing. */
  private async onlyMarkerMissingAsync(): Promise<boolean> {
    const binding = this.binding

    if (!binding) {
      return false
    }

    try {
      await this.rootAsync(false)
    } catch {
      return false
    }

    try {
      await lstat(path.join(binding.root, '.atum-drive-binding.json'))

      return false
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'ENOENT'
    }
  }

  /** The saved root still has its approved identity and its owner marker simply does not exist. */
  private onlyMarkerMissing(): boolean {
    if (!this.binding) {
      return false
    }

    try {
      this.root(false)
    } catch {
      return false
    }

    try {
      lstatSync(path.join(this.binding.root, '.atum-drive-binding.json'))

      return false
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'ENOENT'
    }
  }

  private async requiredLocalBrowseRootAsync(): Promise<string> {
    const wasBrowsable = Boolean(this.view.canBrowseLocally || this.rows.size)
    const root = await this.localBrowseRootAsync()

    if (!root) {
      if (wasBrowsable) {
        this.publish()
      }

      throw new Error('matrix_drive_file_unavailable')
    }

    return root
  }

  /** Recheck the local capability at every native action. A normal withdrawn/off state simply
   * refuses; a previously valid root whose boundary changed is withdrawn by `localBrowseRoot`. */
  private requiredLocalBrowseRoot(): string {
    const wasBrowsable = Boolean(this.view.canBrowseLocally || this.rows.size)
    const root = this.localBrowseRoot()

    if (!root) {
      if (wasBrowsable) {
        this.publish()
      }

      throw new Error('matrix_drive_file_unavailable')
    }

    return root
  }

  private cancelMetadata(process?: ChildProcessWithoutNullStreams): void {
    for (const [cancel, child] of this.metadataPreparing) {
      if (!process || child === process) { cancel() }
    }

    for (const [requestId, pending] of this.metadataPending) {
      if (process && pending.process !== process) {
        continue
      }

      this.metadataPending.delete(requestId)
      clearTimeout(pending.timer)
      pending.reject()
    }
  }

  private receiveMetadata(process: ChildProcessWithoutNullStreams, message: Record<string, unknown>): boolean {
    const requestId = message.requestId

    if (!this.taskFiles || !printable(requestId, 36)) {
      return false
    }

    const pending = this.metadataPending.get(requestId)

    if (!pending || pending.process !== process || pending.validating) {
      return false
    }

    const unavailable =
      message.state === 'unavailable' &&
      Object.keys(message).length === 3 &&
      Object.keys(message).every(key => ['kind', 'requestId', 'state'].includes(key))

    const ready = message.state === 'ready'

    const expectedKeys =
      pending.mode === 'create'
        ? ['kind', 'requestId', 'state', 'resource']
        : ['kind', 'requestId', 'state', 'resource', 'etag', 'size']

    if (
      !unavailable &&
      (!ready ||
        Object.keys(message).length !== expectedKeys.length ||
        Object.keys(message).some(key => !expectedKeys.includes(key)))
    ) {
      return false
    }

    if (unavailable) {
      this.metadataPending.delete(requestId)
      clearTimeout(pending.timer)
      pending.reject()

      return true
    }

    // A reply still owns its slot and deadline while the filesystem is being checked.
    pending.validating = true
    void this.settleMetadata(requestId, pending, message)

    return true
  }

  private async settleMetadata(
    requestId: string,
    pending: PendingMetadata,
    message: Record<string, unknown>
  ): Promise<void> {
    const process = pending.process
    const stillPending = () =>
      this.metadataPending.get(requestId) === pending && this.current(pending.revision) &&
      this.process === process && this.state === 'ready' && this.taskFiles && !this.disconnecting &&
      this.options.owner()?.generation === this.owner?.generation

    try {
      if (
        !stillPending() ||
        !this.binding ||
        !this.owner
      ) {
        throw new Error()
      }

      const root = await this.requiredLocalBrowseRootAsync()

      if (
        !stillPending() ||
        !this.binding ||
        !this.owner ||
        this.binding.root !== pending.root.root ||
        this.binding.dev !== pending.root.dev ||
        this.binding.ino !== pending.root.ino ||
        (await this.bindingSpaceAsync(this.binding, this.owner)) !== pending.personalSpace
      ) {
        throw new Error()
      }

      if (!stillPending()) { throw new Error() }
      const row = pending.id === null ? await this.recheckAsync(pending.row, root) : await this.resolveAsync(pending.id)

      if (
        !stillPending() ||
        row.path !== pending.row.path ||
        row.kind !== pending.row.kind ||
        row.dev !== pending.row.dev ||
        row.ino !== pending.row.ino
      ) {
        throw new Error()
      }

      const resource = message.resource

      if (
        !resource ||
        typeof resource !== 'object' ||
        Array.isArray(resource) ||
        Object.keys(resource).length !== 3 ||
        Object.keys(resource).some(key => !['storage', 'space', 'opaque'].includes(key))
      ) {
        throw new Error()
      }

      const values = resource as Record<string, unknown>

      if (
        !printable(values.storage, 255) ||
        !printable(values.space, 255) ||
        !printable(values.opaque, 255) ||
        values.storage + '$' + values.space !== pending.personalSpace ||
        !row.path.startsWith(root + path.sep)
      ) {
        throw new Error()
      }

      if (pending.mode === 'create') {
        if (row.kind !== 'folder') {
          throw new Error()
        }

        pending.resolve({ resource: { storage: values.storage, space: values.space, opaque: values.opaque } })
      } else {
        const size = typeof message.size === 'number' ? message.size : Number.NaN

        if (
          row.kind !== 'file' ||
          !printable(message.etag, 512) ||
          !Number.isSafeInteger(size) ||
          size < 0 ||
          size > maxTaskFileBytes
        ) {
          throw new Error()
        }

        const stat = await lstat(row.path)

        if (!stillPending() || !stat.isFile() || stat.isSymbolicLink() || stat.size !== size ||
            stat.dev !== row.dev || stat.ino !== row.ino) {
          throw new Error()
        }

        pending.resolve({
          resource: { storage: values.storage, space: values.space, opaque: values.opaque },
          etag: message.etag,
          size
        })
      }
    } catch {
      pending.reject()
    } finally {
      clearTimeout(pending.timer)
      this.metadataPending.delete(requestId)
    }
  }

  /** Async verified import destination for async callers (`uploadItems`). */
  private async importTargetAsync(): Promise<{ root: string; dev: number; ino: number; ownerKey: string } | undefined> {
    this.activate()

    const { binding, owner, key, revision } = this

    if (
      this.disconnecting ||
      !binding ||
      !owner ||
      !key ||
      !['ready', 'syncing'].includes(this.state)
    ) {
      return undefined
    }

    try {
      const root = await this.requiredLocalBrowseRootAsync()

      if (
        !this.current(revision) ||
        this.disconnecting ||
        this.binding !== binding ||
        this.owner !== owner ||
        this.key !== key ||
        !['ready', 'syncing'].includes(this.state)
      ) {
        return undefined
      }

      return { root, dev: binding.dev, ino: binding.ino, ownerKey: key + ':' + owner.generation }
    } catch {
      return undefined
    }
  }

  /** Main-only verified import destination; no native path enters the renderer bridge. */
  importTarget(): { root: string; dev: number; ino: number; ownerKey: string } | undefined {
    this.activate()

    if (
      this.disconnecting ||
      !this.binding ||
      !this.owner ||
      !this.key ||
      !['ready', 'syncing'].includes(this.state)
    ) {
      return undefined
    }

    try {
      const root = this.requiredLocalBrowseRoot()

      return { root, dev: this.binding.dev, ino: this.binding.ino, ownerKey: this.key + ':' + this.owner.generation }
    } catch {
      return undefined
    }
  }

  /** Distinguish the durable enrollment from the account generation, which restarts with main. */
  workDeliverableTarget() {
    const target = this.importTarget()

    if (!target || !this.binding || !this.owner) {return undefined}

    try {
      return { ...target, bindingKey: JSON.stringify([this.key, this.bindingSpace(this.binding, this.owner)]) }
    } catch {
      return undefined
    }
  }

  async read(): Promise<MatrixDriveView> {
    this.activate()
    const revision = this.revision
    const listing = ++this.listing

    await this.pendingTransition

    if (!this.current(revision) || listing !== this.listing) {
      return this.view
    }

    const wasBrowsable = Boolean(this.view.canBrowseLocally || this.rows.size)
    const root = await this.localBrowseRootAsync(listing)

    if (!root) {
      await this.pendingTransition

      if (wasBrowsable && this.current(revision)) {
        this.publish()
      }

      return this.view
    }

    if (!this.current(revision) || listing !== this.listing) {
      return this.view
    }

    // Keep a warm directory visible while its next local scan is in flight. This is a local
    // freshness marker; it deliberately says nothing about the remote Drive state.
    this.view = { ...this.view, canBrowseLocally: true, listingStatus: 'loading' }
    this.options.changed(this.view)

    try {
      const directory = this.folder ? path.join(root, this.folder) : root
      const relativeDirectory = path.relative(root, directory)

      if ((await realpath(directory)) !== directory || !this.current(revision)) {
        throw new Error('matrix_drive_listing_unavailable')
      }

      const entries = await readdir(directory, { withFileTypes: true })
      const rows: MatrixDriveView['rows'] = []
      const handles = new Map<string, Row>()
      let partial = false

      // A bounded page, with no hidden engine journal, custody, symlink or device rows.
      const visible = entries
        .filter(entry =>
          (entry.isFile() || entry.isDirectory()) &&
          isDrivePathVisible(path.join(relativeDirectory, entry.name), entry.isDirectory())
        )
        .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))

      const page = visible.slice(0, 500)
      const previousByPath = new Map(Array.from(this.rows, ([id, row]) => [row.path, { id, row }] as const))

      for (let start = 0; start < page.length; start += LIST_STAT_BATCH) {
        if (!this.current(revision) || listing !== this.listing) {return this.view}

        const batch = page.slice(start, start + LIST_STAT_BATCH)
        const paths = batch.map(entry => path.join(directory, entry.name))
        const results = await Promise.allSettled(paths.map(file => lstat(file)))

        for (const [index, result] of results.entries()) {
          // A child may disappear or become unreadable after readdir. Preserve its siblings.
          if (result.status === 'rejected') {
            partial = true

            continue
          }

          const stat = result.value
          const file = paths[index]!

          if (
            stat.isSymbolicLink() ||
            (!stat.isFile() && !stat.isDirectory()) ||
            !isDrivePathVisible(path.relative(root, file), stat.isDirectory())
          ) {
            continue
          }

          const existing = previousByPath.get(file)
          const id = existing && existing.row.dev === stat.dev && existing.row.ino === stat.ino ? existing.id : randomUUID()
          const kind = stat.isDirectory() ? 'folder' : 'file'
          const handle = { path: file, kind, dev: stat.dev, ino: stat.ino } satisfies Row
          handles.set(id, handle)
          rows.push({ id, name: batch[index]!.name, kind, size: stat.size, modifiedAt: stat.mtimeMs })
        }
      }

      if (!this.current(revision) || listing !== this.listing) {
        return this.view
      }

      try {
        await this.rootAsync()
      } catch {
        if (!this.current(revision) || listing !== this.listing) {
          return this.view
        }

        await this.invalidateLocalRootAsync(revision, listing)
        await this.pendingTransition
        if (this.current(revision)) { this.publish() }

        return this.view
      }

      if (!this.current(revision) || listing !== this.listing) {
        return this.view
      }

      const listingRows = rows.map(row => this.rowFacts(row, handles.get(row.id)))
      this.rows = handles
      this.view = {
        ...this.view,
        canBrowseLocally: true,
        listingStatus: partial ? 'partial' : 'current',
        listedAt: Date.now(),
        rows: listingRows,
        truncated: visible.length > 500,
        folderLabel: this.folder ? path.basename(this.folder) : undefined,
        folderId: this.folderToken,
        canGoBack: Boolean(this.folder)
      }
      this.options.changed(this.view)
    } catch {
      if (this.current(revision) && listing === this.listing) {
        // A directory scan can fail while the validated root remains intact (for example a
        // disappeared current folder or a transient permissions failure). Retain the last good
        // rows and handles; actions repeat their own filesystem checks.
        try {
          await this.rootAsync()
          if (!this.current(revision) || listing !== this.listing) {
            return this.view
          }

          this.view = { ...this.view, canBrowseLocally: true, listingStatus: 'stale' }
          this.options.changed(this.view)
        } catch {
          if (!this.current(revision) || listing !== this.listing) {
            return this.view
          }

          await this.invalidateLocalRootAsync(revision, listing)
          await this.pendingTransition
          if (this.current(revision)) { this.publish() }
        }
      }
    }

    return this.view
  }

  private rowFacts(row: MatrixDriveRow, handle?: Row): MatrixDriveRow {
    const next = { ...row }
    delete next.localOnly
    delete next.syncStatus

    if (!handle || !this.binding) {
      return next
    }

    const relative = path.relative(this.binding.root, handle.path).split(path.sep).join('/')

    const localOnly = this.facts.localOnly ??= createDriveLocalOnlyMatcher(this.facts.exclusions)

    if (localOnly(relative, handle.kind === 'folder')) {
      next.localOnly = true
    }

    if (this.process && ['ready', 'syncing'].includes(this.state) && this.acceptedFeatures.includes('file_status')) {
      const status = this.fileStatuses.get(relative)

      if (status) {
        next.syncStatus = status
      }
    }

    return next
  }

  cancelSearch(requestId?: string): void {
    if (requestId !== undefined && this.searchRequest?.id !== requestId) {
      return
    }

    this.searchRequest?.controller.abort()
    this.searchRequest = undefined
    this.searchRows.clear()
    this.searchResult = undefined
    delete this.view.searchResult
  }

  async search(query: string, scope: 'drive' | 'folder', requestId: string): Promise<MatrixDriveSearchResult> {
    this.activate()
    this.cancelSearch()

    if (!['drive', 'folder'].includes(scope) || typeof requestId !== 'string' || requestId.length > 64 || !requestId.length) {
      throw new Error('matrix_drive_search_invalid')
    }

    const revision = this.revision
    const folder = this.folder
    const request = { id: requestId, controller: new AbortController() }
    this.searchRequest = request

    try {
      const root = await this.requiredLocalBrowseRootAsync()
      request.controller.signal.throwIfAborted()

      if (!this.current(revision) || this.folder !== folder || this.searchRequest !== request) {
        throw new Error('matrix_drive_file_unavailable')
      }

      const result = await searchDriveNames(root, scope === 'folder' && folder ? path.join(root, folder) : root, query, {
        signal: request.controller.signal,
        check: () => {
          if (!this.current(revision) || this.requiredLocalBrowseRoot() !== root || this.folder !== folder) {
            request.controller.abort()
          }
        }
      })

      request.controller.signal.throwIfAborted()
      await this.requiredLocalBrowseRootAsync()
      request.controller.signal.throwIfAborted()
      const handles = new Map<string, Row>()
      const rows: MatrixDriveRow[] = []

      for (const match of result.rows) {
        const kind = match.stat.isDirectory() ? 'folder' as const : 'file' as const
        const handle = { path: match.path, kind, dev: match.stat.dev, ino: match.stat.ino }

        try {
          await this.recheckAsync(handle, root)
        } catch {
          continue
        }

        const id = randomUUID()
        handles.set(id, handle)
        rows.push(this.rowFacts({
          id, name: match.name, kind, size: match.stat.size, modifiedAt: match.stat.mtimeMs, folders: match.folders
        }, handle))
      }

      request.controller.signal.throwIfAborted()
      if (!this.current(revision) || this.searchRequest !== request) {
        throw new Error('matrix_drive_file_unavailable')
      }

      this.searchRows = handles
      const answer = { revision, query, rows, truncated: result.truncated }
      this.searchResult = { ...answer, requestId }
      this.publishFacts()

      return answer
    } catch (error) {
      if (this.searchRequest === request) {
        this.cancelSearch()
      }

      throw error
    }
  }

  /** Retry only a failed transport/credential read of an already enrolled folder. Never
   * reconnect a live engine or override a folder refusal or the owner's Turn off. */
  recoverConnectivity(immediate = false): void {
    if (immediate) {
      this.recoveryAttempts = 0
    }

    if (!this.recoveryDue || this.disposed || this.busy || this.disconnecting ||
      this.state !== 'error' || !this.key ||
      this.options.store.getItem('drive-enabled:' + this.key) !== 'yes' ||
      this.recoveryAttempts >= MATRIX_DRIVE_MAX_RECOVERY_ATTEMPTS ||
      (!immediate && Date.now() < this.recoveryAt)) {return}

    const revision = this.revision
    const key = this.key

    void this.savedFolderEnrolled().then(enrolled => {
      if (!enrolled || !this.current(revision) || !this.recoveryDue || this.disposed || this.busy ||
        this.disconnecting || this.state !== 'error' || this.key !== key ||
        this.options.store.getItem('drive-enabled:' + key) !== 'yes' ||
        this.recoveryAttempts >= MATRIX_DRIVE_MAX_RECOVERY_ATTEMPTS ||
        (!immediate && Date.now() < this.recoveryAt)) {
        return
      }

      this.recoveryAttempts += 1
      this.recoveryAt = Date.now() + 15_000
      void this.connect('launch').catch(() => {})
    })
  }

  /** Turn Drive on: `~/Atum/Drive` (made when missing), never a folder picker. */
  async connect(mode: ConnectMode = 'manual'): Promise<MatrixDriveView | { cancelled: true }> {
    this.recoveryDue = false

    if (mode !== 'retry') {
      this.stopSetupRetry()
      // A retry carries on the connect it retries; any other connect says for itself.
      if (mode === 'automatic') {
        const revision = this.revision
        const enrolled = await this.savedFolderEnrolled()

        if (!this.current(revision)) {
          throw new Error('matrix_drive_cancelled')
        }

        this.unattended = enrolled
      } else {
        this.unattended = mode === 'launch'
      }
    }

    if (turnedOn(mode)) {
      this.setupRetries = 0
      if (mode !== 'launch') {
        this.recoveryAttempts = 0
      }
    }

    try {
      return await this.connectOnce(mode)
    } catch (error) {
      const code = error instanceof Error && /^matrix_drive_[a-z_]+$/.test(error.message) ? error.message : 'unexpected'

      if (code !== 'matrix_drive_cancelled') {
        this.log(`connect failed stage=prepare reason=${code}`)
      }

      throw error
    }
  }

  /** The person's "Choose another folder…": the folder picker, then the same connect. */
  chooseFolder(): Promise<MatrixDriveView | { cancelled: true }> {
    return this.connect('choose')
  }

  /**
   * The engine's sign-in page in the browser: "Open again" while Drive waits for it, or the
   * person's Sign in when a connect at launch held it back (the only way that page opens).
   */
  async reopenSignIn(): Promise<MatrixDriveView> {
    this.activate()
    const url = this.signInUrl
    const child = this.process

    if (!url || !child || !(this.view.waitingForBrowser || this.view.signInNeeded)) {
      throw new Error('matrix_drive_unavailable')
    }

    const held = this.signInHeld
    this.log(held ? 'sign-in opened in the browser by the person' : 'sign-in opened again in the browser')
    await this.options.openExternal(url)

    // From here Drive waits for the browser, as after a Turn on.
    if (held && this.signInHeld && this.process === child && this.signInUrl === url) {
      this.signInHeld = false

      return this.publish()
    }

    return this.view
  }

  /**
   * "Cancel" while Drive waits for the browser: the same as Disconnect (the engine stops and keeps
   * no account), and a `~/Atum/Drive` that Drive never set up goes again while it is still empty.
   */
  async cancelSignIn(): Promise<MatrixDriveView> {
    this.activate()

    if (!this.view.waitingForBrowser) {
      return this.view
    }

    this.log('sign-in cancelled')
    // The person's no: the browser isn't opened again at the next launch.
    this.stopAutomatic('off')
    const view = await this.disconnect()

    if (view.state !== 'disconnected' || this.disconnecting) {
      return view
    }

    await this.endFirstConnectAsync()

    return this.publish()
  }

  /**
   * The folder this connect binds when none is saved. Turn on (and the first run) use
   * `~/Atum/Drive`, made empty and private (0700) when missing; when it can't be Drive the person's
   * Turn on says why and the first run just waits. Only "Choose another folder…" opens the picker,
   * where a folder with files gets an "Atum Drive" folder inside it (`matrixDriveChosenRoot`).
   */
  private async defaultChoice(): Promise<MatrixDriveFolderChoice> {
    const folder = this.options.defaultFolder

    if (!folder || !path.isAbsolute(folder)) {
      return { problem: 'folder_unavailable' }
    }

    const prepared = await matrixDrivePrepareFolder(folder, this.identity(), { parents: true })

    if ('problem' in prepared) {
      this.log(`default folder skipped problem=${prepared.problem}`)

      return { problem: prepared.problem }
    }

    if (prepared.created) {
      this.log('default folder made')
    }

    return { root: prepared.root }
  }

  private async connectOnce(mode: ConnectMode): Promise<MatrixDriveView | { cancelled: true }> {
    this.activate()

    if (this.disposed) {
      throw new Error('matrix_drive_unavailable')
    }

    const initialRevision = this.revision
    await this.pendingTransition
    if (this.disposed) { throw new Error('matrix_drive_unavailable') }
    if (!this.current(initialRevision)) { throw new Error('matrix_drive_cancelled') }

    // Consent belongs to the owner at the click, even if bundle verification takes seconds.
    if (!this.engine && this.engineReady) {
      const revision = this.revision
      await this.engineReady
      if (this.disposed || !this.current(revision)) {throw new Error('matrix_drive_cancelled')}
    }

    // Another folder is chosen only while Drive is off: a running engine keeps its own folder.
    if (
      this.disposed ||
      !this.owner ||
      !this.engine ||
      this.busy ||
      this.disconnecting ||
      (mode === 'choose' && this.process)
    ) {
      throw new Error('matrix_drive_unavailable')
    }

    this.busy = true
    const revision = this.revision
    // The identity the engine pins in its start frame; a renewed token must still resolve to it.
    const pinnedOwner = { issuer: this.owner.issuer, subject: this.owner.subject }

    try {
      if (this.binding && (await this.savedFolderIdentityChanged())) {
        if (!this.current(revision)) {
          throw new Error('matrix_drive_cancelled')
        }

        await this.waitForFolderRecovery('connect', revision)
      }

      if (!this.current(revision)) {
        throw new Error('matrix_drive_cancelled')
      }

      const recoveringChangedFolder = this.problem === 'folder_changed'

      // A changed inode is never accepted by retrying. The person's only safe continuations are an
      // explicit picker choice (including deliberately choosing the same path again) or Disconnect.
      if (recoveringChangedFolder && mode !== 'choose') {
        return this.publish()
      }

      if (turnedOn(mode)) {
        // The person's own Turn on: Drive may turn itself on here again from now on.
        this.clearAutomaticStop()
      }

      await this.cleanup

      if (!this.current(revision)) {
        throw new Error('matrix_drive_cancelled')
      }

      let chosen: string | undefined
      let cachedSavedProblem: MatrixDriveProblem | undefined
      let checkedSavedProblem = false

      if (mode === 'choose') {
        const selected = await this.options.chooseFolder()

        if (!this.current(revision)) {
          throw new Error('matrix_drive_cancelled')
        }

        if (!selected) {
          // Nothing chosen: whatever was there before still stands.
          return { cancelled: true }
        }

        if (!path.isAbsolute(selected)) {
          throw new Error('matrix_drive_folder_invalid')
        }

        // Checked before anything is saved or started: a folder the engine would refuse is never
        // bound, and the page says what to choose instead.
        if (await this.pickedSavedRootWithoutMarkerAsync(selected) && (await this.savedFolderProblem()) === 'folder_not_empty') {
          if (!this.current(revision)) {
            throw new Error('matrix_drive_cancelled')
          }

          // The saved folder itself, holding the files Drive already syncs, with only its hidden
          // owner marker missing. The engine takes only an empty folder, so a nested "Atum Drive"
          // inside it would sync a different, empty folder while these files stayed behind. The
          // choice is refused before anything is created, and the saved folder stays as it was.
          return await this.refuseFolderAsync('folder_not_empty', 'picker', revision)
        }

        if (!this.current(revision)) {
          throw new Error('matrix_drive_cancelled')
        }

        const choice = await matrixDriveChosenRoot(selected, this.identity(), { defaultFolder: this.options.defaultFolder })

        if (!this.current(revision)) {
          throw new Error('matrix_drive_cancelled')
        }

        if ('problem' in choice) {
          if (recoveringChangedFolder) {
            // The stale binding still needs the same explicit recovery after a refused choice.
            this.log(`folder refused problem=${choice.problem} source=picker`)

            return this.publish()
          }

          return await this.refuseFolderAsync(choice.problem, 'picker', revision)
        }

        chosen = choice.root

        if (this.binding && (this.binding.root !== chosen || recoveringChangedFolder)) {
          // The old binding is released while every file stays where it is. An explicit choice of
          // the same path records its current identity; another choice moves Drive to that root.
          await this.forgetSavedFolderAsync(revision)
          this.log(
            recoveringChangedFolder
              ? 'changed saved folder explicitly rebound by the person'
              : 'saved folder replaced by a chosen folder'
          )
        }
      } else if (this.binding) {
        const markerPresent = await this.hasSavedBindingMarkerAsync()

        if (!this.current(revision)) {
          throw new Error('matrix_drive_cancelled')
        }

        if (!markerPresent) {
          cachedSavedProblem = await this.savedFolderProblem()
          checkedSavedProblem = true

          if (!this.current(revision)) {
            throw new Error('matrix_drive_cancelled')
          }

          if (cachedSavedProblem === 'folder_unavailable') {
            // A picker spelling saved by an older Mac build can differ from the engine's on-disk
            // name. Only switch away from a chosen folder when we know it is gone.
            const binding = this.binding

            if (binding.root !== this.options.defaultFolder) {
              const missing = await pathMissing(binding.root)

              if (!this.current(revision) || this.binding !== binding) { throw new Error('matrix_drive_cancelled') }

              if (!missing) {
                this.finishFolderRecovery('connect', 'identity', false)

                return this.publish()
              }
            }

            await this.forgetSavedFolderAsync(revision)
            this.log('saved folder unavailable; using the default folder')
          }
        }
      }

      if (!this.current(revision)) {
        throw new Error('matrix_drive_cancelled')
      }

      if (this.options.store.getItem('drive-cleanup:' + this.key)) {
        const cleaned = await this.forgetStored(this.owner!, this.key)

        if (!cleaned || !this.current(revision)) {
          throw new Error('matrix_drive_cleanup_pending')
        }

        this.options.store.setItem('drive-cleanup:' + this.key, '')
      }

      this.problem = undefined

      if (!this.binding) {
        let root = chosen

        if (!root) {
          const choice = await this.defaultChoice()

          if (!this.current(revision)) {
            throw new Error('matrix_drive_cancelled')
          }

          if ('problem' in choice) {
            if (mode === 'automatic' || mode === 'retry' || mode === 'chained') {
              // Nobody asked: the reason is shown as a status row with Try again, and a folder
              // with someone else's files is never taken over by a later launch either.
              this.problem = choice.problem
              this.stopAutomatic('folder')
              this.log('first connect waits for a folder')
              this.publish()

              return { cancelled: true }
            }

            return await this.refuseFolderAsync(choice.problem, 'default', revision)
          }

          root = choice.root
        }

        // The identity bound is the one of the directory that was validated: a path swapped
        // between the checks is refused, never bound with the inode it had before.
        const directory = await matrixDriveResolveDirectory(root)

        if (!this.current(revision)) {
          throw new Error('matrix_drive_cancelled')
        }

        if (directory?.root !== root) {
          return await this.refuseFolderAsync('folder_unavailable', mode === 'choose' ? 'picker' : 'default', revision)
        }

        // A rebind can happen without an account/revision change. Its old opaque handles must
        // never survive into the new root.
        this.clearLocalBrowseState()
        this.binding = { root, dev: directory.dev, ino: directory.ino }
        this.options.store.setItem('drive-root:' + this.key, JSON.stringify(this.binding))
      } else if (checkedSavedProblem || (mode === 'choose' && !(await this.hasSavedBindingMarkerAsync()))) {
        if (!this.current(revision)) {
          throw new Error('matrix_drive_cancelled')
        }

        // A folder saved by an earlier build, or one that changed since: never enrolled, so a
        // refusal frees it rather than retrying the same folder forever.
        const problem = checkedSavedProblem ? cachedSavedProblem : await this.savedFolderProblem()

        if (!this.current(revision)) {
          throw new Error('matrix_drive_cancelled')
        }

        if (problem) {
          return await this.refuseFolderAsync(problem, 'saved', revision)
        }
      }

      const configDir = path.join(this.options.userData, 'drive-engine', this.key)
      await Promise.all([
        this.rootAsync(false),
        mkdir(configDir, { recursive: true, mode: 0o700 })
      ])

      if (!this.current(revision)) {
        throw new Error('matrix_drive_cancelled')
      }

      if (this.process) {
        await this.stop(false)

        if (!this.current(revision)) {
          throw new Error('matrix_drive_cancelled')
        }
      }

      // The person's own Atum account token: the engine presents it to Drive and never runs its
      // browser sign-in. If the app owns the handoff but cannot produce a token (no account grant,
      // the platform unreachable), fail closed: Drive never falls back to a browser.
      const [credential, validConfigDir] = await Promise.all([
        this.options.credential
          ? this.options.credential(undefined).catch(() => undefined)
          : Promise.resolve(undefined),
        isPlainRealDirAsync(configDir)
      ])

      if (!this.current(revision)) {
        throw new Error('matrix_drive_cancelled')
      }

      if (this.options.credential && !credential) {
        this.recoveryDue = true
        this.problem = 'network'
        this.state = 'error'
        this.log('connect failed stage=prepare reason=matrix_drive_credential_unavailable')
        this.endFirstConnect()
        this.publish()

        return { cancelled: true }
      }

      if (!validConfigDir) { throw new Error('matrix_drive_custody_invalid') }

      const child = (this.options.spawn ?? spawnMatrixDriveEngine)(this.engine)
      this.clearFacts()
      this.process = child
      this.taskFiles = false
      this.signInUrl = undefined
      this.signInHeld = false
      this.credential = credential

      if (turnedOn(mode)) { this.options.store.setItem('drive-enabled:' + this.key, 'yes') }

      this.state = 'connecting'
      this.publish()
      void this.read()
      const reader = new MatrixDriveFrameReader()
      let hello = false
      let stage: ConnectStage = 'hello'
      const spawned = Date.now()
      let started = spawned
      let authorized: number | undefined
      let reached = false
      const sessionTimers = new BoundedTimers<'hello' | 'renewals' | 'signIn'>()
      this.log('engine started')

      const fail = (reason: string, exit?: string) => {
        if (!this.current(revision) || this.process !== child) { return }
        sessionTimers.clear('hello')
        sessionTimers.clear('renewals')
        sessionTimers.clear('signIn')
        if (this.chained?.revision === revision) { this.settleChained(this.chained) }
        this.detachEngine(child)
        child.kill('SIGTERM')
        this.explain(stage, reason, exit, authorized ?? started)
      }

      let renewing = false
      let renewals = 0
      let renewalFailures = 0

      const settleRenewals = (next: MatrixDriveState) => {
        if (next !== 'ready' && next !== 'syncing') { sessionTimers.clear('renewals'); return }
        if (sessionTimers.has('renewals') || renewals === 0) { return }

        sessionTimers.set('renewals', MATRIX_DRIVE_RENEWAL_SETTLED_MS, () => {
          if (this.process === child && (this.state === 'ready' || this.state === 'syncing')) {
            renewals = 0
            renewalFailures = 0
            this.log('credential renewal budget restored')
          }
        })
      }

      const renewCredential = async () => {
        if (!this.options.credential || renewing) { return }

        if (renewals >= 2) {
          this.log('credential renewal budget spent; stopping')
          fail(renewalFailures > 0 ? 'credential_unavailable' : 'credential_refused')

          return
        }

        renewing = true
        renewals += 1

        try {
          const next = await this.options.credential(this.credential?.accessToken, pinnedOwner).catch(() => undefined)
          if (!this.current(revision) || this.process !== child) { return }

          if (!next) {
            renewalFailures += 1
            if (renewalFailures >= 2) { fail('credential_unavailable') }
            else { this.log('credential renewal unavailable; waiting for the next request') }

            return
          }

          renewalFailures = 0
          sessionTimers.clear('renewals')
          const rotated = next.accessToken !== this.credential?.accessToken
          this.credential = next
          child.stdin.write(
            JSON.stringify({
              kind: 'credential',
              accessToken: next.accessToken,
              ...(next.expiresAt !== undefined ? { expiresAt: next.expiresAt } : {})
            }) + '\n'
          )
          settleRenewals(this.state)
          this.log(rotated ? 'credential renewed' : 'credential handed over unchanged')
        } finally {
          renewing = false
        }
      }

      child.stderr.resume()
      child.on('error', (error: NodeJS.ErrnoException) =>
        fail('spawn_failed', /^E[A-Z]+$/.test(error?.code ?? '') ? `code=${error.code}` : undefined)
      )
      child.stdin.on('error', () => fail('io'))
      child.stdout.on('error', () => fail('io'))
      child.stderr.on('error', () => fail('io'))
      child.on('close', (code: number | null, signal: NodeJS.Signals | null) => {
        if (!this.current(revision) || this.process !== child) { return }
        if (this.chained?.revision === revision) { this.settleChained(this.chained) }
        sessionTimers.clear('hello')
        sessionTimers.clear('renewals')
        sessionTimers.clear('signIn')
        this.detachEngine(child)

        if (this.state !== 'disconnected' && this.state !== 'cleanup_failed') {
          this.explain(stage, 'exit', signal ? `signal=${signal}` : `code=${code}`, authorized ?? started)

          return
        }

        this.publish()
      })

      sessionTimers.set('hello', 10_000, () => { if (!hello) { fail('hello_timeout') } })

      child.stdout.on('data', (chunk: Buffer) => {
        if (!this.current(revision) || this.process !== child) { return }

        try {
          for (const message of reader.push(chunk)) {
            if (!this.current(revision) || this.process !== child) { return }

            if (!hello && isValidHelloFrame(message, this.owner!.issuer, this.engine!.origin)) {
              validateMatrixDriveFrame(message, {
                phase: 'awaiting_hello',
                offered: [],
                accepted: [],
                issuer: this.owner!.issuer,
                origin: this.engine!.origin
              })

              const offered = Object.hasOwn(message, 'features')
                ? matrixDriveFrameFeatures(message.features)
                : undefined

              this.acceptedFeatures =
                offered?.filter(feature =>
                  MATRIX_DRIVE_FACT_FEATURES.includes(feature as (typeof MATRIX_DRIVE_FACT_FEATURES)[number])
                ) ?? []

              if (this.acceptedFeatures.includes('sync')) { this.lastSyncAt = undefined }

              hello = true
              this.taskFiles = message.taskFiles === true
              sessionTimers.clear('hello')
              this.log(`engine answered ms=${Date.now() - spawned}`)
              stage = 'start'
              started = Date.now()
              child.stdin.write(
                JSON.stringify({
                  kind: 'start',
                  issuer: this.owner!.issuer,
                  subject: this.owner!.subject,
                  root: this.root(false),
                  configDir,
                  ...(this.credential
                    ? {
                        credential: {
                          accessToken: this.credential.accessToken,
                          ...(this.credential.expiresAt !== undefined ? { expiresAt: this.credential.expiresAt } : {})
                        }
                      }
                    : {}),
                  ...(mode === 'chained' ? { chained: true } : {}),
                  ...(offered ? { features: this.acceptedFeatures } : {})
                }) + '\n'
              )
            } else if (hello && message.kind === 'hello') {
              throw new Error('protocol')
            } else if (!hello) {
              throw new Error(message.kind === 'hello' ? 'hello_mismatch' : 'protocol')
            } else if (
              MATRIX_DRIVE_FACT_FEATURES.includes(message.kind as (typeof MATRIX_DRIVE_FACT_FEATURES)[number])
            ) {
              this.receiveFact(child, revision, message)
            } else if (message.kind === 'credential_request') {
              if (Object.keys(message).length !== 1 || !this.credential) { throw new Error('protocol') }
              void renewCredential()
            } else if (message.kind === 'authorize' && typeof message.url === 'string') {
              const url = new URL(message.url)

              if (url.origin !== new URL(this.owner!.issuer).origin || url.protocol !== 'https:' || url.username || url.password) {
                throw new Error('authorize_invalid')
              }

              if (this.credential) { throw new Error('credential_refused') }

              const first = authorized === undefined
              const enrolled = this.hasSavedBindingMarkerSync()
              const hold =
                this.signInHeld ||
                (first &&
                  (mode === 'launch' ||
                    (mode === 'automatic' && enrolled) ||
                    (mode === 'retry' && this.unattended)))

              if (first && !hold && (mode === 'automatic' || mode === 'retry' || mode === 'chained')) {
                sessionTimers.set('signIn', MATRIX_DRIVE_AUTOMATIC_SIGN_IN_MS, () => {
                  if (stage === 'authorize' && !reached) { fail('sign_in_timeout') }
                })
              }

              stage = 'authorize'
              authorized ??= Date.now()
              this.signInUrl = url.href
              const chained = mode === 'chained' ? this.chained : undefined

              if (hold) {
                if (!this.signInHeld) {
                  this.signInHeld = true
                  this.log(
                    `sign-in needed at launch; browser waits for the person account=${enrolled ? 'kept' : 'none'}`
                  )
                }
              } else if (chained && chained.revision === revision && !chained.timedOut) {
                this.log('sign-in continued in the existing browser tab')
                this.settleChained(chained, url.href, true)
              } else {
                this.log('sign-in opened in the browser')
                void this.options.openExternal(url.href).catch(() => fail('browser'))
              }

              this.publish()
            } else if (message.kind === 'file_metadata') {
              if (!this.receiveMetadata(child, message)) { throw new Error('protocol') }
            } else if (
              message.kind === 'state' &&
              typeof message.state === 'string' &&
              states.has(message.state as MatrixDriveState)
            ) {
              const next = message.state as MatrixDriveState
              const wasConnected = stage === 'connected'
              const previousState = this.state
              const connectedState = ['connecting', 'syncing', 'ready', 'offline', 'paused'].includes(next)

              settleRenewals(next)

              if (next === 'error' && (stage !== 'connected' || !this.hasSavedBindingMarkerSync())) {
                throw new Error('engine_error')
              }

              if (next === 'authorizing') {
                if (stage === 'start') {
                  stage = 'authorizing'
                  this.log('engine looking up Drive and sign-in')
                }
              } else if (connectedState && stage !== 'connected') {
                stage = 'connected'
                reached = true
                this.log(`engine connected state=${next}`)
                this.options.store.setItem('drive-enabled:' + this.key, 'yes')
                if (this.chained?.revision === revision) { this.settleChained(this.chained) }
                if (authorized !== undefined) { this.options.returned?.() }
              }

              if (connectedState) {
                this.signInUrl = undefined
                this.signInHeld = false
              }

              if (!this.acceptedFeatures.includes('sync') && this.state === 'syncing' && next === 'ready') {
                this.lastSyncAt = Date.now()
              }

              const unchanged =
                this.state === next && !((this.view.waitingForBrowser || this.view.signInNeeded) && !this.signInUrl)

              if (next === 'offline') {
                if (this.offlineSince === undefined) {
                  this.offlineSince = Date.now()
                  this.timers.set('offline', 10_000, () => {
                    if (this.process === child && this.state === 'offline') { this.publish() }
                  })
                }
              } else {
                this.timers.clear('offline')
                this.offlineSince = undefined
              }

              this.state = next

              if (wasConnected && previousState !== next) { this.log(`engine state=${next}`) }
              if (next === 'ready' || next === 'syncing') {
                this.rootRebinds = 0
                this.recoveryAttempts = 0
              }

              if (!['ready', 'syncing'].includes(next)) {
                this.fileStatuses.clear()
                this.timers.clear('progress')
                this.displayedProgress = undefined
              }

              if (this.state !== 'ready') { this.cancelMetadata(child) }

              if (['ready', 'syncing', 'paused', 'offline'].includes(this.state)) {
                this.root()
                this.setupRetries = 0
              }

              if (!unchanged) { this.publish() }
              void this.read()
            } else {
              throw new Error('protocol')
            }
          }
        } catch (error) {
          const reason = error instanceof Error ? error.message : ''
          const legacy = ['hello_mismatch', 'authorize_invalid', 'engine_error', 'credential_refused']

          if (reason.startsWith('matrix_drive_')) { this.clearFacts() }

          fail(reason.startsWith('matrix_drive_') ? 'root_changed' : legacy.includes(reason) ? reason : 'protocol')
        }
      })

      return this.view
    } finally {
      this.busy = false
    }
  }

  private explain(stage: ConnectStage, reason: string, exit?: string, since?: number): void {
    const enrolled = this.hasSavedBindingMarkerSync()

    if (reason === 'root_changed' && (stage === 'connected' || enrolled) && this.savedRootChanged()) {
      const change = this.savedRootChange()

      if (!this.canAutoRebindDefault(change)) {
        const rebound = this.finishFolderRecovery('runtime', change, false)
        this.log(`connect failed stage=${stage} reason=${reason} problem=${rebound ? 'none' : 'folder_changed'}`)
        this.publish()

        return
      }

      const revision = this.revision
      this.beginFolderRecovery()
      void this.trackTransition(async () => {
        if (!this.current(revision)) { return }
        const rebound = await this.waitForFolderRecovery('runtime', revision, true)
        if (!this.current(revision)) { return }
        this.log(`connect failed stage=${stage} reason=${reason} problem=${rebound ? 'none' : 'folder_changed'}`)
        this.publish()
      })

      return
    }

    const failedAt = Date.now()
    const unenrolled = stage === 'start' && Boolean(this.binding) && !enrolled

    if (unenrolled) {
      const revision = this.revision
      void this.trackTransition(async () => {
        if (!this.current(revision)) { return }
        const folder = (await this.savedFolderProblem()) ?? (reason === 'engine_error' ? 'folder_refused' : undefined)
        if (!this.current(revision)) { return }
        await this.finishExplainAsync(stage, reason, exit, since, failedAt, enrolled, folder, revision)
      })

      return
    }

    this.finishExplainSync(stage, reason, exit, since, failedAt, enrolled)
  }

  private async finishExplainAsync(
    stage: ConnectStage,
    reason: string,
    exit: string | undefined,
    since: number | undefined,
    failedAt: number,
    enrolled: boolean,
    folder: MatrixDriveProblem | undefined,
    revision: number
  ): Promise<void> {
    if (folder && matrixDriveFolderIssue(folder)) {
      this.log(`connect failed stage=${stage} reason=${reason}${exit ? ' ' + exit : ''} problem=${folder}`)
      await this.refuseFolderAsync(folder, 'engine', revision)

      return
    }

    this.finishExplainSync(stage, reason, exit, since, failedAt, enrolled, folder)
  }

  private finishExplainSync(
    stage: ConnectStage,
    reason: string,
    exit: string | undefined,
    since: number | undefined,
    failedAt: number,
    enrolled: boolean,
    folder?: MatrixDriveProblem
  ): void {
    const refusedOrFailed =
      reason === 'engine_error' ||
      (reason === 'exit' && exit === 'code=0' && (stage === 'authorize' || stage === 'connected'))

    if (
      !folder && refusedOrFailed && this.options.reachable &&
      (stage === 'authorizing' || stage === 'authorize' || stage === 'connected') &&
      this.binding && !enrolled
    ) {
      this.log(`connect failed stage=${stage} reason=${reason}${exit ? ' ' + exit : ''} problem=checking`)
      this.checkFirstConnect(stage, failedAt - (since ?? failedAt))

      return
    }

    const problem: MatrixDriveProblem | undefined =
      folder ??
      (stage === 'hello' || stage === 'start' ? 'engine' : stage === 'authorizing' ? 'network' : stage === 'authorize' ? 'sign_in' : undefined)

    this.log(`connect failed stage=${stage} reason=${reason}${exit ? ' ' + exit : ''} problem=${problem ?? 'none'}`)

    this.recoveryDue =
      enrolled &&
      !folder &&
      problem !== 'sign_in' &&
      (reason === 'credential_unavailable' ||
        reason === 'io' ||
        reason === 'hello_timeout' ||
        (reason === 'exit' && stage === 'connected') ||
        reason === 'engine_error')
    this.problem = problem
    this.state = 'error'
    this.endFirstConnect()
    this.publish()
  }

  private async endFirstConnectAsync(allowDisposed = false): Promise<void> {
    if (this.binding && this.options.store.getItem('drive-enabled:' + this.key) !== 'yes') {
      await this.releaseUnusedDefault(this.revision, allowDisposed)
    }
  }

  private endFirstConnect(): void {
    if (this.binding && this.options.store.getItem('drive-enabled:' + this.key) !== 'yes') {
      const revision = this.revision
      void this.trackTransition(async () => {
        const bound = this.binding
        await this.releaseUnusedDefault(revision)

        // Callers publish straight after this returns, while the folder is still bound. Publish again
        // once it is released so the view stops naming a folder that no longer exists.
        if (this.binding !== bound && this.current(revision)) { this.publish() }
      })
    }
  }

  private checkFirstConnect(stage: 'authorizing' | 'authorize' | 'connected', elapsedMs: number): void {
    this.stopSetupRetry()
    const token = this.diagnosis
    const revision = this.revision
    const key = this.key

    this.problem = undefined
    this.state = 'connecting'
    this.publish()

    void this.options.reachable!()
      .catch(() => false)
      .then(async reachable => {
        if (token !== this.diagnosis || !this.current(revision) || this.process || this.busy || this.disconnecting) { return }

        const problem = matrixDriveFirstConnectProblem(stage, reachable, elapsedMs)
        const retry = problem === 'setting_up' ? MATRIX_DRIVE_SETUP_RETRY_MS[this.setupRetries] : undefined

        this.log(
          `drive check reachable=${reachable ? 'yes' : 'no'} after=${Math.round(elapsedMs / 1000)}s problem=${problem}` +
            (retry ? ` retry_in=${retry / 1000}s` : '')
        )

        this.problem = problem

        if (problem === 'not_allowed') {
          this.options.store.setItem('drive-enabled:' + key, '')
          this.stopAutomatic('refused')
        }

        if (retry === undefined) {
          this.state = 'error'
          await this.endFirstConnectAsync()
          if (this.current(revision)) { this.publish() }

          return
        }

        this.setupRetries++
        this.state = 'connecting'
        this.publish()
        this.timers.set('setup', retry, () => {
          if (token !== this.diagnosis || !this.current(revision) || this.process || this.busy || this.disconnecting) { return }
          this.connectInBackground('retry', revision)
        })
      })
  }

  private async stop(forget: boolean): Promise<boolean> {
    const child = this.detachEngine()

    if (!child) { return !forget }
    this.clearFacts()

    return new Promise<boolean>(resolve => {
      let acknowledged = !forget
      const reader = new MatrixDriveFrameReader()

      const receive = (chunk: Buffer) => {
        try {
          for (const message of reader.push(chunk)) {
            if (message.kind === 'state' && message.state === 'disconnected') { acknowledged = true }
          }
        } catch {
          child.kill('SIGTERM')
        }
      }

      child.stdout.on('data', receive)
      const timer = setTimeout(() => { child.kill('SIGKILL'); resolve(false) }, forget ? 45_000 : 12_000).unref()

      child.once('close', code => {
        clearTimeout(timer)
        child.stdout.removeListener('data', receive)
        resolve(acknowledged && code === 0)
      })
      child.stdin.write(JSON.stringify({ kind: forget ? 'forget' : 'stop' }) + '\n', error => {
        if (error) { child.kill('SIGTERM') }
      })
    })
  }

  private async forgetStored(owner: Owner, key: string): Promise<boolean> {
    if (!this.engine) { await this.engineReady }
    const engine = this.engine

    if (!engine) { return false }

    const configDir = path.join(this.options.userData, 'drive-engine', key)
    if (await pathMissing(configDir)) { return true }
    if (!(await isPlainRealDirAsync(configDir))) { return false }

    const child = (this.options.spawn ?? spawnMatrixDriveEngine)(engine)

    return new Promise<boolean>(resolve => {
      const reader = new MatrixDriveFrameReader()
      let hello = false
      let acknowledged = false
      const timer = setTimeout(() => { child.kill('SIGKILL'); resolve(false) }, 45_000).unref()

      child.stderr.resume()
      const failed = () => { clearTimeout(timer); child.kill('SIGTERM'); resolve(false) }

      child.on('error', failed)
      child.stdin.on('error', failed)
      child.stdout.on('error', failed)
      child.stderr.on('error', failed)
      child.on('close', code => { clearTimeout(timer); resolve(acknowledged && code === 0) })
      child.stdout.on('data', (chunk: Buffer) => {
        try {
          for (const message of reader.push(chunk)) {
            if (!hello && isValidHelloFrame(message, owner.issuer, engine.origin)) {
              validateMatrixDriveFrame(message, {
                phase: 'awaiting_hello',
                offered: [],
                accepted: [],
                issuer: owner.issuer,
                origin: engine.origin
              })
              hello = true
              child.stdin.write(JSON.stringify({ kind: 'cleanup', issuer: owner.issuer, subject: owner.subject, configDir }) + '\n')
            } else if (hello && message.kind === 'state' && message.state === 'disconnected') {
              acknowledged = true
            } else if (!hello || message.kind !== 'state') {
              child.kill('SIGTERM')
            }
          }
        } catch {
          child.kill('SIGTERM')
        }
      })
    })
  }

  /** The person's "Turn off Drive": Disconnect, and Drive stays off on this Mac (no automatic
   * connect) until their own Turn on. A sign-out disconnects without this. */
  turnOff(): Promise<MatrixDriveView> {
    this.activate()
    this.stopAutomatic('off')

    return this.disconnect(true)
  }

  /**
   * Only the person's own Turn off passes `forgetChangedFolder`: a saved folder that was replaced is
   * then released. A sign-out or a cancelled sign-in keeps the saved folder, so the next sign-in
   * asks about it again instead of silently starting on another one.
   */
  disconnect(forgetChangedFolder = false): Promise<MatrixDriveView> {
    if (this.disconnecting) {
      const running = this.disconnecting
      const key = this.key

      if (!forgetChangedFolder) {
        return running
      }

      // A disconnect (a sign-out) already started and cleared the problem; the person's Turn off
      // that arrives meanwhile still releases the folder that was waiting as changed.
      return running.then(async view => {
        if (this.disconnectBeganChanged && this.binding && this.key === key) {
          await this.forgetSavedFolderAsync(this.revision)
          this.log('changed saved folder forgotten by the person')

          return this.publish()
        }

        return view
      })
    }

    this.disconnecting = this.disconnectOnce(forgetChangedFolder).finally(() => {
      this.disconnecting = undefined
    })

    return this.disconnecting
  }

  private async disconnectOnce(forgetRequested: boolean): Promise<MatrixDriveView> {
    this.activate()
    const owner = this.owner
    const key = this.key
    const forgetChangedFolder = forgetRequested && this.problem === 'folder_changed'
    this.disconnectBeganChanged = this.problem === 'folder_changed'
    const revision = ++this.revision
    this.cancelMetadata()
    this.stopSetupRetry()
    this.setupRetries = 0
    this.recoveryAttempts = 0
    this.signInUrl = undefined
    this.clearLocalBrowseState()
    this.state = 'disconnected'
    this.problem = undefined
    this.clearFacts()

    if (forgetChangedFolder) {
      await this.forgetSavedFolderAsync(revision)
      this.log('changed saved folder forgotten by the person')
    }

    this.publish()

    if (!owner || !key) {
      await this.cleanup

      return this.view
    }

    this.options.store.setItem('drive-enabled:' + key, '')
    this.options.store.setItem('drive-cleanup:' + key, 'pending')
    await this.cleanup
    let cleaned = this.process ? await this.stop(true) : false

    // Account withdrawal may append a child-exit barrier while we await cleanup.
    await this.cleanup

    if (!cleaned) {
      cleaned = await this.forgetStored(owner, key)
    }

    if (cleaned) {
      this.options.store.setItem('drive-cleanup:' + key, '')
    }

    if (!this.current(revision)) {
      return this.view
    }

    this.state = cleaned ? 'disconnected' : 'cleanup_failed'

    return this.publish()
  }

  async dispose(): Promise<void> {
    this.disposed = true
    this.pendingAutoConnect = false
    this.closePreviews()
    this.timers.clear('autoRetry')
    if (this.chained) { this.settleChained(this.chained) }
    this.stopSetupRetry()
    await this.stop(false)
    await this.cleanup
    await this.endFirstConnectAsync(true)
  }

  private async resolveAsync(id: string): Promise<Row> {
    const revision = this.revision
    const root = await this.requiredLocalBrowseRootAsync()
    const row = await this.recheckAsync(this.rows.get(id) ?? this.searchRows.get(id), root)

    // A refresh may rebuild the same handle. The opaque id survives only for the same path and inode.
    if (!this.current(revision) || (!this.rows.has(id) && !this.searchRows.has(id))) {
      throw new Error('matrix_drive_file_unavailable')
    }

    return row
  }

  /** Async containment and inode verification for IPC hot paths. */
  private async recheckAsync(row: Row | undefined, verifiedRoot?: string): Promise<Row> {
    const { revision, binding } = this
    if (!row) {
      throw new Error('matrix_drive_file_unavailable')
    }

    try {
      const stat = await lstat(row.path)
      const root = verifiedRoot ?? (await this.requiredLocalBrowseRootAsync())

      if (
        stat.isSymbolicLink() ||
        stat.dev !== row.dev ||
        stat.ino !== row.ino ||
        (await realpath(row.path)) !== row.path ||
        !this.current(revision) || this.binding !== binding || this.options.owner()?.generation !== this.owner?.generation ||
        !row.path.startsWith(root + path.sep)
      ) {
        throw new Error('matrix_drive_file_unavailable')
      }
    } catch {
      throw new Error('matrix_drive_file_unavailable')
    }

    return row
  }

  /** The row is still the same local file or folder, inside the root, reached without a symlink. */
  private recheck(row: Row | undefined, verifiedRoot?: string): Row {
    if (!row) {
      throw new Error('matrix_drive_file_unavailable')
    }

    try {
      const stat = lstatSync(row.path)
      const root = verifiedRoot ?? this.requiredLocalBrowseRoot()

      if (
        stat.isSymbolicLink() ||
        stat.dev !== row.dev ||
        stat.ino !== row.ino ||
        realpathSync(row.path) !== row.path ||
        !row.path.startsWith(root + path.sep)
      ) {
        throw new Error('matrix_drive_file_unavailable')
      }
    } catch {
      throw new Error('matrix_drive_file_unavailable')
    }

    return row
  }

  /** Main-only remote facts for a row that has already passed local containment checks. */
  taskFilesReady(expectedRevision?: number): boolean {
    this.activate()

    if (
      !this.taskFiles ||
      this.state !== 'ready' ||
      !this.process ||
      (expectedRevision !== undefined && expectedRevision !== this.revision) ||
      !this.current(this.revision)
    ) {
      return false
    }

    try {
      this.requiredLocalBrowseRoot()

      return true
    } catch {
      return false
    }
  }

  metadata(id: string, mode: MetadataMode, expectedRevision: number): Promise<MetadataResult> {
    this.activate()

    if (
      !['read', 'replace', 'create'].includes(mode) ||
      expectedRevision !== this.revision ||
      this.state !== 'ready' ||
      !this.process ||
      !this.taskFiles ||
      this.metadataPending.size + this.metadataPreparing.size >= 4 ||
      this.disconnecting ||
      !this.binding ||
      !this.owner
    ) {
      return Promise.reject(new Error('matrix_drive_file_unavailable'))
    }

    const process = this.process
    const deadline = Date.now() + 10_000

    return new Promise<MetadataResult>((resolve, reject) => {
      let settled = false
      const finishReject = () => {
        if (settled) { return }
        settled = true
        clearTimeout(preTimer)
        this.metadataPreparing.delete(finishReject)
        reject(new Error('matrix_drive_file_unavailable'))
      }
      const preTimer = setTimeout(finishReject, 10_000).unref()
      this.metadataPreparing.set(finishReject, process)

      void (async () => {
        let row: Row
        let root: string
        let relativePath: string
        let personalSpace: string

        try {
          row = await this.resolveAsync(id)

          if (settled || (mode === 'create' && row.kind !== 'folder') || (mode !== 'create' && row.kind !== 'file')) {
            throw new Error()
          }

          if (
            expectedRevision !== this.revision ||
            this.state !== 'ready' ||
            !this.process ||
            !this.taskFiles ||
            this.disconnecting ||
            !this.binding ||
            !this.owner
          ) {
            throw new Error()
          }

          ;[root, personalSpace] = await Promise.all([
            this.rootAsync(false),
            this.bindingSpaceAsync(this.binding, this.owner)
          ])
          relativePath = path.relative(root, row.path).split(path.sep).join('/')

          if (
            settled ||
            !relativePath ||
            path.isAbsolute(relativePath) ||
            relativePath.split('/').some(part => !part || part === '.' || part === '..') ||
            expectedRevision !== this.revision ||
            this.state !== 'ready' ||
            !this.process ||
            !this.taskFiles ||
            this.process !== process || !this.current(expectedRevision) || Date.now() >= deadline ||
            this.metadataPending.size >= 4 ||
            this.disconnecting
          ) {
            throw new Error()
          }
        } catch {
          finishReject()

          return
        }

        clearTimeout(preTimer)
        this.metadataPreparing.delete(finishReject)
        this.request(id, row, mode, relativePath, personalSpace, deadline - Date.now()).then(
          value => {
            if (!settled) {
              settled = true
              resolve(value)
            }
          },
          () => finishReject()
        )
      })()
    })
  }

  /**
   * Main-only, for a cloud agent's working copies on this Mac (S1 build plan §4 WS-5; never
   * reachable from the renderer, never by a view row): the Drive root and, for files under it
   * (paths relative to the root), what the engine's journal says. A file whose local bytes match
   * its journal record (clean) gets its server resource, ETag and size; anything else — a local
   * edit not yet synced, a new file, a file over the engine's metadata limit, a symlink, an engine
   * that is not ready — gets null, so nothing treats a local version as a server version. Null
   * when Drive is not set up and enrolled on this Mac.
   */
  async manifestFor(relativePaths: readonly string[]): Promise<{ root: string; files: Map<string, MetadataResult | null> } | null> {
    this.activate()
    const revision = this.revision
    let root: string

    try {
      root = await this.rootAsync()
    } catch {
      return null
    }

    if (!this.current(revision)) {
      return null
    }

    if (!Array.isArray(relativePaths) || relativePaths.length > 5_000) {
      throw new Error('matrix_drive_file_unavailable')
    }

    const files = new Map<string, MetadataResult | null>()
    // One budget for the whole list: an engine that stops answering costs each request its 10 s
    // timeout, and 2,000 of them would hold a device turn for hours. A file asked after the budget
    // is null (no server version), which only makes an output over it a sibling.
    const deadline = Date.now() + MANIFEST_BUDGET_MS

    for (const relativePath of relativePaths) {
      if (!files.has(relativePath)) {
        // One at a time, beside the selected-file requests' bound of four.
        files.set(relativePath, Date.now() < deadline ? await this.journalFacts(root, relativePath, deadline, revision) : null)
        if (!this.current(revision)) { return null }
      }
    }

    return { root, files }
  }

  /** Main-only: the folder Drive is bound to on this account, connected or not (never a renderer path). */
  savedRoot(): string | null {
    const root = this.binding?.root

    return typeof root === 'string' && path.isAbsolute(root) ? root : null
  }

  private async journalFacts(root: string, relativePath: string, deadline: number, revision: number): Promise<MetadataResult | null> {
    if (
      typeof relativePath !== 'string' ||
      !relativePath ||
      Buffer.byteLength(relativePath, 'utf8') > 1024 ||
      [...relativePath].some(character => character.charCodeAt(0) < 0x20 || character.charCodeAt(0) === 0x7f || character === '\\') ||
      relativePath.split('/').some(part => !part || part === '.' || part === '..')
    ) {
      return null
    }

    let row: Row

    try {
      const file = path.join(root, ...relativePath.split('/'))
      const stat = await lstat(file)

      if (!stat.isFile() || stat.isSymbolicLink() || (await realpath(file)) !== file || !file.startsWith(root + path.sep)) {
        return null
      }

      row = { path: file, kind: 'file', dev: stat.dev, ino: stat.ino }
    } catch {
      return null
    }

    // The queue wait and the request both spend the caller's budget, so the list ends at it.
    for (let waited = 0; this.metadataPending.size + this.metadataPreparing.size >= 4 && waited < 10_000 && Date.now() < deadline; waited += 50) {
      await sleepUnref(50)
    }

    if (Date.now() >= deadline || !this.taskFilesReady(revision) || this.metadataPending.size + this.metadataPreparing.size >= 4 || this.disconnecting || !this.binding || !this.owner) {
      return null
    }

    try {
      const personalSpace = await this.bindingSpaceAsync(this.binding, this.owner)

      if (Date.now() >= deadline || !this.taskFilesReady(revision) || this.metadataPending.size + this.metadataPreparing.size >= 4 || this.disconnecting) {
        return null
      }

      const answer = this.request(null, row, 'read', relativePath, personalSpace)
      answer.catch(() => undefined)

      return await raceWithTimeout<MetadataResult | null>(answer, deadline - Date.now(), null)
    } catch {
      return null
    }
  }

  private request(id: string | null, row: Row, mode: MetadataMode, relativePath: string, personalSpace: string, timeoutMs = 10_000): Promise<MetadataResult> {
    const process = this.process
    const requestId = randomUUID()
    const revision = this.revision
    const binding = { ...this.binding }
    const rowBinding = { ...row }

    return new Promise<MetadataResult>((resolve, reject) => {
      const rejectUnavailable = () => reject(new Error('matrix_drive_file_unavailable'))
      const abortPending = () => {
        const pending = this.metadataPending.get(requestId)

        if (pending?.process === process) {
          this.metadataPending.delete(requestId)
          clearTimeout(pending.timer)
          pending.reject()
        }
      }

      const timer = setTimeout(abortPending, timeoutMs).unref()
      this.metadataPending.set(requestId, {
        resolve, reject: rejectUnavailable, timer, revision, process, id, mode, row: rowBinding, root: binding, personalSpace
      })

      try {
        process.stdin.write(JSON.stringify({ kind: 'file_metadata', requestId, mode, relativePath }) + '\n', error => {
          if (error) { abortPending() }
        })
      } catch {
        abortPending()
      }
    })
  }

  async enter(id: string): Promise<MatrixDriveView> {
    this.activate()
    const revision = this.revision
    const folderToken = this.folderToken
    const row = await this.resolveAsync(id)

    if (row.kind !== 'folder') {
      throw new Error('matrix_drive_file_unavailable')
    }

    const folder = path.relative(await this.requiredLocalBrowseRootAsync(), row.path)

    if (!this.current(revision) || folderToken !== this.folderToken || !isDrivePathVisible(folder, true)) {
      throw new Error('matrix_drive_file_unavailable')
    }

    this.folder = folder
    this.cancelSearch()

    return this.read()
  }

  async back(): Promise<MatrixDriveView> {
    this.activate()
    this.cancelSearch()
    this.folder = this.folder ? path.dirname(this.folder) : ''

    if (this.folder === '.') {
      this.folder = ''
    }

    return this.read()
  }

  async open(id: string): Promise<void> {
    this.activate()
    await this.openFile(await this.resolveAsync(id))
  }

  private async openFile(row: Row): Promise<void> {
    if (row.kind !== 'file') {
      throw new Error('matrix_drive_file_unavailable')
    }

    if (await this.options.openPath(row.path)) {
      throw new Error('matrix_drive_open_failed')
    }
  }

  /** Main-only. Work's verified receipt is independent of the currently displayed directory. */
  async openWorkDeliverable(relativePath: string, identity: { dev: number; ino: number }): Promise<void> {
    this.activate()
    const root = await this.requiredLocalBrowseRootAsync()
    const row: Row = { path: path.join(root, relativePath), kind: 'file', dev: identity.dev, ino: identity.ino }
    await this.openFile(await this.recheckAsync(row, root))
  }

  /** Open one bounded read-only snapshot for an opaque native row. The renderer receives no path. */
  async preview(id: string): Promise<MatrixDrivePreview> {
    this.activate()
    const binding = this.binding
    const row = this.rows.get(id) ?? this.searchRows.get(id)

    if (row?.kind !== 'file') {
      throw new Error('matrix_drive_file_unavailable')
    }

    this.closePreviews()
    const token = randomUUID()
    const revision = this.revision
    const generation = this.owner?.generation
    // Reserve before open: a second click or disposal must invalidate even an unopened file.
    this.previews.set(token, { row: { ...row }, kind: 'unsupported' })

    try {
      await this.resolveAsync(id)
      if (this.binding !== binding || !this.previews.has(token)) {
        throw new Error('matrix_drive_file_unavailable')
      }

      const result = await this.readPreview(row, token, binding)

      // Includes the final await of close(), for PDF and unsupported files as well as bytes.
      if (!this.current(revision) || this.options.owner()?.generation !== generation ||
          this.binding !== binding || !this.previews.has(token)) {
        throw new Error('matrix_drive_file_unavailable')
      }

      await this.recheckAsync(row)

      if (!this.current(revision) || this.options.owner()?.generation !== generation ||
          this.binding !== binding || !this.previews.has(token)) {
        throw new Error('matrix_drive_file_unavailable')
      }

      this.previews.set(token, { row: { ...row }, kind: result.kind })

      return result
    } catch {
      this.closePreview(token)
      throw new Error('matrix_drive_file_unavailable')
    }
  }

  private async readPreview(row: Row, token: string, binding: MatrixDrive['binding']): Promise<MatrixDrivePreview> {
    const name = path.basename(row.path)
    const openKind = consumerFileOpenKind(name)
    let handle: Awaited<ReturnType<typeof open>>

    try {
      handle = await open(row.path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
    } catch {
      throw new Error('matrix_drive_file_unavailable')
    }

    try {
      const stat = await handle.stat()

      if (!this.previews.has(token) || this.binding !== binding || !stat.isFile() || stat.dev !== row.dev || stat.ino !== row.ino) {
        throw new Error('matrix_drive_file_unavailable')
      }

      const base = { token, name, size: stat.size, modifiedAt: stat.mtimeMs }

      const kind: MatrixDrivePreview['kind'] =
        openKind === 'pdf' ? 'pdf' : openKind === 'image' ? 'image' : openKind === 'text' ? 'text' : 'unsupported'

      if (kind === 'pdf') {
        return { ...base, kind }
      }

      if (
        kind === 'unsupported' ||
        (kind === 'image' && stat.size > maxPreviewImageBytes) ||
        (kind === 'text' && stat.size > maxPreviewTextBytes)
      ) {
        return { ...base, kind: 'unsupported' }
      }

      const bytes = Buffer.alloc(stat.size)
      let offset = 0

      while (offset < bytes.length) {
        const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset)

        if (!bytesRead) {
          throw new Error('matrix_drive_file_unavailable')
        }

        offset += bytesRead
      }

      if (this.binding !== binding || !this.previews.has(token)) {
        throw new Error('matrix_drive_file_unavailable')
      }

      if (kind === 'image') {
        const mime = consumerFileImageMime(name)

        if (!mime) {
          throw new Error('matrix_drive_file_unavailable')
        }

        return { ...base, kind, dataUrl: `data:${mime};base64,${bytes.toString('base64')}` }
      }

      if (bytes.includes(0)) {
        return { ...base, kind: 'unsupported' }
      }

      try {
        return { ...base, kind, text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
      } catch {
        return { ...base, kind: 'unsupported' }
      }
    } finally {
      await handle.close().catch(() => {})
    }
  }

  /** Async main-only PDF resolver. Revalidates root custody and leased inode without blocking main. */
  async resolvePreviewAsync(token: string): Promise<string | null> {
    const preview = this.previews.get(token)
    const revision = this.revision

    if (!preview || preview.kind !== 'pdf') {
      return null
    }

    try {
      const root = await this.requiredLocalBrowseRootAsync()

      const row = await this.recheckAsync(preview.row, root)

      return this.current(revision) && this.previews.get(token) === preview ? row.path : null
    } catch {
      this.closePreview(token)

      return null
    }
  }

  /** Main-only PDF resolver. It revalidates root custody and the leased inode on every use. */
  resolvePreview(token: string): string | null {
    const preview = this.previews.get(token)

    if (!preview || preview.kind !== 'pdf') {
      return null
    }

    try {
      return this.recheck(preview.row, this.requiredLocalBrowseRoot()).path
    } catch {
      this.closePreview(token)

      return null
    }
  }

  closePreview(token: string): void {
    if (this.previews.delete(token)) {
      this.options.closeNativePreview?.(token)
    }
  }

  private closePreviews(): void {
    for (const token of [...this.previews.keys()]) {
      this.closePreview(token)
    }
  }

  /** The open folder, checked to be inside Drive's root (never a link out of it). */
  private async openFolderPath(): Promise<string> {
    const root = await this.requiredLocalBrowseRootAsync()
    const folder = path.resolve(root, this.folder)
    const [realRoot, realFolder] = await Promise.all([realpath(root), realpath(folder)])

    if (realFolder !== realRoot && !realFolder.startsWith(realRoot + path.sep)) {
      throw new Error('matrix_drive_file_unavailable')
    }

    return realFolder
  }

  /** `base`, else `base 2`, `base 3`… before the extension: never over what is there. */
  private async freeName(folder: string, base: string, extension = ''): Promise<string> {
    for (let index = 1; index < 1000; index += 1) {
      const name = `${base}${index === 1 ? '' : ` ${index}`}${extension}`

      try {
        await lstat(path.join(folder, name))
      } catch {
        return name
      }
    }

    throw new Error('matrix_drive_name_unavailable')
  }

  /** New folder / New document from Drive's plus menu (layout r2 §4), in the open folder. `name` is the
   * window's word for it ("Untitled folder"), checked to be one plain name. A document is Markdown:
   * a plain file every assistant and editor reads. */
  async create(kind: 'folder' | 'document', name: string): Promise<MatrixDriveView> {
    this.activate()

    if (!validDriveEntryName(name)) {
      throw new Error('matrix_drive_request_invalid')
    }

    const folder = await this.openFolderPath()

    if (kind === 'folder') {
      await mkdir(path.join(folder, await this.freeName(folder, name)))
    } else {
      await writeFile(path.join(folder, await this.freeName(folder, name, '.md')), '', { flag: 'wx' })
    }

    return this.read()
  }

  /** Upload files… / Upload a folder…: copies what the person picked into the open folder, never over a
   * file that is there. Drive's sync takes it from there. */
  async upload(kind: 'files' | 'folder'): Promise<MatrixDriveView | { cancelled: true }> {
    this.activate()
    const picked = await this.options.chooseUpload?.(kind)

    if (!picked?.length) {
      return { cancelled: true }
    }

    const folder = await this.openFolderPath()

    for (const source of picked) {
      const parsed = path.parse(source)
      const directory = (await lstat(source)).isDirectory()
      const target = await this.freeName(folder, directory ? parsed.base : parsed.name, directory ? '' : parsed.ext)
      await cp(source, path.join(folder, target), { recursive: true, errorOnExist: true, force: false, dereference: false })
    }

    return this.read()
  }

  /** Dropped or pasted bytes, into the open folder (by the opaque `folderId` the window was showing when
   * the drop or paste happened) or into one listed folder row (by its opaque id, as `enter`). The window
   * names items only by plain segments. Main pins the destination by identity here, and the native
   * helper writes every byte through a directory descriptor walked from the bound root without
   * following a link: each dropped folder is created fresh, an existing nested folder counts only as
   * a real folder, and every file is created exclusively under the next free name. Nothing is
   * overwritten and no write leaves the pinned folder. Drive's sync takes it from there. */
  async uploadItems(
    value: unknown,
    destination: { openFolderId: string } | { targetFolderId: string }
  ): Promise<MatrixDriveView> {
    this.activate()
    const items = parseDriveUploadItems(value)
    const python = this.options.python?.()
    const target = await this.importTargetAsync()

    if (!python || !target) {
      throw new Error('matrix_drive_file_unavailable')
    }

    const folder =
      'openFolderId' in destination
        ? await this.openFolderPin(destination.openFolderId, target.root)
        : await this.folderRowPin(destination.targetFolderId, target.root)

    const reply = await executeNativeDriveImport(
      python,
      {
        mode: 'drop-place',
        home: this.options.userData,
        target,
        drop: {
          folder: folder.parts,
          folderIdentity: folder.identity,
          items: items.map(({ pathSegments, bytes }) => ({ pathSegments, size: bytes.byteLength }))
        }
      },
      undefined,
      () => {
        const current = this.importTarget()

        return Boolean(
          current &&
            current.root === target.root &&
            current.dev === target.dev &&
            current.ino === target.ino &&
            current.ownerKey === target.ownerKey
        )
      },
      undefined,
      items.map(item => item.bytes)
    )

    if (reply.state === 'completed') {
      return this.read()
    }

    // Some of the drop may already be written: list again, then say why the rest wasn't.
    await this.read().catch(() => {})

    throw new Error(reply.state === 'changed' ? 'matrix_drive_folder_changed' : 'matrix_drive_file_unavailable')
  }

  /** The open folder, only while it is still the one the window showed at the drop or paste: a person
   * who moved to another folder meanwhile never has the files land there instead. */
  private async openFolderPin(token: string, root: string): Promise<{ parts: string[]; identity: [number, number] }> {
    if (token !== this.folderToken) {
      throw new Error('matrix_drive_folder_changed')
    }

    const folder = this.folder

    if (folder && !isDrivePathVisible(folder, true)) {
      throw new Error('matrix_drive_file_unavailable')
    }

    const stat = await lstat(path.join(root, folder))

    if (!stat.isDirectory() || token !== this.folderToken) {
      throw new Error(token !== this.folderToken ? 'matrix_drive_folder_changed' : 'matrix_drive_file_unavailable')
    }

    return { parts: folder ? folder.split(path.sep) : [], identity: [stat.dev, stat.ino] }
  }

  /** A listed folder row, by its opaque id, as `enter` resolves it: real, visible and inside Drive's root. */
  private async folderRowPin(id: string, root: string): Promise<{ parts: string[]; identity: [number, number] }> {
    const row = await this.resolveAsync(id)
    const relative = path.relative(root, row.path)

    if (row.kind !== 'folder' || !relative || !isDrivePathVisible(relative, true)) {
      throw new Error('matrix_drive_file_unavailable')
    }

    return { parts: relative.split(path.sep), identity: [row.dev, row.ino] }
  }

  /** Share from Drive's folder panel: the open folder, resolved here, handed to the system share menu. */
  async share(): Promise<void> {
    this.activate()

    if (!this.options.shareFolder) {
      throw new Error('matrix_drive_request_invalid')
    }

    this.options.shareFolder(await this.openFolderPath())
  }

  async reveal(): Promise<void> {
    this.activate()

    if (await this.options.openPath(await this.requiredLocalBrowseRootAsync())) {
      throw new Error('matrix_drive_open_failed')
    }
  }
}

/** One plain file or folder name: no separators, no dot names, no control characters, not too long. */
export function validDriveEntryName(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim() === value &&
    value.length > 0 &&
    value.length <= 80 &&
    value !== '.' &&
    value !== '..' &&
    !value.startsWith('.') &&
    ![...value].some(char => char === '/' || char === '\\' || char === ':' || char.charCodeAt(0) < 0x20)
  )
}

export function parseDriveUploadItems(value: unknown): MatrixDriveUploadItem[] {
  if (!Array.isArray(value) || value.length === 0) { throw new Error('matrix_drive_request_invalid') }
  if (value.length > MATRIX_DRIVE_UPLOAD_LIMITS.items) { throw new Error('matrix_drive_upload_too_large') }

  const files = new Set<string>()
  const folders = new Set<string>()
  const items: MatrixDriveUploadItem[] = []
  let total = 0

  for (let index = 0; index < value.length; index++) {
    if (!(index in value)) { throw new Error('matrix_drive_request_invalid') }

    const item: unknown = value[index]
    if (!item || typeof item !== 'object' || Array.isArray(item) || Object.keys(item).sort().join(',') !== 'bytes,pathSegments') {
      throw new Error('matrix_drive_request_invalid')
    }

    const { pathSegments, bytes } = item as Record<string, unknown>
    if (!Array.isArray(pathSegments) || !pathSegments.length || pathSegments.length > MATRIX_DRIVE_UPLOAD_LIMITS.depth || !(bytes instanceof Uint8Array)) {
      throw new Error('matrix_drive_request_invalid')
    }

    const segments: string[] = []
    for (let part = 0; part < pathSegments.length; part++) {
      const segment: unknown = pathSegments[part]
      if (!(part in pathSegments) || !validDriveUploadSegment(segment)) { throw new Error('matrix_drive_request_invalid') }
      segments.push(segment)
    }

    if (bytes.byteLength > MATRIX_DRIVE_UPLOAD_LIMITS.fileBytes || (total += bytes.byteLength) > MATRIX_DRIVE_UPLOAD_LIMITS.totalBytes) {
      throw new Error('matrix_drive_upload_too_large')
    }

    if (segments.length > 1) { files.add(segments.join('/')) }
    for (let end = 1; end < segments.length; end++) { folders.add(segments.slice(0, end).join('/')) }
    items.push({ pathSegments: segments, bytes })
  }

  if ([...files].some(file => folders.has(file))) { throw new Error('matrix_drive_request_invalid') }

  return items
}
