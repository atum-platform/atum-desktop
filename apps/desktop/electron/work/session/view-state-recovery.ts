import {
  isLoopbackWorkOrigin,
  parseConfirmedViewStateOrigins,
  type WorkViewStateCandidate,
  type WorkViewStateImportPayload
} from '../sidecar/view-state-contract'

import { readJson, removeDurably, writeFileDurably } from './files'
import { readChromiumLoopbackViewState } from './leveldb-reader'
import { workPartitionLevelDbPath, type WorkSessionAccount, type WorkSessionPaths } from './paths'

export interface WorkViewStateImportMarker {
  version: 1
  targetOrigin: string
  importedOrigins: string[]
  updatedAt: string
}

export function readViewStateImportMarker(path: string): WorkViewStateImportMarker | undefined {
  let raw: unknown

  try {
    raw = readJson(path)
  } catch {
    return undefined
  }

  if (!raw || typeof raw !== 'object') {
    return undefined
  }

  const row = raw as Record<string, unknown>
  const origins = parseConfirmedViewStateOrigins(row.importedOrigins)

  if (row.version !== 1 || !isLoopbackWorkOrigin(row.targetOrigin) || !origins || typeof row.updatedAt !== 'string') {
    return undefined
  }

  return {
    version: 1,
    targetOrigin: row.targetOrigin,
    importedOrigins: origins,
    updatedAt: row.updatedAt
  }
}

export interface WorkViewStateRecoveryOptions {
  /** Electron `userData` directory holding `Partitions/atum-work-<key>/Local Storage/leveldb`. */
  userData: string
  /** Optional override for tests to point directly at a fixture LevelDB directory. */
  levelDbPathFor?(account: WorkSessionAccount): string
  /** Optional reader override for tests. */
  readLevelDb?(levelDbDir: string): WorkViewStateCandidate[]
}

interface CapturedSnapshot {
  candidates: WorkViewStateCandidate[]
  /** Origin that last read this snapshot; if a later read comes from a different origin, re-capture fresh state. */
  servedOrigin?: string
}

/**
 * Offline LevelDB copy-and-recovery coordinator for one Desktop instance.
 *
 * Captures candidate view-state records from a temporary copy of the account partition's
 * `Local Storage/leveldb` BEFORE any view is created and BEFORE any `clearPartition` runs.
 * Refreshes automatically on every explicit `capture()` (start/restart/update) and whenever
 * recovery is requested for a new origin in the same process.
 * Writes `work/view-state-import.json` only after the Work page confirms import, so a crash
 * before confirmation simply re-runs the idempotent import on the next launch.
 */
export class WorkViewStateRecovery {
  private readonly snapshots = new Map<string, CapturedSnapshot>()

  constructor(private readonly options: WorkViewStateRecoveryOptions) {}

  capture(account: WorkSessionAccount): WorkViewStateCandidate[] {
    const levelDbDir = this.options.levelDbPathFor
      ? this.options.levelDbPathFor(account)
      : workPartitionLevelDbPath(this.options.userData, account.key)

    let candidates: WorkViewStateCandidate[]

    try {
      candidates = (this.options.readLevelDb ?? readChromiumLoopbackViewState)(levelDbDir)
    } catch {
      candidates = []
    }

    this.snapshots.set(account.root, { candidates, servedOrigin: undefined })

    return candidates
  }

  readPending(account: WorkSessionAccount, paths: WorkSessionPaths, currentOrigin: string): WorkViewStateImportPayload {
    if (!isLoopbackWorkOrigin(currentOrigin)) {
      return { version: 1, candidates: [] }
    }

    let snapshot = this.snapshots.get(account.root)

    // Refresh from a fresh offline LevelDB copy whenever the live origin changed in the same
    // Desktop process since the previous snapshot was served.
    if (snapshot && snapshot.servedOrigin !== undefined && snapshot.servedOrigin !== currentOrigin) {
      this.capture(account)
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
    if (!isLoopbackWorkOrigin(currentOrigin)) {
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
    removeDurably(paths.viewStateImport)
  }
}
