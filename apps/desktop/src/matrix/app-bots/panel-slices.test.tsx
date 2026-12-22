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
import { manageCopy } from './panel-copy'
import { AppPanelHost, rootTab } from './panel-host.test-support'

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
      <AppPanelHost app={app} botApiRoom={botApiRoom} conversation={conversation} hidden={hidden} onBackToChat={() => {}}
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

    fireEvent.click(rootTab())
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
    it.each([
      ['a signed management page', { status: 'ready' as const }],
      ['a refused management page', { status: 'error' as const, error: 'not_linked' as const }]
    ])('is not offered on %s', async (_label, state) => {
      render(frame())
      fireEvent.click(await screen.findByRole('button', { name: 'App settings' }))
      await waitFor(() => expect(open).toHaveBeenCalledWith(expect.objectContaining({ route_id: 'settings', purpose: 'manage' })))
      emit(state)

      expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy()
      expect(screen.queryByRole('button', { name: 'Open in browser' })).toBeNull()
      expect(document.querySelector('[data-app-panel-external]')).toBeNull()
      expect(external).not.toHaveBeenCalled()
    })

    it('hides Open in browser when an ordinary page navigates onto a declared management role (R2 P1-1)', async () => {
      render(frame())
      fireEvent.click(await screen.findByRole('button', { name: 'Readings' }))
      await waitFor(() => expect(open).toHaveBeenCalledWith(expect.objectContaining({ route_id: 'readings' })))
      emit({ status: 'ready', matchedRouteId: 'settings' })

      expect(screen.queryByRole('button', { name: 'Open in browser' })).toBeNull()
      expect(document.querySelector('[data-app-panel-external]')).toBeNull()
      expect(external).not.toHaveBeenCalled()
    })

    it('stays on an ordinary page', async () => {
      render(frame())
      fireEvent.click(await screen.findByRole('button', { name: 'Readings' }))
      await waitFor(() => expect(open).toHaveBeenCalledWith(expect.objectContaining({ route_id: 'readings' })))
      emit({ status: 'ready' })

      fireEvent.click(screen.getByRole('button', { name: 'Open in browser' }))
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

describe('slice 5: Connect, Reconnect and Agree again hand off to the chat (plan §4.4)', () => {
  type Reads = { apps: Record<string, unknown> }

  const reads = ({
    consent = 'accepted',
    link = 'never_linked',
    fail = false
  }: { consent?: 'accepted' | 'required' | 'revoked'; link?: 'linked' | 'never_linked' | 'unlinked'; fail?: boolean } = {}) => {
    Object.assign((window.atumMatrix as unknown as Reads).apps, {
      botStatus: vi.fn(async () => {
        if (fail) {
          throw new Error('offline')
        }

        return {
          profile: 'atum.app-bot-status/1',
          consent: { state: consent, disclosure_version: 1 },
          link: { state: link, ready: link === 'linked', available: true }
        }
      }),
      connectionStatus: vi.fn(async () => {
        if (fail) {
          throw new Error('offline')
        }

        return { state: link, connectionRequired: true, available: true, readiness: link === 'linked' ? 'ready' : 'not_linked' }
      })
    })
  }

  const withLink = (state: AppDescriptor['link']['state'], bot: Partial<NonNullable<AppDescriptor['bot']>> = {}, more: Partial<AppDescriptor> = {}): AppDescriptor => ({
    ...zed,
    ...more,
    link: { mode: 'external_account', state },
    bot: { ...zed.bot!, ...bot }
  })

  const handOffFrame = ({
    app,
    botApiRoom = false,
    hidden = false,
    locale = 'en',
    onBackToChat
  }: { app: AppDescriptor; botApiRoom?: boolean; hidden?: boolean; locale?: 'en' | 'vi'; onBackToChat(): void }) => (
    <I18nProvider configClient={null} initialLocale={locale}>
      <AppPanelHost app={app} botApiRoom={botApiRoom} hidden={hidden} onBackToChat={onBackToChat}
        snapshot={{ ...baseSnapshot, apps: { ...baseSnapshot.apps!, apps: [app] } }} />
    </I18nProvider>
  )

  const openScreen = async (row: RegExp, kind: 'account' | 'permissions') => {
    fireEvent.click(await screen.findByRole('button', { name: row }))

    return waitFor(() => {
      const node = window.document.querySelector<HTMLElement>(`[data-app-panel-manage-screen="${kind}"]`)

      if (!node) {
        throw new Error('no screen yet')
      }

      return node
    })
  }

  it('offers Connect while never linked, with the hand-off line, and hands off to the chat’s setup card', async () => {
    reads({ consent: 'required', link: 'never_linked' })
    const onBackToChat = vi.fn()
    render(handOffFrame({ app: withLink('never_linked'), onBackToChat }))

    const account = await openScreen(/^Atum connection: Not connected$/u, 'account')
    const connect = await within(account).findByRole('button', { name: 'Connect' })
    const note = within(account).getByText('Continue connecting Zed in the chat.')
    expect(connect.getAttribute('aria-describedby')).toBe(note.id)
    expect(within(account).queryByText('You can’t connect Zed from here right now.')).toBeNull()

    fireEvent.click(connect)
    expect(onBackToChat).toHaveBeenCalledTimes(1)
    // No second flow: the panel neither links nor agrees by itself.
    expect(command).not.toHaveBeenCalled()
  })

  it('offers Reconnect once disconnected', async () => {
    reads({ consent: 'accepted', link: 'unlinked' })
    const onBackToChat = vi.fn()
    render(handOffFrame({ app: withLink('unlinked'), onBackToChat }))

    const account = await openScreen(/^Atum connection: Disconnected$/u, 'account')
    fireEvent.click(await within(account).findByRole('button', { name: 'Reconnect' }))
    expect(onBackToChat).toHaveBeenCalledTimes(1)
    expect(within(account).queryByRole('button', { name: 'Connect' })).toBeNull()
  })

  it('draws the unavailable line, never a disabled button, where a Bot API app cannot be connected now, keeping the app’s own sign-in line', async () => {
    reads({ consent: 'revoked', link: 'never_linked' })
    const onBackToChat = vi.fn()
    // Paused in the catalog: main refuses a new link, so none is offered.
    const app = withLink('never_linked', { transport_mode: 'bot_api' }, { availability: 'unavailable' })
    render(handOffFrame({ app, botApiRoom: true, onBackToChat }))

    const account = await openScreen(/^Atum connection: Not connected through Atum$/u, 'account')
    expect(await within(account).findByText('You can’t connect Zed from here right now.')).toBeTruthy()
    expect(within(account).getByText('Zed may still recognise you through its own sign-in.')).toBeTruthy()
    expect(within(account).queryByRole('button', { name: 'Connect' })).toBeNull()
    expect(within(account).queryByText('Continue connecting Zed in the chat.')).toBeNull()
    expect(account.querySelectorAll('button:disabled')).toHaveLength(0)

    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    const permissions = await openScreen(/^Permissions: Withdrawn$/u, 'permissions')
    expect(await within(permissions).findByText('You can’t allow Zed’s chat permission from here right now.')).toBeTruthy()
    expect(within(permissions).queryByRole('button', { name: 'Agree again' })).toBeNull()
    expect(permissions.querySelectorAll('button:disabled')).toHaveLength(0)
    expect(onBackToChat).not.toHaveBeenCalled()
  })

  describe('Connect run from the panel, for a Bot API app whose chat has no setup card', () => {
    type Slot = NonNullable<MatrixSnapshot['apps']>['connections'][string]

    const connectFrame = (
      link: AppDescriptor['link']['state'],
      slot?: Slot,
      options: { locale?: 'en' | 'vi'; roomId?: string; petScope?: string } = {}
    ) => {
      const app = withLink(link, { transport_mode: 'bot_api' })

      return (
        <I18nProvider configClient={null} initialLocale={options.locale ?? 'en'}>
          <AppPanelHost app={app} botApiRoom hidden={false} onBackToChat={onBackToChat}
            snapshot={{
              ...baseSnapshot,
              petScope: options.petScope ?? 'scope-1',
              ...(options.roomId ? { roomId: options.roomId } : {}),
              apps: { ...baseSnapshot.apps!, apps: [app], connections: slot ? { [app.app]: { panelFlowId: flowId(), ...slot } } : {} }
            }} />
        </I18nProvider>
      )
    }

    const onBackToChat = vi.fn()
    const connection = vi.fn(async (): Promise<void> => undefined)
    const calls = () => connection.mock.calls as unknown as unknown[][]
    const flowId = () => (calls().at(-1)?.[2] as { panelFlowId: string } | undefined)?.panelFlowId
    const bound = () => ({
      panelFlowId: expect.any(String),
      expect: { scope: 'scope-1', userId: '@owner:test', deviceId: 'OWNER', roomId: '!dm:test', appVersionId: 'zz-v1' }
    })
    const flowLine = () => window.document.querySelector('[data-app-panel-manage-line="connect-flow"]')

    beforeEach(() => {
      onBackToChat.mockClear()
      connection.mockReset().mockResolvedValue(undefined)
      Object.assign((window.atumMatrix as unknown as Reads).apps, { connection })
    })

    it.each(['required', 'revoked', 'accepted'] as const)(
      'connects with the chat permission %s: signs in, asks the person to confirm, then reads both again',
      async consent => {
        reads({ consent, link: 'never_linked' })
        const view = render(connectFrame('never_linked'))
        const account = await openScreen(/^Atum connection: Not connected through Atum$/u, 'account')
        expect(within(account).queryByText('You can’t connect Zed from here right now.')).toBeNull()
        expect(within(account).getByText('Zed may still recognise you through its own sign-in.')).toBeTruthy()

        fireEvent.click(await within(account).findByRole('button', { name: 'Connect' }))
        // The native flow with its own confirm step: never `autoConfirm`, never a recorded consent.
        expect(calls()).toEqual([['zz-id', 'begin', bound()]])
        expect(onBackToChat).not.toHaveBeenCalled()

        view.rerender(connectFrame('never_linked', { phase: 'waiting' }))
        await waitFor(() => expect(flowLine()?.textContent).toBe('Sign in to Zed in your browser, then come back here.'))
        expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull()
        expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy()

        view.rerender(connectFrame('never_linked', { phase: 'confirm' }))
        await waitFor(() => expect(flowLine()?.textContent).toBe('Connect this account?'))
        expect(calls()).toHaveLength(1)

        reads({ consent, link: 'linked' })
        fireEvent.click(screen.getByRole('button', { name: 'Confirm' }))
        expect(calls().at(-1)).toEqual(['zz-id', 'confirm', calls()[0]![2]])
        const apps = (window.atumMatrix as unknown as Reads).apps
        await waitFor(() => expect(apps.connectionStatus).toHaveBeenCalled())
        await waitFor(() => expect(apps.botStatus).toHaveBeenCalled())

        view.rerender(connectFrame('linked', { phase: 'idle', connection: { state: 'linked', connectionRequired: false, available: true, readiness: 'ready' } }))
        expect(await screen.findByRole('button', { name: 'Disconnect' })).toBeTruthy()
        expect(window.document.querySelector('[data-app-panel-connect]')).toBeNull()
      }
    )

    it('offers Reconnect once disconnected, and Cancel ends the sign-in', async () => {
      reads({ consent: 'required', link: 'unlinked' })
      const view = render(connectFrame('unlinked'))
      const account = await openScreen(/^Atum connection: Disconnected$/u, 'account')
      fireEvent.click(await within(account).findByRole('button', { name: 'Reconnect' }))

      view.rerender(connectFrame('unlinked', { phase: 'waiting' }))
      fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
      expect(calls()).toEqual([['zz-id', 'begin', bound()], ['zz-id', 'cancel', calls()[0]![2]]])

      view.rerender(connectFrame('unlinked', { phase: 'idle' }))
      expect(await screen.findByRole('button', { name: 'Reconnect' })).toBeTruthy()
      expect(flowLine()?.textContent).toBe('')
    })

    it('says why a Connect did not finish and offers it again, but not for a failure that was not its own', async () => {
      reads({ consent: 'required', link: 'never_linked' })
      const view = render(connectFrame('never_linked', { phase: 'failed', error: 'unavailable' }))
      const account = await openScreen(/^Atum connection: Not connected through Atum$/u, 'account')
      const connect = await within(account).findByRole('button', { name: 'Connect' })
      expect(flowLine()?.textContent).toBe('')

      fireEvent.click(connect)
      view.rerender(connectFrame('never_linked', { phase: 'failed', error: 'unavailable' }))
      await waitFor(() => expect(flowLine()?.textContent).toBe('Couldn’t connect. Try again.'))
      view.rerender(connectFrame('never_linked', { phase: 'failed', error: 'timed_out' }))
      await waitFor(() => expect(flowLine()?.textContent).toBe('That took too long. Try again.'))

      connection.mockRejectedValueOnce(new Error('matrix_app_unavailable'))
      view.rerender(connectFrame('never_linked'))
      fireEvent.click(await screen.findByRole('button', { name: 'Connect' }))
      await waitFor(() => expect(flowLine()?.textContent).toBe('Couldn’t connect. Try again.'))
    })

    it('starts one flow for two quick presses, and offers none while confirming', async () => {
      reads({ consent: 'required', link: 'never_linked' })
      let answer!: () => void
      connection.mockReturnValueOnce(new Promise<void>(done => { answer = done }))
      const view = render(connectFrame('never_linked'))
      const account = await openScreen(/^Atum connection: Not connected through Atum$/u, 'account')
      const connect = await within(account).findByRole('button', { name: 'Connect' })
      fireEvent.click(connect)
      fireEvent.click(connect)
      expect(calls()).toHaveLength(1)
      await act(async () => answer())

      view.rerender(connectFrame('never_linked', { phase: 'confirming' }))
      await waitFor(() => expect(flowLine()?.textContent).toBe('Connecting…'))
      expect(screen.queryByRole('button', { name: /^(Connect|Confirm|Cancel)$/u })).toBeNull()
    })

    it('never adopts another attempt or confirms after changing room', async () => {
      reads({ link: 'never_linked' })
      const view = render(connectFrame('never_linked'))
      const account = await openScreen(/^Atum connection: Not connected through Atum$/u, 'account')
      fireEvent.click(await within(account).findByRole('button', { name: 'Connect' }))
      view.rerender(connectFrame('never_linked', { phase: 'confirm', panelFlowId: 'other' }))
      expect(screen.queryByRole('button', { name: 'Confirm' })).toBeNull()
      view.rerender(connectFrame('never_linked', { phase: 'confirm' }))
      expect(await screen.findByRole('button', { name: 'Confirm' })).toBeTruthy()
      view.rerender(connectFrame('never_linked', { phase: 'confirm' }, { roomId: '!other:test' }))
      expect(screen.queryByRole('button', { name: 'Confirm' })).toBeNull()
      expect(calls()).toHaveLength(1)
    })

    it('drops a failure that belongs to the room or account left behind', async () => {
      reads({ consent: 'required', link: 'never_linked' })
      let refuse!: (error: Error) => void
      connection.mockReturnValueOnce(new Promise<void>((_done, fail) => { refuse = fail }))
      const view = render(connectFrame('never_linked'))
      const account = await openScreen(/^Atum connection: Not connected through Atum$/u, 'account')
      fireEvent.click(await within(account).findByRole('button', { name: 'Connect' }))

      view.rerender(connectFrame('never_linked', undefined, { petScope: 'scope-2' }))
      await act(async () => refuse(new Error('matrix_app_unavailable')))
      expect(flowLine()?.textContent ?? '').toBe('')
    })

    it('never offers it from a state it cannot confirm', async () => {
      reads({ fail: true })
      render(connectFrame('never_linked'))
      const account = await openScreen(/^Atum connection: Can’t check right now$/u, 'account')
      expect(account.querySelector('[data-app-panel-connect]')).toBeNull()
    })
  })

  it('reaches the direct-intake app’s card even in a Bot API room, as the chat does', async () => {
    reads({ consent: 'required', link: 'never_linked' })
    // The card reads its scoped intake setup with the status (R1 P1-2); the panel reads the same.
    const botIntakeSetup = vi.fn(async () => ({ state: 'connect' }))
    Object.assign((window.atumMatrix as unknown as Reads).apps, { botIntakeSetup })
    const onBackToChat = vi.fn()
    const app = withLink('never_linked', { transport_mode: 'bot_api' }, { intake_profile: 'atum.app-intake-direct/1' })
    render(handOffFrame({ app, botApiRoom: true, onBackToChat }))

    const account = await openScreen(/^Atum connection: Not connected through Atum$/u, 'account')
    fireEvent.click(await within(account).findByRole('button', { name: 'Connect' }))
    expect(onBackToChat).toHaveBeenCalledTimes(1)
    expect(botIntakeSetup).toHaveBeenCalledWith(app.app_id, expect.objectContaining({ appVersionId: app.app_version_id, profile: 'atum.app-intake-direct/1' }))
  })

  it('offers Agree again while withdrawn and hands off to the chat', async () => {
    reads({ consent: 'revoked', link: 'linked' })
    const onBackToChat = vi.fn()
    render(handOffFrame({ app: withLink('linked'), onBackToChat }))

    const permissions = await openScreen(/^Permissions: Withdrawn$/u, 'permissions')
    fireEvent.click(await within(permissions).findByRole('button', { name: 'Agree again' }))
    expect(onBackToChat).toHaveBeenCalledTimes(1)
    expect(within(permissions).queryByRole('button', { name: 'Withdraw permission' })).toBeNull()
  })

  it('offers neither while connected and allowed, nor when nothing can be checked', async () => {
    reads({ consent: 'accepted', link: 'linked' })
    const onBackToChat = vi.fn()
    const { unmount } = render(handOffFrame({ app: withLink('linked'), onBackToChat }))

    let account = await openScreen(/^Atum connection: Connected$/u, 'account')
    expect(within(account).queryByRole('button', { name: /^(Connect|Reconnect)$/u })).toBeNull()
    expect(account.querySelector('[data-app-panel-handoff],[data-app-panel-manage-line="connect-unavailable"]')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    const permissions = await openScreen(/^Permissions: Allowed$/u, 'permissions')
    expect(permissions.querySelector('[data-app-panel-handoff],[data-app-panel-manage-line="agree-unavailable"]')).toBeNull()
    unmount()

    reads({ fail: true })
    render(handOffFrame({ app: withLink('never_linked'), onBackToChat }))
    account = await openScreen(/^Atum connection: Can’t check right now$/u, 'account')
    expect(account.querySelector('[data-app-panel-handoff],[data-app-panel-manage-line="connect-unavailable"]')).toBeNull()
  })

  it('reads fresh on return after the hand-off: the new state, and no Connect', async () => {
    reads({ consent: 'required', link: 'never_linked' })
    const onBackToChat = vi.fn()
    const view = render(handOffFrame({ app: withLink('never_linked'), onBackToChat }))

    const account = await openScreen(/^Atum connection: Not connected$/u, 'account')
    fireEvent.click(await within(account).findByRole('button', { name: 'Connect' }))
    view.rerender(handOffFrame({ app: withLink('never_linked'), hidden: true, onBackToChat }))

    // The chat's card agreed and connected meanwhile.
    reads({ consent: 'accepted', link: 'linked' })
    view.rerender(handOffFrame({ app: withLink('linked'), onBackToChat }))

    await waitFor(() =>
      expect(window.document.querySelector('[data-app-panel-manage-screen="account"] [data-app-panel-manage-value]')?.textContent).toBe('Connected')
    )
    expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull()
    expect(window.document.querySelector('[data-app-panel-handoff]')).toBeNull()
  })

  it('reads the locked Vietnamese words', async () => {
    reads({ consent: 'required', link: 'never_linked' })
    render(handOffFrame({ app: withLink('never_linked'), locale: 'vi', onBackToChat: vi.fn() }))

    const account = await openScreen(/^Kết nối Atum: Chưa kết nối$/u, 'account')
    expect(await within(account).findByRole('button', { name: 'Kết nối' })).toBeTruthy()
    expect(within(account).getByText('Tiếp tục kết nối Zed trong trò chuyện.')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Quay lại' }))
    const permissions = await openScreen(/^Quyền: Chưa cho phép$/u, 'permissions')
    expect(await within(permissions).findByRole('button', { name: 'Đồng ý lại' })).toBeTruthy()
  })

  it('stacks the hand-off line under its button and lets both wrap at 280 px', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/matrix/app-bots/panel.css'), 'utf8').replace(/\s+/gu, ' ')

    const rule = (selector: string) => {
      const start = css.indexOf(`${selector} {`)

      return start < 0 ? '' : css.slice(start, css.indexOf('}', start))
    }

    expect(rule('.app-panel-manage-actions--handoff')).toContain('flex-direction: column')
    expect(rule('.app-panel-manage-action')).toContain('white-space: normal')
    expect(rule('.app-panel-manage-action')).toContain('max-width: 100%')
    expect(css).toMatch(/\.app-panel-manage-line, \.app-panel-manage-outcome \{[^}]*overflow-wrap: anywhere/u)
  })

  it('has the six locked keys verbatim in English and Vietnamese', () => {
    const { en, vi } = manageCopy
    expect([en.account.connect, en.account.reconnect, en.settings.consent.agreeAgain]).toEqual(['Connect', 'Reconnect', 'Agree again'])
    expect(en.account.connectUnavailable('X')).toBe('You can’t connect X from here right now.')
    expect(en.account.connectInChat('X')).toBe('Continue connecting X in the chat.')
    expect(en.settings.consent.agreeUnavailable('X')).toBe('You can’t allow X’s chat permission from here right now.')
    expect([vi.account.connect, vi.account.reconnect, vi.settings.consent.agreeAgain]).toEqual(['Kết nối', 'Kết nối lại', 'Đồng ý lại'])
    expect(vi.account.connectUnavailable('X')).toBe('Hiện không thể kết nối X từ đây.')
    expect(vi.account.connectInChat('X')).toBe('Tiếp tục kết nối X trong trò chuyện.')
    expect(vi.settings.consent.agreeUnavailable('X')).toBe('Hiện không thể cho phép quyền trò chuyện của X từ đây.')
  })
})
