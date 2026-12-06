import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $work, resetWorkStoreForTests } from '@/app/work/store'
import { I18nProvider } from '@/i18n'

import { AccountConnectProgress, AccountConnectSheet } from './connect-sheet'
import { $accountConnectProgress, openAccountConnect, resetAccountConnections, syncWorkAccountConsentRecord } from './store'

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
    expect(dialog.textContent).toContain('Sign in with Anthropic. Atum never sees your login.')
    expect(dialog.textContent).toContain(
      'Once connected, your assistants can use your AI plans on all your Macs, including scheduled routines.'
    )
    expect(dialog.textContent).not.toMatch(/through this Mac|provider|consent/iu)
    expect(dialog.querySelector('[role="checkbox"], input[type="checkbox"]')).toBeNull()
    expect(dialog.textContent).not.toMatch(/Protons|price|\$/u)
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
  it('reads the phase in one line; a failed sign-in offers Try again, which reopens the sheet', () => {
    show(<><AccountConnectProgress /><AccountConnectSheet bridge={port()} /></>)

    act(() => $accountConnectProgress.set({ plan: 'claude', phase: 'signing_in' }))
    expect(screen.getByRole('status').textContent).toBe('Finish signing in to Claude')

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
