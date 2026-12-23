import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import type { MatrixRoom } from '../../shared/matrix'
import type {
  MatrixCompanyBridge,
  MatrixCompanyChannelDirectory11,
  MatrixCompanyDirectory11,
  MatrixCompanyInvitation11,
  MatrixCompanyRequest,
  MatrixCompanySnapshot11
} from '../../shared/matrix-company'
import type {
  CompanyOnboardingResult,
  CompanyOnboardingStatusView,
  MatrixCompanyOnboardingBridge
} from '../../shared/matrix-company-onboarding'
import {
  MATRIX_COMPANY_PRIVATE_COS_CLASSIFICATION,
  MATRIX_COMPANY_PRIVATE_COS_LOCALE_PROFILE,
  MATRIX_COMPANY_PRIVATE_COS_ROOM_TYPE,
  type MatrixCompanyPrivateCosCapabilityV13,
  type MatrixCompanyPrivateCosView
} from '../../shared/matrix-company-private-cos'

import { MatrixCompanyWorkspace } from './company-workspace'
import { playgroundCompanyDesktopAdapter } from './playground/company-ai-fixtures'
import { companyDirectoryCache } from './team-space/directory-store'
import { clearCompanyPrivateCos } from './team-space/private-cos-store'

afterEach(() => {
  cleanup()
  companyDirectoryCache.delete('account-a')
  companyDirectoryCache.delete('account-b')
  clearCompanyPrivateCos('account-a')
  clearCompanyPrivateCos('account-b')
  Reflect.deleteProperty(window, 'atumMatrix')
})

class TestResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal('ResizeObserver', TestResizeObserver)

const COMPANY_A_ID = '77000000-0000-4000-8000-00000000a004'
const COMPANY_B_ID = '77000000-0000-4000-8000-00000000a005'
const CHANNEL_A_ID = '77000000-0000-4000-8000-00000000a014'
const CHANNEL_B_ID = '77000000-0000-4000-8000-00000000a015'
const DEFAULT_ROOM_A = '!general-a:s4.test'
const DEFAULT_ROOM_B = '!general-b:s4.test'
const COS_ROOM_A = '!owner-cos-a:s4.test'
const AGENT_PRINCIPAL = '77000000-0000-4000-8000-00000000a021'
const EXECUTOR_ID = '77000000-0000-4000-8000-00000000a022'
const MEMBER_PRINCIPAL = '77000000-0000-4000-8000-00000000a023'
const INCARNATION = '77000000-0000-4000-8000-00000000a024'
const SELF_USER = '@owner:s4.test'
const IDENTITY = { userId: SELF_USER, deviceId: 'S4DEVICE' }
const AGENT_USER = '@cos_acme:s4.test'
const SELF_REF = 'RiUVmyo5zEPwmNwDTzUkOZ9pssoNpuFAbofjwAsJyS8'
const INVITE_ID = '77000000-0000-4000-8000-00000000a031'

const companyA = { id: COMPANY_A_ID, displayName: 'Acme Labs', role: 'admin' as const, authorityGeneration: 1 }
const companyB = { id: COMPANY_B_ID, displayName: 'Beta Corp', role: 'admin' as const, authorityGeneration: 1 }
const selfMember = {
  memberRef: SELF_REF,
  role: 'admin' as const,
  state: 'active' as const,
  self: true,
  handle: 'minh',
  displayName: 'Minh'
}

const noPending = () => Promise.resolve({ ok: true as const, request: null })

const directory11 = (
  companies: MatrixCompanyDirectory11['companies'] = [],
  invitations: MatrixCompanyInvitation11[] = []
): MatrixCompanyDirectory11 => ({ schemaVersion: 2, companies, invitations, canCreate: true })

const snapshot11 = (
  company = companyA,
  defaultChannelId: string | null = company.id === COMPANY_A_ID ? CHANNEL_A_ID : CHANNEL_B_ID,
  extra?: Record<string, unknown>
): MatrixCompanySnapshot11 => ({
  schemaVersion: 2,
  company,
  members: [selfMember],
  projects: [],
  defaultChannelId,
  ...extra
})

const channels11 = (companyId = COMPANY_A_ID): MatrixCompanyChannelDirectory11 => ({
  schemaVersion: 2,
  channels: [
    {
      schemaVersion: 2,
      channel: {
        id: companyId === COMPANY_A_ID ? CHANNEL_A_ID : CHANNEL_B_ID,
        companyId,
        displayName: 'general',
        visibility: 'company',
        state: 'active',
        projectId: null,
        authorityGeneration: 1,
        channelGeneration: 1,
        systemKey: 'default'
      },
      memberCount: 1,
      room: { state: 'ready', roomId: companyId === COMPANY_A_ID ? DEFAULT_ROOM_A : DEFAULT_ROOM_B }
    }
  ]
})

