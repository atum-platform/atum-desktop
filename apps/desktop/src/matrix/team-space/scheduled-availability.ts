import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'
import { useEffect } from 'react'

import { matrixScheduledPostsBridge, type MatrixScheduledPostsBridge } from '../../../shared/matrix-team-space-scheduled'
import { startVisibleInterval } from '../visible-interval'

/** Whether the Shell serves scheduled posts, as main last answered; read again after five minutes. */
export const $scheduledPostsServed = atom<{ served: boolean; at: number; scope?: string } | undefined>(undefined)

const RECHECK_MS = 5 * 60_000
let checking: Promise<void> | undefined

/**
 * The Shell refused the feature itself (a rollback, or the capability switched off): stop offering scheduling at once
 * and ask again on the next check, rather than waiting out the five minutes.
 */
export function invalidateScheduledPosts(): void {
  const known = $scheduledPostsServed.get()
  $scheduledPostsServed.set({ served: false, at: 0, ...(known?.scope ? { scope: known.scope } : {}) })
}

export function checkScheduledPosts(bridge: MatrixScheduledPostsBridge, now: () => number = Date.now, scope?: string): Promise<void> {
  const known = $scheduledPostsServed.get()

  // An answer is the signed-in account's: another account asks again.
  if (known && known.scope === scope && now() - known.at < RECHECK_MS) {return Promise.resolve()}

  if (known && known.scope !== scope) {$scheduledPostsServed.set(undefined)}

  checking ??= bridge.available().then(
    result => $scheduledPostsServed.set({ served: result.ok && result.value === true, at: now(), ...(scope ? { scope } : {}) }),
    () => $scheduledPostsServed.set({ served: false, at: now(), ...(scope ? { scope } : {}) })
  ).finally(() => { checking = undefined })

  return checking
}

/**
 * The scheduled-posts bridge, only while the Shell advertises `scheduledPosts` (Atum-Company-Wire 1.13).
 * Until main answers, and whenever it says no, nothing about scheduling is shown.
 */
export function useScheduledPostsBridge(value: unknown, enabled = true, scope?: string): MatrixScheduledPostsBridge | undefined {
  const bridge = enabled ? matrixScheduledPostsBridge(value) : undefined
  const served = useStore($scheduledPostsServed)

  // Asked again while the window stays open (an activation or a rollback shows within the recheck interval, and at
  // once on focus), not only when the bridge object changes.
  useEffect(() => {
    if (!bridge) {return}

    const check = () => void checkScheduledPosts(bridge, Date.now, scope)
    check()
    const stop = startVisibleInterval(check, RECHECK_MS)
    window.addEventListener('focus', check)

    return () => {
      stop()
      window.removeEventListener('focus', check)
    }
    // `served.at` restarts the wait from each answer (and asks at once after an invalidation): a timer left
    // running from mount ticks just before the answer turns five minutes old and skips every other recheck.
  }, [bridge, scope, served?.at])

  return bridge && served?.served && served.scope === scope ? bridge : undefined
}
