/**
 * D2 (`REQ-AGENT-DEFAULT-REACHABILITY-01`, Track 2A): "Let saved contacts message my assistant".
 *
 * Desktop half of Platform #1220 (Contacts W2, migration 0643), matched 1:1:
 *
 * - `GET  /api/matrix/v1/agents/:assistantId/access-policy` reads the assistant's audience policy. With
 *   `ATUM_MATRIX_CONTACT_REACH_ENABLED` on, it carries `contactsReach`, `contactMonthlyMicroUsd`,
 *   `contactsMonthlyBudgetMicroUsd`, `contactsAllocatedMicroUsd` and `contactsSpendMicroUsd`. With it off,
 *   Shell strips those five keys (legacy shape), so this client reports `supported: false`.
 * - `PUT  /api/matrix/v1/agents/:assistantId/access-policy` with `{expectedRevision, audienceMode, contactsReach?,
 *   contactMonthlyMicroUsd?, contactsMonthlyBudgetMicroUsd?}`. `only_me` with `contactsReach: true` is refused,
 *   so turning reach on from `only_me` moves the audience to `friends` (saved contacts and allowed friends).
 * - `POST /api/matrix/v1/agents/:assistantId/contacts/block` with `{visitorMxid, blockAllAssistants, leaveRoom}`.
 *   The database block is authoritative; Matrix leave is best effort.
 * - `GET  /api/matrix/v1/agents/:assistantId/contacts/blocks` (Platform #1229, migration 0645) returns active
 *   per-assistant and global (`blockAllAssistants`) blocks for this assistant.
 * - `POST /api/matrix/v1/agents/:assistantId/contacts/unblock` (Platform #1229, migration 0645) with
 *   `{visitorMxid, unblockAllAssistants?}` returns the authoritative post-unblock block status.
 *
 * - `POST /api/matrix/v1/public-agents/start` with exactly `{ownerMxid}` (REQ-CONTACTS-MESSAGE-ASSISTANT-01): the
 *   initiator side. It opens (or reuses) a chat with a saved contact's assistant and answers
 *   `{room, state, sessionId, attribution, reused}`. Every refusal (`403`/`404`) reads the same to the caller, so the
 *   renderer never learns whether that person saved them, turned reach off, or blocked them.
 *
 * Dark-ship: an older Shell (`404`), a switched-off Shell (`503` `matrix_503`), or a policy read without the
 * reach fields all fail closed to "not offered", never to a guessed "Off".
 */

import { z } from 'zod'

/** Owner decision OD-6: US$0.50 per contact, US$10 a month in total (micro-USD). */
export const ASSISTANT_REACH_DEFAULT_CONTACT_MONTHLY_MICRO_USD = 500_000
export const ASSISTANT_REACH_DEFAULT_MONTHLY_BUDGET_MICRO_USD = 10_000_000
/** Shell's accepted ranges (`matrix-strangers.ts`, 0643 checks). */
export const ASSISTANT_REACH_CONTACT_MONTHLY_MICRO_USD_MAX = 10_000_000
export const ASSISTANT_REACH_MONTHLY_BUDGET_MICRO_USD_MAX = 50_000_000

export const ASSISTANT_REACH_AUDIENCE_MODES = ['only_me', 'friends', 'anyone_requests', 'anyone_front_desk'] as const
export type AssistantReachAudienceMode = (typeof ASSISTANT_REACH_AUDIENCE_MODES)[number]

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MXID_RE = /^@[^\s,]{1,255}:[^\s,]{1,255}$/
const BOT_MXID_RE = /^@(?:agent|app)-/i
const ROOM_ID_RE = /^![^\s:]{1,255}:[^\s]{1,255}$/
const utf8Encoder = new TextEncoder()

/** The assistant's audience policy, normalized. `supported` is false while Shell hides the reach fields. */
export interface AssistantReachPolicy {
  revision: number
  audienceMode: AssistantReachAudienceMode
  supported: boolean
  /** Effective reach: the owner's switch and an audience other than `only_me` (plan §6.1). */
  contactsReach: boolean
  contactMonthlyMicroUsd: number
  contactsMonthlyBudgetMicroUsd: number
  contactsAllocatedMicroUsd: number
  contactsSpendMicroUsd: number
  fundingReady: boolean | null
}

