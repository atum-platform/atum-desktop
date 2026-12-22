import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'
import { resetAppViewOverlayForTests } from '@/store/app-view-overlay'

import type { AppBotStatus } from '../../../shared/app-bot-status'
import type { AppDescriptor } from '../../../shared/app-catalog'
import type { MatrixAppMenu, MatrixSnapshot } from '../../../shared/matrix'
import type { MatrixAppConnection, MatrixAppDisconnectResult, MatrixAppNotSent } from '../../../shared/matrix-apps'

import { resetDisconnectMemoryForTests } from './account-state'
import { AppPanelHost } from './panel-host.test-support'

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
  state: 'ready', identity: { userId: '@owner:test', deviceId: 'OWNER' }, roomId: '!dm:test', petScope: 'owner:1',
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

const linkedConnection = (extra: Partial<MatrixAppConnection> = {}): MatrixAppConnection => ({
  state: 'linked', connectionRequired: true, available: true, readiness: 'ready', ...extra
})

// What the dialog showed, as it crosses IPC with the command (review R1 P1-5).
const target = { scope: 'owner:1', userId: '@owner:test', deviceId: 'OWNER', roomId: '!dm:test', appVersionId: 'zz-v1' }

const result = (extra: Partial<MatrixAppDisconnectResult> = {}): MatrixAppDisconnectResult => ({
  unlink: 'unlinked', receipt: 'complete', proxyCleanup: 'complete', localCleanup: 'complete',
  connection: unlinkedConnection(), ...extra
})

const bridge = {
  menu: vi.fn(async () => menu),
  botStatus: vi.fn(async (): Promise<unknown> => status('accepted')),
  // A bound Withdraw answers its consent and this Mac's clean-up apart (review R2).
  botRevoke: vi.fn(async (): Promise<unknown> => ({ status: status('revoked'), localCleanup: 'complete' })),
  connection: vi.fn(async (): Promise<MatrixAppDisconnectResult | MatrixAppNotSent | void> => result()),
  connectionStatus: vi.fn(async (): Promise<MatrixAppConnection> => linkedConnection()),
  refresh: vi.fn(async () => undefined)
}

beforeEach(() => {
  vi.clearAllMocks()
  resetAppViewOverlayForTests()
  resetDisconnectMemoryForTests()
  bridge.menu.mockResolvedValue(menu)
  bridge.botStatus.mockResolvedValue(status('accepted'))
  bridge.botRevoke.mockResolvedValue({ status: status('revoked'), localCleanup: 'complete' })
  bridge.connection.mockResolvedValue(result())
  bridge.connectionStatus.mockResolvedValue(linkedConnection())
  bridge.refresh.mockResolvedValue(undefined)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  Object.assign(window, { atumMatrix: { apps: { ...bridge, onReturn: () => () => {}, view: {
    open: vi.fn(), close: vi.fn(), setVisibility: vi.fn(), setBounds: vi.fn(), focus: vi.fn(), reload: vi.fn(), onState: () => () => {}
  } } } })
})

afterEach(() => { cleanup(); vi.unstubAllGlobals(); Reflect.deleteProperty(window, 'atumMatrix') })

const frame = (descriptor: AppDescriptor = app, snapshot: MatrixSnapshot = baseSnapshot, botApiRoom = false, hidden = false) => (
  <I18nProvider configClient={null} initialLocale="en">
    <AppPanelHost app={descriptor} botApiRoom={botApiRoom} hidden={hidden} onBackToChat={() => {}}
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
  let linkAnswer!: (value: MatrixAppConnection) => void
  bridge.botStatus.mockReturnValueOnce(new Promise(resolve => { answer = resolve }))
  bridge.connectionStatus.mockReturnValueOnce(new Promise(resolve => { linkAnswer = resolve }))
  render(frame())

  const loading = await row(/^Atum connection: Checking…$/u)
  expect(loading.getAttribute('aria-busy')).toBe('true')
  expect(loading.querySelector('.ak-skeleton')).toBeTruthy()
  expect(await row(/^Permissions: Checking…$/u)).toBeTruthy()

  // The status alone never stands in for the connection read still under way.
  await act(async () => answer(status('accepted')))
  expect(await row(/^Permissions: Allowed$/u)).toBeTruthy()
  expect(await row(/^Atum connection: Checking…$/u)).toBeTruthy()

  await act(async () => linkAnswer(linkedConnection()))
  expect(await row(/^Atum connection: Connected$/u)).toBeTruthy()
  // The display read is the side-effect-free one; the settling `connection('read')` is never started here.
  expect(bridge.connectionStatus).toHaveBeenCalledWith('zz-id')
  expect(bridge.connection).not.toHaveBeenCalled()
})

