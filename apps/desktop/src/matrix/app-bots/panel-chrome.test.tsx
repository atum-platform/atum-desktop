import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'
import { resetAppViewOverlayForTests } from '@/store/app-view-overlay'

import type { AppDescriptor } from '../../../shared/app-catalog'
import type { AppViewState } from '../../../shared/app-view/ipc'
import type { MatrixAppMenu, MatrixSnapshot } from '../../../shared/matrix'

import { AppPanelHost, closeTab, pageTab, rootTab, selectedTab } from './panel-host.test-support'

// The panel under the workbench's tab strip: a slim bar over a page, none over the app's home. The app is a generic catalog fixture: the panel knows apps only by data.
const app: AppDescriptor = {
  app: 'orchid', app_id: 'orchid-id', app_version_id: 'orchid-v1', name: { en: 'Orchid' },
  subtitle: null, description: null, icon: null, accent: null, affiliation: 'partner',
  verified: true, availability: 'available', roster_default: true, roster_order: 1,
  supported_modes: ['direct'], has_surface: true, link: { mode: 'external_account', state: 'linked' },
  bot: {
    v: 1, user_id: '@orchid:test', handle: 'orchid', display_name: 'Orchid',
    avatar: { url: 'data:image/png;base64,aA==', sha256: 'a'.repeat(64) }, device_generation: 1,
    device: { device_id: 'BOT', ed25519: 'a'.repeat(43), curve25519: 'b'.repeat(43) }, state: 'active',
    groups: true, consent: 'accepted', disclosure_version: 1, open_route_id: 'chat',
    open_shared_memory: true, purchase_route_id: 'shop'
  }
}

const snapshot: MatrixSnapshot = {
  state: 'ready', identity: { userId: '@owner:test', deviceId: 'OWNER' }, roomId: '!dm:test',
  rooms: [{ id: '!dm:test', name: 'Orchid', direct: true, encrypted: true, membership: 'join',
    participants: [{ userId: '@owner:test', membership: 'join' }, { userId: '@orchid:test', membership: 'join' }] }],
  messages: [], error: null, apps: { state: 'ready', apps: [app], connections: {} }
}

const baseMenu: MatrixAppMenu = {
  app, routes: [
    { id: 'chat', label: { en: 'Chat', vi: 'Chat' }, icon: 'chat', session: 'required' },
    { id: 'garden', label: { en: 'Garden', vi: 'Vườn' }, icon: 'sparkles', session: 'required' },
    { id: 'shop', label: { en: 'Shop', vi: 'Cửa hàng' }, icon: 'wallet', session: 'required' }
  ]
}

const menu = vi.fn(async () => baseMenu)
let viewSerial = 0
const open = vi.fn<() => Promise<{ viewId: string } | { error: string }>>(async () => ({ viewId: `view-${++viewSerial}` }))
const close = vi.fn(async () => ({ ok: true as const }))
const reload = vi.fn(async () => ({ ok: true as const }))
const forward = vi.fn(async () => ({ ok: true as const }))
const external = vi.fn(async () => ({ ok: true as const }))
const setBounds = vi.fn(async (_input: unknown) => ({ ok: true as const }))
let listeners: ((state: AppViewState) => void)[] = []
const emit = (state: Omit<AppViewState, 'viewId'>, viewId = `view-${viewSerial}`) =>
  act(() => listeners.forEach(fn => fn({ viewId, ...state } as AppViewState)))

beforeEach(() => {
  vi.clearAllMocks()
  viewSerial = 0
  listeners = []
  menu.mockResolvedValue(baseMenu)
  resetAppViewOverlayForTests()
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  Object.assign(window, { atumMatrix: { apps: {
    menu, onReturn: () => () => {}, view: {
      open, close, reload, forward, external, back: vi.fn(async () => ({ ok: true })),
      setVisibility: async () => ({ ok: true }), setBounds, focus: async () => ({ ok: true }),
      onState: (fn: (state: AppViewState) => void) => {
        listeners.push(fn)

        return () => { listeners = listeners.filter(item => item !== fn) }
      }
    }
  } } })
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); Reflect.deleteProperty(window, 'atumMatrix') })

