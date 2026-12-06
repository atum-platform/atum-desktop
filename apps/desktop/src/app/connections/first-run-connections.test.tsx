import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'
import { firstRunAutoConnectable } from '@/matrix/first-run-sources'

import { ACCOUNT_CONNECTIONS_FIXTURE } from '../../../shared/account-connections'
import type { MatrixAgentSourcesView } from '../../../shared/matrix-agent-sources'
import type { MatrixNativeSshView } from '../../../shared/matrix-native-mac'
import type { MatrixPermissionsSnapshot } from '../../../shared/matrix-permissions'

import { firstRunAiPlansPending, FirstRunConnections, firstRunEffectivePresentation, firstRunJoin, firstRunMacReachRow, firstRunPendingSteps, firstRunProgressLine, firstRunRows } from './first-run-connections'
import { $firstRunAsk, $firstRunListOpen, firstRunAskOpen, firstRunHoldsNotices, firstRunNotNow, resetFirstRunAsk, runFirstRunSure } from './first-run-controller'
import { FIRST_RUN_CONNECTIONS_COPY, firstRunConnectionsCopy } from './first-run-copy'
import { $firstRunLabels, $firstRunOpenCodeGo, bindFirstRunAccount, resetFirstRunForTests } from './first-run-store'
import { $accountConnectProgress, $workAccountConsent, resetAccountConnections } from './store'

const en = firstRunConnectionsCopy('en')

