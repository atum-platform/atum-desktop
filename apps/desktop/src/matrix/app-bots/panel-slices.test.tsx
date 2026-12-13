import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'
import { resetAppViewOverlayForTests } from '@/store/app-view-overlay'

import catalogWire from '../../../shared/__fixtures__/app-catalog-v1.2/wire/desktop-catalog-about.json'
import { type AppDescriptor, parseAppCatalog } from '../../../shared/app-catalog'
import type { AppViewState } from '../../../shared/app-view/ipc'
import type { MatrixAppMenu, MatrixRoom, MatrixSnapshot } from '../../../shared/matrix'

import { resetDisconnectMemoryForTests } from './account-state'
import type { AppPanelConversation } from './conversation-section'
import { AppBotPanel } from './panel'
import { manageCopy } from './panel-copy'

// Account-settings plan slices 2, 3 and 4 on the desktop panel. Every app here is one this client
// has never heard of: what it shows comes from declarations and reads only.

const ready = {
  state: 'active' as const,
  device: { device_id: 'BOT', ed25519: 'a'.repeat(43), curve25519: 'b'.repeat(43) }
}

// The real L2 catalog bytes (atum-platform #1196), decoded by the desktop catalog parser.
const wire = parseAppCatalog(catalogWire)
const managed = wire.apps.find(app => app.app === 'wiremanaged')!
const plain = wire.apps.find(app => app.app === 'wire-plain')!

const zed: AppDescriptor = {
  app: 'zz-unheard', app_id: 'zz-id', app_version_id: 'zz-v1', name: { en: 'Zed', vi: 'Zed' },
  subtitle: null, description: null, icon: null, accent: null, affiliation: null,
  verified: true, availability: 'available', roster_default: true, roster_order: 1,
  supported_modes: ['direct'], has_surface: true, link: { mode: 'external_account', state: 'linked' },
  bot: {
    v: 1, user_id: '@zed:test', handle: 'zed', display_name: 'Zed',
    avatar: { url: 'data:image/png;base64,aA==', sha256: 'a'.repeat(64) }, device_generation: 1,
    ...ready, groups: false, consent: 'accepted', disclosure_version: 1, open_route_id: 'chat',
    open_shared_memory: false, purchase_route_id: 'buy'
  }
}

const routes: MatrixAppMenu['routes'] = [
  { id: 'home', label: { en: 'Home', vi: 'Trang chính' }, icon: 'house', session: 'required' },
  { id: 'readings', label: { en: 'Readings', vi: 'Luận giải' }, icon: 'sparkles', session: 'required' },
  { id: 'account', label: { en: 'Your account', vi: 'Tài khoản của bạn' }, icon: 'user', session: 'required' },
  { id: 'settings', label: { en: 'Preferences', vi: 'Tùy chọn' }, icon: 'gear', session: 'required' }
]

const rolesMenu: MatrixAppMenu = { app: zed, routes, manage: { accountRouteId: 'account', settingsRouteId: 'settings' } }
const legacyMenu: MatrixAppMenu = { app: zed, routes }

const room: MatrixRoom = {
  id: '!dm:test', name: 'Zed', direct: true, encrypted: true, membership: 'join',
  participants: [{ userId: '@owner:test', membership: 'join' }, { userId: '@zed:test', membership: 'join' }]
}

const baseSnapshot: MatrixSnapshot = {
  state: 'ready', identity: { userId: '@owner:test', deviceId: 'OWNER' }, roomId: '!dm:test', petScope: 'owner:1',
  rooms: [room], messages: [], error: null, apps: { state: 'ready', apps: [zed], connections: {} }
}

const menu = vi.fn(async (): Promise<MatrixAppMenu> => rolesMenu)
const open = vi.fn(async (_input: Record<string, unknown>) => ({ viewId: 'native-zed' }))
const openLink = vi.fn(async (_url: string) => undefined)
const external = vi.fn(async (_viewId: string) => ({ ok: true as const }))
const command = vi.fn(async (_command: unknown) => ({ ok: true }))
let listeners: ((state: AppViewState) => void)[] = []

const emit = (state: Omit<AppViewState, 'viewId'>) =>
  act(() => listeners.forEach(fn => fn({ viewId: 'native-zed', ...state } as AppViewState)))

