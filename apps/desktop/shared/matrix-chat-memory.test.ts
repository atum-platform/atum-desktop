import { describe, expect, it } from 'vitest'

import {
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
  CHAT_MEMORY_VERSION,
  type ChatMemoryErrorResponse,
  ChatMemoryErrorResponseSchema,
  ChatMemoryGetQuerySchema,
  type ChatMemoryListResponse,
  ChatMemoryListResponseSchema,
  type ChatMemoryPutRequest,
  ChatMemoryPutRequestSchema,
  type ChatMemoryRoom,
  ChatMemoryRoomResponseSchema,
  deriveChatMemoryDisplayState,
  findForbiddenChatMemoryTerms,
  isProtectedSendAuthorized,
  parseChatMemoryErrorResponse,
  parseChatMemoryGetQuery,
  parseChatMemoryListResponse,
  parseChatMemoryPutRequest,
  parseChatMemoryRoom,
  shouldShowMemoryPausedBadge
} from './matrix-chat-memory'

type ChatMemoryFixtureKind =
  | 'list.response'
  | 'room.response'
  | 'put.request'
  | 'get.query'
  | 'error.response'

interface ChatMemoryFixtureCase {
  readonly name: string
  readonly kind: ChatMemoryFixtureKind
  readonly expect: 'accept' | 'reject'
  readonly input: unknown
  readonly note: string
}

const ROOM_PRIMARY = '!personal1:chat.example'
const ROOM_SECOND_AGENT = '!personal2:chat.example'
const ROOM_COMPANY_COS = '!companycos1:chat.example'
const ROOM_UNBOUND_TOPIC = '!topic1:chat.example'
const ROOM_TOMBSTONED = '!oldroom1:chat.example'

const POSITIVE_ROOMS = Object.freeze({
  absentRow: {
    roomId: ROOM_PRIMARY,
    eligible: true,
    capability: { enforced: true },
    state: 'included',
    generation: 0,
    enforcement: 'confirmed',
    knowledgeBase: 'none'
  } satisfies ChatMemoryRoom,

  absentRowCapabilityFalse: {
    roomId: ROOM_SECOND_AGENT,
    eligible: true,
    capability: { enforced: false },
    state: 'included',
    generation: 0,
    enforcement: 'confirmed',
    knowledgeBase: 'none'
  } satisfies ChatMemoryRoom,

  excludedApplyingReconciling: {
    roomId: ROOM_PRIMARY,
    eligible: true,
    capability: { enforced: true },
    state: 'excluded',
    generation: 1,
    enforcement: 'applying',
    knowledgeBase: 'reconciling'
  } satisfies ChatMemoryRoom,

  excludedConfirmedPurged: {
    roomId: ROOM_PRIMARY,
    eligible: true,
    capability: { enforced: true },
    state: 'excluded',
    generation: 1,
    enforcement: 'confirmed',
    knowledgeBase: 'purged'
  } satisfies ChatMemoryRoom,

  excludedNoBrainRowNone: {
    roomId: ROOM_PRIMARY,
    eligible: true,
    capability: { enforced: true },
    state: 'excluded',
    generation: 1,
    enforcement: 'confirmed',
    knowledgeBase: 'none'
  } satisfies ChatMemoryRoom,

  excludedCapabilityDropped: {
    roomId: ROOM_PRIMARY,
    eligible: true,
    capability: { enforced: false },
    state: 'excluded',
    generation: 1,
    enforcement: 'confirmed',
    knowledgeBase: 'purged'
  } satisfies ChatMemoryRoom,

  resumingTurningOff: {
    roomId: ROOM_PRIMARY,
    eligible: true,
    capability: { enforced: true },
    state: 'resuming',
    generation: 2,
    enforcement: 'confirmed',
    knowledgeBase: 'purged'
  } satisfies ChatMemoryRoom,

  resumedIncluded: {
    roomId: ROOM_PRIMARY,
    eligible: true,
    capability: { enforced: true },
    state: 'included',
    generation: 3,
    enforcement: 'confirmed',
    resumedAtMs: 1797159600000,
    knowledgeBase: 'purged'
  } satisfies ChatMemoryRoom,

  maxSafeIntBounds: {
    roomId: ROOM_PRIMARY,
    eligible: true,
    capability: { enforced: true },
    state: 'included',
    generation: CHAT_MEMORY_MAX_SAFE_INT,
    enforcement: 'confirmed',
    resumedAtMs: CHAT_MEMORY_MAX_SAFE_INT,
    knowledgeBase: 'purged'
  } satisfies ChatMemoryRoom,

  ineligibleNoBinding: {
    roomId: ROOM_UNBOUND_TOPIC,
    eligible: false,
    ineligibleReason: 'no_verified_binding',
    capability: { enforced: false },
    state: 'included',
    generation: 0,
    enforcement: 'confirmed',
    knowledgeBase: 'none'
  } satisfies ChatMemoryRoom,

  ineligibleCompanyCos: {
    roomId: ROOM_COMPANY_COS,
    eligible: false,
    ineligibleReason: 'company_cos_room',
    capability: { enforced: false },
    state: 'included',
    generation: 0,
    enforcement: 'confirmed',
    knowledgeBase: 'none'
  } satisfies ChatMemoryRoom,

  ineligibleTombstoned: {
    roomId: ROOM_TOMBSTONED,
    eligible: false,
    ineligibleReason: 'room_tombstoned',
    capability: { enforced: false },
    state: 'excluded',
    generation: 4,
    enforcement: 'confirmed',
    knowledgeBase: 'purged'
  } satisfies ChatMemoryRoom
})