const frame = ({ descriptor = app, request, botApiRoom = false }: {
  descriptor?: AppDescriptor
  request?: { appId: string; routeId: string; scope: string; serial: number }
  botApiRoom?: boolean
} = {}) => <I18nProvider configClient={null} initialLocale="en">
  <AppPanelHost app={descriptor} botApiRoom={botApiRoom} hidden={false} onBackToChat={() => {}}
    request={request} snapshot={snapshot} />
</I18nProvider>

const bars = () => document.querySelectorAll('[data-app-panel-bar]')

const openPage = async () => {
  render(frame())
  fireEvent.click(await screen.findByRole('button', { name: 'Garden' }))
  await waitFor(() => expect(open).toHaveBeenCalledOnce())
}

const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })

it('draws no bar of its own on the root tab, and one slim bar of page controls on a page', async () => {
  render(frame())
  await screen.findByRole('button', { name: 'Garden' })
  expect(bars()).toHaveLength(0)

  fireEvent.click(button('Garden'))
  await waitFor(() => expect(open).toHaveBeenCalledOnce())
  expect(bars()).toHaveLength(1)
  const bar = bars()[0] as HTMLElement
  expect(document.querySelector('[data-app-bot-panel]')!.contains(bar)).toBe(true)
  expect(within(bar).getAllByRole('button').map(node => node.getAttribute('aria-label')))
    .toEqual(['Back', 'Forward', 'Reload', 'Open in browser'])
  // No page dropdown and no second Focus or Close: the strip above owns tabs and the window's controls.
  expect(bar.querySelector('[aria-haspopup]')).toBeNull()

  fireEvent.click(rootTab())
  expect(bars()).toHaveLength(0)
  expect(await screen.findByRole('button', { name: 'Garden' })).toBeTruthy()
})

it('names the page in the bar only once it is no longer the one its tab names', async () => {
  await openPage()
  const title = () => screen.getByRole('heading', { level: 2 })
  expect(title().textContent).toBe('Garden')
  expect(title().classList.contains('sr-only')).toBe(true)
  emit({ status: 'ready', matchedRouteId: 'shop' })
  expect(title().textContent).toBe('Shop')
  expect(title().classList.contains('sr-only')).toBe(false)
})

it('enables Forward only when the page has forward history, and walks it', async () => {
  await openPage()
  expect(button('Forward').disabled).toBe(true)
  emit({ status: 'ready', canGoBack: true, canGoForward: true, matchedRouteId: 'garden', atRouteRoot: false })
  fireEvent.click(button('Forward'))
  expect(forward).toHaveBeenCalledWith('view-1')
  emit({ status: 'ready', canGoForward: false })
  expect(button('Forward').disabled).toBe(true)
})

it('opens a page by its shortcut but never from inside a text field', async () => {
  await openPage()
  const panel = document.querySelector('[data-app-bot-panel]')!
  const field = document.createElement('input')
  panel.appendChild(field)
  fireEvent.keyDown(field, { key: '2', metaKey: true })
  expect(open).toHaveBeenCalledOnce()
  fireEvent.keyDown(panel, { key: '2', metaKey: true })
  await waitFor(() => expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ route_id: 'shop' })))
})

it('leaves Escape alone: the page owns it', async () => {
  await openPage()
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
  document.querySelector('[data-app-bot-panel]')!.dispatchEvent(event)
  expect(event.defaultPrevented).toBe(false)
  expect(close).not.toHaveBeenCalled()
  expect(screen.getByRole('heading', { name: 'Garden' })).toBeTruthy()
})

it('reloads a loaded page through main, and reopens a failed one as a fresh launch', async () => {
  await openPage()
  emit({ status: 'ready' })
  fireEvent.click(button('Reload'))
  expect(reload).toHaveBeenCalledWith('view-1')
  expect(open).toHaveBeenCalledOnce()

  emit({ status: 'error', error: 'load_failed' })
  fireEvent.click(button('Reload'))
  await waitFor(() => expect(open).toHaveBeenCalledTimes(2))
  expect(close).toHaveBeenCalledWith('view-1')
  expect(reload).toHaveBeenCalledOnce()
})

