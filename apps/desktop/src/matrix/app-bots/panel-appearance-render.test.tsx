import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'
import { resetAppViewOverlayForTests } from '@/store/app-view-overlay'

import legacyFixture from '../../../shared/__fixtures__/look-pack-v1.3/fixtures/legacy.published.json'
import noArtFixture from '../../../shared/__fixtures__/look-pack-v1.3/fixtures/no-art.published.json'
import pageBaseFixture from '../../../shared/__fixtures__/look-pack-v1.3/fixtures/page-base.published.json'
import type { AppDescriptor } from '../../../shared/app-catalog'
import { APP_VIEW_FALLBACK_GROUND, type AppViewState } from '../../../shared/app-view/ipc'
import { decodeLookPack, type LookPackPublished } from '../../../shared/look-pack'
import type { MatrixAppMenu, MatrixSnapshot } from '../../../shared/matrix'

import { AppBotPanel, type AppPanelHostChrome } from './panel'

// look-pack v1.3 `panel_appearance` on the rendered panel. The app is Platform's synthetic "River"
// (routes home, reports, iOS variant reports-reader, composer action chat); the panel knows it only
// by data, never by slug.
const noArt = decodeLookPack(noArtFixture)!
const pageBase = decodeLookPack(pageBaseFixture)!
const legacy = decodeLookPack(legacyFixture)!

const app: AppDescriptor = {
  app: 'river', app_id: 'river-id', app_version_id: 'river-v1', name: { en: 'River' },
  subtitle: null, description: null, icon: null, accent: null, affiliation: 'partner',
  verified: true, availability: 'available', roster_default: true, roster_order: 1,
  supported_modes: ['direct'], has_surface: true, link: { mode: 'external_account', state: 'linked' },
  bot: {
    v: 1, user_id: '@river:test', handle: 'river', display_name: 'River',
    avatar: { url: 'data:image/png;base64,aA==', sha256: 'a'.repeat(64) }, device_generation: 1,
    device: { device_id: 'BOT', ed25519: 'a'.repeat(43), curve25519: 'b'.repeat(43) }, state: 'active',
    groups: true, consent: 'accepted', disclosure_version: 1, open_route_id: 'open',
    open_shared_memory: true, purchase_route_id: 'reports'
  },
  look: noArt
}

const snapshotFor = (outer: 'light' | 'dark', descriptor: AppDescriptor): MatrixSnapshot => ({
  state: 'ready', identity: { userId: '@owner:test', deviceId: 'OWNER' }, roomId: '!dm:test',
  rooms: [{ id: '!dm:test', name: 'River', direct: true, encrypted: true, membership: 'join',
    participants: [{ userId: '@owner:test', membership: 'join' }, { userId: '@river:test', membership: 'join' }] }],
  messages: [], error: null, apps: { state: 'ready', apps: [descriptor], connections: {} },
  displayPreferences: { appearance: { value: outer, writable: true }, textSize: { value: 100, writable: true } }
} as MatrixSnapshot)

const menuFor = (look: LookPackPublished | null | undefined): MatrixAppMenu => ({
  app: { ...app, look },
  routes: [
    { id: 'home', label: { en: 'Home', vi: 'Nhà' }, icon: 'home', session: 'required' },
    { id: 'reports', label: { en: 'Reports', vi: 'Báo cáo' }, icon: 'chart', session: 'required' },
    { id: 'reports-reader', label: { en: 'Reader', vi: 'Đọc' }, icon: 'book', session: 'required' }
  ],
  actions: [{ id: 'chat', label: { en: 'Chat', vi: 'Chat' }, icon: 'chat', session: 'required' }]
})

const menu = vi.fn(async () => menuFor(noArt))
let viewSerial = 0

const open = vi.fn<(input: { route_id: string; background?: string }) => Promise<{ viewId: string }>>(
  async () => ({ viewId: `view-${++viewSerial}` })
)

