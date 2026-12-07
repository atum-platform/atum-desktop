import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider, type Locale } from '@/i18n'
import { $workSettingsTrip } from '@/matrix/settings-requests'

import type { MatrixWorkProjection } from '../../../shared/matrix-work'
import { WORK_LOCAL_PLANS, type WorkLocalPlan } from '../../../shared/work-local-plans'

import { connectionsCopy } from './copy'
import { LocalPlanRows } from './local-plan-rows'

afterEach(cleanup)

describe('local Work plans', () => {
  it('reads local providers after the first Work startup', async () => {
    let onWorkChange: ((projection: MatrixWorkProjection | null) => void) | undefined
    const readLocalPlans = vi.fn().mockResolvedValueOnce({}).mockResolvedValueOnce({
      'openrouter-free': { state: 'signed_out' }
    })
    const bridge = {
      readLocalPlans,
      localPlanAction: vi.fn(),
      subscribe: (listener: typeof onWorkChange) => {
        onWorkChange = listener

        return () => { onWorkChange = undefined }
      }
    }
    const { container } = render(<LocalPlanRows bridge={bridge} manageLabel="Manage" />)
    const row = container.querySelector<HTMLElement>('[data-atum-connection="openrouter-free"]')!
    expect(within(row).getByRole('button', { name: 'Connect' })).toHaveProperty('disabled', true)

    await act(async () => { onWorkChange?.({ view: 'ready', protons: 'unknown' }) })
    expect(within(row).getByRole('button', { name: 'Connect' })).toHaveProperty('disabled', false)
  })

  it.each(Object.keys(WORK_LOCAL_PLANS) as WorkLocalPlan[])('%s shows native readiness and progress', async plan => {
    let release!: () => void
    const setup = new Promise<void>(resolve => { release = resolve })
    const readLocalPlans = vi.fn()
      .mockResolvedValueOnce({ [plan]: { state: 'not_installed' } })
    readLocalPlans.mockResolvedValueOnce({ [plan]: { state: 'ready' } })
      .mockResolvedValueOnce({ [plan]: { state: 'signed_out' } })
    const localPlanAction = vi.fn().mockReturnValue(setup)
    const { container } = render(<LocalPlanRows bridge={{ readLocalPlans, localPlanAction }} manageLabel="Manage" />)
    const row = container.querySelector<HTMLElement>(`[data-atum-connection="${plan}"]`)!
    const ui = within(row)

    await act(async () => {})
    fireEvent.click(await ui.findByRole('button', { name: plan === 'kiro' ? 'Sign in with Google' : 'Install & sign in' }))
    expect(localPlanAction).toHaveBeenCalledWith(plan, plan === 'kiro' ? 'setup-google' : 'setup')
    expect(row.dataset.atumConnectionState).toBe('installing')
    expect((ui.getByRole('button', { name: 'Setting up…' }) as HTMLButtonElement).disabled).toBe(true)

    await act(async () => { release() })
    expect(row.dataset.atumConnectionState).toBe('ready')
    fireEvent.click(ui.getByRole('button', { name: 'Manage' }))
    // S3: Manage opens T3's provider page with a trip back to Connections › AI plans.
    expect(localPlanAction).toHaveBeenCalledWith(plan, 'manage', expect.any(Number))
    expect($workSettingsTrip.get()?.returnTo).toEqual({ pane: 'aiPlans' })

    await act(async () => { fireEvent.focus(window) })
    expect(row.dataset.atumConnectionState).toBe('signed_out')
    expect(ui.getByRole('button', { name: plan === 'kiro' ? 'Sign in with GitHub' : plan === 'openrouter-free' ? 'Connect' : 'Sign in' })).toBeTruthy()
  })

  it('shows the specific setup failure beside the Kiro sign-in actions', async () => {
    const localPlanAction = vi.fn().mockResolvedValue('Free up 1.5 GB of disk space to install Kiro.')
    const readLocalPlans = vi.fn().mockResolvedValue({ kiro: { state: 'not_installed' } })
    const ui = render(<LocalPlanRows bridge={{ localPlanAction, readLocalPlans }} manageLabel="Manage" />)

    fireEvent.click(ui.getByRole('button', { name: 'Sign in with GitHub' }))

    expect(localPlanAction).toHaveBeenCalledWith('kiro', 'setup-github')
    expect(await ui.findByText('Free up 1.5 GB of disk space to install Kiro.')).toBeTruthy()
  })

  it('signs out of Copilot and refreshes its local readiness', async () => {
    const localPlanAction = vi.fn().mockResolvedValue(undefined)
    const readLocalPlans = vi.fn()
      .mockResolvedValueOnce({ copilot: { state: 'ready' } })
      .mockResolvedValueOnce({ copilot: { state: 'signed_out' } })
    const { container } = render(<LocalPlanRows bridge={{ localPlanAction, readLocalPlans }} manageLabel="Manage" />)
    const ui = within(container.querySelector<HTMLElement>('[data-atum-connection="copilot"]')!)

    fireEvent.click(await ui.findByRole('button', { name: 'Sign out' }))

    expect(localPlanAction).toHaveBeenCalledWith('copilot', 'logout')
    expect(await ui.findByRole('button', { name: 'Sign in' })).toBeTruthy()
  })

  it.each(['en', 'vi', 'ja', 'zh', 'zh-hant'] as const)('localizes all LocalPlanRows copy in %s', async (locale: Locale) => {
    const copy = connectionsCopy(locale)
    const words = copy.localPlans
    let resolveRead!: (value: Partial<Record<WorkLocalPlan, { state: 'ready' | 'not_installed' | 'signed_out' }>>) => void

    const pendingRead = new Promise<Partial<Record<WorkLocalPlan, { state: 'ready' | 'not_installed' | 'signed_out' }>>>(resolve => {
      resolveRead = resolve
    })

    const readLocalPlans = vi.fn()
      .mockReturnValueOnce(pendingRead)
      .mockResolvedValue({
        kiro: { state: 'not_installed' },
        copilot: { state: 'ready' },
        'openrouter-free': { state: 'signed_out' }
      })

    const localPlanAction = vi.fn()
      .mockRejectedValueOnce(new Error('setup_boom'))
      .mockRejectedValueOnce(new Error('logout_boom'))

    const { container } = render(
      <I18nProvider configClient={null} initialLocale={locale}>
        <LocalPlanRows bridge={{ localPlanAction, readLocalPlans }} manageLabel={copy.manage} />
      </I18nProvider>
    )

    const kiro = within(container.querySelector<HTMLElement>('[data-atum-connection="kiro"]')!)
    const copilot = within(container.querySelector<HTMLElement>('[data-atum-connection="copilot"]')!)
    const openrouter = within(container.querySelector<HTMLElement>('[data-atum-connection="openrouter-free"]')!)

    // Initial checking state
    expect(copilot.getByText(words.checkingAvailability)).toBeTruthy()
    expect(kiro.getByRole('button', { name: words.signInWithGoogle })).toBeTruthy()
    expect(kiro.getByRole('button', { name: words.signInWithGitHub })).toBeTruthy()
    expect(openrouter.getByRole('button', { name: copy.connect })).toBeTruthy()

    await act(async () => {
      resolveRead({
        kiro: { state: 'not_installed' },
        copilot: { state: 'not_installed' },
        'openrouter-free': { state: 'signed_out' }
      })
      await pendingRead
    })

    expect(openrouter.getByText(words.openRouterFreeHelp)).toBeTruthy()
    expect(copilot.getByText(words.installToUseInWork)).toBeTruthy()
    expect(copilot.getByRole('button', { name: words.installAndSignIn })).toBeTruthy()

    // Rejected setup shows localized setupFailed copy
    await act(async () => {
      fireEvent.click(copilot.getByRole('button', { name: words.installAndSignIn }))
    })
    expect(copilot.getByText(words.setupFailed)).toBeTruthy()

    // Focus refresh transitions copilot to ready; rejected logout shows localized signOutFailed copy
    await act(async () => {
      fireEvent.focus(window)
    })
    expect(copilot.getByRole('button', { name: words.signOut })).toBeTruthy()
    await act(async () => {
      fireEvent.click(copilot.getByRole('button', { name: words.signOut }))
    })
    expect(copilot.getByText(words.signOutFailed)).toBeTruthy()

    // Non-English locales must not fall back to English strings
    if (locale !== 'en') {
      expect(words.checkingAvailability).not.toBe(connectionsCopy('en').localPlans.checkingAvailability)
      expect(words.installAndSignIn).not.toBe(connectionsCopy('en').localPlans.installAndSignIn)
      expect(words.signInWithGoogle).not.toBe(connectionsCopy('en').localPlans.signInWithGoogle)
      expect(words.signInWithGitHub).not.toBe(connectionsCopy('en').localPlans.signInWithGitHub)
      expect(words.setupFailed).not.toBe(connectionsCopy('en').localPlans.setupFailed)
    }
  })

  it.each(['en', 'vi', 'ja', 'zh', 'zh-hant'] as const)(
    'localizes OpenRouter Free daily request allowance in %s',
    async (locale: Locale) => {
      const copy = connectionsCopy(locale)

      const readLocalPlans = vi.fn().mockResolvedValue({
        'openrouter-free': { state: 'ready', allowance: '8 free requests left today' }
      })

      const { container } = render(
        <I18nProvider configClient={null} initialLocale={locale}>
          <LocalPlanRows bridge={{ localPlanAction: vi.fn(), readLocalPlans }} manageLabel={copy.manage} />
        </I18nProvider>
      )

      const openrouter = within(container.querySelector<HTMLElement>('[data-atum-connection="openrouter-free"]')!)

      expect(await openrouter.findByText(copy.localPlans.freeRequestsLeftToday(8))).toBeTruthy()

      if (locale !== 'en') {
        expect(copy.localPlans.freeRequestsLeftToday(8)).not.toBe('8 free requests left today')
      }
    }
  )
})
