import type { CSSProperties } from 'react'

import type { AppDescriptor } from '../../../shared/app-catalog'
import {
  DEFAULT_LOOK_ROOM_ACCOUNT_DATA,
  type LookPackChatTokens,
  type LookPackDerivedGround,
  type LookPackGround,
  type LookPackPublished,
  type LookPackRadius,
  type LookRoomAccountData,
  preferredLookVariant
} from '../../../shared/look-pack-helpers'
import type { MatrixRoom, MatrixSnapshot } from '../../../shared/matrix'

import { bubbleRichTextLook } from './bubble-text-look'
import { hairlineForRatio, inkOnFill, lookContrast, lookPaintedOver } from './contrast'

export type LookCssProperties = CSSProperties & Record<`--${string}`, string | number | undefined>

export interface ResolvedConversationLook {
  /** The chosen travelling background; identity tokens may come from another pack. */
  pack: LookPackPublished | null
  ground: LookPackGround | null
  tone?: LookPackGround['tone']
  tokens: LookPackChatTokens | null
  hasIdentityColors: boolean
  style: LookCssProperties
  selection: LookRoomAccountData
}

export interface ResolveConversationLookInput {
  snapshot: Pick<MatrixSnapshot, 'apps' | 'identity'>
  room: MatrixRoom
  appearance: 'light' | 'dark'
  accountData?: LookRoomAccountData
}

function position(value: LookPackGround['layers'][number]['position']): string {
  switch (value) {
    case 'top':
      return 'center top'
    case 'bottom':
      return 'center bottom'
    case 'start':
      return 'left center'
    case 'end':
      return 'right center'
    default:
      return 'center'
  }
}

export function appearanceGround(pack: LookPackPublished, appearance: 'light' | 'dark'): LookPackGround | null {
  const backgrounds = pack.chat?.background

  if (!backgrounds) {
    return null
  }

  return appearance === 'dark' ? (backgrounds.dark ?? backgrounds.light) : backgrounds.light
}

/**
 * The pack's chat tokens for one appearance: dark uses `tokens_dark` when the pack declares it and
 * otherwise its light `tokens`; light never reads `tokens_dark`. Every token consumer goes through here.
 */
export function appearanceChatTokens(
  pack: LookPackPublished | null | undefined,
  appearance: 'light' | 'dark'
): LookPackChatTokens | null {
  const chat = pack?.chat

  return (appearance === 'dark' ? chat?.tokens_dark : null) ?? chat?.tokens ?? null
}

export function appearanceDerived(
  pack: LookPackPublished,
  appearance: 'light' | 'dark'
): LookPackDerivedGround | undefined {
  return appearance === 'dark' ? (pack.derived.dark ?? pack.derived.light) : pack.derived.light
}

export function lookAssetUrl(sha256: string): string {
  return `atum-look://${sha256}`
}

/** Validated descriptor values become custom properties; selectors see no app or pack identity. */
/** The ground's derived inks and hairline, or the tone's defaults when the pack has none. */
export function groundInks(
  ground: LookPackGround,
  derived: LookPackDerivedGround | undefined
): Pick<LookPackDerivedGround, 'ink' | 'ink_soft' | 'ink_muted' | 'ink_faint' | 'line'> {
  const dark = ground.tone === 'dark'

  return {
    ink: derived?.ink ?? (dark ? '#FFFFFFFF' : '#151515FF'),
    ink_soft: derived?.ink_soft ?? (dark ? '#FFFFFFF2' : '#151515F2'),
    ink_muted: derived?.ink_muted ?? (dark ? '#FFFFFFE6' : '#151515E6'),
    ink_faint: derived?.ink_faint ?? (dark ? '#FFFFFFB3' : '#151515B3'),
    line: derived?.line ?? (dark ? '#FFFFFFA6' : '#151515A6')
  }
}

