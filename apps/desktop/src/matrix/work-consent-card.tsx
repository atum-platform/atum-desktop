import { useStore } from '@nanostores/react'
import { useEffect, useId, useRef, useState } from 'react'

import { $workAccountConsent } from '@/app/connections/store'
import { useWorkConsentCopy } from '@/app/connections/work-consent-copy'
import { WORK_RELAY_PLAN_NAMES } from '@/app/work/relay-copy'
import { Check, Sparkles } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { presentationPlanToWorkRelayPlan, type WorkConsentRequiredAsk } from '../../shared/matrix-work-consent-ask'
import type { WorkRelayPlan, WorkRelaySelection } from '../../shared/matrix-work-relay'

import type { WorkConsentAskPhase } from './work-consent-ask'

/** The friendly plan name for a `work_consent_required` plan code (ChatGPT, Claude, Antigravity, OpenCode Go). */
export function workConsentPlanName(plan: WorkConsentRequiredAsk['plan']): string {
  return WORK_RELAY_PLAN_NAMES[presentationPlanToWorkRelayPlan(plan)]
}

export type WorkConsentPromptPhase = 'asking' | 'submitting' | 'confirmed' | 'error'

/**
 * The account's one Work consent ask, drawn the same way wherever it is asked: above the box in the owner's assistant chat
 * (`WorkConsentCard`), inside the model picker (`WorkConsentPickerPrompt`) and in the first chat's minute-one row. One focus and
 * one action: what the click allows, said plainly (account-wide, every Mac, routines included), one primary button and an
 * optional quiet Not now. No checkbox: the click is the whole consent. While it saves, the disabled button says so; a failure
 * says so in place and the same button tries again (never silent, never read as "not allowed"); once confirmed, one calm line.
 * `marker` names the data attributes (`<marker>`, `<marker>-allow`, `<marker>-dismiss`, `<marker>-error`).
 */
export function WorkConsentPrompt({
  allowLabel,
  allowingLabel,
  body,
  compact = false,
  confirmed,
  data,
  failed,
  help,
  marker,
  notNowLabel,
  onAllow,
  onDismiss,
  phase,
  title,
  tryAgainLabel
}: {
  allowLabel: string
  allowingLabel: string
  body?: string
  /** Small inline chrome (the picker and the first chat), instead of the chat's card. */
  compact?: boolean
  confirmed: string
  data?: Record<string, string>
  failed: string
  help?: string
  marker: string
  notNowLabel?: string
  onAllow(): void
  onDismiss?(): void
  phase: WorkConsentPromptPhase
  title?: string
  /** The button after a failure (the allow label when omitted). */
  tryAgainLabel?: string
}) {
  const titleId = useId()
  const submitting = phase === 'submitting'
  const error = phase === 'error'
  const markers = { [marker]: phase, ...data }

  if (phase === 'confirmed') {
    return compact ? (
      <p className="flex shrink-0 items-center gap-1 px-2 py-1 text-xs leading-snug text-(--atum-ink-muted)" role="status" {...markers}>
        <Check aria-hidden className="size-3 shrink-0" />
        {confirmed}
      </p>
    ) : (
      <div className="py-(--ak-s2)" {...markers}>
        <span className="ak-ask-line ak-ask-line--ok" role="status">
          <Check aria-hidden className="ak-icon" />
          {confirmed}
        </span>
      </div>
    )
  }

  const allow = (
    <button
      aria-busy={submitting || undefined}
      className={cn('ak-btn ak-btn--sm ak-btn--primary', compact && 'w-fit')}
      disabled={submitting}
      onClick={onAllow}
      type="button"
      {...{ [`${marker}-allow`]: '' }}
    >
      {submitting && <span aria-hidden className="ak-spinner size-3 shrink-0" />}
      {submitting ? allowingLabel : error ? tryAgainLabel ?? allowLabel : allowLabel}
    </button>
  )

  const dismiss = notNowLabel && onDismiss && (
    <button
      className="ak-btn ak-btn--plain ak-btn--sm"
      disabled={submitting}
      onClick={onDismiss}
      type="button"
      {...{ [`${marker}-dismiss`]: '' }}
    >
      {notNowLabel}
    </button>
  )

  const failure = error && (
    <p className={compact ? 'text-xs leading-snug text-(--atum-danger)' : 'ak-ask-body ps-11 text-(--atum-danger)'} role="alert" {...{ [`${marker}-error`]: '' }}>
      {failed}
    </p>
  )

  if (compact) {
    return (
      <div aria-busy={submitting || undefined} className="flex shrink-0 flex-col gap-1 px-2 py-1.5" {...markers}>
        {title && <p className="text-[0.8125rem] leading-snug font-medium text-(--atum-ink)">{title}</p>}
        {body && <p className="text-xs leading-snug text-(--atum-ink-muted)">{body}</p>}
        {help && <p className="text-xs leading-snug text-(--atum-ink-faint)">{help}</p>}
        {failure}
        <div className="flex flex-wrap items-center gap-(--ak-s2)">
          {allow}
          {dismiss}
        </div>
      </div>
    )
  }

  return (
    <section
      aria-busy={submitting || undefined}
      aria-labelledby={title ? titleId : undefined}
      className="ak-ask w-full text-start"
      style={{ background: 'var(--ak-ground)', boxShadow: 'none', marginBlock: 'var(--ak-s2)' }}
      {...markers}
    >
      <div className="ak-ask-head">
        <span className="ak-ask-mark">
          <Sparkles aria-hidden className="ak-icon" />
        </span>
        <div>
          {title && (
            <h2 className="ak-ask-title" id={titleId}>
              {title}
            </h2>
          )}
          {body && <p className="ak-ask-body">{body}</p>}
          {help && <p className="ak-ask-body">{help}</p>}
        </div>
      </div>
      {failure}
      <div className="ak-ask-actions">
        {allow}
        {dismiss}
      </div>
    </section>
  )
}

