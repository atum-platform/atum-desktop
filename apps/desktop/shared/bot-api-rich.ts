import * as z from 'zod'

/**
 * Reader for the additive `atum.bot-api/1.2` rich presentation block, a line-for-line mirror of
 * `parseBotApiRichRenderModel` in `@atum/protocol/bot-api` (`bot-api-rich.ts`, Reader Rules
 * R1–R7) and checked against its shared conformance vectors. The frozen `io.atum.bot_api/1`
 * block stays authoritative: this only ever adds presentation to a message that already passed
 * the v1 reader, and any failure here leaves that v1 message exactly as it was.
 *
 * App-agnostic by construction: no app slug, name or route is known here. The app a route button
 * opens is always the catalog app whose official bot sent the message.
 */
export const BOT_API_MATRIX_RICH_KEY = 'io.atum.bot_api.rich' as const
export const BOT_API_MATRIX_RICH_VERSION = 'io.atum.bot_api.rich/1' as const

export const BOT_API_RICH_MAX_CARDS = 6
export const BOT_API_RICH_MAX_CARD_FIELDS = 6
export const BOT_API_RICH_MAX_CARD_BUTTONS = 3
export const BOT_API_RICH_MAX_TEXT_HTML_UTF16 = 16_384
export const BOT_API_RICH_MAX_REQUIRES = 8

/**
 * Rich-block `requires` feature for formatted text that uses Matrix HTML outside the frozen
 * Telegram subset (atum-platform `spec/bot-api/v1.4` A1; `@atum/protocol/bot-api`
 * `BOT_API_RICH_FEATURE_HTML_FULL`). Readers without it discard the rich block (R3).
 */
export const BOT_API_RICH_FEATURE_HTML_FULL = 'html_full' as const

/**
 * Optional features this client renders (R3); any other declared `requires` drops the rich block.
 * `html_full`: every A1 tag and attribute renders through the typed Matrix HTML reader
 * (src/matrix/rich-text/matrix-html.ts), with per-element degradation. `link_preview_default`
 * is a Shell-side choice that arrives as an ordinary `link_preview`, so it is not a reader feature.
 */
export const BOT_API_RICH_SUPPORTED_FEATURES: ReadonlySet<string> = new Set([BOT_API_RICH_FEATURE_HTML_FULL])

const START_PARAM = /^[A-Za-z0-9_-]{1,64}$/u

const uuidSchema = z.string().uuid()
const positiveSafeIntSchema = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
const routeIdSchema = z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/u)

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
const utf16Max = (maximum: number) => (value: string) => value.length <= maximum

const singleLine = (maxUtf16: number) =>
  z
    .string()
    .min(1)
    .refine(utf16Max(maxUtf16), 'too long')
    .refine(isValidUnicode, 'invalid unicode')
    .refine(value => !hasControlChar(value), 'control characters not allowed')

const richHtmlSchema = z
  .string()
  .min(1)
  .refine(utf16Max(BOT_API_RICH_MAX_TEXT_HTML_UTF16), 'too long')
  .refine(isValidUnicode, 'invalid unicode')

const isSafeButtonUrl = (value: string): boolean => {
  try {
    const url = new URL(value)

    return url.protocol === 'https:' && !url.username && !url.password
  } catch {
    return false
  }
}

const richButtonUrlSchema = z.string().url().refine(isSafeButtonUrl, 'must be https URL without credentials')
const startParamSchema = z.string().regex(START_PARAM)
const cardIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/u)
const featureNameSchema = z.string().regex(/^[a-z][a-z0-9_.-]{0,31}$/u)
const badgeToneSchema = z.enum(['neutral', 'positive', 'warning', 'critical'])
const layoutSchema = z.enum(['stack', 'carousel'])
const notifySchema = z.enum(['default', 'silent'])

const buttonSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('url'),
    label: z.string().min(1).refine(utf16Max(64), 'too long'),
    url: richButtonUrlSchema
  }),
  z.strictObject({
    kind: z.literal('route'),
    label: singleLine(64),
    route_id: routeIdSchema,
    start_param: startParamSchema.optional(),
    url: richButtonUrlSchema
  }),
  z.strictObject({ kind: z.literal('reply'), label: singleLine(64), text: singleLine(256) })
])

const actionSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('url'), url: richButtonUrlSchema }),
  z.strictObject({
    kind: z.literal('route'),
    route_id: routeIdSchema,
    start_param: startParamSchema.optional(),
    url: richButtonUrlSchema
  })
])

const cardFieldSchema = z.strictObject({
  label: singleLine(40),
  value: singleLine(120)
})

const cardSchema = z.strictObject({
  kind: z.literal('card'),
  id: cardIdSchema.optional(),
  eyebrow: singleLine(40).optional(),
  title: singleLine(120),
  subtitle: singleLine(240).optional(),
  fields: z.array(cardFieldSchema).min(1).max(BOT_API_RICH_MAX_CARD_FIELDS).optional(),
  badge: z.strictObject({ text: singleLine(24), tone: badgeToneSchema }).optional(),
  footer: singleLine(120).optional(),
  action: actionSchema.optional(),
  buttons: z.array(buttonSchema).min(1).max(BOT_API_RICH_MAX_CARD_BUTTONS).optional()
})

