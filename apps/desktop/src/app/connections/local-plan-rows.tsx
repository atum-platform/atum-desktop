import { useEffect, useState } from 'react'

import { $workActive, setWorkActive } from '@/app/work/store'
import { useI18n } from '@/i18n'
import { ProviderMark } from '@/matrix/model-picker-provider-mark'
import { startWorkSettingsTrip } from '@/matrix/settings-requests'
import { SettingsRow } from '@/matrix/settings-row'

import type { MatrixWorkBridge } from '../../../shared/matrix-work'
import { WORK_LOCAL_PLANS, type WorkLocalPlan, type WorkLocalPlanAuthAction, type WorkLocalPlanStates } from '../../../shared/work-local-plans'

import { connectionsCopy, type ConnectionsWords } from './copy'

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
  const [states, setStates] = useState<WorkLocalPlanStates>({})
  const [busy, setBusy] = useState<WorkLocalPlan>()
  const [failed, setFailed] = useState<{ plan: WorkLocalPlan; detail: string }>()

  useEffect(() => {
    let active = true
    const refresh = () => void bridge?.readLocalPlans?.().then(
      next => { if (active) {setStates(next)} },
      () => undefined
    )

    refresh()
    const unwatch = bridge?.subscribe?.(projection => {
      if (projection?.view === 'ready') {refresh()}
    })

    window.addEventListener('focus', refresh)

    return () => {
      active = false
      unwatch?.()
      window.removeEventListener('focus', refresh)
    }
  }, [bridge])

  const runAuth = async (plan: WorkLocalPlan, action: WorkLocalPlanAuthAction) => {
    if (busy || !bridge?.localPlanAction) {return}
    setBusy(plan)
    setFailed(undefined)
    try {
      const detail = await bridge.localPlanAction(plan, action)

      if (detail) {setFailed({ plan, detail })}
      else {setStates(await bridge.readLocalPlans?.() ?? {})}
    } catch {
      setFailed({ plan, detail: action === 'logout' ? words.signOutFailed : words.setupFailed })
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
    const line = failed?.plan === plan ? failed.detail
      : state === 'ready' ? formatAllowance(status?.allowance, words)
        : state === 'installing' ? words.working
          : openRouter && state === 'signed_out' ? words.openRouterFreeHelp
            : state === 'not_installed' ? words.installToUseInWork
              : state === 'signed_out' ? words.signInToUseInWork : words.checkingAvailability

    return (
      <SettingsRow
        control={
          <div className="flex flex-wrap justify-end gap-2">
            {plan === 'kiro' && !ready && state !== 'installing' ? (
              <>
                <button className="ak-btn ak-btn--sm" disabled={busy !== undefined} onClick={() => void runAuth(plan, 'setup-google')} type="button">
                  {words.signInWithGoogle}
                </button>
                <button className="ak-btn ak-btn--sm" disabled={busy !== undefined} onClick={() => void runAuth(plan, 'setup-github')} type="button">
                  {words.signInWithGitHub}
                </button>
              </>
            ) : (
              <button
                className={ready ? 'ak-btn ak-btn--sm ak-btn--plain' : 'ak-btn ak-btn--sm'}
                disabled={busy !== undefined || (openRouter && state === undefined)}
                onClick={() => {
                  if (!ready) {void runAuth(plan, 'setup'); return}
                  // Manage opens T3's provider page for this Mac; Back returns to the AI plans rows (S3).
                  const workBefore = $workActive.get()
                  onLeave?.()
                  setWorkActive(true)
                  const trip = startWorkSettingsTrip(workBefore, { pane: 'aiPlans' })
                  void bridge.localPlanAction?.(plan, 'manage', trip).catch(() => undefined)
                }}
                type="button"
              >
                {ready ? manageLabel : state === 'installing' ? words.settingUp
                  : state === 'not_installed' ? words.installAndSignIn : openRouter ? copy.connect : words.signIn}
              </button>
            )}
            {plan === 'copilot' && ready ? (
              <button className="ak-btn ak-btn--sm ak-btn--plain" disabled={busy !== undefined} onClick={() => void runAuth(plan, 'logout')} type="button">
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