export function groundStyle(
  ground: LookPackGround,
  derived: LookPackDerivedGround | undefined,
  use: 'full' | 'thumb' = 'full'
): LookCssProperties {
  const inks = groundInks(ground, derived)

  const style: LookCssProperties = {
    '--look-base': ground.base,
    '--atum-ink': inks.ink,
    '--atum-ink-soft': inks.ink_soft,
    '--atum-ink-muted': inks.ink_muted,
    '--atum-ink-faint': inks.ink_faint,
    '--atum-accent': inks.ink,
    '--atum-line': inks.line,
    '--look-scrim': derived?.scrim ?? ground.base,
    '--look-band-ink': ground.tone === 'dark' ? '#FFFFFFFF' : '#151515FF'
  }

  for (const [index, layer] of ground.layers.entries()) {
    const slot = index + 1
    const variant = preferredLookVariant(layer.asset, use)
    style[`--look-l${slot}-image`] = variant ? `url("${lookAssetUrl(variant.sha256)}")` : 'none'
    style[`--look-l${slot}-size`] = layer.fit === 'tile' ? `${layer.tile_px}px ${layer.tile_px}px` : layer.fit
    style[`--look-l${slot}-position`] = position(layer.position)
    style[`--look-l${slot}-repeat`] = layer.fit === 'tile' ? 'repeat' : 'no-repeat'
    style[`--look-l${slot}-opacity`] = layer.opacity
  }

  return style
}

/**
 * The composer's glass over a chat ground, as the phone draws it (atum-mobile `Composer.swift` `LiveGlass`:
 * system glass over the ground). On a dark ground that glass is a light veil the art shows through, so it
 * reads as a tint of the ground itself; the Kit's dark glass (a grey plate) does not. On a light ground the
 * Kit's light glass is already that material. Only the tone decides; no app or pack identity.
 */
export function chatGlassStyle(tone: LookPackGround['tone']): LookCssProperties {
  return tone === 'dark'
    ? { '--look-glass': 'rgba(255, 255, 255, 0.12)', '--look-glass-edge': 'rgba(255, 255, 255, 0.16)' }
    : { '--look-glass': 'var(--ak-glass)', '--look-glass-edge': 'var(--ak-glass-edge)' }
}

const BUBBLE_RADII: Record<LookPackRadius, string> = {
  none: '0px',
  sm: 'var(--ak-r-sm)',
  md: 'var(--ak-r-md)',
  lg: 'var(--ak-r-lg)',
  xl: 'var(--ak-r-xl)',
  pill: 'var(--ak-r-full)',
  'xl-tail-start': 'var(--ak-r-xl)',
  'xl-tail-end': 'var(--ak-r-xl)'
}

/** How faint the typing dots get on a look: they pulse down to this share of the bubble ink. */
export const LOOK_TYPING_DOT_FLOOR = 0.6
/** The dots are non-text UI: at their faintest they stay at least this against the bubble. */
const TYPING_DOT_MIN_CONTRAST = 3

/**
 * The typing dots' faintest opacity over the look's incoming bubble: 0.6, or full ink when the
 * declared ink dimmed to 0.6 would fall under 3:1 against the bubble (e.g. #767676 on #FFFFFF is
 * 4.54:1 solid but 2.24:1 dimmed). The motion stays either way.
 */
export function typingDotFloor(tokens: LookPackChatTokens | null): number {
  if (!tokens) {
    return LOOK_TYPING_DOT_FLOOR
  }

  const { app_bubble: bubble, bubble_foreground: ink } = tokens.colors
  const dimmed = lookPaintedOver(ink, LOOK_TYPING_DOT_FLOOR, bubble)
  const contrast = dimmed ? lookContrast(dimmed, bubble) : null

  return contrast !== null && contrast >= TYPING_DOT_MIN_CONTRAST ? LOOK_TYPING_DOT_FLOOR : 1
}

