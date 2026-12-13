import { createHash, randomUUID } from 'node:crypto'
import { constants, lstatSync, realpathSync } from 'node:fs'
import { open, unlink } from 'node:fs/promises'
import path from 'node:path'

import type { WorkDeliverableStatus } from '../work/sidecar/deliverable-contract'

import { parseAgentWorkspaceLabel } from './device/workspace'
import { validMacDeliverablePath } from './drive-deliverables-source'
import { executeNativeDriveImport, type NativeDriveImportInput, type NativeWorkDriveTarget, type NativeWorkPlacement, type WorkDesignRenderer } from './drive-import-native'

const mainInstance = randomUUID()
const maxPreviewBytes = 8 * 1024 * 1024
const maxOfficeBytes = 32 * 1024 * 1024
const UUID_RE = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u
const SHA256_RE = /^[a-f0-9]{64}$/u

/** Explicit native skill result. All paths are relative to the host-owned run output directory. */
export interface WorkDeliverableResult {
  path: string
  format: 'docx' | 'pptx' | 'xlsx' | 'html' | 'svg'
  preview: null
}

const workDeliverableFormats = new Set<WorkDeliverableResult['format']>(['docx', 'pptx', 'xlsx', 'html', 'svg'])

function isDesignDeliverableFormat(format: WorkDeliverableResult['format']): format is 'html' | 'svg' {
  return format === 'html' || format === 'svg'
}

export function parseWorkDeliverableResult(value: unknown): WorkDeliverableResult | undefined {
  if (!value || typeof value !== 'object') {return undefined}
  const { path: relativePath, format, preview } = value as Partial<WorkDeliverableResult>

  if (typeof format === 'string' && workDeliverableFormats.has(format as WorkDeliverableResult['format']) && preview === null &&
      typeof relativePath === 'string' && !relativePath.split('/').some(segment => segment.startsWith('.')) &&
      validMacDeliverablePath(relativePath) &&
      relativePath.toLowerCase().endsWith('.' + format)) {
    return { path: relativePath, format: format as WorkDeliverableResult['format'], preview }
  }
}

export interface WorkDeliverableDriveResource {
  storage: string
  space: string
  opaque: string
}

export interface WorkDeliverableDriveRevision {
  resourceId: string
  etag: string
  resource?: WorkDeliverableDriveResource
}

/**
 * Durable placement receipt recorded once Drive verifies a settled deliverable clean.
 * Pre-W1b receipts lacking `contentSha256` or `driveRevision` fail validation cleanly and
 * fall back to Desktop's unchanged exclusive `Name (2)` placement.
 */
export interface WorkDeliverablePlacementReceipt {
  artifactId: string
  threadId?: string
  target: NativeWorkDriveTarget
  folder: string[]
  name: string
  relativePath: string
  dev: number
  ino: number
  size: number
  contentSha256: string
  driveRevision: WorkDeliverableDriveRevision
}

export type WorkDeliverableReplaceIntentState = 'prepared' | 'pending_reconcile'

/**
 * Durable intent persisted before sending a conditional `If-Match` replacement to Drive.
 * Survives process crashes between intent and commit as well as ambiguous HTTP responses.
 */
export interface WorkDeliverableReplaceIntent {
  state: WorkDeliverableReplaceIntentState
  attemptId: string
  artifactId: string
  threadId: string
  runId: string
  relativePath: string
  name: string
  expectedRevision: WorkDeliverableDriveRevision
  expectedContentSha256: string
  newContentSha256: string
  newSize: number
  createdAt: number
}

export interface WorkDeliverableManifestEntry {
  etag?: string
  size?: number
  resource: WorkDeliverableDriveResource
  contentSha256?: string
  attemptId?: string
}

export interface WorkDeliverableConditionalReplaceRequest {
  relativePath: string
  resource: WorkDeliverableDriveResource
  resourceId: string
  ifMatch: string
  attemptId: string
  bytes: Buffer
  contentSha256: string
  size: number
  format: WorkDeliverableResult['format']
}

export type WorkDeliverableConditionalReplaceResponse =
  | {
      outcome: 'accepted'
      driveRevision: WorkDeliverableDriveRevision
      size?: number
    }
  | {
      outcome: 'precondition_failed' | 'rejected'
      statusCode?: number
      reason?: string
    }
  | {
      outcome: 'ambiguous'
      reason?: string
    }

export interface WorkDeliverableReconcileFact {
  exists: boolean
  driveRevision?: WorkDeliverableDriveRevision
  size?: number
  contentSha256?: string
  attemptId?: string
}

/** Main-only scope captured at run admission. Persist with the owning run for restart. */
export interface WorkDeliverableScope {
  artifactId: string
  /** Optional distinct stage identifier for subsequent revisions of the same artifact. */
  placementId?: string
  /** Owning thread identifier when bound by WorkDeliverableHost. */
  threadId?: string
  mainInstance: string
  target: NativeWorkDriveTarget
  folder: string[]
  folderIdentity: number[]
  outputRoot: string
  outputIdentity: number[]
}

export interface WorkDeliverableDrive {
  workspace(agentPrincipal: string): Promise<string | null>
  target(): NativeWorkDriveTarget | undefined
  remaining(): number | undefined
  manifestFor(paths: readonly string[]): Promise<{
    root: string
    files: Map<string, WorkDeliverableManifestEntry | null>
  } | null>
  open(relativePath: string, identity: { dev: number; ino: number }): Promise<void>
  /**
   * Explicit per-target conditional replacement capability (default OFF).
   * Must only return true for targets that enforce atomic `If-Match` conditional replacement
   * and preserve conflict copies on unsynced local owner edits.
   */
  supportsConditionalReplace?(target: NativeWorkDriveTarget): boolean
  /**
   * Atomic conditional Drive write carrying `If-Match: <driveRevision.etag>`.
   * Never performs a local rename-over or in-place local overwrite.
   */
  conditionalReplace?(
    request: WorkDeliverableConditionalReplaceRequest,
    signal?: AbortSignal
  ): Promise<WorkDeliverableConditionalReplaceResponse>
  /**
   * Authoritative Drive query for reconciling `pending_reconcile` or crash-recovered intents.
   */
  reconcileResource?(
    query: {
      relativePath: string
      resourceId: string
      resource?: WorkDeliverableDriveResource
    },
    signal?: AbortSignal
  ): Promise<WorkDeliverableReconcileFact | null>
}

