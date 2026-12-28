/**
 * Desktop's consumer-side reader for the frozen `atum.look-pack/1` contract.
 *
 * Producers are strict. Consumers deliberately strip additive fields and
 * degrade only the invalid component: bad tokens do not discard a ground, and
 * one bad layer turns that appearance into its plain pinned base. Asset bytes
 * are independently verified again in Electron main before Chromium sees them.
 */
import * as z from 'zod/v4-mini'

import { strictWireObjectMini as strictWireObject } from './strict-wire-object-mini'

export const LOOK_PACK_PROFILE = 'atum.look-pack/1' as const
export const LOOK_GALLERY_PROFILE = 'atum.look-gallery/1' as const
export const LOOK_ROOM_ACCOUNT_DATA_TYPE = 'io.atum.chat.look' as const
export const LOOK_PACK_NEGOTIATION_HEADER = 'X-Atum-Look-Pack' as const
export const LOOK_PACK_NEGOTIATION_VALUE = '1' as const

export interface LookPackAssetVariant {
  mime: 'image/svg+xml' | 'image/webp' | 'image/png'
  sha256: string
  bytes: number
  width: number
  height: number
  use: 'full' | 'thumb'
}

export interface LookPackAssetRef {
  sha256: string
  kind: 'vector' | 'raster'
  width: number
  height: number
  variants: LookPackAssetVariant[]
}

export interface LookPackLayer {
  asset: LookPackAssetRef
  fit: 'cover' | 'contain' | 'tile'
  tile_px: number | null
  position: 'center' | 'top' | 'bottom' | 'start' | 'end'
  opacity: number
}

export interface LookPackGround {
  tone: 'dark' | 'light'
  base: string
  layers: LookPackLayer[]
}

export type LookPackFont = 'system-sans' | 'system-serif' | 'be-vietnam-pro' | 'literata'
export type LookPackRadius = 'none' | 'sm' | 'md' | 'lg' | 'xl' | 'pill' | 'xl-tail-start' | 'xl-tail-end'

export interface LookPackChatTokens {
  colors: {
    foreground: string
    background: string
    owner_bubble: string
    app_bubble: string
    bubble_foreground: string
    border: string
  }
  radii: {
    owner_bubble: LookPackRadius
    app_bubble: LookPackRadius
    composer: LookPackRadius
  }
  fonts: { ui: LookPackFont; body: LookPackFont }
  composer: { fill: string; ink: string; action: string; action_ink: string } | null
}

export interface LookPackDerivedGround {
  worst: string
  ink: string
  ink_soft: string
  ink_muted: string
  ink_faint: string
  line: string
  scrim: string
}

export interface LookPackPublished {
  profile: typeof LOOK_PACK_PROFILE
  pack_id: string
  version: number
  digest: string
  publisher: { kind: 'app'; app_id: string } | { kind: 'atum' }
  name: Record<string, string>
  accent: { light: string; dark: string | null } | null
  chat: {
    background: { light: LookPackGround; dark: LookPackGround | null } | null
    tokens: LookPackChatTokens | null
    /** look-pack v1 (additive): the chat tokens for dark appearance. Absent, null or malformed is
     * omitted and dark falls back to `tokens`; see `appearanceChatTokens` in the renderer. */
    tokens_dark?: LookPackChatTokens | null
  } | null
  panel?: {
    chrome?: { light: LookPackGround; dark: LookPackGround | null } | null
    chrome_derived?: { light?: LookPackDerivedGround; dark?: LookPackDerivedGround }
    page_base?: { light: string; dark: string | null } | null
    background: { light: LookPackGround; dark: LookPackGround | null } | null
    derived: { light?: LookPackDerivedGround; dark?: LookPackDerivedGround }
  } | null
  /** look-pack v1.3 (additive): how Atum dresses its own chrome around the app's panel pages.
   * Absent or malformed keeps the legacy look; see `decodePanelAppearance`. */
  panel_appearance?: LookPackPanelAppearance
  start_card: { band: LookPackGround | null } | null
  regions: Record<string, never>
  derived: { light?: LookPackDerivedGround; dark?: LookPackDerivedGround }
}

