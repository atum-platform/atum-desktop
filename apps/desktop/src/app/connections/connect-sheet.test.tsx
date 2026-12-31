import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $work, resetWorkStoreForTests } from '@/app/work/store'
import { I18nProvider } from '@/i18n'
import { $matrixSettingsRequest, $workSettingsTrip, endWorkSettingsTrip } from '@/matrix/settings-requests'

import { ACCOUNT_CONNECTIONS_FIXTURE } from '../../../shared/account-connections'

import { AccountConnectProgress, AccountConnectSheet } from './connect-sheet'
import { $accountConnect, $accountConnectProgress, completeAccountSignInOnly, openAccountConnect, resetAccountConnections, syncWorkAccountConsentRecord } from './store'

const port = () => ({
  readConnections: vi.fn(async () => null),
  openPlanConnect: vi.fn(async () => {}),
  readPlanConsent: vi.fn(),
  setPlanConsent: vi.fn(),
})

function show(node: React.ReactNode, locale: 'en' | 'vi' = 'en') {
  return render(
    <I18nProvider configClient={null} initialLocale={locale}>
      {node}
    </I18nProvider>
  )
}

beforeEach(() => {
  resetAccountConnections()
  resetWorkStoreForTests()
  $matrixSettingsRequest.set(null)
  endWorkSettingsTrip()
})

afterEach(() => {
  cleanup()
  resetAccountConnections()
})

describe('AccountConnectSheet: Ask', () => {
  it('is the plan’s mark, one title, one line and the one consent sentence, with no checkbox', () => {
    $work.set({ view: 'ready', protons: 'ok' })
    show(<AccountConnectSheet bridge={port()} />)
    act(() => openAccountConnect('claude'))

    const dialog = screen.getByRole('dialog', { name: 'Connect Claude' })
    expect(dialog.textContent).toContain('Sign in directly with Anthropic in your browser. Never paste passwords or keys into chat.')
    expect(dialog.textContent).toContain(
      'Uses your own Claude plan (no Protons). Once connected, your assistants can use your AI plans on all your Macs, including scheduled routines.'
    )
    expect(dialog.textContent).not.toMatch(/through this Mac|provider|consent/iu)
    expect(dialog.querySelector('[role="checkbox"], input[type="checkbox"]')).toBeNull()
    expect(dialog.textContent).not.toMatch(/price|\$/u)
  })

  it('asks to sign in again for a plan whose sign-in expired; the steps stay the same', async () => {
    $work.set({ view: 'ready', protons: 'ok' })
    const bridge = port()
    show(<AccountConnectSheet bridge={bridge} />)
    act(() => openAccountConnect('claude', 'connect', { reconnect: true }))

    expect(screen.getByRole('dialog', { name: 'Sign in again with Claude' }).dataset.atumConnectMode).toBe('connect')
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    })
    expect(bridge.openPlanConnect).toHaveBeenCalledWith('claude')

    // A first connection keeps its own title, and the request carries nothing extra.
    act(() => openAccountConnect('claude', 'connect', { reconnect: false }))
    expect(screen.getByRole('dialog', { name: 'Connect Claude' })).toBeTruthy()
    expect($accountConnect.get()).toEqual({ plan: 'claude', mode: 'connect' })
  })

  it('Continue closes what covers Work and opens the plan’s own sign-in there', async () => {
    $work.set({ view: 'ready', protons: 'ok' })
    const bridge = port()
    const leave = vi.fn()
    show(<AccountConnectSheet bridge={bridge} onLeave={leave} />)
    act(() => openAccountConnect('antigravity'))

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Continue' }))
    })

    expect(leave).toHaveBeenCalledOnce()
    expect(bridge.openPlanConnect).toHaveBeenCalledWith('antigravity')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it.each(['off', 'unavailable'] as const)('offers recovery instead of a sign-in when Work is %s, even if already allowed', async view => {
    const bridge = port()
    $work.set({ view, protons: 'ok' })
    syncWorkAccountConsentRecord({ state: 'on', alsoWhenScheduled: false, revision: 1, pausedPlans: [] })
    show(<AccountConnectSheet bridge={bridge} />)
    await act(async () => openAccountConnect('codex'))

    expect(bridge.openPlanConnect).not.toHaveBeenCalled()
    expect($accountConnectProgress.get()).toBeNull()
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Open Devices & Macs' }))
    expect($matrixSettingsRequest.get()?.pane).toBe('workOnThisMac')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect($workSettingsTrip.get()).toBeNull()
  })

  it('on a device without Work, says where to connect instead', () => {
    $work.set(null)
    show(<AccountConnectSheet bridge={port()} />, 'vi')
    act(() => openAccountConnect('codex'))

    const dialog = screen.getByRole('dialog', { name: 'Kết nối ChatGPT' })
    expect(dialog.textContent).toContain('Mở Atum trên máy Mac để kết nối.')
    expect(screen.queryByRole('button', { name: 'Tiếp tục' })).toBeNull()
  })
})

