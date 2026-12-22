/**
 * What the person has open beside an app's chat, in the one shape every hop accepts
 * (`atum.panel-context/1`, platform spec/bot-api/v1.7).
 *
 * `route_id` and `path` are observed by the host. `entity` is the app's own page speaking. All of
 * it is a hint: it proves nothing about identity or permission, and no reader may act on it alone.
 *
 * Dependency-free on purpose: the guest preload bundles this file.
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

const ROUTE_ID = /^[a-z][a-z0-9_-]{0,63}$/
const PATH = /^\/(?:[A-Za-z0-9._~-]{1,64}(?:\/[A-Za-z0-9._~-]{1,64}){0,7})?$/
const PATH_MAX_BYTES = 160
const ENTITY_KIND = /^[a-z][a-z0-9_]{0,31}$/
const ENTITY_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/
const LABEL_MAX_SCALARS = 48
/** Controls, bidi and other format characters, line separators and unpaired surrogates. */
const LABEL_HIDDEN = /[\p{Cc}\p{Cf}\p{Cs}\u2028\u2029]/u
const LABEL_MARKUP = /[<>]|:\/\//
/** An unbroken run this long is a token or a key, never a title. */
const LABEL_TOKEN = /[A-Za-z0-9_-]{32,}/
const NONCE = /^[A-Za-z0-9-]{16,64}$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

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

type Fields = Record<string, unknown>

/** A plain JSON object with every required key and nothing outside `required` + `optional`. */
function fields(value: unknown, required: readonly string[], optional: readonly string[] = []): Fields | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }

  const prototype: unknown = Object.getPrototypeOf(value)

  // A structured clone from another realm has a foreign `Object.prototype`; both end one step up.
  if (prototype !== null && Object.getPrototypeOf(prototype) !== null) {
    return null
  }

  const keys = Reflect.ownKeys(value)

  return keys.length <= required.length + optional.length &&
    keys.every(key => typeof key === 'string' && (required.includes(key) || optional.includes(key))) &&
    required.every(key => keys.includes(key))
    ? (value as Fields)
    : null
}

function matches(value: unknown, pattern: RegExp, maximum: number): value is string {
  return typeof value === 'string' && value.length <= maximum && pattern.test(value)
}

function fits(value: unknown): boolean {
  return new TextEncoder().encode(JSON.stringify(value)).length <= APP_PANEL_CONTEXT_MAX_BYTES
}

export function isAppPanelContextPath(value: unknown): value is string {
  return (
    matches(value, PATH, PATH_MAX_BYTES) && !value.split('/').some(segment => segment === '.' || segment === '..')
  )
}

export function isAppPanelContextLabel(value: unknown): value is string {
  if (typeof value !== 'string' || value.length < 1 || value.length > LABEL_MAX_SCALARS * 2) {
    return false
  }

  return (
    [...value].length <= LABEL_MAX_SCALARS &&
    !LABEL_HIDDEN.test(value) &&
    !LABEL_MARKUP.test(value) &&
    !LABEL_TOKEN.test(value) &&
    value.normalize('NFC') === value
  )
}

export function parseAppPanelEntity(value: unknown): AppPanelEntity | null {
  const entity = fields(value, ['kind', 'id'], ['label'])

  if (!entity || !matches(entity.kind, ENTITY_KIND, 32) || !matches(entity.id, ENTITY_ID, 64)) {
    return null
  }

  if (!('label' in entity)) {
    return { kind: entity.kind, id: entity.id }
  }

  return isAppPanelContextLabel(entity.label) ? { kind: entity.kind, id: entity.id, label: entity.label } : null
}

function parseFocus(value: unknown): AppPanelGuestFocus | null {
  const focus = fields(value, ['path'], ['entity'])

  if (!focus || !isAppPanelContextPath(focus.path)) {
    return null
  }

  if (!('entity' in focus)) {
    return { path: focus.path }
  }

  const entity = parseAppPanelEntity(focus.entity)

  return entity ? { path: focus.path, entity } : null
}

