/**
 * MSG-SLICE-4: Friend's Bot warm outbound intro & guest contacts contracts.
 *
 * Covers `GET/POST /api/matrix/v1/agents/[assistantId]/guests` and
 * `POST /api/matrix/v1/agents/[assistantId]/guests/intro`.
 */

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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasRequiredKeys(value: Record<string, unknown>, required: readonly string[]): boolean {
  return required.every(key => Object.hasOwn(value, key))
}

export function isValidGuestAssistantId(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value)
}

export function isValidGuestRoomId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    utf8ByteLength(value) <= GUEST_ROOM_MAX_BYTES &&
    ROOM_ID_RE.test(value)
  )
}

export function isValidGuestEventId(value: unknown): value is string {
  return typeof value === 'string' && EVENT_ID_RE.test(value)
}

/**
 * Validates a human guest MXID: well-formed Matrix ID, never `@agent-*` / `@app-*`,
 * and (when provided) never the owner's own MXID or the assistant's MXID.
 */
export function isValidGuestHumanMxid(
  value: unknown,
  options?: { ownerMxid?: string; agentMxid?: string }
): value is string {
  if (
    typeof value !== 'string' ||
    utf8ByteLength(value) > GUEST_MXID_MAX_BYTES ||
    !MXID_RE.test(value) ||
    RESERVED_BOT_PREFIX_RE.test(value)
  ) {
    return false
  }

  const lower = value.toLowerCase()

  if (options?.ownerMxid && lower === options.ownerMxid.toLowerCase()) {
    return false
  }

  if (options?.agentMxid && lower === options.agentMxid.toLowerCase()) {
    return false
  }

  return true
}

export function isValidGuestMonthlyMicroUsd(value: unknown): value is number {
  return (
    Number.isSafeInteger(value) &&
    (value as number) >= GUEST_MONTHLY_MICRO_USD_MIN &&
    (value as number) <= GUEST_MONTHLY_MICRO_USD_MAX
  )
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

/**
 * Decodes a wire snake_case `GuestContactRecord` into camelCase `MatrixGuestContact`.
 * Forward-compatible: ignores unknown additive keys from newer server releases.
 */
export function decodeGuestContactRecord(value: unknown): MatrixGuestContact | null {
  if (
    !isPlainObject(value) ||
    !hasRequiredKeys(value, [
      'id',
      'owner',
      'agent',
      'mxid',
      'room',
      'enabled',
      'monthly_micro_usd',
      'revision'
    ])
  ) {
    return null
  }

  const introEventRaw = Object.hasOwn(value, 'intro_event') ? value.intro_event : null
  const introSentAtRaw = Object.hasOwn(value, 'intro_sent_at') ? value.intro_sent_at : null

  const introEvent =
    introEventRaw === null ? null : isValidGuestEventId(introEventRaw) ? introEventRaw : undefined

  const introSentAt =
    introSentAtRaw === null
      ? null
      : typeof introSentAtRaw === 'string' && introSentAtRaw.trim().length > 0
        ? introSentAtRaw
        : undefined

  if (
    !isValidGuestAssistantId(value.id) ||
    !isValidGuestAssistantId(value.owner) ||
    !isValidGuestAssistantId(value.agent) ||
    typeof value.mxid !== 'string' ||
    utf8ByteLength(value.mxid) > GUEST_MXID_MAX_BYTES ||
    !MXID_RE.test(value.mxid) ||
    !isValidGuestRoomId(value.room) ||
    typeof value.enabled !== 'boolean' ||
    !isValidGuestMonthlyMicroUsd(value.monthly_micro_usd) ||
    !Number.isSafeInteger(value.revision) ||
    (value.revision as number) < 1 ||
    introEvent === undefined ||
    introSentAt === undefined ||
    (introEvent === null) !== (introSentAt === null)
  ) {
    return null
  }

  return {
    id: value.id,
    owner: value.owner,
    agent: value.agent,
    mxid: value.mxid,
    room: value.room,
    enabled: value.enabled,
    monthlyMicroUsd: value.monthly_micro_usd,
    revision: value.revision as number,
    introEvent,
    introSentAt
  }
}

export function decodeMatrixGuestListResponse(value: unknown): readonly MatrixGuestContact[] | null {
  if (!isPlainObject(value) || !hasRequiredKeys(value, ['contacts']) || !Array.isArray(value.contacts)) {
    return null
  }

  const decoded: MatrixGuestContact[] = []

  for (const item of value.contacts) {
    const contact = decodeGuestContactRecord(item)

    if (!contact) {
      return null
    }

    decoded.push(contact)
  }

  return decoded
}

export function decodeMatrixGuestSetResponse(value: unknown): MatrixGuestContact | null {
  if (!isPlainObject(value) || !hasRequiredKeys(value, ['contact'])) {
    return null
  }

  return decodeGuestContactRecord(value.contact)
}

export function decodeMatrixGuestIntroResponse(
  value: unknown
): { contact: MatrixGuestContact; room: string; introEventId: string } | null {
  if (!isPlainObject(value) || !hasRequiredKeys(value, ['contact', 'room', 'introEventId'])) {
    return null
  }

  const contact = decodeGuestContactRecord(value.contact)

  if (!contact || !isValidGuestRoomId(value.room) || !isValidGuestEventId(value.introEventId)) {
    return null
  }

  return {
    contact,
    room: value.room,
    introEventId: value.introEventId
  }
}
