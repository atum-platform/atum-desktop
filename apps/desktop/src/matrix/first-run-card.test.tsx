// @vitest-environment jsdom
import { useStore } from '@nanostores/react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { FIRST_RUN_GREETING_RETRY_MS } from '@/app/connections/first-run-controller'
import { resetFirstRunForTests } from '@/app/connections/first-run-store'
import { I18nProvider, type Locale } from '@/i18n'

import type { MatrixRoom, MatrixSnapshot, MatrixUiBridge } from '../../shared/matrix'
import { MATRIX_ASSISTANT_ROOM_TYPE } from '../../shared/matrix-assistant-room'
import type { MatrixGoogleConnectionBridge } from '../../shared/matrix-google-connections'

import { MatrixFirstRunCard, matrixFirstRunPlace, MatrixFolderAccessRecovery } from './first-run-card'
import { $firstRunGreetingSent, firstRunGreetingSeed, resetFirstRunGreetingForTests, sendFirstRunGreeting } from './first-run-greeting'
import { AssistantGreeting } from './greeting'

const owner = { userId: '@minh:test', deviceId: 'MAC' }
const atum = { userId: '@atum:test', deviceId: 'ATUM' }
const moon = { userId: '@moon:test', deviceId: 'MOON' }
const ATUM_PRINCIPAL = '00000000-0000-4000-8000-576f18824476'
const MOON_PRINCIPAL = '00000000-0000-4000-8000-951c747b3afc'

const chat = (id: string, agent = atum.userId): MatrixRoom => ({
  id,
  name: 'Atum',
  membership: 'join',
  encrypted: true,
  assistant: true,
  roomType: MATRIX_ASSISTANT_ROOM_TYPE,
  participants: [
    { userId: owner.userId, membership: 'join' },
    { userId: agent, membership: 'invite' }
  ]
})

const base: MatrixSnapshot = {
  state: 'ready',
  identity: owner,
  assistant: atum,
  ownProfile: { userId: owner.userId, displayName: 'Minh', avatarMxc: null },
  rooms: [],
  roomId: null,
  messages: [],
  error: null,
  firstRunMarker: 'unseen',
  firstRunWelcome: 'open',
  firstRun: 'offer',
  firstRunOpen: true,
  googleAssistant: { state: 'connect' },
  agents: [
    {
      principal: ATUM_PRINCIPAL,
      userId: atum.userId,
      name: 'Atum',
      isDefault: true,
      ready: true,
      hermes: 'ready',
      atumModel: true
    },
    {
      principal: MOON_PRINCIPAL,
      userId: moon.userId,
      name: 'Moon',
      isDefault: false,
      ready: true,
      hermes: 'ready',
      atumModel: true
    }
  ]
}

function googleBridge(onOpen?: () => void): MatrixGoogleConnectionBridge & { connect: ReturnType<typeof vi.fn> } {
  let connected = false
  const status = {
    available: true,
    sources: [
      {
        id: 'mail',
        groupId: 'account',
        provider: 'google' as const,
        kind: 'email' as const,
        label: 'minh@example.com',
        state: 'connected' as const,
        enabled: true
      }
    ]
  }

  return {
    status: vi.fn(async () => ({ status: connected ? status : { available: true, sources: [] } })),
    connect: vi.fn(async () => {
      onOpen?.()
      connected = true
      return { status }
    }),
    disconnect: vi.fn(async () => ({ status })),
    setSourcePreferences: vi.fn(async () => ({ status }))
  }
}

function bridge(google = googleBridge()) {
  const start = vi.fn(async () => {})
  const decline = vi.fn(async () => {})

  let sourceView = {
    gates: { google: false, folders: false, messages: false, browser: false, location: false, team_spaces: false },
    sources: [
      { kind: 'google.mail', optOutGate: 'google', availability: 'unavailable' as const, grantable: true },
      { kind: 'mac.files', optOutGate: 'folders', availability: 'unavailable' as const, grantable: true }
    ]
  }

  const set = vi.fn(async (gate: keyof typeof sourceView.gates, enabled: boolean) => {
    sourceView = { ...sourceView, gates: { ...sourceView.gates, [gate]: enabled } }

    return sourceView
  })

  const value = {
    agentSources: { read: vi.fn(async () => sourceView), set },
    googleConnections: google,
    firstRun: { start, allow: vi.fn(), decline, finish: vi.fn() },
    permissions: {
      status: vi.fn(async () => ({
        platform: 'macos',
        permissions: {
          accessibility: 'not-granted',
          screen: 'not-granted',
          microphone: 'not-determined',
          automation: 'manual-check',
          files: 'manual-check',
          fullDisk: 'granted',
          location: 'not-determined'
        }
      })),
      openSettings: vi.fn(async () => {}),
      watch: vi.fn(() => () => {})
    }
  } as unknown as MatrixUiBridge

  window.atumMatrix = value

  return { decline, google, set, start, value }
}

