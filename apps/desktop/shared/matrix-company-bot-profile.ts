/**
 * Canonical owner-managed company bot profile contract (`atum.company-bot-profile/1`)
 * and additive workspace creation bot contract (`atum.company-workspace/1.12`).
 *
 * Frozen wire pins:
 * - `spec/company-bot-profile/v1` (`c623843a4940d195981519477677b7134a14176a0015e0ee1c1ffeed4ac66146`)
 * - `spec/company-workspace/v1.12` (`e97510afccb147fb837c6452a2d22533f2f677e34f9b2f9bb52d3601e4f6480a`)
 */

import { z } from 'zod'

import type { MatrixIdentity } from './matrix'
import type { MatrixCompanyAvatarPhoto } from './matrix-company'
import type { CompanyBotPresetId } from './matrix-company-bot-presets'

export const COMPANY_BOT_PROFILE_SCHEMA_VERSION = 1 as const
export const COMPANY_BOT_PROFILE_CONTRACT = 'atum.company-bot-profile/1' as const
export const COMPANY_WORKSPACE_BOT_WIRE_VERSION = '1.12' as const

export const COMPANY_BOT_DISPLAY_NAME_MAX = 40 as const
export const COMPANY_BOT_VIEW_DISPLAY_NAME_MAX = 128 as const
export const COMPANY_BOT_COMPANY_NAME_MAX = 120 as const
export const COMPANY_BOT_HANDLE_MIN = 5 as const
export const COMPANY_BOT_HANDLE_MAX = 32 as const
export const COMPANY_BOT_HANDLE_INPUT_MAX = 33 as const
export const COMPANY_BOT_MXC_MAX = 1024 as const
export const COMPANY_BOT_SOUL_MAX = 65_536 as const
export const COMPANY_BOT_SKILLS_MAX = 512 as const
export const COMPANY_BOT_RENAME_COOLDOWN_MAX_SECONDS = 2_678_400 as const

export const COMPANY_BOT_MODEL_ALIASES = [
  'openai/gpt-6-luna',
  'binh-minh',
  'nguyet-thuc',
  'nhat-thuc'
] as const
export type CompanyBotModelAlias = (typeof COMPANY_BOT_MODEL_ALIASES)[number]

export const COMPANY_BOT_REASONING_EFFORTS = [
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max'
] as const
export type CompanyBotReasoningEffort = (typeof COMPANY_BOT_REASONING_EFFORTS)[number]

export const COMPANY_BOT_HANDLE_STATES = ['assigned', 'pending', 'unset'] as const
export type CompanyBotHandleState = (typeof COMPANY_BOT_HANDLE_STATES)[number]

export const COMPANY_BOT_CREATE_HANDLE_STATUSES = ['pending', 'unavailable', 'unset'] as const
export type CompanyBotCreateHandleStatus = (typeof COMPANY_BOT_CREATE_HANDLE_STATUSES)[number]

export const COMPANY_BOT_AGENT_STATES = [
  'not_provisioned',
  'preparing',
  'ready',
  'paused',
  'attention'
] as const
export type CompanyBotAgentState = (typeof COMPANY_BOT_AGENT_STATES)[number]

export const COMPANY_BOT_HANDLE_CHECK_CODES = [
  'alias_invalid',
  'alias_bot_suffix_required',
  'alias_reserved',
  'alias_unavailable'
] as const
export type CompanyBotHandleCheckCode = (typeof COMPANY_BOT_HANDLE_CHECK_CODES)[number]

export const COMPANY_BOT_ERROR_CODES = [
  'invalid',
  'denied',
  'not_found',
  'conflict',
  'revision_conflict',
  'name_reserved',
  'unavailable',
  'handle_unavailable',
  'handle_reserved',
  'rename_too_soon'
] as const
export type CompanyBotErrorCode = (typeof COMPANY_BOT_ERROR_CODES)[number]

export type CompanyBotProfileErrorOutcome =
  | CompanyBotErrorCode
  | 'unauthenticated'
  | 'rate_limited'

const UUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/u
const MXC_RE = /^mxc:\/\/([A-Za-z0-9._-]{1,253}(?::[0-9]{1,5})?)\/[A-Za-z0-9_-]{1,255}$/u
const BOT_HANDLE_RE = /^[a-z][a-z0-9_]{0,27}_bot$/u
const BOT_HANDLE_INPUT_RE = /^@?[A-Za-z][A-Za-z0-9_]{0,27}_[Bb][Oo][Tt]$/u
const SHA256_RE = /^[0-9a-f]{64}$/u