const pcosPair = {
  companyPrincipal: COMPANY_A_ID,
  memberPrincipal: MEMBER_PRINCIPAL,
  membershipIncarnation: INCARNATION
}

const pcosCapability: MatrixCompanyPrivateCosCapabilityV13 = {
  schemaVersion: 4,
  profile: MATRIX_COMPANY_PRIVATE_COS_LOCALE_PROFILE,
  capability: 'company.private-cos',
  supportedProfiles: [
    'atum.company-private-cos/1',
    'atum.company-private-cos/1.1',
    'atum.company-private-cos/1.2',
    'atum.company-private-cos/1.3'
  ],
  wire: { header: 'Atum-Company-Wire', value: '1.3' },
  displayName: 'Chief of Staff',
  teamDmPosition: 2,
  lazyCreation: true,
  fundingKind: 'company_wallet',
  separatePrice: false,
  purgeAfterDays: 30,
  userExport: false,
  roomType: MATRIX_COMPANY_PRIVATE_COS_ROOM_TYPE,
  roomName: 'Chief of Staff',
  roomEncrypted: false,
  greetingVersion: 2,
  ensureLocale: true
}

const pcosReadyView = (roomId = COS_ROOM_A): MatrixCompanyPrivateCosView => ({
  schemaVersion: 1,
  state: 'ready',
  pair: pcosPair,
  greetingState: 'published',
  binding: {
    scope: { pair: pcosPair, authorityEpoch: 1, contextEpoch: 1, homeGeneration: 1 },
    agentPrincipal: AGENT_PRINCIPAL,
    agentUserId: AGENT_USER,
    executorId: EXECUTOR_ID,
    homeId: '77000000-0000-4000-8000-00000000a025',
    roomId,
    storeGeneration: 1,
    profileDigest: 'b'.repeat(64)
  }
})

function verifiedCosRoom(overrides: Partial<MatrixRoom> = {}): MatrixRoom {
  return {
    id: COS_ROOM_A,
    name: 'Evelyn',
    kind: 'direct',
    membership: 'join',
    unreadCount: 0,
    highlightCount: 0,
    lastActiveAt: 1000,
    roomType: MATRIX_COMPANY_PRIVATE_COS_ROOM_TYPE,
    roomVersion: '11',
    encrypted: false,
    joinRule: 'invite',
    historyVisibility: 'joined',
    companyPrivateCos: {
      classification: MATRIX_COMPANY_PRIVATE_COS_CLASSIFICATION,
      companyId: COMPANY_A_ID,
      membershipIncarnation: INCARNATION,
      executorId: EXECUTOR_ID
    },
    companyPrivateCosClaim: true,
    participants: [
      { userId: SELF_USER, displayName: 'Minh', membership: 'join' },
      { userId: AGENT_USER, displayName: 'Evelyn', membership: 'join' }
    ],
    powerLevels: {
      users: { '@manager:s4.test': 100, [SELF_USER]: 0, [AGENT_USER]: 0 },
      users_default: 0,
      events_default: 0,
      state_default: 100,
      invite: 100,
      kick: 100,
      ban: 100,
      redact: 100,
      events: {
        'm.room.join_rules': 100,
        'm.room.power_levels': 100,
        'm.room.history_visibility': 100,
        'm.room.encryption': 100,
        'm.room.guest_access': 100,
        'm.room.name': 100,
        'm.room.avatar': 100,
        'm.room.topic': 100,
        'io.atum.company_private_cos': 100,
        'm.room.server_acl': 100,
        'm.room.tombstone': 100
      }
    },
    ...overrides
  } as MatrixRoom
}

function onboardingView(overrides: Partial<CompanyOnboardingStatusView> = {}): CompanyOnboardingStatusView {
  return {
    schemaVersion: 1,
    companyId: COMPANY_A_ID,
    eligible: true,
    held: false,
    isOwner: true,
    convergenceState: 'preparing',
    intentState: 'pending',
    adoptionState: 'unplanned',
    dmState: 'uncreated',
    roomId: null,
    agentUserId: AGENT_USER,
    agentDisplayName: 'Evelyn',
    greetingState: 'pending',
    firstRunCompleted: false,
    canRetry: false,
    setupHints: { memberCount: 1, needsInvites: true, baseMacReady: false, funded: false },
    ...overrides
  }
}

