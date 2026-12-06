import { useState } from 'react'

import { grantWorkAccountConsent } from '@/app/connections/store'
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
import { presentationPlanToWorkRelayPlan } from '../../shared/matrix-work-consent-ask'
import { workRelayNoticePlan } from '../../shared/matrix-work-relay'

import { useModelPickerCopy } from './model-picker-copy'

/**
 * A fallback's reason as one of the short phrases the reader sees. `consent_off` is its own phrase
 * (never folded into `other`): it is the one reason the reader can fix right here, in one click.
 */
export const MATRIX_FALLBACK_WHY = MATRIX_SUBSCRIPTION_FALLBACK_WHY

type AllowPhase = 'idle' | 'saving' | 'allowed' | 'failed'

/**
 * The one faint line under an answer a fallback model gave (agent-turns/1.7): it says only that,
 * in the reader's words; the tooltip names which plan could not answer. Never a cost or a model
 * price: the owner's 2026-11-11 rule.
 *
 * When the plan could not answer because the account's AI plans were not allowed yet
 * (`consent_off`) and this is the owner's own assistant chat (`allowConsent`), a quiet "Allow once"
 * sits beside the line: one click allows the account's AI plans (and turns this plan back on if it
 * was paused), says so in place, and a failure says so too, never silently.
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
  const words = useModelPickerCopy()
  const consentWords = useWorkConsentCopy().fallback
  const relayPlan = workRelayNoticePlan(fallback.plan)
  const plan = relayPlan ? WORK_RELAY_PLAN_NAMES[relayPlan] : matrixSubscriptionProviderLabel('opencode-go')
  const offerAllow = allowConsent && matrixSubscriptionFallbackNeedsConsent(fallback)
  const consent = useWorkAccountConsent({ autoLoad: offerAllow })
  const [phase, setPhase] = useState<AllowPhase>('idle')
  const resumePlan = presentationPlanToWorkRelayPlan(fallback.plan)

  // An old line whose plan is allowed by now (confirmed by a fresh read) offers nothing to fix.
  const alreadyAllowed =
    consent.status === 'ready' &&
    consent.record?.state === 'on' &&
    !consent.record.pausedPlans.includes(resumePlan)

  const allow = async () => {
    if (phase === 'saving') {
      return
    }

    setPhase('saving')

    try {
      await grantWorkAccountConsent({ alsoWhenScheduled: true, resumePlan })
      setPhase('allowed')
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

  if (!offerAllow || (alreadyAllowed && phase === 'idle')) {
    return line
  }

  return (
    <span
      className={cn('flex w-fit flex-wrap items-center gap-x-(--ak-s2) gap-y-0.5 text-xs', className)}
      data-matrix-fallback-allow={phase}
    >
      {line}
      {phase === 'allowed' ? (
        <span className="inline-flex items-center gap-1 text-(--atum-ink-muted)" role="status">
          <Check aria-hidden className="size-3" />
          {consentWords.allowed}
        </span>
      ) : (
        <button
          aria-busy={phase === 'saving' || undefined}
          className="font-medium text-(--atum-ink-muted) underline-offset-2 hover:text-(--atum-ink) hover:underline disabled:opacity-60"
          data-matrix-fallback-allow-once
          disabled={phase === 'saving'}
          onClick={() => void allow()}
          type="button"
        >
          {phase === 'saving' ? consentWords.allowing : consentWords.allowOnce}
        </button>
      )}
      {phase === 'failed' && (
        <span className="text-(--atum-danger)" data-matrix-fallback-allow-error role="alert">
          {consentWords.failed}
        </span>
      )}
    </span>
  )
}

/**
 * The once-per-conversation Google switch (S2, owner 2026-11-14): one centred faint line, drawn
 * like a join or leave line, naming the Atum model that answers now. Never a bubble, a banner or a
 * cost; the transcript shows only the first one (`matrixFoldSubscriptionFallbacks`).
 */
export function GoogleSwitchLine({ switched, timestamp }: { switched: MatrixGoogleRouteSwitch; timestamp?: number }) {
  const words = useModelPickerCopy()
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