export interface AssistantReachUpdateInput {
  assistantId: string
  expectedRevision: number
  audienceMode: AssistantReachAudienceMode
  contactsReach: boolean
  contactMonthlyMicroUsd?: number
  contactsMonthlyBudgetMicroUsd?: number
}

export interface AssistantReachBlockInput {
  assistantId: string
  visitorMxid: string
  blockAllAssistants: boolean
}

export interface AssistantReachBlockReceipt {
  visitorMxid: string
  blockAllAssistants: boolean
}

export interface AssistantReachBlockEntry {
  visitorMxid: string
  visitorPrincipal: string
  blockAllAssistants: boolean
  blockedAt: string
}

export interface AssistantReachBlocksResponse {
  blocks: AssistantReachBlockEntry[]
}

export interface AssistantReachUnblockInput {
  assistantId: string
  visitorMxid: string
  unblockAllAssistants?: boolean
}

export interface AssistantReachUnblockResponse {
  blocked: boolean
  unblocked: boolean
  visitorMxid: string
  blockedAllAssistants: boolean
  clearedRows: number
}

export type AssistantReachErrorCode =
  | 'invalid'
  | 'authentication'
  | 'denied'
  /** Older Shell without the route. */
  | 'unsupported'
  /** Shell answered `matrix_503`: the feature is switched off or the assistant is not open for it. */
  | 'disabled'
  | 'conflict'
  | 'funding_required'
  | 'payment_selection_required'
  | 'assistant_not_ready'
  | 'budget_below_allocated'
  | 'rate_limited'
  | 'unavailable'

export interface AssistantReachFailure {
  ok: false
  code: AssistantReachErrorCode
  /** `budget_below_allocated` only: what is already reserved this month. */
  allocatedMicroUsd?: number
  retryAfterSeconds?: number
}

export type AssistantReachReadResult = { ok: true; policy: AssistantReachPolicy } | AssistantReachFailure
export type AssistantReachUpdateResult = { ok: true; policy: AssistantReachPolicy } | AssistantReachFailure
export type AssistantReachBlockResult = { ok: true; receipt: AssistantReachBlockReceipt } | AssistantReachFailure
export type AssistantReachBlocksResult = { ok: true; blocks: AssistantReachBlockEntry[] } | AssistantReachFailure
export type AssistantReachUnblockResult = { ok: true; receipt: AssistantReachUnblockResponse } | AssistantReachFailure

/** `POST /public-agents/start` input: only the contact (a person, never oneself, an assistant or an app). */
export interface ContactAssistantStartInput {
  ownerMxid: string
}

export interface ContactAssistantStart {
  /** The chat with that person's assistant. */
  room: string
  /** `preparing` while their assistant is still getting ready; absent when Shell sent a value this build does not know. */
  state?: 'active' | 'preparing'
  /** True when an earlier chat with the same assistant was reopened. */
  reused?: boolean
  attribution?: {
    ownerMxid: string
    ownerDisplayName?: string
    assistantDisplayName?: string
  }
}

export type ContactAssistantStartResult = { ok: true; start: ContactAssistantStart } | AssistantReachFailure

export interface AssistantReachBridgeIdentity {
  userId: string
  deviceId: string
}

export interface MatrixAssistantReachBridge {
  read(assistantId: string, identity?: AssistantReachBridgeIdentity): Promise<AssistantReachReadResult>
  update(input: AssistantReachUpdateInput, identity?: AssistantReachBridgeIdentity): Promise<AssistantReachUpdateResult>
  block(input: AssistantReachBlockInput, identity?: AssistantReachBridgeIdentity): Promise<AssistantReachBlockResult>
  listBlocks(assistantId: string, identity?: AssistantReachBridgeIdentity): Promise<AssistantReachBlocksResult>
  unblock(input: AssistantReachUnblockInput, identity?: AssistantReachBridgeIdentity): Promise<AssistantReachUnblockResult>
  /** Optional so an older preload (or a test double) without it hides the action instead of failing. */
  startContactAssistant?(
    input: ContactAssistantStartInput,
    identity?: AssistantReachBridgeIdentity
  ): Promise<ContactAssistantStartResult>
}

