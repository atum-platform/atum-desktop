import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { useEffect } from 'react'

import { matrixScheduledPostsBridge, type MatrixScheduledPostsBridge } from '../../../shared/matrix-team-space-scheduled'

/** Whether the Shell serves scheduled posts, as main last answered; read again after five minutes. */
export const $scheduledPostsServed = atom<{ served: boolean; at: number } | undefined>(undefined)

const RECHECK_MS = 5 * 60_000
let checking: Promise<void> | undefined

export function checkScheduledPosts(bridge: MatrixScheduledPostsBridge, now: () => number = Date.now): Promise<void> {
  const known = $scheduledPostsServed.get()

  if (known && now() - known.at < RECHECK_MS) {return Promise.resolve()}

  checking ??= bridge.available().then(
    result => $scheduledPostsServed.set({ served: result.ok && result.value === true, at: now() }),
    () => $scheduledPostsServed.set({ served: false, at: now() })
  ).finally(() => { checking = undefined })

  return checking
}

/**
 * The scheduled-posts bridge, only while the Shell advertises `scheduledPosts` (Atum-Company-Wire 1.13).
 * Until main answers, and whenever it says no, nothing about scheduling is shown.
 */
export function useScheduledPostsBridge(value: unknown, enabled = true): MatrixScheduledPostsBridge | undefined {
  const bridge = enabled ? matrixScheduledPostsBridge(value) : undefined
  const served = useStore($scheduledPostsServed)

  useEffect(() => {
    if (bridge) {void checkScheduledPosts(bridge)}
  }, [bridge])

  return bridge && served?.served ? bridge : undefined
}
