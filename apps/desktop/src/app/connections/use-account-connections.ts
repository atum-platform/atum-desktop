import { useStore } from '@nanostores/react'
import { useEffect } from 'react'

import { $accountConnections, loadAccountConnections } from './store'

export function useAccountConnections(planStatusRevision?: number) {
  const view = useStore($accountConnections)

  useEffect(() => {
    const refresh = () => void loadAccountConnections()

    refresh()
    window.addEventListener('focus', refresh)

    return () => window.removeEventListener('focus', refresh)
  }, [planStatusRevision])

  return view
}
