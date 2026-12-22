/**
 * shared/app-view/ipc.ts
 *
 * The renderer ↔ main contract for app views (slice 3 of the app-launch
 * design). The renderer opens a view from `{app, route_id}` and afterwards
 * only reports geometry and visibility for an opaque `viewId`. No payload in
 * either direction carries an origin, a path, a launch URL, a redirect URL,
 * or a response header: main resolves and navigates, the renderer hosts.
 */

export const APP_VIEW_IPC = {
  open: 'atum:app-view:open',
  bounds: 'atum:app-view:bounds',
  visibility: 'atum:app-view:visibility',
  focus: 'atum:app-view:focus',
  reload: 'atum:app-view:reload',
  back: 'atum:app-view:back',
  forward: 'atum:app-view:forward',
  external: 'atum:app-view:external',
  close: 'atum:app-view:close',
  /** main → renderer */
  state: 'atum:app-view:state'
} as const

/** Atum's opaque light and dark window grounds: the view's first paint when no opaque theme token
 * resolves (a translucent `--atum-card` is never a ground). */
export const APP_VIEW_FALLBACK_GROUND = { light: '#ffffff', dark: '#141416' } as const

export interface AppViewOpenInput {
  app: string
  route_id: string
  /** Host-owned panel keyboard navigation, absent for standalone views. */
  panelNavigation?: boolean
  /** A Bot API route button's opaque `start_param`. Main appends it only as the
   * `#atum_start_param=` fragment of a validated `atum.app-launch/2` launch URL. */
  start_param?: string
  /** Cosmetic only: the host ground (`#rrggbb`) the view paints before its first document, so a
   * loading page never flashes white. Main ignores anything that is not a plain hex colour. */
  background?: string
  /** Atum's interface locale. Main maps a supported code onto the guest's `Accept-Language`. */
  locale?: string
  /** The person's explicit retry: main starts a distinct opening (and view) instead of joining an
   * in-flight or live one, so a superseded renderer callback can never close the retry's view. */
  fresh?: boolean
  /**
   * `manage`: the panel's Account or Settings row opening the app's own account or settings page
   * (`atum.app-manage/1`, plan R3-A2). Main then requires a signed launch: it never takes the
   * plain-page fallback or a session-free route for it. Absent: an ordinary page, unchanged.
   */
  purpose?: 'manage'
}

export interface AppViewOpenResult {
  viewId: string
}

export interface AppViewBounds {
  x: number
  y: number
  width: number
  height: number
}

export interface AppViewBoundsInput {
  viewId: string
  bounds: AppViewBounds
  /** The host card's corner radius in the same CSS pixels; absent or 0 for a square host. */
  borderRadius?: number
}

export interface AppViewVisibilityInput {
  viewId: string
  /** The hosting tab is the active one and its host element is on screen. */
  visible: boolean
  /** A renderer-owned surface (modal, popover, drawer scrim) overlaps the host. */
  overlayActive: boolean
}

/**
 * Typed failure vocabulary shown in the tab body. Platform launch refusals
 * arrive verbatim; a catalog app's landing header maps onto the same set; transport
 * and policy outcomes are named here.
 */
export type AppViewError =
  | 'not_linked'
  | 'unlinked'
  | 'membership_inactive'
  | 'app_unavailable'
  | 'app_version_incompatible'
  | 'route_unknown'
  | 'route_session_not_required'
  | 'temporarily_unavailable'
  | 'rate_limited'
  | 'security_failure'
  | 'navigation_blocked'
  | 'load_failed'
  | 'account_unavailable'

export type AppViewStatus = 'launching' | 'ready' | 'error' | 'destroyed'

/**
 * A transient download outcome for one view (A4-S3). The vocabulary is closed and carries no URL,
 * path, file name or response detail: the renderer shows calm copy and nothing else.
 */
export type AppViewNotice = 'download_refused' | 'download_busy' | 'download_failed'

/**
 * The page the composer may say is open: its declared route and, when the page named the item on
 * it, that item's short label. The revision is opaque; no URL, path or record ID ever leaves main.
 */
export interface AppViewPanelContext {
  revision: string
  routeId: string
  label?: string
}

export interface AppViewState {
  viewId: string
  canGoBack?: boolean
  canGoForward?: boolean
  matchedRouteId?: string | null
  atRouteRoot?: boolean
  status: AppViewStatus
  error?: AppViewError
  /** For `rate_limited` and `temporarily_unavailable`: when a retry may be offered. */
  retryAfterMs?: number
  /**
   * Present only on a notice message: a one-off outcome, never a lifecycle change. Consumers show
   * it and otherwise ignore the message (its `status` merely echoes the current one).
   */
  notice?: AppViewNotice
  /**
   * Present only on a context message, which is likewise never a lifecycle change. `null` takes the
   * page back: consumers drop what they showed at once.
   */
  panelContext?: AppViewPanelContext | null
}

export interface AppViewResultFailure {
  error: string
}

export type AppViewResult<T> = AppViewResultFailure | T

/** Narrow renderer capability; Matrix may inject this without depending on preload globals. */
export interface AppViewBridge {
  open: (input: AppViewOpenInput) => Promise<AppViewResult<AppViewOpenResult>>
  setBounds: (input: AppViewBoundsInput) => Promise<AppViewResult<{ ok: true }>>
  setVisibility: (input: AppViewVisibilityInput) => Promise<AppViewResult<{ ok: true }>>
  focus: (viewId: string) => Promise<AppViewResult<{ ok: true }>>
  back?: (viewId: string) => Promise<AppViewResult<{ ok: true }>>
  forward?: (viewId: string) => Promise<AppViewResult<{ ok: true }>>
  external?: (viewId: string) => Promise<AppViewResult<{ ok: true }>>
  reload: (viewId: string) => Promise<AppViewResult<{ ok: true }>>
  close: (viewId: string) => Promise<AppViewResult<{ ok: true }>>
  onState: (callback: (state: AppViewState) => void) => () => void
}
