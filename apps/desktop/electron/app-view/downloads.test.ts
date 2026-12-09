import { EventEmitter } from 'node:events'
import path from 'node:path'

import { describe, expect, it, type Mock, vi } from 'vitest'

import type { AppViewState } from '../../shared/app-view/ipc'
import { type AppLaunchIssue, type AppManifestResponse, AppSurfaceError, type BotPanelStatus } from '../../shared/app-view/protocol'
import { consumerBrowserDownloadName } from '../consumer-browser/controller'
import { safeDownloadName } from '../download-name'

import {
  APP_VIEW_DOWNLOAD_GESTURE_MS,
  APP_VIEW_MAX_DOWNLOADS,
  appViewDownloadChainAllowed,
  createAppViewController,
  type DownloadFrameLike,
  type DownloadItemLike,
  type GuestContentsLike,
  type SessionLike
} from './controller'

const ORIGIN = 'https://partner.example'
const CONNECT_ORIGIN = 'https://api.partner.example'
const LAUNCH_PATH = '/atum/launch/panel'
const DOWNLOADS_DIR = '/person/Downloads'
const ACCOUNT_KEY = 'a'.repeat(64)

type Guest = GuestContentsLike & { events: EventEmitter; url: string; loaded: string[] }

type WillDownload = (
  event: { preventDefault: () => void },
  item?: DownloadItemLike | null,
  webContents?: { id: number; isDestroyed: () => boolean; mainFrame?: DownloadFrameLike | null } | null,
  frame?: DownloadFrameLike | null
) => void

type FakeItem = DownloadItemLike & {
  events: EventEmitter
  savePath: string
  setSaveDialogOptions: Mock<(options: { defaultPath?: string }) => void>
  setSavePath: Mock<(path: string) => void>
  cancel: Mock<() => void>
  finish: (state: 'completed' | 'cancelled' | 'interrupted', savePath?: string) => void
}

function downloadItem(
  chain: string[],
  options: {
    url?: string
    filename?: string
    cancelEmitsDone?: boolean
    hasUserGesture?: boolean | (() => boolean)
    initiatorOrigin?: string | (() => string)
  } = {}
): FakeItem {
  const events = new EventEmitter()

  const item: FakeItem = {
    events,
    savePath: '',
    getURLChain: () => chain,
    getURL: () => (options.url === undefined ? (chain.at(-1) ?? '') : options.url),
    getFilename: () => options.filename ?? 'report.pdf',
    getSavePath: () => item.savePath,
    hasUserGesture: () =>
      typeof options.hasUserGesture === 'function' ? options.hasUserGesture() : (options.hasUserGesture ?? true),
    getInitiatorOrigin: () =>
      typeof options.initiatorOrigin === 'function' ? options.initiatorOrigin() : (options.initiatorOrigin ?? ORIGIN),
    setSaveDialogOptions: vi.fn<(options: { defaultPath?: string }) => void>(),
    // Present on the fake only so a test can prove the controller never calls it.
    setSavePath: vi.fn<(path: string) => void>(),
    cancel: vi.fn<() => void>(() => {
      // Electron reports a cancelled item through `done`; emulate it synchronously to prove the
      // forced-cancel path is idempotent.
      if (options.cancelEmitsDone !== false) {
        events.emit('done', {}, 'cancelled')
      }
    }),
    once: (event, listener) => {
      events.once(event, listener)
    },
    finish: (state, savePath = '') => {
      item.savePath = savePath
      events.emit('done', {}, state)
    }
  }

  return item
}

