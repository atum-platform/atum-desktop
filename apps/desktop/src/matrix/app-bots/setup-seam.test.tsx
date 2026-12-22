import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'

import { ACME, botApp } from '../../../shared/app-catalog.test-support'
import { APP_INTAKE_DIRECT_PROFILE, type AppBotIntakeSetup } from '../../../shared/app-intake'
import type { MatrixSnapshot } from '../../../shared/matrix'

import { resetDisconnectMemoryForTests } from './account-state'
import { AppPanelHost } from './panel-host.test-support'
import { AppBotSetupCard } from './setup-card'

// Slice 5 R1 seam (P1-1, P1-2): the production panel hands off to the production setup card, which
// stays mounted in the chat the whole time, exactly as the composer keeps it under the workbench.

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  resetDisconnectMemoryForTests()
  Reflect.deleteProperty(window, 'atumMatrix')
})

type Consent = 'accepted' | 'revoked'
type Link = 'linked' | 'never_linked'

function fixture({
  direct,
  consent,
  link,
  setup
}: {
  direct: boolean
  consent: Consent
  link: Link
  /** The direct-intake setup read: an answer, or `fail` when main refuses it (intake unavailable). */
  setup?: AppBotIntakeSetup | 'fail'
}) {
  const state = {
    profile: 'atum.app-bot-status/1',
    consent: { state: consent as string, disclosure_version: 1 },
    link: { state: link as string, ready: link === 'linked', available: true }
  }

  const makeApp = (catalogConsent: string) => botApp(ACME, {
    ...(direct ? { intake_profile: APP_INTAKE_DIRECT_PROFILE } : {}),
    link: { mode: 'external_account', state: link }
  }, { consent: catalogConsent, ...(direct ? { transport_mode: 'bot_api' } : {}) })

  const initialApp = makeApp(consent === 'accepted' ? 'accepted' : 'required')

  const snapshot: MatrixSnapshot = {
    state: 'ready', identity: { userId: '@owner:test', deviceId: 'OWNER' },
    roomId: '!dm:test', petScope: 'owner:1',
    rooms: [{
      id: '!dm:test', name: 'Acme', direct: true, encrypted: false, membership: 'join',
      participants: [
        { userId: '@owner:test', membership: 'join' },
        { userId: initialApp.bot.user_id, membership: 'join' }
      ]
    }],
    messages: [], error: null, apps: { state: 'ready', apps: [initialApp], connections: {} }
  } as unknown as MatrixSnapshot

  let publish: (app: typeof initialApp) => void = () => {}
  const botStatus = vi.fn(async () => ({ ...state, consent: { ...state.consent }, link: { ...state.link } }))

  const botIntakeSetup = vi.fn(async () => {
    if (!setup || setup === 'fail') {
      throw new Error('matrix_not_ready')
    }

    return setup
  })

  const connection = vi.fn(async () => ({}))

  Object.assign(window, { atumMatrix: { apps: {
    botStatus,
    botIntakeSetup,
    botIntakeStatus: vi.fn(async () => ({ complete: true, fields: [] })),
    botConsent: vi.fn(async () => {
      state.consent.state = 'accepted'

      return { ...state, consent: { ...state.consent } }
    }),
    connection,
    connectionStatus: vi.fn(async () => ({
      state: link, connectionRequired: true, readiness: link === 'linked' ? 'ready' : 'not_linked', available: true
    })),
    botRevoke: vi.fn(async () => {
      state.consent.state = 'revoked'
      // Main reads the catalog again after the revoke: same app version, room and link.
      publish(makeApp('required'))

      return { status: await botStatus(), localCleanup: 'complete' }
    }),
    menu: vi.fn(async () => ({ app: initialApp, routes: [] })),
    refresh: vi.fn(async () => {}),
    onReturn: () => () => {}
  } } })

  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })

  function Host() {
    const [app, setApp] = useState(initialApp)
    publish = setApp
    const [closed, setClosed] = useState(false)
    const live = { ...snapshot, apps: { ...snapshot.apps!, apps: [app] } }

    return (
      <I18nProvider configClient={null} initialLocale="en">
        <section data-chat-revealed={closed} data-testid="chat">
          <AppBotSetupCard app={app} snapshot={live} />
        </section>
        {!closed && (
          <AppPanelHost app={app} botApiRoom={direct} hidden={false} onBackToChat={() => setClosed(true)} snapshot={live} />
        )}
      </I18nProvider>
    )
  }

  return { Host, botStatus, botIntakeSetup, connection }
}

