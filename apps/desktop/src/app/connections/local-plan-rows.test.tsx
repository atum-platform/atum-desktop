import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { $work, resetWorkStoreForTests } from '@/app/work/store'
import { I18nProvider, type Locale } from '@/i18n'
import { settingsIndexCopy } from '@/matrix/settings-index-copy'
import { $workSettingsTrip } from '@/matrix/settings-requests'

import type { MatrixWorkBridge, MatrixWorkProjection } from '../../../shared/matrix-work'
import { WORK_LOCAL_PLANS, type WorkLocalPlan, type WorkLocalPlanStates } from '../../../shared/work-local-plans'

import { AccountSubscriptionsSection } from './connections-section'
import { connectionsCopy } from './copy'
import { LocalPlanRows } from './local-plan-rows'

afterEach(() => {
  cleanup()
  resetWorkStoreForTests()
})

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
    const localPlanAction = vi.fn().mockResolvedValue('out_of_space')
    const readLocalPlans = vi.fn().mockResolvedValue({ kiro: { state: 'not_installed' } })
    const ui = render(<LocalPlanRows bridge={{ localPlanAction, readLocalPlans }} manageLabel="Manage" />)

    fireEvent.click(ui.getByRole('button', { name: 'Sign in with GitHub' }))

    expect(localPlanAction).toHaveBeenCalledWith('kiro', 'setup-github')
    expect(await ui.findByText(connectionsCopy('en').localPlans.outOfSpace)).toBeTruthy()
    expect(ui.container.textContent).not.toContain('out_of_space')
  })

  it('says a plain failure in the person’s language, and when only the sign-in is left', async () => {
    const localPlanAction = vi.fn().mockResolvedValue('failed')
    const readLocalPlans = vi.fn()
      .mockResolvedValueOnce({ kiro: { state: 'not_installed' }, copilot: { state: 'not_installed' } })
      .mockResolvedValueOnce({ kiro: { state: 'not_installed' }, copilot: { state: 'not_installed' } })
      .mockResolvedValue({ kiro: { state: 'not_installed' }, copilot: { state: 'signed_out' } })
    const words = connectionsCopy('vi').localPlans
    const { container } = render(
      <I18nProvider configClient={null} initialLocale="vi">
        <LocalPlanRows bridge={{ localPlanAction, readLocalPlans }} manageLabel="Quản lý" />
      </I18nProvider>
    )
    const row = (plan: string) => within(container.querySelector<HTMLElement>(`[data-atum-connection="${plan}"]`)!)

    await act(async () => {})
    fireEvent.click(row('kiro').getByRole('button', { name: words.signInWithGitHub }))
    expect(await row('kiro').findByText(words.setupFailed)).toBeTruthy()

    fireEvent.click(row('copilot').getByRole('button', { name: words.installAndSignIn }))
    expect(await row('copilot').findByText('Đã cài xong nhưng chưa đăng nhập. Hãy đăng nhập để tiếp tục.')).toBeTruthy()
    expect(row('copilot').getByRole('button', { name: words.signIn })).toBeTruthy()
    expect(container.textContent).not.toContain('failed')
  })

  it.each(['en', 'vi', 'ja', 'zh', 'zh-hant'] as const)('says how a sign-in ended, never the raw code, in %s', async locale => {
    const words = connectionsCopy(locale).localPlans
    const lines = {
      cancelled: words.cancelled,
      user_action_required: words.userActionRequired,
      out_of_space: words.outOfSpace,
      unavailable: words.unavailable,
      failed: words.setupFailed
    } as const
    const localPlanAction = vi.fn()
    const { container } = render(
      <I18nProvider configClient={null} initialLocale={locale}>
        <LocalPlanRows bridge={{ localPlanAction, readLocalPlans: vi.fn(async () => ({ copilot: { state: 'signed_out' as const } })) }} manageLabel="Manage" />
      </I18nProvider>
    )
    const row = container.querySelector<HTMLElement>('[data-atum-connection="copilot"]')!
    await act(async () => {})

    for (const code of ['cancelled', 'out_of_space', 'unavailable', 'failed', 'user_action_required'] as const) {
      localPlanAction.mockResolvedValueOnce(code)
      await act(async () => { fireEvent.click(within(row).getByRole('button', { name: words.signIn })) })
      expect(within(row).getByText(lines[code])).toBeTruthy()
      expect(row.textContent).not.toMatch(/_/u)
    }

    // One more step in Work: the row's button goes there instead of starting the same sign-in again.
    expect(within(row).queryByRole('button', { name: words.signIn })).toBeNull()
    fireEvent.click(within(row).getByRole('button', { name: 'Manage' }))
    expect(localPlanAction).toHaveBeenLastCalledWith('copilot', 'manage', expect.any(Number))
  })

  it('drops an old failure once the plan reads differently', async () => {
    const words = connectionsCopy('en').localPlans
    const readLocalPlans = vi.fn(async (): Promise<WorkLocalPlanStates> => ({ copilot: { state: 'signed_out' } }))
    const { container } = render(<LocalPlanRows bridge={{ localPlanAction: vi.fn(async () => 'cancelled' as const), readLocalPlans }} manageLabel="Manage" />)
    const row = within(container.querySelector<HTMLElement>('[data-atum-connection="copilot"]')!)

    fireEvent.click(await row.findByRole('button', { name: words.signIn }))
    expect(await row.findByText(words.cancelled)).toBeTruthy()

    readLocalPlans.mockResolvedValue({ copilot: { state: 'ready' } })
    await act(async () => { fireEvent.focus(window) })
    expect(row.queryByText(words.cancelled)).toBeNull()
    expect(row.getByText(words.connectedOnThisMac)).toBeTruthy()
  })

  it.each([
    ['read_failed', 'readFailed'],
    ['unavailable', 'unavailable']
  ] as const)('a read that ends %s says so and offers Try again, keeping what is known', async (readError, key) => {
    const copy = connectionsCopy('vi')
    const readLocalPlans = vi.fn(async (): Promise<WorkLocalPlanStates> => ({ copilot: { state: 'ready' }, readError }))
    const { container } = render(
      <I18nProvider configClient={null} initialLocale="vi">
        <LocalPlanRows bridge={{ localPlanAction: vi.fn(), readLocalPlans }} manageLabel={copy.manage} />
      </I18nProvider>
    )
    const row = (plan: string) => within(container.querySelector<HTMLElement>(`[data-atum-connection="${plan}"]`)!)

    expect(await row('kiro').findByText(copy.localPlans[key])).toBeTruthy()
    expect(row('kiro').queryByRole('button', { name: copy.localPlans.signInWithGoogle })).toBeNull()
    expect(row('copilot').getByText(copy.localPlans.connectedOnThisMac)).toBeTruthy()

    readLocalPlans.mockResolvedValue({ kiro: { state: 'signed_out' }, copilot: { state: 'ready' } })
    await act(async () => { fireEvent.click(row('kiro').getByRole('button', { name: copy.progress.tryAgain })) })
    expect(row('kiro').getByText(copy.localPlans.signInToUseInWork)).toBeTruthy()
    expect(container.textContent).not.toContain(copy.localPlans[key])
  })

  it('an unread plan loses its old sign-out action while confirmed neighbors remain manageable', async () => {
    const readLocalPlans = vi.fn()
      .mockResolvedValueOnce({ copilot: { state: 'ready' } })
      .mockResolvedValue({ readError: 'read_failed', kiro: { state: 'ready' } })
    const { container } = render(<LocalPlanRows bridge={{ localPlanAction: vi.fn(), readLocalPlans }} manageLabel="Manage" />)
    const row = (plan: string) => within(container.querySelector<HTMLElement>(`[data-atum-connection="${plan}"]`)!)
    await row('copilot').findByRole('button', { name: 'Sign out' })
    await act(async () => { fireEvent.focus(window) })
    expect(row('copilot').queryByRole('button', { name: 'Sign out' })).toBeNull()
    expect(row('copilot').getByRole('button', { name: 'Try again' })).toBeTruthy()
    expect(row('kiro').getByRole('button', { name: 'Manage' })).toBeTruthy()
  })

  it('a rejected read never stays on “checking”, and an older read never replaces a newer one', async () => {
    const words = connectionsCopy('en').localPlans
    let late!: (states: WorkLocalPlanStates) => void
    const readLocalPlans = vi.fn()
      .mockRejectedValueOnce(new Error('ipc'))
      .mockReturnValueOnce(new Promise<WorkLocalPlanStates>(resolve => { late = resolve }))
      .mockResolvedValue({ copilot: { state: 'ready' } })
    const { container } = render(<LocalPlanRows bridge={{ localPlanAction: vi.fn(), readLocalPlans }} manageLabel="Manage" />)
    const row = within(container.querySelector<HTMLElement>('[data-atum-connection="copilot"]')!)

    expect(await row.findByText(words.readFailed)).toBeTruthy()
    await act(async () => { fireEvent.focus(window) })
    await act(async () => { fireEvent.focus(window) })
    expect(row.getByText(words.connectedOnThisMac)).toBeTruthy()
    await act(async () => { late({ copilot: { state: 'not_installed' } }) })
    expect(row.getByText(words.connectedOnThisMac)).toBeTruthy()
  })

  it('a sign-in still running for the previous account says nothing on the next one', async () => {
    const words = connectionsCopy('en').localPlans
    let finish!: (code: 'cancelled') => void
    const localPlanAction = vi.fn(() => new Promise<'cancelled'>(resolve => { finish = resolve }))
    const readLocalPlans = vi.fn(async (): Promise<WorkLocalPlanStates> => ({ copilot: { state: 'signed_out' } }))
    const bridge = {
      localPlanAction, readLocalPlans, openPlanConnect: vi.fn(), readConnections: vi.fn(async () => null),
      readPlanConsent: vi.fn(), revokePlanConsent: vi.fn(), readPlanLabels: vi.fn(async () => ({}))
    } as unknown as MatrixWorkBridge
    const settings = (account: string) => (
      <I18nProvider configClient={null} initialLocale="en"><AccountSubscriptionsSection bridge={bridge} scopeKey={account} /></I18nProvider>
    )
    const { container, rerender } = render(settings('@first:test'))
    const row = () => within(container.querySelector<HTMLElement>('[data-atum-connection="copilot"]')!)

    fireEvent.click(await row().findByRole('button', { name: words.signIn }))
    readLocalPlans.mockResolvedValue({ copilot: { state: 'not_installed' } })
    rerender(settings('@second:test'))
    expect(await row().findByRole('button', { name: words.installAndSignIn })).toHaveProperty('disabled', false)

    await act(async () => { finish('cancelled') })
    expect(row().queryByText(words.cancelled)).toBeNull()
    expect(row().getByText(words.installToUseInWork)).toBeTruthy()
  })

  it.each(['off', 'unavailable'] as const)('offers nothing that would fail while Work is %s', async view => {
    $work.set({ view, protons: 'ok' })
    const { container } = render(<LocalPlanRows bridge={{ localPlanAction: vi.fn(), readLocalPlans: vi.fn(async () => ({})) }} manageLabel="Manage" />)

    await act(async () => {})
    expect([...container.querySelectorAll('button')].every(button => button.disabled)).toBe(true)
    expect(container.textContent).toContain(settingsIndexCopy('en').connectionsProvidersHelp[view])
    expect(container.textContent).not.toContain(connectionsCopy('en').localPlans.checkingAvailability)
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
      .mockResolvedValueOnce({ copilot: { state: 'not_installed' } })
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
