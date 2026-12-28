// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider, type Locale } from '@/i18n'

import type { MatrixIdentity } from '../../shared/matrix'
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
    ['en', 'Connect Google', 'If Google shows an unverified app notice, choose Advanced → Continue.'],
    ['vi', 'Kết nối Google', 'Nếu Google hiện thông báo ứng dụng chưa xác minh, chọn Nâng cao → Tiếp tục.'],
    ['zh', '连接 Google', '如果 Google 显示未验证应用提示，请选择“高级”→“继续”。'],
    ['zh-hant', '連接 Google', '如果 Google 顯示未驗證應用程式提示，請選擇「進階」→「繼續」。'],
    ['ja', 'Google に接続', '未確認アプリの通知が Google に表示されたら、「詳細」→「続行」を選んでください。']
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
    expect(screen.getByText('If Google shows an unverified app notice, choose Advanced → Continue.')).toBeTruthy()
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
      renderSettings({ bridge: bridge({ available: true, sources: [], accountState: 'ready' }) })
      await screen.findByText('Connected')
      expect(screen.queryByRole('button', { name: 'Disconnect Google' })).toBeNull()
    })
  })

  it('drops the Mac-only wording and keeps Atum Drive separate from Google', async () => {
    renderSettings({ bridge: bridge({ available: true, sources: [], accountState: 'ready' }) })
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

  it('tells Vietnamese speakers how to pass Google’s warning in their language', async () => {
    renderSettings({ bridge: bridge(connected({ sources: [] })), locale: 'vi', assistant: { state: 'connect' } })
    expect(await screen.findByText('Nếu Google hiện thông báo ứng dụng chưa xác minh, chọn Nâng cao → Tiếp tục.')).toBeTruthy()
  })
})

describe('account-wide Google authority', () => {
  it('shows remote ready with an empty Mac vault even for an unavailable assistant', async () => {
    renderSettings({ bridge: bridge({ available: true, sources: [], accountState: 'ready' }), assistant: { state: 'unavailable', reason: 'not_configured' } })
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
    renderSettings({ bridge: bridge({ available: true, sources: [], accountState: 'ready' }) })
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

    current.status.mockResolvedValue(result({ ...disconnected, accountState: 'ready' }))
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
    await screen.findByText('Couldn’t check your Google connection. Try Refresh.')
    expect(screen.queryByRole('button', { name: 'Connect Google' })).toBeNull()
  })
})
