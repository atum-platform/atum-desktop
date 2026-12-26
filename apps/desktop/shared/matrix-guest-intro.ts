/**
 * MSG-SLICE-4: Friend's Bot warm outbound intro & guest contacts contracts.
 *
 * Covers `GET/POST /api/matrix/v1/agents/[assistantId]/guests` and
 * `POST /api/matrix/v1/agents/[assistantId]/guests/intro`.
 */

import { z } from 'zod'

export const GUEST_MONTHLY_MICRO_USD_MIN = 1
export const GUEST_MONTHLY_MICRO_USD_MAX = 10_000_000
export const GUEST_MONTHLY_MICRO_USD_DEFAULT = 10_000_000
export const GUEST_INTRO_MESSAGE_MIN = 1
export const GUEST_INTRO_MESSAGE_MAX = 2000

const GUEST_INTRO_RAW_MAX_LENGTH = 4096
const GUEST_MXID_MAX_BYTES = 255
const GUEST_ROOM_MAX_BYTES = 255
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MXID_RE = /^@[^:\s,]{1,255}:[^\s,]{1,255}$/
const RESERVED_BOT_PREFIX_RE = /^@(?:agent|app)-/i
const ROOM_ID_RE = /^![^\s,]{1,255}:[^\s,]{1,255}$/
const EVENT_ID_RE = /^\$[^\s]{1,255}$/
const utf8Encoder = new TextEncoder()

/** Exact wire snake_case row shape returned by Postgres `to_jsonb(guest_contacts)`. */
export interface GuestContactRecord {
  id: string
  owner: string
  agent: string
  mxid: string
  room: string
  enabled: boolean
  monthly_micro_usd: number
  revision: number
  intro_event: string | null
  intro_sent_at: string | null
}

/** Normalized camelCase guest contact model exposed to renderer stores and UI. */
export interface MatrixGuestContact {
  id: string
  owner: string
  agent: string
  mxid: string
  room: string
  enabled: boolean
  monthlyMicroUsd: number
  revision: number
  introEvent: string | null
  introSentAt: string | null
}

export interface MatrixGuestIntroRequest {
  assistantId: string
  mxid: string
  monthlyMicroUsd: number
  introMessage: string
}

export interface MatrixGuestSetRequest {
  assistantId: string
  mxid: string
  room: string
  enabled: boolean
  monthlyMicroUsd: number
}

export type MatrixGuestIntroErrorCode =
  | 'invalid'
  | 'authentication'
  | 'denied'
  | 'invite_denied'
  | 'room_audience_invalid'
  | 'rate_limited'
  | 'disabled'
  | 'unavailable'

export type MatrixGuestListErrorCode = Exclude<
  MatrixGuestIntroErrorCode,
  'invite_denied' | 'room_audience_invalid'
>

export type MatrixGuestIntroResult =
  | { ok: true; contact: MatrixGuestContact; room: string; introEventId: string }
  | { ok: false; code: MatrixGuestIntroErrorCode; retryAfterSeconds?: number }

export type MatrixGuestListResult =
  | { ok: true; contacts: readonly MatrixGuestContact[] }
  | { ok: false; code: MatrixGuestListErrorCode; retryAfterSeconds?: number }

export type MatrixGuestSetResult =
  | { ok: true; contact: MatrixGuestContact }
  | { ok: false; code: MatrixGuestListErrorCode; retryAfterSeconds?: number }

export interface MatrixGuestIntroBridge {
  list(assistantId: string, identity?: { userId: string; deviceId: string }): Promise<MatrixGuestListResult>
  send(
    input: MatrixGuestIntroRequest,
    identity?: { userId: string; deviceId: string }
  ): Promise<MatrixGuestIntroResult>
  set(
    input: MatrixGuestSetRequest,
    identity?: { userId: string; deviceId: string }
  ): Promise<MatrixGuestSetResult>
}

function utf8ByteLength(value: string): number {
  return utf8Encoder.encode(value).length
}

const zUuid = z.string().regex(UUID_RE)
const zWireMxid = z.string().refine(v => utf8ByteLength(v) <= GUEST_MXID_MAX_BYTES && MXID_RE.test(v))
const zRoomId = z.string().refine(v => utf8ByteLength(v) <= GUEST_ROOM_MAX_BYTES && ROOM_ID_RE.test(v))
const zEventId = z.string().regex(EVENT_ID_RE)
const zMonthlyMicroUsd = z.number().int().min(GUEST_MONTHLY_MICRO_USD_MIN).max(GUEST_MONTHLY_MICRO_USD_MAX)
const zRevision = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)
const zNonBlankString = z.string().refine(v => v.trim().length > 0)

export function isValidGuestAssistantId(value: unknown): value is string {
  return zUuid.safeParse(value).success
}

export function isValidGuestRoomId(value: unknown): value is string {
  return zRoomId.safeParse(value).success
}

export function isValidGuestEventId(value: unknown): value is string {
  return zEventId.safeParse(value).success
}

