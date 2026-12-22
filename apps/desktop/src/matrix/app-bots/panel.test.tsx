import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'
import { formatCombo, IS_MAC } from '@/lib/keybinds/combo'
import { resetAppViewOverlayForTests } from '@/store/app-view-overlay'

import moonLookFixture from '../../../shared/__fixtures__/look-pack-v1/fixtures/moon.published.json'
import type { AppDescriptor } from '../../../shared/app-catalog'
import type { AppViewState } from '../../../shared/app-view/ipc'
import { decodeLookPack } from '../../../shared/look-pack'
import type { MatrixAppMenu, MatrixSnapshot } from '../../../shared/matrix'

import { directAppBot } from './direct-app'
import { AppPanelHost, closeTab, openTabs, pageTab, rootTab, selectedTab } from './panel-host.test-support'

const app: AppDescriptor = {
  app: 'moon', app_id: 'moon-id', app_version_id: 'moon-v1', name: { en: 'Moon' },
  subtitle: null, description: null, icon: null, accent: '#D8612F', affiliation: 'first_party',
  verified: true, availability: 'available', roster_default: true, roster_order: 1,
  supported_modes: ['direct'], has_surface: true, link: { mode: 'external_account', state: 'linked' },
  bot: {
    v: 1, user_id: '@moon:test', handle: 'moon', display_name: 'Moon',
    avatar: { url: 'data:image/png;base64,aA==', sha256: 'a'.repeat(64) }, device_generation: 1,
    device: { device_id: 'BOT', ed25519: 'a'.repeat(43), curve25519: 'b'.repeat(43) }, state: 'active',
    groups: true, consent: 'accepted', disclosure_version: 1, open_route_id: 'chat',
    open_shared_memory: true, purchase_route_id: 'top-up'
  }
}

const snapshot: MatrixSnapshot = {
  state: 'ready', identity: { userId: '@owner:test', deviceId: 'OWNER' }, roomId: '!dm:test',
  rooms: [{ id: '!dm:test', name: 'Moon', direct: true, encrypted: true, membership: 'join',
    participants: [{ userId: '@owner:test', membership: 'join' }, { userId: '@moon:test', membership: 'join' }] }],
  messages: [], error: null, apps: { state: 'ready', apps: [app], connections: {} }
}

const approvedMenu: MatrixAppMenu = {
  app, routes: [
    { id: 'chat', label: { en: 'Chat', vi: 'Trò chuyện' }, icon: 'chat', session: 'required' },
    { id: 'readings', label: { en: 'Readings', vi: 'Luận giải' }, icon: 'sparkles', session: 'required' }
  ],
  actions: [{ id: 'top-up', label: { en: 'Top up', vi: 'Nạp tin nhắn' }, icon: 'wallet', session: 'required' }]
}

const menu = vi.fn(async () => approvedMenu)
const refresh = vi.fn(async () => {})
const open = vi.fn(async () => ({ viewId: 'native-moon' }))
const close = vi.fn(async () => ({ ok: true as const }))
const visibility = vi.fn(async () => ({ ok: true as const }))
const back = vi.fn()
const viewBack = vi.fn(async () => ({ ok: true as const }))
let listeners: ((state: AppViewState) => void)[] = []
const emit = (state: Omit<AppViewState, 'viewId'>) =>
  act(() => listeners.forEach(fn => fn({ viewId: 'native-moon', ...state } as AppViewState)))

beforeEach(() => {
  vi.clearAllMocks()
  listeners = []
  menu.mockResolvedValue(approvedMenu)
  refresh.mockResolvedValue(undefined)
  resetAppViewOverlayForTests()
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  Object.assign(window, { atumMatrix: { apps: {
    menu, refresh, onReturn: () => () => {}, view: {
      open, close, back: viewBack, setVisibility: visibility, setBounds: async () => ({ ok: true }),
      focus: async () => ({ ok: true }), reload: async () => ({ ok: true }),
      onState: (fn: (state: AppViewState) => void) => {
        listeners.push(fn)

        return () => { listeners = listeners.filter(item => item !== fn) }
      }
    }
  } } })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); Reflect.deleteProperty(window, 'atumMatrix') })

const frame = (hidden = false, descriptor = app, request?: { appId: string; routeId: string; scope: string; serial: number },
  onRequestConsumed?: (serial: number) => void, botApiRoom = false, appearance?: 'light' | 'dark', obstructed = false) => <I18nProvider configClient={null} initialLocale="en">
  <AppPanelHost app={descriptor} botApiRoom={botApiRoom} hidden={hidden} obstructed={obstructed} onBackToChat={back}
    onRequestConsumed={onRequestConsumed} request={request}
    snapshot={appearance ? { ...snapshot, displayPreferences: {
      appearance: { value: appearance, writable: true },
      textSize: { value: 100, writable: true }
    } } as MatrixSnapshot : snapshot} />
</I18nProvider>