it('opens the page’s route root in the browser and says so', async () => {
  await openPage()
  emit({ status: 'ready', matchedRouteId: 'garden' })
  fireEvent.click(button('Open in browser'))
  expect(external).toHaveBeenCalledWith('view-1')
  expect(await screen.findByText('Opened in browser')).toBeTruthy()
})

it('runs a progress line in the bar while the page opens, and stops it once ready', async () => {
  await openPage()
  expect(document.querySelector('[data-app-panel-bar] .app-panel-hairline')).toBeTruthy()
  emit({ status: 'ready' })
  expect(document.querySelector('.app-panel-hairline')).toBeNull()
})

it('keeps a slow page open with a calm notice, and only a chosen Try again launches afresh', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  await openPage()
  emit({ status: 'launching' })
  await act(async () => { await vi.advanceTimersByTimeAsync(7_900) })
  expect(screen.queryByText('Still loading…')).toBeNull()
  await act(async () => { await vi.advanceTimersByTimeAsync(200) })
  expect(screen.getByText('Still loading…')).toBeTruthy()
  // Non-destructive: nothing was closed and the page is still opening.
  expect(close).not.toHaveBeenCalled()
  expect(document.querySelector('[data-atum-app-view-state]')!.getAttribute('data-atum-app-view-state')).toBe('launching')

  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await waitFor(() => expect(open).toHaveBeenCalledTimes(2))
  expect(close).toHaveBeenCalledWith('view-1')
  expect(screen.queryByText('Still loading…')).toBeNull()
})

it('opens a valid default page directly when the app is linked and available', async () => {
  menu.mockResolvedValue({ ...baseMenu, pages: [{ routeId: 'garden', glyph: 'heart' }, { routeId: 'shop', glyph: 'article' }], defaultPage: 'shop' })
  render(frame())
  await waitFor(() => expect(open).toHaveBeenCalledWith(expect.objectContaining({ route_id: 'shop' })))
  // The root tab still reaches the page list, and the default does not reopen by itself.
  fireEvent.click(rootTab())
  expect(await screen.findByRole('button', { name: 'Garden' })).toBeTruthy()
  expect(open).toHaveBeenCalledOnce()
})

it('stays on the page list when the default page is absent, unlinked or overridden by a request', async () => {
  const withDefault = { ...baseMenu, pages: [{ routeId: 'garden', glyph: 'heart' }, { routeId: 'shop', glyph: 'article' }] }
  render(frame())
  await screen.findByRole('button', { name: 'Garden' })
  expect(open).not.toHaveBeenCalled()
  cleanup()

  menu.mockResolvedValue({ ...withDefault, defaultPage: 'shop' })
  render(frame({ descriptor: { ...app, link: { ...app.link, state: 'never_linked' } } }))
  await waitFor(() => expect(document.querySelector('[data-app-panel-connect]')).toBeTruthy())
  expect(open).not.toHaveBeenCalled()
  cleanup()

  render(frame({ request: { appId: app.app_id, routeId: 'garden', scope: '!dm:test', serial: 1 } }))
  await waitFor(() => expect(open).toHaveBeenCalledOnce())
  expect(open).toHaveBeenCalledWith(expect.objectContaining({ route_id: 'garden' }))
})

it('hands the declared page ground and the locale to the view', async () => {
  const look = {
    profile: 'atum.look-pack/1', version: '1.0.0', name: { en: 'Paper', vi: 'Giấy' },
    panel: { page_base: { light: '#F7F6F2' } }
  } as unknown as AppDescriptor['look']
  render(frame({ descriptor: { ...app, look } }))
  fireEvent.click(await screen.findByRole('button', { name: 'Garden' }))
  await waitFor(() => expect(open).toHaveBeenCalledWith(expect.objectContaining({ background: '#F7F6F2', locale: 'en' })))
})