function fixture(options: {
  downloads?: boolean
  connect?: boolean
  panelLink?: (app: string, begin: boolean) => Promise<BotPanelStatus | null>
} = {}) {
  let clock = 1_000_000
  let account = { accountKey: ACCOUNT_KEY, generation: 1 }
  let launchOverride: ((app: string, routeId: string) => Promise<AppLaunchIssue>) | null = null
  let launchCounter = 0
  const guests: Guest[] = []
  const views: unknown[] = []
  const states: AppViewState[] = []
  const attached = new Set<unknown>()
  const sessions = new Map<string, SessionLike & { willDownload?: WillDownload }>()
  const finished = vi.fn<(file: string) => void>()
  const directory = vi.fn<() => string>(() => DOWNLOADS_DIR)

  const manifest = (): AppManifestResponse =>
    ({
      web_origin: ORIGIN,
      network_origins: options.connect ? [{ origin: CONNECT_ORIGIN, kinds: ['connect'] }] : [],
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
          { id: 'home', label: { vi: 'Home', en: 'Home' }, icon: 'house', path: '/home', placements: ['menu'], session: 'required' },
          { id: 'docs', label: { vi: 'Docs', en: 'Docs' }, icon: 'file', path: '/docs', placements: ['menu'], session: 'required' }
        ]
      }
    }) as AppManifestResponse

  const controller = createAppViewController({
    account: () => account,
    knownAppIds: ['partner'],
    now: () => clock,
    // Yield a macrotask so the link-status poll can never starve the test's timers.
    sleep: () => new Promise<void>(resolve => setTimeout(resolve, 0)),
    surfaces: () => ({
      manifest: async () => manifest(),
      launch: async (app, routeId) => {
        if (launchOverride) {
          return launchOverride(app, routeId)
        }

        launchCounter += 1

        return { launchUrl: `${ORIGIN}${LAUNCH_PATH}?code=${launchCounter}`, expiresAt: clock + 60_000 }
      },
      ...(options.panelLink ? { panelLink: options.panelLink } : {})
    }),
    ...(options.downloads === false ? {} : { downloads: { directory, finished } }),
    userDataPath: '/disposable',
    readDirectory: async () => null,
    openExternal: async () => {},
    ipcMain: { handle: () => {}, removeHandler: () => {} },
    createEgress: () => ({ ready: Promise.resolve(), close: () => {} }),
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

      const guestId = guests.length + 300
      const mainFrame: DownloadFrameLike = {
        detached: false,
        parent: null,
        origin: ORIGIN,
        frameToken: `frame-${guestId}`,
        processId: 10,
        routingId: guestId
      }

      const guest: Guest = {
        id: guestId,
        events,
        url: '',
        loaded: [],
        mainFrame,
        getURL: () => guest.url,
        isDestroyed: () => destroyed,
        loadURL: async url => {
          guest.loaded.push(url)
          events.emit('did-start-navigation', {}, url, false, true)
        },
        close: () => {
          destroyed = true
          events.emit('destroyed')
        },
        focus: () => {},
        setWebRTCIPHandlingPolicy: () => {},
        on: events.on.bind(events),
        once: events.once.bind(events),
        setWindowOpenHandler: () => {}
      }

      guests.push(guest)
      const view = { webContents: guest, setBounds: () => {}, setVisible: () => {} }
      views.push(view)

      return view
    },
    sessionFromPartition: partition => {
      if (!sessions.has(partition)) {
        const entry: SessionLike & { willDownload?: WillDownload } = {
          setProxy: async () => {},
          resolveProxy: async () => '',
          closeAllConnections: async () => {},
          clearStorageData: async () => {},
          clearCache: async () => {},
          webRequest: { onBeforeRequest: () => {}, onHeadersReceived: () => {} },
          setPermissionCheckHandler: () => {},
          setPermissionRequestHandler: () => {},
          on: (_event, listener) => {
            entry.willDownload = listener
          }
        }

        sessions.set(partition, entry)
      }

      return sessions.get(partition)!
    }
  })

  const settle = () => new Promise(resolve => setTimeout(resolve, 0))
  const partition = `persist:atum-app-${ACCOUNT_KEY}-partner`

  /** Open, show, size and paint a view: live, attached, committed and ready. */
  const openReady = async () => {
    const { viewId } = await controller.open({ app: 'partner', route_id: 'home', panelNavigation: true })
    await settle()
    controller.setVisibility({ viewId, visible: true, overlayActive: false })
    controller.setBounds({ viewId, bounds: { x: 600, y: 60, width: 500, height: 600 } })
    const guest = guests.at(-1)!
    guest.url = `${ORIGIN}/home`
    guest.events.emit('did-finish-load')

    return { viewId, guest, view: views.at(-1)! }
  }

  const click = (guest: Guest) => guest.events.emit('before-mouse-event', {}, { type: 'mouseDown', button: 'left' })

  /** Offer one download to the partition's `will-download` handler, as Electron would. */
  const offer = (
    item: DownloadItemLike | null,
    contents: Guest | null,
    frame: DownloadFrameLike | null | undefined = contents?.mainFrame ?? null
  ) => {
    const event = { preventDefault: vi.fn<() => void>() }
    sessions.get(partition)!.willDownload!(event, item, contents, frame)

    return event
  }

  const notices = () => states.filter(state => state.notice !== undefined)

  return {
    controller,
    attached,
    states,
    guests,
    sessions,
    finished,
    directory,
    partition,
    openReady,
    click,
    offer,
    notices,
    settle,
    advance: (ms: number) => {
      clock += ms
    },
    switchAccount: () => {
      account = { ...account, generation: account.generation + 1 }
    },
    setLaunchOverride: (override: ((app: string, routeId: string) => Promise<AppLaunchIssue>) | null) => {
      launchOverride = override
    }
  }
}

const FILE = `${ORIGIN}/files/report.pdf`

/** `FILE` with userinfo, built at runtime so the source never spells a credentialed URL. */
function withUserinfo(username: string, password = ''): string {
  const url = new URL(FILE)
  url.username = username
  url.password = password

  return url.href
}

