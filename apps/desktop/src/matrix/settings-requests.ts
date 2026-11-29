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

/** A company's own settings tabs, in Team Space's order. */
export type TeamSpaceSettingsTab = 'people' | 'workspace' | 'ai' | 'billing'

/**
 * What Settings › Team Space shows: the company Team Space has selected and the settings tabs this member may open.
 * Team Space publishes it; null while no company is selected (or Team Space has not opened on this account yet).
 */
export interface TeamSpaceSettingsSummary {
  accountKey: string
  companyName: string
  tabs: readonly TeamSpaceSettingsTab[]
}

export const $teamSpaceSettingsSummary = atom<TeamSpaceSettingsSummary | null>(null)

/** Settings › Team Space › a tab: Team Space opens that company's settings on it, once. */
export const $teamSpaceSettingsOpen = atom<{ tab: TeamSpaceSettingsTab; serial: number } | null>(null)

export function requestTeamSpaceSettings(tab: TeamSpaceSettingsTab): void {
  $teamSpaceSettingsOpen.set({ tab, serial: ($teamSpaceSettingsOpen.get()?.serial ?? 0) + 1 })
}
