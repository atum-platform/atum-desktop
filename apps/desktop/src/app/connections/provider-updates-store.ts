import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { useEffect } from 'react'

import { parseProviderUpdatesSnapshot, type ProviderUpdatesSnapshot } from '../../../shared/matrix-provider-updates'
import type { MatrixWorkBridge } from '../../../shared/matrix-work'

/**
 * Background AI plan updates as main last pushed them (REQ-PROVIDER-AUTO-UPDATE-01). One atom, so the rail's
 * update pill and Settings › Connections › AI plans always say the same thing.
 */
export const $providerUpdates = atom<ProviderUpdatesSnapshot | null>(null)

export type ProviderUpdatesBridge = Pick<MatrixWorkBridge, 'readProviderUpdates' | 'providerUpdateAction' | 'onProviderUpdatesChanged'>

const set = (value: unknown) => $providerUpdates.set(parseProviderUpdatesSnapshot(value))

/** Reads once and follows main's pushes while mounted. Hosts without the coordinator read as nothing to show. */
export function useProviderUpdates(bridge: Partial<ProviderUpdatesBridge> | undefined): ProviderUpdatesSnapshot | null {
  useEffect(() => {
    if (!bridge?.readProviderUpdates) {return}
    let live = true
    let pushed = false

    const unsubscribe = bridge.onProviderUpdatesChanged?.(snapshot => {
      pushed = true
      set(snapshot)
    })

    // A push that lands first is newer than this read.
    void bridge.readProviderUpdates()
      .then(snapshot => {if (live && !pushed) {set(snapshot)}})
      .catch(() => undefined)

    return () => {
      live = false
      unsubscribe?.()
    }
  }, [bridge])

  return useStore($providerUpdates)
}
