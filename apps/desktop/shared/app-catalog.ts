/**
 * The catalog is a server-authored presentation projection. It deliberately
 * contains no origin, route, or credential details. Its closed bot transport
 * mode selects only the direct-room send path; rendering an app does not grant
 * the renderer permission to launch or connect it.
 */
import { z } from 'zod'

import { appPublicUrlHost, isAppPublicUrl } from './app-public-url'
import { APP_UUID } from './app-shortcuts'
import { decodeLookPack, type LookPackPublished } from './look-pack'
import { parseVerificationTier, type VerificationTier } from './verification'

export const APP_CATALOG_PROFILE = 'atum.app-catalog/1' as const
export const APP_CATALOG_V2_PROFILE = 'atum.app-catalog/2' as const
export const APP_CATALOG_V2_NEGOTIATION_HEADER = 'X-Atum-App-Catalog' as const
export const APP_CATALOG_V2_NEGOTIATION_VALUE = '2' as const

/**
 * The app-bot disclosure this Atum can show (atum-app-bots v1 §10.5, disclosure version 1).
 * The setup card records consent only to it, and main confirms a link by itself only while a
 * fresh status read says consent to it stands. A newer disclosure needs a newer Atum.
 */
export const APP_BOT_DISCLOSURE_VERSION = 1
/** Adds explicit linked-account history projection terms without invalidating
 * consent for apps that do not expose that capability. */
export const APP_BOT_HISTORY_DISCLOSURE_VERSION = 2
/** The contained first-contact readers from atum.app-bots/1.1. The platform
 * activates these only after Desktop and phone both ship the matching copy. */
export const MOON_APP_ONBOARDING_DISCLOSURE_VERSION = 3
export const ANDY_APP_ONBOARDING_DISCLOSURE_VERSION = 2
export const APP_BOT_CONSENT_LOCALES = ['vi', 'en', 'ja', 'zh', 'zh-hant'] as const

export type AppLocalizedCopy = Record<string, string>
export type AppAffiliation = 'first_party' | 'partner'
export type AppAvailability = 'available' | 'unavailable'
/** Presentation-only roster state. Absent is the legacy/available presentation; executable
 * availability stays `availability`. `coming_soon` never grants a bot, room or launch route. */
export type AppRosterState = 'available' | 'coming_soon'
export type AppSupportedMode = 'direct' | 'private_group' | 'shared_group'
export type AppBotTransportMode = 'legacy_turn' | 'bot_api'

/**
 * A server-authored app-chat identity.  This stays data-only: the renderer may
 * present it, but creating a room or trusting a device remains a native action.
 */
export interface AppBotDescriptor {
  v: 1
  user_id: string
  handle: string
  display_name: string
  avatar: { url: string; sha256: string }
  device_generation: number
  device: { device_id: string; ed25519: string; curve25519: string } | null
  state: 'starting' | 'active' | 'paused' | 'unavailable'
  groups: boolean
  consent: 'accepted' | 'required'
  disclosure_version: number
  open_route_id: string
  open_shared_memory: boolean
  purchase_route_id: string
  /** Signed transport authority. Older and unknown catalog values stay on the legacy path. */
  transport_mode?: AppBotTransportMode
  /** The reviewed guest capability. Missing on older catalogs means linked-only v1. */
  guest_enabled?: boolean
  /** The explicit direct-turn authority profile; v2 is valid only with guest_enabled. */
  direct_profile?: 'atum.turn-memory/1' | 'atum.turn-memory/2'
}

