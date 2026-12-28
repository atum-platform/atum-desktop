import * as z from 'zod/v4-mini'

import type { AppManageRoles } from '../app-manage'
import type { AppPanelPages } from '../app-panel'
import type { AppPanelContextGrant } from '../app-panel-context'
/**
 * Server-authored app-view contract shared by native authority adapters.
 *
 * This deliberately knows nothing about a transport, auth session, or legacy
 * messaging runtime. Callers may use these parsers with any authenticated
 * fixed-route client, while main retains all URL-bearing values.
 */
import {
  parseParticipantRef,
  parseParticipantSnapshot,
  type ParticipantDisplay,
  type ParticipantRef
} from '../atum-participants'
import type { AppStarterChip } from '../bot-api-chips'
import { strictWireObjectMini as strictWireObject } from '../strict-wire-object-mini'

export const APP_MANIFEST_TTL_MS = 30_000
export const APP_LAUNCH_PROFILE = 'atum.app-launch/1'
export const APP_LAUNCH_V2_PROFILE = 'atum.app-launch/2'
// Vendored from @atum/protocol app-manifest.ts (platform #792).
export const APP_LAUNCH_NEGOTIATION_HEADER = 'Atum-App-Launch-Profile' as const
export const APP_LAUNCH_NEGOTIATION_VALUE = APP_LAUNCH_V2_PROFILE
export const REMOTE_APP_MANIFEST_PROFILE = 'atum.remote-app-manifest/1'

const APP_ID_PATTERN = /^[a-z][a-z0-9_-]{0,63}$/
const ROUTE_ID_PATTERN = /^[a-z][a-z0-9_-]{0,63}$/
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const ICON_NAME_PATTERN = /^[a-z][a-z0-9-]{0,63}$/
const SEMVER_PATTERN = /^\d+\.\d+\.\d+$/
const APP_LOCAL_PATH_PATTERN = /^\/(?:[A-Za-z0-9._~!$&'()*+,;=:@-]+(?:\/[A-Za-z0-9._~!$&'()*+,;=:@-]+)*\/?)?$/
const LAUNCH_CODE_PATTERN = /^[A-Za-z0-9_-]{43,86}$/
const ORIGIN_HOSTNAME_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/
const LAUNCH_EXPIRES_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
const START_PARAM_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

/** The platform's launch refusal vocabulary (`details.launch_error`). */
export const APP_LAUNCH_REFUSALS = [
  'not_linked',
  'unlinked',
  'membership_inactive',
  'app_unavailable',
  'app_version_incompatible',
  'route_unknown',
  'route_session_not_required',
  'temporarily_unavailable'
] as const
export type AppLaunchRefusal = (typeof APP_LAUNCH_REFUSALS)[number]

export interface AppManifestRoute {
  id: string
  label: { vi: string; en: string }
  icon: string
  /** Main-owned route declaration; never project this into preload. */
  path: string
  placements: Array<'menu' | 'composer'>
  session: 'required' | 'none'
}

export interface AppNetworkOrigin {
  origin: string
  kinds: Array<'connect'>
}

export const MAX_APP_NETWORK_ORIGINS = 8

export interface AppManifest {
  profile: typeof REMOTE_APP_MANIFEST_PROFILE
  manifest_version: string
  app: {
    id: string
    slug: string
    app_version_id: string
    name: { vi: string; en: string }
    verified: boolean
    availability: 'available' | 'unavailable' | 'incompatible'
  }
  link: { mode: 'none' | 'external_account'; state: 'never_linked' | 'linked' | 'unlinked' }
  launch: { profile: typeof APP_LAUNCH_PROFILE | typeof APP_LAUNCH_V2_PROFILE; path: string } | null
  embed?: { profile: 'atum.panel/1'; chrome: 'host' } | null
  routes: AppManifestRoute[]
}

export interface AppManifestResponse {
  panel?: AppPanelPages | null
  /** Negotiated `atum.app-manage/1` roles: the app's own account and settings pages (signed only). */
  manage?: AppManageRoles | null
  /** Negotiated `atum.chat-chips/1` static starter chips, decoded beside the manifest. */
  starterChips?: AppStarterChip[] | null
  /** Negotiated `atum.panel-context/1`: this app version may be told which of its pages is open. */
  panelContext?: AppPanelContextGrant | null
  manifest: AppManifest
  web_origin: string
  network_origins: AppNetworkOrigin[]
  participantRef?: ParticipantRef | null
  participant?: ParticipantDisplay | null
}

