/**
 * When Atum may come to the front of the screen (owner report 12-03: "the Atum app often randomly
 * jumps to front of screen out of nowhere").
 *
 * On macOS every `BrowserWindow.focus()` and every `webContents.focus()` on a window's contents
 * activates the whole app (Electron focuses the owning window to match Windows), and
 * `app.focus({ steal: true })` takes the screen from whatever the person is using. So only a
 * direct action of the person raises the window:
 *
 * - a click on one of our notifications, the Dock icon, our menu or the pet;
 * - an `atum://` link the person opened;
 * - the return from a browser trip the person started in this session, within a few minutes.
 *
 * Background work never does: a credential renewal, an engine reconnect, a sidecar that executes
 * our binary (macOS reports that as `second-instance`, while a Finder or Dock reopen arrives as
 * `activate`), or a page/view that finishes loading while the person is in another app.
 */

export type MatrixFrontReason =
  /** A click on an Atum notification. */
  | 'notification'
  /** An item in Atum's own menu bar menu. */
  | 'menu'
  /** The Dock icon, or a Finder/Spotlight reopen (Electron's `activate`). */
  | 'dock'
  /** An `atum://` message or invite link the person opened. */
  | 'deep_link'
  /** The person's own click on the desktop pet. */
  | 'pet'
  /** A browser sign-in or connect came back (account, Drive, an app's connect). */
  | 'browser_return'
  /** The account sign-in the person started has finished. */
  | 'sign_in_finished'
  /**
   * Our binary executed again without a link. On macOS that is a sidecar or script, never the
   * person (a reopen from Finder or the Dock is `dock`); elsewhere it is how a relaunch arrives.
   */
  | 'second_instance'

/** What the window does: nothing, come forward politely, or take the screen from the active app. */
export type MatrixFrontAction = 'none' | 'show' | 'steal'

/** A sign-in page waits up to 180 s for the person; redeeming the code takes a little longer. */
export const MATRIX_BROWSER_RETURN_WINDOW_MS = 5 * 60_000

export interface MatrixFrontContext {
  now: number
  /** When this session last sent the person to the browser for a sign-in or connect. */
  browserTripAt?: number
  /** `process.platform`; only macOS tells a person's reopen (`activate`) from a relaunch. */
  platform?: string
}

const DIRECT_ACTIONS: ReadonlySet<MatrixFrontReason> = new Set(['notification', 'menu', 'dock', 'deep_link', 'pet'])
const BROWSER_RETURNS: ReadonlySet<MatrixFrontReason> = new Set(['browser_return', 'sign_in_finished'])

/** Pure decision: whether this reason, now, may bring Atum to the front, and how. */
export function matrixFrontAction(reason: MatrixFrontReason, context: MatrixFrontContext): MatrixFrontAction {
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

  constructor(
    private readonly clock: () => number = Date.now,
    private readonly platform: string = process.platform
  ) {}

  /** The person was sent to the browser for a sign-in or connect, now. */
  browserTripStarted(): void {
    this.browserTripAt = this.clock()
  }

  decide(reason: MatrixFrontReason): MatrixFrontAction {
    return matrixFrontAction(reason, { now: this.clock(), browserTripAt: this.browserTripAt, platform: this.platform })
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