beforeEach(() => {
  vi.clearAllMocks()
  viewSerial = 0
  menu.mockResolvedValue(menuFor(noArt))
  resetAppViewOverlayForTests()
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  Object.assign(window, { atumMatrix: { apps: {
    menu, onReturn: () => () => {}, view: {
      open, close: async () => ({ ok: true }), reload: async () => ({ ok: true }), back: async () => ({ ok: true }),
      setVisibility: async () => ({ ok: true }), setBounds: async () => ({ ok: true }), focus: async () => ({ ok: true }),
      onState: (_fn: (state: AppViewState) => void) => () => {}
    }
  } } })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); Reflect.deleteProperty(window, 'atumMatrix') })

const frame = ({ outer = 'dark', descriptor = app, chrome, request }: {
  outer?: 'light' | 'dark'
  descriptor?: AppDescriptor
  chrome?: AppPanelHostChrome
  request?: { appId: string; routeId: string; scope: string; serial: number }
} = {}) => <I18nProvider configClient={null} initialLocale="en">
  <AppBotPanel app={descriptor} botApiRoom={false} chrome={chrome} hidden={false} onBackToChat={() => {}}
    request={request} snapshot={snapshotFor(outer, descriptor)} />
</I18nProvider>

const card = () => window.document.querySelector<HTMLElement>('[data-app-bot-panel]')!
const view = () => window.document.querySelector<HTMLElement>('[data-app-panel-view]')!

const choosePage = async (name: string) => {
  const calls = open.mock.calls.length
  fireEvent.click(await screen.findByRole('button', { name }))
  // The card restyles in the same render that chose the page, before main is asked to open it.
  await waitFor(() => expect(open.mock.calls.length).toBe(calls + 1))
}

it('dresses the home in the app default and each page in its own, on the first frame of each', async () => {
  render(frame({ outer: 'light' }))

  // Before any route is chosen: the app default (dark) on Atum's own dark card over a light window.
  expect(card().className).toContain('ak-dark')
  expect(card().dataset.appPanelAppearance).toBe('dark')
  expect(card().dataset.appPanelAppearanceSource).toBe('app')
  expect(card().hasAttribute('data-app-panel-backing')).toBe(true)

  // The page home declares light: the card, the bar and the native view's first paint follow at once.
  await choosePage('Home')
  expect(card().className).toContain('ak-light')
  expect(card().className).not.toContain('ak-dark')
  expect(card().dataset.appPanelAppearanceSource).toBe('page')
  expect(card().hasAttribute('data-app-panel-backing')).toBe(false)
  expect(view().className).toContain('ak-light')
  expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ route_id: 'home' }))

  // Back to the pages: the app default again, with no round trip.
  const reads = menu.mock.calls.length
  fireEvent.click(screen.getByRole('button', { name: 'Back' }))
  expect(card().dataset.appPanelAppearance).toBe('dark')
  expect(menu.mock.calls.length).toBe(reads)
})

it('switches pages from the cached menu and themes the portalled menus with the card', async () => {
  render(frame({ outer: 'dark' }))
  await choosePage('Reader')
  // reports-reader is light under a dark window and a dark app default: Atum's light ground paints first.
  expect(card().dataset.appPanelAppearance).toBe('light')
  expect(card().hasAttribute('data-app-panel-backing')).toBe(true)
  expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ route_id: 'reports-reader', background: APP_VIEW_FALLBACK_GROUND.light }))

  fireEvent.keyDown(window.document.querySelector('[data-app-panel-switch]')!, { key: 'Enter' })
  const list = await screen.findByRole('menu')
  // Portalled to the body, outside the card, yet in the card's theme.
  expect(card().contains(list)).toBe(false)
  expect(list.className).toContain('ak-light')
  expect(list.className).toContain('app-panel-menu')

  fireEvent.click(within(list).getByRole('menuitem', { name: /Reports/ }))
  await waitFor(() => expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ route_id: 'reports' })))
  // reports is undeclared: it inherits the app default, dark, the window's own appearance.
  expect(card().dataset.appPanelAppearance).toBe('dark')
  expect(card().dataset.appPanelAppearanceSource).toBe('app')
  expect(card().hasAttribute('data-app-panel-backing')).toBe(false)
})

