/**
 * The app side panel's width, remembered per catalog app (A4-S1D). Presentation only: a width
 * in CSS px keyed by the app's catalog id, in this device's renderer storage, never synced.
 */

import { ATUM_CHAT_MIN_WIDTH_BESIDE_PANEL, ATUM_SIDE_PANEL_MIN_WIDTH, fitAtumSidePanelWidth } from '@/lib/atum-shell-geometry'

/** Below this an app page is cramped; the panel never splits narrower (every side panel's floor). */
export const APP_PANEL_MIN_WIDTH = ATUM_SIDE_PANEL_MIN_WIDTH
export const APP_PANEL_MAX_WIDTH = 1200
/** Below this, the chat beside an open side panel is too narrow to read. */
export const MIN_CHAT_WIDTH_BESIDE_PANEL = ATUM_CHAT_MIN_WIDTH_BESIDE_PANEL

const STORAGE_KEY = 'atum.app-panel.width.v1'
const MAX_REMEMBERED = 64

function readAll(): Record<string, number> {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}')

    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, number>) : {}
  } catch {
    return {}
  }
}

export function clampAppPanelWidth(width: number): number {
  return Math.round(Math.min(APP_PANEL_MAX_WIDTH, Math.max(APP_PANEL_MIN_WIDTH, width)))
}

export function readAppPanelWidth(appId: string): number | null {
  const value = readAll()[appId]

  return typeof value === 'number' && Number.isFinite(value) ? clampAppPanelWidth(value) : null
}

export function saveAppPanelWidth(appId: string, width: number): void {
  if (!Number.isFinite(width)) {
    return
  }

  // Newest last; the oldest apps fall off so the record stays small.
  const { [appId]: _previous, ...rest } = readAll()
  const entries = [...Object.entries(rest), [appId, clampAppPanelWidth(width)] as const].slice(-MAX_REMEMBERED)

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)))
  } catch {
    // Storage full or unavailable: the width simply is not remembered.
  }
}

/** The split cannot hold a readable chat beside a 360 px panel: the panel becomes a drawer. */
export function appPanelCramped(splitWidth: number): boolean {
  return splitWidth - APP_PANEL_MIN_WIDTH < MIN_CHAT_WIDTH_BESIDE_PANEL
}

/**
 * A remembered width, narrowed so the chat keeps its 440 px beside it while both fit: never wider
 * than the split minus the chat's floor, never narrower than the panel's own 360 px floor.
 */
export const fitAppPanelWidth = fitAtumSidePanelWidth
