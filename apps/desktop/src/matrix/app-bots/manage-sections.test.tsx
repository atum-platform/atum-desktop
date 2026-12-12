import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'
import { resetAppViewOverlayForTests } from '@/store/app-view-overlay'

import type { AppBotStatus } from '../../../shared/app-bot-status'
import type { AppDescriptor } from '../../../shared/app-catalog'
import type { MatrixAppMenu, MatrixSnapshot } from '../../../shared/matrix'
import type { MatrixAppConnection, MatrixAppDisconnectResult } from '../../../shared/matrix-apps'

import { resetDisconnectMemoryForTests } from './account-state'
import { AppBotPanel } from './panel'

// One app this client has never heard of: everything below comes from its declarations and reads.
const app: AppDescriptor = {
  app: 'zz-unheard', app_id: 'zz-id', app_version_id: 'zz-v1', name: { en: 'Zed' },
  subtitle: null, description: null, icon: null, accent: null, affiliation: null,
  verified: true, availability: 'available', roster_default: true, roster_order: 1,
  supported_modes: ['direct'], has_surface: true, link: { mode: 'external_account', state: 'linked' },
  bot: {
    v: 1, user_id: '@zed:test', handle: 'zed', display_name: 'Zed',
    avatar: { url: 'data:image/png;base64,aA==', sha256: 'a'.repeat(64) }, device_generation: 1,
    device: { device_id: 'BOT', ed25519: 'a'.repeat(43), curve25519: 'b'.repeat(43) }, state: 'active',
    groups: false, consent: 'accepted', disclosure_version: 1, open_route_id: 'chat',
    open_shared_memory: false, purchase_route_id: 'buy'
  }
}

const baseSnapshot: MatrixSnapshot = {
  state: 'ready', identity: { userId: '@owner:test', deviceId: 'OWNER' }, roomId: '!dm:test',
  rooms: [], messages: [], error: null, apps: { state: 'ready', apps: [app], connections: {} }
}

const menu: MatrixAppMenu = {
  app, routes: [{ id: 'readings', label: { en: 'Readings', vi: 'Luận giải' }, icon: 'sparkles', session: 'required' }]
}

const status = (consent: AppBotStatus['consent']['state'], link: AppBotStatus['link']['state'] = 'linked'): AppBotStatus => ({
  profile: 'atum.app-bot-status/1',
  consent: { state: consent, disclosure_version: 1 },
  link: { state: link, ready: link === 'linked', available: true }
})

const unlinkedConnection = (cleanup: MatrixAppConnection['cleanup'] = 'complete'): MatrixAppConnection => ({
  state: 'unlinked', connectionRequired: true, available: true, readiness: 'not_linked', cleanup
})

const result = (extra: Partial<MatrixAppDisconnectResult> = {}): MatrixAppDisconnectResult => ({
  unlink: 'unlinked', receipt: 'complete', proxyCleanup: 'complete', localCleanup: 'complete',
  connection: unlinkedConnection(), ...extra
})

const bridge = {
  menu: vi.fn(async () => menu),
  botStatus: vi.fn(async (): Promise<unknown> => status('accepted')),
  botRevoke: vi.fn(async (): Promise<unknown> => status('revoked')),
  connection: vi.fn(async (): Promise<MatrixAppDisconnectResult | void> => result()),
  refresh: vi.fn(async () => undefined)
}

beforeEach(() => {
  vi.clearAllMocks()
  resetAppViewOverlayForTests()
  resetDisconnectMemoryForTests()
  bridge.menu.mockResolvedValue(menu)
  bridge.botStatus.mockResolvedValue(status('accepted'))
  bridge.botRevoke.mockResolvedValue(status('revoked'))
  bridge.connection.mockResolvedValue(result())
  bridge.refresh.mockResolvedValue(undefined)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  Object.assign(window, { atumMatrix: { apps: { ...bridge, onReturn: () => () => {}, view: {
    open: vi.fn(), close: vi.fn(), setVisibility: vi.fn(), setBounds: vi.fn(), focus: vi.fn(), reload: vi.fn(), onState: () => () => {}
  } } } })
})

afterEach(() => { cleanup(); vi.unstubAllGlobals(); Reflect.deleteProperty(window, 'atumMatrix') })