export interface WorkDeliverableReceiveOptions {
  threadId?: string
  runId?: string
  priorReceipt?: WorkDeliverablePlacementReceipt
  replaceIntent?: WorkDeliverableReplaceIntent
  persistReplaceIntent?: (intent: WorkDeliverableReplaceIntent | undefined) => void
  persistPlacementReceipt?: (receipt: WorkDeliverablePlacementReceipt) => void
  beforeConditionalReplaceCommit?: (intent: WorkDeliverableReplaceIntent) => Promise<void> | void
}

export interface WorkDeliverableReceiveOutcome {
  status: WorkDeliverableStatus
  receipt?: WorkDeliverablePlacementReceipt
  replaced?: boolean
  fallbackSibling?: boolean
}

export interface WorkDeliverablesHooks {
  executeNative?: typeof executeNativeDriveImport
  beforeConditionalReplaceCommit?: (intent: WorkDeliverableReplaceIntent) => Promise<void> | void
}

export function formatDriveResourceId(resource: WorkDeliverableDriveResource): string {
  return [resource.storage, resource.space, resource.opaque].map(encodeURIComponent).join(':')
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function isSafeNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isValidDriveResource(value: unknown): value is WorkDeliverableDriveResource {
  if (!value || typeof value !== 'object') {return false}
  const { storage, space, opaque } = value as Partial<WorkDeliverableDriveResource>

  return isNonEmptyString(storage) && isNonEmptyString(space) && isNonEmptyString(opaque)
}

function isValidDriveRevision(value: unknown): value is WorkDeliverableDriveRevision {
  if (!value || typeof value !== 'object') {return false}
  const { resourceId, etag, resource } = value as Partial<WorkDeliverableDriveRevision>

  if (!isNonEmptyString(resourceId) || !isNonEmptyString(etag)) {return false}

  if (resource !== undefined) {
    if (!isValidDriveResource(resource) || formatDriveResourceId(resource) !== resourceId) {return false}
  }

  return true
}

function isValidTarget(value: unknown): value is NativeWorkDriveTarget {
  if (!value || typeof value !== 'object') {return false}
  const { root, dev, ino, ownerKey, bindingKey } = value as Partial<NativeWorkDriveTarget>

  return isNonEmptyString(root) && path.isAbsolute(root) &&
    isSafeNonNegativeInt(dev) && isSafeNonNegativeInt(ino) &&
    isNonEmptyString(ownerKey) && isNonEmptyString(bindingKey)
}

function sameFolder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((segment, index) => segment === b[index])
}

export function isValidPlacementReceipt(value: unknown): value is WorkDeliverablePlacementReceipt {
  if (!value || typeof value !== 'object') {return false}
  const candidate = value as Partial<WorkDeliverablePlacementReceipt>

  if (typeof candidate.artifactId !== 'string' || !UUID_RE.test(candidate.artifactId)) {return false}

  if (candidate.threadId !== undefined && !isNonEmptyString(candidate.threadId)) {return false}

  if (!isValidTarget(candidate.target)) {return false}

  if (!Array.isArray(candidate.folder) || !isValidDeliverablesFolder(candidate.folder)) {return false}

  if (!isNonEmptyString(candidate.name) || !isNonEmptyString(candidate.relativePath)) {return false}

  if (candidate.relativePath !== [...candidate.folder, candidate.name].join('/')) {return false}

  if (!isSafeNonNegativeInt(candidate.dev) || !isSafeNonNegativeInt(candidate.ino) ||
      !isSafeNonNegativeInt(candidate.size) || candidate.size <= 0) {
    return false
  }

  if (typeof candidate.contentSha256 !== 'string' || !SHA256_RE.test(candidate.contentSha256)) {return false}

  return isValidDriveRevision(candidate.driveRevision)
}

export function isValidReplaceIntent(value: unknown): value is WorkDeliverableReplaceIntent {
  if (!value || typeof value !== 'object') {return false}
  const candidate = value as Partial<WorkDeliverableReplaceIntent>

  return (candidate.state === 'prepared' || candidate.state === 'pending_reconcile') &&
    isNonEmptyString(candidate.attemptId) &&
    typeof candidate.artifactId === 'string' && UUID_RE.test(candidate.artifactId) &&
    isNonEmptyString(candidate.threadId) &&
    isNonEmptyString(candidate.runId) &&
    isNonEmptyString(candidate.relativePath) &&
    isNonEmptyString(candidate.name) &&
    isValidDriveRevision(candidate.expectedRevision) &&
    typeof candidate.expectedContentSha256 === 'string' && SHA256_RE.test(candidate.expectedContentSha256) &&
    typeof candidate.newContentSha256 === 'string' && SHA256_RE.test(candidate.newContentSha256) &&
    isSafeNonNegativeInt(candidate.newSize) && candidate.newSize > 0 &&
    isSafeNonNegativeInt(candidate.createdAt)
}

function directoryIdentity(folder: string): number[] {
  const stat = lstatSync(folder)

  if (!stat.isDirectory() || realpathSync(folder) !== folder) {throw new Error('work_deliverable_directory_invalid')}

  return [stat.dev, stat.ino]
}

function deliverablesFolderFor(enrolledWorkspace: string | null): string[] | null {
  const workspace = parseAgentWorkspaceLabel(enrolledWorkspace)

  if (!workspace) {return null}
  const folder = [...workspace.segments, 'deliverables']

  return validMacDeliverablePath(folder.join('/')) ? folder : null
}

function isValidDeliverablesFolder(folder: readonly string[]): boolean {
  if (folder.length === 3 && folder[0] === 'Agents' && folder[2] === 'deliverables') {
    return deliverablesFolderFor(`/Agents/${folder[1]}`) !== null
  }

  if (folder.length === 4 && folder[0] === 'Projects' && folder[1] === 'Agents' && folder[3] === 'deliverables') {
    return deliverablesFolderFor(`/Projects/Agents/${folder[2]}`) !== null
  }

  return false
}

