// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider, type Locale } from '@/i18n'

import type { MatrixIdentity } from '../../shared/matrix'
import { matrixGoogleBoundaryText } from '../../shared/matrix-google-boundary-copy'
import type {
  MatrixGoogleConnectionBridge,
  MatrixGoogleConnectionError,
  MatrixGoogleConnectionResult,
  MatrixGoogleConnectionStatus
} from '../../shared/matrix-google-connections'
import type { MatrixGoogleAssistantAccess } from '../../shared/matrix-google-tools'

import {
  MatrixGoogleConnectionSettings,
  MatrixGoogleDisclosure
} from './google-connection-settings'

const firstIdentity: MatrixIdentity = { userId: '@one:atum.test', deviceId: 'ONE' }
/** An account (hosted) connection, as the platform's granted scopes describe it. */
const hostedAccount = (overrides: Partial<MatrixGoogleConnectionStatus> = {}): MatrixGoogleConnectionStatus => ({
  available: true,
  sources: [],
  accountState: 'ready',
  accountCapabilities: { gmail: 'granted', calendar: 'granted', drive: 'granted' },
  ...overrides
})

const secondIdentity: MatrixIdentity = { userId: '@two:atum.test', deviceId: 'TWO' }

const connected = (overrides: Partial<MatrixGoogleConnectionStatus> = {}): MatrixGoogleConnectionStatus => ({
  available: true,
  sources: [
    {
      id: 'mail-1',
      groupId: 'group-one',
      provider: 'google',
      kind: 'email',
      label: 'minh@example.com',
      state: 'connected',
      enabled: true,
      writable: true
    },
    {
      id: 'calendar-1',
      groupId: 'group-one',
      provider: 'google',
      kind: 'calendar',
      label: 'Work',
      primary: true,
      state: 'connected',
      enabled: true
    },
    {
      id: 'drive-1',
      groupId: 'group-one',
      provider: 'google',
      kind: 'drive',
      label: 'minh@example.com',
      state: 'connected',
      enabled: true
    },
    {
      id: 'drive-2',
      groupId: 'group-two',
      provider: 'google',
      kind: 'drive',
      label: 'work@example.com',
      state: 'reconnect',
      enabled: false
    }
  ],
  ...overrides
})

function result(
  status: MatrixGoogleConnectionStatus | null,
  error?: MatrixGoogleConnectionError
): MatrixGoogleConnectionResult {
  if (error) {
    return { status: null, error }
  }

  return { status: status as MatrixGoogleConnectionStatus }
}