/** One page message, whole or not at all. The nonce's currency is main's to check. */
export function parseAppPanelGuestContext(value: unknown): AppPanelGuestContextMessage | null {
  const body = fields(value, ['profile', 'type', 'nonce', 'context'])

  if (
    !body ||
    body.profile !== APP_PANEL_GUEST_PROFILE ||
    body.type !== 'context' ||
    !matches(body.nonce, NONCE, 64)
  ) {
    return null
  }

  const context = parseFocus(body.context)

  if (!context) {
    return null
  }

  const message = { profile: APP_PANEL_GUEST_PROFILE, type: 'context', nonce: body.nonce, context } as const

  return fits(message) ? message : null
}

export function isAppPanelGuestHello(value: unknown): boolean {
  const body = fields(value, ['profile', 'type'])

  return body?.profile === APP_PANEL_GUEST_PROFILE && body.type === 'hello'
}

/** Strict reader of the Matrix value. Any fault drops the whole hint, never the message. */
export function parseAppPanelContextContent(value: unknown): AppPanelContextContent | null {
  const body = fields(value, ['v', 'app_id', 'surface', 'route_id'], ['path', 'entity'])

  if (
    !body ||
    body.v !== 1 ||
    !matches(body.app_id, UUID, 36) ||
    body.surface !== 'panel' ||
    !matches(body.route_id, ROUTE_ID, 64) ||
    ('entity' in body && !('path' in body))
  ) {
    return null
  }

  const focus = 'path' in body ? parseFocus('entity' in body ? { path: body.path, entity: body.entity } : { path: body.path }) : {}

  if (!focus) {
    return null
  }

  const content: AppPanelContextContent = {
    v: 1,
    app_id: body.app_id,
    surface: 'panel',
    route_id: body.route_id,
    ...focus
  }

  return fits(content) ? content : null
}

/** The renderer's intent: exactly three opaque strings, or nothing. */
export function parseAppPanelContextIntent(value: unknown): AppPanelContextIntent | null {
  const body = fields(value, ['appId', 'viewId', 'revision'])

  return body &&
    matches(body.appId, UUID, 36) &&
    matches(body.viewId, /^[A-Za-z0-9_-]{1,64}$/, 64) &&
    matches(body.revision, NONCE, 64)
    ? { appId: body.appId, viewId: body.viewId, revision: body.revision }
    : null
}

export interface AppPanelContextRoute {
  id: string
  path: string
}

/** Pages that carry a credential, a session or a money step are never a subject of conversation. */
const PRIVATE_SEGMENTS = new Set([
  // Session and sign-in.
  'auth',
  'authorize',
  'callback',
  'launch',
  'login',
  'logout',
  'oauth',
  'register',
  'sign-in',
  'sign-out',
  'sign-up',
  'signin',
  'signout',
  'signup',
  'sso',
  'verify',
  // Commerce, as the platform's own registration check lists it.
  'billing',
  'buy',
  'checkout',
  'payment',
  'payments',
  'plans',
  'pricing',
  'purchase',
  'purchases',
  'subscribe',
  'subscription',
  'top-up',
  'topup',
  'upgrade',
  'wallet'
])

function privatePage(route: AppPanelContextRoute): boolean {
  return [route.id, ...route.path.split('/')].some(part =>
    PRIVATE_SEGMENTS.has(part.toLowerCase().replaceAll('_', '-'))
  )
}

const RECORD = '[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}'

/**
 * The platform's reviewed policy (`route_policy` in its `panel-context-v1.json`): for these apps,
 * the only routes a message may name, each with the detail pages allowed below its root. A path
 * below a route is a record's address, so an app that is not listed shares exact page roots only.
 * Kept equal to the platform's list: a page it would drop must not show a pill here.
 */