/**
 * Validates a human guest MXID: well-formed Matrix ID, never `@agent-*` / `@app-*`,
 * and (when provided) never the owner's own MXID or the assistant's MXID.
 */
export function isValidGuestHumanMxid(
  value: unknown,
  options?: { ownerMxid?: string; agentMxid?: string }
): value is string {
  if (!zWireMxid.safeParse(value).success || RESERVED_BOT_PREFIX_RE.test(value as string)) {
    return false
  }

  const lower = (value as string).toLowerCase()

  if (options?.ownerMxid && lower === options.ownerMxid.toLowerCase()) {
    return false
  }

  if (options?.agentMxid && lower === options.agentMxid.toLowerCase()) {
    return false
  }

  return true
}

export function isValidGuestMonthlyMicroUsd(value: unknown): value is number {
  return zMonthlyMicroUsd.safeParse(value).success
}

export function isValidGuestIntroMessage(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > GUEST_INTRO_RAW_MAX_LENGTH) {
    return false
  }

  const trimmed = value.trim()

  return trimmed.length >= GUEST_INTRO_MESSAGE_MIN && trimmed.length <= GUEST_INTRO_MESSAGE_MAX
}

/** Read-only preview header matching the server's auto-prepended first line (`matrix-guests.ts:74`). */
export function formatGuestIntroServerPrefix(ownerDisplayName: string): string {
  const name = ownerDisplayName.trim()

  return name ? `I'm ${name}'s assistant.` : "I'm an assistant."
}

const GuestContactWireSchema = z
  .object({
    id: zUuid,
    owner: zUuid,
    agent: zUuid,
    mxid: zWireMxid,
    room: zRoomId,
    enabled: z.boolean(),
    monthly_micro_usd: zMonthlyMicroUsd,
    revision: zRevision,
    intro_event: zEventId.nullable().optional(),
    intro_sent_at: zNonBlankString.nullable().optional()
  })
  .superRefine((row, ctx) => {
    const introEvent = row.intro_event ?? null
    const introSentAt = row.intro_sent_at ?? null

    if ((introEvent === null) !== (introSentAt === null)) {
      ctx.addIssue({ code: 'custom', message: 'intro_event and intro_sent_at must both be set or both null' })
    }
  })

function hasExplicitUndefinedIntroField(value: unknown): boolean {
  return Boolean(
    value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      ((Object.hasOwn(value, 'intro_event') && (value as Record<string, unknown>).intro_event === undefined) ||
        (Object.hasOwn(value, 'intro_sent_at') && (value as Record<string, unknown>).intro_sent_at === undefined))
  )
}

/**
 * Decodes a wire snake_case `GuestContactRecord` into camelCase `MatrixGuestContact`.
 * Forward-compatible: ignores unknown additive keys from newer server releases.
 */
export function decodeGuestContactRecord(value: unknown): MatrixGuestContact | null {
  if (hasExplicitUndefinedIntroField(value)) {
    return null
  }

  const parsed = GuestContactWireSchema.safeParse(value)

  if (!parsed.success) {
    return null
  }

  const row = parsed.data

  return {
    id: row.id,
    owner: row.owner,
    agent: row.agent,
    mxid: row.mxid,
    room: row.room,
    enabled: row.enabled,
    monthlyMicroUsd: row.monthly_micro_usd,
    revision: row.revision,
    introEvent: row.intro_event ?? null,
    introSentAt: row.intro_sent_at ?? null
  }
}

const GuestListEnvelopeSchema = z.object({ contacts: z.array(z.unknown()) })
const GuestSetEnvelopeSchema = z.object({ contact: z.unknown() })
const GuestIntroEnvelopeSchema = z.object({ contact: z.unknown(), room: zRoomId, introEventId: zEventId })

export function decodeMatrixGuestListResponse(value: unknown): readonly MatrixGuestContact[] | null {
  const parsed = GuestListEnvelopeSchema.safeParse(value)

  if (!parsed.success) {
    return null
  }

  const decoded: MatrixGuestContact[] = []

  for (const item of parsed.data.contacts) {
    const contact = decodeGuestContactRecord(item)

    if (!contact) {
      return null
    }

    decoded.push(contact)
  }

  return decoded
}

export function decodeMatrixGuestSetResponse(value: unknown): MatrixGuestContact | null {
  const parsed = GuestSetEnvelopeSchema.safeParse(value)

  if (!parsed.success) {
    return null
  }

  return decodeGuestContactRecord(parsed.data.contact)
}

export function decodeMatrixGuestIntroResponse(
  value: unknown
): { contact: MatrixGuestContact; room: string; introEventId: string } | null {
  const parsed = GuestIntroEnvelopeSchema.safeParse(value)

  if (!parsed.success) {
    return null
  }

  const contact = decodeGuestContactRecord(parsed.data.contact)

  if (!contact) {
    return null
  }

  return {
    contact,
    room: parsed.data.room,
    introEventId: parsed.data.introEventId
  }
}