const WELCOME = 'Hi, I’m Atum. Connect what you’d like me to learn from.'

function show(snapshot = base, locale: Locale = 'en', props: Partial<Parameters<typeof MatrixFirstRunCard>[0]> = { greeting: WELCOME }) {
  return render(
    <I18nProvider configClient={null} initialLocale={locale}>
      <MatrixFirstRunCard roomId="!atum:test" snapshot={snapshot} {...props} />
    </I18nProvider>
  )
}

const row = (gate: string) => window.document.querySelector<HTMLElement>(`[data-atum-ask="${gate}"]`)
const askState = () => window.document.querySelector<HTMLElement>('[data-atum-first-run-ask]')?.dataset.atumFirstRunAsk

/** Choose what to connect: the full list in place of the ask row. */
async function choose() {
  fireEvent.click(await screen.findByRole('button', { name: 'Choose what to connect' }))
  await waitFor(() => expect(row('google')).not.toBeNull())
}

const permissionsSnapshot = (fullDisk: string) => ({
  platform: 'macos',
  permissions: {
    accessibility: 'not-granted',
    screen: 'not-granted',
    microphone: 'not-determined',
    automation: 'manual-check',
    files: 'manual-check',
    fullDisk,
    location: 'not-determined'
  }
})

/** A Mac where folders and Messages still need macOS: Documents not asked yet, Full Disk Access not granted. */
function macBridge() {
  const order: string[] = []
  const made = bridge(googleBridge(() => { order.push('google browser') }))
  const value = made.value as unknown as Record<string, unknown>
  let fullDisk = 'not-granted'
  let listener: ((snapshot: ReturnType<typeof permissionsSnapshot>) => void) | undefined

  const folders = (mac: 'not-asked' | 'granted') => ({ platform: 'macos' as const, folders: [{ id: 'documents', kind: 'documents' as const, shared: true, mac }] })

  const apply = vi.fn(async () => {
    order.push('folders prompt')

    return folders('granted')
  })

  value.folderAccess = { read: vi.fn(async () => folders('not-asked')), apply, add: vi.fn(), remove: vi.fn() }

  const openSettings = vi.fn(async () => {
    order.push('full disk pane')
  })

  const watch = vi.fn((next: typeof listener) => {
    listener = next

    return () => {
      listener = undefined
    }
  })
  value.permissions = {
    status: vi.fn(async () => permissionsSnapshot(fullDisk)),
    openSettings,
    watch
  }

  const agentSources = value.agentSources as { read: ReturnType<typeof vi.fn>; set: ReturnType<typeof vi.fn> }
  type View = { sources: unknown[] }
  const read = agentSources.read.getMockImplementation() as () => Promise<View>
  const set = agentSources.set.getMockImplementation() as (gate: string, enabled: boolean) => Promise<View>

  const withMessages = <T extends { sources: unknown[] }>(view: T) => ({
    ...view,
    sources: [...view.sources, { kind: 'mac.message-metadata', optOutGate: 'messages', availability: 'unavailable', grantable: true }]
  })

  agentSources.read.mockImplementation(async () => withMessages(await read()))
  agentSources.set.mockImplementation(async (gate: string, enabled: boolean) => withMessages(await set(gate, enabled)))

  return {
    ...made,
    apply,
    openSettings,
    order,
    watch,
    grantFullDisk() {
      fullDisk = 'granted'
      listener?.(permissionsSnapshot('granted'))
    }
  }
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  resetFirstRunForTests()
  resetFirstRunGreetingForTests()
  window.localStorage.clear()
  Reflect.deleteProperty(window, 'atumMatrix')
})