const FORBIDDEN_REQUEST_KEYS: ReadonlySet<string> = new Set([
  'actor',
  'ownerPrincipal',
  'companyPrincipal',
  'masUser',
  'accessToken'
])

function containsForbiddenResponseKey(value: unknown, depth = 0): boolean {
  if (depth > 8 || value === null || typeof value !== 'object') {
    return false
  }

  if (Array.isArray(value)) {
    return value.some(item => containsForbiddenResponseKey(item, depth + 1))
  }

  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    const lower = key.toLowerCase()

    if (
      key === 'masUser' ||
      lower.includes('token') ||
      lower.includes('secret') ||
      lower.includes('credential')
    ) {
      return true
    }

    if (containsForbiddenResponseKey(entry, depth + 1)) {
      return true
    }
  }

  return false
}

function containsForbiddenRequestKey(value: unknown, depth = 0): boolean {
  if (depth > 8 || value === null || typeof value !== 'object') {
    return false
  }

  if (Array.isArray(value)) {
    return value.some(item => containsForbiddenRequestKey(item, depth + 1))
  }

  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_REQUEST_KEYS.has(key)) {
      return true
    }

    if (containsForbiddenRequestKey(entry, depth + 1)) {
      return true
    }
  }

  return false
}

/* ------------------------------------------------------------------ Primitives */

const zSchemaVersion = z.literal(COMPANY_BOT_PROFILE_SCHEMA_VERSION)
const zUuid = z.string().regex(UUID_RE)
const zRevision = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)
const zNonNegInt = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)
const zMxc = z.string().max(COMPANY_BOT_MXC_MAX).regex(MXC_RE)
const zHandle = z.string().min(COMPANY_BOT_HANDLE_MIN).max(COMPANY_BOT_HANDLE_MAX).regex(BOT_HANDLE_RE)
const zHandleInput = z.string().min(COMPANY_BOT_HANDLE_MIN).max(COMPANY_BOT_HANDLE_INPUT_MAX).regex(BOT_HANDLE_INPUT_RE)
const zSha256 = z.string().regex(SHA256_RE)
const zModelAlias = z.enum(COMPANY_BOT_MODEL_ALIASES)
const zReasoningEffort = z.enum(COMPANY_BOT_REASONING_EFFORTS)
const zHandleState = z.enum(COMPANY_BOT_HANDLE_STATES)
const zCreateHandleStatus = z.enum(COMPANY_BOT_CREATE_HANDLE_STATUSES)
const zAgentState = z.enum(COMPANY_BOT_AGENT_STATES)
const zHandleCheckCode = z.enum(COMPANY_BOT_HANDLE_CHECK_CODES)
const zErrorCode = z.enum(COMPANY_BOT_ERROR_CODES)

export function isValidCompanyBotUuid(value: unknown): value is string {
  return zUuid.safeParse(value).success
}

export function isValidCompanyBotRevision(value: unknown): value is number {
  return zRevision.safeParse(value).success
}

export function isValidCompanyBotMxc(value: unknown): value is string {
  return zMxc.safeParse(value).success
}

/** Matrix server name, including an explicit port when present. */
export function companyBotHomeserver(identity: Pick<MatrixIdentity, 'userId'> | null | undefined): string | null {
  const userId = identity?.userId
  const colon = userId?.indexOf(':') ?? -1

  return userId?.startsWith('@') && colon > 1 ? userId.slice(colon + 1) || null : null
}

/**
 * Extracts the server name (`host` or `host:port`) from a validated `mxc://` URI.
 * Returns `null` for non-MXC values (including `https://`, `http://`, `data:`, `file://`).
 */
export function companyBotMxcServerName(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > COMPANY_BOT_MXC_MAX) {
    return null
  }

  const match = MXC_RE.exec(value)

  return match ? match[1]! : null
}

/**
 * Validates that an `avatarMxc` is a canonical `mxc://` URI and, when the
 * workspace's homeserver name is known, that its server name matches exactly.
 */
export function isValidCompanyBotMxcForHomeserver(value: unknown, homeserverName?: string | null): value is string {
  const server = companyBotMxcServerName(value)

  if (!server || homeserverName === null) {
    return false
  }

  if (homeserverName !== undefined) {
    return server.toLowerCase() === homeserverName.trim().toLowerCase()
  }

  return true
}