function deliverablesDirectoryIdentity(root: string, folder: readonly string[]): number[] {
  directoryIdentity(root)
  let current = root
  let identity: number[] = []

  for (const segment of folder) {
    current = path.join(current, segment)
    identity = directoryIdentity(current)
  }

  if (!current.startsWith(root + path.sep)) {throw new Error('work_deliverable_directory_invalid')}

  return identity
}

function sameBinding(a: NativeWorkDriveTarget, b: NativeWorkDriveTarget): boolean {
  return a.root === b.root && a.dev === b.dev && a.ino === b.ino && a.bindingKey === b.bindingKey
}

function sameLiveTarget(a: NativeWorkDriveTarget | undefined, b: NativeWorkDriveTarget): boolean {
  return Boolean(a && a.ownerKey === b.ownerKey && sameBinding(a, b))
}

async function readVerifiedRegularFile(
  file: string,
  maxBytes: number,
  expected?: { dev: number; ino: number; size: number },
  collectBytes = false
): Promise<{ dev: number; ino: number; size: number; sha256: string; bytes?: Buffer } | undefined> {
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK).catch(() => undefined)

  if (!handle) {return undefined}

  try {
    const before = await handle.stat({ bigint: true })

    if (!before.isFile() || before.nlink !== 1n || before.size <= 0n || before.size > BigInt(maxBytes)) {
      return undefined
    }

    const dev = Number(before.dev)
    const ino = Number(before.ino)
    const size = Number(before.size)

    if (expected && (dev !== expected.dev || ino !== expected.ino || size !== expected.size)) {
      return undefined
    }

    const digest = createHash('sha256')
    const chunks: Buffer[] = []
    let total = 0

    for await (const chunk of handle.createReadStream({ autoClose: false, start: 0 })) {
      const buffer = chunk as Buffer
      total += buffer.length

      if (total > size) {return undefined}
      digest.update(buffer)

      if (collectBytes) {chunks.push(buffer)}
    }

    if (total !== size) {return undefined}

    const after = await handle.stat({ bigint: true })

    if (after.dev !== before.dev || after.ino !== before.ino || after.size !== before.size || after.mtimeNs !== before.mtimeNs) {
      return undefined
    }

    return {
      dev,
      ino,
      size,
      sha256: digest.digest('hex'),
      ...(collectBytes ? { bytes: Buffer.concat(chunks, size) } : {})
    }
  } catch {
    return undefined
  } finally {
    await handle.close()
  }
}

async function inspectDriveFile(
  root: string,
  folder: readonly string[],
  name: string,
  expected?: { dev: number; ino: number; size: number }
): Promise<{ dev: number; ino: number; size: number; sha256: string } | undefined> {
  try {
    deliverablesDirectoryIdentity(root, folder)
    const fullPath = path.join(root, ...folder, name)

    if (!fullPath.startsWith(root + path.sep) || realpathSync(fullPath) !== fullPath) {
      return undefined
    }

    return await readVerifiedRegularFile(fullPath, maxOfficeBytes, expected, false)
  } catch {
    return undefined
  }
}

async function verifiedPreview(file: string, facts: NativeWorkPlacement) {
  if (facts.size <= 0 || facts.size > maxPreviewBytes) {return undefined}
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)

  try {
    const stat = await handle.stat()

    if (!stat.isFile() || stat.nlink !== 1 || stat.dev !== facts.dev || stat.ino !== facts.ino || stat.size !== facts.size) {
      return undefined
    }

    const bytes = Buffer.alloc(facts.size)
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0)

    return bytesRead === bytes.length && createHash('sha256').update(bytes).digest('hex') === facts.sha256 ? bytes : undefined
  } finally {
    await handle.close()
  }
}

function buildDriveRevision(entry: WorkDeliverableManifestEntry): WorkDeliverableDriveRevision | undefined {
  if (!entry.etag || !isValidDriveResource(entry.resource)) {return undefined}

  return {
    resourceId: formatDriveResourceId(entry.resource),
    etag: entry.etag,
    resource: { ...entry.resource }
  }
}

/** Main-only receiver. The native Work host is responsible for authenticating and settling the run. */
export class WorkDeliverables {
  private readonly executeNative: typeof executeNativeDriveImport

  constructor(
    private readonly home: string,
    private readonly python: string,
    private readonly drive: WorkDeliverableDrive,
    private readonly renderDesign?: WorkDesignRenderer,
    private readonly thumbnail?: (bytes: Buffer) => string | undefined,
    private readonly hooks?: WorkDeliverablesHooks
  ) {
    this.executeNative = hooks?.executeNative ?? executeNativeDriveImport
  }

  async pin(
    artifactId: string,
    agentPrincipal: string,
    outputRoot: string,
    options?: { placementId?: string; threadId?: string }
  ): Promise<WorkDeliverableScope | undefined> {
    const target = this.drive.target()

    if (!target) {return undefined}

    const enrolledWorkspace = await this.drive.workspace(agentPrincipal)

    if (!sameLiveTarget(this.drive.target(), target)) {return undefined}
    const folder = deliverablesFolderFor(enrolledWorkspace)

    if (!folder) {
      throw new Error('work_deliverable_workspace_invalid')
    }

    if (!path.isAbsolute(outputRoot) || path.normalize(outputRoot) !== outputRoot ||
        outputRoot === target.root || outputRoot.startsWith(target.root + path.sep)) {
      throw new Error('work_deliverable_directory_invalid')
    }

    return {
      artifactId,
      ...(options?.placementId ? { placementId: options.placementId } : {}),
      ...(options?.threadId ? { threadId: options.threadId } : {}),
      mainInstance,
      target,
      folder,
      folderIdentity: deliverablesDirectoryIdentity(target.root, folder),
      outputRoot,
      outputIdentity: directoryIdentity(outputRoot)
    }
  }

  async receive(scope: WorkDeliverableScope, result: WorkDeliverableResult, signal?: AbortSignal, admitted?: () => boolean): Promise<WorkDeliverableStatus> {
    return (await this.receiveWithReceipt(scope, result, signal, admitted)).status
  }