describe('app view downloads: accepted path', () => {
  it('asks where to save a person-triggered same-origin HTTPS download and never saves or opens silently', async () => {
    const f = fixture()
    const { guest } = await f.openReady()
    const item = downloadItem([`${ORIGIN}/download/7`, `${ORIGIN}/download/7/`, FILE], { filename: 'Q3 report.pdf' })

    f.click(guest)
    const event = f.offer(item, guest)

    expect(event.preventDefault).not.toHaveBeenCalled()
    expect(item.setSaveDialogOptions).toHaveBeenCalledTimes(1)
    expect(item.setSaveDialogOptions).toHaveBeenCalledWith({ defaultPath: path.join(DOWNLOADS_DIR, 'Q3 report.pdf') })
    expect(item.setSavePath).not.toHaveBeenCalled()
    expect(f.finished).not.toHaveBeenCalled()

    item.finish('completed', '/person/Desktop/Q3 report.pdf')
    expect(f.finished).toHaveBeenCalledTimes(1)
    expect(f.finished).toHaveBeenCalledWith('/person/Desktop/Q3 report.pdf')
    expect(f.notices()).toEqual([])
  })

  it('accepts Enter/Space activation keys, and refuses modifier keys, typing, shortcuts, right-click, context-menu, auto-repeat and other events', async () => {
    const f = fixture()
    const { guest } = await f.openReady()

    guest.events.emit('before-input-event', { preventDefault: () => {} }, { type: 'keyDown', key: 'Enter' })
    expect(f.offer(downloadItem([FILE]), guest).preventDefault).not.toHaveBeenCalled()

    guest.events.emit('before-input-event', { preventDefault: () => {} }, { type: 'keyDown', key: ' ' })
    expect(f.offer(downloadItem([FILE]), guest).preventDefault).not.toHaveBeenCalled()

    // Unrelated keyboard inputs (modifier-only, typing, shortcuts, auto-repeat) never arm a download.
    for (const input of [
      { type: 'keyDown', key: 'Shift' },
      { type: 'keyDown', key: 'Meta' },
      { type: 'keyDown', key: 'Control' },
      { type: 'keyDown', key: 'Alt' },
      { type: 'keyDown', key: 'a' },
      { type: 'keyDown', key: 'Escape' },
      { type: 'keyDown', key: 'Enter', meta: true },
      { type: 'keyDown', key: 'Enter', control: true },
      { type: 'keyDown', key: 'Enter', alt: true },
      { type: 'keyDown', key: 'Enter', isAutoRepeat: true }
    ]) {
      guest.events.emit('before-input-event', { preventDefault: () => {} }, input)
      expect(f.offer(downloadItem([FILE]), guest).preventDefault).toHaveBeenCalledTimes(1)
    }

    // Edit context-menu and non-primary mouse buttons never arm a download.
    guest.events.emit('context-menu', { preventDefault: () => {} }, {})
    expect(f.offer(downloadItem([FILE]), guest).preventDefault).toHaveBeenCalledTimes(1)

    guest.events.emit('before-mouse-event', {}, { type: 'mouseDown', button: 'right' })
    expect(f.offer(downloadItem([FILE]), guest).preventDefault).toHaveBeenCalledTimes(1)

    for (const type of ['mouseUp', 'mouseMove', 'mouseWheel', 'keyUp']) {
      guest.events.emit('before-mouse-event', {}, { type })
      guest.events.emit('before-input-event', { preventDefault: () => {} }, { type })
      expect(f.offer(downloadItem([FILE]), guest).preventDefault).toHaveBeenCalledTimes(1)
    }
  })

  it('requires Electron native user gesture and current top-frame same-origin provenance', async () => {
    const f = fixture()
    const { guest } = await f.openReady()

    // Native hasUserGesture=false is refused even after a real click.
    f.click(guest)
    expect(f.offer(downloadItem([FILE], { hasUserGesture: false }), guest).preventDefault).toHaveBeenCalledTimes(1)

    // Throwing hasUserGesture fails closed.
    f.click(guest)
    expect(
      f.offer(
        downloadItem([FILE], {
          hasUserGesture: () => {
            throw new Error('gone')
          }
        }),
        guest
      ).preventDefault
    ).toHaveBeenCalledTimes(1)

    // Missing frame, detached frame, subframe, stale frame token, or wrong frame origin are refused.
    for (const badFrame of [
      null,
      { ...guest.mainFrame!, detached: true },
      { ...guest.mainFrame!, parent: guest.mainFrame },
      { ...guest.mainFrame!, frameToken: 'stale-frame', routingId: 9999 },
      { ...guest.mainFrame!, origin: 'null' },
      { ...guest.mainFrame!, origin: '' },
      { ...guest.mainFrame!, origin: 'https://other.example' },
      { ...guest.mainFrame!, origin: CONNECT_ORIGIN }
    ]) {
      f.click(guest)
      expect(f.offer(downloadItem([FILE]), guest, badFrame).preventDefault).toHaveBeenCalledTimes(1)
    }

    // Missing, opaque, or cross-origin initiatorOrigin on DownloadItem is refused.
    for (const badOrigin of ['', 'null', 'http://partner.example', 'https://other.example', CONNECT_ORIGIN]) {
      f.click(guest)
      expect(f.offer(downloadItem([FILE], { initiatorOrigin: badOrigin }), guest).preventDefault).toHaveBeenCalledTimes(1)
    }
  })

  it('does not report a cancelled save panel, and reports an interrupted download without any detail', async () => {
    const f = fixture()
    const { viewId, guest } = await f.openReady()
    const cancelled = downloadItem([FILE])
    const interrupted = downloadItem([FILE])

    f.click(guest)
    f.offer(cancelled, guest)
    f.click(guest)
    f.offer(interrupted, guest)

    cancelled.finish('cancelled')
    expect(f.notices()).toEqual([])
    interrupted.finish('interrupted', '/person/Downloads/report.pdf.partial')
    expect(f.notices()).toEqual([{ viewId, status: 'ready', notice: 'download_failed' }])
    expect(f.finished).not.toHaveBeenCalled()
  })

  it('never finishes a completed download with no chosen path', async () => {
    const f = fixture()
    const { guest } = await f.openReady()
    const item = downloadItem([FILE])

    f.click(guest)
    f.offer(item, guest)
    item.finish('completed', '')
    expect(f.finished).not.toHaveBeenCalled()
  })

  it(`holds at most ${APP_VIEW_MAX_DOWNLOADS} downloads in flight per partition and frees a slot on done`, async () => {
    const f = fixture()
    const { viewId, guest } = await f.openReady()
    const items = Array.from({ length: APP_VIEW_MAX_DOWNLOADS }, () => downloadItem([FILE]))

    for (const item of items) {
      f.click(guest)
      expect(f.offer(item, guest).preventDefault).not.toHaveBeenCalled()
    }

    const extra = downloadItem([FILE])
    f.click(guest)
    expect(f.offer(extra, guest).preventDefault).toHaveBeenCalledTimes(1)
    expect(extra.setSaveDialogOptions).not.toHaveBeenCalled()
    expect(f.notices().at(-1)).toEqual({ viewId, status: 'ready', notice: 'download_busy' })

    // A repeated `done` never frees two slots.
    items[0]!.finish('completed', '/person/Downloads/report.pdf')
    items[0]!.finish('completed', '/person/Downloads/report.pdf')
    expect(f.finished).toHaveBeenCalledTimes(1)

    const next = downloadItem([FILE])
    f.click(guest)
    expect(f.offer(next, guest).preventDefault).not.toHaveBeenCalled()

    const again = downloadItem([FILE])
    f.click(guest)
    expect(f.offer(again, guest).preventDefault).toHaveBeenCalledTimes(1)
  })
})