const POSITIVE_LIST_RESPONSES = Object.freeze({
  empty: {
    v: CHAT_MEMORY_VERSION,
    revision: 0,
    rooms: []
  } satisfies ChatMemoryListResponse,

  mixedTwoAgentsPerRoomCapability: {
    v: CHAT_MEMORY_VERSION,
    revision: 5,
    rooms: [
      POSITIVE_ROOMS.excludedConfirmedPurged,
      POSITIVE_ROOMS.absentRowCapabilityFalse
    ]
  } satisfies ChatMemoryListResponse,

  maxSafeRevision: {
    v: CHAT_MEMORY_VERSION,
    revision: CHAT_MEMORY_MAX_SAFE_INT,
    rooms: [POSITIVE_ROOMS.maxSafeIntBounds]
  } satisfies ChatMemoryListResponse
})

const POSITIVE_PUT_REQUESTS = Object.freeze({
  enableFirstTime: {
    v: CHAT_MEMORY_VERSION,
    roomId: ROOM_PRIMARY,
    excluded: true,
    expectedGeneration: 0,
    requestId: '11111111-1111-4111-8111-1111111111aa'
  } satisfies ChatMemoryPutRequest,

  disableFromExcluded: {
    v: CHAT_MEMORY_VERSION,
    roomId: ROOM_PRIMARY,
    excluded: false,
    expectedGeneration: 1,
    requestId: '22222222-2222-4222-8222-2222222222bb'
  } satisfies ChatMemoryPutRequest,

  maxSafeExpectedGeneration: {
    v: CHAT_MEMORY_VERSION,
    roomId: ROOM_PRIMARY,
    excluded: true,
    expectedGeneration: CHAT_MEMORY_MAX_SAFE_INT,
    requestId: '33333333-3333-4333-8333-3333333333cc'
  } satisfies ChatMemoryPutRequest
})