  async receiveWithReceipt(
    scope: WorkDeliverableScope,
    result: WorkDeliverableResult,
    signal?: AbortSignal,
    admitted?: () => boolean,
    options?: WorkDeliverableReceiveOptions
  ): Promise<WorkDeliverableReceiveOutcome> {
    if (signal?.aborted || admitted?.() === false) {return { status: { state: 'cancelled' } }}

    if (!parseWorkDeliverableResult(result) || !Array.isArray(scope.folder) || !isValidDeliverablesFolder(scope.folder)) {
      return { status: { state: 'invalid' } }
    }

    const target = this.drive.target()

    if (!target) {return { status: { state: 'drive_unavailable' } }}
    const current = () => admitted?.() !== false && sameLiveTarget(this.drive.target(), target)
    const workRecovery = scope.mainInstance !== mainInstance

    if (!sameBinding(target, scope.target) || (!workRecovery && target.ownerKey !== scope.target.ownerKey)) {
      return { status: { state: 'changed' } }
    }

    const threadId = options?.threadId ?? scope.threadId
    const priorReceipt = options?.priorReceipt
    const activeIntent = options?.replaceIntent

    // Crash recovery or ambiguous-response reconciliation for an in-flight conditional replace.
    if (activeIntent && isValidReplaceIntent(activeIntent) &&
        activeIntent.artifactId === scope.artifactId &&
        (!threadId || activeIntent.threadId === threadId) &&
        (!options?.runId || activeIntent.runId === options.runId)) {
      const reconciled = await this.reconcilePendingReplace(
        scope, target, activeIntent, priorReceipt, signal, current, options
      )

      if (reconciled.kind === 'done') {
        return reconciled.outcome
      }

      if (reconciled.kind === 'fallback_sibling') {
        const placed = await this.check(scope, result, 'work-place', signal, admitted, false, threadId, true)

        return { status: placed.status, fallbackSibling: true }
      }

      // kind === 'retry_fresh': a `prepared` intent crashed before Drive saw the commit and Drive
      // confirmed the resource is still at `expectedRevision`. Fall through to re-verify pre-checks.
    }

    // Attempt conditional replacement ONLY if a prior receipt exists and the target explicitly
    // reports conditional replacement capability ON. Never replace via local rename or in-place write.
    const wantsConditionalReplace = Boolean(
      priorReceipt &&
      !isDesignDeliverableFormat(result.format) &&
      this.drive.supportsConditionalReplace?.(target) === true &&
      typeof this.drive.conditionalReplace === 'function'
    )

    if (wantsConditionalReplace && priorReceipt) {
      const precheck = await this.verifyConditionalReplacePrechecks(
        scope, result, target, priorReceipt, threadId, signal, current
      )

      if (precheck.ok) {
        return this.executeConditionalReplace(
          scope, result, target, priorReceipt, precheck.resource, threadId!, options?.runId ?? randomUUID(),
          signal, current, admitted, options
        )
      }

      if ('cancelled' in precheck && precheck.cancelled) {return { status: { state: 'cancelled' } }}

      if ('changed' in precheck && precheck.changed) {return { status: { state: 'changed' } }}

      // Any failed pre-check falls back cleanly to Desktop's unchanged exclusive `Name (2)` placement,
      // leaving the original receipt untouched.
      const fallback = await this.check(scope, result, 'work-place', signal, admitted, false, threadId)

      return { status: fallback.status, fallbackSibling: true }
    }

    // Default path (initial placement, capability OFF, missing/corrupt receipt, or design format):
    // runs the unchanged exclusive rename placement (`Name.ext` or `Name (2).ext`).
    const placed = await this.check(scope, result, 'work-place', signal, admitted, false, threadId)

    if (priorReceipt) {
      // Do not overwrite an existing valid receipt when placing a sibling (e.g. capability OFF).
      return { status: placed.status, fallbackSibling: true }
    }

    return { status: placed.status, receipt: placed.placementReceipt }
  }

  async status(scope: WorkDeliverableScope, result: WorkDeliverableResult, signal?: AbortSignal): Promise<WorkDeliverableStatus> {
    return (await this.statusWithReceipt(scope, result, undefined, signal)).status
  }

  async statusWithReceipt(
    scope: WorkDeliverableScope,
    result: WorkDeliverableResult,
    receipt?: WorkDeliverablePlacementReceipt,
    signal?: AbortSignal,
    options?: { replaced?: boolean; threadId?: string }
  ): Promise<{ status: WorkDeliverableStatus; receipt?: WorkDeliverablePlacementReceipt }> {
    if (options?.replaced && receipt && isValidPlacementReceipt(receipt)) {
      const verified = await this.verifyReceiptLive(scope, receipt, signal)

      return { status: verified.status, receipt: verified.refreshedReceipt }
    }

    const checked = await this.check(scope, result, 'work-probe', signal, undefined, false, options?.threadId ?? scope.threadId)
    const { status, previewReceipt, placementReceipt } = checked

    if (status.state !== 'saved' || !previewReceipt || !this.thumbnail) {
      return { status, receipt: placementReceipt }
    }

    const { target, relativePath, facts } = previewReceipt

    if (signal?.aborted || !sameLiveTarget(this.drive.target(), target)) {return { status: { state: 'changed' } }}
    const bytes = await verifiedPreview(path.join(target.root, relativePath), facts).catch(() => undefined)

    if (signal?.aborted || !sameLiveTarget(this.drive.target(), target)) {return { status: { state: 'changed' } }}
    const previewDataUrl = bytes && this.thumbnail(bytes)

    return {
      status: previewDataUrl ? { ...status, previewDataUrl } : status,
      receipt: placementReceipt
    }
  }

  async open(scope: WorkDeliverableScope, result: WorkDeliverableResult, admitted?: () => boolean, preview = false): Promise<void> {
    const checked = await this.check(scope, result, 'work-probe', undefined, admitted, preview)

    if (!checked.receipt || admitted?.() === false || !sameLiveTarget(this.drive.target(), checked.receipt.target)) {
      throw new Error('work_deliverable_unavailable')
    }

    await this.drive.open(checked.receipt.relativePath, checked.receipt)
  }

