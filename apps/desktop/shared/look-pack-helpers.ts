/**
 * Zero-Zod constants, types, and pure helpers for the frozen `atum.look-pack/1` contract.
 * The Zod consumer decoders stay in `look-pack.ts` so eager renderer startup does not pull
 * `zod/v4-mini`.
 */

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

export function isPanelAppearanceMode(value: unknown): value is LookPanelAppearanceMode {
  return value === 'light' || value === 'dark' || value === 'automatic'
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