const frame = (descriptor: AppDescriptor = app, snapshot: MatrixSnapshot = baseSnapshot, botApiRoom = false) => (
  <I18nProvider configClient={null} initialLocale="en">
    <AppBotPanel app={descriptor} botApiRoom={botApiRoom} hidden={false} onBackToChat={() => {}}
      snapshot={{ ...snapshot, apps: { ...snapshot.apps!, apps: [descriptor] } }} />
  </I18nProvider>
)

const row = (name: RegExp) => screen.findByRole('button', { name })
const accountRow = () => row(/^Atum connection: /u)
const permissionRow = () => row(/^Permissions: /u)

async function openAccount() {
  fireEvent.click(await row(/^Atum connection: (?!Checking)/u))

  return screen.findByRole('heading', { name: 'Atum connection' })
}

async function openPermissions() {
  fireEvent.click(await row(/^Permissions: (?!Checking)/u))

  return screen.findByRole('heading', { name: 'Permissions' })
}

async function confirmIn(dialogAction: string) {
  const dialog = await screen.findByRole('dialog')
  fireEvent.click(within(dialog).getByRole('button', { name: dialogAction }))
}

it('draws no section for an app that declares no connection and has no bot', async () => {
  render(frame({ ...app, link: { mode: 'none', state: 'never_linked' }, bot: null }))
  await screen.findByRole('region', { name: 'Open in Zed' })
  expect(screen.queryByRole('region', { name: 'Account' })).toBeNull()
  expect(screen.queryByRole('region', { name: 'Settings' })).toBeNull()
  expect(bridge.botStatus).not.toHaveBeenCalled()
})

it('shows only Settings for a bot without a declared connection', async () => {
  render(frame({ ...app, link: { mode: 'none', state: 'never_linked' } }))
  expect(await screen.findByRole('region', { name: 'Settings' })).toBeTruthy()
  expect(screen.queryByRole('region', { name: 'Account' })).toBeNull()
})

it('loads each row with a skeleton value, then names the state with the row', async () => {
  let answer!: (value: unknown) => void
  bridge.botStatus.mockReturnValueOnce(new Promise(resolve => { answer = resolve }))
  render(frame())

  const loading = await row(/^Atum connection: Checking…$/u)
  expect(loading.getAttribute('aria-busy')).toBe('true')
  expect(loading.querySelector('.ak-skeleton')).toBeTruthy()
  expect(await row(/^Permissions: Checking…$/u)).toBeTruthy()

  await act(async () => answer(status('accepted')))
  expect(await row(/^Atum connection: Connected$/u)).toBeTruthy()
  expect(await row(/^Permissions: Allowed$/u)).toBeTruthy()
  // The panel never starts the connection read on its own: it settles local authority.
  expect(bridge.connection).not.toHaveBeenCalled()
})

it('draws a failed read as "can’t check" with Retry and no action, never as not connected', async () => {
  bridge.botStatus.mockRejectedValueOnce(new Error('matrix_app_bot_unavailable'))
  render(frame())

  expect(await accountRow()).toHaveProperty('textContent', expect.stringContaining('Can’t check right now'))
  await openAccount()
  expect(screen.queryByText('Not connected')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Disconnect' })).toBeNull()

  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByRole('button', { name: 'Disconnect' })).toBeTruthy()
  expect(bridge.refresh).toHaveBeenCalled()
})

it('keeps the last answer as stale after a failed re-read, without a destructive action', async () => {
  render(frame())
  await openPermissions()
  fireEvent.click(await screen.findByRole('button', { name: 'Withdraw permission' }))
  // The revoke answers; the re-read after it fails: the revoke's own answer stays, marked out of date.
  bridge.botStatus.mockRejectedValue(new Error('offline'))
  await confirmIn('Withdraw')

  expect(await screen.findByText('This may be out of date.')).toBeTruthy()
  expect(screen.getByText('Withdrawn')).toBeTruthy()
  expect(screen.getByText('Atum withdrew Zed’s chat permission.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Withdraw permission' })).toBeNull()
})