it('draws a failed read as "can’t check" with Retry and no action, never as not connected', async () => {
  bridge.botStatus.mockRejectedValue(new Error('matrix_app_bot_unavailable'))
  bridge.connectionStatus.mockRejectedValue(new Error('matrix_app_unavailable'))
  render(frame())

  expect(await accountRow()).toHaveProperty('textContent', expect.stringContaining('Can’t check right now'))
  await openAccount()
  expect((await screen.findAllByText('Can’t check right now')).length).toBeGreaterThan(0)
  expect(screen.queryByText('Not connected')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Disconnect' })).toBeNull()

  bridge.botStatus.mockResolvedValue(status('accepted'))
  bridge.connectionStatus.mockResolvedValue(linkedConnection())
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByRole('button', { name: 'Disconnect' })).toBeTruthy()
  // Retry reads; it never asks the catalog to refresh from here.
  expect(bridge.refresh).not.toHaveBeenCalled()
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
  fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }))
  bridge.botStatus.mockRejectedValue(new Error('offline'))
  bridge.connectionStatus.mockRejectedValue(new Error('offline'))
  await confirmIn('Disconnect')

  expect(await screen.findByText('Atum ended its connection to Zed.')).toBeTruthy()
  expect(screen.getByText('Disconnected')).toBeTruthy()
  expect(screen.queryByText('Connected')).toBeNull()
})

it('says what the Atum connection is and is not, and offers Disconnect only while linked', async () => {
  render(frame())
  await openAccount()
  await screen.findByRole('button', { name: 'Disconnect' })
  expect(screen.getByText('The Atum connection links your Atum account to your account in Zed.')).toBeTruthy()
  expect(screen.getByText(/Signing in or out of Zed, switching accounts and deleting your Zed account happen inside Zed/u)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Disconnect' })).toBeTruthy()
  // No Connect, Reconnect or "agree again" in slice 1.
  expect(screen.queryByRole('button', { name: /connect$/iu })).toHaveProperty('textContent', 'Disconnect')
})

it('a Bot API app never linked through Atum says so, and that the app may still know the person', async () => {
  bridge.botStatus.mockResolvedValue(status('accepted', 'never_linked'))
  bridge.connectionStatus.mockResolvedValue({ state: 'never_linked', connectionRequired: false, available: true, readiness: 'not_linked' })
  const descriptor = { ...app, link: { mode: 'external_account' as const, state: 'never_linked' as const }, bot: { ...app.bot!, transport_mode: 'bot_api' as const } }
  render(frame(descriptor, baseSnapshot, true))

  expect(await row(/^Atum connection: Not connected through Atum$/u)).toBeTruthy()
  await openAccount()
  expect(screen.getByText('Zed may still recognise you through its own sign-in.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Disconnect' })).toBeNull()
  expect(bridge.connection).not.toHaveBeenCalled()
})

it('confirms a disconnect from its own answer and describes only the clean-up confirmed', async () => {
  bridge.connection.mockResolvedValueOnce(result({ proxyCleanup: 'unconfirmed' }))
  render(frame())
  await openAccount()
  fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }))

  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByText('This doesn’t sign you out of Zed or delete your Zed account.')).toBeTruthy()
  bridge.botStatus.mockResolvedValue(status('required', 'unlinked'))
  bridge.connectionStatus.mockResolvedValue(unlinkedConnection())
  await confirmIn('Disconnect')

  expect(await screen.findByText('Atum ended its connection to Zed.')).toBeTruthy()
  // The dialog's binding crosses IPC with the command (review R1 P1-5).
  expect(bridge.connection).toHaveBeenCalledWith('zz-id', 'disconnect', { expect: target })
  // The provider got the receipt, but the executor drain was not confirmed: it stays pending.
  expect(screen.getByText('Clean-up is still pending. Atum couldn’t confirm that all of its sessions for Zed are closed.')).toBeTruthy()
  expect(screen.queryByText('Atum closed its sessions for Zed.')).toBeNull()
  expect(screen.queryByText(/will finish on their own/u)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Disconnect' })).toBeNull()
})

