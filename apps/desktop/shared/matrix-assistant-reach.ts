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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isMicro(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max
}

export function isAssistantReachAudienceMode(value: unknown): value is AssistantReachAudienceMode {
  return typeof value === 'string' && (ASSISTANT_REACH_AUDIENCE_MODES as readonly string[]).includes(value)
}

export function isValidAssistantReachAssistantId(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value)
}

/** A person's MXID (never an assistant or app, never the owner). */
export function isValidAssistantReachVisitorMxid(value: unknown, ownerMxid?: string): value is string {
  return (
    typeof value === 'string' &&
    new TextEncoder().encode(value).length <= 255 &&
    MXID_RE.test(value) &&
    !BOT_MXID_RE.test(value) &&
    value !== ownerMxid
  )
}

const REACH_KEYS = [
  'contactsReach',
  'contactMonthlyMicroUsd',
  'contactsMonthlyBudgetMicroUsd',
  'contactsAllocatedMicroUsd',
  'contactsSpendMicroUsd'
] as const

/**
 * The policy body, read or written. Extra keys are tolerated (the stranger fields belong to D3). The five
 * reach keys must be all present and well-formed, or all absent (`supported: false`); a half shape is refused.
 */
export function decodeAssistantReachPolicy(value: unknown): AssistantReachPolicy | null {
  if (!isPlainObject(value)) {
    return null
  }

  if (
    typeof value.revision !== 'number' ||
    !Number.isSafeInteger(value.revision) ||
    value.revision < 0 ||
    !isAssistantReachAudienceMode(value.audienceMode)
  ) {
    return null
  }

  const fundingReady = typeof value.fundingReady === 'boolean' ? value.fundingReady : null
  const present = REACH_KEYS.filter(key => Object.hasOwn(value, key))

  if (present.length === 0) {
    return {
      revision: value.revision,
      audienceMode: value.audienceMode,
      supported: false,
      contactsReach: false,
      contactMonthlyMicroUsd: ASSISTANT_REACH_DEFAULT_CONTACT_MONTHLY_MICRO_USD,
      contactsMonthlyBudgetMicroUsd: ASSISTANT_REACH_DEFAULT_MONTHLY_BUDGET_MICRO_USD,
      contactsAllocatedMicroUsd: 0,
      contactsSpendMicroUsd: 0,
      fundingReady
    }
  }

  if (
    present.length !== REACH_KEYS.length ||
    typeof value.contactsReach !== 'boolean' ||
    !isMicro(value.contactMonthlyMicroUsd, ASSISTANT_REACH_CONTACT_MONTHLY_MICRO_USD_MAX) ||
    !isMicro(value.contactsMonthlyBudgetMicroUsd, ASSISTANT_REACH_MONTHLY_BUDGET_MICRO_USD_MAX) ||
    !isMicro(value.contactsAllocatedMicroUsd, Number.MAX_SAFE_INTEGER) ||
    !isMicro(value.contactsSpendMicroUsd, Number.MAX_SAFE_INTEGER)
  ) {
    return null
  }

  return {
    revision: value.revision,
    audienceMode: value.audienceMode,
    supported: true,
    contactsReach: value.contactsReach && value.audienceMode !== 'only_me',
    // An unconfigured policy reads 0; the OD-6 defaults are what the first opt-in writes.
    contactMonthlyMicroUsd: value.contactMonthlyMicroUsd || ASSISTANT_REACH_DEFAULT_CONTACT_MONTHLY_MICRO_USD,
    contactsMonthlyBudgetMicroUsd: value.contactsMonthlyBudgetMicroUsd || ASSISTANT_REACH_DEFAULT_MONTHLY_BUDGET_MICRO_USD,
    contactsAllocatedMicroUsd: value.contactsAllocatedMicroUsd,
    contactsSpendMicroUsd: value.contactsSpendMicroUsd,
    fundingReady
  }
}

/** Shell's block reply: `{blocked: true, visitorMxid, blockAllAssistants, roomsRevoked, roomsTotal}`. */
export function decodeAssistantReachBlockReceipt(
  value: unknown,
  input: Pick<AssistantReachBlockInput, 'visitorMxid' | 'blockAllAssistants'>
): AssistantReachBlockReceipt | null {
  if (
    !isPlainObject(value) ||
    value.blocked !== true ||
    value.visitorMxid !== input.visitorMxid ||
    value.blockAllAssistants !== input.blockAllAssistants
  ) {
    return null
  }

  return { visitorMxid: input.visitorMxid, blockAllAssistants: input.blockAllAssistants }
}