describe('app view downloads: redirect chain', () => {
  const refusedChains: Array<[string, string[], { url?: string; connect?: boolean }?]> = [
    ['an opaque data: URL', ['data:application/pdf;base64,JVBERi0=']],
    ['an unproven blob: URL', [`blob:${ORIGIN}/0b6f0c1e-1111-4a4a-9b9b-2c2c2c2c2c2c`]],
    ['plain http on the same host', ['http://partner.example/files/report.pdf']],
    ['a file: URL', ['file:///etc/hosts']],
    ['about:blank', ['about:blank']],
    ['a javascript: URL', ['javascript:alert(1)']],
    ['an empty chain', []],
    ['a malformed hop', ['not a url']],
    ['embedded credentials', [withUserinfo('user', 'secret')]],
    ['a username alone', [withUserinfo('user')]],
    ['another port on the same host', ['https://partner.example:8443/files/report.pdf']],
    ['a cross-origin first hop', ['https://cdn.elsewhere.example/start', FILE]],
    ['a cross-origin middle hop', [`${ORIGIN}/download/7`, 'https://cdn.elsewhere.example/hop', FILE]],
    ['a cross-origin final hop', [`${ORIGIN}/download/7`, 'https://cdn.elsewhere.example/report.pdf']],
    ['a subdomain hop', [`${ORIGIN}/download/7`, 'https://files.partner.example/report.pdf']],
    ['a declared connect origin hop', [`${ORIGIN}/download/7`, `${CONNECT_ORIGIN}/report.pdf`], { connect: true }],
    ['a declared connect origin as the only hop', [`${CONNECT_ORIGIN}/report.pdf`], { connect: true }],
    ['a reported URL that is not the chain tail', [`${ORIGIN}/download/7`, FILE], { url: `${ORIGIN}/other.pdf` }]
  ]

  it.each(refusedChains)('refuses %s', async (_label, chain, options = {}) => {
    const f = fixture({ connect: options.connect === true })
    const { viewId, guest } = await f.openReady()
    const item = downloadItem(chain, options.url === undefined ? {} : { url: options.url })

    f.click(guest)
    const event = f.offer(item, guest)

    expect(event.preventDefault).toHaveBeenCalledTimes(1)
    expect(item.setSaveDialogOptions).not.toHaveBeenCalled()
    expect(item.setSavePath).not.toHaveBeenCalled()
    expect(f.notices()).toEqual([{ viewId, status: 'ready', notice: 'download_refused' }])
  })

  it('checks every hop with the pure chain predicate', () => {
    expect(appViewDownloadChainAllowed([FILE], undefined, ORIGIN)).toBe(true)
    expect(appViewDownloadChainAllowed([`${ORIGIN}/a`, FILE], FILE, ORIGIN)).toBe(true)
    expect(appViewDownloadChainAllowed(null, undefined, ORIGIN)).toBe(false)
    expect(appViewDownloadChainAllowed([42], undefined, ORIGIN)).toBe(false)
    expect(appViewDownloadChainAllowed([FILE], '', ORIGIN)).toBe(false)
    expect(appViewDownloadChainAllowed([FILE], undefined, 'not an origin')).toBe(false)
    expect(appViewDownloadChainAllowed(['wss://partner.example/socket'], undefined, ORIGIN)).toBe(false)
  })

  it('refuses when reading the chain throws', async () => {
    const f = fixture()
    const { guest } = await f.openReady()
    const item = downloadItem([FILE])

    item.getURLChain = () => {
      throw new Error('item gone')
    }

    f.click(guest)
    expect(f.offer(item, guest).preventDefault).toHaveBeenCalledTimes(1)
    expect(item.setSaveDialogOptions).not.toHaveBeenCalled()
  })
})

