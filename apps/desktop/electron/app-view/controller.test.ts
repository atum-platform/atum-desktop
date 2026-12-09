import { EventEmitter } from 'node:events'

import { describe, expect, it, type Mock, vi } from 'vitest'

import type { AppViewState } from '../../shared/app-view/ipc'
import type { AppManifestResponse } from '../../shared/app-view/protocol'

import {
  appViewAcceptLanguages,
  appViewBackground,
  appViewEditMenu,
  type AppViewEditMenuItem,
  createAppViewController,
  type GuestContentsLike,
  type SessionLike
} from './controller'

const ORIGIN = 'https://partner.example'
const LAUNCH_PATH = '/atum/launch/panel'

/** A generic catalog app: no names, only declared data. */
function manifest(): AppManifestResponse {
  return {
    web_origin: ORIGIN,
    network_origins: [],
    manifest: {
      profile: 'atum.remote-app-manifest/1',
      manifest_version: '1.0.0',
      app: {
        id: 'app-id',
        slug: 'partner',
        app_version_id: 'v1',
        name: { vi: 'Partner', en: 'Partner' },
        verified: true,
        availability: 'available'
      },
      link: { mode: 'external_account', state: 'linked' },
      launch: { profile: 'atum.app-launch/2', path: LAUNCH_PATH },
      routes: [
        { id: 'home', label: { vi: 'Home', en: 'Home' }, icon: 'house', path: '/home', placements: ['menu'], session: 'required' }
      ]
    }
  } as AppManifestResponse
}

type Guest = GuestContentsLike & {
  events: EventEmitter
  url: string
  loaded: string[]
  reloads: number
  history: { back: boolean; forward: boolean; goBack: Mock<() => void>; goForward: Mock<() => void> }
}

function fixture() {
  let account = { accountKey: 'a'.repeat(64), generation: 1 }
  const guests: Guest[] = []
  const views: Array<{ setBackgroundColor: Mock<(color: string) => void> }> = []
  const states: AppViewState[] = []
  const attached = new Set<unknown>()
  const launches: string[] = []
  const sessions = new Map<string, SessionLike & { setUserAgent: Mock<(agent: string, languages?: string) => void> }>()
  const editMenus: AppViewEditMenuItem[][] = []
  const returned = vi.fn()
  const hostFocus = vi.fn()

  const controller = createAppViewController({
    account: () => account,
    knownAppIds: ['partner'],
    surfaces: () => ({
      manifest: async () => manifest(),
      launch: async () => {
        launches.push('mint')

        return { launchUrl: `${ORIGIN}${LAUNCH_PATH}?code=${launches.length}`, expiresAt: Date.now() + 60_000 }
      }
    }),
    userDataPath: '/disposable',
    readDirectory: async () => null,
    openExternal: async () => {},
    ipcMain: { handle: () => {}, removeHandler: () => {} },
    createEgress: () => ({ ready: Promise.resolve(), close: () => {} }),
    showEditMenu: items => editMenus.push(items),
    onReturnToHost: returned,
    hostWindow: () => ({
      isDestroyed: () => false,
      isFocused: () => true,
      getContentBounds: () => ({ width: 1200, height: 800 }),
      contentView: {
        addChildView: view => attached.add(view),
        removeChildView: view => attached.delete(view)
      },
      webContents: { id: 1, send: (_channel, value) => states.push(value as AppViewState), focus: hostFocus },
      once: () => {}
    }),
    createView: () => {
      const events = new EventEmitter()
      let destroyed = false

      const guest: Guest = {
        id: guests.length + 100,
        events,
        url: '',
        loaded: [],
        reloads: 0,
        history: { back: false, forward: false, goBack: vi.fn<() => void>(), goForward: vi.fn<() => void>() },
        getURL: () => guest.url,
        navigationHistory: {
          canGoBack: () => guest.history.back,
          goBack: () => guest.history.goBack(),
          canGoForward: () => guest.history.forward,
          goForward: () => guest.history.goForward()
        },
        isDestroyed: () => destroyed,
        loadURL: async url => {
          guest.loaded.push(url)
        },
        reload: () => {
          guest.reloads += 1
        },
        close: () => {
          destroyed = true
          events.emit('destroyed')
        },
        focus: vi.fn(),
        setWebRTCIPHandlingPolicy: () => {},
        on: events.on.bind(events),
        once: events.once.bind(events),
        setWindowOpenHandler: () => {}
      }

      guests.push(guest)
      const view = { webContents: guest, setBounds: () => {}, setVisible: () => {}, setBackgroundColor: vi.fn<(color: string) => void>() }
      views.push(view)

      return view
    },
    sessionFromPartition: partition => {
      if (!sessions.has(partition)) {
        sessions.set(partition, {
          setProxy: async () => {},
          resolveProxy: async () => '',
          closeAllConnections: async () => {},
          clearStorageData: async () => {},
          clearCache: async () => {},
          webRequest: { onBeforeRequest: () => {}, onHeadersReceived: () => {} },
          setPermissionCheckHandler: () => {},
          setPermissionRequestHandler: () => {},
          getUserAgent: () => 'AtumGuest/1',
          setUserAgent: vi.fn<(agent: string, languages?: string) => void>(),
          on: () => {}
        })
      }

      return sessions.get(partition)!
    }
  })

  const settle = () => new Promise(resolve => setTimeout(resolve, 0))

  /** Open, show and size a view; the guest has navigated but painted nothing yet. */
  const openShown = async (input: Record<string, unknown> = {}) => {
    const { viewId } = await controller.open({ app: 'partner', route_id: 'home', panelNavigation: true, ...input })
    await settle()
    controller.setVisibility({ viewId, visible: true, overlayActive: false })
    controller.setBounds({ viewId, bounds: { x: 600, y: 60, width: 500, height: 600 } })

    return { viewId, guest: guests.at(-1)!, view: views.at(-1)! }
  }

  const ready = (guest: Guest, path = '/home') => {
    guest.url = `${ORIGIN}${path}`
    guest.events.emit('dom-ready')
    guest.events.emit('did-finish-load')
  }

  return {
    controller,
    attached,
    states,
    launches,
    sessions,
    editMenus,
    returned,
    hostFocus,
    openShown,
    ready,
    settle,
    switchAccount: () => {
      account = { ...account, generation: account.generation + 1 }
    }
  }
}

