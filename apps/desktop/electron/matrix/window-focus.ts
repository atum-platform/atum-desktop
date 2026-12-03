export type MatrixFrontReason =
  /** A click on an Atum notification. */
  | 'notification'
  /** An item in Atum's own menu bar menu. */
  | 'menu'
  /** Electron's macOS reopen event, which LaunchServices can send in the background. */
  | 'mac_reopen'
  /** Initial window presentation after the renderer has chosen its size. */
  | 'startup'
  /** An `atum://` message or invite link the person opened. */
  | 'deep_link'
  /** The person's own click on the desktop pet. */
  | 'pet'
  /** A browser sign-in or connect came back (account, Drive, an app's connect). */
  | 'browser_return'
  /** The account sign-in the person started has finished. */
  | 'sign_in_finished'
  /** A duplicate process launch without a link. */
  | 'second_instance'

export type MatrixFrontAction = 'none' | 'show_inactive' | 'show' | 'steal'

/** A sign-in page waits up to 180 s for the person; redeeming the code takes a little longer. */
export const MATRIX_BROWSER_RETURN_WINDOW_MS = 5 * 60_000

export interface MatrixFrontContext {
  now: number
  /** When this session last sent the person to the browser for a sign-in or connect. */
  browserTripAt?: number
  platform?: string
  /** AppKit application activation, independent of any individual window's focus. */
  macAppActive?: boolean
}

const DIRECT_ACTIONS: ReadonlySet<MatrixFrontReason> = new Set(['notification', 'menu', 'deep_link', 'pet'])
const BROWSER_RETURNS: ReadonlySet<MatrixFrontReason> = new Set(['browser_return', 'sign_in_finished'])

/** Pure decision: whether this reason, now, may bring Atum to the front, and how. */
export function matrixFrontAction(reason: MatrixFrontReason, context: MatrixFrontContext): MatrixFrontAction {
  if (reason === 'mac_reopen') {
    return context.macAppActive ? 'show' : 'none'
  }

  if (reason === 'startup') {
    return context.platform === 'darwin' && !context.macAppActive ? 'show_inactive' : 'show'
  }

  if (DIRECT_ACTIONS.has(reason)) {
    return 'show'
  }

  if (BROWSER_RETURNS.has(reason)) {
    const at = context.browserTripAt
    const recent = at !== undefined && context.now >= at && context.now - at <= MATRIX_BROWSER_RETURN_WINDOW_MS

    // The browser is in front because Atum sent the person there: taking the screen back is
    // what they expect ("Atum OAuth, then right back to Atum").
    return recent ? 'steal' : 'none'
  }

  if (reason === 'second_instance' && context.platform !== undefined && context.platform !== 'darwin') {
    return 'show'
  }

  return 'none'
}

/** Remembers this session's browser trips, so a return can be told from a background reconnect. */
export class MatrixFrontPolicy {
  private browserTripAt: number | undefined
  private macAppActive = false

  constructor(
    private readonly clock: () => number = Date.now,
    private readonly platform: string = process.platform
  ) {}

  /** The person was sent to the browser for a sign-in or connect, now. */
  browserTripStarted(): void {
    this.browserTripAt = this.clock()
  }

  setMacAppActive(active: boolean): void {
    this.macAppActive = active
  }

  decide(reason: MatrixFrontReason): MatrixFrontAction {
    return matrixFrontAction(reason, {
      now: this.clock(),
      browserTripAt: this.browserTripAt,
      platform: this.platform,
      macAppActive: this.macAppActive
    })
  }
}

export interface MatrixFocusableWindow {
  isDestroyed: () => boolean
  isFocused: () => boolean
}

/**
 * Keyboard focus for an embedded view only while its window is already the focused one. On macOS
 * `webContents.focus()` activates the app, so a view that finishes (re)loading while the person is
 * in another app would otherwise pull Atum in front of it.
 */
export function mayFocusViewContents(window: MatrixFocusableWindow | null | undefined): boolean {
  return Boolean(window && !window.isDestroyed() && window.isFocused())
}
