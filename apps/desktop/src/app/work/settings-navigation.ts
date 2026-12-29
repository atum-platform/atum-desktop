import type { MatrixSettingsPane } from '@/matrix/settings-index'
import { $workSettingsTrip, endWorkSettingsTrip, requestMatrixSettings, startWorkSettingsTrip, type WorkSettingsTrip } from '@/matrix/settings-requests'

import type { MatrixWorkProjection } from '../../../shared/matrix-work'

import { $work, $workActive, setWorkActive } from './store'

/** A starting guest queues navigation. An off or failed guest cannot handle it. */
export function workSettingsBlocked(projection: MatrixWorkProjection | null | undefined): boolean {
  return projection?.view === 'off' || projection?.view === 'unavailable'
}

/** Back to the Settings section or chat that opened the native page. */
export function restoreWorkSettingsOrigin(trip: WorkSettingsTrip, focusView?: () => void): void {
  if (!trip.workBefore) {setWorkActive(false)}

  if (trip.returnTo.pane) {
    requestMatrixSettings(trip.returnTo.pane)
  } else if (trip.workBefore) {
    focusView?.()
  }
}

/** A failed open cannot take over a newer trip or a different screen. */
export function failWorkSettingsTrip(serial: number): boolean {
  const trip = $workSettingsTrip.get()

  if (trip?.serial !== serial) {return false}

  endWorkSettingsTrip()

  if (!$workActive.get()) {return false}

  restoreWorkSettingsOrigin(trip)

  return true
}

/** Yield the sheet to the existing guest. A late failure must never take over a newer trip or a different screen. */
export async function openWorkPreferences(
  pane: MatrixSettingsPane | null,
  open: (trip: number) => Promise<unknown>,
  onLeave?: () => void,
  onFailure?: () => void
): Promise<void> {
  if (workSettingsBlocked($work.get())) {
    requestMatrixSettings('workOnThisMac')

    return
  }

  const workBefore = $workActive.get()
  onLeave?.()
  setWorkActive(true)
  const trip = startWorkSettingsTrip(workBefore, { pane })

  try {
    await open(trip)
  } catch {
    if (failWorkSettingsTrip(trip)) {onFailure?.()}
  }
}