/** Project the pack's chat bubble styles and send accent into the renderer. */
function identityStyle(tokens: LookPackChatTokens | null, accent: string | null): LookCssProperties {
  const style: LookCssProperties = {}

  if (tokens) {
    style['--ak-bubble-own'] = tokens.colors.owner_bubble
    style['--ak-bubble-own-hover'] = tokens.colors.owner_bubble
    style['--ak-on-bubble-own'] = tokens.colors.bubble_foreground
    style['--atum-user-bubble'] = tokens.colors.owner_bubble
    style['--atum-user-bubble-hover'] = tokens.colors.owner_bubble
    style['--atum-user-bubble-ink'] = tokens.colors.bubble_foreground
    style['--look-app-bubble'] = tokens.colors.app_bubble
    style['--look-bubble-ink'] = tokens.colors.bubble_foreground
    style['--look-bubble-border'] = tokens.colors.border
    style['--look-typing-dot-floor'] = typingDotFloor(tokens)

    // Links, quotes and code inside each side's bubble, measured against that bubble (both sides,
    // the accent of the current appearance).
    for (const [role, fill] of [['app', tokens.colors.app_bubble], ['owner', tokens.colors.owner_bubble]] as const) {
      const text = bubbleRichTextLook(fill, tokens.colors.bubble_foreground, accent)

      style[`--look-${role}-bubble-link`] = text.link
      style[`--look-${role}-bubble-quote-bar`] = text.quoteBar
      style[`--look-${role}-bubble-code-fill`] = text.codeFill
      style[`--look-${role}-bubble-scheme`] = text.scheme
    }

    for (const role of ['owner', 'app'] as const) {
      const radius = tokens.radii[`${role}_bubble`]

      style[`--look-${role}-radius`] = BUBBLE_RADII[radius]

      if (radius === 'xl-tail-start') {
        style[`--look-${role}-radius-start`] = 'var(--ak-r-xs)'
      } else if (radius === 'xl-tail-end') {
        style[`--look-${role}-radius-end`] = 'var(--ak-r-xs)'
      }
    }
  }

  if (accent) {
    style['--look-accent'] = accent
  }

  return style
}

export type ChatChipTone = 'neutral' | 'subtle' | 'accent'

export interface ChatChipToneLook {
  fill: string
  ink: string
  line: string
}

export interface ChatChipLook {
  /** The composer's declared radius; absent keeps the Kit's pill. */
  radius?: string
  tones: Record<ChatChipTone, ChatChipToneLook>
}

const NO_FILL = 'transparent'

/**
 * The composer chips' colours on a look (docs/app-look-chips-typing-direct-open-1210.md), the mapping agreed with the
 * platform and iOS (atum-protocol `look-pack.ts`). Only declared values are used:
 * - neutral: the composer's fill and ink, and the ground's hairline when that fill is under 3:1
 *   against the ground's base (so the pill stays visible on a light look);
 * - subtle: no fill, the ground's soft ink and hairline;
 * - accent: the look's accent with black or white ink, whichever contrasts more (the look has no
 *   accent ink, and the composer's action colour is not it); no accent means the neutral row;
 * - no chat tokens or no composer tokens: every tone is the ground's inks and hairline, unfilled.
 */
export function chatChipLook(input: {
  tokens: LookPackChatTokens | null
  ground: LookPackGround
  derived: LookPackDerivedGround | undefined
  accent: string | null
}): ChatChipLook {
  const { tokens, ground, accent } = input
  const inks = groundInks(ground, input.derived)
  const composer = tokens?.composer
  const subtle = { fill: NO_FILL, ink: inks.ink_soft, line: inks.line }

  if (!tokens || !composer) {
    const plain = { fill: NO_FILL, ink: inks.ink, line: inks.line }

    return { tones: { neutral: plain, subtle, accent: plain } }
  }

  const contrast = lookContrast(composer.fill, ground.base)

  const neutral = {
    fill: composer.fill,
    ink: composer.ink,
    // An unmeasurable pair keeps the hairline: a pill that may vanish is the worse failure.
    line: contrast === null || hairlineForRatio(contrast) ? inks.line : NO_FILL
  }

  return {
    radius: BUBBLE_RADII[tokens.radii.composer],
    tones: {
      neutral,
      subtle,
      accent: accent ? { fill: accent, ink: inkOnFill(accent), line: NO_FILL } : neutral
    }
  }
}