it('never falls back to the state read before a confirmed disconnect when nothing after it is readable', async () => {
  bridge.connection.mockResolvedValueOnce(result({ connection: null, receipt: 'unknown' }))
  render(frame())
  await openAccount()
  fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
  bridge.botStatus.mockRejectedValue(new Error('offline'))
  await confirmIn('Disconnect')

  expect(await screen.findByText('Atum disconnected Zed.')).toBeTruthy()
  expect(screen.getByText('Disconnected')).toBeTruthy()
  expect(screen.queryByText('Connected')).toBeNull()
})

it('says what the Atum connection is and is not, and offers Disconnect only while linked', async () => {
  render(frame())
  await openAccount()
  expect(screen.getByText('The Atum connection links your Atum account to your account in Zed.')).toBeTruthy()
  expect(screen.getByText(/Signing in or out of Zed, switching accounts and deleting your Zed account happen inside Zed/u)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Disconnect' })).toBeTruthy()
  // No Connect, Reconnect or "agree again" in slice 1.
  expect(screen.queryByRole('button', { name: /connect$/iu })).toHaveProperty('textContent', 'Disconnect')
})

it('a Bot API app never linked through Atum says so, and that the app may still know the person', async () => {
  bridge.botStatus.mockResolvedValue(status('accepted', 'never_linked'))
  const descriptor = { ...app, link: { mode: 'external_account' as const, state: 'never_linked' as const }, bot: { ...app.bot!, transport_mode: 'bot_api' as const } }
  render(frame(descriptor, baseSnapshot, true))

  expect(await row(/^Atum connection: Not connected through Atum$/u)).toBeTruthy()
  await openAccount()
  expect(screen.getByText('Zed may still know you through its own sign-in.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Disconnect' })).toBeNull()
  expect(bridge.connection).not.toHaveBeenCalled()
})

it('confirms a disconnect from its own answer and describes only the clean-up confirmed', async () => {
  bridge.connection.mockResolvedValueOnce(result({ proxyCleanup: 'unconfirmed' }))
  render(frame())
  await openAccount()
  fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))

  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByText('This doesn’t sign you out of Zed or delete your Zed account.')).toBeTruthy()
  bridge.botStatus.mockResolvedValue(status('required', 'unlinked'))
  await confirmIn('Disconnect')

  expect(await screen.findByText('Atum disconnected Zed.')).toBeTruthy()
  expect(bridge.connection).toHaveBeenCalledWith('zz-id', 'disconnect')
  // The provider got the receipt, but the executor drain was not confirmed: it stays pending.
  expect(screen.getByText('Atum hasn’t confirmed that all its sessions for Zed are closed.')).toBeTruthy()
  expect(screen.queryByText('Atum closed its sessions for Zed.')).toBeNull()
  expect(screen.queryByText(/will finish on their own/u)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Disconnect' })).toBeNull()
})

it('POST unconfirmed + read complete: shows the observed state without announcing success', async () => {
  bridge.connection.mockResolvedValueOnce(result({ unlink: 'unknown', proxyCleanup: 'unknown' }))
  render(frame())
  await openAccount()
  fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
  bridge.botStatus.mockResolvedValue(status('required', 'unlinked'))
  await confirmIn('Disconnect')

  expect(await screen.findByText('Disconnected')).toBeTruthy()
  expect(screen.queryByText('Atum disconnected Zed.')).toBeNull()
  expect(screen.getByText('Atum hasn’t confirmed that all its sessions for Zed are closed.')).toBeTruthy()
})

it('lost POST + a read still showing the link: “couldn’t confirm, still connected”, and Disconnect again', async () => {
  bridge.connection.mockRejectedValueOnce(new Error('matrix_app_unavailable'))
  render(frame())
  await openAccount()
  fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
  await confirmIn('Disconnect')

  expect(await screen.findByText('Atum couldn’t confirm the disconnect, and Zed still shows as connected. You can try again.')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Disconnect' })).toBeTruthy()
})

it('lost POST and nothing readable after it: “couldn’t confirm” with Check again, and no action', async () => {
  bridge.connection.mockRejectedValueOnce(new Error('matrix_app_unavailable'))
  render(frame())
  await openAccount()
  fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
  bridge.botStatus.mockRejectedValue(new Error('offline'))
  await confirmIn('Disconnect')

  expect(await screen.findByText('Atum couldn’t confirm the disconnect. Check again to see where it stands.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Disconnect' })).toBeNull()

  bridge.botStatus.mockResolvedValue(status('required', 'unlinked'))
  fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
  expect(await screen.findByText('Disconnected')).toBeTruthy()
  // After a disconnect, Check again also reads the connection (its receipt).
  expect(bridge.connection).toHaveBeenLastCalledWith('zz-id', 'read')
})

