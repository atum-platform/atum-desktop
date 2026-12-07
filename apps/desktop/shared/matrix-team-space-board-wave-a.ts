import { z } from 'zod'

/**
 * Teamspace Wave A board (REQ-TEAMSPACE-ARCH-01) on the Shell's native route
 * `POST /companies/{companyId}/board/wave-a`: one closed JSON command per request.
 *
 * The route is flag-gated: while it answers 404 to a grouped read the desktop keeps the existing board
 * (company-board.tsx) and shows nothing of Wave A. Every write names the revision it was read at; a stale
 * one answers 409 and the person reloads. Approvals expire after 15 minutes and pin the card revision and
 * the payload's SHA-256, so a reviewer always approves the exact payload shown on the card.
 *
 * Main validates each command against the closed schema below before it leaves the Mac, and parses each
 * answer into the plain shapes here; the renderer only ever sees those shapes.
 */

export const WAVE_A_LENSES = ['board', 'triage', 'needs_me', 'running', 'waiting'] as const
export const WAVE_A_GROUP_BY = ['state_group', 'priority'] as const
export const WAVE_A_SORTS = ['rank', 'due', 'priority', 'updated'] as const
/** Priorities a write may set. Older cards can still read `normal` (the pre-Wave-A default). */
export const WAVE_A_PRIORITIES = ['none', 'low', 'medium', 'high', 'urgent'] as const
export const WAVE_A_READ_PRIORITIES = ['none', 'low', 'normal', 'medium', 'high', 'urgent'] as const
export const WAVE_A_STATE_GROUPS = ['triage', 'backlog', 'started', 'blocked', 'completed', 'cancelled'] as const
export const WAVE_A_STATUSES = ['suggested', 'to_do', 'in_progress', 'blocked', 'done', 'cancelled'] as const
export const WAVE_A_DISPLAY_PROPERTIES = ['short_key', 'status', 'priority', 'owners', 'due', 'labels', 'executor', 'ball'] as const
export const WAVE_A_APPROVAL_KINDS = ['workspace_tools', 'shared_publish', 'spend_override', 'external_send'] as const
export const WAVE_A_APPROVAL_STATES = ['pending', 'approved', 'rejected', 'expired', 'consumed'] as const
export const WAVE_A_DOC_KINDS = ['source', 'artifact', 'reference'] as const
export const WAVE_A_VIEW_SCOPES = ['personal', 'channel', 'company'] as const
export const WAVE_A_BALL_REASONS = [
  'triage', 'needs_action', 'review_needed', 'approval_needed', 'bot_running', 'waiting_funding',
  'blocked_dependency', 'done', 'cancelled'
] as const

export const WAVE_A_LIMITS = Object.freeze({
  pageCards: 100,
  defaultPageCards: 25,
  labels: 10,
  labelCharacters: 32,
  viewName: 100,
  summary: 400,
  docPath: 768,
  approvalMinutes: 15
} as const)

/** Company GBrain folders a card may link into (canonical paths only). */
export const WAVE_A_DOC_ROOTS = ['/Shared/', '/Leadership/', '/OwnerAdmin/', '/Channels/'] as const

export type WaveALens = (typeof WAVE_A_LENSES)[number]
export type WaveAGroupBy = (typeof WAVE_A_GROUP_BY)[number]
export type WaveASort = (typeof WAVE_A_SORTS)[number]
export type WaveAPriority = (typeof WAVE_A_PRIORITIES)[number]
export type WaveAReadPriority = (typeof WAVE_A_READ_PRIORITIES)[number]
export type WaveAStateGroup = (typeof WAVE_A_STATE_GROUPS)[number]
export type WaveAStatus = (typeof WAVE_A_STATUSES)[number]
export type WaveADisplayProperty = (typeof WAVE_A_DISPLAY_PROPERTIES)[number]
export type WaveAApprovalKind = (typeof WAVE_A_APPROVAL_KINDS)[number]
export type WaveAApprovalState = (typeof WAVE_A_APPROVAL_STATES)[number]
export type WaveADocKind = (typeof WAVE_A_DOC_KINDS)[number]
export type WaveAViewScope = (typeof WAVE_A_VIEW_SCOPES)[number]

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u
const uuid = z.string().regex(UUID_PATTERN)
const shortKey = z.string().regex(/^[A-Z0-9]{2,6}-[1-9][0-9]{0,18}$/u)
const revision = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)
const category = z.string().regex(/^[a-z][a-z0-9_-]{0,47}$/u)
const label = z.string().min(1).max(WAVE_A_LIMITS.labelCharacters)