function chatChipStyle(look: ChatChipLook): LookCssProperties {
  const style: LookCssProperties = {}

  if (look.radius) {
    style['--look-chip-radius'] = look.radius
  }

  for (const [tone, colours] of Object.entries(look.tones)) {
    style[`--look-chip-${tone}-fill`] = colours.fill
    style[`--look-chip-${tone}-ink`] = colours.ink
    style[`--look-chip-${tone}-line`] = colours.line
  }

  return style
}

function directApp(snapshot: Pick<MatrixSnapshot, 'apps' | 'identity'>, room: MatrixRoom): AppDescriptor | undefined {
  if (!room.direct || room.membership !== 'join' || !snapshot.identity) {
    return undefined
  }

  const members =
    room.participants?.filter(member => member.membership === 'join' || member.membership === 'invite') ?? []

  return snapshot.apps?.apps.find(
    app =>
      app.bot &&
      members.some(member => member.userId === snapshot.identity!.userId) &&
      members.some(member => member.userId === app.bot!.user_id) &&
      members.every(member => member.userId === snapshot.identity!.userId || member.userId === app.bot!.user_id)
  )
}

export function availableLookPacks(snapshot: Pick<MatrixSnapshot, 'apps'>): LookPackPublished[] {
  const seen = new Set<string>()

  return [
    ...(snapshot.apps?.gallery ?? []),
    ...(snapshot.apps?.apps.flatMap(app => (app.look ? [app.look] : [])) ?? [])
  ]
    .filter(pack => Boolean(pack.chat?.background))
    .filter(pack => {
      if (seen.has(pack.pack_id)) {
        return false
      }

      seen.add(pack.pack_id)
      return true
    })
}

export function resolveConversationLook({
  snapshot,
  room,
  appearance,
  accountData = room.look ?? DEFAULT_LOOK_ROOM_ACCOUNT_DATA
}: ResolveConversationLookInput): ResolvedConversationLook {
  const identityApp = directApp(snapshot, room)
  const identityPack = identityApp?.look ?? null
  const offered = availableLookPacks(snapshot)

  let pack: LookPackPublished | null

  if (accountData.background.kind === 'none') {
    pack = null
  } else if (accountData.background.kind === 'pack') {
    const packId = accountData.background.pack_id
    pack = offered.find(candidate => candidate.pack_id === packId) ?? identityPack
  } else {
    pack = identityPack
  }

  if (!pack?.chat?.background) {
    pack = null
  }

  const ground = pack ? appearanceGround(pack, appearance) : null
  const tokens = appearanceChatTokens(identityPack, appearance)
  const accent = identityPack?.accent
    ? appearance === 'dark'
      ? (identityPack.accent.dark ?? identityPack.accent.light)
      : identityPack.accent.light
    : null

  const derived = pack ? appearanceDerived(pack, appearance) : undefined

  return {
    pack,
    ground,
    tone: ground?.tone,
    tokens,
    hasIdentityColors: Boolean(tokens || accent),
    style: {
      ...(ground ? groundStyle(ground, derived) : {}),
      ...(ground ? chatGlassStyle(ground.tone) : {}),
      ...identityStyle(tokens, accent),
      ...(ground ? chatChipStyle(chatChipLook({ tokens, ground, derived, accent })) : {})
    },
    selection: accountData
  }
}

export interface ResolvedStartCardLook {
  ground: LookPackGround | null
  tone?: LookPackGround['tone']
  style: LookCssProperties
}

export function resolveStartCardLook(
  pack: LookPackPublished | null | undefined,
  appearance: 'light' | 'dark'
): ResolvedStartCardLook {
  if (!pack) {
    return { ground: null, style: {} }
  }

  const ground = pack.start_card?.band ?? appearanceGround(pack, appearance)

  if (ground) {
    return {
      ground,
      tone: ground.tone,
      style: groundStyle(ground, appearanceDerived(pack, appearance))
    }
  }

  const accent = appearance === 'dark' ? (pack.accent?.dark ?? pack.accent?.light) : pack.accent?.light

  return {
    ground: null,
    style: accent ? { '--look-base': accent, '--look-scrim': accent, '--look-band-ink': '#FFFFFFFF' } : {}
  }
}
