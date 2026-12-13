import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, expect, it, vi } from 'vitest'

import * as sessionFiles from '../work/session/files'
import { workSessionPaths } from '../work/session/paths'

import { executeNativeDriveImport, type NativeDriveImportInput, type NativeWorkDriveTarget } from './drive-import-native'
import {
  formatDriveResourceId,
  type WorkDeliverableConditionalReplaceRequest,
  type WorkDeliverableConditionalReplaceResponse,
  type WorkDeliverableDrive,
  type WorkDeliverableDriveResource,
  type WorkDeliverableManifestEntry,
  type WorkDeliverableReconcileFact,
  type WorkDeliverableReplaceIntent,
  type WorkDeliverableResult,
  WorkDeliverables
} from './work-deliverable'
import { WorkDeliverableHost, type WorkDeliverableRecord } from './work-deliverable-host'

const python = process.env.WORK_DOCX_PYTHON ?? 'python3'
const native = it.skipIf(!['darwin', 'linux'].includes(process.platform))
const memoResult: WorkDeliverableResult = { path: 'Memo.docx', format: 'docx', preview: null }
const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) {rmSync(root, { recursive: true, force: true })}
})

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function makeDocxBytes(destination: string, bodyText: string): Buffer {
  execFileSync(python, ['-I', '-B', '-c', `
import sys, zipfile
with zipfile.ZipFile(sys.argv[1], 'w') as file:
    file.writestr('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
    file.writestr('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
    file.writestr('word/document.xml', f'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>{sys.argv[2]}</w:t></w:r></w:p></w:body></w:document>')
`, destination, bodyText])

  return readFileSync(destination)
}

interface RemoteVersion {
  etag: string
  sha256: string
  size: number
  bytes: Buffer
  attemptId?: string
}

interface RemoteFile {
  resource: WorkDeliverableDriveResource
  resourceId: string
  versions: RemoteVersion[]
}

interface ConditionalDriveHarnessOptions {
  capabilityOn?: boolean
  omitCapabilityMethod?: boolean
  beforeConditionalReplaceCommit?: (intent: WorkDeliverableReplaceIntent) => Promise<void> | void
}

