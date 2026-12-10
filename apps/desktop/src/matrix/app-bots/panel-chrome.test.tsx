import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'
import { resetAppViewOverlayForTests } from '@/store/app-view-overlay'

import type { AppDescriptor } from '../../../shared/app-catalog'
import type { AppViewState } from '../../../shared/app-view/ipc'
import type { MatrixAppMenu, MatrixSnapshot } from '../../../shared/matrix'

import { AppBotPanel, type AppPanelHostChrome } from './panel'

// A4-S1D host chrome. The app is a generic catalog fixture: the panel knows apps only by data.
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
      setVisibility: async () => ({ ok: true }), setBounds: async () => ({ ok: true }), focus: async () => ({ ok: true }),
      onState: (fn: (state: AppViewState) => void) => {
        listeners.push(fn)

        return () => { listeners = listeners.filter(item => item !== fn) }
      }
    }
  } } })
})
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); Reflect.deleteProperty(window, 'atumMatrix') })

const frame = ({ descriptor = app, chrome, request, botApiRoom = false }: {
  descriptor?: AppDescriptor
  chrome?: AppPanelHostChrome
  request?: { appId: string; routeId: string; scope: string; serial: number }
  botApiRoom?: boolean
} = {}) => <I18nProvider configClient={null} initialLocale="en">
  <AppBotPanel app={descriptor} botApiRoom={botApiRoom} chrome={chrome} hidden={false} onBackToChat={() => {}}
    request={request} snapshot={snapshot} />
</I18nProvider>

const bars = () => document.querySelectorAll('[data-app-panel-bar]')

const openPage = async (chrome?: AppPanelHostChrome) => {
  render(frame({ chrome }))
  fireEvent.click(await screen.findByRole('button', { name: 'Garden' }))
  await waitFor(() => expect(open).toHaveBeenCalledOnce())
}

it('draws one merged host row as the sole tab: Focus, More and Close beside the page', async () => {
  const onClose = vi.fn()
  const onFocus = vi.fn()
  render(frame({ chrome: { onClose, focus: { active: false, onChange: onFocus } } }))
  await screen.findByRole('button', { name: 'Garden' })
  // On the pages home the row still carries the workbench's own controls.
  expect(bars()).toHaveLength(1)
  expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy()

  fireEvent.click(screen.getByRole('button', { name: 'Garden' }))
  await waitFor(() => expect(open).toHaveBeenCalledOnce())
  expect(bars()).toHaveLength(1)
  const bar = bars()[0] as HTMLElement
  expect(bar.hasAttribute('data-app-panel-host-bar')).toBe(true)
  expect(within(bar).getByRole('heading', { name: 'Garden' })).toBeTruthy()
  fireEvent.click(within(bar).getByRole('button', { name: 'Focus' }))
  expect(onFocus).toHaveBeenCalledWith(true)
  fireEvent.click(within(bar).getByRole('button', { name: 'Close' }))
  expect(onClose).toHaveBeenCalledOnce()
})

it('names the focus toggle for the way back while focused, and omits it where there is no split', async () => {
  const view = render(frame({ chrome: { onClose: () => {}, focus: { active: true, onChange: () => {} } } }))
  await screen.findByRole('button', { name: 'Garden' })
  expect(screen.getByRole('button', { name: 'Show chat' }).getAttribute('aria-pressed')).toBe('true')
  view.rerender(frame({ chrome: { onClose: () => {} } }))
  expect(screen.queryByRole('button', { name: /Focus|Show chat/ })).toBeNull()
})

it('keeps the page bar without workbench controls when other tabs share the workbench', async () => {
  await openPage()
  expect(bars()).toHaveLength(1)
  expect((bars()[0] as HTMLElement).hasAttribute('data-app-panel-host-bar')).toBe(false)
  expect(screen.queryByRole('button', { name: 'Close' })).toBeNull()
  expect(screen.getByRole('button', { name: 'More' })).toBeTruthy()
})

it('shows Forward only when the page has forward history, and walks it', async () => {
  await openPage()
  expect(screen.queryByRole('button', { name: 'Forward' })).toBeNull()
  emit({ status: 'ready', canGoBack: true, canGoForward: true, matchedRouteId: 'garden', atRouteRoot: false })
  fireEvent.click(screen.getByRole('button', { name: 'Forward' }))
  expect(forward).toHaveBeenCalledWith('view-1')
  emit({ status: 'ready', canGoForward: false })
  expect(screen.queryByRole('button', { name: 'Forward' })).toBeNull()
})

