import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync } from 'node:fs'
import { dirname } from 'node:path'

import { z } from 'zod'

import {
  isLoopbackWorkOrigin,
  isValidViewStateJsonObject,
  parseConfirmedViewStateOrigins,
  utf8ByteLength,
  WORK_VIEW_STATE_MAX_CANDIDATE_BYTES,
  WORK_VIEW_STATE_MAX_CANDIDATES,
  type WorkViewStateCandidate,
  type WorkViewStateImportPayload,
  type WorkViewStateMirrorUpdate
} from '../sidecar/view-state-contract'

import { removeDurably, writeFileDurably } from './files'
import { type WorkSessionAccount, workSessionPaths, type WorkSessionPaths } from './paths'

/** Hard upper bound on the mirrored JSON file on disk (8 MiB) to refuse malformed/inflated inputs. */
const MAX_MIRROR_FILE_BYTES = 8 * 1024 * 1024

// The account root and its Work directory are fixed by main. Neither may redirect the
// atomic writer (including its .next file) or a read into another account's home.
export function assertWorkStateDirectory(work: string): void {
  for (const dir of [dirname(work), work]) {
    if (lstatSync(dir, { throwIfNoEntry: false })?.isDirectory() === false) {
      throw new Error('work_state_directory_invalid')
    }
  }
}

function safeViewStatePath(file: string): boolean {
  try {
    assertWorkStateDirectory(dirname(file))

    return lstatSync(file, { throwIfNoEntry: false })?.isFile() !== false
  } catch {
    return false
  }
}

function readViewStateJson(file: string): unknown {
  if (!safeViewStatePath(file)) {return undefined}
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const stat = fstatSync(fd)
    if (!stat.isFile() || stat.size > MAX_MIRROR_FILE_BYTES) {return undefined}

    return JSON.parse(readFileSync(fd, 'utf8'))
  } finally {
    closeSync(fd)
  }
}

export interface WorkViewStateImportMarker {
  version: 1
  targetOrigin: string
  importedOrigins: string[]
  updatedAt: string
}

interface WorkViewStateMirrorFile {
  version: 1
  origins: WorkViewStateCandidate[]
}

function normalizeCandidate(
  origin: string,
  lastModifiedMs: number,
  rightPanelState?: string,
  presentationSlideState?: string
): WorkViewStateCandidate | undefined {
  if (!isLoopbackWorkOrigin(origin)) {
    return undefined
  }

  const validRight = isValidViewStateJsonObject(rightPanelState) ? rightPanelState : undefined
  const validSlide = isValidViewStateJsonObject(presentationSlideState) ? presentationSlideState : undefined

  if (!validRight && !validSlide) {
    return undefined
  }

  const rightBytes = validRight ? utf8ByteLength(validRight) : 0
  const slideBytes = validSlide ? utf8ByteLength(validSlide) : 0
  const ts = Number.isFinite(lastModifiedMs) && lastModifiedMs >= 0 ? Math.floor(lastModifiedMs) : 0

  if (rightBytes + slideBytes <= WORK_VIEW_STATE_MAX_CANDIDATE_BYTES) {
    return {
      origin,
      lastModifiedMs: ts,
      ...(validRight ? { rightPanelState: validRight } : {}),
      ...(validSlide ? { presentationSlideState: validSlide } : {})
    }
  }

  // Combined payload exceeded the 1 MiB candidate budget: retain whichever single entry fits.
  if (validRight && rightBytes <= WORK_VIEW_STATE_MAX_CANDIDATE_BYTES) {
    return { origin, lastModifiedMs: ts, rightPanelState: validRight }
  }

  if (validSlide && slideBytes <= WORK_VIEW_STATE_MAX_CANDIDATE_BYTES) {
    return { origin, lastModifiedMs: ts, presentationSlideState: validSlide }
  }

  return undefined
}

const mirrorEntrySchema = z.object({
  origin: z.string(),
  lastModifiedMs: z.number().optional().catch(0),
  rightPanelState: z.string().optional().catch(undefined),
  presentationSlideState: z.string().optional().catch(undefined)
})

const mirrorEnvelopeSchema = z.object({
  version: z.literal(1),
  origins: z.array(z.unknown())
})

const importMarkerSchema = z.object({
  version: z.literal(1),
  targetOrigin: z.string().refine(isLoopbackWorkOrigin),
  importedOrigins: z.unknown(),
  updatedAt: z.string()
})

export function readViewStateMirror(filePath: string): WorkViewStateCandidate[] {
  let raw: unknown

  try {
    raw = readViewStateJson(filePath)
  } catch {
    return []
  }

  const envelope = mirrorEnvelopeSchema.safeParse(raw)

  if (!envelope.success) {
    return []
  }

  const byOrigin = new Map<string, WorkViewStateCandidate>()

  for (const item of envelope.data.origins) {
    const entry = mirrorEntrySchema.safeParse(item)

    if (!entry.success) {
      continue
    }

    const normalized = normalizeCandidate(
      entry.data.origin,
      entry.data.lastModifiedMs ?? 0,
      entry.data.rightPanelState,
      entry.data.presentationSlideState
    )

    if (!normalized) {
      continue
    }

    const existing = byOrigin.get(normalized.origin)

    if (!existing || normalized.lastModifiedMs >= existing.lastModifiedMs) {
      byOrigin.set(normalized.origin, normalized)
    }
  }

  return [...byOrigin.values()]
    .sort((a, b) => b.lastModifiedMs - a.lastModifiedMs || a.origin.localeCompare(b.origin))
    .slice(0, WORK_VIEW_STATE_MAX_CANDIDATES)
}