function createHarness(options: ConditionalDriveHarnessOptions = {}) {
  const home = mkdtempSync(path.join(realpathSync(tmpdir()), 'work-deliverable-replace-'))
  roots.push(home)
  const root = path.join(home, 'Drive')
  const folder = path.join(root, 'Agents', 'Research', 'deliverables')
  mkdirSync(folder, { recursive: true })

  const owner = { key: 'owner', root: path.join(home, 'work-account') }
  const scratch = path.join(workSessionPaths(owner).home, 'scratch', 'thread-1')
  mkdirSync(scratch, { recursive: true })

  const { dev, ino } = lstatSync(root)

  let currentTarget: NativeWorkDriveTarget | undefined = {
    root, dev, ino, ownerKey: 'owner:1', bindingKey: 'owner-drive'
  }

  let capabilityOn = options.capabilityOn ?? true
  let offline = false
  let reconcileOfflineCount = 0
  let nextFault: 'none' | 'drop_after_commit_return' | 'drop_after_commit_throw' | 'drop_before_commit_return' | 'reject_pre_commit' = 'none'

  const remoteByPath = new Map<string, RemoteFile>()
  const remoteById = new Map<string, { relativePath: string; file: RemoteFile }>()
  let resourceCounter = 0

  function syncLocalToRemote(relativePath: string): RemoteFile | undefined {
    const fullPath = path.join(root, ...relativePath.split('/'))
    let bytes: Buffer

    try {
      bytes = readFileSync(fullPath)
    } catch {
      return undefined
    }

    const digest = sha256(bytes)
    const existing = remoteByPath.get(relativePath)

    if (!existing) {
      resourceCounter++

      const resource: WorkDeliverableDriveResource = {
        storage: 'storage-1',
        space: 'personal',
        opaque: `res-${resourceCounter}`
      }

      const resourceId = formatDriveResourceId(resource)

      const file: RemoteFile = {
        resource,
        resourceId,
        versions: [{ etag: '"v1"', sha256: digest, size: bytes.length, bytes: Buffer.from(bytes) }]
      }

      remoteByPath.set(relativePath, file)
      remoteById.set(resourceId, { relativePath, file })

      return file
    }

    return existing
  }

  /** Simulates the owner saving new bytes to Drive and the Drive engine syncing them to the server. */
  function ownerSaveAndSync(relativePath: string, bytes: Buffer, preserveInode = false): RemoteVersion {
    const fullPath = path.join(root, ...relativePath.split('/'))

    if (preserveInode) {
      writeFileSync(fullPath, bytes)
    } else {
      const tmp = `${fullPath}.owner-tmp`
      writeFileSync(tmp, bytes)
      renameSync(tmp, fullPath)
    }

    const remote = remoteByPath.get(relativePath) ?? syncLocalToRemote(relativePath)!

    const nextVersion: RemoteVersion = {
      etag: `"v${remote.versions.length + 1}-owner"`,
      sha256: sha256(bytes),
      size: bytes.length,
      bytes: Buffer.from(bytes)
    }

    remote.versions.push(nextVersion)

    return nextVersion
  }

  /** Simulates the owner renaming a file in Drive (updating both local disk and server path). */
  function ownerRename(fromRelative: string, toRelative: string): void {
    const fromFull = path.join(root, ...fromRelative.split('/'))
    const toFull = path.join(root, ...toRelative.split('/'))
    renameSync(fromFull, toFull)
    const remote = remoteByPath.get(fromRelative)

    if (remote) {
      remoteByPath.delete(fromRelative)
      remoteByPath.set(toRelative, remote)
      remoteById.set(remote.resourceId, { relativePath: toRelative, file: remote })
    }
  }

  /** Simulates the owner editing a file locally without the Drive engine having uploaded it yet. */
  function ownerSaveLocalUnsynced(relativePath: string, bytes: Buffer, preserveInode = true): void {
    const fullPath = path.join(root, ...relativePath.split('/'))

    if (preserveInode) {
      writeFileSync(fullPath, bytes)
    } else {
      const tmp = `${fullPath}.owner-tmp`
      writeFileSync(tmp, bytes)
      renameSync(tmp, fullPath)
    }
  }

  const nativeModes: NativeDriveImportInput['mode'][] = []

  const executeNativeSpy = vi.fn<typeof executeNativeDriveImport>((py, input, signal, stillCurrent, render, payload) => {
    nativeModes.push(input.mode)

    return executeNativeDriveImport(py, input, signal, stillCurrent, render, payload)
  })

  const conditionalReplaceSpy = vi.fn<
    (req: WorkDeliverableConditionalReplaceRequest, signal?: AbortSignal) => Promise<WorkDeliverableConditionalReplaceResponse>
  >(async req => {
    const fault = nextFault
    nextFault = 'none'

    if (fault === 'reject_pre_commit') {
      return { outcome: 'rejected', statusCode: 403, reason: 'policy_refused' }
    }

    if (fault === 'drop_before_commit_return') {
      return { outcome: 'ambiguous', reason: 'timeout_before_commit' }
    }

    const tracked = remoteById.get(req.resourceId)

    if (!tracked || tracked.relativePath !== req.relativePath) {
      return { outcome: 'precondition_failed', statusCode: 412, reason: 'resource_moved' }
    }

    const latest = tracked.file.versions[tracked.file.versions.length - 1]

    if (latest.etag !== req.ifMatch) {
      return { outcome: 'precondition_failed', statusCode: 412, reason: 'etag_mismatch' }
    }

    const nextEtag = `"v${tracked.file.versions.length + 1}"`

    const committed: RemoteVersion = {
      etag: nextEtag,
      sha256: req.contentSha256,
      size: req.size,
      bytes: Buffer.from(req.bytes),
      attemptId: req.attemptId
    }

    tracked.file.versions.push(committed)

    // Simulate the Drive sync engine materializing the new server version locally.
    // If an unsynced local edit existed on disk, preserve the owner's bytes as a conflict copy.
    const fullPath = path.join(root, ...req.relativePath.split('/'))
    const localBefore = readFileSync(fullPath)

    if (sha256(localBefore) !== latest.sha256) {
      const parsed = path.parse(fullPath)
      writeFileSync(path.join(parsed.dir, `${parsed.name}_conflict-20261213-120000${parsed.ext}`), localBefore)
    }

    const engineTemp = `${fullPath}.engine-sync-tmp`
    writeFileSync(engineTemp, req.bytes)
    renameSync(engineTemp, fullPath)

    if (fault === 'drop_after_commit_return') {
      return { outcome: 'ambiguous', reason: 'connection_reset_after_commit' }
    }

    if (fault === 'drop_after_commit_throw') {
      throw new Error('socket hang up after commit')
    }

    return {
      outcome: 'accepted',
      driveRevision: {
        resourceId: tracked.file.resourceId,
        etag: nextEtag,
        resource: { ...tracked.file.resource }
      },
      size: req.size
    }
  })

  const reconcileResourceSpy = vi.fn<
    (query: { attemptId: string; relativePath: string; resourceId: string; resource?: WorkDeliverableDriveResource }) => Promise<WorkDeliverableReconcileFact | null>
  >(async query => {
    if (offline) {return null}

    if (reconcileOfflineCount > 0) {
      reconcileOfflineCount--

      return null
    }

    const tracked = remoteById.get(query.resourceId)

    if (!tracked) {
      return { exists: false }
    }

    const latest = tracked.file.versions[tracked.file.versions.length - 1]

    return {
      exists: true,
      // The fake completes all requests synchronously and retains the complete version history.
      attemptOutcome: tracked.file.versions.some(version => version.attemptId === query.attemptId)
        ? 'committed' : 'not_committed',
      driveRevision: {
        resourceId: tracked.file.resourceId,
        etag: latest.etag,
        resource: { ...tracked.file.resource }
      },
      size: latest.size,
      contentSha256: latest.sha256,
      attemptId: latest.attemptId
    }
  })

  const manifestForSpy = vi.fn(async (paths: readonly string[]) => {
    if (offline) {return null}
    const files = new Map<string, WorkDeliverableManifestEntry | null>()

    for (const relative of paths) {
      const fullPath = path.join(root, ...relative.split('/'))
      let localBytes: Buffer

      try {
        localBytes = readFileSync(fullPath)
      } catch {
        files.set(relative, null)

        continue
      }

      const remote = remoteByPath.get(relative) ?? syncLocalToRemote(relative)

      if (!remote) {
        files.set(relative, null)

        continue
      }

      const latest = remote.versions[remote.versions.length - 1]

      // Real MatrixDrive.manifestFor reports null if local bytes differ from the synced journal version.
      if (sha256(localBytes) !== latest.sha256 || localBytes.length !== latest.size) {
        files.set(relative, null)

        continue
      }

      files.set(relative, {
        etag: latest.etag,
        size: latest.size,
        resource: { ...remote.resource },
        contentSha256: latest.sha256,
        attemptId: latest.attemptId
      })
    }

    return { root, files }
  })

  const openSpy = vi.fn(async () => {})
  const remainingSpy = vi.fn<() => number | undefined>()
  const workspaceSpy = vi.fn(async () => '/Agents/Research')

  const drive: WorkDeliverableDrive = {
    workspace: workspaceSpy,
    target: () => currentTarget,
    remaining: remainingSpy,
    manifestFor: manifestForSpy,
    open: openSpy,
    ...(options.omitCapabilityMethod ? {} : {
      supportsConditionalReplace: () => capabilityOn,
      conditionalReplace: conditionalReplaceSpy,
      reconcileResource: reconcileResourceSpy
    })
  }

  let beforeCommitHook = options.beforeConditionalReplaceCommit

  const makeReceiver = () => new WorkDeliverables(home, python, drive, undefined, undefined, {
    executeNative: executeNativeSpy,
    beforeConditionalReplaceCommit: intent => beforeCommitHook?.(intent)
  })

  const makeHost = () => new WorkDeliverableHost(makeReceiver(), async () => ['research-agent'])
  const signal = new AbortController().signal

  function outputDirFor(artifactId: string): string {
    const dir = path.join(scratch, `.work-output-${artifactId}`)
    mkdirSync(dir, { recursive: true, mode: 0o700 })

    return dir
  }

  function receiptFilePath(artifactId: string): string {
    return path.join(workSessionPaths(owner).work, 'deliverable-receipts', `${artifactId}.json`)
  }

  function readReceiptFile(artifactId: string): WorkDeliverableRecord {
    return JSON.parse(readFileSync(receiptFilePath(artifactId), 'utf8')) as WorkDeliverableRecord
  }

  async function pinAndSettle(
    host: WorkDeliverableHost,
    id: { threadId: string; runId: string; artifactId: string },
    bodyText: string,
    result: WorkDeliverableResult = memoResult
  ) {
    const outputRoot = outputDirFor(id.artifactId)
    const bytes = makeDocxBytes(path.join(outputRoot, result.path), bodyText)
    const pinned = await host.message(owner, { ...id, type: 'work-deliverable-pin', outputRoot }, () => true, signal)
    expect(pinned).toEqual({ type: 'work-deliverable-pinned', artifactId: id.artifactId, accepted: true })
    const ack = await host.message(owner, { ...id, type: 'work-deliverable-settled', result }, () => true, signal)

    return { outputRoot, bytes, ack }
  }

  return {
    home,
    root,
    folder,
    owner,
    scratch,
    signal,
    drive,
    remoteByPath,
    remoteById,
    nativeModes,
    executeNativeSpy,
    conditionalReplaceSpy,
    reconcileResourceSpy,
    manifestForSpy,
    openSpy,
    makeReceiver,
    makeHost,
    outputDirFor,
    receiptFilePath,
    readReceiptFile,
    pinAndSettle,
    ownerSaveAndSync,
    ownerSaveLocalUnsynced,
    ownerRename,
    setTarget: (next: NativeWorkDriveTarget | undefined) => { currentTarget = next },
    setCapabilityOn: (on: boolean) => { capabilityOn = on },
    setOffline: (value: boolean) => { offline = value },
    setReconcileOfflineCount: (count: number) => { reconcileOfflineCount = count },
    setNextFault: (fault: typeof nextFault) => { nextFault = fault },
    setBeforeCommitHook: (hook: typeof beforeCommitHook) => { beforeCommitHook = hook }
  }
}

