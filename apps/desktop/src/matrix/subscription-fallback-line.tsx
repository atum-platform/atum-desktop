import { useState } from 'react'

import { $workAccountConsent, grantWorkAccountConsent } from '@/app/connections/store'
import { useWorkAccountConsent } from '@/app/connections/use-work-account-consent'
import { useWorkConsentCopy } from '@/app/connections/work-consent-copy'
import { WORK_RELAY_PLAN_NAMES } from '@/app/work/relay-copy'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { Check } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { matrixCloudModelAlias, matrixModelName } from '../../shared/matrix-models'
import {
  MATRIX_SUBSCRIPTION_FALLBACK_WHY,
  type MatrixGoogleRouteSwitch,
  type MatrixSubscriptionFallback,
  matrixSubscriptionFallbackNeedsConsent,
  matrixSubscriptionFallbackWhy
} from '../../shared/matrix-subscription-fallback'
import { matrixSubscriptionProviderLabel } from '../../shared/matrix-subscriptions'
import { presentationPlanToWorkRelayPlan, workConsentReceiptSatisfies } from '../../shared/matrix-work-consent-ask'
import { workRelayNoticePlan } from '../../shared/matrix-work-relay'

import { useModelPickerStatusCopy } from './model-picker-status-copy'
import { useOwnerMacName } from './owner-macs-store'
import { servedCopy } from './served-copy'

/**
 * A fallback's reason as one of the short phrases the reader sees. `consent_off` is its own phrase
 * (never folded into `other`): it is the one reason the reader can fix right here, in one click.
 */
export const MATRIX_FALLBACK_WHY = MATRIX_SUBSCRIPTION_FALLBACK_WHY

type AllowPhase = 'idle' | 'saving' | 'sent' | 'failed'

/**
 * The one faint line under an answer a fallback model gave (agent-turns/1.7): it says only that,
 * in the reader's words; the tooltip names which plan could not answer. Never a cost or a model
 * price: the owner's 2026-11-11 rule.
 *
 * When the plan could not answer because the account's AI plans were not allowed yet
 * (`consent_off`) and this is the owner's own assistant chat (`allowConsent`, decided by the
 * strict owner + assistant room check), a quiet action sits beside the line:
 * - nothing allowed yet: "Allow once", an account-level allow (its tip says so: every plan, Mac and
 *   routine);
 * - the account is on but this one plan is paused: "Turn {Plan} back on", which keeps the account's
 *   routines setting as it is.
 * "Allowed" is read from the live account consent, never latched: a later revoke in Settings brings
 * the action back at once. A receipt that does not cover this plan is a failure, said in place.
 */