export interface AppDescriptor {
  app: string
  app_id: string
  app_version_id: string
  /** The approved version's native intake profile. Unknown declarations still block legacy intake. */
  intake_profile?: string
  name: AppLocalizedCopy
  subtitle: AppLocalizedCopy | null
  description: AppLocalizedCopy | null
  icon: { url: string; sha256: string } | null
  accent: string | null
  /** Unknown future affiliations are intentionally retained but never trusted as labels. */
  affiliation: string | null
  /** The manifest agreement check's flag only: it no longer draws a mark (`verification` does). */
  verified: boolean
  /** How far Atum vouches for the app (`atum.apps.verification_tier`; shared/verification.ts):
   * official (Atum's own app, a filled check) or verified (a hollow check). Absent or null, as
   * from an older platform, draws no mark. The parser always sets it. */
  verification?: VerificationTier | null
  availability: AppAvailability
  roster_default: boolean
  roster_order: number
  /** Effective owner-scoped presentation (atum.app-catalog/1, amendment 2026-10-21).
   * Absent means `available`; a `coming_soon` descriptor is inert and cannot be launched. */
  roster_state?: AppRosterState
  supported_modes: AppSupportedMode[]
  /** Approved native provider context, separate from legacy placement modes.
   * Absent/unknown is not chat support; it never grants membership or keys. */
  matrix_room_context?: 'addressed_only' | null
  has_surface: boolean
  /** The platform can project linked private history for this app. Absent on older catalogs. */
  has_history?: boolean
  link: { mode: 'none' | 'external_account'; state: 'never_linked' | 'linked' | 'unlinked' }
  /** Null when this catalog app has no official chat identity. */
  /** Optional only while older catalog providers are still in use; decoded catalogs always set it. */
  bot?: AppBotDescriptor | null
  /** Reviewed presentation data. Absent on current catalog v1 and while L1 is not deployed. */
  look?: LookPackPublished | null
  /**
   * The app's declared About links (atum-app-catalog v1.2, `presentation.about`). Each is present
   * only when declared and valid: a URL outside `AppPublicUrlSchema` is dropped on its own, never
   * failing the catalog, and absent fields leave the descriptor exactly as before.
   */
  developer_name?: string
  website_url?: string
  privacy_url?: string
  terms_url?: string
  support_url?: string
}

/** The About fields an app may declare (catalog v1.2), in the order the About screen draws them. */
export const APP_ABOUT_LINK_FIELDS = ['website_url', 'privacy_url', 'terms_url', 'support_url'] as const
export type AppAboutLinkField = (typeof APP_ABOUT_LINK_FIELDS)[number]
export type AppAbout = Pick<AppDescriptor, 'developer_name' | AppAboutLinkField>

/**
 * Decode the optional About fields from one raw descriptor. Presentation only: a bad value is
 * dropped by itself (an invalid URL is never drawn or opened), and nothing here can invalidate the
 * descriptor around it.
 */
export function parseAppAbout(candidate: Record<string, unknown>): AppAbout {
  const about: AppAbout = {}
  const developer = typeof candidate.developer_name === 'string' ? candidate.developer_name.trim() : ''

  if (developer && developer.length <= 120) {
    about.developer_name = developer
  }

  for (const field of APP_ABOUT_LINK_FIELDS) {
    if (isAppPublicUrl(candidate[field])) {
      about[field] = candidate[field]
    }
  }

  return about
}

/**
 * Whether the panel has an About section for this app: exactly what the About screen would draw,
 * a description in `locale` (or its English fallback), the developer or a valid public link. A
 * description only in another language never opens an empty screen.
 */
export function appAboutShown(
  app: Pick<AppDescriptor, 'description' | 'developer_name' | AppAboutLinkField>,
  locale: string
): boolean {
  return Boolean(
    appLocalizedCopy(app.description, locale).trim() ||
      app.developer_name?.trim() ||
      APP_ABOUT_LINK_FIELDS.some(field => appPublicUrlHost(app[field]) !== null)
  )
}

export interface AppCatalog {
  profile: typeof APP_CATALOG_PROFILE | typeof APP_CATALOG_V2_PROFILE
  apps: AppDescriptor[]
  /** Only negotiated v2 may prove an omitted app was withdrawn. */
  omissionsAuthoritative?: boolean
}

/**
 * The legacy contained-onboarding readers, as one frozen table holding the whole predicate:
 * app slug, the exact disclosure version, and whether the app exposes history. It is closed at
 * these two rows (a test forbids a third). A new app never joins it: every other app, and any
 * other disclosure version of these two, takes the generic reader by `has_history`, so an unknown
 * disclosure still mismatches and fails closed.
 */