/** `light` dresses Atum's chrome in its light theme (dark ink), `dark` in its dark theme (light
 * ink), `automatic` follows the outer Atum appearance. */
export type LookPanelAppearanceMode = 'light' | 'dark' | 'automatic'

/** look-pack v1.3 `panel_appearance`, top-level sibling of `panel`. Both members optional. */
export interface LookPackPanelAppearance {
  default?: LookPanelAppearanceMode
  /** Exact route id to mode. Null prototype: a route id is never looked up on Object.prototype. */
  routes?: Readonly<Record<string, LookPanelAppearanceMode>>
}

export type LookRoomAccountData =
  | { v: 1; background: { kind: 'default' } }
  | { v: 1; background: { kind: 'pack'; pack_id: string } }
  | { v: 1; background: { kind: 'none' } }

export const DEFAULT_LOOK_ROOM_ACCOUNT_DATA: LookRoomAccountData = Object.freeze({
  v: 1,
  background: Object.freeze({ kind: 'default' })
})

const HEX6 = /^#[0-9a-f]{6}$/iu
const HEX8 = /^#[0-9a-f]{8}$/iu
const SHA256 = /^[0-9a-f]{64}$/u
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu
const LOCALE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/u
const APPEARANCE_ROUTE_ID = /^[a-z][a-z0-9_-]{0,63}$/u
/** Two placements of 32 parent routes, each with at most one iOS variant (look-pack v1.3). */
const APPEARANCE_ROUTES_MAX = 128

const zHex6 = z.string().check(z.regex(HEX6))
const zHex8 = z.string().check(z.regex(HEX8))
const zSha256 = z.string().check(z.regex(SHA256))

const zUuidLower = z.pipe(
  z.string().check(z.regex(UUID)),
  z.transform(s => s.toLowerCase())
)

const zInt = (min: number, max: number) => z.int().check(z.gte(min), z.lte(max))
const zFont = z.enum(['system-sans', 'system-serif', 'be-vietnam-pro', 'literata'])
const zRadius = z.enum(['none', 'sm', 'md', 'lg', 'xl', 'pill', 'xl-tail-start', 'xl-tail-end'])
const zAppearanceMode = z.enum(['light', 'dark', 'automatic'])

// z.record skips __proto__ before applying its locale key validator.
const LocalizedCopySchema = z
  .pipe(
    z.custom<Record<string, unknown>>(
      value => value !== null && typeof value === 'object' && !Object.hasOwn(value, '__proto__')
    ),
    z.record(
      z.string().check(z.regex(LOCALE)),
      z
        .pipe(
          z.string(),
          z.transform(s => s.trim())
        )
        .check(z.refine(s => s.length > 0 && [...s].length <= 40))
    )
  )
  .check(
    z.refine(copy => {
      const count = Object.keys(copy).length

      return count >= 1 && count <= 16
    })
  )

const AssetVariantSchema = strictWireObject({
  mime: z.enum(['image/svg+xml', 'image/webp', 'image/png']),
  sha256: zSha256,
  bytes: zInt(1, 1_500_000),
  width: zInt(1, 4096),
  height: zInt(1, 4096),
  use: z.enum(['full', 'thumb'])
})

const AssetRefSchema = strictWireObject({
  sha256: zSha256,
  kind: z.enum(['vector', 'raster']),
  width: zInt(1, 4096),
  height: zInt(1, 4096),
  variants: z.array(AssetVariantSchema).check(z.minLength(1), z.maxLength(6))
}).check(
  z.refine(
    ref =>
      ref.width * ref.height <= 12_000_000 &&
      new Set(ref.variants.map(v => `${v.use}:${v.mime}:${v.width}x${v.height}`)).size === ref.variants.length
  )
)

