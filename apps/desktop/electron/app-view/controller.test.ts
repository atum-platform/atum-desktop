import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it, type Mock, vi } from 'vitest'

import type { AppViewPanelContext, AppViewState } from '../../shared/app-view/ipc'
import { type AppLaunchIssue, type AppManifestResponse, AppSurfaceError, type BotPanelStatus } from '../../shared/app-view/protocol'

import {
  appViewAcceptLanguages,
  appViewBackground,
  type AppViewControllerDeps,
  appViewEditMenu,
  type AppViewEditMenuCommand,
  type AppViewWebPreferences,
  createAppViewController,
  type GuestContentsLike,
  type SessionLike
} from './controller'
import { appViewTelemetryLogLine, type AppViewTelemetryRecord } from './telemetry'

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
  focused: boolean
  history: { back: boolean; forward: boolean; goBack: Mock<() => void>; goForward: Mock<() => void> }
  cut: Mock<() => void>
  copy: Mock<() => void>
  paste: Mock<() => void>
  selectAll: Mock<() => void>
}

type HeaderListener = (
  details: { url: string; requestHeaders: Record<string, string> },
  callback: (response: { requestHeaders?: Record<string, string> }) => void
) => void

function fixture(
  options: { manifest?: () => AppManifestResponse } & Pick<Partial<AppViewControllerDeps>, 'panelContext' | 'panelPreload' | 'zoomFactor'> = {}
) {
  const { manifest: declared = manifest, ...panelDeps } = options
  let account = { accountKey: 'a'.repeat(64), generation: 1 }
  const guests: Guest[] = []
  const views: Array<{ setBackgroundColor: Mock<(color: string) => void>; setBorderRadius: Mock<(radius: number) => void> }> = []
  const states: AppViewState[] = []
  const attached = new Set<unknown>()
  const launches: string[] = []
  const sessions = new Map<string, SessionLike & { headerListener?: HeaderListener }>()
  const editMenus: AppViewEditMenuCommand[][] = []
  const menuHandles: Array<{ close: Mock<() => void>; onClosed: () => void }> = []
  const returned = vi.fn()
  const hostFocus = vi.fn()
  const host = { focused: true }
  /** Manifest reads park here when `holdManifests` is set, so a test can interleave opens. */
  const heldManifests: Array<() => void> = []
  let holdManifests = false

  const preferences: AppViewWebPreferences[] = []
  /** Reads of the manifest, so a test can tell a refresh from a cached answer. */
  const reads = { manifest: 0 }

  const controller = createAppViewController({
    ...panelDeps,
    account: () => account,
    knownAppIds: ['partner'],
    surfaces: () => ({
      manifest: async () => {
        reads.manifest += 1

        if (holdManifests) {
          await new Promise<void>(resolve => heldManifests.push(resolve))
        }

        return declared()
      },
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
    showEditMenu: (items, onClosed) => {
      editMenus.push(items)
      const handle = { close: vi.fn<() => void>(), onClosed }
      menuHandles.push(handle)

      return handle
    },
    onReturnToHost: returned,
    hostWindow: () => ({
      isDestroyed: () => false,
      isFocused: () => host.focused,
      getContentBounds: () => ({ width: 1200, height: 800 }),
      contentView: {
        addChildView: view => attached.add(view),
        removeChildView: view => attached.delete(view)
      },
      webContents: { id: 1, send: (_channel, value) => states.push(value as AppViewState), focus: hostFocus },
      once: () => {}
    }),
    createView: options => {
      preferences.push(options)
      const events = new EventEmitter()
      let destroyed = false

      const guest: Guest = {
        id: guests.length + 100,
        events,
        url: '',
        loaded: [],
        reloads: 0,
        focused: true,
        cut: vi.fn<() => void>(),
        copy: vi.fn<() => void>(),
        paste: vi.fn<() => void>(),
        selectAll: vi.fn<() => void>(),
        isFocused: () => guest.focused,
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
          events.emit('did-start-navigation', {}, url, false, true)
        },
        reload: () => {
          guest.reloads += 1
          events.emit('did-start-navigation', {}, guest.url || `${ORIGIN}/home`, false, true)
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
      const view = { webContents: guest, setBounds: () => {}, setVisible: () => {}, setBackgroundColor: vi.fn<(color: string) => void>(), setBorderRadius: vi.fn<(radius: number) => void>() }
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
          webRequest: {
            onBeforeRequest: () => {},
            onHeadersReceived: () => {},
            onBeforeSendHeaders: (_filter, listener) => {
              sessions.get(partition)!.headerListener = listener
            }
          },
          setPermissionCheckHandler: () => {},
          setPermissionRequestHandler: () => {},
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
    reads,
    preferences,
    states,
    launches,
    sessions,
    editMenus,
    menuHandles,
    guests,
    views,
    host,
    holdManifests: (value: boolean) => {
      holdManifests = value
    },
    releaseManifests: () => {
      for (const release of heldManifests.splice(0)) {
        release()
      }
    },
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
    // `dom-ready` fires before a client-rendered page paints: still hidden (Sol R1 P1 #6b).
    guest.events.emit('dom-ready')
    expect(f.attached.has(view)).toBe(false)
    guest.events.emit('did-finish-load')
    expect(f.attached.has(view)).toBe(true)
  })

  it('stays hidden when the view is detached, fails, or loses its account before its main frame loads', async () => {
    const detached = fixture()
    const one = await detached.openShown()
    one.guest.events.emit('dom-ready')
    detached.controller.setVisibility({ viewId: one.viewId, visible: false, overlayActive: false })
    one.guest.events.emit('did-finish-load')
    expect(detached.attached.has(one.view)).toBe(false)

    const failed = fixture()
    const two = await failed.openShown()
    two.guest.events.emit('dom-ready')
    two.guest.events.emit('did-fail-load', {}, -105, 'failed', `${ORIGIN}/home`, true)
    two.guest.events.emit('did-finish-load')
    expect(failed.attached.has(two.view)).toBe(false)

    const switched = fixture()
    const three = await switched.openShown()
    three.guest.events.emit('dom-ready')
    switched.switchAccount()
    three.guest.events.emit('did-finish-load')
    expect(switched.attached.has(three.view)).toBe(false)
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

  it('leaves Escape and ⌘/Ctrl+1–9 to the page and keeps only the host chord (Sol R1 P1 #3)', async () => {
    const f = fixture()
    const { guest } = await f.openShown()
    const key = (input: Record<string, unknown>) => {
      const event = { preventDefault: vi.fn() }
      guest.events.emit('before-input-event', event, { type: 'keyDown', ...input })

      return event.preventDefault
    }

    const statesBefore = f.states.length
    expect(key({ key: 'Escape' })).not.toHaveBeenCalled()

    // A guest field or dialog owns its digits: nothing is cancelled, the host never takes focus.
    for (const digit of ['1', '2', '9']) {
      expect(key({ key: digit, meta: true })).not.toHaveBeenCalled()
      expect(key({ key: digit, control: true })).not.toHaveBeenCalled()
    }

    expect(f.hostFocus).not.toHaveBeenCalled()
    expect(f.states).toHaveLength(statesBefore)
    expect(key({ key: 'H', meta: true, shift: true })).toHaveBeenCalledOnce()
    expect(f.hostFocus).toHaveBeenCalledOnce()
    expect(f.returned).toHaveBeenCalledOnce()
  })

  it("sends a supported Atum locale as Accept-Language on the app's own origin only (Sol R1 P2 #1)", async () => {
    const f = fixture()

    await f.openShown({ locale: 'vi' })
    const session = [...f.sessions.values()][0]!

    const send = (url: string, requestHeaders: Record<string, string> = { 'accept-language': 'en-US' }) => {
      let out: Record<string, string> | undefined
      session.headerListener!({ url, requestHeaders }, response => {
        out = response.requestHeaders
      })

      return out
    }

    expect(send(`${ORIGIN}/api/data`)).toEqual({ 'Accept-Language': 'vi-VN,vi,en' })
    // Third parties and look-alike hosts keep their headers untouched.
    expect(send('https://tracker.example/pixel')).toEqual({ 'accept-language': 'en-US' })
    expect(send('https://partner.example.evil.test/x')).toEqual({ 'accept-language': 'en-US' })

    // An unknown locale never replaces the mapped one, and never reaches a header verbatim.
    await f.controller.open({ app: 'partner', route_id: 'home', locale: 'xx-evil\r\nX-Injected: 1', start_param: 'other' })
    await f.settle()
    expect(send(`${ORIGIN}/api/data`)).toEqual({ 'Accept-Language': 'vi-VN,vi,en' })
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
    expect(f.editMenus.at(-1)!.map(({ role, enabled }) => ({ role, enabled }))).toEqual([
      { role: 'cut', enabled: false },
      { role: 'copy', enabled: false },
      { role: 'paste', enabled: true },
      { role: 'selectAll', enabled: true }
    ])
    expect(guest.focus).toHaveBeenCalled()
    menu({ selectionText: 'chosen words' })
    expect(f.editMenus.at(-1)!.map(({ role, enabled }) => ({ role, enabled }))).toEqual([{ role: 'copy', enabled: true }])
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

describe('explicit retry is a distinct opening (Sol R1 P1 #1)', () => {
  it('a fresh open while the first is still pending never hands both callers the same view', async () => {
    const f = fixture()
    f.holdManifests(true)
    const first = f.controller.open({ app: 'partner', route_id: 'home', panelNavigation: true })
    await f.settle()
    const retry = f.controller.open({ app: 'partner', route_id: 'home', panelNavigation: true, fresh: true })
    await f.settle()
    f.releaseManifests()

    const [stale, adopted] = await Promise.allSettled([first, retry])
    expect(stale).toMatchObject({ status: 'rejected', reason: new Error('app_view_superseded') })
    expect(adopted.status).toBe('fulfilled')
    const { viewId } = (adopted as PromiseFulfilledResult<{ viewId: string }>).value
    // Only the retry created a view: the superseded opening has no id a stale callback could close.
    expect(f.guests).toHaveLength(1)
    expect(f.guests[0]!.isDestroyed()).toBe(false)
    expect(f.controller.states()).toEqual([{ viewId, status: 'launching' }])
  })

  it('a plain open still joins the pending one', async () => {
    const f = fixture()
    f.holdManifests(true)
    const first = f.controller.open({ app: 'partner', route_id: 'home' })
    const second = f.controller.open({ app: 'partner', route_id: 'home' })
    await f.settle()
    f.releaseManifests()
    expect((await first).viewId).toBe((await second).viewId)
    expect(f.guests).toHaveLength(1)
  })

  it('a fresh open replaces a live view with a new id instead of returning it', async () => {
    const f = fixture()
    const { viewId: old, guest } = await f.openShown()
    const { viewId } = await f.controller.open({ app: 'partner', route_id: 'home', panelNavigation: true, fresh: true })
    await f.settle()
    expect(viewId).not.toBe(old)
    expect(guest.isDestroyed()).toBe(true)
    expect(f.guests.at(-1)!.isDestroyed()).toBe(false)
    expect(f.controller.states().map(state => state.viewId)).toEqual([viewId])
  })
})

describe('reload never replays a signed launch (Sol R1 P1 #2)', () => {
  it.each([
    [`${LAUNCH_PATH}/?code=1`, 'the launch path with a trailing slash'],
    ['/callback?code=abc', 'a callback path carrying a code'],
    ['/home?state=xyz', 'any sign-in parameter'],
    [`${LAUNCH_PATH}/`, 'the launch path with a trailing slash and no query']
  ])('launches afresh from %s (%s)', async path => {
    const f = fixture()
    const { viewId, guest } = await f.openShown()

    f.ready(guest, path)
    await f.controller.reload(viewId)
    await f.settle()
    expect(guest.reloads).toBe(0)
    expect(f.launches).toHaveLength(2)
  })

  it('still reloads an ordinary app page with an innocuous query in place', async () => {
    const f = fixture()
    const { viewId, guest } = await f.openShown()

    f.ready(guest, '/home/detail?tab=2')
    await f.controller.reload(viewId)
    expect(guest.reloads).toBe(1)
    expect(f.launches).toHaveLength(1)
  })
})

describe('native edit menu lifetime (Sol R1 P1 #7)', () => {
  const raise = (guest: { events: EventEmitter }, params: Record<string, unknown> = { isEditable: true }) =>
    guest.events.emit('context-menu', { preventDefault: () => {} }, params)

  it('refuses the menu when focus is declined, by the window or by the guest', async () => {
    const f = fixture()
    const { guest } = await f.openShown()
    f.ready(guest)

    f.host.focused = false
    raise(guest)
    expect(f.editMenus).toHaveLength(0)
    expect(guest.focus).not.toHaveBeenCalled()

    f.host.focused = true
    guest.focused = false
    raise(guest)
    expect(f.editMenus).toHaveLength(0)

    guest.focused = true
    raise(guest)
    expect(f.editMenus).toHaveLength(1)
  })

  it('refuses the menu over a detached view', async () => {
    const f = fixture()
    const { viewId, guest } = await f.openShown()
    f.ready(guest)
    f.controller.setVisibility({ viewId, visible: false, overlayActive: false })
    raise(guest)
    expect(f.editMenus).toHaveLength(0)
  })

  it('runs each command on the originating guest only while it is live', async () => {
    const f = fixture()
    const { viewId, guest } = await f.openShown()
    f.ready(guest)
    raise(guest)
    const items = f.editMenus.at(-1)!
    items.find(item => item.role === 'paste')!.run()
    expect(guest.paste).toHaveBeenCalledOnce()

    // Detached while the menu is open: dismissed synchronously, and a late click is a no-op.
    f.controller.setVisibility({ viewId, visible: false, overlayActive: false })
    expect(f.menuHandles.at(-1)!.close).toHaveBeenCalledOnce()

    for (const item of items) {
      item.run()
    }

    expect(guest.cut).not.toHaveBeenCalled()
    expect(guest.paste).toHaveBeenCalledOnce()
    expect(guest.selectAll).not.toHaveBeenCalled()
    expect(f.hostFocus).not.toHaveBeenCalled()
  })

  it('dismisses the menu synchronously when its view closes or its account is revoked', async () => {
    const closing = fixture()
    const one = await closing.openShown()
    closing.ready(one.guest)
    raise(one.guest)
    const closed = closing.controller.close(one.viewId)
    expect(closing.menuHandles.at(-1)!.close).toHaveBeenCalledOnce()
    await closed
    closing.editMenus.at(-1)!.find(item => item.role === 'cut')!.run()
    expect(one.guest.cut).not.toHaveBeenCalled()

    const revoked = fixture()
    const two = await revoked.openShown()
    revoked.ready(two.guest)
    raise(two.guest)
    const revocation = revoked.controller.revokeAccount({ accountKey: 'a'.repeat(64), generation: 1 })
    expect(revoked.menuHandles.at(-1)!.close).toHaveBeenCalledOnce()
    await revocation
    revoked.editMenus.at(-1)!.find(item => item.role === 'paste')!.run()
    expect(two.guest.paste).not.toHaveBeenCalled()
  })

  it('forgets a menu the person dismissed, so a later detach closes nothing stale', async () => {
    const f = fixture()
    const { viewId, guest } = await f.openShown()
    f.ready(guest)
    raise(guest)
    f.menuHandles.at(-1)!.onClosed()
    f.controller.setVisibility({ viewId, visible: false, overlayActive: false })
    expect(f.menuHandles.at(-1)!.close).not.toHaveBeenCalled()
  })
})

describe('A4-S2D one-view container reuse, authority teardown, continuation guards and telemetry', () => {
  type HeadersListener = (
    details: {
      url: string
      resourceType: string
      statusCode: number
      responseHeaders?: Record<string, string[] | string>
      webContentsId?: number
    },
    callback: (response: { cancel?: boolean }) => void
  ) => void

  function s2dFixture(options: {
    delayClose?: boolean
    failClear?: boolean
    guestRssKb?: number
    launchProfile?: 'atum.app-launch/1' | 'atum.app-launch/2'
    linkState?: 'never_linked' | 'linked' | 'unlinked'
    openRouteWithoutSession?: (app: string, routeId: string) => boolean
    panelLink?: (app: string, begin: boolean) => Promise<BotPanelStatus | null>
    onBindingChanged?: (app: string) => Promise<void> | void
    indexedHistory?: { enableClear?: boolean }
  } = {}) {
    let clock = 1_000
    let account = { accountKey: 'a'.repeat(64), generation: 1 }
    let manifestVersion = 'v1'
    let manifestOrigins: Array<{ origin: string; kinds: Array<'connect'> }> = []
    let launchCounter = 0
    let manifestOverride: (() => Promise<AppManifestResponse>) | null = null
    let launchOverride: ((app: string, routeId: string) => Promise<AppLaunchIssue>) | null = null
    let sleepOverride: ((ms: number) => Promise<void>) | null = null

    type IndexedGuest = Guest & {
      stop: Mock<() => void>
      pid: number
      finishClose: () => void
      holdNextStart?: boolean
      historyEntries: string[]
      historyIndex: number
      historyClear: Mock<() => void>
      pushHistory: (url: string) => void
    }

    const guests: IndexedGuest[] = []
    const views: Array<{
      setBackgroundColor: Mock<(color: string) => void>
      setBorderRadius: Mock<(radius: number) => void>
      setVisible: Mock<(v: boolean) => void>
    }> = []
    const states: AppViewState[] = []
    const attached = new Set<unknown>()
    const launches: Array<{ app: string; routeId: string; code: number }> = []
    const externals: string[] = []
    const telemetry: AppViewTelemetryRecord[] = []
    const editMenus: AppViewEditMenuCommand[][] = []
    const menuHandles: Array<{ close: Mock<() => void>; onClosed: () => void }> = []
    const headersListeners = new Map<string, HeadersListener>()
    const sessions = new Map<
      string,
      SessionLike & {
        clearStorageData: Mock<() => Promise<void>>
        clearCache: Mock<() => Promise<void>>
      }
    >()

    const buildManifest = (): AppManifestResponse =>
      ({
        web_origin: ORIGIN,
        network_origins: manifestOrigins,
        manifest: {
          profile: 'atum.remote-app-manifest/1',
          manifest_version: '1.0.0',
          app: {
            id: 'app-demo-id',
            slug: 'demo',
            app_version_id: manifestVersion,
            name: { vi: 'Demo', en: 'Demo' },
            verified: true,
            availability: 'available'
          },
          link: { mode: 'external_account', state: options.linkState ?? 'linked' },
          launch: { profile: options.launchProfile ?? 'atum.app-launch/2', path: LAUNCH_PATH },
          routes: [
            { id: 'home', label: { vi: 'Home', en: 'Home' }, icon: 'house', path: '/home', placements: ['menu'], session: 'required' },
            { id: 'shop', label: { vi: 'Shop', en: 'Shop' }, icon: 'wallet', path: '/shop', placements: ['menu'], session: 'required' },
            { id: 'public', label: { vi: 'Public', en: 'Public' }, icon: 'globe', path: '/public', placements: ['menu'], session: 'none' }
          ]
        }
      }) as AppManifestResponse

    const controller = createAppViewController({
      account: () => account,
      knownAppIds: ['demo', 'alpha'],
      now: () => clock,
      sleep: ms => (sleepOverride ? sleepOverride(ms) : Promise.resolve()),
      onTelemetry: record => telemetry.push(record),
      guestMemoryKb: pid => (pid > 0 ? (options.guestRssKb ?? 65_536) : undefined),
      openRouteWithoutSession: options.openRouteWithoutSession,
      onBindingChanged: options.onBindingChanged,
      surfaces: () => ({
        manifest: async () => {
          clock += 10

          return manifestOverride ? manifestOverride() : buildManifest()
        },
        launch: async (app, routeId) => {
          clock += 25

          if (launchOverride) {
            return launchOverride(app, routeId)
          }

          launchCounter += 1
          launches.push({ app, routeId, code: launchCounter })

          return { launchUrl: `${ORIGIN}${LAUNCH_PATH}?code=${launchCounter}`, expiresAt: clock + 60_000 }
        },
        ...(options.panelLink ? { panelLink: options.panelLink } : {})
      }),
      userDataPath: '/disposable',
      readDirectory: async () => null,
      openExternal: async url => {
        externals.push(url)
      },
      ipcMain: { handle: () => {}, removeHandler: () => {} },
      createEgress: () => ({ ready: Promise.resolve(), close: () => {} }),
      showEditMenu: (items, onClosed) => {
        editMenus.push(items)
        const handle = { close: vi.fn<() => void>(), onClosed }
        menuHandles.push(handle)

        return handle
      },
      hostWindow: () => ({
        isDestroyed: () => false,
        isFocused: () => true,
        getContentBounds: () => ({ width: 1200, height: 800 }),
        contentView: {
          addChildView: view => attached.add(view),
          removeChildView: view => attached.delete(view)
        },
        webContents: { id: 1, send: (_channel, value) => states.push(value as AppViewState) },
        once: () => {}
      }),
      createView: () => {
        const events = new EventEmitter()
        let destroyed = false
        const pid = 4000 + guests.length

        const finishClose = () => {
          if (!destroyed) {
            destroyed = true
            events.emit('destroyed')
          }
        }

        const historyClear = vi.fn<() => void>(() => {
          if (guest.historyEntries.length > 0 && guest.historyIndex >= 0) {
            guest.historyEntries = [guest.historyEntries[guest.historyIndex]!]
            guest.historyIndex = 0
          } else {
            guest.historyEntries = []
            guest.historyIndex = -1
          }
        })

        const guest: IndexedGuest = {
          id: guests.length + 200,
          pid,
          events,
          url: '',
          loaded: [],
          reloads: 0,
          focused: true,
          stop: vi.fn<() => void>(),
          finishClose,
          historyEntries: [],
          historyIndex: -1,
          historyClear,
          pushHistory: (url: string) => {
            guest.historyEntries = guest.historyEntries.slice(0, guest.historyIndex + 1)
            guest.historyEntries.push(url)
            guest.historyIndex = guest.historyEntries.length - 1
            guest.url = url
          },
          cut: vi.fn<() => void>(),
          copy: vi.fn<() => void>(),
          paste: vi.fn<() => void>(),
          selectAll: vi.fn<() => void>(),
          isFocused: () => guest.focused,
          getOSProcessId: () => pid,
          history: { back: false, forward: false, goBack: vi.fn<() => void>(), goForward: vi.fn<() => void>() },
          getURL: () => guest.url,
          navigationHistory: options.indexedHistory
            ? {
                canGoBack: () => guest.historyIndex > 0,
                goBack: () => {
                  guest.history.goBack()

                  if (guest.historyIndex > 0) {
                    guest.historyIndex -= 1
                    guest.url = guest.historyEntries[guest.historyIndex]!
                  }
                },
                canGoForward: () => guest.historyIndex >= 0 && guest.historyIndex < guest.historyEntries.length - 1,
                goForward: () => {
                  guest.history.goForward()

                  if (guest.historyIndex < guest.historyEntries.length - 1) {
                    guest.historyIndex += 1
                    guest.url = guest.historyEntries[guest.historyIndex]!
                  }
                },
                ...(options.indexedHistory.enableClear === false ? {} : { clear: historyClear }),
                getActiveIndex: () => guest.historyIndex,
                getEntryAtIndex: index =>
                  index >= 0 && index < guest.historyEntries.length ? { url: guest.historyEntries[index]! } : null
              }
            : {
                canGoBack: () => guest.history.back,
                goBack: () => guest.history.goBack(),
                canGoForward: () => guest.history.forward,
                goForward: () => guest.history.goForward()
              },
          isDestroyed: () => destroyed,
          loadURL: async url => {
            guest.loaded.push(url)

            if (!guest.holdNextStart) {
              events.emit('did-start-navigation', {}, url, false, true)
            }
          },
          reload: () => {
            guest.reloads += 1

            if (!guest.holdNextStart) {
              events.emit('did-start-navigation', {}, guest.url || `${ORIGIN}/home`, false, true)
            }
          },
          close: () => {
            if (!options.delayClose) {
              finishClose()
            }
          },
          focus: vi.fn(),
          setWebRTCIPHandlingPolicy: () => {},
          on: events.on.bind(events),
          once: events.once.bind(events),
          setWindowOpenHandler: () => {}
        }

        guests.push(guest)

        const view = {
          webContents: guest,
          setBounds: () => {},
          setVisible: vi.fn<(v: boolean) => void>(),
          setBackgroundColor: vi.fn<(color: string) => void>(),
          setBorderRadius: vi.fn<(radius: number) => void>()
        }

        views.push(view)

        return view
      },
      sessionFromPartition: partition => {
        if (!sessions.has(partition)) {
          sessions.set(partition, {
            setProxy: async () => {},
            resolveProxy: async () => '',
            closeAllConnections: async () => {},
            clearStorageData: vi.fn(async () => {
              if (options.failClear) {
                throw new Error('disk_busy')
              }
            }),
            clearCache: vi.fn(async () => {}),
            webRequest: {
              onBeforeRequest: () => {},
              onHeadersReceived: (_filter, listener) => {
                headersListeners.set(partition, listener)
              }
            },
            setPermissionCheckHandler: () => {},
            setPermissionRequestHandler: () => {},
            on: () => {}
          })
        }

        return sessions.get(partition)!
      }
    })

    const settle = () => new Promise(resolve => setTimeout(resolve, 0))

    const openAndPaint = async (routeId = 'home', extra: Record<string, unknown> = {}) => {
      const { viewId } = await controller.open({ app: 'demo', route_id: routeId, panelNavigation: true, ...extra })
      await settle()
      controller.setVisibility({ viewId, visible: true, overlayActive: false })
      controller.setBounds({ viewId, bounds: { x: 600, y: 60, width: 500, height: 600 } })
      clock += 40
      const guest = guests.at(-1)!
      guest.url = `${ORIGIN}/${routeId}`
      guest.events.emit('did-finish-load')

      return { viewId, guest, view: views.at(-1)! }
    }

    return {
      controller,
      guests,
      views,
      states,
      attached,
      launches,
      externals,
      telemetry,
      editMenus,
      menuHandles,
      headersListeners,
      sessions,
      buildManifest,
      advanceClock: (ms: number) => {
        clock += ms
      },
      setAccount: (next: { accountKey: string; generation: number }) => {
        account = next
      },
      setManifestVersion: (version: string) => {
        manifestVersion = version
      },
      setManifestOrigins: (origins: Array<{ origin: string; kinds: Array<'connect'> }>) => {
        manifestOrigins = origins
      },
      setManifestOverride: (fn: (() => Promise<AppManifestResponse>) | null) => {
        manifestOverride = fn
      },
      setLaunchOverride: (fn: ((app: string, routeId: string) => Promise<AppLaunchIssue>) | null) => {
        launchOverride = fn
      },
      setSleepOverride: (fn: ((ms: number) => Promise<void>) | null) => {
        sleepOverride = fn
      },
      settle,
      openAndPaint
    }
  }

  it('reuses 1 visible view per {account, generation, app} across route switches, start_param CTAs, and same-route reopen with fresh signed launches (T1 & T10)', async () => {
    const f = s2dFixture()
    const { viewId, guest, view } = await f.openAndPaint('home')

    expect(f.guests).toHaveLength(1)
    expect(f.attached.has(view)).toBe(true)
    expect(f.launches).toEqual([{ app: 'demo', routeId: 'home', code: 1 }])

    // Route switch: reuses the SAME viewId and WebContentsView, synchronously hides, and mints a fresh signed launch.
    const switched = await f.controller.open({ app: 'demo', route_id: 'shop', panelNavigation: true, start_param: 'cta_9' })
    expect(switched.viewId).toBe(viewId)
    expect(f.guests).toHaveLength(1)
    expect(guest.stop).toHaveBeenCalledTimes(1)
    // Synchronously hidden/detached while launching so route A pixels never show underneath.
    expect(f.attached.has(view)).toBe(false)

    await f.settle()
    expect(f.launches).toEqual([
      { app: 'demo', routeId: 'home', code: 1 },
      { app: 'demo', routeId: 'shop', code: 2 }
    ])
    expect(guest.loaded.at(-1)).toBe(`${ORIGIN}${LAUNCH_PATH}?code=2#atum_start_param=cta_9`)
    // Still hidden until the new navigation's did-finish-load paints.
    expect(f.attached.has(view)).toBe(false)

    guest.url = `${ORIGIN}/shop`
    guest.events.emit('did-navigate', {}, `${ORIGIN}/shop`)
    guest.events.emit('did-finish-load')
    expect(f.attached.has(view)).toBe(true)

    // Same-route reopen WITHOUT start_param: still reuses container, executes a fresh signed launch, and NEVER leaks prior start_param.
    const reopened = await f.controller.open({ app: 'demo', route_id: 'shop', panelNavigation: true })
    expect(reopened.viewId).toBe(viewId)
    expect(f.guests).toHaveLength(1)
    expect(f.attached.has(view)).toBe(false)
    await f.settle()
    expect(f.launches).toHaveLength(3)
    expect(guest.loaded.at(-1)).toBe(`${ORIGIN}${LAUNCH_PATH}?code=3`)
    expect(guest.loaded.at(-1)).not.toContain('cta_9')

    // Closing destroys immediately: strictly 0 parked views.
    await f.controller.close(viewId)
    expect(guest.isDestroyed()).toBe(true)
    expect(f.controller.states()).toEqual([])
  })

  it('destroys and hides the view immediately on networkPolicyFingerprint mismatch without overwriting app_unavailable', async () => {
    const f = s2dFixture()
    const { viewId, guest, view } = await f.openAndPaint('home')
    expect(f.attached.has(view)).toBe(true)

    // Manifest version changes underneath the live view.
    f.setManifestVersion('v2')
    f.states.length = 0
    await f.controller.open({ app: 'demo', route_id: 'shop', panelNavigation: true })
    await f.settle()

    // Renderer gets typed app_unavailable and is NOT overwritten by a trailing destroyed state.
    expect(f.states.filter(s => s.viewId === viewId)).toEqual([
      { viewId, status: 'launching' },
      { viewId, status: 'error', error: 'app_unavailable' }
    ])
    expect(f.attached.has(view)).toBe(false)
    expect(guest.isDestroyed()).toBe(true)
    expect(f.controller.states()).toEqual([])
    expect(f.telemetry.at(-1)).toMatchObject({ event: 'teardown', outcome: 'policy_mismatch' })

    // Next open cold-creates a fresh WebContentsView under the new policy.
    const fresh = await f.controller.open({ app: 'demo', route_id: 'shop', panelNavigation: true })
    await f.settle()
    expect(fresh.viewId).not.toBe(viewId)
    expect(f.guests).toHaveLength(2)
    expect(f.guests[1]!.isDestroyed()).toBe(false)
  })

  it('destroys and hides a crashed view on render-process-gone without overwriting load_failed, so Retry cold-creates cleanly', async () => {
    const f = s2dFixture()
    const { viewId, guest, view } = await f.openAndPaint('home')
    f.advanceClock(2_500)
    f.states.length = 0

    guest.events.emit('render-process-gone')
    await f.settle()

    expect(f.states.filter(s => s.viewId === viewId)).toEqual([{ viewId, status: 'error', error: 'load_failed' }])
    expect(f.attached.has(view)).toBe(false)
    expect(guest.isDestroyed()).toBe(true)
    expect(f.controller.states()).toEqual([])
    expect(f.telemetry.at(-1)).toMatchObject({ event: 'crash', outcome: 'crashed', idleMs: 2_500, guestRssKb: 65_536 })

    // Reopening cold-creates a clean guest instead of trying to navigate the crashed renderer.
    const recovered = await f.controller.open({ app: 'demo', route_id: 'home', panelNavigation: true })
    await f.settle()
    expect(recovered.viewId).not.toBe(viewId)
    expect(f.guests).toHaveLength(2)
    expect(f.guests[1]!.loaded).toHaveLength(1)
  })

  it('synchronously hides and detaches views on revokeAccount BEFORE async teardown and cancels matching openings while preserving poison', async () => {
    const f = s2dFixture({ delayClose: true, failClear: true })
    const { guest, view } = await f.openAndPaint('home')
    expect(f.attached.has(view)).toBe(true)

    // Start a pending opening on another app in generation 1 as well.
    let releaseManifest!: () => void
    f.setManifestOverride(
      () =>
        new Promise<AppManifestResponse>(resolve => {
          releaseManifest = () => resolve({
            ...f.buildManifest(),
            manifest: {
              ...f.buildManifest().manifest,
              app: { ...f.buildManifest().manifest.app, slug: 'alpha' }
            }
          } as AppManifestResponse)
        })
    )
    const pendingAlpha = f.controller.open({ app: 'alpha', route_id: 'home' })
    await f.settle()

    const revocation = f.controller.revokeAccount({ accountKey: 'a'.repeat(64), generation: 2 })
    // Synchronously detached & hidden BEFORE guest close/clearPartition resolves!
    expect(f.attached.has(view)).toBe(false)
    expect(view.setVisible).toHaveBeenCalledWith(false)

    guest.finishClose()
    releaseManifest()
    await expect(pendingAlpha).rejects.toThrow('account_unavailable')
    await expect(revocation).rejects.toThrow('disk_busy')

    // Account stays poisoned after failed clear.
    await expect(f.controller.open({ app: 'demo', route_id: 'home' })).rejects.toThrow('account_unavailable')
  })

  it('revokeApp matches new {accountKey, generation, app} key for generation <= generation across records and openings and hides synchronously', async () => {
    const f = s2dFixture({ delayClose: true })
    const { guest, view } = await f.openAndPaint('home')
    expect(f.attached.has(view)).toBe(true)

    // Advance generation to 2 and start a pending opening on alpha at generation 2, while demo record is generation 1.
    let releaseAlpha!: () => void
    f.setManifestOverride(
      () =>
        new Promise<AppManifestResponse>(resolve => {
          releaseAlpha = () => resolve(f.buildManifest())
        })
    )
    f.setAccount({ accountKey: 'a'.repeat(64), generation: 2 })
    const pendingGen2 = f.controller.open({ app: 'demo', route_id: 'home' })
    await f.settle()

    // Revoking generation 3 must tear down BOTH gen-1 record AND gen-2 in-flight opening for demo.
    const revoking = f.controller.revokeApp({ accountKey: 'a'.repeat(64), generation: 3, app: 'demo' })
    expect(f.attached.has(view)).toBe(false)
    expect(view.setVisible).toHaveBeenCalledWith(false)

    guest.finishClose()
    releaseAlpha()
    await expect(pendingGen2).rejects.toThrow('account_unavailable')
    await revoking
    expect(guest.isDestroyed()).toBe(true)
    expect(f.controller.states()).toEqual([])
  })

  it('does not wipe a replacement session when an older app revocation finishes closing its guest', async () => {
    const f = s2dFixture({ delayClose: true })
    const { guest } = await f.openAndPaint()
    const scope = { accountKey: 'a'.repeat(64), generation: 1, app: 'demo' }
    const session = f.sessions.get(`persist:atum-app-${scope.accountKey}-demo`)!

    // Keep the first close inside its grace period until finishClose emits destroyed.
    f.setSleepOverride(() => new Promise<void>(() => {}))
    const first = f.controller.revokeApp(scope)
    await f.controller.revokeApp(scope)
    expect(session.clearStorageData).toHaveBeenCalledTimes(1)

    f.setAccount({ accountKey: scope.accountKey, generation: 2 })
    await f.openAndPaint()
    guest.finishClose()
    await first

    expect(session.clearStorageData).toHaveBeenCalledTimes(1)
    expect(session.clearCache).toHaveBeenCalledTimes(1)
  })

  it('ignores stale route A launch, did-finish-load, did-fail-load, did-navigate, and landing headers after route B starts on the reused view', async () => {
    const f = s2dFixture()
    const { viewId, guest, view } = await f.openAndPaint('home')

    // Hold route A's launch, then request route B on the reused container.
    const pendingLaunches = new Map<string, (issue: AppLaunchIssue) => void>()
    f.setLaunchOverride(
      (_app, routeId) =>
        new Promise<AppLaunchIssue>(resolve => {
          pendingLaunches.set(routeId, resolve)
        })
    )

    await f.controller.open({ app: 'demo', route_id: 'home', panelNavigation: true })
    await f.settle()
    expect(pendingLaunches.has('home')).toBe(true)

    // Switch to route B while route A's launch is still in flight.
    f.states.length = 0
    await f.controller.open({ app: 'demo', route_id: 'shop', panelNavigation: true })
    await f.settle()
    expect(pendingLaunches.has('shop')).toBe(true)

    // Stale events from route A arrive while route B is still awaiting launch (navigationBegun === false).
    guest.events.emit('did-navigate', {}, `${ORIGIN}/home`)
    guest.events.emit('did-finish-load')
    guest.events.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', `${ORIGIN}/home`, true)
    expect(f.attached.has(view)).toBe(false)
    expect(f.states).toEqual([{ viewId, status: 'launching' }])

    // Route A's launch resolves LATE: must be completely ignored (never calls loadURL!).
    const loadedBefore = guest.loaded.length
    pendingLaunches.get('home')!({ launchUrl: `${ORIGIN}${LAUNCH_PATH}?code=staleA`, expiresAt: 100_000 })
    await f.settle()
    expect(guest.loaded).toHaveLength(loadedBefore)
    expect(f.states).toEqual([{ viewId, status: 'launching' }])

    // Now route B's launch resolves and begins loading.
    const routeBLaunchUrl = `${ORIGIN}${LAUNCH_PATH}?code=freshB`
    pendingLaunches.get('shop')!({ launchUrl: routeBLaunchUrl, expiresAt: 100_000 })
    await f.settle()
    expect(guest.loaded.at(-1)).toBe(routeBLaunchUrl)

    // A stale landing header from route A's URL is ignored because expectedLanding + guard belong to route B.
    const partition = `persist:atum-app-${'a'.repeat(64)}-demo`
    const headerListener = f.headersListeners.get(partition)!
    headerListener(
      {
        url: `${ORIGIN}${LAUNCH_PATH}?code=staleA`,
        resourceType: 'mainFrame',
        statusCode: 401,
        responseHeaders: { 'atum-launch-error': ['launch_invalid'] },
        webContentsId: guest.id
      },
      () => {}
    )
    expect(f.states).toEqual([{ viewId, status: 'launching' }])

    // Route B finishes loading and paints!
    guest.url = `${ORIGIN}/shop`
    guest.events.emit('did-navigate', {}, `${ORIGIN}/shop`)
    guest.events.emit('did-finish-load')
    expect(f.attached.has(view)).toBe(true)
    expect(f.states.at(-1)).toEqual({ viewId, status: 'ready' })
  })

  it('ignores a stale retry sleep from route A after route B starts, and invalidates edit menus across route/document changes', async () => {
    const f = s2dFixture()
    const { guest } = await f.openAndPaint('home')

    // Open an edit menu on document 1, then navigate to document 2 via did-navigate: menu closes & command is no-op.
    guest.events.emit('context-menu', { preventDefault: () => {} }, { isEditable: true })
    expect(f.editMenus).toHaveLength(1)
    guest.events.emit('did-navigate', {}, `${ORIGIN}/home/sub`)
    expect(f.menuHandles.at(-1)!.close).toHaveBeenCalledOnce()
    f.editMenus.at(-1)!.find(item => item.role === 'paste')!.run()
    expect(guest.paste).not.toHaveBeenCalled()

    // Trigger retryable launch failure on route A and hold its retry sleep.
    let wakeRetry!: () => void
    let routeACalls = 0
    f.setSleepOverride(
      () =>
        new Promise<void>(resolve => {
          wakeRetry = resolve
        })
    )
    f.setLaunchOverride(async (_app, routeId) => {
      if (routeId === 'home') {
        routeACalls += 1
        throw new AppSurfaceError('temporarily_unavailable', 503, 500)
      }

      return { launchUrl: `${ORIGIN}${LAUNCH_PATH}?code=shop1`, expiresAt: 100_000 }
    })

    await f.controller.open({ app: 'demo', route_id: 'home', panelNavigation: true })
    await f.settle()
    expect(routeACalls).toBe(1)

    // Switch to route B while route A is sleeping for retry.
    await f.controller.open({ app: 'demo', route_id: 'shop', panelNavigation: true })
    await f.settle()
    expect(guest.loaded.at(-1)).toBe(`${ORIGIN}${LAUNCH_PATH}?code=shop1`)

    // Wake route A's stale retry sleep: must NOT relaunch route A!
    wakeRetry()
    await f.settle()
    expect(routeACalls).toBe(1)
  })

  it('records privacy-safe P0 telemetry across cold_create, reuse_navigate, reload_in_place, and teardown with zero identifiers', async () => {
    const f = s2dFixture({ guestRssKb: 81_920 })
    const { viewId, guest } = await f.openAndPaint('home')

    expect(f.telemetry.at(-1)).toMatchObject({
      rung: 'cold_create',
      event: 'open_complete',
      outcome: 'ready',
      manifestMs: 10,
      launchMs: 25,
      loadToPaintMs: 40,
      guestRssKb: 81_920
    })

    // Reuse navigate
    await f.controller.open({ app: 'demo', route_id: 'shop', panelNavigation: true, start_param: 'secret_cta' })
    await f.settle()
    f.advanceClock(30)
    guest.url = `${ORIGIN}/shop`
    guest.events.emit('did-navigate', {}, `${ORIGIN}/shop`)
    guest.events.emit('did-finish-load')
    expect(f.telemetry.at(-1)).toMatchObject({
      rung: 'reuse_navigate',
      event: 'open_complete',
      outcome: 'ready',
      manifestMs: 10,
      launchMs: 25,
      loadToPaintMs: 30,
      guestRssKb: 81_920
    })

    // Reload in place
    await f.controller.reload(viewId)
    f.advanceClock(15)
    guest.events.emit('did-navigate', {}, `${ORIGIN}/shop`)
    guest.events.emit('did-finish-load')
    expect(f.telemetry.at(-1)).toMatchObject({
      rung: 'reload_in_place',
      event: 'open_complete',
      outcome: 'ready',
      loadToPaintMs: 15,
      totalMs: 15,
      guestRssKb: 81_920
    })

    // Teardown after idle period
    f.advanceClock(5_000)
    await f.controller.close(viewId)
    expect(f.telemetry.at(-1)).toMatchObject({
      rung: 'reload_in_place',
      event: 'teardown',
      outcome: 'destroyed',
      idleMs: 5_000,
      guestRssKb: 81_920
    })

    // Strictly zero URLs, paths, query params, tokens, slugs, or IDs in any serialized telemetry or log line.
    const serialized = JSON.stringify(f.telemetry) + '\n' + f.telemetry.map(appViewTelemetryLogLine).join('\n')

    for (const forbidden of [ORIGIN, LAUNCH_PATH, 'secret_cta', 'demo', viewId, 'a'.repeat(16), 'code=']) {
      expect(serialized).not.toContain(forbidden)
    }
  })

  it('destroys the old WebContents, clears partition storage/cache, invalidates workspace cache, and cold-creates a clean view on observeLink binding confirmation (Sol R1 P1 #3)', async () => {
    let pollCount = 0
    const onBindingChanged = vi.fn()

    const f = s2dFixture({
      onBindingChanged,
      panelLink: async (_app, begin) => {
        if (begin) {
          return {
            profile: 'atum.bot-panel-status/1',
            attempt_id: 'attempt-1',
            state: 'pending',
            binding_revision: 1
          }
        }

        pollCount += 1

        return {
          profile: 'atum.bot-panel-status/1',
          attempt_id: 'attempt-1',
          state: 'linked',
          binding_revision: 2
        }
      }
    })

    // First launch fails with not_linked, triggering observeLink.
    let failFirst = true
    f.setLaunchOverride(async (_app, routeId) => {
      if (failFirst) {
        failFirst = false
        throw new AppSurfaceError('not_linked', 409)
      }

      f.launches.push({ app: 'demo', routeId, code: 99 })

      return { launchUrl: `${ORIGIN}${LAUNCH_PATH}?code=99`, expiresAt: 100_000 }
    })

    const { viewId } = await f.controller.open({ app: 'demo', route_id: 'home', panelNavigation: true })
    f.controller.setVisibility({ viewId, visible: true, overlayActive: false })
    f.controller.setBounds({ viewId, bounds: { x: 600, y: 60, width: 500, height: 600 }, borderRadius: 14 })

    // Wait for observeLink to complete full binding teardown, partition wipe, and cold recreate.
    await vi.waitFor(() => expect(f.guests).toHaveLength(2))
    await vi.waitFor(() => expect(f.guests[1]!.loaded).toHaveLength(1))

    expect(pollCount).toBe(1)
    expect(f.guests[0]!.isDestroyed()).toBe(true)
    expect(f.guests[1]!.isDestroyed()).toBe(false)
    expect(onBindingChanged).toHaveBeenCalledWith('demo')

    const partition = `persist:atum-app-${'a'.repeat(64)}-demo`
    const session = f.sessions.get(partition)!
    expect(session.clearStorageData).toHaveBeenCalledTimes(1)
    expect(session.clearCache).toHaveBeenCalledTimes(1)

    expect(f.launches).toEqual([{ app: 'demo', routeId: 'home', code: 99 }])
    expect(f.guests[1]!.loaded[0]).toBe(`${ORIGIN}${LAUNCH_PATH}?code=99`)

    // Painting the clean replacement view attaches it seamlessly under the same viewId.
    f.guests[1]!.url = `${ORIGIN}/home`
    f.guests[1]!.events.emit('did-finish-load')
    expect(f.attached.has(f.views[1]!)).toBe(true)
    // The replacement is a new native layer: it takes the card's corners too.
    expect(f.views[1]!.setBorderRadius).toHaveBeenCalledExactlyOnceWith(14)
    expect(f.states.at(-1)).toEqual({ viewId, status: 'ready' })
  })

  it('ignores late did-finish-load and did-fail-load from intent A after intent B called loadURL but before intent B emits did-start-navigation (Sol R1 P1 #4)', async () => {
    const f = s2dFixture()
    const { viewId, guest, view } = await f.openAndPaint('home')

    // Hold did-start-navigation on the reused view's next loadURL (intent B).
    guest.holdNextStart = true
    f.states.length = 0
    await f.controller.open({ app: 'demo', route_id: 'shop', panelNavigation: true })
    await f.settle()

    const routeBLaunchUrl = `${ORIGIN}${LAUNCH_PATH}?code=2`
    expect(guest.loaded.at(-1)).toBe(routeBLaunchUrl)
    // navigationBegun is now TRUE, awaitingLoadStart is TRUE!

    // Late events from intent A arrive before Chromium starts navigating intent B.
    guest.events.emit('did-start-navigation', {}, `${ORIGIN}/home/sub`, false, true)
    guest.events.emit('did-navigate', {}, `${ORIGIN}/home`)
    guest.events.emit('did-finish-load')
    guest.events.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', `${ORIGIN}/home`, true)

    // Intent B must NOT be completed, failed, attached, or have its expectedLanding cleared!
    expect(f.attached.has(view)).toBe(false)
    expect(f.states).toEqual([{ viewId, status: 'launching' }])

    // Now Chromium confirms intent B's navigation start.
    guest.events.emit('did-start-navigation', {}, routeBLaunchUrl, false, true)

    // A stale ERR_ABORTED (-3) from stopping intent A must not clear intent B's expectedLanding.
    guest.events.emit('did-fail-load', {}, -3, 'ERR_ABORTED', `${ORIGIN}/home`, true)
    expect(f.states).toEqual([{ viewId, status: 'launching' }])

    // Intent B's landing header correlation is STILL intact (proving late events did not clear expectedLanding)!
    const partition = `persist:atum-app-${'a'.repeat(64)}-demo`
    const headerListener = f.headersListeners.get(partition)!
    headerListener(
      {
        url: routeBLaunchUrl,
        resourceType: 'mainFrame',
        statusCode: 401,
        responseHeaders: { 'atum-launch-error': ['launch_invalid'] },
        webContentsId: guest.id
      },
      () => {}
    )
    expect(f.states.at(-1)).toEqual({ viewId, status: 'error', error: 'security_failure' })

    // Verify normal completion after matching did-start-navigation as well.
    guest.holdNextStart = true
    f.states.length = 0
    await f.controller.open({ app: 'demo', route_id: 'shop', panelNavigation: true })
    await f.settle()
    const routeBLaunchUrl2 = `${ORIGIN}${LAUNCH_PATH}?code=3`
    guest.events.emit('did-finish-load')
    expect(f.states).toEqual([{ viewId, status: 'launching' }])
    guest.events.emit('did-start-navigation', {}, routeBLaunchUrl2, false, true)

    // Sol R2 P1 #4: A late did-finish-load from route A arriving AFTER route B's
    // did-start-navigation but BEFORE route B commits (did-navigate) must NOT attach route A,
    // mark route B ready, or clear route B's expectedLanding correlation!
    guest.events.emit('did-finish-load')
    expect(f.attached.has(view)).toBe(false)
    expect(f.states).toEqual([{ viewId, status: 'launching' }])

    // Late did-fail-load from route A's URL while route B is provisional is also ignored.
    guest.events.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', `${ORIGIN}/home`, true)
    expect(f.states).toEqual([{ viewId, status: 'launching' }])

    // Route B's landing header correlation is STILL intact after A's late finish!
    headerListener(
      {
        url: routeBLaunchUrl2,
        resourceType: 'mainFrame',
        statusCode: 401,
        responseHeaders: { 'atum-launch-error': ['launch_invalid'] },
        webContentsId: guest.id
      },
      () => {}
    )
    expect(f.states.at(-1)).toEqual({ viewId, status: 'error', error: 'security_failure' })

    // Once route B commits (did-navigate) and finishes, it paints and becomes ready.
    guest.holdNextStart = true
    f.states.length = 0
    await f.controller.open({ app: 'demo', route_id: 'shop', panelNavigation: true })
    await f.settle()
    const routeBLaunchUrl3 = `${ORIGIN}${LAUNCH_PATH}?code=4`
    guest.events.emit('did-start-navigation', {}, routeBLaunchUrl3, false, true)
    guest.events.emit('did-finish-load')
    expect(f.attached.has(view)).toBe(false)
    guest.url = `${ORIGIN}/shop`
    guest.events.emit('did-navigate', {}, `${ORIGIN}/shop`)
    guest.events.emit('did-finish-load')
    expect(f.attached.has(view)).toBe(true)
    expect(f.states.at(-1)).toEqual({ viewId, status: 'ready' })
  })

  it('clears and floors navigationHistory across route switches and blocks back/forward to prior intents or launch entries (Sol R1 P1 #5)', async () => {
    // Part A: With navigationHistory.clear() supported (real Electron)
    const f = s2dFixture({ indexedHistory: { enableClear: true } })
    const { viewId } = await f.controller.open({ app: 'demo', route_id: 'home', panelNavigation: true })
    await f.settle()
    const guest = f.guests[0]!
    guest.pushHistory(`${ORIGIN}${LAUNCH_PATH}?code=1`)
    guest.pushHistory(`${ORIGIN}/home`)
    guest.events.emit('did-navigate', {}, `${ORIGIN}/home`)
    guest.events.emit('did-finish-load')
    // First navigable landing pruned the launch entry.
    expect(guest.historyEntries).toEqual([`${ORIGIN}/home`])

    // In-route sub-navigation works normally within the same intent.
    guest.pushHistory(`${ORIGIN}/home/item-1`)
    guest.events.emit('did-navigate', {}, `${ORIGIN}/home/item-1`)
    expect(f.states.at(-1)).toMatchObject({ canGoBack: true, canGoForward: false })

    // Switch to route B on the reused container: history is cleared & floored on landing.
    await f.controller.open({ app: 'demo', route_id: 'shop', panelNavigation: true })
    await f.settle()
    guest.pushHistory(`${ORIGIN}${LAUNCH_PATH}?code=2`)
    guest.events.emit('did-navigate', {}, `${ORIGIN}${LAUNCH_PATH}?code=2`)
    // Cannot go back while at a launch URL / floor pending.
    expect(f.states.at(-1)).toMatchObject({ canGoBack: false, canGoForward: false })
    guest.pushHistory(`${ORIGIN}/shop`)
    guest.events.emit('did-navigate', {}, `${ORIGIN}/shop`)
    expect(guest.historyEntries).toEqual([`${ORIGIN}/shop`])
    expect(f.states.at(-1)).toMatchObject({ canGoBack: false, canGoForward: false })
    guest.events.emit('did-finish-load')
    f.controller.back(viewId)
    expect(guest.history.goBack).not.toHaveBeenCalled()

    // Part B: Even WITHOUT navigationHistory.clear(), historyFloorIndex + entry URL checks block crossing intent or launch entries!
    const fNoClear = s2dFixture({ indexedHistory: { enableClear: false } })
    const { viewId: id2 } = await fNoClear.controller.open({ app: 'demo', route_id: 'home', panelNavigation: true })
    await fNoClear.settle()
    const g2 = fNoClear.guests[0]!
    g2.pushHistory(`${ORIGIN}${LAUNCH_PATH}?code=1`)
    g2.pushHistory(`${ORIGIN}/home`)
    g2.events.emit('did-navigate', {}, `${ORIGIN}/home`)
    // Active index is 1, floor is 1, entry 0 is launch URL -> cannot go back!
    expect(fNoClear.states.at(-1)).toMatchObject({ canGoBack: false, canGoForward: false })
    g2.events.emit('did-finish-load')
    fNoClear.controller.back(id2)
    expect(g2.history.goBack).not.toHaveBeenCalled()

    // Navigate within route A, then switch to route B without clear().
    g2.pushHistory(`${ORIGIN}/home/detail`)
    g2.events.emit('did-navigate', {}, `${ORIGIN}/home/detail`)
    expect(fNoClear.states.at(-1)).toMatchObject({ canGoBack: true, canGoForward: false })

    await fNoClear.controller.open({ app: 'demo', route_id: 'shop', panelNavigation: true })
    await fNoClear.settle()
    g2.pushHistory(`${ORIGIN}${LAUNCH_PATH}?code=2`)
    g2.pushHistory(`${ORIGIN}/shop`)
    g2.events.emit('did-navigate', {}, `${ORIGIN}/shop`)
    // Active index is 4 (floor = 4): back cannot cross into route A or launch URL!
    expect(fNoClear.states.at(-1)).toMatchObject({ canGoBack: false, canGoForward: false })
    g2.events.emit('did-finish-load')
    fNoClear.controller.back(id2)
    expect(g2.history.goBack).not.toHaveBeenCalled()

    // Forward to a committed launch entry (e.g., if active index is before a launch URL entry) is also blocked!
    g2.pushHistory(`${ORIGIN}/shop/sub`)
    g2.historyEntries.push(`${ORIGIN}/callback?code=one_time_secret`)
    g2.events.emit('did-navigate', {}, `${ORIGIN}/shop/sub`)
    expect(fNoClear.states.at(-1)).toMatchObject({ canGoBack: true, canGoForward: false })
    fNoClear.controller.forward(id2)
    expect(g2.history.goForward).not.toHaveBeenCalled()
  })

  it('prevents a stalled binding reset from wiping a replacement session after a concurrent revokeApp (Sol R2 P1 #3)', async () => {
    let releaseStalledClose!: () => void
    let closeCalls = 0
    const fRace = s2dFixture({
      panelLink: async (_app, begin) =>
        begin
          ? { profile: 'atum.bot-panel-status/1', attempt_id: 'attempt-race', state: 'pending', binding_revision: 1 }
          : { profile: 'atum.bot-panel-status/1', attempt_id: 'attempt-race', state: 'linked', binding_revision: 2 }
    })

    let failRaceFirst = true
    fRace.setLaunchOverride(async (_app, routeId) => {
      if (failRaceFirst) {
        failRaceFirst = false
        throw new AppSurfaceError('not_linked', 409)
      }

      const code = fRace.launches.length + 1
      fRace.launches.push({ app: 'demo', routeId, code })

      return { launchUrl: `${ORIGIN}${LAUNCH_PATH}?code=${code}`, expiresAt: 100_000 }
    })

    await fRace.controller.open({ app: 'demo', route_id: 'home', panelNavigation: true })
    const racePartition = `persist:atum-app-${'a'.repeat(64)}-demo`
    const raceSession = fRace.sessions.get(racePartition)!
    raceSession.closeAllConnections = vi.fn(async () => {
      closeCalls += 1

      if (closeCalls === 1) {
        await new Promise<void>(resolve => {
          releaseStalledClose = resolve
        })
      }
    })

    // Wait until observeLink enters recreateForNewBinding and stalls inside closeAllConnections.
    await vi.waitFor(() => expect(closeCalls).toBe(1))

    // Concurrent catalog-driven revokeApp arrives while the earlier binding reset is stalled.
    const revoking = fRace.controller.revokeApp({ accountKey: 'a'.repeat(64), generation: 1, app: 'demo' })
    await fRace.settle()

    // While the stalled clear is still in flight, the partition stays blocked so no replacement can race it.
    await expect(fRace.controller.open({ app: 'demo', route_id: 'home' })).rejects.toThrow('account_unavailable')

    // Unblock the earlier binding reset's closeAllConnections: because its epoch was superseded,
    // it MUST abort before clearStorageData/clearCache, letting revokeApp perform the sole clean wipe.
    releaseStalledClose()
    await revoking

    expect(raceSession.clearStorageData).toHaveBeenCalledTimes(1)
    expect(raceSession.clearCache).toHaveBeenCalledTimes(1)

    // A fresh replacement guest now opens cleanly and its storage is never wiped afterwards.
    const replacement = await fRace.controller.open({ app: 'demo', route_id: 'home', panelNavigation: true })
    await fRace.settle()
    expect(replacement.viewId).toBeTruthy()
    expect(raceSession.clearStorageData).toHaveBeenCalledTimes(1)
    expect(raceSession.clearCache).toHaveBeenCalledTimes(1)
  })

  it('establishes the history floor on did-navigate-in-page when an SPA strips #atum_start_param via replaceState (Sol R2 P1 #5)', async () => {
    const f = s2dFixture({ indexedHistory: { enableClear: true } })
    const { viewId } = await f.controller.open({
      app: 'demo',
      route_id: 'shop',
      panelNavigation: true,
      start_param: 'cta_42'
    })
    await f.settle()
    const guest = f.guests[0]!

    // Landing still carries #atum_start_param through did-navigate and did-finish-load.
    const landingWithParam = `${ORIGIN}/shop#atum_start_param=cta_42`
    guest.pushHistory(`${ORIGIN}${LAUNCH_PATH}?code=1#atum_start_param=cta_42`)
    guest.pushHistory(landingWithParam)
    guest.url = landingWithParam
    guest.events.emit('did-navigate', {}, landingWithParam)
    guest.events.emit('did-finish-load')
    expect(f.states.at(-1)).toMatchObject({ viewId, status: 'ready' })

    // SPA strips #atum_start_param via history.replaceState -> did-navigate-in-page.
    guest.historyEntries[guest.historyEntries.length - 1] = `${ORIGIN}/shop`
    guest.url = `${ORIGIN}/shop`
    guest.events.emit('did-navigate-in-page', {}, `${ORIGIN}/shop`)
    expect(guest.historyEntries).toEqual([`${ORIGIN}/shop`])
    expect(f.states.at(-1)).toMatchObject({ canGoBack: false, canGoForward: false })

    // Subsequent SPA subpage navigation now enables Back and Forward normally!
    guest.pushHistory(`${ORIGIN}/shop/detail-1`)
    guest.url = `${ORIGIN}/shop/detail-1`
    guest.events.emit('did-navigate-in-page', {}, `${ORIGIN}/shop/detail-1`)
    expect(f.states.at(-1)).toMatchObject({ canGoBack: true, canGoForward: false })

    f.controller.back(viewId)
    expect(guest.history.goBack).toHaveBeenCalledTimes(1)
    expect(guest.historyEntries[guest.navigationHistory!.getActiveIndex!()]).toBe(`${ORIGIN}/shop`)

    guest.events.emit('did-navigate-in-page', {}, `${ORIGIN}/shop`)
    expect(f.states.at(-1)).toMatchObject({ canGoBack: false, canGoForward: true })

    f.controller.forward(viewId)
    expect(guest.history.goForward).toHaveBeenCalledTimes(1)
  })

  it('ignores in-page navigation from route A while route B is provisional so B establishes its own history floor (Sol R3 P1 #1)', async () => {
    const f = s2dFixture({ indexedHistory: { enableClear: false } })
    const { viewId } = await f.controller.open({ app: 'demo', route_id: 'home', panelNavigation: true })
    await f.settle()
    const guest = f.guests[0]!

    guest.pushHistory(`${ORIGIN}/home`)
    guest.url = `${ORIGIN}/home`
    guest.events.emit('did-navigate', {}, `${ORIGIN}/home`)
    guest.events.emit('did-finish-load')

    // Start route B on the reused view: did-start-navigation fires, awaitingLoadCommit is true.
    await f.controller.open({ app: 'demo', route_id: 'shop', panelNavigation: true })
    await f.settle()

    // While route B is still provisional, route A fires did-navigate-in-page via history.replaceState.
    guest.events.emit('did-navigate-in-page', {}, `${ORIGIN}/home?tab=1`)

    // Route B now commits /shop: floorPending must STILL be true so /shop establishes its own floor.
    guest.pushHistory(`${ORIGIN}/shop`)
    guest.url = `${ORIGIN}/shop`
    guest.events.emit('did-navigate', {}, `${ORIGIN}/shop`)
    guest.events.emit('did-finish-load')

    expect(f.states.at(-1)).toMatchObject({ viewId, status: 'ready' })
    f.controller.back(viewId)
    expect(guest.history.goBack).not.toHaveBeenCalled()
  })

  it('settles in-place reload to load_failed when a same-origin redirect fails (Sol R3 P1 #2)', async () => {
    const f = s2dFixture()
    const { viewId, guest } = await f.openAndPaint('shop')

    await f.controller.reload(viewId)
    expect(f.states.at(-1)).toMatchObject({ viewId, status: 'launching' })

    // Electron emits a same-origin redirect during reload, then did-fail-load for the redirected URL.
    guest.events.emit('did-redirect-navigation', {}, `${ORIGIN}/shop/v2`, false, true)
    guest.events.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', `${ORIGIN}/shop/v2`, true)

    expect(f.states.at(-1)).toEqual({ viewId, status: 'error', error: 'load_failed' })

    // Also verify will-redirect updates activeLoadUrl when did-redirect-navigation is not emitted separately.
    await f.controller.open({ app: 'demo', route_id: 'shop', panelNavigation: true })
    await f.settle()
    guest.url = `${ORIGIN}/shop`
    guest.events.emit('did-navigate', {}, `${ORIGIN}/shop`)
    guest.events.emit('did-finish-load')
    await f.controller.reload(viewId)
    guest.events.emit('will-redirect', { preventDefault: () => {} }, `${ORIGIN}/shop/v3`, false, true)
    guest.events.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', `${ORIGIN}/shop/v3`, true)

    expect(f.states.at(-1)).toEqual({ viewId, status: 'error', error: 'load_failed' })
  })

  describe('R3-A2: a management open is signed or nothing (atum.app-manage/1)', () => {
    type Profile = 'atum.app-launch/1' | 'atum.app-launch/2'
    type Link = 'never_linked' | 'linked'

    /**
     * The platform's answer for a launch: a v1 launch is never consent-gated; a v2 launch after
     * withdrawal is refused `not_linked` (0630); nothing is issued for an account never linked
     * through Atum on v1 (the Bot API room's plain page was the only way in).
     */
    function scenario(profile: Profile, link: Link, withdrawn: boolean) {
      const f = s2dFixture({ launchProfile: profile, linkState: link, openRouteWithoutSession: () => true })
      const refused = (profile === 'atum.app-launch/2' && withdrawn) || (profile === 'atum.app-launch/1' && link !== 'linked')

      if (refused) {
        f.setLaunchOverride(async () => {
          throw new AppSurfaceError('not_linked', 403)
        })
      }

      return { f, refused }
    }

    const plain = `${ORIGIN}/home`

    it.each([
      ['never-linked Bot API v1 room', 'atum.app-launch/1', 'never_linked', false],
      ['never-linked Bot API v1 room, after withdrawal', 'atum.app-launch/1', 'never_linked', true],
      ['linked v1 route', 'atum.app-launch/1', 'linked', false],
      ['linked v1 route, after withdrawal', 'atum.app-launch/1', 'linked', true],
      ['v2 route', 'atum.app-launch/2', 'never_linked', false],
      ['v2 route, after withdrawal', 'atum.app-launch/2', 'never_linked', true]
    ] as const)('%s: never the plain page; a signed launch or the refusal', async (_label, profile, link, withdrawn) => {
      const { f, refused } = scenario(profile, link, withdrawn)
      let launchCalls = 0
      const realLaunch = refused
        ? null
        : (app: string, routeId: string) => {
            launchCalls += 1
            f.launches.push({ app, routeId, code: launchCalls })

            return Promise.resolve({ launchUrl: `${ORIGIN}${LAUNCH_PATH}?code=${launchCalls}`, expiresAt: 10_000_000 })
          }

      if (realLaunch) {
        f.setLaunchOverride(realLaunch)
      } else {
        f.setLaunchOverride(async () => {
          launchCalls += 1
          throw new AppSurfaceError('not_linked', 403)
        })
      }

      const { viewId } = await f.controller.open({ app: 'demo', route_id: 'home', panelNavigation: true, purpose: 'manage' })
      await f.settle()
      const loaded = f.guests.flatMap(guest => guest.loaded)

      expect(loaded).not.toContain(plain)
      expect(launchCalls).toBeGreaterThanOrEqual(1)

      if (refused) {
        expect(loaded).toEqual([])
        expect(f.states.at(-1)).toMatchObject({ viewId, status: 'error', error: 'not_linked' })
      } else {
        expect(loaded).toEqual([`${ORIGIN}${LAUNCH_PATH}?code=1`])
        expect(f.launches).toEqual([{ app: 'demo', routeId: 'home', code: 1 }])
      }
    })

    it.each([
      ['never-linked Bot API v1 room', 'atum.app-launch/1', 'never_linked', plain],
      ['linked v1 route', 'atum.app-launch/1', 'linked', `${ORIGIN}${LAUNCH_PATH}?code=1`],
      ['v2 route', 'atum.app-launch/2', 'never_linked', `${ORIGIN}${LAUNCH_PATH}?code=1`]
    ] as const)('an ordinary page keeps its legacy open: %s', async (_label, profile, link, expected) => {
      const f = s2dFixture({ launchProfile: profile, linkState: link, openRouteWithoutSession: () => true })

      await f.controller.open({ app: 'demo', route_id: 'home', panelNavigation: true })
      await f.settle()

      expect(f.guests.at(-1)!.loaded).toEqual([expected])
      expect(f.launches).toHaveLength(expected === plain ? 0 : 1)
    })

    it('refuses a session-free route for a management open, and opens it plainly as an ordinary page', async () => {
      const managed = s2dFixture({ launchProfile: 'atum.app-launch/1', linkState: 'never_linked', openRouteWithoutSession: () => true })
      const { viewId } = await managed.controller.open({ app: 'demo', route_id: 'public', panelNavigation: true, purpose: 'manage' })
      await managed.settle()

      expect(managed.guests.flatMap(guest => guest.loaded)).toEqual([])
      expect(managed.launches).toEqual([])
      expect(managed.states.at(-1)).toEqual({ viewId, status: 'error', error: 'route_session_not_required' })

      const ordinary = s2dFixture({ launchProfile: 'atum.app-launch/1', linkState: 'never_linked' })
      await ordinary.controller.open({ app: 'demo', route_id: 'public', panelNavigation: true })
      await ordinary.settle()
      expect(ordinary.guests.at(-1)!.loaded).toEqual([`${ORIGIN}/public`])
    })

    it('treats a route this manifest names as a role as a management open even without the purpose', async () => {
      const f = s2dFixture({ launchProfile: 'atum.app-launch/1', linkState: 'never_linked', openRouteWithoutSession: () => true })
      f.setManifestOverride(async () => ({ ...f.buildManifest(), manage: { settingsRouteId: 'home' } }))
      f.setLaunchOverride(async () => {
        throw new AppSurfaceError('not_linked', 403)
      })

      const { viewId } = await f.controller.open({ app: 'demo', route_id: 'home', panelNavigation: true })
      await f.settle()

      expect(f.guests.flatMap(guest => guest.loaded)).not.toContain(plain)
      expect(f.states.at(-1)).toMatchObject({ viewId, status: 'error', error: 'not_linked' })

      // A route the manifest does not name keeps its legacy plain page in the same room.
      const other = await f.controller.open({ app: 'demo', route_id: 'shop', panelNavigation: true, fresh: true })
      await f.settle()
      expect(f.guests.at(-1)!.loaded).toEqual([`${ORIGIN}/shop`])
      expect(other.viewId).not.toBe(viewId)
    })

    it('never joins an ordinary in-flight opening of the same route, and keeps the purpose on a reused v2 view', async () => {
      const f = s2dFixture({ launchProfile: 'atum.app-launch/2', linkState: 'never_linked' })
      const { viewId, guest } = await f.openAndPaint('shop')

      // Reused container: the role page is still a fresh signed launch.
      const managed = await f.controller.open({ app: 'demo', route_id: 'home', panelNavigation: true, purpose: 'manage' })
      await f.settle()
      expect(managed.viewId).toBe(viewId)
      expect(guest.loaded.at(-1)).toBe(`${ORIGIN}${LAUNCH_PATH}?code=2`)
      expect(f.launches.map(launch => launch.routeId)).toEqual(['shop', 'home'])
    })

    describe('Open in browser never sends a management page out (P1-1)', () => {
      it('refuses a successful (signed, painted) management view', async () => {
        const f = s2dFixture({ launchProfile: 'atum.app-launch/2' })
        const { viewId } = await f.openAndPaint('home', { purpose: 'manage' })

        await expect(f.controller.external(viewId)).rejects.toThrow('navigation_blocked')
        expect(f.externals).toEqual([])
      })

      it('refuses a refused management view (the typed refusal is on screen)', async () => {
        const f = s2dFixture({ launchProfile: 'atum.app-launch/2' })
        f.setLaunchOverride(async () => {
          throw new AppSurfaceError('not_linked', 403)
        })

        const { viewId } = await f.controller.open({ app: 'demo', route_id: 'home', panelNavigation: true, purpose: 'manage' })
        await f.settle()
        expect(f.states.at(-1)).toMatchObject({ viewId, status: 'error', error: 'not_linked' })

        await expect(f.controller.external(viewId)).rejects.toThrow('navigation_blocked')
        expect(f.externals).toEqual([])
      })

      it('refuses a role main inferred from the manifest when the renderer sent no purpose', async () => {
        const f = s2dFixture({ launchProfile: 'atum.app-launch/2' })
        f.setManifestOverride(async () => ({ ...f.buildManifest(), manage: { accountRouteId: 'home' } }))
        const { viewId } = await f.openAndPaint('home')

        await expect(f.controller.external(viewId)).rejects.toThrow('navigation_blocked')
        expect(f.externals).toEqual([])
      })

      it('refuses an ordinary view whose guest navigated onto a declared role page', async () => {
        const f = s2dFixture({ launchProfile: 'atum.app-launch/2' })
        f.setManifestOverride(async () => ({ ...f.buildManifest(), manage: { settingsRouteId: 'home' } }))
        const { viewId, guest } = await f.openAndPaint('shop')
        guest.url = `${ORIGIN}/home`

        await expect(f.controller.external(viewId)).rejects.toThrow('navigation_blocked')
        expect(f.externals).toEqual([])
      })

      it('refuses an ordinary route that shares its path with a declared management role (R2 P1-1)', async () => {
        const f = s2dFixture({ launchProfile: 'atum.app-launch/2' })
        f.setManifestOverride(async () => {
          const base = f.buildManifest()
          return {
            ...base,
            manifest: {
              ...base.manifest,
              routes: [
                { id: 'profile', label: { vi: 'Hồ sơ', en: 'Profile' }, icon: 'user', path: '/account', placements: ['menu'], session: 'required' },
                { id: 'account', label: { vi: 'Tài khoản', en: 'Account' }, icon: 'user', path: '/account/', placements: ['menu'], session: 'required' },
                ...base.manifest.routes
              ]
            },
            manage: { accountRouteId: 'account' }
          }
        })
        const { viewId, guest } = await f.openAndPaint('profile')
        guest.url = `${ORIGIN}/account`

        await expect(f.controller.external(viewId)).rejects.toThrow('navigation_blocked')
        expect(f.externals).toEqual([])
      })

      it('keeps Open in browser for an ordinary page', async () => {
        const f = s2dFixture({ launchProfile: 'atum.app-launch/2' })
        f.setManifestOverride(async () => ({ ...f.buildManifest(), manage: { settingsRouteId: 'home' } }))
        const { viewId } = await f.openAndPaint('shop')

        await f.controller.external(viewId)
        expect(f.externals).toEqual([`${ORIGIN}/shop`])
      })
    })

    describe('a recognised management view keeps its classification (P1-2)', () => {
      it('a reload after the manifest drops the role (route kept) stays signed-only and keeps the refusal', async () => {
        const f = s2dFixture({ launchProfile: 'atum.app-launch/1', linkState: 'never_linked', openRouteWithoutSession: () => true })
        let roles: AppManifestResponse['manage'] = { settingsRouteId: 'home' }
        f.setManifestOverride(async () => ({ ...f.buildManifest(), manage: roles }))
        let launchCalls = 0
        f.setLaunchOverride(async () => {
          launchCalls += 1
          throw new AppSurfaceError('not_linked', 403)
        })

        const { viewId } = await f.controller.open({ app: 'demo', route_id: 'home', panelNavigation: true })
        await f.settle()
        expect(f.states.at(-1)).toMatchObject({ viewId, status: 'error', error: 'not_linked' })

        // The frozen contract lets a refresh omit the role while the route stays declared.
        roles = null
        await f.controller.reload(viewId)
        await f.settle()

        expect(f.guests.flatMap(guest => guest.loaded)).not.toContain(`${ORIGIN}/home`)
        expect(launchCalls).toBe(2)
        expect(f.states.at(-1)).toMatchObject({ viewId, status: 'error', error: 'not_linked' })
        await expect(f.controller.external(viewId)).rejects.toThrow('navigation_blocked')
      })

      it('a same-route reopen without the purpose on a reused v2 view is not downgraded', async () => {
        const f = s2dFixture({ launchProfile: 'atum.app-launch/2' })
        const { viewId } = await f.openAndPaint('home', { purpose: 'manage' })

        const again = await f.controller.open({ app: 'demo', route_id: 'home', panelNavigation: true })
        await f.settle()
        expect(again.viewId).toBe(viewId)
        await expect(f.controller.external(viewId)).rejects.toThrow('navigation_blocked')

        // A new selection of a different route is a new intent: an ordinary page again.
        const page = await f.controller.open({ app: 'demo', route_id: 'shop', panelNavigation: true })
        await f.settle()
        expect(page.viewId).toBe(viewId)
        f.guests.at(-1)!.url = `${ORIGIN}/shop`
        await f.controller.external(viewId)
        expect(f.externals).toEqual([`${ORIGIN}/shop`])
      })
    })

    it('rejects an unknown purpose before any work', async () => {
      const f = s2dFixture()

      await expect(f.controller.open({ app: 'demo', route_id: 'home', purpose: 'admin' as never })).rejects.toThrow('route_unknown')
      expect(f.guests).toHaveLength(0)
    })
  })
})

describe('app view panel context', () => {
  const ROOM = '!dm:example'

  // `PANEL_SEAM_DIR` is the platform's assembled run: there, the page's bytes come from the app SDK.
  const pinned = path.join(__dirname, '../../shared/__fixtures__/panel-context-v1')
  const read = (dir: string, name: string) => JSON.parse(readFileSync(path.join(dir, name), 'utf8'))
  const guestFixture = () => read(process.env.PANEL_SEAM_DIR || pinned, 'guest.context.json')
  const APP: string = read(pinned, 'matrix.event.json')['io.atum.app_bot.panel_context'].app_id
  const REPORT: string = guestFixture().context.path

  const ENTITY = guestFixture().context.entity

  function reportManifest(embed = true): AppManifestResponse {
    const base = manifest()

    const route = (id: string, routePath: string) => ({
      id, label: { vi: id, en: id }, icon: 'house', path: routePath, placements: ['menu'], session: 'required'
    })

    return {
      ...base,
      panelContext: { appId: APP, appVersionId: 'v1', routeIds: ['home', 'reports'], launchPath: LAUNCH_PATH },
      manifest: {
        ...base.manifest,
        ...(embed ? { embed: { profile: 'atum.panel/1', chrome: 'host' } } : {}),
        routes: [route('home', '/home'), route('reports', '/bao-cao'), route('chat', '/chat'), route('account', '/tai-khoan')]
      }
    } as AppManifestResponse
  }

  function panel(options: { embed?: boolean } = {}) {
    const current = {
      surface: reportManifest(options.embed) as AppManifestResponse,
      roomId: ROOM as string | null,
      granted: true,
      expiresAt: Date.now() + 300_000
    }

    const f = fixture({
      manifest: () => current.surface,
      panelPreload: '/panel-preload.js',
      panelContext: () =>
        current.granted && current.roomId !== null
          ? { surface: current.surface, expiresAt: current.expiresAt, roomId: current.roomId }
          : null
    })

    const sent = new Map<Guest, Array<{ channel: string; payload: any }>>()

    /** The bytes of a real navigation: it starts, lands and finishes. */
    const go = (guest: Guest, to: string, inPage = false) => {
      const url = to.startsWith('https:') ? to : `${ORIGIN}${to}`
      guest.events.emit('did-start-navigation', {}, url, inPage, true)
      guest.url = url

      if (inPage) {
        guest.events.emit('did-navigate-in-page', {}, url, true)

        return
      }

      guest.events.emit('did-navigate', {}, url)
      guest.events.emit('did-finish-load')
      guest.events.emit('did-stop-loading')
    }

    const contexts = () => f.states.filter(state => 'panelContext' in state).map(state => state.panelContext)
    const pill = (): AppViewPanelContext | null | undefined => contexts().at(-1)

    const opened = async (to = '/bao-cao', input: Record<string, unknown> = {}) => {
      const shown = await f.openShown({ route_id: 'reports', ...input })
      const log: Array<{ channel: string; payload: any }> = []
      sent.set(shown.guest, log)
      shown.guest.send = (channel, payload) => log.push({ channel, payload })
      go(shown.guest, to)

      const ready = () => log.filter(entry => entry.channel === 'atum:panel:context-ready').map(entry => entry.payload)

      const snapshot = (revision = pill()?.revision ?? 'none') =>
        f.controller.panelContext({ viewId: shown.viewId, revision })

      const viewNonce = () => {
        // The view nonce is main's own; a test learns it the way the preload does.
        const raw = f.preferences.at(-1)!.additionalArguments?.[0]

        return raw?.split('=')[1]
      }

      const relay = (body: Record<string, unknown>, frame: Record<string, unknown> = {}) =>
        shown.guest.events.emit(
          'ipc-message',
          { senderFrame: { url: shown.guest.url, parent: null, ...frame } },
          'atum:panel:guest',
          { profile: 'atum.panel/1', nonce: viewNonce(), ...body }
        )

      const say = (context: unknown, nonce = ready().at(-1)?.nonce, frame?: Record<string, unknown>) =>
        relay({ type: 'context', message: { profile: 'atum.panel/1', type: 'context', nonce, context } }, frame)

      return { ...shown, ready, relay, say, snapshot, go: (to: string, inPage = false) => go(shown.guest, to, inPage) }
    }

    return { ...f, current, contexts, pill, opened }
  }

  it('offers a declared page by route alone, with no page script', async () => {
    const f = panel({ embed: false })
    const view = await f.opened('/bao-cao')

    expect(f.pill()).toEqual({ revision: expect.any(String), routeId: 'reports' })
    expect(view.ready()).toEqual([])
    expect(view.snapshot()).toEqual({
      app: 'partner', appId: APP, accountKey: 'a'.repeat(64), generation: 1, roomId: ROOM,
      context: { surface: 'panel', route_id: 'reports', path: '/bao-cao' }
    })
    // Nothing the renderer receives names a URL or a path.
    expect(JSON.stringify(f.contexts())).not.toContain('/')
  })

  it('binds the pinned page message to the page on screen and yields the exact snapshot', async () => {
    const f = panel()
    const view = await f.opened(REPORT)

    expect(view.ready()).toEqual([{ profile: 'atum.panel/1', type: 'context-ready', nonce: expect.any(String) }])
    const before = f.pill()!.revision
    view.relay({ type: 'context', message: { ...guestFixture(), nonce: view.ready()[0].nonce } })
    expect(f.pill()).toEqual({ revision: expect.any(String), routeId: 'reports', label: ENTITY.label })
    expect(view.snapshot()?.context).toEqual({ surface: 'panel', route_id: 'reports', path: REPORT, entity: ENTITY })
    // The pill the person saw before is not this one.
    expect(view.snapshot(before)).toBeNull()
    // An omitted entity is an explicit clear.
    view.say({ path: REPORT })
    expect(f.pill()).toEqual({ revision: expect.any(String), routeId: 'reports' })
    expect(view.snapshot()?.context).not.toHaveProperty('entity')
  })

  it('repeats one nonce on hello and rotates it with every navigation, even to the same path', async () => {
    const f = panel()
    const view = await f.opened(REPORT)
    const first = view.ready()[0].nonce

    view.relay({ type: 'hello' })
    expect(view.ready().map(entry => entry.nonce)).toEqual([first, first])
    view.say({ path: REPORT, entity: ENTITY })
    const revision = f.pill()!.revision

    view.go(REPORT, true)
    const second = view.ready().at(-1)!.nonce
    expect(second).not.toBe(first)
    expect(f.pill()).toEqual({ revision: expect.any(String), routeId: 'reports' })
    expect(view.snapshot(revision)).toBeNull()
    // A message queued by the earlier visit names the right path and still changes nothing.
    view.say({ path: REPORT, entity: ENTITY }, first)
    expect(f.pill()).not.toHaveProperty('label')

    for (const to of [`${REPORT}?tab=1`, `${REPORT}#muc-2`]) {
      const held = f.pill()!.revision
      view.go(to, true)
      expect(view.snapshot(held)).toBeNull()
      expect(view.snapshot()?.context.path).toBe(REPORT)
    }
  })

  it('never carries A over B and back to A', async () => {
    const f = panel()
    const view = await f.opened(REPORT)
    view.say({ path: REPORT, entity: ENTITY })
    const [revision, nonce] = [f.pill()!.revision, view.ready().at(-1)!.nonce]

    view.go('/home', true)
    expect(view.snapshot()?.context).toEqual({ surface: 'panel', route_id: 'home', path: '/home' })
    view.go(REPORT, true)
    view.say({ path: REPORT, entity: ENTITY }, nonce)
    expect(view.snapshot()?.context).toEqual({ surface: 'panel', route_id: 'reports', path: REPORT })
    expect(view.snapshot(revision)).toBeNull()
  })

  it('forgets the page the moment a navigation starts, and restores it only if that never lands', async () => {
    const f = panel()
    const view = await f.opened(REPORT)
    view.say({ path: REPORT, entity: ENTITY })
    const revision = f.pill()!.revision

    view.guest.events.emit('did-start-navigation', {}, `${ORIGIN}/home`, false, true)
    expect(f.pill()).toBeNull()
    expect(view.snapshot(revision)).toBeNull()
    // A subframe is not the page.
    view.guest.events.emit('did-stop-loading')
    expect(f.pill()).toEqual({ revision: expect.any(String), routeId: 'reports' })
    expect(view.snapshot(revision)).toBeNull()
    const settled = f.pill()!.revision
    view.guest.events.emit('did-start-navigation', {}, `${ORIGIN}/frame`, false, false)
    expect(view.snapshot(settled)).not.toBeNull()
  })

  it('refuses a page message from any other frame, origin, path, nonce or shape', async () => {
    const f = panel()
    const view = await f.opened(REPORT)
    const good = { path: REPORT, entity: ENTITY }

    view.say(good, undefined, { parent: {} })
    view.say(good, undefined, { url: 'https://evil.example/bao-cao' })
    view.say(good, '7b1d2c3e-4f50-4a61-8b72-9c83ad94be05')
    view.relay({ type: 'context', nonce: 'forged', message: { ...guestFixture(), nonce: view.ready()[0].nonce } })
    view.relay({ type: 'context', message: { ...guestFixture(), nonce: view.ready()[0].nonce }, extra: 1 })
    view.say({ path: '/bao-cao', entity: ENTITY })
    view.say({ path: REPORT, entity: { ...ENTITY, label: '<b>x</b>' } })
    view.say({ path: REPORT, entity: ENTITY, title: 'x' })
    expect(f.contexts()).toHaveLength(1)

    // The same faults in the current generation also take back what was already open.
    for (const bad of [{ path: '/bao-cao', entity: ENTITY }, { path: REPORT, entity: { ...ENTITY, label: 'a\u202eb' } }]) {
      await new Promise(resolve => setTimeout(resolve, 260))
      view.say(good)
      expect(f.pill()).toHaveProperty('label')
      view.say(bad)
      expect(f.pill()).toEqual({ revision: expect.any(String), routeId: 'reports' })
    }

    await new Promise(resolve => setTimeout(resolve, 260))
    view.say(good)
    view.relay({ type: 'context-refused', contextNonce: 'an-earlier-generation' })
    expect(f.pill()).toHaveProperty('label')
    view.relay({ type: 'context-refused', contextNonce: view.ready().at(-1)!.nonce })
    expect(f.pill()).not.toHaveProperty('label')
  })

  it('does not treat a previous paint as a finished document on a full navigation', async () => {
    const f = panel()
    const view = await f.opened(REPORT)
    const url = `${ORIGIN}/home`
    view.guest.events.emit('did-start-navigation', {}, url, false, true)
    view.guest.url = url
    view.guest.events.emit('did-navigate', {}, url)
    expect(f.pill()).toBeNull()
    expect(view.ready()).toHaveLength(1)
    view.guest.events.emit('did-finish-load')
    expect(view.snapshot()?.context.route_id).toBe('home')
    expect(view.ready()).toHaveLength(2)
  })

  it('does not grant a non-panel view of the same app access to the chat', async () => {
    const f = panel()
    const view = await f.opened(REPORT, { panelNavigation: false })
    expect(view.ready()).toEqual([])
    expect(view.snapshot()).toBeNull()
  })

  it('withdraws the page on every way out of sight', async () => {
    const f = panel()
    const view = await f.opened(REPORT)

    const leaves: Array<[string, () => void, () => void]> = [
      ['hidden', () => f.controller.setVisibility({ viewId: view.viewId, visible: false, overlayActive: false }),
        () => f.controller.setVisibility({ viewId: view.viewId, visible: true, overlayActive: false })],
      ['overlay', () => f.controller.setVisibility({ viewId: view.viewId, visible: true, overlayActive: true }),
        () => f.controller.setVisibility({ viewId: view.viewId, visible: true, overlayActive: false })],
      ['no size', () => f.controller.setBounds({ viewId: view.viewId, bounds: { x: 0, y: 60, width: 0, height: 0 } }),
        () => f.controller.setBounds({ viewId: view.viewId, bounds: { x: 600, y: 60, width: 500, height: 600 } })],
      ['another room', () => { f.current.roomId = null; f.controller.syncPanelContext() },
        () => { f.current.roomId = ROOM; f.controller.syncPanelContext() }],
      ['ungranted', () => { f.current.granted = false; f.controller.syncPanelContext() },
        () => { f.current.granted = true; f.controller.syncPanelContext() }],
      ['new version', () => {
        f.current.surface = { ...reportManifest(), manifest: { ...reportManifest().manifest, app: { ...reportManifest().manifest.app, app_version_id: 'v2' } } }
        f.controller.syncPanelContext()
      }, () => { f.current.surface = reportManifest(); f.controller.syncPanelContext() }]
    ]

    for (const [name, leave, back] of leaves) {
      const held = f.pill()!.revision
      leave()
      expect(f.pill(), name).toBeNull()
      expect(view.snapshot(held), name).toBeNull()
      back()
      expect(f.pill(), name).toMatchObject({ routeId: 'reports' })
      expect(view.snapshot(held), name).toBeNull()
    }

    // Two rooms with the same app are two different places.
    const held = f.pill()!.revision
    f.current.roomId = '!other:example'
    expect(view.snapshot(held)).toBeNull()
    expect(view.snapshot()?.roomId).toBe('!other:example')
  })

  it('needs the window to be the active one to send, though not to show the pill', async () => {
    const f = panel()
    const view = await f.opened(REPORT)
    f.host.focused = false
    expect(view.snapshot()).toBeNull()
    expect(f.pill()).toMatchObject({ routeId: 'reports' })
    f.host.focused = true
    expect(view.snapshot()).not.toBeNull()
  })

  it('withdraws on failure, reload, close, a new launch and an account change', async () => {
    const failed = panel()
    const one = await failed.opened(REPORT)
    one.guest.events.emit('did-fail-load', {}, -105, 'failed', `${ORIGIN}${REPORT}`, true)
    expect(failed.pill()).toBeNull()

    const crashed = panel()
    const two = await crashed.opened(REPORT)
    two.guest.events.emit('render-process-gone')
    expect(crashed.pill()).toBeNull()

    const reloaded = panel()
    const three = await reloaded.opened(REPORT)
    three.say({ path: REPORT, entity: ENTITY })
    const revision = reloaded.pill()!.revision
    await reloaded.controller.reload(three.viewId)
    expect(reloaded.pill()).toBeNull()
    three.go(REPORT)
    expect(reloaded.pill()).toEqual({ revision: expect.any(String), routeId: 'reports' })
    expect(three.snapshot(revision)).toBeNull()

    const relaunched = panel()
    const four = await relaunched.opened(REPORT)
    await relaunched.controller.open({ app: 'partner', route_id: 'home', panelNavigation: true })
    expect(relaunched.pill()).toBeNull()
    expect(four.snapshot()).toBeNull()

    const closed = panel()
    const five = await closed.opened(REPORT)
    const closing = closed.controller.close(five.viewId)
    expect(closed.pill()).toBeNull()
    await closing

    const revoked = panel()
    await revoked.opened(REPORT)
    const revoking = revoked.controller.revokeAccount({ accountKey: 'a'.repeat(64), generation: 1 })
    expect(revoked.pill()).toBeNull()
    await revoking

    const switched = panel()
    const seven = await switched.opened(REPORT)
    const held = switched.pill()!.revision
    switched.switchAccount()
    expect(seven.snapshot(held)).toBeNull()
    expect(switched.pill()).toBeNull()
  })

  it('never offers chat, an undeclared page, another origin, a launch URL or a management page', async () => {
    for (const to of ['/chat', '/ho-so/1', '/', LAUNCH_PATH, `${REPORT}?code=abc`, 'https://evil.example/bao-cao']) {
      const f = panel()
      const view = await f.opened(to)
      expect(f.pill(), to).toBeUndefined()
      expect(view.ready(), to).toEqual([])
    }

    const manage = panel()
    await manage.opened('/bao-cao', { purpose: 'manage' })
    expect(manage.pill()).toBeUndefined()

    // An unreviewed page below a declared one keeps its route and loses its address.
    const detail = panel()
    const view = await detail.opened('/bao-cao/tuan-51')
    expect(view.snapshot()?.context).toEqual({ surface: 'panel', route_id: 'reports' })
    view.say({ path: '/bao-cao/tuan-51', entity: ENTITY })
    expect(view.snapshot()?.context).toEqual({ surface: 'panel', route_id: 'reports' })
  })

  it('says nothing new at all for an app without the grant', async () => {
    const f = panel()
    f.current.granted = false
    const view = await f.opened(REPORT)
    view.relay({ type: 'hello' })
    expect(f.contexts()).toEqual([])
    expect(view.ready()).toEqual([])
    expect(f.reads.manifest).toBe(2)
  })

  it('ends with the grant, and reads it again for a page still open', async () => {
    const f = panel()
    f.current.expiresAt = Date.now() + 120
    const view = await f.opened(REPORT)
    const reads = f.reads.manifest
    const held = f.pill()!.revision
    f.holdManifests(true)
    await new Promise(resolve => setTimeout(resolve, 160))
    expect(f.pill()).toBeNull()
    expect(view.snapshot(held)).toBeNull()
    expect(f.reads.manifest).toBe(reads + 1)
    // Asking again does not mean asking repeatedly.
    f.controller.syncPanelContext()
    expect(f.reads.manifest).toBe(reads + 1)
    f.current.expiresAt = Date.now() + 300_000
    f.releaseManifests()
    await f.settle()
    expect(f.pill()).toMatchObject({ routeId: 'reports' })
    expect(view.snapshot(held)).toBeNull()
  })
})

describe('the native view’s own corners (OR-EXT-6)', () => {
  const bounds = { x: 600, y: 60, width: 500, height: 600 }

  it('rounds the view as it goes on screen, once, and follows the card to square', async () => {
    const f = fixture()
    const { viewId, guest, view } = await f.openShown()
    f.controller.setBounds({ viewId, bounds, borderRadius: 14 })
    // Nothing painted yet: no layer on screen to round.
    expect(view.setBorderRadius).not.toHaveBeenCalled()
    f.ready(guest)
    expect(f.attached.has(view)).toBe(true)
    expect(view.setBorderRadius).toHaveBeenCalledExactlyOnceWith(14)

    // A resize, a hide and a return keep the corner without setting it again.
    f.controller.setBounds({ viewId, bounds: { ...bounds, width: 520 }, borderRadius: 14 })
    f.controller.setVisibility({ viewId, visible: true, overlayActive: true })
    f.controller.setVisibility({ viewId, visible: true, overlayActive: false })
    expect(view.setBorderRadius).toHaveBeenCalledOnce()

    f.controller.setBounds({ viewId, bounds, borderRadius: 0 })
    expect(view.setBorderRadius).toHaveBeenLastCalledWith(0)
  })

  it('leaves a square host’s view alone and refuses a radius that is not one', async () => {
    const f = fixture()
    const { viewId, guest, view } = await f.openShown()
    f.ready(guest)

    for (const borderRadius of [undefined, 0, -4, Number.NaN, Number.POSITIVE_INFINITY, '14', null]) {
      f.controller.setBounds({ viewId, bounds, borderRadius: borderRadius as number })
    }

    expect(view.setBorderRadius).not.toHaveBeenCalled()
  })

  it('scales with the window’s zoom and never passes half the view', async () => {
    const f = fixture({ zoomFactor: () => 1.5 })
    const { viewId, guest, view } = await f.openShown()
    f.ready(guest)
    f.controller.setBounds({ viewId, bounds: { x: 100, y: 60, width: 300, height: 300 }, borderRadius: 14 })
    expect(view.setBorderRadius).toHaveBeenLastCalledWith(21)
    f.controller.setBounds({ viewId, bounds: { x: 100, y: 60, width: 300, height: 300 }, borderRadius: 9_999 })
    expect(view.setBorderRadius).toHaveBeenLastCalledWith(225)
    f.controller.setBounds({ viewId, bounds: { x: 100, y: 60, width: 299, height: 300 }, borderRadius: Number.MAX_VALUE })
    expect(view.setBorderRadius).toHaveBeenLastCalledWith(224)
  })
})
