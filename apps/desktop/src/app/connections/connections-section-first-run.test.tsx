import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $work, resetWorkStoreForTests } from '@/app/work/store'
import { I18nProvider, type Locale } from '@/i18n'
import { SubscriptionConnectDialog } from '@/matrix/subscriptions'

import { ACCOUNT_CONNECTIONS_FIXTURE } from '../../../shared/account-connections'
import type { MatrixWorkPlanConsent } from '../../../shared/matrix-work'

import { AccountSubscriptionsSection } from './connections-section'
import { connectionsCopy } from './copy'
import { $firstRunAutoEnabled, $firstRunRepick, bindFirstRunAccount, resetFirstRunForTests } from './first-run-store'
import { $accountConnect, $accountConnections, resetAccountConnections } from './store'

afterEach(() => {
  cleanup()
  resetWorkStoreForTests()
  Reflect.deleteProperty(window, 'atumMatrix')
})

const on: MatrixWorkPlanConsent = { state: 'on', agents: [], eligible: [], macs: [], alsoWhenScheduled: true, grantedAt: 1 }
const off: MatrixWorkPlanConsent = { ...on, state: 'off' }

beforeEach(() => {
  resetFirstRunForTests()
  resetAccountConnections()
  window.localStorage.clear()
  bindFirstRunAccount('@an:atum.chat')
})

