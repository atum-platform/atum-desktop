import * as z from 'zod/v4-mini'

/**
 * REQ-AGENT-INCOGNITO-01 — Per-chat memory exclusion wire contract (`atum.chat-memory/1`).
 *
 * Mirrors Platform `packages/protocol/src/chat-memory.ts` 1:1 (Plan Rev 3 + §16 Final Adjudication:
 * §9.1, §9.2, §9.3, §9.4, §12), plus Desktop's typed Electron IPC bridge and outcome shapes.
 * Strict privacy wording boundary (§12): never uses forbidden terms in contract identifiers,
 * enum values, error codes, or machine-safe labels.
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

export const ChatMemorySafeIntSchema = z.int().check(z.gte(0), z.lte(CHAT_MEMORY_MAX_SAFE_INT))

export const ChatMemoryRoomIdSchema = z
  .string()
  .check(z.regex(CANONICAL_MATRIX_ROOM_ID_RE, { message: 'must be a canonical Matrix room ID' }))

export const ChatMemoryRequestIdSchema = z
  .string()
  .check(z.regex(CHAT_MEMORY_UUID_RE, { message: 'must be a canonical lowercase UUID' }))

export const ChatMemoryRoomStateSchema = z.enum(CHAT_MEMORY_ROOM_STATES)
export const ChatMemoryEnforcementStateSchema = z.enum(CHAT_MEMORY_ENFORCEMENT_STATES)
export const ChatMemoryKnowledgeBaseStateSchema = z.enum(CHAT_MEMORY_KNOWLEDGE_BASE_STATES)
export const ChatMemoryIneligibleReasonSchema = z.enum(CHAT_MEMORY_INELIGIBLE_REASONS)
export const ChatMemoryErrorCodeSchema = z.enum(CHAT_MEMORY_ERROR_CODES)
export const ChatMemoryDisplayStateSchema = z.enum(CHAT_MEMORY_DISPLAY_STATES)
export const ChatMemoryEffectKindSchema = z.enum(CHAT_MEMORY_EFFECT_KINDS)
export const ChatMemoryEffectStateSchema = z.enum(CHAT_MEMORY_EFFECT_STATES)
export const ChatMemoryEffectOutcomeSchema = z.enum(CHAT_MEMORY_EFFECT_OUTCOMES)
export const ChatMemoryAdmissionDecisionSchema = z.enum(CHAT_MEMORY_ADMISSION_DECISIONS)

export const ChatMemoryCapabilitySchema = z.strictObject({
  enforced: z.boolean()
})
export type ChatMemoryCapability = z.infer<typeof ChatMemoryCapabilitySchema>

export const ChatMemoryRoomSchema = z
  .strictObject({
    roomId: ChatMemoryRoomIdSchema,
    eligible: z.boolean(),
    ineligibleReason: z.optional(ChatMemoryIneligibleReasonSchema),
    capability: ChatMemoryCapabilitySchema,
    state: ChatMemoryRoomStateSchema,
    generation: ChatMemorySafeIntSchema,
    enforcement: ChatMemoryEnforcementStateSchema,
    resumedAtMs: z.optional(ChatMemorySafeIntSchema),
    knowledgeBase: ChatMemoryKnowledgeBaseStateSchema
  })
  .check(
    z.superRefine((room, ctx) => {
      if (room.eligible && room.ineligibleReason !== undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['ineligibleReason'],
          message: 'ineligibleReason must be omitted when eligible is true'
        })
      }

      if (!room.eligible && room.ineligibleReason === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['ineligibleReason'],
          message: 'ineligibleReason is required when eligible is false'
        })
      }

      if (room.generation === 0) {
        if (room.state !== 'included') {
          ctx.addIssue({
            code: 'custom',
            path: ['state'],
            message: "generation 0 (no row) must have state 'included'"
          })
        }

        if (room.enforcement !== 'confirmed') {
          ctx.addIssue({
            code: 'custom',
            path: ['enforcement'],
            message: "generation 0 (no row) must have enforcement 'confirmed'"
          })
        }

        if (room.resumedAtMs !== undefined) {
          ctx.addIssue({
            code: 'custom',
            path: ['resumedAtMs'],
            message: 'generation 0 (no row) must omit resumedAtMs'
          })
        }

        if (room.knowledgeBase !== 'none') {
          ctx.addIssue({
            code: 'custom',
            path: ['knowledgeBase'],
            message: "generation 0 (no row) must have knowledgeBase 'none'"
          })
        }
      }

      if (room.resumedAtMs !== undefined && room.state !== 'included') {
        ctx.addIssue({
          code: 'custom',
          path: ['resumedAtMs'],
          message: "resumedAtMs is only valid when state is 'included'"
        })
      }

      if (room.state !== 'excluded' && room.enforcement === 'applying') {
        ctx.addIssue({
          code: 'custom',
          path: ['enforcement'],
          message: "enforcement 'applying' is only valid while state is 'excluded'"
        })
      }
    })
  )
export type ChatMemoryRoom = z.infer<typeof ChatMemoryRoomSchema>

/**
 * `GET /api/matrix/v1/chat-memory` (list response).
 */
