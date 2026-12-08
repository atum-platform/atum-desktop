import { z } from 'zod'

import glyphs from './app-panel-glyphs.json'
import type { AppManifestRoute } from './app-view/protocol'

/**
 * Reader for the additive `atum.bot-api/1.3` composer nudge chips (`atum.chat-chips/1`), a
 * line-for-line mirror of the native read/dismiss and static `starter_chips` schemas in
 * `@atum/protocol` (`packages/protocol/src/bot-api-chips.ts`, atum-platform c853a3aed), checked
 * against its shared conformance vectors (`fixtures/bot-api-chips-v1.json`).
 *
 * Authority lives in authenticated, revisioned Shell state, never in Matrix room state. App-agnostic
 * by construction: no app slug, name, route or per-app schema is known here.
 */
export const BOT_API_CHIPS_SPEC_LEVEL = 'atum.bot-api/1.3' as const
export const APP_CHIPS_NEGOTIATION_HEADER = 'Atum-App-Chips-Profile' as const
export const APP_CHIPS_NEGOTIATION_VALUE = 'atum.chat-chips/1' as const
export const APP_BOT_CHAT_CHIPS_PROFILE = 'atum.chat-chips/1' as const

export const BOT_API_CHIPS_MAX_COUNT = 4
export const BOT_API_CHIPS_MAX_LABEL_UTF16 = 40

const isValidUnicode = (value: string): boolean => {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)

    if (code >= 0xd800 && code <= 0xdbff) {
      const low = value.charCodeAt(++i)

      if (!(low >= 0xdc00 && low <= 0xdfff)) {
        return false
      }
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return false
    }
  }

  return true
}

// eslint-disable-next-line no-control-regex
const hasControlChar = (value: string): boolean => /[\u0000-\u001f\u007f]/u.test(value)

/** Lengths are UTF-16 code units, as the platform counts them. */
const singleLine = (maxUtf16: number) =>
  z
    .string()
    .min(1)
    .refine(value => value.length <= maxUtf16, 'too long')
    .refine(isValidUnicode, 'invalid unicode')
    .refine(value => !hasControlChar(value), 'control characters not allowed')

const isSafeUrl = (value: string): boolean => {
  try {
    const url = new URL(value)

    return url.protocol === 'https:' && !url.username && !url.password
  } catch {
    return false
  }
}

const nonNegativeSafeInt = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
const positiveSafeInt = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
const urlSchema = z.string().url().refine(isSafeUrl, 'must be https URL without credentials')
const routeIdSchema = z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/u)
const startParamSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/u)
const chipIdSchema = z.string().regex(/^[A-Za-z0-9_:.~-]{1,64}$/u)
const instanceIdSchema = z.string().regex(/^chip_[A-Za-z0-9_-]{16,96}$/u)
const toneSchema = z.enum(['neutral', 'accent', 'subtle'])
const iconSchema = z.string().refine(value => glyphs.names.includes(value), 'unknown glyph')

const nativeChipBase = {
  instance_id: instanceIdSchema,
  id: chipIdSchema,
  label: singleLine(BOT_API_CHIPS_MAX_LABEL_UTF16),
  tone: toneSchema,
  icon: iconSchema.optional(),
  expires_at: positiveSafeInt,
  dismissible: z.boolean()
}

const nativeChipSchema = z.discriminatedUnion('kind', [
  z.strictObject({ ...nativeChipBase, kind: z.literal('reply'), text: singleLine(256) }),
  z.strictObject({
    ...nativeChipBase,
    kind: z.literal('route'),
    route_id: routeIdSchema,
    start_param: startParamSchema.optional(),
    url: urlSchema.optional()
  }),
  z.strictObject({ ...nativeChipBase, kind: z.literal('url'), url: urlSchema })
])

const chipsResponseSchema = z
  .strictObject({
    profile: z.literal(APP_BOT_CHAT_CHIPS_PROFILE),
    revision: nonNegativeSafeInt,
    cleared: z.boolean(),
    chips: z.array(nativeChipSchema).max(BOT_API_CHIPS_MAX_COUNT)
  })
  .superRefine((value, ctx) => {
    const ids = new Set<string>()
    const instances = new Set<string>()

    value.chips.forEach((chip, index) => {
      if (ids.has(chip.id)) {
        ctx.addIssue({ code: 'custom', path: ['chips', index, 'id'], message: 'duplicate chip id' })
      }

      if (instances.has(chip.instance_id)) {
        ctx.addIssue({ code: 'custom', path: ['chips', index, 'instance_id'], message: 'duplicate instance_id' })
      }

      ids.add(chip.id)
      instances.add(chip.instance_id)
    })
  })