/** Platform #1229 `GET .../contacts/blocks` reply: fail-closed if any entry violates its wire invariants. */
export function decodeAssistantReachBlocksResponse(value: unknown): AssistantReachBlocksResponse | null {
  if (!isPlainObject(value) || !Array.isArray(value.blocks)) {
    return null
  }

  const blocks: AssistantReachBlockEntry[] = []

  for (const item of value.blocks) {
    if (
      !isPlainObject(item) ||
      !isValidAssistantReachVisitorMxid(item.visitorMxid) ||
      typeof item.visitorPrincipal !== 'string' ||
      !UUID_RE.test(item.visitorPrincipal) ||
      typeof item.blockAllAssistants !== 'boolean' ||
      typeof item.blockedAt !== 'string' ||
      !item.blockedAt.length
    ) {
      return null
    }

    blocks.push({
      visitorMxid: item.visitorMxid,
      visitorPrincipal: item.visitorPrincipal,
      blockAllAssistants: item.blockAllAssistants,
      blockedAt: item.blockedAt
    })
  }

  return { blocks }
}

/**
 * Platform #1229 `POST .../contacts/unblock` reply: enforces `unblocked === !blocked`,
 * `blockedAllAssistants => blocked`, safe integer `clearedRows >= 0`, and matching `visitorMxid`.
 */
export function decodeAssistantReachUnblockResponse(
  value: unknown,
  expectedVisitorMxid: string,
  unblockAllAssistants = false
): AssistantReachUnblockResponse | null {
  if (
    !isPlainObject(value) ||
    typeof value.blocked !== 'boolean' ||
    typeof value.unblocked !== 'boolean' ||
    value.unblocked !== !value.blocked ||
    typeof value.blockedAllAssistants !== 'boolean' ||
    (value.blockedAllAssistants && !value.blocked) ||
    (unblockAllAssistants && value.blocked) ||
    typeof value.clearedRows !== 'number' ||
    !Number.isSafeInteger(value.clearedRows) ||
    value.clearedRows < 0 ||
    !isValidAssistantReachVisitorMxid(value.visitorMxid) ||
    value.visitorMxid !== expectedVisitorMxid
  ) {
    return null
  }

  return {
    blocked: value.blocked,
    unblocked: value.unblocked,
    visitorMxid: value.visitorMxid,
    blockedAllAssistants: value.blockedAllAssistants,
    clearedRows: value.clearedRows
  }
}

/** The renderer's input, validated by the same rules main applies before any request leaves the Mac. */
export function parseAssistantReachUpdateInput(value: unknown): AssistantReachUpdateInput | null {
  if (!isPlainObject(value)) {
    return null
  }

  const allowed = [
    'assistantId',
    'expectedRevision',
    'audienceMode',
    'contactsReach',
    'contactMonthlyMicroUsd',
    'contactsMonthlyBudgetMicroUsd'
  ]

  if (Object.keys(value).some(key => !allowed.includes(key))) {
    return null
  }

  if (
    !isValidAssistantReachAssistantId(value.assistantId) ||
    typeof value.expectedRevision !== 'number' ||
    !Number.isSafeInteger(value.expectedRevision) ||
    value.expectedRevision < 0 ||
    !isAssistantReachAudienceMode(value.audienceMode) ||
    typeof value.contactsReach !== 'boolean'
  ) {
    return null
  }

  const rawCap = value.contactMonthlyMicroUsd
  const rawBudget = value.contactsMonthlyBudgetMicroUsd

  if (rawCap !== undefined && !isMicro(rawCap, ASSISTANT_REACH_CONTACT_MONTHLY_MICRO_USD_MAX)) {
    return null
  }

  if (rawBudget !== undefined && !isMicro(rawBudget, ASSISTANT_REACH_MONTHLY_BUDGET_MICRO_USD_MAX)) {
    return null
  }

  const cap = rawCap as number | undefined
  const budget = rawBudget as number | undefined

  if (value.contactsReach) {
    if (value.audienceMode === 'only_me') {
      return null
    }

    if (cap !== undefined && cap < 1) {
      return null
    }

    if (cap !== undefined && budget !== undefined && budget < cap) {
      return null
    }
  }

  return {
    assistantId: value.assistantId,
    expectedRevision: value.expectedRevision,
    audienceMode: value.audienceMode,
    contactsReach: value.contactsReach,
    ...(cap !== undefined ? { contactMonthlyMicroUsd: cap } : {}),
    ...(budget !== undefined ? { contactsMonthlyBudgetMicroUsd: budget } : {})
  }
}