const docPath = z.string().min(9).max(WAVE_A_LIMITS.docPath)
  .refine(value => WAVE_A_DOC_ROOTS.some(root => value.startsWith(root)) && !value.includes('/../') && !value.includes('//'))

const payload = z.looseObject({ agentId: uuid, category })

export const WaveAFiltersSchema = z.strictObject({
  priority: z.enum(WAVE_A_PRIORITIES).optional(),
  channelId: uuid.optional(),
  projectId: uuid.optional(),
  executorBot: uuid.optional(),
  label: label.optional()
})
export type WaveAFilters = z.infer<typeof WaveAFiltersSchema>

export const WaveAViewDefinitionSchema = z.strictObject({
  layout: z.enum(['board', 'list']),
  group_by: z.enum(WAVE_A_GROUP_BY),
  sort: z.enum(WAVE_A_SORTS),
  filters: WaveAFiltersSchema,
  display_properties: z.array(z.enum(WAVE_A_DISPLAY_PROPERTIES)).max(8)
})
export type WaveAViewDefinition = z.infer<typeof WaveAViewDefinitionSchema>

export const WaveAPatchSchema = z.strictObject({
  status: z.enum(['cancelled', 'to_do']).optional(),
  priority: z.enum(WAVE_A_PRIORITIES).optional(),
  labels: z.array(label).max(WAVE_A_LIMITS.labels).optional(),
  sortRank: z.string().regex(/^[0-9A-Za-z]{1,64}$/u).optional(),
  snoozedUntil: z.iso.datetime().nullable().optional(),
  duplicateOfCard: uuid.nullable().optional(),
  parentCard: uuid.nullable().optional(),
  executorBot: uuid.nullable().optional(),
  acceptanceCriteria: z.string().min(1).max(4000).nullable().optional(),
  spendCeilingMicroUsd: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable().optional(),
  executionCategory: category.nullable().optional(),
  requiresApproval: z.boolean().optional()
}).refine(value => Object.keys(value).length > 0)
export type WaveAPatch = z.infer<typeof WaveAPatchSchema>

const cardRef = { cardId: uuid, expectedRevision: revision }

/** The closed command set; main refuses anything else before it reaches the Shell. */
export const WaveACommandSchema = z.discriminatedUnion('operation', [
  z.strictObject({
    operation: z.literal('list'),
    lens: z.enum(WAVE_A_LENSES).optional(),
    sort: z.enum(WAVE_A_SORTS).optional(),
    groupBy: z.enum(WAVE_A_GROUP_BY).optional(),
    limit: z.number().int().min(1).max(WAVE_A_LIMITS.pageCards).optional(),
    filters: WaveAFiltersSchema.optional(),
    cursors: z.record(z.string().max(16), z.string().max(103)).optional()
  }),
  z.strictObject({ operation: z.literal('card'), cardId: uuid }),
  z.strictObject({ operation: z.literal('key'), shortKey }),
  z.strictObject({ operation: z.literal('backlinks'), docPath }),
  z.strictObject({ operation: z.literal('patch'), ...cardRef, patch: WaveAPatchSchema }),
  z.strictObject({ operation: z.enum(['block', 'unblock']), ...cardRef, targetCard: uuid }),
  z.strictObject({ operation: z.enum(['link_doc', 'unlink_doc']), ...cardRef, docPath, linkKind: z.enum(WAVE_A_DOC_KINDS) }),
  z.strictObject({
    operation: z.literal('request'),
    ...cardRef,
    kind: z.enum(WAVE_A_APPROVAL_KINDS),
    payload,
    requestedBot: uuid.optional(),
    summary: z.string().trim().min(1).max(WAVE_A_LIMITS.summary)
  }),
  z.strictObject({ operation: z.enum(['approve', 'reject']), cardId: uuid, id: uuid }),
  z.strictObject({ operation: z.literal('execution_options'), cardId: uuid }),
  z.strictObject({
    operation: z.literal('assign'),
    cardId: uuid,
    dispatchId: uuid,
    cardRevision: revision,
    agentId: uuid,
    category,
    action: z.strictObject({ approvalId: uuid, approvalKind: z.enum(WAVE_A_APPROVAL_KINDS), actionPayload: payload }).optional()
  }),
  z.strictObject({ operation: z.literal('views') }),
  z.strictObject({
    operation: z.literal('create_view'),
    scope: z.enum(WAVE_A_VIEW_SCOPES),
    channelId: uuid.optional(),
    name: z.string().trim().min(1).max(WAVE_A_LIMITS.viewName),
    definition: WaveAViewDefinitionSchema
  }),
  z.strictObject({
    operation: z.literal('update_view'),
    id: uuid,
    expectedRevision: revision,
    name: z.string().trim().min(1).max(WAVE_A_LIMITS.viewName),
    definition: WaveAViewDefinitionSchema
  }),
  z.strictObject({ operation: z.literal('delete_view'), id: uuid, expectedRevision: revision })
])
export type WaveACommand = z.infer<typeof WaveACommandSchema>
export type WaveAOperation = WaveACommand['operation']