const linkPreviewSchema = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('off') }),
  z.strictObject({ mode: z.literal('url'), url: richButtonUrlSchema })
])

/** Top level is non-strict so unknown additive keys are ignored (R4). */
const matrixRichSchema = z
  .object({
    version: z.literal(BOT_API_MATRIX_RICH_VERSION),
    requires: z.array(featureNameSchema).max(BOT_API_RICH_MAX_REQUIRES).optional(),
    text_html: richHtmlSchema.optional(),
    keyboard: z.array(z.array(buttonSchema).min(1).max(4)).min(1).max(8).optional(),
    cards: z.array(cardSchema).min(1).max(BOT_API_RICH_MAX_CARDS).optional(),
    layout: layoutSchema.optional(),
    notify: notifySchema.optional(),
    push_preview: singleLine(160).optional(),
    link_preview: linkPreviewSchema.optional(),
    bot_id: uuidSchema,
    public_message_id: positiveSafeIntSchema
  })
  .superRefine((value, ctx) => {
    if (value.layout !== undefined && (!value.cards || value.cards.length === 0)) {
      ctx.addIssue({ code: 'custom', path: ['layout'], message: 'layout requires cards' })
    }
  })

export type BotApiRichButton = z.infer<typeof buttonSchema>
export type BotApiRichAction = z.infer<typeof actionSchema>
export type BotApiRichCard = z.infer<typeof cardSchema>
export type BotApiRichLinkPreview = z.infer<typeof linkPreviewSchema>
export type BotApiRichBadgeTone = z.infer<typeof badgeToneSchema>

export interface BotApiRichV1Authorization {
  botId: string
  publicMessageId: number
}

/** The golden render model every Atum client derives from one rich block (R7). */
export interface BotApiRichRenderModel {
  text: { kind: 'html'; html: string } | { kind: 'plain'; body: string }
  cards: BotApiRichCard[]
  layout: 'stack' | 'carousel' | null
  keyboard: BotApiRichButton[][]
  notify: 'default' | 'silent'
  pushPreview: string | null
  linkPreview: BotApiRichLinkPreview
}

const KNOWN_BUTTON_KINDS = new Set(['url', 'route', 'reply'])
const KNOWN_ACTION_KINDS = new Set(['url', 'route'])
const LOWERCASE_KIND_TOKEN = /^[a-z][a-z0-9_-]{0,31}$/u

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/** R5: an unknown lowercase button `kind` becomes a `url` button when its label and URL are valid,
 * else it is dropped. Known kinds pass through so R6 rejects a malformed known shape. */
function degradeButton(raw: unknown): { keep: boolean; value?: unknown } {
  if (!isRecord(raw)) {
    return { keep: true, value: raw }
  }

  const kind = raw.kind

  if (typeof kind !== 'string' || KNOWN_BUTTON_KINDS.has(kind) || !LOWERCASE_KIND_TOKEN.test(kind)) {
    return { keep: true, value: raw }
  }

  const label = singleLine(64).safeParse(raw.label)
  const url = richButtonUrlSchema.safeParse(raw.url)

  return label.success && url.success
    ? { keep: true, value: { kind: 'url', label: label.data, url: url.data } }
    : { keep: false }
}

function degradeAction(raw: unknown): { keep: boolean; value?: unknown } {
  if (raw === undefined) {
    return { keep: false }
  }

  if (!isRecord(raw)) {
    return { keep: true, value: raw }
  }

  const kind = raw.kind

  if (typeof kind !== 'string' || KNOWN_ACTION_KINDS.has(kind) || !LOWERCASE_KIND_TOKEN.test(kind)) {
    return { keep: true, value: raw }
  }

  const url = richButtonUrlSchema.safeParse(raw.url)

  return url.success ? { keep: true, value: { kind: 'url', url: url.data } } : { keep: false }
}

function degradeKeyboard(raw: unknown): unknown {
  if (!Array.isArray(raw) || raw.length === 0) {
    return raw
  }

  const rows: unknown[][] = []

  for (const rawRow of raw) {
    if (!Array.isArray(rawRow) || rawRow.length === 0) {
      return raw
    }

    const row: unknown[] = []

    for (const rawButton of rawRow) {
      const degraded = degradeButton(rawButton)

      if (degraded.keep) {
        row.push(degraded.value)
      }
    }

    if (row.length > 0) {
      rows.push(row)
    }
  }

  return rows.length > 0 ? rows : undefined
}