export function SubscriptionFallbackLine({
  fallback,
  className,
  allowConsent = false
}: {
  fallback: MatrixSubscriptionFallback
  className?: string
  /** Only an owner-private assistant chat may offer the one-click allow. */
  allowConsent?: boolean
}) {
  const words = useModelPickerStatusCopy()
  const consentWords = useWorkConsentCopy().fallback
  const relayPlan = workRelayNoticePlan(fallback.plan)
  const plan = relayPlan ? WORK_RELAY_PLAN_NAMES[relayPlan] : matrixSubscriptionProviderLabel('opencode-go')
  const offerAllow = allowConsent && matrixSubscriptionFallbackNeedsConsent(fallback)
  const consent = useWorkAccountConsent({ autoLoad: offerAllow })
  const [phase, setPhase] = useState<AllowPhase>('idle')
  const target = { plan: presentationPlanToWorkRelayPlan(fallback.plan) }
  const covered = workConsentReceiptSatisfies(consent.record, target)
  // Only one plan is paused on an account that is otherwise on: resume just that plan.
  const resumeOnly = consent.record?.state === 'on' && consent.record.pausedPlans.includes(target.plan)

  const allow = async () => {
    if (phase === 'saving') {
      return
    }

    const record = $workAccountConsent.get().record
    const input =
      record?.state === 'on'
        ? { alsoWhenScheduled: record.alsoWhenScheduled, resumePlan: target.plan }
        : { alsoWhenScheduled: true }

    setPhase('saving')

    try {
      const receipt = await grantWorkAccountConsent(input)

      setPhase(workConsentReceiptSatisfies(receipt, target) ? 'sent' : 'failed')
    } catch {
      setPhase('failed')
    }
  }

  const line = (
    <Tip label={words.fallbackWhy[matrixSubscriptionFallbackWhy(fallback.reason)](plan)}>
      <span
        className={cn('w-fit text-xs text-(--atum-ink-faint)', offerAllow ? undefined : className)}
        data-matrix-subscription-fallback={fallback.plan}
        data-matrix-subscription-fallback-reason={fallback.reason}
        tabIndex={0}
      >
        {words.fallbackAnswer}
      </span>
    </Tip>
  )

  // Allowed by now, and not something this line just did: an old line offers nothing to fix.
  if (!offerAllow || (covered && phase !== 'sent')) {
    return line
  }

  // Shown only while the live consent still covers the plan; a later revoke brings the action back.
  const allowed = phase === 'sent' && covered
  const state = allowed ? 'allowed' : phase === 'sent' ? 'idle' : phase

  const button = (
    <button
      aria-busy={state === 'saving' || undefined}
      className="font-medium text-(--atum-ink-muted) underline-offset-2 hover:text-(--atum-ink) hover:underline disabled:opacity-60"
      data-matrix-fallback-allow-once={resumeOnly ? 'resume' : 'account'}
      disabled={state === 'saving'}
      onClick={() => void allow()}
      type="button"
    >
      {state === 'saving' ? consentWords.allowing : resumeOnly ? consentWords.resume(plan) : consentWords.allow}
    </button>
  )

  return (
    <span
      className={cn('flex w-fit flex-wrap items-center gap-x-(--ak-s2) gap-y-0.5 text-xs', className)}
      data-matrix-fallback-allow={state}
    >
      {line}
      {allowed ? (
        <span className="inline-flex items-center gap-1 text-(--atum-ink-muted)" role="status">
          <Check aria-hidden className="size-3" />
          {consentWords.allowed}
        </span>
      ) : resumeOnly ? (
        button
      ) : (
        <Tip label={consentWords.allowHelp}>{button}</Tip>
      )}
      {state === 'failed' && (
        <span className="text-(--atum-danger)" data-matrix-fallback-allow-error role="alert">
          {consentWords.failed}
        </span>
      )}
    </span>
  )
}

/**
 * The one faint line that names the owner's Mac an answer came from. The caller has checked the sender, the room and the
 * question; the name comes from the owner's own device list, so a Mac that is not on it draws nothing.
 */
export function ServedOnMacLine({ account, className, deviceServiceId }: {
  account: string
  className?: string
  deviceServiceId: string
}) {
  const { locale } = useI18n()
  const macName = useOwnerMacName(account, deviceServiceId)

  if (!macName) {return null}
  const { a11y, line } = servedCopy(locale, macName)

  return (
    <span className={cn('w-fit max-w-full truncate text-xs text-(--atum-ink-faint)', className)} data-matrix-served-on role="note">
      <span aria-hidden>{line}</span>
      <span className="sr-only">{a11y}</span>
    </span>
  )
}

/**
 * The once-per-conversation Google switch (S2, owner 2026-11-14): one centred faint line, drawn
 * like a join or leave line, naming the Atum model that answers now. Never a bubble, a banner or a
 * cost; the transcript shows only the first one (`matrixFoldSubscriptionFallbacks`).
 */
export function GoogleSwitchLine({ switched, timestamp }: { switched: MatrixGoogleRouteSwitch; timestamp?: number }) {
  const words = useModelPickerStatusCopy()
  const { locale } = useI18n()
  const model = matrixCloudModelAlias(switched.servedBy)
  // The plain name of what answers now, once an offer named it; else the copy's neutral "Atum's model".
  const name = model ? matrixModelName(model) : undefined

  const time =
    timestamp !== undefined && Number.isFinite(timestamp)
      ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(timestamp)
      : undefined

  return (
    <p
      className="py-1.5 text-center text-xs text-(--atum-ink-faint)"
      data-matrix-google-switch={model ?? 'atum'}
      role="note"
      title={time}
    >
      {words.googleSwitched(name)}
    </p>
  )
}