export function isValidCompanyBotHandle(value: unknown): value is string {
  return zHandle.safeParse(value).success
}

export function isValidCompanyBotHandleInput(value: unknown): value is string {
  return zHandleInput.safeParse(value).success
}

export function normalizeCompanyBotHandleInput(value: unknown): string | null {
  if (!isValidCompanyBotHandleInput(value)) {
    return null
  }

  const normalized = (value.startsWith('@') ? value.slice(1) : value).toLowerCase()

  return isValidCompanyBotHandle(normalized) ? normalized : null
}

/** Check and assignment use the same candidate grammar. */
export const isValidCompanyBotHandleCheckQuery = isValidCompanyBotHandleInput

/* ------------------------------------------------------------------ Types */

export interface CompanyBotSkillRef {
  readonly name: string
  readonly sha256: string
}

export type CompanyBotReasoning =
  | null
  | { readonly enabled: false; readonly effort: null }
  | { readonly enabled: true; readonly effort: CompanyBotReasoningEffort }

export interface CompanyBotAssistantDefinition {
  readonly schema_version: 1
  readonly soul: string
  readonly model_alias: CompanyBotModelAlias
  readonly reasoning: CompanyBotReasoning
  readonly skills: readonly CompanyBotSkillRef[]
}

export interface CompanyBotProfileViewBase {
  readonly schemaVersion: typeof COMPANY_BOT_PROFILE_SCHEMA_VERSION
  readonly companyId: string
  readonly displayName: string
  readonly customDisplayName: string | null
  readonly isNamed: boolean
  readonly handle: string | null
  readonly handleState: CompanyBotHandleState
  readonly avatarMxc: string | null
  readonly modelAlias: string
  readonly profileRevision: number
  readonly definitionRevision: number
  readonly enabled: boolean
  readonly agentState: CompanyBotAgentState
  readonly agentUserId: string | null
}

export interface CompanyBotProfileViewOwner extends CompanyBotProfileViewBase {
  readonly canEdit: true
  readonly definition: CompanyBotAssistantDefinition
}

export interface CompanyBotProfileViewMember extends CompanyBotProfileViewBase {
  readonly canEdit: false
}

export type CompanyBotProfileView = CompanyBotProfileViewOwner | CompanyBotProfileViewMember

export interface CompanyBotProfileWriteRequest {
  readonly schemaVersion: typeof COMPANY_BOT_PROFILE_SCHEMA_VERSION
  readonly requestId: string
  readonly expectedProfileRevision: number
  readonly expectedDefinitionRevision?: number
  readonly displayName?: string
  readonly avatarMxc?: string | null
  readonly definition?: CompanyBotAssistantDefinition
}

export interface CompanyBotHandleWriteRequest {
  readonly schemaVersion: typeof COMPANY_BOT_PROFILE_SCHEMA_VERSION
  readonly requestId: string
  readonly handle: string
}

export interface CompanyBotHandleWriteResponse {
  readonly schemaVersion: typeof COMPANY_BOT_PROFILE_SCHEMA_VERSION
  readonly handle: string
  readonly state: 'assigned' | 'held_unassigned'
  readonly principal: string | null
  readonly generation: number
  readonly previous: string | null
  readonly profileRevision: number
  readonly replayed: boolean
}

export interface CompanyBotHandleCheckResponse {
  readonly schemaVersion: typeof COMPANY_BOT_PROFILE_SCHEMA_VERSION
  readonly handle: string | null
  readonly available: boolean
  readonly code: CompanyBotHandleCheckCode | null
}

export interface CompanyBotDefinitionReadRequest {
  readonly schemaVersion: typeof COMPANY_BOT_PROFILE_SCHEMA_VERSION
  readonly includeBody?: boolean
}

export interface CompanyBotDefinitionHeadResponse {
  readonly schemaVersion: typeof COMPANY_BOT_PROFILE_SCHEMA_VERSION
  readonly companyId: string
  readonly companyName: string
  readonly displayName: string
  readonly profileRevision: number
  readonly definitionRevision: number
  readonly enabled: boolean
}

export interface CompanyBotDefinitionBodyResponse extends CompanyBotDefinitionHeadResponse {
  readonly definition: CompanyBotAssistantDefinition
}

