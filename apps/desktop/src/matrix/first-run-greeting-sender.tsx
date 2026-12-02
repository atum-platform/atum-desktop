import { computed } from 'nanostores'
import { useEffect } from 'react'

import { $firstRunAutoEnabled, $firstRunPick } from '@/app/connections/first-run-store'

import { sendFirstRunGreeting } from './first-run-greeting'

/** Maximum wait for a cloud selection or a starting local runtime. */
export const FIRST_RUN_GREETING_WAIT_MS = 6_000

const $planSettled = computed([$firstRunAutoEnabled, $firstRunPick], (enabled, pick) => !enabled || pick !== undefined)

/**
 * Send through the room’s active route as soon as the local runtime or cloud model selection is ready.
 */
export function FirstRunGreetingSender({
  roomId,
  seed,
  send,
  waitingFor = 'cloud-plan'
}: {
  roomId: string
  seed: string
  waitingFor?: 'cloud-plan' | 'local-runtime' | 'nothing'
  /** The route the composer uses for this room. */
  send: (body: string) => Promise<unknown>
}) {
  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let unsubscribe: (() => void) | undefined

    const go = () => {
      clearTimeout(timer)
      unsubscribe?.()

      if (!cancelled) {
        void sendFirstRunGreeting(roomId, seed, send)
      }
    }

    if (waitingFor === 'nothing' || (waitingFor === 'cloud-plan' && $planSettled.get())) {
      go()
    } else {
      timer = setTimeout(go, FIRST_RUN_GREETING_WAIT_MS)
      if (waitingFor === 'cloud-plan') {
        unsubscribe = $planSettled.listen(settled => {
          if (settled) {go()}
        })
      }
    }

    return () => {
      cancelled = true
      clearTimeout(timer)
      unsubscribe?.()
    }
    // One attempt per room and seed; `send` is a fresh closure every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, seed, waitingFor])

  return null
}
