import { atom } from 'nanostores'

import type { MatrixSettingsPane } from './settings-index'

/**
 * Cross-screen requests for the one Settings window. A screen that is not drawn by the window itself (Team Space
 * lives in its own workspace tree) asks here; the window takes each request once, by serial.
 */
export interface MatrixSettingsRequest {
  pane: MatrixSettingsPane
  serial: number
}

export const $matrixSettingsRequest = atom<MatrixSettingsRequest | null>(null)

/** Open Settings on a section (a screen's gear, a link from elsewhere). */
export function requestMatrixSettings(pane: MatrixSettingsPane): void {
  $matrixSettingsRequest.set({ pane, serial: ($matrixSettingsRequest.get()?.serial ?? 0) + 1 })
}

/**
 * The assistant a link into Settings is about (plan, "Migration and acceptance": a destination may carry an already-authorized
 * subject). An assistant card's "Advanced settings" opens Settings › Advanced with its own runtime pages chosen, the same
 * controls the avatar reaches by picking that assistant there. The window takes each request once, by serial; a subject that
 * is not (or no longer) one of this account's assistants is ignored, never swapped for another.
 */
export const $settingsAssistantSubject = atom<{ principal: string; serial: number } | null>(null)

export function requestAssistantSettings(principal: string): void {
  $settingsAssistantSubject.set({ principal, serial: ($settingsAssistantSubject.get()?.serial ?? 0) + 1 })
  requestMatrixSettings('advanced')
}

/**
 * Settings › Advanced › MCP servers for one assistant (or the primary when none is named): Work's settings and an
 * assistant card link here. Taken once by serial, like the assistant subject; an assistant whose Hermes has no MCP
 * servers to manage from here leaves Advanced as it is. `from: 'work'`: opened from Settings › Work, so its Back returns
 * there (S4), not to Advanced.
 */
export const $settingsAssistantMcp = atom<{ principal?: string; from?: 'work'; serial: number } | null>(null)

export function requestAssistantMcpSettings(principal?: string, from?: 'work'): void {
  $settingsAssistantMcp.set({
    ...(principal ? { principal } : {}),
    ...(from ? { from } : {}),
    serial: ($settingsAssistantMcp.get()?.serial ?? 0) + 1
  })
  requestMatrixSettings('advanced')
}

/** A company's own settings tabs, in Team Space's order. */
export type TeamSpaceSettingsTab = 'people' | 'workspace' | 'ai' | 'billing'

/**
 * What Settings › Team Space shows: the company Team Space has selected and the settings tabs this member may open.
 * Team Space publishes it; null while no company is selected (or Team Space has not opened on this account yet).
 */
export interface TeamSpaceSettingsSummary {
  accountKey: string
  companyName: string
  /** This member's role in the company (the chip beside its name); absent until Team Space has read it. */
  role?: 'owner' | 'admin' | 'member'
  tabs: readonly TeamSpaceSettingsTab[]
}

export const $teamSpaceSettingsSummary = atom<TeamSpaceSettingsSummary | null>(null)

/** Settings › Team Space › a tab: Team Space opens that company's settings on it, once. */
export const $teamSpaceSettingsOpen = atom<{ tab: TeamSpaceSettingsTab; serial: number } | null>(null)

export function requestTeamSpaceSettings(tab: TeamSpaceSettingsTab): void {
  $teamSpaceSettingsOpen.set({ tab, serial: ($teamSpaceSettingsOpen.get()?.serial ?? 0) + 1 })
}

/**
 * Where a trip into Work's own pages returns (REQ-SETTINGS-STREAMLINE-01 S3): a section of Settings (`work`, `aiPlans`), or
 * `null` for a screen with no sheet (the chat model picker, an assistant card). Captured at the opener, before the sheet is
 * dismissed or Work is shown.
 */
export interface WorkSettingsReturn {
  pane: MatrixSettingsPane | null
}

/** The opener's origin: where Back goes, and whether Work was already the screen under it. */
export interface WorkSettingsOrigin {
  returnTo: WorkSettingsReturn
  workBefore: boolean
}

export function workSettingsOrigin(pane: MatrixSettingsPane | null, workBefore: boolean): WorkSettingsOrigin {
  return { returnTo: { pane }, workBefore }
}

/**
 * A trip from the window into one of Work's own pages (plan slice 4, mockup st-11; S2/S3). The window yields to the one live
 * Work view; main tracks the trip by `serial` and reports how it ended, and only a finished close returns the person to
 * `returnTo`. `workBefore` says whether Work was already the screen under Settings: Back then reopens Settings over Work,
 * otherwise over the screen the person came from (its chat, with the draft as they left it). Leaving Work any other way ends
 * the trip.
 */
export interface WorkSettingsTrip {
  workBefore: boolean
  returnTo: WorkSettingsReturn
  serial: number
}

export const $workSettingsTrip = atom<WorkSettingsTrip | null>(null)

// Serials only grow, so a trip that ended can never be mistaken for a newer one (main reports and cancels by serial).
let lastWorkSettingsTripSerial = 0

/** Start a trip; the serial goes to main with the page it opens. Call after Work is the screen on show. */
export function startWorkSettingsTrip(workBefore: boolean, returnTo: WorkSettingsReturn = { pane: 'work' }): number {
  const serial = ++lastWorkSettingsTripSerial
  $workSettingsTrip.set({ workBefore, returnTo, serial })

  return serial
}

export function endWorkSettingsTrip(): void {
  $workSettingsTrip.set(null)
}