function bridge(
  status = connected()
): MatrixGoogleConnectionBridge &
  Record<'status' | 'connect' | 'disconnect' | 'setSourcePreferences', ReturnType<typeof vi.fn>> {
  return {
    status: vi.fn().mockResolvedValue(result(status)),
    connect: vi.fn().mockResolvedValue(result(status)),
    disconnect: vi.fn().mockResolvedValue(result(connected({ sources: [] }))),
    setSourcePreferences: vi.fn().mockResolvedValue(result(status))
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void

  const promise = new Promise<T>((next, fail) => {
    resolve = next
    reject = fail
  })

  return { promise, reject, resolve }
}

function renderSettings(
  options: {
    active?: boolean
    bridge?: MatrixGoogleConnectionBridge
    identity?: MatrixIdentity
    locale?: Locale
    assistant?: MatrixGoogleAssistantAccess
  } = {}
) {
  const currentBridge = Object.hasOwn(options, 'bridge') ? options.bridge : bridge()
  const locale = options.locale ?? 'en'

  const content = (next: { active: boolean; bridge?: MatrixGoogleConnectionBridge; identity: MatrixIdentity }) => (
    <I18nProvider configClient={null} initialLocale={locale}>
      <MatrixGoogleConnectionSettings assistant={options.assistant} {...next} />
    </I18nProvider>
  )

  const view = render(
    content({ active: options.active ?? true, bridge: currentBridge, identity: options.identity ?? firstIdentity })
  )

  return {
    ...view,
    bridge: currentBridge,
    update: (next: { active: boolean; bridge?: MatrixGoogleConnectionBridge; identity: MatrixIdentity }) =>
      view.rerender(content(next))
  }
}

afterEach(() => {
  cleanup()
})

describe('MatrixGoogleDisclosure', () => {
  it('warns about pausing Atum Free before offering the Google connect action', () => {
    render(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixGoogleDisclosure onContinue={vi.fn()} usesAtumFree />
      </I18nProvider>
    )

    const warning = screen.getByText('Connecting Google pauses any assistant using Atum Free.')
    const connect = screen.getByRole('button', { name: 'Connect Google' })
    expect(warning.compareDocumentPosition(connect) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it.each([
    ['en', 'Connect Google', 'If Google says this app isn’t verified, go back.'],
    ['vi', 'Kết nối Google', 'Nếu Google báo ứng dụng chưa được xác minh, hãy quay lại.'],
    ['zh', '连接 Google', '如果 Google 提示此应用未经验证，请返回。'],
    ['zh-hant', '連接 Google', '如果 Google 提示此應用程式未經驗證，請返回。'],
    ['ja', 'Google に接続', 'Google でこのアプリが未確認と表示されたら、戻ってください。']
  ] as const)('shows one direct action and one warning line in %s', (locale, action, warning) => {
    render(
      <I18nProvider configClient={null} initialLocale={locale}>
        <MatrixGoogleDisclosure busy={false} onContinue={vi.fn()} />
      </I18nProvider>
    )

    expect(screen.getAllByRole('button')).toHaveLength(1)
    expect(screen.getByRole('button', { name: action })).toBeTruthy()
    expect(screen.getByText(warning)).toBeTruthy()
    expect(screen.queryByText('Connecting Google pauses any assistant using Atum Free.')).toBeNull()
    expect(screen.queryByRole('list')).toBeNull()
  })
})

describe('MatrixGoogleConnectionSettings', () => {
  it('offers one enabled Connect Google that opens OAuth directly', async () => {
    const google = bridge(connected({ sources: [] }))
    renderSettings({ bridge: google, assistant: { state: 'connect' } })

    await screen.findByRole('button', { name: 'Connect Google' })
    expect(screen.queryByText('Connect Google for Gmail, Calendar and Google Drive.')).toBeNull()
    expect(screen.getByText('If Google says this app isn’t verified, go back.')).toBeTruthy()
    const button = screen.getByRole('button', { name: 'Connect Google' }) as HTMLButtonElement
    expect(button.disabled).toBe(false)
    fireEvent.click(button)
    await waitFor(() => expect(google.connect).toHaveBeenCalledWith('google'))
    expect(google.connect).toHaveBeenCalledTimes(1)
  })

  it('names each account, renders its sources, reports reconnect, and offers only what was not shared', async () => {
    const google = bridge()
    renderSettings({
      bridge: google,
      assistant: { state: 'ready', services: { gmail: true, send: true, calendar: true, drive: true } }
    })

    expect(await screen.findByText('Your assistants can use shared Google data and ask before sending or changing anything.')).toBeTruthy()
    expect(screen.getAllByTestId('matrix-google-group')).toHaveLength(2)
    expect(screen.getByText('Reconnect Google to keep using Gmail, Calendar and Google Drive.')).toBeTruthy()

    const [first, second] = screen.getAllByTestId('matrix-google-group')
    expect(first.textContent).toContain('minh@example.com')
    expect(first.querySelector('[data-matrix-google-missing]')).toBeNull()
    // Gmail, Calendar, Drive, in the order the consent names them; a named calendar keeps its name.
    expect([...first.querySelectorAll('label')].map(row => row.textContent)).toEqual([
      'Gmail',
      'CalendarWork',
      'Google Drive'
    ])
    // The second account shared only Drive: the rest is offered quietly, never asked for.
    expect(second.textContent).toContain('Not shared: Gmail, Calendar')

    fireEvent.click(screen.getByRole('switch', { name: 'Gmail: minh@example.com' }))
    await waitFor(() => expect(google.setSourcePreferences).toHaveBeenCalledWith([{ id: 'mail-1', enabled: false }]))

    fireEvent.click(screen.getByRole('button', { name: 'Allow' }))
    await waitFor(() => expect(google.connect).toHaveBeenCalledWith('google'))
    expect(screen.getByRole('button', { name: /Add another Google account|Waiting for Google…/ })).toBeTruthy()
  })

  it.each([
    [{ state: 'unavailable', reason: 'own_model' }, 'Google needs Atum’s AI, not your current model.'],
    [{ state: 'paused', reason: 'route' }, 'Waiting for Atum’s Google AI.'],
    [{ state: 'paused', reason: 'own_model' }, 'Switch to Atum’s AI to use Google.']
  ] as const)('says what the assistant can do: %o', async (assistant, line) => {
    renderSettings({ bridge: bridge(), assistant })

    expect(await screen.findByText(line)).toBeTruthy()
  })

  it('keeps Google discoverable when the assistant cannot use it and keeps accounts manageable', async () => {
    renderSettings({ bridge: bridge(connected({ sources: [] })), assistant: { state: 'unavailable', reason: 'route' } })
    expect(await screen.findByText('Google works when Atum’s Google AI is ready.')).toBeTruthy()
    expect(window.document.querySelector('[data-matrix-google-connections]')).not.toBeNull()

    cleanup()
    renderSettings({ bridge: bridge(), assistant: { state: 'unavailable', reason: 'route' } })
    expect(await screen.findByText('Google works when Atum’s Google AI is ready.')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Disconnect' }).length).toBeGreaterThan(0)
    // Nothing to offer: connecting would not help the assistant yet.
    expect(screen.queryByRole('button', { name: /Connect Google|Add another Google account|Allow/ })).toBeNull()

    // On a model the person brought, Google can't be used either: say why, offer nothing.
    cleanup()
    renderSettings({
      bridge: bridge(connected({ sources: [] })),
      assistant: { state: 'unavailable', reason: 'own_model' }
    })
    expect(await screen.findByText('Google needs Atum’s AI, not your current model.')).toBeTruthy()
    expect(window.document.querySelector('[data-matrix-google-connections]')).not.toBeNull()
  })

  it('asks before disconnecting an exact connection group', async () => {
    const google = bridge()
    renderSettings({ bridge: google })
    await screen.findAllByTestId('matrix-google-group')
    fireEvent.click(screen.getAllByRole('button', { name: 'Disconnect' })[0])
    // The dialog names the account and says plainly what stops and what stays.
    expect(await screen.findByText(`Disconnect ${connected().sources[0]!.label}?`)).toBeTruthy()
    expect(
      screen.getByText(
        'Your assistants stop accessing Gmail, Calendar and Google Drive right away, and Atum removes its searchable copy of your Google Drive files. Your files in Google, your Atum Drive, your notes and your past chats stay untouched.'
      )
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy()
    expect(google.disconnect).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect Google' }))
    await waitFor(() => expect(google.disconnect).toHaveBeenCalledWith('group-one'))
    // One quiet confirmation once it is done.
    expect(
      await screen.findByText('Google disconnected. Your assistants no longer have access to your Google account.')
    ).toBeTruthy()
  })

  it('titles the dialog generically when the account has no address', async () => {
    const google = bridge(
      connected({
        sources: [
          {
            id: 'cal',
            groupId: 'calendar-only',
            provider: 'google',
            kind: 'calendar',
            label: 'Team calendar',
            state: 'connected',
            enabled: true
          }
        ]
      })
    )
    renderSettings({ bridge: google })
    await screen.findAllByTestId('matrix-google-group')
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
    expect(await screen.findByText('Disconnect Google?')).toBeTruthy()
    expect(screen.queryByText('Disconnect Team calendar?')).toBeNull()
  })

  it('offers Reconnect Google when Google asks to be connected again', async () => {
    const google = bridge({ available: true, sources: [], accountState: 'attention' })
    renderSettings({ bridge: google })
    expect(await screen.findByText('Reconnect Google to keep using Gmail, Calendar and Google Drive.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Reconnect Google' }))
    await waitFor(() => expect(google.connect).toHaveBeenCalledWith('google'))
  })

  it('offers Reconnect Google for the account whatever the assistant can do now', async () => {
    renderSettings({
      bridge: bridge({ available: true, sources: [], accountState: 'attention' }),
      assistant: { state: 'unavailable', reason: 'not_configured' }
    })
    expect(await screen.findByRole('button', { name: 'Reconnect Google' })).toBeTruthy()
  })

  describe('hosted account Disconnect', () => {
    const hosted = (after: MatrixGoogleConnectionStatus['accountState']) => {
      const google = bridge({ available: true, sources: [], accountState: 'ready' })

      return Object.assign(google, {
        disconnectAccount: vi.fn(async () => result({ available: true, sources: [], accountState: after }))
      })
    }

    it('disconnects the account through the platform, never a per-Mac group, and says it is done', async () => {
      const google = hosted('disconnected')
      renderSettings({ bridge: google })

      fireEvent.click(await screen.findByRole('button', { name: 'Disconnect Google' }))
      expect(screen.getByText('Disconnect Google?')).toBeTruthy()
      fireEvent.click(screen.getAllByRole('button', { name: 'Disconnect Google' }).at(-1)!)

      await waitFor(() => expect(google.disconnectAccount).toHaveBeenCalledOnce())
      expect(google.disconnect).not.toHaveBeenCalled()
      expect(google.setSourcePreferences).not.toHaveBeenCalled()
      expect(
        await screen.findByText('Google disconnected. Your assistants no longer have access to your Google account.')
      ).toBeTruthy()
      // The platform confirms the revocation; the host clears the searchable copy later, so the line doesn't claim it.
      expect(screen.queryByText(/searchable|cleared/i)).toBeNull()
      expect(await screen.findByRole('button', { name: 'Connect Google' })).toBeTruthy()
    })

    it('keeps the dialog open with the failure line when the platform could not confirm the revocation', async () => {
      const google = hosted('attention')
      renderSettings({ bridge: google })

      fireEvent.click(await screen.findByRole('button', { name: 'Disconnect Google' }))
      fireEvent.click(screen.getAllByRole('button', { name: 'Disconnect Google' }).at(-1)!)

      expect(await screen.findByText('Couldn’t disconnect Google right now. Try again.')).toBeTruthy()
      expect(screen.queryByText(/Google disconnected/)).toBeNull()
      expect(screen.getByRole('dialog')).toBeTruthy()
    })

    it('offers no account Disconnect on a build whose bridge has none', async () => {
      renderSettings({ bridge: bridge(hostedAccount()) })
      await screen.findByText('Connected')
      expect(screen.queryByRole('button', { name: 'Disconnect Google' })).toBeNull()
    })
  })

  it('drops the Mac-only wording and keeps Atum Drive separate from Google', async () => {
    renderSettings({ bridge: bridge(hostedAccount()) })
    await screen.findByText('Connected')
    expect(screen.getByText('Gmail, Calendar and Google Drive for your assistants.')).toBeTruthy()
    expect(screen.getByText('Your Atum Drive files and notes stay separate from Google.')).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/this Mac|taint|fence/i)
  })

  it.each([
    ['claude', { state: 'unavailable', reason: 'own_model' }, 'Confirm model training is off on Claude to use Google with it.'],
    ['chatgpt', { state: 'paused', reason: 'own_model' }, 'Confirm model training is off on ChatGPT to use Google with it.'],
    ['atum_free', { state: 'paused', reason: 'own_model' }, 'Google is paused while this assistant uses Atum Free.']
  ] as const)('says what a %s assistant needs for Google', async (assistantPlan, assistant, line) => {
    render(
      <I18nProvider configClient={null} initialLocale="en">
        <MatrixGoogleConnectionSettings
          active
          assistant={assistant}
          assistantPlan={assistantPlan}
          bridge={bridge()}
          identity={firstIdentity}
        />
      </I18nProvider>
    )

    expect(await screen.findByText(line)).toBeTruthy()
  })

  it('invalidates old identity reads and hides safely while inactive', async () => {
    const oldRead = deferred<MatrixGoogleConnectionResult>()
    const google = bridge()
    google.status.mockReturnValueOnce(oldRead.promise).mockResolvedValueOnce(
      result(
        connected({
          sources: [
            {
              id: 'fresh',
              groupId: 'new',
              provider: 'google',
              kind: 'drive',
              label: 'Fresh Drive',
              state: 'connected',
              enabled: true
            }
          ]
        })
      )
    )
    const view = renderSettings({ bridge: google, identity: firstIdentity })
    view.update({ active: true, bridge: google, identity: secondIdentity })
    expect(await screen.findByText('Fresh Drive')).toBeTruthy()
    await act(async () =>
      oldRead.resolve(
        result(
          connected({
            sources: [
              {
                id: 'old',
                groupId: 'old',
                provider: 'google',
                kind: 'email',
                label: 'Old Gmail',
                state: 'connected',
                enabled: true
              }
            ]
          })
        )
      )
    )
    expect(screen.queryByText('Old Gmail')).toBeNull()

    view.update({ active: false, bridge: google, identity: secondIdentity })
    expect(screen.queryByTestId('matrix-google-connections')).toBeNull()
  })

  it('does not publish an old request failure after its bridge is replaced', async () => {
    const oldRead = deferred<MatrixGoogleConnectionResult>()
    const oldBridge = bridge()
    oldBridge.status.mockReturnValueOnce(oldRead.promise)
    const freshBridge = bridge(
      connected({
        sources: [
          {
            id: 'new',
            groupId: 'new',
            provider: 'google',
            kind: 'drive',
            label: 'Current Drive',
            state: 'connected',
            enabled: true
          }
        ]
      })
    )
    const view = renderSettings({ bridge: oldBridge })
    view.update({ active: true, bridge: freshBridge, identity: firstIdentity })
    expect(await screen.findByText('Current Drive')).toBeTruthy()
    await act(async () => oldRead.reject(new Error('old private failure')))
    expect(screen.getByText('Current Drive')).toBeTruthy()
    expect(screen.queryByText(/Couldn’t check your Google connection/)).toBeNull()
  })

  it('shows loading, unavailable configuration, and safe failures', async () => {
    const pending = deferred<MatrixGoogleConnectionResult>()
    const google = bridge()
    google.status.mockReturnValueOnce(pending.promise)
    renderSettings({ bridge: google })
    expect(screen.getByRole('button', { name: 'Refreshing…' })).toBeTruthy()
    await act(async () => pending.resolve({ status: null, error: 'unavailable' }))
    // Not configured in this build: the integration remains findable and says why.
    expect(await screen.findByText('Google connections aren’t available in this build.')).toBeTruthy()
    expect(window.document.querySelector('[data-matrix-google-connections]')).not.toBeNull()

    cleanup()
    const failing = bridge()
    failing.status.mockRejectedValueOnce(new Error('private auth detail'))
    renderSettings({ bridge: failing })
    expect(await screen.findByText(/Couldn’t check your Google connection/)).toBeTruthy()
    expect(screen.queryByText(/private auth detail/)).toBeNull()
  })

  it.each([
    // A read that fails for a moment: the saved connection stays (M-T2).
    ['busy', 'Google is temporarily unavailable. Your connection is still saved — try again in a moment.'],
    ['fence', 'Couldn’t update your Google connection. Try again.']
  ] as const)(
    'keeps a current identity’s groups and recovers through Refresh after %s',
    async (error, notice) => {
      const google = bridge()
      google.status
        .mockResolvedValueOnce(result(connected()))
        .mockResolvedValueOnce(result(null, error))
        .mockResolvedValueOnce(
          result(
            connected({
              sources: [
                {
                  id: 'recovered',
                  groupId: 'recovered',
                  provider: 'google',
                  kind: 'drive',
                  label: 'Recovered Drive',
                  state: 'connected',
                  enabled: true
                }
              ]
            })
          )
        )
      renderSettings({ bridge: google })
      await screen.findAllByTestId('matrix-google-group')

      fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
      expect(await screen.findByText(notice)).toBeTruthy()
      expect(screen.getAllByTestId('matrix-google-group')).toHaveLength(2)
      expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy()

      fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
      expect(await screen.findByText('Recovered Drive')).toBeTruthy()
    }
  )

  it.each(['cancelled', 'denied'] as const)('keeps connected groups after %s consent', async error => {
    const google = bridge()
    google.connect.mockResolvedValueOnce(result(null, error))
    renderSettings({ bridge: google })
    await screen.findAllByTestId('matrix-google-group')

    fireEvent.click(screen.getByRole('button', { name: 'Add another Google account' }))
    expect(await screen.findByText('Couldn’t update your Google connection. Try again.')).toBeTruthy()
    expect(screen.getAllByTestId('matrix-google-group')).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'Add another Google account' })).toBeTruthy()
  })

  it('rolls back an optimistic source preference when the bridge returns an error result', async () => {
    const pendingPreference = deferred<MatrixGoogleConnectionResult>()
    const google = bridge()
    google.setSourcePreferences.mockReturnValueOnce(pendingPreference.promise)
    renderSettings({ bridge: google })
    const source = () => screen.getByRole('switch', { name: 'Gmail: minh@example.com' })
    await screen.findByRole('switch', { name: 'Gmail: minh@example.com' })
    expect(source().getAttribute('aria-checked')).toBe('true')

    fireEvent.click(source())
    await waitFor(() => expect(google.setSourcePreferences).toHaveBeenCalledWith([{ id: 'mail-1', enabled: false }]))
    expect(source().getAttribute('aria-checked')).toBe('false')
    await act(async () => pendingPreference.resolve(result(null, 'network')))

    expect(await screen.findByText('Couldn’t update your Google connection. Try again.')).toBeTruthy()
    expect(source().getAttribute('aria-checked')).toBe('true')
  })

  it('turns a failed read into one quiet row whose Refresh reads again', async () => {
    const google = bridge()
    google.status.mockRejectedValueOnce(new Error('private detail'))
    renderSettings({ bridge: google })
    expect(await screen.findByText(/Couldn’t check your Google connection/)).toBeTruthy()
    // One action, in the row that says what went wrong.
    expect(screen.getAllByRole('button', { name: 'Refresh' })).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByText('minh@example.com')).toBeTruthy()
    expect(screen.queryByText(/Couldn’t check your Google connection/)).toBeNull()
    expect(google.status).toHaveBeenCalledTimes(2)
  })

  it('names each Google account by its address, and numbers one only when it has none', async () => {
    renderSettings({
      bridge: bridge(
        connected({
          sources: [
            {
              id: 'mail',
              groupId: 'one',
              provider: 'google',
              kind: 'email',
              label: 'one@gmail.test',
              state: 'connected',
              enabled: true
            },
            {
              id: 'cal',
              groupId: 'two',
              provider: 'google',
              kind: 'calendar',
              label: 'Team calendar',
              state: 'connected',
              enabled: true
            }
          ]
        })
      )
    })
    const groups = await screen.findAllByTestId('matrix-google-group')
    expect(groups[0]!.textContent).toContain('one@gmail.test')
    expect(groups[1]!.textContent).toContain('Google account 2')
    // What each account shares is a switch named by the source, never a raw checkbox.
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(screen.getByRole('switch', { name: 'Calendar: Team calendar' })).toBeTruthy()
  })

  it('uses localized copy when a disconnect IPC call rejects', async () => {
    const google = bridge()
    google.disconnect.mockRejectedValueOnce(new Error('Error invoking remote method matrix:google-connections:request'))
    renderSettings({ bridge: google })
    await screen.findAllByTestId('matrix-google-group')

    fireEvent.click(screen.getAllByRole('button', { name: 'Disconnect' })[0])
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect Google' }))

    // The dialog says Disconnect didn't happen; the card keeps the accounts it last read.
    expect(await screen.findByText('Couldn’t disconnect Google right now. Try again.')).toBeTruthy()
    expect(screen.getByText('Couldn’t update your Google connection. Try again.')).toBeTruthy()
    expect(screen.getAllByTestId('matrix-google-group')).toHaveLength(2)
    expect(screen.queryByText(/Google disconnected/)).toBeNull()
    expect(screen.queryByText(/Error invoking remote method/)).toBeNull()
  })

  it.each(['en', 'vi', 'zh', 'zh-hant', 'ja'] as const)(
    'renders the localized settings and warning in %s',
    async locale => {
      renderSettings({ bridge: bridge(connected({ sources: [] })), locale, assistant: { state: 'connect' } })
      await screen.findByRole('heading')
      expect(window.document.querySelector('[data-matrix-google-warning]')?.textContent).toMatch(/\S/)
    }
  )

  it('tells Vietnamese speakers to go back from Google’s warning in their language', async () => {
    renderSettings({ bridge: bridge(connected({ sources: [] })), locale: 'vi', assistant: { state: 'connect' } })
    expect(await screen.findByText('Nếu Google báo ứng dụng chưa được xác minh, hãy quay lại.')).toBeTruthy()
  })
})