export type CompanyBotDefinitionReadResponse =
  | CompanyBotDefinitionHeadResponse
  | CompanyBotDefinitionBodyResponse

export interface CompanyBotReconcileRequest {
  readonly schemaVersion: typeof COMPANY_BOT_PROFILE_SCHEMA_VERSION
  readonly companyId: string
}

export interface CompanyBotReconcileResponse {
  readonly schemaVersion: typeof COMPANY_BOT_PROFILE_SCHEMA_VERSION
  readonly companyId: string
  readonly profileRevision: number
  readonly reconciledProfileRevision: number
  readonly applied: boolean
  readonly targetsUpdated: number
  readonly handle: string | null
}

export interface CompanyBotErrorResponse {
  readonly schemaVersion: typeof COMPANY_BOT_PROFILE_SCHEMA_VERSION
  readonly error: {
    readonly code: CompanyBotErrorCode
    readonly retryAfterSeconds?: number
  }
}

export interface CompanyWorkspaceCreateBotInput {
  readonly displayName?: string
  readonly handle?: string
  readonly avatarMxc?: string | null
}

export interface CompanyWorkspaceCreateBotResult {
  readonly displayName: string
  readonly isNamed: boolean
  readonly handle: string | null
  readonly handleStatus: CompanyBotCreateHandleStatus
  readonly avatarMxc: string | null
  readonly profileRevision: number
}

/* ------------------------------------------------------------------ Decoders & Validators */

const SkillRefSchema = z.strictObject({
  name: z.string().min(1).max(200),
  sha256: zSha256
})

const ReasoningSchema = z.union([
  z.null(),
  z.strictObject({ enabled: z.literal(false), effort: z.null() }),
  z.strictObject({ enabled: z.literal(true), effort: zReasoningEffort })
])

const AssistantDefinitionSchema = z.strictObject({
  schema_version: z.literal(1),
  soul: z.string().max(COMPANY_BOT_SOUL_MAX),
  model_alias: zModelAlias,
  reasoning: ReasoningSchema,
  skills: z.array(SkillRefSchema).max(COMPANY_BOT_SKILLS_MAX)
})

const profileViewBaseShape = {
  schemaVersion: zSchemaVersion,
  companyId: zUuid,
  displayName: z.string().min(1).max(COMPANY_BOT_VIEW_DISPLAY_NAME_MAX),
  customDisplayName: z.string().min(1).max(COMPANY_BOT_VIEW_DISPLAY_NAME_MAX).nullable(),
  isNamed: z.boolean(),
  handle: zHandle.nullable(),
  handleState: zHandleState,
  avatarMxc: zMxc.nullable(),
  modelAlias: z.string().min(1).max(128),
  profileRevision: zRevision,
  definitionRevision: zRevision,
  enabled: z.boolean(),
  agentState: zAgentState,
  agentUserId: z.string().min(4).max(512).nullable()
}

const ProfileViewSchema = z.discriminatedUnion('canEdit', [
  z.strictObject({ ...profileViewBaseShape, canEdit: z.literal(false) }),
  z.strictObject({ ...profileViewBaseShape, canEdit: z.literal(true), definition: AssistantDefinitionSchema })
])

const HandleWriteRequestSchema = z.strictObject({
  schemaVersion: zSchemaVersion,
  requestId: zUuid,
  handle: zHandleInput
})

const HandleWriteResponseSchema = z.strictObject({
  schemaVersion: zSchemaVersion,
  handle: zHandle,
  state: z.enum(['assigned', 'held_unassigned']),
  principal: zUuid.nullable(),
  generation: zNonNegInt,
  previous: zHandle.nullable(),
  profileRevision: zRevision,
  replayed: z.boolean()
})

const HandleCheckResponseSchema = z.strictObject({
  schemaVersion: zSchemaVersion,
  handle: z.string().min(1).max(COMPANY_BOT_HANDLE_MAX).nullable(),
  available: z.boolean(),
  code: zHandleCheckCode.nullable()
})

const ErrorResponseSchema = z
  .strictObject({
    schemaVersion: zSchemaVersion,
    error: z.strictObject({
      code: zErrorCode,
      retryAfterSeconds: z.number().int().min(1).max(COMPANY_BOT_RENAME_COOLDOWN_MAX_SECONDS).optional()
    })
  })
  .transform(res => ({
    schemaVersion: res.schemaVersion,
    error: {
      code: res.error.code,
      ...(res.error.retryAfterSeconds !== undefined ? { retryAfterSeconds: res.error.retryAfterSeconds } : {})
    }
  }))