  async openWithReceipt(
    scope: WorkDeliverableScope,
    result: WorkDeliverableResult,
    receipt: WorkDeliverablePlacementReceipt | undefined,
    admitted?: () => boolean,
    preview = false,
    replaced = false
  ): Promise<void> {
    if (replaced && !preview && receipt && isValidPlacementReceipt(receipt)) {
      const verified = await this.verifyReceiptLive(scope, receipt, undefined, admitted)

      if (!verified.openIdentity || admitted?.() === false || !sameLiveTarget(this.drive.target(), verified.openIdentity.target)) {
        throw new Error('work_deliverable_unavailable')
      }

      await this.drive.open(verified.openIdentity.relativePath, verified.openIdentity)

      return
    }

    await this.open(scope, result, admitted, preview)
  }

  private async verifyReceiptLive(
    scope: WorkDeliverableScope,
    receipt: WorkDeliverablePlacementReceipt,
    signal?: AbortSignal,
    admitted?: () => boolean
  ): Promise<{
    status: WorkDeliverableStatus
    refreshedReceipt?: WorkDeliverablePlacementReceipt
    openIdentity?: { relativePath: string; dev: number; ino: number; target: NativeWorkDriveTarget }
  }> {
    if (signal?.aborted || admitted?.() === false) {return { status: { state: 'cancelled' } }}

    const target = this.drive.target()

    if (!target) {return { status: { state: 'drive_unavailable' } }}
    const current = () => admitted?.() !== false && sameLiveTarget(this.drive.target(), target)
    const workRecovery = scope.mainInstance !== mainInstance

    if (!sameBinding(target, scope.target) || !sameBinding(target, receipt.target) ||
        (!workRecovery && (target.ownerKey !== scope.target.ownerKey || target.ownerKey !== receipt.target.ownerKey))) {
      return { status: { state: 'changed' } }
    }

    const local = await inspectDriveFile(target.root, receipt.folder, receipt.name)

    if (signal?.aborted) {return { status: { state: 'cancelled' } }}

    if (!current()) {return { status: { state: 'changed' } }}

    const display = { artifactId: scope.artifactId, name: receipt.name }

    if (!local || local.sha256 !== receipt.contentSha256 || local.size !== receipt.size) {
      return { status: { state: 'changed' } }
    }

    const manifest = await this.drive.manifestFor([receipt.relativePath]).catch(() => null)

    if (signal?.aborted) {return { status: { state: 'cancelled' } }}

    if (!current()) {return { status: { state: 'changed' } }}

    const clean = manifest?.root === target.root ? manifest.files.get(receipt.relativePath) : null
    const revision = clean ? buildDriveRevision(clean) : undefined

    if (!clean || !revision || clean.size !== receipt.size ||
        revision.resourceId !== receipt.driveRevision.resourceId ||
        revision.etag !== receipt.driveRevision.etag) {
      return { status: { state: 'syncing', ...display } }
    }

    const refreshedReceipt: WorkDeliverablePlacementReceipt = {
      ...receipt,
      target,
      dev: local.dev,
      ino: local.ino
    }

    return {
      status: { state: 'saved', ...display },
      refreshedReceipt,
      openIdentity: { relativePath: receipt.relativePath, dev: local.dev, ino: local.ino, target }
    }
  }

  private async verifyConditionalReplacePrechecks(
    scope: WorkDeliverableScope,
    result: WorkDeliverableResult,
    liveTarget: NativeWorkDriveTarget,
    priorReceipt: WorkDeliverablePlacementReceipt,
    threadId: string | undefined,
    signal: AbortSignal | undefined,
    current: () => boolean
  ): Promise<
    | { ok: true; resource: WorkDeliverableDriveResource }
    | { ok: false; reason: string; cancelled?: boolean; changed?: boolean }
  > {
    // Pre-check 1: durable receipt exists, is valid, matches exact artifactId & threadId, folder & format.
    if (!isValidPlacementReceipt(priorReceipt)) {
      return { ok: false, reason: 'receipt_corrupt' }
    }

    if (!isNonEmptyString(threadId) || priorReceipt.threadId !== threadId || priorReceipt.artifactId !== scope.artifactId) {
      return { ok: false, reason: 'receipt_identity_mismatch' }
    }

    if (!sameFolder(priorReceipt.folder, scope.folder)) {
      return { ok: false, reason: 'folder_mismatch' }
    }

    if (!priorReceipt.name.toLowerCase().endsWith('.' + result.format)) {
      return { ok: false, reason: 'format_mismatch' }
    }

    // Pre-check 2: receipt's Drive target is still the live target (`sameLiveTarget`).
    if (!sameLiveTarget(liveTarget, priorReceipt.target) || !sameLiveTarget(liveTarget, scope.target)) {
      return { ok: false, reason: 'target_changed' }
    }

    // Pre-checks 3 & 4: file at receipt's path is still the exact same file (same dev & ino,
    // regular, singly linked, no symlinks) AND its local content hash equals `receipt.contentSha256`.
    const local = await inspectDriveFile(liveTarget.root, priorReceipt.folder, priorReceipt.name, {
      dev: priorReceipt.dev,
      ino: priorReceipt.ino,
      size: priorReceipt.size
    })

    if (signal?.aborted) {return { ok: false, reason: 'cancelled', cancelled: true }}

    if (!current()) {return { ok: false, reason: 'target_changed', changed: true }}

    if (!local || local.sha256 !== priorReceipt.contentSha256) {
      return { ok: false, reason: 'local_file_modified_or_replaced' }
    }

    // Pre-check 5: Drive's journal reports the file clean at `receipt.driveRevision` AND target
    // capability is explicitly ON.
    const manifest = await this.drive.manifestFor([priorReceipt.relativePath]).catch(() => null)

    if (signal?.aborted) {return { ok: false, reason: 'cancelled', cancelled: true }}

    if (!current()) {return { ok: false, reason: 'target_changed', changed: true }}

    if (!manifest || manifest.root !== liveTarget.root) {
      return { ok: false, reason: 'drive_offline_or_manifest_unavailable' }
    }

    const entry = manifest.files.get(priorReceipt.relativePath)
    const liveRevision = entry ? buildDriveRevision(entry) : undefined

    if (!entry || !liveRevision || entry.size !== priorReceipt.size ||
        liveRevision.resourceId !== priorReceipt.driveRevision.resourceId ||
        liveRevision.etag !== priorReceipt.driveRevision.etag) {
      return { ok: false, reason: 'drive_not_clean_at_receipt_revision' }
    }

    if (this.drive.supportsConditionalReplace?.(liveTarget) !== true || typeof this.drive.conditionalReplace !== 'function') {
      return { ok: false, reason: 'capability_off' }
    }

    return { ok: true, resource: entry.resource }
  }