export const LEGACY_CONTAINED_APP_ONBOARDING = Object.freeze([
  Object.freeze({ app: 'moon', disclosure: MOON_APP_ONBOARDING_DISCLOSURE_VERSION, has_history: true }),
  Object.freeze({ app: 'andy', disclosure: ANDY_APP_ONBOARDING_DISCLOSURE_VERSION, has_history: false })
] as const)

/** Whether this descriptor advertises one of the new contained-onboarding
 * disclosures whose complete five-locale reader ships with this client. */
export function usesContainedAppOnboarding(
  app: Pick<AppDescriptor, 'app' | 'bot' | 'has_history'>
): app is Pick<AppDescriptor, 'app' | 'bot' | 'has_history'> & {
  app: (typeof LEGACY_CONTAINED_APP_ONBOARDING)[number]['app']
} {
  return LEGACY_CONTAINED_APP_ONBOARDING.some(
    row =>
      app.app === row.app &&
      (app.has_history === true) === row.has_history &&
      app.bot?.disclosure_version === row.disclosure
  )
}

/** The exact disclosure text this client can show for a signed descriptor.
 *
 * Keep the current v1/v2 readers valid until the platform activates the new
 * versions. Unknown future versions still mismatch and fail closed. */
export function appBotDisclosureVersion(app: Pick<AppDescriptor, 'app' | 'bot' | 'has_history'>): number {
  if (usesContainedAppOnboarding(app)) {
    return app.bot!.disclosure_version
  }

  return app.has_history ? APP_BOT_HISTORY_DISCLOSURE_VERSION : APP_BOT_DISCLOSURE_VERSION
}

const SLUG = /^[a-z][a-z0-9_-]{0,63}$/u
const LOCALE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/u
const ACCENT = /^#[0-9a-fA-F]{6}$/u
const SHA256 = /^[0-9a-f]{64}$/u
const MATRIX_ID = /^@app-[a-z][a-z0-9_-]*:atumplatform\.com$/u
const DEVICE_ID = /^[A-Za-z0-9._=-]{1,255}$/u
const BASE64 = /^[A-Za-z0-9+/]{43}$/u
const INTAKE_PROFILE = /^atum\.[a-z][a-z0-9-]*\/[1-9][0-9]*$/u

function invalid(): never {
  throw new Error('app_catalog_invalid')
}

const zSafePositiveInt = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)

const zHttpsAssetUrl = z
  .string()
  .min(1)
  .max(2048)
  .refine(url => {
    try {
      const parsed = new URL(url)

      return parsed.protocol === 'https:' && !parsed.username && !parsed.password && !parsed.hash
    } catch {
      return false
    }
  })

const IconSchema = z.object({
  url: zHttpsAssetUrl,
  sha256: z.string().regex(SHA256)
})

// z.record skips __proto__ before applying its locale key validator.
const LocalizedCopySchema = z
  .custom<Record<string, unknown>>(
    value => value !== null && typeof value === 'object' && !Object.hasOwn(value, '__proto__')
  )
  .pipe(
    z.record(
      z.string().regex(LOCALE),
      z
        .string()
        .transform(s => s.trim())
        .refine(s => s.length >= 1 && s.length <= 1000)
    )
  )
  .refine(copy => Object.keys(copy).length <= 16)

const LinkSchema = z
  .object({
    mode: z.enum(['none', 'external_account']),
    state: z.enum(['never_linked', 'linked', 'unlinked'])
  })
  .refine(entry => entry.mode !== 'none' || entry.state === 'never_linked')

const BotDeviceSchema = z.object({
  device_id: z.string().regex(DEVICE_ID),
  ed25519: z.string().regex(BASE64),
  curve25519: z.string().regex(BASE64)
})

