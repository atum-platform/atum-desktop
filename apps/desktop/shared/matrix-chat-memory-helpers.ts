/**
 * Zero-Zod constants, types, and pure helpers for `atum.chat-memory/1`.
 * The Zod wire schemas stay in `matrix-chat-memory.ts` so eager renderer startup does not pull
 * `zod/v4-mini`.
 */

export const CHAT_MEMORY_CONTRACT = 'atum.chat-memory/1' as const
export const CHAT_MEMORY_VERSION = 1 as const
export const CHAT_MEMORY_ENDPOINT = '/api/matrix/v1/chat-memory' as const
export const CHAT_MEMORY_MAX_SAFE_INT = 9007199254740991 as const // 2^53 - 1

// Exact canonical Matrix room ID regex matching 0395_company_private_cos.sql:105
// and Platform `packages/protocol/src/chat-memory.ts` 1:1. Rejects aliases (#...),
// whitespace, control characters, and non-ASCII characters.
export const CANONICAL_MATRIX_ROOM_ID_RE = /^![!-9;-~]{1,255}:[!-~]{1,255}$/
export const CHAT_MEMORY_UUID_RE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u

export const CHAT_MEMORY_ROOM_STATES = ['included', 'excluded', 'resuming'] as const
export type ChatMemoryRoomState = (typeof CHAT_MEMORY_ROOM_STATES)[number]

export const CHAT_MEMORY_ENFORCEMENT_STATES = ['confirmed', 'applying'] as const
export type ChatMemoryEnforcementState = (typeof CHAT_MEMORY_ENFORCEMENT_STATES)[number]

export const CHAT_MEMORY_KNOWLEDGE_BASE_STATES = ['none', 'reconciling', 'purged'] as const
export type ChatMemoryKnowledgeBaseState = (typeof CHAT_MEMORY_KNOWLEDGE_BASE_STATES)[number]

export const CHAT_MEMORY_INELIGIBLE_REASONS = [
  'no_verified_binding',
  'company_cos_room',
  'company_room',
  'not_personal_assistant_room',
  'room_tombstoned',
  'controls_room',
  'not_joined'
] as const
export type ChatMemoryIneligibleReason = (typeof CHAT_MEMORY_INELIGIBLE_REASONS)[number]

export const CHAT_MEMORY_ERROR_CODES = [
  'invalid',
  'unauthorized',
  'not_owner_room',
  'generation_conflict',
  'enforcement_unavailable',
  'ineligible',
  'unavailable'
] as const
export type ChatMemoryErrorCode = (typeof CHAT_MEMORY_ERROR_CODES)[number]

export const CHAT_MEMORY_ERROR_STATUS: Readonly<Record<ChatMemoryErrorCode, number>> = Object.freeze({
  invalid: 400,
  unauthorized: 401,
  not_owner_room: 403,
  generation_conflict: 409,
  enforcement_unavailable: 409,
  ineligible: 422,
  unavailable: 503
})

export const CHAT_MEMORY_DISPLAY_STATES = [
  'unknown',
  'off',
  'turning_on',
  'on',
  'turning_off',
  'refused',
  'ineligible'
] as const
export type ChatMemoryDisplayState = (typeof CHAT_MEMORY_DISPLAY_STATES)[number]

export const CHAT_MEMORY_EFFECT_KINDS = ['memory', 'skill', 'inbox', 'note'] as const
export type ChatMemoryEffectKind = (typeof CHAT_MEMORY_EFFECT_KINDS)[number]

export const CHAT_MEMORY_EFFECT_STATES = ['open', 'claimed', 'closed'] as const
export type ChatMemoryEffectState = (typeof CHAT_MEMORY_EFFECT_STATES)[number]

export const CHAT_MEMORY_EFFECT_OUTCOMES = [
  'committed',
  'failed',
  'refused',
  'aborted',
  'cancelled',
  'terminated'
] as const
export type ChatMemoryEffectOutcome = (typeof CHAT_MEMORY_EFFECT_OUTCOMES)[number]

