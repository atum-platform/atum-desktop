import * as z from 'zod/v4-mini'

import {
  CANONICAL_MATRIX_ROOM_ID_RE,
  CHAT_MEMORY_ADMISSION_DECISIONS,
  CHAT_MEMORY_DISPLAY_STATES,
  CHAT_MEMORY_EFFECT_KINDS,
  CHAT_MEMORY_EFFECT_OUTCOMES,
  CHAT_MEMORY_EFFECT_STATES,
  CHAT_MEMORY_ENFORCEMENT_STATES,
  CHAT_MEMORY_ERROR_CODES,
  CHAT_MEMORY_INELIGIBLE_REASONS,
  CHAT_MEMORY_KNOWLEDGE_BASE_STATES,
  CHAT_MEMORY_MAX_SAFE_INT,
  CHAT_MEMORY_ROOM_STATES,
  CHAT_MEMORY_UUID_RE,
  CHAT_MEMORY_VERSION,
  type ChatMemoryErrorResponse,
  type ChatMemoryGetQuery,
  type ChatMemoryListResponse,
  type ChatMemoryPutRequest,
  type ChatMemoryRoom
} from './matrix-chat-memory-helpers'

/**
 * REQ-AGENT-INCOGNITO-01 — Per-chat memory exclusion wire contract (`atum.chat-memory/1`).
 *
 * Mirrors Platform `packages/protocol/src/chat-memory.ts` 1:1 (Plan Rev 3 + §16 Final Adjudication:
 * §9.1, §9.2, §9.3, §9.4, §12), plus Desktop's typed Electron IPC bridge and outcome shapes.
 * Strict privacy wording boundary (§12): never uses forbidden terms in contract identifiers,
 * enum values, error codes, or machine-safe labels.
 */

export {
  CANONICAL_MATRIX_ROOM_ID_RE,
  CHAT_MEMORY_ADMISSION_DECISIONS,
  CHAT_MEMORY_CONTRACT,
  CHAT_MEMORY_DISPLAY_STATES,
  CHAT_MEMORY_EFFECT_KINDS,
  CHAT_MEMORY_EFFECT_OUTCOMES,
  CHAT_MEMORY_EFFECT_STATES,
  CHAT_MEMORY_ENDPOINT,
  CHAT_MEMORY_ENFORCEMENT_STATES,
  CHAT_MEMORY_ERROR_CODES,
  CHAT_MEMORY_ERROR_STATUS,
  CHAT_MEMORY_FORBIDDEN_COPY_TERMS,
  CHAT_MEMORY_INELIGIBLE_REASONS,
  CHAT_MEMORY_KNOWLEDGE_BASE_STATES,
  CHAT_MEMORY_MAX_SAFE_INT,
  CHAT_MEMORY_ROOM_STATES,
  CHAT_MEMORY_UUID_RE,
  CHAT_MEMORY_VERSION,
  type ChatMemoryAdmissionDecision,
  type ChatMemoryBridgeIdentity,
  type ChatMemoryCapability,
  type ChatMemoryCommonFailure,
  type ChatMemoryDisplayState,
  type ChatMemoryEffectKind,
  type ChatMemoryEffectOutcome,
  type ChatMemoryEffectState,
  type ChatMemoryEnforcementState,
  type ChatMemoryErrorCode,
  type ChatMemoryErrorResponse,
  type ChatMemoryGenerationConflictError,
  type ChatMemoryGetQuery,
  type ChatMemoryIneligibleError,
  type ChatMemoryIneligibleReason,
  type ChatMemoryKnowledgeBaseState,
  type ChatMemoryListResponse,
  type ChatMemoryListResult,
  type ChatMemoryPutRequest,
  type ChatMemoryPutResult,
  type ChatMemoryRoom,
  type ChatMemoryRoomReadResult,
  type ChatMemoryRoomResponse,
  type ChatMemoryRoomState,
  type ChatMemorySimpleError,
  type ChatMemoryUnknownReason,
  deriveChatMemoryDisplayState,
  findForbiddenChatMemoryTerms,
  isProtectedSendAuthorized,
  isValidChatMemoryRequestId,
  isValidChatMemoryRoomId,
  type MatrixChatMemoryBridge,
  shouldShowMemoryPausedBadge
} from './matrix-chat-memory-helpers'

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

/**
 * `GET /api/matrix/v1/chat-memory?roomId=<id>` query parameters.
 */
export const ChatMemoryGetQuerySchema = z.strictObject({
  roomId: z.optional(ChatMemoryRoomIdSchema)
})

/**
 * `GET /api/matrix/v1/chat-memory?roomId=<id>` and `PUT /api/matrix/v1/chat-memory` response.
 */
export const ChatMemoryRoomResponseSchema = ChatMemoryRoomSchema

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

/**
 * `409 generation_conflict` error body carries the authoritative current `Room`.
 */
export const ChatMemoryGenerationConflictErrorSchema = z.strictObject({
  error: z.literal('generation_conflict'),
  room: ChatMemoryRoomSchema
})

/**
 * `422 ineligible` error body carries the canonical `reason` and optional `Room`.
 */
export const ChatMemoryIneligibleErrorSchema = z.strictObject({
  error: z.literal('ineligible'),
  reason: ChatMemoryIneligibleReasonSchema,
  room: z.optional(ChatMemoryRoomSchema)
})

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

export const ChatMemoryErrorResponseSchema = z.discriminatedUnion('error', [
  ChatMemoryGenerationConflictErrorSchema,
  ChatMemoryIneligibleErrorSchema,
  ChatMemorySimpleErrorSchema
])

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
