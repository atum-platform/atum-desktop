import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $work, resetWorkStoreForTests } from '@/app/work/store'
import { I18nProvider } from '@/i18n'
import { firstRunAutoConnectable } from '@/matrix/first-run-sources'
import { $matrixSettingsRequest, $workSettingsTrip, endWorkSettingsTrip } from '@/matrix/settings-requests'

import { ACCOUNT_CONNECTIONS_FIXTURE } from '../../../shared/account-connections'
import type { MatrixAgentSourcesView } from '../../../shared/matrix-agent-sources'
import { matrixGoogleBoundaryText } from '../../../shared/matrix-google-boundary-copy'
import type { MatrixGoogleConnectionResult, MatrixGoogleConnectionStatus } from '../../../shared/matrix-google-connections'
import type { MatrixNativeSshView } from '../../../shared/matrix-native-mac'
import type { MatrixPermissionsSnapshot } from '../../../shared/matrix-permissions'

import { AccountConnectSheet } from './connect-sheet'
import { connectionsCopy } from './copy'
import { firstRunAiPlansPending, FirstRunConnections, firstRunEffectivePresentation, firstRunJoin, firstRunMacReachRow, firstRunRows } from './first-run-connections'
import { $firstRunAsk, $firstRunListOpen, firstRunAskOpen, firstRunHoldsNotices, resetFirstRunAsk } from './first-run-controller'
import { FIRST_RUN_CONNECTIONS_COPY, firstRunConnectionsCopy } from './first-run-copy'
import { $firstRunLabels, $firstRunOpenCodeGo, bindFirstRunAccount, resetFirstRunForTests } from './first-run-store'
import { $accountConnections, $accountConnectProgress, $workAccountConsent, resetAccountConnections } from './store'

const en = firstRunConnectionsCopy('en')

const legacyNote = () => window.document.querySelector<HTMLElement>('[data-matrix-google-legacy-note]')