native('replaces untouched Drive copy for same artifact with updated receipt, version history, and idempotent restart replay', async () => {
  const h = createHarness({ capabilityOn: true })
  const host = h.makeHost()
  const artifactId = randomUUID()
  const idV1 = { threadId: 'thread-1', runId: 'run-1', artifactId }
  const idV2 = { threadId: 'thread-1', runId: 'run-2', artifactId }
  const idV3 = { threadId: 'thread-1', runId: 'run-3', artifactId }

  // First settlement establishes durable receipt with contentSha256 + driveRevision.
  const v1 = await h.pinAndSettle(host, idV1, 'Revision 1 content')
  expect(v1.ack).toEqual({
    type: 'work-deliverable-ack',
    artifactId,
    status: { state: 'saved', artifactId, name: 'Memo.docx' }
  })
  expect(h.conditionalReplaceSpy).not.toHaveBeenCalled()

  const receiptV1 = h.readReceiptFile(artifactId).placementReceipt
  expect(receiptV1).toBeDefined()
  expect(receiptV1?.contentSha256).toBe(sha256(v1.bytes))
  expect(receiptV1?.driveRevision.etag).toBe('"v1"')
  expect(receiptV1?.threadId).toBe('thread-1')

  // Second settlement from same artifact & thread replaces atomically via If-Match.
  const v2 = await h.pinAndSettle(host, idV2, 'Revision 2 content')
  expect(v2.ack).toEqual({
    type: 'work-deliverable-ack',
    artifactId,
    status: { state: 'saved', artifactId, name: 'Memo.docx' }
  })
  expect(h.conditionalReplaceSpy).toHaveBeenCalledTimes(1)
  expect(h.conditionalReplaceSpy).toHaveBeenCalledWith(expect.objectContaining({
    relativePath: 'Agents/Research/deliverables/Memo.docx',
    ifMatch: '"v1"',
    contentSha256: sha256(v2.bytes)
  }), expect.any(AbortSignal))

  expect(readdirSync(h.folder)).toEqual(['Memo.docx'])
  expect(readFileSync(path.join(h.folder, 'Memo.docx'))).toEqual(v2.bytes)

  const remote = h.remoteByPath.get('Agents/Research/deliverables/Memo.docx')!
  expect(remote.versions.map(v => v.etag)).toEqual(['"v1"', '"v2"'])
  expect(remote.versions[0].bytes).toEqual(v1.bytes)
  expect(remote.versions[1].bytes).toEqual(v2.bytes)

  const receiptV2 = h.readReceiptFile(artifactId).placementReceipt
  expect(receiptV2?.contentSha256).toBe(sha256(v2.bytes))
  expect(receiptV2?.driveRevision.etag).toBe('"v2"')
  expect(h.readReceiptFile(artifactId).replaceIntent).toBeUndefined()

  // Restarted host verifies status, opens updated file, and replays idempotently.
  const restarted = h.makeHost()
  expect(await restarted.status(h.owner, idV2)).toEqual({ state: 'saved', artifactId, name: 'Memo.docx' })
  expect(await restarted.open(h.owner, idV2, () => true)).toBe(true)
  expect(h.openSpy).toHaveBeenCalledWith(
    'Agents/Research/deliverables/Memo.docx',
    expect.objectContaining({ ino: lstatSync(path.join(h.folder, 'Memo.docx')).ino })
  )

  const replay = await restarted.message(
    h.owner, { ...idV2, type: 'work-deliverable-settled', result: memoResult }, () => true, h.signal
  )

  expect(replay).toEqual({
    type: 'work-deliverable-ack',
    artifactId,
    status: { state: 'saved', artifactId, name: 'Memo.docx' }
  })
  expect(h.conditionalReplaceSpy).toHaveBeenCalledTimes(1)
  expect(readdirSync(h.folder)).toEqual(['Memo.docx'])

  // Third revision continues replacing cleanly against the updated v2 receipt.
  const v3 = await h.pinAndSettle(restarted, idV3, 'Revision 3 content')
  expect(v3.ack).toEqual({
    type: 'work-deliverable-ack',
    artifactId,
    status: { state: 'saved', artifactId, name: 'Memo.docx' }
  })
  expect(remote.versions.map(v => v.etag)).toEqual(['"v1"', '"v2"', '"v3"'])
  expect(h.readReceiptFile(artifactId).placementReceipt?.contentSha256).toBe(sha256(v3.bytes))
  expect(h.readReceiptFile(artifactId).placementReceipt?.driveRevision.etag).toBe('"v3"')
})

native('places Name (2) when the same basename comes from a different artifact or a different thread', async () => {
  const h = createHarness({ capabilityOn: true })
  const host = h.makeHost()
  const artifactA = randomUUID()
  const artifactB = randomUUID()

  const a1 = await h.pinAndSettle(host, { threadId: 'thread-1', runId: 'run-a1', artifactId: artifactA }, 'Artifact A')
  expect(a1.ack).toMatchObject({ status: { state: 'saved', name: 'Memo.docx' } })

  // Different artifact with the exact same filename never replaces Artifact A's file.
  const b1 = await h.pinAndSettle(host, { threadId: 'thread-1', runId: 'run-b1', artifactId: artifactB }, 'Artifact B')
  expect(b1.ack).toMatchObject({ status: { state: 'saved', name: 'Memo (2).docx' } })
  expect(h.conditionalReplaceSpy).not.toHaveBeenCalled()
  expect(readFileSync(path.join(h.folder, 'Memo.docx'))).toEqual(a1.bytes)
  expect(readFileSync(path.join(h.folder, 'Memo (2).docx'))).toEqual(b1.bytes)

  // Same artifactId but mismatched threadId fails pre-check 1 and falls back to a sibling.
  const receiptA = h.readReceiptFile(artifactA).placementReceipt!
  const otherOutput = path.join(h.home, 'other-thread-out')
  mkdirSync(otherOutput, { mode: 0o700 })
  const otherBytes = makeDocxBytes(path.join(otherOutput, 'Memo.docx'), 'Other thread bytes')
  const receiver = h.makeReceiver()

  const scope = (await receiver.pin(artifactA, 'research-agent', otherOutput, {
    placementId: randomUUID(),
    threadId: 'thread-2'
  }))!

  const outcome = await receiver.receiveWithReceipt(scope, memoResult, h.signal, () => true, {
    threadId: 'thread-2',
    runId: 'run-other-thread',
    priorReceipt: receiptA
  })

  expect(outcome.status).toEqual({ state: 'saved', artifactId: artifactA, name: 'Memo (3).docx' })
  expect(outcome.fallbackSibling).toBe(true)
  expect(h.conditionalReplaceSpy).not.toHaveBeenCalled()
  expect(readFileSync(path.join(h.folder, 'Memo.docx'))).toEqual(a1.bytes)
  expect(readFileSync(path.join(h.folder, 'Memo (3).docx'))).toEqual(otherBytes)
})