describe('app view first paint', () => {
  it('paints the declared ground before loading and attaches only once the first document is ready', async () => {
    const f = fixture()
    const { guest, view } = await f.openShown({ background: '#F7F6F2' })

    expect(view.setBackgroundColor).toHaveBeenCalledWith('#F7F6F2')
    expect(guest.loaded).toHaveLength(1)
    // Visible and sized, but nothing painted yet: the host ground shows, never a white view.
    expect(f.attached.has(view)).toBe(false)
    guest.events.emit('dom-ready')
    expect(f.attached.has(view)).toBe(true)
  })

  it('ignores a ground that is not a plain hex colour', async () => {
    const f = fixture()
    const { view } = await f.openShown({ background: 'url(https://tracker.example/x)' })

    expect(view.setBackgroundColor).not.toHaveBeenCalled()
  })

  it('never attaches a document that finished after the account generation changed', async () => {
    const f = fixture()
    const { guest, view } = await f.openShown()

    f.switchAccount()
    guest.events.emit('dom-ready')
    guest.events.emit('did-finish-load')
    expect(f.attached.has(view)).toBe(false)
  })

  it('never attaches a refused landing, and detaches a page that fails after painting', async () => {
    const f = fixture()
    const { guest, view } = await f.openShown()

    f.ready(guest)
    expect(f.attached.has(view)).toBe(true)
    guest.events.emit('did-fail-load', {}, -105, 'failed', `${ORIGIN}/home`, true)
    expect(f.attached.has(view)).toBe(false)
    guest.events.emit('dom-ready')
    expect(f.attached.has(view)).toBe(false)
  })
})

describe('app view reload', () => {
  it('reloads a painted app page in place without spending a new launch', async () => {
    const f = fixture()
    const { viewId, guest } = await f.openShown()

    f.ready(guest, '/home/detail')
    expect(f.launches).toHaveLength(1)
    await f.controller.reload(viewId)
    expect(guest.reloads).toBe(1)
    expect(f.launches).toHaveLength(1)
    expect(f.states.at(-1)).toMatchObject({ viewId, status: 'launching' })
  })

  it('never reloads a one-time launch URL: a document still at the launch path launches afresh', async () => {
    const f = fixture()
    const { viewId, guest } = await f.openShown()

    f.ready(guest, LAUNCH_PATH)
    await f.controller.reload(viewId)
    await f.settle()
    expect(guest.reloads).toBe(0)
    expect(f.launches).toHaveLength(2)
    expect(guest.loaded.at(-1)).toContain('code=2')
  })

  it('launches afresh after a failed load instead of reloading it', async () => {
    const f = fixture()
    const { viewId, guest } = await f.openShown()

    guest.events.emit('did-fail-load', {}, -105, 'failed', `${ORIGIN}/home`, true)
    await f.controller.reload(viewId)
    await f.settle()
    expect(guest.reloads).toBe(0)
    expect(f.launches).toHaveLength(2)
  })
})