/** A broad-access account says what connecting grants; only the button under that opens Google. */
async function connectUnderNote() {
  const note = await waitFor(() => {
    expect(legacyNote()).toBeTruthy()

    return legacyNote()!
  })

  const button = window.document.querySelector<HTMLButtonElement>(`button[aria-describedby="${note.id}"]`)!
  expect(note.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  fireEvent.click(button)
}

/** The list's row opens that step, once the account is read. */
async function connectFromRow(row: Pick<ReturnType<typeof within>, 'getByRole'>, status: ReturnType<typeof vi.fn>, name = 'Connect') {
  await waitFor(() => expect(status).toHaveBeenCalled())
  await act(async () => undefined)
  fireEvent.click(row.getByRole('button', { name }))
  await connectUnderNote()
}

beforeEach(() => {
  resetWorkStoreForTests()
  $matrixSettingsRequest.set(null)
  endWorkSettingsTrip()
  resetFirstRunForTests()
  resetAccountConnections()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('first-run Connections rows', () => {
  it('lists the four connections, Ready ones first with their plan, in the owner order', () => {
    const rows = firstRunRows({ claude: { state: 'ready', label: 'Claude Pro' }, codex: { state: 'signed_out' } }, false, null, en)

    expect(rows.map(row => [row.provider, row.state, row.line])).toEqual([
      ['claude', 'ready', 'Claude Pro'],
      ['codex', 'connect', undefined],
      ['antigravity', 'connect', undefined],
      ['opencode', 'connect', undefined]
    ])
  })

  it('says a free plan serves small tasks, and OpenCode Go reads Ready from the account key', () => {
    const rows = firstRunRows({ codex: { state: 'ready', label: 'ChatGPT Free' } }, true, null, en)

    expect(rows.find(row => row.provider === 'codex')?.line).toBe('ChatGPT Free · used for small tasks')
    expect(rows.find(row => row.provider === 'opencode')).toEqual({ provider: 'opencode', state: 'ready', line: 'OpenCode Go' })
  })

  it('keeps Connect available for a local OpenCode login until account Go is connected', () => {
    const rows = firstRunRows({ opencode: { state: 'ready', label: 'OpenCode' } }, false, null, en)
    expect(rows.find(row => row.provider === 'opencode')).toEqual({ provider: 'opencode', state: 'connect', line: 'OpenCode · This Mac' })
  })

  it('shows "Finish in your browser" while that provider sign-in is open', () => {
    const rows = firstRunRows({}, false, { plan: 'antigravity', phase: 'signing_in' }, en)

    expect(rows.find(row => row.provider === 'antigravity')).toEqual({ provider: 'antigravity', state: 'signing_in', line: en.finishInBrowser })
  })

  it('has every line in all five languages, each under 60 characters', () => {
    for (const words of Object.values(FIRST_RUN_CONNECTIONS_COPY)) {
      const lines = [words.header, words.ready, words.connect, words.finishInBrowser, words.connected, words.autoTitle, words.autoLine, words.stopUsing, words.freeLine('ChatGPT Free'), words.inUse('Claude Pro')]

      for (const line of lines) {
        expect(line.length).toBeGreaterThan(0)
        expect(line.length).toBeLessThan(60)
      }
    }
  })

  it('Connect opens the provider’s native sign-in; OpenCode opens the key sheet path', () => {
    const connect = vi.fn()
    $firstRunLabels.set({ claude: { state: 'ready', label: 'Claude Pro' } })
    $firstRunOpenCodeGo.set(false)

    render(
      <I18nProvider initialLocale="en">
        <FirstRunConnections connect={connect} />
      </I18nProvider>
    )

    const block = screen.getByRole('region', { name: 'Connections' })
    expect(within(block).getByText('Claude Pro')).toBeTruthy()
    expect(within(block).getByText('Ready')).toBeTruthy()

    fireEvent.click(block.querySelector('[data-atum-first-run-connect="codex"]')!)
    expect(connect).toHaveBeenCalledWith({ plan: 'codex', mode: 'connect' })
  })

  it('shows a spinner, not a second Connect, for the row whose sign-in is open', () => {
    $accountConnectProgress.set({ plan: 'codex', phase: 'signing_in' })

    render(
      <I18nProvider initialLocale="en">
        <FirstRunConnections connect={vi.fn()} />
      </I18nProvider>
    )

    expect(screen.getByText('Finish in your browser')).toBeTruthy()
    expect(document.querySelector('[data-atum-first-run-row="codex"]')!.getAttribute('data-atum-first-run-state')).toBe('connecting')
    expect(document.querySelector('[data-atum-first-run-connect="codex"]')).toBeNull()
  })

  it('has every new list line in all five languages, each under 60 characters', () => {
    for (const words of Object.values(FIRST_RUN_CONNECTIONS_COPY)) {
      const lines = [
        words.lastSeen('Mac mini'), words.greetingRetrying, words.greetingQuiet('Atum'), words.tryAgain, words.groups.plans, words.groups.accounts,
        words.groups.mac, words.cloudLine('Atum'), words.skipRest, words.skipped, words.connecting, words.notAllowed,
        words.unavailable, words.openSettings, words.restart, words.failed, words.macReach('Atum'), words.macReachLine,
        words.macReachPassword, words.fullDiskLine
      ]

      for (const line of lines) {
        expect(line.length).toBeGreaterThan(0)
        expect(line.length).toBeLessThan(60)
      }
    }
  })

  it('Skip the rest marks every open plan skipped and keeps its Connect', () => {
    $firstRunLabels.set({ claude: { state: 'ready', label: 'Claude Pro' } })

    render(
      <I18nProvider initialLocale="en">
        <FirstRunConnections connect={vi.fn()} />
      </I18nProvider>
    )

    fireEvent.click(screen.getByRole('button', { name: 'Skip the rest' }))

    const state = (provider: string) =>
      document.querySelector(`[data-atum-first-run-row="${provider}"]`)!.getAttribute('data-atum-first-run-state')

    expect(state('claude')).toBe('ready')
    expect(state('codex')).toBe('skipped')
    expect(state('opencode')).toBe('skipped')
    expect(screen.queryByRole('button', { name: 'Skip the rest' })).toBeNull()
    expect(screen.getAllByText('Skipped')).toHaveLength(3)
  })
})

describe('This Mac reach-down row', () => {
  const view = (status: MatrixNativeSshView['status']): MatrixNativeSshView => ({ status, settingsUrl: 'x-apple.systempreferences:' })

  it('maps the native setup result to one row with one action', () => {
    expect(firstRunMacReachRow({ manual: false }, false)).toBeNull()
    expect(firstRunMacReachRow({ view: view('connected'), manual: false }, false)).toEqual({ state: 'ready' })
    expect(firstRunMacReachRow({ view: view('needs_remote_login'), manual: false }, false)).toEqual({ state: 'connect', action: 'enable_remote_login' })
    expect(firstRunMacReachRow({ view: view('needs_remote_login'), manual: true }, false)).toEqual({ state: 'settings', action: 'open_settings' })
    expect(firstRunMacReachRow({ view: view('needs_full_disk_access_hint'), manual: false }, false)).toEqual({ state: 'settings', note: 'fullDisk', action: 'open_settings' })
    expect(firstRunMacReachRow({ view: view('error'), manual: false }, true)).toEqual({ state: 'skipped', note: 'unavailable', action: 'connect' })
    expect(firstRunMacReachRow({ view: view('needs_remote_login'), manual: false, running: 'enable_remote_login' }, false)).toEqual({ state: 'connecting', action: 'enable_remote_login' })
  })

  it('asks for Remote Login only from its own row', async () => {
    const ssh = vi.fn(async (action: string) => view(action === 'enable_remote_login' ? 'connected' : 'needs_remote_login'))

    render(
      <I18nProvider initialLocale="en">
        <FirstRunConnections assistantName="Nova" connect={vi.fn()} nativeMac={{ ssh, confirmCommand: vi.fn() }} />
      </I18nProvider>
    )

    const macRow = await screen.findByText('Let Nova use this Mac')
    expect(ssh).not.toHaveBeenCalledWith('enable_remote_login')

    fireEvent.click(within(macRow.closest('li')!).getByRole('button', { name: 'Connect' }))
    await waitFor(() => expect(ssh).toHaveBeenCalledWith('enable_remote_login'))
    await waitFor(() => expect(document.querySelector('[data-atum-first-run-row="mac-reach"]')!.getAttribute('data-atum-first-run-state')).toBe('ready'))
  })

  it('shows localized manual Remote Login instructions instead of the generic subtitle when falling back to manual mode', async () => {
    const ssh = vi.fn(async () => view('needs_remote_login'))

    const ui = render(
      <I18nProvider initialLocale="en">
        <FirstRunConnections assistantName="Nova" connect={vi.fn()} nativeMac={{ ssh, confirmCommand: vi.fn() }} />
      </I18nProvider>
    )

    const macRow = (await screen.findByText('Let Nova use this Mac')).closest('li')!
    expect(within(macRow).getByText('Apps, files and terminal')).toBeTruthy()

    fireEvent.click(within(macRow).getByRole('button', { name: 'Connect' }))
    await waitFor(() => expect(macRow.getAttribute('data-atum-first-run-state')).toBe('settings'))
    expect(within(macRow).getByRole('button', { name: 'Open Settings' })).toBeTruthy()
    expect(within(macRow).getByText('Turn on Remote Login in System Settings.')).toBeTruthy()
    expect(within(macRow).queryByText('Apps, files and terminal')).toBeNull()

    ui.unmount()
    render(
      <I18nProvider initialLocale="vi">
        <FirstRunConnections assistantName="Nova" connect={vi.fn()} nativeMac={{ ssh, confirmCommand: vi.fn() }} />
      </I18nProvider>
    )
    const viMacRow = (await screen.findByText('Cho Nova dùng máy Mac này')).closest('li')!
    fireEvent.click(within(viMacRow).getByRole('button', { name: 'Kết nối' }))
    expect(await within(viMacRow).findByText('Bật Đăng nhập từ xa trong Cài đặt hệ thống.')).toBeTruthy()
  })
})

describe('the minute-one row (owner decision B2)', () => {
  const sourcesView = (): MatrixAgentSourcesView => ({
    gates: { google: false, folders: false, messages: false, browser: false, location: false, team_spaces: false },
    macs: [],
    sources: [
      { kind: 'google.mail', optOutGate: 'google', grantable: true, status: 'not_connected', availability: 'not_configured' },
      { kind: 'mac.files', optOutGate: 'folders', grantable: true, status: 'not_connected', availability: 'unavailable' },
      { kind: 'mac.messages', optOutGate: 'messages', grantable: true, status: 'not_connected', availability: 'unavailable' },
      { kind: 'mac.browser-history', optOutGate: 'browser', grantable: true, status: 'not_connected', availability: 'unavailable' }
    ]
  })

  function minuteOne(extra: { learningOffered?: boolean; google?: MatrixGoogleConnectionResult } = {}) {
    const view = sourcesView()
    const set = vi.fn(async (gate: keyof MatrixAgentSourcesView['gates'], enabled: boolean) => ({ ...view, gates: { ...view.gates, [gate]: enabled } }))
    const ssh = vi.fn(async (_action: string) => ({ status: 'needs_remote_login', settingsUrl: 'x-apple.systempreferences:' }) as MatrixNativeSshView)
    const browserImport = { run: vi.fn(), read: vi.fn(), cancel: vi.fn() }
    const connect = vi.fn(() => new Promise<never>(() => {}))
    const bridge = {
      agentSources: { read: vi.fn(async () => view), set },
      firstRun: { start: vi.fn(async () => {}), allow: vi.fn(), decline: vi.fn(async () => {}), finish: vi.fn() },
      googleConnections: { connect, status: vi.fn(async () => extra.google ?? { status: null }), disconnect: vi.fn(), setSourcePreferences: vi.fn() },
      permissions: { status: vi.fn(), request: vi.fn(), openSettings: vi.fn(), relaunch: vi.fn() },
      folderAccess: { read: vi.fn(), choose: vi.fn(), request: vi.fn() }
    }

    render(
      <I18nProvider initialLocale="en">
        <FirstRunConnections
          bridge={bridge as never}
          browserImport={browserImport as never}
          connect={vi.fn()}
          googleAssistant={{ state: 'connect' }}
          learningOffered={extra.learningOffered ?? true}
          nativeMac={{ ssh, confirmCommand: vi.fn() }}
          presentation="ask"
          trackOpen
        />
      </I18nProvider>
    )

    return { bridge, browserImport, connect, set, ssh }
  }

  it('keeps the minute-one row for an open first run, or once answered in this window; an old welcome gets the plain list', () => {
    expect(firstRunEffectivePresentation('ask', true, 'ask')).toBe('ask')
    expect(firstRunEffectivePresentation('ask', false, 'later')).toBe('ask')
    expect(firstRunEffectivePresentation('ask', false, 'done')).toBe('ask')
    expect(firstRunEffectivePresentation('ask', false, 'ask')).toBe('list')
    expect(firstRunEffectivePresentation('list', true, 'ask')).toBe('list')
    expect(firstRunJoin('en', ['ChatGPT', 'Claude', 'OpenCode'])).toBe('ChatGPT, Claude and OpenCode')
  })

  it('has the row in all five languages, each line under 60 characters, with no retired jargon', () => {
    for (const words of Object.values(FIRST_RUN_CONNECTIONS_COPY)) {
      for (const line of [words.ask.notNow, words.ask.connectGoogle, words.ask.googleLine, words.macReach('Atom'), words.macReachLine]) {
        expect(line.length).toBeGreaterThan(0)
        expect(line.length).toBeLessThan(60)
        expect(line).not.toMatch(/SSH|Remote Login|relay|sidecar|Codex|provider session/iu)
      }
    }
  })

  it('opens the same provider page from the welcome without opting in or leaving a Settings sheet behind', async () => {
    const openSettings = vi.fn(async () => {})
    const setAccountConsent = vi.fn()
    $work.set({ view: 'ready', protons: 'ok' })
    window.atumMatrix = { work: { openSettings, setAccountConsent } } as unknown as typeof window.atumMatrix

    try {
      minuteOne()
      fireEvent.click(await screen.findByRole('button', { name: 'Connect an AI plan' }))
      const trip = $workSettingsTrip.get()
      expect(trip).toMatchObject({ returnTo: { pane: null }, workBefore: false })
      expect(openSettings).toHaveBeenCalledExactlyOnceWith('providers', { trip: trip!.serial })
      expect(setAccountConsent).not.toHaveBeenCalled()
      expect($firstRunAsk.get().phase).toBe('ask')
    } finally {
      Reflect.deleteProperty(window, 'atumMatrix')
    }
  })

  it('is usable at T=0: Connect Google · Not now, and nothing else is asked in minute one', async () => {
    const { bridge, browserImport, set, ssh } = minuteOne()

    const google = await screen.findByRole('button', { name: 'Connect Google' })
    expect((google as HTMLButtonElement).disabled).toBe(false)
    expect(screen.getByRole('button', { name: 'Not now' })).toBeTruthy()
    expect(screen.getByText('Gmail, Calendar and Drive')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Sure|Choose what to connect|Connect$/u })).toBeNull()
    // No Folders / Messages (Full Disk Access + restart) / browser import (Touch ID) / Mac password row or prompt.
    expect(window.document.querySelector('[data-atum-ask="folders"], [data-atum-ask="messages"], [data-atum-ask="browser"]')).toBeNull()
    expect(window.document.querySelector('[data-atum-first-run-row="mac-reach"]')).toBeNull()
    await waitFor(() => expect($firstRunListOpen.get()).toBe(true))
    expect(ssh.mock.calls.every(([action]) => action === 'status')).toBe(true)
    expect(set).not.toHaveBeenCalledWith('folders', true)
    expect(set).not.toHaveBeenCalledWith('messages', true)
    expect(bridge.permissions.request).not.toHaveBeenCalled()
    expect(bridge.permissions.openSettings).not.toHaveBeenCalled()
    expect(bridge.permissions.relaunch).not.toHaveBeenCalled()
    expect(bridge.folderAccess.request).not.toHaveBeenCalled()
    expect(browserImport.run).not.toHaveBeenCalled()
  })

  it('Connect Google opens Google’s own sign-in once; the row says to finish in the browser', async () => {
    const { connect } = minuteOne({ google: { status: { available: true, accountState: 'disconnected', sources: [] } } })

    await connectUnderNote()
    await waitFor(() => expect(connect).toHaveBeenCalledOnce())
    expect(await screen.findByRole('button', { name: 'Finish in your browser' })).toBeTruthy()
  })

  it('Not now answers the row once, declines learning with nothing connected, and releases held notices', async () => {
    const { bridge } = minuteOne()

    fireEvent.click(await screen.findByRole('button', { name: 'Not now' }))
    await waitFor(() => expect(bridge.firstRun.decline).toHaveBeenCalledOnce())
    expect($firstRunAsk.get().phase).toBe('later')
    expect(screen.queryByRole('button', { name: 'Connect Google' })).toBeNull()
    await waitFor(() => expect($firstRunListOpen.get()).toBe(false))
    expect(firstRunHoldsNotices({ firstRunHere: false, listOpen: $firstRunListOpen.get(), askOpen: firstRunAskOpen($firstRunAsk.get()) })).toBe(false)
    act(() => resetFirstRunAsk())
  })
})

describe('the plan step of the first chat', () => {
  const words = connectionsCopy('en')
  const step = () => window.document.querySelector<HTMLElement>('[data-atum-first-run-plans]')
  const cta = () => screen.queryByRole('button', { name: 'Connect an AI plan' })

  function draw(work: Record<string, unknown> = {}, connect = vi.fn(), locale: 'en' | 'vi' = 'en') {
    window.atumMatrix = { work } as unknown as typeof window.atumMatrix
    render(<I18nProvider initialLocale={locale}><FirstRunConnections connect={connect} learningOffered presentation="ask" /></I18nProvider>)

    return connect
  }

  afterEach(() => {
    Reflect.deleteProperty(window, 'atumMatrix')
  })

  it('says a ready plan is ready and where, and asks for nothing more', () => {
    $work.set({ view: 'ready', protons: 'ok' })
    $accountConnections.set(ACCOUNT_CONNECTIONS_FIXTURE)
    draw()

    expect(step()!.textContent).toContain('ChatGPT · Ready on this Mac · no Protons used')
    expect(step()!.textContent).toContain('Claude · Last seen on Mac mini')
    expect(within(step()!).queryByRole('button')).toBeNull()
  })

  it('offers a client that is here but signed out its own sign-in, without another consent', () => {
    $work.set({ view: 'ready', protons: 'ok' })
    $firstRunLabels.set({ claude: { state: 'signed_out' }, codex: { state: 'not_installed' } })
    const connect = draw()

    expect(step()!.textContent).toContain('Claude · Installed on this Mac · sign in to connect')
    expect(step()!.textContent).not.toContain('ChatGPT')
    fireEvent.click(within(step()!).getByRole('button', { name: 'Sign in' }))
    expect(connect).toHaveBeenCalledExactlyOnceWith({ plan: 'claude', mode: 'connect' })
    expect(cta()).toBeTruthy()
  })

  it('renews an expired sign-in instead of starting over', () => {
    $work.set({ view: 'ready', protons: 'ok' })
    $accountConnections.set({
      ...ACCOUNT_CONNECTIONS_FIXTURE,
      connections: ACCOUNT_CONNECTIONS_FIXTURE.connections.map(row => row.id === 'claude' ? { ...row, status: 'needs_attention' as const } : row)
    })
    const connect = draw()

    expect(step()!.textContent).toContain('Claude · Sign in again to keep using')
    fireEvent.click(within(step()!).getByRole('button', { name: 'Sign in again' }))
    expect(connect).toHaveBeenCalledExactlyOnceWith({ plan: 'claude', mode: 'connect', reconnect: true })
  })

  it('says it is still checking while Work reads the plans, and never that there is none', () => {
    $work.set({ view: 'starting', protons: 'ok', plansReady: false })
    draw()

    expect(step()!.textContent).toContain(words.localPlans.checkingAvailability)
    expect(step()!.textContent).not.toContain('Not connected')
  })

  it('says a failed read failed, and Try again reads both again', async () => {
    $work.set({ view: 'ready', protons: 'ok' })
    const readConnections = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(ACCOUNT_CONNECTIONS_FIXTURE)
    const readPlanLabels = vi.fn(async () => ({}))
    draw({ readConnections, readPlanLabels })

    expect(await screen.findByText('Couldn’t check your subscription.')).toBeTruthy()
    expect(cta()).toBeTruthy()
    fireEvent.click(within(step()!).getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(step()!.textContent).toContain('ChatGPT · Ready on this Mac'))
    expect(readPlanLabels).toHaveBeenCalledOnce()
    expect(screen.queryByText('Couldn’t check your subscription.')).toBeNull()
  })

  it.each([
    ['off', 'en', 'Turn on Work in Devices & Macs first.', 'Open Devices & Macs'],
    ['unavailable', 'vi', 'Chưa mở được Work lúc này.', 'Mở Thiết bị & Mac']
  ] as const)('with Work %s it says so and opens its switch', (view, locale, line, button) => {
    $work.set({ view, protons: 'ok' })
    draw({}, vi.fn(), locale)

    expect(step()!.textContent).toContain(line)
    fireEvent.click(within(step()!).getByRole('button', { name: button }))
    expect($matrixSettingsRequest.get()?.pane).toBe('workOnThisMac')
  })

  it('keeps an open sign-in visible for someone who came back early, with no second way in', () => {
    $work.set({ view: 'ready', protons: 'ok' })
    $accountConnectProgress.set({ plan: 'claude', phase: 'signing_in' })
    draw()

    expect(step()!.textContent).toContain('Finish signing in to Claude in your browser…')
    expect(cta()).toBeNull()
  })

  it('draws nothing where there is no Work and no plan', () => {
    draw()
    expect(step()).toBeNull()
  })
})

describe('the first chat’s Google step', () => {
  const view: MatrixAgentSourcesView = {
    gates: { google: false, folders: false, messages: false, browser: false, location: false, team_spaces: false },
    macs: [], sources: [{ kind: 'google.mail', optOutGate: 'google', grantable: true, status: 'not_connected', availability: 'not_configured' }]
  }

  const disconnected = { status: { available: true, accountState: 'disconnected' as const, sources: [] } }

  const on = { ...view, gates: { ...view.gates, google: true } }
  const set = vi.fn(async () => on)

  function draw(read: () => Promise<MatrixAgentSourcesView>, connect = vi.fn(), status = vi.fn(async (): Promise<MatrixGoogleConnectionResult> => disconnected)) {
    render(<I18nProvider initialLocale="en"><FirstRunConnections
      bridge={{ agentSources: { read, set },
        googleConnections: { connect, status, disconnect: vi.fn(), setSourcePreferences: vi.fn() } }}
      googleAssistant={{ state: 'connect' }} learningOffered presentation="ask" /></I18nProvider>)

    return status
  }

  const account = (overrides: Partial<MatrixGoogleConnectionStatus> = {}): MatrixGoogleConnectionResult =>
    ({ status: { available: true, accountState: 'ready', sources: [], ...overrides } })

  beforeEach(() => {
    resetFirstRunAsk()
    set.mockClear()
    $matrixSettingsRequest.set(null)
  })

  it.each([
    ['Shared: Gmail, Calendar, Google Drive', { gmail: 'granted', calendar: 'granted', drive: 'granted' }],
    ['Shared: Gmail · Not shared: Calendar, Google Drive', { gmail: 'granted', calendar: 'not_granted', drive: 'not_granted' }]
  ] as const)('once connected, names only what the account confirmed: %s', async (line, accountCapabilities) => {
    draw(async () => view, vi.fn(async () => account({ accountCapabilities })))
    await connectUnderNote()

    expect(await screen.findByText('Google · Connected')).toBeTruthy()
    expect(screen.getByText(line)).toBeTruthy()
    expect(screen.queryByText('Gmail, Calendar and Drive')).toBeNull()
  })

  it('says in one sentence that the shared services are unconfirmed', async () => {
    draw(async () => view, vi.fn(async () => account()))
    await connectUnderNote()

    expect(await screen.findByText('Google · Connected — couldn’t confirm which Google services are shared.')).toBeTruthy()
    expect(screen.getAllByText(/Connected/)).toHaveLength(1)
  })

  it.each([
    ['No Google services are shared yet.', { accountCapabilities: { gmail: 'not_granted', calendar: 'not_granted', drive: 'not_granted' } }],
    ['Couldn’t confirm that Google disconnected. Try Disconnect again.', { accountState: 'attention', accountReason: 'revocation_unknown' }]
  ] as const)('“%s” never counts as connected and is settled in Settings', async (line, overrides) => {
    const connect = vi.fn()
    draw(async () => view, connect, vi.fn(async () => account(overrides)))

    expect(await screen.findByText(line)).toBeTruthy()
    expect(set).not.toHaveBeenCalledWith('google', true)
    fireEvent.click(screen.getByRole('button', { name: 'Open Settings' }))
    expect($matrixSettingsRequest.get()?.pane).toBe('google')
    expect(connect).not.toHaveBeenCalled()
  })

  it('withdraws an old full grant on focus, including after read-only setup is turned off', async () => {
    const status = vi.fn().mockResolvedValue(account({
      accountProfile: 'atum.google-connection/3', accountReadOnlyConnectEnabled: false, accountRevision: 4,
      accountAccessMode: 'full', accountCapabilities: { gmail: 'granted', calendar: 'granted', drive: 'granted' }
    }))
    draw(async () => on, vi.fn(), status)
    await screen.findByText('Google · Connected')
    status.mockResolvedValue(account({ accountState: 'disconnected', accountProfile: 'atum.google-connection/3',
      accountReadOnlyConnectEnabled: false, accountRevision: 5 }))
    await act(async () => { fireEvent.focus(window) })
    expect(screen.queryByText('Google · Connected')).toBeNull()
    expect(screen.queryByText(/Shared: Gmail/)).toBeNull()
  })

  it('waits for a legacy renewal to land after returning to an unchanged attention status', async () => {
    const attention = account({ accountState: 'attention', accountReason: 'provider_unavailable', accountRevision: 4 })
    const status = vi.fn().mockResolvedValueOnce(attention).mockResolvedValueOnce(attention)
      .mockResolvedValue(account({ accountRevision: 5, accountCapabilities: { gmail: 'granted', calendar: 'granted', drive: 'granted' } }))
    draw(async () => view, vi.fn(async () => attention), status)
    fireEvent.click(await screen.findByRole('button', { name: 'Reconnect Google' }))
    await act(async () => { fireEvent.blur(window); fireEvent.focus(window) })
    expect(await screen.findByText('Google · Connected')).toBeTruthy()
    expect(set).toHaveBeenCalledExactlyOnceWith('google', true)
  })

  it('says services can be chosen only for this Mac’s own sign-in', async () => {
    draw(async () => view, vi.fn(), vi.fn(async () => ({ status: { available: true, sources: [] } })))
    expect(await screen.findByText(/tick only Gmail/)).toBeTruthy()

    cleanup()
    const status = draw(async () => view)
    await waitFor(() => expect(status).toHaveBeenCalled())
    expect(await screen.findByRole('button', { name: 'Connect Google' })).toBeTruthy()
    expect(screen.queryByText(/tick only/)).toBeNull()
  })

  it('a Google read that fails says so, and Try again reads it once more', async () => {
    const status = draw(async () => view, vi.fn(), vi.fn()
      .mockRejectedValueOnce(new Error('private detail'))
      .mockResolvedValue(account({ accountState: 'attention' })))

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(await screen.findByText('Reconnect Google to keep using Gmail, Calendar and Google Drive.')).toBeTruthy()
    expect(status).toHaveBeenCalledTimes(2)
    expect(screen.queryByText('Couldn’t finish that. Try again.')).toBeNull()
  })

  it('a refused sign-in stays said when the window comes back, and never shows on the next account', async () => {
    bindFirstRunAccount('@first:test')
    const line = 'Google access wasn’t allowed. Nothing was connected.'
    const status = draw(async () => view, vi.fn(async () => ({ status: null, error: 'denied' as const })))
    await connectUnderNote()
    expect(await screen.findByText(line)).toBeTruthy()

    const before = status.mock.calls.length
    await act(async () => { fireEvent.focus(window) })
    expect(status.mock.calls.length).toBeGreaterThan(before)
    expect(screen.getByText(line)).toBeTruthy()

    act(() => bindFirstRunAccount('@second:test'))
    expect(await screen.findByRole('button', { name: 'Connect Google' })).toBeTruthy()
    expect(screen.queryByText(line)).toBeNull()
  })

  it.each([
    ['denied', 'Google access wasn’t allowed. Nothing was connected.'],
    ['cancelled', 'Google connection was cancelled.'],
    ['network', 'Couldn’t update your Google connection. Try again.']
  ] as const)('says %s, and Connect Google stays', async (error, line) => {
    draw(async () => view, vi.fn(async () => ({ status: null, error })))

    expect(await screen.findByText('If Google says this app isn’t verified, go back.')).toBeTruthy()
    await connectUnderNote()
    expect(await screen.findByText(line)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Connect Google' })).toHaveProperty('disabled', false)
    expect(screen.getByRole('button', { name: 'Not now' })).toBeTruthy()
  })

  describe('when its Connect closes the welcome', () => {
    /** The card under the welcome, then the same row in the transcript: starting first learning swaps one for the other. */
    function WelcomeThenTranscript({ status }: { status: () => Promise<MatrixGoogleConnectionResult> }) {
      const [open, setOpen] = useState(true)
      const [bridge] = useState(() => ({
        agentSources: { read: async () => (set.mock.calls.length ? on : view), set },
        firstRun: { start: vi.fn(async () => setOpen(false)) },
        googleConnections: { connect: vi.fn(async () => account({ accountState: 'disconnected' })), status, disconnect: vi.fn(), setSourcePreferences: vi.fn() }
      }))

      return (
        <I18nProvider initialLocale="en">
          <FirstRunConnections bridge={bridge as never} googleAssistant={{ state: 'connect' }} key={open ? 'card' : 'transcript'}
            learningOffered={open} presentation="ask" />
        </I18nProvider>
      )
    }

    /** Connects, and leaves the transcript row waiting on its own read of the account. */
    async function connectAndReturn() {
      const granted = account({ accountRevision: 5, accountCapabilities: { gmail: 'granted', calendar: 'not_granted', drive: 'not_granted' } })
      const pending: Array<(value: MatrixGoogleConnectionResult) => void> = []
      const status = vi.fn(async (): Promise<MatrixGoogleConnectionResult> => disconnected)
      const drawn = new Set<string | null>()
      const watch = new MutationObserver(() => document.querySelectorAll('[data-atum-first-run-connections]').forEach(node => drawn.add(node.getAttribute('data-atum-first-run-connections'))))
      watch.observe(document.body, { childList: true, subtree: true })
      render(<WelcomeThenTranscript status={status} />)
      await connectUnderNote()
      await screen.findByRole('button', { name: 'Finish in your browser' })
      status.mockResolvedValueOnce(granted).mockImplementation(() => new Promise(resolve => { pending.push(resolve) }))
      await act(async () => { fireEvent.blur(window); fireEvent.focus(window) })
      await waitFor(() => expect(pending.length).toBeGreaterThan(0))
      await act(async () => undefined)

      return { answer: (value: MatrixGoogleConnectionResult) => act(async () => pending.splice(0).forEach(resolve => resolve(value))), drawn, granted, watch }
    }

    it('stays the one answered row, never the full list, before the account is read again', async () => {
      const { answer, drawn, granted, watch } = await connectAndReturn()

      expect(screen.getByText('Google · Connected')).toBeTruthy()
      expect(screen.queryByRole('button', { name: 'Connect Google' })).toBeNull()
      await answer(granted)
      expect(screen.getByText('Shared: Gmail · Not shared: Calendar, Google Drive')).toBeTruthy()
      watch.disconnect()
      expect([...drawn]).toEqual(['ask'])
    })

    it('asks again when that read says the connection is gone', async () => {
      const { answer, watch } = await connectAndReturn()

      await answer(account({ accountState: 'disconnected', accountRevision: 6 }))
      watch.disconnect()
      expect(screen.queryByText('Google · Connected')).toBeNull()
      expect(screen.getByRole('button', { name: 'Connect Google' })).toBeTruthy()
    })

    function revisit(enabled: boolean, status: () => Promise<MatrixGoogleConnectionResult>) {
      cleanup()
      render(<I18nProvider initialLocale="en"><FirstRunConnections
        bridge={{ agentSources: { read: async () => enabled ? on : view, set },
          googleConnections: { connect: vi.fn(), status, disconnect: vi.fn(), setSourcePreferences: vi.fn() } }}
        googleAssistant={{ state: 'connect' }} presentation="ask" /></I18nProvider>)
    }

    it('keeps Not now when the account withdrew access and the chat asks again', async () => {
      const { answer, watch } = await connectAndReturn()
      await answer(account({ accountState: 'disconnected', accountRevision: 6 }))
      watch.disconnect()
      fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
      const status = vi.fn(async () => disconnected)
      revisit(true, status)
      await waitFor(() => expect(status).toHaveBeenCalled())
      expect(screen.queryByRole('button', { name: 'Connect Google' })).toBeNull()
      expect(screen.queryByText('Google · Connected')).toBeNull()
      expect(set).toHaveBeenCalledOnce()
    })

    it.each([
      { enabled: true, withdrawn: true },
      { enabled: false, withdrawn: true },
      { enabled: false, withdrawn: false }
    ])('a past grant cannot confirm or enable Google offline (switch on: $enabled, withdrawn: $withdrawn)', async ({ enabled, withdrawn }) => {
      const { answer, granted, watch } = await connectAndReturn()
      await answer(withdrawn ? account({ accountState: 'disconnected', accountRevision: 6 }) : granted)
      watch.disconnect()
      const offline = vi.fn(async () => ({ status: null, error: 'network' as const }))
      revisit(enabled, offline)

      await screen.findByRole('button', { name: 'Try again' })
      expect(screen.queryByText('Google · Connected')).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Connect Google' }))
      await act(async () => undefined)
      expect(set).toHaveBeenCalledOnce()
      expect(offline).toHaveBeenCalledTimes(2)
    })
  })

  describe('on an account that offers read-only access', () => {
    const readOnly = (overrides: Partial<MatrixGoogleConnectionStatus> = {}) => account({
      accountProfile: 'atum.google-connection/3', accountReadOnlyConnectEnabled: true, accountRevision: 4, accountAccessMode: 'read_only',
      accountCapabilities: { gmail: 'granted', calendar: 'not_granted', drive: 'not_granted' }, ...overrides
    })

    const off = (overrides: Partial<MatrixGoogleConnectionStatus> = {}) =>
      readOnly({ accountState: 'disconnected', accountCapabilities: undefined, accountAccessMode: undefined, ...overrides })

    function offer(
      status: ReturnType<typeof vi.fn<() => Promise<MatrixGoogleConnectionResult>>>,
      connectReadOnly = vi.fn(async (): Promise<MatrixGoogleConnectionResult> => off()),
      presentation: 'ask' | 'list' = 'ask'
    ) {
      const connect = vi.fn(async (): Promise<MatrixGoogleConnectionResult> => ({ status: null, error: 'unavailable' }))
      render(<I18nProvider initialLocale="en"><FirstRunConnections
        bridge={{ agentSources: { read: async () => view, set },
          googleConnections: { connect, connectReadOnly, status, disconnect: vi.fn(), setSourcePreferences: vi.fn() } }}
        googleAssistant={{ state: 'connect' }} learningOffered={presentation === 'ask'} presentation={presentation} /></I18nProvider>)

      return { connect, connectReadOnly }
    }

    const reads = (first: MatrixGoogleConnectionResult) => vi.fn(async () => first)
    const box = (name: RegExp) => screen.getByRole('checkbox', { name })
    const ticks = () => screen.getAllByRole('checkbox').map(item => item.getAttribute('aria-checked'))
    const NONE = ['false', 'false', 'false']
    const continueButton = () => screen.findByRole('button', { name: 'Continue with Google' })

    it('asks which services with none ticked, and is Connected only once the account confirms them', async () => {
      const status = reads(off())
      const { connect, connectReadOnly } = offer(status)
      expect(await continueButton()).toHaveProperty('disabled', true)
      expect(ticks()).toEqual(NONE)
      expect(screen.queryByRole('button', { name: 'Connect Google' })).toBeNull()
      expect(screen.getByRole('button', { name: 'Not now' })).toBeTruthy()

      fireEvent.click(box(/Gmail/))
      fireEvent.click(await continueButton())
      expect(connectReadOnly).toHaveBeenCalledExactlyOnceWith({ services: ['gmail'], expectedRevision: 4 })
      expect(await screen.findByRole('button', { name: en.finishInBrowser })).toHaveProperty('disabled', true)
      expect(screen.queryByText(/Connected|Verified/)).toBeNull()

      status.mockResolvedValue(readOnly({ accountRevision: 5 }))
      await act(async () => { fireEvent.blur(window); fireEvent.focus(window) })
      expect(await screen.findByText('Google · Connected')).toBeTruthy()
      expect(screen.getByText('Verified read-only: Gmail · Not shared: Calendar, Google Drive')).toBeTruthy()
      expect(set).toHaveBeenCalledWith('google', true)
      expect(connect).not.toHaveBeenCalled()

      // The same step changes the services, again from none ticked; the old line stands until a newer revision.
      connectReadOnly.mockResolvedValue(readOnly({ accountRevision: 5 }))
      fireEvent.click(screen.getByRole('button', { name: 'Change Google services' }))
      expect(ticks()).toEqual(NONE)
      expect(document.activeElement).toBe(box(/Gmail/))
      fireEvent.click(box(/Drive/))
      fireEvent.click(await continueButton())
      expect(connectReadOnly).toHaveBeenLastCalledWith({ services: ['drive'], expectedRevision: 5 })
      status.mockResolvedValue(readOnly({ accountRevision: 6, accountCapabilities: { gmail: 'not_granted', calendar: 'not_granted', drive: 'granted' } }))
      await screen.findByRole('button', { name: en.finishInBrowser })
      await act(async () => { fireEvent.blur(window); fireEvent.focus(window) })
      expect(await screen.findByText('Verified read-only: Google Drive · Not shared: Gmail, Calendar')).toBeTruthy()
      expect(screen.queryByRole('checkbox')).toBeNull()
      expect(set).toHaveBeenCalledExactlyOnceWith('google', true)
    })

    it.each([
      ['denied', 'Google access wasn’t allowed. Nothing was connected.'],
      ['cancelled', 'Google connection was cancelled.'],
      ['network', 'Couldn’t update your Google connection. Try again.']
    ] as const)('%s keeps the services on screen to try again', async (error, line) => {
      offer(reads(off()), vi.fn(async () => ({ status: null, error })))
      await continueButton()
      fireEvent.click(box(/Calendar/))
      fireEvent.click(await continueButton())
      expect(await screen.findByText(line)).toBeTruthy()
      expect(ticks()).toEqual(['false', 'true', 'false'])
      expect(await continueButton()).toHaveProperty('disabled', false)
    })

    it('a connection that changed elsewhere is read again before anything is sent', async () => {
      const status = reads(off())
      const { connectReadOnly } = offer(status, vi.fn(async () => ({ status: null, error: 'conflict' as const })))
      await continueButton()
      fireEvent.click(box(/Calendar/))
      fireEvent.click(await continueButton())
      expect(await screen.findByText('Your Google connection changed. Refresh and try again.')).toBeTruthy()
      expect(screen.queryByRole('button', { name: 'Continue with Google' })).toBeNull()

      status.mockResolvedValue(off({ accountRevision: 7 }))
      fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
      await continueButton()
      expect(screen.queryByText(/connection changed/)).toBeNull()
      expect(ticks()).toEqual(NONE)
      fireEvent.click(box(/Gmail/))
      fireEvent.click(await continueButton())
      expect(connectReadOnly).toHaveBeenLastCalledWith({ services: ['gmail'], expectedRevision: 7 })
    })

    it('a Connect pressed before the account is read opens nothing and shows the services', async () => {
      const pending: Array<(value: MatrixGoogleConnectionResult) => void> = []
      const status = vi.fn(() => new Promise<MatrixGoogleConnectionResult>(resolve => { pending.push(resolve) }))
      offer(status)
      fireEvent.click(await screen.findByRole('button', { name: 'Connect Google' }))
      await waitFor(() => expect(pending).toHaveLength(2))
      await act(async () => pending.forEach(resolve => resolve(off())))
      expect(await continueButton()).toHaveProperty('disabled', true)
      expect(screen.queryByText(/aren’t available/)).toBeNull()
    })

    it('full access says to disconnect first, and is settled in Settings', async () => {
      const { connect, connectReadOnly } = offer(reads(readOnly({ accountState: 'attention', accountAccessMode: 'full' })))
      expect(await screen.findByText(/^Full Google access is active/)).toBeTruthy()
      expect(screen.queryByRole('checkbox')).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Open Settings' }))
      expect($matrixSettingsRequest.get()?.pane).toBe('google')
      expect(connect).not.toHaveBeenCalled()
      expect(connectReadOnly).not.toHaveBeenCalled()
    })

    it('is not asked for at all while connecting is off, so other notices do not wait on it', async () => {
      offer(reads(off({ accountReadOnlyConnectEnabled: false })))
      await waitFor(() => expect(screen.queryByRole('button', { name: 'Connect Google' })).toBeNull())
      await waitFor(() => expect($firstRunAsk.get().phase).toBe('done'))
      expect(screen.queryByRole('checkbox')).toBeNull()
    })

    it('a connection withdrawn elsewhere stops reading Connected and asks for services again', async () => {
      const status = reads(readOnly())
      offer(status)
      expect(await screen.findByText('Google · Connected')).toBeTruthy()
      status.mockResolvedValue(off({ accountRevision: 8 }))
      await act(async () => { fireEvent.focus(window) })
      expect(await continueButton()).toBeTruthy()
      expect(screen.queryByText(/Connected|Verified/)).toBeNull()
    })

    it('opens the same step under the list’s Google row, and Cancel puts it away', async () => {
      const status = reads(off())
      const { connect } = offer(status, undefined, 'list')
      const row = (await screen.findByText('Google', { exact: true })).closest('li')!
      await waitFor(() => expect(status).toHaveBeenCalled())
      await act(async () => undefined)
      expect(screen.queryByRole('checkbox')).toBeNull()

      fireEvent.click(within(row).getByRole('button', { name: 'Connect' }))
      expect(ticks()).toEqual(NONE)
      expect(document.activeElement).toBe(box(/Gmail/))
      expect(within(row).queryByRole('button')).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      expect(screen.queryByRole('checkbox')).toBeNull()
      expect(within(row).getByRole('button', { name: 'Connect' })).toBeTruthy()
      expect(connect).not.toHaveBeenCalled()
    })
  })

  describe('on an account that grants broad access', () => {
    function offer(
      status: () => Promise<MatrixGoogleConnectionResult>,
      { locale = 'en', presentation = 'ask' }: { locale?: 'en' | 'vi' | 'ja' | 'zh' | 'zh-hant'; presentation?: 'ask' | 'list' } = {}
    ) {
      const connect = vi.fn(async (): Promise<MatrixGoogleConnectionResult> => disconnected)
      render(<I18nProvider initialLocale={locale}><FirstRunConnections
        bridge={{ agentSources: { read: async () => view, set },
          googleConnections: { connect, status, disconnect: vi.fn(), setSourcePreferences: vi.fn() } }}
        googleAssistant={{ state: 'connect' }} learningOffered={presentation === 'ask'} presentation={presentation} /></I18nProvider>)

      return connect
    }

    /** The Connect a person can press before the account is read. */
    const EARLY = { ask: '[data-atum-first-run-google]', list: '[data-atum-ask="google"] button' }

    /** Every status read waits for `answer`. */
    function slow() {
      const waiting: Array<(value: MatrixGoogleConnectionResult) => void> = []

      return {
        status: () => new Promise<MatrixGoogleConnectionResult>(resolve => { waiting.push(resolve) }),
        answer: (value: MatrixGoogleConnectionResult) => act(async () => waiting.forEach(resolve => resolve(value)))
      }
    }

    it.each(['en', 'vi', 'ja', 'zh', 'zh-hant'] as const)('says what connecting grants above the button that opens Google (%s)', async locale => {
      const connect = offer(async () => disconnected, { locale })
      expect(await screen.findByText(matrixGoogleBoundaryText(locale, 'googleBoundary.legacyFull.note'))).toBe(legacyNote())
      expect(screen.getByText(matrixGoogleBoundaryText(locale, 'googleBoundary.disclosureWarning'))).toBeTruthy()
      expect(connect).not.toHaveBeenCalled()
      await connectUnderNote()
      expect(connect).toHaveBeenCalledOnce()
    })

    it.each(['ask', 'list'] as const)('presses before the account is read open nothing; what it grants comes first (%s)', async presentation => {
      const { answer, status } = slow()
      const connect = offer(status, { presentation })
      const early = presentation === 'ask'
        ? await screen.findByRole('button', { name: 'Connect Google' })
        : within((await screen.findByText('Google', { exact: true })).closest('li')!).getByRole('button', { name: 'Connect' })
      fireEvent.click(early)
      fireEvent.click(early)
      await act(async () => undefined)
      expect(connect).not.toHaveBeenCalled()

      await answer(disconnected)
      expect(connect).not.toHaveBeenCalled()
      // Reading starts at the note, so a held or repeated key presses nothing.
      expect(document.activeElement).toBe(legacyNote())
      await connectUnderNote()
      expect(connect).toHaveBeenCalledOnce()
    })

    it.each(['en', 'vi', 'ja', 'zh', 'zh-hant'] as const)('an early press says it is checking, and names the browser only once Google opens (%s)', async locale => {
      const checking = matrixGoogleBoundaryText(locale, 'syncPill.label.checking')
      const { finishInBrowser } = firstRunConnectionsCopy(locale)

      for (const presentation of ['ask', 'list'] as const) {
        const { answer, status } = slow()
        const connect = offer(status, { locale, presentation })
        connect.mockReturnValue(new Promise(() => undefined))
        await waitFor(() => expect(document.querySelector(EARLY[presentation])).toBeTruthy())
        fireEvent.click(document.querySelector(EARLY[presentation])!)

        // Nothing is open yet, so nothing sends the person to the browser, and there is nothing to press twice.
        const busy = () => presentation === 'ask'
          ? screen.getByRole('button', { name: checking })
          : screen.getByRole('status', { name: checking })
        expect(busy()).toBeTruthy()
        expect(document.querySelector(`${EARLY[presentation]}:not(:disabled)`)).toBeNull()
        expect(screen.queryByText(finishInBrowser)).toBeNull()
        expect(screen.queryByLabelText(finishInBrowser)).toBeNull()
        expect(connect).not.toHaveBeenCalled()

        await answer(disconnected)
        expect(screen.queryByText(checking)).toBeNull()
        expect(screen.queryByLabelText(checking)).toBeNull()
        await connectUnderNote()
        expect(connect).toHaveBeenCalledOnce()
        expect(screen.getByRole('button', { name: finishInBrowser })).toHaveProperty('disabled', true)
        expect(screen.queryByText(checking)).toBeNull()
        cleanup()
      }
    })

    it.each([['ask', 'Not now'], ['list', 'Skip the rest']] as const)('putting Google away while it is checking stays put when the read lands (%s)', async (presentation, away) => {
      const { answer, status } = slow()
      const connect = offer(status, { presentation })
      await waitFor(() => expect(document.querySelector(EARLY[presentation])).toBeTruthy())
      fireEvent.click(document.querySelector(EARLY[presentation])!)
      fireEvent.click(screen.getByRole('button', { name: away }))
      expect(screen.queryByText('Checking…')).toBeNull()
      expect(screen.queryByLabelText('Checking…')).toBeNull()

      const off = account({ accountState: 'disconnected', accountProfile: 'atum.google-connection/3', accountReadOnlyConnectEnabled: false, accountRevision: 1 })
      await answer(off)
      await act(async () => { fireEvent.blur(window); fireEvent.focus(window) })
      await answer(off)
      expect(legacyNote()).toBeNull()
      expect(screen.queryByText(/^Connecting Google is turned off/)).toBeNull()
      expect(connect).not.toHaveBeenCalled()
      expect(set).not.toHaveBeenCalled()
    })

    it('a press whose read fails opens nothing and can be tried again', async () => {
      const connect = offer(async () => { throw new Error('offline') })
      fireEvent.click(await screen.findByRole('button', { name: 'Connect Google' }))
      expect(await screen.findByText('Couldn’t update your Google connection. Try again.')).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Connect Google' })).toHaveProperty('disabled', false)
      expect(connect).not.toHaveBeenCalled()
    })

    it('an early press on an account that is already connected just turns it on', async () => {
      const { answer, status } = slow()
      const connect = offer(status)
      fireEvent.click(await screen.findByRole('button', { name: 'Connect Google' }))
      await answer(account({ accountCapabilities: { gmail: 'granted', calendar: 'granted', drive: 'granted' } }))
      expect(await screen.findByText('Google · Connected')).toBeTruthy()
      expect(legacyNote()).toBeNull()
      expect(connect).not.toHaveBeenCalled()
    })

    it('an early press goes straight on only for this Mac’s own sign-in', async () => {
      const { answer, status } = slow()
      const connect = offer(status)
      fireEvent.click(await screen.findByRole('button', { name: 'Connect Google' }))
      await answer({ status: { available: true, sources: [] } })
      await waitFor(() => expect(connect).toHaveBeenCalledOnce())
      expect(legacyNote()).toBeNull()
    })

    it('an early press says so when the account has connecting turned off', async () => {
      const { answer, status } = slow()
      const connect = offer(status)
      fireEvent.click(await screen.findByRole('button', { name: 'Connect Google' }))
      await answer(account({ accountState: 'disconnected', accountProfile: 'atum.google-connection/3', accountReadOnlyConnectEnabled: false, accountRevision: 1 }))
      expect(await screen.findByText(/^Connecting Google is turned off/)).toBeTruthy()
      expect(screen.queryByRole('button', { name: 'Connect Google' })).toBeNull()
      expect(connect).not.toHaveBeenCalled()
    })

    it('a returning connection to renew says it again above Reconnect', async () => {
      const connect = offer(async () => account({ accountState: 'attention' }))
      const button = await screen.findByRole('button', { name: 'Reconnect Google' })
      expect(button.getAttribute('aria-describedby')).toBe(legacyNote()!.id)
      await connectUnderNote()
      expect(connect).toHaveBeenCalledOnce()
    })

    it('the list opens the step first, and Cancel or Skip the rest puts it away', async () => {
      const status = vi.fn(async (): Promise<MatrixGoogleConnectionResult> => disconnected)
      const connect = offer(status, { presentation: 'list' })
      const row = within((await screen.findByText('Google', { exact: true })).closest('li')!)
      await waitFor(() => expect(status).toHaveBeenCalled())
      await act(async () => undefined)
      fireEvent.click(row.getByRole('button', { name: 'Connect' }))
      expect(legacyNote()).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      expect(legacyNote()).toBeNull()
      fireEvent.click(row.getByRole('button', { name: 'Connect' }))
      fireEvent.click(screen.getByRole('button', { name: 'Skip the rest' }))
      expect(legacyNote()).toBeNull()
      expect(connect).not.toHaveBeenCalled()
    })
  })

  it('a failed read says so; Try again brings Connect Google back, and only then the cloud line', async () => {
    const read = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(view)
    draw(read)

    expect(await screen.findByText('Couldn’t finish that. Try again.')).toBeTruthy()
    expect(screen.queryByText('Atum reads these from the cloud.')).toBeNull()
    await waitFor(() => expect($firstRunAsk.get().phase).toBe('done'))
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    expect(await screen.findByRole('button', { name: 'Connect Google' })).toBeTruthy()
    expect(screen.getByText('Atum reads these from the cloud.')).toBeTruthy()
    expect(screen.queryByText('Couldn’t finish that. Try again.')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Connect Google' })).toBeNull())
  })
})

describe('the automatic pass', () => {
  const none = { foldersGranted: false, fullDisk: false, googleConnected: false }
  const all = { foldersGranted: true, fullDisk: true, googleConnected: true }

  it('connects only what macOS and the browser would not ask about', () => {
    for (const kind of ['location', 'teamSpaces'] as const) {
      expect(firstRunAutoConnectable({ kind, state: 'connect' }, none)).toBe(true)
    }

    for (const kind of ['folders', 'messages', 'google'] as const) {
      expect(firstRunAutoConnectable({ kind, state: 'connect' }, none)).toBe(false)
      expect(firstRunAutoConnectable({ kind, state: 'connect' }, all)).toBe(true)
    }

    expect(firstRunAutoConnectable({ kind: 'unknown', state: 'connect', status: 'ready' }, none)).toBe(true)
    expect(firstRunAutoConnectable({ kind: 'unknown', state: 'connect', status: 'not_connected' }, all)).toBe(false)
  })

  it('recovers a failed source read on focus and automatically enables only authorized rows', async () => {
    const initial: MatrixAgentSourcesView = {
      gates: { google: false, folders: false, messages: false, browser: false, location: false, team_spaces: false },
      macs: [],
      sources: [['google.mail', 'google'], ['mac.location', 'location'], ['mac.browser-history', 'browser']].map(
        ([kind, optOutGate]) => ({ kind, optOutGate, grantable: true, status: 'ready', availability: 'available' })
      )
    }
    const read = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(initial)
    const enable = vi.fn(async () => ({ ...initial, gates: { ...initial.gates, google: true, location: true } }))
    const set = vi.fn()
    render(<I18nProvider initialLocale="en">
      <FirstRunConnections bridge={{ agentSources: { read, enable, set } }} googleAssistant={{ state: 'ready' }}
        learningOffered presentation="ask" />
    </I18nProvider>)
    await waitFor(() => expect(read).toHaveBeenCalledOnce())
    expect(enable).not.toHaveBeenCalled()
    await waitFor(() => {
      fireEvent.focus(window)
      expect(enable).toHaveBeenCalledExactlyOnceWith(['google', 'location'])
    })
    expect(set).not.toHaveBeenCalled()
  })

  it('picks up late Google access after an in-flight Mac setup without repeating either choice', async () => {
    const initial: MatrixAgentSourcesView = {
      gates: { google: false, folders: false, messages: false, browser: false, location: false, team_spaces: false },
      macs: [],
      sources: [['google.mail', 'google'], ['mac.location', 'location']].map(([kind, optOutGate]) =>
        ({ kind, optOutGate, grantable: true, status: 'ready', availability: 'available' }))
    }
    let finishMac!: () => void
    const macPending = new Promise<void>(resolve => { finishMac = resolve })
    const set = vi.fn(async (gate: string) => {
      if (gate === 'location') {await macPending}
      return { ...initial, gates: { ...initial.gates, location: true, google: gate === 'google' } }
    })
    const bridge = { agentSources: { read: async () => initial, set } }
    const panel = (ready: boolean) => <I18nProvider initialLocale="en">
      <FirstRunConnections bridge={bridge} googleAssistant={ready ? { state: 'ready' } : undefined}
        learningOffered presentation="ask" />
    </I18nProvider>
    const view = render(panel(false))
    await waitFor(() => expect(set).toHaveBeenCalledExactlyOnceWith('location', true))
    view.rerender(panel(true))
    expect(set).toHaveBeenCalledTimes(1)
    await act(async () => { finishMac(); await macPending })
    await waitFor(() => expect(set.mock.calls).toEqual([['location', true], ['google', true]]))
    view.rerender(panel(false))
    view.rerender(panel(true))
    expect(set).toHaveBeenCalledTimes(2)
  })

  it('discards a Google confirmation returned after changing accounts', async () => {
    bindFirstRunAccount('@first:test')
    let finish!: () => void
    const browser = new Promise<void>(resolve => { finish = resolve })
    const connect = vi.fn(async () => {
      await browser
      return { status: { accountState: 'ready' as const, sources: [], available: true } }
    })
    const status = vi.fn(async () => ({ status: { accountState: 'disconnected' as const, sources: [], available: true } }))
    const set = vi.fn()
    const initial: MatrixAgentSourcesView = {
      gates: { google: false, folders: false, messages: false, browser: false, location: false, team_spaces: false },
      macs: [], sources: [{ kind: 'google.mail', optOutGate: 'google', grantable: true, status: 'not_connected', availability: 'not_configured' }]
    }
    render(<I18nProvider initialLocale="en"><FirstRunConnections
      bridge={{ agentSources: { read: async () => initial, set },
        googleConnections: { connect, status, disconnect: vi.fn(), setSourcePreferences: vi.fn() } }}
      googleAssistant={{ state: 'connect' }} /></I18nProvider>)
    const google = await screen.findByText('Google', { exact: true })
    await connectFromRow(within(google.closest('li')!), status)
    await waitFor(() => expect(connect).toHaveBeenCalledOnce())
    act(() => bindFirstRunAccount('@second:test'))
    await act(async () => { finish(); await browser })
    expect(set).not.toHaveBeenCalled()
  })

  it.each([[false, true], [true, true], [false, false]])('reconciles hosted Google after returning (early focus: %s, approved: %s)', async (early, approved) => {
    const initial: MatrixAgentSourcesView = {
      gates: { google: early, folders: false, messages: false, browser: false, location: false, team_spaces: false },
      macs: [], sources: [{ kind: 'google.mail', optOutGate: 'google', grantable: true, status: 'not_connected', availability: 'not_configured' }]
    }
    const set = vi.fn(async () => ({ ...initial, gates: { ...initial.gates, google: true } }))
    const disconnected = { status: { available: true, accountState: 'disconnected' as const, sources: [] } }
    let opened!: () => void
    const opening = new Promise<void>(resolve => { opened = resolve })
    const connect = vi.fn(async () => {
      await opening
      return disconnected
    })
    const status = vi.fn().mockResolvedValueOnce(disconnected).mockResolvedValue(approved
      ? { status: { available: true, accountState: 'ready', sources: [] } } : disconnected)
    render(<I18nProvider initialLocale="en"><FirstRunConnections
      bridge={{ agentSources: { read: async () => initial, set },
        googleConnections: { connect, status, disconnect: vi.fn(), setSourcePreferences: vi.fn() } }}
      googleAssistant={{ state: early ? 'unavailable' : 'connect' }} /></I18nProvider>)

    const google = await screen.findByText('Google', { exact: true })
    const row = within(google.closest('li')!)
    await connectFromRow(row, status)
    await waitFor(() => expect(connect).toHaveBeenCalledOnce())
    expect(set).not.toHaveBeenCalled()

    fireEvent.focus(window)
    expect(status).toHaveBeenCalledOnce()
    if (early) {
      fireEvent.blur(window)
      fireEvent.focus(window)
    }
    await act(async () => { opened() })
    if (!early) {
      expect(status).toHaveBeenCalledOnce()
      fireEvent.blur(window)
      fireEvent.focus(window)
    }

    if (approved) {
      await waitFor(() => expect(set).toHaveBeenCalledExactlyOnceWith('google', true))
      expect(await row.findByText('Connected')).toBeTruthy()
    } else {
      expect(await screen.findByRole('button', { name: 'Connect Google' })).toHaveProperty('disabled', false)
      expect(set).not.toHaveBeenCalled()
    }
    expect(status).toHaveBeenCalledTimes(2)
  })

  it('recognizes an existing hosted Google grant during the automatic pass without opening consent', async () => {
    const initial: MatrixAgentSourcesView = {
      gates: { google: false, folders: false, messages: false, browser: false, location: false, team_spaces: false },
      macs: [], sources: [{ kind: 'google.mail', optOutGate: 'google', grantable: true, status: 'not_connected', availability: 'not_configured' }]
    }
    const set = vi.fn(async () => ({ ...initial, gates: { ...initial.gates, google: true } }))
    const connect = vi.fn()
    const status = vi.fn(async () => ({ status: { available: true, accountState: 'ready' as const, sources: [] } }))
    render(<I18nProvider initialLocale="en"><FirstRunConnections
      bridge={{ agentSources: { read: async () => initial, set },
        googleConnections: { connect, status, disconnect: vi.fn(), setSourcePreferences: vi.fn() } }}
      googleAssistant={{ state: 'unavailable' }} learningOffered presentation="ask" /></I18nProvider>)

    await waitFor(() => expect(set).toHaveBeenCalledExactlyOnceWith('google', true))
    expect(connect).not.toHaveBeenCalled()
    expect(status).toHaveBeenCalledOnce()
  })

  it('finishes a hosted Google connection whose grant arrives after the first focus read', async () => {
    const initial: MatrixAgentSourcesView = {
      gates: { google: false, folders: false, messages: false, browser: false, location: false, team_spaces: false },
      macs: [], sources: [{ kind: 'google.mail', optOutGate: 'google', grantable: true, status: 'not_connected', availability: 'not_configured' }]
    }
    const disconnected = { status: { available: true, accountState: 'disconnected' as const, sources: [] } }
    const ready = { status: { available: true, accountState: 'ready' as const, sources: [] } }
    const connect = vi.fn(async () => disconnected)
    const status = vi.fn().mockResolvedValueOnce(disconnected).mockResolvedValueOnce(disconnected).mockResolvedValue(ready)
    const set = vi.fn(async () => ({ ...initial, gates: { ...initial.gates, google: true } }))
    render(<I18nProvider initialLocale="en"><FirstRunConnections
      bridge={{ agentSources: { read: async () => initial, set },
        googleConnections: { connect, status, disconnect: vi.fn(), setSourcePreferences: vi.fn() } }}
      googleAssistant={{ state: 'connect' }} /></I18nProvider>)
    const row = within((await screen.findByText('Google', { exact: true })).closest('li')!)

    await connectFromRow(row, status)
    await waitFor(() => expect(connect).toHaveBeenCalledOnce())
    fireEvent.blur(window)
    await act(async () => { fireEvent.focus(window) })

    expect(screen.getByRole('button', { name: 'Connect Google' })).toHaveProperty('disabled', false)
    expect(set).not.toHaveBeenCalled()
    await waitFor(() => expect(set).toHaveBeenCalledExactlyOnceWith('google', true))
    expect(status).toHaveBeenCalledTimes(3)
    expect(connect).toHaveBeenCalledOnce()
    expect(await row.findByText('Connected')).toBeTruthy()
  })

  it.each(['retry', 'switch account', 'close', 'skip'] as const)('discards an in-flight Google recheck on %s', async action => {
    bindFirstRunAccount('@first:test')
    const initial: MatrixAgentSourcesView = {
      gates: { google: false, folders: false, messages: false, browser: false, location: false, team_spaces: false },
      macs: [], sources: [{ kind: 'google.mail', optOutGate: 'google', grantable: true, status: 'not_connected', availability: 'not_configured' }]
    }
    const disconnected = { status: { available: true, accountState: 'disconnected' as const, sources: [] } }
    const ready = { status: { available: true, accountState: 'ready' as const, sources: [] } }
    let finish!: (result: typeof ready) => void
    const pending = new Promise<typeof ready>(resolve => {finish = resolve})
    const connect = vi.fn(async () => disconnected)
    const status = vi.fn().mockResolvedValueOnce(disconnected).mockResolvedValueOnce(disconnected).mockReturnValue(pending)
    const set = vi.fn(async () => ({ ...initial, gates: { ...initial.gates, google: true } }))
    const view = render(<I18nProvider initialLocale="en"><FirstRunConnections
      bridge={{ agentSources: { read: async () => initial, set },
        googleConnections: { connect, status, disconnect: vi.fn(), setSourcePreferences: vi.fn() } }}
      googleAssistant={{ state: 'connect' }} /></I18nProvider>)
    const row = within((await screen.findByText('Google', { exact: true })).closest('li')!)
    await connectFromRow(row, status)
    await waitFor(() => expect(connect).toHaveBeenCalledOnce())
    fireEvent.blur(window)
    await act(async () => { fireEvent.focus(window) })
    await waitFor(() => expect(status).toHaveBeenCalledTimes(3))

    if (action === 'retry') {
      await connectUnderNote()
      await waitFor(() => expect(connect).toHaveBeenCalledTimes(2))
    } else if (action === 'switch account') {
      act(() => bindFirstRunAccount('@second:test'))
    } else if (action === 'skip') {
      fireEvent.click(screen.getByRole('button', { name: 'Skip the rest' }))
    } else {
      view.unmount()
    }

    await act(async () => { finish(ready); await pending })
    expect(set).not.toHaveBeenCalled()
  })

  it('keeps the Google tap available after browser return and settles it on a focus after the recheck window', async () => {
    const initial: MatrixAgentSourcesView = {
      gates: { google: false, folders: false, messages: false, browser: false, location: false, team_spaces: false },
      macs: [], sources: [{ kind: 'google.mail', optOutGate: 'google', grantable: true, status: 'not_connected', availability: 'not_configured' }]
    }
    const disconnected = { status: { available: true, accountState: 'disconnected' as const, sources: [] } }
    const connect = vi.fn(async () => disconnected)
    const status = vi.fn().mockResolvedValue(disconnected)
    const set = vi.fn(async () => ({ ...initial, gates: { ...initial.gates, google: true } }))
    render(<I18nProvider initialLocale="en"><FirstRunConnections
      bridge={{ agentSources: { read: async () => initial, set },
        googleConnections: { connect, status, disconnect: vi.fn(), setSourcePreferences: vi.fn() } }}
      googleAssistant={{ state: 'connect' }} learningOffered presentation="ask" /></I18nProvider>)
    await waitFor(() => expect(status).toHaveBeenCalledOnce())

    vi.useFakeTimers()
    expect($firstRunAsk.get().phase).toBe('ask')
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /connect google/i })) })
    fireEvent.blur(window)
    await act(async () => { fireEvent.focus(window) })
    expect(screen.getByRole('button', { name: /connect google/i })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Not now' })).toBeTruthy()

    await act(async () => { await vi.advanceTimersByTimeAsync(16_001) })
    expect(status).toHaveBeenCalledTimes(6)
    expect(set).not.toHaveBeenCalled()
    status.mockResolvedValue({ status: { available: true, accountState: 'ready', sources: [] } })
    await act(async () => { fireEvent.focus(window) })
    expect(set).toHaveBeenCalledExactlyOnceWith('google', true)
    expect($firstRunAsk.get().phase).toBe('done')
    expect(connect).toHaveBeenCalledOnce()
  })

  it('can reopen Full Disk Access after returning without a grant', async () => {
    const initial: MatrixAgentSourcesView = {
      gates: { google: false, folders: false, messages: false, browser: false, location: false, team_spaces: false },
      macs: [], sources: [{ kind: 'mac.message-metadata', optOutGate: 'messages', grantable: true, status: 'needs_permission', availability: 'available' }]
    }
    const denied: MatrixPermissionsSnapshot = {
      platform: 'macos',
      permissions: {
        accessibility: 'unknown', screen: 'unknown', microphone: 'unknown', automation: 'unknown',
        files: 'unknown', fullDisk: 'not-granted', location: 'unknown'
      }
    }
    const openSettings = vi.fn(async () => {})
    const status = vi.fn(async () => denied)
    const relaunch = vi.fn(async () => {})
    const set = vi.fn(async () => ({ ...initial, gates: { ...initial.gates, messages: true } }))
    render(<I18nProvider initialLocale="en"><FirstRunConnections
      bridge={{ agentSources: { read: async () => initial, set }, permissions: { openSettings, status, relaunch } }} />
    </I18nProvider>)
    const row = within((await screen.findByText('Messages', { exact: true })).closest('li')!)

    fireEvent.click(row.getByRole('button', { name: en.connect }))
    await waitFor(() => expect(openSettings).toHaveBeenCalledExactlyOnceWith('fullDisk'))
    fireEvent.blur(window)
    fireEvent.focus(window)

    expect(await row.findByRole('button', { name: en.restart })).toBeTruthy()
    fireEvent.click(row.getByRole('button', { name: en.openSettings }))
    await waitFor(() => expect(openSettings.mock.calls).toEqual([['fullDisk'], ['fullDisk']]))
    expect(relaunch).not.toHaveBeenCalled()

    status.mockResolvedValue({ ...denied, permissions: { ...denied.permissions, fullDisk: 'granted' } })
    fireEvent.blur(window)
    fireEvent.focus(window)
    expect(await row.findByText('Connected')).toBeTruthy()
    expect(set).toHaveBeenCalledExactlyOnceWith('messages', true)
  })

  it('never imports the browser by itself, and never reconnects a row the person skipped', () => {
    expect(firstRunAutoConnectable({ kind: 'browser', state: 'connect', status: 'ready' }, all)).toBe(false)
    expect(firstRunAutoConnectable({ kind: 'location', state: 'skipped' }, all)).toBe(false)
  })

  it('settles the minute-one row when Google is not offered or source discovery fails, so nothing waits on it', async () => {
    resetFirstRunAsk()
    const rejected = vi.fn(async () => { throw new Error('sources_failed') })
    const failed = render(<I18nProvider initialLocale="en"><FirstRunConnections
      bridge={{ agentSources: { read: rejected, set: vi.fn() } }} learningOffered presentation="ask" trackOpen /></I18nProvider>)

    await waitFor(() => expect($firstRunAsk.get().phase).toBe('done'))
    expect(screen.queryByRole('button', { name: 'Connect Google' })).toBeNull()
    await waitFor(() => expect($firstRunListOpen.get()).toBe(false))
    failed.unmount()

    resetFirstRunAsk()
    const noGoogle: MatrixAgentSourcesView = {
      gates: { google: false, folders: false, messages: false, browser: false, location: false, team_spaces: false },
      macs: [], sources: [{ kind: 'mac.files', optOutGate: 'folders', grantable: true, status: 'not_connected', availability: 'unavailable' }]
    }
    render(<I18nProvider initialLocale="en"><FirstRunConnections
      bridge={{ agentSources: { read: async () => noGoogle, set: vi.fn() } }} learningOffered presentation="ask" /></I18nProvider>)
    await waitFor(() => expect($firstRunAsk.get().phase).toBe('done'))
    expect(window.document.querySelector('[data-atum-ask="folders"]')).toBeNull()
  })

  it('wraps the row’s actions, never truncates cloud/Google notices, and stabilizes cloudLine before agentSources resolves', async () => {
    resetFirstRunAsk()
    let resolveSources!: (value: MatrixAgentSourcesView) => void
    const pendingSources = new Promise<MatrixAgentSourcesView>(resolve => { resolveSources = resolve })

    const initial: MatrixAgentSourcesView = {
      gates: { google: false, folders: false, messages: false, browser: false, location: false, team_spaces: false },
      macs: [],
      sources: [{ kind: 'google.mail', optOutGate: 'google', grantable: true, status: 'not_connected', availability: 'not_configured' }]
    }

    render(
      <I18nProvider initialLocale="en">
        <FirstRunConnections
          assistantName="Nova"
          bridge={{ agentSources: { read: () => pendingSources, set: vi.fn() } }}
          googleAssistant={{ state: 'connect' }}
          learningOffered
          presentation="ask"
          usesAtumFree
        />
      </I18nProvider>
    )

    // Cloud disclosure renders immediately while agentSources.read() is still pending (no vertical jump on settle).
    const cloudLine = screen.getByText('Nova reads these from the cloud.')
    expect(cloudLine.className).not.toContain('truncate')

    await act(async () => {
      resolveSources(initial)
      await pendingSources
    })
    expect(screen.getByText('Nova reads these from the cloud.')).toBeTruthy()

    const google = await screen.findByRole('button', { name: 'Connect Google' })
    expect(google.parentElement?.className).toContain('flex-wrap')
    const warning = window.document.querySelector('[data-matrix-google-free-warning]')!
    expect(warning.textContent).toBe('Connecting Google pauses any assistant using Atum Free.')
    expect(warning.className).not.toContain('truncate')
  })

  it('enables the Google source gate when accountState=ready alongside a recent google_account_mismatch notice and renders the notice separately', async () => {
    const initial: MatrixAgentSourcesView = {
      gates: { google: false, folders: false, messages: false, browser: false, location: false, team_spaces: false },
      macs: [],
      sources: [{ kind: 'google.mail', optOutGate: 'google', grantable: true, status: 'not_connected', availability: 'not_configured' }]
    }

    const disconnected = { status: { available: true, accountState: 'disconnected' as const, sources: [] } }

    const readyWithMismatch = {
      status: { available: true, accountState: 'ready' as const, accountNotice: 'google_account_mismatch' as const, sources: [] }
    }

    const readyClean = { status: { available: true, accountState: 'ready' as const, sources: [] } }
    const connect = vi.fn(async () => readyWithMismatch)
    const readStatus = vi.fn().mockResolvedValueOnce(disconnected).mockResolvedValue(readyClean)
    const set = vi.fn(async () => ({ ...initial, gates: { ...initial.gates, google: true } }))

    render(
      <I18nProvider initialLocale="en">
        <FirstRunConnections
          bridge={{
            agentSources: { read: async () => initial, set },
            googleConnections: { connect, status: readStatus, disconnect: vi.fn(), setSourcePreferences: vi.fn() }
          }}
          googleAssistant={{ state: 'connect' }}
        />
      </I18nProvider>
    )

    const googleRow = (await screen.findByText('Google', { exact: true })).closest('li')!
    await connectFromRow(within(googleRow), readStatus)

    await waitFor(() => expect(set).toHaveBeenCalledExactlyOnceWith('google', true))
    expect(await within(googleRow).findByText('Connected')).toBeTruthy()
    expect(within(googleRow).getByText('That Google account doesn’t match the one connected to Atum.')).toBeTruthy()

    // Once a clean status arrives without the refusal notice, the mismatch notice clears.
    await act(async () => { fireEvent.focus(window) })
    await waitFor(() => expect(within(googleRow).queryByText('That Google account doesn’t match the one connected to Atum.')).toBeNull())
  })

  it.each([
    {
      label: 'accountState=attention (reconnect)',
      status: { available: true, accountState: 'attention' as const, sources: [] },
      enText: 'Reconnect Google to keep using Gmail, Calendar and Google Drive.',
      viText: 'Kết nối lại Google để tiếp tục dùng Gmail, Lịch và Google Drive.'
    },
    {
      label: 'accountNotice=google_account_mismatch refusal',
      status: { available: true, accountState: 'attention' as const, accountNotice: 'google_account_mismatch' as const, sources: [] },
      enText: 'That Google account doesn’t match the one connected to Atum.',
      viText: 'Tài khoản Google đó không khớp với tài khoản đã kết nối với Atum.'
    }
  ])('maps Google $label to the shared Settings copy in both the Connections list and default AskRow', async ({ status, enText, viText }) => {
    const initial: MatrixAgentSourcesView = {
      gates: { google: false, folders: false, messages: false, browser: false, location: false, team_spaces: false },
      macs: [],
      sources: [
        { kind: 'mac.files', optOutGate: 'folders', grantable: true, status: 'not_connected', availability: 'available' },
        { kind: 'google.mail', optOutGate: 'google', grantable: true, status: 'not_connected', availability: 'not_configured' }
      ]
    }

    const disconnected = { status: { available: true, accountState: 'disconnected' as const, sources: [] } }
    const connect = vi.fn(async () => ({ status }))
    const readStatus = vi.fn(async () => disconnected)

    const set = vi.fn(async (gate: keyof MatrixAgentSourcesView['gates'], enabled: boolean) => ({
      ...initial,
      gates: { ...initial.gates, [gate]: enabled }
    }))

    // 1) Connections list (en & vi)
    const listUi = render(
      <I18nProvider initialLocale="en">
        <FirstRunConnections
          bridge={{
            agentSources: { read: async () => initial, set },
            googleConnections: { connect, status: readStatus, disconnect: vi.fn(), setSourcePreferences: vi.fn() }
          }}
          googleAssistant={{ state: 'connect' }}
        />
      </I18nProvider>
    )

    const googleRow = (await screen.findByText('Google', { exact: true })).closest('li')!
    await connectFromRow(within(googleRow), readStatus)

    expect(await within(googleRow).findByText(enText)).toBeTruthy()
    expect(within(googleRow).queryByText('Not available')).toBeNull()
    expect(set).not.toHaveBeenCalled()

    listUi.unmount()

    const viListUi = render(
      <I18nProvider initialLocale="vi">
        <FirstRunConnections
          bridge={{
            agentSources: { read: async () => initial, set },
            googleConnections: { connect, status: readStatus, disconnect: vi.fn(), setSourcePreferences: vi.fn() }
          }}
          googleAssistant={{ state: 'connect' }}
        />
      </I18nProvider>
    )

    const viGoogleRow = (await screen.findByText('Google', { exact: true })).closest('li')!
    await connectFromRow(within(viGoogleRow), readStatus, 'Kết nối')
    expect(await within(viGoogleRow).findByText(viText)).toBeTruthy()
    viListUi.unmount()

    // 2) The minute-one row (Connect Google at T=0) surfaces the recovery notice alongside the Atum Free warning
    resetFirstRunAsk()

    render(
      <I18nProvider initialLocale="en">
        <FirstRunConnections
          bridge={{
            agentSources: { read: async () => initial, set },
            googleConnections: { connect, status: readStatus, disconnect: vi.fn(), setSourcePreferences: vi.fn() }
          }}
          googleAssistant={{ state: 'connect' }}
          learningOffered
          presentation="ask"
          usesAtumFree
        />
      </I18nProvider>
    )

    await waitFor(() => expect(readStatus).toHaveBeenCalled())
    await connectUnderNote()

    const recovery = await screen.findByText(enText)
    expect(recovery.className).not.toContain('truncate')
    expect(screen.getByText('Connecting Google pauses any assistant using Atum Free.')).toBeTruthy()
  })
})