const ROUTE_POLICY: Readonly<Record<string, Readonly<Record<string, RegExp | null>>>> = {
  // Moon
  '00000000-0000-4000-8000-000000000002': {
    library: null,
    'nhan-duyen': null,
    readings: new RegExp(`^/readings/(?:(?:charts|compat|luanmenh)/)?${RECORD}$`),
    tarot: null
  },
  // Andy
  '00000000-0000-4000-8000-000000000003': { reports: new RegExp(`^/bao-cao/${RECORD}$`) },
  // Taylor
  '00000000-0000-4000-8000-000000000005': { market: /^\/atum\/market\/[A-Z0-9]{3,10}$/, portfolio: null },
  // Nobitax
  '6cf4e8ab-b4a6-40b7-a9ac-0afda16e5a1f': { risk: null, vault: null }
}

const routePolicy = (appId: string) => (Object.hasOwn(ROUTE_POLICY, appId) ? ROUTE_POLICY[appId]! : null)

const trimmed = (path: string) => (path.length > 1 ? path.replace(/\/$/, '') : path)

/** On `root` or below it, by whole segments. Both sides are already trimmed. */
const within = (path: string, root: string) => path === root || root === '/' || path.startsWith(`${root}/`)

/**
 * The one shareable page `pathname` stands on. The longest whole-segment match is taken over every
 * declared route first, so a page of an excluded route can never fall through to its parent, and a
 * tie is nobody's page. `path` is present only when it may leave this device.
 */
export function appPanelContextRoute(
  pathname: string,
  routes: readonly AppPanelContextRoute[],
  grant: Pick<AppPanelContextGrant, 'appId' | 'launchPath' | 'routeIds'>
): { routeId: string; path?: string } | null {
  const at = trimmed(pathname)

  const candidates = routes
    .map(route => ({ id: route.id, path: trimmed(route.path) }))
    .filter(route => within(at, route.path))

  const longest = Math.max(...candidates.map(route => route.path.length))
  const best = candidates.filter(route => route.path.length === longest)
  const route = best[0]

  if (
    best.length !== 1 ||
    !route ||
    !grant.routeIds.includes(route.id) ||
    privatePage(route) ||
    (grant.launchPath !== null && within(at, grant.launchPath))
  ) {
    return null
  }

  const shareable =
    isAppPanelContextPath(pathname) &&
    (pathname === route.path || Boolean(routePolicy(grant.appId)?.[route.id]?.test(pathname)))

  return { routeId: route.id, ...(shareable ? { path: pathname } : {}) }
}

/**
 * The negotiated sibling beside a manifest that already passed its own app and version checks.
 * Optional and never able to fail that manifest: anything unexpected means no grant.
 */
export function decodeAppPanelContextGrant(
  value: unknown,
  input: {
    appId: string
    appVersionId: string
    routes: ReadonlyArray<AppPanelContextRoute & { placements: readonly string[] }>
    /** The declared panel pages, already decoded. */
    pageRouteIds: readonly string[]
    launchPath: string | null
    /** Chat, purchase and the app's own account/settings pages. */
    excludedRouteIds: ReadonlyArray<string | null | undefined>
  },
  log?: (line: string) => void
): AppPanelContextGrant | null {
  if (value === undefined) {
    return null
  }

  if (fields(value, ['profile'])?.profile !== APP_PANEL_CONTEXT_PROFILE) {
    log?.('panel_context ignored reason=invalid')

    return null
  }

  const launchPath = input.launchPath === null ? null : trimmed(input.launchPath)
  const policy = routePolicy(input.appId)

  const routeIds = input.routes
    .filter(
      route =>
        input.pageRouteIds.includes(route.id) &&
        route.placements.includes('menu') &&
        !input.excludedRouteIds.includes(route.id) &&
        !(launchPath !== null && within(trimmed(route.path), launchPath)) &&
        !privatePage(route) &&
        (policy === null || Object.hasOwn(policy, route.id))
    )
    .map(route => route.id)

  return routeIds.length ? { appId: input.appId, appVersionId: input.appVersionId, routeIds, launchPath } : null
}