  private async executeConditionalReplace(
    scope: WorkDeliverableScope,
    result: WorkDeliverableResult,
    liveTarget: NativeWorkDriveTarget,
    priorReceipt: WorkDeliverablePlacementReceipt,
    resource: WorkDeliverableDriveResource,
    threadId: string,
    runId: string,
    signal: AbortSignal | undefined,
    current: () => boolean,
    admitted: (() => boolean) | undefined,
    options: WorkDeliverableReceiveOptions | undefined
  ): Promise<WorkDeliverableReceiveOutcome> {
    const workId = scope.placementId ?? scope.artifactId
    const formatPayload = result.format === 'docx' ? {} : { format: result.format as 'pptx' | 'xlsx' }

    // Stage and validate the new bytes in Desktop's private staging directory without touching Drive.
    const stageInput: NativeDriveImportInput = {
      mode: 'work-stage',
      home: this.home,
      target: liveTarget,
      workRecovery: false,
      remaining: this.drive.remaining(),
      work: {
        id: workId,
        bindingKey: liveTarget.bindingKey,
        folder: scope.folder,
        folderIdentity: scope.folderIdentity,
        outputRoot: scope.outputRoot,
        outputIdentity: scope.outputIdentity,
        path: result.path.split('/'),
        ...formatPayload
      }
    }

    const stagedReply = await this.executeNative(this.python, stageInput, signal, current, this.renderDesign)

    if (signal?.aborted) {return { status: { state: 'cancelled' } }}

    if (!current() || stagedReply.state === 'changed') {return { status: { state: 'changed' } }}

    if (stagedReply.state === 'no_room') {return { status: { state: 'no_room' } }}

    if (stagedReply.state === 'refused') {return { status: { state: 'invalid' } }}
    const staged = stagedReply.placement

    if (stagedReply.state !== 'completed' || !staged) {return { status: { state: 'retry' } }}

    const stagePayloadPath = path.join(this.home, 'Atum', '.import', 'work-' + workId, 'payload')

    const payload = await readVerifiedRegularFile(
      stagePayloadPath,
      maxOfficeBytes,
      { dev: staged.dev, ino: staged.ino, size: staged.size },
      true
    )

    if (!payload?.bytes || payload.sha256 !== staged.sha256) {
      return { status: { state: 'retry' } }
    }

    const intent: WorkDeliverableReplaceIntent = {
      state: 'prepared',
      attemptId: randomUUID(),
      artifactId: scope.artifactId,
      threadId,
      runId,
      relativePath: priorReceipt.relativePath,
      name: priorReceipt.name,
      expectedRevision: priorReceipt.driveRevision,
      expectedContentSha256: priorReceipt.contentSha256,
      newContentSha256: staged.sha256,
      newSize: staged.size,
      createdAt: Date.now()
    }

    // Durably persist the intent BEFORE crossing the commit boundary.
    options?.persistReplaceIntent?.(intent)

    const beforeCommit = options?.beforeConditionalReplaceCommit ?? this.hooks?.beforeConditionalReplaceCommit

    if (beforeCommit) {
      await beforeCommit(intent)
    }

    if (signal?.aborted) {return { status: { state: 'cancelled' } }}

    if (!current()) {return { status: { state: 'changed' } }}

    let response: WorkDeliverableConditionalReplaceResponse

    try {
      response = await this.drive.conditionalReplace!({
        relativePath: priorReceipt.relativePath,
        resource,
        resourceId: priorReceipt.driveRevision.resourceId,
        ifMatch: priorReceipt.driveRevision.etag,
        attemptId: intent.attemptId,
        bytes: payload.bytes,
        contentSha256: staged.sha256,
        size: staged.size,
        format: result.format
      }, signal)
    } catch {
      // Network drop / timeout / socket error after sending `If-Match` is AMBIGUOUS.
      // Never blindly fall back to `Name (2)`.
      response = { outcome: 'ambiguous', reason: 'transport_error' }
    }

    if (response.outcome === 'accepted') {
      if (!isValidDriveRevision(response.driveRevision)) {
        // Malformed acceptance reply is ambiguous — reconcile against Drive instead of guessing.
        const pending: WorkDeliverableReplaceIntent = { ...intent, state: 'pending_reconcile' }
        options?.persistReplaceIntent?.(pending)

        const reconciled = await this.reconcilePendingReplace(
          scope, liveTarget, pending, priorReceipt, signal, current, options
        )

        if (reconciled.kind === 'done') {return reconciled.outcome}
        const fallback = await this.check(scope, result, 'work-place', signal, admitted, false, threadId)

        return { status: fallback.status, fallbackSibling: true }
      }

      const updatedReceipt = await this.finalizeReplacedReceipt(
        liveTarget, priorReceipt, intent, response.driveRevision, options, stagePayloadPath
      )

      return {
        status: { state: 'saved', artifactId: scope.artifactId, name: priorReceipt.name },
        receipt: updatedReceipt,
        replaced: true
      }
    }

    if (response.outcome === 'precondition_failed' || response.outcome === 'rejected') {
      // Definitive refusal (e.g. HTTP 412 because owner saved on Drive): nothing was replaced.
      // Clear intent, leave original receipt UNCHANGED, and place via unchanged exclusive rename (`Name (2)`).
      options?.persistReplaceIntent?.(undefined)
      const fallback = await this.check(scope, result, 'work-place', signal, admitted, false, threadId)

      return { status: fallback.status, fallbackSibling: true }
    }

    // Ambiguous response after sending `If-Match`: durably mark `pending_reconcile` and reconcile.
    const pending: WorkDeliverableReplaceIntent = { ...intent, state: 'pending_reconcile' }
    options?.persistReplaceIntent?.(pending)

    const reconciled = await this.reconcilePendingReplace(
      scope, liveTarget, pending, priorReceipt, signal, current, options
    )

    if (reconciled.kind === 'done') {
      return reconciled.outcome
    }

    const fallback = await this.check(scope, result, 'work-place', signal, admitted, false, threadId)

    return { status: fallback.status, fallbackSibling: true }
  }