describe('app view downloads: person-triggered only', () => {
  it('refuses a download no gesture preceded', async () => {
    const f = fixture()
    const { guest } = await f.openReady()
    const item = downloadItem([FILE])

    expect(f.offer(item, guest).preventDefault).toHaveBeenCalledTimes(1)
    expect(item.setSaveDialogOptions).not.toHaveBeenCalled()
  })

  it('refuses once the gesture window has passed', async () => {
    const f = fixture()
    const { guest } = await f.openReady()

    f.click(guest)
    f.advance(APP_VIEW_DOWNLOAD_GESTURE_MS + 1)
    expect(f.offer(downloadItem([FILE]), guest).preventDefault).toHaveBeenCalledTimes(1)

    f.click(guest)
    f.advance(APP_VIEW_DOWNLOAD_GESTURE_MS)
    expect(f.offer(downloadItem([FILE]), guest).preventDefault).not.toHaveBeenCalled()
  })

  it('spends one gesture on at most one download attempt', async () => {
    const f = fixture()
    const { guest } = await f.openReady()

    f.click(guest)
    expect(f.offer(downloadItem([FILE]), guest).preventDefault).not.toHaveBeenCalled()
    expect(f.offer(downloadItem([FILE]), guest).preventDefault).toHaveBeenCalledTimes(1)

    // A refused attempt spends the gesture too: a page cannot probe and then retry.
    f.click(guest)
    expect(f.offer(downloadItem(['data:text/plain,x']), guest).preventDefault).toHaveBeenCalledTimes(1)
    expect(f.offer(downloadItem([FILE]), guest).preventDefault).toHaveBeenCalledTimes(1)
  })

  it('clears the gesture when a new document commits, but keeps it across an in-page navigation', async () => {
    const f = fixture()
    const { guest } = await f.openReady()

    f.click(guest)
    guest.events.emit('did-navigate-in-page', {}, `${ORIGIN}/home#files`, true)
    expect(f.offer(downloadItem([FILE]), guest).preventDefault).not.toHaveBeenCalled()

    f.click(guest)
    guest.events.emit('did-start-navigation', {}, `${ORIGIN}/other`, false, true)
    guest.events.emit('did-navigate', {}, `${ORIGIN}/other`, true)
    expect(f.offer(downloadItem([FILE]), guest).preventDefault).toHaveBeenCalledTimes(1)
  })

  it('keeps the gesture while a clicked link starts the navigation that turns into the download', async () => {
    const f = fixture()
    const { guest } = await f.openReady()

    f.click(guest)
    guest.events.emit('did-start-navigation', {}, `${ORIGIN}/download/7`, false, true)
    expect(f.offer(downloadItem([`${ORIGIN}/download/7`, FILE]), guest).preventDefault).not.toHaveBeenCalled()
  })

  it('clears the gesture when the view hides or is obstructed, even after it is shown again', async () => {
    const f = fixture()
    const { viewId, guest } = await f.openReady()

    f.click(guest)
    f.controller.setVisibility({ viewId, visible: false, overlayActive: false })
    f.controller.setVisibility({ viewId, visible: true, overlayActive: false })
    expect(f.attached.size).toBe(1)
    expect(f.offer(downloadItem([FILE]), guest).preventDefault).toHaveBeenCalledTimes(1)

    f.click(guest)
    f.controller.setVisibility({ viewId, visible: true, overlayActive: true })
    f.controller.setVisibility({ viewId, visible: true, overlayActive: false })
    expect(f.offer(downloadItem([FILE]), guest).preventDefault).toHaveBeenCalledTimes(1)
  })

  it('clears the gesture on an in-place reload', async () => {
    const f = fixture()
    const { viewId, guest } = await f.openReady()

    f.click(guest)
    guest.reload = () => guest.events.emit('did-start-navigation', {}, guest.url, false, true)
    await f.controller.reload(viewId)
    guest.events.emit('did-navigate', {}, `${ORIGIN}/home`, true)
    guest.events.emit('did-finish-load')
    expect(f.offer(downloadItem([FILE]), guest).preventDefault).toHaveBeenCalledTimes(1)
  })

  it('ignores input on a view that is not shown', async () => {
    const f = fixture()
    const { viewId, guest } = await f.openReady()

    f.controller.setVisibility({ viewId, visible: false, overlayActive: false })
    f.click(guest)
    f.controller.setVisibility({ viewId, visible: true, overlayActive: false })
    expect(f.offer(downloadItem([FILE]), guest).preventDefault).toHaveBeenCalledTimes(1)
  })
})