describe('app view navigation and keys', () => {
  it('reports and follows forward history', async () => {
    const f = fixture()
    const { viewId, guest } = await f.openShown()

    guest.history.forward = true
    guest.events.emit('did-navigate', {}, `${ORIGIN}/home`)
    expect(f.states.at(-1)).toMatchObject({ viewId, canGoForward: true, matchedRouteId: 'home' })
    f.controller.forward(viewId)
    expect(guest.history.goForward).toHaveBeenCalledOnce()
  })

  it('leaves Escape to the page and keeps the host chord and page shortcuts', async () => {
    const f = fixture()
    const { viewId, guest } = await f.openShown()
    const key = (input: Record<string, unknown>) => {
      const event = { preventDefault: vi.fn() }
      guest.events.emit('before-input-event', event, { type: 'keyDown', ...input })

      return event.preventDefault
    }

    expect(key({ key: 'Escape' })).not.toHaveBeenCalled()
    expect(f.states.some(state => state.panelCommand !== undefined)).toBe(false)
    expect(key({ key: '2', meta: true })).toHaveBeenCalledOnce()
    expect(f.states.at(-1)).toMatchObject({ viewId, panelCommand: 1 })
    expect(key({ key: 'H', meta: true, shift: true })).toHaveBeenCalledOnce()
    expect(f.returned).toHaveBeenCalledOnce()
  })

  it('sends a supported Atum locale as Accept-Language and nothing for an unknown one', async () => {
    const f = fixture()

    await f.openShown({ locale: 'vi' })
    const session = [...f.sessions.values()][0]!
    expect(session.setUserAgent).toHaveBeenCalledWith('AtumGuest/1', 'vi-VN,vi,en')
    session.setUserAgent.mockClear()
    await f.controller.open({ app: 'partner', route_id: 'home', locale: 'xx-evil\r\nX-Injected: 1' })
    await f.settle()
    expect(session.setUserAgent).not.toHaveBeenCalled()
  })
})

describe('app view native edit menu', () => {
  it('offers built-in edit roles over the attached live view only', async () => {
    const f = fixture()
    const { guest } = await f.openShown()
    const menu = (params: Record<string, unknown>) => {
      const event = { preventDefault: vi.fn() }
      guest.events.emit('context-menu', event, params)

      return event.preventDefault
    }

    // Not painted, so not attached: no menu at all.
    expect(menu({ isEditable: true })).toHaveBeenCalled()
    expect(f.editMenus).toHaveLength(0)

    f.ready(guest)
    menu({ isEditable: true, editFlags: { canCut: false, canCopy: false, canPaste: true, canSelectAll: true } })
    expect(f.editMenus.at(-1)).toEqual([
      { role: 'cut', enabled: false },
      { role: 'copy', enabled: false },
      { role: 'paste', enabled: true },
      { role: 'selectAll', enabled: true }
    ])
    expect(guest.focus).toHaveBeenCalled()
    menu({ selectionText: 'chosen words' })
    expect(f.editMenus.at(-1)).toEqual([{ role: 'copy', enabled: true }])
    menu({ selectionText: '   ', linkURL: `${ORIGIN}/x` })
    expect(f.editMenus).toHaveLength(2)

    f.switchAccount()
    menu({ isEditable: true })
    expect(f.editMenus).toHaveLength(2)
  })
})

describe('presentation inputs', () => {
  it('maps only known locales and plain hex grounds', () => {
    expect(appViewAcceptLanguages('zh-hant')).toBe('zh-TW,zh-Hant,zh,en')
    expect(appViewAcceptLanguages('toString')).toBeNull()
    expect(appViewAcceptLanguages(undefined)).toBeNull()
    expect(appViewBackground('#0a0B0c')).toBe('#0a0B0c')
    expect(appViewBackground('#fff')).toBeNull()
    expect(appViewBackground('red')).toBeNull()
  })

  it('builds the edit menu from the context alone', () => {
    expect(appViewEditMenu({ isEditable: true }).map(item => item.role)).toEqual(['cut', 'copy', 'paste', 'selectAll'])
    expect(appViewEditMenu({ selectionText: 'x' })).toEqual([{ role: 'copy', enabled: true }])
    expect(appViewEditMenu({})).toEqual([])
    expect(appViewEditMenu(undefined)).toEqual([])
  })
})