describe('account-wide Google authority', () => {
  it('shows remote ready with an empty Mac vault even for an unavailable assistant', async () => {
    renderSettings({ bridge: bridge(hostedAccount()), assistant: { state: 'unavailable', reason: 'not_configured' } })
    expect(await screen.findByText('Connected')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Connect Google' })).toBeNull()
  })
  it('names the connected Google account in one short line, in every language', async () => {
    const expected = {
      en: 'Connected as owner@example.com',
      vi: 'Đã kết nối với owner@example.com',
      zh: '已连接为 owner@example.com',
      'zh-hant': '已連接為 owner@example.com',
      ja: 'owner@example.com として接続済み'
    } as const

    for (const [locale, line] of Object.entries(expected)) {
      const view = renderSettings({
        bridge: bridge({ available: true, sources: [], accountState: 'ready', accountEmail: 'owner@example.com' }),
        locale: locale as Locale
      })

      expect(await screen.findByText(line)).toBeTruthy()
      expect(screen.queryByRole('button', { name: /Connect Google|連接 Google|连接 Google|Google に接続|Kết nối Google/ })).toBeNull()
      view.unmount()
    }
  })
  it('keeps the old line for a connection made before the account was pinned', async () => {
    renderSettings({ bridge: bridge(hostedAccount()) })
    expect(await screen.findByText('Connected')).toBeTruthy()
    expect(screen.queryByText(/doesn.t match the one connected/)).toBeNull()
  })
  it('says a different Google account was refused in one short line and adds no screen or button', async () => {
    const expected = {
      en: 'That Google account doesn’t match the one connected to Atum.',
      vi: 'Tài khoản Google đó không khớp với tài khoản đã kết nối với Atum.',
      zh: '该 Google 账号与连接到 Atum 的账号不一致。',
      'zh-hant': '該 Google 帳號與連接到 Atum 的帳號不符。',
      ja: 'その Google アカウントは Atum に接続されているものと一致しません。'
    } as const

    for (const [locale, line] of Object.entries(expected)) {
      const view = renderSettings({
        bridge: bridge({
          available: true,
          sources: [],
          accountState: 'ready',
          accountEmail: 'owner@example.com',
          accountNotice: 'google_account_mismatch'
        }),
        locale: locale as Locale
      })

      const notice = await screen.findByText(line)
      expect(notice.textContent?.length).toBeLessThan(80)
      expect(notice.getAttribute('role')).toBe('status')
      expect(window.document.querySelectorAll('[role="dialog"]').length).toBe(0)
      view.unmount()
    }
  })
  it('shows no refusal when none is reported', async () => {
    renderSettings({ bridge: bridge({ available: true, sources: [], accountState: 'ready', accountEmail: 'owner@example.com' }) })
    await screen.findByText('Connected as owner@example.com')
    expect(screen.queryByText(/doesn.t match the one connected/)).toBeNull()
  })
  it('offers Connect for a confirmed disconnected account independently of assistant access', async () => {
    renderSettings({ bridge: bridge({ available: true, sources: [], accountState: 'disconnected' }), assistant: { state: 'unavailable', reason: 'not_configured' } })
    expect(await screen.findByRole('button', { name: 'Connect Google' })).toBeTruthy()
  })
  it('lets the owner retry when a focus refresh finishes ahead of the browser-opening request', async () => {
    const disconnected: MatrixGoogleConnectionStatus = { available: true, sources: [], accountState: 'disconnected' }
    const current = bridge(disconnected)
    let opened!: (value: MatrixGoogleConnectionResult) => void
    current.connect.mockReturnValueOnce(new Promise<MatrixGoogleConnectionResult>(resolve => { opened = resolve }))
    renderSettings({ bridge: current })

    fireEvent.click(await screen.findByRole('button', { name: 'Connect Google' }))
    await waitFor(() => expect(current.connect).toHaveBeenCalledOnce())
    fireEvent.focus(window)
    await waitFor(() => expect(current.status).toHaveBeenCalledTimes(2))
    await act(async () => { opened(result(disconnected)) })

    const retry = await screen.findByRole<HTMLButtonElement>('button', { name: 'Connect Google' })
    expect(retry.disabled).toBe(false)
    fireEvent.click(retry)
    expect(current.connect).toHaveBeenCalledTimes(2)
  })

  it('shows a hosted grant that arrives after its first focus read without reopening OAuth', async () => {
    const disconnected: MatrixGoogleConnectionStatus = { available: true, sources: [], accountState: 'disconnected' }
    const current = bridge(disconnected)
    const opening = deferred<MatrixGoogleConnectionResult>()
    current.connect.mockReturnValueOnce(opening.promise)
    renderSettings({ bridge: current })
    fireEvent.click(await screen.findByRole('button', { name: 'Connect Google' }))

    // The return can beat the browser-opening request, while the grant is still exchanging.
    await act(async () => { fireEvent.focus(window) })
    expect(current.status).toHaveBeenCalledTimes(2)
    await act(async () => { opening.resolve(result(disconnected)) })
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Connect Google' }).disabled).toBe(false)

    current.status.mockResolvedValue(result(hostedAccount()))
    expect(await screen.findByText('Connected')).toBeTruthy()
    expect(current.status).toHaveBeenCalledTimes(3)
    expect(current.connect).toHaveBeenCalledOnce()
  })

  it('does not offer Connect from a stale disconnected snapshot after Refresh fails', async () => {
    const current = bridge({ available: true, sources: [], accountState: 'disconnected' })
    renderSettings({ bridge: current })
    await screen.findByRole('button', { name: 'Connect Google' })
    current.status.mockResolvedValue({ status: null, error: 'network' })
    fireEvent(window, new Event('focus'))
    // The visible account must already be listening: this focus itself starts the refresh.
    expect(current.status).toHaveBeenCalledTimes(2)
    await screen.findByText('Couldn’t check your Google connection. Try Refresh.')
    expect(screen.queryByRole('button', { name: 'Connect Google' })).toBeNull()
  })

  it.each([
    ['all of them', hostedAccount(), 'Shared: Gmail, Calendar, Google Drive'],
    ['some of them', hostedAccount({ accountCapabilities: { gmail: 'granted', calendar: 'not_granted', drive: 'not_granted' } }), 'Shared: Gmail · Not shared: Calendar, Google Drive'],
    ['none of them', hostedAccount({ accountCapabilities: { gmail: 'not_granted', calendar: 'not_granted', drive: 'not_granted' } }), 'No Google services are shared yet.'],
    ['an unknown set', hostedAccount({ accountCapabilities: undefined }), 'Connected — couldn’t confirm which Google services are shared.']
  ] as const)('names only the services the account confirmed: %s', async (_label, status, line) => {
    renderSettings({ bridge: Object.assign(bridge(status), { disconnectAccount: vi.fn() }) })

    expect(await screen.findByText(line)).toBeTruthy()
    // The account's sign-in takes all services or none: nothing here offers to allow or untick one.
    expect(screen.queryByRole('button', { name: 'Allow' })).toBeNull()
    expect(screen.queryByText(/tick only/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Disconnect Google' })).toBeTruthy()
  })

  it('says services can be chosen only for this Mac’s own sign-in, never for the account’s', async () => {
    renderSettings({ bridge: bridge(connected({ sources: [] })) })
    expect(await screen.findByText('On Google’s screen, tick only Gmail, Calendar or Google Drive you want to share.')).toBeTruthy()

    cleanup()
    renderSettings({ bridge: bridge(hostedAccount({ accountState: 'disconnected', accountCapabilities: undefined })) })
    expect(await screen.findByRole('button', { name: 'Connect Google' })).toBeTruthy()
    expect(screen.queryByText(/tick only/)).toBeNull()
  })

  it('an unconfirmed disconnect asks to finish it, not to reconnect', async () => {
    const google = Object.assign(bridge(hostedAccount({ accountState: 'attention', accountReason: 'revocation_unknown' })), { disconnectAccount: vi.fn() })
    renderSettings({ bridge: google })

    expect(await screen.findByText('Couldn’t confirm that Google disconnected. Try Disconnect again.')).toBeTruthy()
    expect(screen.queryByText(/Reconnect Google/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect Google' }))
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(google.connect).not.toHaveBeenCalled()
  })

  it.each([
    ['denied', 'Google access wasn’t allowed. Nothing was connected.'],
    ['cancelled', 'Google connection was cancelled.'],
    ['network', 'Couldn’t update your Google connection. Try again.']
  ] as const)('a %s sign-in says so once and leaves Connect Google there', async (error, line) => {
    for (const status of [connected({ sources: [] }), hostedAccount({ accountState: 'disconnected' })]) {
      const google = bridge(status)
      google.connect.mockResolvedValueOnce(result(null, error))
      const view = renderSettings({ bridge: google })

      fireEvent.click(await screen.findByRole('button', { name: 'Connect Google' }))
      expect(await screen.findByText(line)).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Connect Google' })).toHaveProperty('disabled', false)
      expect(screen.queryByText(/Your connection is still saved|Couldn’t check/)).toBeNull()

      // Trying again clears it.
      google.connect.mockReturnValueOnce(new Promise(() => undefined))
      fireEvent.click(screen.getByRole('button', { name: 'Connect Google' }))
      expect(screen.queryByText(line)).toBeNull()
      view.unmount()
    }
  })

  it('a failed read with nothing connected offers Refresh, and never calls a connection saved', async () => {
    const google = bridge(hostedAccount({ accountState: 'disconnected' }))
    google.status.mockResolvedValueOnce(result(hostedAccount({ accountState: 'disconnected' }))).mockResolvedValueOnce(result(null, 'network'))
    renderSettings({ bridge: google })
    await screen.findByRole('button', { name: 'Connect Google' })

    await act(async () => { fireEvent.focus(window) })
    expect(screen.getByText('Couldn’t check your Google connection. Try Refresh.')).toBeTruthy()
    expect(screen.queryByText(/still saved/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByRole('button', { name: 'Connect Google' })).toBeTruthy()
  })

  it('a sign-in still open for the previous account, and its address, never show on the next one', async () => {
    const pending = deferred<MatrixGoogleConnectionResult>()
    const google = bridge(hostedAccount({ accountState: 'attention', accountEmail: 'contact@example.test' }))
    google.connect.mockReturnValueOnce(pending.promise)
    const view = renderSettings({ bridge: google })
    fireEvent.click(await screen.findByRole('button', { name: 'Reconnect Google' }))

    google.status.mockResolvedValue(result(hostedAccount({ accountState: 'disconnected', accountCapabilities: undefined })))
    view.update({ active: true, bridge: google, identity: secondIdentity })
    expect(await screen.findByRole('button', { name: 'Connect Google' })).toHaveProperty('disabled', false)
    await act(async () => { pending.resolve(result(hostedAccount({ accountEmail: 'contact@example.test' }))) })

    expect(screen.queryByText(/contact@example\.test|Shared:|Reconnect Google/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Connect Google' })).toBeTruthy()
  })
})

describe('choosing read-only Google services in Settings', () => {
  const PROFILE = 'atum.google-connection/3' as const

  const readOnly = (overrides: Partial<MatrixGoogleConnectionStatus> = {}) => hostedAccount({
    accountProfile: PROFILE, accountReadOnlyConnectEnabled: true, accountRevision: 4, accountAccessMode: 'read_only',
    accountCapabilities: { gmail: 'granted', calendar: 'not_granted', drive: 'not_granted' }, ...overrides
  })

  const off = (overrides: Partial<MatrixGoogleConnectionStatus> = {}) =>
    readOnly({ accountState: 'disconnected', accountCapabilities: undefined, accountAccessMode: undefined, ...overrides })

  const account = (status: MatrixGoogleConnectionStatus) => ({
    ...bridge(status),
    connectReadOnly: vi.fn().mockResolvedValue(result(status)),
    disconnectAccount: vi.fn().mockResolvedValue(result(off({ accountRevision: 5 })))
  })

  const box = (name: RegExp) => screen.getByRole('checkbox', { name })
  const button = (name: string) => screen.queryByRole('button', { name })
  const ticks = () => screen.getAllByRole('checkbox').map(item => item.getAttribute('aria-checked'))
  const NONE = ['false', 'false', 'false']

  it.each(['en', 'vi', 'ja', 'zh', 'zh-hant'] as const)('asks for each service with nothing ticked (%s)', async locale => {
    const text = (key: 'lead' | 'continue' | 'selectOne' | 'service.email' | 'service.calendar' | 'service.drive') =>
      matrixGoogleBoundaryText(locale, `googleBoundary.readOnly.${key}`)

    renderSettings({ bridge: account(off()), locale })
    const next = await screen.findByRole('button', { name: text('continue') })

    expect(ticks()).toEqual(NONE)
    expect(next).toHaveProperty('disabled', true)
    expect(document.getElementById(next.getAttribute('aria-describedby')!)?.textContent).toBe(text('selectOne'))
    expect(screen.getByRole('group', { name: text('lead') })).toBeTruthy()

    for (const kind of ['email', 'calendar', 'drive'] as const) {
      expect(screen.getByText(text(`service.${kind}`))).toBeTruthy()
    }
  })

  it('sends exactly the ticked services and the revision they were ticked against, never a full connect', async () => {
    const google = account(off())
    renderSettings({ bridge: google })
    await screen.findByRole('button', { name: 'Continue with Google' })
    fireEvent.click(box(/Google Drive/))
    fireEvent.click(box(/Calendar/))
    fireEvent.click(box(/Gmail/))
    fireEvent.click(box(/Calendar/))
    await act(async () => { fireEvent.click(button('Continue with Google')!) })

    expect(google.connectReadOnly).toHaveBeenCalledExactlyOnceWith({ services: ['gmail', 'drive'], expectedRevision: 4 })
    expect(google.connect).not.toHaveBeenCalled()
    // The browser is open and nothing is confirmed: no claim yet, and coming back without an answer keeps the ticks.
    expect(screen.queryByText(/Verified|Connected/)).toBeNull()
    await act(async () => { fireEvent.focus(window) })
    expect(ticks()).toEqual(['true', 'false', 'true'])
  })

  it('changes services from nothing ticked, and claims the change only once a newer revision confirms it', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })

    try {
      const google = account(readOnly())
      renderSettings({ bridge: google })
      expect(await screen.findByText('Verified read-only: Gmail · Not shared: Calendar, Google Drive')).toBeTruthy()
      expect(screen.queryByRole('checkbox')).toBeNull()

      fireEvent.click(button('Change Google services')!)
      expect(ticks()).toEqual(NONE)
      expect(document.activeElement).toBe(box(/Gmail/))
      expect(screen.getByRole('group', { name: 'Reconnect to update which read-only services your Atum account shares.' })).toBeTruthy()

      fireEvent.click(box(/Calendar/))
      await act(async () => { fireEvent.click(button('Continue with Google')!) })
      expect(google.connectReadOnly).toHaveBeenCalledExactlyOnceWith({ services: ['calendar'], expectedRevision: 4 })
      expect(screen.getByText(/Verified read-only: Gmail ·/)).toBeTruthy()

      // Back from the browser before the account has it: still the old line, until the next revision.
      google.status.mockResolvedValueOnce(result(readOnly())).mockResolvedValue(result(readOnly({
        accountRevision: 5, accountCapabilities: { gmail: 'not_granted', calendar: 'granted', drive: 'not_granted' }
      })))
      await act(async () => { fireEvent.focus(window) })
      expect(screen.getByText(/Verified read-only: Gmail ·/)).toBeTruthy()
      await act(async () => { await vi.advanceTimersByTimeAsync(300) })
      expect(await screen.findByText('Verified read-only: Calendar · Not shared: Gmail, Google Drive')).toBeTruthy()
      expect(screen.queryByRole('checkbox')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('Cancel puts the change away, forgets the ticks and returns to where it began', async () => {
    const google = account(readOnly())
    renderSettings({ bridge: google })
    fireEvent.click(await screen.findByRole('button', { name: 'Change Google services' }))
    fireEvent.click(box(/Drive/))
    fireEvent.click(button('Cancel')!)

    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(document.activeElement).toBe(button('Change Google services'))
    fireEvent.click(button('Change Google services')!)
    expect(ticks()).toEqual(NONE)
    expect(google.connectReadOnly).not.toHaveBeenCalled()
  })

  it.each([
    ['conflict', 'Your Google connection changed. Refresh and try again.'],
    ['disconnect_required', 'Full Google access is active on your Atum account. Disconnect Google first to switch to read-only access.']
  ] as const)('after %s only a fresh read goes on', async (error, line) => {
    const google = account(readOnly())
    google.connectReadOnly.mockResolvedValue(result(null, error))
    renderSettings({ bridge: google })
    fireEvent.click(await screen.findByRole('button', { name: 'Change Google services' }))
    fireEvent.click(box(/Gmail/))
    await act(async () => { fireEvent.click(button('Continue with Google')!) })

    expect(screen.getByText(line)).toBeTruthy()
    expect(button('Continue with Google')).toBeNull()
    google.status.mockResolvedValue(result(readOnly({ accountRevision: 9 })))
    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: 'Refresh' }).at(-1)!) })
    expect(screen.queryByText(line)).toBeNull()
    fireEvent.click(button('Change Google services')!)
    expect(ticks()).toEqual(NONE)
  })

  it('a change that is refused keeps the connection it left, and says nothing was updated', async () => {
    const google = account(readOnly())
    google.connectReadOnly.mockResolvedValue(result(null, 'denied'))
    renderSettings({ bridge: google })
    fireEvent.click(await screen.findByRole('button', { name: 'Change Google services' }))
    fireEvent.click(box(/Drive/))
    await act(async () => { fireEvent.click(button('Continue with Google')!) })

    expect(screen.getByText('Couldn’t update your Google connection. Try again.')).toBeTruthy()
    expect(screen.getByText(/Verified read-only: Gmail ·/)).toBeTruthy()
    expect(button('Continue with Google')).toHaveProperty('disabled', false)
  })

  it('a read-only connection to renew asks for its services right away', async () => {
    renderSettings({ bridge: account(readOnly({ accountState: 'attention' })) })
    expect(await screen.findByRole('button', { name: 'Continue with Google' })).toHaveProperty('disabled', true)
    expect(ticks()).toEqual(NONE)
    expect(button('Reconnect Google')).toBeNull()
    expect(button('Disconnect Google')).toBeTruthy()
  })

  it.each(['ready', 'attention'] as const)('full access (%s) is disconnected before read-only is offered', async accountState => {
    const google = account(readOnly({ accountState, accountAccessMode: 'full', accountCapabilities: { gmail: 'granted', calendar: 'granted', drive: 'granted', gmailSend: true } }))
    renderSettings({ bridge: google })
    expect(await screen.findByText(/^Full Google access is active/)).toBeTruthy()
    expect(screen.queryByText(/Verified read-only/)).toBeNull()
    expect(screen.queryByRole('checkbox')).toBeNull()
    expect(button('Reconnect Google') ?? button('Change Google services')).toBeNull()

    fireEvent.click(button('Disconnect Google')!)
    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: 'Disconnect Google' }).at(-1)!) })
    expect(await screen.findByRole('button', { name: 'Continue with Google' })).toBeTruthy()
    expect(ticks()).toEqual(NONE)
  })

  it('binds Disconnect to the reviewed revision and clears its confirmation when another grant appears', async () => {
    const google = account(readOnly())
    renderSettings({ bridge: google })
    fireEvent.click(await screen.findByRole('button', { name: 'Disconnect Google' }))
    await screen.findByRole('dialog')
    fireEvent.click(screen.getAllByRole('button', { name: 'Disconnect Google' }).at(-1)!)
    await screen.findByText(/Google disconnected\./)
    expect(google.disconnectAccount).toHaveBeenCalledExactlyOnceWith(4)
    google.status.mockResolvedValue(result(readOnly({ accountRevision: 6 })))
    await act(async () => { fireEvent.focus(window) })
    expect(screen.queryByText(/Google disconnected\./)).toBeNull()
    fireEvent.click(await screen.findByRole('button', { name: 'Disconnect Google' }))
    await screen.findByRole('dialog')
    google.status.mockResolvedValue(result(readOnly({ accountRevision: 8 })))
    await act(async () => { fireEvent.focus(window) })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(google.disconnectAccount).toHaveBeenCalledOnce()
  })

  it('an unconfirmed disconnect offers only Disconnect, whatever access it had', async () => {
    renderSettings({ bridge: account(readOnly({ accountState: 'attention', accountReason: 'revocation_unknown', accountAccessMode: 'full' })) })
    expect(await screen.findByText('Couldn’t confirm that Google disconnected. Try Disconnect again.')).toBeTruthy()
    expect(button('Disconnect Google')).toBeTruthy()
    expect(screen.queryByText(/Full Google access/)).toBeNull()
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it('with read-only connecting off, a connection stays readable and can be disconnected; nothing else connects', async () => {
    const view = renderSettings({ bridge: account(readOnly({ accountReadOnlyConnectEnabled: false })) })
    expect(await screen.findByText(/^Verified read-only: Gmail/)).toBeTruthy()
    expect(button('Disconnect Google')).toBeTruthy()
    expect(button('Change Google services')).toBeNull()
    view.unmount()

    renderSettings({ bridge: account(off({ accountReadOnlyConnectEnabled: false })) })
    expect(await screen.findByText(matrixGoogleBoundaryText('en', 'googleBoundary.readOnly.connectDisabled'))).toBeTruthy()
    expect(screen.queryByText(/in this build/)).toBeNull()
    expect(button('Connect Google') ?? button('Continue with Google')).toBeNull()
  })

  it('a connection to renew while connecting is off says why, and can still be disconnected', async () => {
    renderSettings({ bridge: account(readOnly({ accountState: 'attention', accountReadOnlyConnectEnabled: false })) })
    expect(await screen.findByText(/^Connecting Google is turned off/)).toBeTruthy()
    expect(button('Disconnect Google')).toBeTruthy()
    expect(button('Reconnect Google') ?? button('Continue with Google')).toBeNull()
  })

  it.each((['en', 'vi', 'ja', 'zh', 'zh-hant'] as const).flatMap(locale => (['disconnected', 'attention'] as const).map(state => [locale, state] as const)))(
    'a broad-access account says what it grants above the one button that opens Google (%s, %s)', async (locale, accountState) => {
      const google = account(hostedAccount({ accountState }))
      renderSettings({ bridge: google, locale })
      const note = await screen.findByText(matrixGoogleBoundaryText(locale, 'googleBoundary.legacyFull.note'))
      const connect = screen.getByRole('button', {
        name: matrixGoogleBoundaryText(locale, accountState === 'attention' ? 'googleBoundary.reconnect' : 'googleBoundary.connect')
      })
      expect(connect.getAttribute('aria-describedby')).toBe(note.id)
      expect(note.compareDocumentPosition(connect) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(google.connect).not.toHaveBeenCalled()
      await act(async () => { fireEvent.click(connect) })
      expect(google.connect).toHaveBeenCalledExactlyOnceWith('google')
      expect(google.connectReadOnly).not.toHaveBeenCalled()
    }
  )

  it.each([
    ['a connected broad account', () => hostedAccount()],
    ['this Mac’s own sign-in', () => connected({ sources: [] })],
    ['a read-only account', () => off()]
  ])('%s has no broad-access note', async (_, status) => {
    renderSettings({ bridge: account(status()) })
    await screen.findByText(/^Connected|isn’t verified/)
    expect(document.querySelector('[data-matrix-google-legacy-note]')).toBeNull()
  })

  it('ticks never cross to another account', async () => {
    const google = account(off())
    const view = renderSettings({ bridge: google })
    await screen.findByRole('button', { name: 'Continue with Google' })
    fireEvent.click(box(/Gmail/))
    view.update({ active: true, bridge: google, identity: secondIdentity })
    await screen.findByRole('button', { name: 'Continue with Google' })
    expect(ticks()).toEqual(NONE)
  })
})
