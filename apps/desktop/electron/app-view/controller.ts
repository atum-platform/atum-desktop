/**
 * app-view/controller.ts
 *
 * Main-process authority for app views (slice 3 of the app-launch design,
 * `docs/APP-LAUNCH-SLICE3-PLAN.md` rev 3).
 *
 * Every app view is a `WebContentsView` main creates, navigates, and
 * destroys. The renderer asks for `{app, route_id}`, receives an opaque
 * `viewId`, and from then on reports only bounds and visibility; it never
 * learns an origin, a path, or the one-time launch URL, and it cannot make
 * the guest navigate. Everything that decides what a view may show comes
 * from the server-authored manifest (`AtumAppSurfacesClient.manifest`) and
 * the platform's launch answer (`launch`).
 *
 * Isolation: persisted state lives in `persist:atum-app-<accountKey>-<app>`.
 * Account hand-off (`revokeAccount`) blocks new opens, destroys every guest
 * of the outgoing account, awaits their destruction, then clears each
 * partition behind a deny-all request filter. Every asynchronous
 * continuation revalidates `{accountKey, generation, viewId}` before acting.
 *
 * This module depends on Electron only through the small interfaces below so
 * the whole lifecycle is testable with fakes.
 */

import { randomBytes, randomUUID } from 'node:crypto'
import path from 'node:path'

import { appManageRouteIds } from '../../shared/app-manage'
import { appPanelContextRoute } from '../../shared/app-panel-context'
import {
  APP_VIEW_IPC,
  type AppViewBounds,
  type AppViewBoundsInput,
  type AppViewError,
  type AppViewNotice,
  type AppViewOpenInput,
  type AppViewOpenResult,
  type AppViewState,
  type AppViewVisibilityInput
} from '../../shared/app-view/ipc'
import {
  APP_LAUNCH_REFUSALS,
  appendAtumStartParam,
  type AppLaunchIssue,
  type AppManifestResponse,
  appViewTransportFailure,
  type BotPanelStatus,
  stripAtumStartParam
} from '../../shared/app-view/protocol'
import { assertSafeBrowserRequestUrl, clampBrowserBounds, scaleBrowserBounds } from '../../shared/browser/policy'
import { ATUM_SHELL_HEADER_HEIGHT } from '../atum-window-mode'
import { nextPopupWindow } from '../consumer-browser/lifecycle'
import { safeDownloadName } from '../download-name'
import { mayFocusViewContents } from '../matrix/window-focus'

import { type AppViewEgress, createAppViewEgress, type EgressSession } from './egress'
import { type AppViewPanelContextSnapshot, createPanelContextTracker, type PanelContextPage, type PanelContextTracker } from './panel-context'
import { appViewPartition, type DirectoryEntry, discoverAppViewPartitions, forEachBounded, isAppId } from './partitions'
import {
  type AppViewTelemetryOutcome,
  type AppViewTelemetryRecord,
  type AppViewTelemetryRung,
  sanitizeAppViewTelemetry
} from './telemetry'

/**
 * Everything about a manifest that decides what a view may reach: the origin
 * it navigates, the version that granted its reach, and the reach itself.
 * A view is bound to the fingerprint it opened under, so a later manifest
 * that grants differently cannot be adopted underneath it.
 */
function networkPolicyFingerprint(manifest: AppManifestResponse): string {
  const origins = manifest.network_origins
    .filter(entry => entry.kinds.includes('connect'))
    .map(entry => entry.origin)
    .sort()

  return JSON.stringify([manifest.web_origin, manifest.manifest.app.app_version_id, origins, manifest.manifest.launch, manifest.manifest.embed])
}

/**
 * The only request classes a declared `connect` origin may be reached through.
 * A positive list, never "anything but a main frame": that would admit
 * scripts, subframes, workers, images, media, beacons and CSP reports, and
 * every ambiguous class Chromium reports as `other`.
 */
const CONNECT_RESOURCE_TYPES = new Set(['xhr', 'webSocket'])

const MAX_RETRY_DELAY_MS = 30_000
const CLEAR_CONCURRENCY = 4
/** A guest normally emits `destroyed` synchronously after `close()`. A broken
 * Electron guest must not hold an account-revocation barrier forever. */
export const APP_VIEW_DESTROY_GRACE_MS = 1_500
/** A lapsed panel-context grant is asked for again at most this often. */
const PANEL_CONTEXT_REFRESH_MS = 60_000
/** The renderer paints the titlebar; a view may never cover that band. */
export const APP_VIEW_TOP_INSET_DIPS = ATUM_SHELL_HEADER_HEIGHT
/** At most this many downloads at once per app partition; a page cannot queue more. */
export const APP_VIEW_MAX_DOWNLOADS = 3
/**
 * A download is honoured only this soon after the person's own native input (mouse down, key down,
 * context menu) on the same guest and document. Page script cannot synthesize that input.
 */
export const APP_VIEW_DOWNLOAD_GESTURE_MS = 5_000

// ---------------------------------------------------------------------------
// Electron seams
// ---------------------------------------------------------------------------

export interface WebRequestLike {
  onBeforeRequest: (
    filter: { urls: string[] },
    listener: (
      details: { url: string; resourceType: string },
      callback: (response: { cancel?: boolean }) => void
    ) => void
  ) => void
  onHeadersReceived: (
    filter: { urls: string[] },
    listener: (
      details: {
        url: string
        resourceType: string
        statusCode: number
        responseHeaders?: Record<string, string[] | string>
        webContentsId?: number
      },
      callback: (response: { cancel?: boolean }) => void
    ) => void
  ) => void
  /** Scoped header rewrite: Atum's locale rides only on requests to the app's own origin. */
  onBeforeSendHeaders?: (
    filter: { urls: string[] },
    listener: (
      details: { url: string; requestHeaders: Record<string, string> },
      callback: (response: { requestHeaders?: Record<string, string> }) => void
    ) => void
  ) => void
}

export interface SessionLike extends EgressSession {
  webRequest: WebRequestLike
  setPermissionCheckHandler: (handler: (() => boolean) | null) => void
  setPermissionRequestHandler: (
    handler: ((contents: unknown, permission: string, callback: (granted: boolean) => void) => void) | null
  ) => void
  setDevicePermissionHandler?: (handler: (() => boolean) | null) => void
  on: (
    event: 'will-download',
    listener: (
      event: { preventDefault: () => void },
      item?: DownloadItemLike | null,
      webContents?: { id: number; isDestroyed: () => boolean; mainFrame?: DownloadFrameLike | null } | null,
      frame?: DownloadFrameLike | null
    ) => void
  ) => void
  clearStorageData: () => Promise<void>
  clearCache: () => Promise<void>
}

/** The part of Electron's `WebFrameMain` used to verify top-frame, same-origin download provenance. */
export interface DownloadFrameLike {
  readonly detached?: boolean
  readonly parent?: unknown | null
  readonly origin?: string
  readonly frameToken?: string
  readonly processId?: number
  readonly routingId?: number
}

/**
 * The part of Electron's `DownloadItem` an app view may touch. There is deliberately no
 * `setSavePath`: nothing reaches disk without the person choosing where in the native save panel,
 * and nothing is ever opened automatically.
 */
export interface DownloadItemLike {
  getURL?: () => string
  getURLChain: () => string[]
  getFilename: () => string
  getSavePath: () => string
  hasUserGesture: () => boolean
  getInitiatorOrigin: () => string
  setSaveDialogOptions: (options: { defaultPath?: string }) => void
  cancel: () => void
  once: (event: 'done', listener: (event: unknown, state: 'completed' | 'cancelled' | 'interrupted') => void) => void
}

export interface GuestContentsLike {
  id: number
  getURL?: () => string
  mainFrame?: DownloadFrameLike | null
  navigationHistory?: {
    canGoBack(): boolean
    goBack(): void
    canGoForward(): boolean
    goForward(): void
    clear?: () => void
    getActiveIndex?: () => number
    getEntryAtIndex?: (index: number) => { url?: string } | null | undefined
  }
  /** Reloads the current document. Never used while that document may be a launch URL. */
  reload?: () => void
  /** Stops any in-flight load when reusing a view for a new navigation intent. */
  stop?: () => void
  /** OS process ID of the guest renderer, used to read device RSS telemetry. */
  getOSProcessId?: () => number
  isDestroyed: () => boolean
  isLoadingMainFrame?: () => boolean
  loadURL: (url: string) => Promise<void>
  close: () => void
  focus: () => void
  /** Whether focus actually landed on this guest (a declined focus never opens its edit menu). */
  isFocused?: () => boolean
  /** Editing commands bound to this exact guest, never to whichever contents is focused. */
  cut?: () => void
  copy?: () => void
  paste?: () => void
  selectAll?: () => void
  send?: (channel: string, payload: unknown) => void
  setWebRTCIPHandlingPolicy: (policy: 'disable_non_proxied_udp') => void
  on: (event: string, listener: (...args: any[]) => void) => void
  once: (event: string, listener: (...args: any[]) => void) => void
  setWindowOpenHandler: (handler: (details: { url: string }) => { action: 'deny' }) => void
}

export interface AppViewLike {
  webContents: GuestContentsLike
  setBounds: (bounds: AppViewBounds) => void
  setVisible: (visible: boolean) => void
  /** The native layer's own corners: the renderer's rounded card cannot clip a view drawn above it. */
  setBorderRadius?: (radius: number) => void
  /** Painted under the guest's first document so a loading page shows the host ground, never white. */
  setBackgroundColor?: (color: string) => void
}

export interface HostWindowLike {
  isDestroyed: () => boolean
  /** Whether the window is the focused one: a view takes keyboard focus only then (window-focus.ts). */
  isFocused: () => boolean
  getContentBounds: () => { width: number; height: number }
  contentView: {
    // Electron's concrete `View` has framework event members beyond the small
    // app-view seam. Keep that vendor surface at this boundary.
    addChildView: (view: any) => void
    removeChildView: (view: any) => void
  }
  webContents: { id: number; send: (channel: string, payload: unknown) => void; focus?: () => void }
  once: (event: 'closed', listener: () => void) => void
}

export interface AppViewWebPreferences {
  partition: string
  contextIsolation: true
  sandbox: true
  nodeIntegration: false
  devTools: false
  navigateOnDragDrop: false
  webSecurity: true
  allowRunningInsecureContent: false
  spellcheck: false
  preload?: string
  additionalArguments?: string[]
}

export interface AppViewIpcEvent {
  sender: { id: number }
}

export interface AppViewControllerDeps {
  /** Matrix's CSS-to-DIP scale. Legacy fixed-scale hosts keep the default 1. */
  zoomFactor?: () => number
  createView: (preferences: AppViewWebPreferences) => AppViewLike
  sessionFromPartition: (partition: string) => SessionLike
  hostWindow: () => HostWindowLike | null
  ipcMain: {
    handle: (channel: string, listener: (event: AppViewIpcEvent, ...args: any[]) => unknown) => void
    removeHandler: (channel: string) => void
  }
  /** `null` until the account runtime is installed; app views fail closed then. */
  surfaces: () => {
    manifest: (app: string) => Promise<AppManifestResponse>
    launch: (app: string, routeId: string) => Promise<AppLaunchIssue>
    panelLink?: (app: string, begin: boolean) => Promise<BotPanelStatus | null>
  } | null
  /** The active account's local key and generation, or `null` when none is active. */
  account: () => { accountKey: string; generation: number } | null
  /** Legacy callers may pass a static catalog; Matrix supplies its live authenticated catalog. */
  knownAppIds: readonly string[] | (() => readonly string[])
  /** Main proves Bot API room/catalog evidence; only unlinked v1 cold views may use the plain-page path. */
  openRouteWithoutSession?: (app: string, routeId: string) => boolean
  /** Evict cached workspace/manifest state after a Bot API panel link confirms a new binding revision. */
  onBindingChanged?: (app: string) => Promise<void> | void
  /**
   * The standing `atum.panel-context/1` grant for an app, and the visible room when that room is
   * the app's own one-to-one bot chat. Synchronous and network-free. Absent or `null`: no view of
   * that app ever says which page is open.
   */
  panelContext?: (app: string) => { surface: AppManifestResponse; expiresAt: number; roomId: string } | null
  panelPreload?: string
  userDataPath: string
  readDirectory: (path: string) => Promise<DirectoryEntry[] | null>
  openExternal: (url: string) => Promise<void>
  /** Test seam; production always uses the pinned-address CONNECT transport. */
  createEgress?: typeof createAppViewEgress
  now?: () => number
  randomId?: () => string
  sleep?: (ms: number) => Promise<void>
  /** Return focus to the host selection after the guest's explicit host shortcut. */
  onReturnToHost?: () => void
  /**
   * Pops a native edit menu over the host window. Each item's `run` acts on the guest that raised
   * it and re-checks that guest is live. `onClosed` fires on `menu-will-close`. The returned handle
   * lets the controller dismiss the menu the moment its guest hides, detaches, closes or is revoked.
   */
  showEditMenu?: (items: AppViewEditMenuCommand[], onClosed: () => void) => AppViewEditMenuHandle | null | undefined
  /** Privacy-safe P0 device timing, memory, crash and idle telemetry (closed vocabulary only). */
  onTelemetry?: (record: AppViewTelemetryRecord) => void
  /** Optional guest process working set reader in KiB for P0 RSS telemetry. */
  guestMemoryKb?: (pid: number) => number | undefined
  /**
   * App views may download what the person asked for (A4-S3): the save panel starts in this folder
   * and the person picks where each file goes. `finished` gets the chosen path of a completed file
   * (the Dock bounce on macOS). Absent, every download is refused.
   */
  downloads?: { directory: () => string; finished?: (file: string) => void }
}

export interface AppViewEditMenuCommand extends AppViewEditMenuItem {
  /** Runs the edit command on the originating guest only, and only while it is current and attached. */
  run: () => void
}

export interface AppViewEditMenuHandle {
  close: () => void
}

/** The edit commands offered: each runs on the guest's own contents, never app code or a clipboard API. */
export type AppViewEditRole = 'cut' | 'copy' | 'paste' | 'selectAll'

export interface AppViewEditMenuItem {
  role: AppViewEditRole
  enabled: boolean
}

export interface AppViewContextMenuParams {
  isEditable?: boolean
  selectionText?: string
  editFlags?: { canCut?: boolean; canCopy?: boolean; canPaste?: boolean; canSelectAll?: boolean }
}

/** Cut/Copy/Paste/Select All in an editable field, Copy on a selection, nothing anywhere else. */
export function appViewEditMenu(params: AppViewContextMenuParams | undefined): AppViewEditMenuItem[] {
  const flags = params?.editFlags ?? {}

  if (params?.isEditable) {
    return [
      { role: 'cut', enabled: flags.canCut !== false },
      { role: 'copy', enabled: flags.canCopy !== false },
      { role: 'paste', enabled: flags.canPaste !== false },
      { role: 'selectAll', enabled: flags.canSelectAll !== false }
    ]
  }

  return params?.selectionText?.trim() ? [{ role: 'copy', enabled: true }] : []
}