export const ChatMemoryListResponseSchema = z
  .strictObject({
    v: z.literal(CHAT_MEMORY_VERSION),
    revision: ChatMemorySafeIntSchema,
    rooms: z.array(ChatMemoryRoomSchema)
  })
  .check(
    z.superRefine((payload, ctx) => {
      const seen = new Set<string>()

      for (let i = 0; i < payload.rooms.length; i += 1) {
        const id = payload.rooms[i]!.roomId

        if (seen.has(id)) {
          ctx.addIssue({
            code: 'custom',
            path: ['rooms', i, 'roomId'],
            message: `duplicate roomId: ${id}`
          })
        }

        seen.add(id)
      }
    })
  )
export type ChatMemoryListResponse = z.infer<typeof ChatMemoryListResponseSchema>

/**
 * `GET /api/matrix/v1/chat-memory?roomId=<id>` query parameters.
 */
export const ChatMemoryGetQuerySchema = z.strictObject({
  roomId: z.optional(ChatMemoryRoomIdSchema)
})
export type ChatMemoryGetQuery = z.infer<typeof ChatMemoryGetQuerySchema>

/**
 * `GET /api/matrix/v1/chat-memory?roomId=<id>` and `PUT /api/matrix/v1/chat-memory` response.
 */
export const ChatMemoryRoomResponseSchema = ChatMemoryRoomSchema
export type ChatMemoryRoomResponse = ChatMemoryRoom

/**
 * `PUT /api/matrix/v1/chat-memory` request body.
 * Strict schema: rejects any unknown field (including `owner` per T6.7).
 */
export const ChatMemoryPutRequestSchema = z.strictObject({
  v: z.literal(CHAT_MEMORY_VERSION),
  roomId: ChatMemoryRoomIdSchema,
  excluded: z.boolean(),
  expectedGeneration: ChatMemorySafeIntSchema,
  requestId: ChatMemoryRequestIdSchema
})
export type ChatMemoryPutRequest = z.infer<typeof ChatMemoryPutRequestSchema>

/**
 * `409 generation_conflict` error body carries the authoritative current `Room`.
 */
export const ChatMemoryGenerationConflictErrorSchema = z.strictObject({
  error: z.literal('generation_conflict'),
  room: ChatMemoryRoomSchema
})
export type ChatMemoryGenerationConflictError = z.infer<typeof ChatMemoryGenerationConflictErrorSchema>

/**
 * `422 ineligible` error body carries the canonical `reason` and optional `Room`.
 */
export const ChatMemoryIneligibleErrorSchema = z.strictObject({
  error: z.literal('ineligible'),
  reason: ChatMemoryIneligibleReasonSchema,
  room: z.optional(ChatMemoryRoomSchema)
})
export type ChatMemoryIneligibleError = z.infer<typeof ChatMemoryIneligibleErrorSchema>

/**
 * Standard machine-readable error bodies (`400`, `401`, `403`, `409 enforcement_unavailable`, `503`).
 */
export const ChatMemorySimpleErrorSchema = z.strictObject({
  error: z.enum([
    'invalid',
    'unauthorized',
    'not_owner_room',
    'enforcement_unavailable',
    'unavailable'
  ]),
  message: z.optional(z.string().check(z.minLength(1), z.maxLength(256)))
})
export type ChatMemorySimpleError = z.infer<typeof ChatMemorySimpleErrorSchema>

export const ChatMemoryErrorResponseSchema = z.discriminatedUnion('error', [
  ChatMemoryGenerationConflictErrorSchema,
  ChatMemoryIneligibleErrorSchema,
  ChatMemorySimpleErrorSchema
])
export type ChatMemoryErrorResponse = z.infer<typeof ChatMemoryErrorResponseSchema>

export function isValidChatMemoryRoomId(value: unknown): value is string {
  return typeof value === 'string' && CANONICAL_MATRIX_ROOM_ID_RE.test(value)
}

export function isValidChatMemoryRequestId(value: unknown): value is string {
  return typeof value === 'string' && value.length === 36 && CHAT_MEMORY_UUID_RE.test(value)
}

export function parseChatMemoryRoom(value: unknown): ChatMemoryRoom | null {
  const parsed = ChatMemoryRoomSchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

export function parseChatMemoryListResponse(value: unknown): ChatMemoryListResponse | null {
  const parsed = ChatMemoryListResponseSchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

export function parseChatMemoryGetQuery(value: unknown): ChatMemoryGetQuery | null {
  const parsed = ChatMemoryGetQuerySchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

export function parseChatMemoryPutRequest(value: unknown): ChatMemoryPutRequest | null {
  const parsed = ChatMemoryPutRequestSchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

export function parseChatMemoryErrorResponse(value: unknown): ChatMemoryErrorResponse | null {
  const parsed = ChatMemoryErrorResponseSchema.safeParse(value)

  return parsed.success ? parsed.data : null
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