describe('app view downloads: view eligibility', () => {
  it('refuses everything when the host supplies no downloads folder', async () => {
    const f = fixture({ downloads: false })
    const { guest } = await f.openReady()
    const item = downloadItem([FILE])

    f.click(guest)
    expect(f.offer(item, guest).preventDefault).toHaveBeenCalledTimes(1)
    expect(item.setSaveDialogOptions).not.toHaveBeenCalled()
  })

  it('refuses a missing item or source contents, and a destroyed or unknown guest', async () => {
    const f = fixture()
    const { guest } = await f.openReady()

    f.click(guest)
    expect(f.offer(null, guest).preventDefault).toHaveBeenCalledTimes(1)
    f.click(guest)
    expect(f.offer(downloadItem([FILE]), null).preventDefault).toHaveBeenCalledTimes(1)

    const stranger = { ...guest, id: 9_999 } as typeof guest
    f.click(guest)
    expect(f.offer(downloadItem([FILE]), stranger).preventDefault).toHaveBeenCalledTimes(1)
  })

  it('refuses while the view is hidden, obstructed or detached', async () => {
    const f = fixture()
    const { viewId, guest } = await f.openReady()

    f.click(guest)
    f.controller.setVisibility({ viewId, visible: false, overlayActive: false })
    expect(f.offer(downloadItem([FILE]), guest).preventDefault).toHaveBeenCalledTimes(1)

    f.controller.setVisibility({ viewId, visible: true, overlayActive: true })
    f.click(guest)
    expect(f.offer(downloadItem([FILE]), guest).preventDefault).toHaveBeenCalledTimes(1)
  })

  it('refuses while the view is still launching', async () => {
    const f = fixture()
    const { viewId } = await f.controller.open({ app: 'partner', route_id: 'home', panelNavigation: true })
    await f.settle()
    f.controller.setVisibility({ viewId, visible: true, overlayActive: false })
    f.controller.setBounds({ viewId, bounds: { x: 600, y: 60, width: 500, height: 600 } })
    const guest = f.guests.at(-1)!

    f.click(guest)
    expect(f.offer(downloadItem([FILE]), guest).preventDefault).toHaveBeenCalledTimes(1)
  })

  it('refuses after the page failed', async () => {
    const f = fixture()
    const { viewId, guest } = await f.openReady()

    guest.events.emit('did-fail-load', {}, -105, 'failed', `${ORIGIN}/home`, true)
    f.click(guest)
    expect(f.offer(downloadItem([FILE]), guest).preventDefault).toHaveBeenCalledTimes(1)
    expect(f.notices().at(-1)).toEqual({ viewId, status: 'error', notice: 'download_refused' })
  })

  it('refuses for a closed, revoked or stale view and sends no notice for a view that is gone', async () => {
    const closed = fixture()
    const one = await closed.openReady()
    closed.click(one.guest)
    await closed.controller.close(one.viewId)
    expect(closed.offer(downloadItem([FILE]), one.guest).preventDefault).toHaveBeenCalledTimes(1)
    expect(closed.notices()).toEqual([])

    const revoked = fixture()
    const two = await revoked.openReady()
    revoked.click(two.guest)
    const revoking = revoked.controller.revokeApp({ accountKey: ACCOUNT_KEY, generation: 1, app: 'partner' })
    expect(revoked.offer(downloadItem([FILE]), two.guest).preventDefault).toHaveBeenCalledTimes(1)
    await revoking
    expect(revoked.notices()).toEqual([])

    const stale = fixture()
    const three = await stale.openReady()
    stale.click(three.guest)
    stale.switchAccount()
    expect(stale.offer(downloadItem([FILE]), three.guest).preventDefault).toHaveBeenCalledTimes(1)
    expect(stale.notices()).toEqual([])
  })

  it('refuses during account hand-off and after dispose', async () => {
    const handoff = fixture()
    const one = await handoff.openReady()
    handoff.click(one.guest)
    const revocation = handoff.controller.revokeAccount({ accountKey: ACCOUNT_KEY, generation: 1 })
    expect(handoff.offer(downloadItem([FILE]), one.guest).preventDefault).toHaveBeenCalledTimes(1)
    await revocation

    const disposed = fixture()
    const two = await disposed.openReady()
    disposed.click(two.guest)
    disposed.controller.dispose()
    expect(disposed.offer(downloadItem([FILE]), two.guest).preventDefault).toHaveBeenCalledTimes(1)
  })
})