/** Atum's interface locales onto `Accept-Language` (Chromium adds the q-values). */
const ACCEPT_LANGUAGES: Record<string, string> = {
  en: 'en-US,en',
  vi: 'vi-VN,vi,en',
  ja: 'ja-JP,ja,en',
  zh: 'zh-CN,zh,en',
  'zh-hant': 'zh-TW,zh-Hant,zh,en'
}

export function appViewAcceptLanguages(locale: unknown): string | null {
  return typeof locale === 'string' && Object.hasOwn(ACCEPT_LANGUAGES, locale) ? ACCEPT_LANGUAGES[locale]! : null
}

/**
 * Query names that mark a one-time launch or sign-in document. A page still carrying one (or any
 * name its own launch URL carried) is never reloaded in place: Reload launches afresh instead.
 */
const LAUNCH_QUERY_KEYS: ReadonlySet<string> = new Set([
  'code',
  'launch_code',
  'token',
  'state',
  'session_token',
  'ticket',
  'nonce',
  'id_token',
  'access_token'
])

/** `/launch` and `/launch/` are the same document for the reload and history guards. */
function normalizedPath(path: string): string {
  return path.replace(/\/+$/, '') || '/'
}

function sameNavigationTarget(actualUrl: string, expectedUrl: string): boolean {
  if (actualUrl === expectedUrl) {
    return true
  }

  try {
    const actual = new URL(actualUrl)
    const expected = new URL(expectedUrl)

    return actual.origin === expected.origin && actual.pathname === expected.pathname && actual.search === expected.search
  } catch {
    return false
  }
}

/** A cosmetic first-paint ground is a plain opaque hex colour or nothing. */
export function appViewBackground(value: unknown): string | null {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : null
}

// ---------------------------------------------------------------------------
// Records
// ---------------------------------------------------------------------------

interface IntentGuard {
  accountKey: string
  generation: number
  app: string
  attachmentId: number
  intentId: number
}

interface DocumentGuard extends IntentGuard {
  documentId: number
}

interface ViewTelemetryState {
  rung: AppViewTelemetryRung
  intentId: number
  startedAt: number
  manifestMs?: number
  launchMs?: number
  loadStartedAt?: number
  settled: boolean
}

interface ViewRecord {
  viewId: string
  app: string
  routeId: string
  accountKey: string
  generation: number
  partition: string
  partitionEpoch: number
  webOrigin: string
  /** `networkPolicyFingerprint` of the manifest this view opened under. */
  networkPolicy: string
  view: AppViewLike
  attached: boolean
  visible: boolean
  overlayActive: boolean
  bounds: AppViewBounds | null
  /** The host card's corner radius in DIPs, and the one the current native view already wears. */
  cornerRadius: number
  appliedCornerRadius: number
  status: AppViewState['status']
  /** Set once `loadURL` for a launch has begun: from here a failure never means "unredeemed". */
  navigationBegun: boolean
  /** One automatic retry per user operation. */
  retryUsed: boolean
  /** The exact launch URL whose main-frame response may carry a catalog app's landing header. */
  expectedLanding: string | null
  /** Full continuation guard for `expectedLanding` correlation. */
  expectedLandingGuard: DocumentGuard | null
  /** Path of the last one-time launch URL this view navigated: a document there is never reloaded. */
  launchPath: string | null
  /** Query names the launch URL carried: a document still carrying any of them is never reloaded. */
  launchParams: string[]
  /** Normalized launch paths ever navigated on this view: back/forward may never revisit them. */
  seenLaunchPaths: Set<string>
  /** Query names ever carried by a launch URL on this view: back/forward may never revisit them. */
  seenLaunchParams: Set<string>
  /** Minimum navigationHistory index reachable by Back for the current intent. */
  historyFloorIndex: number
  /** True until the current intent commits its first navigable app landing and establishes the floor. */
  floorPending: boolean
  /** True between calling loadURL/reload and Chromium confirming did-start-navigation for this intent. */
  awaitingLoadStart: boolean
  /** True on a reused/previously-loaded view until did-navigate commits the active intent's document. */
  awaitingLoadCommit: boolean
  /** True once any document has committed or finished on this WebContents instance. */
  hasCommittedDocument: boolean
  /** Intent guard waiting for its matching main-frame did-start-navigation. */
  pendingLoadGuard: IntentGuard | null
  /** Expected main-frame target URL for pendingLoadGuard (null for in-place reload with unknown URL). */
  pendingLoadUrl: string | null
  /** Active provisional/committed main-frame URL for activeLoadGuard. */
  activeLoadUrl: string | null
  /** Intent guard confirmed by did-start-navigation; only matching load events may settle it. */
  activeLoadGuard: IntentGuard | null
  /** Whether this container may be retained and reused across opens (false for legacy v1 plain-page fallback). */
  reusable: boolean
  /** True once this container has been reused by open(); reused containers never enter the legacy v1 fallback. */
  reused: boolean
  /** Cosmetic first-paint background hex preserved across binding-reset recreations. */
  background: string | null
  /** The current navigation's first document is ready: only then may the view attach (no white flash). */
  painted: boolean
  closing: boolean
  operation: Promise<void> | null
  linkWatch: number | null
  launchV2: boolean
  embedNonce: string | null
  routes: { id: string; path: string; session: 'required' | 'none' }[]
  panelNavigation: boolean
  navigationRevision: number
  /** Monotonic per-renderer attachment/open counter for continuation guards. */
  attachmentId: number
  /** Monotonic per-navigation/reload intent counter for continuation guards. */
  intentId: number
  /** Monotonic per-main-frame document counter for continuation guards. */
  documentId: number
  /** Timestamp of the most recent user/view activity, used for idle telemetry at teardown/crash. */
  lastActiveAt: number
  telemetry: ViewTelemetryState
  /** A Bot API route button's start parameter, fragment-only on a validated v2 launch URL. */
  startParam: string | null
  /**
   * `manage`: the panel's Account or Settings row opened this route (plan R3-A2), or a manifest this
   * view read named it as a role. It is opened only through a signed `surfaces.launch`: never the
   * plain-page fallback, never a session-free route, never handed to the system browser. Latched:
   * once a route of this view is classified as management, a later manifest that omits the role
   * (allowed by the frozen contract) never downgrades it while the view keeps that route.
   */
  purpose: 'page' | 'manage'
  /** Route ids any manifest this view read named as management roles; never offered externally. */
  manageRouteIds: Set<string>
  /**
   * The person's most recent native input on this exact guest and document while it was shown.
   * Cleared whenever the view hides, detaches, navigates to a new document, relaunches or closes,
   * and consumed by the first download it authorizes.
   */
  gesture: { at: number; contentsId: number; documentId: number; intentId: number } | null
  /** The main frame's committed URL; null from the moment another navigation or launch begins. */
  committedUrl: string | null
  /** A full navigation may keep the old view painted while the next document is loading. */
  panelDocumentReady: boolean
  /** A main-frame navigation has started and not yet committed or stopped. */
  navigating: boolean
  /** Counts every navigation start and commit, so two visits to one URL are never confused. */
  visitId: number
  panelContext: PanelContextTracker | null
  /** The end of the standing grant, and the last time this view asked for another. */
  panelContextGrant: { expiresAt: number; timer: ReturnType<typeof setTimeout> | null; refreshedAt: number } | null
}

function isRefusal(code: string): code is AppViewError {
  return (APP_LAUNCH_REFUSALS as readonly string[]).includes(code) || code === 'rate_limited'
}

/** A catalog app's landing header (`atum-launch-error`) onto the desktop vocabulary. */
function landingError(value: string): AppViewError {
  switch (value) {
    case 'unlinked':

    case 'not_linked':
      return value

    case 'temporarily_unavailable':

    case 'app_credential_invalid':

    case 'launch_not_configured':
      return 'temporarily_unavailable'

    default:
      // launch_invalid, launch_replayed, launch_unsupported, launch_disabled: a
      // one-time code that did not open a session is a security failure, and
      // it is never retried.
      return 'security_failure'
  }
}

function headerValue(headers: Record<string, string[] | string> | undefined, name: string): string | null {
  if (!headers) {
    return null
  }

  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== name) {
      continue
    }

    const first = Array.isArray(value) ? value[0] : value

    return typeof first === 'string' ? first.trim() : null
  }

  return null
}

function matchesOrigin(url: URL, origin: string): boolean {
  const expected = new URL(origin)
  const protocol = url.protocol === 'wss:' ? 'https:' : url.protocol === 'ws:' ? 'http:' : url.protocol

  return protocol === expected.protocol && url.hostname === expected.hostname && url.port === expected.port
}

/**
 * Every hop a download took (redirects included) is the view's own HTTPS origin: no credentials,
 * no `http:`, `data:`, `blob:`, `file:` or other opaque scheme, and no other host, not even a
 * declared `connect` origin (those are data channels, never file sources). `finalUrl`, when the
 * item reports one, must be the chain's last hop.
 */
export function appViewDownloadChainAllowed(chain: unknown, finalUrl: unknown, webOrigin: string): boolean {
  if (!Array.isArray(chain) || chain.length === 0) {
    return false
  }

  try {
    for (const raw of chain) {
      if (typeof raw !== 'string') {
        return false
      }

      const parsed = new URL(raw)

      if (parsed.protocol !== 'https:' || parsed.username || parsed.password || !matchesOrigin(parsed, webOrigin)) {
        return false
      }
    }
  } catch {
    return false
  }

  return finalUrl === undefined || finalUrl === chain.at(-1)
}

export interface AppViewController {
  open: (input: AppViewOpenInput) => Promise<AppViewOpenResult>
  setBounds: (input: AppViewBoundsInput) => void
  setVisibility: (input: AppViewVisibilityInput) => void
  focus: (viewId: string) => void
  back: (viewId: string) => void
  forward: (viewId: string) => void
  external: (viewId: string) => Promise<void>
  reload: (viewId: string) => Promise<void>
  close: (viewId: string) => Promise<void>
  /** Account hand-off barrier: block, destroy, await, deny-all, clear. Rejects on any failure. */
  revokeAccount: (input: { accountKey: string; generation: number }) => Promise<void>
  /** Disconnect one app without closing other apps or signing out of Atum. */
  revokeApp: (input: { accountKey: string; generation: number; app: string }) => Promise<void>
  /** Cold start: clear every partition that can exist on this machine. */
  sweepAllPartitions: () => Promise<void>
  states: () => AppViewState[]
  /** The visible room, account or catalog may have changed: re-ask every view, synchronously. */
  syncPanelContext: () => void
  /** The exact context `revision` stood for, only while that page is still the one on screen. */
  panelContext: (input: { viewId: string; revision: string }) => AppViewPanelContextSnapshot | null
  dispose: () => void
}

