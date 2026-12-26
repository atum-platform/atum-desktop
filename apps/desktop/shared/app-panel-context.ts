/**
 * What the person has open beside an app's chat, in the one shape every hop accepts
 * (`atum.panel-context/1`, platform spec/bot-api/v1.7).
 *
 * `route_id` and `path` are observed by the host. `entity` is the app's own page speaking. All of
 * it is a hint: it proves nothing about identity or permission, and no reader may act on it alone.
 */
import { z } from 'zod'

import { strictWireObject } from './strict-wire-object'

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
const VIEW_ID = /^[A-Za-z0-9_-]{1,64}$/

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

const utf8Encoder = new TextEncoder()

/** Plain JSON object (works across structured-clone realms, refuses class instances & symbol keys). */
function isPlainJsonObject(value: unknown, shape: z.ZodRawShape): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }

  const prototype: unknown = Object.getPrototypeOf(value)

  // A structured clone from another realm has a foreign `Object.prototype`; both end one step up.
  if (prototype !== null && Object.getPrototypeOf(prototype) !== null) {
    return false
  }

  return Reflect.ownKeys(value).every(key => typeof key === 'string' && Object.hasOwn(shape, key))
}

const strictJsonObject = <T extends z.ZodRawShape>(shape: T) =>
  z.custom<Record<string, unknown>>(value => isPlainJsonObject(value, shape)).pipe(strictWireObject(shape))

function fits(value: unknown): boolean {
  return utf8Encoder.encode(JSON.stringify(value)).length <= APP_PANEL_CONTEXT_MAX_BYTES
}

const zPath = z
  .string()
  .max(PATH_MAX_BYTES)
  .regex(PATH)
  .refine(value => !value.split('/').some(segment => segment === '.' || segment === '..'))

const zLabel = z
  .string()
  .min(1)
  .max(LABEL_MAX_SCALARS * 2)
  .refine(
    value =>
      [...value].length <= LABEL_MAX_SCALARS &&
      !LABEL_HIDDEN.test(value) &&
      !LABEL_MARKUP.test(value) &&
      !LABEL_TOKEN.test(value) &&
      value.normalize('NFC') === value
  )

export function isAppPanelContextPath(value: unknown): value is string {
  return zPath.safeParse(value).success
}

export function isAppPanelContextLabel(value: unknown): value is string {
  return zLabel.safeParse(value).success
}

const EntitySchema = strictJsonObject({
  kind: z.string().max(32).regex(ENTITY_KIND),
  id: z.string().max(64).regex(ENTITY_ID),
  label: zLabel.exactOptional()
}).transform((row): AppPanelEntity => ({
  kind: row.kind,
  id: row.id,
  ...(row.label !== undefined ? { label: row.label } : {})
}))

const FocusSchema = strictJsonObject({
  path: zPath,
  entity: EntitySchema.exactOptional()
}).transform((row): AppPanelGuestFocus => ({
  path: row.path,
  ...(row.entity !== undefined ? { entity: row.entity } : {})
}))

const GuestContextSchema = strictJsonObject({
  profile: z.literal(APP_PANEL_GUEST_PROFILE),
  type: z.literal('context'),
  nonce: z.string().max(64).regex(NONCE),
  context: FocusSchema
}).refine(fits)

const GuestHelloSchema = strictJsonObject({
  profile: z.literal(APP_PANEL_GUEST_PROFILE),
  type: z.literal('hello')
})

const ContextContentSchema = strictJsonObject({
  v: z.literal(1),
  app_id: z.string().length(36).regex(UUID),
  surface: z.literal('panel'),
  route_id: z.string().max(64).regex(ROUTE_ID),
  path: zPath.exactOptional(),
  entity: EntitySchema.exactOptional()
})
  .refine(row => !(row.entity !== undefined && row.path === undefined))
  .transform((row): AppPanelContextContent => ({
    v: 1,
    app_id: row.app_id,
    surface: 'panel',
    route_id: row.route_id,
    ...(row.path !== undefined ? { path: row.path } : {}),
    ...(row.entity !== undefined ? { entity: row.entity } : {})
  }))
  .refine(fits)

const ContextIntentSchema = strictJsonObject({
  appId: z.string().length(36).regex(UUID),
  viewId: z.string().max(64).regex(VIEW_ID),
  revision: z.string().max(64).regex(NONCE)
})

const GrantMarkerSchema = strictJsonObject({
  profile: z.literal(APP_PANEL_CONTEXT_PROFILE)
})

export function parseAppPanelEntity(value: unknown): AppPanelEntity | null {
  const parsed = EntitySchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

/** One page message, whole or not at all. The nonce's currency is main's to check. */
export function parseAppPanelGuestContext(value: unknown): AppPanelGuestContextMessage | null {
  const parsed = GuestContextSchema.safeParse(value)

  return parsed.success ? (parsed.data as AppPanelGuestContextMessage) : null
}

export function isAppPanelGuestHello(value: unknown): boolean {
  return GuestHelloSchema.safeParse(value).success
}

/** Strict reader of the Matrix value. Any fault drops the whole hint, never the message. */
export function parseAppPanelContextContent(value: unknown): AppPanelContextContent | null {
  const parsed = ContextContentSchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

/** The renderer's intent: exactly three opaque strings, or nothing. */
export function parseAppPanelContextIntent(value: unknown): AppPanelContextIntent | null {
  const parsed = ContextIntentSchema.safeParse(value)

  return parsed.success ? parsed.data : null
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

  if (!GrantMarkerSchema.safeParse(value).success) {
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