describe('AccountConnectProgress: Finish and Done in the Work title band', () => {
  it('retries a failed sign-in from chat without granting permission, even after a revoke', async () => {
    const bridge = port()
    bridge.openPlanConnect.mockRejectedValueOnce(new Error('not ready'))
    const readConnections = vi.fn(async () => ACCOUNT_CONNECTIONS_FIXTURE)
    const setAccountConsent = vi.fn()
    const retry = { ...bridge, readConnections, setAccountConsent }
    $work.set({ view: 'ready', protons: 'ok' })
    show(<><AccountConnectProgress /><AccountConnectSheet bridge={retry} /></>)
    const origin = { workBefore: false, returnTo: { pane: null } }
    await act(async () => completeAccountSignInOnly('codex', retry, origin))
    const first = $workSettingsTrip.get()?.serial
    act(() => syncWorkAccountConsentRecord({ state: 'off', alsoWhenScheduled: false, revision: 2, pausedPlans: [] }))

    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Try again' })))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect($workSettingsTrip.get()).toMatchObject(origin)
    expect($workSettingsTrip.get()?.serial).not.toBe(first)
    expect(bridge.openPlanConnect).toHaveBeenCalledTimes(2)
    expect($accountConnectProgress.get()?.phase).toBe('done')
    expect(setAccountConsent).not.toHaveBeenCalled()
    expect(bridge.setPlanConsent).not.toHaveBeenCalled()
  })

  it('reads the phase in one line; a failed sign-in offers Try again, which reopens the sheet', () => {
    show(<><AccountConnectProgress /><AccountConnectSheet bridge={port()} /></>)

    act(() => $accountConnectProgress.set({ plan: 'claude', phase: 'signing_in' }))
    expect(screen.getByRole('status').textContent).toBe('Finish signing in to Claude in your browser…')

    act(() => $accountConnectProgress.set({ plan: 'claude', phase: 'done' }))
    expect(screen.getByRole('status').textContent).toBe('Claude is connected')

    act(() => $accountConnectProgress.set({ plan: 'claude', phase: 'failed' }))
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect($accountConnectProgress.get()).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Connect Claude' })).toBeTruthy()
  })
})