const zUuid = z.string().regex(UUID_RE)
const zSafeNonNegInt = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)
const zAudienceMode = z.enum(ASSISTANT_REACH_AUDIENCE_MODES)
const zContactMicro = z.number().int().min(0).max(ASSISTANT_REACH_CONTACT_MONTHLY_MICRO_USD_MAX)
const zBudgetMicro = z.number().int().min(0).max(ASSISTANT_REACH_MONTHLY_BUDGET_MICRO_USD_MAX)
const zRoomId = z.string().regex(ROOM_ID_RE)
const zVisitorMxid = z.string().refine(v => utf8Encoder.encode(v).length <= 255 && MXID_RE.test(v) && !BOT_MXID_RE.test(v))

const visitorMxidSchema = (ownerMxid?: string) =>
  ownerMxid === undefined ? zVisitorMxid : zVisitorMxid.refine(v => v !== ownerMxid)

export function isAssistantReachAudienceMode(value: unknown): value is AssistantReachAudienceMode {
  return zAudienceMode.safeParse(value).success
}

export function isValidAssistantReachAssistantId(value: unknown): value is string {
  return zUuid.safeParse(value).success
}

/** A person's MXID (never an assistant or app, never the owner). */
export function isValidAssistantReachVisitorMxid(value: unknown, ownerMxid?: string): value is string {
  return visitorMxidSchema(ownerMxid).safeParse(value).success
}

const REACH_KEYS = [
  'contactsReach',
  'contactMonthlyMicroUsd',
  'contactsMonthlyBudgetMicroUsd',
  'contactsAllocatedMicroUsd',
  'contactsSpendMicroUsd'
] as const

const PolicyBaseSchema = z.object({
  revision: zSafeNonNegInt,
  audienceMode: zAudienceMode,
  fundingReady: z.unknown().optional()
})

const PolicyReachFieldsSchema = z.object({
  contactsReach: z.boolean(),
  contactMonthlyMicroUsd: zContactMicro,
  contactsMonthlyBudgetMicroUsd: zBudgetMicro,
  contactsAllocatedMicroUsd: zSafeNonNegInt,
  contactsSpendMicroUsd: zSafeNonNegInt
})

/**
 * The policy body, read or written. Extra keys are tolerated (the stranger fields belong to D3). The five
 * reach keys must be all present and well-formed, or all absent (`supported: false`); a half shape is refused.
 */
export function decodeAssistantReachPolicy(value: unknown): AssistantReachPolicy | null {
  const base = PolicyBaseSchema.safeParse(value)

  if (!base.success) {
    return null
  }

  const record = value as Record<string, unknown>
  const fundingReady = typeof base.data.fundingReady === 'boolean' ? base.data.fundingReady : null
  const present = REACH_KEYS.filter(key => Object.hasOwn(record, key))

  if (present.length === 0) {
    return {
      revision: base.data.revision,
      audienceMode: base.data.audienceMode,
      supported: false,
      contactsReach: false,
      contactMonthlyMicroUsd: ASSISTANT_REACH_DEFAULT_CONTACT_MONTHLY_MICRO_USD,
      contactsMonthlyBudgetMicroUsd: ASSISTANT_REACH_DEFAULT_MONTHLY_BUDGET_MICRO_USD,
      contactsAllocatedMicroUsd: 0,
      contactsSpendMicroUsd: 0,
      fundingReady
    }
  }

  if (present.length !== REACH_KEYS.length) {
    return null
  }

  const reach = PolicyReachFieldsSchema.safeParse(value)

  if (!reach.success) {
    return null
  }

  return {
    revision: base.data.revision,
    audienceMode: base.data.audienceMode,
    supported: true,
    contactsReach: reach.data.contactsReach && base.data.audienceMode !== 'only_me',
    // An unconfigured policy reads 0; the OD-6 defaults are what the first opt-in writes.
    contactMonthlyMicroUsd: reach.data.contactMonthlyMicroUsd || ASSISTANT_REACH_DEFAULT_CONTACT_MONTHLY_MICRO_USD,
    contactsMonthlyBudgetMicroUsd:
      reach.data.contactsMonthlyBudgetMicroUsd || ASSISTANT_REACH_DEFAULT_MONTHLY_BUDGET_MICRO_USD,
    contactsAllocatedMicroUsd: reach.data.contactsAllocatedMicroUsd,
    contactsSpendMicroUsd: reach.data.contactsSpendMicroUsd,
    fundingReady
  }
}

const BlockReceiptSchema = z.object({
  blocked: z.literal(true),
  visitorMxid: z.string(),
  blockAllAssistants: z.boolean()
})

