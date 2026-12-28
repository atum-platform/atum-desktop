import { useStore } from '@nanostores/react'
import { useCallback, useEffect, useRef, useState } from 'react'

import type { CompanyAIView } from './company-desktop-adapter'
import { $companyAIStatuses, companySpaceScope, publishCompanyAIStatus } from './company-space-store'
import { startVisibleInterval } from './visible-interval'

export type CompanyAIAvailability = 'ready' | 'preparing' | 'unavailable' | 'off'

export function companyAIAvailability(view: CompanyAIView): CompanyAIAvailability {
  if (!view.enabled) {
    return 'off'
  }

  return view.state === 'ready' ? 'ready' : view.state === 'preparing' ? 'preparing' : 'unavailable'
}

export const COMPANY_AI_RECHECK_MS = 15_000

export function useCompanyAIRecheck(waiting: boolean, reload: () => void): void {
  const lastLook = useRef(0)

  useEffect(() => {
    if (!waiting) {
      return
    }

    const look = () => {
      lastLook.current = Date.now()
      reload()
    }

    if (Date.now() - lastLook.current >= COMPANY_AI_RECHECK_MS) {
      look()
    }

    return startVisibleInterval(look, COMPANY_AI_RECHECK_MS)
  }, [reload, waiting])
}

export interface CompanyAIFreshness {
  refreshKey?: string
  maxAgeMs?: number
}

/**
 * Lazy-adapter counterpart of `useCompanyAIStatus`: personal chat (`companyId === undefined`)
 * never imports `company-desktop-adapter.ts` or `matrix-company-board-copy.ts`.
 */
export function useLazyCompanyAIStatus(
  accountKey: string,
  companyId: string | undefined,
  { maxAgeMs, refreshKey = '' }: CompanyAIFreshness = {}
): {
  view?: CompanyAIView
  loading: boolean
  failed: boolean
  fresh: boolean
  reload(): void
} {
  const key = companyId ? companySpaceScope(accountKey, companyId) : undefined
  const statuses = useStore($companyAIStatuses, { keys: key ? [key] : [] })
  const [loading, setLoading] = useState(Boolean(key && !statuses[key]))
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [poll, setPoll] = useState(0)
  const [answer, setAnswer] = useState<{ for: string; at: number }>()
  const [aged, setAged] = useState<number>()
  const answeredAt = useRef(0)
  const generation = useRef(0)
  const requestKey = [accountKey, companyId ?? '', attempt, refreshKey].join('\u0000')

  useEffect(() => {
    const request = ++generation.current
    const asked = [accountKey, companyId ?? '', attempt, refreshKey].join('\u0000')

    if (!companyId || typeof window === 'undefined' || !window.atumMatrix?.companyDesktop) {
      setLoading(false)
      setFailed(false)

      return
    }

    setLoading(true)
    setFailed(false)

    void import('./company-desktop-adapter')
      .then(module => {
        const adapter = module.companyDesktopAdapter()

        if (generation.current !== request || !adapter) {
          return undefined
        }

        return adapter.readAI(companyId)
      })
      .then(
        view => {
          if (generation.current !== request) {
            return
          }

          if (view && view.companyId === companyId) {
            publishCompanyAIStatus(accountKey, view)
            const now = Date.now()
            answeredAt.current = now
            setAnswer({ for: asked, at: now })
          }

          setLoading(false)
        },
        () => {
          if (generation.current !== request) {
            return
          }

          publishCompanyAIStatus(accountKey, null)
          setFailed(true)
          setLoading(false)
        }
      )

    return () => {
      generation.current += 1
    }
  }, [accountKey, attempt, companyId, poll, refreshKey])

  useEffect(() => {
    if (!companyId || !maxAgeMs) {
      return
    }

    const every = maxAgeMs / 2

    if (Date.now() - answeredAt.current >= every) {
      setPoll(count => count + 1)
    }

    return startVisibleInterval(() => setPoll(count => count + 1), every)
  }, [companyId, maxAgeMs])

  useEffect(() => {
    if (!maxAgeMs || !answer) {
      return
    }

    const timer = setTimeout(() => setAged(answer.at), Math.max(0, answer.at + maxAgeMs - Date.now()))

    return () => clearTimeout(timer)
  }, [answer, maxAgeMs])

  const reload = useCallback(() => setAttempt(count => count + 1), [])
  const fresh = answer?.for === requestKey && (!maxAgeMs || aged !== answer.at)

  return { view: key ? statuses[key] : undefined, loading, failed, fresh, reload }
}