export interface AppLaunchIssue {
  launchUrl: string
  expiresAt: number
}

/**
 * Neutral error shared by fixed-route app authority adapters. Its structural
 * shape also lets the controller consume legacy MessagingTransportError values
 * without importing a token-owning transport runtime.
 */
export class AppSurfaceError extends Error {
  constructor(
    readonly code: string,
    readonly status = 0,
    readonly retryAfterMs: number | null = null,
    readonly details: Record<string, unknown> | null = null
  ) {
    super(code)
    this.name = 'AppSurfaceError'
  }
}

/** The structural portion of legacy/new transport errors the controller needs. */
export interface AppViewTransportFailure {
  code: string
  status?: number
  retryAfterMs?: number | null
  details?: Record<string, unknown> | null
}

export function appViewTransportFailure(value: unknown): AppViewTransportFailure | null {
  if (!value || typeof value !== 'object') {
    return null
  }

  const candidate = value as Partial<AppViewTransportFailure>

  if (typeof candidate.code !== 'string') {
    return null
  }

  return candidate as AppViewTransportFailure
}

function protocolError(code: 'app_manifest_invalid' | 'app_launch_invalid'): never {
  throw new AppSurfaceError(code, 200)
}

const zNonEmpty = (max: number) => z.string().check(z.minLength(1), z.maxLength(max))

const LocalizedTextSchema = strictWireObject({
  vi: zNonEmpty(120),
  en: zNonEmpty(120)
})

const zAppLocalPath = z
  .string()
  .check(
    z.maxLength(512),
    z.regex(APP_LOCAL_PATH_PATTERN),
    z.refine(path => {
      if (path.split('/').some(segment => segment === '.' || segment === '..')) {
        return false
      }

      try {
        const resolved = new URL(path, 'https://sentinel.invalid')

        return (
          resolved.origin === 'https://sentinel.invalid' &&
          resolved.pathname === path &&
          !resolved.search &&
          !resolved.hash
        )
      } catch {
        return false
      }
    })
  )

export function safeWebOriginText(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2048) {
    return null
  }

  try {
    const parsed = new URL(value)
    const finalLabel = parsed.hostname.split('.').at(-1) ?? ''

    return parsed.protocol === 'https:' &&
      parsed.origin === value &&
      !parsed.username &&
      !parsed.password &&
      ORIGIN_HOSTNAME_PATTERN.test(parsed.hostname) &&
      parsed.hostname.length <= 253 &&
      !parsed.hostname.split('.').some(label => label.length > 63) &&
      /^[a-z]/.test(finalLabel)
      ? parsed.origin
      : null
  } catch {
    return null
  }
}

const zSafeWebOrigin = z.pipe(
  z.string().check(z.refine(v => safeWebOriginText(v) !== null, { message: 'invalid_web_origin' })),
  z.transform(v => safeWebOriginText(v)!)
)

const zUuidLower = z.pipe(
  z.string().check(z.length(36), z.regex(UUID_PATTERN)),
  z.transform(s => s.toLowerCase())
)

const ManifestRouteSchema = z.object({
  id: z.string().check(z.minLength(1), z.maxLength(64), z.regex(ROUTE_ID_PATTERN)),
  label: LocalizedTextSchema,
  icon: z.string().check(z.minLength(1), z.maxLength(64), z.regex(ICON_NAME_PATTERN)),
  path: zAppLocalPath,
  placements: z
    .array(z.enum(['menu', 'composer']))
    .check(z.minLength(1), z.maxLength(2), z.refine(list => new Set(list).size === list.length)),
  session: z.enum(['required', 'none'])
})

const ManifestLaunchSchema = z.nullable(
  strictWireObject({
    profile: z.enum([APP_LAUNCH_PROFILE, APP_LAUNCH_V2_PROFILE]),
    path: zAppLocalPath
  })
)

