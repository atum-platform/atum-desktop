// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider, type Locale } from '@/i18n'
import { TRANSLATIONS } from '@/i18n/catalog'

import {
  APPLE_MAC_SETTINGS_URLS,
  APPLE_MAC_SOURCES,
  type AppleMacPermissionRequestResult,
  type AppleMacSource,
  type AppleMacSourceState,
  type AppleMacStatusSnapshot,
  type MatrixAppleMacBridge
} from '../../shared/matrix-apple-mac'

import { appleMacRowState, MatrixAppleMacSettings } from './apple-mac-settings'

const en = TRANSLATIONS.en.appleMac

type Overrides = {
  sources?: Partial<Record<AppleMacSource, AppleMacSourceState>>
  enabled?: Partial<Record<AppleMacSource, boolean>>
  screenLocked?: boolean
}

function snapshot(overrides: Overrides = {}): AppleMacStatusSnapshot {
  const enabled = { calendar: false, reminders: false, contacts: false, notes: false, mail: false, ...overrides.enabled }
  const native = { calendar: 'ready', reminders: 'ready', contacts: 'ready', notes: 'ready', mail: 'ready', ...overrides.sources }

  const sources = Object.fromEntries(
    APPLE_MAC_SOURCES.map(source => [source, enabled[source] ? native[source] : 'off'])
  ) as unknown as AppleMacStatusSnapshot['sources']

  return {
    sources,
    enabled,
    macAwake: true,
    screenLocked: overrides.screenLocked ?? false,
    settingsUrls: APPLE_MAC_SETTINGS_URLS
  }
}

type MockBridge = {
  [K in keyof MatrixAppleMacBridge]: ReturnType<typeof vi.fn> & MatrixAppleMacBridge[K]
}

function bridge(initial: AppleMacStatusSnapshot = snapshot()): MockBridge {
  return {
    appleMacStatus: vi.fn().mockResolvedValue(initial),
    appleMacSetSourceEnabled: vi.fn(),
    appleMacRequestPermission: vi.fn(),
    appleMacOpenSettings: vi.fn().mockResolvedValue({ opened: true, url: APPLE_MAC_SETTINGS_URLS.calendar })
  } as unknown as MockBridge
}

/** The rendered pane: every query below stays inside it. */
let host: HTMLElement

function renderSettings(options: { bridge?: MatrixAppleMacBridge; locale?: Locale; platform?: string } = {}) {
  const appleMac = Object.hasOwn(options, 'bridge') ? options.bridge : bridge()

  const view = render(
    <I18nProvider configClient={null} initialLocale={options.locale ?? 'en'}>
      <MatrixAppleMacSettings bridge={appleMac} platform={options.platform ?? 'MacIntel'} />
    </I18nProvider>
  )

  host = view.container

  return view
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void

  const promise = new Promise<T>((next, fail) => {
    resolve = next
    reject = fail
  })

  return { promise, reject, resolve }
}

const switchFor = (source: AppleMacSource) =>
  host.querySelector<HTMLButtonElement>(`[data-matrix-apple-mac-switch="${source}"]`)!

const statusOf = (source: AppleMacSource) =>
  host.querySelector(`[data-matrix-apple-mac-source="${source}"]`)
    ?.querySelector('[data-matrix-apple-mac-status]')
    ?.getAttribute('data-matrix-apple-mac-status')