const POSITIVE_ERRORS = Object.freeze({
  invalid: {
    error: 'invalid',
    message: 'malformed request payload'
  } satisfies ChatMemoryErrorResponse,

  unauthorized: {
    error: 'unauthorized'
  } satisfies ChatMemoryErrorResponse,

  notOwnerRoom: {
    error: 'not_owner_room'
  } satisfies ChatMemoryErrorResponse,

  generationConflict: {
    error: 'generation_conflict',
    room: POSITIVE_ROOMS.excludedConfirmedPurged
  } satisfies ChatMemoryErrorResponse,

  enforcementUnavailable: {
    error: 'enforcement_unavailable',
    message: 'runtime capability not observed for current binding'
  } satisfies ChatMemoryErrorResponse,

  ineligible: {
    error: 'ineligible',
    reason: 'no_verified_binding',
    room: POSITIVE_ROOMS.ineligibleNoBinding
  } satisfies ChatMemoryErrorResponse,

  ineligibleWithoutRoom: {
    error: 'ineligible',
    reason: 'company_cos_room'
  } satisfies ChatMemoryErrorResponse,

  unavailable: {
    error: 'unavailable'
  } satisfies ChatMemoryErrorResponse
})

// Exact 51-fixture parity (26 positive + 25 negative) matching Platform `chat-memory-fixtures.ts`.
const CHAT_MEMORY_FIXTURES: readonly ChatMemoryFixtureCase[] = Object.freeze([
  // ── 26 Positive fixtures ─────────────────────────────────────────────────
  {
    name: 'list.empty',
    kind: 'list.response',
    expect: 'accept',
    input: POSITIVE_LIST_RESPONSES.empty,
    note: 'Owner with no policy rows'
  },
  {
    name: 'list.mixed_per_room_capability',
    kind: 'list.response',
    expect: 'accept',
    input: POSITIVE_LIST_RESPONSES.mixedTwoAgentsPerRoomCapability,
    note: 'T6.6: Two rooms under one owner with distinct per-room capability'
  },
  {
    name: 'list.max_safe_revision',
    kind: 'list.response',
    expect: 'accept',
    input: POSITIVE_LIST_RESPONSES.maxSafeRevision,
    note: 'Upper bound 2^53 - 1 for revision, generation, and resumedAtMs'
  },
  {
    name: 'room.absent_row',
    kind: 'room.response',
    expect: 'accept',
    input: POSITIVE_ROOMS.absentRow,
    note: 'Single-room GET for a room with no policy row (generation 0)'
  },
  {
    name: 'room.excluded_applying_reconciling',
    kind: 'room.response',
    expect: 'accept',
    input: POSITIVE_ROOMS.excludedApplyingReconciling,
    note: 'ON requested with open effect and pending knowledge-base purge'
  },
  {
    name: 'room.excluded_confirmed_purged',
    kind: 'room.response',
    expect: 'accept',
    input: POSITIVE_ROOMS.excludedConfirmedPurged,
    note: 'ON confirmed with knowledge-base copy purged'
  },
  {
    name: 'room.excluded_no_0259_none',
    kind: 'room.response',
    expect: 'accept',
    input: POSITIVE_ROOMS.excludedNoBrainRowNone,
    note: "T1.9: ON without 0259 row reports knowledgeBase 'none'"
  },
  {
    name: 'room.excluded_capability_dropped',
    kind: 'room.response',
    expect: 'accept',
    input: POSITIVE_ROOMS.excludedCapabilityDropped,
    note: 'T6.6: Excluded room whose runtime was replaced drops capability'
  },
  {
    name: 'room.resuming_turning_off',
    kind: 'room.response',
    expect: 'accept',
    input: POSITIVE_ROOMS.resumingTurningOff,
    note: 'Phase 1 OFF state: resuming is reported explicitly and not protected'
  },
  {
    name: 'room.resumed_included',
    kind: 'room.response',
    expect: 'accept',
    input: POSITIVE_ROOMS.resumedIncluded,
    note: 'Phase 2 OFF state: included with display-only resumedAtMs'
  },
  {
    name: 'room.ineligible_no_binding',
    kind: 'room.response',
    expect: 'accept',
    input: POSITIVE_ROOMS.ineligibleNoBinding,
    note: 'Unbound room reports ineligible with no_verified_binding'
  },
  {
    name: 'room.ineligible_company_cos',
    kind: 'room.response',
    expect: 'accept',
    input: POSITIVE_ROOMS.ineligibleCompanyCos,
    note: 'Company Chief-of-Staff room is ineligible'
  },
  {
    name: 'room.ineligible_tombstoned_excluded',
    kind: 'room.response',
    expect: 'accept',
    input: POSITIVE_ROOMS.ineligibleTombstoned,
    note: 'T6.10: Tombstoned predecessor keeps its excluded row while ineligible for new toggles'
  },
  {
    name: 'put.enable_first_time',
    kind: 'put.request',
    expect: 'accept',
    input: POSITIVE_PUT_REQUESTS.enableFirstTime,
    note: 'First ON request with expectedGeneration 0'
  },
  {
    name: 'put.disable_from_excluded',
    kind: 'put.request',
    expect: 'accept',
    input: POSITIVE_PUT_REQUESTS.disableFromExcluded,
    note: 'OFF request with matching generation'
  },
  {
    name: 'put.max_safe_generation',
    kind: 'put.request',
    expect: 'accept',
    input: POSITIVE_PUT_REQUESTS.maxSafeExpectedGeneration,
    note: 'PUT expectedGeneration at exact 2^53 - 1 bound'
  },
  {
    name: 'get.query_absent_room_id',
    kind: 'get.query',
    expect: 'accept',
    input: {},
    note: 'List GET without roomId'
  },
  {
    name: 'get.query_canonical_room_id',
    kind: 'get.query',
    expect: 'accept',
    input: { roomId: ROOM_PRIMARY },
    note: 'Single-room GET with canonical Matrix room ID'
  },
  {
    name: 'error.invalid',
    kind: 'error.response',
    expect: 'accept',
    input: POSITIVE_ERRORS.invalid,
    note: '400 invalid error envelope'
  },
  {
    name: 'error.unauthorized',
    kind: 'error.response',
    expect: 'accept',
    input: POSITIVE_ERRORS.unauthorized,
    note: '401 unauthorized error envelope'
  },
  {
    name: 'error.not_owner_room',
    kind: 'error.response',
    expect: 'accept',
    input: POSITIVE_ERRORS.notOwnerRoom,
    note: '403 not_owner_room error envelope'
  },
  {
    name: 'error.generation_conflict',
    kind: 'error.response',
    expect: 'accept',
    input: POSITIVE_ERRORS.generationConflict,
    note: '409 generation_conflict carrying authoritative current Room'
  },
  {
    name: 'error.enforcement_unavailable',
    kind: 'error.response',
    expect: 'accept',
    input: POSITIVE_ERRORS.enforcementUnavailable,
    note: '409 enforcement_unavailable when per-room capability is absent'
  },
  {
    name: 'error.ineligible_with_room',
    kind: 'error.response',
    expect: 'accept',
    input: POSITIVE_ERRORS.ineligible,
    note: '422 ineligible with reason and Room'
  },
  {
    name: 'error.ineligible_without_room',
    kind: 'error.response',
    expect: 'accept',
    input: POSITIVE_ERRORS.ineligibleWithoutRoom,
    note: '422 ineligible with reason only'
  },
  {
    name: 'error.unavailable',
    kind: 'error.response',
    expect: 'accept',
    input: POSITIVE_ERRORS.unavailable,
    note: '503 unavailable error envelope'
  },

  // ── 25 Negative fixtures ─────────────────────────────────────────────────
  {
    name: 'put.reject_owner_field',
    kind: 'put.request',
    expect: 'reject',
    input: {
      ...POSITIVE_PUT_REQUESTS.enableFirstTime,
      owner: '00000000-0000-4000-8000-0000000000a1'
    },
    note: 'T6.7: Client body carrying owner field MUST be rejected'
  },
  {
    name: 'put.reject_room_alias',
    kind: 'put.request',
    expect: 'reject',
    input: {
      ...POSITIVE_PUT_REQUESTS.enableFirstTime,
      roomId: '#alias:chat.example'
    },
    note: 'T6.9: Matrix room alias is not a canonical room ID'
  },
  {
    name: 'put.reject_whitespace_room_id',
    kind: 'put.request',
    expect: 'reject',
    input: {
      ...POSITIVE_PUT_REQUESTS.enableFirstTime,
      roomId: '!bad room:chat.example'
    },
    note: 'Room ID containing whitespace is rejected'
  },
  {
    name: 'put.reject_version_2',
    kind: 'put.request',
    expect: 'reject',
    input: {
      ...POSITIVE_PUT_REQUESTS.enableFirstTime,
      v: 2
    },
    note: 'Unsupported contract version is rejected'
  },
  {
    name: 'put.reject_negative_generation',
    kind: 'put.request',
    expect: 'reject',
    input: {
      ...POSITIVE_PUT_REQUESTS.enableFirstTime,
      expectedGeneration: -1
    },
    note: 'Negative expectedGeneration is rejected'
  },
  {
    name: 'put.reject_unsafe_integer_generation',
    kind: 'put.request',
    expect: 'reject',
    input: {
      ...POSITIVE_PUT_REQUESTS.enableFirstTime,
      expectedGeneration: CHAT_MEMORY_MAX_SAFE_INT + 1
    },
    note: 'Integer exceeding 2^53 - 1 is rejected'
  },
  {
    name: 'put.reject_float_generation',
    kind: 'put.request',
    expect: 'reject',
    input: {
      ...POSITIVE_PUT_REQUESTS.enableFirstTime,
      expectedGeneration: 1.5
    },
    note: 'Non-integer expectedGeneration is rejected'
  },
  {
    name: 'put.reject_invalid_request_id',
    kind: 'put.request',
    expect: 'reject',
    input: {
      ...POSITIVE_PUT_REQUESTS.enableFirstTime,
      requestId: 'not-a-uuid'
    },
    note: 'Non-UUID requestId is rejected'
  },
  {
    name: 'put.reject_uppercase_request_id',
    kind: 'put.request',
    expect: 'reject',
    input: {
      ...POSITIVE_PUT_REQUESTS.enableFirstTime,
      requestId: '11111111-1111-4111-8111-11111111111A'
    },
    note: 'Non-canonical uppercase UUID requestId is rejected'
  },
  {
    name: 'get.reject_room_alias',
    kind: 'get.query',
    expect: 'reject',
    input: { roomId: '#general:chat.example' },
    note: 'GET query rejects room alias'
  },
  {
    name: 'get.reject_extra_query_key',
    kind: 'get.query',
    expect: 'reject',
    input: { roomId: ROOM_PRIMARY, owner: '00000000-0000-4000-8000-0000000000a1' },
    note: 'GET query rejects unknown owner parameter'
  },
  {
    name: 'room.reject_eligible_with_ineligible_reason',
    kind: 'room.response',
    expect: 'reject',
    input: {
      ...POSITIVE_ROOMS.absentRow,
      ineligibleReason: 'no_verified_binding'
    },
    note: 'Eligible room must not carry ineligibleReason'
  },
  {
    name: 'room.reject_ineligible_without_reason',
    kind: 'room.response',
    expect: 'reject',
    input: {
      roomId: ROOM_UNBOUND_TOPIC,
      eligible: false,
      capability: { enforced: false },
      state: 'included',
      generation: 0,
      enforcement: 'confirmed',
      knowledgeBase: 'none'
    },
    note: 'Ineligible room must provide ineligibleReason'
  },
  {
    name: 'room.reject_generation_zero_excluded',
    kind: 'room.response',
    expect: 'reject',
    input: {
      ...POSITIVE_ROOMS.excludedConfirmedPurged,
      generation: 0
    },
    note: 'generation 0 represents an absent row and cannot be excluded'
  },
  {
    name: 'room.reject_resumed_at_while_excluded',
    kind: 'room.response',
    expect: 'reject',
    input: {
      ...POSITIVE_ROOMS.excludedConfirmedPurged,
      resumedAtMs: 1797159600000
    },
    note: 'resumedAtMs is forbidden when state is excluded'
  },
  {
    name: 'room.reject_resumed_at_while_resuming',
    kind: 'room.response',
    expect: 'reject',
    input: {
      ...POSITIVE_ROOMS.resumingTurningOff,
      resumedAtMs: 1797159600000
    },
    note: 'resumedAtMs is forbidden when state is resuming'
  },
  {
    name: 'room.reject_applying_while_included',
    kind: 'room.response',
    expect: 'reject',
    input: {
      ...POSITIVE_ROOMS.resumedIncluded,
      enforcement: 'applying'
    },
    note: 'enforcement applying is only valid while excluded'
  },
  {
    name: 'room.reject_missing_capability',
    kind: 'room.response',
    expect: 'reject',
    input: {
      roomId: ROOM_PRIMARY,
      eligible: true,
      state: 'included',
      generation: 0,
      enforcement: 'confirmed',
      knowledgeBase: 'none'
    },
    note: 'Per-room capability object is required'
  },
  {
    name: 'room.reject_extra_field',
    kind: 'room.response',
    expect: 'reject',
    input: {
      ...POSITIVE_ROOMS.absentRow,
      resumeToken: 's999_0'
    },
    note: 'Internal SQL/collector fields must never leak into Room wire shape'
  },
  {
    name: 'room.reject_unsafe_resumed_at_ms',
    kind: 'room.response',
    expect: 'reject',
    input: {
      ...POSITIVE_ROOMS.resumedIncluded,
      resumedAtMs: CHAT_MEMORY_MAX_SAFE_INT + 1
    },
    note: 'resumedAtMs exceeding 2^53 - 1 is rejected'
  },
  {
    name: 'list.reject_duplicate_room_id',
    kind: 'list.response',
    expect: 'reject',
    input: {
      v: CHAT_MEMORY_VERSION,
      revision: 2,
      rooms: [
        POSITIVE_ROOMS.excludedConfirmedPurged,
        POSITIVE_ROOMS.excludedConfirmedPurged
      ]
    },
    note: 'List response must not contain duplicate roomIds'
  },
  {
    name: 'list.reject_unsafe_revision',
    kind: 'list.response',
    expect: 'reject',
    input: {
      v: CHAT_MEMORY_VERSION,
      revision: CHAT_MEMORY_MAX_SAFE_INT + 1,
      rooms: []
    },
    note: 'List revision exceeding 2^53 - 1 is rejected'
  },
  {
    name: 'error.reject_generation_conflict_without_room',
    kind: 'error.response',
    expect: 'reject',
    input: {
      error: 'generation_conflict'
    },
    note: '409 generation_conflict must carry the current Room'
  },
  {
    name: 'error.reject_ineligible_without_reason',
    kind: 'error.response',
    expect: 'reject',
    input: {
      error: 'ineligible'
    },
    note: '422 ineligible must carry a canonical reason'
  },
  {
    name: 'error.reject_unknown_error_code',
    kind: 'error.response',
    expect: 'reject',
    input: {
      error: 'unknown_failure'
    },
    note: 'Unrecognized error code is rejected'
  }
])

