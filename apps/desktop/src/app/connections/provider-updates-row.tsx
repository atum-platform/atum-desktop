import { useState } from 'react'

import { useI18n } from '@/i18n'
import { SettingsRow } from '@/matrix/settings-row'

import {
  PROVIDER_UPDATE_PLAN_NAMES,
  type ProviderUpdateAction,
  type ProviderUpdatePlan,
  type ProviderUpdatePlanState,
  providerUpdatesLine
} from '../../../shared/matrix-provider-updates'
import { type MatrixProviderUpdatesPlainKey, matrixProviderUpdatesText } from '../../../shared/matrix-provider-updates-copy'

import { type ProviderUpdatesBridge, useProviderUpdates } from './provider-updates-store'

/** One plan's state in plain words, for the per-plan screen-reader lines. */
const PLAN_STATE_TEXT: Record<ProviderUpdatePlanState, MatrixProviderUpdatesPlainKey> = {
  up_to_date: 'providerUpdates.status.upToDate',
  checking: 'providerUpdates.status.checking',
  available: 'providerUpdates.status.updateAvailable',
  waiting_for_turn: 'providerUpdates.status.waitingForTask',
  updating: 'providerUpdates.status.updatingInBackground',
  updated: 'providerUpdates.status.updated',
  failed: 'providerUpdates.status.failed'
}

/**
 * Settings › Connections › AI plans: the one quiet row for background AI plan updates (REQ-PROVIDER-AUTO-UPDATE-01).
 * Its line follows the copy spec's priority order; its one control is the manual fallback (Update now, Try again,
 * Check for updates). This is the only place with update controls for plans: the rail keeps Atum's single pill.
 */
export function ProviderUpdatesRow({
  bridge = typeof window === 'undefined' ? undefined : window.atumMatrix?.work
}: {
  bridge?: Partial<ProviderUpdatesBridge>
}) {
  const { locale } = useI18n()
  const snapshot = useProviderUpdates(bridge)
  const [busy, setBusy] = useState(false)

  if (!snapshot || (snapshot.plans.length === 0 && !snapshot.offline)) {return null}

  const text = (key: MatrixProviderUpdatesPlainKey) => matrixProviderUpdatesText(locale, key)
  const line = providerUpdatesLine(snapshot, locale)
  const plan = line.plan
  const name = plan ? PROVIDER_UPDATE_PLAN_NAMES[plan] : undefined

  const act = (action: ProviderUpdateAction, target?: ProviderUpdatePlan) => {
    if (!bridge?.providerUpdateAction || busy) {return}
    setBusy(true)
    void bridge.providerUpdateAction(action, target)
      .catch(() => undefined)
      .finally(() => setBusy(false))
  }

  const button = (label: string, ariaLabel: string, action: string, onClick?: () => void, disabled = false) => (
    <button
      aria-busy={disabled || undefined}
      aria-label={ariaLabel}
      className="ak-btn ak-btn--sm ak-btn--plain"
      data-atum-provider-update-action={action}
      disabled={disabled || !bridge?.providerUpdateAction}
      onClick={onClick}
      type="button"
    >
      {label}
    </button>
  )

  const control = line.state === 'failed'
    ? button(text('providerUpdates.action.tryAgain'),
      name ? matrixProviderUpdatesText(locale, 'providerUpdates.a11y.retryPlanUpdate', { plan: name }) : text('providerUpdates.a11y.retryUpdate'),
      'retry', () => act('retry', plan), busy)
    : line.state === 'available'
      ? button(text('providerUpdates.action.updateNow'),
        name ? matrixProviderUpdatesText(locale, 'providerUpdates.a11y.updatePlanNow', { plan: name }) : text('providerUpdates.a11y.updateNow'),
        'update', () => act('update', plan), busy)
      : line.state === 'updating'
        ? button(text('providerUpdates.action.updating'), text('providerUpdates.action.updating'), 'updating', undefined, true)
        : line.state === 'up_to_date' || line.state === 'updated' || line.state === 'checking'
          ? button(text('providerUpdates.action.checkForUpdates'), text('providerUpdates.a11y.checkForUpdates'), 'check',
            () => act('check'), busy || line.state === 'checking')
          : undefined

  return (
    <SettingsRow
      control={control}
      data-atum-provider-updates={line.state}
      help={
        <span aria-live="polite" data-atum-provider-updates-status role="status">
          <span aria-hidden>{line.state === 'up_to_date' ? `${line.text} · ${text('providerUpdates.section.autoPolicy')}` : line.text}</span>
          <span className="sr-only">
            <span>{matrixProviderUpdatesText(locale, 'providerUpdates.a11y.statusRegion', { status: line.text })}</span>
            {snapshot.plans.length > 1 && snapshot.plans.map(each => (
              <span key={each.plan}>
                {' '}
                {matrixProviderUpdatesText(locale, 'providerUpdates.a11y.planStatus', {
                  plan: PROVIDER_UPDATE_PLAN_NAMES[each.plan],
                  status: text(PLAN_STATE_TEXT[each.state])
                })}
              </span>
            ))}
          </span>
        </span>
      }
      tip={text('providerUpdates.section.tip')}
      tipLabel={text('providerUpdates.a11y.moreInfo')}
      title={text('providerUpdates.section.rowTitle')}
    />
  )
}
