import { useEffect, useRef } from 'react'

import { $firstRunAutoEnabled } from '@/app/connections/atoms'
import { $firstRunPlanSettled } from '@/app/connections/first-run-plan-settled'
import { $work } from '@/app/work/store'

import { sendFirstRunGreeting } from './first-run-greeting'

const WORK_STARTUP_PLAN_WAIT_MS = 15_000
const WORK_STARTUP_PLAN_READY_WAIT_MS = 30_000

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
  /** This Mac is still enrolling for Work or waiting for it to attach. */
  enrollmentPending?: boolean
  /** The route the composer uses for this room. */
  send: (body: string) => Promise<unknown>
}) {
  const pending = useRef(enrollmentPending)
  const refresh = useRef<() => void>(undefined)

  useEffect(() => {
    pending.current = enrollmentPending
    refresh.current?.()
  }, [enrollmentPending])

  // Passive useEffect runs after App's useFirstRunAutoPick useLayoutEffect binds the account.
  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let unsubscribe: (() => void) | undefined
    let unsubscribeWork: (() => void) | undefined
    let unsubscribeAuto: (() => void) | undefined

    const planReady = () => {
      const work = $work.get()

      return work !== undefined && $firstRunPlanSettled.get() &&
        (!pending.current || !$firstRunAutoEnabled.get() || work !== null)
    }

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
      let budget = FIRST_RUN_GREETING_WAIT_MS
      timer = setTimeout(go, budget)
      if (waitingFor === 'cloud-plan') {
        const started = Date.now()
        const onPlanChange = () => {
          if (planReady()) {go()}
        }
        const onWorkChange = (work: ReturnType<typeof $work.get>) => {
          if (cancelled) {return}
          const nextBudget = work?.view === 'ready' && work.plansReady === false ? WORK_STARTUP_PLAN_READY_WAIT_MS
            : pending.current || work?.view === 'starting' || work?.view === 'ready' ? WORK_STARTUP_PLAN_WAIT_MS
            : FIRST_RUN_GREETING_WAIT_MS

          if (nextBudget > budget) {
            budget = nextBudget
            clearTimeout(timer)
            timer = setTimeout(go, Math.max(0, started + budget - Date.now()))
          }
          onPlanChange()
        }

        unsubscribeWork = $work.listen(onWorkChange)
        unsubscribe = $firstRunPlanSettled.listen(onPlanChange)
        unsubscribeAuto = $firstRunAutoEnabled.listen(onPlanChange)
        refresh.current = () => onWorkChange($work.get())
        refresh.current()
      }
    }

    return () => {
      cancelled = true
      refresh.current = undefined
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