native('places Name (2) and keeps hand-edited, renamed, or replaced Drive files untouched', async () => {
  // Case A: Owner edits file in place (same inode, changed bytes).
  {
    const h = createHarness({ capabilityOn: true })
    const host = h.makeHost()
    const artifactId = randomUUID()
    await h.pinAndSettle(host, { threadId: 'thread-1', runId: 'run-1', artifactId }, 'Original v1')
    const ownerEditedBytes = Buffer.from('hand-edited by owner in place')
    h.ownerSaveLocalUnsynced('Agents/Research/deliverables/Memo.docx', ownerEditedBytes, true)

    const v2 = await h.pinAndSettle(host, { threadId: 'thread-1', runId: 'run-2', artifactId }, 'Revised v2')
    expect(v2.ack).toMatchObject({ status: { state: 'saved', name: 'Memo (2).docx' } })
    expect(h.conditionalReplaceSpy).not.toHaveBeenCalled()
    expect(readFileSync(path.join(h.folder, 'Memo.docx'))).toEqual(ownerEditedBytes)
    expect(readFileSync(path.join(h.folder, 'Memo (2).docx'))).toEqual(v2.bytes)
  }

  // Case B: Owner replaces file at same path with a new file (different inode, even identical bytes).
  {
    const h = createHarness({ capabilityOn: true })
    const host = h.makeHost()
    const artifactId = randomUUID()
    const v1 = await h.pinAndSettle(host, { threadId: 'thread-1', runId: 'run-1', artifactId }, 'Original v1')
    const targetPath = path.join(h.folder, 'Memo.docx')
    const oldIno = lstatSync(targetPath).ino
    const replacedTmp = path.join(h.home, 'owner-replaced.docx')
    writeFileSync(replacedTmp, v1.bytes)
    renameSync(replacedTmp, targetPath)
    expect(lstatSync(targetPath).ino).not.toBe(oldIno)

    const v2 = await h.pinAndSettle(host, { threadId: 'thread-1', runId: 'run-2', artifactId }, 'Revised v2')
    expect(v2.ack).toMatchObject({ status: { state: 'saved', name: 'Memo (2).docx' } })
    expect(h.conditionalReplaceSpy).not.toHaveBeenCalled()
    expect(readFileSync(targetPath)).toEqual(v1.bytes)
    expect(readFileSync(path.join(h.folder, 'Memo (2).docx'))).toEqual(v2.bytes)
  }

  // Case C: Owner renames the file in Drive (and optionally places another file at Memo.docx).
  {
    const h = createHarness({ capabilityOn: true })
    const host = h.makeHost()
    const artifactId = randomUUID()
    const v1 = await h.pinAndSettle(host, { threadId: 'thread-1', runId: 'run-1', artifactId }, 'Original v1')
    h.ownerRename('Agents/Research/deliverables/Memo.docx', 'Agents/Research/deliverables/Owner Renamed.docx')
    const ownerReplacement = Buffer.from('another file placed at Memo.docx')
    h.ownerSaveAndSync('Agents/Research/deliverables/Memo.docx', ownerReplacement)

    const v2 = await h.pinAndSettle(host, { threadId: 'thread-1', runId: 'run-2', artifactId }, 'Revised v2')
    expect(v2.ack).toMatchObject({ status: { state: 'saved', name: 'Memo (2).docx' } })
    expect(h.conditionalReplaceSpy).not.toHaveBeenCalled()
    expect(readFileSync(path.join(h.folder, 'Owner Renamed.docx'))).toEqual(v1.bytes)
    expect(readFileSync(path.join(h.folder, 'Memo.docx'))).toEqual(ownerReplacement)
    expect(readFileSync(path.join(h.folder, 'Memo (2).docx'))).toEqual(v2.bytes)
  }
})

native('places Name (2) when the receipt is missing, corrupt, or a legacy receipt lacking hash/revision', async () => {
  // Case A: Receipt file deleted from disk before v2.
  {
    const h = createHarness({ capabilityOn: true })
    const host = h.makeHost()
    const artifactId = randomUUID()
    const v1 = await h.pinAndSettle(host, { threadId: 'thread-1', runId: 'run-1', artifactId }, 'Original v1')
    rmSync(h.receiptFilePath(artifactId))

    const v2 = await h.pinAndSettle(host, { threadId: 'thread-1', runId: 'run-2', artifactId }, 'Revised v2')
    expect(v2.ack).toMatchObject({ status: { state: 'saved', name: 'Memo (2).docx' } })
    expect(h.conditionalReplaceSpy).not.toHaveBeenCalled()
    expect(readFileSync(path.join(h.folder, 'Memo.docx'))).toEqual(v1.bytes)
    expect(readFileSync(path.join(h.folder, 'Memo (2).docx'))).toEqual(v2.bytes)
  }

  // Case B: Receipt file corrupted with invalid JSON before v2.
  {
    const h = createHarness({ capabilityOn: true })
    const host = h.makeHost()
    const artifactId = randomUUID()
    const v1 = await h.pinAndSettle(host, { threadId: 'thread-1', runId: 'run-1', artifactId }, 'Original v1')
    writeFileSync(h.receiptFilePath(artifactId), '{not valid json')

    const v2 = await h.pinAndSettle(host, { threadId: 'thread-1', runId: 'run-2', artifactId }, 'Revised v2')
    expect(v2.ack).toMatchObject({ status: { state: 'saved', name: 'Memo (2).docx' } })
    expect(h.conditionalReplaceSpy).not.toHaveBeenCalled()
    expect(readFileSync(path.join(h.folder, 'Memo.docx'))).toEqual(v1.bytes)
    expect(readFileSync(path.join(h.folder, 'Memo (2).docx'))).toEqual(v2.bytes)
  }

  // Case C: Legacy pre-W1b receipt missing contentSha256 and driveRevision.
  {
    const h = createHarness({ capabilityOn: true })
    const host = h.makeHost()
    const artifactId = randomUUID()
    const v1 = await h.pinAndSettle(host, { threadId: 'thread-1', runId: 'run-1', artifactId }, 'Original v1')
    const legacy = h.readReceiptFile(artifactId)
    delete legacy.placementReceipt
    writeFileSync(h.receiptFilePath(artifactId), JSON.stringify(legacy))

    const v2 = await h.pinAndSettle(host, { threadId: 'thread-1', runId: 'run-2', artifactId }, 'Revised v2')
    expect(v2.ack).toMatchObject({ status: { state: 'saved', name: 'Memo (2).docx' } })
    expect(h.conditionalReplaceSpy).not.toHaveBeenCalled()
    expect(readFileSync(path.join(h.folder, 'Memo.docx'))).toEqual(v1.bytes)
    expect(readFileSync(path.join(h.folder, 'Memo (2).docx'))).toEqual(v2.bytes)
  }
})