it('keeps the white page base under a dark control backing, with Atum’s ground behind its states', async () => {
  const descriptor = { ...app, look: pageBase }
  menu.mockResolvedValue(menuFor(pageBase))
  render(frame({ outer: 'light', descriptor }))
  // Only page "home" declares (dark); the pages home has no default, so it is the legacy panel.
  await screen.findByRole('button', { name: 'Home' })
  expect(card().hasAttribute('data-app-panel-appearance')).toBe(false)

  await choosePage('Home')
  expect(card().className).toContain('ak-dark')
  expect(card().hasAttribute('data-app-panel-backing')).toBe(true)
  expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ route_id: 'home', background: '#FFFFFF' }))
  expect(view().className).toContain('ak-dark')
  expect(view().hasAttribute('data-app-panel-host-ground')).toBe(true)
  expect(card().style.getPropertyValue('--app-panel-host-ground')).toBe(APP_VIEW_FALLBACK_GROUND.dark)
})

it('follows the outer appearance for an Automatic page, even under a fixed app', async () => {
  // chat is a composer action: launched the way a bot message's route button does.
  const request = { appId: app.app_id, routeId: 'chat', scope: '!dm:test', serial: 1 }
  const view = render(frame({ outer: 'light', request }))
  await waitFor(() => expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ route_id: 'chat' })))
  expect(card().dataset.appPanelAppearance).toBe('light')
  expect(card().dataset.appPanelAppearanceSource).toBe('page')
  // The app default is dark, yet the page follows Atum to dark and back, on the same render.
  view.rerender(frame({ outer: 'dark', request }))
  expect(card().dataset.appPanelAppearance).toBe('dark')
  view.rerender(frame({ outer: 'light', request }))
  expect(card().dataset.appPanelAppearance).toBe('light')
  expect(open).toHaveBeenCalledOnce()
})

it('never lets a menu read from an older look replace the catalog’s, and drops a removed look to legacy', async () => {
  // The workspace read answered with the older pack (dark everywhere); the catalog has the newer one.
  const older = { ...noArt, version: 0, panel_appearance: { default: 'light' as const } }
  menu.mockResolvedValue(menuFor(older))
  const view = render(frame({ outer: 'dark' }))
  await choosePage('Reports')
  expect(card().dataset.appPanelAppearance).toBe('dark')

  // Replaced by a pack without a declaration: legacy, at once, whatever the menu still holds.
  view.rerender(frame({ outer: 'dark', descriptor: { ...app, look: legacy } }))
  expect(card().hasAttribute('data-app-panel-appearance')).toBe(false)
  // Removed (or failed to decode): legacy too.
  view.rerender(frame({ outer: 'dark', descriptor: { ...app, look: null } }))
  expect(card().hasAttribute('data-app-panel-appearance')).toBe(false)
  expect(card().className).not.toMatch(/ak-(dark|light)/)
  expect(menu).toHaveBeenCalledTimes(1)
  expect(open).toHaveBeenCalledOnce()
})

it('leaves the sole tab’s merged host row and its menus in the window’s theme', async () => {
  render(frame({ outer: 'dark', chrome: { onClose: () => {} } }))
  await choosePage('Home')
  const row = window.document.querySelector<HTMLElement>('[data-app-panel-host-bar]')!

  expect(card().contains(row)).toBe(false)
  expect(row.className).not.toMatch(/ak-(dark|light)/)
  expect(card().dataset.appPanelAppearance).toBe('light')
  fireEvent.keyDown(within(row).getByRole('button', { name: 'More' }), { key: 'Enter' })
  const list = await screen.findByRole('menu')
  expect(list.className).not.toContain('app-panel-menu')
})
