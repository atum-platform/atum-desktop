import { useId } from 'react'

import { useWorkConsentCopy } from '@/app/connections/work-consent-copy'
import { WORK_RELAY_PLAN_NAMES } from '@/app/work/relay-copy'
import { Button } from '@/components/ui/button'
import { Check, Sparkles } from '@/lib/icons'

import { presentationPlanToWorkRelayPlan, type WorkConsentRequiredAsk } from '../../shared/matrix-work-consent-ask'

import type { WorkConsentAskPhase } from './work-consent-ask'

/** The friendly plan name for a `work_consent_required` plan code (ChatGPT, Claude, Antigravity, OpenCode Go). */
export function workConsentPlanName(plan: WorkConsentRequiredAsk['plan']): string {
  return WORK_RELAY_PLAN_NAMES[presentationPlanToWorkRelayPlan(plan)]
}

/**
 * The account's one Work consent, as native card chrome above the box in the owner's own assistant
 * chat (sibling of `VideoConsentCard`). One focus and one action: a plain title and one sentence
 * naming the plan, Allow & Continue and a quiet Not now. No checkbox: the click is the whole
 * consent. Allowing shows "Allowing…" on the disabled button, then one calm settled line that
 * leaves on its own (`useWorkConsentAsk` owns the timing). A failure says so in place and the same
 * button tries again: it is never silent and never reads as "not allowed". Nothing is posted into
 * the conversation.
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
  const titleId = useId()
  const plan = workConsentPlanName(ask.plan)

  if (phase === 'idle') {
    return null
  }

  if (phase === 'confirmed') {
    return (
      <div className="py-(--ak-s2)" data-matrix-work-consent="confirmed" data-matrix-work-consent-plan={ask.plan}>
        <span className="ak-ask-line ak-ask-line--ok" role="status">
          <Check aria-hidden className="ak-icon" />
          {words.allowed[ask.scope](plan)}
        </span>
      </div>
    )
  }

  const submitting = phase === 'submitting'
  const failed = phase === 'error'

  return (
    <section
      aria-busy={submitting || undefined}
      aria-labelledby={titleId}
      className="ak-ask w-full text-start"
      data-matrix-work-consent={phase}
      data-matrix-work-consent-plan={ask.plan}
      data-matrix-work-consent-scope={ask.scope}
      data-matrix-work-consent-trigger={ask.trigger}
      style={{ background: 'var(--ak-ground)', boxShadow: 'none', marginBlock: 'var(--ak-s2)' }}
    >
      <div className="ak-ask-head">
        <span className="ak-ask-mark">
          <Sparkles aria-hidden className="ak-icon" />
        </span>
        <div>
          <h2 className="ak-ask-title" id={titleId}>
            {words.title[ask.scope](plan)}
          </h2>
          <p className="ak-ask-body">{words.body[ask.scope][ask.trigger](plan)}</p>
        </div>
      </div>

      {failed && (
        <p className="ak-ask-body ps-11 text-(--atum-danger)" data-matrix-work-consent-error role="alert">
          {error === 'work_consent_revoked' ? words.accountOff : words.failed}
        </p>
      )}

      <div className="ak-ask-actions">
        <Button
          aria-busy={submitting || undefined}
          className="ak-btn ak-btn--primary ak-btn--sm"
          data-matrix-work-consent-allow
          disabled={submitting}
          onClick={onAllow}
          size="sm"
        >
          {submitting && <span aria-hidden className="ak-spinner size-3 shrink-0" />}
          {submitting ? words.allowing : failed ? words.tryAgain : words.allow}
        </Button>
        <Button
          className="ak-btn ak-btn--plain ak-btn--sm"
          data-matrix-work-consent-dismiss
          disabled={submitting}
          onClick={onDismiss}
          size="sm"
          variant="text"
        >
          {words.notNow}
        </Button>
      </div>
    </section>
  )
}
