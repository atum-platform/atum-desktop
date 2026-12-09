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
  /** Syncing or loading. */
  syncing?: boolean
  /** Files left out of search because they are too large (`partial`). */
  skipped?: number
  lastSyncAt?: number
  sources?: MatrixSyncSourceRow[]
}

export type MatrixSyncPillTone = 'offline' | 'pausedLowDisk' | 'needsAttention' | 'syncing' | 'synced' | 'checking'
export type MatrixSyncPillAction = 'refresh' | 'manageStorage' | 'reconnectGoogle' | 'openDriveFolder' | 'retry'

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
 * conflicts, delete safety, errors) › syncing › synced (with too-large files noted) › checking.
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

  if (input.error) {
    return { tone: 'needsAttention', detail: { key: 'syncPill.detail.needsAttention' }, action: 'retry' }
  }

  if (input.syncing) {
    return { tone: 'syncing', detail: { key: 'syncPill.detail.syncing' }, action: 'refresh' }
  }

  if (!input.loaded) {
    return { tone: 'checking' }
  }

  if (input.unavailable) {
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
          : { key: 'syncPill.detail.synced' }

  return { tone: 'synced', detail, action: 'refresh' }
}

/**
 * The pill's facts from the Atum Drive view the app already receives (the same push subscription
 * the rail badge reads; no polling, no extra request). Google Drive and chat memory rows join when
 * their closed status reaches the window; until then the pill speaks for Atum Drive only.
 */
export function matrixSyncPillInputFromDrive(
  view: Pick<MatrixDriveView, 'issues' | 'lastSyncAt' | 'progress' | 'quota' | 'state'> | null
): MatrixSyncPillInput {
  if (!view) {
    return { loaded: false }
  }

  const issue = (code: NonNullable<MatrixDriveView['issues']>[number]['code']) =>
    view.issues?.find(each => each.code === code)

  const pausedLowDisk = Boolean(issue('drive_full')) || view.quota?.state === 'exceeded'
  const conflicts = issue('conflicts')
  const error = ['error', 'reauthenticate', 'cleanup_failed'].includes(view.state) || Boolean(issue('errors'))
  const syncing = ['authorizing', 'connecting', 'syncing'].includes(view.state) || Boolean(view.progress?.active)

  const state: MatrixSyncSourceState =
    pausedLowDisk || view.state === 'paused' || view.state === 'offline'
      ? 'paused'
      : view.state === 'reauthenticate' || Boolean(issue('signed_out'))
        ? 'needsReconnect'
        : error || conflicts
          ? 'attention'
          : syncing
            ? 'syncing'
            : view.state === 'disconnected' || view.state === 'unavailable'
              ? 'notConnected'
              : 'ready'

  return {
    loaded: true,
    offline: view.state === 'offline',
    pausedLowDisk,
    conflictCount: conflicts ? (conflicts.count ?? 1) : 0,
    error,
    syncing,
    ...(view.lastSyncAt ? { lastSyncAt: view.lastSyncAt } : {}),
    sources: [{ source: 'atumDrive', state }]
  }
}