const dismissResponseSchema = z.strictObject({
  profile: z.literal(APP_BOT_CHAT_CHIPS_PROFILE),
  revision: nonNegativeSafeInt,
  dismissed: z.boolean(),
  duplicate: z.boolean().optional()
})

const localizedLabelSchema = z.strictObject({
  vi: singleLine(BOT_API_CHIPS_MAX_LABEL_UTF16),
  en: singleLine(BOT_API_CHIPS_MAX_LABEL_UTF16)
})

const starterChipSchema = z.strictObject({
  id: chipIdSchema,
  label: localizedLabelSchema,
  tone: toneSchema.optional(),
  icon: iconSchema.optional(),
  action: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('reply'), text: z.strictObject({ vi: singleLine(256), en: singleLine(256) }) }),
    z.strictObject({ kind: z.literal('route'), route_id: routeIdSchema })
  ])
})

const starterChipsSchema = z
  .array(starterChipSchema)
  .min(1)
  .max(BOT_API_CHIPS_MAX_COUNT)
  .refine(chips => new Set(chips.map(chip => chip.id)).size === chips.length, 'starter chip ids must be unique')

export type BotApiChipTone = z.infer<typeof toneSchema>
export type BotApiNativeChatChip = z.infer<typeof nativeChipSchema>
export type AppBotChatChipsResponse = z.infer<typeof chipsResponseSchema>
export type AppBotChatChipsDismissResponse = z.infer<typeof dismissResponseSchema>
export type AppStarterChip = z.infer<typeof starterChipSchema>

/** The dismiss outcome main hands the window: never a raw Shell body. */
export type AppBotChatChipsDismissResult =
  | { kind: 'dismissed'; revision: number }
  | { kind: 'not_dismissed'; revision: number }
  | { kind: 'revision_mismatch'; revision: number | null }

/** A strict read of `GET /apps/{slug}/bot/chips`; null for anything else. */
export function parseAppBotChatChipsResponse(value: unknown): AppBotChatChipsResponse | null {
  const parsed = chipsResponseSchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

/** A strict read of `POST /apps/{slug}/bot/chips/dismiss`; null for anything else. */
export function parseAppBotChatChipsDismissResponse(value: unknown): AppBotChatChipsDismissResponse | null {
  const parsed = dismissResponseSchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

/**
 * Optional `manifest.starter_chips`: presentation that can never invalidate the manifest. Absent
 * or malformed is null; a route chip whose route this manifest does not declare for the menu or the
 * composer is dropped alone.
 */
export function decodeAppStarterChips(
  value: unknown,
  routes: readonly Pick<AppManifestRoute, 'id' | 'placements'>[]
): AppStarterChip[] | null {
  if (value === undefined || value === null) {
    return null
  }

  const parsed = starterChipsSchema.safeParse(value)

  if (!parsed.success) {
    return null
  }

  const chips = parsed.data.filter(
    chip =>
      chip.action.kind !== 'route' ||
      routes.some(
        route =>
          route.id === (chip.action as { route_id: string }).route_id &&
          (route.placements.includes('menu') || route.placements.includes('composer'))
      )
  )

  return chips.length > 0 ? chips : null
}

/** Desktop's half of `filterEffectiveChatChips`: unexpired chips only, at most four. */
export function effectiveChatChips(chips: readonly BotApiNativeChatChip[], nowMs: number): BotApiNativeChatChip[] {
  return chips.filter(chip => chip.expires_at > nowMs).slice(0, BOT_API_CHIPS_MAX_COUNT)
}

/** Main re-checks the dismiss input before it leaves the process. */
export function isAppBotChipInstanceId(value: unknown): value is string {
  return typeof value === 'string' && /^chip_[A-Za-z0-9_-]{16,96}$/u.test(value)
}