const DefinitionReadRequestSchema = z
  .strictObject({
    schemaVersion: zSchemaVersion,
    includeBody: z.boolean().optional()
  })
  .transform(req => ({
    schemaVersion: req.schemaVersion,
    ...(req.includeBody !== undefined ? { includeBody: req.includeBody } : {})
  }))

const definitionHeadShape = {
  schemaVersion: zSchemaVersion,
  companyId: zUuid,
  companyName: z.string().min(1).max(COMPANY_BOT_COMPANY_NAME_MAX),
  displayName: z.string().min(1).max(COMPANY_BOT_VIEW_DISPLAY_NAME_MAX),
  profileRevision: zRevision,
  definitionRevision: zRevision,
  enabled: z.boolean()
}

const DefinitionHeadResponseSchema = z.strictObject(definitionHeadShape)
const DefinitionBodyResponseSchema = z.strictObject({ ...definitionHeadShape, definition: AssistantDefinitionSchema })

const ReconcileRequestSchema = z.strictObject({
  schemaVersion: zSchemaVersion,
  companyId: zUuid
})

const ReconcileResponseSchema = z.strictObject({
  schemaVersion: zSchemaVersion,
  companyId: zUuid,
  profileRevision: zRevision,
  reconciledProfileRevision: zNonNegInt,
  applied: z.boolean(),
  targetsUpdated: z.number().int().min(0).max(10_000),
  handle: zHandle.nullable()
})

const WorkspaceCreateBotResultSchema = z.strictObject({
  displayName: z.string().min(1).max(COMPANY_BOT_VIEW_DISPLAY_NAME_MAX),
  isNamed: z.boolean(),
  handle: zHandle.nullable(),
  handleStatus: zCreateHandleStatus,
  avatarMxc: zMxc.nullable(),
  profileRevision: zRevision
})

const HandleSetInputSchema = z.strictObject({
  companyId: zUuid,
  requestId: zUuid,
  handle: zHandleInput
})

const avatarMxcForHomeserverSchema = (homeserverName?: string | null) =>
  z.string().refine(v => isValidCompanyBotMxcForHomeserver(v, homeserverName)).nullable().optional()

function parseGuarded<T>(
  schema: z.ZodType,
  value: unknown,
  forbidden: (v: unknown) => boolean
): T | null {
  if (forbidden(value)) {
    return null
  }

  const parsed = schema.safeParse(value)

  return parsed.success ? (parsed.data as T) : null
}

export function decodeCompanyBotAssistantDefinition(value: unknown): CompanyBotAssistantDefinition | null {
  const parsed = AssistantDefinitionSchema.safeParse(value)

  return parsed.success ? (parsed.data as CompanyBotAssistantDefinition) : null
}

/**
 * Decodes `profile.view.response`.
 * Enforces owner-only `definition` isolation: non-owner views (`canEdit: false`)
 * carrying `definition` are strictly rejected.
 */
export function decodeCompanyBotProfileView(value: unknown): CompanyBotProfileView | null {
  return parseGuarded<CompanyBotProfileView>(ProfileViewSchema, value, containsForbiddenResponseKey)
}

export function parseCompanyBotProfileWriteRequest(
  value: unknown,
  homeserverName?: string | null
): CompanyBotProfileWriteRequest | null {
  if (containsForbiddenRequestKey(value)) {
    return null
  }

  const parsed = z
    .strictObject({
      schemaVersion: zSchemaVersion,
      requestId: zUuid,
      expectedProfileRevision: zRevision,
      expectedDefinitionRevision: zRevision.optional(),
      displayName: z.string().min(1).max(COMPANY_BOT_DISPLAY_NAME_MAX).optional(),
      avatarMxc: avatarMxcForHomeserverSchema(homeserverName),
      definition: AssistantDefinitionSchema.optional()
    })
    .safeParse(value)

  if (!parsed.success) {
    return null
  }

  const d = parsed.data

  return {
    schemaVersion: COMPANY_BOT_PROFILE_SCHEMA_VERSION,
    requestId: d.requestId,
    expectedProfileRevision: d.expectedProfileRevision,
    ...(d.expectedDefinitionRevision !== undefined ? { expectedDefinitionRevision: d.expectedDefinitionRevision } : {}),
    ...(d.displayName !== undefined ? { displayName: d.displayName } : {}),
    ...(d.avatarMxc !== undefined ? { avatarMxc: d.avatarMxc } : {}),
    ...(d.definition !== undefined ? { definition: d.definition as CompanyBotAssistantDefinition } : {})
  }
}