it('never picks between the disconnect’s own read and a status read that disagree about the link', async () => {
  render(frame())
  await openAccount()
  fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
  // The status read after the disconnect still says linked; the disconnect's own read says unlinked.
  await confirmIn('Disconnect')

  expect(await screen.findByText('Atum couldn’t confirm the disconnect. Check again to see where it stands.')).toBeTruthy()
  expect(screen.queryByText('Connected')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Disconnect' })).toBeNull()
})

it('reports a local clean-up failure apart from the unlink, and lets it be tried again', async () => {
  bridge.connection.mockResolvedValueOnce(result({ localCleanup: 'unconfirmed' }))
  render(frame())
  await openAccount()
  fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
  bridge.botStatus.mockResolvedValue(status('required', 'unlinked'))
  await confirmIn('Disconnect')

  expect(await screen.findByText('Atum disconnected Zed.')).toBeTruthy()
  expect(screen.getByText('Atum hasn’t confirmed that all its sessions for Zed are closed.')).toBeTruthy()

  bridge.connection.mockResolvedValueOnce(result())
  fireEvent.click(screen.getByRole('button', { name: 'Try clean-up again' }))
  expect(await screen.findByText('Atum closed its sessions for Zed.')).toBeTruthy()
  expect(bridge.connection).toHaveBeenCalledTimes(2)
})

it('keeps unknown proxy clean-up pending across a successful connection read and a remount', async () => {
  bridge.connection.mockResolvedValueOnce(result({ proxyCleanup: 'unknown' }))
  const view = render(frame())
  await openAccount()
  fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
  bridge.botStatus.mockResolvedValue(status('required', 'unlinked'))
  await confirmIn('Disconnect')
  const pendingLine = 'Atum hasn’t confirmed that all its sessions for Zed are closed.'
  expect(await screen.findByText(pendingLine)).toBeTruthy()

  // A fresh, complete connection read lands in the slot: the receipt is fine, the drain still unknown.
  const read = { ...baseSnapshot, apps: { ...baseSnapshot.apps!, connections: { 'zz-unheard': { phase: 'idle' as const, connection: unlinkedConnection('complete') } } } }
  view.rerender(frame(app, read))
  expect(screen.getByText(pendingLine)).toBeTruthy()

  view.unmount()
  render(frame(app, read))
  await openAccount()
  expect(await screen.findByText(pendingLine)).toBeTruthy()
  // The remounted panel announces no outcome of its own.
  expect(screen.queryByText('Atum disconnected Zed.')).toBeNull()
})

it('draws the provider receipt from the connection read: finishing and not confirmed differ', async () => {
  bridge.connection.mockResolvedValueOnce(result({ receipt: 'unconfirmed', connection: unlinkedConnection('unconfirmed') }))
  const view = render(frame())
  await openAccount()
  fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
  bridge.botStatus.mockResolvedValue(status('required', 'unlinked'))
  await confirmIn('Disconnect')

  const unconfirmed = { ...baseSnapshot, apps: { ...baseSnapshot.apps!, connections: { 'zz-unheard': { phase: 'idle' as const, connection: unlinkedConnection('unconfirmed') } } } }
  view.rerender(frame(app, unconfirmed))
  expect(await screen.findByText('Atum couldn’t confirm that Zed was told about the disconnect.')).toBeTruthy()

  const pending = { ...baseSnapshot, apps: { ...baseSnapshot.apps!, connections: { 'zz-unheard': { phase: 'idle' as const, connection: unlinkedConnection('pending') } } } }
  view.rerender(frame(app, pending))
  expect(await screen.findByText('Atum is still letting Zed know about the disconnect.')).toBeTruthy()
  expect(screen.queryByText('Atum couldn’t confirm that Zed was told about the disconnect.')).toBeNull()
})

it('withdraws the chat permission with neutral words, and reads both projections again', async () => {
  render(frame())
  await openPermissions()
  expect(screen.getByText('Zed can reply to you in your chats in Atum.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Withdraw permission' }))
  bridge.botStatus.mockResolvedValue(status('revoked'))
  await confirmIn('Withdraw')

  const done = await screen.findByText('Atum withdrew Zed’s chat permission.')
  expect(done.textContent).not.toMatch(/page|message|close/iu)
  expect(screen.getByText('Withdrawn')).toBeTruthy()
  expect(bridge.botRevoke).toHaveBeenCalledWith('zz-id')
  await waitFor(() => expect(bridge.refresh).toHaveBeenCalled())
  expect(screen.queryByRole('button', { name: 'Withdraw permission' })).toBeNull()
})