it('POST unconfirmed + read complete: shows the observed state without announcing success', async () => {
  bridge.connection.mockResolvedValueOnce(result({ unlink: 'unknown', proxyCleanup: 'unknown' }))
  render(frame())
  await openAccount()
  fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }))
  bridge.botStatus.mockResolvedValue(status('required', 'unlinked'))
  bridge.connectionStatus.mockResolvedValue(unlinkedConnection())
  await confirmIn('Disconnect')

  expect(await screen.findByText('Disconnected')).toBeTruthy()
  expect(screen.queryByText('Atum ended its connection to Zed.')).toBeNull()
  expect(screen.getByText('Clean-up is still pending. Atum couldn’t confirm that all of its sessions for Zed are closed.')).toBeTruthy()
})

it('lost POST + a read still showing the link: “couldn’t confirm, still connected”, and Disconnect again', async () => {
  bridge.connection.mockRejectedValueOnce(new Error('matrix_app_unavailable'))
  render(frame())
  await openAccount()
  fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }))
  await confirmIn('Disconnect')

  expect(await screen.findByText('Atum couldn’t confirm the disconnect, and Zed still shows as connected. You can try again.')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Disconnect' })).toBeTruthy()
})

it('lost POST and nothing readable after it: “couldn’t confirm” with Check again, and no action', async () => {
  bridge.connection.mockRejectedValueOnce(new Error('matrix_app_unavailable'))
  render(frame())
  await openAccount()
  fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }))
  bridge.botStatus.mockRejectedValue(new Error('offline'))
  bridge.connectionStatus.mockRejectedValue(new Error('offline'))
  await confirmIn('Disconnect')

  expect(await screen.findByText('Atum couldn’t confirm the disconnect. Check again to see where it stands.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Disconnect' })).toBeNull()

  bridge.botStatus.mockResolvedValue(status('required', 'unlinked'))
  bridge.connectionStatus.mockResolvedValue(unlinkedConnection())
  fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
  expect(await screen.findByText('Disconnected')).toBeTruthy()
  // Check again reads the connection side-effect free; it never runs the settling read.
  expect(bridge.connection).not.toHaveBeenCalledWith('zz-id', 'read')
  expect(bridge.connection).toHaveBeenCalledTimes(1)
})

it('never picks between a connection read and a status read of the same check that disagree about the link', async () => {
  render(frame())
  await openAccount()
  fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }))
  // After the disconnect the connection read says unlinked while the status read still says linked.
  bridge.connectionStatus.mockResolvedValue(unlinkedConnection())
  await confirmIn('Disconnect')

  expect(await screen.findByText('Atum couldn’t confirm the disconnect. Check again to see where it stands.')).toBeTruthy()
  expect(screen.queryByText('Connected')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Disconnect' })).toBeNull()
})

it('reports a local clean-up failure apart from the unlink, and offers only a read-only Check again', async () => {
  bridge.connection.mockResolvedValueOnce(result({ localCleanup: 'unconfirmed' }))
  render(frame())
  await openAccount()
  fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }))
  bridge.botStatus.mockResolvedValue(status('required', 'unlinked'))
  bridge.connectionStatus.mockResolvedValue(unlinkedConnection())
  await confirmIn('Disconnect')

  const pendingLine = 'Clean-up is still pending. Atum couldn’t confirm that all of its sessions for Zed are closed.'
  expect(await screen.findByText('Atum ended its connection to Zed.')).toBeTruthy()
  expect(screen.getByText(pendingLine)).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Try clean-up again' })).toBeNull()

  const reads = bridge.connectionStatus.mock.calls.length
  fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
  await waitFor(() => expect(bridge.connectionStatus.mock.calls.length).toBeGreaterThan(reads))
  // A read never clears clean-up the disconnect left unconfirmed, and nothing is re-sent.
  expect(screen.getByText(pendingLine)).toBeTruthy()
  expect(bridge.connection).toHaveBeenCalledTimes(1)
})

