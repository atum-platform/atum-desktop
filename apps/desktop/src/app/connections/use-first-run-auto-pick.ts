import { useStore } from '@nanostores/react'
import { useEffect, useLayoutEffect, useRef } from 'react'

import { $work } from '@/app/work/store'

import type { MatrixSnapshot } from '../../../shared/matrix'

import { $accountConnectProgress, $firstRunAutoEnabled, $firstRunRepick, bindFirstRunAccountSync } from './atoms'
import type * as FirstRunStoreModule from './first-run-store'
import type { FirstRunAgent } from './first-run-store'

/** At most one quiet re-check per this interval when the window regains focus (a sign-in done outside Atum). */
export const FIRST_RUN_FOCUS_RECHECK_MS = 5 * 60_000

export function firstRunAgents(snapshot: Pick<MatrixSnapshot, 'agents'>): FirstRunAgent[] {
  return (snapshot.agents ?? []).map(agent => ({
    principal: agent.principal,
    isDefault: agent.isDefault,
    cloud: agent.answering === 'cloud',
    ...(agent.cloudModel ? { cloudModel: agent.cloudModel } : {})
  }))
}

let firstRunStore: typeof FirstRunStoreModule | undefined

function loadFirstRunStore() {
  return import('./first-run-store').then(store => { firstRunStore = store; return store })
}

/**
 * Runs the automatic pick from app start, so it works while the launch screen still shows (the eclipse holds at least
 * `MATRIX_LAUNCH_HOLD_MS`): by the time the first chat appears its chip is on the chosen model. A slower read lands later and
 * the chip changes quietly between turns. Runs again when Work becomes ready, the roster changes, a Connect finishes, the
 * Settings switch turns on, or the window regains focus (throttled).
 */
export function useFirstRunAutoPick(snapshot: Pick<MatrixSnapshot, 'agents' | 'identity'>): void {
  const userId = snapshot.identity?.userId ?? null
  const work = useStore($work)
  const repick = useStore($firstRunRepick)
  const enabled = useStore($firstRunAutoEnabled)
  const progress = useStore($accountConnectProgress)
  const agents = firstRunAgents(snapshot)
  const rosterKey = agents.map(agent => `${agent.principal}:${agent.isDefault ? 1 : 0}:${agent.cloud ? 1 : 0}`).join(',')
  const latest = useRef(agents)
  const latestUserId = useRef<string | null>(userId)
  const lastFocus = useRef(0)
  latest.current = agents
  latestUserId.current = userId

  useLayoutEffect(() => {
    let cancelled = false
    lastFocus.current = 0
    // Once loaded, reset account consent and pending Connect operations in this commit.
    if (firstRunStore) {
      firstRunStore.bindFirstRunAccount(userId)
      return
    }
    bindFirstRunAccountSync(userId)
    if (!userId) { return }

    void loadFirstRunStore().then(({ bindFirstRunAccount }) => {
      if (!cancelled && latestUserId.current === userId) {
        bindFirstRunAccount(userId)
      }
    }).catch(() => undefined)

    return () => {
      cancelled = true
    }
  }, [userId])

  const connectDone = progress?.phase === 'done'
  const workView = work?.view
  const workPlansReady = work?.plansReady
  const planStatusRevision = work?.planStatusRevision

  useEffect(() => {
    if (!userId || !rosterKey) {
      return
    }

    let cancelled = false
    const bridge = typeof window === 'undefined' ? undefined : window.atumMatrix

    void loadFirstRunStore()
      .then(({ bindFirstRunAccount, runFirstRunAutoPick }) => {
        if (cancelled || latestUserId.current !== userId) {
          return
        }

        bindFirstRunAccount(userId)

        return runFirstRunAutoPick({
          work: bridge?.work,
          subscriptions: bridge?.subscriptions,
          writeSubscription: bridge?.modelDestinations?.writeSubscription,
          agents: latest.current
        })
      })
      .catch(() => undefined)

    return () => {
      cancelled = true
    }
  }, [userId, rosterKey, workView, workPlansReady, planStatusRevision, repick, enabled, connectDone])

  useEffect(() => {
    if (!userId || !connectDone) {
      return
    }

    let cancelled = false
    void import('./store').then(({ loadAccountConnections }) => {
      if (!cancelled && latestUserId.current === userId) {
        return loadAccountConnections()
      }
    }).catch(() => undefined)
    return () => { cancelled = true }
  }, [userId, connectDone])

  useEffect(() => {
    if (!userId) {
      return
    }

    let cancelled = false
    const onFocus = () => {
      if (Date.now() - lastFocus.current < FIRST_RUN_FOCUS_RECHECK_MS) {
        return
      }

      lastFocus.current = Date.now()
      const bridge = window.atumMatrix
      void loadFirstRunStore()
        .then(({ bindFirstRunAccount, runFirstRunAutoPick }) => {
          if (cancelled || latestUserId.current !== userId) {
            return
          }

          bindFirstRunAccount(userId)

          return runFirstRunAutoPick({
            work: bridge?.work,
            subscriptions: bridge?.subscriptions,
            writeSubscription: bridge?.modelDestinations?.writeSubscription,
            agents: latest.current
          })
        })
        .catch(() => undefined)
    }

    window.addEventListener('focus', onFocus)

    return () => {
      cancelled = true
      window.removeEventListener('focus', onFocus)
    }
  }, [userId])
}