function installAtumMatrixMocks(options: {
  companyOnboarding: MatrixCompanyOnboardingBridge
  readPrivateCos?: () => Promise<MatrixCompanyPrivateCosView>
}) {
  const base = playgroundCompanyDesktopAdapter()
  const companyDesktop = {
    ...base,
    readPrivateCosCapability: vi.fn(async () => pcosCapability),
    readPrivateCos: vi.fn(options.readPrivateCos ?? (async () => pcosReadyView())),
    ensurePrivateCos: vi.fn(async () => pcosReadyView()),
    readPrivateCosReceipt: vi.fn(async () => { throw new Error('unused') }),
    stopPrivateCos: vi.fn(async () => { throw new Error('unused') })
  }

  ;(window as unknown as { atumMatrix: unknown }).atumMatrix = {
    companyDesktop,
    companyOnboarding: options.companyOnboarding
  }

  onTestFinished(() => {
    Reflect.deleteProperty(window, 'atumMatrix')
  })

  return { companyDesktop }
}

async function submitCreateDialog(locale: 'en' | 'vi' = 'en', options: { botHandle?: string } = {}) {
  const createBtnName = locale === 'vi' ? 'Tạo công ty' : 'Create company'
  const dialogName = locale === 'vi' ? 'Công ty mới' : 'New company'
  const nameLabel = locale === 'vi' ? 'Tên công ty' : 'Company name'
  const nextLabel = locale === 'vi' ? 'Tiếp' : 'Next'
  const skipLabel = locale === 'vi' ? 'Bỏ qua' : 'Skip'

  fireEvent.click(await screen.findByRole('button', { name: createBtnName }))
  const dialog = await screen.findByRole('dialog', { name: dialogName })
  fireEvent.change(within(dialog).getByLabelText(nameLabel), { target: { value: 'Acme Labs' } })
  fireEvent.click(within(dialog).getByRole('button', { name: nextLabel }))

  if (options.botHandle) {
    const handleInput = dialog.querySelector<HTMLInputElement>('[data-company-create-bot-handle]')!
    fireEvent.change(handleInput, { target: { value: options.botHandle } })
    fireEvent.click(within(dialog).getByRole('button', { name: nextLabel }))
  } else {
    fireEvent.click(within(dialog).getByRole('button', { name: skipLabel }))
  }

  fireEvent.click(within(dialog).getByRole('button', { name: skipLabel }))
  fireEvent.click(within(dialog).getByRole('button', { name: skipLabel }))
  fireEvent.click(within(dialog).getByRole('button', { name: skipLabel }))
}

function renderWorkspace(
  props: Partial<ComponentProps<typeof MatrixCompanyWorkspace>> & { bridge: MatrixCompanyBridge },
  locale: 'en' | 'vi' = 'en'
) {
  return render(
    <I18nProvider configClient={null} initialLocale={locale}>
      <MatrixCompanyWorkspace
        accountKey="account-a"
        convergenceAttempts={6}
        convergenceDelayMs={5}
        ensureDefaultChannels={false}
        identity={IDENTITY}
        onOpenChannel={vi.fn(async () => {})}
        overviewFallback
        {...props}
      />
    </I18nProvider>
  )
}

function singleCreateBridge(): MatrixCompanyBridge {
  let created = false
  return {
    pending: noPending,
    request: async input => {
      if (input.action === 'list') { return { ok: true, value: directory11(created ? [companyA] : []) } }
      if (input.action === 'create') { created = true; return { ok: true, value: snapshot11() } }
      if (input.action === 'list-channels') { return { ok: true, value: channels11() } }
      return { ok: false, error: 'invalid' }
    }
  }
}