// Review R1 P1-2: the old cleanup retry re-sent Disconnect without a confirmation. A link made
// again on another device (or consent agreed again) while the warning showed would have been undone.
it('never undoes a link made again elsewhere: Check again only reads, and Disconnect asks again', async () => {
  bridge.connection.mockResolvedValueOnce(result({ proxyCleanup: 'pending' }))
  render(frame())
  await openAccount()
  fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }))
  bridge.botStatus.mockResolvedValue(status('required', 'unlinked'))
  bridge.connectionStatus.mockResolvedValue(unlinkedConnection())
  await confirmIn('Disconnect')
  expect(await screen.findByText('Clean-up is still pending. Atum couldn’t confirm that all of its sessions for Zed are closed.')).toBeTruthy()

  // Linked again from another device, and consent agreed again, while the warning is on screen.
  bridge.botStatus.mockResolvedValue(status('accepted'))
  bridge.connectionStatus.mockResolvedValue(linkedConnection())
  fireEvent.click(screen.getByRole('button', { name: 'Check again' }))

  expect(await screen.findByText('Connected')).toBeTruthy()
  expect(bridge.connection).toHaveBeenCalledTimes(1)
  expect(bridge.botRevoke).not.toHaveBeenCalled()
  // A new Disconnect goes only through the linked-state confirmation.
  fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }))
  expect(await screen.findByRole('dialog')).toBeTruthy()
  expect(bridge.connection).toHaveBeenCalledTimes(1)
})

it('keeps unknown proxy clean-up pending across a successful connection read and a remount', async () => {
  bridge.connection.mockResolvedValueOnce(result({ proxyCleanup: 'unknown' }))
  const view = render(frame())
  await openAccount()
  fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }))
  bridge.botStatus.mockResolvedValue(status('required', 'unlinked'))
  bridge.connectionStatus.mockResolvedValue(unlinkedConnection())
  await confirmIn('Disconnect')
  const pendingLine = 'Clean-up is still pending. Atum couldn’t confirm that all of its sessions for Zed are closed.'
  expect(await screen.findByText(pendingLine)).toBeTruthy()

  // A fresh, complete connection read lands in the slot: the receipt is fine, the drain still unknown.
  const read = { ...baseSnapshot, apps: { ...baseSnapshot.apps!, connections: { 'zz-unheard': { phase: 'idle' as const, connection: unlinkedConnection('complete') } } } }
  const reads = bridge.connectionStatus.mock.calls.length
  view.rerender(frame(app, read))
  // The slot changing is a reason to read again; the read succeeds and the drain stays unknown.
  await waitFor(() => expect(bridge.connectionStatus.mock.calls.length).toBeGreaterThan(reads))
  expect(await screen.findByText(pendingLine)).toBeTruthy()

  view.unmount()
  render(frame(app, read))
  await openAccount()
  expect(await screen.findByText(pendingLine)).toBeTruthy()
  // The remounted panel announces no outcome of its own.
  expect(screen.queryByText('Atum ended its connection to Zed.')).toBeNull()
})

it('draws the provider receipt from the connection read: finishing and not confirmed differ', async () => {
  bridge.connection.mockResolvedValueOnce(result({ receipt: 'unconfirmed', connection: unlinkedConnection('unconfirmed') }))
  render(frame())
  await openAccount()
  fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }))
  bridge.botStatus.mockResolvedValue(status('required', 'unlinked'))
  bridge.connectionStatus.mockResolvedValue(unlinkedConnection('unconfirmed'))
  await confirmIn('Disconnect')
  expect(await screen.findByText('Atum couldn’t confirm that Zed was told about the disconnect.')).toBeTruthy()

  // A receipt still pending or unconfirmed can be checked again, read-only.
  bridge.connectionStatus.mockResolvedValue(unlinkedConnection('pending'))
  fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
  expect(await screen.findByText('Atum is still letting Zed know about the disconnect.')).toBeTruthy()
  expect(screen.queryByText('Atum couldn’t confirm that Zed was told about the disconnect.')).toBeNull()
  expect(bridge.connection).toHaveBeenCalledTimes(1)
})

