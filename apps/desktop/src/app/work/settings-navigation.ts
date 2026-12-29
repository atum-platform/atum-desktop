import type { MatrixSettingsPane } from '@/matrix/settings-index'
import { $workSettingsTrip, endWorkSettingsTrip, requestMatrixSettings, startWorkSettingsTrip } from '@/matrix/settings-requests'

import type { MatrixWorkProjection } from '../../../shared/matrix-work'

import { $work, $workActive, setWorkActive } from './store'

/** A starting guest queues navigation. An off or failed guest cannot handle it. */
export function workSettingsBlocked(projection: MatrixWorkProjection | null | undefined): boolean {
  return projection?.view === 'off' || projection?.view === 'unavailable'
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
    if ($workSettingsTrip.get()?.serial !== trip) {return}

    endWorkSettingsTrip()

    if (!$workActive.get()) {return}

    if (!workBefore) {setWorkActive(false)}

    if (pane) {requestMatrixSettings(pane)}
    onFailure?.()
  }
}