describe('REQ-TEAMSPACE-SIMPLE-BASE-01 Slice S4 · Create -> CoS DM Convergence', () => {
  it.each([
    onboardingView(),
    onboardingView({ convergenceState: 'preparing', roomId: COS_ROOM_A }),
    onboardingView({ convergenceState: 'room_ready_greeting_pending', roomId: '!other:s4.test' })
  ])('requires S4 to confirm the locally verified room and stops after bounded polling ($convergenceState, $roomId)', async view => {
    const get = vi.fn(async () => ({ ok: true as const, view }))
    installAtumMatrixMocks({ companyOnboarding: { get, retry: vi.fn() } })
    const onOpenChannel = vi.fn(async () => {})
    renderWorkspace({
      bridge: singleCreateBridge(), rooms: [verifiedCosRoom()], onOpenChannel,
      convergenceAttempts: 2, convergenceDelayMs: 10
    })
    await submitCreateDialog()
    await screen.findByRole('button', { name: 'Retry setup' })
    expect(get).toHaveBeenCalledTimes(2)
    expect(onOpenChannel).not.toHaveBeenCalled()
  })

  it('revokes an in-flight open if the room ceases to satisfy the private binding', async () => {
    const view = onboardingView({ convergenceState: 'room_ready_greeting_pending', roomId: COS_ROOM_A })
    installAtumMatrixMocks({ companyOnboarding: { get: async () => ({ ok: true, view }), retry: vi.fn() } })
    let finishOpen!: () => void
    const opening = new Promise<void>(resolve => { finishOpen = resolve })
    const onOpenChannel = vi.fn((_id: string, _current?: () => boolean) => opening)
    const props = { bridge: singleCreateBridge(), onOpenChannel, convergenceAttempts: 1, convergenceDelayMs: 5 }
    const rendered = renderWorkspace({ ...props, rooms: [verifiedCosRoom()] })
    await submitCreateDialog()
    await waitFor(() => expect(onOpenChannel).toHaveBeenCalledTimes(1))
    const current = onOpenChannel.mock.calls[0]![1]!
    expect(current()).toBe(true)
    rendered.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixCompanyWorkspace {...props} accountKey="account-a" rooms={[verifiedCosRoom({ encrypted: true })]} />
      </I18nProvider>
    )
    expect(current()).toBe(false)
    await act(async () => { finishOpen() })
    await screen.findByRole('button', { name: 'Retry setup' })
  })

  it('clears the pending poll timer on unmount', async () => {
    const get = vi.fn(async () => ({ ok: true as const, view: onboardingView() }))
    installAtumMatrixMocks({ companyOnboarding: { get, retry: vi.fn() } })
    const timeout = vi.spyOn(globalThis, 'setTimeout')
    const clear = vi.spyOn(globalThis, 'clearTimeout')
    onTestFinished(() => { timeout.mockRestore(); clear.mockRestore() })
    const rendered = renderWorkspace({ bridge: singleCreateBridge(), convergenceDelayMs: 12_345 })
    await submitCreateDialog()
    await waitFor(() => expect(timeout).toHaveBeenCalledWith(expect.any(Function), 12_345))
    const index = timeout.mock.calls.findIndex(call => call[1] === 12_345)
    const timer = timeout.mock.results[index]!.value
    rendered.unmount()
    expect(clear).toHaveBeenCalledWith(timer)
    expect(get).toHaveBeenCalledTimes(1)
  })

  it.each(['account', 'channel'] as const)('ignores a late onboarding reply after an external %s change', async change => {
    let respond!: (result: CompanyOnboardingResult) => void
    const get = vi.fn(() => new Promise<CompanyOnboardingResult>(resolve => { respond = resolve }))
    installAtumMatrixMocks({ companyOnboarding: { get, retry: vi.fn() } })
    const onOpenChannel = vi.fn(async () => {})
    const props = {
      bridge: singleCreateBridge(), onOpenChannel, convergenceAttempts: 6, convergenceDelayMs: 5,
      rooms: [verifiedCosRoom(), {
        id: DEFAULT_ROOM_A, membership: 'join', name: 'general',
        companyChannel: { companyId: COMPANY_A_ID, channelId: CHANNEL_A_ID }
      } as MatrixRoom]
    }
    const rendered = renderWorkspace(props)
    await submitCreateDialog()
    await waitFor(() => expect(get).toHaveBeenCalledTimes(1))
    rendered.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixCompanyWorkspace {...props} accountKey={change === 'account' ? 'account-b' : 'account-a'}
          activeRoomId={change === 'channel' ? DEFAULT_ROOM_A : undefined} />
      </I18nProvider>
    )
    await act(async () => {
      respond({ ok: true, view: onboardingView({ convergenceState: 'ready', roomId: COS_ROOM_A }) })
    })
    expect(document.querySelector('[data-matrix-company-create-cos-pane]')).toBeNull()
    expect(onOpenChannel).not.toHaveBeenCalledWith(COS_ROOM_A, expect.any(Function))
  })

  it('converges create into the verified CoS DM, gating channelContent/send until verified ready', async () => {
    const requests: MatrixCompanyRequest[] = []
    let pollCount = 0
    let activeRoomId: string | null = null
    let currentRooms: MatrixRoom[] = []

    const onboardingBridge: MatrixCompanyOnboardingBridge = {
      get: vi.fn(async () => {
        pollCount += 1
        if (pollCount === 1) {
          return { ok: true as const, view: onboardingView({ convergenceState: 'preparing', roomId: null }) }
        }
        return {
          ok: true as const,
          view: onboardingView({ convergenceState: 'ready', roomId: COS_ROOM_A, firstRunCompleted: true })
        }
      }),
      retry: vi.fn(async () => ({ ok: true as const, view: onboardingView() }))
    }

    installAtumMatrixMocks({ companyOnboarding: onboardingBridge })

    const bridge: MatrixCompanyBridge = {
      pending: noPending,
      request: vi.fn(async input => {
        requests.push(input)
        if (input.action === 'list') {
          return { ok: true as const, value: directory11(requests.some(r => r.action === 'create') ? [companyA] : []) }
        }
        if (input.action === 'create') {
          return { ok: true as const, value: snapshot11(companyA) }
        }
        if (input.action === 'list-channels') {
          return { ok: true as const, value: channels11(COMPANY_A_ID) }
        }
        return { ok: false as const, error: 'invalid' as const }
      })
    }

    const onOpenChannel = vi.fn(async (roomId: string) => {
      activeRoomId = roomId
    })

    const channelContent = <div data-testid="cos-composer">Verified composer ready</div>

    // Start with an UNVERIFIED (encrypted!) room to prove send stays gated until verified invariants hold.
    currentRooms = [verifiedCosRoom({ encrypted: true })]

    const rendered = renderWorkspace({
      bridge,
      activeRoomId,
      rooms: currentRooms,
      onOpenChannel,
      convergenceAttempts: 20,
      convergenceDelayMs: 10
    })

    await submitCreateDialog('en')

    // Even if channelContent is supplied while the room is still unverified (encrypted),
    // send-gated CoS convergence pane stays active and the composer is NOT rendered!
    rendered.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixCompanyWorkspace
          accountKey="account-a"
          activeRoomId={COS_ROOM_A}
          bridge={bridge}
          channelContent={channelContent}
          convergenceAttempts={20}
          convergenceDelayMs={10}
          ensureDefaultChannels={false}
          onOpenChannel={onOpenChannel}
          overviewFallback
          rooms={currentRooms}
        />
      </I18nProvider>
    )

    expect(await screen.findByText(/Setting up your chat with Evelyn|Joining your chat with Evelyn/)).toBeTruthy()
    expect(document.querySelector('[data-matrix-company-create-cos-pane][data-send-gated="true"]')).toBeTruthy()
    expect(screen.queryByTestId('cos-composer')).toBeNull()
    expect(onOpenChannel).not.toHaveBeenCalled()

    // Now the room becomes verified (unencrypted, exact 2 participants, valid marker & power levels).
    currentRooms = [verifiedCosRoom({ encrypted: false })]
    rendered.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixCompanyWorkspace
          accountKey="account-a"
          activeRoomId={activeRoomId}
          bridge={bridge}
          channelContent={channelContent}
          convergenceAttempts={20}
          convergenceDelayMs={10}
          ensureDefaultChannels={false}
          onOpenChannel={onOpenChannel}
          overviewFallback
          rooms={currentRooms}
        />
      </I18nProvider>
    )

    await waitFor(() => expect(onOpenChannel).toHaveBeenCalledWith(COS_ROOM_A, expect.any(Function)))
    // Never opened the default channel during S4 happy path!
    expect(onOpenChannel).not.toHaveBeenCalledWith(DEFAULT_ROOM_A, expect.any(Function))

    // Reflect activeRoomId = COS_ROOM_A from parent and verify composer unlocks.
    rendered.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixCompanyWorkspace
          accountKey="account-a"
          activeRoomId={COS_ROOM_A}
          bridge={bridge}
          channelContent={channelContent}
          convergenceAttempts={20}
          convergenceDelayMs={10}
          ensureDefaultChannels={false}
          onOpenChannel={onOpenChannel}
          overviewFallback
          rooms={currentRooms}
        />
      </I18nProvider>
    )

    expect(await screen.findByTestId('cos-composer')).toBeTruthy()
    expect(document.querySelector('[data-matrix-company-create-cos-pane]')).toBeNull()
    expect(requests.filter(r => r.action === 'create')).toHaveLength(1)
  })

  it('retries onboarding ONLY on post-create failure (never re-submitting create) and supports Vietnamese copy', async () => {
    const requests: MatrixCompanyRequest[] = []
    let retried = false

    const onboardingBridge: MatrixCompanyOnboardingBridge = {
      get: vi.fn(async () => {
        if (!retried) {
          return {
            ok: true as const,
            view: onboardingView({ convergenceState: 'retry_required', intentState: 'failed', canRetry: true })
          }
        }
        return {
          ok: true as const,
          view: onboardingView({ convergenceState: 'ready', roomId: COS_ROOM_A, firstRunCompleted: true })
        }
      }),
      retry: vi.fn(async () => {
        retried = true
        return {
          ok: true as const,
          view: onboardingView({ convergenceState: 'ready', roomId: COS_ROOM_A, firstRunCompleted: true })
        }
      })
    }

    installAtumMatrixMocks({ companyOnboarding: onboardingBridge })

    const bridge: MatrixCompanyBridge = {
      pending: noPending,
      request: vi.fn(async input => {
        requests.push(input)
        if (input.action === 'list') {
          return { ok: true as const, value: directory11(requests.some(r => r.action === 'create') ? [companyA] : []) }
        }
        if (input.action === 'create') {
          return { ok: true as const, value: snapshot11(companyA) }
        }
        if (input.action === 'list-channels') {
          return { ok: true as const, value: channels11(COMPANY_A_ID) }
        }
        return { ok: false as const, error: 'invalid' as const }
      })
    }

    const onOpenChannel = vi.fn(async () => {})

    renderWorkspace({ bridge, onOpenChannel, rooms: [verifiedCosRoom()] }, 'vi')
    await submitCreateDialog('vi')

    // Shows truthful Vietnamese failure pane with Retry setup button.
    expect(await screen.findByText('Chưa thể hoàn tất thiết lập cuộc trò chuyện với Evelyn')).toBeTruthy()
    expect(screen.getByText(/Acme Labs đã được tạo/)).toBeTruthy()

    const retryButton = screen.getByRole('button', { name: 'Thử lại thiết lập' })
    fireEvent.click(retryButton)

    await waitFor(() => expect(onboardingBridge.retry).toHaveBeenCalledTimes(1))
    expect(onboardingBridge.retry).toHaveBeenCalledWith(COMPANY_A_ID, { requestId: expect.any(String) }, IDENTITY)
    await waitFor(() => expect(onOpenChannel).toHaveBeenCalledWith(COS_ROOM_A, expect.any(Function)))

    // CRITICAL: create must NEVER be called a second time!
    expect(requests.filter(r => r.action === 'create')).toHaveLength(1)
  })

  it('cancels stale CoS convergence cleanly when switching companies or switching accounts', async () => {
    const requests: MatrixCompanyRequest[] = []
    let resolveGet!: (res: CompanyOnboardingResult) => void

    const onboardingBridge: MatrixCompanyOnboardingBridge = {
      get: vi.fn(() => new Promise<CompanyOnboardingResult>(resolve => { resolveGet = resolve })),
      retry: vi.fn(async () => ({ ok: true as const, view: onboardingView() }))
    }

    installAtumMatrixMocks({ companyOnboarding: onboardingBridge })

    const bridge: MatrixCompanyBridge = {
      pending: noPending,
      request: vi.fn(async input => {
        requests.push(input)
        if (input.action === 'list') {
          return {
            ok: true as const,
            value: directory11(requests.some(r => r.action === 'create') ? [companyA, companyB] : [companyB])
          }
        }
        if (input.action === 'create') {
          return { ok: true as const, value: snapshot11(companyA) }
        }
        if (input.action === 'read') {
          return { ok: true as const, value: snapshot11(input.companyId === COMPANY_B_ID ? companyB : companyA) }
        }
        if (input.action === 'list-channels') {
          return { ok: true as const, value: channels11(input.companyId) }
        }
        return { ok: false as const, error: 'invalid' as const }
      })
    }

    const onOpenChannel = vi.fn(async () => {})
    const rendered = renderWorkspace({ bridge, onOpenChannel, rooms: [verifiedCosRoom()] }, 'en')

    // Start from existing company B, open Create Company from company menu.
    await screen.findByRole('heading', { name: 'Beta Corp' })
    fireEvent.keyDown(screen.getByRole('button', { name: 'Beta Corp' }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Add company' }))
    const dialog = await screen.findByRole('dialog', { name: 'New company' })
    fireEvent.change(within(dialog).getByLabelText('Company name'), { target: { value: 'Acme Labs' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Skip' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Skip' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Skip' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Skip' }))

    await waitFor(() => expect(onboardingBridge.get).toHaveBeenCalledWith(COMPANY_A_ID, IDENTITY))
    expect(document.querySelector('[data-matrix-company-create-cos-pane]')).toBeTruthy()

    // Switch back to Company B before Company A's onboarding resolves!
    fireEvent.keyDown(await screen.findByRole('button', { name: 'Acme Labs' }), { key: 'Enter' })
    fireEvent.click(await screen.findByRole('menuitemradio', { name: /Beta Corp/ }))

    await waitFor(() => expect(document.querySelector('[data-matrix-company-create-cos-pane]')).toBeNull())

    // Late resolution for Company A MUST NOT steal navigation to Company A's CoS DM!
    await act(async () => {
      resolveGet({ ok: true, view: onboardingView({ convergenceState: 'ready', roomId: COS_ROOM_A }) })
    })
    await waitFor(() => expect(onOpenChannel).toHaveBeenCalledWith(DEFAULT_ROOM_B, expect.any(Function)))
    expect(onOpenChannel).not.toHaveBeenCalledWith(COS_ROOM_A, expect.any(Function))

    // Also verify account change cancels cleanly.
    rendered.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixCompanyWorkspace
          accountKey="account-b"
          bridge={bridge}
          convergenceAttempts={6}
          convergenceDelayMs={5}
          ensureDefaultChannels={false}
          onOpenChannel={onOpenChannel}
          overviewFallback
          rooms={[verifiedCosRoom()]}
        />
      </I18nProvider>
    )
    expect(document.querySelector('[data-matrix-company-create-cos-pane]')).toBeNull()
  })

  it('cancels stale CoS convergence cleanly when the user explicitly opens a channel', async () => {
    const requests: MatrixCompanyRequest[] = []
    let resolveGet!: (res: CompanyOnboardingResult) => void

    const onboardingBridge: MatrixCompanyOnboardingBridge = {
      get: vi.fn(() => new Promise<CompanyOnboardingResult>(resolve => { resolveGet = resolve })),
      retry: vi.fn(async () => ({ ok: true as const, view: onboardingView() }))
    }

    installAtumMatrixMocks({ companyOnboarding: onboardingBridge })

    const bridge: MatrixCompanyBridge = {
      pending: noPending,
      request: vi.fn(async input => {
        requests.push(input)
        if (input.action === 'list') {
          return { ok: true as const, value: directory11(requests.some(r => r.action === 'create') ? [companyA] : []) }
        }
        if (input.action === 'create') {
          return { ok: true as const, value: snapshot11(companyA) }
        }
        if (input.action === 'list-channels') {
          return { ok: true as const, value: channels11(COMPANY_A_ID) }
        }
        return { ok: false as const, error: 'invalid' as const }
      })
    }

    const onOpenChannel = vi.fn(async () => {})
    renderWorkspace({ bridge, onOpenChannel, rooms: [verifiedCosRoom()] }, 'en')

    await submitCreateDialog('en')
    await waitFor(() => expect(onboardingBridge.get).toHaveBeenCalledWith(COMPANY_A_ID, IDENTITY))
    expect(document.querySelector('[data-matrix-company-create-cos-pane]')).toBeTruthy()

    // User explicitly clicks #general in the sidebar before onboarding completes!
    fireEvent.click(await screen.findByRole('button', { name: 'Open # general' }))
    await waitFor(() => expect(onOpenChannel).toHaveBeenCalledWith(DEFAULT_ROOM_A, expect.any(Function)))
    expect(document.querySelector('[data-matrix-company-create-cos-pane]')).toBeNull()

    // Late onboarding ready MUST NOT yank the user away from #general!
    await act(async () => {
      resolveGet({ ok: true, view: onboardingView({ convergenceState: 'ready', roomId: COS_ROOM_A }) })
    })
    await new Promise(resolve => setTimeout(resolve, 25))
    expect(onOpenChannel).not.toHaveBeenCalledWith(COS_ROOM_A, expect.any(Function))
  })

  it.each<{ label: string; response: CompanyOnboardingResult }>([
    { label: '404 not_found', response: { ok: false, error: 'not_found', status: 404 } },
    { label: '403 rollout_held', response: { ok: false, error: 'rollout_held', status: 403 } },
    { label: '403 capability_off', response: { ok: false, error: 'capability_off', status: 403 } },
    { label: '426 update_required', response: { ok: false, error: 'update_required', status: 426 } },
    { label: '200 suppressed', response: { ok: true, view: onboardingView({ convergenceState: 'suppressed' }) } },
    {
      label: '200 held_legacy App Review view',
      response: {
        ok: true,
        view: onboardingView({ held: true, eligible: false, convergenceState: 'held_legacy', setupHints: null })
      }
    },
    {
      label: '200 not_applicable rollout-off view',
      response: {
        ok: true,
        view: onboardingView({ eligible: false, convergenceState: 'not_applicable' })
      }
    }
  ])('falls back cleanly to default channel on $label', async ({ response }) => {
    const requests: MatrixCompanyRequest[] = []
    const onboardingBridge: MatrixCompanyOnboardingBridge = {
      get: vi.fn(async () => response),
      retry: vi.fn(async () => response)
    }

    installAtumMatrixMocks({ companyOnboarding: onboardingBridge })

    const bridge: MatrixCompanyBridge = {
      pending: noPending,
      request: vi.fn(async input => {
        requests.push(input)
        if (input.action === 'list') {
          return { ok: true as const, value: directory11(requests.some(r => r.action === 'create') ? [companyA] : []) }
        }
        if (input.action === 'create') {
          return { ok: true as const, value: snapshot11(companyA) }
        }
        if (input.action === 'list-channels') {
          return { ok: true as const, value: channels11(COMPANY_A_ID) }
        }
        return { ok: false as const, error: 'invalid' as const }
      })
    }

    const onOpenChannel = vi.fn(async () => {})
    renderWorkspace({ bridge, onOpenChannel }, 'en')

    await submitCreateDialog('en')

    await waitFor(() => expect(onOpenChannel).toHaveBeenCalledWith(DEFAULT_ROOM_A, expect.any(Function)))
    expect(document.querySelector('[data-matrix-company-create-cos-pane]')).toBeNull()
  })

  it('preserves invite accept default-channel convergence and bot handle-conflict feedback', async () => {
    const requests: MatrixCompanyRequest[] = []
    const onboardingBridge: MatrixCompanyOnboardingBridge = {
      get: vi.fn(async () => ({
        ok: true as const,
        view: onboardingView({ convergenceState: 'ready', roomId: COS_ROOM_A, firstRunCompleted: true })
      })),
      retry: vi.fn(async () => ({ ok: true as const, view: onboardingView() }))
    }

    installAtumMatrixMocks({ companyOnboarding: onboardingBridge })

    // 1. Invite accept MUST still converge to the default channel, NEVER calling companyOnboarding.get.
    const invite: MatrixCompanyInvitation11 = {
      id: INVITE_ID,
      companyId: COMPANY_B_ID,
      displayName: 'Beta Corp',
      role: 'member',
      state: 'invited',
      inviter: { handle: 'linh', displayName: 'Linh' }
    } as MatrixCompanyInvitation11

    const acceptBridge: MatrixCompanyBridge = {
      pending: noPending,
      request: vi.fn(async input => {
        requests.push(input)
        if (input.action === 'list') {
          return {
            ok: true as const,
            value: directory11(
              requests.some(r => r.action === 'accept') ? [companyB] : [],
              requests.some(r => r.action === 'accept') ? [] : [invite]
            )
          }
        }
        if (input.action === 'accept') {
          return { ok: true as const, value: snapshot11(companyB) }
        }
        if (input.action === 'list-channels') {
          return { ok: true as const, value: channels11(COMPANY_B_ID) }
        }
        return { ok: false as const, error: 'invalid' as const }
      })
    }

    const onAcceptOpen = vi.fn(async () => {})
    const first = renderWorkspace({ bridge: acceptBridge, onOpenChannel: onAcceptOpen }, 'en')

    fireEvent.click(await screen.findByRole('button', { name: 'Join' }))
    await waitFor(() => expect(onAcceptOpen).toHaveBeenCalledWith(DEFAULT_ROOM_B, expect.any(Function)))
    expect(onboardingBridge.get).not.toHaveBeenCalled()
    first.unmount()

    // 2. Bot handle conflict notice is strictly preserved when creating with an unavailable @handle_bot.
    const createRequests: MatrixCompanyRequest[] = []
    const conflictBridge: MatrixCompanyBridge = {
      pending: noPending,
      request: vi.fn(async input => {
        createRequests.push(input)
        if (input.action === 'list') {
          return { ok: true as const, value: directory11(createRequests.some(r => r.action === 'create') ? [companyA] : []) }
        }
        if (input.action === 'create') {
          return {
            ok: true as const,
            value: snapshot11(companyA, CHANNEL_A_ID, {
              bot: {
                displayName: 'Evelyn',
                isNamed: true,
                handle: null,
                handleStatus: 'unavailable',
                avatarMxc: null,
                profileRevision: 1
              }
            })
          }
        }
        if (input.action === 'list-channels') {
          return { ok: true as const, value: channels11(COMPANY_A_ID) }
        }
        return { ok: false as const, error: 'invalid' as const }
      })
    }

    const onConflictOpen = vi.fn(async () => {})
    renderWorkspace({ bridge: conflictBridge, onOpenChannel: onConflictOpen, rooms: [verifiedCosRoom()] }, 'en')
    await submitCreateDialog('en', { botHandle: '@taken_bot' })

    // Handle conflict notice stays visible while S4 converges to the verified CoS DM!
    expect(await screen.findByText(/taken_bot/)).toBeTruthy()
    await waitFor(() => expect(onConflictOpen).toHaveBeenCalledWith(COS_ROOM_A, expect.any(Function)))
  })
})
