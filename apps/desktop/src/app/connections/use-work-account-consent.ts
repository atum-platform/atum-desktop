import { useStore } from '@nanostores/react'
import { useCallback, useEffect } from 'react'

import type { WorkAccountConsentSetInput } from '../../../shared/matrix-work'

import {
  $workAccountConsent,
  grantWorkAccountConsent,
  refreshWorkAccountConsent,
  revokeWorkAccountConsent,
  type WorkAccountConsentBridge,
  type WorkAccountConsentState
} from './store'

export interface UseWorkAccountConsentOptions {
  bridge?: WorkAccountConsentBridge
  /** Automatically refresh on mount when state is `idle`. Defaults to `true`. */
  autoLoad?: boolean
}

export interface UseWorkAccountConsentResult extends WorkAccountConsentState {
  refresh(): Promise<ReturnType<typeof refreshWorkAccountConsent> extends Promise<infer T> ? T : never>
  grant(input?: WorkAccountConsentSetInput): ReturnType<typeof grantWorkAccountConsent>
  revoke(): ReturnType<typeof revokeWorkAccountConsent>
}

export function useWorkAccountConsent(
  options: UseWorkAccountConsentOptions = {}
): UseWorkAccountConsentResult {
  const { autoLoad = true, bridge } = options
  const state = useStore($workAccountConsent)

  const refresh = useCallback(() => refreshWorkAccountConsent(bridge), [bridge])

  const grant = useCallback(
    (input: WorkAccountConsentSetInput = { alsoWhenScheduled: true }) => grantWorkAccountConsent(input, bridge),
    [bridge]
  )

  const revoke = useCallback(() => revokeWorkAccountConsent(bridge), [bridge])

  useEffect(() => {
    if (autoLoad && $workAccountConsent.get().status === 'idle') {
      void refresh()
    }
  }, [autoLoad, refresh])

  return {
    status: state.status,
    record: state.record,
    error: state.error,
    refresh,
    grant,
    revoke
  }
}