beforeEach(() => {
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

describe('the conversational ask row', () => {
  const names = { folders: 'Mac folders', messages: 'Messages', 'mac-reach': 'this Mac', google: 'Google' } as const

  it('runs only rows still on Connect, and Remote Login only as its own prompt or a promptless setup', () => {
    const rows = [
      { kind: 'google', state: 'connect' },
      { kind: 'folders', state: 'connect' },
      { kind: 'messages', state: 'ready' },
      { kind: 'browser', state: 'connect' }
    ] as const

    expect(firstRunPendingSteps(rows, { state: 'connect', action: 'enable_remote_login' })).toEqual(['folders', 'mac-reach', 'google'])
    expect(firstRunPendingSteps(rows, { state: 'settings', action: 'open_settings' })).toEqual(['folders', 'google'])
    expect(firstRunPendingSteps(rows, null)).toEqual(['folders', 'google'])
  })

  it('shows the ask row only for an open first run, or while an answered ask still runs after the welcome closed', () => {
    expect(firstRunEffectivePresentation('ask', true, 'ask')).toBe('ask')
    expect(firstRunEffectivePresentation('ask', false, 'running')).toBe('ask')
    expect(firstRunEffectivePresentation('ask', false, 'later')).toBe('ask')
    // An old welcome from an earlier session: the plain list, never a second Sure.
    expect(firstRunEffectivePresentation('ask', false, 'ask')).toBe('list')
    expect(firstRunEffectivePresentation('hidden', false, 'ask')).toBe('hidden')
    expect(firstRunEffectivePresentation('list', true, 'running')).toBe('list')
  })

  it('says one compact progress line: the step now, then what comes next', () => {
    expect(firstRunProgressLine({ step: 'folders', next: 'messages', folders: ['Documents', 'Desktop'] }, en, names, 'en')).toBe(
      'Reading Documents and Desktop… · Messages next'
    )
    expect(firstRunProgressLine({ step: 'mac-reach', next: 'google', folders: [], macAction: 'enable_remote_login' }, en, names, 'en')).toBe(
      'Enter your Mac password · Google next'
    )
    expect(firstRunProgressLine({ step: 'google', folders: [] }, en, names, 'en')).toBe('Finish in your browser')
    expect(firstRunJoin('en', ['Google', 'Documents', 'Messages'])).toBe('Google, Documents and Messages')
  })

  it('has the ask row in all five languages, each line under 60 characters', () => {
    for (const words of Object.values(FIRST_RUN_CONNECTIONS_COPY)) {
      const lines = [
        words.ask.sure, words.ask.notNow, words.ask.choose, words.ask.connectGoogle, words.ask.reading('Documents'),
        words.ask.fullDisk, words.ask.next('Google'), words.ask.thisMac, words.ask.connected('Google'), words.ask.aiPlans
      ]

      for (const line of lines) {
        expect(line.length).toBeGreaterThan(0)
        expect(line.length).toBeLessThan(60)
      }
    }
  })

  it('Sure asks for Remote Login with its one native password prompt and ends on one summary line', async () => {
    let status: MatrixNativeSshView['status'] = 'needs_remote_login'

    const ssh = vi.fn(async (action: string) => {
      if (action === 'enable_remote_login') {
        status = 'connected'
      }

      return { status, settingsUrl: 'x-apple.systempreferences:' } as MatrixNativeSshView
    })

    render(
      <I18nProvider initialLocale="en">
        <FirstRunConnections assistantName="Nova" connect={vi.fn()} learningOffered nativeMac={{ ssh, confirmCommand: vi.fn() }} presentation="ask" />
      </I18nProvider>
    )

    // Nothing was asked by itself: the password prompt waits for Sure.
    await waitFor(() => expect(ssh).toHaveBeenCalledWith('status'))
    expect(ssh).not.toHaveBeenCalledWith('enable_remote_login')

    fireEvent.click(screen.getByRole('button', { name: 'Sure' }))
    await waitFor(() => expect(ssh).toHaveBeenCalledWith('enable_remote_login'))
    await waitFor(() => expect($firstRunAsk.get().phase).toBe('done'))
    expect(await screen.findByText('Connected this Mac')).toBeTruthy()
    // The plain list stays one tap away.
    fireEvent.click(screen.getByRole('button', { name: 'Choose what to connect' }))
    expect(screen.getByRole('region', { name: 'Connections' }).querySelector('[data-atum-first-run-row="mac-reach"]')).not.toBeNull()
  })

  it('preserves connected gates across unmount/remount within the same account, keeps notices held while ask is open, and resets on resetFirstRunAsk', async () => {
    let view: MatrixAgentSourcesView = {
      gates: { google: false, folders: false, messages: false, browser: false, location: true, team_spaces: false },
      macs: [],
      sources: [
        { kind: 'mac.location', optOutGate: 'location', grantable: true, status: 'ready', availability: 'available' },
        { kind: 'mac.files', optOutGate: 'folders', grantable: true, status: 'not_connected', availability: 'unavailable' },
        { kind: 'google.mail', optOutGate: 'google', grantable: true, status: 'not_connected', availability: 'not_configured' }
      ]
    }
    const set = vi.fn(async (gate: keyof MatrixAgentSourcesView['gates'], enabled: boolean) => {
      view = { ...view, gates: { ...view.gates, [gate]: enabled } }
      return view
    })
    const start = vi.fn(async () => {})
    const bridge = {
      agentSources: { read: vi.fn(async () => view), set },
      firstRun: { start, allow: vi.fn(), decline: vi.fn(), finish: vi.fn() }
    }

    const mount = (learningOffered: boolean) => (
      <I18nProvider initialLocale="en">
        <FirstRunConnections
          bridge={bridge}
          googleAssistant={{ state: 'connect' }}
          learningOffered={learningOffered}
          presentation="ask"
          roomId="!room:test"
          trackOpen
        />
      </I18nProvider>
    )

    const first = render(mount(true))
    await waitFor(() => expect(bridge.agentSources.read).toHaveBeenCalledOnce())
    await waitFor(() => expect($firstRunListOpen.get()).toBe(true))

    fireEvent.click(screen.getByRole('button', { name: 'Sure' }))
    await waitFor(() => expect(set).toHaveBeenCalledWith('folders', true))
    await waitFor(() => expect($firstRunAsk.get().phase).toBe('google'))

    // Simulate card -> transcript handoff: unmount resets $firstRunListOpen, but askOpen still holds notices.
    first.unmount()
    expect($firstRunListOpen.get()).toBe(false)
    expect(firstRunHoldsNotices({ firstRunHere: false, listOpen: $firstRunListOpen.get(), askOpen: firstRunAskOpen($firstRunAsk.get()) })).toBe(true)

    // Remount under the live welcome message: folders stays "connected" (not collapsed to "ready"), location stays "ready".
    const second = render(mount(false))
    expect(await screen.findByText('Connected Mac folders')).toBeTruthy()
    expect(window.document.querySelector('[data-atum-first-run-ask]')?.getAttribute('data-atum-first-run-ask')).toBe('google')
    expect(screen.queryByText(/Location/i)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    await waitFor(() => expect($firstRunAsk.get().phase).toBe('done'))
    expect(window.document.querySelector('[data-atum-first-run-ask]')?.getAttribute('data-atum-first-run-ask')).toBe('done')
    expect(window.document.querySelector('[data-atum-first-run-summary]')?.textContent).toBe('Connected Mac folders')
    second.unmount()

    // A fresh account / resetFirstRunAsk wipes recorded connected gates so pre-enabled gates read Ready, not Connected.
    act(() => resetFirstRunAsk())
    expect($firstRunAsk.get().connectedGates).toEqual([])
    render(
      <I18nProvider initialLocale="en">
        <FirstRunConnections bridge={bridge} googleAssistant={{ state: 'connect' }} presentation="list" />
      </I18nProvider>
    )
    const foldersLabel = await screen.findByText('Mac folders', { exact: true })
    expect(within(foldersLabel.closest('li')!).getByText('Ready')).toBeTruthy()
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
        learningOffered presentation="hidden" />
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
        learningOffered presentation="hidden" />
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
    const set = vi.fn()
    const initial: MatrixAgentSourcesView = {
      gates: { google: false, folders: false, messages: false, browser: false, location: false, team_spaces: false },
      macs: [], sources: [{ kind: 'google.mail', optOutGate: 'google', grantable: true, status: 'not_connected', availability: 'not_configured' }]
    }
    render(<I18nProvider initialLocale="en"><FirstRunConnections
      bridge={{ agentSources: { read: async () => initial, set },
        googleConnections: { connect, status: vi.fn(), disconnect: vi.fn(), setSourcePreferences: vi.fn() } }}
      googleAssistant={{ state: 'connect' }} /></I18nProvider>)
    const google = await screen.findByText('Google', { exact: true })
    fireEvent.click(within(google.closest('li')!).getByRole('button', { name: 'Connect' }))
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
    await waitFor(() => expect(status).toHaveBeenCalledOnce())
    fireEvent.click(row.getByRole('button', { name: 'Connect' }))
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
      expect(await row.findByRole('button', { name: 'Connect' })).toBeTruthy()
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
      googleAssistant={{ state: 'unavailable' }} learningOffered presentation="hidden" /></I18nProvider>)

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

    fireEvent.click(row.getByRole('button', { name: 'Connect' }))
    await waitFor(() => expect(connect).toHaveBeenCalledOnce())
    fireEvent.blur(window)
    await act(async () => { fireEvent.focus(window) })

    expect(row.getByRole('button', { name: 'Connect' })).toBeTruthy()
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
    fireEvent.click(row.getByRole('button', { name: 'Connect' }))
    await waitFor(() => expect(connect).toHaveBeenCalledOnce())
    fireEvent.blur(window)
    await act(async () => { fireEvent.focus(window) })
    await waitFor(() => expect(status).toHaveBeenCalledTimes(3))

    if (action === 'retry') {
      fireEvent.click(row.getByRole('button', { name: 'Connect' }))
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
    await act(async () => { await runFirstRunSure() })
    expect($firstRunAsk.get().phase).toBe('google')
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

  it('answers Not now and Sure without dropping them when source discovery fails or hangs', async () => {
    resetFirstRunAsk()
    const decline = vi.fn(async () => {})
    const allow = vi.fn(async () => {})
    const rejected = vi.fn(async () => { throw new Error('sources_failed') })

    const failedNotNow = render(<I18nProvider initialLocale="en"><FirstRunConnections
      bridge={{ agentSources: { read: rejected, set: vi.fn() }, firstRun: { decline, allow, finish: vi.fn(async () => {}) } }}
      learningOffered presentation="ask" /></I18nProvider>)

    await firstRunNotNow()
    expect(decline).toHaveBeenCalledOnce()
    failedNotNow.unmount()

    resetFirstRunAsk()
    let failedStatus: MatrixNativeSshView['status'] = 'needs_remote_login'
    const sshFailed = vi.fn(async (action: string) => {
      if (action === 'enable_remote_login') {
        failedStatus = 'connected'
      }

      return { status: failedStatus, settingsUrl: 'x-apple.systempreferences:' } as MatrixNativeSshView
    })
    const failedSure = render(<I18nProvider initialLocale="en"><FirstRunConnections
      bridge={{ agentSources: { read: rejected, set: vi.fn() }, firstRun: { decline: vi.fn(async () => {}), allow, finish: vi.fn(async () => {}) } }}
      learningOffered
      nativeMac={{ ssh: sshFailed, confirmCommand: vi.fn() }}
      presentation="ask" /></I18nProvider>)

    await waitFor(() => expect(sshFailed).toHaveBeenCalledWith('status'))
    await runFirstRunSure(1_000)
    expect(sshFailed).toHaveBeenCalledWith('enable_remote_login')
    expect($firstRunAsk.get().phase).toBe('done')
    failedSure.unmount()

    resetFirstRunAsk()
    vi.useFakeTimers()
    const hung = vi.fn(() => new Promise<MatrixAgentSourcesView>(() => {}))
    const declineHung = vi.fn(async () => {})
    const hungView = render(<I18nProvider initialLocale="en"><FirstRunConnections
      bridge={{ agentSources: { read: hung, set: vi.fn() }, firstRun: { decline: declineHung, allow: vi.fn(async () => {}), finish: vi.fn(async () => {}) } }}
      learningOffered presentation="ask" /></I18nProvider>)

    await vi.advanceTimersByTimeAsync(0)
    await firstRunNotNow(5_000)
    expect(declineHung).toHaveBeenCalledOnce()
    hungView.unmount()

    resetFirstRunAsk()
    let hungStatus: MatrixNativeSshView['status'] = 'needs_remote_login'
    const sshHung = vi.fn(async (action: string) => {
      if (action === 'enable_remote_login') {
        hungStatus = 'connected'
      }

      return { status: hungStatus, settingsUrl: 'x-apple.systempreferences:' } as MatrixNativeSshView
    })
    render(<I18nProvider initialLocale="en"><FirstRunConnections
      bridge={{ agentSources: { read: hung, set: vi.fn() }, firstRun: { decline: vi.fn(async () => {}), allow: vi.fn(async () => {}), finish: vi.fn(async () => {}) } }}
      learningOffered
      nativeMac={{ ssh: sshHung, confirmCommand: vi.fn() }}
      presentation="ask" /></I18nProvider>)

    await vi.advanceTimersByTimeAsync(0)
    expect(sshHung).toHaveBeenCalledWith('status')
    const sureDone = runFirstRunSure(1_000)
    await vi.advanceTimersByTimeAsync(999)
    expect(sshHung).not.toHaveBeenCalledWith('enable_remote_login')
    await vi.advanceTimersByTimeAsync(1)
    await sureDone
    expect(sshHung).toHaveBeenCalledWith('enable_remote_login')
    expect($firstRunAsk.get().phase).toBe('done')
  })

  it('wraps AskRow actions, never truncates cloud/Google notices, and stabilizes cloudLine before agentSources resolves', async () => {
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

    const sure = screen.getByRole('button', { name: 'Sure' })
    expect(sure.parentElement?.className).toContain('flex-wrap')

    // Cloud disclosure renders immediately while agentSources.read() is still pending (no vertical jump on settle).
    const cloudLine = screen.getByText('Nova reads these from the cloud.')
    expect(cloudLine.className).not.toContain('truncate')

    await act(async () => {
      resolveSources(initial)
      await pendingSources
    })
    expect(screen.getByText('Nova reads these from the cloud.')).toBeTruthy()

    await act(async () => { await runFirstRunSure() })
    expect($firstRunAsk.get().phase).toBe('google')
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
    fireEvent.click(within(googleRow).getByRole('button', { name: 'Connect' }))

    await waitFor(() => expect(set).toHaveBeenCalledExactlyOnceWith('google', true))
    expect(await within(googleRow).findByText('Connected')).toBeTruthy()
    expect(within(googleRow).getByText('This Google account isn’t the one connected to Atum.')).toBeTruthy()

    // Once a clean status arrives without the refusal notice, the mismatch notice clears.
    await act(async () => { fireEvent.focus(window) })
    await waitFor(() => expect(within(googleRow).queryByText('This Google account isn’t the one connected to Atum.')).toBeNull())
  })

  it.each([
    {
      label: 'accountState=attention (reconnect)',
      status: { available: true, accountState: 'attention' as const, sources: [] },
      enText: 'This connection needs to be connected again.',
      viText: 'Kết nối này cần được kết nối lại.'
    },
    {
      label: 'accountNotice=google_account_mismatch refusal',
      status: { available: true, accountState: 'attention' as const, accountNotice: 'google_account_mismatch' as const, sources: [] },
      enText: 'This Google account isn’t the one connected to Atum.',
      viText: 'Đây không phải tài khoản Google đã kết nối với Atum.'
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
    fireEvent.click(within(googleRow).getByRole('button', { name: 'Connect' }))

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
    fireEvent.click(within(viGoogleRow).getByRole('button', { name: 'Kết nối' }))
    expect(await within(viGoogleRow).findByText(viText)).toBeTruthy()
    viListUi.unmount()

    // 2) Default AskRow (Sure -> Connect Google) surfaces recovery notice alongside summary and Atum Free warning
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
    await act(async () => { await runFirstRunSure() })
    expect($firstRunAsk.get().phase).toBe('google')

    fireEvent.click(screen.getByRole('button', { name: 'Connect Google' }))

    const recovery = await screen.findByText(enText)
    expect(recovery.className).not.toContain('truncate')
    expect(screen.getByText('Connected Mac folders')).toBeTruthy()
    expect(screen.getByText('Connecting Google pauses any assistant using Atum Free.')).toBeTruthy()
  })
})

describe('first run: the account’s AI plans, once (REQ-WORK-CONSENT-UX-01)', () => {
  const fresh = { state: 'off' as const, alsoWhenScheduled: false, revision: 0, pausedPlans: [] }
  const allowed = { state: 'on' as const, alsoWhenScheduled: true, revision: 1, grantedAt: 3, pausedPlans: [] }
  const revoked = { state: 'off' as const, alsoWhenScheduled: false, revision: 2, grantedAt: 3, revokedAt: 4, pausedPlans: [] }

  afterEach(() => {
    Reflect.deleteProperty(window, 'atumMatrix')
    resetFirstRunAsk()
  })

  it('promises Sure allows them only with a plan connected and a confirmed, never-decided consent', () => {
    expect(firstRunAiPlansPending(true, { status: 'ready', record: fresh })).toBe(true)
    expect(firstRunAiPlansPending(false, { status: 'ready', record: fresh })).toBe(false)
    expect(firstRunAiPlansPending(true, { status: 'ready', record: allowed })).toBe(false)
    expect(firstRunAiPlansPending(true, { status: 'ready', record: revoked })).toBe(false)
    expect(firstRunAiPlansPending(true, { status: 'error', record: null })).toBe(false)
    expect(firstRunAiPlansPending(true, { status: 'loading', record: null })).toBe(false)
  })

  async function drawAsk(
    record: typeof fresh | typeof allowed | typeof revoked,
    setAccountConsent: ReturnType<typeof vi.fn> = vi.fn(async () => allowed),
    extraWork: Record<string, unknown> = {}
  ) {
    window.atumMatrix = {
      work: { readAccountConsent: vi.fn(async () => record), setAccountConsent, ...extraWork }
    } as unknown as typeof window.atumMatrix
    $firstRunLabels.set({ claude: { state: 'ready', label: 'Claude Pro' } })

    const ssh = vi.fn(async () => ({ status: 'connected', settingsUrl: 'x-apple.systempreferences:' }) as MatrixNativeSshView)
    const view = render(
      <I18nProvider initialLocale="en">
        <FirstRunConnections assistantName="Nova" connect={vi.fn()} learningOffered nativeMac={{ ssh, confirmCommand: vi.fn() }} presentation="ask" />
      </I18nProvider>
    )

    await waitFor(() => expect($workAccountConsent.get().status).toBe('ready'))

    return { ...view, setAccountConsent }
  }

  it('says it under the ask with a plan connected, and Sure allows the account’s AI plans once', async () => {
    const { container, setAccountConsent } = await drawAsk(fresh)

    expect(container.querySelector('[data-atum-first-run-ai-plans]')?.textContent).toBe('Uses your AI plans on your Macs, routines included')

    fireEvent.click(screen.getByRole('button', { name: 'Sure' }))
    await waitFor(() => expect(setAccountConsent).toHaveBeenCalledExactlyOnceWith({ alsoWhenScheduled: true }))
  })

  it.each([['already allowed', allowed], ['turned off before', revoked]] as const)('says nothing when %s, and Sure never re-allows', async (_name, record) => {
    const { container, setAccountConsent } = await drawAsk(record)

    expect(container.querySelector('[data-atum-first-run-ai-plans]')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Sure' }))
    await waitFor(() => expect($firstRunAsk.get().phase).not.toBe('ask'))
    expect(setAccountConsent).not.toHaveBeenCalled()
  })

  it('a failed allow during Sure stays visible with Try again, and Try again allows', async () => {
    const setAccountConsent = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(allowed)
    const { container } = await drawAsk(fresh, setAccountConsent)

    fireEvent.click(screen.getByRole('button', { name: 'Sure' }))
    const note = await waitFor(() => {
      const found = container.querySelector<HTMLElement>('[data-atum-first-run-ai-plans-error]')
      expect(found).not.toBeNull()

      return found!
    })
    expect(within(note).getByRole('alert').textContent).toBe('Couldn’t allow your AI plans.')

    await act(async () => fireEvent.click(within(note).getByRole('button', { name: 'Try again' })))
    await waitFor(() => expect(container.querySelector('[data-atum-first-run-ai-plans-error]')).toBeNull())
    expect(setAccountConsent).toHaveBeenCalledTimes(2)
    expect($workAccountConsent.get().record?.state).toBe('on')
  })

  it('Try again never allows for an account that changed while its checks were still running', async () => {
    const neverAllowed = { state: 'off' as const, agents: [], eligible: [], macs: [], alsoWhenScheduled: false }
    let release: (value: typeof neverAllowed) => void = () => {}
    const readPlanConsent = vi.fn(async () => neverAllowed)
    const setAccountConsent = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(allowed)
    const { container } = await drawAsk(fresh, setAccountConsent, { readPlanConsent })

    fireEvent.click(screen.getByRole('button', { name: 'Sure' }))
    const note = await waitFor(() => {
      const found = container.querySelector<HTMLElement>('[data-atum-first-run-ai-plans-error]')
      expect(found).not.toBeNull()

      return found!
    })
    expect(setAccountConsent).toHaveBeenCalledOnce()

    // The retry's per-plan check is still out when the first run moves to another account.
    // Only the first check waits; the rest answer at once, so nothing but the account guard can stop the write.
    readPlanConsent.mockImplementationOnce(() => new Promise(done => { release = done }))
    const checksBefore = readPlanConsent.mock.calls.length
    await act(async () => fireEvent.click(within(note).getByRole('button', { name: 'Try again' })))
    await waitFor(() => expect(readPlanConsent.mock.calls.length).toBeGreaterThan(checksBefore))
    act(() => resetFirstRunAsk())
    await act(async () => release(neverAllowed))
    await act(async () => {})

    expect(setAccountConsent).toHaveBeenCalledOnce()
  })
})

describe('first run: signing in from the plan list (REQ-WORK-CONSENT-UX-01)', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, 'atumMatrix')
  })

  it('is sign-in only: it never allows the account’s AI plans, so routines stay off until the consent step', async () => {
    const setAccountConsent = vi.fn()
    const setPlanConsent = vi.fn()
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
      </I18nProvider>
    )

    const connect = await waitFor(() => {
      const found = document.querySelector<HTMLElement>('[data-atum-first-run-connect="codex"]')
      expect(found).not.toBeNull()

      return found!
    })
    await act(async () => fireEvent.click(connect))

    await waitFor(() => expect($accountConnectProgress.get()).toEqual({ plan: 'codex', phase: 'done' }))
    expect(openPlanConnect).toHaveBeenCalledWith('codex')
    expect(setAccountConsent).not.toHaveBeenCalled()
    expect(setPlanConsent).not.toHaveBeenCalled()
  })
})