beforeEach(() => {
  vi.clearAllMocks()
  listeners = []
  menu.mockResolvedValue(rolesMenu)
  resetAppViewOverlayForTests()
  resetDisconnectMemoryForTests()
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  Object.assign(window, {
    atumMatrix: {
      openLink,
      command,
      apps: {
        menu,
        botStatus: vi.fn(async () => ({
          profile: 'atum.app-bot-status/1',
          consent: { state: 'accepted', disclosure_version: 1 },
          link: { state: 'linked', ready: true, available: true }
        })),
        connectionStatus: vi.fn(async () => ({ state: 'linked', connectionRequired: true, available: true, readiness: 'ready' })),
        onReturn: () => () => {},
        view: {
          open, close: vi.fn(async () => ({ ok: true })), setVisibility: vi.fn(async () => ({ ok: true })),
          setBounds: vi.fn(async () => ({ ok: true })), focus: vi.fn(async () => ({ ok: true })), reload: vi.fn(async () => ({ ok: true })),
          external,
          onState: (fn: (state: AppViewState) => void) => {
            listeners.push(fn)

            return () => { listeners = listeners.filter(item => item !== fn) }
          }
        }
      }
    }
  })
})

afterEach(() => { cleanup(); vi.unstubAllGlobals(); Reflect.deleteProperty(window, 'atumMatrix') })

function frame({
  app = zed,
  botApiRoom = false,
  conversation,
  hidden = false,
  locale = 'en',
  snapshot = baseSnapshot
}: { app?: AppDescriptor; botApiRoom?: boolean; conversation?: AppPanelConversation; hidden?: boolean; locale?: 'en' | 'vi'; snapshot?: MatrixSnapshot } = {}) {
  return (
    <I18nProvider configClient={null} initialLocale={locale}>
      <AppBotPanel app={app} botApiRoom={botApiRoom} conversation={conversation} hidden={hidden} onBackToChat={() => {}}
        snapshot={{ ...snapshot, apps: { ...snapshot.apps!, apps: [app] } }} />
    </I18nProvider>
  )
}

const pagesList = () =>
  waitFor(() => {
    const list = document.querySelector<HTMLElement>('[data-app-panel-list]')

    if (!list) {
      throw new Error('no pages yet')
    }

    return list
  })