/* ------------------------------------------------------------------ answers */

export interface WaveABall {
  kind: 'human' | 'bot' | 'unassigned'
  reason: string
  /** A member ref for a human, an agent id for a bot. */
  actor: string | null
}

export interface WaveAApproval {
  id: string
  kind: WaveAApprovalKind
  summary: string
  payloadDigest: string
  /** Shown only to the requester and to people who can decide; otherwise null. */
  payload: Record<string, unknown> | null
  state: WaveAApprovalState
  requiredTier: 'owner_admin' | 'leadership'
  expiresAt: string
  decidedAt: string | null
  canDecide: boolean
}

export interface WaveADocLink {
  path: string
  kind: WaveADocKind
}

export type WaveADue = { kind: 'date'; date: string } | { kind: 'instant'; at: string }

export interface WaveACard {
  cardId: string
  shortKey: string
  revision: number
  title: string
  description: string | null
  status: WaveAStatus
  stateGroup: WaveAStateGroup
  priority: WaveAReadPriority
  labels: string[]
  owners: string[]
  primaryOwner: string | null
  /** Read so an owner edit (on the native board command) can send participants back unchanged. */
  participants: string[]
  due: WaveADue | null
  projectId: string | null
  channelId: string | null
  snoozedUntil: string | null
  executorBot: string | null
  acceptanceCriteria: string | null
  executionCategory: string | null
  requiresApproval: boolean
  ball: WaveABall | null
  parentCard: string | null
  duplicateOfCard: string | null
  children: string[]
  blocks: string[]
  blockedBy: string[]
  approvals: WaveAApproval[]
  documents: WaveADocLink[]
  canEdit: boolean
  updatedAt: string | null
}

export interface WaveAGroup {
  group: string
  count: number
  cards: WaveACard[]
  nextCursor: string | null
}

export interface WaveAListPage {
  boardId: string
  revision: number
  keyPrefix: string
  groups: WaveAGroup[]
}

export interface WaveABacklink {
  id: string
  shortKey: string
  title: string
  kind: WaveADocKind
}

export interface WaveASavedView {
  id: string
  scope: WaveAViewScope
  channel: string | null
  name: string
  definition: WaveAViewDefinition
  revision: number
}

export interface WaveAExecutionCategory {
  category: string
  label: string
  autoComplete: boolean
  spendsMoney: boolean
  externalSend: boolean
}

export interface WaveAExecutionOptions {
  agentIds: string[]
  categories: WaveAExecutionCategory[]
}

export interface WaveAApprovalDecision {
  id: string
  state: WaveAApprovalState
  payloadDigest: string
  expiresAt: string
}

export interface WaveAAssignment {
  dispatchId: string
  state: string | null
}

export interface WaveAAnswers {
  list: WaveAListPage
  card: WaveACard
  key: WaveACard
  backlinks: WaveABacklink[]
  patch: WaveACard
  block: WaveACard
  unblock: WaveACard
  link_doc: WaveACard
  unlink_doc: WaveACard
  request: WaveAApprovalDecision
  approve: WaveAApprovalDecision
  reject: WaveAApprovalDecision
  execution_options: WaveAExecutionOptions
  assign: WaveAAssignment
  views: WaveASavedView[]
  create_view: WaveASavedView
  update_view: WaveASavedView
  delete_view: string
}

/**
 * Why a call did not apply. `missing` on a grouped read means the route is off (feature flag) or the board is
 * not this person's: either way the existing board takes over. `expired` is a 409 for an approval past its
 * 15 minutes or pinned to an older card revision; `conflict` is any other stale revision. `too_large` is an
 * answer above the 32 MiB read cap: a grouped read asks again with fewer cards per group (otherwise unavailable).
 */
