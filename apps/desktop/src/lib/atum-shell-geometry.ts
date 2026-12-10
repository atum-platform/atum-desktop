/** The fixed destination rail that remains visible beside every shell state. */
export const ATUM_DESTINATION_RAIL_WIDTH = 52
/** Portion of the native light group that reaches into a content column. */
export const ATUM_TITLEBAR_LIGHTS_CONTENT_RESERVATION = 16
/** The fixed same-level roster column specified by the Atum shell. */
export const ATUM_ROSTER_WIDTH = 268
/** `--atum-panel-gap` (styles.css): the frame between two panel cards. */
export const ATUM_PANEL_GAP = 8
export const ATUM_COMPACT_BREAKPOINT_PX = 1024
export const ATUM_WORKSPACE_MIN_PERCENT = 30
export const ATUM_WORKSPACE_MAX_PERCENT = 70
export const ATUM_WORKSPACE_DEFAULT_PERCENT = 50
/**
 * A side panel opens at Work's right-panel width (atum-work `usePreviewPanelInlineSize`,
 * `PREVIEW_PANEL_DEFAULT_WIDTH`), not half the window (REQ-DESKTOP-SHELL-POLISH-ISOLATION-01). A dragged width
 * is kept in px; the split still bounds it to {@link ATUM_WORKSPACE_MIN_PERCENT}–{@link ATUM_WORKSPACE_MAX_PERCENT}.
 */
export const ATUM_SIDE_PANEL_DEFAULT_WIDTH = 540
/** Below this a side panel (an app page above all) is cramped; it never splits narrower. */
export const ATUM_SIDE_PANEL_MIN_WIDTH = 360
/** Below this, the chat beside an open side panel is too narrow to read. */
export const ATUM_CHAT_MIN_WIDTH_BESIDE_PANEL = 440

/**
 * A side panel's px width, narrowed so the chat keeps its floor beside it while both fit: never wider than the split
 * minus the chat's floor, never narrower than the panel's own floor.
 */
export function fitAtumSidePanelWidth(preferred: number, splitWidth: number): number {
  return Math.min(preferred, Math.max(ATUM_SIDE_PANEL_MIN_WIDTH, splitWidth - ATUM_CHAT_MIN_WIDTH_BESIDE_PANEL))
}

/** A side panel `width` px wide as the split's percent, inside the split's bounds. */
export function atumSidePanelPercent(width: number, splitWidth: number): number {
  const percent = splitWidth > 0 ? (width / splitWidth) * 100 : ATUM_WORKSPACE_DEFAULT_PERCENT

  return Math.min(ATUM_WORKSPACE_MAX_PERCENT, Math.max(ATUM_WORKSPACE_MIN_PERCENT, percent))
}
