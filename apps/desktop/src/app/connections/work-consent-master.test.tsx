import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider, type Locale } from '@/i18n'

import { ACCOUNT_CONNECTIONS_FIXTURE } from '../../../shared/account-connections'
import type { WorkAccountConsentRecord } from '../../../shared/matrix-work'

import { AccountSubscriptionsSection } from './connections-section'
import { bindFirstRunAccount, resetFirstRunForTests } from './first-run-store'
import { $accountConnections, $workAccountConsent, refreshWorkAccountConsent, resetAccountConnections } from './store'
import { WorkAccountConsentMaster } from './work-consent-master'

const ON: WorkAccountConsentRecord = { state: 'on', alsoWhenScheduled: true, revision: 3, grantedAt: 10, pausedPlans: [] }
const OFF: WorkAccountConsentRecord = { state: 'off', alsoWhenScheduled: false, revision: 4, grantedAt: 10, revokedAt: 20, pausedPlans: [] }
const TITLE = 'Let assistants use your connected AI plans'

beforeEach(() => {
  resetFirstRunForTests()
  resetAccountConnections()
  window.localStorage.clear()
  bindFirstRunAccount('@an:atum.chat')
})

afterEach(() => {
  cleanup()
  resetAccountConnections()
})

function bridgeWith(read: () => Promise<unknown>) {
  return {
    readAccountConsent: vi.fn(read) as never as () => Promise<WorkAccountConsentRecord>,
    // A confirmed grant is always a newer revision than what it replaces.
    setAccountConsent: vi.fn(async () => ({ ...ON, revision: 9 })),
    revokeAccountConsent: vi.fn(async () => OFF)
  }
}

function draw(bridge: ReturnType<typeof bridgeWith>, onChanged = vi.fn(), locale: Locale = 'en') {
  const view = render(
    <I18nProvider configClient={null} initialLocale={locale}>
      <WorkAccountConsentMaster bridge={bridge} onChanged={onChanged} />
    </I18nProvider>
  )

  return { ...view, onChanged }
}

const row = (container: HTMLElement) => container.querySelector<HTMLElement>('[data-atum-work-consent]')!