describe('Settings › Connections, first run', () => {
  it('names the plan in use, Stop using revokes it and re-picks; the switch is the lasting off', async () => {
    // ChatGPT is connected on this Mac in the fixture.
    $accountConnections.set(ACCOUNT_CONNECTIONS_FIXTURE)

    const bridge = {
      openPlanConnect: vi.fn(async () => {}),
      readConnections: vi.fn(async () => ACCOUNT_CONNECTIONS_FIXTURE),
      readPlanConsent: vi.fn(async (plan?: string) => (plan === 'codex' ? on : off)),
      revokePlanConsent: vi.fn(async () => off),
      readPlanLabels: vi.fn(async () => ({ codex: { state: 'ready' as const, label: 'ChatGPT Plus' } }))
    }

    render(
      <I18nProvider configClient={null} initialLocale="en">
        <AccountSubscriptionsSection bridge={bridge} />
      </I18nProvider>
    )

    await waitFor(() => expect(screen.getByText('ChatGPT Plus · your assistants use it')).toBeTruthy())

    const before = $firstRunRepick.get()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Stop using' }))
    })
    expect(bridge.revokePlanConsent).toHaveBeenCalledWith('codex')
    await waitFor(() => expect($firstRunRepick.get()).toBeGreaterThan(before))

    const toggle = screen.getByRole('switch', { name: 'Pick the best plan automatically' })
    expect(screen.getByText('For all your assistants, chats and schedules')).toBeTruthy()
    fireEvent.click(toggle)
    expect($firstRunAutoEnabled.get()).toBe(false)
  })

  it('a failed read says so once and claims no plan is missing; Try again reads the plans again', async () => {
    $work.set({ view: 'ready', protons: 'ok' })
    const readConnections = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(ACCOUNT_CONNECTIONS_FIXTURE)
    const work = { openPlanConnect: vi.fn(async () => {}), readConnections, readPlanConsent: vi.fn(async () => off), readPlanLabels: vi.fn(async () => ({})) }
    window.atumMatrix = { work } as unknown as typeof window.atumMatrix
    const { container } = render(
      <I18nProvider configClient={null} initialLocale="en"><AccountSubscriptionsSection bridge={work} /></I18nProvider>
    )

    const failed = (await screen.findByText('Couldn’t check your subscription.')).closest<HTMLElement>('[data-atum-connections-unread]')!
    expect(container.querySelector('[data-atum-connection="codex"]')!.textContent).not.toContain('Not connected')
    fireEvent.click(within(failed).getByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Ready on this Mac · no Protons used')).toBeTruthy()
    expect(container.querySelector('[data-atum-connections-unread]')).toBeNull()
  })

  it('an expired plan renews its own sign-in, and a signed-out client says Sign in', async () => {
    $accountConnections.set({
      ...ACCOUNT_CONNECTIONS_FIXTURE,
      connections: ACCOUNT_CONNECTIONS_FIXTURE.connections.map(row => row.id === 'claude' ? { ...row, status: 'needs_attention' as const } : row)
    })
    const bridge = {
      openPlanConnect: vi.fn(async () => {}),
      readPlanConsent: vi.fn(async () => off),
      readPlanLabels: vi.fn(async () => ({ antigravity: { state: 'signed_out' as const } }))
    }
    const { container } = render(
      <I18nProvider configClient={null} initialLocale="en"><AccountSubscriptionsSection bridge={bridge} /></I18nProvider>
    )
    const row = (plan: string) => within(container.querySelector<HTMLElement>(`[data-atum-connection="${plan}"]`)!)

    expect(await row('antigravity').findByText('Installed on this Mac · sign in to connect')).toBeTruthy()
    fireEvent.click(row('antigravity').getByRole('button', { name: 'Sign in' }))
    expect($accountConnect.get()).toMatchObject({ plan: 'antigravity' })
    expect($accountConnect.get()?.reconnect).toBeUndefined()

    fireEvent.click(row('claude').getByRole('button', { name: 'Sign in again' }))
    expect($accountConnect.get()).toMatchObject({ plan: 'claude', reconnect: true })
  })

  it('Atum Free speaks the person’s language, and a failed disconnect stays visible', async () => {
    const status = vi.fn(async () => ({ scope: 'account', providers: [], atumFree: { state: 'connected', keyHash: 'k', models: [] } }))
    window.atumMatrix = {
      subscriptions: { status, disconnectAtumFree: vi.fn(async () => { throw new Error('offline') }) }
    } as unknown as typeof window.atumMatrix
    render(<I18nProvider configClient={null} initialLocale="vi"><AccountSubscriptionsSection /></I18nProvider>)

    expect(await screen.findByText('Dùng tài khoản OpenRouter của bạn (chỉ mô hình miễn phí, Atum không thu phí)')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Quản lý khóa trên OpenRouter' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Ngắt kết nối OpenRouter' }))
    expect(await screen.findByText('Chưa ngắt kết nối OpenRouter được. Hãy thử lại.')).toBeTruthy()
  })

  it('the key dialog says where the key goes and never to paste it into chat', async () => {
    const connectOpenCode = vi.fn(async () => { throw new Error('rejected') })
    render(
      <I18nProvider configClient={null} initialLocale="en">
        <SubscriptionConnectDialog bridge={{ connectOpenCode } as never} onClose={vi.fn()} onConnected={vi.fn()} open provider="opencode-go" />
      </I18nProvider>
    )

    expect(screen.getByRole('dialog', { name: 'OpenCode Go', description: /never paste API keys into chat/u })).toBeTruthy()
    fireEvent.change(screen.getByLabelText('OpenCode Go key'), { target: { value: 'wrong' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Check the key and try again.')
  })

  it.each(['en', 'vi', 'ja', 'zh', 'zh-hant'] as const)(
    'renders localized LocalPlanRows copy inside AccountSubscriptionsSection for %s',
    async (locale: Locale) => {
      const copy = connectionsCopy(locale)
      $accountConnections.set(ACCOUNT_CONNECTIONS_FIXTURE)

      const bridge = {
        openPlanConnect: vi.fn(async () => {}),
        readConnections: vi.fn(async () => ACCOUNT_CONNECTIONS_FIXTURE),
        readPlanConsent: vi.fn(async () => off),
        revokePlanConsent: vi.fn(async () => off),
        readPlanLabels: vi.fn(async () => ({})),
        readLocalPlans: vi.fn(async () => ({
          kiro: { state: 'not_installed' as const },
          copilot: { state: 'signed_out' as const }
        })),
        localPlanAction: vi.fn(async () => undefined)
      }

      const { container } = render(
        <I18nProvider configClient={null} initialLocale={locale}>
          <AccountSubscriptionsSection bridge={bridge} />
        </I18nProvider>
      )

      const kiro = within(container.querySelector<HTMLElement>('[data-atum-connection="kiro"]')!)
      const copilot = within(container.querySelector<HTMLElement>('[data-atum-connection="copilot"]')!)
      await waitFor(() => expect(copilot.getByText(copy.localPlans.signInToUseInWork)).toBeTruthy())
      expect(kiro.getByRole('button', { name: copy.localPlans.signInWithGoogle })).toBeTruthy()
      expect(kiro.getByRole('button', { name: copy.localPlans.signInWithGitHub })).toBeTruthy()
      expect(copilot.getByRole('button', { name: copy.localPlans.signIn })).toBeTruthy()
    }
  )
})