  private async reconcilePendingReplace(
    scope: WorkDeliverableScope,
    liveTarget: NativeWorkDriveTarget,
    intent: WorkDeliverableReplaceIntent,
    priorReceipt: WorkDeliverablePlacementReceipt | undefined,
    signal: AbortSignal | undefined,
    current: () => boolean,
    options: WorkDeliverableReceiveOptions | undefined
  ): Promise<
    | { kind: 'done'; outcome: WorkDeliverableReceiveOutcome }
    | { kind: 'fallback_sibling' }
    | { kind: 'retry_fresh' }
  > {
    const fact = await this.queryReconcileFact(liveTarget, scope.folder, intent, signal)

    if (signal?.aborted) {
      return { kind: 'done', outcome: { status: { state: 'cancelled' } } }
    }

    if (!current()) {
      return { kind: 'done', outcome: { status: { state: 'changed' } } }
    }

    // Drive could not be reached to definitively confirm state — keep `pending_reconcile`, never fall back.
    if (!fact) {
      if (intent.state !== 'pending_reconcile') {
        options?.persistReplaceIntent?.({ ...intent, state: 'pending_reconcile' })
      }

      return { kind: 'done', outcome: { status: { state: 'retry' } } }
    }

    const sameResource = fact.exists &&
      Boolean(fact.driveRevision && isValidDriveRevision(fact.driveRevision)) &&
      fact.driveRevision!.resourceId === intent.expectedRevision.resourceId

    const matchedByAttempt = Boolean(sameResource && fact.attemptId && fact.attemptId === intent.attemptId)
    const revisionMoved = Boolean(sameResource && fact.driveRevision!.etag !== intent.expectedRevision.etag)
    let matchedByHash = Boolean(revisionMoved && fact.contentSha256 === intent.newContentSha256)

    // If the server only returned a new ETag without contentSha256/attemptId, check if the clean local
    // Drive mirror already reflects the exact new revision and content hash.
    if (revisionMoved && !matchedByAttempt && !matchedByHash && !fact.contentSha256) {
      const local = await inspectDriveFile(liveTarget.root, scope.folder, intent.name)

      if (local && local.sha256 === intent.newContentSha256 && local.size === intent.newSize) {
        const manifest = await this.drive.manifestFor([intent.relativePath]).catch(() => null)
        const clean = manifest?.root === liveTarget.root ? manifest.files.get(intent.relativePath) : null

        if (clean?.etag === fact.driveRevision!.etag && clean.size === intent.newSize) {
          matchedByHash = true
        }
      }
    }

    if (sameResource && (matchedByAttempt || matchedByHash)) {
      const baseReceipt: WorkDeliverablePlacementReceipt = priorReceipt && isValidPlacementReceipt(priorReceipt)
        ? priorReceipt
        : {
            artifactId: intent.artifactId,
            threadId: intent.threadId,
            target: liveTarget,
            folder: [...scope.folder],
            name: intent.name,
            relativePath: intent.relativePath,
            dev: 0,
            ino: 0,
            size: intent.newSize,
            contentSha256: intent.expectedContentSha256,
            driveRevision: intent.expectedRevision
          }

      const workId = scope.placementId ?? scope.artifactId
      const stagePayloadPath = path.join(this.home, 'Atum', '.import', 'work-' + workId, 'payload')

      const updatedReceipt = await this.finalizeReplacedReceipt(
        liveTarget, baseReceipt, intent, fact.driveRevision!, options, stagePayloadPath
      )

      return {
        kind: 'done',
        outcome: {
          status: { state: 'saved', artifactId: scope.artifactId, name: intent.name },
          receipt: updatedReceipt,
          replaced: true
        }
      }
    }

    // Drive definitively confirmed our commit did NOT land.
    options?.persistReplaceIntent?.(undefined)

    // If we crashed while `prepared` (before sending `If-Match`) and Drive confirms the resource
    // is still at `expectedRevision`, cleanly re-verify pre-checks and attempt conditional replace.
    if (intent.state === 'prepared' && sameResource && fact.driveRevision!.etag === intent.expectedRevision.etag) {
      return { kind: 'retry_fresh' }
    }

    // Resource either moved cleanly to another writer's revision, was deleted/moved, or stayed at
    // expectedRevision after an ambiguous send: leave original receipt untouched and fall back to `Name (2)`.
    return { kind: 'fallback_sibling' }
  }

  private async queryReconcileFact(
    liveTarget: NativeWorkDriveTarget,
    folder: readonly string[],
    intent: WorkDeliverableReplaceIntent,
    signal: AbortSignal | undefined
  ): Promise<WorkDeliverableReconcileFact | null> {
    if (typeof this.drive.reconcileResource === 'function') {
      try {
        return await this.drive.reconcileResource({
          relativePath: intent.relativePath,
          resourceId: intent.expectedRevision.resourceId,
          resource: intent.expectedRevision.resource
        }, signal)
      } catch {
        return null
      }
    }

    const manifest = await this.drive.manifestFor([intent.relativePath]).catch(() => null)

    if (!manifest || manifest.root !== liveTarget.root) {return null}

    const entry = manifest.files.get(intent.relativePath)

    if (!entry) {return null}
    const revision = buildDriveRevision(entry)

    if (!revision) {return null}

    let contentSha256 = entry.contentSha256

    if (!contentSha256) {
      const local = await inspectDriveFile(liveTarget.root, folder, intent.name)

      if (local && local.size === entry.size) {
        contentSha256 = local.sha256
      }
    }

    return {
      exists: true,
      driveRevision: revision,
      size: entry.size,
      contentSha256,
      attemptId: entry.attemptId
    }
  }