export function parseCompanyBotHandleWriteRequest(value: unknown): CompanyBotHandleWriteRequest | null {
  return parseGuarded<CompanyBotHandleWriteRequest>(HandleWriteRequestSchema, value, containsForbiddenRequestKey)
}

export function decodeCompanyBotHandleWriteResponse(value: unknown): CompanyBotHandleWriteResponse | null {
  return parseGuarded<CompanyBotHandleWriteResponse>(HandleWriteResponseSchema, value, containsForbiddenResponseKey)
}

export function decodeCompanyBotHandleCheckResponse(value: unknown): CompanyBotHandleCheckResponse | null {
  return parseGuarded<CompanyBotHandleCheckResponse>(HandleCheckResponseSchema, value, containsForbiddenResponseKey)
}

export function decodeCompanyBotErrorResponse(value: unknown): CompanyBotErrorResponse | null {
  return parseGuarded<CompanyBotErrorResponse>(ErrorResponseSchema, value, containsForbiddenResponseKey)
}

export function parseCompanyBotDefinitionReadRequest(value: unknown): CompanyBotDefinitionReadRequest | null {
  return parseGuarded<CompanyBotDefinitionReadRequest>(DefinitionReadRequestSchema, value, containsForbiddenRequestKey)
}

export function decodeCompanyBotDefinitionReadResponse(value: unknown): CompanyBotDefinitionReadResponse | null {
  if (containsForbiddenResponseKey(value) || !value || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }

  const schema = Object.hasOwn(value, 'definition') ? DefinitionBodyResponseSchema : DefinitionHeadResponseSchema
  const parsed = schema.safeParse(value)

  return parsed.success ? (parsed.data as CompanyBotDefinitionReadResponse) : null
}

export function parseCompanyBotReconcileRequest(value: unknown): CompanyBotReconcileRequest | null {
  return parseGuarded<CompanyBotReconcileRequest>(ReconcileRequestSchema, value, containsForbiddenRequestKey)
}

export function decodeCompanyBotReconcileResponse(value: unknown): CompanyBotReconcileResponse | null {
  return parseGuarded<CompanyBotReconcileResponse>(ReconcileResponseSchema, value, containsForbiddenResponseKey)
}

/* ------------------------------------------------------------------ company-workspace/1.12 helpers */

export function parseCompanyWorkspaceCreateBotInput(
  value: unknown,
  homeserverName?: string | null
): CompanyWorkspaceCreateBotInput | null {
  if (containsForbiddenRequestKey(value)) {
    return null
  }

  const parsed = z
    .strictObject({
      displayName: z.string().min(1).max(COMPANY_BOT_DISPLAY_NAME_MAX).optional(),
      handle: zHandleInput.optional(),
      avatarMxc: avatarMxcForHomeserverSchema(homeserverName)
    })
    .safeParse(value)

  if (!parsed.success) {
    return null
  }

  const d = parsed.data

  return {
    ...(d.displayName !== undefined ? { displayName: d.displayName } : {}),
    ...(d.handle !== undefined ? { handle: d.handle } : {}),
    ...(d.avatarMxc !== undefined ? { avatarMxc: d.avatarMxc } : {})
  }
}

export function decodeCompanyWorkspaceCreateBotResult(value: unknown): CompanyWorkspaceCreateBotResult | null {
  return parseGuarded<CompanyWorkspaceCreateBotResult>(
    WorkspaceCreateBotResultSchema,
    value,
    containsForbiddenResponseKey
  )
}

/* ------------------------------------------------------------------ IPC & Preload Bridge Types */

export interface MatrixCompanyBotProfileUpdatePayload {
  readonly requestId: string
  readonly expectedProfileRevision: number
  readonly expectedDefinitionRevision?: number
  readonly displayName?: string
  readonly avatarMxc?: string | null
  readonly definition?: CompanyBotAssistantDefinition
}