const BotSchema = z
  .object({
    v: z.literal(1),
    user_id: z.string().min(1).max(1024).regex(MATRIX_ID),
    handle: z
      .string()
      .max(64)
      .regex(/^[a-z][a-z0-9_]*_bot$/u),
    display_name: z
      .string()
      .max(120)
      .refine(s => s.trim().length > 0),
    avatar: IconSchema,
    device_generation: zSafePositiveInt,
    device: BotDeviceSchema.nullable().default(null),
    state: z.enum(['starting', 'active', 'paused', 'unavailable']),
    groups: z.boolean(),
    consent: z.enum(['accepted', 'required']),
    disclosure_version: zSafePositiveInt,
    open_route_id: z.string().min(1).max(64).regex(SLUG),
    open_shared_memory: z.boolean(),
    purchase_route_id: z.string().min(1).max(64).regex(SLUG),
    transport_mode: z.unknown().optional(),
    guest_enabled: z.boolean().optional(),
    direct_profile: z.enum(['atum.turn-memory/1', 'atum.turn-memory/2']).optional()
  })
  .refine(b => b.device !== null || b.state !== 'active')
  .transform((b, ctx): AppBotDescriptor => {
    const guestEnabled = b.guest_enabled ?? false
    const directProfile = b.direct_profile ?? 'atum.turn-memory/1'

    if (guestEnabled !== (directProfile === 'atum.turn-memory/2')) {
      ctx.addIssue({ code: 'custom', message: 'bot_guest_profile_mismatch' })

      return z.NEVER
    }

    return {
      v: 1,
      user_id: b.user_id,
      handle: b.handle,
      display_name: b.display_name,
      avatar: b.avatar,
      device_generation: b.device_generation,
      device: b.device,
      state: b.state,
      groups: b.groups,
      consent: b.consent,
      disclosure_version: b.disclosure_version,
      open_route_id: b.open_route_id,
      open_shared_memory: b.open_shared_memory,
      purchase_route_id: b.purchase_route_id,
      transport_mode: b.transport_mode === 'bot_api' ? 'bot_api' : 'legacy_turn',
      guest_enabled: guestEnabled,
      direct_profile: directProfile
    }
  })

const zUuidLower = z.string().max(64).transform(s => s.toLowerCase()).refine(s => APP_UUID.test(s))

const AppDescriptorSchema = z
  .object({
    app: z.string().max(64).regex(SLUG),
    app_id: zUuidLower,
    app_version_id: zUuidLower,
    intake_profile: z.string().max(64).regex(INTAKE_PROFILE).optional(),
    name: LocalizedCopySchema,
    subtitle: LocalizedCopySchema.nullable(),
    description: LocalizedCopySchema.nullable(),
    icon: IconSchema.nullable(),
    accent: z.string().regex(ACCENT).nullable(),
    affiliation: z.string().max(64).refine(s => s.trim().length > 0).nullable(),
    verified: z.boolean(),
    verification: z.unknown().optional(),
    availability: z.enum(['available', 'unavailable']),
    roster_default: z.boolean(),
    roster_order: z.number().int().min(0).max(2_147_483_647),
    roster_state: z.enum(['available', 'coming_soon']).optional(),
    supported_modes: z
      .array(z.enum(['direct', 'private_group', 'shared_group']))
      .max(3)
      .refine(modes => new Set(modes).size === modes.length),
    matrix_room_context: z.unknown().optional(),
    has_surface: z.boolean(),
    has_history: z.boolean().optional(),
    link: LinkSchema,
    bot: BotSchema.nullable().optional(),
    look: z.unknown().optional(),
    developer_name: z.unknown().optional(),
    website_url: z.unknown().optional(),
    privacy_url: z.unknown().optional(),
    terms_url: z.unknown().optional(),
    support_url: z.unknown().optional()
  })
  .transform((row, ctx): AppDescriptor => {
    const parsedBot = row.bot ?? null

    // An official bot's Matrix identity is derived from its app slug. A catalog
    // cannot attach a different @app-* identity to an app it does not own.
    if (parsedBot && parsedBot.user_id !== `@app-${row.app}:atumplatform.com`) {
      ctx.addIssue({ code: 'custom', message: 'bot_user_id_mismatch' })

      return z.NEVER
    }

    // A presentation-only row is inert. Refuse a descriptor that tries to carry a bot, a
    // surface, room context, history or a link: none may become launch authority by mistake.
    if (
      row.roster_state === 'coming_soon' &&
      (row.availability !== 'unavailable' ||
        parsedBot !== null ||
        row.has_surface !== false ||
        row.has_history === true ||
        row.intake_profile !== undefined ||
        row.supported_modes.length > 0 ||
        (row.matrix_room_context !== undefined && row.matrix_room_context !== null) ||
        row.link.mode !== 'none')
    ) {
      ctx.addIssue({ code: 'custom', message: 'coming_soon_must_be_inert' })

      return z.NEVER
    }

    return {
      app: row.app,
      app_id: row.app_id,
      app_version_id: row.app_version_id,
      ...(row.intake_profile !== undefined ? { intake_profile: row.intake_profile } : {}),
      name: row.name,
      subtitle: row.subtitle,
      description: row.description,
      icon: row.icon,
      accent: row.accent,
      affiliation: row.affiliation,
      verified: row.verified,
      verification: parseVerificationTier(row.verification),
      availability: row.availability,
      roster_default: row.roster_default,
      roster_order: row.roster_order,
      ...(row.roster_state ? { roster_state: row.roster_state } : {}),
      supported_modes: [...row.supported_modes],
      matrix_room_context: row.matrix_room_context === 'addressed_only' ? 'addressed_only' : null,
      has_surface: row.has_surface,
      has_history: row.has_history === true,
      link: row.link,
      bot: parsedBot,
      ...(row.look === undefined ? {} : { look: decodeLookPack(row.look) }),
      ...parseAppAbout(row)
    }
  })

