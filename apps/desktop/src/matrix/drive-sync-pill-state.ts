import type { MatrixDriveView } from '../../shared/matrix-drive'
import type { MatrixGoogleBoundaryPlainKey } from '../../shared/matrix-google-boundary-copy'

/**
 * The Atum Drive & memory sync pill's one calm state (Owner Decision #7, `M-B5`), from closed facts
 * only: states, counts and a time. Never a file name, a folder path, an email subject or error text.
 */

export type MatrixSyncSource = 'atumDrive' | 'googleDrive' | 'chatMemory'

export type MatrixSyncSourceState =
  'ready' | 'empty' | 'syncing' | 'partial' | 'notConnected' | 'paused' | 'needsReconnect' | 'attention'

/** One row of the popover's breakdown. `count` (ready files) and `indexed`/`skipped` are optional totals. */
export interface MatrixSyncSourceRow {
  source: MatrixSyncSource
  state: MatrixSyncSourceState
  count?: number
  indexed?: number
  skipped?: number
}

export interface MatrixSyncPillInput {
  /** False until the first on-demand read answers. */
  loaded: boolean
  /** The read failed: nothing current is known. */
  unavailable?: boolean
  offline?: boolean
  /** Sync stopped itself to protect the device's free space (`paused_low_disk`). */
  pausedLowDisk?: boolean
  /** Google Drive needs to be connected again (`denied` / `reconnect_required`). */
  googleDenied?: boolean
  googleRateLimited?: boolean
  googleOffline?: boolean
  conflictCount?: number
  /** Sync stopped after a large change to protect files (`delete_safety`). */
  deleteSafety?: boolean
  error?: boolean
  /** Turning Drive off didn't finish: Retry finishes turning it off, never turns it back on. */
  cleanupFailed?: boolean
  /** Sync is paused (not for low disk space). */
  paused?: boolean
  /** Drive is off or not in this build. */
  notConnected?: boolean
  /** Positive evidence that sync is healthy now (Drive `ready` with current facts). `Synced` needs it. */
  healthy?: boolean
  /** Syncing or loading. */
  syncing?: boolean
  /** Files left out of search because they are too large (`partial`). */
  skipped?: number
  lastSyncAt?: number
  sources?: MatrixSyncSourceRow[]
}

export type MatrixSyncPillTone =
  'offline' | 'pausedLowDisk' | 'needsAttention' | 'paused' | 'syncing' | 'synced' | 'notConnected' | 'checking'
export type MatrixSyncPillAction =
  'refresh' | 'manageStorage' | 'reconnectGoogle' | 'openDriveFolder' | 'retry' | 'retryCleanup'

type CountDetailKey = 'syncPill.detail.conflictsMany' | 'syncPill.detail.partialTooLargeMany'

/** The popover's explanation: a closed line, or one with its count. */
export type MatrixSyncPillDetail =
  | { key: Extract<MatrixGoogleBoundaryPlainKey, `syncPill.detail.${string}`>; count?: undefined }
  | { key: CountDetailKey; count: number }

export interface MatrixSyncPillState {
  tone: MatrixSyncPillTone
  /** The popover's explanation; none while the first read is still out. */
  detail?: MatrixSyncPillDetail
  /** The one quick action; none while the first read is still out. */
  action?: MatrixSyncPillAction
}

const count = (value: number | undefined) => (value && value > 0 ? Math.floor(value) : 0)

/**
 * The deterministic priority, highest first: offline › low disk › attention (Google sign-in,
 * conflicts, delete safety, errors) › syncing › paused › not connected › synced (with too-large
 * files noted) › checking. `Synced` needs positive evidence (`healthy`); anything else known but
 * not healthy says the status couldn't be checked, never `Synced`.
 */