describe('first-run account and conversation fences', () => {
  it('shows only in the new account primary conversation, never an answered or unknown marker', () => {
    expect(matrixFirstRunPlace(base)).toBe(true)

    const first = { ...base, rooms: [chat('!first:test')], roomId: '!first:test' }
    expect(matrixFirstRunPlace(first, '!first:test')).toBe(true)

    const second = { ...first, rooms: [chat('!first:test'), chat('!second:test')], roomId: '!second:test' }
    expect(matrixFirstRunPlace(second, '!second:test')).toBe(false)
    expect(matrixFirstRunPlace(second, '!first:test')).toBe(false)

    const moonsChat = {
      ...base,
      assistant: moon,
      rooms: [chat('!moon:test', moon.userId)],
      roomId: '!moon:test'
    }

    expect(matrixFirstRunPlace(moonsChat, '!moon:test')).toBe(false)
    expect(matrixFirstRunPlace({ ...base, firstRunMarker: 'unknown' })).toBe(false)
    expect(matrixFirstRunPlace({ ...base, firstRunOpen: undefined })).toBe(false)
  })

  it('belongs only to an account whose durable welcome record says open', () => {
    for (const firstRunWelcome of ['done', 'dismissed', 'unseen', 'unknown', undefined] as const) {
      expect(matrixFirstRunPlace({ ...base, firstRunWelcome }), String(firstRunWelcome)).toBe(false)
    }
  })

  it('is independent of where the primary assistant answers', () => {
    expect(matrixFirstRunPlace({ ...base, firstRun: undefined })).toBe(true)
  })
})