native('reconciles pending_reconcile after ambiguous HTTP response drop post-commit with zero Name (2) duplicate', async () => {
  // Subcase 1: Drop HTTP response after Drive commits AND Drive is briefly unreachable for immediate reconcile,
  // verifying durable `pending_reconcile` state on disk before reconciliation succeeds on retry.
  {
    const h = createHarness({ capabilityOn: true })
    const host = h.makeHost()
    const artifactId = randomUUID()
    const idV1 = { threadId: 'thread-1', runId: 'run-1', artifactId }
    const idV2 = { threadId: 'thread-1', runId: 'run-2', artifactId }

    await h.pinAndSettle(host, idV1, 'Original v1')

    h.setNextFault('drop_after_commit_return')
    h.setReconcileOfflineCount(1)

    const v2 = await h.pinAndSettle(host, idV2, 'Committed before drop v2')
    expect(v2.ack).toEqual({
      type: 'work-deliverable-ack',
      artifactId,
      status: { state: 'retry' }
    })

    // Must NOT fall back to Name (2) while ambiguous; durable intent must be `pending_reconcile`.
    expect(readdirSync(h.folder)).toEqual(['Memo.docx'])
    const pendingRecord = h.readReceiptFile(artifactId)
    expect(pendingRecord.replaceIntent?.state).toBe('pending_reconcile')
    expect(pendingRecord.replaceIntent?.newContentSha256).toBe(sha256(v2.bytes))

    // Trigger reconciliation on a restarted host: converges to 1 file with updated receipt and ZERO duplicate.
    const restarted = h.makeHost()

    const reconciledAck = await restarted.message(
      h.owner, { ...idV2, type: 'work-deliverable-settled', result: memoResult }, () => true, h.signal
    )

    expect(reconciledAck).toEqual({
      type: 'work-deliverable-ack',
      artifactId,
      status: { state: 'saved', artifactId, name: 'Memo.docx' }
    })
    expect(h.conditionalReplaceSpy).toHaveBeenCalledTimes(1)
    expect(readdirSync(h.folder)).toEqual(['Memo.docx'])
    expect(readFileSync(path.join(h.folder, 'Memo.docx'))).toEqual(v2.bytes)

    const finalRecord = h.readReceiptFile(artifactId)
    expect(finalRecord.replaceIntent).toBeUndefined()
    expect(finalRecord.placementReceipt?.contentSha256).toBe(sha256(v2.bytes))
    expect(finalRecord.placementReceipt?.driveRevision.etag).toBe('"v2"')
  }

  // Subcase 2: Transport throws right after Drive commits -> immediate reconciliation finishes cleanly with 1 file.
  {
    const h = createHarness({ capabilityOn: true })
    const host = h.makeHost()
    const artifactId = randomUUID()
    await h.pinAndSettle(host, { threadId: 'thread-1', runId: 'run-1', artifactId }, 'Original v1')

    h.setNextFault('drop_after_commit_throw')
    const v2 = await h.pinAndSettle(host, { threadId: 'thread-1', runId: 'run-2', artifactId }, 'Committed before throw v2')
    expect(v2.ack).toEqual({
      type: 'work-deliverable-ack',
      artifactId,
      status: { state: 'saved', artifactId, name: 'Memo.docx' }
    })
    expect(h.conditionalReplaceSpy).toHaveBeenCalledTimes(1)
    expect(h.reconcileResourceSpy).toHaveBeenCalledTimes(1)
    expect(readdirSync(h.folder)).toEqual(['Memo.docx'])
    expect(readFileSync(path.join(h.folder, 'Memo.docx'))).toEqual(v2.bytes)
    expect(h.readReceiptFile(artifactId).placementReceipt?.contentSha256).toBe(sha256(v2.bytes))
    expect(h.readReceiptFile(artifactId).placementReceipt?.driveRevision.etag).toBe('"v2"')
    expect(h.readReceiptFile(artifactId).replaceIntent).toBeUndefined()
  }

  // Subcase 3: Ambiguous response where our commit did NOT land and Drive moved to another writer's revision.
  {
    const h = createHarness({ capabilityOn: true })
    const host = h.makeHost()
    const artifactId = randomUUID()
    const idV1 = { threadId: 'thread-1', runId: 'run-1', artifactId }
    const idV2 = { threadId: 'thread-1', runId: 'run-2', artifactId }
    const v1 = await h.pinAndSettle(host, idV1, 'Original v1')
    const receiptBefore = h.readReceiptFile(artifactId).placementReceipt!

    h.setNextFault('drop_before_commit_return')
    h.setReconcileOfflineCount(1)
    const v2 = await h.pinAndSettle(host, idV2, 'Unlanded v2')
    expect(v2.ack).toEqual({ type: 'work-deliverable-ack', artifactId, status: { state: 'retry' } })

    const ownerBytes = Buffer.from('concurrent owner save while ambiguous')
    h.ownerSaveAndSync('Agents/Research/deliverables/Memo.docx', ownerBytes)

    const reconciled = await host.message(
      h.owner, { ...idV2, type: 'work-deliverable-settled', result: memoResult }, () => true, h.signal
    )

    expect(reconciled).toEqual({
      type: 'work-deliverable-ack',
      artifactId,
      status: { state: 'saved', artifactId, name: 'Memo (2).docx' }
    })
    expect(readFileSync(path.join(h.folder, 'Memo.docx'))).toEqual(ownerBytes)
    expect(readFileSync(path.join(h.folder, 'Memo (2).docx'))).toEqual(v2.bytes)
    expect(h.readReceiptFile(artifactId).placementReceipt).toEqual(receiptBefore)
    expect(v1.bytes).not.toEqual(ownerBytes)
  }
})

native('handles owner save paused between pre-checks and commit: HTTP 412 leaves owner file byte-identical, lands Name (2), and keeps receipt unchanged', async () => {
  const h = createHarness({ capabilityOn: true })
  const host = h.makeHost()
  const artifactId = randomUUID()
  const idV1 = { threadId: 'thread-1', runId: 'run-1', artifactId }
  const idV2 = { threadId: 'thread-1', runId: 'run-2', artifactId }

  await h.pinAndSettle(host, idV1, 'Original v1')
  const receiptBefore = h.readReceiptFile(artifactId).placementReceipt!

  // Pause after every pre-check passed and intent persisted, right before If-Match commit:
  // simulate the owner saving and syncing a newer version to Drive.
  const ownerBytes = Buffer.from('owner save that reached Drive during pause')
  let hookCalled = false
  h.setBeforeCommitHook(async intent => {
    hookCalled = true
    expect(intent.state).toBe('prepared')
    expect(intent.expectedRevision.etag).toBe('"v1"')
    h.ownerSaveAndSync('Agents/Research/deliverables/Memo.docx', ownerBytes)
  })

  const v2 = await h.pinAndSettle(host, idV2, 'Agent revision v2')
  expect(hookCalled).toBe(true)
  expect(h.conditionalReplaceSpy).toHaveBeenCalledTimes(1)
  expect(v2.ack).toEqual({
    type: 'work-deliverable-ack',
    artifactId,
    status: { state: 'saved', artifactId, name: 'Memo (2).docx' }
  })

  // Owner's file is byte-identical to their save, new revision lands as Memo (2).docx, receipt is UNCHANGED.
  expect(readFileSync(path.join(h.folder, 'Memo.docx'))).toEqual(ownerBytes)
  expect(readFileSync(path.join(h.folder, 'Memo (2).docx'))).toEqual(v2.bytes)
  expect(readdirSync(h.folder).sort()).toEqual(['Memo (2).docx', 'Memo.docx'])
  expect(h.readReceiptFile(artifactId).placementReceipt).toEqual(receiptBefore)
  expect(h.readReceiptFile(artifactId).replaceIntent).toBeUndefined()
})