export function createAppViewController(deps: AppViewControllerDeps): AppViewController {
  const now = deps.now ?? (() => Date.now())
  const randomId = deps.randomId ?? (() => randomBytes(16).toString('hex'))
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)))

  const knownAppIds = (): readonly string[] =>
    typeof deps.knownAppIds === 'function' ? deps.knownAppIds() : deps.knownAppIds

  const records = new Map<string, ViewRecord>()
  /** Strictly one visible view per `{accountKey, generation, app}` (T10 — no parked pool). */
  const liveKeys = new Map<string, string>()

  /**
   * Per-partition network policy. The egress instance/immutable origin set is
   * replaced on a policy change; revocation closes pending and live tunnels.
   */
  const configuredSessions = new Map<
    string,
    {
      session: SessionLike
      origin: string | null
      connectOrigins: ReadonlySet<string>
      deny: boolean
      egress?: AppViewEgress
      egressOrigins?: ReadonlySet<string>
      policyInstalled?: boolean
      /** Atum's locale for this partition's own-origin requests only. */
      languages?: string | null
    }
  >()

  /** Guest webContents id → viewId, for header correlation. */
  const guestIds = new Map<number, string>()
  const popupTimestamps = new Map<number, number[]>()
  /**
   * Accounts whose views may not open: during a hand-off, and after a
   * cleanup failure until a later revocation or sweep succeeds (poisoned).
   */
  const blockedAccounts = new Set<string>()
  const blockedPartitions = new Set<string>()
  const partitionEpochs = new Map<string, number>()
  /** Serializes partition clears per partition so an earlier reset can never wipe a newer session. */
  const partitionClears = new Map<string, Promise<void>>()

  /**
   * Concurrent opens for the exact same `{account, generation, app}` target share one promise,
   * reserved before any await. An explicit retry (`fresh`) or a different route/startParam target
   * replaces the reservation: the superseded opening never creates a view, so a stale renderer
   * callback can never be handed (and close) the replacement view.
   */
  const openings = new Map<
    string,
    {
      accountKey: string
      generation: number
      app: string
      routeId: string
      startParam: string | null
      panelNavigation: boolean
      purpose: 'page' | 'manage'
      promise: Promise<AppViewOpenResult>
      token: object
    }
  >()

  /** The one native edit menu on screen, and the guest it acts on. */
  let activeMenu: { viewId: string; handle: AppViewEditMenuHandle } | null = null
  const boundHosts = new WeakSet<HostWindowLike>()
  let disposed = false

  /**
   * Downloads in flight, each owned by one `{account, partition, view}`. An entry leaves the map
   * exactly once (its `done`, or a forced cancel), so counts derive from the map and never drift.
   */
  const activeDownloads = new Map<
    DownloadItemLike,
    { item: DownloadItemLike; accountKey: string; partition: string; viewId: string; guard: DocumentGuard }
  >()

  // Strictly one visible view container per `{accountKey, generation, app}` (T10).
  // Reusing the container never bypasses a fresh signed launch (T1).
  const liveKey = (accountKey: string, generation: number, app: string): string =>
    `${accountKey}:${generation}:${app}`

  const currentAccount = (): { accountKey: string; generation: number } => {
    const account = deps.account()

    if (!account || blockedAccounts.has(account.accountKey)) {
      throw new Error('account_unavailable')
    }

    return account
  }

  const sampleGuestRssKb = (record: ViewRecord): number | undefined => {
    if (!deps.guestMemoryKb) {
      return undefined
    }

    try {
      const contents = record.view.webContents

      if (!contents || contents.isDestroyed() || typeof contents.getOSProcessId !== 'function') {
        return undefined
      }

      const pid = contents.getOSProcessId()

      if (typeof pid !== 'number' || !Number.isFinite(pid) || pid <= 0) {
        return undefined
      }

      const kb = deps.guestMemoryKb(pid)

      return typeof kb === 'number' && Number.isFinite(kb) && kb >= 0 ? Math.round(kb) : undefined
    } catch {
      return undefined
    }
  }

  const emitTelemetry = (entry: AppViewTelemetryRecord): void => {
    if (!deps.onTelemetry) {
      return
    }

    try {
      deps.onTelemetry(sanitizeAppViewTelemetry(entry))
    } catch {
      /* telemetry must never disrupt view lifecycle */
    }
  }

  const settleOpenComplete = (record: ViewRecord): void => {
    if (record.telemetry.settled || record.telemetry.intentId !== record.intentId) {
      return
    }

    record.telemetry.settled = true
    const finishedAt = now()
    record.lastActiveAt = finishedAt

    const loadToPaintMs =
      record.telemetry.loadStartedAt === undefined ? undefined : Math.max(0, finishedAt - record.telemetry.loadStartedAt)

    const guestRssKb = sampleGuestRssKb(record)

    emitTelemetry({
      rung: record.telemetry.rung,
      event: 'open_complete',
      outcome: 'ready',
      ...(record.telemetry.manifestMs === undefined ? {} : { manifestMs: record.telemetry.manifestMs }),
      ...(record.telemetry.launchMs === undefined ? {} : { launchMs: record.telemetry.launchMs }),
      ...(loadToPaintMs === undefined ? {} : { loadToPaintMs }),
      totalMs: Math.max(0, finishedAt - record.telemetry.startedAt),
      ...(guestRssKb === undefined ? {} : { guestRssKb })
    })
  }

  const settleOpenFailed = (record: ViewRecord, outcome: AppViewTelemetryOutcome): void => {
    if (record.telemetry.settled || record.telemetry.intentId !== record.intentId) {
      return
    }

    record.telemetry.settled = true
    const guestRssKb = sampleGuestRssKb(record)

    emitTelemetry({
      rung: record.telemetry.rung,
      event: 'open_failed',
      outcome,
      ...(record.telemetry.manifestMs === undefined ? {} : { manifestMs: record.telemetry.manifestMs }),
      ...(record.telemetry.launchMs === undefined ? {} : { launchMs: record.telemetry.launchMs }),
      totalMs: Math.max(0, now() - record.telemetry.startedAt),
      ...(guestRssKb === undefined ? {} : { guestRssKb })
    })
  }

  /** Dismiss the edit menu (of one view, or any) synchronously, before its guest goes away. */
  const closeEditMenu = (viewId?: string): void => {
    const menu = activeMenu

    if (!menu || (viewId !== undefined && menu.viewId !== viewId)) {
      return
    }

    activeMenu = null

    try {
      menu.handle.close()
    } catch {
      /* the menu or its window is already gone */
    }
  }

  const isCurrent = (record: ViewRecord): boolean => {
    const account = deps.account()

    return (
      !record.closing &&
      !disposed &&
      !blockedAccounts.has(record.accountKey) &&
      !blockedPartitions.has(record.partition) &&
      (partitionEpochs.get(record.partition) ?? 0) === record.partitionEpoch &&
      records.get(record.viewId) === record &&
      account !== null &&
      account.accountKey === record.accountKey &&
      account.generation === record.generation
    )
  }

  const captureIntentGuard = (record: ViewRecord): IntentGuard => ({
    accountKey: record.accountKey,
    generation: record.generation,
    app: record.app,
    attachmentId: record.attachmentId,
    intentId: record.intentId
  })

  const captureDocumentGuard = (record: ViewRecord): DocumentGuard => ({
    ...captureIntentGuard(record),
    documentId: record.documentId
  })

  const matchesIntent = (record: ViewRecord, guard: IntentGuard): boolean =>
    isCurrent(record) &&
    record.accountKey === guard.accountKey &&
    record.generation === guard.generation &&
    record.app === guard.app &&
    record.attachmentId === guard.attachmentId &&
    record.intentId === guard.intentId &&
    guestIds.get(record.view.webContents.id) === record.viewId

  const matchesDocument = (record: ViewRecord, guard: DocumentGuard): boolean =>
    matchesIntent(record, guard) && record.documentId === guard.documentId

  const hideAndDetach = (record: ViewRecord): void => {
    record.painted = false
    closeEditMenu(record.viewId)
    const host = deps.hostWindow()

    if (record.attached && host && !host.isDestroyed()) {
      try {
        record.view.setVisible(false)
        host.contentView.removeChildView(record.view)
      } catch {
        /* the window may be tearing down */
      }
    } else {
      try {
        record.view.setVisible(false)
      } catch {
        /* view may already be gone */
      }
    }

    record.attached = false
    record.gesture = null
    syncPanelContext(record)
  }

  // ---- downloads (A4-S3) ---------------------------------------------------

  /** Cancel every matching in-flight download synchronously; its later `done` is ignored. */
  const cancelDownloads = (match: (entry: { accountKey: string; partition: string; viewId: string }) => boolean): void => {
    for (const entry of [...activeDownloads.values()]) {
      if (!match(entry)) {
        continue
      }

      activeDownloads.delete(entry.item)

      try {
        entry.item.cancel()
      } catch {
        /* the item already finished or its session is gone */
      }
    }
  }

  /** The person's own native input on a shown, current guest. Synthetic page events never get here. */
  const recordGesture = (record: ViewRecord, contents: GuestContentsLike): void => {
    if (
      !isCurrent(record) ||
      guestIds.get(contents.id) !== record.viewId ||
      record.view.webContents !== contents ||
      !record.attached ||
      contents.isDestroyed()
    ) {
      return
    }

    record.gesture = { at: now(), contentsId: contents.id, documentId: record.documentId, intentId: record.intentId }
  }

  /** A path-, URL- and name-free outcome for the view's host; nothing for a view that is gone. */
  const notifyDownload = (record: ViewRecord | undefined, notice: AppViewNotice): void => {
    if (!record || !isCurrent(record)) {
      return
    }

    const host = deps.hostWindow()

    if (host && !host.isDestroyed()) {
      host.webContents.send(APP_VIEW_IPC.state, { viewId: record.viewId, status: record.status, notice } satisfies AppViewState)
    }
  }

  /**
   * Fail-closed `will-download`: honoured only for the live, current, shown, ready guest of this
   * exact partition, within moments of the person's own input on that document, when every hop is
   * the view's own HTTPS origin, and under the per-partition cap. The save panel always asks where
   * to save (no save path is ever set) and nothing is opened afterwards.
   */
  const isSameHttpsOriginString = (candidate: unknown, expectedOrigin: string): boolean => {
    if (typeof candidate !== 'string' || !candidate || candidate === 'null') {
      return false
    }

    try {
      const parsed = new URL(candidate)
      const expected = new URL(expectedOrigin)

      return (
        parsed.protocol === 'https:' &&
        expected.protocol === 'https:' &&
        !parsed.username &&
        !parsed.password &&
        parsed.hostname === expected.hostname &&
        parsed.port === expected.port &&
        parsed.origin === expected.origin
      )
    } catch {
      return false
    }
  }

  const matchesMainFrame = (frame: DownloadFrameLike, mainFrame: DownloadFrameLike | null | undefined): boolean => {
    if (frame.detached === true || frame.parent != null) {
      return false
    }

    if (!mainFrame) {
      return true
    }

    if (mainFrame.detached === true) {
      return false
    }

    if (frame === mainFrame) {
      return true
    }

    if (
      typeof frame.frameToken === 'string' &&
      frame.frameToken.length > 0 &&
      typeof mainFrame.frameToken === 'string' &&
      mainFrame.frameToken.length > 0
    ) {
      return frame.frameToken === mainFrame.frameToken
    }

    if (
      typeof frame.processId === 'number' &&
      typeof frame.routingId === 'number' &&
      typeof mainFrame.processId === 'number' &&
      typeof mainFrame.routingId === 'number'
    ) {
      return frame.processId === mainFrame.processId && frame.routingId === mainFrame.routingId
    }

    return false
  }

  const handleDownload = (
    owned: { deny: boolean },
    partition: string,
    event: { preventDefault: () => void },
    item: DownloadItemLike | null | undefined,
    contents: { id: number; isDestroyed: () => boolean; mainFrame?: DownloadFrameLike | null } | null | undefined,
    frame?: DownloadFrameLike | null
  ): void => {
    const viewId = contents ? guestIds.get(contents.id) : undefined
    const record = viewId ? records.get(viewId) : undefined
    const ownRecord = record && record.partition === partition ? record : undefined

    const refuse = (notice: AppViewNotice): void => {
      event.preventDefault()
      notifyDownload(ownRecord, notice)
    }

    if (!deps.downloads || !item || !contents || contents.isDestroyed() || disposed || owned.deny || blockedPartitions.has(partition)) {
      refuse('download_refused')

      return
    }

    if (
      !ownRecord ||
      !isCurrent(ownRecord) ||
      ownRecord.view.webContents.id !== contents.id ||
      !ownRecord.attached ||
      !ownRecord.visible ||
      ownRecord.overlayActive ||
      !ownRecord.hasCommittedDocument ||
      ownRecord.status !== 'ready'
    ) {
      refuse('download_refused')

      return
    }

    // One gesture authorizes at most one download attempt, whatever its outcome.
    const gesture = ownRecord.gesture
    ownRecord.gesture = null

    if (
      !gesture ||
      gesture.contentsId !== contents.id ||
      gesture.documentId !== ownRecord.documentId ||
      gesture.intentId !== ownRecord.intentId ||
      now() - gesture.at < 0 ||
      now() - gesture.at > APP_VIEW_DOWNLOAD_GESTURE_MS
    ) {
      refuse('download_refused')

      return
    }

    // Require Electron's per-download user-activation proof and top-frame same-origin provenance.
    let hasUserGesture = false
    let initiatorOrigin = ''

    try {
      hasUserGesture = item.hasUserGesture() === true
      initiatorOrigin = item.getInitiatorOrigin()
    } catch {
      hasUserGesture = false
      initiatorOrigin = ''
    }

    const liveMainFrame = ownRecord.view.webContents.mainFrame ?? contents.mainFrame

    if (
      !hasUserGesture ||
      !frame ||
      !matchesMainFrame(frame, liveMainFrame) ||
      !isSameHttpsOriginString(frame.origin, ownRecord.webOrigin) ||
      !isSameHttpsOriginString(initiatorOrigin, ownRecord.webOrigin)
    ) {
      refuse('download_refused')

      return
    }

    let chain: unknown
    let finalUrl: unknown

    try {
      chain = item.getURLChain()
      finalUrl = item.getURL?.()
    } catch {
      chain = null
    }

    if (!appViewDownloadChainAllowed(chain, finalUrl, ownRecord.webOrigin)) {
      refuse('download_refused')

      return
    }

    if ([...activeDownloads.values()].filter(entry => entry.partition === partition).length >= APP_VIEW_MAX_DOWNLOADS) {
      refuse('download_busy')

      return
    }

    try {
      // No save path is set, so Electron asks where to save: nothing lands on disk unseen, and the
      // standard download pipeline keeps the OS quarantine/provenance attributes.
      item.setSaveDialogOptions({ defaultPath: path.join(deps.downloads.directory(), safeDownloadName(item.getFilename())) })
    } catch {
      refuse('download_failed')

      return
    }

    const docGuard = captureDocumentGuard(ownRecord)
    const entry = { item, accountKey: ownRecord.accountKey, partition, viewId: ownRecord.viewId, guard: docGuard }
    activeDownloads.set(item, entry)

    item.once('done', (_done, state) => {
      // A forced cancel already released this entry: never report or finish it afterwards.
      if (activeDownloads.get(item) !== entry) {
        return
      }

      activeDownloads.delete(item)

      if (
        owned.deny ||
        !matchesDocument(ownRecord, entry.guard) ||
        ownRecord.status !== 'ready' ||
        records.get(entry.viewId) !== ownRecord
      ) {
        return
      }

      if (state === 'completed') {
        let savePath = ''

        try {
          savePath = item.getSavePath()
        } catch {
          savePath = ''
        }

        if (savePath) {
          try {
            deps.downloads?.finished?.(savePath)
          } catch {
            /* a Dock bounce never affects the view */
          }
        }
      } else if (state === 'interrupted') {
        notifyDownload(ownRecord, 'download_failed')
      }
    })
  }

  const emit = (record: ViewRecord, state: Omit<AppViewState, 'viewId'>, guard?: IntentGuard | DocumentGuard): void => {
    if (state.status !== 'destroyed') {
      if (guard) {
        if ('documentId' in guard ? !matchesDocument(record, guard) : !matchesIntent(record, guard)) {
          return
        }
      } else if (!isCurrent(record)) {
        return
      }
    }

    record.status = state.status

    // A refused or failed page never stays painted over the host's own failure state, and any
    // in-flight download from that view is cancelled immediately.
    if (state.status === 'error') {
      cancelDownloads(entry => entry.viewId === record.viewId)

      if (record.attached) {
        applyLayout(record)
      }
    }

    if (state.error === 'not_linked' && record.launchV2) {void observeLink(record)}
    const host = deps.hostWindow()

    if (host && !host.isDestroyed()) {
      host.webContents.send(APP_VIEW_IPC.state, { viewId: record.viewId, ...state } satisfies AppViewState)
    }

    syncPanelContext(record)
  }

  // ---- panel context ---------------------------------------------------------

  /** The document on screen, or null while anything about it is in doubt. */
  const shownDocument = (record: ViewRecord): URL | null => {
    const contents = record.view.webContents
    const host = deps.hostWindow()

    if (
      !isCurrent(record) ||
      !record.panelNavigation ||
      record.purpose === 'manage' ||
      record.status !== 'ready' ||
      !record.hasCommittedDocument ||
      !record.panelDocumentReady ||
      record.expectedLanding !== null ||
      !record.navigationBegun ||
      record.awaitingLoadStart ||
      record.awaitingLoadCommit ||
      record.navigating ||
      record.committedUrl === null ||
      !record.painted ||
      !record.attached ||
      !record.visible ||
      record.overlayActive ||
      !record.bounds ||
      record.bounds.width <= 0 ||
      record.bounds.height <= 0 ||
      !host ||
      host.isDestroyed() ||
      contents.isDestroyed() ||
      contents.isLoadingMainFrame?.() ||
      guestIds.get(contents.id) !== record.viewId ||
      contents.getURL?.() !== record.committedUrl
    ) {
      return null
    }

    try {
      const url = new URL(record.committedUrl)
      // The fragment never leaves main, and a launch hands its start parameter to the landing page there.
      url.hash = ''

      return isNavigableAppEntry(record, url.toString()) ? url : null
    } catch {
      return null
    }
  }

  const panelContextGrant = (record: ViewRecord) => {
    const grant = deps.panelContext?.(record.app) ?? null

    // The same origin, app version, launch and embed this very view opened under.
    return grant && now() < grant.expiresAt && networkPolicyFingerprint(grant.surface) === record.networkPolicy
      ? grant
      : null
  }

  const panelContextPage = (record: ViewRecord): PanelContextPage | null => {
    const url = shownDocument(record)
    const grant = url && panelContextGrant(record)

    if (record.panelContextGrant?.timer) {
      clearTimeout(record.panelContextGrant.timer)
      record.panelContextGrant.timer = null
    }

    if (!url) {
      return null
    }

    if (!grant?.surface.panelContext) {
      refreshPanelContextGrant(record)

      return null
    }

    const timer = setTimeout(() => syncPanelContext(record), Math.max(0, grant.expiresAt - now()))
    timer.unref?.()
    record.panelContextGrant = {
      expiresAt: grant.expiresAt,
      timer,
      refreshedAt: record.panelContextGrant?.refreshedAt ?? -Infinity
    }

    const { appId, appVersionId } = grant.surface.panelContext
    const route = appPanelContextRoute(url.pathname, grant.surface.manifest.routes, grant.surface.panelContext)

    return route && !record.manageRouteIds.has(route.routeId)
      ? {
          visit: JSON.stringify([
            record.accountKey, record.generation, grant.roomId, appVersionId, record.viewId, record.attachmentId,
            record.intentId, record.documentId, record.visitId
          ]),
          appId,
          ...route
        }
      : null
  }

  /** A grant that lapsed under an open page is read again through the ordinary workspace cache. */
  const refreshPanelContextGrant = (record: ViewRecord): void => {
    const held = record.panelContextGrant

    if (
      !held ||
      now() < held.expiresAt ||
      now() - held.refreshedAt < PANEL_CONTEXT_REFRESH_MS ||
      !deps.hostWindow()?.isFocused()
    ) {
      return
    }

    held.refreshedAt = now()
    void deps.surfaces()?.manifest(record.app).then(
      () => syncPanelContext(record),
      () => undefined
    )
  }

  function syncPanelContext(record: ViewRecord): void {
    record.panelContext?.sync()
  }

  const trackPanelContext = (record: ViewRecord): void => {
    if (!deps.panelContext) {
      return
    }

    const contents = record.view.webContents

    record.panelContext ??= createPanelContextTracker({
      page: () => panelContextPage(record),
      interactive: () => record.embedNonce !== null && record.launchV2,
      publish: panelContext => {
        const host = deps.hostWindow()

        if (host && !host.isDestroyed()) {
          host.webContents.send(APP_VIEW_IPC.state, {
            viewId: record.viewId,
            status: record.status,
            panelContext
          } satisfies AppViewState)
        }
      },
      sendReady: message => record.view.webContents.send?.('atum:panel:context-ready', message),
      now,
      randomId: randomUUID
    })

    const mine = () => record.view.webContents === contents && !record.closing

    // Kept apart from the launch bookkeeping above: this also sees same-document navigations, and
    // it forgets the old page when one starts rather than when it lands.
    contents.on('did-start-navigation', (_event: unknown, _url: string, _isInPlace = false, isMainFrame = true) => {
      if (isMainFrame && mine()) {
        record.navigating = true
        record.visitId += 1
        syncPanelContext(record)
      }
    })

    const committed = (url: string) => {
      if (mine()) {
        record.navigating = false
        record.committedUrl = url
        record.visitId += 1
        syncPanelContext(record)
      }
    }

    contents.on('did-navigate', (_event: unknown, url: string) => {
      if (mine()) {
        record.panelDocumentReady = false
        committed(url)
      }
    })
    contents.on('did-finish-load', () => {
      if (mine() && !record.navigating && record.committedUrl !== null) {
        record.panelDocumentReady = true
        syncPanelContext(record)
      }
    })
    contents.on('did-navigate-in-page', (_event: unknown, url: string, isMainFrame = true) => {
      if (isMainFrame) {
        committed(url)
      }
    })
    // A navigation that never landed (a download, a 204, one the page cancelled) left the old page up.
    contents.on('did-stop-loading', () => {
      if (mine() && !contents.isLoadingMainFrame?.()) {
        record.navigating = false
        syncPanelContext(record)
      }
    })
  }

  /**
   * Full teardown and clean recreate after a Bot API panel link confirms a new binding revision.
   * Destroys the old WebContents, clears the app partition behind a deny-and-clear barrier,
   * evicts cached workspace metadata, creates a brand-new WebContentsView (clean storage and
   * history), and executes a fresh signed launch.
   */
  const recreateForNewBinding = async (record: ViewRecord, priorGuard: IntentGuard): Promise<void> => {
    if (!matchesIntent(record, priorGuard) || !deps.surfaces()) {
      return
    }

    const partition = record.partition

    if (blockedPartitions.has(partition)) {
      // Never lift or bypass a pre-existing revocation/cleanup poison barrier.
      return
    }

    const previousLanguages = configuredSessions.get(partition)?.languages ?? null
    blockedPartitions.add(partition)
    // The old binding's files never finish into the new one.
    cancelDownloads(entry => entry.partition === partition)
    const nextEpoch = (partitionEpochs.get(partition) ?? 0) + 1
    partitionEpochs.set(partition, nextEpoch)
    record.partitionEpoch = nextEpoch

    for (const [key, entry] of openings.entries()) {
      if (entry.accountKey === record.accountKey && entry.generation <= record.generation && entry.app === record.app) {
        openings.delete(key)
      }
    }

    record.intentId += 1
    record.documentId += 1
    record.navigationRevision += 1
    const resetGuard = captureIntentGuard(record)

    const oldContents = record.view.webContents
    hideAndDetach(record)

    if (oldContents) {
      guestIds.delete(oldContents.id)
      popupTimestamps.delete(oldContents.id)

      if (!oldContents.isDestroyed()) {
        const destroyed = new Promise<void>(resolve => {
          oldContents.once('destroyed', () => resolve())
        })

        try {
          oldContents.close()
        } catch {
          /* teardown race contained by partition barrier below */
        }

        await Promise.race([destroyed, sleep(APP_VIEW_DESTROY_GRACE_MS)])
      }
    }

    const isResetCurrent = (): boolean => {
      const account = deps.account()

      return (
        !record.closing &&
        !disposed &&
        !blockedAccounts.has(record.accountKey) &&
        !blockedPartitions.has(partition) &&
        (partitionEpochs.get(partition) ?? 0) === nextEpoch &&
        records.get(record.viewId) === record &&
        account !== null &&
        account.accountKey === record.accountKey &&
        account.generation === record.generation &&
        record.attachmentId === resetGuard.attachmentId &&
        record.intentId === resetGuard.intentId
      )
    }

    const retireBrokenRecord = (error: AppViewError): void => {
      if (records.get(record.viewId) === record && !record.closing) {
        record.status = 'error'
        const host = deps.hostWindow()

        if (host && !host.isDestroyed()) {
          host.webContents.send(APP_VIEW_IPC.state, {
            viewId: record.viewId,
            status: 'error',
            error
          } satisfies AppViewState)
        }

        void destroyRecord(record, { emitDestroyed: false, telemetryOutcome: 'revoked' })
      }
    }

    try {
      await clearPartition(partition, nextEpoch)
    } catch {
      retireBrokenRecord('account_unavailable')

      return
    }

    if (partitionEpochs.get(partition) === nextEpoch) {
      blockedPartitions.delete(partition)
    } else {
      return
    }

    try {
      await deps.onBindingChanged?.(record.app)
    } catch {
      /* cache eviction failure must not preserve stale binding state */
    }

    if (!isResetCurrent()) {
      return
    }

    const activeSurfaces = deps.surfaces()

    if (!activeSurfaces) {
      retireBrokenRecord('account_unavailable')

      return
    }

    let manifest: AppManifestResponse

    try {
      manifest = await activeSurfaces.manifest(record.app)
    } catch (error) {
      if (isResetCurrent()) {
        const refusal = refusalError(error)
        retireBrokenRecord(refusal.error === 'route_unknown' ? 'app_unavailable' : refusal.error)
      }

      return
    }

    if (!isResetCurrent()) {
      return
    }

    try {
      await configureSession(
        partition,
        manifest.web_origin,
        new Set(manifest.network_origins.filter(entry => entry.kinds.includes('connect')).map(entry => entry.origin))
      )
    } catch {
      if (isResetCurrent()) {
        retireBrokenRecord('account_unavailable')
      }

      return
    }

    if (!isResetCurrent()) {
      return
    }

    const configured = configuredSessions.get(partition)

    if (previousLanguages && configured) {
      configured.languages = previousLanguages
    }

    const embedNonce = manifest.manifest.embed && deps.panelPreload ? randomUUID() : null

    const freshView = deps.createView({
      ...(embedNonce ? { preload: deps.panelPreload, additionalArguments: [`--atum-panel-nonce=${embedNonce}`] } : {}),
      partition,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      devTools: false,
      navigateOnDragDrop: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false
    })

    if (record.background) {
      freshView.setBackgroundColor?.(record.background)
    }

    record.view = freshView
    record.appliedCornerRadius = 0
    record.webOrigin = manifest.web_origin
    record.networkPolicy = networkPolicyFingerprint(manifest)
    record.launchV2 = manifest.manifest.launch?.profile === 'atum.app-launch/2'
    record.embedNonce = embedNonce
    record.routes = manifest.manifest.routes
    record.reusable = true
    record.reused = false
    record.historyFloorIndex = 0
    record.floorPending = true
    record.seenLaunchPaths.clear()
    record.seenLaunchParams.clear()
    record.awaitingLoadStart = false
    record.awaitingLoadCommit = false
    record.hasCommittedDocument = false
    record.pendingLoadGuard = null
    record.pendingLoadUrl = null
    record.activeLoadUrl = null
    record.activeLoadGuard = null
    record.committedUrl = null
    record.panelDocumentReady = false
    record.navigating = false

    attachGuestPolicy(record)
    await startNavigate(record, 'cold_create', now())
  }

  // Authenticated completion is a retry signal only. Full binding teardown wipes the prior view,
  // storage and history before cold-creating a clean view for the fresh signed launch.
  const observeLink = async (record: ViewRecord): Promise<void> => {
    const surfaces = deps.surfaces()

    if (record.linkWatch === record.intentId || !surfaces?.panelLink || !isCurrent(record)) {return}
    const guard = captureIntentGuard(record)
    record.linkWatch = guard.intentId
    const current = () => matchesIntent(record, guard)

    try {
      const attempt = await surfaces.panelLink(record.app, true)

      if (!current() || attempt?.state !== 'pending') {return}
      const deadline = now() + 10 * 60_000

      while (current() && now() < deadline) {
        await sleep(3_000)

        if (!current()) {return}
        const status = await surfaces.panelLink(record.app, false)

        if (!current() || !status || status.attempt_id !== attempt.attempt_id) {return}

        if (status.state === 'pending') {continue}

        if (status.state !== 'linked' || status.binding_revision <= attempt.binding_revision) {return}
        // Finish the refused load before spending a new code. No stale operation may win.
        await record.operation

        if (!current()) {return}
        await recreateForNewBinding(record, guard)

        return
      }
    } catch {
      // Keep the actionable not-linked state; reopening/reload can start a new observation.
    } finally {
      if (record.linkWatch === guard.intentId) {
        record.linkWatch = null
      }
    }
  }

  // ---- session policy ------------------------------------------------------

  const installRequestFilter = (entry: {
    session: SessionLike
    origin: string | null
    connectOrigins: ReadonlySet<string>
    deny: boolean
  }): void => {
    entry.session.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
      if (entry.deny || !entry.origin) {
        callback({ cancel: true })

        return
      }

      // URL/resource authorization is synchronous. Address validation belongs
      // to the CONNECT transport that dials the checked IP, not a DNS preflight
      // followed by Chromium independently resolving the hostname again.
      const origin = entry.origin
      const connectOrigins = entry.connectOrigins

      try {
        const parsed = new URL(details.url)

        if (['http:', 'https:', 'ws:', 'wss:'].includes(parsed.protocol)) {
          // The app's own origin is navigable and may be reached by any
          // class. A declared origin is data connectivity only.
          const declaredForData =
            connectOrigins.size > 0 &&
            CONNECT_RESOURCE_TYPES.has(details.resourceType) &&
            [...connectOrigins].some(candidate => matchesOrigin(parsed, candidate))

          if (!matchesOrigin(parsed, origin) && !declaredForData) {
            throw new Error('app_view_origin_blocked')
          }

          assertSafeBrowserRequestUrl(parsed.href)
        } else if (details.resourceType === 'mainFrame' || !['about:', 'blob:', 'data:'].includes(parsed.protocol)) {
          throw new Error('app_view_url_blocked')
        }

        callback({})
      } catch {
        callback({ cancel: true })
      }
    })
  }

  const configureSession = async (
    partition: string,
    origin: string,
    connectOrigins: ReadonlySet<string>
  ): Promise<SessionLike> => {
    let entry = configuredSessions.get(partition)

    const sameConnect = (left: ReadonlySet<string>, right: ReadonlySet<string>): boolean =>
      left.size === right.size && [...left].every(value => right.has(value))

    if (
      entry &&
      entry.origin !== null &&
      (entry.origin !== origin || !sameConnect(entry.connectOrigins, connectOrigins)) &&
      [...records.values()].some(record => record.partition === partition && record.view.webContents?.isDestroyed() === false)
    ) {
      // The filter is session-wide, so rebinding it would change the network
      // policy underneath a guest that is still painted. Refuse instead.
      throw new Error('app_view_partition_policy_conflict')
    }

    if (!entry) {
      const session = deps.sessionFromPartition(partition)
      entry = { session, origin, connectOrigins, deny: false }
      configuredSessions.set(partition, entry)
    }

    // A startup sweep/revocation may have created the deny-all entry before the
    // first open. It still needs the full guest policy exactly once.
    if (!entry.policyInstalled) {
      const session = entry.session
      entry.policyInstalled = true
      session.setPermissionCheckHandler(() => false)
      session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
      session.setDevicePermissionHandler?.(() => false)
      const owned = entry
      session.on('will-download', (event, item, webContents, frame) =>
        handleDownload(owned, partition, event, item, webContents, frame)
      )
      installRequestFilter(entry)
      // Atum's locale as `Accept-Language`, only on requests to the app's own origin: never on a
      // declared data origin, a third party, or anything once the partition is denied.
      session.webRequest.onBeforeSendHeaders?.({ urls: ['https://*/*'] }, (details, callback) => {
        const languages = owned.languages
        let own = false

        try {
          own = Boolean(languages && owned.origin && !owned.deny && matchesOrigin(new URL(details.url), owned.origin))
        } catch {
          own = false
        }

        if (!own) {
          callback({ requestHeaders: details.requestHeaders })

          return
        }

        const headers = Object.fromEntries(
          Object.entries(details.requestHeaders).filter(([name]) => name.toLowerCase() !== 'accept-language')
        )

        callback({ requestHeaders: { ...headers, 'Accept-Language': languages! } })
      })
      // One controller-owned dispatcher per session: a catalog app's landing header on a
      // main-frame response is correlated to the guest that navigated.
      session.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (details, callback) => {
        callback({})

        if (details.resourceType !== 'mainFrame' || typeof details.webContentsId !== 'number') {
          return
        }

        const viewId = guestIds.get(details.webContentsId)
        const record = viewId ? records.get(viewId) : undefined

        if (!record || !isCurrent(record)) {
          return
        }

        // Only the response to the launch navigation main initiated may
        // carry the landing header, and only while that launch is in
        // flight for the exact current {account, generation, app, attachment, intent, document};
        // the correlation is consumed by the first matching response.
        if (
          record.status !== 'launching' ||
          !record.navigationBegun ||
          !record.expectedLanding ||
          !record.expectedLandingGuard ||
          !matchesDocument(record, record.expectedLandingGuard) ||
          details.url !== record.expectedLanding
        ) {
          return
        }

        const guard = record.expectedLandingGuard
        record.expectedLanding = null
        record.expectedLandingGuard = null
        const landing = headerValue(details.responseHeaders, 'atum-launch-error')

        if (landing) {
          const error = landingError(landing)
          emit(record, { status: 'error', error }, guard)
          settleOpenFailed(record, error)
        }
      })
    }

    if (entry.origin !== origin || !sameConnect(entry.connectOrigins, connectOrigins) || entry.deny) {
      entry.egress?.close()
      entry.egress = undefined
      entry.origin = origin
      entry.connectOrigins = connectOrigins
      entry.deny = false
    }

    if (!entry.egress) {
      const owned = entry
      owned.egressOrigins = new Set([origin, ...connectOrigins])
      owned.egress = (deps.createEgress ?? createAppViewEgress)(owned.session, () =>
        disposed || owned.deny ? null : (owned.egressOrigins ?? null)
      )
    }

    const pending = entry.egress

    try {
      await pending.ready

      if (disposed || entry.deny || entry.egress !== pending) {
        throw new Error('account_unavailable')
      }
    } catch (error) {
      pending.close()

      if (entry.egress === pending) {
        entry.egress = undefined
      }

      throw error
    }

    return entry.session
  }

  const isPartitionEpochCurrent = (partition: string, expectedEpoch?: number): boolean =>
    expectedEpoch === undefined || (partitionEpochs.get(partition) ?? 0) === expectedEpoch

  const clearPartition = async (partition: string, expectedEpoch?: number): Promise<void> => {
    // Synchronously, before any await: a partition being wiped keeps no download running.
    cancelDownloads(entry => entry.partition === partition)
    const prior = partitionClears.get(partition)
    let release!: () => void
    const own = new Promise<void>(resolve => {
      release = resolve
    })
    partitionClears.set(partition, own)

    try {
      if (prior) {
        await prior.catch(() => undefined)
      }

      if (!isPartitionEpochCurrent(partition, expectedEpoch)) {
        return
      }

      let entry = configuredSessions.get(partition)

      if (!entry) {
        entry = {
          session: deps.sessionFromPartition(partition),
          origin: null,
          connectOrigins: new Set<string>(),
          deny: true
        }
        configuredSessions.set(partition, entry)
        installRequestFilter(entry)
      }

      entry.deny = true
      entry.egress?.close()
      entry.egress = undefined
      entry.egressOrigins = undefined
      entry.origin = null
      entry.connectOrigins = new Set<string>()
      await entry.session.closeAllConnections()

      if (!isPartitionEpochCurrent(partition, expectedEpoch)) {
        return
      }

      await entry.session.clearStorageData()

      if (!isPartitionEpochCurrent(partition, expectedEpoch)) {
        return
      }

      await entry.session.clearCache()
    } finally {
      if (partitionClears.get(partition) === own) {
        partitionClears.delete(partition)
      }

      release()
    }
  }

  // ---- guest policy --------------------------------------------------------

  const attachGuestPolicy = (record: ViewRecord): void => {
    const contents = record.view.webContents
    // Data channels do not require camera/microphone permissions. Force their
    // transport through the partition proxy too, instead of direct UDP egress.
    contents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp')
    guestIds.set(contents.id, record.viewId)

    // Guest preload exposes cosmetic messages only. Never authenticate from this relay.
    contents.on('ipc-message', (event: { senderFrame?: { url: string; parent: unknown } }, channel: string, message: unknown) => {
      if (
        !record.embedNonce ||
        !isCurrent(record) ||
        !record.navigationBegun ||
        record.status === 'error' ||
        guestIds.get(contents.id) !== record.viewId ||
        channel !== 'atum:panel:guest' ||
        !event.senderFrame ||
        event.senderFrame.parent !== null
      ) {
        return
      }

      try {
        if (new URL(event.senderFrame.url).origin !== record.webOrigin) {return}
      } catch { return }

      const body = message as { profile?: unknown; type?: unknown; nonce?: unknown; message?: unknown; contextNonce?: unknown }

      if (body?.profile === 'atum.panel/1' && body.nonce === record.embedNonce && record.panelContext) {
        const size = Object.keys(body).length

        if (body.type === 'hello' && size === 3) {
          record.panelContext.hello()

          return
        }

        if (body.type === 'context' && size === 4) {
          record.panelContext.guest(body.message)

          return
        }

        if (body.type === 'context-refused' && size === 4) {
          record.panelContext.refuse(body.contextNonce)

          return
        }
      }

      if (!body || Object.keys(body).length !== 3 || body.profile !== 'atum.panel/1'
        || body.nonce !== record.embedNonce || (body.type !== 'ready' && body.type !== 'ack')) {return}

      if (body.type === 'ready') {contents.send?.('atum:panel:host', {
        profile: 'atum.panel/1', type: 'host-context', nonce: record.embedNonce,
        surface: 'panel', route_id: record.routeId, chrome: 'host'
      })}
    })

    const guardNavigation = (
      event: { preventDefault: () => void },
      rawUrl: string,
      redirect: boolean,
      isMainFrame = true
    ) => {
      if (!isCurrent(record) || guestIds.get(contents.id) !== record.viewId) {
        event.preventDefault()

        return
      }

      let parsed: URL

      try {
        parsed = new URL(rawUrl)
      } catch {
        event.preventDefault()

        return
      }

      if (parsed.protocol === 'https:' && matchesOrigin(parsed, record.webOrigin)) {
        if (redirect && isMainFrame && record.navigationBegun && !record.awaitingLoadStart) {
          record.activeLoadUrl = rawUrl
        }

        return
      }

      event.preventDefault()

      // A cross-origin redirect during launch can inherit `#atum_start_param=` from the
      // validated launch URL per Fetch/RFC redirect rules. Cancel it completely instead of
      // handing it off to the external browser.
      if (redirect && (record.status === 'launching' || record.expectedLanding !== null)) {
        const guard = captureDocumentGuard(record)
        record.expectedLanding = null
        record.expectedLandingGuard = null

        if (matchesDocument(record, guard) && record.navigationBegun && record.status === 'launching') {
          emit(record, { status: 'error', error: 'load_failed' }, guard)
          settleOpenFailed(record, 'load_failed')
        }

        return
      }

      if (parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:') {
        void deps.openExternal(stripAtumStartParam(rawUrl)).catch(() => undefined)
      }
    }

    contents.on('will-navigate', (event: { preventDefault: () => void }, rawUrl: string) =>
      guardNavigation(event, rawUrl, false)
    )
    contents.on(
      'will-redirect',
      (event: { preventDefault: () => void }, rawUrl: string, _isInPlace = false, isMainFrame = true) =>
        guardNavigation(event, rawUrl, true, isMainFrame)
    )
    contents.setWindowOpenHandler(details => {
      if (!isCurrent(record) || guestIds.get(contents.id) !== record.viewId) {
        return { action: 'deny' }
      }

      const window = nextPopupWindow(popupTimestamps.get(contents.id) ?? [], now())
      popupTimestamps.set(contents.id, window.timestamps)

      if (window.allowed) {
        try {
          const parsed = new URL(details.url)

          if (parsed.protocol === 'https:' && matchesOrigin(parsed, record.webOrigin)) {
            if (isCurrent(record) && !contents.isDestroyed()) {
              record.lastActiveAt = now()
              void contents.loadURL(parsed.toString()).catch(() => undefined)
            }
          } else if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
            void deps.openExternal(stripAtumStartParam(parsed.toString())).catch(() => undefined)
          }
        } catch {
          /* refused */
        }
      }

      return { action: 'deny' }
    })

    // Native edit menu only, over the live, attached, focused view that raised it. Every item
    // acts on this exact guest's contents and re-checks the full continuation guard
    // {account, generation, app, attachment, intent, document}: a menu that outlives its guest
    // or document can never cut or paste into the host window or a different route.
    const liveAttached = (guard?: DocumentGuard) =>
      (guard ? matchesDocument(record, guard) : isCurrent(record) && guestIds.get(contents.id) === record.viewId) &&
      record.attached &&
      !contents.isDestroyed()

    // The person's own primary pointer press on the shown guest. Script-dispatched events never reach main.
    contents.on('before-mouse-event', (_event: unknown, mouse?: { type?: string; button?: string }) => {
      if (mouse?.type === 'mouseDown' && (mouse.button === undefined || mouse.button === 'left')) {
        recordGesture(record, contents)
      }
    })

    contents.on('context-menu', (event: { preventDefault?: () => void }, params?: AppViewContextMenuParams) => {
      event.preventDefault?.()

      if (!liveAttached() || !deps.showEditMenu) {
        return
      }

      const items = appViewEditMenu(params)

      // On macOS focusing the contents activates Atum: refuse the menu rather than steal focus.
      if (items.length === 0 || !mayFocusViewContents(deps.hostWindow())) {
        return
      }

      const menuGuard = captureDocumentGuard(record)
      record.lastActiveAt = now()
      contents.focus()

      if ((contents.isFocused && !contents.isFocused()) || !liveAttached(menuGuard)) {
        return
      }

      closeEditMenu()

      const commands: AppViewEditMenuCommand[] = items.map(item => ({
        ...item,
        run: () => {
          if (liveAttached(menuGuard)) {
            record.lastActiveAt = now()
            contents[item.role]?.()
          }
        }
      }))

      let shown: AppViewEditMenuHandle | null = null
      let closed = false

      shown = deps.showEditMenu(commands, () => {
        closed = true

        if (shown && activeMenu?.handle === shown) {
          activeMenu = null
        }
      }) ?? null

      if (shown && !closed && liveAttached(menuGuard)) {
        activeMenu = { viewId: record.viewId, handle: shown }
      } else if (shown && !closed) {
        shown.close()
      }
    })
    contents.on('will-attach-webview', (event: { preventDefault: () => void }) => event.preventDefault())
    contents.on(
      'before-input-event',
      (
        event: { preventDefault: () => void },
        input: {
          type?: string
          key?: string
          meta?: boolean
          control?: boolean
          alt?: boolean
          shift?: boolean
          isAutoRepeat?: boolean
        }
      ) => {
        if (!isCurrent(record) || guestIds.get(contents.id) !== record.viewId) {
          return
        }

        if (input.type === 'keyDown') {
          record.lastActiveAt = now()

          // Only explicit button/link activation keys (Enter or Space, without modifier chords
          // or auto-repeat) arm a download gesture; typing or modifier-only keys never do.
          if (
            input.isAutoRepeat !== true &&
            input.meta !== true &&
            input.control !== true &&
            input.alt !== true &&
            (input.key === 'Enter' || input.key === ' ' || input.key === 'Spacebar')
          ) {
            recordGesture(record, contents)
          }
        }

        if (input.type === 'keyDown' && record.panelNavigation) {
          if ((input.meta || input.control) && input.key?.toLowerCase() === 'r') {
            event.preventDefault()
            void controller.reload(record.viewId).catch(() => undefined)

            return
          }

          // The page owns every other key (T7): Escape, ⌘/Ctrl+1–9 and the rest belong to its own
          // fields, dialogs and menus. The host's page shortcuts work while the host has focus;
          // the way back there is the documented host chord below or the panel's Close.
        }

        // Standalone views keep provider keys. Host return is an explicit, documented
        // chord that works on both macOS and other desktop platforms.
        if (
          input.type !== 'keyDown' ||
          input.key?.toLowerCase() !== 'h' ||
          input.shift !== true ||
          (input.meta !== true && input.control !== true)
        ) {
          return
        }

        event.preventDefault()
        const host = deps.hostWindow()

        if (host && !host.isDestroyed()) {
          host.webContents.focus?.()
        }

        deps.onReturnToHost?.()
      }
    )

    const hasActiveLoad = (): boolean =>
      record.navigationBegun &&
      !record.awaitingLoadStart &&
      record.activeLoadGuard !== null &&
      matchesIntent(record, record.activeLoadGuard)

    const reportNavigation = (inPage: boolean) => (_event: unknown, url: string, isMainFrame = true) => {
      if (
        !isMainFrame ||
        !isCurrent(record) ||
        !hasActiveLoad() ||
        (inPage && record.awaitingLoadCommit) ||
        record.status === 'error' ||
        guestIds.get(contents.id) !== record.viewId
      ) {
        return
      }

      if (!inPage) {
        record.awaitingLoadCommit = false
        record.hasCommittedDocument = true
        record.activeLoadUrl = url
        record.documentId += 1
        record.gesture = null
        closeEditMenu(record.viewId)
      }

      commitIntentHistoryFloor(record, url)

      const guard = captureDocumentGuard(record)
      record.lastActiveAt = now()
      const match = matchAppPanelRoute(url, record.webOrigin, record.routes)
      emit(
        record,
        {
          status: record.status,
          canGoBack: canNavigateHistory(record, 'back'),
          canGoForward: canNavigateHistory(record, 'forward'),
          matchedRouteId: match?.id ?? null,
          atRouteRoot: match?.root ?? false
        },
        guard
      )
    }

    // First paint: the view attaches once this navigation's main frame has finished loading (not at
    // `dom-ready`, which fires before a client-rendered page paints), never before (the host ground
    // and header progress show until then), never for a refused landing, and never for a record
    // that lost its account, generation, partition, attachment, intent or document meanwhile.
    const markPainted = (guard: DocumentGuard) => {
      if (record.painted || !record.navigationBegun || record.status === 'error' || !matchesDocument(record, guard)) {
        return
      }

      record.painted = true
      applyLayout(record)
    }

    contents.on('did-start-navigation', (_event: unknown, url: string, isInPlace = false, isMainFrame = true) => {
      if (!isMainFrame || isInPlace || !isCurrent(record) || guestIds.get(contents.id) !== record.viewId) {
        return
      }

      closeEditMenu(record.viewId)

      if (
        record.navigationBegun &&
        record.awaitingLoadStart &&
        record.pendingLoadGuard &&
        matchesIntent(record, record.pendingLoadGuard) &&
        (record.pendingLoadUrl === null || sameNavigationTarget(url, record.pendingLoadUrl))
      ) {
        record.awaitingLoadStart = false
        record.activeLoadGuard = record.pendingLoadGuard
        record.activeLoadUrl = url
        record.pendingLoadGuard = null
        record.pendingLoadUrl = null
      } else if (hasActiveLoad()) {
        record.activeLoadUrl = url
      }
    })
    contents.on('did-redirect-navigation', (_event: unknown, url: string, isInPlace = false, isMainFrame = true) => {
      if (!isMainFrame || isInPlace || !isCurrent(record) || guestIds.get(contents.id) !== record.viewId) {
        return
      }

      if (hasActiveLoad()) {
        record.activeLoadUrl = url
      }
    })
    contents.on('did-navigate', reportNavigation(false))
    contents.on('did-navigate-in-page', reportNavigation(true))
    contents.on('did-finish-load', () => {
      if (
        !isCurrent(record) ||
        !hasActiveLoad() ||
        record.awaitingLoadCommit ||
        guestIds.get(contents.id) !== record.viewId
      ) {
        return
      }

      record.hasCommittedDocument = true
      commitIntentHistoryFloor(record, contents.getURL?.())
      const guard = captureDocumentGuard(record)
      // A launch is terminal once its main frame painted. Do not let a stale
      // header from that navigation be consumed by a later retry/reload.
      record.expectedLanding = null
      record.expectedLandingGuard = null
      markPainted(guard)

      if (matchesDocument(record, guard) && record.status === 'launching') {
        emit(record, { status: 'ready' }, guard)
        settleOpenComplete(record)
      }
    })
    contents.on(
      'did-fail-load',
      (_event: unknown, code: number, _description: string, failedUrl: string, isMainFrame: boolean) => {
        if (
          !isMainFrame ||
          code === -3 ||
          !isCurrent(record) ||
          !hasActiveLoad() ||
          guestIds.get(contents.id) !== record.viewId
        ) {
          return
        }

        if (
          record.awaitingLoadCommit &&
          failedUrl &&
          record.activeLoadUrl &&
          !sameNavigationTarget(failedUrl, record.activeLoadUrl)
        ) {
          return
        }

        const guard = captureDocumentGuard(record)
        record.expectedLanding = null
        record.expectedLandingGuard = null

        if (matchesDocument(record, guard)) {
          emit(record, { status: 'error', error: 'load_failed' }, guard)
          settleOpenFailed(record, 'load_failed')
        }
      }
    )
    contents.on('render-process-gone', () => {
      record.expectedLanding = null
      record.expectedLandingGuard = null
      const guestRssKb = sampleGuestRssKb(record)
      const idleMs = Math.max(0, now() - record.lastActiveAt)

      if (isCurrent(record) && guestIds.get(contents.id) === record.viewId) {
        const guard = captureDocumentGuard(record)
        emit(record, { status: 'error', error: 'load_failed' }, guard)
        record.telemetry.settled = true
        emitTelemetry({
          rung: record.telemetry.rung,
          event: 'crash',
          outcome: 'crashed',
          idleMs,
          ...(guestRssKb === undefined ? {} : { guestRssKb })
        })
      }

      // Immediately hide and destroy the dead record/WebContents so the next open or Retry
      // cold-creates a clean WebContentsView instead of navigating a crashed renderer.
      void destroyRecord(record, { emitDestroyed: false, recordTelemetry: false })
    })
    contents.on('destroyed', () => {
      guestIds.delete(contents.id)
      popupTimestamps.delete(contents.id)
      syncPanelContext(record)
    })
    trackPanelContext(record)
  }

  /** Bind the window-close contract to the host the first time it is seen. */
  const ensureHostBound = (host: HostWindowLike): void => {
    if (boundHosts.has(host)) {
      return
    }

    boundHosts.add(host)
    host.once('closed', () => {
      for (const record of [...records.values()]) {
        void destroyRecord(record)
      }
    })
  }

  // ---- geometry ------------------------------------------------------------

  const applyLayout = (record: ViewRecord): void => {
    const host = deps.hostWindow()

    if (!host || host.isDestroyed() || record.closing) {
      closeEditMenu(record.viewId)

      return
    }

    const shouldAttach =
      record.visible &&
      !record.overlayActive &&
      record.bounds !== null &&
      record.painted &&
      record.status !== 'error' &&
      isCurrent(record)

    if (shouldAttach) {
      if (!record.attached) {
        host.contentView.addChildView(record.view)
        record.attached = true
      }

      if (record.appliedCornerRadius !== record.cornerRadius) {
        record.view.setBorderRadius?.(record.cornerRadius)
        record.appliedCornerRadius = record.cornerRadius
      }

      record.view.setBounds(record.bounds!)
      record.view.setVisible(true)
    } else if (record.attached) {
      closeEditMenu(record.viewId)
      record.gesture = null
      record.view.setVisible(false)
      host.contentView.removeChildView(record.view)
      record.attached = false
    }

    syncPanelContext(record)
  }

  const clampToHost = (bounds: AppViewBounds): AppViewBounds => {
    const host = deps.hostWindow()

    if (!host || host.isDestroyed()) {
      throw new Error('app_view_host_unavailable')
    }

    const content = host.getContentBounds()
    const clamped = clampBrowserBounds(scaleBrowserBounds(bounds, deps.zoomFactor?.() ?? 1), content)
    const y = Math.max(clamped.y, APP_VIEW_TOP_INSET_DIPS)

    return { x: clamped.x, y, width: clamped.width, height: Math.max(0, clamped.height - (y - clamped.y)) }
  }

  /** CSS pixels to whole DIPs, never more than half the view's shorter side. Anything else is square. */
  const cornerRadius = (radius: unknown, bounds: AppViewBounds): number => {
    if (typeof radius !== 'number' || !Number.isFinite(radius) || radius <= 0) {
      return 0
    }

    const zoom = deps.zoomFactor?.() ?? 1
    const scaled = Math.round(radius * (Number.isFinite(zoom) && zoom > 0 ? zoom : 1))

    return Math.min(scaled, Math.floor(Math.min(bounds.width, bounds.height) / 2))
  }

  // ---- lifecycle -----------------------------------------------------------

  const destroyRecord = async (
    record: ViewRecord,
    options?: {
      emitDestroyed?: boolean
      telemetryOutcome?: 'destroyed' | 'superseded' | 'policy_mismatch' | 'revoked'
      recordTelemetry?: boolean
    }
  ): Promise<void> => {
    if (record.closing) {
      return
    }

    const guestRssKb = sampleGuestRssKb(record)
    const idleMs = Math.max(0, now() - record.lastActiveAt)

    record.closing = true
    hideAndDetach(record)
    cancelDownloads(entry => entry.viewId === record.viewId)
    records.delete(record.viewId)
    const key = liveKey(record.accountKey, record.generation, record.app)

    if (liveKeys.get(key) === record.viewId) {
      liveKeys.delete(key)
    }

    if (options?.recordTelemetry !== false) {
      record.telemetry.settled = true
      emitTelemetry({
        rung: record.telemetry.rung,
        event: 'teardown',
        outcome: options?.telemetryOutcome ?? 'destroyed',
        ...(record.telemetry.manifestMs === undefined ? {} : { manifestMs: record.telemetry.manifestMs }),
        ...(record.telemetry.launchMs === undefined ? {} : { launchMs: record.telemetry.launchMs }),
        totalMs: Math.max(0, now() - record.telemetry.startedAt),
        idleMs,
        ...(guestRssKb === undefined ? {} : { guestRssKb })
      })
    }

    const contents = record.view.webContents

    if (contents && !contents.isDestroyed()) {
      const destroyed = new Promise<void>(resolve => {
        contents.once('destroyed', () => resolve())
      })

      try {
        contents.close()
      } catch {
        // A teardown race is already contained by record removal and the
        // account partition's deny-and-clear barrier below.
      }

      await Promise.race([destroyed, sleep(APP_VIEW_DESTROY_GRACE_MS)])
    }

    if (options?.emitDestroyed !== false) {
      emit(record, { status: 'destroyed' })
    }
  }

  const refusalError = (error: unknown): { error: AppViewError; retryAfterMs?: number; retryable: boolean } => {
    const transport = appViewTransportFailure(error)

    if (transport) {
      if (isRefusal(transport.code)) {
        const retryAfterMs =
          typeof transport.details?.retry_after_ms === 'number'
            ? Math.min(transport.details.retry_after_ms, MAX_RETRY_DELAY_MS)
            : (transport.retryAfterMs ?? undefined)

        const retryable = transport.code === 'temporarily_unavailable' || transport.code === 'rate_limited'

        return { error: transport.code as AppViewError, retryAfterMs, retryable }
      }

      if (transport.code === 'app_surface_cancelled' || transport.code === 'account_unavailable') {
        return { error: 'account_unavailable', retryable: false }
      }
    }

    return { error: 'temporarily_unavailable', retryable: false }
  }

  /**
   * Resolve and navigate for one explicit intent. Exactly one automatic retry per user operation,
   * and only when the platform's answer proves a fresh launch is safe. Every async step verifies
   * the full `{account, generation, app, attachment, intent}` guard before acting.
   */
  const navigateAttempt = async (record: ViewRecord, guard: IntentGuard): Promise<void> => {
    const surfaces = deps.surfaces()

    if (!surfaces || !matchesIntent(record, guard)) {
      if (!surfaces && isCurrent(record) && matchesIntent(record, guard)) {
        emit(record, { status: 'error', error: 'account_unavailable' }, guard)
        settleOpenFailed(record, 'account_unavailable')
      }

      return
    }

    let manifest: AppManifestResponse
    const manifestStart = now()

    try {
      manifest = await surfaces.manifest(record.app)
    } catch (error) {
      if (!matchesIntent(record, guard)) {
        return
      }

      const refusal = refusalError(error)
      const mapped = refusal.error === 'route_unknown' ? 'app_unavailable' : refusal.error
      emit(record, { status: 'error', error: mapped }, guard)
      settleOpenFailed(record, mapped)

      return
    }

    if (!matchesIntent(record, guard)) {
      return
    }

    record.telemetry.manifestMs = Math.max(0, now() - manifestStart)

    if (networkPolicyFingerprint(manifest) !== record.networkPolicy) {
      // The origin, the app version, or the reach it granted changed under
      // us. The session was configured for the old one, and a repin that
      // narrows reach must not leave this view running with the old grant.
      // Emit the typed refusal first, then immediately hide and destroy the
      // record/WebContents without overwriting the renderer's refusal state.
      emit(record, { status: 'error', error: 'app_unavailable' }, guard)
      void destroyRecord(record, { emitDestroyed: false, telemetryOutcome: 'policy_mismatch' })

      return
    }

    record.routes = manifest.manifest.routes
    const route = manifest.manifest.routes.find(entry => entry.id === record.routeId)

    if (!route) {
      emit(record, { status: 'error', error: 'route_unknown' }, guard)
      settleOpenFailed(record, 'route_unknown')

      return
    }

    let target: string

    // A management open, asked for by the panel or named as a role by this same manifest, is
    // signed or nothing (R3-A2): no plain page, for a never-linked or linked v1 app or a v2 app.
    for (const id of appManageRouteIds(manifest.manage)) {
      record.manageRouteIds.add(id)
    }

    const manageOpen = record.purpose === 'manage' || record.manageRouteIds.has(record.routeId)

    if (manageOpen) {
      record.purpose = 'manage'
    }

    if (manageOpen && route.session !== 'required') {
      emit(record, { status: 'error', error: 'route_session_not_required' }, guard)
      settleOpenFailed(record, 'route_session_not_required')

      return
    }

    if (route.session === 'none') {
      target = `${manifest.web_origin}${route.path}`
    } else if (
      !manageOpen &&
      !record.reused &&
      manifest.manifest.launch?.profile === 'atum.app-launch/1' &&
      manifest.manifest.link?.state !== 'linked' &&
      deps.openRouteWithoutSession?.(record.app, record.routeId) === true
    ) {
      // Legacy v1 unlinked Bot API plain-page fallback is never retained or reused.
      record.reusable = false
      target = `${manifest.web_origin}${route.path}`
    } else {
      let issued: AppLaunchIssue
      const launchStart = now()

      try {
        issued = await surfaces.launch(record.app, record.routeId)
      } catch (error) {
        if (!matchesIntent(record, guard)) {
          return
        }

        const refusal = refusalError(error)

        if (refusal.retryable && !record.retryUsed) {
          record.retryUsed = true
          const delay = refusal.retryAfterMs ?? 1_000
          emit(record, { status: 'launching', retryAfterMs: delay }, guard)
          await sleep(Math.min(delay, MAX_RETRY_DELAY_MS))

          if (!matchesIntent(record, guard)) {
            return
          }

          return navigateAttempt(record, guard)
        }

        emit(
          record,
          {
            status: 'error',
            error: refusal.error,
            ...(refusal.retryAfterMs === undefined ? {} : { retryAfterMs: refusal.retryAfterMs })
          },
          guard
        )
        settleOpenFailed(record, refusal.error)

        return
      }

      if (!matchesIntent(record, guard)) {
        return
      }

      record.telemetry.launchMs = Math.max(0, now() - launchStart)

      if (issued.expiresAt <= now()) {
        if (!record.retryUsed && !record.navigationBegun) {
          // Expired before any navigation: provably unredeemed, one fresh launch.
          record.retryUsed = true

          return navigateAttempt(record, guard)
        }

        // A second expired launch is never navigated.
        emit(record, { status: 'error', error: 'temporarily_unavailable' }, guard)
        settleOpenFailed(record, 'temporarily_unavailable')

        return
      }

      // The landing check matches the response URL, which never carries a fragment.
      target = (record.launchV2 && record.startParam && appendAtumStartParam(issued.launchUrl, record.startParam))
        || issued.launchUrl
      record.expectedLanding = issued.launchUrl

      try {
        const launch = new URL(issued.launchUrl)
        record.launchPath = launch.pathname
        record.launchParams = [...launch.searchParams.keys()].map(name => name.toLowerCase())
        record.seenLaunchPaths.add(normalizedPath(launch.pathname))

        for (const key of record.launchParams) {
          record.seenLaunchParams.add(key)
        }
      } catch {
        record.launchPath = null
        record.launchParams = []
      }
    }

    const contents = record.view.webContents

    if (!matchesIntent(record, guard) || !contents || contents.isDestroyed()) {
      return
    }

    const loadDocumentId = ++record.documentId
    const loadGuard: DocumentGuard = { ...guard, documentId: loadDocumentId }

    if (record.expectedLanding !== null) {
      record.expectedLandingGuard = loadGuard
    }

    record.pendingLoadGuard = guard
    record.pendingLoadUrl = target
    record.activeLoadGuard = null
    record.activeLoadUrl = null
    record.awaitingLoadStart = true
    record.awaitingLoadCommit = record.reused || record.hasCommittedDocument
    record.navigationBegun = true
    record.telemetry.loadStartedAt = now()

    try {
      await contents.loadURL(target)
    } catch {
      // Once loadURL has begun, nothing is "unredeemed": report, never relaunch.
      if (matchesDocument(record, loadGuard) && record.status === 'launching') {
        emit(record, { status: 'error', error: 'load_failed' }, loadGuard)
        settleOpenFailed(record, 'load_failed')
      }
    }
  }

  /**
   * Begin a brand-new navigation intent on `record`, superseding any prior in-flight intent.
   * Synchronously hides the native view and clears all prior launch state so nothing from the
   * previous route can show underneath or leak into the new intent.
   */
  const startNavigate = (record: ViewRecord, rung: AppViewTelemetryRung, startedAt: number): Promise<void> => {
    record.intentId += 1
    record.documentId += 1
    record.navigationRevision += 1
    record.navigationBegun = false
    record.committedUrl = null
    record.awaitingLoadStart = false
    record.awaitingLoadCommit = false
    record.pendingLoadGuard = null
    record.pendingLoadUrl = null
    record.activeLoadUrl = null
    record.activeLoadGuard = null
    record.floorPending = true
    record.retryUsed = false
    record.expectedLanding = null
    record.expectedLandingGuard = null
    record.launchPath = null
    record.launchParams = []
    record.linkWatch = null
    record.lastActiveAt = startedAt

    if (rung === 'reuse_navigate') {
      try {
        record.view.webContents.navigationHistory?.clear?.()
      } catch {
        /* history may be unavailable during teardown */
      }
    }

    // A fresh launch is a new first paint: the previous document never shows under it, and
    // transfers started on the superseded intent are cancelled immediately.
    cancelDownloads(entry => entry.viewId === record.viewId)
    hideAndDetach(record)
    record.telemetry = {
      rung,
      intentId: record.intentId,
      startedAt,
      settled: false
    }

    const guard = captureIntentGuard(record)
    emit(record, { status: 'launching' }, guard)

    const operation = navigateAttempt(record, guard).finally(() => {
      if (record.operation === operation) {
        record.operation = null
      }
    })

    record.operation = operation

    return operation
  }

  const isNavigableAppEntry = (record: ViewRecord, rawUrl: string | undefined): boolean => {
    if (!rawUrl) {
      return false
    }

    try {
      const current = new URL(rawUrl)

      // A same-origin redirect can keep a signed code on another spelling of the launch path
      // (`/launch/`) or on a callback path: any launch or sign-in parameter is never reloadable
      // in place or navigable through back/forward history.
      const carriesLaunch = [...current.searchParams.keys()].some(name => {
        const key = name.toLowerCase()

        return LAUNCH_QUERY_KEYS.has(key) || record.launchParams.includes(key) || record.seenLaunchParams.has(key)
      })

      const path = normalizedPath(current.pathname)

      return (
        current.protocol === 'https:' &&
        matchesOrigin(current, record.webOrigin) &&
        (record.launchPath === null || path !== normalizedPath(record.launchPath)) &&
        !record.seenLaunchPaths.has(path) &&
        !carriesLaunch &&
        !current.hash.includes('atum_start_param')
      )
    } catch {
      return false
    }
  }

  const commitIntentHistoryFloor = (record: ViewRecord, url: string | undefined): void => {
    if (!record.floorPending || !isNavigableAppEntry(record, url)) {
      return
    }

    const history = record.view.webContents.navigationHistory

    try {
      history?.clear?.()
    } catch {
      /* mock or tearing-down guest */
    }

    record.historyFloorIndex = history?.getActiveIndex?.() ?? 0
    record.floorPending = false
  }

  const canNavigateHistory = (record: ViewRecord, direction: 'back' | 'forward'): boolean => {
    const history = record.view.webContents.navigationHistory

    if (!history || record.floorPending) {
      return false
    }

    if (direction === 'back') {
      if (!history.canGoBack()) {
        return false
      }

      if (typeof history.getActiveIndex === 'function') {
        const activeIndex = history.getActiveIndex()

        if (activeIndex <= record.historyFloorIndex) {
          return false
        }

        if (typeof history.getEntryAtIndex === 'function') {
          const entry = history.getEntryAtIndex(activeIndex - 1)

          if (!isNavigableAppEntry(record, entry?.url)) {
            return false
          }
        }
      }

      return true
    }

    if (!history.canGoForward()) {
      return false
    }

    if (typeof history.getActiveIndex === 'function' && typeof history.getEntryAtIndex === 'function') {
      const entry = history.getEntryAtIndex(history.getActiveIndex() + 1)

      if (!isNavigableAppEntry(record, entry?.url)) {
        return false
      }
    }

    return true
  }

  const reloadableInPlace = (record: ViewRecord): boolean => {
    const contents = record.view.webContents

    if (record.status !== 'ready' || !record.painted || !contents.reload || contents.isDestroyed()) {
      return false
    }

    return isNavigableAppEntry(record, contents.getURL?.())
  }

  // ---- public API ----------------------------------------------------------

  const requireRecord = (viewId: unknown, sender: AppViewIpcEvent['sender']): ViewRecord => {
    const host = deps.hostWindow()

    if (!host || host.isDestroyed() || host.webContents.id !== sender.id) {
      throw new Error('untrusted_renderer')
    }

    const record = typeof viewId === 'string' ? records.get(viewId) : undefined

    if (!record || record.closing) {
      throw new Error('app_view_unknown')
    }

    return record
  }

  const open = async (input: AppViewOpenInput, sender?: AppViewIpcEvent['sender']): Promise<AppViewOpenResult> => {
    const host = deps.hostWindow()

    if (!host || host.isDestroyed()) {
      throw new Error('app_view_host_unavailable')
    }

    if (sender && host.webContents.id !== sender.id) {
      throw new Error('untrusted_renderer')
    }

    const app = typeof input?.app === 'string' ? input.app.trim().toLowerCase() : ''
    const routeId = typeof input?.route_id === 'string' ? input.route_id.trim() : ''

    if (!isAppId(app) || !knownAppIds().includes(app)) {
      throw new Error('app_id_invalid')
    }

    if (!/^[a-z][a-z0-9_-]{0,63}$/.test(routeId)) {
      throw new Error('route_unknown')
    }

    const startParam = input?.start_param === undefined ? null : input.start_param

    if (startParam !== null && (typeof startParam !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(startParam))) {
      throw new Error('route_unknown')
    }

    if (input?.purpose !== undefined && input.purpose !== 'manage') {
      throw new Error('route_unknown')
    }

    const purpose: 'page' | 'manage' = input?.purpose === 'manage' ? 'manage' : 'page'

    ensureHostBound(host)
    const account = currentAccount()
    const partition = appViewPartition(account.accountKey, app)

    if (blockedPartitions.has(partition)) {
      throw new Error('account_unavailable')
    }

    const startedAt = now()
    const key = liveKey(account.accountKey, account.generation, app)
    const existing = liveKeys.get(key)
    // The person's explicit retry: a distinct opening and a distinct view, never a join.
    const fresh = input?.fresh === true
    const panelNavigation = input.panelNavigation === true
    const presentation = { background: appViewBackground(input?.background), languages: appViewAcceptLanguages(input?.locale) }

    if (existing) {
      const record = records.get(existing)
      const contents = record?.view.webContents
      const nextRoute = record?.routes.find(entry => entry.id === routeId)
      const canReuse = Boolean(record && record.reusable && (record.launchV2 || nextRoute?.session === 'none'))

      if (!record || record.closing || !contents || contents.isDestroyed()) {
        if (record && !record.closing) {
          void destroyRecord(record, { telemetryOutcome: 'superseded' })
        } else if (liveKeys.get(key) === existing) {
          liveKeys.delete(key)
        }
      } else if (fresh || !canReuse) {
        // Removed from every map synchronously; the guest closes behind the new opening.
        // Only `atum.app-launch/2` signed launches and `route.session === 'none'` routes may reuse a container.
        void destroyRecord(record, { telemetryOutcome: 'superseded' })
      } else {
        // One-view container reuse per `{account, generation, app}` (T10):
        // keep the live WebContentsView, synchronously hide it, clear prior target state,
        // and ALWAYS execute a fresh signed launch (or fresh manifest/route check for session='none')
        // so protected targets never bypass signed launch (T1).
        try {
          contents.stop?.()
        } catch {
          /* guest may have no active load */
        }

        // A retry or menu refresh of the same route never downgrades a latched management view;
        // a different route is a new selection and takes the purpose it was asked with.
        const keepManage = record.purpose === 'manage' && record.routeId === routeId
        record.reused = true
        record.attachmentId += 1
        record.routeId = routeId
        record.startParam = startParam
        record.panelNavigation = panelNavigation
        record.purpose = keepManage || record.manageRouteIds.has(routeId) ? 'manage' : purpose

        if (presentation.background) {
          record.background = presentation.background
          record.view.setBackgroundColor?.(presentation.background)
        }

        const configured = configuredSessions.get(record.partition)

        if (presentation.languages && configured) {
          configured.languages = presentation.languages
        }

        void startNavigate(record, 'reuse_navigate', startedAt)

        return { viewId: record.viewId }
      }
    }

    // Reserve the key before the first await so concurrent opens for the
    // exact same `{account, generation, app, route, startParam}` share one outcome.
    // A `fresh` retry or a different route/startParam target supersedes the in-flight opening.
    const inFlight = openings.get(key)

    if (
      inFlight &&
      !fresh &&
      inFlight.routeId === routeId &&
      inFlight.startParam === startParam &&
      inFlight.panelNavigation === panelNavigation &&
      inFlight.purpose === purpose
    ) {
      return inFlight.promise
    }

    const token = {}
    const claimed = () => openings.get(key)?.token === token

    const opening = createView(
      account,
      key,
      app,
      routeId,
      panelNavigation,
      startParam,
      presentation,
      claimed,
      startedAt,
      purpose
    ).finally(() => {
      if (claimed()) {
        openings.delete(key)
      }
    })

    openings.set(key, {
      accountKey: account.accountKey,
      generation: account.generation,
      app,
      routeId,
      startParam,
      panelNavigation,
      purpose,
      promise: opening,
      token
    })

    return opening
  }

  const createView = async (
    account: { accountKey: string; generation: number },
    key: string,
    app: string,
    routeId: string,
    panelNavigation: boolean,
    startParam: string | null = null,
    presentation: { background: string | null; languages: string | null } = { background: null, languages: null },
    claimed: () => boolean = () => true,
    startedAt: number = now(),
    purpose: 'page' | 'manage' = 'page'
  ): Promise<AppViewOpenResult> => {
    const surfaces = deps.surfaces()

    if (!surfaces) {
      throw new Error('account_unavailable')
    }

    // The manifest decides the origin the partition is locked to before any
    // guest exists; the route must be declared.
    const partition = appViewPartition(account.accountKey, app)
    const expectedEpoch = partitionEpochs.get(partition) ?? 0
    const manifest = await surfaces.manifest(app)
    const current = deps.account()

    if (
      !current ||
      current.accountKey !== account.accountKey ||
      current.generation !== account.generation ||
      blockedAccounts.has(account.accountKey) ||
      blockedPartitions.has(partition) ||
      (partitionEpochs.get(partition) ?? 0) !== expectedEpoch
    ) {
      throw new Error('account_unavailable')
    }

    if (!claimed()) {
      throw new Error('app_view_superseded')
    }

    if (!manifest.manifest.routes.some(route => route.id === routeId)) {
      throw new Error('route_unknown')
    }

    const manageRouteIds = appManageRouteIds(manifest.manage)

    await configureSession(
      partition,
      manifest.web_origin,
      new Set(manifest.network_origins.filter(entry => entry.kinds.includes('connect')).map(entry => entry.origin))
    )

    const afterNetwork = deps.account()

    if (
      disposed ||
      !afterNetwork ||
      afterNetwork.accountKey !== account.accountKey ||
      afterNetwork.generation !== account.generation ||
      blockedAccounts.has(account.accountKey) ||
      blockedPartitions.has(partition) ||
      (partitionEpochs.get(partition) ?? 0) !== expectedEpoch
    ) {
      throw new Error('account_unavailable')
    }

    // An explicit retry or newer target replaced this opening while it waited: never create a view.
    if (!claimed()) {
      throw new Error('app_view_superseded')
    }

    // Strictly 1 visible view per `{account, generation, app}` (zero parked views).
    const priorId = liveKeys.get(key)

    if (priorId) {
      const prior = records.get(priorId)

      if (prior && !prior.closing) {
        void destroyRecord(prior, { telemetryOutcome: 'superseded' })
      } else {
        liveKeys.delete(key)
      }
    }

    // Atum's locale, as a CORS-safelisted request header on the app's own origin only.
    const configured = configuredSessions.get(partition)

    if (presentation.languages && configured) {
      configured.languages = presentation.languages
    }

    const embedNonce = manifest.manifest.embed && deps.panelPreload ? randomUUID() : null

    const view = deps.createView({
      ...(embedNonce ? { preload: deps.panelPreload, additionalArguments: [`--atum-panel-nonce=${embedNonce}`] } : {}),
      partition,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      devTools: false,
      navigateOnDragDrop: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      spellcheck: false
    })

    if (presentation.background) {
      view.setBackgroundColor?.(presentation.background)
    }

    const record: ViewRecord = {
      viewId: randomId(),
      app,
      routeId,
      accountKey: account.accountKey,
      generation: account.generation,
      partition,
      partitionEpoch: expectedEpoch,
      webOrigin: manifest.web_origin,
      networkPolicy: networkPolicyFingerprint(manifest),
      view,
      attached: false,
      visible: false,
      overlayActive: false,
      bounds: null,
      cornerRadius: 0,
      appliedCornerRadius: 0,
      status: 'launching',
      navigationBegun: false,
      retryUsed: false,
      expectedLanding: null,
      expectedLandingGuard: null,
      launchPath: null,
      launchParams: [],
      seenLaunchPaths: new Set<string>(),
      seenLaunchParams: new Set<string>(),
      historyFloorIndex: 0,
      floorPending: true,
      awaitingLoadStart: false,
      awaitingLoadCommit: false,
      hasCommittedDocument: false,
      pendingLoadGuard: null,
      pendingLoadUrl: null,
      activeLoadUrl: null,
      activeLoadGuard: null,
      reusable: true,
      reused: false,
      background: presentation.background,
      painted: false,
      closing: false,
      operation: null,
      linkWatch: null,
      launchV2: manifest.manifest.launch?.profile === 'atum.app-launch/2',
      embedNonce,
      routes: manifest.manifest.routes,
      panelNavigation,
      navigationRevision: 0,
      attachmentId: 1,
      intentId: 0,
      documentId: 0,
      lastActiveAt: startedAt,
      telemetry: {
        rung: 'cold_create',
        intentId: 0,
        startedAt,
        settled: false
      },
      startParam,
      purpose: purpose === 'manage' || manageRouteIds.has(routeId) ? 'manage' : 'page',
      manageRouteIds,
      gesture: null,
      committedUrl: null,
      panelDocumentReady: false,
      navigating: false,
      visitId: 0,
      panelContext: null,
      panelContextGrant: null
    }

    records.set(record.viewId, record)
    liveKeys.set(key, record.viewId)
    attachGuestPolicy(record)
    void startNavigate(record, 'cold_create', startedAt)

    return { viewId: record.viewId }
  }

  const controller: AppViewController = {
    open: input => open(input),
    setBounds: input => {
      const record = records.get(input?.viewId)

      if (!record || record.closing) {
        throw new Error('app_view_unknown')
      }

      record.bounds = clampToHost(input.bounds)
      record.cornerRadius = cornerRadius(input.borderRadius, record.bounds)
      applyLayout(record)
    },
    setVisibility: input => {
      const record = records.get(input?.viewId)

      if (!record || record.closing) {
        throw new Error('app_view_unknown')
      }

      record.visible = input.visible === true
      record.overlayActive = input.overlayActive === true
      record.lastActiveAt = now()
      applyLayout(record)
    },
    focus: viewId => {
      const record = records.get(viewId)

      const contents = record?.view.webContents

      // A view that finished loading while the person is in another app must not pull Atum forward.
      if (record && !record.closing && record.attached && contents && !contents.isDestroyed() &&
        mayFocusViewContents(deps.hostWindow())) {
        record.lastActiveAt = now()
        contents.focus()
      }
    },
    back: viewId => {
      const record = records.get(viewId)

      if (record && isCurrent(record) && canNavigateHistory(record, 'back')) {
        record.lastActiveAt = now()
        record.view.webContents.navigationHistory?.goBack()
      }
    },
    forward: viewId => {
      const record = records.get(viewId)

      if (record && isCurrent(record) && canNavigateHistory(record, 'forward')) {
        record.lastActiveAt = now()
        record.view.webContents.navigationHistory?.goForward()
      }
    },
    external: async viewId => {
      const record = records.get(viewId)

      if (!record || !isCurrent(record)) {
        return
      }

      record.lastActiveAt = now()
      const current = record.view.webContents.getURL?.()
      const match = current ? matchAppPanelRoute(current, record.webOrigin, record.routes) : null
      const tiedIds = current ? matchAppPanelRouteIds(current, record.webOrigin, record.routes) : []
      const route = record.routes.find(entry => entry.id === (match?.id ?? record.routeId))
      const destinationPath = route ? normalizeAppPanelPath(route.path, record.webOrigin) : null
      const destinationSharesManagePath =
        destinationPath !== null &&
        record.routes.some(
          entry =>
            record.manageRouteIds.has(entry.id) && normalizeAppPanelPath(entry.path, record.webOrigin) === destinationPath
        )

      // R3-A2: the app's own account or settings page opens signed and in the panel only. The
      // view's effective purpose, every role a manifest declared, every tied longest-path match on
      // the live URL, and equal-path destination sharing are checked here so an ordinary route
      // sharing a management role's URL cannot send that URL out to the system browser.
      if (
        record.purpose === 'manage' ||
        record.manageRouteIds.has(record.routeId) ||
        (route !== undefined && record.manageRouteIds.has(route.id)) ||
        tiedIds.some(id => record.manageRouteIds.has(id)) ||
        destinationSharesManagePath
      ) {
        throw new Error('navigation_blocked')
      }

      if (!route) {
        return
      }

      const url = new URL(route.path, record.webOrigin)
      url.search = ''
      url.hash = ''
      await deps.openExternal(url.toString())
    },
    reload: async viewId => {
      const record = records.get(viewId)

      if (!record || record.closing) {
        throw new Error('app_view_unknown')
      }

      const startedAt = now()

      // A painted page that is not a one-time launch document reloads in place. Anything else
      // (a launch URL, a start parameter, a failed or unpainted load) is a new user operation:
      // one retry budget, one fresh launch for a session-required route.
      if (!record.operation && isCurrent(record) && reloadableInPlace(record)) {
        record.intentId += 1
        record.documentId += 1
        record.navigationRevision += 1
        record.expectedLanding = null
        record.expectedLandingGuard = null
        record.gesture = null
        const reloadIntentGuard = captureIntentGuard(record)
        record.pendingLoadGuard = reloadIntentGuard
        record.pendingLoadUrl = record.view.webContents.getURL?.() || null
        record.activeLoadGuard = null
        record.activeLoadUrl = null
        record.awaitingLoadStart = true
        record.awaitingLoadCommit = true
        record.navigationBegun = true
        record.committedUrl = null
        record.lastActiveAt = startedAt
        record.telemetry = {
          rung: 'reload_in_place',
          intentId: record.intentId,
          startedAt,
          loadStartedAt: startedAt,
          settled: false
        }
        cancelDownloads(entry => entry.viewId === record.viewId)
        closeEditMenu(record.viewId)
        emit(record, { status: 'launching' }, captureDocumentGuard(record))
        record.view.webContents.reload!()

        return
      }

      await startNavigate(record, 'reuse_navigate', startedAt)
    },
    close: async viewId => {
      const record = records.get(viewId)

      if (record) {
        await destroyRecord(record, { telemetryOutcome: 'destroyed' })
      }
    },
    revokeAccount: async ({ accountKey, generation }) => {
      // Blocked from here; released only by this revocation succeeding or by
      // a later complete sweep. A failed clear leaves the account poisoned.
      blockedAccounts.add(accountKey)
      closeEditMenu()
      cancelDownloads(entry => entry.accountKey === accountKey)

      for (const [key, entry] of openings.entries()) {
        if (entry.accountKey === accountKey && entry.generation <= generation) {
          openings.delete(key)
        }
      }

      const outgoing = [...records.values()].filter(
        record => record.accountKey === accountKey && record.generation <= generation
      )

      // Synchronously hide and detach every outgoing view BEFORE awaiting async teardown/clear
      // so zero pixels of the previous account can linger during account hand-off.
      for (const record of outgoing) {
        hideAndDetach(record)
      }

      await Promise.all(outgoing.map(record => destroyRecord(record, { telemetryOutcome: 'revoked' })))
      const partitions = new Set<string>()

      for (const app of knownAppIds().filter(isAppId)) {
        partitions.add(appViewPartition(accountKey, app))
      }

      for (const record of outgoing) {
        partitions.add(record.partition)
      }

      const partitionList = [...partitions]
      const accountEpochs = new Map<string, number>()

      for (const partition of partitionList) {
        const nextEpoch = (partitionEpochs.get(partition) ?? 0) + 1
        partitionEpochs.set(partition, nextEpoch)
        accountEpochs.set(partition, nextEpoch)
      }

      await forEachBounded(partitionList, CLEAR_CONCURRENCY, partition =>
        clearPartition(partition, accountEpochs.get(partition))
      )

      for (const partition of partitionList) {
        if (partitionEpochs.get(partition) === accountEpochs.get(partition)) {
          blockedPartitions.delete(partition)
        }
      }

      blockedAccounts.delete(accountKey)
    },
    revokeApp: async ({ accountKey, generation, app }) => {
      // Revocation may arrive after the authenticated catalog has already
      // removed the app. It is a cleanup authority, not an open grant.
      if (!isAppId(app)) {
        throw new Error('app_id_invalid')
      }

      const partition = appViewPartition(accountKey, app)
      blockedPartitions.add(partition)
      cancelDownloads(entry => entry.partition === partition)

      for (const record of records.values()) {
        if (record.partition === partition) {
          closeEditMenu(record.viewId)
        }
      }

      partitionEpochs.set(partition, (partitionEpochs.get(partition) ?? 0) + 1)
      const expectedEpoch = partitionEpochs.get(partition)

      for (const [key, entry] of openings.entries()) {
        if (entry.accountKey === accountKey && entry.generation <= generation && entry.app === app) {
          openings.delete(key)
        }
      }

      const outgoing = [...records.values()].filter(
        record => record.accountKey === accountKey && record.generation <= generation && record.app === app
      )

      // Synchronously hide and detach every outgoing view BEFORE awaiting async teardown/clear.
      for (const record of outgoing) {
        hideAndDetach(record)
      }

      await Promise.all(outgoing.map(record => destroyRecord(record, { telemetryOutcome: 'revoked' })))
      await clearPartition(partition, expectedEpoch)

      if (partitionEpochs.get(partition) === expectedEpoch) {
        blockedPartitions.delete(partition)
      }
    },
    sweepAllPartitions: async () => {
      const partitions = await discoverAppViewPartitions({
        userDataPath: deps.userDataPath,
        knownAppIds: knownAppIds(),
        readDirectory: deps.readDirectory,
        livePartitions: [...records.values()].map(record => record.partition)
      })

      const sweepEpochs = new Map<string, number>()

      for (const partition of partitions) {
        const nextEpoch = (partitionEpochs.get(partition) ?? 0) + 1
        partitionEpochs.set(partition, nextEpoch)
        sweepEpochs.set(partition, nextEpoch)
      }

      await forEachBounded(partitions, CLEAR_CONCURRENCY, partition =>
        clearPartition(partition, sweepEpochs.get(partition))
      )
      // A complete sweep proves every partition clean: lift any poison.
      blockedAccounts.clear()
      blockedPartitions.clear()
    },
    states: () => [...records.values()].map(record => ({ viewId: record.viewId, status: record.status })),
    syncPanelContext: () => {
      for (const record of [...records.values()]) {
        syncPanelContext(record)
      }
    },
    panelContext: ({ viewId, revision }) => {
      const record = records.get(viewId)
      const value = record?.panelContext?.snapshot(revision) ?? null
      // `snapshot` has just re-checked the page; the grant names the room it was checked against.
      const grant = value && record ? panelContextGrant(record) : null

      return record && value && grant && deps.hostWindow()?.isFocused()
        ? {
            app: record.app,
            appId: value.appId,
            accountKey: record.accountKey,
            generation: record.generation,
            roomId: grant.roomId,
            context: value.context
          }
        : null
    },
    dispose: () => {
      disposed = true
      closeEditMenu()
      openings.clear()
      cancelDownloads(() => true)

      for (const entry of configuredSessions.values()) {
        entry.deny = true
        entry.egress?.close()
        void entry.session.closeAllConnections().catch(() => undefined)
      }

      for (const channel of [
        APP_VIEW_IPC.open,
        APP_VIEW_IPC.bounds,
        APP_VIEW_IPC.visibility,
        APP_VIEW_IPC.focus,
        APP_VIEW_IPC.reload,
        APP_VIEW_IPC.back,
        APP_VIEW_IPC.forward,
        APP_VIEW_IPC.external,
        APP_VIEW_IPC.close
      ]) {
        deps.ipcMain.removeHandler(channel)
      }

      for (const record of [...records.values()]) {
        hideAndDetach(record)
        void destroyRecord(record, { telemetryOutcome: 'destroyed' })
      }
    }
  }

  // ---- IPC (trusted sender only; results are values or a stable error code) --

  const guarded = <T>(work: () => T | Promise<T>): Promise<{ error: string } | T> =>
    Promise.resolve()
      .then(work)
      .catch((error: unknown) => ({ error: error instanceof Error ? error.message : 'app_view_failed' }))

  deps.ipcMain.handle(APP_VIEW_IPC.open, (event, input: AppViewOpenInput) => guarded(() => open(input, event.sender)))
  deps.ipcMain.handle(APP_VIEW_IPC.bounds, (event, input: AppViewBoundsInput) =>
    guarded(() => {
      requireRecord(input?.viewId, event.sender)
      controller.setBounds(input)

      return { ok: true }
    })
  )
  deps.ipcMain.handle(APP_VIEW_IPC.visibility, (event, input: AppViewVisibilityInput) =>
    guarded(() => {
      requireRecord(input?.viewId, event.sender)
      controller.setVisibility(input)

      return { ok: true }
    })
  )
  deps.ipcMain.handle(APP_VIEW_IPC.focus, (event, viewId: string) =>
    guarded(() => {
      requireRecord(viewId, event.sender)
      controller.focus(viewId)

      return { ok: true }
    })
  )
  deps.ipcMain.handle(APP_VIEW_IPC.reload, (event, viewId: string) =>
    guarded(async () => {
      requireRecord(viewId, event.sender)
      await controller.reload(viewId)

      return { ok: true }
    })
  )

  for (const action of ['back', 'forward', 'external'] as const) {
    deps.ipcMain.handle(APP_VIEW_IPC[action], (event, viewId: string) =>
      guarded(async () => {
        requireRecord(viewId, event.sender)
        await controller[action](viewId)

        return { ok: true }
      })
    )
  }

  deps.ipcMain.handle(APP_VIEW_IPC.close, (event, viewId: string) =>
    guarded(async () => {
      requireRecord(viewId, event.sender)
      await controller.close(viewId)

      return { ok: true }
    })
  )

  const initialHost = deps.hostWindow()

  if (initialHost && !initialHost.isDestroyed()) {
    ensureHostBound(initialHost)
  }

  return controller
}

