import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider, type Locale } from '@/i18n'

import { ACCOUNT_CONNECTIONS_FIXTURE } from '../../../shared/account-connections'
import type { ProviderUpdatesSnapshot } from '../../../shared/matrix-provider-updates'
import { MATRIX_PROVIDER_UPDATES_COPY } from '../../../shared/matrix-provider-updates-copy'
import type { MatrixWorkPlanConsent } from '../../../shared/matrix-work'

import { AccountSubscriptionsSection } from './connections-section'
import { resetFirstRunForTests } from './first-run-store'
import { $providerUpdates } from './provider-updates-store'
import { $accountConnections, resetAccountConnections } from './store'

const off: MatrixWorkPlanConsent = { state: 'off', agents: [], eligible: [], macs: [], alsoWhenScheduled: false }

afterEach(cleanup)

beforeEach(() => {
  resetFirstRunForTests()
  resetAccountConnections()
  $providerUpdates.set(null)
  $accountConnections.set(ACCOUNT_CONNECTIONS_FIXTURE)
})

function renderSection(initial: ProviderUpdatesSnapshot | null, locale: Locale = 'en') {
  let push: ((snapshot: ProviderUpdatesSnapshot | null) => void) | undefined

  const bridge = {
    openPlanConnect: vi.fn(async () => {}),
    readPlanConsent: vi.fn(async () => off),
    readPlanLabels: vi.fn(async () => ({})),
    readProviderUpdates: vi.fn(async () => initial),
    providerUpdateAction: vi.fn(async () => initial),
    onProviderUpdatesChanged: vi.fn((listener: (snapshot: ProviderUpdatesSnapshot | null) => void) => {
      push = listener

      return () => {push = undefined}
    })
  }

  const view = render(
    <I18nProvider configClient={null} initialLocale={locale}>
      <AccountSubscriptionsSection bridge={bridge} />
    </I18nProvider>
  )

  const row = () => view.container.querySelector<HTMLElement>('[data-atum-provider-updates]')

  return { bridge, view, row, push: (snapshot: ProviderUpdatesSnapshot | null) => act(() => push?.(snapshot)) }
}

const snapshot = (plans: ProviderUpdatesSnapshot['plans'], extra: Partial<ProviderUpdatesSnapshot> = {}): ProviderUpdatesSnapshot =>
  ({ plans, checking: false, offline: false, ...extra })

describe('Settings › Connections › AI plans: background AI plan updates', () => {
  it('shows nothing until main reports plans it can update', async () => {
    const { bridge, row } = renderSection(null)

    await waitFor(() => expect(bridge.readProviderUpdates).toHaveBeenCalled())
    expect(row()).toBeNull()
  })

  it('is one quiet row: up to date with the automatic policy, a tip, and Check for updates', async () => {
    const { bridge, row } = renderSection(snapshot([{ plan: 'codex', state: 'up_to_date' }, { plan: 'claude', state: 'up_to_date' }]))

    await waitFor(() => expect(row()).not.toBeNull())
    const each = within(row()!)

    expect(row()!.dataset.atumProviderUpdates).toBe('up_to_date')
    expect(each.getByText('AI plan updates')).toBeTruthy()
    expect(each.getByText('Up to date · Updates automatically when idle')).toBeTruthy()
    expect(each.getByRole('button', { name: 'How automatic AI plan updates work' })).toBeTruthy()
    const status = each.getByRole('status')

    expect(status.textContent).toContain('AI plan update status: Up to date')
    expect(status.textContent).toContain('ChatGPT update status: Up to date')
    expect(status.textContent).toContain('Claude update status: Up to date')

    await act(async () => {fireEvent.click(each.getByRole('button', { name: 'Check for AI plan updates' }))})
    expect(bridge.providerUpdateAction).toHaveBeenCalledWith('check', undefined)
  })

  it('offers Update now for the one plan with an update, and Try again after a failure', async () => {
    const { bridge, row, push } = renderSection(snapshot([{ plan: 'codex', state: 'available' }, { plan: 'claude', state: 'up_to_date' }]))

    await waitFor(() => expect(row()).not.toBeNull())
    expect(within(row()!).getByText('Update available for ChatGPT')).toBeTruthy()
    const update = within(row()!).getByRole('button', { name: 'Update ChatGPT now' })

    expect(update.textContent).toBe('Update now')
    await act(async () => {fireEvent.click(update)})
    expect(bridge.providerUpdateAction).toHaveBeenCalledWith('update', 'codex')

    push(snapshot([{ plan: 'codex', state: 'updating' }, { plan: 'claude', state: 'up_to_date' }]))
    expect(within(row()!).getByText('Updating ChatGPT in background…')).toBeTruthy()
    expect(within(row()!).getByRole('button', { name: 'Updating…' })).toHaveProperty('disabled', true)

    push(snapshot([{ plan: 'codex', state: 'failed' }, { plan: 'claude', state: 'failed' }]))
    expect(within(row()!).getByText('Couldn’t update — try again')).toBeTruthy()
    const retry = within(row()!).getByRole('button', { name: 'Try updating AI plans again' })

    expect(retry.textContent).toBe('Try again')
    await act(async () => {fireEvent.click(retry)})
    expect(bridge.providerUpdateAction).toHaveBeenLastCalledWith('retry', undefined)
  })

  it('waits quietly while a task runs, and while offline, with no control to press', async () => {
    const { row, push } = renderSection(snapshot([{ plan: 'claude', state: 'waiting_for_turn' }]))

    await waitFor(() => expect(row()).not.toBeNull())
    expect(within(row()!).getByText('Waiting for Claude to finish its current task')).toBeTruthy()
    expect(row()!.querySelector('[data-atum-provider-update-action]')).toBeNull()

    push(snapshot([{ plan: 'claude', state: 'available' }], { offline: true }))
    expect(within(row()!).getByText('Offline — updates will resume when back online')).toBeTruthy()
    expect(row()!.querySelector('[data-atum-provider-update-action]')).toBeNull()
  })

  it.each(['vi', 'ja', 'zh', 'zh-hant'] as const)('speaks %s from the locked table', async locale => {
    const copy = MATRIX_PROVIDER_UPDATES_COPY[locale]
    const { row } = renderSection(snapshot([{ plan: 'codex', state: 'up_to_date' }]), locale)

    await waitFor(() => expect(row()).not.toBeNull())
    expect(within(row()!).getByText(copy['providerUpdates.section.rowTitle'])).toBeTruthy()
    expect(within(row()!).getByRole('button', { name: copy['providerUpdates.a11y.checkForUpdates'] }).textContent)
      .toBe(copy['providerUpdates.action.checkForUpdates'])
    expect(screen.queryByText(MATRIX_PROVIDER_UPDATES_COPY.en['providerUpdates.section.rowTitle'])).toBeNull()
  })
})