it('shows an unlink made on another device, with its receipt, from the connection read alone', async () => {
  bridge.botStatus.mockResolvedValue(status('required', 'unlinked'))
  bridge.connectionStatus.mockResolvedValue(unlinkedConnection('pending'))
  render(frame())
  await openAccount()

  expect(await screen.findByText('Disconnected')).toBeTruthy()
  expect(screen.getByText('Atum is still letting Zed know about the disconnect.')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Check again' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Disconnect' })).toBeNull()
})

// Review R1 P1-1: a dead-lettered provider receipt reads `linked / unavailable / available` on the
// connection endpoint; the bot status flattens it to `ready=false, available=true` ("finishing").
it('draws a dead-lettered provider receipt from the connection read as needing attention, not finishing', async () => {
  bridge.botStatus.mockResolvedValue({ ...status('accepted'), link: { state: 'linked', ready: false, available: true } })
  bridge.connectionStatus.mockResolvedValue(linkedConnection({ readiness: 'unavailable', available: true }))
  render(frame())

  expect(await row(/^Atum connection: Needs attention$/u)).toBeTruthy()
  expect(screen.queryByText('Finishing setup')).toBeNull()
})

// Review R1 P1-1: the panel stayed on its first read while the same app, room and version stayed mounted.
it('reads both projections again when a Connect or consent change reaches a panel that stays mounted', async () => {
  const unlinkedApp: AppDescriptor = { ...app, link: { mode: 'external_account', state: 'never_linked' }, bot: { ...app.bot!, consent: 'required' } }
  bridge.botStatus.mockResolvedValue(status('required', 'never_linked'))
  bridge.connectionStatus.mockResolvedValue({ state: 'never_linked', connectionRequired: true, available: true, readiness: 'not_linked' })
  const view = render(frame(unlinkedApp))

  expect(await row(/^Atum connection: Not connected$/u)).toBeTruthy()
  expect(await row(/^Permissions: Not given yet$/u)).toBeTruthy()

  // The setup card agrees and connects; the catalog the workspace publishes says so.
  bridge.botStatus.mockResolvedValue(status('accepted'))
  bridge.connectionStatus.mockResolvedValue(linkedConnection())
  view.rerender(frame(app))

  expect(await row(/^Atum connection: Connected$/u)).toBeTruthy()
  expect(await row(/^Permissions: Allowed$/u)).toBeTruthy()
  await openAccount()
  expect(await screen.findByRole('button', { name: 'Disconnect' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Back' }))
  await openPermissions()
  expect(await screen.findByRole('button', { name: 'Withdraw permission' })).toBeTruthy()
})

it('reads again each time the panel comes back on screen, and shows the old value only as stale meanwhile', async () => {
  const view = render(frame())
  expect(await row(/^Atum connection: Connected$/u)).toBeTruthy()
  view.rerender(frame(app, baseSnapshot, false, true))

  // Revoked on another device while the panel was away; every read now waits on one answer.
  let answer!: (value: unknown) => void
  const later = new Promise(resolve => { answer = resolve })
  bridge.botStatus.mockImplementation(() => later)
  const reads = bridge.botStatus.mock.calls.length
  view.rerender(frame(app, baseSnapshot, false, false))
  await waitFor(() => expect(bridge.botStatus.mock.calls.length).toBeGreaterThan(reads))

  await openPermissions()
  // The earlier "allowed" is still drawn, but never with Withdraw, until the current read completes.
  expect(screen.queryByRole('button', { name: 'Withdraw permission' })).toBeNull()
  await act(async () => answer(status('revoked')))
  expect(await screen.findByText('Withdrawn')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Withdraw permission' })).toBeNull()
})

// Review R2 P1-1: main rebuilds the bot object on every snapshot, so an ordinary timeline update
// reaches the panel as a new-but-equal descriptor. Only a change in the facts reads again.
it('reads nothing again for an equal descriptor or a timeline update, and once for a real fact change', async () => {
  const view = render(frame())
  expect(await row(/^Atum connection: Connected$/u)).toBeTruthy()
  expect(await row(/^Permissions: Allowed$/u)).toBeTruthy()
  const statusReads = bridge.botStatus.mock.calls.length
  const linkReads = bridge.connectionStatus.mock.calls.length

  for (const body of ['one', 'two', 'three']) {
    const timeline = { ...baseSnapshot, messages: [{ id: body } as never] }
    view.rerender(frame({ ...app, bot: { ...app.bot! }, link: { ...app.link } }, timeline))
    await act(async () => { await Promise.resolve() })
  }

  expect(bridge.botStatus.mock.calls.length).toBe(statusReads)
  expect(bridge.connectionStatus.mock.calls.length).toBe(linkReads)
  expect(await row(/^Atum connection: Connected$/u)).toBeTruthy()
  expect(await row(/^Permissions: Allowed$/u)).toBeTruthy()

  // Consent withdrawn on another device: the catalog's fact changes, and exactly one pass reads.
  bridge.botStatus.mockResolvedValue(status('revoked'))
  view.rerender(frame({ ...app, bot: { ...app.bot!, consent: 'required' } }))
  expect(await row(/^Permissions: Withdrawn$/u)).toBeTruthy()
  await act(async () => { await Promise.resolve() })
  expect(bridge.botStatus.mock.calls.length).toBe(statusReads + 1)
  expect(bridge.connectionStatus.mock.calls.length).toBe(linkReads + 1)
})

it('withdraws the chat permission with neutral words, and reads both projections again', async () => {
  render(frame())
  await openPermissions()
  expect(screen.getByText('Zed can reply to you in your chats in Atum.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Withdraw permission' }))
  bridge.botStatus.mockResolvedValue(status('revoked'))
  const statusReads = bridge.botStatus.mock.calls.length
  const linkReads = bridge.connectionStatus.mock.calls.length
  await confirmIn('Withdraw')

  const done = await screen.findByText('Atum withdrew Zed’s chat permission.')
  expect(done.textContent).not.toMatch(/page|message|close/iu)
  expect(screen.getByText('Withdrawn')).toBeTruthy()
  expect(bridge.botRevoke).toHaveBeenCalledWith('zz-id', target)
  // Main reads the catalog again after the revoke (review R1 P1-4); the panel reads both projections.
  await waitFor(() => expect(bridge.botStatus.mock.calls.length).toBeGreaterThan(statusReads))
  await waitFor(() => expect(bridge.connectionStatus.mock.calls.length).toBeGreaterThan(linkReads))
  expect(bridge.refresh).not.toHaveBeenCalled()
  expect(screen.queryByRole('button', { name: 'Withdraw permission' })).toBeNull()
})

// Review R2 (new P1): the consent DELETE succeeded but this Mac's partition clear failed.
it('shows a withdrawn permission with its clean-up still pending, not plain success, when local clean-up failed', async () => {
  bridge.botRevoke.mockResolvedValueOnce({ status: status('revoked'), localCleanup: 'unconfirmed' })
  render(frame())
  await openPermissions()
  fireEvent.click(screen.getByRole('button', { name: 'Withdraw permission' }))
  bridge.botStatus.mockResolvedValue(status('revoked'))
  await confirmIn('Withdraw')

  expect(await screen.findByText('Atum withdrew Zed’s chat permission.')).toBeTruthy()
  expect(screen.getByText('Withdrawn')).toBeTruthy()
  const pending = await screen.findByText('Clean-up on this device is still pending. Atum couldn’t confirm that its local page data for Zed is cleared.')
  expect(pending.getAttribute('data-app-panel-manage-line')).toBe('cleanup-pending')
  // The panel's own reconciliation after the action (a successful read) does not clear it.
  const reads = bridge.botStatus.mock.calls.length
  await waitFor(() => expect(bridge.botStatus.mock.calls.length).toBeGreaterThanOrEqual(reads))
  await act(async () => { await Promise.resolve() })
  expect(screen.getByText('Clean-up on this device is still pending. Atum couldn’t confirm that its local page data for Zed is cleared.')).toBeTruthy()
})

it('says nothing about clean-up after a Withdraw whose clean-up completed', async () => {
  render(frame())
  await openPermissions()
  fireEvent.click(screen.getByRole('button', { name: 'Withdraw permission' }))
  bridge.botStatus.mockResolvedValue(status('revoked'))
  await confirmIn('Withdraw')

  expect(await screen.findByText('Atum withdrew Zed’s chat permission.')).toBeTruthy()
  expect(screen.queryByText(/page data on this Mac/u)).toBeNull()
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

it('offers Withdraw for a Bot API app once 0630 is live, keeps the dialog neutral, and never says messages stop', async () => {
  const descriptor = { ...app, bot: { ...app.bot!, transport_mode: 'bot_api' as const } }
  render(frame(descriptor, baseSnapshot, true))
  await openPermissions()

  expect(await screen.findByText('Allowed')).toBeTruthy()
  expect(screen.getByText('Messages you send in the chat reach Zed whether or not this is allowed.')).toBeTruthy()
  const withdrawBtn = screen.getByRole('button', { name: 'Withdraw permission' })
  expect(withdrawBtn).toBeTruthy()
  fireEvent.click(withdrawBtn)
  const dialog = await screen.findByRole('dialog')
  expect(dialog.textContent).toContain('Messages you send in the chat still reach Zed.')
  expect(dialog.textContent).not.toContain('won’t open new pages')
})

it('sends nothing when the account, room or app changes between the dialog and Confirm', async () => {
  const view = render(frame())
  await openPermissions()
  fireEvent.click(screen.getByRole('button', { name: 'Withdraw permission' }))
  await screen.findByRole('dialog')

  const reads = bridge.botStatus.mock.calls.length
  view.rerender(frame(app, { ...baseSnapshot, petScope: 'next-generation' }))
  await confirmIn('Withdraw')

  await waitFor(() => expect(bridge.botStatus.mock.calls.length).toBeGreaterThan(reads))
  expect(bridge.botRevoke).not.toHaveBeenCalled()
  expect(screen.queryByText('Atum withdrew Zed’s chat permission.')).toBeNull()
})

it('reports nothing when main refuses a command whose dialog binding it no longer holds', async () => {
  bridge.connection.mockResolvedValueOnce({ outcome: 'not_sent' })
  render(frame())
  await openAccount()
  fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }))
  await confirmIn('Disconnect')

  expect(await screen.findByRole('button', { name: 'Disconnect' })).toBeTruthy()
  expect(screen.queryByText('Atum ended its connection to Zed.')).toBeNull()
  expect(screen.queryByText(/couldn’t confirm/u)).toBeNull()
  expect(screen.queryByText(/hasn’t confirmed/u)).toBeNull()
})

// Review R1 P2: a menu arriving late must not run the default page over a screen the person opened.
it('keeps a management screen opened before the menu arrives, over the declared default page', async () => {
  let answer!: (value: MatrixAppMenu) => void
  bridge.menu.mockReturnValueOnce(new Promise(resolve => { answer = resolve }))
  render(frame())
  await openAccount()

  await act(async () => answer({ ...menu, defaultPage: 'readings' }))
  expect(screen.getByRole('heading', { name: 'Atum connection' })).toBeTruthy()
  expect(screen.queryByRole('heading', { name: 'Readings' })).toBeNull()
})

// Review R1 P2: a confirmation must not reopen when its screen is left and opened again.
it('drops an open confirmation when its screen is left', async () => {
  render(frame())
  await openAccount()
  fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }))
  expect(await screen.findByRole('dialog')).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: 'Back', hidden: true }))
  await openAccount()
  await screen.findByRole('button', { name: 'Disconnect' })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(bridge.connection).not.toHaveBeenCalled()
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
