/** `atum.pet-chat/1` (spec/pet-chat/v1, pinned bda64f81). One pet, one short chat
 * turn. The pet is a companion, never an assistant: the request carries only its
 * own ref, a message id, the owner's text and the locale. */
import { z } from 'zod'

/** Local closed-object guard so `atum-pet-chat.ts` stays self-contained inside the pet
 * overlay renderer allowlist (`matrix-pet-composition.mjs`). */
function strictWireObject<T extends z.ZodRawShape>(shape: T) {
  const keys = Object.keys(shape)

  return z
    .custom<Record<string, unknown>>(
      value =>
        value !== null &&
        typeof value === 'object' &&
        !Array.isArray(value) &&
        !Object.hasOwn(value, '__proto__') &&
        keys.every(key => !(key in value) || Object.hasOwn(value, key))
    )
    .pipe(z.strictObject(shape))
}

export const ATUM_PET_CHAT_LOCALES = ['vi', 'en', 'ja', 'zh', 'zh-hant'] as const
export const ATUM_PET_CHAT_BUNDLED_SLUGS = ['gigi', 'cookie', 'mochi', 'bailey'] as const
export const ATUM_PET_CHAT_MESSAGE_MAX = 500
export const ATUM_PET_CHAT_REPLY_MAX = 240
export const ATUM_PET_CHAT_TURNS_MAX = 8
export const ATUM_PET_CHAT_DAILY_CAP = 200
export const ATUM_PET_CHAT_PERSONALITY_MAX = 4000
export const ATUM_PET_CHAT_MEMORY_MAX = 600

export type AtumPetChatLocale = (typeof ATUM_PET_CHAT_LOCALES)[number]
export type AtumPetChatBundledSlug = (typeof ATUM_PET_CHAT_BUNDLED_SLUGS)[number]

export type AtumPetChatRef = { kind: 'bundled'; slug: AtumPetChatBundledSlug } | { kind: 'personal'; pet_id: string }

export interface AtumPetChatRequest {
  ref: AtumPetChatRef
  message_id: string
  message: string
  locale: AtumPetChatLocale
}

export interface AtumPetChatHistoryRequest {
  ref: AtumPetChatRef
}

export interface AtumPetChatTurn {
  role: 'user' | 'pet'
  text: string
  at: string
}

export type AtumPetChatAction =
  | { action: 'sit' | 'lounge' | 'sleep' | 'jump' | 'wave' }
  | { action: 'go'; place: 'center' }

export interface AtumPetChatReply {
  v: 1
  reply: string
  action: AtumPetChatAction | null
  recent: AtumPetChatTurn[]
  messages_today: number
  daily_cap: typeof ATUM_PET_CHAT_DAILY_CAP
}

export interface AtumPetChatHistory {
  v: 1
  pet_key: string
  display_name: string
  personality: string
  memory_summary: string
  recent: AtumPetChatTurn[]
  messages_today: number
  daily_cap: typeof ATUM_PET_CHAT_DAILY_CAP
}

export type AtumPetChatErrorCode =
  | 'invalid_request'
  | 'not_found'
  | 'insufficient_protons'
  | 'forbidden'
  | 'rate_limited'
  | 'temporarily_unavailable'

export type AtumPetChatResult = { ok: true; reply: AtumPetChatReply } | { ok: false; code: AtumPetChatErrorCode }

export type AtumPetChatHistoryResult =
  | { ok: true; history: AtumPetChatHistory }
  | { ok: false; code: AtumPetChatErrorCode }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu

const PET_KEY =
  /^(?:bundled:(?:gigi|cookie|mochi|bailey)|personal:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/u

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:[.]\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/u

const ERROR_CODES = [
  'invalid_request',
  'not_found',
  'insufficient_protons',
  'forbidden',
  'rate_limited',
  'temporarily_unavailable'
] as const satisfies readonly AtumPetChatErrorCode[]

const zUuid = z.string().regex(UUID)
const zLocale = z.enum(ATUM_PET_CHAT_LOCALES)
const zTimestamp = z.string().regex(TIMESTAMP).refine(s => Number.isFinite(Date.parse(s)))
const zCount = z.number().int().min(0).max(ATUM_PET_CHAT_DAILY_CAP)
const zDailyCap = z.literal(ATUM_PET_CHAT_DAILY_CAP)

const zCpString = (min: number, max: number) =>
  z.string().refine(s => {
    const len = [...s].length

    return len >= min && len <= max
  })

const PetChatRefSchema = z.union([
  strictWireObject({ kind: z.literal('bundled'), slug: z.enum(ATUM_PET_CHAT_BUNDLED_SLUGS) }),
  strictWireObject({ kind: z.literal('personal'), pet_id: zUuid })
])

const PetChatRequestSchema = strictWireObject({
  ref: PetChatRefSchema,
  message_id: zUuid,
  message: zCpString(1, ATUM_PET_CHAT_MESSAGE_MAX),
  locale: zLocale
})

const PetChatHistoryRequestSchema = strictWireObject({
  ref: PetChatRefSchema
})

const PetChatTurnSchema = z.union([
  strictWireObject({
    role: z.literal('user'),
    text: zCpString(1, ATUM_PET_CHAT_MESSAGE_MAX),
    at: zTimestamp
  }),
  strictWireObject({
    role: z.literal('pet'),
    text: zCpString(1, ATUM_PET_CHAT_REPLY_MAX),
    at: zTimestamp
  })
])

const PetChatTurnsSchema = z.array(PetChatTurnSchema).max(ATUM_PET_CHAT_TURNS_MAX)

const PetChatActionSchema = z
  .union([
    strictWireObject({ action: z.enum(['sit', 'lounge', 'sleep', 'jump', 'wave']) }),
    strictWireObject({ action: z.literal('go'), place: z.literal('center') })
  ])
  .nullable()

const PetChatReplySchema = z.object({
  v: z.literal(1),
  reply: zCpString(1, ATUM_PET_CHAT_REPLY_MAX),
  action: PetChatActionSchema,
  recent: PetChatTurnsSchema,
  messages_today: zCount,
  daily_cap: zDailyCap
})

const PetChatHistorySchema = z.object({
  v: z.literal(1),
  pet_key: z.string().regex(PET_KEY),
  display_name: zCpString(1, 400),
  personality: zCpString(0, ATUM_PET_CHAT_PERSONALITY_MAX),
  memory_summary: zCpString(0, ATUM_PET_CHAT_MEMORY_MAX),
  recent: PetChatTurnsSchema,
  messages_today: zCount,
  daily_cap: zDailyCap
})

const ErrorCodeSchema = z.enum(ERROR_CODES)
const ErrorEnvelopeSchema = z.object({ error: z.object({ code: ErrorCodeSchema }) })

function parseOrThrow<T>(schema: z.ZodType, value: unknown): T {
  const parsed = schema.safeParse(value)

  if (!parsed.success) {
    throw new Error('invalid_pet_chat')
  }

  return parsed.data as T
}

export function parseAtumPetChatRef(value: unknown): AtumPetChatRef {
  return parseOrThrow<AtumPetChatRef>(PetChatRefSchema, value)
}

export function atumPetChatRefKey(ref: AtumPetChatRef): string {
  return ref.kind === 'bundled' ? `bundled:${ref.slug}` : `personal:${ref.pet_id}`
}

export function parseAtumPetChatRequest(value: unknown): AtumPetChatRequest {
  return parseOrThrow<AtumPetChatRequest>(PetChatRequestSchema, value)
}

export function parseAtumPetChatHistoryRequest(value: unknown): AtumPetChatHistoryRequest {
  return parseOrThrow<AtumPetChatHistoryRequest>(PetChatHistoryRequestSchema, value)
}

export function parseAtumPetChatTurn(value: unknown): AtumPetChatTurn {
  return parseOrThrow<AtumPetChatTurn>(PetChatTurnSchema, value)
}

export function parseAtumPetChatTurns(value: unknown): AtumPetChatTurn[] {
  return parseOrThrow<AtumPetChatTurn[]>(PetChatTurnsSchema, value)
}

export function parseAtumPetChatAction(value: unknown): AtumPetChatAction | null {
  return parseOrThrow<AtumPetChatAction | null>(PetChatActionSchema, value)
}

export function parseAtumPetChatReply(value: unknown): AtumPetChatReply {
  return parseOrThrow<AtumPetChatReply>(PetChatReplySchema, value)
}

export function parseAtumPetChatHistory(value: unknown): AtumPetChatHistory {
  return parseOrThrow<AtumPetChatHistory>(PetChatHistorySchema, value)
}

export function parseAtumPetChatError(value: unknown): AtumPetChatErrorCode {
  return parseOrThrow<{ error: { code: AtumPetChatErrorCode } }>(ErrorEnvelopeSchema, value).error.code
}

export function isAtumPetChatErrorCode(value: unknown): value is AtumPetChatErrorCode {
  return ErrorCodeSchema.safeParse(value).success
}
