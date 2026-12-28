/**
 * Zero-Zod constants, types, and pure helpers for `atum.panel-context/1`.
 * The Zod wire-decoding schemas stay in `app-panel-context.ts` so eager renderer
 * startup does not pull `zod/v4-mini`.
 */

export const APP_PANEL_CONTEXT_PROFILE = 'atum.panel-context/1'
export const APP_PANEL_CONTEXT_NEGOTIATION_HEADER = 'Atum-Panel-Context-Profile'
/** The key on the person's own `m.room.message` in the app's bot DM. */
export const APP_PANEL_CONTEXT_CONTENT_KEY = 'io.atum.app_bot.panel_context'
export const APP_PANEL_GUEST_PROFILE = 'atum.panel/1'
export const APP_PANEL_CONTEXT_MAX_BYTES = 512

/** A start command can carry a bot username or a payload. It never shares a page. */
export function isPanelContextStart(body: string): boolean {
  return /^\s*\/start(?:@|\s|$)/iu.test(body)
}

export interface AppPanelEntity {
  kind: string
  id: string
  label?: string
}

/** One page of one app, as main captured it. Never crosses to the visible renderer. */
export interface AppPanelContext {
  surface: 'panel'
  route_id: string
  path?: string
  entity?: AppPanelEntity
}

/** The exact value of {@link APP_PANEL_CONTEXT_CONTENT_KEY}. */
export interface AppPanelContextContent extends AppPanelContext {
  v: 1
  app_id: string
}

/** What a page may claim: its own pathname and, optionally, the item open on it. */
export interface AppPanelGuestFocus {
  path: string
  entity?: AppPanelEntity
}

export interface AppPanelGuestContextMessage {
  profile: typeof APP_PANEL_GUEST_PROFILE
  type: 'context'
  nonce: string
  context: AppPanelGuestFocus
}

/** The renderer's whole claim about a send: which pill was on screen. Main resolves the rest. */
export interface AppPanelContextIntent {
  appId: string
  viewId: string
  revision: string
}

/** The manifest granted context to this exact app version, for these routes only. */
export interface AppPanelContextGrant {
  appId: string
  appVersionId: string
  routeIds: string[]
  /** Nothing on or below it is ever named: it carries the one-time code. */
  launchPath: string | null
}

export interface AppPanelContextRoute {
  id: string
  path: string
}
