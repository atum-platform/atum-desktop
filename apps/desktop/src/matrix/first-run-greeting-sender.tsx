import { useEffect } from 'react'

import { $firstRunAutoEnabled, $firstRunPlanSettled } from '@/app/connections/first-run-store'
import { $work } from '@/app/work/store'

import { WORK_STARTUP_PLAN_READY_WAIT_MS, WORK_STARTUP_PLAN_WAIT_MS } from '../../shared/matrix-work'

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
  waitingFor = 'cloud-plan',
  enrollmentPending = false
}: {
  roomId: string
  seed: string
  waitingFor?: 'cloud-plan' | 'local-runtime' | 'nothing'
  /** At the start of this welcome, this Mac is still enrolling for Work. */
  enrollmentPending?: boolean
  /** The route the composer uses for this room. */
  send: (body: string) => Promise<unknown>
}) {
  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let unsubscribe: (() => void) | undefined
    let unsubscribeWork: (() => void) | undefined
    let unsubscribeAuto: (() => void) | undefined

    const planReady = () => $firstRunPlanSettled.get() &&
      (!enrollmentPending || !$firstRunAutoEnabled.get() || $work.get() != null)

    const go = () => {
      if (cancelled) {return}
      cancelled = true
      clearTimeout(timer)
      unsubscribe?.()
      unsubscribeWork?.()
      unsubscribeAuto?.()
      void sendFirstRunGreeting(roomId, seed, send)
    }

    if (waitingFor === 'nothing' || (waitingFor === 'cloud-plan' && planReady())) {
      go()
    } else {
      let budget = waitingFor === 'cloud-plan' && enrollmentPending ? WORK_STARTUP_PLAN_WAIT_MS : FIRST_RUN_GREETING_WAIT_MS
      timer = setTimeout(go, budget)
      if (waitingFor === 'cloud-plan') {
        const started = Date.now()
        const onPlanChange = () => {
          if (planReady()) {go()}
        }
        const onWorkChange = (work: ReturnType<typeof $work.get>) => {
          if (cancelled) {return}
          const nextBudget = work?.view === 'starting' ? WORK_STARTUP_PLAN_WAIT_MS
            : work?.view === 'ready' && work.plansReady === false ? WORK_STARTUP_PLAN_READY_WAIT_MS
            : work?.view === 'ready' ? Math.max(budget, WORK_STARTUP_PLAN_WAIT_MS)
            : budget

          if (nextBudget !== budget) {
            budget = nextBudget
            clearTimeout(timer)
            timer = setTimeout(go, Math.max(0, started + budget - Date.now()))
          }
          onPlanChange()
        }

        unsubscribeWork = $work.listen(onWorkChange)
        unsubscribe = $firstRunPlanSettled.listen(onPlanChange)
        if (enrollmentPending) {unsubscribeAuto = $firstRunAutoEnabled.listen(onPlanChange)}
        onWorkChange($work.get())
      }
    }

    return () => {
      cancelled = true
      clearTimeout(timer)
      unsubscribe?.()
      unsubscribeWork?.()
      unsubscribeAuto?.()
    }
    // Keep the same start time when enrollment status or the send closure changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, seed, waitingFor])

  return null
}