const LayerSchema = z
  .object({
    asset: AssetRefSchema,
    fit: z.enum(['cover', 'contain', 'tile']),
    tile_px: z.nullable(zInt(32, 1200)),
    position: z.enum(['center', 'top', 'bottom', 'start', 'end']),
    opacity: z
      .number()
      .check(
        z.gte(0.05),
        z.lte(1),
        z.refine(opacity => Math.abs(opacity * 100 - Math.round(opacity * 100)) <= Number.EPSILON * 100)
      )
  })
  .check(z.refine(entry => (entry.fit === 'tile') === (entry.tile_px !== null)))

const LayersArraySchema = z.array(LayerSchema).check(z.maxLength(2))

/** Invalid layers never leave a partially painted ground: keep the base and drop them all. */
const GroundSchema = z.pipe(
  z.object({
    tone: z.enum(['dark', 'light']),
    base: zHex6,
    layers: z.optional(z.unknown())
  }),
  z.transform((row): LookPackGround => {
    const parsedLayers = LayersArraySchema.safeParse(row.layers)

    return {
      tone: row.tone,
      base: row.base,
      layers: parsedLayers.success ? (parsedLayers.data as LookPackLayer[]) : []
    }
  })
)

const BackgroundSchema = z.pipe(
  z.object({
    light: GroundSchema,
    dark: z.optional(z.nullable(GroundSchema))
  }),
  z.transform(row => ({ light: row.light, dark: row.dark ?? null }))
)

const ChatTokensSchema = strictWireObject({
  colors: strictWireObject({
    foreground: zHex6,
    background: zHex6,
    owner_bubble: zHex6,
    app_bubble: zHex6,
    bubble_foreground: zHex6,
    border: zHex6
  }),
  radii: strictWireObject({
    owner_bubble: zRadius,
    app_bubble: zRadius,
    composer: zRadius
  }),
  fonts: strictWireObject({ ui: zFont, body: zFont }),
  composer: z.nullable(strictWireObject({ fill: zHex6, ink: zHex6, action: zHex6, action_ink: zHex6 }))
})

const DerivedGroundSchema = strictWireObject({
  worst: zHex6,
  ink: zHex8,
  ink_soft: zHex8,
  ink_muted: zHex8,
  ink_faint: zHex8,
  line: zHex8,
  scrim: zHex6
})

const StrictDerivedPairSchema = z.pipe(
  z.object({
    light: z.optional(DerivedGroundSchema),
    dark: z.optional(DerivedGroundSchema)
  }),
  z.transform(pair => ({
    ...(pair.light ? { light: pair.light } : {}),
    ...(pair.dark ? { dark: pair.dark } : {})
  }))
)

const PublisherSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('atum') }),
  z.object({ kind: z.literal('app'), app_id: zUuidLower })
])

const AccentSchema = z.nullable(strictWireObject({ light: zHex6, dark: z.nullable(zHex6) }))
const PageBaseSchema = z.object({ light: zHex6, dark: z.nullable(zHex6) })

const PlainRecordSchema = z.custom<Record<string, unknown>>(
  value => value !== null && typeof value === 'object' && !Array.isArray(value)
)

function parseOptional<T>(schema: z.ZodMiniType<T>, value: unknown): T | null {
  const parsed = schema.safeParse(value)

  return parsed.success ? parsed.data : null
}