async function loaded() {
  await waitFor(() => expect(statusOf('calendar')).toBe('off'))
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('MatrixAppleMacSettings', () => {
  it('renders all five sources OFF from the non-prompting status read', async () => {
    const appleMac = bridge()
    renderSettings({ bridge: appleMac })

    expect(screen.getByRole('heading', { name: en.settings.title })).toBeTruthy()

    // Before the first answer: every switch off and held, every row checking.
    for (const source of APPLE_MAC_SOURCES) {
      expect(switchFor(source).getAttribute('aria-checked')).toBe('false')
      expect(switchFor(source).disabled).toBe(true)
      expect(statusOf(source)).toBe('checking')
    }

    await loaded()

    expect(appleMac.appleMacStatus).toHaveBeenCalledTimes(1)
    expect(appleMac.appleMacSetSourceEnabled).not.toHaveBeenCalled()
    expect(appleMac.appleMacRequestPermission).not.toHaveBeenCalled()

    for (const source of APPLE_MAC_SOURCES) {
      const toggle = switchFor(source)
      expect(toggle.getAttribute('role')).toBe('switch')
      expect(toggle.getAttribute('aria-checked')).toBe('false')
      expect(toggle.disabled).toBe(false)
      expect(toggle.getAttribute('aria-label')).toBe(en.sources[source].title)
      expect(statusOf(source)).toBe('off')
      expect(screen.getByText(en.sources[source].description)).toBeTruthy()
    }

    expect(screen.getByText(en.settings.subtitle)).toBeTruthy()
    expect(screen.getByText(en.settings.disclosure)).toBeTruthy()
    expect(screen.getByText(en.settings.switchHint).id).toBe(switchFor('calendar').getAttribute('aria-describedby'))
  })

  it('turns Calendar on with a permission request and shows Ready', async () => {
    const appleMac = bridge()
    const answer = deferred<AppleMacStatusSnapshot>()
    appleMac.appleMacSetSourceEnabled.mockReturnValue(answer.promise)
    renderSettings({ bridge: appleMac })
    await loaded()

    fireEvent.click(switchFor('calendar'))

    expect(appleMac.appleMacSetSourceEnabled).toHaveBeenCalledWith('calendar', true, { requestPermission: true })
    // Optimistic and held while in flight; the other rows stay usable.
    expect(switchFor('calendar').getAttribute('aria-checked')).toBe('true')
    expect(switchFor('calendar').disabled).toBe(true)
    expect(statusOf('calendar')).toBe('checking')
    expect(switchFor('reminders').disabled).toBe(false)

    await act(async () => answer.resolve(snapshot({ enabled: { calendar: true } })))

    expect(statusOf('calendar')).toBe('ready')
    expect(switchFor('calendar').getAttribute('aria-checked')).toBe('true')
    expect(switchFor('calendar').disabled).toBe(false)
  })

  it('shows Allow access, Open System Settings and the path hint when Calendar needs permission', async () => {
    const appleMac = bridge()
    appleMac.appleMacSetSourceEnabled.mockResolvedValue(
      snapshot({ enabled: { calendar: true }, sources: { calendar: 'needs_permission' } })
    )
    renderSettings({ bridge: appleMac })
    await loaded()

    fireEvent.click(switchFor('calendar'))

    await waitFor(() => expect(statusOf('calendar')).toBe('needs_permission'))
    expect(screen.getByText(en.status.needsPermission)).toBeTruthy()
    expect(screen.getByText(en.settingsHint.calendar)).toBeTruthy()
    expect(host.querySelector('[data-matrix-apple-mac-allow="calendar"]')?.textContent).toBe(en.actions.allowAccess)
    expect(host.querySelector('[data-matrix-apple-mac-open-settings="calendar"]')?.textContent).toBe(
      en.actions.openSystemSettings
    )
  })

  it('turns a source off without asking macOS', async () => {
    const appleMac = bridge(snapshot({ enabled: { reminders: true } }))
    appleMac.appleMacSetSourceEnabled.mockResolvedValue(snapshot())
    renderSettings({ bridge: appleMac })
    await waitFor(() => expect(statusOf('reminders')).toBe('ready'))

    fireEvent.click(switchFor('reminders'))

    expect(appleMac.appleMacSetSourceEnabled).toHaveBeenCalledWith('reminders', false)
    expect(appleMac.appleMacSetSourceEnabled.mock.calls[0]).toHaveLength(2)
    await waitFor(() => expect(statusOf('reminders')).toBe('off'))
    expect(switchFor('reminders').getAttribute('aria-checked')).toBe('false')
  })

  it('asks macOS from Allow access, then reads the status again', async () => {
    const needs = snapshot({ enabled: { contacts: true }, sources: { contacts: 'needs_permission' } })
    const appleMac = bridge(needs)
    appleMac.appleMacRequestPermission.mockResolvedValue({
      source: 'contacts',
      granted: true,
      state: 'ready',
      settingsUrl: APPLE_MAC_SETTINGS_URLS.contacts
    })
    renderSettings({ bridge: appleMac })
    await waitFor(() => expect(statusOf('contacts')).toBe('needs_permission'))

    appleMac.appleMacStatus.mockResolvedValue(snapshot({ enabled: { contacts: true } }))
    fireEvent.click(host.querySelector('[data-matrix-apple-mac-allow="contacts"]')!)

    expect(appleMac.appleMacRequestPermission).toHaveBeenCalledWith('contacts')
    await waitFor(() => expect(statusOf('contacts')).toBe('ready'))
    expect(appleMac.appleMacStatus).toHaveBeenCalledTimes(2)
    expect(host.querySelector('[data-matrix-apple-mac-allow="contacts"]')).toBeNull()
  })

  it('opens System Settings for the source, and says so when it could not', async () => {
    const appleMac = bridge(snapshot({ enabled: { calendar: true }, sources: { calendar: 'needs_permission' } }))
    renderSettings({ bridge: appleMac })
    await waitFor(() => expect(statusOf('calendar')).toBe('needs_permission'))

    fireEvent.click(host.querySelector('[data-matrix-apple-mac-open-settings="calendar"]')!)
    expect(appleMac.appleMacOpenSettings).toHaveBeenCalledWith('calendar')
    await waitFor(() => expect(appleMac.appleMacOpenSettings).toHaveBeenCalledTimes(1))
    expect(screen.queryByText(en.actions.openSettingsFailed)).toBeNull()

    appleMac.appleMacOpenSettings.mockRejectedValueOnce(new Error('matrix_apple_mac_settings_url_forbidden'))
    fireEvent.click(host.querySelector('[data-matrix-apple-mac-open-settings="calendar"]')!)

    expect(await screen.findByText(en.actions.openSettingsFailed)).toBeTruthy()
    expect(screen.queryByText('matrix_apple_mac_settings_url_forbidden')).toBeNull()
  })

  it('shows a closed Notes or Mail app inline, with the locked hint', async () => {
    renderSettings({
      bridge: bridge(
        snapshot({ enabled: { notes: true, mail: true }, sources: { notes: 'app_not_running', mail: 'app_not_running' } })
      )
    })

    await waitFor(() => expect(statusOf('notes')).toBe('app_not_running'))
    expect(statusOf('mail')).toBe('app_not_running')
    expect(screen.getAllByText(en.status.appNotRunning)).toHaveLength(2)
    expect(screen.getByText(en.actions.openNotes)).toBeTruthy()
    expect(screen.getByText(en.actions.openMail)).toBeTruthy()
    expect(host.querySelector('[data-matrix-apple-mac-allow]')).toBeNull()
  })

  it('shows a macOS restriction with a quiet System Settings link only', async () => {
    renderSettings({ bridge: bridge(snapshot({ enabled: { reminders: true }, sources: { reminders: 'restricted' } })) })

    await waitFor(() => expect(statusOf('reminders')).toBe('restricted'))
    expect(screen.getByText(en.status.restricted)).toBeTruthy()
    expect(screen.getByText(en.settingsHint.reminders)).toBeTruthy()
    expect(host.querySelector('[data-matrix-apple-mac-open-settings="reminders"]')).toBeTruthy()
    expect(host.querySelector('[data-matrix-apple-mac-allow="reminders"]')).toBeNull()
  })

  it('says when this Mac is locked', async () => {
    renderSettings({ bridge: bridge(snapshot({ screenLocked: true })) })

    const banner = await waitFor(() => {
      const node = host.querySelector('[data-matrix-apple-mac-banner="locked"]')
      expect(node).toBeTruthy()

      return node as HTMLElement
    })

    expect(within(banner).getByText(en.banner.macLockedTitle)).toBeTruthy()
    expect(banner.textContent).toContain(en.banner.macLockedBody)
  })

  it('reads again when the window regains focus, so a grant in System Settings shows Ready', async () => {
    const appleMac = bridge(snapshot({ enabled: { calendar: true }, sources: { calendar: 'needs_permission' } }))
    renderSettings({ bridge: appleMac })
    await waitFor(() => expect(statusOf('calendar')).toBe('needs_permission'))

    appleMac.appleMacStatus.mockResolvedValue(snapshot({ enabled: { calendar: true } }))
    act(() => {
      window.dispatchEvent(new Event('focus'))
    })

    await waitFor(() => expect(statusOf('calendar')).toBe('ready'))
    expect(appleMac.appleMacStatus).toHaveBeenCalledTimes(2)
  })

  it('reads again from Refresh', async () => {
    const appleMac = bridge()
    renderSettings({ bridge: appleMac })
    await loaded()

    fireEvent.click(host.querySelector('[data-matrix-apple-mac-refresh]')!)

    await waitFor(() => expect(appleMac.appleMacStatus).toHaveBeenCalledTimes(2))
  })

  it('settles Refresh even when a toggle starts while the read is in flight', async () => {
    const appleMac = bridge()
    renderSettings({ bridge: appleMac })
    await loaded()

    const read = deferred<AppleMacStatusSnapshot>()
    appleMac.appleMacStatus.mockReturnValueOnce(read.promise)
    appleMac.appleMacSetSourceEnabled.mockResolvedValue(snapshot({ enabled: { calendar: true } }))
    const refresh = host.querySelector<HTMLButtonElement>('[data-matrix-apple-mac-refresh]')!
    fireEvent.click(refresh)
    expect(refresh.disabled).toBe(true)

    fireEvent.click(switchFor('calendar'))
    await waitFor(() => expect(statusOf('calendar')).toBe('ready'))
    await act(async () => read.resolve(snapshot()))

    expect(host.querySelector<HTMLButtonElement>('[data-matrix-apple-mac-refresh]')!.disabled).toBe(false)
    // The older read never undoes the newer toggle.
    expect(statusOf('calendar')).toBe('ready')
  })

  it('keeps a grant when a focus read sampled during the prompt arrives late', async () => {
    const appleMac = bridge()
    const grant = deferred<AppleMacStatusSnapshot>()
    const focus = deferred<AppleMacStatusSnapshot>()
    appleMac.appleMacSetSourceEnabled.mockReturnValueOnce(grant.promise)
    renderSettings({ bridge: appleMac })
    await loaded()

    fireEvent.click(switchFor('calendar'))
    appleMac.appleMacStatus.mockReturnValueOnce(focus.promise)
    act(() => {
      window.dispatchEvent(new Event('focus'))
    })
    await act(async () => grant.resolve(snapshot({ enabled: { calendar: true } })))
    expect(statusOf('calendar')).toBe('ready')

    const denied = snapshot({ enabled: { calendar: true }, sources: { calendar: 'needs_permission' } })
    await act(async () => focus.resolve(denied))
    expect(statusOf('calendar')).toBe('ready')
    expect(switchFor('calendar').disabled).toBe(false)

    // A read started after the grant can still report a subsequent revocation.
    appleMac.appleMacStatus.mockResolvedValueOnce(denied)
    fireEvent.click(host.querySelector('[data-matrix-apple-mac-refresh]')!)
    await waitFor(() => expect(statusOf('calendar')).toBe('needs_permission'))
  })

  it('keeps Allow access settled while another source returns a pre-grant snapshot', async () => {
    const appleMac = bridge(snapshot({ enabled: { contacts: true }, sources: { contacts: 'needs_permission' } }))
    const grant = deferred<AppleMacPermissionRequestResult>()
    const notes = deferred<AppleMacStatusSnapshot>()
    const read = deferred<AppleMacStatusSnapshot>()
    appleMac.appleMacRequestPermission.mockReturnValueOnce(grant.promise)
    appleMac.appleMacSetSourceEnabled.mockReturnValueOnce(notes.promise)
    renderSettings({ bridge: appleMac })
    await loaded()

    appleMac.appleMacStatus.mockReturnValueOnce(read.promise)
    fireEvent.click(host.querySelector('[data-matrix-apple-mac-allow="contacts"]')!)
    fireEvent.click(switchFor('notes'))
    await act(async () =>
      grant.resolve({ source: 'contacts', granted: true, state: 'ready', settingsUrl: APPLE_MAC_SETTINGS_URLS.contacts })
    )
    await act(async () =>
      notes.resolve(snapshot({ enabled: { contacts: true, notes: true }, sources: { contacts: 'needs_permission' } }))
    )
    await act(async () => read.reject(new Error('unavailable')))
    expect(statusOf('notes')).toBe('ready')
    expect(statusOf('contacts')).toBe('ready')
    expect(host.querySelector('[data-matrix-apple-mac-banner="unavailable"]')).toBeTruthy()
  })

  it('reverts a failed toggle with an inline error, and Try again repeats it', async () => {
    const appleMac = bridge()
    appleMac.appleMacSetSourceEnabled.mockRejectedValueOnce(new Error('apple_session_ended'))
    renderSettings({ bridge: appleMac })
    await loaded()

    fireEvent.click(switchFor('mail'))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(en.settings.toggleFailed)
    expect(screen.queryByText(/apple_session_ended/)).toBeNull()
    expect(switchFor('mail').getAttribute('aria-checked')).toBe('false')
    expect(statusOf('mail')).toBe('off')
    expect(switchFor('mail').disabled).toBe(false)

    appleMac.appleMacSetSourceEnabled.mockResolvedValueOnce(snapshot({ enabled: { mail: true } }))
    fireEvent.click(within(alert).getByRole('button', { name: en.settings.tryAgain }))

    await waitFor(() => expect(statusOf('mail')).toBe('ready'))
    expect(appleMac.appleMacSetSourceEnabled).toHaveBeenLastCalledWith('mail', true, { requestPermission: true })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByText(en.settings.disclosure)).toBeTruthy()
  })

  it('keeps a row’s request from blocking another row', async () => {
    const appleMac = bridge()
    const calendar = deferred<AppleMacStatusSnapshot>()
    appleMac.appleMacSetSourceEnabled.mockImplementation((source: AppleMacSource) =>
      source === 'calendar' ? calendar.promise : Promise.resolve(snapshot({ enabled: { calendar: true, notes: true } }))
    )
    renderSettings({ bridge: appleMac })
    await loaded()

    fireEvent.click(switchFor('calendar'))
    fireEvent.click(switchFor('notes'))

    await waitFor(() => expect(statusOf('notes')).toBe('ready'))
    // Calendar's own request is still in flight: its switch stays on and held.
    expect(statusOf('calendar')).toBe('checking')
    expect(switchFor('calendar').getAttribute('aria-checked')).toBe('true')

    // Its older answer still settles its own row, without undoing Notes.
    await act(async () =>
      calendar.resolve(snapshot({ enabled: { calendar: true }, sources: { calendar: 'needs_permission' } }))
    )

    expect(statusOf('calendar')).toBe('needs_permission')
    expect(statusOf('notes')).toBe('ready')
  })

  it('offers Try again when the first status read fails', async () => {
    const appleMac = bridge()
    appleMac.appleMacStatus.mockRejectedValueOnce(new Error('apple_session_ended'))
    renderSettings({ bridge: appleMac })

    expect(await screen.findByText(en.settings.loadFailed)).toBeTruthy()
    expect(host.querySelector('[data-matrix-apple-mac-switch]')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: en.settings.tryAgain }))

    await loaded()
    expect(screen.queryByText(en.settings.loadFailed)).toBeNull()
  })

  it('keeps the last rows and says Apple apps are unavailable when a later read fails', async () => {
    const appleMac = bridge(snapshot({ enabled: { calendar: true } }))
    renderSettings({ bridge: appleMac })
    await waitFor(() => expect(statusOf('calendar')).toBe('ready'))

    appleMac.appleMacStatus.mockRejectedValueOnce(new Error('unavailable'))
    act(() => {
      window.dispatchEvent(new Event('focus'))
    })

    await waitFor(() => expect(host.querySelector('[data-matrix-apple-mac-banner="unavailable"]')).toBeTruthy())
    expect(screen.getByText(en.banner.unavailableTitle)).toBeTruthy()
    expect(statusOf('calendar')).toBe('ready')
  })

  it('says Apple apps are unavailable when an enabled source cannot be read natively', async () => {
    const unreachable = snapshot({ enabled: { calendar: true } })
    renderSettings({ bridge: bridge({ ...unreachable, sources: { ...unreachable.sources, calendar: 'off' } }) })

    await waitFor(() => expect(host.querySelector('[data-matrix-apple-mac-banner="unavailable"]')).toBeTruthy())
    expect(switchFor('calendar').getAttribute('aria-checked')).toBe('true')
    expect(statusOf('calendar')).toBeUndefined()
  })

  it('draws nothing off a Mac or without the bridge', () => {
    const appleMac = bridge()
    const offMac = renderSettings({ bridge: appleMac, platform: 'Win32' })

    expect(offMac.container.innerHTML).toBe('')
    expect(appleMac.appleMacStatus).not.toHaveBeenCalled()
    cleanup()

    expect(renderSettings({ bridge: undefined }).container.innerHTML).toBe('')
    cleanup()

    const older = { appleMacStatus: vi.fn() } as unknown as MatrixAppleMacBridge
    expect(renderSettings({ bridge: older }).container.innerHTML).toBe('')
  })

  it('speaks the window’s language with the locked copy', async () => {
    renderSettings({ locale: 'vi' })

    expect(screen.getByRole('heading', { name: 'Ứng dụng Apple trên máy Mac này' })).toBeTruthy()
    await waitFor(() => expect(statusOf('calendar')).toBe('off'))
    expect(screen.getAllByText('Tắt')).toHaveLength(APPLE_MAC_SOURCES.length)
    expect(switchFor('calendar').getAttribute('aria-label')).toBe('Lịch')
  })

  it('maps each row’s state from the snapshot and its own request', () => {
    const ready = snapshot({ enabled: { calendar: true } })

    expect(appleMacRowState(null, 'calendar', false, false)).toBe('checking')
    expect(appleMacRowState(ready, 'calendar', true, true)).toBe('checking')
    expect(appleMacRowState(ready, 'calendar', true, false)).toBe('ready')
    expect(appleMacRowState(ready, 'calendar', false, false)).toBe('off')
  })
})