const ManifestEmbedSchema = z.optional(
  z.nullable(
    strictWireObject({
      profile: z.literal('atum.panel/1'),
      chrome: z.literal('host')
    })
  )
)

const AppManifestSchema = z.pipe(
  z
    .object({
      profile: z.literal(REMOTE_APP_MANIFEST_PROFILE),
      manifest_version: z.string().check(z.minLength(1), z.maxLength(32), z.regex(SEMVER_PATTERN)),
      app: z.object({
        id: zUuidLower,
        slug: z.string().check(z.minLength(1), z.maxLength(64), z.regex(APP_ID_PATTERN)),
        app_version_id: zUuidLower,
        name: LocalizedTextSchema,
        verified: z.boolean(),
        availability: z.enum(['available', 'unavailable', 'incompatible'])
      }),
      link: z
        .object({
          mode: z.enum(['none', 'external_account']),
          state: z.enum(['never_linked', 'linked', 'unlinked'])
        })
        .check(z.refine(link => link.mode !== 'none' || link.state === 'never_linked')),
      // A session-free legacy manifest may omit the launch declaration.
      launch: z._default(ManifestLaunchSchema, null),
      embed: ManifestEmbedSchema,
      routes: z
        .array(ManifestRouteSchema)
        .check(z.maxLength(32), z.refine(routes => new Set(routes.map(r => r.id)).size === routes.length))
    })
    .check(z.refine(m => m.launch !== null || !m.routes.some(route => route.session === 'required'))),
  z.transform(({ embed, ...rest }): AppManifest => ({
    ...(rest as AppManifest),
    ...(embed === undefined ? {} : { embed })
  }))
)

export function parseAppManifest(value: unknown): AppManifest {
  const parsed = AppManifestSchema.safeParse(value)

  if (!parsed.success) {
    return protocolError('app_manifest_invalid')
  }

  return parsed.data
}

const NetworkOriginsSchema = z.optional(
  z
    .array(
      z.object({
        origin: zSafeWebOrigin,
        kinds: z.pipe(z.tuple([z.literal('connect')]), z.transform((): Array<'connect'> => ['connect']))
      })
    )
    .check(
      z.maxLength(MAX_APP_NETWORK_ORIGINS),
      z.refine(list => new Set(list.map(entry => entry.origin)).size === list.length)
    )
)

const ManifestResponseEnvelopeSchema = z.object({
  web_origin: zSafeWebOrigin,
  manifest: AppManifestSchema,
  network_origins: NetworkOriginsSchema,
  participant_ref: z.optional(z.unknown()),
  participant: z.optional(z.unknown())
})

export function parseAppManifestResponse(value: unknown): AppManifestResponse {
  const parsed = ManifestResponseEnvelopeSchema.safeParse(value)

  if (!parsed.success) {
    return protocolError('app_manifest_invalid')
  }

  const { web_origin, manifest, network_origins, participant_ref, participant: rawParticipant } = parsed.data
  let participantFields: Pick<AppManifestResponse, 'participantRef' | 'participant'> = {}

  if (participant_ref !== undefined || rawParticipant !== undefined) {
    if (participant_ref === null && rawParticipant === null) {
      participantFields = { participantRef: null, participant: null }
    } else {
      try {
        const ref = parseParticipantRef(participant_ref)
        const participant = parseParticipantSnapshot(rawParticipant)

        if (
          ref.kind !== 'app' ||
          ref.id !== manifest.app.id.toLowerCase() ||
          participant?.kind !== 'app' ||
          participant.id !== ref.id ||
          manifest.link.state !== 'linked'
        ) {
          return protocolError('app_manifest_invalid')
        }

        participantFields = { participantRef: ref, participant }
      } catch {
        return protocolError('app_manifest_invalid')
      }
    }
  }

  return {
    manifest,
    web_origin,
    network_origins: (network_origins ?? []) as AppNetworkOrigin[],
    ...participantFields
  }
}

const LaunchIssueSchema = strictWireObject({
  launch_url: zNonEmpty(2048),
  expires_at: z.string().check(z.minLength(1), z.maxLength(64), z.regex(LAUNCH_EXPIRES_PATTERN))
})