it('switches pages from the title, with the page shortcuts shown', async () => {
  await openPage()
  fireEvent.keyDown(document.querySelector('[data-app-panel-switch]')!, { key: 'Enter' })
  const list = await screen.findByRole('menu')
  const items = within(list).getAllByRole('menuitem')
  expect(items.map(item => item.textContent)).toEqual([expect.stringMatching(/^Garden.*1$/), expect.stringMatching(/^Shop.*2$/)])
  fireEvent.click(items[1]!)
  await waitFor(() => expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ route_id: 'shop' })))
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

it('leaves Escape alone: the page and its menus own it', async () => {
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
  fireEvent.keyDown(screen.getByRole('button', { name: 'More' }), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitem', { name: /Reload/ }))
  expect(reload).toHaveBeenCalledWith('view-1')
  expect(open).toHaveBeenCalledOnce()

  await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
  emit({ status: 'error', error: 'load_failed' })
  fireEvent.keyDown(screen.getByRole('button', { name: 'More' }), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitem', { name: /Reload/ }))
  await waitFor(() => expect(open).toHaveBeenCalledTimes(2))
  expect(close).toHaveBeenCalledWith('view-1')
  expect(reload).toHaveBeenCalledOnce()
})

it('opens the page’s route root in the browser and says so', async () => {
  await openPage()
  emit({ status: 'ready', matchedRouteId: 'garden' })
  fireEvent.keyDown(screen.getByRole('button', { name: 'More' }), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Open in browser' }))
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
  // Back still reaches the page list, and the default does not reopen by itself.
  fireEvent.click(screen.getByRole('button', { name: 'Back' }))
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
  fireEvent.click(screen.getByRole('button', { name: 'Back' }))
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

it('passes fresh: true on More -> Reload while the initial open is still pending so the old mount cannot close the replacement (Sol R2 P1)', async () => {
  let resolveFirst!: (value: { viewId: string }) => void
  let resolveSecond!: (value: { viewId: string }) => void
  open
    .mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve }))
    .mockImplementationOnce(() => new Promise(resolve => { resolveSecond = resolve }))

  render(frame())
  fireEvent.click(await screen.findByRole('button', { name: 'Garden' }))
  await waitFor(() => expect(open).toHaveBeenCalledTimes(1))
  expect(open).toHaveBeenNthCalledWith(1, expect.objectContaining({ route_id: 'garden', fresh: true }))

  // Trigger More -> Reload while the first open() is still pending.
  fireEvent.keyDown(screen.getByRole('button', { name: 'More' }), { key: 'Enter' })
  fireEvent.click(await screen.findByRole('menuitem', { name: /Reload/ }))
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

it('keeps AtumAppView mounted and reuses one view across dropdown switch, shortcut, and route CTA until goHome (A4-S2D)', async () => {
  // Simulate main reusing the single live container per {account, generation, app}.
  open.mockResolvedValue({ viewId: 'view-reused' })

  const view = render(frame())
  fireEvent.click(await screen.findByRole('button', { name: 'Garden' }))
  await waitFor(() => expect(open).toHaveBeenCalledTimes(1))
  emit({ status: 'ready', matchedRouteId: 'garden' }, 'view-reused')

  // Switch page via dropdown: no close(), fresh open() on the reused container.
  fireEvent.keyDown(window.document.querySelector('[data-app-panel-switch]')!, { key: 'Enter' })
  const list = await screen.findByRole('menu')
  fireEvent.click(within(list).getAllByRole('menuitem')[1]!)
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
      <AppBotPanel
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

  // Returning to page-list home (goHome) unmounts AtumAppView and destroys the view immediately (0 parked views).
  fireEvent.click(screen.getByRole('button', { name: 'Back' }))
  expect(close).toHaveBeenCalledExactlyOnceWith('view-reused')
})

it('never lets stale cleanup from an interrupted open destroy a reopened view after goHome -> open same route (Sol R1 P1 #6)', async () => {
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

  // 2. User returns home (unmounts #1 while open #1 is still pending).
  fireEvent.click(screen.getByRole('button', { name: 'Back' }))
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
      <AppBotPanel app={app} botApiRoom={false} hidden={false} onBackToChat={() => {}} snapshot={snapshot} />
    </I18nProvider>
  )

  fireEvent.click(await screen.findByRole('button', { name: 'Garden' }))
  await waitFor(() => expect(open).toHaveBeenCalledTimes(1))

  // Panel closes -> native view is destroyed immediately (zero parked views).
  view.rerender(
    <I18nProvider configClient={null} initialLocale="en">
      <AppBotPanel app={app} botApiRoom={false} hidden onBackToChat={() => {}} snapshot={snapshot} />
    </I18nProvider>
  )
  await waitFor(() => expect(close).toHaveBeenCalledWith('view-first'))

  // Panel reopens -> brand-new fresh signed launch.
  view.rerender(
    <I18nProvider configClient={null} initialLocale="en">
      <AppBotPanel app={app} botApiRoom={false} hidden={false} onBackToChat={() => {}} snapshot={snapshot} />
    </I18nProvider>
  )
  await waitFor(() => expect(open).toHaveBeenCalledTimes(2))
  expect(open).toHaveBeenNthCalledWith(2, expect.objectContaining({ route_id: 'garden', fresh: true }))
})

// REQ-DESKTOP-SHELL-POLISH-ISOLATION-01 (owner 2026-12-10, Moon's panel): as the sole tab, the app's ground and ink
// filled the window's title band with a flat top edge, so Atum's grey band stopped at the chat. The host row is now
// Atum's, in the band and the window's theme, and the app's declared look is the rounded card under it.
it('puts the sole tab’s host row in Atum’s band and the app’s look on the card below it', async () => {
  const look = {
    profile: 'atum.look-pack/1', version: '1.0.0', name: { en: 'Night', vi: 'Đêm' },
    panel: { background: { light: { base: '#1B1F5C', tone: 'dark', layers: [] } } }
  } as unknown as AppDescriptor['look']
  const onClose = vi.fn()
  render(frame({ descriptor: { ...app, look }, chrome: { onClose, focus: { active: false, onChange: () => {} } } }))
  await screen.findByRole('button', { name: 'Garden' })

  const bar = bars()[0] as HTMLElement
  const card = document.querySelector<HTMLElement>('[data-app-bot-panel]')!
  const frameElement = bar.parentElement!

  expect(frameElement.hasAttribute('data-app-panel-frame')).toBe(true)
  expect([...frameElement.children]).toEqual([bar, card])
  // The band keeps the window's theme: no app ground, ink or Kit tone reaches the row.
  expect(card.contains(bar)).toBe(false)
  expect(card.getAttribute('data-atum-look')).toBe('pack')
  expect(card.style.getPropertyValue('--look-base')).toBe('#1B1F5C')
  expect(card.classList.contains('ak-dark')).toBe(true)
  expect(bar.closest('[style*="--look-base"], .ak-dark, .ak-light')).toBeNull()
  // The page chords still answer from the row as from the card.
  fireEvent.keyDown(within(bar).getByRole('button', { name: 'Close' }), { key: '1', metaKey: true })
  await waitFor(() => expect(open).toHaveBeenCalledOnce())
  expect(open).toHaveBeenCalledWith(expect.objectContaining({ route_id: 'garden' }))

  // Beside other tabs the page bar still heads the app's own card.
  cleanup()
  open.mockClear()
  await openPage()
  expect(document.querySelector('[data-app-bot-panel]')!.contains(bars()[0]!)).toBe(true)
  expect(document.querySelector('[data-app-panel-frame]')).toBeNull()
})

it('styles the host row as band, not card, and the card as the full rounded panel', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/matrix/app-bots/panel.css'), 'utf8').replace(/\s+/gu, ' ')

  expect(css).toContain('.app-panel-frame > .app-panel-bar--host { border-bottom: 0; background: transparent; }')
  expect(css).toContain('.app-panel-frame > .app-panel { height: auto; flex: 1; }')
  // The card keeps its own corners and clip on all four sides.
  expect(css).toMatch(/\.app-panel \{[^}]*overflow: hidden;[^}]*border-radius: var\(--atum-r-panel\);/u)
  // The band row is the shell's header height, so the card starts exactly where every side panel's card does.
  expect(css).toMatch(/\.app-panel-bar--host \{ height: var\(--atum-l-header\);/u)
})