describe('slice 2: About', () => {
  it('is absent when the app declares no description and no About field', async () => {
    render(frame())
    await screen.findByRole('region', { name: 'Settings' })
    expect(screen.queryByRole('region', { name: 'About' })).toBeNull()
  })

  it('draws only the declared rows from the real catalog bytes, each link with its host, opening https in the browser', async () => {
    const app = { ...managed, bot: { ...managed.bot!, ...ready } }
    render(frame({ app }))

    const section = await screen.findByRole('region', { name: 'About' })
    fireEvent.click(within(section).getByRole('button', { name: 'About Wire Managed' }))
    expect(await screen.findByRole('heading', { name: 'About' })).toBeTruthy()

    const screenNode = document.querySelector('[data-app-panel-manage-screen="about"]') as HTMLElement
    expect(within(screenNode).getByText('Fixture app declaring about and manage')).toBeTruthy()
    expect(within(screenNode).getByText('Developer')).toBeTruthy()
    expect(within(screenNode).getByText('Wire Fixture Studio')).toBeTruthy()

    const links = [...screenNode.querySelectorAll<HTMLButtonElement>('[data-app-panel-about-link]')]
    expect(links.map(link => link.getAttribute('aria-label'))).toEqual([
      'Website: wire-managed.example',
      'Privacy policy: wire-managed.example',
      'Terms: wire-managed.example',
      'Support: support.wire-managed.example'
    ])

    for (const link of links) {
      expect(link.getAttribute('aria-description')).toBe('Opens in browser')
    }

    fireEvent.click(within(screenNode).getByRole('button', { name: 'Terms: wire-managed.example' }))
    expect(openLink).toHaveBeenCalledWith('https://wire-managed.example/legal/terms')
    expect(open).not.toHaveBeenCalled()

    // Back returns to the panel's home.
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(await screen.findByRole('region', { name: 'About' })).toBeTruthy()
  })

  it('shows a description-only app without any link row', async () => {
    // The panel names an app with a bot by the bot's display name.
    const app = { ...plain, link: zed.link, bot: zed.bot }
    render(frame({ app }))
    fireEvent.click(await screen.findByRole('button', { name: 'About Zed' }))
    await screen.findByRole('heading', { name: 'About' })
    expect(document.querySelectorAll('[data-app-panel-about-link]')).toHaveLength(0)
    expect(screen.getByText('Fixture app declaring neither about nor manage')).toBeTruthy()
  })

  it('never draws or opens a link outside the public URL rule, even if one reached the descriptor', async () => {
    const app = { ...zed, website_url: 'http://insecure.example/', terms_url: 'javascript:alert(1)', support_url: 'https://help.example/' }
    render(frame({ app }))
    fireEvent.click(await screen.findByRole('button', { name: 'About Zed' }))
    await screen.findByRole('heading', { name: 'About' })

    const links = [...document.querySelectorAll('[data-app-panel-about-link]')].map(node => node.getAttribute('data-app-panel-about-link'))
    expect(links).toEqual(['support_url'])
    fireEvent.click(screen.getByRole('button', { name: 'Support: help.example' }))
    expect(openLink).toHaveBeenCalledTimes(1)
    expect(openLink).toHaveBeenCalledWith('https://help.example/')
  })

  it('reads the locked Vietnamese words', async () => {
    const app = { ...managed, bot: { ...managed.bot!, ...ready } }
    render(frame({ app, locale: 'vi' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Giới thiệu về Wire Managed' }))
    await screen.findByRole('heading', { name: 'Giới thiệu' })
    expect(screen.getByRole('button', { name: 'Chính sách quyền riêng tư: wire-managed.example' }).getAttribute('aria-description')).toBe('Mở trong trình duyệt')
    expect(screen.getByText('Nhà phát triển')).toBeTruthy()
  })
})

describe('slice 3: management routes', () => {
  it('draws received roles under Account and Settings, never among the Pages and with no ⌘ shortcut', async () => {
    render(frame())

    const account = await screen.findByRole('region', { name: 'Account' })
    const settings = screen.getByRole('region', { name: 'Settings' })
    const manageAccount = within(account).getByRole('button', { name: 'Manage account in Zed' })
    const appSettings = within(settings).getByRole('button', { name: 'App settings' })

    for (const button of [manageAccount, appSettings]) {
      expect(button.getAttribute('aria-keyshortcuts')).toBeNull()
      expect(button.querySelector('kbd')).toBeNull()
    }

    const pages = await pagesList()
    expect([...pages.querySelectorAll('[data-app-panel-page-route]')].map(node => node.getAttribute('data-app-panel-page-route'))).toEqual(['home', 'readings'])
    expect(within(pages).queryByText('Your account')).toBeNull()
    expect(within(pages).queryByText('Preferences')).toBeNull()

    // ⌘3 and ⌘4 reach no role: only the two pages hold shortcuts.
    fireEvent.keyDown(pages, { key: '3', metaKey: true, ctrlKey: true })
    expect(open).not.toHaveBeenCalled()
  })

  it('opens a role with the manage purpose, and an ordinary page without it', async () => {
    render(frame())
    fireEvent.click(await screen.findByRole('button', { name: 'App settings' }))
    await waitFor(() => expect(open).toHaveBeenCalledWith(expect.objectContaining({ route_id: 'settings', purpose: 'manage' })))
    expect(await screen.findByRole('heading', { name: 'Preferences' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Readings' }))
    await waitFor(() => expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ route_id: 'readings' })))
    expect(open.mock.lastCall?.[0]).not.toHaveProperty('purpose')
  })

  it('shows the row’s unavailable state and Try again when the signed launch is refused or fails', async () => {
    render(frame())
    fireEvent.click(await screen.findByRole('button', { name: 'Manage account in Zed' }))
    await waitFor(() => expect(open).toHaveBeenCalledWith(expect.objectContaining({ route_id: 'account', purpose: 'manage' })))

    emit({ status: 'error', error: 'temporarily_unavailable' })
    const alert = await screen.findByRole('alert')
    expect(within(alert).getByText('Couldn’t open this page right now.')).toBeTruthy()
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ route_id: 'account', purpose: 'manage', fresh: true })))
  })

  it('names the Atum connection when the launch says the app is not connected', async () => {
    render(frame({ botApiRoom: true }))
    fireEvent.click(await screen.findByRole('button', { name: 'Manage account in Zed' }))
    await waitFor(() => expect(open).toHaveBeenCalled())
    emit({ status: 'error', error: 'not_linked' })
    expect(await screen.findByText('Connect Zed through Atum to open this page.')).toBeTruthy()
  })

  describe('Open in browser (P1-1)', () => {
    const openMore = async () => {
      fireEvent.keyDown(screen.getByRole('button', { name: 'More' }), { key: 'Enter' })
      await screen.findByRole('menu')
    }

    it.each([
      ['a signed management page', { status: 'ready' as const }],
      ['a refused management page', { status: 'error' as const, error: 'not_linked' as const }]
    ])('is not offered on %s', async (_label, state) => {
      render(frame())
      fireEvent.click(await screen.findByRole('button', { name: 'App settings' }))
      await waitFor(() => expect(open).toHaveBeenCalledWith(expect.objectContaining({ route_id: 'settings', purpose: 'manage' })))
      emit(state)

      await openMore()
      expect(screen.getByRole('menuitem', { name: /Reload/ })).toBeTruthy()
      expect(screen.queryByRole('menuitem', { name: 'Open in browser' })).toBeNull()
      expect(document.querySelector('[data-app-panel-external]')).toBeNull()
      expect(external).not.toHaveBeenCalled()
    })

    it('hides Open in browser when an ordinary page navigates onto a declared management role (R2 P1-1)', async () => {
      render(frame())
      fireEvent.click(await screen.findByRole('button', { name: 'Readings' }))
      await waitFor(() => expect(open).toHaveBeenCalledWith(expect.objectContaining({ route_id: 'readings' })))
      emit({ status: 'ready', matchedRouteId: 'settings' })

      await openMore()
      expect(screen.queryByRole('menuitem', { name: 'Open in browser' })).toBeNull()
      expect(document.querySelector('[data-app-panel-external]')).toBeNull()
      expect(external).not.toHaveBeenCalled()
    })

    it('stays on an ordinary page', async () => {
      render(frame())
      fireEvent.click(await screen.findByRole('button', { name: 'Readings' }))
      await waitFor(() => expect(open).toHaveBeenCalledWith(expect.objectContaining({ route_id: 'readings' })))
      emit({ status: 'ready' })

      await openMore()
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Open in browser' }))
      expect(external).toHaveBeenCalledWith('native-zed')
    })
  })

  describe('a menu refresh that omits a role keeps the selected management page (P1-2)', () => {
    const selectThenRefresh = async (botApiRoom = false) => {
      const view = render(frame({ botApiRoom }))
      fireEvent.click(await screen.findByRole('button', { name: 'App settings' }))
      await waitFor(() => expect(open).toHaveBeenCalledWith(expect.objectContaining({ route_id: 'settings', purpose: 'manage' })))

      // The frozen contract may drop a role while its route stays (e.g. a transport lookup error).
      menu.mockResolvedValue(legacyMenu)
      const opensBefore = open.mock.calls.length
      view.rerender(frame({ botApiRoom, hidden: true }))
      view.rerender(frame({ botApiRoom }))
      await waitFor(() => expect(menu).toHaveBeenCalledTimes(2))
      await waitFor(() => expect(open.mock.calls.length).toBeGreaterThan(opensBefore))
      await act(async () => {})

      return open.mock.calls.slice(opensBefore).map(call => call[0])
    }

    it('reopens it signed-only, never as an ordinary page', async () => {
      const after = await selectThenRefresh()
      expect(after.length).toBeGreaterThan(0)

      for (const input of after) {
        expect(input).toMatchObject({ route_id: 'settings', purpose: 'manage' })
      }
    })

    it('keeps the locked failure and Try again', async () => {
      await selectThenRefresh()
      emit({ status: 'error', error: 'temporarily_unavailable' })
      const alert = await screen.findByRole('alert')
      expect(within(alert).getByText('Couldn’t open this page right now.')).toBeTruthy()
      fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }))
      await waitFor(() => expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ route_id: 'settings', purpose: 'manage', fresh: true })))
    })

    it('keeps the locked connection copy', async () => {
      await selectThenRefresh(true)
      emit({ status: 'error', error: 'not_linked' })
      expect(await screen.findByText('Connect Zed through Atum to open this page.')).toBeTruthy()
    })
  })

  describe('a cold-open refusal is shown whichever arrives first (P1-3)', () => {
    /** Main emits the typed state before (or after) its open reply reaches the renderer. */
    const order = (state: Omit<AppViewState, 'viewId'>, before: boolean) => {
      open.mockImplementationOnce(async () => {
        if (before) {
          listeners.forEach(fn => fn({ viewId: 'native-zed', ...state } as AppViewState))
        }

        return { viewId: 'native-zed' }
      })

      return async () => {
        if (!before) {
          emit(state)
        }
      }
    }

    it.each([
      ['before', true],
      ['after', false]
    ])('the locked failure and Try again when the refusal arrives %s open resolves', async (_label, before) => {
      const after = order({ status: 'error', error: 'route_session_not_required' }, before)
      render(frame())
      fireEvent.click(await screen.findByRole('button', { name: 'Manage account in Zed' }))
      await waitFor(() => expect(open).toHaveBeenCalledWith(expect.objectContaining({ route_id: 'account', purpose: 'manage' })))
      await after()

      const alert = await screen.findByRole('alert')
      expect(within(alert).getByText('Couldn’t open this page right now.')).toBeTruthy()
      expect(within(alert).getByRole('button', { name: 'Try again' })).toBeTruthy()
      expect(document.querySelector('[data-atum-app-view-state]')?.getAttribute('data-atum-app-view-state')).toBe('error')
    })

    it.each([
      ['before', true],
      ['after', false]
    ])('the connection notice when not_linked arrives %s open resolves', async (_label, before) => {
      const after = order({ status: 'error', error: 'not_linked' }, before)
      render(frame({ botApiRoom: true }))
      fireEvent.click(await screen.findByRole('button', { name: 'Manage account in Zed' }))
      await waitFor(() => expect(open).toHaveBeenCalled())
      await after()

      expect(await screen.findByText('Connect Zed through Atum to open this page.')).toBeTruthy()
      expect(document.querySelector('[data-atum-app-view-state]')?.getAttribute('data-atum-app-view-state')).toBe('error')
    })

    it('ignores an early state for a view the opening did not adopt', async () => {
      open.mockImplementationOnce(async () => {
        listeners.forEach(fn => fn({ viewId: 'superseded-view', status: 'error', error: 'not_linked' } as AppViewState))

        return { viewId: 'native-zed' }
      })
      render(frame())
      fireEvent.click(await screen.findByRole('button', { name: 'Manage account in Zed' }))
      await waitFor(() => expect(open).toHaveBeenCalled())
      await act(async () => {})

      expect(screen.queryByRole('alert')).toBeNull()
      expect(document.querySelector('[data-atum-app-view-state]')?.getAttribute('data-atum-app-view-state')).toBe('launching')
    })
  })

  it('keeps today’s panel exactly when the Shell sent no roles (older Shell)', async () => {
    menu.mockResolvedValue(legacyMenu)
    render(frame())
    const pages = await pagesList()
    await waitFor(() => expect(pages.querySelectorAll('[data-app-panel-page-route]')).toHaveLength(4))
    expect(screen.queryByRole('button', { name: 'Manage account in Zed' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'App settings' })).toBeNull()
  })

  it('draws a role section even for an app with no Atum connection to show', async () => {
    const app = { ...zed, link: { mode: 'none' as const, state: 'never_linked' as const } }
    menu.mockResolvedValue({ ...rolesMenu, app })
    render(frame({ app }))
    const account = await screen.findByRole('region', { name: 'Account' })
    expect(within(account).getByRole('button', { name: 'Manage account in Zed' })).toBeTruthy()
    expect(within(account).queryByRole('button', { name: /^Atum connection/u })).toBeNull()
  })
})

