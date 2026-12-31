import { useStore } from '@nanostores/react'
import { useEffect } from 'react'

import { workSettingsBlocked } from '@/app/work/settings-navigation'
import { $work } from '@/app/work/store'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useI18n } from '@/i18n'
import { Check } from '@/lib/icons'
import { ProviderMark } from '@/matrix/model-picker-provider-mark'
import { requestMatrixSettings } from '@/matrix/settings-requests'

import type { AccountPlan } from '../../../shared/account-connections'

import { ACCOUNT_PLAN_NAMES, connectionsCopy } from './copy'
import {
  $accountConnect,
  $accountConnectProgress,
  closeAccountConnect,
  completeAccountSignInOnly,
  type ConnectionsBridge,
  continueAccountConnect,
  dismissAccountConnectProgress,
  openAccountConnect
} from './store'
import { useWorkAccountConsent } from './use-work-account-consent'
import { ACCOUNT_PLAN_PICKER_PROVIDER } from './view'

/** A plan's own mark, a squircle (services and apps are squircles; people and assistants are circles). */
export function AccountPlanMark({ plan, size = 'md' }: { plan: AccountPlan; size?: 'sm' | 'md' }) {
  return <ProviderMark provider={{ id: ACCOUNT_PLAN_PICKER_PROVIDER[plan], label: ACCOUNT_PLAN_NAMES[plan] }} size={size} />
}

/**
 * The one connect sheet (Work UI spec §3.1, owner Q1). Every Connect opens it. Ask: the plan's mark, "Connect {Plan}"
 * ("Sign in again with {Plan}" when its sign-in expired), one line, then whose plan pays and the one account-level sentence that is
 * the consent (no checkbox). Continue shows Work on T3's own sign-in screen for the plan; the Work title band then says "Finish
 * signing in…" and "… is connected". On a device without Work it says where to connect instead; with Work off or not open, the
 * title says that and the one button opens its switch.
 *
 * Once and done (REQ-WORK-CONSENT-UX-01): when the account's AI plans are already allowed (a confirmed `on` record) and this plan is
 * not paused, there is nothing to ask, so the sheet never shows: a 2nd or 3rd plan goes straight to its sign-in, and that sign-in never
 * writes consent (`completeAccountSignInOnly`), so a chats-only account stays chats-only and a revoke during sign-in stands. An
 * unread, failed or still-loading consent read shows the sheet as before (it never guesses "allowed"); its Continue carries the
 * consent revision the owner saw, so a revoke that lands while they sign in is never undone.
 *
 * `onLeave` closes whatever covers Work (Settings, the assistant card) so the owner lands on the sign-in screen.
 */