/** Shell's block reply: `{blocked: true, visitorMxid, blockAllAssistants, roomsRevoked, roomsTotal}`. */
export function decodeAssistantReachBlockReceipt(
  value: unknown,
  input: Pick<AssistantReachBlockInput, 'visitorMxid' | 'blockAllAssistants'>
): AssistantReachBlockReceipt | null {
  const parsed = BlockReceiptSchema.safeParse(value)

  if (
    !parsed.success ||
    parsed.data.visitorMxid !== input.visitorMxid ||
    parsed.data.blockAllAssistants !== input.blockAllAssistants
  ) {
    return null
  }

  return { visitorMxid: input.visitorMxid, blockAllAssistants: input.blockAllAssistants }
}

const BlocksResponseSchema = z.object({
  blocks: z.array(
    z.object({
      visitorMxid: zVisitorMxid,
      visitorPrincipal: zUuid,
      blockAllAssistants: z.boolean(),
      blockedAt: z.string().min(1)
    })
  )
})

/** Platform #1229 `GET .../contacts/blocks` reply: fail-closed if any entry violates its wire invariants. */
export function decodeAssistantReachBlocksResponse(value: unknown): AssistantReachBlocksResponse | null {
  const parsed = BlocksResponseSchema.safeParse(value)

  return parsed.success ? (parsed.data as AssistantReachBlocksResponse) : null
}

const UnblockResponseSchema = z
  .object({
    blocked: z.boolean(),
    unblocked: z.boolean(),
    visitorMxid: zVisitorMxid,
    blockedAllAssistants: z.boolean(),
    clearedRows: zSafeNonNegInt
  })
  .refine(row => row.unblocked === !row.blocked && (!row.blockedAllAssistants || row.blocked))

/**
 * Platform #1229 `POST .../contacts/unblock` reply: enforces `unblocked === !blocked`,
 * `blockedAllAssistants => blocked`, safe integer `clearedRows >= 0`, and matching `visitorMxid`.
 */
export function decodeAssistantReachUnblockResponse(
  value: unknown,
  expectedVisitorMxid: string,
  unblockAllAssistants = false
): AssistantReachUnblockResponse | null {
  const parsed = UnblockResponseSchema.safeParse(value)

  if (
    !parsed.success ||
    parsed.data.visitorMxid !== expectedVisitorMxid ||
    (unblockAllAssistants && parsed.data.blocked)
  ) {
    return null
  }

  return parsed.data as AssistantReachUnblockResponse
}

const UpdateInputSchema = z
  .strictObject({
    assistantId: zUuid,
    expectedRevision: zSafeNonNegInt,
    audienceMode: zAudienceMode,
    contactsReach: z.boolean(),
    contactMonthlyMicroUsd: zContactMicro.optional(),
    contactsMonthlyBudgetMicroUsd: zBudgetMicro.optional()
  })
  .superRefine((input, ctx) => {
    if (!input.contactsReach) {
      return
    }

    if (
      input.audienceMode === 'only_me' ||
      (input.contactMonthlyMicroUsd !== undefined && input.contactMonthlyMicroUsd < 1) ||
      (input.contactMonthlyMicroUsd !== undefined &&
        input.contactsMonthlyBudgetMicroUsd !== undefined &&
        input.contactsMonthlyBudgetMicroUsd < input.contactMonthlyMicroUsd)
    ) {
      ctx.addIssue({ code: 'custom', message: 'invalid reach update bounds' })
    }
  })

/** The renderer's input, validated by the same rules main applies before any request leaves the Mac. */
export function parseAssistantReachUpdateInput(value: unknown): AssistantReachUpdateInput | null {
  const parsed = UpdateInputSchema.safeParse(value)

  if (!parsed.success) {
    return null
  }

  const d = parsed.data

  return {
    assistantId: d.assistantId,
    expectedRevision: d.expectedRevision,
    audienceMode: d.audienceMode,
    contactsReach: d.contactsReach,
    ...(d.contactMonthlyMicroUsd !== undefined ? { contactMonthlyMicroUsd: d.contactMonthlyMicroUsd } : {}),
    ...(d.contactsMonthlyBudgetMicroUsd !== undefined
      ? { contactsMonthlyBudgetMicroUsd: d.contactsMonthlyBudgetMicroUsd }
      : {})
  }
}