describe('the welcome and the minute-one row (NF-2, owner decision B2)', () => {
  it('shows Connect Google · Not now beside the welcome, and nothing else', async () => {
    const { google } = bridge()
    const view = show()

    expect(screen.getByText(WELCOME)).toBeTruthy()
    expect(view.container.querySelector('input, textarea, form')).toBeNull()
    expect(view.container.querySelectorAll('[data-atum-first-run-connections]')).toHaveLength(1)
    expect(await screen.findByRole('button', { name: 'Connect Google' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Not now' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Sure|Choose what to connect/u })).toBeNull()
    expect(row('folders')).toBeNull()
    expect(view.container.querySelector('[data-matrix-google-nudge], [data-matrix-starter-notice]')).toBeNull()
    await waitFor(() => expect(google.status).toHaveBeenCalledOnce())
    expect(google.connect).not.toHaveBeenCalled()
  })

  it('never waits on the welcome: the row is usable at T=0 while the welcome is still being written', async () => {
    vi.useFakeTimers()
    const { google } = bridge()
    const resend = vi.fn(async () => {})
    const view = show(base, 'en', { greetingPending: true, resendGreeting: resend })

    const pending = view.container.querySelector<HTMLElement>('[data-matrix-first-run-greeting="pending"]')
    expect(pending).not.toBeNull()
    expect(pending?.classList.contains('atum-typing-bubble')).toBe(true)
    expect(pending?.getAttribute('role')).toBe('status')
    expect(pending?.getAttribute('aria-label')).toBe('Atum is writing…')
    const dots = pending?.querySelectorAll('.atum-typing-dot')
    expect(dots).toHaveLength(3)

    for (const dot of dots ?? []) {
      expect(dot.className).toContain('motion-reduce:animate-none')
      expect(dot.className).not.toContain('animate-pulse')
    }

    // T=0: the row is already there, before any welcome, retry or quiet line.
    expect(view.container.querySelector('[data-atum-first-run-connections="ask"]')).not.toBeNull()
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    const connect = screen.getByRole('button', { name: 'Connect Google' }) as HTMLButtonElement
    expect(connect.disabled).toBe(false)
    expect(view.container.textContent).not.toMatch(/Hi Minh|rename me/u)
    fireEvent.click(connect)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(google.connect).toHaveBeenCalledExactlyOnceWith('google')
  })

  it('never stands in a ready-made greeting: a typing bubble, then a retry, then one quiet line', () => {
    vi.useFakeTimers()
    bridge()
    const resend = vi.fn(async () => {})
    show(base, 'en', { greetingPending: true, resendGreeting: resend })

    act(() => void vi.advanceTimersByTime(FIRST_RUN_GREETING_RETRY_MS))
    expect(resend).toHaveBeenCalledOnce()
    expect(screen.getByText('Taking a little longer…')).toBeTruthy()

    act(() => void vi.advanceTimersByTime(FIRST_RUN_GREETING_RETRY_MS))
    expect(screen.getByText('Atum isn’t answering yet.')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(resend).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Taking a little longer…')).toBeTruthy()
  })

  it('a welcome that arrives late replaces the waiting state', () => {
    vi.useFakeTimers()
    bridge()
    const resend = vi.fn(async () => {})
    const view = show(base, 'en', { greetingPending: true, resendGreeting: resend })

    act(() => void vi.advanceTimersByTime(FIRST_RUN_GREETING_RETRY_MS * 2))
    view.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixFirstRunCard greeting={WELCOME} roomId="!atum:test" snapshot={base} />
      </I18nProvider>
    )

    expect(screen.getByText(WELCOME)).toBeTruthy()
    expect(view.container.querySelector('[data-matrix-first-run-greeting="generated"]')?.classList.contains('matrix-chat-bubble')).toBe(true)
    expect(screen.queryByText('Atum isn’t answering yet.')).toBeNull()
  })

  it('arms the retry and quiet timers reactively when $firstRunGreetingSent fires without a new snapshot', () => {
    vi.useFakeTimers()
    bridge()
    const roomId = '!reactive:test'
    const seed = firstRunGreetingSeed('en', 'Minh')
    const resend = vi.fn(async () => {})

    function ReactiveHost() {
      const sent = useStore($firstRunGreetingSent)

      return (
        <I18nProvider configClient={null} initialLocale="en">
          <MatrixFirstRunCard greetingPending={sent.has(roomId)} resendGreeting={resend} roomId={roomId} snapshot={base} />
        </I18nProvider>
      )
    }

    const view = render(<ReactiveHost />)
    expect(view.container.querySelector('[data-matrix-first-run-greeting="pending"]')).not.toBeNull()

    // Before sendFirstRunGreeting fires, no timer is armed.
    act(() => void vi.advanceTimersByTime(FIRST_RUN_GREETING_RETRY_MS))
    expect(resend).not.toHaveBeenCalled()

    // Trigger sendFirstRunGreeting with a hanging send: $firstRunGreetingSent flips reactively and arms the 20s timer.
    act(() => {
      void sendFirstRunGreeting(roomId, seed, () => new Promise(() => {}))
    })

    act(() => void vi.advanceTimersByTime(FIRST_RUN_GREETING_RETRY_MS))
    expect(resend).toHaveBeenCalledOnce()
    expect(screen.getByText('Taking a little longer…')).toBeTruthy()

    act(() => void vi.advanceTimersByTime(FIRST_RUN_GREETING_RETRY_MS))
    expect(screen.getByText('Atum isn’t answering yet.')).toBeTruthy()
    expect(view.container.querySelector('[data-atum-first-run-connections]')).not.toBeNull()
  })

  it.each(['account', 'source'])('Connect Google takes one browser trip with %s confirmation and admits first learning once', async confirmation => {
    const { google, set, start } = bridge()
    if (confirmation === 'account') {
      google.connect.mockResolvedValue({ status: { available: true, accountState: 'ready', accountCapabilities: { gmail: 'granted', calendar: 'granted', drive: 'granted' }, sources: [] } })
    }
    show()

    fireEvent.click(await screen.findByRole('button', { name: 'Connect Google' }))
    await waitFor(() => expect(google.connect).toHaveBeenCalledExactlyOnceWith('google'))
    await waitFor(() => expect(set).toHaveBeenCalledExactlyOnceWith('google', true))
    await waitFor(() => expect(start).toHaveBeenCalledExactlyOnceWith({ locale: 'en', ending: 'done', roomId: '!atum:test' }))
    await waitFor(() => expect(askState()).toBe('done'))
    expect(screen.getByText('Google · Connected')).toBeTruthy()
    expect(google.connect).toHaveBeenCalledOnce()
  })

  it('keeps Google available to retry when the last connected status is degraded', async () => {
    const { google, set, start } = bridge()
    google.connect.mockResolvedValue({ status: { available: true, sources: [], accountState: 'ready', degraded: true } })
    show()

    fireEvent.click(await screen.findByRole('button', { name: 'Connect Google' }))
    await waitFor(() => expect(google.connect).toHaveBeenCalledOnce())
    expect(await screen.findByRole('button', { name: 'Connect Google' })).toBeTruthy()
    expect(set).not.toHaveBeenCalled()
    expect(start).not.toHaveBeenCalled()
    expect(askState()).toBe('ask')
  })

  it('connects an already-signed-in Google account on its own, without closing the welcome before it arrives', async () => {
    const { google, set, start } = bridge()
    const signedIn = { ...base, googleAssistant: { state: 'ready' as const, services: { gmail: true, send: true, calendar: true, drive: true } } }
    show(signedIn, 'en', { greetingPending: true })

    await waitFor(() => expect(set).toHaveBeenCalledExactlyOnceWith('google', true))
    await waitFor(() => expect(askState()).toBe('done'))
    expect(google.connect).not.toHaveBeenCalled()
    // First learning would close the welcome before it arrives: it starts with a person's own answer, never here.
    expect(start).not.toHaveBeenCalled()
  })

  it('never asks for folders, Full Disk Access (and its restart) or Mac access in minute one', async () => {
    const { apply, google, openSettings, set } = macBridge()
    const view = show()

    expect(await screen.findByRole('button', { name: 'Connect Google' })).toBeTruthy()
    await waitFor(() => expect(google.status).toHaveBeenCalled())
    expect(apply).not.toHaveBeenCalled()
    expect(openSettings).not.toHaveBeenCalled()
    expect(set).not.toHaveBeenCalledWith('folders', true)
    expect(set).not.toHaveBeenCalledWith('messages', true)
    expect(row('folders')).toBeNull()
    expect(row('messages')).toBeNull()
    expect(view.container.textContent).not.toMatch(/Full Disk Access|Restart Atum|Remote Login|SSH|password/iu)
  })

  it('Not now asks nothing more, declines learning when nothing is connected, and leaves Settings one tap away', async () => {
    const { decline, google, set, start } = bridge()
    show()

    fireEvent.click(await screen.findByRole('button', { name: 'Not now' }))
    await waitFor(() => expect(decline).toHaveBeenCalledOnce())
    expect(askState()).toBe('later')
    expect(screen.queryByRole('button', { name: 'Connect Google' })).toBeNull()
    expect(start).not.toHaveBeenCalled()
    expect(set).not.toHaveBeenCalled()
    expect(google.connect).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: /Manage in Settings/u })).toBeTruthy()
  })

  it('keeps the full list after a skipped welcome, with no separate Google chip', async () => {
    bridge()
    show(base, 'en', { greeting: WELCOME, skipped: true })

    await waitFor(() => expect(row('google')).not.toBeNull())
    expect(window.document.querySelector('[data-matrix-first-run="skipped"]')).not.toBeNull()
    expect(window.document.querySelector('[data-matrix-google-nudge]')).toBeNull()
  })
})