export interface MatrixCompanyBotProfileUpdateInput extends MatrixCompanyBotProfileUpdatePayload {
  readonly companyId: string
}

export interface MatrixCompanyBotHandleSetInput {
  readonly companyId: string
  readonly requestId: string
  readonly handle: string
}

export function parseMatrixCompanyBotProfileUpdateInput(
  value: unknown,
  homeserverName?: string | null
): MatrixCompanyBotProfileUpdateInput | null {
  if (containsForbiddenRequestKey(value)) {
    return null
  }

  const parsed = z
    .strictObject({
      companyId: zUuid,
      requestId: zUuid,
      expectedProfileRevision: zRevision,
      expectedDefinitionRevision: zRevision.optional(),
      displayName: z.string().min(1).max(COMPANY_BOT_DISPLAY_NAME_MAX).optional(),
      avatarMxc: avatarMxcForHomeserverSchema(homeserverName),
      definition: AssistantDefinitionSchema.optional()
    })
    .safeParse(value)

  if (!parsed.success) {
    return null
  }

  const d = parsed.data

  return {
    companyId: d.companyId,
    requestId: d.requestId,
    expectedProfileRevision: d.expectedProfileRevision,
    ...(d.expectedDefinitionRevision !== undefined ? { expectedDefinitionRevision: d.expectedDefinitionRevision } : {}),
    ...(d.displayName !== undefined ? { displayName: d.displayName } : {}),
    ...(d.avatarMxc !== undefined ? { avatarMxc: d.avatarMxc } : {}),
    ...(d.definition !== undefined ? { definition: d.definition as CompanyBotAssistantDefinition } : {})
  }
}

export function parseMatrixCompanyBotHandleSetInput(value: unknown): MatrixCompanyBotHandleSetInput | null {
  return parseGuarded<MatrixCompanyBotHandleSetInput>(HandleSetInputSchema, value, containsForbiddenRequestKey)
}

export type MatrixCompanyBotProfileReadResult =
  | { readonly outcome: 'ok'; readonly profile: CompanyBotProfileView }
  | { readonly outcome: CompanyBotProfileErrorOutcome; readonly retryAfterSeconds?: number }

export type MatrixCompanyBotProfileWriteResult =
  | { readonly outcome: 'ok'; readonly profile: CompanyBotProfileViewOwner }
  | { readonly outcome: CompanyBotProfileErrorOutcome; readonly retryAfterSeconds?: number }

export type MatrixCompanyBotHandleCheckResult =
  | { readonly outcome: 'ok'; readonly check: CompanyBotHandleCheckResponse }
  | { readonly outcome: CompanyBotProfileErrorOutcome; readonly retryAfterSeconds?: number }

export type MatrixCompanyBotHandleSetResult =
  | { readonly outcome: 'ok'; readonly handle: CompanyBotHandleWriteResponse }
  | { readonly outcome: CompanyBotProfileErrorOutcome; readonly retryAfterSeconds?: number }

export type MatrixCompanyBotAvatarUploadResult =
  | { readonly outcome: 'ok'; readonly avatarMxc: string }
  | { readonly outcome: 'invalid' | 'unauthenticated' | 'unavailable' }

export interface MatrixCompanyBotProfileBridge {
  readCompanyBotProfile(
    companyId: string,
    identity?: MatrixIdentity
  ): Promise<MatrixCompanyBotProfileReadResult>
  updateCompanyBotProfile(
    companyId: string,
    payload: MatrixCompanyBotProfileUpdatePayload,
    identity?: MatrixIdentity
  ): Promise<MatrixCompanyBotProfileWriteResult>
  checkCompanyBotHandle(
    companyId: string,
    handle: string,
    identity?: MatrixIdentity
  ): Promise<MatrixCompanyBotHandleCheckResult>
  setCompanyBotHandle(
    companyId: string,
    handle: string,
    requestId?: string,
    identity?: MatrixIdentity
  ): Promise<MatrixCompanyBotHandleSetResult>
  uploadCompanyBotPresetAvatar(
    companyId: string,
    presetId: CompanyBotPresetId,
    identity?: MatrixIdentity
  ): Promise<MatrixCompanyBotAvatarUploadResult>
  uploadCompanyBotAvatarFile(
    companyId: string,
    photo: MatrixCompanyAvatarPhoto,
    identity?: MatrixIdentity
  ): Promise<MatrixCompanyBotAvatarUploadResult>
}