export const CHAT_MEMORY_ADMISSION_DECISIONS = [
  'eligible',
  'excluded',
  'resuming',
  'stale',
  'unknown'
] as const
export type ChatMemoryAdmissionDecision = (typeof CHAT_MEMORY_ADMISSION_DECISIONS)[number]

/**
 * §12 Privacy wording boundary — terms that MUST NOT appear in contract labels,
 * copy, enum values, or error codes associated with this feature.
 */
export const CHAT_MEMORY_FORBIDDEN_COPY_TERMS = [
  'incognito',
  'private',
  'secret',
  'hidden',
  'off the record',
  'leaves no trace',
  'disappears',
  'not stored',
  'encrypted'
] as const

export interface ChatMemoryCapability {
  enforced: boolean
}

export interface ChatMemoryRoom {
  roomId: string
  eligible: boolean
  ineligibleReason?: ChatMemoryIneligibleReason
  capability: ChatMemoryCapability
  state: ChatMemoryRoomState
  generation: number
  enforcement: ChatMemoryEnforcementState
  resumedAtMs?: number
  knowledgeBase: ChatMemoryKnowledgeBaseState
}

export interface ChatMemoryListResponse {
  v: typeof CHAT_MEMORY_VERSION
  revision: number
  rooms: ChatMemoryRoom[]
}

export interface ChatMemoryGetQuery {
  roomId?: string
}

export type ChatMemoryRoomResponse = ChatMemoryRoom

export interface ChatMemoryPutRequest {
  v: typeof CHAT_MEMORY_VERSION
  roomId: string
  excluded: boolean
  expectedGeneration: number
  requestId: string
}

export interface ChatMemoryGenerationConflictError {
  error: 'generation_conflict'
  room: ChatMemoryRoom
}

export interface ChatMemoryIneligibleError {
  error: 'ineligible'
  reason: ChatMemoryIneligibleReason
  room?: ChatMemoryRoom
}

export interface ChatMemorySimpleError {
  error: 'invalid' | 'unauthorized' | 'not_owner_room' | 'enforcement_unavailable' | 'unavailable'
  message?: string
}

export type ChatMemoryErrorResponse =
  | ChatMemoryGenerationConflictError
  | ChatMemoryIneligibleError
  | ChatMemorySimpleError

/**
 * Checks a candidate string against §12 forbidden terms using case-insensitive
 * word/token boundaries (treating underscores and hyphens as word separators).
 */
export function findForbiddenChatMemoryTerms(text: string): string[] {
  const normalized = text.toLowerCase().replace(/[_-]+/g, ' ')
  const hits: string[] = []

  for (const term of CHAT_MEMORY_FORBIDDEN_COPY_TERMS) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const pattern = new RegExp(`(?:^|\\b)${escaped}(?:\\b|$)`, 'i')

    if (pattern.test(normalized)) {
      hits.push(term)
    }
  }

  return hits
}

export function isValidChatMemoryRoomId(value: unknown): value is string {
  return typeof value === 'string' && CANONICAL_MATRIX_ROOM_ID_RE.test(value)
}

export function isValidChatMemoryRequestId(value: unknown): value is string {
  return typeof value === 'string' && value.length === 36 && CHAT_MEMORY_UUID_RE.test(value)
}

/**
 * §9.2 Display badge rule:
 * The badge shows ONLY when the room is `excluded`, `confirmed`, `eligible`,
 * and its per-room `capability.enforced` is true. Dropped immediately at phase 1 (`resuming`).
 */
export function shouldShowMemoryPausedBadge(room: ChatMemoryRoom): boolean {
  return (
    room.eligible &&
    room.state === 'excluded' &&
    room.enforcement === 'confirmed' &&
    room.capability.enforced
  )
}