function decodePanel(value: unknown): LookPackPublished['panel'] {
  const raw = parseOptional(PlainRecordSchema, value)

  if (!raw) {
    return null
  }

  const derived = parseOptional(StrictDerivedPairSchema, parseOptional(PlainRecordSchema, raw.derived) ?? {})

  if (!derived) {
    return null
  }

  const chrome = parseOptional(BackgroundSchema, raw.chrome)
  const chromeDerivedRaw = parseOptional(PlainRecordSchema, raw.chrome_derived)
  const chromeDerived: NonNullable<LookPackPublished['panel']>['derived'] = {}

  for (const appearance of ['light', 'dark'] as const) {
    const decoded = parseOptional(DerivedGroundSchema, chromeDerivedRaw?.[appearance])

    if (decoded) {
      chromeDerived[appearance] = decoded
    }
  }

  const pageBase = parseOptional(PageBaseSchema, raw.page_base) as { light: string; dark: string | null } | null

  return {
    background: parseOptional(BackgroundSchema, raw.background),
    derived,
    ...(raw.chrome === undefined
      ? {}
      : {
          chrome:
            chrome && chrome.light.layers.length <= 1 && (!chrome.dark || chrome.dark.layers.length <= 1)
              ? chrome
              : null
        }),
    ...(raw.chrome_derived === undefined ? {} : { chrome_derived: chromeDerived }),
    ...(raw.page_base === undefined ? {} : { page_base: pageBase })
  }
}

const LookPackCoreSchema = z.object({
  profile: z.literal(LOOK_PACK_PROFILE),
  pack_id: zUuidLower,
  version: zInt(1, 2_147_483_647),
  digest: zSha256,
  publisher: PublisherSchema,
  name: LocalizedCopySchema,
  accent: AccentSchema,
  chat: z.optional(z.unknown()),
  panel: z.optional(z.unknown()),
  panel_appearance: z.optional(z.unknown()),
  start_card: z.optional(z.unknown()),
  derived: StrictDerivedPairSchema
})

/** Strip additive fields and retain every independently valid look component. */
export function decodeLookPack(value: unknown): LookPackPublished | null {
  const parsed = LookPackCoreSchema.safeParse(value)

  if (!parsed.success) {
    return null
  }

  const row = parsed.data
  const chatRaw = row.chat === null ? null : parseOptional(PlainRecordSchema, row.chat)

  const tokensDark = chatRaw
    ? (parseOptional(ChatTokensSchema, chatRaw.tokens_dark) as LookPackChatTokens | null)
    : null

  const chat: LookPackPublished['chat'] = chatRaw
    ? {
        background: parseOptional(BackgroundSchema, chatRaw.background),
        tokens: parseOptional(ChatTokensSchema, chatRaw.tokens) as LookPackChatTokens | null,
        // Optional dark tokens degrade on their own: invalid or absent never costs the ground or tokens.
        ...(tokensDark ? { tokens_dark: tokensDark } : {})
      }
    : null

  const startRaw = row.start_card === null ? null : parseOptional(PlainRecordSchema, row.start_card)

  const startCard: LookPackPublished['start_card'] = startRaw
    ? { band: startRaw.band === null ? null : parseOptional(GroundSchema, startRaw.band) }
    : null

  const panelAppearance = row.publisher.kind === 'app' ? decodePanelAppearance(row.panel_appearance) : undefined

  return {
    profile: LOOK_PACK_PROFILE,
    pack_id: row.pack_id,
    version: row.version,
    digest: row.digest,
    publisher: row.publisher as LookPackPublished['publisher'],
    name: row.name,
    accent: row.accent as LookPackPublished['accent'],
    chat,
    ...(row.panel === undefined ? {} : { panel: decodePanel(row.panel) }),
    // Only an app's own pack chooses its panel's appearance; a gallery pack never does.
    ...(panelAppearance ? { panel_appearance: panelAppearance } : {}),
    start_card: startCard,
    regions: {},
    derived: row.derived
  }
}

export function isPanelAppearanceMode(value: unknown): value is LookPanelAppearanceMode {
  return zAppearanceMode.safeParse(value).success
}

/**
 * look-pack v1.3 `panel_appearance` (atum-platform spec/look-pack/v1.3, packages/protocol
 * decodePanelAppearance). Consumer-lenient like the rest of this reader: a bad route value is
 * dropped (that route inherits the default), a bad default is dropped (routes still apply), an
 * oversized route map is dropped whole, and anything that is not an object, or leaves nothing
 * valid, is no declaration at all, so the panel keeps its legacy look. Additive members are stripped.
 */