/**
 * The chat's card for a `work_consent_required` notice: above the box in the owner's own assistant chat (sibling of
 * `VideoConsentCard`). `useWorkConsentAsk` owns the phase and its timing. Nothing is posted into the conversation.
 */
export function WorkConsentCard({
  ask,
  phase,
  error,
  onAllow,
  onDismiss
}: {
  ask: WorkConsentRequiredAsk
  phase: WorkConsentAskPhase
  /** The hook's error code: `work_consent_revoked` means the account is off, which a resume cannot fix. */
  error?: string | null
  onAllow(): void
  onDismiss(): void
}) {
  const words = useWorkConsentCopy().card
  const plan = workConsentPlanName(ask.plan)

  if (phase === 'idle') {
    return null
  }

  return (
    <WorkConsentPrompt
      allowingLabel={words.allowing}
      allowLabel={words.allow}
      body={words.body[ask.scope][ask.trigger](plan)}
      confirmed={words.allowed[ask.scope](plan)}
      data={{
        'data-matrix-work-consent-plan': ask.plan,
        ...(phase === 'confirmed' ? {} : { 'data-matrix-work-consent-scope': ask.scope, 'data-matrix-work-consent-trigger': ask.trigger })
      }}
      failed={error === 'work_consent_revoked' ? words.accountOff : words.failed}
      marker="data-matrix-work-consent"
      notNowLabel={words.notNow}
      onAllow={onAllow}
      onDismiss={onDismiss}
      phase={phase}
      title={words.title[ask.scope](plan)}
      tryAgainLabel={words.tryAgain}
    />
  )
}

export type WorkConsentPickerProblem = NonNullable<WorkRelaySelection['consentProblem']>

export const WORK_CONSENT_PICKER_SETTLE_MS = 1_600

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
 * plans are off, this plan is paused, or allowing could not be confirmed (`selectRelay` → `needsConsent`). Never dropped silently.
 * "Allow & use {Model}" allows the account's AI plans on every Mac and routine; "Turn {Plan} back on & use {Model}" resumes only
 * that plan. The parent owns the write (`allow`, which throws when the receipt does not cover the plan).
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
  const [phase, setPhase] = useState<WorkConsentPromptPhase>('asking')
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
    if (phase !== 'confirmed') {
      return
    }

    const timer = setTimeout(() => done.current(), settleMs)

    return () => clearTimeout(timer)
  }, [phase, settleMs])

  const run = async () => {
    if (phase === 'submitting' || phase === 'confirmed') {
      return
    }

    setPhase('submitting')

    try {
      await allow(resume)

      if (live.current) {
        setPhase('confirmed')
      }
    } catch {
      if (live.current) {
        setPhase('error')
      }
    }
  }

  return (
    <WorkConsentPrompt
      allowingLabel={words.allowing}
      allowLabel={resume ? words.resumeAndUse(planName, model) : words.allowAndUse(model)}
      body={words.problem[problem](planName)}
      compact
      confirmed={words.allowed(model)}
      data={{
        'data-matrix-model-consent-plan': plan,
        'data-matrix-model-consent-problem': problem,
        'data-matrix-model-consent-scope': resume ? 'resume' : 'account'
      }}
      failed={words.failed}
      help={resume ? words.resumeHelp : words.accountHelp}
      marker="data-matrix-model-consent"
      onAllow={() => void run()}
      phase={phase}
    />
  )
}
