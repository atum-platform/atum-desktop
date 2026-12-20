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
export const WORK_VIEW_STATE_MIRROR_CHANNEL = 'atum:work:view-state-mirror:save'

export interface WorkViewStateMirrorUpdate {
  /** Validated JSON object string (`<= 1 MiB`) for `t3code:right-panel-state:v2`, or null when absent. */
  rightPanelState?: string | null
  /** Validated JSON object string (`<= 1 MiB`) for `t3code:presentation-slide-state:v1`, or null when absent. */
  presentationSlideState?: string | null
}

export interface WorkViewStateCandidate {
  /** Loopback origin that originally owned these entries (e.g. `http://127.0.0.1:54300`). */
  origin: string
  /** Last-modified timestamp in Unix epoch milliseconds (0 if unavailable). */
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

export function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength
}

export function isValidViewStateJsonObject(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > WORK_VIEW_STATE_MAX_CANDIDATE_BYTES ||
      utf8ByteLength(value) > WORK_VIEW_STATE_MAX_CANDIDATE_BYTES) {
    return false
  }

  try {
    const parsed: unknown = JSON.parse(value)

    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
  } catch {
    return false
  }
}

export function parseViewStateMirrorUpdate(value: unknown): WorkViewStateMirrorUpdate | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }

  const row = value as Record<string, unknown>

  for (const key of Object.keys(row)) {
    if (key !== 'rightPanelState' && key !== 'presentationSlideState') {
      return null
    }
  }

  const result: WorkViewStateMirrorUpdate = {}
  const right = row.rightPanelState
  const slide = row.presentationSlideState

  if (right !== undefined) {
    if (right === null) {
      result.rightPanelState = null
    } else if (isValidViewStateJsonObject(right)) {
      result.rightPanelState = right
    } else {
      return null
    }
  }

  if (slide !== undefined) {
    if (slide === null) {
      result.presentationSlideState = null
    } else if (isValidViewStateJsonObject(slide)) {
      result.presentationSlideState = slide
    } else {
      return null
    }
  }

  if (right === undefined && slide === undefined) {return null}
  if (result.rightPanelState && result.presentationSlideState &&
      utf8ByteLength(result.rightPanelState) + utf8ByteLength(result.presentationSlideState) > WORK_VIEW_STATE_MAX_CANDIDATE_BYTES) {
    return null
  }

  return result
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
