import { useStore } from '@nanostores/react'

import { openWorkPreferences, workSettingsBlocked } from '@/app/work/settings-navigation'
import { $work } from '@/app/work/store'
import { useI18n } from '@/i18n'
import { CheckCircle2, ChevronRight } from '@/lib/icons'
import { useMatrixSettingsCopy } from '@/matrix/settings-copy'
import { settingsIndexCopy } from '@/matrix/settings-index-copy'
import { requestMatrixSettings } from '@/matrix/settings-requests'

import { AccountConnectProgress } from './connect-sheet'
import { connectionsCopy } from './copy'
import type { FirstRunRow } from './first-run-connections'
import { FIRST_RUN_PROVIDER_NAMES, firstRunConnectionsCopy } from './first-run-copy'
import { loadFirstRunLabels } from './first-run-store'
import { $accountConnectProgress, loadAccountConnections } from './store'
import { accountPlanAction, type AccountPlansRead } from './view'

const NOTE = 'min-w-0 text-[0.75rem] leading-[1.125rem] text-(--atum-ink-muted) [overflow-wrap:anywhere]'
const BUTTON = 'ak-btn ak-btn--sm h-7 shrink-0 rounded-[0.5rem] px-3 text-[0.8125rem] font-medium'
const ROW = 'flex min-h-7 min-w-0 items-center gap-(--ak-s2)'
/** A line with a button lets its text wrap below; a ready plan's tick always stays beside its label. */
const LINE = `${ROW} flex-wrap`

/**
 * The first chat's plan step: the plans that are ready and where they run, a plan whose client is here but signed out (or whose
 * sign-in expired) with its own Sign in, or the one way to connect one. Each state has one line and at most one action, and a state
 * that is not known yet never reads as "no plan". It asks for nothing: allowing the account's plans stays the opt-in's.
 */
export function FirstRunPlanStep({
  onSignIn,
  read,
  rows
}: {
  onSignIn(row: FirstRunRow): void
  read: AccountPlansRead
  rows: readonly FirstRunRow[]
}) {
  const { locale } = useI18n()
  const copy = firstRunConnectionsCopy(locale)
  const words = connectionsCopy(locale)
  const settings = useMatrixSettingsCopy()
  const work = useStore($work)
  const progress = useStore($accountConnectProgress)
  const bridge = typeof window === 'undefined' ? undefined : window.atumMatrix?.work
  const ready = rows.filter(row => row.state === 'ready')
  const blocked = workSettingsBlocked(work)

  // Where a plan can be fixed from here: an expired one always, a signed-out client only until another plan is ready.
  const fixable = work && !blocked
    ? rows.filter(row => row.state === 'connect' && (row.setup === 'sign_in_again' || (row.setup === 'sign_in' && !ready.length)))
    : []

  const openProviders = () => {
    const open = bridge?.openSettings

    if (open) {
      void openWorkPreferences(null, trip => open('providers', { trip }), undefined, () => requestMatrixSettings('aiPlans'))
    } else {
      requestMatrixSettings('aiPlans')
    }
  }

  if (!ready.length && !work && !progress) {
    return null
  }

  return (
    <div className="flex w-full min-w-0 flex-col gap-1 px-2" data-atum-first-run-plans>
      {ready.map(row => (
        <span className={ROW} data-atum-first-run-plan={row.provider} key={row.provider}>
          <CheckCircle2 aria-hidden className="size-3.5 shrink-0 text-(--ak-ok)" />
          <span className={NOTE}>{`${row.provider === 'opencode' ? 'OpenCode Go' : FIRST_RUN_PROVIDER_NAMES[row.provider]} · ${row.setupLine ?? words.inCloud}`}</span>
        </span>
      ))}
      <AccountConnectProgress wrap />
      {fixable.map(row => (
        <span className={LINE} data-atum-first-run-plan={row.provider} key={row.provider}>
          <button className={BUTTON} onClick={() => onSignIn(row)} type="button">
            {accountPlanAction(row.setup, words)}
          </button>
          <span className={NOTE}>{`${FIRST_RUN_PROVIDER_NAMES[row.provider]} · ${row.setupLine ?? ''}`}</span>
        </span>
      ))}
      {!ready.length && blocked && (
        <span className={LINE} data-atum-first-run-work-blocked>
          <button className={BUTTON} onClick={() => requestMatrixSettings('workOnThisMac')} type="button">
            {words.sheet.openDevices}
          </button>
          <span className={NOTE} role="status">
            {settingsIndexCopy(locale).connectionsProvidersHelp[work?.view === 'off' ? 'off' : 'unavailable']}
          </span>
        </span>
      )}
      {!ready.length && work && !blocked && (
        <>
          {read === 'checking' && (
            <span className={LINE} role="status">
              <span aria-hidden className="ak-spinner size-3 shrink-0" />
              <span className={NOTE}>{words.localPlans.checkingAvailability}</span>
            </span>
          )}
          {read === 'unread' && (
            <span className={LINE}>
              <span className={NOTE} role="status">{settings.statusUnavailable}</span>
              <button
                className="ak-btn ak-btn--sm ak-btn--plain"
                onClick={() => {
                  void loadAccountConnections()
                  void loadFirstRunLabels(bridge)
                }}
                type="button"
              >
                {settings.tryAgain}
              </button>
            </span>
          )}
          {progress?.phase !== 'signing_in' && (
            <span className={LINE}>
              <button className={BUTTON} data-atum-first-run-providers onClick={openProviders} type="button">
                {copy.ask.connectPlan}
                <ChevronRight aria-hidden className="size-3" />
              </button>
              {/* A signed-out client above already says what to do; this is then only the other way in. */}
              {!fixable.length && <span className={NOTE}>{copy.ask.connectPlanLine}</span>}
            </span>
          )}
        </>
      )}
    </div>
  )
}