describe('slice 4: Conversation', () => {
  const conversation = (patch: Partial<MatrixRoom> = {}, onBackground?: () => void): AppPanelConversation => ({
    room: { ...room, ...patch },
    fail: vi.fn(),
    ...(onBackground ? { onBackground } : {})
  })

  it('is absent without the chat’s room and handlers', async () => {
    render(frame())
    await screen.findByRole('region', { name: 'Settings' })
    expect(screen.queryByRole('region', { name: 'Conversation' })).toBeNull()
  })

  it('offers Pin, Notifications and Background through the chat’s own commands, and no Delete chat', async () => {
    const background = vi.fn()
    render(frame({ conversation: conversation({}, background) }))
    const section = await screen.findByRole('region', { name: 'Conversation' })

    fireEvent.click(within(section).getByRole('button', { name: 'Pin' }))
    await waitFor(() => expect(command).toHaveBeenCalledWith({ kind: 'favourite', roomId: '!dm:test', favourite: true }))

    expect(within(section).getByRole('button', { name: /^Notifications: / })).toBeTruthy()
    fireEvent.click(within(section).getByRole('button', { name: 'Background' }))
    expect(background).toHaveBeenCalledOnce()

    const panel = document.querySelector('[data-app-bot-panel]') as HTMLElement
    expect(within(panel).queryByText(/delete chat/iu)).toBeNull()
    expect(within(panel).queryByText(/remove app/iu)).toBeNull()
  })

  it('shows Unpin for a pinned chat, the pin limit when full, and no Background without a picker', async () => {
    const full: MatrixSnapshot = {
      ...baseSnapshot,
      rooms: [room, ...Array.from({ length: 12 }, (_, index) => ({ ...room, id: `!p${index}:test`, favourite: true }))]
    }

    const first = render(frame({ conversation: conversation({ favourite: true }) }))
    expect(await screen.findByRole('button', { name: 'Unpin' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Background' })).toBeNull()
    first.unmount()

    render(frame({ conversation: conversation(), snapshot: full }))
    const limited = (await screen.findByRole('region', { name: 'Conversation' })).querySelector('[data-app-panel-conversation-row="pin"]') as HTMLButtonElement
    expect(limited.disabled).toBe(true)
  })

  it('is absent for a room the person has left', async () => {
    render(frame({ conversation: conversation({ membership: 'leave' }) }))
    await screen.findByRole('region', { name: 'Settings' })
    expect(screen.queryByRole('region', { name: 'Conversation' })).toBeNull()
  })

  it('keeps the plan order: Account, Settings, Conversation, About', async () => {
    const app = { ...zed, description: { en: 'An app.' } }
    render(frame({ app, conversation: conversation() }))
    await screen.findByRole('region', { name: 'Conversation' })
    const order = [...document.querySelectorAll('.app-panel-manage')].map(node => node.getAttribute('aria-labelledby'))
    expect(order).toEqual([
      'app-panel-section-account',
      'app-panel-section-settings',
      'app-panel-section-conversation',
      'app-panel-section-about'
    ])
  })
})

describe('copy and narrow-panel hygiene', () => {
  it('has every new key in English and the locked Vietnamese, with ja, zh and zh-hant reading English', () => {
    const vi = manageCopy.vi
    expect(vi.sectionConversation).toBe('Cuộc trò chuyện')
    expect(vi.rowUnavailable).toBe('Chưa mở được trang này lúc này.')
    expect(vi.routeNeedsConnection('X')).toBe('Kết nối X qua Atum để mở trang này.')
    expect(vi.account.manageInApp('X')).toBe('Quản lý tài khoản trong X')
    expect(vi.settings.appSettings).toBe('Cài đặt ứng dụng')
    expect(vi.settings.consent.withdraw.doneV2('X')).toBe('Atum sẽ không mở trang mới của X cho đến khi bạn đồng ý lại.')
    expect(manageCopy.en.settings.consent.withdraw.doneV2('X')).toBe('Atum won’t open new pages for X until you agree again.')

    for (const locale of ['ja', 'zh', 'zh-hant'] as const) {
      expect(manageCopy[locale]).toBe(manageCopy.en)
    }
  })

  it('lets long labels, hosts and reasons wrap at 280 px instead of widening the panel', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/matrix/app-bots/panel.css'), 'utf8').replace(/\s+/gu, ' ')
    const rule = (selector: string) => {
      const start = css.indexOf(`${selector} {`)

      return start < 0 ? '' : css.slice(start, css.indexOf('}', start))
    }

    expect(rule('.app-panel-manage-gate')).toContain('overflow-wrap: anywhere')
    expect(rule('.app-panel-page-label--wrap')).toContain('overflow-wrap: anywhere')
    expect(rule('.app-panel-about-description')).toContain('overflow-wrap: anywhere')
    expect(rule('.app-panel-about-host')).toContain('overflow-wrap: anywhere')
    expect(rule('.app-panel-about-list')).toContain('width: min(100%, 28rem)')
    // The value beside a label wraps under it (shared with slice 1's rows).
    expect(rule('.app-panel-manage-text')).toContain('flex-wrap: wrap')
    expect(rule('.app-panel-manage-value')).toContain('overflow-wrap: anywhere')
  })
})