export function AccountConnectSheet({
  bridge = typeof window === 'undefined' ? undefined : window.atumMatrix?.work,
  onLeave
}: {
  bridge?: ConnectionsBridge
  onLeave?: () => void
}) {
  const { locale } = useI18n()
  const copy = connectionsCopy(locale)
  const request = useStore($accountConnect)
  const work = useStore($work)
  const consent = useWorkAccountConsent({ bridge, autoLoad: Boolean(bridge?.readAccountConsent) })
  const blocked = bridge && request?.mode !== 'allow' && workSettingsBlocked(work)
  const here = Boolean(bridge && work && !blocked)

  const alreadyAllowed = Boolean(
    request &&
      consent.record?.state === 'on' &&
      consent.status !== 'error' &&
      !consent.record.pausedPlans.includes(request.plan)
  )

  const skip = Boolean(request && here && (alreadyAllowed || request.skipConsentGrant))

  useEffect(() => {
    if (!request || !skip) {
      return
    }

    // Already connected and already allowed: nothing left to do.
    if (request.mode === 'allow') {
      closeAccountConnect()

      return
    }

    onLeave?.()
    void completeAccountSignInOnly(request.plan, bridge, request.origin, request.reconnect)
  }, [bridge, onLeave, request, skip])

  if (!request || skip) {
    return null
  }

  const words = copy.sheet
  const off = work?.view === 'off'

  const title = blocked
    ? off ? words.workOffTitle : words.workUnavailableTitle
    : request.reconnect ? words.reconnectTitle : words.title

  return (
    <Dialog onOpenChange={open => !open && closeAccountConnect()} open>
      <DialogContent
        className="max-w-sm gap-0 p-0"
        data-atum-connect-mode={request.mode ?? 'connect'}
        data-atum-connect-sheet={request.plan}
        showCloseButton={false}
      >
        <div className="ak-state gap-(--ak-s2) px-(--ak-s6) pt-(--ak-s6) pb-(--ak-s4)">
          <span className="mb-(--ak-s2)">
            <AccountPlanMark plan={request.plan} />
          </span>
          <DialogTitle className="ak-state-title">
            {title(request.plan)}
          </DialogTitle>
          <DialogDescription className="ak-state-body">
            {blocked ? (off ? words.workOff : words.workUnavailable) : here ? (
              <>
                {words.line(request.plan)}{' '}
                <span className="mt-(--ak-s2) block" data-atum-connect-consent>{words.consent(request.plan)}</span>
              </>
            ) : words.needsMac}
          </DialogDescription>
        </div>
        <div className="flex items-center justify-end gap-(--ak-s2) px-(--ak-s4) pb-(--ak-s4)">
          {blocked ? (
            <>
              <button className="ak-btn ak-btn--sm ak-btn--plain" onClick={closeAccountConnect} type="button">
                {words.close}
              </button>
              <button
                className="ak-btn ak-btn--sm ak-btn--primary"
                onClick={() => {
                  closeAccountConnect()
                  requestMatrixSettings('workOnThisMac')
                }}
                type="button"
              >
                {words.openDevices}
              </button>
            </>
          ) : here ? (
            <>
              <button className="ak-btn ak-btn--sm ak-btn--plain" onClick={closeAccountConnect} type="button">
                {words.notNow}
              </button>
              <button
                className="ak-btn ak-btn--sm ak-btn--primary"
                data-atum-connect-continue
                onClick={() => {
                  onLeave?.()
                  void continueAccountConnect(request, bridge, { acceptedConsentRevision: consent.record?.revision ?? null })
                }}
                type="button"
              >
                {words.continue}
              </button>
            </>
          ) : (
            <button className="ak-btn ak-btn--sm" onClick={closeAccountConnect} type="button">
              {words.close}
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}

/**
 * The sheet's second and third states, in the Work title band (DOM above the native view, so they never cover T3's sign-in) and in
 * the first chat, for someone who came back before finishing: a spinner and "Finish signing in to Claude…", then a check and "Claude
 * is connected", which leaves after a beat. A sign-in that never lands says so once, with Try again.
 */
export function AccountConnectProgress({ wrap = false }: {
  /** The first chat has room for the whole line; the band truncates it. */
  wrap?: boolean
}) {
  const { locale } = useI18n()
  const copy = connectionsCopy(locale).progress
  const progress = useStore($accountConnectProgress)

  if (!progress) {
    return null
  }

  const { phase, plan } = progress

  return (
    <span
      className="flex min-w-0 items-center gap-(--ak-s2) [font:var(--ak-t-callout)] text-(--ak-ink-2)"
      data-atum-connect-progress={phase}
      role="status"
    >
      {phase === 'signing_in' && <span aria-hidden className="ak-spinner" />}
      {phase === 'done' && <Check aria-hidden className="size-4 text-(--ak-ink)" />}
      <span className={wrap ? undefined : 'truncate'}>
        {phase === 'signing_in' ? copy.signingIn(plan) : phase === 'done' ? copy.done(plan) : copy.failed(plan)}
      </span>
      {phase === 'failed' && (
        <button
          className="ak-btn ak-btn--sm ak-btn--plain"
          onClick={() => {
            dismissAccountConnectProgress()
            openAccountConnect(plan, progress.retry?.mode, progress.retry ?? { reconnect: progress.reconnect })
          }}
          type="button"
        >
          {copy.tryAgain}
        </button>
      )}
    </span>
  )
}
