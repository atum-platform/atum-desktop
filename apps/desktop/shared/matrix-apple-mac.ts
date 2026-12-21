/**
 * Shared IPC contract for Slice 2A/2B native macOS Apple PIM (`atum.apple-mac/1`).
 * Used by Electron main, ui-preload, and Slice 2B Settings renderer UI.
 */

export const APPLE_MAC_SOURCES = ['calendar', 'reminders', 'contacts', 'notes', 'mail'] as const
export type AppleMacSource = (typeof APPLE_MAC_SOURCES)[number]

export type AppleMacEventKitSourceState = 'ready' | 'off' | 'needs_permission' | 'restricted'
export type AppleMacAutomationSourceState = AppleMacEventKitSourceState | 'app_not_running'
export type AppleMacSourceState = AppleMacAutomationSourceState

export const APPLE_MAC_SETTINGS_URLS: Readonly<Record<AppleMacSource, string>> = {
  calendar: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Calendars',
  reminders: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Reminders',
  contacts: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Contacts',
  notes: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Automation',
  mail: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Automation'
} as const

export interface AppleMacStatusSnapshot {
  readonly sources: {
    readonly calendar: AppleMacEventKitSourceState
    readonly reminders: AppleMacEventKitSourceState
    readonly contacts: AppleMacEventKitSourceState
    readonly notes: AppleMacAutomationSourceState
    readonly mail: AppleMacAutomationSourceState
  }
  readonly enabled: Readonly<Record<AppleMacSource, boolean>>
  readonly macAwake: boolean
  readonly screenLocked: boolean
  readonly settingsUrls: Readonly<Record<AppleMacSource, string>>
}

export interface AppleMacPermissionRequestResult {
  readonly source: AppleMacSource
  readonly granted: boolean
  readonly state: AppleMacSourceState
  readonly settingsUrl: string
}

export interface AppleMacOpenSettingsResult {
  readonly opened: boolean
  readonly url: string
}

export const MATRIX_APPLE_MAC_IPC = {
  status: 'matrix:apple-mac:status',
  setSourceEnabled: 'matrix:apple-mac:set-source-enabled',
  requestPermission: 'matrix:apple-mac:request-permission',
  openSettings: 'matrix:apple-mac:open-settings'
} as const

export interface MatrixAppleMacBridge {
  /** Non-prompting status snapshot of all 5 native macOS Apple PIM sources. */
  appleMacStatus(): Promise<AppleMacStatusSnapshot>
  /** Updates a default-OFF source toggle; optionally requests TCC permission when enabling. */
  appleMacSetSourceEnabled(
    source: AppleMacSource,
    enabled: boolean,
    options?: { requestPermission?: boolean }
  ): Promise<AppleMacStatusSnapshot>
  /** Explicitly triggers the native macOS TCC permission prompt for a source. */
  appleMacRequestPermission(source: AppleMacSource): Promise<AppleMacPermissionRequestResult>
  /** Opens the strictly allowlisted macOS Privacy_* System Settings pane for a source. */
  appleMacOpenSettings(source: AppleMacSource): Promise<AppleMacOpenSettingsResult>
}

export function isAppleMacSource(value: unknown): value is AppleMacSource {
  return typeof value === 'string' && (APPLE_MAC_SOURCES as readonly string[]).includes(value)
}
