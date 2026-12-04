import { useEffect } from 'react'

import { $firstRunPlanSettled } from '@/app/connections/first-run-store'
import { $work } from '@/app/work/store'

import { WORK_STARTUP_PLAN_WAIT_MS } from '../../shared/matrix-work'

import { sendFirstRunGreeting } from './first-run-greeting'

/** Maximum wait when there is no active Work catalog to wait for. */
export const FIRST_RUN_GREETING_WAIT_MS = 6_000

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
    let unsubscribeWork: (() => void) | undefined

    const go = () => {
      clearTimeout(timer)
      unsubscribe?.()
      unsubscribeWork?.()

      if (!cancelled) {
        void sendFirstRunGreeting(roomId, seed, send)
      }
    }

    if (waitingFor === 'nothing' || (waitingFor === 'cloud-plan' && $firstRunPlanSettled.get())) {
      go()
    } else {
      timer = setTimeout(go, FIRST_RUN_GREETING_WAIT_MS)
      if (waitingFor === 'cloud-plan') {
        const started = Date.now()
        const extendForWork = (work: ReturnType<typeof $work.get>) => {
          if (work?.view !== 'starting' && work?.view !== 'ready') {return}

          clearTimeout(timer)
          timer = setTimeout(go, Math.max(0, started + WORK_STARTUP_PLAN_WAIT_MS - Date.now()))
          unsubscribeWork?.()
        }

        unsubscribeWork = $work.listen(extendForWork)
        extendForWork($work.get())
        unsubscribe = $firstRunPlanSettled.listen(settled => {
          if (settled) {go()}
        })
      }
    }

    return () => {
      cancelled = true
      clearTimeout(timer)
      unsubscribe?.()
      unsubscribeWork?.()
    }
    // One attempt per room and seed; `send` is a fresh closure every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, seed, waitingFor])

  return null
}