native('places Name (2) on targets with conditional replacement capability OFF (explicit false and default omitted) with zero rename-over or in-place overwrite calls', async () => {
  for (const config of [
    { capabilityOn: false, omitCapabilityMethod: false },
    { capabilityOn: false, omitCapabilityMethod: true }
  ]) {
    const h = createHarness(config)
    const host = h.makeHost()
    const artifactId = randomUUID()
    const idV1 = { threadId: 'thread-1', runId: 'run-1', artifactId }
    const idV2 = { threadId: 'thread-1', runId: 'run-2', artifactId }

    const v1 = await h.pinAndSettle(host, idV1, 'Original v1')
    const originalPath = path.join(h.folder, 'Memo.docx')
    const originalIno = lstatSync(originalPath).ino
    const receiptBefore = h.readReceiptFile(artifactId).placementReceipt!

    h.nativeModes.length = 0

    // Every pre-check would pass (same artifact, same thread, same target, untouched file, clean Drive),
    // yet capability is OFF -> must land as Name (2) via exclusive rename only.
    const v2 = await h.pinAndSettle(host, idV2, 'Revised v2')
    expect(v2.ack).toEqual({
      type: 'work-deliverable-ack',
      artifactId,
      status: { state: 'saved', artifactId, name: 'Memo (2).docx' }
    })

    expect(h.conditionalReplaceSpy).not.toHaveBeenCalled()
    // Only exclusive work-place + read-only work-probe calls were made; zero work-stage or overwrite calls.
    expect(h.nativeModes).toEqual(['work-place', 'work-probe'])
    expect(lstatSync(originalPath).ino).toBe(originalIno)
    expect(readFileSync(originalPath)).toEqual(v1.bytes)
    expect(readFileSync(path.join(h.folder, 'Memo (2).docx'))).toEqual(v2.bytes)
    expect(h.readReceiptFile(artifactId).placementReceipt).toEqual(receiptBefore)
  }
})

native('recovers cleanly from a crash between durable intent and commit without leaving partial files', async () => {
  // Subcase A: Crash after persisting `prepared` intent, BEFORE sending commit; Drive still at v1.
  {
    const h = createHarness({ capabilityOn: true })
    const host = h.makeHost()
    const artifactId = randomUUID()
    const idV1 = { threadId: 'thread-1', runId: 'run-1', artifactId }
    const idV2 = { threadId: 'thread-1', runId: 'run-2', artifactId }

    await h.pinAndSettle(host, idV1, 'Original v1')

    h.setBeforeCommitHook(() => {
      throw new Error('simulated crash between intent and commit')
    })
    const crashed = await h.pinAndSettle(host, idV2, 'Revised v2 after crash')
    expect(crashed.ack).toEqual({ type: 'work-deliverable-ack', artifactId, status: { state: 'retry' } })
    expect(h.conditionalReplaceSpy).not.toHaveBeenCalled()
    expect(h.readReceiptFile(artifactId).replaceIntent?.state).toBe('prepared')

    // Restart and recover: reconciles Drive (still v1), completes replacement cleanly.
    h.setBeforeCommitHook(undefined)
    const restarted = h.makeHost()

    const recovered = await restarted.message(
      h.owner, { ...idV2, type: 'work-deliverable-settled', result: memoResult }, () => true, h.signal
    )

    expect(recovered).toEqual({
      type: 'work-deliverable-ack',
      artifactId,
      status: { state: 'saved', artifactId, name: 'Memo.docx' }
    })
    expect(readdirSync(h.folder)).toEqual(['Memo.docx'])
    expect(readFileSync(path.join(h.folder, 'Memo.docx'))).toEqual(crashed.bytes)
    expect(h.readReceiptFile(artifactId).replaceIntent).toBeUndefined()
    expect(h.readReceiptFile(artifactId).placementReceipt?.contentSha256).toBe(sha256(crashed.bytes))
  }

  // Subcase B: Crash after persisting `prepared` intent; owner saves to Drive during crash outage;
  // restarted process (with a different mainInstance) recovers cleanly to Name (2) leaving owner's file intact.
  {
    const h = createHarness({ capabilityOn: true })
    const host = h.makeHost()
    const artifactId = randomUUID()
    const idV1 = { threadId: 'thread-1', runId: 'run-1', artifactId }
    const idV2 = { threadId: 'thread-1', runId: 'run-2', artifactId }

    await h.pinAndSettle(host, idV1, 'Original v1')
    const receiptBefore = h.readReceiptFile(artifactId).placementReceipt!

    h.setBeforeCommitHook(() => {
      throw new Error('simulated crash between intent and commit')
    })
    const crashed = await h.pinAndSettle(host, idV2, 'Revised v2 during outage')
    expect(crashed.ack).toEqual({ type: 'work-deliverable-ack', artifactId, status: { state: 'retry' } })

    const ownerBytes = Buffer.from('owner edited during Desktop crash')
    h.ownerSaveAndSync('Agents/Research/deliverables/Memo.docx', ownerBytes)

    // Simulate a fresh process restart by changing stored scope.mainInstance.
    const stored = h.readReceiptFile(artifactId)

    if (stored.runs?.[idV2.runId]?.scope) {
      stored.runs[idV2.runId].scope!.mainInstance = randomUUID()
      writeFileSync(h.receiptFilePath(artifactId), JSON.stringify(stored))
    }

    h.setBeforeCommitHook(undefined)
    const restarted = h.makeHost()

    const recovered = await restarted.message(
      h.owner, { ...idV2, type: 'work-deliverable-settled', result: memoResult }, () => true, h.signal
    )

    expect(recovered).toEqual({
      type: 'work-deliverable-ack',
      artifactId,
      status: { state: 'saved', artifactId, name: 'Memo (2).docx' }
    })
    expect(readFileSync(path.join(h.folder, 'Memo.docx'))).toEqual(ownerBytes)
    expect(readFileSync(path.join(h.folder, 'Memo (2).docx'))).toEqual(crashed.bytes)
    expect(h.readReceiptFile(artifactId).placementReceipt).toEqual(receiptBefore)
    expect(h.readReceiptFile(artifactId).replaceIntent).toBeUndefined()
  }

  // Subcase C: Crash right after Drive committed If-Match while `prepared` intent was still on disk;
  // restarted host reconciles Drive, sees commit landed, updates receipt, zero Name (2) duplicate.
  {
    const h = createHarness({ capabilityOn: true })
    const host = h.makeHost()
    const artifactId = randomUUID()
    const idV1 = { threadId: 'thread-1', runId: 'run-1', artifactId }
    const idV2 = { threadId: 'thread-1', runId: 'run-2', artifactId }

    await h.pinAndSettle(host, idV1, 'Original v1')

    h.setBeforeCommitHook(async intent => {
      // Simulate Drive committing our If-Match request right before Desktop dies prior to updating receipt.
      const tracked = h.remoteByPath.get('Agents/Research/deliverables/Memo.docx')!
      const bytes = readFileSync(path.join(h.outputDirFor(artifactId), 'Memo.docx'))
      tracked.versions.push({
        etag: '"v2"',
        sha256: intent.newContentSha256,
        size: intent.newSize,
        bytes,
        attemptId: intent.attemptId
      })
      writeFileSync(path.join(h.folder, 'Memo.docx'), bytes)
      throw new Error('simulated crash immediately after server commit before receipt update')
    })

    const crashed = await h.pinAndSettle(host, idV2, 'Committed before crash v2')
    expect(crashed.ack).toEqual({ type: 'work-deliverable-ack', artifactId, status: { state: 'retry' } })
    expect(h.readReceiptFile(artifactId).replaceIntent?.state).toBe('prepared')

    h.setBeforeCommitHook(undefined)
    const restarted = h.makeHost()

    const recovered = await restarted.message(
      h.owner, { ...idV2, type: 'work-deliverable-settled', result: memoResult }, () => true, h.signal
    )

    expect(recovered).toEqual({
      type: 'work-deliverable-ack',
      artifactId,
      status: { state: 'saved', artifactId, name: 'Memo.docx' }
    })
    expect(h.conditionalReplaceSpy).not.toHaveBeenCalled()
    expect(readdirSync(h.folder)).toEqual(['Memo.docx'])
    expect(readFileSync(path.join(h.folder, 'Memo.docx'))).toEqual(crashed.bytes)
    expect(h.readReceiptFile(artifactId).replaceIntent).toBeUndefined()
    expect(h.readReceiptFile(artifactId).placementReceipt?.contentSha256).toBe(sha256(crashed.bytes))
    expect(h.readReceiptFile(artifactId).placementReceipt?.driveRevision.etag).toBe('"v2"')
  }
})

