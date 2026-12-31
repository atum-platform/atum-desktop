import { useStore } from '@nanostores/react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { openWorkPreferences, workSettingsBlocked } from '@/app/work/settings-navigation'
import { $work } from '@/app/work/store'
import { useI18n } from '@/i18n'
import { ProviderMark } from '@/matrix/model-picker-provider-mark'
import { settingsIndexCopy } from '@/matrix/settings-index-copy'
import { SettingsRow } from '@/matrix/settings-row'

import type { MatrixWorkBridge } from '../../../shared/matrix-work'
import {
  WORK_LOCAL_PLANS,
  type WorkLocalPlan,
  type WorkLocalPlanActionCode,
  type WorkLocalPlanAuthAction,
  type WorkLocalPlanState,
  type WorkLocalPlanStates
} from '../../../shared/work-local-plans'

import { connectionsCopy, type ConnectionsWords } from './copy'
import { localPlanActionMessage, localPlanReadErrorMessage } from './view'

const FREE_REQUESTS_LEFT_TODAY = /^(\d+) free requests left today$/u

function formatAllowance(allowance: string | undefined, words: ConnectionsWords['localPlans']): string {
  if (!allowance) {
    return words.connectedOnThisMac
  }

  const match = FREE_REQUESTS_LEFT_TODAY.exec(allowance)

  return match ? words.freeRequestsLeftToday(Number(match[1])) : allowance
}

interface LocalPlanRowsProps {
  bridge?: Pick<MatrixWorkBridge, 'readLocalPlans' | 'localPlanAction'> & Partial<Pick<MatrixWorkBridge, 'subscribe'>>
  manageLabel: string
  onLeave?: () => void
}

export function LocalPlanRows({ bridge, manageLabel, onLeave }: LocalPlanRowsProps) {
  const { locale } = useI18n()
  const copy = connectionsCopy(locale)
  const words = copy.localPlans
  const work = useStore($work)
  // These plans run only in Work: while it is off or could not open, each row says so and offers nothing that would fail.
  const blocked = workSettingsBlocked(work)
  const blockedLine = settingsIndexCopy(locale).connectionsProvidersHelp[work?.view === 'off' ? 'off' : 'unavailable']
  const [states, setStates] = useState<WorkLocalPlanStates>({})
  const [busy, setBusy] = useState<WorkLocalPlan>()
  // How the last sign-in or sign-out ended, and the state it left: it is said only until that plan reads differently.
  const [ended, setEnded] = useState<{ plan: WorkLocalPlan; code: WorkLocalPlanActionCode; line: string; state?: WorkLocalPlanState }>()
  const reads = useRef(0)

  const read = useCallback(async (): Promise<WorkLocalPlanStates> => {
    const started = ++reads.current
    const next = await bridge?.readLocalPlans?.().catch((): WorkLocalPlanStates => ({ readError: 'read_failed' })) ?? {}

    // Keep confirmed rows from a partial read. A previous login may already have been revoked.
    if (started === reads.current) {
      setStates(next)
    }

    return next
  }, [bridge])

  useEffect(() => {
    const refresh = () => void read()

    refresh()
    const unwatch = bridge?.subscribe?.(projection => {
      if (projection?.view === 'ready') {refresh()}
    })

    window.addEventListener('focus', refresh)

    return () => {
      unwatch?.()
      window.removeEventListener('focus', refresh)
    }
  }, [bridge, read])

  const runAuth = async (plan: WorkLocalPlan, action: WorkLocalPlanAuthAction) => {
    if (busy || !bridge?.localPlanAction) {return}
    setBusy(plan)
    setEnded(undefined)

    try {
      const code = await bridge.localPlanAction(plan, action).catch((): WorkLocalPlanActionCode => 'failed')
      // A failed setup may still have installed the client, so what is on this Mac is read again either way.
      const next = await read()
      const state = next[plan]?.state

      // Signed in after all (or signed out): the plan's own line says it.
      if (code && state !== (action === 'logout' ? 'signed_out' : 'ready')) {
        const installed = states[plan]?.state === 'not_installed' && state === 'signed_out'

        setEnded({ plan, code, line: localPlanActionMessage(code, action, installed, words), state })
      }
    } finally {
      setBusy(undefined)
    }
  }

  if (!bridge?.localPlanAction) {return null}

  return (Object.keys(WORK_LOCAL_PLANS) as WorkLocalPlan[]).map(plan => {
    const { title } = WORK_LOCAL_PLANS[plan]
    const status = states[plan]
    const state = busy === plan ? 'installing' : status?.state
    const openRouter = plan === 'openrouter-free'
    const ready = state === 'ready'
    const outcome = ended?.plan === plan && (!state || ended.state === state) ? ended : undefined
    // Work's own provider page: where a ready plan is managed, and where a sign-in that needs one more step is finished.
    const openWork = ready || outcome?.code === 'user_action_required'
    const unread = !state && !openWork && states.readError

    const line = blocked ? blockedLine : outcome ? outcome.line
      : unread ? localPlanReadErrorMessage(unread, words)
      : state === 'ready' ? formatAllowance(status?.allowance, words)
        : state === 'installing' ? words.working
          : openRouter && state === 'signed_out' ? words.openRouterFreeHelp
            : state === 'not_installed' ? words.installToUseInWork
              : state === 'signed_out' ? words.signInToUseInWork : words.checkingAvailability

    return (
      <SettingsRow
        control={
          <div className="flex flex-wrap justify-end gap-2">
            {plan === 'kiro' && !openWork && !unread && state !== 'installing' ? (
              <>
                <button className="ak-btn ak-btn--sm" disabled={blocked || busy !== undefined} onClick={() => void runAuth(plan, 'setup-google')} type="button">
                  {words.signInWithGoogle}
                </button>
                <button className="ak-btn ak-btn--sm" disabled={blocked || busy !== undefined} onClick={() => void runAuth(plan, 'setup-github')} type="button">
                  {words.signInWithGitHub}
                </button>
              </>
            ) : (
              <button
                className={ready ? 'ak-btn ak-btn--sm ak-btn--plain' : 'ak-btn ak-btn--sm'}
                disabled={blocked || busy !== undefined || (openRouter && !state && !unread)}
                onClick={() => {
                  if (unread) {void read(); return}
                  if (!openWork) {void runAuth(plan, 'setup'); return}
                  // Manage opens T3's provider page for this Mac; Back returns to the AI plans rows (S3).
                  const manage = bridge.localPlanAction

                  if (manage) {void openWorkPreferences('aiPlans', trip => manage(plan, 'manage', trip), onLeave)}
                }}
                type="button"
              >
                {unread ? copy.progress.tryAgain : openWork ? manageLabel : state === 'installing' ? words.settingUp
                  : state === 'not_installed' ? words.installAndSignIn : openRouter ? copy.connect : words.signIn}
              </button>
            )}
            {plan === 'copilot' && ready ? (
              <button className="ak-btn ak-btn--sm ak-btn--plain" disabled={blocked || busy !== undefined} onClick={() => void runAuth(plan, 'logout')} type="button">
                {words.signOut}
              </button>
            ) : null}
          </div>
        }
        data-atum-connection={plan}
        data-atum-connection-state={state ?? 'unknown'}
        help={line}
        key={plan}
        lead={<ProviderMark provider={{ id: plan, label: title }} size="sm" />}
        title={title}
      />
    )
  })
}