it('withdraw unknown + a read still accepted: “couldn’t confirm”, and Withdraw again', async () => {
  bridge.botRevoke.mockRejectedValueOnce(new Error('matrix_app_bot_unavailable'))
  render(frame())
  await openPermissions()
  fireEvent.click(screen.getByRole('button', { name: 'Withdraw permission' }))
  await confirmIn('Withdraw')

  expect(await screen.findByText(/couldn’t confirm the withdrawal, and the permission still shows as allowed/u)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Withdraw permission' })).toBeTruthy()
})

it('shows a Bot API app’s permission without Withdraw, and never says messages stop', async () => {
  const descriptor = { ...app, bot: { ...app.bot!, transport_mode: 'bot_api' as const } }
  render(frame(descriptor, baseSnapshot, true))
  await openPermissions()

  expect(await screen.findByText('Allowed')).toBeTruthy()
  expect(screen.getByText('Messages you send in the chat reach Zed whether or not this is allowed.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Withdraw permission' })).toBeNull()
})

it('sends nothing when the account, room or app changes between the dialog and Confirm', async () => {
  const view = render(frame())
  await openPermissions()
  fireEvent.click(screen.getByRole('button', { name: 'Withdraw permission' }))
  await screen.findByRole('dialog')

  view.rerender(frame(app, { ...baseSnapshot, petScope: 'next-generation' }))
  await confirmIn('Withdraw')

  await waitFor(() => expect(bridge.refresh).toHaveBeenCalled())
  expect(bridge.botRevoke).not.toHaveBeenCalled()
  expect(screen.queryByText('Atum withdrew Zed’s chat permission.')).toBeNull()
})

it('drops an answer that arrives after the account or room changed, and reports nothing', async () => {
  let answer!: (value: unknown) => void
  bridge.botRevoke.mockReturnValueOnce(new Promise(resolve => { answer = resolve }))
  const view = render(frame())
  await openPermissions()
  fireEvent.click(screen.getByRole('button', { name: 'Withdraw permission' }))
  await confirmIn('Withdraw')
  await waitFor(() => expect(bridge.botRevoke).toHaveBeenCalled())

  view.rerender(frame(app, { ...baseSnapshot, roomId: '!another:test' }))
  await act(async () => answer(status('revoked')))

  expect(screen.queryByText('Atum withdrew Zed’s chat permission.')).toBeNull()
  expect(screen.queryByText(/couldn’t confirm/u)).toBeNull()
})

it('moves focus into a screen and back to the row that opened it', async () => {
  render(frame())
  const title = await openAccount()
  expect(window.document.activeElement).toBe(title)

  fireEvent.click(screen.getByRole('button', { name: 'Back' }))
  await waitFor(() => expect(window.document.activeElement?.getAttribute('data-app-panel-manage-row')).toBe('account'))
})

it('gives every app the same sections from its declarations alone', async () => {
  const other: AppDescriptor = { ...app, app: 'another-unheard', app_id: 'other-id', app_version_id: 'other-v1', name: { en: 'Other' },
    bot: { ...app.bot!, display_name: 'Other' } }

  const shape = () => [...window.document.querySelectorAll('[data-app-panel-manage-row]')].map(node => node.getAttribute('aria-label')?.replace(/^[^:]+/u, 'row'))

  const first = render(frame())
  await accountRow()
  await waitFor(() => expect(shape()).toEqual(['row: Connected', 'row: Allowed']))
  first.unmount()

  bridge.menu.mockResolvedValue({ ...menu, app: other })
  render(frame(other))
  await waitFor(() => expect(shape()).toEqual(['row: Connected', 'row: Allowed']))
  expect(await permissionRow()).toBeTruthy()
})