const chat = () => screen.getByTestId('chat')
const revealed = () => chat().getAttribute('data-chat-revealed') === 'true'

describe('P1-1: Agree again returns to a card that reads the withdrawal', () => {
  it('a completed legacy card reads again on the hand-off and offers Start chat in the same chat', async () => {
    const { Host, botStatus } = fixture({ direct: false, consent: 'accepted', link: 'linked' })
    render(<Host />)

    // The chat's card finished setup and draws nothing.
    await waitFor(() => expect(window.atumMatrix.apps!.botIntakeStatus).toHaveBeenCalled())
    await waitFor(() => expect(chat().textContent).toBe(''))

    fireEvent.click(await screen.findByRole('button', { name: /^Permissions: Allowed$/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Withdraw permission' }))
    const dialog = await screen.findByRole('dialog', { name: 'Withdraw Acme’s chat permission?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Withdraw' }))

    const reads = botStatus.mock.calls.length
    fireEvent.click(await screen.findByRole('button', { name: 'Agree again' }))

    expect(revealed()).toBe(true)
    await waitFor(() => expect(botStatus.mock.calls.length).toBeGreaterThan(reads))
    expect(await within(chat()).findByRole('button', { name: 'Start chat' })).toBeTruthy()
  })
})

describe('P1-2: a direct-intake chat offers what its card can run', () => {
  it('shows the unavailable lines, never a button, when the intake setup read fails', async () => {
    const { Host, botIntakeSetup } = fixture({ direct: true, consent: 'revoked', link: 'never_linked', setup: 'fail' })
    render(<Host />)
    await waitFor(() => expect(botIntakeSetup).toHaveBeenCalledTimes(2))

    fireEvent.click(await screen.findByRole('button', { name: /^Permissions: Withdrawn$/ }))
    expect(await screen.findByText('You can’t allow Acme’s chat permission from here right now.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Agree again' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    fireEvent.click(await screen.findByRole('button', { name: /^Atum connection: Not connected through Atum$/ }))
    expect(await screen.findByText('You can’t connect Acme from here right now.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull()

    // The card agrees: with no setup answer it draws nothing either.
    expect(within(chat()).queryByRole('button')).toBeNull()
  })

  it('does not offer Connect at current consent while the card waits instead of connecting', async () => {
    const { Host, botIntakeSetup } = fixture({ direct: true, consent: 'accepted', link: 'never_linked', setup: { state: 'waiting' } })
    render(<Host />)
    await waitFor(() => expect(botIntakeSetup).toHaveBeenCalledTimes(2))

    fireEvent.click(await screen.findByRole('button', { name: /^Atum connection: Not connected through Atum$/ }))
    expect(await screen.findByText('You can’t connect Acme from here right now.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull()
    expect(within(chat()).queryByRole('button', { name: 'Connect app' })).toBeNull()
  })

  it('hands Connect off to the card, whose Connect starts the link', async () => {
    const { Host, botStatus, connection } = fixture({
      direct: true, consent: 'accepted', link: 'never_linked', setup: { state: 'connect' }
    })

    render(<Host />)

    fireEvent.click(await screen.findByRole('button', { name: /^Atum connection: Not connected through Atum$/ }))
    const reads = botStatus.mock.calls.length

    fireEvent.click(await screen.findByRole('button', { name: 'Connect' }))

    expect(revealed()).toBe(true)
    await waitFor(() => expect(botStatus.mock.calls.length).toBeGreaterThan(reads))
    const control = await within(chat()).findByRole('button', { name: /^(Connect app|Start chat)$/ })
    await act(async () => {
      fireEvent.click(control)
    })
    await waitFor(() => expect(connection).toHaveBeenCalledWith(ACME.appId, 'begin', { autoConfirm: true }))
  })

  it('hands Agree again off to the card, whose Start chat opens the disclosure', async () => {
    const { Host } = fixture({ direct: true, consent: 'revoked', link: 'never_linked', setup: { state: 'connect' } })
    render(<Host />)

    fireEvent.click(await screen.findByRole('button', { name: /^Permissions: Withdrawn$/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Agree again' }))

    expect(revealed()).toBe(true)
    expect(await within(chat()).findByRole('button', { name: 'Start chat' })).toBeTruthy()
  })
})