it('never auto-opens the default page in a Bot API room whose external account is not linked (Sol R1 P1 #5)', async () => {
  const withDefault = { ...baseMenu, pages: [{ routeId: 'garden', glyph: 'heart' }, { routeId: 'shop', glyph: 'article' }], defaultPage: 'shop' }
  menu.mockResolvedValue(withDefault)

  for (const state of ['never_linked', 'unlinked'] as const) {
    render(frame({ botApiRoom: true, descriptor: { ...app, link: { mode: 'external_account', state } } }))
    // The room may still browse its pages; the default page is never launched by itself.
    expect(await screen.findByRole('button', { name: 'Garden' })).toBeTruthy()
    await act(async () => { await Promise.resolve() })
    expect(open).not.toHaveBeenCalled()
    cleanup()
  }

  render(frame({ botApiRoom: true }))
  await waitFor(() => expect(open).toHaveBeenCalledWith(expect.objectContaining({ route_id: 'shop' })))
  fireEvent.click(rootTab())
  expect(await screen.findByRole('button', { name: 'Garden' })).toBeTruthy()
  expect(open).toHaveBeenCalledOnce()
})

it('switches pages by ⌘/Ctrl+digit only for a page that exists and never from a dialog (Sol R1 P1 #3)', async () => {
  await openPage()
  const panel = document.querySelector('[data-app-bot-panel]')!

  // Two pages: ⌘9 and ⌘3 name nothing, so they are left to whoever else wants them.
  for (const key of ['3', '9']) {
    const event = new KeyboardEvent('keydown', { key, metaKey: true, bubbles: true, cancelable: true })
    panel.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
  }

  const dialog = document.createElement('div')
  dialog.setAttribute('role', 'dialog')
  const inside = document.createElement('button')
  dialog.appendChild(inside)
  panel.appendChild(dialog)
  const fromDialog = new KeyboardEvent('keydown', { key: '2', ctrlKey: true, bubbles: true, cancelable: true })
  inside.dispatchEvent(fromDialog)
  expect(fromDialog.defaultPrevented).toBe(false)
  expect(open).toHaveBeenCalledOnce()

  fireEvent.keyDown(panel, { key: '2', ctrlKey: true })
  await waitFor(() => expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ route_id: 'shop' })))
})

it('passes fresh: true on Reload while the initial open is still pending so the old mount cannot close the replacement (Sol R2 P1)', async () => {
  let resolveFirst!: (value: { viewId: string }) => void
  let resolveSecond!: (value: { viewId: string }) => void
  open
    .mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve }))
    .mockImplementationOnce(() => new Promise(resolve => { resolveSecond = resolve }))

  render(frame())
  fireEvent.click(await screen.findByRole('button', { name: 'Garden' }))
  await waitFor(() => expect(open).toHaveBeenCalledTimes(1))
  expect(open).toHaveBeenNthCalledWith(1, expect.objectContaining({ route_id: 'garden', fresh: true }))

  // Reload while the first open() is still pending.
  fireEvent.click(button('Reload'))
  await waitFor(() => expect(open).toHaveBeenCalledTimes(2))
  expect(open).toHaveBeenNthCalledWith(2, expect.objectContaining({ route_id: 'garden', fresh: true }))

  // Main supersedes the first opening (distinct IDs or superseded error) and resolves the replacement.
  await act(async () => {
    resolveFirst({ viewId: 'v-old' })
    resolveSecond({ viewId: 'v-new' })
    await Promise.resolve()
  })

  // The old unmount closes only its own superseded view ID and never touches the replacement view.
  expect(close).toHaveBeenCalledWith('v-old')
  expect(close).not.toHaveBeenCalledWith('v-new')
})