/** Decode one descriptor for the native workspace companion without assuming a catalog transport. */
export function parseAppDescriptor(value: unknown): AppDescriptor {
  const parsed = AppDescriptorSchema.safeParse(value)

  if (!parsed.success) {
    invalid()
  }

  return parsed.data
}

const V2ActionSurfaceSchema = z.object({
  kind: z.literal('launch_route'),
  route_id: z.string().regex(SLUG),
  required_capabilities: z.array(z.unknown()).refine(caps => caps.includes('app.surface.route'))
})

const V2DescriptorEnvelopeSchema = z
  .object({
    chat: z
      .object({
        direct: z.boolean(),
        direct_profile: z.enum(['atum.turn-memory/1', 'atum.turn-memory/2']).nullable(),
        guest_capable: z.boolean(),
        linking: z.enum(['none', 'optional', 'required']),
        addressed_groups: z.boolean()
      })
      .refine(c => c.direct === (c.direct_profile !== null) && c.guest_capable === (c.direct_profile === 'atum.turn-memory/2')),
    actions: z.array(z.unknown()).max(64),
    link: LinkSchema
  })
  .loose()
  .refine(row => (row.chat.linking === 'none') === (row.link.mode === 'none'))

/**
 * Catalog v2 is richer than this established desktop projection. Decode its
 * authority-bearing core, then map only facts the current native workspace
 * already understands. Optional/future presentation and action details never
 * become authority. The look is decoded independently and may fail alone.
 */