function normalizeAppPanelPath(path: string, origin: string): string | null {
  try {
    return new URL(path, origin).pathname.replace(/\/$/, '') || '/'
  } catch {
    return null
  }
}

/** All route IDs tied at the longest whole-segment match for `raw` on `origin`. */
function matchAppPanelRouteIds(raw: string, origin: string, routes: { id: string; path: string }[]): string[] {
  try {
    const url = new URL(raw)

    if (url.origin !== origin) {
      return []
    }

    const path = url.pathname.replace(/\/$/, '') || '/'
    const matches = routes
      .map(route => ({ id: route.id, path: new URL(route.path, origin).pathname.replace(/\/$/, '') || '/' }))
      .filter(route => path === route.path || route.path === '/' || path.startsWith(`${route.path}/`))
      .sort((a, b) => b.path.length - a.path.length)

    if (!matches[0]) {
      return []
    }

    const bestLength = matches[0].path.length

    return matches.filter(route => route.path.length === bestLength).map(route => route.id)
  } catch {
    return []
  }
}

/** Longest whole-segment match. URLs and paths stay in main. */
export function matchAppPanelRoute(raw: string, origin: string, routes: { id: string; path: string }[]) {
  try {
    const url = new URL(raw)

    if (url.origin !== origin) {
      return null
    }

    const path = url.pathname.replace(/\/$/, '') || '/'

    const matches = routes
      .map(route => ({ ...route, path: new URL(route.path, origin).pathname.replace(/\/$/, '') || '/' }))
      .filter(route => path === route.path || route.path === '/' || path.startsWith(`${route.path}/`))
      .sort((a, b) => b.path.length - a.path.length)

    return matches[0] ? { id: matches[0].id, root: path === matches[0].path } : null
  } catch {
    return null
  }
}