it('keeps AtumAppView mounted and reuses one view across page tabs, shortcut, route CTA and the root tab until the last page closes (A4-S2D)', async () => {
  // Simulate main reusing the single live container per {account, generation, app}.
  open.mockResolvedValue({ viewId: 'view-reused' })

  const view = render(frame())
  fireEvent.click(await screen.findByRole('button', { name: 'Garden' }))
  await waitFor(() => expect(open).toHaveBeenCalledTimes(1))
  emit({ status: 'ready', matchedRouteId: 'garden' }, 'view-reused')

  // Another page from the root tab: no close(), a signed launch in the reused container.
  fireEvent.click(rootTab())
  fireEvent.click(button('Shop'))
  await waitFor(() => expect(open).toHaveBeenCalledTimes(2))
  expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ route_id: 'shop' }))
  expect(open).toHaveBeenNthCalledWith(2, expect.not.objectContaining({ fresh: true }))
  expect(close).not.toHaveBeenCalled()

  // Switch page via ⌘1 shortcut: still no close().
  const panel = window.document.querySelector('[data-app-bot-panel]')!
  fireEvent.keyDown(panel, { key: '1', metaKey: true })
  await waitFor(() => expect(open).toHaveBeenCalledTimes(3))
  expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ route_id: 'garden' }))
  expect(close).not.toHaveBeenCalled()

  // Route CTA with start_param reuses the container without close() and forwards start_param.
  view.rerender(
    <I18nProvider configClient={null} initialLocale="en">
      <AppPanelHost
        app={app}
        botApiRoom={false}
        hidden={false}
        onBackToChat={() => {}}
        request={{ appId: app.app_id, routeId: 'shop', scope: '!dm:test', serial: 7, startParam: 'cta_42' }}
        snapshot={snapshot}
      />
    </I18nProvider>
  )
  await waitFor(() => expect(open).toHaveBeenCalledTimes(4))
  expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ route_id: 'shop', start_param: 'cta_42' }))
  expect(close).not.toHaveBeenCalled()

  expect(selectedTab()).toBe('shop')

  // The root tab only takes the view off screen, and its tab brings the same page back: no launch.
  fireEvent.click(rootTab())
  fireEvent.click(pageTab('shop'))
  expect(open).toHaveBeenCalledTimes(4)
  expect(close).not.toHaveBeenCalled()

  // The last page tab closed: the view goes at once (0 parked views).
  fireEvent.click(closeTab('garden'))
  expect(close).not.toHaveBeenCalled()
  fireEvent.click(closeTab('shop'))
  expect(close).toHaveBeenCalledExactlyOnceWith('view-reused')
})

it('never lets stale cleanup from an interrupted open destroy a reopened view after its tab closed and the same page opened (Sol R1 P1 #6)', async () => {
  let resolveFirst!: (value: { viewId: string } | { error: string }) => void
  let resolveSecond!: (value: { viewId: string } | { error: string }) => void
  open
    .mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve }))
    .mockImplementationOnce(() => new Promise(resolve => { resolveSecond = resolve }))

  render(frame())
  // 1. Mount #1 opens Garden (stays pending in main).
  fireEvent.click(await screen.findByRole('button', { name: 'Garden' }))
  await waitFor(() => expect(open).toHaveBeenCalledTimes(1))
  expect(open).toHaveBeenNthCalledWith(1, expect.objectContaining({ route_id: 'garden', fresh: true }))

  // 2. The person closes its tab (unmounts #1 while open #1 is still pending).
  fireEvent.click(closeTab('garden'))
  expect(await screen.findByRole('button', { name: 'Garden' })).toBeTruthy()

  // 3. User clicks Garden again: mount #2 passes fresh: true so main supersedes #1 instead of sharing one viewId.
  fireEvent.click(screen.getByRole('button', { name: 'Garden' }))
  await waitFor(() => expect(open).toHaveBeenCalledTimes(2))
  expect(open).toHaveBeenNthCalledWith(2, expect.objectContaining({ route_id: 'garden', fresh: true }))

  // Main supersedes #1 (error: app_view_superseded) and returns v-2 to #2.
  await act(async () => {
    resolveFirst({ error: 'app_view_superseded' })
    resolveSecond({ viewId: 'v-2' })
    await Promise.resolve()
  })

  // Stale #1 cleanup must NEVER close #2's adopted view!
  expect(close).not.toHaveBeenCalledWith('v-2')
})