describe('app view downloads: teardown cancels synchronously', () => {
  const started = async (f: ReturnType<typeof fixture>, options: { cancelEmitsDone?: boolean } = {}) => {
    const opened = await f.openReady()
    const item = downloadItem([FILE], options)
    f.click(opened.guest)
    expect(f.offer(item, opened.guest).preventDefault).not.toHaveBeenCalled()

    return { ...opened, item }
  }

  it('cancels on close and never finishes afterwards', async () => {
    const f = fixture()
    const { viewId, item } = await started(f)

    const closing = f.controller.close(viewId)
    expect(item.cancel).toHaveBeenCalledTimes(1)
    await closing
    item.finish('completed', '/person/Downloads/report.pdf')
    expect(f.finished).not.toHaveBeenCalled()
    expect(f.notices()).toEqual([])
  })

  it('cancels on revokeApp before any await, and frees the partition slots', async () => {
    const f = fixture()
    const { item } = await started(f)
    const silent = downloadItem([FILE], { cancelEmitsDone: false })
    f.click(f.guests.at(-1)!)
    f.offer(silent, f.guests.at(-1)!)

    const revoking = f.controller.revokeApp({ accountKey: ACCOUNT_KEY, generation: 1, app: 'partner' })
    expect(item.cancel).toHaveBeenCalledTimes(1)
    expect(silent.cancel).toHaveBeenCalledTimes(1)
    await revoking
    silent.finish('completed', '/person/Downloads/report.pdf')
    expect(f.finished).not.toHaveBeenCalled()

    // A fresh view of the same app starts with every slot free.
    const reopened = await f.openReady()

    for (let index = 0; index < APP_VIEW_MAX_DOWNLOADS; index += 1) {
      f.click(reopened.guest)
      expect(f.offer(downloadItem([FILE]), reopened.guest).preventDefault).not.toHaveBeenCalled()
    }
  })

  it('cancels on revokeAccount before any await', async () => {
    const f = fixture()
    const { item } = await started(f)

    const revocation = f.controller.revokeAccount({ accountKey: ACCOUNT_KEY, generation: 1 })
    expect(item.cancel).toHaveBeenCalledTimes(1)
    await revocation
    item.finish('completed', '/person/Downloads/report.pdf')
    expect(f.finished).not.toHaveBeenCalled()
  })

  it('cancels on dispose', async () => {
    const f = fixture()
    const { item } = await started(f)

    f.controller.dispose()
    expect(item.cancel).toHaveBeenCalledTimes(1)
    item.finish('completed', '/person/Downloads/report.pdf')
    expect(f.finished).not.toHaveBeenCalled()
  })

  it('never finishes a download that completes after the account generation moved on', async () => {
    const f = fixture()
    const { item } = await started(f)

    f.switchAccount()
    item.finish('completed', '/person/Downloads/report.pdf')
    expect(f.finished).not.toHaveBeenCalled()
  })

  it('tolerates an item whose cancel throws', async () => {
    const f = fixture()
    const { viewId, item } = await started(f)
    item.cancel.mockImplementation(() => {
      throw new Error('already finished')
    })

    await expect(f.controller.close(viewId)).resolves.toBeUndefined()
    expect(item.cancel).toHaveBeenCalledTimes(1)
  })

  it('cancels when a confirmed new binding recreates the view', async () => {
    let linked = false

    const f = fixture({
      panelLink: async (_app, begin) =>
        begin
          ? { profile: 'atum.bot-panel-status/1', attempt_id: 'attempt-1', state: 'pending', binding_revision: 1 }
          : linked
            ? { profile: 'atum.bot-panel-status/1', attempt_id: 'attempt-1', state: 'linked', binding_revision: 2 }
            : { profile: 'atum.bot-panel-status/1', attempt_id: 'attempt-1', state: 'pending', binding_revision: 1 }
    })

    // Electron may still report `completed` after a forced cancel: it must never finish.
    const { viewId, guest, item } = await started(f, { cancelEmitsDone: false })
    let cancelsBeforeClose = -1
    guest.events.once('destroyed', () => {
      cancelsBeforeClose = item.cancel.mock.calls.length
    })

    // The page sits on its one-time launch document, so Reload relaunches; the platform now
    // answers not_linked and the panel link flow confirms a new binding revision.
    guest.url = `${ORIGIN}${LAUNCH_PATH}?code=1`
    f.setLaunchOverride(async () => {
      throw new AppSurfaceError('not_linked', 409)
    })
    void f.controller.reload(viewId)
    await vi.waitFor(() => expect(f.states.some(state => state.error === 'not_linked')).toBe(true))
    // Both reload supersession and entering the error state cancel the prior download immediately.
    expect(item.cancel).toHaveBeenCalledTimes(1)

    f.setLaunchOverride(async () => ({ launchUrl: `${ORIGIN}${LAUNCH_PATH}?code=9`, expiresAt: Number.MAX_SAFE_INTEGER }))
    linked = true
    await vi.waitFor(() => expect(f.guests).toHaveLength(2))
    // Cancelled before the old guest closed, not later by the partition wipe.
    expect(cancelsBeforeClose).toBe(1)
    expect(item.cancel).toHaveBeenCalledTimes(1)
    item.finish('completed', '/person/Downloads/report.pdf')
    expect(f.finished).not.toHaveBeenCalled()
  })
})

