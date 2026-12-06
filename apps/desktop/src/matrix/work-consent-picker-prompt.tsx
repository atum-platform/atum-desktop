import { useStore } from '@nanostores/react'
import { useEffect, useRef, useState } from 'react'

import { $workAccountConsent } from '@/app/connections/store'
import { useWorkConsentCopy } from '@/app/connections/work-consent-copy'
import { WORK_RELAY_PLAN_NAMES } from '@/app/work/relay-copy'
import { Check } from '@/lib/icons'

import type { WorkRelayPlan, WorkRelaySelection } from '../../shared/matrix-work-relay'

export type WorkConsentPickerProblem = NonNullable<WorkRelaySelection['consentProblem']>

export const WORK_CONSENT_PICKER_SETTLE_MS = 1_600

type Phase = 'asking' | 'saving' | 'allowed' | 'failed'

/**
 * Whether the click resumes one paused plan (keeping the account's routines setting) rather than allowing the account's AI plans
 * everywhere: the platform said this plan is paused, or the account read shows it paused on an account that is otherwise on.
 */
export function workConsentPickerResumes(
  plan: WorkRelayPlan,
  problem: WorkConsentPickerProblem,
  record: { state: 'on' | 'off'; pausedPlans: readonly WorkRelayPlan[] } | null | undefined
): boolean {
  return problem === 'plan_paused' || Boolean(record?.state === 'on' && record.pausedPlans.includes(plan))
}

/**
 * Inside the model picker, right under the list: the plan model (or its thinking level) could not be used because the account's AI
 * plans are off, this plan is paused, or allowing could not be confirmed (`selectRelay` → `needsConsent`). Never dropped silently:
 * one plain line saying why, one line saying what the click does, and one button. "Allow & use {Model}" allows the account's AI
 * plans on every Mac and routine; "Turn {Plan} back on & use {Model}" resumes only that plan and keeps the rest as it is. The parent
 * owns the write (`allow`, which throws when the receipt does not cover the plan); this card settles to one calm line and leaves, and
 * a failure says so and the same button tries again.
 */
export function WorkConsentPickerPrompt({
  plan,
  model,
  problem,
  allow,
  onDone,
  settleMs = WORK_CONSENT_PICKER_SETTLE_MS
}: {
  plan: WorkRelayPlan
  /** The picked model's own name, as the list shows it. */
  model: string
  problem: WorkConsentPickerProblem
  /** Allow (resuming just this plan when `resume`) and save the pick; rejects on anything short of that. */
  allow(resume: boolean): Promise<void>
  /** Allowed and settled: the prompt can go. */
  onDone(): void
  settleMs?: number
}) {
  const words = useWorkConsentCopy().picker
  const record = useStore($workAccountConsent).record
  const [phase, setPhase] = useState<Phase>('asking')
  const live = useRef(true)
  const done = useRef(onDone)
  done.current = onDone
  const planName = WORK_RELAY_PLAN_NAMES[plan]
  // Fixed once asked, so the words do not change under the person while the write settles.
  const [resume] = useState(() => workConsentPickerResumes(plan, problem, record))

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

  const run = async () => {
    if (phase === 'saving' || phase === 'allowed') {
      return
    }

    setPhase('saving')

    try {
      await allow(resume)

      if (live.current) {
        setPhase('allowed')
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
      data-matrix-model-consent-scope={resume ? 'resume' : 'account'}
    >
      <p className="text-xs leading-snug text-(--atum-ink-muted)">{words.problem[problem](planName)}</p>
      <p className="text-xs leading-snug text-(--atum-ink-faint)">{resume ? words.resumeHelp : words.accountHelp}</p>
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
        onClick={() => void run()}
        type="button"
      >
        {saving && <span aria-hidden className="ak-spinner size-3 shrink-0" />}
        {saving ? words.allowing : resume ? words.resumeAndUse(planName, model) : words.allowAndUse(model)}
      </button>
    </div>
  )
}