export function readViewStateImportMarker(filePath: string): WorkViewStateImportMarker | undefined {
  let raw: unknown

  try {
    raw = readViewStateJson(filePath)
  } catch {
    return undefined
  }

  const parsed = importMarkerSchema.safeParse(raw)

  if (!parsed.success) {
    return undefined
  }

  const origins = parseConfirmedViewStateOrigins(parsed.data.importedOrigins)

  if (!origins) {
    return undefined
  }

  return {
    version: 1,
    targetOrigin: parsed.data.targetOrigin,
    importedOrigins: origins,
    updatedAt: parsed.data.updatedAt
  }
}

interface CapturedSnapshot {
  candidates: WorkViewStateCandidate[]
  servedOrigin?: string
}

/**
 * Lean JSON mirror & recovery coordinator for Work view state (`rightPanel` + `presentationSlide`).
 *
 * Replaces binary Chromium LevelDB/Snappy parsing with an atomic, bounded JSON mirror
 * (`work/view-state.json`) updated by the owner preload and read across loopback port changes.
 */
export class WorkViewStateRecovery {
  private readonly snapshots = new Map<string, CapturedSnapshot>()

  capture(account: WorkSessionAccount, paths: WorkSessionPaths = workSessionPaths(account)): WorkViewStateCandidate[] {
    const candidates = readViewStateMirror(paths.viewStateMirror)
    this.snapshots.set(account.root, { candidates, servedOrigin: undefined })

    return candidates
  }

  recordState(
    account: WorkSessionAccount,
    paths: WorkSessionPaths,
    origin: string,
    update: WorkViewStateMirrorUpdate,
    now: Date = new Date()
  ): boolean {
    if (!isLoopbackWorkOrigin(origin) || !safeViewStatePath(paths.viewStateMirror)) {
      return false
    }

    const existing = readViewStateMirror(paths.viewStateMirror)
    const previous = existing.find(entry => entry.origin === origin)
    const nextRight =
      update.rightPanelState === undefined
        ? previous?.rightPanelState
        : update.rightPanelState ?? undefined
    const nextSlide =
      update.presentationSlideState === undefined
        ? previous?.presentationSlideState
        : update.presentationSlideState ?? undefined

    if (Buffer.byteLength(nextRight ?? '') + Buffer.byteLength(nextSlide ?? '') > WORK_VIEW_STATE_MAX_CANDIDATE_BYTES) {
      return false
    }
    const nextCandidate = normalizeCandidate(origin, now.getTime(), nextRight, nextSlide)
    const rest = existing.filter(entry => entry.origin !== origin)
    const origins = (nextCandidate ? [nextCandidate, ...rest] : rest)
      .sort((a, b) => b.lastModifiedMs - a.lastModifiedMs || a.origin.localeCompare(b.origin))
      .slice(0, WORK_VIEW_STATE_MAX_CANDIDATES)

    const payload: WorkViewStateMirrorFile = { version: 1, origins }
    // Bound the serialized bytes too. Quoting JSON strings can nearly double their disk size.
    let encoded = JSON.stringify(payload)
    while (Buffer.byteLength(encoded) > MAX_MIRROR_FILE_BYTES) {
      origins.pop()
      encoded = JSON.stringify(payload)
    }
    writeFileDurably(paths.viewStateMirror, encoded)
    this.snapshots.set(account.root, { candidates: origins, servedOrigin: undefined })

    return true
  }

  readPending(account: WorkSessionAccount, paths: WorkSessionPaths, currentOrigin: string): WorkViewStateImportPayload {
    if (!isLoopbackWorkOrigin(currentOrigin)) {
      return { version: 1, candidates: [] }
    }

    let snapshot = this.snapshots.get(account.root)

    if (!snapshot || (snapshot.servedOrigin !== undefined && snapshot.servedOrigin !== currentOrigin)) {
      this.capture(account, paths)
      snapshot = this.snapshots.get(account.root)
    }

    if (snapshot) {
      snapshot.servedOrigin = currentOrigin
    }

    const captured = snapshot?.candidates ?? []
    const marker = readViewStateImportMarker(paths.viewStateImport)
    const alreadyImported = marker && marker.targetOrigin === currentOrigin
      ? new Set(marker.importedOrigins)
      : new Set<string>()

    const candidates = captured.filter(
      candidate => candidate.origin !== currentOrigin && !alreadyImported.has(candidate.origin)
    )

    return { version: 1, candidates }
  }

  confirmImported(
    account: WorkSessionAccount,
    paths: WorkSessionPaths,
    currentOrigin: string,
    origins: readonly string[],
    now: Date = new Date()
  ): boolean {
    if (!isLoopbackWorkOrigin(currentOrigin) || !safeViewStatePath(paths.viewStateImport)) {
      return false
    }

    const parsed = parseConfirmedViewStateOrigins(origins)

    if (!parsed) {
      return false
    }

    const filtered = parsed.filter(origin => origin !== currentOrigin)
    const existing = readViewStateImportMarker(paths.viewStateImport)
    const merged = existing && existing.targetOrigin === currentOrigin
      ? [...new Set([...existing.importedOrigins, ...filtered])]
      : filtered

    const marker: WorkViewStateImportMarker = {
      version: 1,
      targetOrigin: currentOrigin,
      importedOrigins: merged,
      updatedAt: now.toISOString()
    }

    writeFileDurably(paths.viewStateImport, JSON.stringify(marker, null, 2) + '\n')

    return true
  }

  clear(account: WorkSessionAccount, paths: WorkSessionPaths): void {
    this.snapshots.delete(account.root)
    assertWorkStateDirectory(paths.work)
    removeDurably(paths.viewStateImport)
    removeDurably(paths.viewStateMirror)
  }
}