describe('just-in-time folder recovery', () => {
  it('shows one short line and one System Settings action only after macOS refuses the read', async () => {
    const openSettings = vi.fn(async () => {})
    const permissions = { status: vi.fn(), openSettings }

    const view = render(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixFolderAccessRecovery bridge={{ permissions }} snapshot={{ ...base, firstRun: 'offer' }} />
      </I18nProvider>
    )

    expect(view.container.querySelector('[data-matrix-folder-access-recovery]')).toBeNull()
    view.rerender(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixFolderAccessRecovery bridge={{ permissions }} snapshot={{ ...base, firstRun: 'blocked' }} />
      </I18nProvider>
    )

    expect(screen.getByText('macOS kept those folders closed.')).toBeTruthy()
    expect(screen.getAllByRole('button')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Open System Settings' }))
    await waitFor(() => expect(openSettings).toHaveBeenCalledExactlyOnceWith('files'))
  })
})

describe('ordinary empty chats', () => {
  it('do not repeat the first-run naming invitation', () => {
    for (const locale of ['en', 'vi', 'ja', 'zh', 'zh-hant'] as const) {
      render(
        <I18nProvider configClient={null} initialLocale={locale}>
          <AssistantGreeting brand id="atum" name="Atum" />
        </I18nProvider>
      )

      expect(window.document.querySelector('[data-matrix-greeting]')).not.toBeNull()
      expect(window.document.body.textContent).not.toContain('You can rename me anytime')
      cleanup()
    }
  })
})