function revisions() {
  const artifactId = randomUUID()
  const run = (runId: string) => ({ threadId: 'thread-1', artifactId, runId })

  return { first: run('v1'), second: run('v2'), third: run('v3'), artifactId }
}

native('persists pending before send and waits through incomplete or stale Drive observations', async () => {
  const h = createHarness()
  const host = h.makeHost()
  const { first, second, artifactId } = revisions()
  await h.pinAndSettle(host, first, 'first')
  const original = h.readReceiptFile(artifactId).placementReceipt!
  const send = h.conditionalReplaceSpy.getMockImplementation()!
  let atSend: WorkDeliverableReplaceIntent | undefined
  h.conditionalReplaceSpy.mockImplementationOnce(async request => {
    atSend = h.readReceiptFile(artifactId).replaceIntent

    return send(request)
  })
  h.setNextFault('drop_after_commit_throw')
  h.reconcileResourceSpy.mockResolvedValueOnce({ exists: true })
    .mockResolvedValueOnce({ exists: true, driveRevision: original.driveRevision })
    .mockResolvedValueOnce({ exists: true, driveRevision: { ...original.driveRevision, etag: '"v2"' } })

  const revised = await h.pinAndSettle(host, second, 'second')
  expect(atSend?.state).toBe('pending_reconcile')
  expect(revised.ack).toMatchObject({ status: { state: 'retry' } })
  const restarted = h.makeHost()
  expect(await restarted.status(h.owner, second)).toEqual({ state: 'retry' })
  expect(await restarted.status(h.owner, second)).toEqual({ state: 'retry' })
  expect(h.readReceiptFile(artifactId).replaceIntent).toEqual(atSend)
  expect(await restarted.status(h.owner, second)).toMatchObject({ state: 'saved' })
  expect(h.reconcileResourceSpy).toHaveBeenLastCalledWith(expect.objectContaining({ attemptId: atSend!.attemptId }), undefined)
  expect(h.readReceiptFile(artifactId).placementReceipt?.contentSha256).toBe(sha256(revised.bytes))
  expect(h.conditionalReplaceSpy).toHaveBeenCalledTimes(1)
  expect(readdirSync(h.folder)).toEqual(['Memo.docx'])
})

native('keeps the pending run and its staged bytes when another run settles into the same output directory', async () => {
  const h = createHarness()
  const host = h.makeHost()
  const { first, second, third, artifactId } = revisions()
  const initial = await h.pinAndSettle(host, first, 'first')
  h.setNextFault('drop_before_commit_return')
  h.setReconcileOfflineCount(1)
  const pending = await h.pinAndSettle(host, second, 'pending')
  const intent = h.readReceiptFile(artifactId).replaceIntent!
  expect(intent.state).toBe('pending_reconcile')
  const later = await h.pinAndSettle(host, third, 'later')
  expect(later.ack).toMatchObject({ status: { state: 'saved', name: 'Memo (2).docx' } })
  expect(h.readReceiptFile(artifactId).replaceIntent).toEqual(intent)

  const restarted = h.makeHost()

  const [status, replay] = await Promise.all([
    restarted.status(h.owner, second),
    restarted.message(h.owner, { ...second, type: 'work-deliverable-settled', result: memoResult }, () => true, h.signal)
  ])

  expect(status).toMatchObject({ state: 'saved', name: 'Memo (3).docx' })
  expect(replay).toMatchObject({ status })
  expect(readFileSync(path.join(h.folder, 'Memo.docx'))).toEqual(initial.bytes)
  expect(readFileSync(path.join(h.folder, 'Memo (2).docx'))).toEqual(later.bytes)
  expect(readFileSync(path.join(h.folder, 'Memo (3).docx'))).toEqual(pending.bytes)
  expect(h.conditionalReplaceSpy).toHaveBeenCalledTimes(1)
  expect(h.readReceiptFile(artifactId).replaceIntent).toBeUndefined()
})

native('resumes prepared bytes across process restart even when the output has been removed', async () => {
  const h = createHarness()
  const host = h.makeHost()
  const { first, second, artifactId } = revisions()
  await h.pinAndSettle(host, first, 'first')
  h.setBeforeCommitHook(() => {throw new Error('crash')})
  const pending = await h.pinAndSettle(host, second, 'staged')
  rmSync(path.join(pending.outputRoot, 'Memo.docx'))
  const stored = h.readReceiptFile(artifactId)
  stored.runs![second.runId].scope!.mainInstance = randomUUID()
  writeFileSync(h.receiptFilePath(artifactId), JSON.stringify(stored))
  h.setBeforeCommitHook(undefined)
  expect(await h.makeHost().status(h.owner, second)).toMatchObject({ state: 'saved' })
  expect(readFileSync(path.join(h.folder, 'Memo.docx'))).toEqual(pending.bytes)
  expect(h.conditionalReplaceSpy).toHaveBeenCalledTimes(1)
})

