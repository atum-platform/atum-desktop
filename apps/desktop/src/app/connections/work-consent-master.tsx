import { useState } from 'react'

import { WORK_RELAY_PLAN_NAMES } from '@/app/work/relay-copy'
import { Switch } from '@/components/ui/switch'
import { useI18n } from '@/i18n'
import { SettingsRow } from '@/matrix/settings-row'

import type { WorkAccountConsentSetInput } from '../../../shared/matrix-work'
import type { WorkRelayPlan } from '../../../shared/matrix-work-relay'

import type { WorkAccountConsentBridge } from './store'
import { useWorkAccountConsent } from './use-work-account-consent'
import { workConsentCopy } from './work-consent-copy'

/**
 * Settings › Connections › AI plans: the one switch (REQ-WORK-CONSENT-UX-01). "Let assistants use your connected AI plans", across
 * every Mac and scheduled routine: the whole mental model. Per-plan Stop using stays a quiet secondary action on each row.
 *
 * Every state is its own: checking (a spinner, never a switch that reads "off"), couldn't check (a calm line and Try again, never
 * "off"), on, on for chats only (with Include routines), off, and a plan paused on its own (with Resume). A write in flight disables
 * the switch; a failed write says so beside it and leaves the last confirmed state showing.
 */
export function WorkAccountConsentMaster({
  bridge,
  onChanged
}: {
  bridge: WorkAccountConsentBridge
  /** After a confirmed change: re-read the plan rows and re-pick (the assistants move on, or come back). */
  onChanged?: () => void
}) {
  const { locale } = useI18n()
  const words = workConsentCopy(locale).settings
  const consent = useWorkAccountConsent({ bridge })
  const [saving, setSaving] = useState(false)
  const [writeFailed, setWriteFailed] = useState(false)
  const record = consent.record

  const change = async (write: () => Promise<unknown>) => {
    if (saving) {
      return
    }

    setSaving(true)
    setWriteFailed(false)

    try {
      await write()
      onChanged?.()
    } catch {
      setWriteFailed(true)
    } finally {
      setSaving(false)
    }
  }

  const grant = (input: WorkAccountConsentSetInput) => change(() => consent.grant(input))
  const retry = () => void consent.refresh()

  // Nothing confirmed yet: checking, or the check failed. Neither is "off".
  if (!record) {
    const failed = consent.status === 'error'

    return (
      <SettingsRow
        control={
          failed ? (
            <button className="ak-btn ak-btn--sm" data-atum-work-consent-retry onClick={retry} type="button">
              {words.tryAgain}
            </button>
          ) : (
            <span aria-hidden className="ak-spinner size-4" />
          )
        }
        data-atum-work-consent={failed ? 'error' : 'loading'}
        help={
          failed ? (
            <span data-atum-work-consent-notice="read" role="alert">
              {words.readFailed}
            </span>
          ) : (
            <span role="status">{words.checking}</span>
          )
        }
        title={words.title}
      />
    )
  }

  const on = record.state === 'on'
  const failed = consent.status === 'error'
  const notice = failed ? (writeFailed ? 'write' : 'read') : undefined
  const paused = on ? record.pausedPlans : []

  const help = notice ? (
    <span data-atum-work-consent-notice={notice} role="alert">
      {notice === 'write' ? words.writeFailed : words.readFailed}
    </span>
  ) : saving ? (
    <span role="status">{words.saving}</span>
  ) : !on ? (
    words.offLine
  ) : record.alsoWhenScheduled ? (
    words.line
  ) : (
    words.chatsOnlyLine
  )

  return (
    <>
      <SettingsRow
        control={
          <span className="flex items-center gap-(--ak-s2)">
            {notice === 'read' && (
              <button className="ak-btn ak-btn--sm ak-btn--plain" data-atum-work-consent-retry onClick={retry} type="button">
                {words.tryAgain}
              </button>
            )}
            {on && !record.alsoWhenScheduled && !notice && (
              <button
                className="ak-btn ak-btn--sm ak-btn--plain"
                data-atum-work-consent-include-routines
                disabled={saving}
                onClick={() => void grant({ alsoWhenScheduled: true })}
                type="button"
              >
                {words.includeRoutines}
              </button>
            )}
            <Switch
              aria-busy={saving || undefined}
              aria-label={words.title}
              checked={on}
              data-atum-work-consent-switch
              disabled={saving}
              onCheckedChange={next => void (next ? grant({ alsoWhenScheduled: true }) : change(() => consent.revoke()))}
            />
          </span>
        }
        data-atum-work-consent={on ? (record.alsoWhenScheduled ? 'on' : 'chats_only') : 'off'}
        help={help}
        title={words.title}
      />
      {paused.map((plan: WorkRelayPlan) => (
        <SettingsRow
          control={
            <button
              className="ak-btn ak-btn--sm ak-btn--plain"
              data-atum-work-consent-resume={plan}
              disabled={saving}
              onClick={() => void grant({ alsoWhenScheduled: record.alsoWhenScheduled, resumePlan: plan })}
              type="button"
            >
              {words.resume}
            </button>
          }
          data-atum-work-consent-paused={plan}
          key={plan}
          title={words.paused(WORK_RELAY_PLAN_NAMES[plan])}
        />
      ))}
    </>
  )
}