export function matrixSyncPillState(input: MatrixSyncPillInput): MatrixSyncPillState {
  if (input.offline) {
    return { tone: 'offline', detail: { key: 'syncPill.detail.offline' }, action: 'refresh' }
  }

  if (input.pausedLowDisk) {
    return { tone: 'pausedLowDisk', detail: { key: 'syncPill.detail.pausedLowDisk' }, action: 'manageStorage' }
  }

  if (input.googleDenied) {
    return { tone: 'needsAttention', detail: { key: 'syncPill.detail.googleReconnect' }, action: 'reconnectGoogle' }
  }

  const conflicts = count(input.conflictCount)

  if (conflicts > 0) {
    return {
      tone: 'needsAttention',
      detail:
        conflicts === 1
          ? { key: 'syncPill.detail.conflictsOne' }
          : { key: 'syncPill.detail.conflictsMany', count: conflicts },
      action: 'openDriveFolder'
    }
  }

  if (input.deleteSafety) {
    return { tone: 'needsAttention', detail: { key: 'syncPill.detail.safetyPause' }, action: 'openDriveFolder' }
  }

  if (input.cleanupFailed) {
    return { tone: 'needsAttention', detail: { key: 'syncPill.detail.needsAttention' }, action: 'retryCleanup' }
  }

  if (input.error) {
    return { tone: 'needsAttention', detail: { key: 'syncPill.detail.needsAttention' }, action: 'retry' }
  }

  if (input.syncing) {
    return { tone: 'syncing', detail: { key: 'syncPill.detail.syncing' }, action: 'refresh' }
  }

  if (!input.loaded) {
    return { tone: 'checking' }
  }

  // Drive's own paused and off states: calm, named, and never `Synced`. Resuming and turning Drive on
  // stay with Drive's own controls.
  if (input.paused) {
    return { tone: 'paused' }
  }

  if (input.notConnected) {
    return { tone: 'notConnected' }
  }

  if (input.unavailable || !input.healthy) {
    // Nothing current is known: a quiet attention state whose only action reads again.
    return { tone: 'needsAttention', detail: { key: 'syncPill.detail.statusUnavailable' }, action: 'refresh' }
  }

  const skipped = count(input.skipped)

  const detail: MatrixSyncPillState['detail'] = input.googleRateLimited
    ? { key: 'syncPill.detail.googleRateLimited' }
    : input.googleOffline
      ? { key: 'syncPill.detail.googleOffline' }
      : skipped === 1
        ? { key: 'syncPill.detail.partialTooLargeOne' }
        : skipped > 1
          ? { key: 'syncPill.detail.partialTooLargeMany', count: skipped }
          : // "Files and searchable memory are up to date" only when memory reported too; Atum Drive
            // alone says so in its own source row.
            input.sources?.some(row => row.source === 'chatMemory' && row.state === 'ready')
            ? { key: 'syncPill.detail.synced' }
            : undefined

  return { tone: 'synced', ...(detail ? { detail } : {}), action: 'refresh' }
}

/**
 * The pill's facts from the Atum Drive view the app already receives (the same push subscription
 * the rail badge reads; no polling, no extra request). Google Drive and chat memory rows join when
 * their closed status reaches the window; until then the pill speaks for Atum Drive only.
 */
export function matrixSyncPillInputFromDrive(
  view: Pick<MatrixDriveView, 'factsStale' | 'issues' | 'lastSyncAt' | 'progress' | 'quota' | 'state'> | null
): MatrixSyncPillInput {
  if (!view) {
    return { loaded: false }
  }

  const issue = (code: NonNullable<MatrixDriveView['issues']>[number]['code']) =>
    view.issues?.find(each => each.code === code)

  const pausedLowDisk = Boolean(issue('drive_full')) || view.quota?.state === 'exceeded'
  const conflicts = issue('conflicts')
  const error = ['error', 'reauthenticate'].includes(view.state) || Boolean(issue('errors'))
  const syncing = ['authorizing', 'connecting', 'syncing'].includes(view.state) || Boolean(view.progress?.active)

  const state: MatrixSyncSourceState =
    pausedLowDisk || view.state === 'paused' || view.state === 'offline'
      ? 'paused'
      : view.state === 'reauthenticate' || Boolean(issue('signed_out'))
        ? 'needsReconnect'
        : error || conflicts || view.state === 'cleanup_failed'
          ? 'attention'
          : syncing
            ? 'syncing'
            : view.state === 'disconnected' || view.state === 'unavailable'
              ? 'notConnected'
              : // Stale facts can't say "Up to date": the row agrees with the headline.
                view.factsStale
                ? 'attention'
                : 'ready'

  return {
    loaded: true,
    offline: view.state === 'offline',
    pausedLowDisk,
    conflictCount: conflicts ? (conflicts.count ?? 1) : 0,
    error,
    cleanupFailed: view.state === 'cleanup_failed',
    paused: view.state === 'paused',
    notConnected: view.state === 'disconnected' || view.state === 'unavailable',
    healthy: view.state === 'ready' && !view.factsStale,
    syncing,
    ...(view.lastSyncAt ? { lastSyncAt: view.lastSyncAt } : {}),
    sources: [{ source: 'atumDrive', state }]
  }
}