describe('first run: the account’s AI-plan opt-in (Astra amendment #1, platform 0616)', () => {
  const fresh = { state: 'off' as const, alsoWhenScheduled: false, revision: 0, pausedPlans: [] }
  const allowed = { state: 'on' as const, alsoWhenScheduled: true, revision: 1, grantedAt: 3, pausedPlans: [] }
  const revoked = { state: 'off' as const, alsoWhenScheduled: false, revision: 2, grantedAt: 3, revokedAt: 4, pausedPlans: [] }

  afterEach(() => {
    Reflect.deleteProperty(window, 'atumMatrix')
    resetFirstRunAsk()
  })

  it('shows only with a plan found, a confirmed read and an untouched account; an unread or failed read shows nothing', () => {
    expect(firstRunAiPlansPending(true, { status: 'ready', record: fresh })).toBe(true)
    expect(firstRunAiPlansPending(false, { status: 'ready', record: fresh })).toBe(false)
    expect(firstRunAiPlansPending(true, { status: 'ready', record: allowed })).toBe(false)
    expect(firstRunAiPlansPending(true, { status: 'ready', record: revoked })).toBe(false)
    expect(firstRunAiPlansPending(true, { status: 'error', record: null })).toBe(false)
    expect(firstRunAiPlansPending(true, { status: 'loading', record: null })).toBe(false)
  })

  async function drawAsk(
    readAccountConsent: ReturnType<typeof vi.fn>,
    setAccountConsent: ReturnType<typeof vi.fn> = vi.fn(async () => allowed),
    settled: 'ready' | 'error' = 'ready'
  ) {
    window.atumMatrix = { work: { readAccountConsent, setAccountConsent } } as unknown as typeof window.atumMatrix
    $firstRunLabels.set({ claude: { state: 'ready', label: 'Claude Pro' } })

    const view = render(
      <I18nProvider initialLocale="en">
        <FirstRunConnections assistantName="Nova" connect={vi.fn()} learningOffered presentation="ask" />
      </I18nProvider>
    )

    await waitFor(() => expect($workAccountConsent.get().status).toBe(settled))

    return { ...view, setAccountConsent }
  }

  it('says the access is persistent and account-wide, and Allow writes once with onlyIfUntouched', async () => {
    const { container, setAccountConsent } = await drawAsk(vi.fn(async () => fresh))

    const prompt = container.querySelector<HTMLElement>('[data-atum-first-run-ai-plans]')!
    expect(prompt.getAttribute('data-atum-first-run-ai-plans')).toBe('asking')
    expect(within(prompt).getByText('Let Nova and your routines use Claude?')).toBeTruthy()
    expect(prompt.textContent).toContain('whole account')
    expect(prompt.textContent).toContain('all your Macs')
    expect(prompt.textContent).toContain('routines included')
    expect(prompt.textContent).not.toMatch(/once/iu)

    fireEvent.click(within(prompt).getByRole('button', { name: 'Allow' }))
    await waitFor(() => expect(setAccountConsent).toHaveBeenCalledExactlyOnceWith({ alsoWhenScheduled: true, onlyIfUntouched: true }))
    expect(await screen.findByText('Allowed. Your assistants and routines can use your AI plans now.')).toBeTruthy()
    // The opt-in never stands in for Google: Connect Google is still the row's primary action.
    expect(screen.queryByRole('button', { name: /Sure/u })).toBeNull()
  })

  it.each([['already allowed', allowed], ['turned off before', revoked]] as const)('says nothing when %s, and never writes', async (_name, record) => {
    const { container, setAccountConsent } = await drawAsk(vi.fn(async () => record))

    expect(container.querySelector('[data-atum-first-run-ai-plans]')).toBeNull()
    expect(setAccountConsent).not.toHaveBeenCalled()
  })

  it('an unavailable read never collapses to off: no opt-in, and nothing is written', async () => {
    const { container, setAccountConsent } = await drawAsk(vi.fn(async () => { throw new Error('device_services_503') }), undefined, 'error')

    expect($workAccountConsent.get().record).toBeNull()
    expect(container.querySelector('[data-atum-first-run-ai-plans]')).toBeNull()
    expect(setAccountConsent).not.toHaveBeenCalled()
  })

  it('a refusal (another Mac or an earlier revoke) says the choice is already saved and never retries', async () => {
    const setAccountConsent = vi.fn(async () => { throw new Error('work_account_consent_already_configured') })
    const { container } = await drawAsk(vi.fn(async () => fresh), setAccountConsent)

    fireEvent.click(within(container.querySelector<HTMLElement>('[data-atum-first-run-ai-plans]')!).getByRole('button', { name: 'Allow' }))
    expect(await screen.findByText('Your account already has an AI plan choice. Change it anytime in Settings › Connections.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull()
    expect(setAccountConsent).toHaveBeenCalledOnce()
  })

  it('a failed allow stays visible with Try again, and Try again allows', async () => {
    const setAccountConsent = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(allowed)
    const { container } = await drawAsk(vi.fn(async () => fresh), setAccountConsent)
    const prompt = () => container.querySelector<HTMLElement>('[data-atum-first-run-ai-plans]')!

    fireEvent.click(within(prompt()).getByRole('button', { name: 'Allow' }))
    expect((await within(prompt()).findByRole('alert')).textContent).toBe('Couldn’t allow your AI plans.')

    await act(async () => fireEvent.click(within(prompt()).getByRole('button', { name: 'Try again' })))
    await waitFor(() => expect(prompt().getAttribute('data-atum-first-run-ai-plans')).toBe('confirmed'))
    expect(setAccountConsent).toHaveBeenCalledTimes(2)
    expect($workAccountConsent.get().record?.state).toBe('on')
  })

  it('Not now hides the opt-in without writing', async () => {
    const { container, setAccountConsent } = await drawAsk(vi.fn(async () => fresh))

    fireEvent.click(within(container.querySelector<HTMLElement>('[data-atum-first-run-ai-plans]')!).getByRole('button', { name: 'Not now' }))
    expect(container.querySelector('[data-atum-first-run-ai-plans]')).toBeNull()
    expect(setAccountConsent).not.toHaveBeenCalled()
  })
})

describe('first run: signing in from the plan list (REQ-WORK-CONSENT-UX-01)', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, 'atumMatrix')
  })

  it('explains how to connect when the native Work bridge is missing', async () => {
    $work.set(null)
    const { container } = render(<I18nProvider initialLocale="en"><FirstRunConnections /><AccountConnectSheet /></I18nProvider>)
    await act(async () => fireEvent.click(container.querySelector('[data-atum-first-run-connect="codex"]')!))

    expect(screen.getByRole('dialog', { name: 'Connect ChatGPT' }).textContent).toContain('Mac')
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull()
    expect($accountConnectProgress.get()).toBeNull()
  })

  it('routes a disabled Work to the device switch without progress or permission changes', async () => {
    $work.set({ view: 'off', protons: 'ok' })
    const openPlanConnect = vi.fn()
    window.atumMatrix = { work: { openPlanConnect } } as unknown as typeof window.atumMatrix
    render(<I18nProvider initialLocale="en"><FirstRunConnections /><AccountConnectSheet /></I18nProvider>)

    await act(async () => fireEvent.click(window.document.querySelector('[data-atum-first-run-connect="codex"]')!))
    fireEvent.click(screen.getByRole('button', { name: 'Open Devices & Macs' }))
    expect(openPlanConnect).not.toHaveBeenCalled()
    expect($accountConnectProgress.get()).toBeNull()
    expect($matrixSettingsRequest.get()?.pane).toBe('workOnThisMac')
  })

  it('is sign-in only: it never allows the account’s AI plans, so routines stay off until the consent step', async () => {
    const setAccountConsent = vi.fn()
    const setPlanConsent = vi.fn()
    $work.set({ view: 'ready', protons: 'ok' })
    const openPlanConnect = vi.fn(async () => {})
    // Nothing connected when the list opens; ChatGPT reports connected on this Mac once the sign-in returns.
    const readConnections = vi.fn().mockResolvedValueOnce(null).mockResolvedValue(ACCOUNT_CONNECTIONS_FIXTURE)
    window.atumMatrix = {
      work: {
        openPlanConnect,
        readConnections,
        readAccountConsent: vi.fn(async () => ({ state: 'off', alsoWhenScheduled: false, revision: 0, pausedPlans: [] })),
        setAccountConsent,
        readPlanConsent: vi.fn(),
        setPlanConsent
      }
    } as unknown as typeof window.atumMatrix

    render(
      <I18nProvider initialLocale="en">
        <FirstRunConnections />
        <AccountConnectSheet />
      </I18nProvider>
    )

    const connect = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('[data-atum-first-run-connect="codex"]')
      expect(found).not.toBeNull()

      return found!
    })
    await act(async () => fireEvent.click(connect))

    await waitFor(() => expect($accountConnectProgress.get()).toEqual({ plan: 'codex', phase: 'done' }))
    const trip = $workSettingsTrip.get()

    expect(trip).toMatchObject({ workBefore: false, returnTo: { pane: null } })
    expect(openPlanConnect).toHaveBeenCalledExactlyOnceWith('codex', trip!.serial)
    expect(setAccountConsent).not.toHaveBeenCalled()
    expect(setPlanConsent).not.toHaveBeenCalled()
  })
})
