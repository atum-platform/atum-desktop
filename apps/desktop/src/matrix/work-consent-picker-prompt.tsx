import { useEffect, useRef, useState } from 'react'

import { $workAccountConsent, grantWorkAccountConsent } from '@/app/connections/store'
import { useWorkConsentCopy } from '@/app/connections/work-consent-copy'
import { WORK_RELAY_PLAN_NAMES } from '@/app/work/relay-copy'
import { Check } from '@/lib/icons'

import type { WorkRelayPlan, WorkRelaySelection } from '../../shared/matrix-work-relay'

export type WorkConsentPickerProblem = NonNullable<WorkRelaySelection['consentProblem']>

export const WORK_CONSENT_PICKER_SETTLE_MS = 1_600

type Phase = 'asking' | 'saving' | 'allowed' | 'failed'

/**
 * Inside the model picker, right under the list: the plan model was saved, but the account's AI plans are off, this plan is paused,
 * or allowing could not be confirmed (`selectRelay` → `needsConsent`). Never dropped silently: one plain line saying why and one
 * button, "Allow & use {Model}", which allows the account's AI plans (turning this plan back on when it was paused). It settles to
 * one calm line and leaves; a failure says so and the same button tries again.
 */
export function WorkConsentPickerPrompt({
  plan,
  model,
  problem,
  onDone,
  settleMs = WORK_CONSENT_PICKER_SETTLE_MS
}: {
  plan: WorkRelayPlan
  /** The picked model's own name, as the list shows it. */
  model: string
  problem: WorkConsentPickerProblem
  /** Allowed and settled: the prompt can go. */
  onDone(): void
  settleMs?: number
}) {
  const words = useWorkConsentCopy().picker
  const [phase, setPhase] = useState<Phase>('asking')
  const live = useRef(true)
  const done = useRef(onDone)
  done.current = onDone

  useEffect(() => {
    live.current = true

    return () => {
      live.current = false
    }
  }, [])

  useEffect(() => {
    if (phase !== 'allowed') {
      return
    }

    const timer = setTimeout(() => done.current(), settleMs)

    return () => clearTimeout(timer)
  }, [phase, settleMs])

  const allow = async () => {
    if (phase === 'saving' || phase === 'allowed') {
      return
    }

    const resume = problem === 'plan_paused' || Boolean($workAccountConsent.get().record?.pausedPlans.includes(plan))
    setPhase('saving')

    try {
      const record = await grantWorkAccountConsent(
        resume ? { alsoWhenScheduled: true, resumePlan: plan } : { alsoWhenScheduled: true }
      )

      if (live.current) {
        setPhase(record.pausedPlans.includes(plan) ? 'failed' : 'allowed')
      }
    } catch {
      if (live.current) {
        setPhase('failed')
      }
    }
  }

  if (phase === 'allowed') {
    return (
      <p
        className="flex shrink-0 items-center gap-1 px-2 py-1 text-xs leading-snug text-(--atum-ink-muted)"
        data-matrix-model-consent="allowed"
        role="status"
      >
        <Check aria-hidden className="size-3 shrink-0" />
        {words.allowed(model)}
      </p>
    )
  }

  const saving = phase === 'saving'

  return (
    <div
      aria-busy={saving || undefined}
      className="flex shrink-0 flex-col gap-1 px-2 py-1.5"
      data-matrix-model-consent={phase}
      data-matrix-model-consent-plan={plan}
      data-matrix-model-consent-problem={problem}
    >
      <p className="text-xs leading-snug text-(--atum-ink-muted)">{words.problem[problem](WORK_RELAY_PLAN_NAMES[plan])}</p>
      {phase === 'failed' && (
        <p className="text-xs leading-snug text-(--atum-danger)" data-matrix-model-consent-error role="alert">
          {words.failed}
        </p>
      )}
      <button
        aria-busy={saving || undefined}
        className="ak-btn ak-btn--sm ak-btn--primary w-fit"
        data-matrix-model-consent-allow
        disabled={saving}
        onClick={() => void allow()}
        type="button"
      >
        {saving && <span aria-hidden className="ak-spinner size-3 shrink-0" />}
        {saving ? words.allowing : words.allowAndUse(model)}
      </button>
    </div>
  )
}
