import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'
import { $matrixSettingsRequest } from '@/matrix/settings-requests'

import { ACCOUNT_CONNECTIONS_FIXTURE, type AccountConnectionsView } from '../../../shared/account-connections'
import type { FirstRunLabels } from '../../../shared/first-run-labels'
import type { MatrixWorkPlanConsent } from '../../../shared/matrix-work'

import { AccountSubscriptionsSection } from './connections-section'
import { FirstRunConnections } from './first-run-connections'
import { $firstRunOpenCodeGo, bindFirstRunAccount, resetFirstRunForTests } from './first-run-store'
import { $accountConnections, $accountConnectProgress, resetAccountConnections } from './store'
import { accountPlanRow, accountPlanUse } from './view'

/**
 * Settings plan slice 2: one account projection across the first chat, the picker's store and Settings › Connections. The same
 * account state (registry, this Mac's native status, a sign-in in flight, the OpenCode Go key) must read the same in both
 * places a person sees plan rows.
 */

const off: MatrixWorkPlanConsent = { state: 'off', agents: [], eligible: [], macs: [], alsoWhenScheduled: true, grantedAt: 1 }

const NO_PLANS: AccountConnectionsView = {
  source: 'account',
  thisDevice: ACCOUNT_CONNECTIONS_FIXTURE.thisDevice,
  connections: ACCOUNT_CONNECTIONS_FIXTURE.connections.map(connection =>
    connection.kind === 'plan' ? { ...connection, status: 'not_connected' as const, devices: [], models: [] } : connection
  )
}

function bridge(labels: FirstRunLabels = {}) {
  return {
    openPlanConnect: vi.fn(async () => {}),
    readPlanConsent: vi.fn(async () => off),
    readPlanLabels: vi.fn(async () => labels)
  }
}

function renderBoth(labels: FirstRunLabels = {}) {
  return render(
    <I18nProvider configClient={null} initialLocale="en">
      <FirstRunConnections connect={vi.fn()} />
      <AccountSubscriptionsSection bridge={bridge(labels)} />
    </I18nProvider>
  )
}

const firstChat = () => window.document.querySelector<HTMLElement>('[data-atum-first-run-connections]')!

const firstChatState = (plan: string) =>
  firstChat().querySelector(`[data-atum-first-run-row="${plan}"]`)?.getAttribute('data-atum-first-run-state')

const settingsUse = (plan: string) =>
  window.document.querySelector(`[data-matrix-settings-section="subscriptions"] [data-atum-connection="${plan}"]`)?.getAttribute('data-atum-connection-use')

const settingsAction = (plan: string) =>
  window.document
    .querySelector(`[data-matrix-settings-section="subscriptions"] [data-atum-connection="${plan}"]`)
    ?.querySelector<HTMLButtonElement>('[data-atum-connection-action]')

beforeEach(() => {
  resetFirstRunForTests()
  resetAccountConnections()
  window.localStorage.clear()
  bindFirstRunAccount('@lan:atum.chat')
  $matrixSettingsRequest.set(null)
})

afterEach(() => cleanup())

describe('one account projection', () => {
  it('no plans: every plan offers Connect in both places, and nothing claims to be in use', async () => {
    $accountConnections.set(NO_PLANS)
    renderBoth()

    await waitFor(() => expect(settingsUse('codex')).toBe('connect'))

    for (const plan of ['codex', 'claude', 'antigravity']) {
      expect(firstChatState(plan)).toBe('connect')
      expect(settingsUse(plan)).toBe('connect')
      expect(settingsAction(plan)?.getAttribute('data-atum-connection-action')).toBe('connect')
    }

    expect(screen.queryByRole('button', { name: 'Stop using' })).toBeNull()
    expect(screen.getByRole('switch', { name: 'Pick the best plan automatically' })).toBeTruthy()
  })

  it('a plan saved on another Mac is Ready in the first chat too, as Settings and the picker read it', async () => {
    // Fixture: ChatGPT on this Mac, Claude last seen on the Mac mini, Antigravity not connected.
    $accountConnections.set(ACCOUNT_CONNECTIONS_FIXTURE)
    renderBoth()

    await waitFor(() => expect(settingsUse('claude')).toBe('ready'))
    expect(firstChatState('claude')).toBe('ready')
    expect(within(firstChat()).getByText('Last seen on Mac mini')).toBeTruthy()
    expect(firstChatState('codex')).toBe('ready')
    expect(settingsUse('codex')).toBe('ready')
    expect(firstChatState('antigravity')).toBe('connect')
    expect(settingsUse('antigravity')).toBe('connect')
  })

  it('a plan signed in on this Mac reads Ready before the account record catches up, in both places', async () => {
    $accountConnections.set(NO_PLANS)
    renderBoth({ antigravity: { state: 'ready', label: 'Google AI Pro' } })

    await waitFor(() => expect(settingsUse('antigravity')).toBe('ready'))
    expect(firstChatState('antigravity')).toBe('ready')
    const row = window.document.querySelector('[data-matrix-settings-section="subscriptions"] [data-atum-connection="antigravity"]')!
    expect(within(row as HTMLElement).queryByRole('button', { name: 'Connect' })).toBeNull()
    expect(row.textContent).toContain('Ready on this Mac · no Protons used')
  })

  it('a sign-in in flight says "Finish in your browser" in both places, and neither offers a second Connect', async () => {
    $accountConnections.set(NO_PLANS)
    $accountConnectProgress.set({ plan: 'claude', phase: 'signing_in' })
    renderBoth()

    await waitFor(() => expect(settingsUse('claude')).toBe('signing_in'))
    // The first chat's rows share one state set (unified first run, 11-28): a sign-in in flight is the row's spinner.
    expect(firstChatState('claude')).toBe('connecting')
    expect(screen.getAllByText('Finish in your browser')).toHaveLength(2)
    expect(settingsAction('claude')?.disabled).toBe(true)
    expect(firstChat().querySelector('[data-atum-first-run-connect="claude"]')).toBeNull()
  })

  it('a plan that needs attention keeps its fix, whatever this Mac reports', () => {
    const row = { plan: 'claude' as const, state: 'needs_attention' as const }

    expect(accountPlanUse(row, { state: 'ready' })).toBe('connect')
    expect(accountPlanUse(accountPlanRow(ACCOUNT_CONNECTIONS_FIXTURE, 'claude'))).toBe('ready')
    expect(accountPlanUse({ plan: 'codex', state: 'not_connected' }, undefined, { plan: 'codex', phase: 'failed' })).toBe('connect')
  })

  it('the OpenCode Go key Settings reads is what the first chat shows', async () => {
    $accountConnections.set(NO_PLANS)
    $firstRunOpenCodeGo.set(true)
    renderBoth()

    await waitFor(() => expect(firstChatState('opencode')).toBe('ready'))
    const row = window.document.querySelector('[data-atum-connection="opencode_go"]')!
    expect(row.getAttribute('data-atum-connection-state')).toBe('connected')
  })

  it('the first chat has one short link to the same rows in Settings', () => {
    $accountConnections.set(NO_PLANS)
    render(
      <I18nProvider configClient={null} initialLocale="en">
        <FirstRunConnections connect={vi.fn()} />
      </I18nProvider>
    )

    fireEvent.click(screen.getByRole('button', { name: 'Manage in Settings' }))
    expect($matrixSettingsRequest.get()?.pane).toBe('aiPlans')
  })
})