function parseAppDescriptorV2(value: unknown): AppDescriptor {
  const envelope = V2DescriptorEnvelopeSchema.safeParse(value)

  if (!envelope.success) {
    invalid()
  }

  const candidate = envelope.data
  const { chat, actions, link } = candidate
  const botResult = BotSchema.safeParse(candidate.bot)
  let parsedBot = botResult.success ? botResult.data : null

  if (
    parsedBot &&
    (parsedBot.user_id !== `@app-${String(candidate.app)}:atumplatform.com` ||
      parsedBot.direct_profile !== chat.direct_profile ||
      parsedBot.guest_enabled !== chat.guest_capable ||
      parsedBot.groups !== chat.addressed_groups)
  ) {
    parsedBot = null
  }

  const verification = parseVerificationTier(candidate.verification)
  const parsedLook = decodeLookPack(candidate.look)

  const modes: AppSupportedMode[] = [
    ...(chat.direct ? (['direct'] as const) : []),
    ...(chat.addressed_groups ? (['private_group', 'shared_group'] as const) : [])
  ]

  const descriptor = parseAppDescriptor({
    app: candidate.app,
    app_id: candidate.app_id,
    app_version_id: candidate.app_version_id,
    intake_profile: candidate.intake_profile,
    name: candidate.name,
    subtitle: candidate.subtitle,
    description: candidate.description,
    icon: candidate.icon,
    accent: parsedLook?.accent?.light ?? null,
    affiliation: candidate.affiliation,
    verified: verification !== null,
    verification,
    availability: candidate.availability,
    roster_default: candidate.roster_default,
    roster_order: candidate.roster_order,
    ...(candidate.roster_state === undefined ? {} : { roster_state: candidate.roster_state }),
    supported_modes: modes,
    matrix_room_context: chat.addressed_groups ? 'addressed_only' : null,
    has_surface: actions.some(action => V2ActionSurfaceSchema.safeParse(action).success),
    // V2 folds linked-history behavior into a required external-account chat.
    has_history: chat.linking === 'required',
    link,
    bot: parsedBot,
    ...(candidate.look === undefined ? {} : { look: parsedLook }),
    developer_name: candidate.developer_name,
    website_url: candidate.website_url,
    privacy_url: candidate.privacy_url,
    terms_url: candidate.terms_url,
    support_url: candidate.support_url
  })

  return parsedLook?.publisher.kind === 'app' && parsedLook.publisher.app_id !== descriptor.app_id
    ? { ...descriptor, look: null }
    : descriptor
}

const CatalogProfileSchema = z.object({
  profile: z.enum([APP_CATALOG_PROFILE, APP_CATALOG_V2_PROFILE])
})

const CatalogEnvelopeSchema = z.object({
  profile: z.enum([APP_CATALOG_PROFILE, APP_CATALOG_V2_PROFILE]),
  apps: z.array(z.unknown()).max(100),
  omissions_authoritative: z.unknown().optional()
})

/**
 * Parses only the catalog profile this client recognizes. Extra optional
 * presentation fields are ignored inside v1; a profile change is not guessed
 * at, because that could turn future authority data into present UI meaning.
 */
export function parseAppCatalog(value: unknown): AppCatalog {
  if (!CatalogProfileSchema.safeParse(value).success) {
    throw new Error('app_catalog_profile_unsupported')
  }

  const parsed = CatalogEnvelopeSchema.safeParse(value)

  if (!parsed.success) {
    invalid()
  }

  const { profile, apps: rawApps, omissions_authoritative } = parsed.data
  const apps = rawApps.map(profile === APP_CATALOG_V2_PROFILE ? parseAppDescriptorV2 : parseAppDescriptor)
  const ids = new Set<string>()
  const slugs = new Set<string>()

  for (const app of apps) {
    if (ids.has(app.app_id) || slugs.has(app.app)) {
      invalid()
    }

    ids.add(app.app_id)
    slugs.add(app.app)
  }

  return {
    profile,
    apps,
    ...(profile === APP_CATALOG_V2_PROFILE ? { omissionsAuthoritative: omissions_authoritative === true } : {})
  }
}

export function appLocalizedCopy(copy: AppLocalizedCopy | null, locale: string, fallback = ''): string {
  return copy?.[locale] ?? copy?.en ?? fallback
}

/**
 * Every name the apps in a catalog go by: each app's name in each language it ships, its bot's
 * display name and its slug read as words ("etax-mobile" is "etax mobile"). The assistant-name
 * rules keep them for the apps (shared/matrix-assistant-name.ts, `apps`), so nobody is called
 * what an app is called; neither file lists an app. Empty for no catalog.
 */
export function appCatalogNames(
  apps: ReadonlyArray<Pick<AppDescriptor, 'app' | 'name' | 'bot'>> | null | undefined
): string[] {
  const names = new Set<string>()

  for (const app of apps ?? []) {
    for (const name of [...Object.values(app.name ?? {}), app.bot?.display_name, app.app.replaceAll('-', ' ')]) {
      if (typeof name === 'string' && name.trim()) {
        names.add(name.trim())
      }
    }
  }

  return [...names]
}