export function decodePanelAppearance(value: unknown): LookPackPanelAppearance | undefined {
  const raw = parseOptional(PlainRecordSchema, value)

  if (!raw) {
    return undefined
  }

  const fallback = isPanelAppearanceMode(raw.default) ? raw.default : undefined
  const routesRaw = parseOptional(PlainRecordSchema, raw.routes)
  const routes: Record<string, LookPanelAppearanceMode> = Object.create(null)
  let count = 0
  const entries = Object.entries(routesRaw ?? {})

  // An oversized map is malformed as a whole: its routes are ignored, a valid default still applies.
  for (const [routeId, mode] of entries.length > APPEARANCE_ROUTES_MAX ? [] : entries) {
    if (isPanelAppearanceMode(mode) && APPEARANCE_ROUTE_ID.test(routeId)) {
      routes[routeId] = mode
      count += 1
    }
  }

  if (!fallback && count === 0) {
    return undefined
  }

  return { ...(fallback ? { default: fallback } : {}), ...(count ? { routes: Object.freeze(routes) } : {}) }
}

const LookGallerySchema = z.object({
  profile: z.literal(LOOK_GALLERY_PROFILE),
  items: z.array(z.unknown()).check(z.maxLength(24))
})

export function decodeLookGallery(value: unknown): LookPackPublished[] | null {
  const parsed = LookGallerySchema.safeParse(value)

  if (!parsed.success) {
    return null
  }

  const seen = new Set<string>()
  const items: LookPackPublished[] = []

  for (const entry of parsed.data.items) {
    const pack = decodeLookPack(entry)

    if (pack && !seen.has(pack.pack_id)) {
      seen.add(pack.pack_id)
      items.push(pack)
    }
  }

  return items
}

const LookRoomAccountDataSchema = strictWireObject({
  v: z.literal(1),
  background: z.union([
    strictWireObject({ kind: z.literal('default') }),
    strictWireObject({ kind: z.literal('none') }),
    strictWireObject({ kind: z.literal('pack'), pack_id: zUuidLower })
  ])
})

/** Strict writer/main-boundary reader. */
export function parseLookRoomAccountData(value: unknown): LookRoomAccountData | null {
  return parseOptional(LookRoomAccountDataSchema, value) as LookRoomAccountData | null
}

/** Unknown versions/kinds/fields resolve to default and are never rewritten. */
export function decodeLookRoomAccountData(value: unknown): LookRoomAccountData {
  return parseLookRoomAccountData(value) ?? DEFAULT_LOOK_ROOM_ACCOUNT_DATA
}

/** Chromium desktop prefers the canonical sanitised vector; raster is a bounded fallback. */
export function preferredLookVariant(
  asset: LookPackAssetRef,
  use: LookPackAssetVariant['use'] = 'full'
): LookPackAssetVariant | null {
  const choices = asset.variants.filter(variant => variant.use === use)

  if (use === 'full') {
    return (
      choices.find(variant => variant.mime === 'image/svg+xml') ??
      [...choices].sort((left, right) => right.width * right.height - left.width * left.height)[0] ??
      null
    )
  }

  return choices.find(variant => variant.mime === 'image/webp') ?? choices[0] ?? null
}

export function lookPackAssets(pack: LookPackPublished): LookPackAssetRef[] {
  const assets = new Map<string, LookPackAssetRef>()

  const grounds = [
    pack.chat?.background?.light,
    pack.chat?.background?.dark,
    pack.start_card?.band,
    pack.panel?.background?.light,
    pack.panel?.background?.dark,
    pack.panel?.chrome?.light,
    pack.panel?.chrome?.dark
  ]

  for (const value of grounds) {
    for (const item of value?.layers ?? []) {
      assets.set(item.asset.sha256, item.asset)
    }
  }

  return [...assets.values()]
}