  private async finalizeReplacedReceipt(
    liveTarget: NativeWorkDriveTarget,
    priorReceipt: WorkDeliverablePlacementReceipt,
    intent: WorkDeliverableReplaceIntent,
    newRevision: WorkDeliverableDriveRevision,
    options: WorkDeliverableReceiveOptions | undefined,
    stagePayloadPath: string
  ): Promise<WorkDeliverablePlacementReceipt> {
    const local = await inspectDriveFile(liveTarget.root, priorReceipt.folder, priorReceipt.name)
    const localMatched = local && local.sha256 === intent.newContentSha256 && local.size === intent.newSize

    const updatedReceipt: WorkDeliverablePlacementReceipt = {
      artifactId: priorReceipt.artifactId,
      threadId: priorReceipt.threadId ?? intent.threadId,
      target: liveTarget,
      folder: [...priorReceipt.folder],
      name: priorReceipt.name,
      relativePath: priorReceipt.relativePath,
      dev: localMatched ? local.dev : priorReceipt.dev,
      ino: localMatched ? local.ino : priorReceipt.ino,
      size: intent.newSize,
      contentSha256: intent.newContentSha256,
      driveRevision: newRevision
    }

    options?.persistPlacementReceipt?.(updatedReceipt)
    options?.persistReplaceIntent?.(undefined)
    await unlink(stagePayloadPath).catch(() => {})

    return updatedReceipt
  }

  private async check(
    scope: WorkDeliverableScope, result: WorkDeliverableResult, mode: 'work-place' | 'work-probe',
    signal?: AbortSignal, admitted?: () => boolean, preview = false, threadId?: string,
    recoverReplaceFallback = false
  ): Promise<{
    status: WorkDeliverableStatus
    receipt?: { relativePath: string; dev: number; ino: number; target: NativeWorkDriveTarget }
    previewReceipt?: { relativePath: string; facts: NativeWorkPlacement; target: NativeWorkDriveTarget }
    placementReceipt?: WorkDeliverablePlacementReceipt
  }> {
    if (signal?.aborted || admitted?.() === false) {return { status: { state: 'cancelled' } }}

    if (!parseWorkDeliverableResult(result) || !Array.isArray(scope.folder) || !isValidDeliverablesFolder(scope.folder)) {
      return { status: { state: 'invalid' } }
    }

    const target = this.drive.target()

    if (!target) {return { status: { state: 'drive_unavailable' } }}
    const current = () => admitted?.() !== false && sameLiveTarget(this.drive.target(), target)
    const workRecovery = scope.mainInstance !== mainInstance

    if (!sameBinding(target, scope.target) || (!workRecovery && target.ownerKey !== scope.target.ownerKey)) {
      return { status: { state: 'changed' } }
    }

    const formatPayload = isDesignDeliverableFormat(result.format)
      ? { design: result.format }
      : result.format === 'docx'
        ? {}
        : { format: result.format }

    const input: NativeDriveImportInput = {
      mode, home: this.home, target, workRecovery: recoverReplaceFallback ? false : workRecovery, remaining: this.drive.remaining(),
      work: {
        id: scope.placementId ?? scope.artifactId, bindingKey: target.bindingKey, folder: scope.folder, folderIdentity: scope.folderIdentity,
        outputRoot: scope.outputRoot, outputIdentity: scope.outputIdentity, path: result.path.split('/'),
        ...formatPayload
      }
    }

    const native = await this.executeNative(this.python, input, signal, current, this.renderDesign)

    if (signal?.aborted) {return { status: { state: 'cancelled' } }}

    if (!current() || native.state === 'changed') {return { status: { state: 'changed' } }}

    if (native.state === 'no_room') {return { status: { state: 'no_room' } }}

    if (native.state === 'refused') {return { status: { state: 'invalid' } }}
    const placed = native.placement

    if (native.state !== 'completed' || !placed) {return { status: { state: 'retry' } }}

    const companion = native.previewPlacement

    if (isDesignDeliverableFormat(result.format) && !companion) {return { status: { state: 'retry' } }}
    const placements = companion ? [placed, companion] : [placed]
    const relative = (name: string) => [...scope.folder, name].join('/')
    const manifest = await this.drive.manifestFor(placements.map(file => relative(file.name))).catch(() => null)

    if (!current()) {return { status: { state: 'changed' } }}

    if (signal?.aborted) {return { status: { state: 'cancelled' } }}
    const display = { artifactId: scope.artifactId, name: placed.name, ...(companion && { previewName: companion.name }) }

    if (manifest?.root !== target.root || !placements.every(file => {
      const clean = manifest.files.get(relative(file.name))

      return clean?.etag && clean.size === file.size && clean.resource.storage && clean.resource.space && clean.resource.opaque
    })) {
      return { status: { state: 'syncing', ...display } }
    }

    // A server fact is only evidence for the same local version checked before and after the request.
    const verified = await this.executeNative(this.python, { ...input, mode: 'work-probe' }, signal, current)

    if (signal?.aborted) {return { status: { state: 'cancelled' } }}

    if (!current() || verified.state === 'changed') {return { status: { state: 'changed' } }}

    if (verified.state !== 'completed' || verified.placement?.sha256 !== placed.sha256 ||
        verified.previewPlacement?.sha256 !== companion?.sha256) {
      return { status: { state: 'retry' } }
    }

    const asset = preview ? companion : placed
    const primaryEntry = manifest.files.get(relative(placed.name))
    const primaryRevision = primaryEntry ? buildDriveRevision(primaryEntry) : undefined
    const resolvedThreadId = threadId ?? scope.threadId

    const placementReceipt: WorkDeliverablePlacementReceipt | undefined = primaryRevision
      ? {
          artifactId: scope.artifactId,
          ...(resolvedThreadId ? { threadId: resolvedThreadId } : {}),
          target,
          folder: [...scope.folder],
          name: placed.name,
          relativePath: relative(placed.name),
          dev: placed.dev,
          ino: placed.ino,
          size: placed.size,
          contentSha256: placed.sha256,
          driveRevision: primaryRevision
        }
      : undefined

    return {
      status: { state: 'saved', ...display },
      receipt: asset && { relativePath: relative(asset.name), dev: asset.dev, ino: asset.ino, target },
      previewReceipt: companion && { relativePath: relative(companion.name), facts: companion, target },
      placementReceipt
    }
  }
}