export function parseAssistantReachBlockInput(value: unknown, ownerMxid?: string): AssistantReachBlockInput | null {
  if (
    !isPlainObject(value) ||
    Object.keys(value).some(key => !['assistantId', 'visitorMxid', 'blockAllAssistants'].includes(key)) ||
    !isValidAssistantReachAssistantId(value.assistantId) ||
    !isValidAssistantReachVisitorMxid(value.visitorMxid, ownerMxid) ||
    typeof value.blockAllAssistants !== 'boolean'
  ) {
    return null
  }

  return { assistantId: value.assistantId, visitorMxid: value.visitorMxid, blockAllAssistants: value.blockAllAssistants }
}

/** Platform #1229 unblock input: strict allowed keys only (`assistantId`, `visitorMxid`, optional boolean `unblockAllAssistants`). */
export function parseAssistantReachUnblockInput(
  value: unknown,
  ownerMxid?: string
): AssistantReachUnblockInput | null {
  if (
    !isPlainObject(value) ||
    Object.keys(value).some(key => !['assistantId', 'visitorMxid', 'unblockAllAssistants'].includes(key)) ||
    !isValidAssistantReachAssistantId(value.assistantId) ||
    !isValidAssistantReachVisitorMxid(value.visitorMxid, ownerMxid) ||
    (value.unblockAllAssistants !== undefined && typeof value.unblockAllAssistants !== 'boolean')
  ) {
    return null
  }

  return {
    assistantId: value.assistantId,
    visitorMxid: value.visitorMxid,
    ...(typeof value.unblockAllAssistants === 'boolean' ? { unblockAllAssistants: value.unblockAllAssistants } : {})
  }
}

const ROOM_ID_RE = /^![^\s:]{1,255}:[^\s]{1,255}$/

/** `{ownerMxid}` and nothing else; a person who is not the caller (Shell's own `isHumanMxid` plus self). */
export function parseContactAssistantStartInput(value: unknown, callerMxid?: string): ContactAssistantStartInput | null {
  if (
    !isPlainObject(value) ||
    Object.keys(value).some(key => key !== 'ownerMxid') ||
    !isValidAssistantReachVisitorMxid(value.ownerMxid, callerMxid)
  ) {
    return null
  }

  return { ownerMxid: value.ownerMxid }
}

function displayName(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() && value.length <= 1024 ? value.trim() : undefined
}

/**
 * Shell's `200` for `POST /public-agents/start`. The room is required and must be a room ID; `state`, `reused`
 * and `attribution` are read when well-formed, and extra keys (including `sessionId`) are ignored. An attribution
 * naming someone other than the person asked about is refused: that chat is not the one the owner chose.
 */
export function decodeContactAssistantStart(value: unknown, ownerMxid: string): ContactAssistantStart | null {
  if (!isPlainObject(value) || typeof value.room !== 'string' || !ROOM_ID_RE.test(value.room)) {
    return null
  }

  let attribution: ContactAssistantStart['attribution']

  if (value.attribution !== undefined && value.attribution !== null) {
    if (!isPlainObject(value.attribution) || value.attribution.ownerMxid !== ownerMxid) {
      return null
    }

    const owner = displayName(value.attribution.ownerDisplayName)
    const assistant = displayName(value.attribution.assistantDisplayName)
    attribution = {
      ownerMxid,
      ...(owner ? { ownerDisplayName: owner } : {}),
      ...(assistant ? { assistantDisplayName: assistant } : {})
    }
  }

  return {
    room: value.room,
    ...(value.state === 'active' || value.state === 'preparing' ? { state: value.state } : {}),
    ...(typeof value.reused === 'boolean' ? { reused: value.reused } : {}),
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
