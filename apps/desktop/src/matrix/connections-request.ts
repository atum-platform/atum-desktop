import { closeAssistantCard } from './assistant-card/store'
import type { MatrixSettingsPane } from './settings-index'
import { requestMatrixSettings } from './settings-requests'

/**
 * Something outside Settings asked for an account page: the Mac sources band (Connections › Knowledge sources) or a "Can
 * use" row that needs a fix (Devices & Macs › Your Macs, where the Mac rows live since slice 2). It goes through the one
 * Settings request, so the window opens the page once (app.tsx).
 */
export function openMatrixConnections(pane: MatrixSettingsPane = 'knowledgeSources'): void {
  // The assistant card sits above Settings; the fix lives on the account page, so it steps aside.
  closeAssistantCard()
  requestMatrixSettings(pane)
}

/** A Mac that needs something: Devices & Macs, on the Your Macs rows. */
export function openMatrixYourMacs(): void {
  openMatrixConnections('yourMacs')
}