native('does not rebind an older replacement to a later revision on status, open or repeated settlement', async () => {
  const h = createHarness()
  const host = h.makeHost()
  const { first, second, third, artifactId } = revisions()
  await h.pinAndSettle(host, first, 'first')
  await h.pinAndSettle(host, second, 'second')
  const latest = await h.pinAndSettle(host, third, 'third')
  const restarted = h.makeHost()
  expect(await restarted.status(h.owner, second)).toEqual({ state: 'changed' })
  expect(await restarted.open(h.owner, second, () => true)).toBe(false)
  expect(h.openSpy).not.toHaveBeenCalled()

  for (let i = 0; i < 2; i++) {
    const replay = await restarted.message(
      h.owner, { ...second, type: 'work-deliverable-settled', result: memoResult }, () => true, h.signal
    )

    expect(replay).toMatchObject({ status: { state: 'changed' } })
  }

  expect(h.conditionalReplaceSpy).toHaveBeenCalledTimes(2)
  expect(h.readReceiptFile(artifactId).placementReceipt?.contentSha256).toBe(sha256(latest.bytes))
  expect(await restarted.open(h.owner, third, () => true)).toBe(true)
  expect(readdirSync(h.folder)).toEqual(['Memo.docx'])
})

native('never promotes an owner replacement with identical bytes into a trusted inode during status', async () => {
  const h = createHarness()
  const host = h.makeHost()
  const { first, second, third, artifactId } = revisions()
  await h.pinAndSettle(host, first, 'first')
  const revision = await h.pinAndSettle(host, second, 'second')
  const receipt = h.readReceiptFile(artifactId).placementReceipt!
  h.ownerSaveLocalUnsynced(receipt.relativePath, revision.bytes, false)
  expect(await host.status(h.owner, second)).toEqual({ state: 'changed' })
  expect(await host.open(h.owner, second, () => true)).toBe(false)
  const next = await h.pinAndSettle(host, third, 'third')
  expect(next.ack).toMatchObject({ status: { name: 'Memo (2).docx' } })
  expect(h.conditionalReplaceSpy).toHaveBeenCalledTimes(1)
  expect(h.readReceiptFile(artifactId).placementReceipt).toEqual(receipt)
})

native('rechecks the capability at commit and recovers the validated sibling after a refusal crash', async () => {
  const h = createHarness()
  const host = h.makeHost()
  const { first, second, artifactId } = revisions()
  await h.pinAndSettle(host, first, 'first')
  const original = h.readReceiptFile(artifactId).placementReceipt
  h.setBeforeCommitHook(() => {
    h.setCapabilityOn(false)
    h.executeNativeSpy.mockRejectedValueOnce(new Error('crash before exclusive placement'))
  })
  const pending = await h.pinAndSettle(host, second, 'second')
  expect(pending.ack).toMatchObject({ status: { state: 'retry' } })
  expect(h.readReceiptFile(artifactId).runs![second.runId].fallbackSibling).toBe(true)
  h.setCapabilityOn(true)
  rmSync(path.join(pending.outputRoot, 'Memo.docx'))
  const restarted = h.makeHost()
  expect(await restarted.status(h.owner, second)).toMatchObject({ state: 'saved', name: 'Memo (2).docx' })
  expect(h.conditionalReplaceSpy).not.toHaveBeenCalled()
  expect(h.readReceiptFile(artifactId).placementReceipt).toEqual(original)
  expect(readFileSync(path.join(h.folder, 'Memo (2).docx'))).toEqual(pending.bytes)
})

native('a crash at intent removal cannot leave a completed replacement eligible for a second write', async () => {
  const h = createHarness()
  const host = h.makeHost()
  const { first, second, artifactId } = revisions()
  await h.pinAndSettle(host, first, 'first')
  const write = sessionFiles.writeFileDurably

  const spy = vi.spyOn(sessionFiles, 'writeFileDurably').mockImplementation((file, data) => {
    write(file, data)
    const stored = JSON.parse(data) as WorkDeliverableRecord

    if (!stored.replaceIntent && stored.placementReceipt?.driveRevision.etag === '"v2"') {
      throw new Error('crash immediately after atomic write')
    }
  })

  try {
    const interrupted = await h.pinAndSettle(host, second, 'second')
    expect(interrupted.ack).toMatchObject({ status: { state: 'retry' } })
  } finally {
    spy.mockRestore()
  }

  const stored = h.readReceiptFile(artifactId)
  expect(stored.replaceIntent).toBeUndefined()
  expect(stored.runs![second.runId]).toMatchObject({
    replaced: true, receipt: stored.placementReceipt, status: { state: 'saved' }
  })

  const replay = await h.makeHost().message(
    h.owner, { ...second, type: 'work-deliverable-settled', result: memoResult }, () => true, h.signal
  )

  expect(replay).toMatchObject({ status: { state: 'saved' } })
  expect(h.conditionalReplaceSpy).toHaveBeenCalledTimes(1)
})

native('does not trust a successful response for the wrong resource or ETag', async () => {
  const h = createHarness()
  const host = h.makeHost()
  const { first, second, artifactId } = revisions()
  await h.pinAndSettle(host, first, 'first')
  const original = h.readReceiptFile(artifactId).placementReceipt
  h.conditionalReplaceSpy.mockResolvedValueOnce({
    outcome: 'accepted', driveRevision: { resourceId: 'unrelated', etag: '"v2"' }
  })
  h.setReconcileOfflineCount(1)
  const pending = await h.pinAndSettle(host, second, 'second')
  expect(pending.ack).toMatchObject({ status: { state: 'retry' } })
  expect(h.readReceiptFile(artifactId).replaceIntent?.state).toBe('pending_reconcile')
  expect(h.readReceiptFile(artifactId).placementReceipt).toEqual(original)
  expect(readdirSync(h.folder)).toEqual(['Memo.docx'])
  expect(await host.status(h.owner, second)).toMatchObject({ state: 'saved', name: 'Memo (2).docx' })
  expect(h.readReceiptFile(artifactId).placementReceipt).toEqual(original)
})

native('a new run after a legacy record stays idempotent when it establishes the first durable receipt', async () => {
  const h = createHarness()
  const host = h.makeHost()
  const { first, second, artifactId } = revisions()
  await h.pinAndSettle(host, first, 'first')
  const legacy = h.readReceiptFile(artifactId)
  delete legacy.runs
  delete legacy.placementReceipt
  writeFileSync(h.receiptFilePath(artifactId), JSON.stringify(legacy))
  const placed = await h.pinAndSettle(host, second, 'second')
  expect(placed.ack).toMatchObject({ status: { name: 'Memo (2).docx' } })
  expect(await host.status(h.owner, first)).toMatchObject({ state: 'saved', name: 'Memo.docx' })

  const replay = await h.makeHost().message(
    h.owner, { ...second, type: 'work-deliverable-settled', result: memoResult }, () => true, h.signal
  )

  expect(replay).toEqual(placed.ack)
  expect(h.conditionalReplaceSpy).not.toHaveBeenCalled()
  expect(h.readReceiptFile(artifactId).placementReceipt?.contentSha256).toBe(sha256(placed.bytes))
})