describe('app view downloads: notices carry no URL, path or file name', () => {
  it('cancels active downloads on route supersession and load errors, and ignores late done callbacks', async () => {
    const f = fixture()
    const { viewId, guest } = await f.openReady()
    const onRouteA = downloadItem([FILE], { cancelEmitsDone: false })

    f.click(guest)
    expect(f.offer(onRouteA, guest).preventDefault).not.toHaveBeenCalled()

    // Switching to another route reuses the view but immediately cancels Route A's download.
    const next = await f.controller.open({ app: 'partner', route_id: 'docs', panelNavigation: true })
    expect(next.viewId).toBe(viewId)
    expect(onRouteA.cancel).toHaveBeenCalledTimes(1)

    // Complete Route B, then deliver late done events from Route A: neither Dock nor notices fire.
    await f.settle()
    guest.url = `${ORIGIN}/docs`
    guest.events.emit('did-navigate', {}, `${ORIGIN}/docs`, true)
    guest.events.emit('did-finish-load')
    onRouteA.finish('completed', '/person/Downloads/stale-a.pdf')
    expect(f.finished).not.toHaveBeenCalled()
    expect(f.notices()).toEqual([])

    // Start a download on Route B, then trigger a main-frame load failure: cancelled immediately.
    const onRouteB = downloadItem([FILE], { cancelEmitsDone: false })
    f.click(guest)
    expect(f.offer(onRouteB, guest).preventDefault).not.toHaveBeenCalled()
    guest.events.emit('did-fail-load', {}, -105, 'failed', `${ORIGIN}/docs`, true)
    expect(onRouteB.cancel).toHaveBeenCalledTimes(1)

    // Late interrupted/completed callbacks after error never emit download_failed or call finished.
    onRouteB.finish('interrupted', '/person/Downloads/stale-b.pdf')
    expect(f.finished).not.toHaveBeenCalled()
    expect(f.notices()).toEqual([])
  })

  it('cancels active downloads synchronously on in-place reload and ignores late done callbacks', async () => {
    const f = fixture()
    const { viewId, guest } = await f.openReady()
    const active = downloadItem([FILE], { cancelEmitsDone: false })

    f.click(guest)
    expect(f.offer(active, guest).preventDefault).not.toHaveBeenCalled()

    guest.reload = vi.fn(() => {
      guest.events.emit('did-start-navigation', {}, guest.url, false, true)
    })

    await f.controller.reload(viewId)
    expect(guest.reload).toHaveBeenCalledTimes(1)
    expect(active.cancel).toHaveBeenCalledTimes(1)

    // Even after the reloaded page finishes, a late completion from the pre-reload item is ignored.
    guest.events.emit('did-navigate', {}, `${ORIGIN}/home`, true)
    guest.events.emit('did-finish-load')
    active.finish('completed', '/person/Downloads/pre-reload.pdf')
    expect(f.finished).not.toHaveBeenCalled()
    expect(f.notices()).toEqual([])
  })

  it('sends only the closed notice vocabulary over the state channel', async () => {
    const f = fixture()
    const { guest } = await f.openReady()
    const secretName = 'payroll-2026-secret.pdf'

    f.offer(downloadItem([`${ORIGIN}/files/${secretName}?token=abc`], { filename: secretName }), guest)
    f.click(guest)
    f.offer(downloadItem(['https://cdn.elsewhere.example/leak?sig=xyz'], { filename: secretName }), guest)

    const interrupted = downloadItem([`${ORIGIN}/files/${secretName}`], { filename: secretName })
    f.click(guest)
    f.offer(interrupted, guest)
    interrupted.finish('interrupted', `/person/Downloads/${secretName}`)

    const notices = f.notices()
    expect(notices.map(notice => notice.notice)).toEqual(['download_refused', 'download_refused', 'download_failed'])

    for (const notice of notices) {
      expect(Object.keys(notice).sort()).toEqual(['notice', 'status', 'viewId'])
    }

    const serialized = JSON.stringify(f.states)

    for (const forbidden of [ORIGIN, 'partner.example', 'elsewhere', secretName, 'token', 'sig=', DOWNLOADS_DIR, '/person/']) {
      expect(serialized).not.toContain(forbidden)
    }
  })
})

describe('download file names', () => {
  it.each([
    ['../../etc/passwd', 'passwd'],
    ['..\\..\\Windows\\system.ini', 'system.ini'],
    ['folder/inner/report.pdf', 'report.pdf'],
    ['a\u0000b.pdf', 'a_b.pdf'],
    ['line\nbreak\r.pdf', 'line_break_.pdf'],
    ['tab\there\u007f\u0085.pdf', 'tab_here__.pdf'],
    ['invoice\u202Efdp.exe', 'invoicefdp.exe'],
    ['\u2066hidden\u2069\u200B\u200F\uFEFFname.txt', 'hiddenname.txt'],
    ['mac:colon.txt', 'mac_colon.txt'],
    ['.bashrc', 'bashrc'],
    ['...', 'download'],
    ['  .  spaced.txt  ', 'spaced.txt'],
    ['report.pdf...', 'report.pdf'],
    ['trailing-space.txt   ', 'trailing-space.txt'],
    ['CON', '_CON'],
    ['con.txt', '_con.txt'],
    ['NUL.pdf', '_NUL.pdf'],
    ['com1.log', '_com1.log'],
    ['LPT9.tar.gz', '_LPT9.tar.gz'],
    ['console.txt', 'console.txt'],
    ['', 'download'],
    ['/', 'download'],
    ['folder/', 'download']
  ])('sanitizes %j to %j', (input, expected) => {
    expect(safeDownloadName(input)).toBe(expected)
  })

  it('handles non-string input and bounds UTF-8 byte length without splitting code points', () => {
    expect(safeDownloadName(undefined)).toBe('download')
    expect(safeDownloadName(null)).toBe('download')
    // Each emoji is 4 UTF-8 bytes, so 200 bytes holds 50 whole emoji.
    expect(safeDownloadName(`${'😀'.repeat(250)}.pdf`)).toBe('😀'.repeat(50))
    expect(Buffer.byteLength(safeDownloadName(`${'😀'.repeat(250)}.pdf`), 'utf8')).toBeLessThanOrEqual(200)
  })

  it('is the same sanitizer browser tabs use', () => {
    expect(consumerBrowserDownloadName('../a\u202Eb.txt')).toBe(safeDownloadName('../a\u202Eb.txt'))
  })

  it('passes the sanitized name to the save panel', async () => {
    const f = fixture()
    const { guest } = await f.openReady()
    const item = downloadItem([FILE], { filename: '../..\\.secret\u202Eexe.pdf' })

    f.click(guest)
    f.offer(item, guest)
    expect(item.setSaveDialogOptions).toHaveBeenCalledWith({ defaultPath: path.join(DOWNLOADS_DIR, 'secretexe.pdf') })
  })
})