/**
 * §9.2 Client send-authority predicate.
 * Must be evaluated ONLY against a fresh single-room GET (never a cached room
 * and never a replayed PUT response).
 *
 * Releases a protected send ONLY when all six invariants hold:
 * 1. same account (caller-verified) and exact roomId match;
 * 2. eligible === true;
 * 3. state === "excluded" (`resuming` and `included` hold the send);
 * 4. enforcement === "confirmed" (`applying` holds the send);
 * 5. capability.enforced === true;
 * 6. generation === expectedGeneration (and >= 1; even a newer excluded generation holds).
 */
export function isProtectedSendAuthorized(params: {
  expectedRoomId: string
  expectedGeneration: number
  room: ChatMemoryRoom
}): boolean {
  const { expectedRoomId, expectedGeneration, room } = params

  if (!Number.isSafeInteger(expectedGeneration) || expectedGeneration < 1) {
    return false
  }

  return (
    room.roomId === expectedRoomId &&
    room.eligible &&
    room.state === 'excluded' &&
    room.enforcement === 'confirmed' &&
    room.capability.enforced &&
    room.generation === expectedGeneration
  )
}

/**
 * §9.2 Display-state projection from a fresh `ChatMemoryRoom` snapshot.
 * Network errors/timeouts map to `"unknown"` outside this function.
 */
export function deriveChatMemoryDisplayState(room: ChatMemoryRoom): ChatMemoryDisplayState {
  if (!room.eligible) {
    return 'ineligible'
  }

  if (room.state === 'resuming') {
    return 'turning_off'
  }

  if (room.state === 'included') {
    return 'off'
  }

  // state === "excluded"
  if (!room.capability.enforced) {
    return 'refused'
  }

  return room.enforcement === 'confirmed' ? 'on' : 'turning_on'
}

export type ChatMemoryUnknownReason =
  | 'unavailable'
  | 'timeout'
  | 'network'
  | 'malformed'
  | 'server_error'

export type ChatMemoryCommonFailure =
  | { outcome: 'invalid'; message?: string }
  | { outcome: 'unauthorized'; message?: string }
  | { outcome: 'not_owner_room'; message?: string }
  | { outcome: 'unknown'; reason: ChatMemoryUnknownReason; message?: string }

export type ChatMemoryListResult =
  | { outcome: 'ok'; revision: number; rooms: ChatMemoryRoom[] }
  | ChatMemoryCommonFailure

export type ChatMemoryRoomReadResult =
  | { outcome: 'ok'; room: ChatMemoryRoom }
  | { outcome: 'ineligible'; reason: ChatMemoryIneligibleReason; room?: ChatMemoryRoom }
  | ChatMemoryCommonFailure

export type ChatMemoryPutResult =
  | { outcome: 'ok'; room: ChatMemoryRoom }
  | { outcome: 'generation_conflict'; room: ChatMemoryRoom }
  | { outcome: 'enforcement_unavailable'; message?: string }
  | { outcome: 'ineligible'; reason: ChatMemoryIneligibleReason; room?: ChatMemoryRoom }
  | ChatMemoryCommonFailure

export interface ChatMemoryBridgeIdentity {
  userId: string
  deviceId: string
}

export interface MatrixChatMemoryBridge {
  /** `GET /api/matrix/v1/chat-memory` (list all rooms + revision for display cache). */
  list(identity?: ChatMemoryBridgeIdentity): Promise<ChatMemoryListResult>
  /**
   * `GET /api/matrix/v1/chat-memory?roomId=<canonicalRoomId>` (fresh single-room read,
   * never cached, never replayed; authoritative for §9.2 protected send gate).
   */
  readRoom(roomId: string, identity?: ChatMemoryBridgeIdentity): Promise<ChatMemoryRoomReadResult>
  /** `PUT /api/matrix/v1/chat-memory` (strict 5-field payload; never carries `owner`). */
  set(input: ChatMemoryPutRequest, identity?: ChatMemoryBridgeIdentity): Promise<ChatMemoryPutResult>
}
