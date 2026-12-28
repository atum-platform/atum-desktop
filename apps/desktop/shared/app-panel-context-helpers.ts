/**
 * Zero-Zod constants, types, and strict native TS guards for `atum.panel-context/1`.
 * The remaining Zod wire-decoding schemas stay in `app-panel-context.ts` so eager renderer
 * startup and the app-panel preload do not pull `zod/v4-mini`.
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

const PATH_RE = /^\/(?:[A-Za-z0-9._~-]{1,64}(?:\/[A-Za-z0-9._~-]{1,64}){0,7})?$/
const PATH_MAX_BYTES = 160
const ENTITY_KIND_RE = /^[a-z][a-z0-9_]{0,31}$/
const ENTITY_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/
const LABEL_MAX_SCALARS = 48
/** Controls, bidi and other format characters, line separators and unpaired surrogates. */
const LABEL_HIDDEN_RE = /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u
const LABEL_MARKUP_RE = /[<>]|:\/\//
/** An unbroken run this long is a token or a key, never a title. */
const LABEL_TOKEN_RE = /[A-Za-z0-9_-]{32,}/
const NONCE_RE = /^[A-Za-z0-9-]{16,64}$/

const ENTITY_KEYS = new Set(['kind', 'id', 'label'])
const FOCUS_KEYS = new Set(['path', 'entity'])
const GUEST_CONTEXT_KEYS = new Set(['profile', 'type', 'nonce', 'context'])
const GUEST_HELLO_KEYS = new Set(['profile', 'type'])

const utf8Encoder = new TextEncoder()

/** Plain JSON object (works across structured-clone realms, refuses inherited fields, class instances, symbols & non-enumerable extras). */
function isStrictPlainObject(value: unknown, allowedKeys: ReadonlySet<string>): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }

  const prototype: unknown = Object.getPrototypeOf(value)

  // A structured clone from another realm has a foreign `Object.prototype`; both end one step up.
  if (prototype !== null && Object.getPrototypeOf(prototype) !== null) {
    return false
  }

  if (Object.hasOwn(value, '__proto__')) {
    return false
  }

  for (const key of allowedKeys) {
    if (key in value && !Object.hasOwn(value, key)) {
      return false
    }
  }

  return Reflect.ownKeys(value).every(key => typeof key === 'string' && allowedKeys.has(key))
}

function fitsPanelContextBytes(value: unknown): boolean {
  return utf8Encoder.encode(JSON.stringify(value)).length <= APP_PANEL_CONTEXT_MAX_BYTES
}

export function isAppPanelContextPath(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= PATH_MAX_BYTES &&
    PATH_RE.test(value) &&
    !value.split('/').some(segment => segment === '.' || segment === '..')
  )
}

export function isAppPanelContextLabel(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 1 &&
    value.length <= LABEL_MAX_SCALARS * 2 &&
    [...value].length <= LABEL_MAX_SCALARS &&
    !LABEL_HIDDEN_RE.test(value) &&
    !LABEL_MARKUP_RE.test(value) &&
    !LABEL_TOKEN_RE.test(value) &&
    value.normalize('NFC') === value
  )
}

export function parseAppPanelEntity(value: unknown): AppPanelEntity | null {
  if (!isStrictPlainObject(value, ENTITY_KEYS)) {
    return null
  }

  const kind = value.kind
  const id = value.id

  if (
    typeof kind !== 'string' ||
    kind.length > 32 ||
    !ENTITY_KIND_RE.test(kind) ||
    typeof id !== 'string' ||
    id.length > 64 ||
    !ENTITY_ID_RE.test(id)
  ) {
    return null
  }

  if (Object.hasOwn(value, 'label')) {
    if (!isAppPanelContextLabel(value.label)) {
      return null
    }

    return { kind, id, label: value.label }
  }

  return { kind, id }
}

function parseAppPanelGuestFocus(value: unknown): AppPanelGuestFocus | null {
  if (!isStrictPlainObject(value, FOCUS_KEYS)) {
    return null
  }

  if (!isAppPanelContextPath(value.path)) {
    return null
  }

  if (Object.hasOwn(value, 'entity')) {
    const entity = parseAppPanelEntity(value.entity)

    if (!entity) {
      return null
    }

    return { path: value.path, entity }
  }

  return { path: value.path }
}

/** One page message, whole or not at all. The nonce's currency is main's to check. */
export function parseAppPanelGuestContext(value: unknown): AppPanelGuestContextMessage | null {
  if (!isStrictPlainObject(value, GUEST_CONTEXT_KEYS)) {
    return null
  }

  if (
    value.profile !== APP_PANEL_GUEST_PROFILE ||
    value.type !== 'context' ||
    typeof value.nonce !== 'string' ||
    value.nonce.length > 64 ||
    !NONCE_RE.test(value.nonce)
  ) {
    return null
  }

  const context = parseAppPanelGuestFocus(value.context)

  if (!context) {
    return null
  }

  const message: AppPanelGuestContextMessage = {
    profile: APP_PANEL_GUEST_PROFILE,
    type: 'context',
    nonce: value.nonce,
    context
  }

  return fitsPanelContextBytes(message) ? message : null
}

export function isAppPanelGuestHello(value: unknown): boolean {
  return (
    isStrictPlainObject(value, GUEST_HELLO_KEYS) &&
    value.profile === APP_PANEL_GUEST_PROFILE &&
    value.type === 'hello'
  )
}
