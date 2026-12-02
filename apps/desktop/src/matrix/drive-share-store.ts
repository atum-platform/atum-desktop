import { useStore } from '@nanostores/react'
import { atom, map } from 'nanostores'
import { useEffect } from 'react'

import type { MatrixDriveShareBridge, MatrixDriveShareView } from '../../shared/matrix-drive-share'

/**
 * identity-forward/1 in the window. `$driveShareAvailable` is true only while main reports that `/me`
 * advertises `Atum-Identity-Forward: 1`: no client flag, and everything stays hidden otherwise.
 */
export const $driveShareAvailable = atom(false)

/** Receipts by grant ID. Missing: not read yet. The state is the platform's, never derived here. */
export const $driveShareViews = map<Record<string, MatrixDriveShareView | 'loading'>>({})

const AVAILABILITY_REFRESH_MS = 5 * 60_000
let availabilityRead: Promise<void> | undefined
let availabilityReadAt = 0

const bridge = (): MatrixDriveShareBridge | undefined =>
  typeof window === 'undefined' ? undefined : window.atumMatrix?.driveShares

/** Ask main once per few minutes; `null` (not known now) keeps the last answer. */
export function refreshDriveShareAvailability(force = false): Promise<void> {
  const shares = bridge()

  if (!shares) {
    $driveShareAvailable.set(false)

    return Promise.resolve()
  }

  if (availabilityRead && !force && Date.now() - availabilityReadAt < AVAILABILITY_REFRESH_MS) {
    return availabilityRead
  }

  availabilityReadAt = Date.now()
  availabilityRead = shares.available().then(value => {
    if (value !== null) {
      $driveShareAvailable.set(value === true)
    }
  }).catch(() => {})

  return availabilityRead
}

export function useDriveShareAvailable(): boolean {
  const available = useStore($driveShareAvailable)

  useEffect(() => {
    void refreshDriveShareAvailability()
  }, [])

  return available
}

/** Read one receipt from the platform (through main) and keep it. */
export async function readDriveShare(grantId: string): Promise<void> {
  const shares = bridge()

  if (!shares) {
    return
  }

  if ($driveShareViews.get()[grantId] === undefined) {
    $driveShareViews.setKey(grantId, 'loading')
  }

  try {
    $driveShareViews.setKey(grantId, await shares.receipt(grantId))
  } catch {
    $driveShareViews.setKey(grantId, { state: 'unavailable' })
  }
}

export function useDriveShareView(grantId: string, enabled: boolean): MatrixDriveShareView | 'loading' | undefined {
  const views = useStore($driveShareViews)
  const view = views[grantId]

  useEffect(() => {
    if (enabled && view === undefined) {
      void readDriveShare(grantId)
    }
  }, [enabled, grantId, view])

  return view
}

export function resetDriveShareState(): void {
  availabilityRead = undefined
  availabilityReadAt = 0
  $driveShareAvailable.set(false)
  $driveShareViews.set({})
}