describe('AccountConnectSheet: once and done (REQ-WORK-CONSENT-UX-01)', () => {
  const allowed = { state: 'on' as const, alsoWhenScheduled: true, revision: 3, grantedAt: 10, pausedPlans: [] }

  it('skips the sheet for a 2nd plan once the account’s AI plans are allowed: straight to the plan’s sign-in', async () => {
    $work.set({ view: 'ready', protons: 'ok' })
    syncWorkAccountConsentRecord(allowed)
    const bridge = port()
    const leave = vi.fn()
    show(<AccountConnectSheet bridge={bridge} onLeave={leave} />)

    await act(async () => openAccountConnect('claude'))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(leave).toHaveBeenCalledOnce()
    expect(bridge.openPlanConnect).toHaveBeenCalledWith('claude')
    expect($accountConnectProgress.get()).toEqual({ plan: 'claude', phase: 'signing_in' })
  })

  it('keeps reconnect on a skipped sheet and through a retry, ignoring the existing login', async () => {
    $work.set({ view: 'ready', protons: 'ok' })
    syncWorkAccountConsentRecord(allowed)
    const bridge = { ...port(), readConnections: vi.fn(async () => ACCOUNT_CONNECTIONS_FIXTURE) }
    bridge.openPlanConnect.mockRejectedValueOnce(new Error('unavailable'))
    show(<><AccountConnectSheet bridge={bridge} /><AccountConnectProgress /></>)
    await act(async () => openAccountConnect('codex', 'connect', { reconnect: true }))
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Try again' })))
    expect(bridge.openPlanConnect).toHaveBeenCalledTimes(2)
    expect(bridge.readConnections).toHaveBeenCalled()
    expect(screen.getByRole('status').textContent).toBe('Finish signing in to ChatGPT in your browser…')
    expect(bridge.setPlanConsent).not.toHaveBeenCalled()
  })

  it.each([
    ['on everywhere', allowed],
    ['on for chats only', { ...allowed, alsoWhenScheduled: false }]
  ])('a skipped sheet signs in only (%s): it never writes consent, even if a revoke lands mid-sign-in', async (_name, record) => {
    $work.set({ view: 'ready', protons: 'ok' })
    syncWorkAccountConsentRecord(record)
    const revoked = { state: 'off' as const, alsoWhenScheduled: false, revision: 7, grantedAt: 10, revokedAt: 20, pausedPlans: [] }
    const bridge = {
      ...port(),
      // ChatGPT reports connected on this Mac as soon as the sign-in returns.
      readConnections: vi.fn(async () => ACCOUNT_CONNECTIONS_FIXTURE),
      // The sheet's own read sees the allowed account; any later read sees the revoke.
      readAccountConsent: vi.fn().mockResolvedValueOnce(record).mockResolvedValue(revoked),
      setAccountConsent: vi.fn(async () => allowed)
    }
    show(<AccountConnectSheet bridge={bridge} />)
    await act(async () => {})

    await act(async () => openAccountConnect('codex'))
    await vi.waitFor(() => expect($accountConnectProgress.get()).toEqual({ plan: 'codex', phase: 'done' }))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(bridge.openPlanConnect).toHaveBeenCalledWith('codex')
    expect(bridge.setAccountConsent).not.toHaveBeenCalled()
    expect(bridge.setPlanConsent).not.toHaveBeenCalled()
  })

  it('an already-connected plan with nothing to allow just closes (allow mode)', async () => {
    $work.set({ view: 'ready', protons: 'ok' })
    syncWorkAccountConsentRecord(allowed)
    const bridge = { ...port(), setAccountConsent: vi.fn(async () => allowed) }
    show(<AccountConnectSheet bridge={bridge} />)

    await act(async () => openAccountConnect('codex', 'allow'))

    expect(screen.queryByRole('dialog')).toBeNull()
    expect(bridge.openPlanConnect).not.toHaveBeenCalled()
    expect(bridge.setAccountConsent).not.toHaveBeenCalled()
  })

  it('Continue on a shown sheet carries the revision the owner saw: a revoke during sign-in is never undone', async () => {
    $work.set({ view: 'ready', protons: 'ok' })
    const seen = { state: 'off' as const, alsoWhenScheduled: false, revision: 0, pausedPlans: [] }
    const revoked = { state: 'off' as const, alsoWhenScheduled: false, revision: 2, grantedAt: 10, revokedAt: 20, pausedPlans: [] }
    syncWorkAccountConsentRecord(seen, { isWrite: false })
    const bridge = {
      ...port(),
      readConnections: vi.fn(async () => ACCOUNT_CONNECTIONS_FIXTURE),
      readAccountConsent: vi.fn(async () => seen),
      setAccountConsent: vi.fn(async () => allowed)
    }
    show(<AccountConnectSheet bridge={bridge} />)
    await act(async () => openAccountConnect('codex'))

    // The owner revokes on another device while signing in.
    bridge.readAccountConsent.mockResolvedValue(revoked as never)
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Continue' })))
    await vi.waitFor(() => expect($accountConnectProgress.get()?.phase).toBe('done'))

    expect(bridge.setAccountConsent).not.toHaveBeenCalled()
  })

  it('still asks for a plan the owner paused on its own (Continue turns it back on)', () => {
    $work.set({ view: 'ready', protons: 'ok' })
    syncWorkAccountConsentRecord({ ...allowed, pausedPlans: ['claude'] })
    const bridge = port()
    show(<AccountConnectSheet bridge={bridge} />)
    act(() => openAccountConnect('claude'))

    expect(screen.getByRole('dialog', { name: 'Connect Claude' })).toBeTruthy()
    expect(bridge.openPlanConnect).not.toHaveBeenCalled()
  })

  it('asks as before while the consent is unread or its read failed: never guesses “allowed”', async () => {
    $work.set({ view: 'ready', protons: 'ok' })
    const bridge = { ...port(), readAccountConsent: vi.fn(async () => Promise.reject(new Error('offline'))) }
    show(<AccountConnectSheet bridge={bridge} />)
    await act(async () => openAccountConnect('antigravity'))

    expect(bridge.readAccountConsent).toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'Connect Antigravity' })).toBeTruthy()
    expect(bridge.openPlanConnect).not.toHaveBeenCalled()
  })

  it('on a device without Work still says where to connect, even when allowed', () => {
    $work.set(null)
    syncWorkAccountConsentRecord(allowed)
    show(<AccountConnectSheet bridge={port()} />)
    act(() => openAccountConnect('codex'))

    expect(screen.getByRole('dialog', { name: 'Connect ChatGPT' }).textContent).toContain('Open Atum on your Mac to connect.')
  })
})