export function parseAssistantReachBlockInput(value: unknown, ownerMxid?: string): AssistantReachBlockInput | null {
  const parsed = z
    .strictObject({
      assistantId: zUuid,
      visitorMxid: visitorMxidSchema(ownerMxid),
      blockAllAssistants: z.boolean()
    })
    .safeParse(value)

  return parsed.success ? (parsed.data as AssistantReachBlockInput) : null
}

/** Platform #1229 unblock input: strict allowed keys only (`assistantId`, `visitorMxid`, optional boolean `unblockAllAssistants`). */
export function parseAssistantReachUnblockInput(
  value: unknown,
  ownerMxid?: string
): AssistantReachUnblockInput | null {
  const parsed = z
    .strictObject({
      assistantId: zUuid,
      visitorMxid: visitorMxidSchema(ownerMxid),
      unblockAllAssistants: z.boolean().optional()
    })
    .safeParse(value)

  if (!parsed.success) {
    return null
  }

  return {
    assistantId: parsed.data.assistantId,
    visitorMxid: parsed.data.visitorMxid,
    ...(parsed.data.unblockAllAssistants !== undefined
      ? { unblockAllAssistants: parsed.data.unblockAllAssistants }
      : {})
  }
}

/** `{ownerMxid}` and nothing else; a person who is not the caller (Shell's own `isHumanMxid` plus self). */
export function parseContactAssistantStartInput(value: unknown, callerMxid?: string): ContactAssistantStartInput | null {
  const parsed = z.strictObject({ ownerMxid: visitorMxidSchema(callerMxid) }).safeParse(value)

  return parsed.success ? (parsed.data as ContactAssistantStartInput) : null
}

function displayName(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() && value.length <= 1024 ? value.trim() : undefined
}

const ContactStartEnvelopeSchema = z.object({
  room: zRoomId,
  state: z.unknown().optional(),
  reused: z.unknown().optional(),
  attribution: z.unknown().optional()
})

const ContactStartAttributionSchema = z.object({
  ownerMxid: z.string(),
  ownerDisplayName: z.unknown().optional(),
  assistantDisplayName: z.unknown().optional()
})

/**
 * Shell's `200` for `POST /public-agents/start`. The room is required and must be a room ID; `state`, `reused`
 * and `attribution` are read when well-formed, and extra keys (including `sessionId`) are ignored. An attribution
 * naming someone other than the person asked about is refused: that chat is not the one the owner chose.
 */
export function decodeContactAssistantStart(value: unknown, ownerMxid: string): ContactAssistantStart | null {
  const parsed = ContactStartEnvelopeSchema.safeParse(value)

  if (!parsed.success) {
    return null
  }

  let attribution: ContactAssistantStart['attribution']

  if (parsed.data.attribution !== undefined && parsed.data.attribution !== null) {
    const rawAttr = ContactStartAttributionSchema.safeParse(parsed.data.attribution)

    if (!rawAttr.success || rawAttr.data.ownerMxid !== ownerMxid) {
      return null
    }

    const owner = displayName(rawAttr.data.ownerDisplayName)
    const assistant = displayName(rawAttr.data.assistantDisplayName)
    attribution = {
      ownerMxid,
      ...(owner ? { ownerDisplayName: owner } : {}),
      ...(assistant ? { assistantDisplayName: assistant } : {})
    }
  }

  return {
    room: parsed.data.room,
    ...(parsed.data.state === 'active' || parsed.data.state === 'preparing' ? { state: parsed.data.state } : {}),
    ...(typeof parsed.data.reused === 'boolean' ? { reused: parsed.data.reused } : {}),
    ...(attribution ? { attribution } : {})
  }
}

/** `US$0.50`, `US$10`: the locked copy's own currency form. */
export function formatAssistantReachMicroUsd(micro: number): string {
  const whole = Math.floor(micro / 1_000_000)
  const rest = micro % 1_000_000

  if (!rest) {
    return `US$${whole}`
  }

  const fraction = String(rest).padStart(6, '0').replace(/0+$/u, '').padEnd(2, '0')

  return `US$${whole}.${fraction}`
}

/** `"0.50"` → 500000; nothing for an unreadable or out-of-range amount. */
export function parseAssistantReachDollars(text: string, max: number): number | undefined {
  const trimmed = text.trim().replace(/^US\$|^\$/u, '')

  if (!/^\d{1,3}(?:\.\d{1,6})?$/u.test(trimmed)) {
    return undefined
  }

  const micro = Math.round(Number(trimmed) * 1_000_000)

  return micro >= 1 && micro <= max ? micro : undefined
}