describe('Settings › AI plans: the one switch', () => {
  it('loading: a quiet spinner and “Checking…”, never a switch that reads off', async () => {
    const { container } = draw(bridgeWith(() => new Promise(() => {})))

    await waitFor(() => expect(row(container).dataset.atumWorkConsent).toBe('loading'))
    expect(screen.getByText(TITLE)).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe('Checking…')
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('error: a calm line and Try again, never “off”; Try again reads again', async () => {
    const bridge = bridgeWith(() => Promise.reject(new Error('offline')))
    const { container } = draw(bridge)

    await waitFor(() => expect(row(container).dataset.atumWorkConsent).toBe('error'))
    expect(screen.getByRole('alert').textContent).toBe('Couldn’t check your AI plan settings.')
    expect(screen.queryByRole('switch')).toBeNull()
    expect(container.textContent).not.toContain('Off.')

    bridge.readAccountConsent = vi.fn(async () => ON)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Try again' })))
    await waitFor(() => expect(row(container).dataset.atumWorkConsent).toBe('on'))
  })

  it('on: checked, across all Macs and routines; turning it off revokes once and re-picks', async () => {
    const bridge = bridgeWith(async () => ON)
    const { container, onChanged } = draw(bridge)

    const toggle = await screen.findByRole('switch', { name: TITLE })
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText('Across all your Macs and scheduled routines')).toBeTruthy()

    await act(async () => fireEvent.click(toggle))
    expect(bridge.revokeAccountConsent).toHaveBeenCalledOnce()
    expect(onChanged).toHaveBeenCalledOnce()
    await waitFor(() => expect(row(container).dataset.atumWorkConsent).toBe('off'))
  })

  it('off: unchecked with one plain line; turning it on allows everything in one tap', async () => {
    const bridge = bridgeWith(async () => OFF)
    const { container, onChanged } = draw(bridge)

    const toggle = await screen.findByRole('switch', { name: TITLE })
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    expect(screen.getByText('Off. Your assistants use Atum’s models instead.')).toBeTruthy()

    await act(async () => fireEvent.click(toggle))
    expect(bridge.setAccountConsent).toHaveBeenCalledExactlyOnceWith({ alsoWhenScheduled: true })
    expect(onChanged).toHaveBeenCalledOnce()
    await waitFor(() => expect(row(container).dataset.atumWorkConsent).toBe('on'))
  })

  it('on for chats only: says so and Include routines turns routines on', async () => {
    const bridge = bridgeWith(async () => ({ ...ON, alsoWhenScheduled: false }))
    const { container } = draw(bridge)

    await waitFor(() => expect(row(container).dataset.atumWorkConsent).toBe('chats_only'))
    expect(screen.getByText('On for chats. Scheduled routines don’t use them yet.')).toBeTruthy()

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Include routines' })))
    expect(bridge.setAccountConsent).toHaveBeenCalledExactlyOnceWith({ alsoWhenScheduled: true })
  })

  it('a plan paused on its own shows one quiet row with Resume', async () => {
    const bridge = bridgeWith(async () => ({ ...ON, pausedPlans: ['claude', 'opencode-go'] }))
    const { container } = draw(bridge)

    await waitFor(() => expect(container.querySelector('[data-atum-work-consent-paused="claude"]')).not.toBeNull())
    expect(screen.getByText('Claude is paused')).toBeTruthy()
    expect(screen.getByText('OpenCode Go is paused')).toBeTruthy()

    await act(async () => fireEvent.click(container.querySelector<HTMLButtonElement>('[data-atum-work-consent-resume="claude"]')!))
    expect(bridge.setAccountConsent).toHaveBeenCalledExactlyOnceWith({ alsoWhenScheduled: true, resumePlan: 'claude' })
  })

  it('a failed change says so beside the switch and keeps the last confirmed state', async () => {
    const bridge = bridgeWith(async () => ON)
    bridge.revokeAccountConsent = vi.fn(async () => Promise.reject(new Error('offline')))
    const { container, onChanged } = draw(bridge)

    const toggle = await screen.findByRole('switch', { name: TITLE })
    await act(async () => fireEvent.click(toggle))

    expect(screen.getByRole('alert').textContent).toBe('Couldn’t save that change. Try again.')
    expect(row(container).dataset.atumWorkConsent).toBe('on')
    expect(screen.getByRole('switch', { name: TITLE }).getAttribute('aria-checked')).toBe('true')
    expect(onChanged).not.toHaveBeenCalled()
    expect($workAccountConsent.get().status).toBe('error')
  })

  it('a write in flight disables the switch', async () => {
    const bridge = bridgeWith(async () => OFF)
    bridge.setAccountConsent = vi.fn(() => new Promise<WorkAccountConsentRecord>(() => {}))
    draw(bridge)

    const toggle = await screen.findByRole('switch', { name: TITLE })
    fireEvent.click(toggle)
    await waitFor(() => expect((screen.getByRole('switch', { name: TITLE }) as HTMLButtonElement).disabled).toBe(true))
    expect(screen.getByRole('status').textContent).toBe('Saving…')
  })

  it('is said in Vietnamese', async () => {
    draw(bridgeWith(async () => ON), vi.fn(), 'vi')

    expect(await screen.findByRole('switch', { name: 'Cho trợ lý dùng các gói AI đã kết nối' })).toBeTruthy()
    expect(screen.getByText('Trên mọi máy Mac và tác vụ định kỳ của bạn')).toBeTruthy()
  })
})

describe('Settings › AI plans section', () => {
  it('puts the one switch first; per-plan Stop using is a quiet secondary action', async () => {
    $accountConnections.set(ACCOUNT_CONNECTIONS_FIXTURE)

    const bridge = {
      ...bridgeWith(async () => ON),
      openPlanConnect: vi.fn(async () => {}),
      readConnections: vi.fn(async () => ACCOUNT_CONNECTIONS_FIXTURE),
      readPlanConsent: vi.fn(async (plan?: string) => ({
        state: plan === 'codex' ? ('on' as const) : ('off' as const), agents: [], eligible: [], macs: [], alsoWhenScheduled: true, grantedAt: 1
      })),
      revokePlanConsent: vi.fn(async () => ({ state: 'off' as const, agents: [], eligible: [], macs: [], alsoWhenScheduled: true })),
      readPlanLabels: vi.fn(async () => ({ codex: { state: 'ready' as const, label: 'ChatGPT Plus' } }))
    }

    const { container } = render(
      <I18nProvider configClient={null} initialLocale="en">
        <AccountSubscriptionsSection bridge={bridge} />
      </I18nProvider>
    )

    await screen.findByRole('switch', { name: TITLE })
    const section = container.querySelector<HTMLElement>('[data-matrix-settings-section="subscriptions"]')!
    const firstRow = section.querySelector('.atum-settings-row')!
    expect(firstRow.hasAttribute('data-atum-work-consent')).toBe(true)

    const stop = await screen.findByRole('button', { name: 'Stop using' })
    expect(stop.className).toContain('ak-btn--plain')

    await act(async () => fireEvent.click(stop))
    expect(bridge.revokePlanConsent).toHaveBeenCalledWith('codex')
    await waitFor(() => expect(bridge.readAccountConsent).toHaveBeenCalledTimes(2))
  })

  it('Stop using fences a read already in flight: a late pre-pause answer never clears the pause', async () => {
    $accountConnections.set(ACCOUNT_CONNECTIONS_FIXTURE)
    let answerStale: (value: WorkAccountConsentRecord) => void = () => {}
    const paused: WorkAccountConsentRecord = { ...ON, pausedPlans: ['codex'] }
    const readAccountConsent = vi
      .fn<() => Promise<WorkAccountConsentRecord>>()
      .mockResolvedValueOnce(ON)
      // A focus re-read that starts before the pause and answers after it, at the same revision.
      .mockImplementationOnce(() => new Promise(done => { answerStale = done }))
      .mockResolvedValue(paused)

    const bridge = {
      ...bridgeWith(async () => ON),
      readAccountConsent,
      openPlanConnect: vi.fn(async () => {}),
      readConnections: vi.fn(async () => ACCOUNT_CONNECTIONS_FIXTURE),
      readPlanConsent: vi.fn(async (plan?: string) => ({
        state: plan === 'codex' ? ('on' as const) : ('off' as const), agents: [], eligible: [], macs: [], alsoWhenScheduled: true, grantedAt: 1
      })),
      revokePlanConsent: vi.fn(async () => ({ state: 'off' as const, agents: [], eligible: [], macs: [], alsoWhenScheduled: true })),
      readPlanLabels: vi.fn(async () => ({ codex: { state: 'ready' as const, label: 'ChatGPT Plus' } }))
    }

    const { container } = render(
      <I18nProvider configClient={null} initialLocale="en">
        <AccountSubscriptionsSection bridge={bridge} />
      </I18nProvider>
    )

    await screen.findByRole('switch', { name: TITLE })
    void refreshWorkAccountConsent(bridge)

    await act(async () => fireEvent.click(await screen.findByRole('button', { name: 'Stop using' })))
    expect(bridge.revokePlanConsent).toHaveBeenCalledWith('codex')
    await waitFor(() => expect($workAccountConsent.get().record?.pausedPlans).toEqual(['codex']))

    await act(async () => answerStale(ON))
    expect($workAccountConsent.get().record?.pausedPlans).toEqual(['codex'])
    expect(container.querySelector('[data-atum-work-consent-paused="codex"]')).not.toBeNull()
  })

  it('hides the switch on a bridge that cannot read the account’s consent', () => {
    const { container } = render(
      <I18nProvider configClient={null} initialLocale="en">
        <AccountSubscriptionsSection bridge={{ openPlanConnect: vi.fn(async () => {}) }} />
      </I18nProvider>
    )

    expect(container.querySelector('[data-atum-work-consent]')).toBeNull()
  })
})