export const WAVE_A_ERRORS = [
  'missing', 'conflict', 'expired', 'denied', 'invalid', 'limit', 'unavailable', 'authentication', 'cancelled',
  'too_large'
] as const
export type WaveAError = (typeof WAVE_A_ERRORS)[number]

export type WaveAResult<T> = { ok: true; value: T } | { ok: false; error: WaveAError }

export interface MatrixBoardWaveABridge {
  call(input: { companyId: string; command: WaveACommand }): Promise<WaveAResult<unknown>>
}

export function matrixBoardWaveABridge(value: unknown): MatrixBoardWaveABridge | undefined {
  const bridge = (value as { boardWaveA?: Partial<MatrixBoardWaveABridge> } | undefined)?.boardWaveA

  return bridge && typeof bridge.call === 'function' ? bridge as MatrixBoardWaveABridge : undefined
}

export class WaveAMalformedError extends Error {
  constructor() {
    super('wave_a_malformed')
  }
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function malformed(): never {
  throw new WaveAMalformedError()
}

function str(value: unknown, max = 10_000): string {
  return typeof value === 'string' && value.length <= max ? value : malformed()
}

function optStr(value: unknown, max = 10_000): string | null {
  return value === null || value === undefined ? null : str(value, max)
}

function id(value: unknown): string {
  return typeof value === 'string' && UUID_PATTERN.test(value) ? value : malformed()
}

function optId(value: unknown): string | null {
  return value === null || value === undefined ? null : id(value)
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? value as T : malformed()
}

function ids(value: unknown): string[] {
  return value === null || value === undefined ? [] : Array.isArray(value) ? value.map(id) : malformed()
}

function strings(value: unknown, max: number): string[] {
  return value === null || value === undefined ? [] : Array.isArray(value) ? value.map(item => str(item, max)) : malformed()
}

function count(value: unknown): number {
  return Number.isSafeInteger(value) && (value as number) >= 0 ? value as number : malformed()
}

function parseDue(value: unknown): WaveADue | null {
  if (!object(value)) {return null}

  if (value.kind === 'date' && typeof value.date === 'string') {return { kind: 'date', date: value.date }}

  if (value.kind === 'instant' && typeof value.at === 'string') {return { kind: 'instant', at: value.at }}

  return null
}

function parseBall(value: unknown): WaveABall | null {
  if (!object(value)) {return null}

  return {
    kind: oneOf(value.kind, ['human', 'bot', 'unassigned'] as const),
    reason: str(value.reason, 64),
    actor: optStr(value.actor, 128)
  }
}

export function parseWaveAApproval(value: unknown): WaveAApproval {
  if (!object(value)) {return malformed()}

  const digest = str(value.payloadDigest, 64)

  if (!/^[a-f0-9]{64}$/u.test(digest)) {return malformed()}

  return {
    id: id(value.id),
    kind: oneOf(value.kind, WAVE_A_APPROVAL_KINDS),
    summary: str(value.summary, WAVE_A_LIMITS.summary),
    payloadDigest: digest,
    payload: object(value.payload) ? value.payload : null,
    state: oneOf(value.state, WAVE_A_APPROVAL_STATES),
    requiredTier: oneOf(value.requiredTier, ['owner_admin', 'leadership'] as const),
    expiresAt: str(value.expiresAt, 64),
    decidedAt: optStr(value.decidedAt, 64),
    canDecide: value.canDecide === true
  }
}

export function parseWaveACard(value: unknown): WaveACard {
  if (!object(value)) {return malformed()}

  const rev = value.revision

  if (!Number.isSafeInteger(rev) || (rev as number) < 1) {return malformed()}

  const scope = object(value.publicationScope) ? value.publicationScope : undefined

  return {
    cardId: id(value.cardId),
    shortKey: str(value.shortKey, 32),
    revision: rev as number,
    title: str(value.title, 400),
    description: optStr(value.description, 8_000),
    status: oneOf(value.status, WAVE_A_STATUSES),
    stateGroup: oneOf(value.stateGroup, WAVE_A_STATE_GROUPS),
    priority: oneOf(value.priority ?? 'none', WAVE_A_READ_PRIORITIES),
    labels: strings(value.labels, WAVE_A_LIMITS.labelCharacters),
    owners: strings(value.owners, 128),
    primaryOwner: optStr(value.primaryOwner, 128),
    participants: strings(value.participants, 128),
    due: parseDue(value.due),
    projectId: optId(value.projectId),
    channelId: scope?.kind === 'channel' ? optId(scope.channelId) : null,
    snoozedUntil: optStr(value.snoozedUntil, 64),
    executorBot: optId(value.executorBot),
    acceptanceCriteria: optStr(value.acceptanceCriteria, 4_000),
    executionCategory: optStr(value.executionCategory, 48),
    requiresApproval: value.requiresApproval === true,
    ball: parseBall(value.ball),
    parentCard: optId(value.parentCard),
    duplicateOfCard: optId(value.duplicateOfCard),
    children: ids(value.children),
    blocks: ids(value.blocks),
    blockedBy: ids(value.blockedBy),
    approvals: Array.isArray(value.approvals) ? value.approvals.map(parseWaveAApproval) : [],
    documents: Array.isArray(value.documents)
      ? value.documents.map(doc => object(doc)
        ? { path: str(doc.path, WAVE_A_LIMITS.docPath), kind: oneOf(doc.kind, WAVE_A_DOC_KINDS) }
        : malformed())
      : [],
    canEdit: value.canEdit === true,
    updatedAt: optStr(value.updatedAt, 64)
  }
}

function parseView(value: unknown): WaveASavedView {
  if (!object(value)) {return malformed()}

  const definition = WaveAViewDefinitionSchema.safeParse(value.definition)
  const rev = value.revision

  if (!definition.success || !Number.isSafeInteger(rev) || (rev as number) < 1) {return malformed()}

  return {
    id: id(value.id),
    scope: oneOf(value.scope, WAVE_A_VIEW_SCOPES),
    channel: optId(value.channel),
    name: str(value.name, WAVE_A_LIMITS.viewName),
    definition: definition.data,
    revision: rev as number
  }
}

function parseDecision(value: unknown): WaveAApprovalDecision {
  if (!object(value)) {return malformed()}

  return {
    id: id(value.id),
    state: oneOf(value.state, WAVE_A_APPROVAL_STATES),
    payloadDigest: str(value.payloadDigest, 64),
    expiresAt: str(value.expiresAt, 64)
  }
}

/** Parses one Shell answer into its plain shape; anything malformed throws, never half-shown. */
export function parseWaveAAnswer<O extends WaveAOperation>(operation: O, value: unknown): WaveAAnswers[O] {
  if (!object(value)) {return malformed()}

  const answer = ((): unknown => {
    switch (operation) {
      case 'list': {
        if (!Array.isArray(value.groups)) {return malformed()}

        return {
          boardId: id(value.boardId),
          revision: count(value.revision),
          keyPrefix: str(value.keyPrefix, 16),
          groups: value.groups.map(group => {
            if (!object(group) || !Array.isArray(group.cards)) {return malformed()}

            return {
              group: str(group.group, 16),
              count: count(group.count),
              cards: group.cards.map(parseWaveACard),
              nextCursor: optStr(group.nextCursor, 103)
            }
          })
        } satisfies WaveAListPage
      }

      case 'card':

      case 'key':

      case 'patch':

      case 'block':

      case 'unblock':

      case 'link_doc':

      case 'unlink_doc':
        return parseWaveACard(value.card)

      case 'backlinks':
        return Array.isArray(value.cards)
          ? value.cards.map(card => object(card)
            ? {
                id: id(card.id),
                shortKey: str(card.shortKey, 32),
                title: str(card.title, 400),
                kind: oneOf(card.kind, WAVE_A_DOC_KINDS)
              } satisfies WaveABacklink
            : malformed())
          : malformed()

      case 'request':

      case 'approve':

      case 'reject':
        return parseDecision(value)

      case 'execution_options':
        return {
          agentIds: ids(value.agentIds),
          categories: Array.isArray(value.categories)
            ? value.categories.map(item => object(item)
              ? {
                  category: str(item.category, 48),
                  label: str(item.label ?? item.category, 120),
                  autoComplete: item.autoComplete === true,
                  spendsMoney: item.spendsMoney === true,
                  externalSend: item.externalSend === true
                } satisfies WaveAExecutionCategory
              : malformed())
            : []
        } satisfies WaveAExecutionOptions

      case 'assign':
        return { dispatchId: id(value.dispatchId), state: optStr(value.state, 64) } satisfies WaveAAssignment

      case 'views':
        return Array.isArray(value.views) ? value.views.map(parseView) : malformed()

      case 'create_view':

      case 'update_view':
        return parseView(value.view)

      case 'delete_view':
        return id(value.deleted)

      default:
        return malformed()
    }
  })()

  return answer as WaveAAnswers[O]
}