export function parseAppLaunchIssue(
  value: unknown,
  expected: { webOrigin: string; launchPath: string }
): AppLaunchIssue {
  const parsed = LaunchIssueSchema.safeParse(value)

  if (!parsed.success) {
    return protocolError('app_launch_invalid')
  }

  let url: URL

  try {
    url = new URL(parsed.data.launch_url)
  } catch {
    return protocolError('app_launch_invalid')
  }

  const keys = Array.from(url.searchParams.keys())
  const code = url.searchParams.get('code')
  const expiresMs = Date.parse(parsed.data.expires_at)

  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.hash ||
    url.origin !== expected.webOrigin ||
    url.pathname !== expected.launchPath ||
    keys.length !== 1 ||
    keys[0] !== 'code' ||
    !code ||
    !LAUNCH_CODE_PATTERN.test(code) ||
    !Number.isFinite(expiresMs)
  ) {
    return protocolError('app_launch_invalid')
  }

  return { launchUrl: url.toString(), expiresAt: expiresMs }
}

/**
 * `atum.bot-api/1.2` route buttons: the bot's `start_param` rides only as a fragment on a launch
 * URL main has already validated (`parseAppLaunchIssue`), never in its query and never on a
 * plain or fallback page URL. The fragment never reaches the app's server. `null` when either
 * value is unusable; the caller then launches the route without it.
 */
export function appendAtumStartParam(launchUrl: string, startParam: unknown): string | null {
  if (typeof startParam !== 'string' || !START_PARAM_PATTERN.test(startParam)) {
    return null
  }

  let url: URL

  try {
    url = new URL(launchUrl)
  } catch {
    return null
  }

  if (url.protocol !== 'https:' || url.username || url.password || url.hash || launchUrl.includes('#')) {
    return null
  }

  return `${url.toString()}#atum_start_param=${startParam}`
}

/**
 * Removes the reserved `atum_start_param` fragment parameter before any URL leaves an app view
 * (e.g., external browser handoff), preserving unrelated URL components and fragment parameters.
 */
export function stripAtumStartParam(rawUrl: string): string {
  let url: URL

  try {
    url = new URL(rawUrl)
  } catch {
    return rawUrl
  }

  if (!url.hash || url.hash === '#') {
    return rawUrl
  }

  const segments = url.hash.slice(1).split('&')
  let removed = false

  const kept = segments.filter(segment => {
    const eq = segment.indexOf('=')
    const rawKey = eq === -1 ? segment : segment.slice(0, eq)
    let key = rawKey

    try {
      key = decodeURIComponent(rawKey)
    } catch {
      /* malformed percent-encoding keeps raw key */
    }

    if (key.toLowerCase() === 'atum_start_param') {
      removed = true

      return false
    }

    return true
  })

  if (!removed) {
    return rawUrl
  }

  url.hash = kept.length > 0 ? `#${kept.join('&')}` : ''

  return url.toString()
}

/** Frozen atum-platform c4d08470, spec/app-launch/v2. Only authenticated main reads this.
 * Subject, signed envelope and completion receipt remain server-to-server; desktop never mints them. */
export interface BotPanelStatus {
  profile: 'atum.bot-panel-status/1'
  attempt_id: string
  state: 'pending' | 'linked' | 'unlinked' | 'expired'
  binding_revision: number
}

const BotPanelStatusSchema = strictWireObject({
  profile: z.literal('atum.bot-panel-status/1'),
  attempt_id: z.string().check(z.regex(UUID_PATTERN)),
  state: z.enum(['pending', 'linked', 'unlinked', 'expired']),
  binding_revision: z.int().check(z.gte(0), z.lte(Number.MAX_SAFE_INTEGER))
})

export function parseBotPanelStatus(value: unknown): BotPanelStatus | null {
  if (value === null) {
    return null
  }

  const parsed = BotPanelStatusSchema.safeParse(value)

  if (!parsed.success) {
    throw new AppSurfaceError('app_panel_status_invalid')
  }

  return parsed.data
}

export function requiresPlatformConnection(link: AppManifest['link']): boolean {
  return link.mode === 'external_account' && link.state !== 'linked'
}
