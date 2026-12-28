import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { useEffect, useRef, useState } from 'react'

import { $matrixStoreShelfRequest, type DiscoverShelf } from './top-up'

/** A draft left for one chat's composer: the Store's "Try it now", or what was typed in a chat
 * that gave way to its agent's main conversation (app.tsx). The composer takes it once. */
export const $matrixStoreDraft = atom<{ roomId: string; text: string } | null>(null)

export interface MatrixStoreNavigation {
  query: string
  shelf: DiscoverShelf
  onQueryChange(query: string): void
  onShelfChange(shelf: DiscoverShelf): void
}

/**
 * The shell owns Store presentation state because both its roster and content consume it.
 * An external request is spent only once the Store is really visible, so a failed destination
 * change cannot lose a requested shelf or top-up.
 */
export function useMatrixStoreNavigation({
  active,
  appsAvailable,
  checkoutAvailable,
  storeUnavailable
}: {
  active: boolean
  appsAvailable: boolean
  checkoutAvailable: boolean
  storeUnavailable: boolean
}): MatrixStoreNavigation {
  const request = useStore($matrixStoreShelfRequest)
  const [shelf, setShelf] = useState<DiscoverShelf>('featured')
  const [query, setQuery] = useState('')
  const wasOpen = useRef(false)

  useEffect(() => {
    const entering = active && !wasOpen.current
    wasOpen.current = active

    if (!active) {
      return
    }

    if (request) {
      if (request !== 'topups' || checkoutAvailable) {
        setShelf(request)
      }

      $matrixStoreShelfRequest.set(null)

      return
    }

    if (entering) {
      setQuery('')
      setShelf(storeUnavailable && appsAvailable ? 'apps' : 'featured')
    }
  }, [active, appsAvailable, checkoutAvailable, request, storeUnavailable])

  return { onQueryChange: setQuery, onShelfChange: setShelf, query, shelf }
}
