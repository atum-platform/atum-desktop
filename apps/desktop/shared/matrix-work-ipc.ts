/**
 * Pure IPC channel constants for the Work surface (`matrix:work:*`).
 * Split from `./matrix-work` so Electron preload bundles do not pull Zod schemas.
 */
export const MATRIX_WORK_IPC = {
  request: 'matrix:work:request',
  changed: 'matrix:work:changed',
  bootstrapUpdated: 'matrix:work:bootstrap-updated',
  surfaceModeChanged: 'matrix:work:surface-mode-changed',
  sidebarChanged: 'matrix:work:sidebar-changed',
  attentionChanged: 'matrix:work:attention-changed',
  /** Main → window: a Settings trip into Work's own pages ended (`WorkSettingsTripEnded`). */
  settingsTripEnded: 'matrix:work:settings-trip-ended',
  /** Main → window: Work's own gear (or another guest control) asked for a section of Atum's Settings (`WorkHostSettingsTarget`). */
  hostSettingsRequested: 'matrix:work:host-settings-requested',
  /** Main → window: background AI plan updates changed (`ProviderUpdatesSnapshot | null`, REQ-PROVIDER-AUTO-UPDATE-01). */
  providerUpdatesChanged: 'matrix:work:provider-updates-changed'
} as const