function degradeCards(raw: unknown): unknown {
  if (!Array.isArray(raw) || raw.length === 0) {
    return raw
  }

  const cards: unknown[] = []

  for (const rawCard of raw) {
    if (!isRecord(rawCard)) {
      return raw
    }

    const kind = rawCard.kind

    if (typeof kind === 'string' && kind !== 'card' && LOWERCASE_KIND_TOKEN.test(kind)) {
      continue
    }

    const nextCard: Record<string, unknown> = { ...rawCard }

    if ('action' in nextCard) {
      const degradedAction = degradeAction(nextCard.action)

      if (degradedAction.keep) {
        nextCard.action = degradedAction.value
      } else {
        delete nextCard.action
      }
    }

    if ('buttons' in nextCard) {
      if (!Array.isArray(nextCard.buttons) || nextCard.buttons.length === 0) {
        return raw
      }

      const nextButtons: unknown[] = []

      for (const rawButton of nextCard.buttons) {
        const degraded = degradeButton(rawButton)

        if (degraded.keep) {
          nextButtons.push(degraded.value)
        }
      }

      if (nextButtons.length > 0) {
        nextCard.buttons = nextButtons
      } else {
        delete nextCard.buttons
      }
    }

    cards.push(nextCard)
  }

  return cards.length > 0 ? cards : undefined
}

/**
 * R1–R7 over one event's content. Returns `null` whenever the rich block is absent, unbound to the
 * v1 authorization, requires an unsupported feature or fails strict validation; the caller then
 * renders the frozen v1 message unchanged.
 */
export function parseBotApiRichRenderModel(
  eventContent: Record<string, unknown>,
  v1Auth: BotApiRichV1Authorization,
  options?: { supportedFeatures?: ReadonlySet<string> }
): BotApiRichRenderModel | null {
  const rawRich = eventContent[BOT_API_MATRIX_RICH_KEY]

  if (!isRecord(rawRich)) {
    return null
  }

  // R1 & R2: a valid v1 authorization, and the rich block bound to exactly it.
  const body = typeof eventContent.body === 'string' ? eventContent.body : null

  if (
    !body ||
    !uuidSchema.safeParse(v1Auth.botId).success ||
    !positiveSafeIntSchema.safeParse(v1Auth.publicMessageId).success
  ) {
    return null
  }

  if (rawRich.version !== BOT_API_MATRIX_RICH_VERSION) {
    return null
  }

  if (typeof rawRich.bot_id !== 'string' || rawRich.bot_id.toLowerCase() !== v1Auth.botId.toLowerCase()) {
    return null
  }

  if (rawRich.public_message_id !== v1Auth.publicMessageId) {
    return null
  }

  // R3: every required feature must be one this client renders.
  const supported = options?.supportedFeatures ?? BOT_API_RICH_SUPPORTED_FEATURES

  if (rawRich.requires !== undefined) {
    const parsedRequires = z.array(featureNameSchema).max(BOT_API_RICH_MAX_REQUIRES).safeParse(rawRich.requires)

    if (!parsedRequires.success || parsedRequires.data.some(feature => !supported.has(feature))) {
      return null
    }
  }

  // R4 & R5: unknown top-level keys are ignored; unknown element kinds degrade alone.
  const candidate: Record<string, unknown> = {
    version: rawRich.version,
    bot_id: rawRich.bot_id.toLowerCase(),
    public_message_id: rawRich.public_message_id
  }

  for (const key of ['requires', 'text_html', 'notify', 'push_preview', 'link_preview'] as const) {
    if (rawRich[key] !== undefined) {
      candidate[key] = rawRich[key]
    }
  }

  if (rawRich.keyboard !== undefined) {
    const keyboard = degradeKeyboard(rawRich.keyboard)

    if (keyboard !== undefined) {
      candidate.keyboard = keyboard
    }
  }

  if (rawRich.cards !== undefined) {
    const cards = degradeCards(rawRich.cards)

    if (cards !== undefined) {
      candidate.cards = cards

      if (rawRich.layout !== undefined) {
        candidate.layout = rawRich.layout
      }
    }
  } else if (rawRich.layout !== undefined) {
    candidate.layout = rawRich.layout
  }

  // R6: strict validation of every known shape.
  const parsed = matrixRichSchema.safeParse(candidate)

  if (!parsed.success) {
    return null
  }

  const rich = parsed.data
  // R7: clean `text_html` when present, else the plain body; never the v1 formatted_body tail.
  const cards = rich.cards ?? []
  const layout = cards.length === 0 ? null : (rich.layout ?? (cards.length > 1 ? 'carousel' : 'stack'))

  return {
    text: rich.text_html !== undefined ? { kind: 'html', html: rich.text_html } : { kind: 'plain', body },
    cards,
    layout,
    keyboard: rich.keyboard ?? [],
    notify: rich.notify ?? 'default',
    pushPreview: rich.push_preview ?? null,
    linkPreview: rich.link_preview ?? { mode: 'off' }
  }
}

/** R1 for edits: a replacement's presentation lives only in its `m.new_content`. */
export function botApiRichEventContent(content: unknown): Record<string, unknown> | null {
  if (!isRecord(content)) {
    return null
  }

  const relation = content['m.relates_to']

  if (isRecord(relation) && relation.rel_type === 'm.replace') {
    return isRecord(content['m.new_content']) ? content['m.new_content'] : null
  }

  return content
}

/** A route's `start_param`, re-checked wherever it is about to leave this process. */
export function isBotApiStartParam(value: unknown): value is string {
  return typeof value === 'string' && START_PARAM.test(value)
}