it('closes the native view when the panel hides and launches afresh on reopen (Sol R1 P1 #2)', async () => {
  open.mockResolvedValueOnce({ viewId: 'view-first' }).mockResolvedValueOnce({ viewId: 'view-reopened' })

  const view = render(
    <I18nProvider configClient={null} initialLocale="en">
      <AppPanelHost app={app} botApiRoom={false} hidden={false} onBackToChat={() => {}} snapshot={snapshot} />
    </I18nProvider>
  )

  fireEvent.click(await screen.findByRole('button', { name: 'Garden' }))
  await waitFor(() => expect(open).toHaveBeenCalledTimes(1))

  // Panel closes -> native view is destroyed immediately (zero parked views).
  view.rerender(
    <I18nProvider configClient={null} initialLocale="en">
      <AppPanelHost app={app} botApiRoom={false} hidden onBackToChat={() => {}} snapshot={snapshot} />
    </I18nProvider>
  )
  await waitFor(() => expect(close).toHaveBeenCalledWith('view-first'))

  // Panel reopens -> brand-new fresh signed launch.
  view.rerender(
    <I18nProvider configClient={null} initialLocale="en">
      <AppPanelHost app={app} botApiRoom={false} hidden={false} onBackToChat={() => {}} snapshot={snapshot} />
    </I18nProvider>
  )
  await waitFor(() => expect(open).toHaveBeenCalledTimes(2))
  expect(open).toHaveBeenNthCalledWith(2, expect.objectContaining({ route_id: 'garden', fresh: true }))
})

// REQ-DESKTOP-SHELL-POLISH-ISOLATION-01 (owner 2026-12-10, Moon's panel): the app's ground and ink never reach the
// window's title band. The band is the workbench's tab strip; the declared look is the rounded card under it.
it('keeps the app’s look on its own card, under the strip, and answers the page chords from both', async () => {
  const look = {
    profile: 'atum.look-pack/1', version: '1.0.0', name: { en: 'Night', vi: 'Đêm' },
    panel: { background: { light: { base: '#1B1F5C', tone: 'dark', layers: [] } } }
  } as unknown as AppDescriptor['look']
  render(frame({ descriptor: { ...app, look } }))
  await screen.findByRole('button', { name: 'Garden' })

  const card = document.querySelector<HTMLElement>('[data-app-bot-panel]')!
  expect(card.contains(rootTab())).toBe(false)
  expect(card.getAttribute('data-atum-look')).toBe('pack')
  expect(card.style.getPropertyValue('--look-base')).toBe('#1B1F5C')
  expect(card.classList.contains('ak-dark')).toBe(true)
  expect(rootTab().closest('[style*="--look-base"], .ak-dark, .ak-light')).toBeNull()

  fireEvent.keyDown(rootTab(), { key: '1', metaKey: true })
  await waitFor(() => expect(open).toHaveBeenCalledOnce())
  expect(open).toHaveBeenCalledWith(expect.objectContaining({ route_id: 'garden' }))
})

it('gives the native view the card’s own corner radius, and none where the card is square', async () => {
  const style = document.createElement('style')
  style.textContent = '[data-app-bot-panel] { border-bottom-left-radius: 14px; }'
  document.head.appendChild(style)

  try {
    await openPage()
    await waitFor(() => expect(setBounds).toHaveBeenLastCalledWith(expect.objectContaining({ borderRadius: 14 })))
    style.textContent = '[data-app-bot-panel] { border-bottom-left-radius: 0px; }'
    act(() => { window.dispatchEvent(new Event('resize')) })
    expect(setBounds).toHaveBeenLastCalledWith(expect.objectContaining({ borderRadius: 0 }))
    expect(setBounds).toHaveBeenCalledTimes(2)
  } finally { style.remove() }
})

it('styles the card as the full rounded panel, with no title row of its own', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/matrix/app-bots/panel.css'), 'utf8').replace(/\s+/gu, ' ')

  // The card keeps its own corners and clip on all four sides.
  expect(css).toMatch(/\.app-panel \{[^}]*overflow: hidden;[^}]*border-radius: var\(--atum-r-panel\);/u)
  // Behind the root tab the page's host has no box, whatever its own display.
  expect(css).toContain('.app-panel-view[hidden] { display: none; }')
  expect(css).not.toMatch(/app-panel-(frame|switch|menu|bar--host)/u)
})