const SCHEMA_BY_KIND: Record<
  ChatMemoryFixtureKind,
  { safeParse: (input: unknown) => { success: boolean }; parseFn: (input: unknown) => unknown | null }
> = {
  'list.response': { safeParse: ChatMemoryListResponseSchema.safeParse, parseFn: parseChatMemoryListResponse },
  'room.response': { safeParse: ChatMemoryRoomResponseSchema.safeParse, parseFn: parseChatMemoryRoom },
  'put.request': { safeParse: ChatMemoryPutRequestSchema.safeParse, parseFn: parseChatMemoryPutRequest },
  'get.query': { safeParse: ChatMemoryGetQuerySchema.safeParse, parseFn: parseChatMemoryGetQuery },
  'error.response': { safeParse: ChatMemoryErrorResponseSchema.safeParse, parseFn: parseChatMemoryErrorResponse }
}

describe('atum.chat-memory/1 Desktop contract parity & 51 shared fixtures (T6.12)', () => {
  it('pins contract identity, version, endpoint, safe integer bound, and HTTP status map', () => {
    expect(CHAT_MEMORY_CONTRACT).toBe('atum.chat-memory/1')
    expect(CHAT_MEMORY_VERSION).toBe(1)
    expect(CHAT_MEMORY_ENDPOINT).toBe('/api/matrix/v1/chat-memory')
    expect(CHAT_MEMORY_MAX_SAFE_INT).toBe(Number.MAX_SAFE_INTEGER)
    expect(CHAT_MEMORY_ERROR_STATUS).toEqual({
      invalid: 400,
      unauthorized: 401,
      not_owner_room: 403,
      generation_conflict: 409,
      enforcement_unavailable: 409,
      ineligible: 422,
      unavailable: 503
    })
  })

  it('validates all 51 positive and negative Platform fixtures with 100% parity', () => {
    expect(CHAT_MEMORY_FIXTURES).toHaveLength(51)
    expect(CHAT_MEMORY_FIXTURES.filter(f => f.expect === 'accept')).toHaveLength(26)
    expect(CHAT_MEMORY_FIXTURES.filter(f => f.expect === 'reject')).toHaveLength(25)

    for (const fixture of CHAT_MEMORY_FIXTURES) {
      const entry = SCHEMA_BY_KIND[fixture.kind]
      const schemaResult = entry.safeParse(fixture.input)
      const parsed = entry.parseFn(fixture.input)

      if (fixture.expect === 'accept') {
        expect(schemaResult.success, `expected accept for '${fixture.name}' (${fixture.note})`).toBe(true)
        expect(parsed, `expected non-null parse for '${fixture.name}'`).not.toBeNull()
      } else {
        expect(schemaResult.success, `expected reject for '${fixture.name}' (${fixture.note})`).toBe(false)
        expect(parsed, `expected null parse for '${fixture.name}'`).toBeNull()
      }
    }
  })

  it('enforces §12 privacy wording boundary across all contract tokens and positive fixtures', () => {
    const tokens = [
      CHAT_MEMORY_CONTRACT,
      CHAT_MEMORY_ENDPOINT,
      ...CHAT_MEMORY_ROOM_STATES,
      ...CHAT_MEMORY_ENFORCEMENT_STATES,
      ...CHAT_MEMORY_KNOWLEDGE_BASE_STATES,
      ...CHAT_MEMORY_INELIGIBLE_REASONS,
      ...CHAT_MEMORY_ERROR_CODES,
      ...CHAT_MEMORY_DISPLAY_STATES,
      ...CHAT_MEMORY_EFFECT_KINDS,
      ...CHAT_MEMORY_EFFECT_STATES,
      ...CHAT_MEMORY_EFFECT_OUTCOMES,
      ...CHAT_MEMORY_ADMISSION_DECISIONS
    ]

    for (const token of tokens) {
      expect(findForbiddenChatMemoryTerms(token), `contract token '${token}' violated §12`).toEqual([])
    }

    for (const fixture of CHAT_MEMORY_FIXTURES.filter(f => f.expect === 'accept')) {
      expect(
        findForbiddenChatMemoryTerms(JSON.stringify(fixture.input)),
        `fixture '${fixture.name}' violated §12`
      ).toEqual([])
    }

    for (const forbidden of CHAT_MEMORY_FORBIDDEN_COPY_TERMS) {
      expect(findForbiddenChatMemoryTerms(`Chat is ${forbidden} now`)).toContain(forbidden)
      expect(findForbiddenChatMemoryTerms(`code_${forbidden.replace(/ /g, '_')}_mode`)).toContain(forbidden)
    }
  })

  it('enforces §9.2 display badge and display-state projection rules', () => {
    expect(shouldShowMemoryPausedBadge(POSITIVE_ROOMS.excludedConfirmedPurged)).toBe(true)
    expect(shouldShowMemoryPausedBadge(POSITIVE_ROOMS.excludedNoBrainRowNone)).toBe(true)

    expect(shouldShowMemoryPausedBadge(POSITIVE_ROOMS.excludedApplyingReconciling)).toBe(false)
    expect(shouldShowMemoryPausedBadge(POSITIVE_ROOMS.resumingTurningOff)).toBe(false)
    expect(shouldShowMemoryPausedBadge(POSITIVE_ROOMS.resumedIncluded)).toBe(false)
    expect(shouldShowMemoryPausedBadge(POSITIVE_ROOMS.absentRow)).toBe(false)
    expect(shouldShowMemoryPausedBadge(POSITIVE_ROOMS.excludedCapabilityDropped)).toBe(false)
    expect(shouldShowMemoryPausedBadge(POSITIVE_ROOMS.ineligibleTombstoned)).toBe(false)

    expect(deriveChatMemoryDisplayState(POSITIVE_ROOMS.absentRow)).toBe('off')
    expect(deriveChatMemoryDisplayState(POSITIVE_ROOMS.excludedApplyingReconciling)).toBe('turning_on')
    expect(deriveChatMemoryDisplayState(POSITIVE_ROOMS.excludedConfirmedPurged)).toBe('on')
    expect(deriveChatMemoryDisplayState(POSITIVE_ROOMS.resumingTurningOff)).toBe('turning_off')
    expect(deriveChatMemoryDisplayState(POSITIVE_ROOMS.excludedCapabilityDropped)).toBe('refused')
    expect(deriveChatMemoryDisplayState(POSITIVE_ROOMS.ineligibleCompanyCos)).toBe('ineligible')
  })

  it('enforces §9.2 exact-generation send authority predicate (T6.4, T6.5, T6.6, T6.13)', () => {
    const confirmed = POSITIVE_ROOMS.excludedConfirmedPurged

    expect(
      isProtectedSendAuthorized({
        expectedRoomId: confirmed.roomId,
        expectedGeneration: confirmed.generation,
        room: confirmed
      })
    ).toBe(true)

    // T6.4: newer generation (even if excluded + confirmed at g+3) MUST hold.
    expect(
      isProtectedSendAuthorized({
        expectedRoomId: confirmed.roomId,
        expectedGeneration: 1,
        room: { ...confirmed, generation: 4 }
      })
    ).toBe(false)

    // T6.4 / T6.5: resuming or included MUST hold.
    expect(
      isProtectedSendAuthorized({
        expectedRoomId: confirmed.roomId,
        expectedGeneration: 2,
        room: POSITIVE_ROOMS.resumingTurningOff
      })
    ).toBe(false)
    expect(
      isProtectedSendAuthorized({
        expectedRoomId: confirmed.roomId,
        expectedGeneration: 3,
        room: POSITIVE_ROOMS.resumedIncluded
      })
    ).toBe(false)

    // Applying MUST hold.
    expect(
      isProtectedSendAuthorized({
        expectedRoomId: confirmed.roomId,
        expectedGeneration: 1,
        room: POSITIVE_ROOMS.excludedApplyingReconciling
      })
    ).toBe(false)

    // T6.6: capability dropped MUST hold.
    expect(
      isProtectedSendAuthorized({
        expectedRoomId: confirmed.roomId,
        expectedGeneration: 1,
        room: POSITIVE_ROOMS.excludedCapabilityDropped
      })
    ).toBe(false)

    // Successor roomId mismatch MUST hold.
    expect(
      isProtectedSendAuthorized({
        expectedRoomId: '!successor:chat.example',
        expectedGeneration: 1,
        room: confirmed
      })
    ).toBe(false)

    // Generation 0 is never a valid protected send generation.
    expect(
      isProtectedSendAuthorized({
        expectedRoomId: confirmed.roomId,
        expectedGeneration: 0,
        room: POSITIVE_ROOMS.absentRow
      })
    ).toBe(false)
  })
})
