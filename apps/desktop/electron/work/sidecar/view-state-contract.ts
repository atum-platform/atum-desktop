/**
 * Guest ↔ host view-state recovery bridge on `window.atumWork` (W1a Step 4).
 * Shared by the owner preload, `WorkHost`, and `WorkViewStateRecovery` so the preload never imports main-process code.
 */

/** Exact `localStorage` keys recovered across loopback origin changes (non-credential view state only). */
export const WORK_VIEW_STATE_KEYS = {
  rightPanel: 't3code:right-panel-state:v2',
  presentationSlide: 't3code:presentation-slide-state:v1'
} as const

/** Hard cap per recovered candidate payload (1 MiB). */
export const WORK_VIEW_STATE_MAX_CANDIDATE_BYTES = 1024 * 1024

/** Hard cap on how many origins are returned in one recovery payload. */
export const WORK_VIEW_STATE_MAX_CANDIDATES = 64

export const WORK_VIEW_STATE_GET_CHANNEL = 'atum:work:view-state-import:get'
export const WORK_VIEW_STATE_CONFIRM_CHANNEL = 'atum:work:view-state-import:confirm'

export interface WorkViewStateCandidate {
  /** Loopback origin that originally owned these entries (e.g. `http://127.0.0.1:54300`). */
  origin: string
  /** Last-modified timestamp in Unix epoch milliseconds from Chromium's LevelDB `META:` record (0 if unavailable). */
  lastModifiedMs: number
  /** Validated JSON string (`<= 1 MiB`) for `t3code:right-panel-state:v2`, when present. */
  rightPanelState?: string
  /** Validated JSON string (`<= 1 MiB`) for `t3code:presentation-slide-state:v1`, when present. */
  presentationSlideState?: string
}

export interface WorkViewStateImportPayload {
  version: 1
  /** Candidates ordered newest-origin-first, excluding the live origin and already-confirmed origins. */
  candidates: WorkViewStateCandidate[]
}

export function isLoopbackWorkOrigin(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false
  }

  const match = /^http:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})$/u.exec(value)

  return Boolean(match && Number(match[1]) <= 65535)
}

export function parseConfirmedViewStateOrigins(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > 256) {
    return null
  }

  const unique: string[] = []
  const seen = new Set<string>()

  for (const item of value) {
    if (!isLoopbackWorkOrigin(item)) {
      return null
    }

    if (!seen.has(item)) {
      seen.add(item)
      unique.push(item)
    }
  }

  return unique
}