it('keeps composer-only actions out of the panel while an explicit action opens its native route', async () => {
  const consumed = vi.fn()
  const request = { appId: app.app_id, routeId: 'top-up', scope: '!dm:test', serial: 1 }
  const view = render(frame(false, app, request, consumed))
  await waitFor(() => expect(open).toHaveBeenCalledWith({ app: 'moon', fresh: true, panelNavigation: true, route_id: 'top-up', locale: 'en', background: expect.stringMatching(/^#[0-9a-f]{6}$/) }))
  expect(consumed).toHaveBeenCalledWith(1)
  expect(JSON.stringify(open.mock.calls)).not.toContain('http')
  // The page opens under Atum's bar, named for the page.
  expect(screen.getByRole('heading', { name: 'Top up' })).toBeTruthy()
  // Temporary obstruction (modal/drawer scrim) detaches via overlayActive without closing or relaunching.
  view.rerender(frame(false, app, request, consumed, false, undefined, true))
  await waitFor(() => expect(visibility).toHaveBeenLastCalledWith({ viewId: 'native-moon', visible: true, overlayActive: true }))
  expect(close).not.toHaveBeenCalled()
  view.rerender(frame(false, app, request, consumed, false, undefined, false))
  await waitFor(() => expect(visibility).toHaveBeenLastCalledWith({ viewId: 'native-moon', visible: true, overlayActive: false }))
  expect(open).toHaveBeenCalledOnce()

  // Closing the panel (hidden: true) destroys the native view immediately (0 parked views), and reopening launches afresh.
  view.rerender(frame(true, app, request, consumed))
  await waitFor(() => expect(close).toHaveBeenCalledWith('native-moon'))
  view.rerender(frame(false, app, request, consumed))
  await waitFor(() => expect(open).toHaveBeenCalledTimes(2))
  expect(open).toHaveBeenLastCalledWith({ app: 'moon', fresh: true, panelNavigation: true, route_id: 'top-up', locale: 'en', background: expect.stringMatching(/^#[0-9a-f]{6}$/) })

  // The root tab leads to the app's pages; the chat route and composer-only actions are not among them.
  // The page keeps its tab, loaded and off screen: nothing closes and nothing launches again.
  fireEvent.click(rootTab())
  await waitFor(() => expect(visibility).toHaveBeenLastCalledWith({ viewId: 'native-moon', visible: true, overlayActive: true }))
  expect(close).toHaveBeenCalledOnce()
  expect(open).toHaveBeenCalledTimes(2)
  expect(openTabs()).toEqual(['top-up'])
  expect(screen.getByRole('button', { name: 'Readings' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Chat' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Top up' })).toBeNull()
  view.unmount()
})

it('keeps the catalog chat route launchable for an explicit request without duplicating it in navigation', async () => {
  const consumed = vi.fn()
  render(frame(false, app, { appId: app.app_id, routeId: 'chat', scope: '!dm:test', serial: 2 }, consumed))

  await waitFor(() => expect(open).toHaveBeenCalledWith({ app: 'moon', fresh: true, panelNavigation: true, route_id: 'chat', locale: 'en', background: expect.stringMatching(/^#[0-9a-f]{6}$/) }))
  expect(consumed).toHaveBeenCalledWith(2)
  fireEvent.click(rootTab())
  expect(screen.getByRole('button', { name: 'Readings' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Chat' })).toBeNull()
})

it('rejects a menu belonging to another app version and makes no native launch', async () => {
  menu.mockResolvedValue({ ...approvedMenu, app: { ...app, app_version_id: 'other-version' } })
  render(frame())
  await screen.findByText('This app is unavailable.')
  expect(screen.queryByRole('button', { name: 'Readings' })).toBeNull()
  expect(open).not.toHaveBeenCalled()
})

it('takes an unlinked app back to its existing chat setup without launching or duplicating consent', () => {
  render(frame(false, { ...app, link: { ...app.link, state: 'never_linked' } }))
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }))
  expect(back).toHaveBeenCalledOnce()
  expect(menu).not.toHaveBeenCalled()
  expect(open).not.toHaveBeenCalled()
  expect(window.document.querySelector('[data-app-bot-disclosure]')).toBeNull()
})

it('shows and launches declared routes for an unlinked Bot API room without offering Connect', async () => {
  const unlinked = { ...app, link: { ...app.link, state: 'never_linked' as const } }
  render(frame(false, unlinked, undefined, undefined, true))

  fireEvent.click(await screen.findByRole('button', { name: 'Readings' }))
  await waitFor(() => expect(open).toHaveBeenCalledWith({ app: 'moon', fresh: true, panelNavigation: true, route_id: 'readings', locale: 'en', background: expect.stringMatching(/^#[0-9a-f]{6}$/) }))
  expect(menu).toHaveBeenCalledWith(app.app_id)
  expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull()
})

it('offers no Connect in the panel for an account the catalog says is already linked', async () => {
  render(frame())
  expect(await screen.findByRole('button', { name: 'Readings' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull()
})

it('keeps shared and non-member rooms from taking the app identity', () => {
  expect(directAppBot(snapshot)).toBe(app)
  const room = snapshot.rooms[0]!
  // 0.20: the bot's chat is a plain room; its members, not encryption, make it the bot's.
  expect(directAppBot({ ...snapshot, rooms: [{ ...room, encrypted: false, plainAgent: true }] })).toBe(app)

  for (const change of [{ direct: false }, { membership: 'invite' as const },
    { participants: [{ userId: '@moon:test', membership: 'join' as const }] },
    { participants: [...room.participants!, { userId: '@another:test', membership: 'invite' as const }] }]) {
    expect(directAppBot({ ...snapshot, rooms: [{ ...room, ...change }] })).toBeUndefined()
  }
})

it('keeps an inactive bot identity but does not offer or launch functions', () => {
  render(frame(false, { ...app, bot: { ...app.bot!, state: 'paused' } }))
  expect(screen.getByText('This app is unavailable.')).toBeTruthy()
  expect(menu).not.toHaveBeenCalled()
  expect(open).not.toHaveBeenCalled()
})

it('keeps the menu it already holds when a refresh cannot be read', async () => {
  const view = render(frame())
  expect(await screen.findByRole('button', { name: 'Readings' })).toBeTruthy()

  menu.mockRejectedValueOnce(new Error('rate_limited'))
  view.rerender(frame(true))
  view.rerender(frame(false))

  await waitFor(() => expect(menu).toHaveBeenCalledTimes(2))
  await act(async () => {})
  expect(screen.getByRole('button', { name: 'Readings' })).toBeTruthy()
  expect(screen.queryByText('This app is unavailable.')).toBeNull()
  expect(screen.queryByText('Loading apps…')).toBeNull()
})

it('says the app is unavailable when its bot pauses while a menu is held', async () => {
  const view = render(frame())
  expect(await screen.findByRole('button', { name: 'Readings' })).toBeTruthy()

  view.rerender(frame(false, { ...app, bot: { ...app.bot!, state: 'paused' } }))
  expect(screen.getByText('This app is unavailable.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Readings' })).toBeNull()
})

const panelNode = () => window.document.querySelector<HTMLElement>('[data-app-bot-panel]')!

it('lays every app out the same: centred identity, then its declared pages as one grouped list', async () => {
  render(frame(false, { ...app, subtitle: { en: 'Anything at all' }, verification: 'official' }))
  const identity = window.document.querySelector<HTMLElement>('[data-app-panel-identity]')!
  // The identity: the icon, the name with its verified seal beside it, and the subtitle under it.
  expect(within(identity).getByRole('heading', { name: 'Moon' })).toBeTruthy()
  expect(within(identity).getByRole('img', { name: 'Official Atum app' })).toBeTruthy()
  expect(within(identity).getByText('Anything at all').tagName).toBe('P')
  expect(identity.firstElementChild?.classList.contains('app-panel-avatar')).toBe(true)
  expect(identity.firstElementChild?.childElementCount).toBe(1)
  const pages = screen.getByRole('region', { name: 'Open in Moon' })
  expect(await within(pages).findByRole('button', { name: 'Readings' })).toBeTruthy()
  expect(identity.compareDocumentPosition(pages) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  // Home is the panel: no page opens until one is chosen, and there is no persistent navigation.
  expect(open).not.toHaveBeenCalled()
  expect(screen.queryByRole('navigation')).toBeNull()
  // The pages are rows of one list: leading glyph, then the name, never a free-standing capsule.
  const list = within(pages).getByRole('list')
  const rows = within(list).getAllByRole('listitem')
  expect(rows).toHaveLength(1)
  const row = within(rows[0]!).getByRole('button', { name: 'Readings' })
  expect(row.classList.contains('ak-btn')).toBe(false)
  expect([...row.children].map(child => child.classList[child.classList.length - 1] ?? child.tagName)).toEqual([
    'app-panel-page-glyph',
    'app-panel-page-label',
    'app-panel-page-shortcut'
  ])
  // No look declared: the default Kit panel, no ground or app colour on it.
  expect(panelNode().dataset.atumLook).toBeUndefined()
  expect(panelNode().getAttribute('style')).toBeNull()
})

it('hints each page’s real shortcut and takes that shortcut from the keyboard', async () => {
  const routes = Array.from({ length: 10 }, (_, index) => ({
    id: `page-${index + 1}`, label: { en: `Page ${index + 1}`, vi: `Trang ${index + 1}` }, icon: 'sparkles', session: 'none' as const
  }))

  menu.mockResolvedValue({ app, routes: [approvedMenu.routes[0]!, ...routes] })
  render(frame())
  const pages = screen.getByRole('region', { name: 'Open in Moon' })
  const second = await within(pages).findByRole('button', { name: 'Page 2' })
  const rows = within(pages).getAllByRole('button')
  const modifier = IS_MAC ? 'Meta' : 'Control'

  // The first nine carry the chord the panel answers, shown in the platform's own notation.
  expect(rows).toHaveLength(10)
  rows.slice(0, 9).forEach((row, index) => {
    expect(row.getAttribute('aria-keyshortcuts')).toBe(`${modifier}+${index + 1}`)
    expect(row.querySelector('[data-app-panel-shortcut]')?.textContent).toBe(formatCombo(`mod+${index + 1}`))
  })
  // The tenth has no chord, so it shows none.
  expect(rows[9]!.hasAttribute('aria-keyshortcuts')).toBe(false)
  expect(rows[9]!.querySelector('[data-app-panel-shortcut]')).toBeNull()

  // The hinted chord opens that page, from the home it is shown on.
  fireEvent.keyDown(second, { key: '2', [IS_MAC ? 'metaKey' : 'ctrlKey']: true })
  await waitFor(() => expect(open).toHaveBeenCalledWith(expect.objectContaining({ route_id: 'page-2' })))
  expect(screen.getByRole('heading', { name: 'Page 2' })).toBeTruthy()
})

it('keeps the home scrolling as one column and names no app in its styles', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/matrix/app-bots/panel.css'), 'utf8').replace(/\s+/gu, ' ')

  expect(css).toMatch(/\.app-panel-home \{[^}]*flex-direction: column;[^}]*overflow-y: auto;/u)
  // The list is the Kit's neutral raised material by default; a declared ground only sets its tile tint.
  expect(css).toMatch(/\.app-panel-list \{[^}]*background: var\(--ak-raised\);[^}]*box-shadow: var\(--ak-shadow-1\);/u)
  expect(css).toMatch(/\[data-atum-look-tone='light'\] \.app-panel-list \{ background: var\(--look-tile, #ffffff\);/u)
  expect(css).not.toMatch(/\b(moon|andy|skinexa|river|zephyr|orchid)\b/iu)
  expect(css).not.toMatch(/#d8612f/iu)
})

it('dresses the panel in the declared look pack and nothing app-specific', async () => {
  const decoded = decodeLookPack(moonLookFixture)!
  const look = { ...decoded, panel: { background: decoded.chat!.background, derived: decoded.derived } }
  render(frame(false, { ...app, look }))
  await screen.findByRole('button', { name: 'Readings' })
  const node = panelNode()
  const ground = look.panel.background!.light

  expect(node.dataset.atumLook).toBe('pack')
  expect(node.dataset.atumLookTone).toBe(ground.tone)
  expect(node.classList.contains(ground.tone === 'dark' ? 'ak-dark' : 'ak-light')).toBe(true)
  expect(node.style.getPropertyValue('--look-base')).toBe(ground.base)
  expect(node.style.getPropertyValue('--look-tile')).toBe('')
  expect(node.style.getPropertyValue('--look-l1-image')).toContain('atum-look://')
})

it('gives an app this client has never heard of the same panel, from its declared data alone', async () => {
  const unknown: AppDescriptor = {
    ...app, app: 'zz-never-seen', app_id: 'zz-id', app_version_id: 'zz-v1', name: { en: 'Zed' }, accent: null,
    subtitle: { en: 'Anything at all' }, verification: null,
    bot: { ...app.bot!, user_id: '@zz:test', display_name: 'Zed', avatar: { url: '', sha256: 'a'.repeat(64) } }
  }

  menu.mockResolvedValue({
    app: unknown,
    routes: [
      { id: 'chat', label: { en: 'Chat', vi: 'Trò chuyện' }, icon: 'chat', session: 'required' },
      { id: 'board', label: { en: 'Board', vi: 'Bảng' }, icon: 'zz-unknown-glyph', session: 'none' }
    ]
  })
  render(frame(false, unknown))

  expect(screen.getByRole('heading', { name: 'Zed' })).toBeTruthy()
  expect(screen.getByText('Anything at all')).toBeTruthy()
  fireEvent.click(await screen.findByRole('button', { name: 'Board' }))
  await waitFor(() => expect(open).toHaveBeenCalledWith({ app: 'zz-never-seen', fresh: true, panelNavigation: true, route_id: 'board', locale: 'en', background: expect.stringMatching(/^#[0-9a-f]{6}$/) }))
  expect(screen.getByRole('heading', { name: 'Board' })).toBeTruthy()
  expect(panelNode().dataset.atumLook).toBeUndefined()

  // A pack on the unknown app dresses it exactly as it would Moon.
  cleanup()
  const decoded = decodeLookPack(moonLookFixture)!
  const look = { ...decoded, panel: { background: decoded.chat!.background, derived: decoded.derived } }
  render(frame(false, { ...unknown, look }))
  expect(panelNode().dataset.atumLook).toBe('pack')
  expect(panelNode().style.getPropertyValue('--look-base')).toBe(look.chat!.background!.light.base)
})

it('says so in one line when the app declares no pages', async () => {
  menu.mockResolvedValue({ app, routes: [{ id: 'chat', label: { en: 'Chat', vi: 'Trò chuyện' }, icon: 'chat', session: 'required' }] })
  render(frame())
  expect(await screen.findByText('This app has no screens yet.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Chat' })).toBeNull()
})

it('shows quiet placeholder capsules while the pages load', () => {
  menu.mockReturnValue(new Promise(() => {}))
  render(frame())
  expect(screen.getByRole('status').textContent).toBe('Loading apps…')
  expect(window.document.querySelectorAll('[data-app-panel-loading] .ak-skeleton')).toHaveLength(4)
  expect(window.document.querySelector('[data-app-panel-loading]')?.getAttribute('aria-busy')).toBe('true')
  // The placeholders hold the shape of the grouped list the pages will fill.
  expect(window.document.querySelector('[data-app-panel-loading]')?.classList.contains('app-panel-list')).toBe(true)
})

it('offers Connect as the one primary action, in the accent its pack declares', () => {
  const decoded = decodeLookPack(moonLookFixture)!
  const look = { ...decoded, panel: { background: decoded.chat!.background, derived: decoded.derived } }
  render(frame(false, { ...app, look, link: { ...app.link, state: 'never_linked' } }))
  const connect = screen.getByRole('button', { name: 'Connect' })
  expect(connect.classList.contains('ak-btn--primary')).toBe(true)
  expect(panelNode().dataset.appPanelAccent).toBe('true')
  expect(panelNode().style.getPropertyValue('--look-accent')).toBe(look.accent!.light)
})

it('a link-none unknown app offers pages and never platform Connect', async () => {
  const unknown: AppDescriptor = { ...app, app: 'orchid-unknown', link: { mode: 'none', state: 'never_linked' } }
  render(frame(false, unknown))
  expect(await screen.findByRole('button', { name: 'Readings' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull()
})

it('paints a light ground the app declares as paper with the Kit light theme, and its art', async () => {
  const decoded = decodeLookPack(moonLookFixture)!
  const art = decoded.chat!.background!.light.layers[0]!
  const look = {
    ...decoded,
    panel: {
      background: { light: { tone: 'light' as const, base: '#F7F6F2', layers: [{ ...art, opacity: 0.3 }] }, dark: null },
      derived: {}
    }
  }

  for (const appearance of ['light', 'dark'] as const) {
    cleanup()
    render(frame(false, { ...app, look }, undefined, undefined, false, appearance))
    await screen.findByRole('button', { name: 'Readings' })
    // No dark variant declared: the paper ground serves both appearances.
    expect(panelNode().dataset.atumLookTone).toBe('light')
    expect(panelNode().classList.contains('ak-light')).toBe(true)
    expect(panelNode().style.getPropertyValue('--look-base')).toBe('#F7F6F2')
    expect(panelNode().style.getPropertyValue('--look-l1-image')).toContain('atum-look://')
  }
})

it('takes declared pages in their declared order and glyphs, and keeps undeclared routes launchable', async () => {
  menu.mockResolvedValue({
    ...approvedMenu,
    routes: [...approvedMenu.routes, { id: 'tarot', label: { en: 'Tarot', vi: 'Tarot' }, icon: 'cards', session: 'required' }],
    pages: [{ routeId: 'tarot', glyph: 'heart' }, { routeId: 'readings', glyph: 'article' }],
    defaultPage: 'readings'
  })
  const consumed = vi.fn()
  render(frame(false, app, { appId: app.app_id, routeId: 'top-up', scope: '!dm:test', serial: 3 }, consumed))
  await waitFor(() => expect(open).toHaveBeenCalledWith({ app: 'moon', fresh: true, panelNavigation: true, route_id: 'top-up', locale: 'en', background: expect.stringMatching(/^#[0-9a-f]{6}$/) }))
  fireEvent.click(rootTab())
  const pages = screen.getByRole('region', { name: 'Open in Moon' })
  expect(within(pages).getAllByRole('button').map(button => button.querySelector('.app-panel-page-label')?.textContent))
    .toEqual(['Tarot', 'Readings'])
  expect(pages.querySelector('.atum-icon-article')).toBeTruthy()
})

it('walks the page’s own history with Back, and stops at its root: the root tab is the way home', async () => {
  render(frame())
  fireEvent.click(await screen.findByRole('button', { name: 'Readings' }))
  await waitFor(() => expect(open).toHaveBeenCalledOnce())
  emit({ status: 'ready', canGoBack: true, matchedRouteId: 'readings', atRouteRoot: false })
  fireEvent.click(screen.getByRole('button', { name: 'Back' }))
  expect(viewBack).toHaveBeenCalledWith('native-moon')
  expect(screen.getByRole('heading', { name: 'Readings' })).toBeTruthy()

  emit({ status: 'ready', canGoBack: true, matchedRouteId: 'readings', atRouteRoot: true })
  expect((screen.getByRole('button', { name: 'Back' }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Back' }))
  expect(viewBack).toHaveBeenCalledOnce()
  expect(selectedTab()).toBe('readings')
  fireEvent.click(rootTab())
  expect(await screen.findByRole('region', { name: 'Open in Moon' })).toBeTruthy()
})

it('keeps the page’s title on an undeclared sub-page that only the chat route’s root matches', async () => {
  render(frame())
  fireEvent.click(await screen.findByRole('button', { name: 'Readings' }))
  await waitFor(() => expect(open).toHaveBeenCalled())
  emit({ status: 'ready', canGoBack: true, matchedRouteId: 'chat', atRouteRoot: false })
  expect(screen.getByRole('heading', { name: 'Readings' })).toBeTruthy()
  expect(screen.queryByRole('heading', { name: 'Chat' })).toBeNull()
})

it('offers only the way back to chat when a page reports the account is not linked', async () => {
  const unknown: AppDescriptor = { ...app, app: 'orchid-unknown', link: { mode: 'none', state: 'linked' } as AppDescriptor['link'] }
  render(frame(false, unknown))
  fireEvent.click(await screen.findByRole('button', { name: 'Readings' }))
  await waitFor(() => expect(open).toHaveBeenCalled())
  emit({ status: 'error', error: 'not_linked' })
  const alert = await screen.findByRole('alert')
  expect(within(alert).getAllByRole('button').map(button => button.textContent)).toEqual(['Back to chat'])
})

it('shows offline on an open page and reopens it when the connection returns', async () => {
  render(frame())
  fireEvent.click(await screen.findByRole('button', { name: 'Readings' }))
  await waitFor(() => expect(open).toHaveBeenCalledOnce())
  fireEvent(window, new Event('offline'))
  expect(screen.getByText('You’re offline. This page will reopen when you’re online.')).toBeTruthy()
  fireEvent(window, new Event('online'))
  await waitFor(() => expect(open).toHaveBeenCalledTimes(2))
})

it('turns a menu that never answers into the recoverable unavailable notice after fifteen seconds', async () => {
  vi.useFakeTimers()

  try {
    menu.mockReturnValue(new Promise(() => {}))
    render(frame())
    await act(async () => { await vi.advanceTimersByTimeAsync(15_001) })
    expect(screen.getByText('This app is unavailable.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy()
  } finally { vi.useRealTimers() }
})

const unavailableBot = { ...app, bot: { ...app.bot!, state: 'unavailable' as const } }

it('restores the page list on automatic recovery without opening a declared default', async () => {
  menu.mockResolvedValue({ ...approvedMenu, defaultPage: 'readings' })
  const view = render(frame(false, unavailableBot))
  expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy()
  view.rerender(frame(false, app))
  expect(await screen.findByRole('button', { name: 'Readings' })).toBeTruthy()
  expect(refresh).not.toHaveBeenCalled()
  expect(open).not.toHaveBeenCalled()
})

it('recovers a temporarily unavailable bot through Retry and its next catalog, without refocus or a launch', async () => {
  let settle!: () => void
  refresh.mockReturnValueOnce(new Promise<void>(resolve => { settle = resolve }))
  menu.mockResolvedValue({ ...approvedMenu, defaultPage: 'readings' })
  const view = render(frame(false, unavailableBot))
  expect(screen.getByText('This app is unavailable.')).toBeTruthy()
  expect(menu).not.toHaveBeenCalled()

  const retry = screen.getByRole('button', { name: 'Retry' })
  fireEvent.click(retry)
  fireEvent.click(retry)
  // One catalog read per deliberate click, and none while it runs.
  expect(refresh).toHaveBeenCalledOnce()
  expect((screen.getByRole('button', { name: 'Retry' }) as HTMLButtonElement).disabled).toBe(true)
  await act(async () => settle())
  expect((screen.getByRole('button', { name: 'Retry' }) as HTMLButtonElement).disabled).toBe(false)

  // The catalog it read names the bot active: the pages come back with no focus or timer, and the
  // declared default page does not open by itself.
  view.rerender(frame(false, app))
  expect(await screen.findByRole('button', { name: 'Readings' })).toBeTruthy()
  expect(screen.queryByText('This app is unavailable.')).toBeNull()
  expect(menu).toHaveBeenCalledOnce()
  expect(open).not.toHaveBeenCalled()
  expect(back).not.toHaveBeenCalled()
  expect(refresh).toHaveBeenCalledOnce()
})

it('restores guest Bot API pages through Retry without asking to link an account', async () => {
  const guest = { ...app, link: { ...app.link, state: 'never_linked' as const } }
  const view = render(frame(false, { ...guest, bot: unavailableBot.bot }, undefined, undefined, true))
  expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  await waitFor(() => expect(refresh).toHaveBeenCalledOnce())

  view.rerender(frame(false, guest, undefined, undefined, true))
  expect(await screen.findByRole('button', { name: 'Readings' })).toBeTruthy()
  expect(back).not.toHaveBeenCalled()
  expect(open).not.toHaveBeenCalled()
})

it('keeps Retry usable after a catalog read fails and the app stays unavailable', async () => {
  refresh.mockRejectedValueOnce(new Error('matrix_app_pending'))
  render(frame(false, unavailableBot))
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  await waitFor(() => expect((screen.getByRole('button', { name: 'Retry' }) as HTMLButtonElement).disabled).toBe(false))
  expect(screen.getByText('This app is unavailable.')).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2))
  expect(menu).not.toHaveBeenCalled()
  expect(open).not.toHaveBeenCalled()
})

it('offers no Retry for a paused bot, an unlinked app, or a shell still connecting, and waits out a catalog already loading', () => {
  const view = render(frame(false, { ...app, bot: { ...app.bot!, state: 'paused' } }))
  expect(screen.getByText('This app is unavailable.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()

  view.rerender(frame(false, { ...unavailableBot, link: { ...app.link, state: 'never_linked' } }))
  expect(screen.getByRole('button', { name: 'Connect' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()

  const panel = (shell: MatrixSnapshot) => <I18nProvider configClient={null} initialLocale="en">
    <AppPanelHost app={unavailableBot} botApiRoom={false} hidden={false} onBackToChat={back} snapshot={shell} />
  </I18nProvider>

  view.rerender(panel({ ...snapshot, state: 'connecting' } as MatrixSnapshot))
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull()

  view.rerender(panel({ ...snapshot, apps: { ...snapshot.apps!, state: 'loading' } }))
  expect((screen.getByRole('button', { name: 'Retry' }) as HTMLButtonElement).disabled).toBe(true)
  expect(refresh).not.toHaveBeenCalled()
  expect(menu).not.toHaveBeenCalled()
})

it('lets a Retry still running settle quietly after the panel is gone', async () => {
  let settle!: (error: Error) => void
  refresh.mockReturnValueOnce(new Promise<void>((_, reject) => { settle = reject }))
  const errors = vi.spyOn(console, 'error')
  const view = render(frame(false, unavailableBot))
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  view.unmount()
  await act(async () => settle(new Error('matrix_app_unavailable')))
  expect(refresh).toHaveBeenCalledOnce()
  expect(errors).not.toHaveBeenCalled()
  errors.mockRestore()
})

it('keeps a failed menu on its own Retry, which reads the menu again rather than the catalog', async () => {
  menu.mockRejectedValueOnce(new Error('rate_limited'))
  render(frame())
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))
  expect(await screen.findByRole('button', { name: 'Readings' })).toBeTruthy()
  expect(menu).toHaveBeenCalledTimes(2)
  expect(refresh).not.toHaveBeenCalled()
})

it('offers the page on screen under its own name, and takes it back whenever it is out of sight', async () => {
  const onPanelContext = vi.fn()
  const last = () => onPanelContext.mock.lastCall?.[0]

  const panel = (hidden = false) => <I18nProvider configClient={null} initialLocale="vi">
    <AppPanelHost app={app} botApiRoom={false} hidden={hidden} onBackToChat={back} onPanelContext={onPanelContext} snapshot={snapshot} />
  </I18nProvider>

  const view = render(panel())
  fireEvent.click(await screen.findByRole('button', { name: 'Luận giải' }))
  await waitFor(() => expect(listeners).toHaveLength(1))
  emit({ status: 'ready' })
  expect(last()).toBeNull()

  // The person reads the declared name and the item's own label; the revision is opaque.
  emit({ status: 'ready', panelContext: { revision: 'r-1', routeId: 'readings' } })
  expect(last()).toEqual({ appId: 'moon-id', viewId: 'native-moon', revision: 'r-1', label: 'Luận giải' })
  emit({ status: 'ready', panelContext: { revision: 'r-2', routeId: 'readings', label: 'Lá số sáng' } })
  expect(last()).toEqual({ appId: 'moon-id', viewId: 'native-moon', revision: 'r-2', label: 'Luận giải · Lá số sáng' })

  // Main takes it back (a navigation, an overlay, an expired grant), or names a page this panel does not list.
  emit({ status: 'ready', panelContext: null })
  expect(last()).toBeNull()
  emit({ status: 'ready', panelContext: { revision: 'r-3', routeId: 'chat' } })
  expect(last()).toBeNull()

  emit({ status: 'ready', panelContext: { revision: 'r-4', routeId: 'readings' } })
  expect(last()).not.toBeNull()
  // A plain status message says nothing about the page.
  emit({ status: 'ready' })
  expect(last()).toMatchObject({ revision: 'r-4' })
  view.rerender(panel(true))
  expect(last()).toBeNull()
})

it('takes the page back at once on the root tab, another page, a closed tab and when the panel goes', async () => {
  menu.mockResolvedValue({
    ...approvedMenu,
    routes: [...approvedMenu.routes, { id: 'tarot', label: { en: 'Tarot', vi: 'Tarot' }, icon: 'cards', session: 'required' }]
  })
  const onPanelContext = vi.fn()
  const last = () => onPanelContext.mock.lastCall?.[0]

  const view = render(<I18nProvider configClient={null} initialLocale="en">
    <AppPanelHost app={app} botApiRoom={false} hidden={false} onBackToChat={back} onPanelContext={onPanelContext} snapshot={snapshot} />
  </I18nProvider>)

  const ready = async (revision: string, routeId: string, label: string) => {
    await waitFor(() => expect(listeners).toHaveLength(1))
    emit({ status: 'ready' })
    emit({ status: 'ready', panelContext: { revision, routeId } })
    expect(last()).toMatchObject({ label, revision })
  }

  fireEvent.click(await screen.findByRole('button', { name: 'Readings' }))
  await ready('r-1', 'readings', 'Readings')

  // The root tab names no page, whatever main still says about the one kept loaded behind it.
  fireEvent.click(rootTab())
  expect(last()).toBeNull()
  emit({ status: 'ready', panelContext: { revision: 'r-late', routeId: 'readings' } })
  expect(last()).toBeNull()

  // Back on the page's own tab, main reattaches the view and names it again.
  fireEvent.click(pageTab('readings'))
  expect(last()).toBeNull()
  expect(open).toHaveBeenCalledOnce()
  await ready('r-2', 'readings', 'Readings')

  // Another page: the first one's name goes before the second has answered.
  fireEvent.click(rootTab())
  fireEvent.click(screen.getByRole('button', { name: 'Tarot' }))
  expect(last()).toBeNull()
  await waitFor(() => expect(open).toHaveBeenCalledTimes(2))
  await ready('r-3', 'tarot', 'Tarot')
  fireEvent.click(pageTab('readings'))
  expect(last()).toBeNull()
  await ready('r-4', 'readings', 'Readings')

  // A closed tab takes its page with it. The last one closes the view, too.
  fireEvent.click(pageTab('tarot'))
  await ready('r-5', 'tarot', 'Tarot')
  fireEvent.click(closeTab('tarot'))
  expect(last()).toBeNull()
  expect(selectedTab()).toBe('readings')
  await ready('r-6', 'readings', 'Readings')
  expect(close).not.toHaveBeenCalled()
  fireEvent.click(closeTab('readings'))
  expect(last()).toBeNull()
  expect(selectedTab()).toBeNull()
  expect(close).toHaveBeenCalledExactlyOnceWith('native-moon')

  fireEvent.click(screen.getByRole('button', { name: 'Readings' }))
  await ready('r-7', 'readings', 'Readings')
  view.unmount()
  expect(last()).toBeNull()
})

it('drops the held menu at account, app and pause boundaries even during a reconnect', async () => {
  const panel = (shell: MatrixSnapshot, descriptor = app) => (
    <I18nProvider configClient={null} initialLocale="en">
      <AppPanelHost app={descriptor} botApiRoom={false} hidden={false} onBackToChat={back} snapshot={shell} />
    </I18nProvider>
  )
  const reconnect = { ...snapshot, state: 'connecting' as const }
  const view = render(panel(snapshot))
  const held = () => screen.queryByRole('button', { name: 'Readings' })

  await waitFor(() => expect(held()).toBeTruthy())
  view.rerender(panel({ ...reconnect, identity: { userId: '@other:test', deviceId: 'SECOND' } }))
  expect(held()).toBeNull()
  view.rerender(panel(snapshot))
  await waitFor(() => expect(held()).toBeTruthy())
  view.rerender(panel(reconnect, { ...app, app_id: 'different' }))
  expect(held()).toBeNull()
  view.rerender(panel(snapshot))
  await waitFor(() => expect(held()).toBeTruthy())
  view.rerender(panel(snapshot, { ...app, bot: { ...app.bot!, state: 'paused' } }))
  view.rerender(panel(reconnect))
  expect(held()).toBeNull()
})

it('does not wipe a held menu to null or flash unavailable during transient ready or menuAllowed flickers', async () => {
  const renderWith = (shell: MatrixSnapshot, descriptor = app) => (
    <I18nProvider configClient={null} initialLocale="en">
      <AppPanelHost app={descriptor} botApiRoom={false} hidden={false} onBackToChat={back} snapshot={shell} />
    </I18nProvider>
  )

  const view = render(renderWith(snapshot))
  expect(await screen.findByRole('button', { name: 'Readings' })).toBeTruthy()

  // Background app-catalog reload flips apps.state -> loading: menu stays mounted with zero flash.
  view.rerender(renderWith({ ...snapshot, apps: { ...snapshot.apps!, state: 'loading' } }))
  expect(screen.getByRole('button', { name: 'Readings' })).toBeTruthy()
  expect(screen.queryByText('This app is unavailable.')).toBeNull()

  // Transient reconnect + link flicker while apps are reloading keeps the held menu intact.
  view.rerender(
    renderWith(
      { ...snapshot, state: 'connecting' } as MatrixSnapshot,
      { ...app, link: { ...app.link, state: 'never_linked' } }
    )
  )
  expect(screen.getByRole('button', { name: 'Readings' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull()

  // Authoritative unlinked verdict once ready still switches cleanly to Connect.
  view.rerender(renderWith(snapshot, { ...app, link: { ...app.link, state: 'never_linked' } }))
  expect(screen.getByRole('button', { name: 'Connect' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Readings' })).toBeNull()
})

it('opens each page as one tab, reuses it, and closes to its left neighbour, then to the root', async () => {
  menu.mockResolvedValue({
    ...approvedMenu,
    routes: [...approvedMenu.routes, { id: 'tarot', label: { en: 'Tarot', vi: 'Tarot' }, icon: 'cards', session: 'required' }]
  })
  render(frame())
  fireEvent.click(await screen.findByRole('button', { name: 'Readings' }))
  fireEvent.click(rootTab())
  fireEvent.click(screen.getByRole('button', { name: 'Tarot' }))
  expect(openTabs()).toEqual(['readings', 'tarot'])
  expect(selectedTab()).toBe('tarot')

  // The same page again is the same tab.
  fireEvent.click(rootTab())
  fireEvent.click(screen.getByRole('button', { name: 'Readings' }))
  expect(openTabs()).toEqual(['readings', 'tarot'])
  expect(selectedTab()).toBe('readings')

  // Closing a tab that is not on screen leaves the one that is.
  fireEvent.click(pageTab('tarot'))
  fireEvent.click(closeTab('readings'))
  expect(selectedTab()).toBe('tarot')
  fireEvent.click(closeTab('tarot'))
  expect(selectedTab()).toBeNull()
  expect(await screen.findByRole('region', { name: 'Open in Moon' })).toBeTruthy()
})

it('never draws the page just left on the tab of another: main is asked for the new one first', async () => {
  menu.mockResolvedValue({
    ...approvedMenu,
    routes: [...approvedMenu.routes, { id: 'tarot', label: { en: 'Tarot', vi: 'Tarot' }, icon: 'cards', session: 'required' }]
  })
  render(frame())
  fireEvent.click(await screen.findByRole('button', { name: 'Readings' }))
  await waitFor(() => expect(visibility).toHaveBeenLastCalledWith({ viewId: 'native-moon', visible: true, overlayActive: false }))
  fireEvent.click(rootTab())
  await waitFor(() => expect(visibility).toHaveBeenLastCalledWith({ viewId: 'native-moon', visible: true, overlayActive: true }))

  const order: string[] = []
  open.mockImplementationOnce(async () => { order.push('open'); return { viewId: 'native-moon' } })
  visibility.mockImplementation((async (input: { overlayActive: boolean }) => {
    order.push(input.overlayActive ? 'off' : 'on')

    return { ok: true as const }
  }) as never)
  fireEvent.click(screen.getByRole('button', { name: 'Tarot' }))
  await waitFor(() => expect(order).toContain('on'))
  expect(order.indexOf('open')).toBeLessThan(order.indexOf('on'))
})

it('closes the tab of a page a fresh menu no longer offers', async () => {
  const view = render(frame())
  fireEvent.click(await screen.findByRole('button', { name: 'Readings' }))
  await waitFor(() => expect(open).toHaveBeenCalledOnce())
  menu.mockResolvedValue({ ...approvedMenu, routes: [approvedMenu.routes[0]!] })
  view.rerender(frame(true))
  view.rerender(frame(false))
  expect(await screen.findByText('This app has no screens yet.')).toBeTruthy()
  expect(openTabs()).toEqual([])
  expect(selectedTab()).toBeNull()
})
