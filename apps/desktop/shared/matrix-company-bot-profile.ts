/**
 * Canonical owner-managed company bot profile contract (`atum.company-bot-profile/1`)
 * and additive workspace creation bot contract (`atum.company-workspace/1.12`).
 *
 * Frozen wire pins:
 * - `spec/company-bot-profile/v1` (`c623843a4940d195981519477677b7134a14176a0015e0ee1c1ffeed4ac66146`)
 * - `spec/company-workspace/v1.12` (`e97510afccb147fb837c6452a2d22533f2f677e34f9b2f9bb52d3601e4f6480a`)
 */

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

const MODEL_ALIAS_SET: ReadonlySet<string> = new Set(COMPANY_BOT_MODEL_ALIASES)
const REASONING_EFFORT_SET: ReadonlySet<string> = new Set(COMPANY_BOT_REASONING_EFFORTS)
const HANDLE_STATE_SET: ReadonlySet<string> = new Set(COMPANY_BOT_HANDLE_STATES)
const CREATE_HANDLE_STATUS_SET: ReadonlySet<string> = new Set(COMPANY_BOT_CREATE_HANDLE_STATUSES)
const AGENT_STATE_SET: ReadonlySet<string> = new Set(COMPANY_BOT_AGENT_STATES)
const HANDLE_CHECK_CODE_SET: ReadonlySet<string> = new Set(COMPANY_BOT_HANDLE_CHECK_CODES)
const ERROR_CODE_SET: ReadonlySet<string> = new Set(COMPANY_BOT_ERROR_CODES)

const FORBIDDEN_REQUEST_KEYS: ReadonlySet<string> = new Set([
  'actor',
  'ownerPrincipal',
  'companyPrincipal',
  'masUser',
  'accessToken'
])

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasExactKeys(record: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(record)

  return actual.length === keys.length && keys.every(key => Object.hasOwn(record, key))
}

function hasAllowedKeys(record: Record<string, unknown>, allowed: readonly string[]): boolean {
  const allowedSet = new Set(allowed)

  return Object.keys(record).every(key => allowedSet.has(key))
}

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

function isNonEmptyBoundedString(value: unknown, min: number, max: number): value is string {
  return typeof value === 'string' && value.length >= min && value.length <= max
}

function hasControlChar(value: string): boolean {
  for (const ch of value) {
    const cp = ch.codePointAt(0)!

    if (cp <= 0x1f || cp === 0x7f) {
      return true
    }
  }

  return false
}

/* ------------------------------------------------------------------ Primitives */

export function isValidCompanyBotUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value)
}

export function isValidCompanyBotRevision(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
}

export function isValidCompanyBotMxc(value: unknown): value is string {
  return typeof value === 'string' && value.length <= COMPANY_BOT_MXC_MAX && MXC_RE.test(value)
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

  if (!server) {
    return false
  }

  if (homeserverName !== undefined && homeserverName !== null && homeserverName.trim().length > 0) {
    return server.toLowerCase() === homeserverName.trim().toLowerCase()
  }

  return true
}

export function isValidCompanyBotHandle(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= COMPANY_BOT_HANDLE_MIN &&
    value.length <= COMPANY_BOT_HANDLE_MAX &&
    BOT_HANDLE_RE.test(value)
  )
}

export function isValidCompanyBotHandleInput(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= COMPANY_BOT_HANDLE_MIN &&
    value.length <= COMPANY_BOT_HANDLE_INPUT_MAX &&
    BOT_HANDLE_INPUT_RE.test(value)
  )
}

export function normalizeCompanyBotHandleInput(value: unknown): string | null {
  if (!isValidCompanyBotHandleInput(value)) {
    return null
  }

  const normalized = (value.startsWith('@') ? value.slice(1) : value).toLowerCase()

  return isValidCompanyBotHandle(normalized) ? normalized : null
}

/**
 * Advisory handle-check query string validation: allows user-typed candidate strings
 * (including ones without `_bot` so the server can return `alias_bot_suffix_required`
 * or `alias_invalid`) while bounding length and rejecting control characters.
 */
export function isValidCompanyBotHandleCheckQuery(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.trim().length >= 1 &&
    value.length <= COMPANY_BOT_HANDLE_INPUT_MAX &&
    !hasControlChar(value)
  )
}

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

function decodeSkillRef(value: unknown): CompanyBotSkillRef | null {
  if (!isPlainRecord(value) || !hasExactKeys(value, ['name', 'sha256'])) {
    return null
  }

  if (
    !isNonEmptyBoundedString(value.name, 1, 200) ||
    typeof value.sha256 !== 'string' ||
    !SHA256_RE.test(value.sha256)
  ) {
    return null
  }

  return { name: value.name, sha256: value.sha256 }
}

function decodeReasoning(value: unknown): CompanyBotReasoning | undefined {
  if (value === null) {
    return null
  }

  if (!isPlainRecord(value) || !hasExactKeys(value, ['enabled', 'effort'])) {
    return undefined
  }

  if (value.enabled === false && value.effort === null) {
    return { enabled: false, effort: null }
  }

  if (
    value.enabled === true &&
    typeof value.effort === 'string' &&
    REASONING_EFFORT_SET.has(value.effort)
  ) {
    return { enabled: true, effort: value.effort as CompanyBotReasoningEffort }
  }

  return undefined
}

export function decodeCompanyBotAssistantDefinition(value: unknown): CompanyBotAssistantDefinition | null {
  if (
    !isPlainRecord(value) ||
    !hasExactKeys(value, ['schema_version', 'soul', 'model_alias', 'reasoning', 'skills'])
  ) {
    return null
  }

  if (
    value.schema_version !== 1 ||
    typeof value.soul !== 'string' ||
    value.soul.length > COMPANY_BOT_SOUL_MAX ||
    typeof value.model_alias !== 'string' ||
    !MODEL_ALIAS_SET.has(value.model_alias)
  ) {
    return null
  }

  const reasoning = decodeReasoning(value.reasoning)

  if (reasoning === undefined) {
    return null
  }

  if (!Array.isArray(value.skills) || value.skills.length > COMPANY_BOT_SKILLS_MAX) {
    return null
  }

  const skills: CompanyBotSkillRef[] = []

  for (const item of value.skills) {
    const decoded = decodeSkillRef(item)

    if (!decoded) {
      return null
    }

    skills.push(decoded)
  }

  return {
    schema_version: 1,
    soul: value.soul,
    model_alias: value.model_alias as CompanyBotModelAlias,
    reasoning,
    skills
  }
}

const PROFILE_VIEW_MEMBER_KEYS = [
  'schemaVersion',
  'companyId',
  'displayName',
  'customDisplayName',
  'isNamed',
  'handle',
  'handleState',
  'avatarMxc',
  'modelAlias',
  'profileRevision',
  'definitionRevision',
  'canEdit',
  'enabled',
  'agentState',
  'agentUserId'
] as const

const PROFILE_VIEW_OWNER_KEYS = [...PROFILE_VIEW_MEMBER_KEYS, 'definition'] as const

/**
 * Decodes `profile.view.response`.
 * Enforces owner-only `definition` isolation: non-owner views (`canEdit: false`)
 * carrying `definition` are strictly rejected.
 */
export function decodeCompanyBotProfileView(value: unknown): CompanyBotProfileView | null {
  if (!isPlainRecord(value) || containsForbiddenResponseKey(value)) {
    return null
  }

  if (typeof value.canEdit !== 'boolean') {
    return null
  }

  if (value.canEdit) {
    if (!hasExactKeys(value, PROFILE_VIEW_OWNER_KEYS)) {
      return null
    }
  } else if (!hasExactKeys(value, PROFILE_VIEW_MEMBER_KEYS)) {
    return null
  }

  if (
    value.schemaVersion !== COMPANY_BOT_PROFILE_SCHEMA_VERSION ||
    !isValidCompanyBotUuid(value.companyId) ||
    !isNonEmptyBoundedString(value.displayName, 1, COMPANY_BOT_VIEW_DISPLAY_NAME_MAX) ||
    (value.customDisplayName !== null &&
      !isNonEmptyBoundedString(value.customDisplayName, 1, COMPANY_BOT_VIEW_DISPLAY_NAME_MAX)) ||
    typeof value.isNamed !== 'boolean' ||
    (value.handle !== null && !isValidCompanyBotHandle(value.handle)) ||
    typeof value.handleState !== 'string' ||
    !HANDLE_STATE_SET.has(value.handleState) ||
    (value.avatarMxc !== null && !isValidCompanyBotMxc(value.avatarMxc)) ||
    !isNonEmptyBoundedString(value.modelAlias, 1, 128) ||
    !isValidCompanyBotRevision(value.profileRevision) ||
    !isValidCompanyBotRevision(value.definitionRevision) ||
    typeof value.enabled !== 'boolean' ||
    typeof value.agentState !== 'string' ||
    !AGENT_STATE_SET.has(value.agentState) ||
    (value.agentUserId !== null && !isNonEmptyBoundedString(value.agentUserId, 4, 512))
  ) {
    return null
  }

  const base: CompanyBotProfileViewBase = {
    schemaVersion: COMPANY_BOT_PROFILE_SCHEMA_VERSION,
    companyId: value.companyId,
    displayName: value.displayName,
    customDisplayName: value.customDisplayName === null ? null : (value.customDisplayName as string),
    isNamed: value.isNamed,
    handle: value.handle === null ? null : (value.handle as string),
    handleState: value.handleState as CompanyBotHandleState,
    avatarMxc: value.avatarMxc === null ? null : (value.avatarMxc as string),
    modelAlias: value.modelAlias,
    profileRevision: value.profileRevision,
    definitionRevision: value.definitionRevision,
    enabled: value.enabled,
    agentState: value.agentState as CompanyBotAgentState,
    agentUserId: value.agentUserId === null ? null : (value.agentUserId as string)
  }

  if (!value.canEdit) {
    return { ...base, canEdit: false }
  }

  const definition = decodeCompanyBotAssistantDefinition(value.definition)

  if (!definition) {
    return null
  }

  return { ...base, canEdit: true, definition }
}

const PROFILE_WRITE_REQUEST_KEYS = [
  'schemaVersion',
  'requestId',
  'expectedProfileRevision',
  'expectedDefinitionRevision',
  'displayName',
  'avatarMxc',
  'definition'
] as const

export function parseCompanyBotProfileWriteRequest(
  value: unknown,
  homeserverName?: string | null
): CompanyBotProfileWriteRequest | null {
  if (
    !isPlainRecord(value) ||
    containsForbiddenRequestKey(value) ||
    !hasAllowedKeys(value, PROFILE_WRITE_REQUEST_KEYS)
  ) {
    return null
  }

  if (
    value.schemaVersion !== COMPANY_BOT_PROFILE_SCHEMA_VERSION ||
    !isValidCompanyBotUuid(value.requestId) ||
    !isValidCompanyBotRevision(value.expectedProfileRevision)
  ) {
    return null
  }

  let expectedDefinitionRevision: number | undefined

  if (value.expectedDefinitionRevision !== undefined) {
    if (!isValidCompanyBotRevision(value.expectedDefinitionRevision)) {
      return null
    }

    expectedDefinitionRevision = value.expectedDefinitionRevision
  }

  let displayName: string | undefined

  if (value.displayName !== undefined) {
    if (!isNonEmptyBoundedString(value.displayName, 1, COMPANY_BOT_DISPLAY_NAME_MAX)) {
      return null
    }

    displayName = value.displayName
  }

  let avatarMxc: string | null | undefined

  if (Object.hasOwn(value, 'avatarMxc') && value.avatarMxc !== undefined) {
    if (value.avatarMxc !== null && !isValidCompanyBotMxcForHomeserver(value.avatarMxc, homeserverName)) {
      return null
    }

    avatarMxc = value.avatarMxc === null ? null : (value.avatarMxc as string)
  }

  let definition: CompanyBotAssistantDefinition | undefined

  if (value.definition !== undefined) {
    const decoded = decodeCompanyBotAssistantDefinition(value.definition)

    if (!decoded) {
      return null
    }

    definition = decoded
  }

  return {
    schemaVersion: COMPANY_BOT_PROFILE_SCHEMA_VERSION,
    requestId: value.requestId,
    expectedProfileRevision: value.expectedProfileRevision,
    ...(expectedDefinitionRevision !== undefined ? { expectedDefinitionRevision } : {}),
    ...(displayName !== undefined ? { displayName } : {}),
    ...(avatarMxc !== undefined ? { avatarMxc } : {}),
    ...(definition !== undefined ? { definition } : {})
  }
}

export function parseCompanyBotHandleWriteRequest(value: unknown): CompanyBotHandleWriteRequest | null {
  if (
    !isPlainRecord(value) ||
    containsForbiddenRequestKey(value) ||
    !hasExactKeys(value, ['schemaVersion', 'requestId', 'handle'])
  ) {
    return null
  }

  if (
    value.schemaVersion !== COMPANY_BOT_PROFILE_SCHEMA_VERSION ||
    !isValidCompanyBotUuid(value.requestId) ||
    !isValidCompanyBotHandleInput(value.handle)
  ) {
    return null
  }

  return {
    schemaVersion: COMPANY_BOT_PROFILE_SCHEMA_VERSION,
    requestId: value.requestId,
    handle: value.handle
  }
}

export function decodeCompanyBotHandleWriteResponse(value: unknown): CompanyBotHandleWriteResponse | null {
  if (
    !isPlainRecord(value) ||
    containsForbiddenResponseKey(value) ||
    !hasExactKeys(value, [
      'schemaVersion',
      'handle',
      'state',
      'principal',
      'generation',
      'previous',
      'profileRevision',
      'replayed'
    ])
  ) {
    return null
  }

  if (
    value.schemaVersion !== COMPANY_BOT_PROFILE_SCHEMA_VERSION ||
    !isValidCompanyBotHandle(value.handle) ||
    (value.state !== 'assigned' && value.state !== 'held_unassigned') ||
    (value.principal !== null && !isValidCompanyBotUuid(value.principal)) ||
    typeof value.generation !== 'number' ||
    !Number.isSafeInteger(value.generation) ||
    value.generation < 0 ||
    (value.previous !== null && !isValidCompanyBotHandle(value.previous)) ||
    !isValidCompanyBotRevision(value.profileRevision) ||
    typeof value.replayed !== 'boolean'
  ) {
    return null
  }

  return {
    schemaVersion: COMPANY_BOT_PROFILE_SCHEMA_VERSION,
    handle: value.handle,
    state: value.state,
    principal: value.principal === null ? null : (value.principal as string),
    generation: value.generation,
    previous: value.previous === null ? null : (value.previous as string),
    profileRevision: value.profileRevision,
    replayed: value.replayed
  }
}

export function decodeCompanyBotHandleCheckResponse(value: unknown): CompanyBotHandleCheckResponse | null {
  if (
    !isPlainRecord(value) ||
    containsForbiddenResponseKey(value) ||
    !hasExactKeys(value, ['schemaVersion', 'handle', 'available', 'code'])
  ) {
    return null
  }

  if (
    value.schemaVersion !== COMPANY_BOT_PROFILE_SCHEMA_VERSION ||
    (value.handle !== null && !isNonEmptyBoundedString(value.handle, 1, COMPANY_BOT_HANDLE_MAX)) ||
    typeof value.available !== 'boolean' ||
    (value.code !== null && (typeof value.code !== 'string' || !HANDLE_CHECK_CODE_SET.has(value.code)))
  ) {
    return null
  }

  return {
    schemaVersion: COMPANY_BOT_PROFILE_SCHEMA_VERSION,
    handle: value.handle === null ? null : (value.handle as string),
    available: value.available,
    code: value.code as CompanyBotHandleCheckCode | null
  }
}

export function decodeCompanyBotErrorResponse(value: unknown): CompanyBotErrorResponse | null {
  if (
    !isPlainRecord(value) ||
    containsForbiddenResponseKey(value) ||
    !hasExactKeys(value, ['schemaVersion', 'error']) ||
    value.schemaVersion !== COMPANY_BOT_PROFILE_SCHEMA_VERSION ||
    !isPlainRecord(value.error) ||
    !hasAllowedKeys(value.error, ['code', 'retryAfterSeconds']) ||
    typeof value.error.code !== 'string' ||
    !ERROR_CODE_SET.has(value.error.code)
  ) {
    return null
  }

  let retryAfterSeconds: number | undefined

  if (value.error.retryAfterSeconds !== undefined) {
    if (
      typeof value.error.retryAfterSeconds !== 'number' ||
      !Number.isSafeInteger(value.error.retryAfterSeconds) ||
      value.error.retryAfterSeconds < 1 ||
      value.error.retryAfterSeconds > COMPANY_BOT_RENAME_COOLDOWN_MAX_SECONDS
    ) {
      return null
    }

    retryAfterSeconds = value.error.retryAfterSeconds
  }

  return {
    schemaVersion: COMPANY_BOT_PROFILE_SCHEMA_VERSION,
    error: {
      code: value.error.code as CompanyBotErrorCode,
      ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {})
    }
  }
}

export function parseCompanyBotDefinitionReadRequest(value: unknown): CompanyBotDefinitionReadRequest | null {
  if (
    !isPlainRecord(value) ||
    containsForbiddenRequestKey(value) ||
    !hasAllowedKeys(value, ['schemaVersion', 'includeBody']) ||
    value.schemaVersion !== COMPANY_BOT_PROFILE_SCHEMA_VERSION
  ) {
    return null
  }

  if (value.includeBody !== undefined && typeof value.includeBody !== 'boolean') {
    return null
  }

  return {
    schemaVersion: COMPANY_BOT_PROFILE_SCHEMA_VERSION,
    ...(typeof value.includeBody === 'boolean' ? { includeBody: value.includeBody } : {})
  }
}

export function decodeCompanyBotDefinitionReadResponse(value: unknown): CompanyBotDefinitionReadResponse | null {
  if (!isPlainRecord(value) || containsForbiddenResponseKey(value)) {
    return null
  }

  const hasDefinition = Object.hasOwn(value, 'definition')
  const expectedKeys = hasDefinition
    ? ['schemaVersion', 'companyId', 'companyName', 'displayName', 'profileRevision', 'definitionRevision', 'enabled', 'definition']
    : ['schemaVersion', 'companyId', 'companyName', 'displayName', 'profileRevision', 'definitionRevision', 'enabled']

  if (!hasExactKeys(value, expectedKeys)) {
    return null
  }

  if (
    value.schemaVersion !== COMPANY_BOT_PROFILE_SCHEMA_VERSION ||
    !isValidCompanyBotUuid(value.companyId) ||
    !isNonEmptyBoundedString(value.companyName, 1, COMPANY_BOT_COMPANY_NAME_MAX) ||
    !isNonEmptyBoundedString(value.displayName, 1, COMPANY_BOT_VIEW_DISPLAY_NAME_MAX) ||
    !isValidCompanyBotRevision(value.profileRevision) ||
    !isValidCompanyBotRevision(value.definitionRevision) ||
    typeof value.enabled !== 'boolean'
  ) {
    return null
  }

  const head: CompanyBotDefinitionHeadResponse = {
    schemaVersion: COMPANY_BOT_PROFILE_SCHEMA_VERSION,
    companyId: value.companyId,
    companyName: value.companyName,
    displayName: value.displayName,
    profileRevision: value.profileRevision,
    definitionRevision: value.definitionRevision,
    enabled: value.enabled
  }

  if (!hasDefinition) {
    return head
  }

  const definition = decodeCompanyBotAssistantDefinition(value.definition)

  if (!definition) {
    return null
  }

  return { ...head, definition }
}

export function parseCompanyBotReconcileRequest(value: unknown): CompanyBotReconcileRequest | null {
  if (
    !isPlainRecord(value) ||
    containsForbiddenRequestKey(value) ||
    !hasExactKeys(value, ['schemaVersion', 'companyId']) ||
    value.schemaVersion !== COMPANY_BOT_PROFILE_SCHEMA_VERSION ||
    !isValidCompanyBotUuid(value.companyId)
  ) {
    return null
  }

  return {
    schemaVersion: COMPANY_BOT_PROFILE_SCHEMA_VERSION,
    companyId: value.companyId
  }
}

export function decodeCompanyBotReconcileResponse(value: unknown): CompanyBotReconcileResponse | null {
  if (
    !isPlainRecord(value) ||
    containsForbiddenResponseKey(value) ||
    !hasExactKeys(value, [
      'schemaVersion',
      'companyId',
      'profileRevision',
      'reconciledProfileRevision',
      'applied',
      'targetsUpdated',
      'handle'
    ])
  ) {
    return null
  }

  if (
    value.schemaVersion !== COMPANY_BOT_PROFILE_SCHEMA_VERSION ||
    !isValidCompanyBotUuid(value.companyId) ||
    !isValidCompanyBotRevision(value.profileRevision) ||
    typeof value.reconciledProfileRevision !== 'number' ||
    !Number.isSafeInteger(value.reconciledProfileRevision) ||
    value.reconciledProfileRevision < 0 ||
    typeof value.applied !== 'boolean' ||
    typeof value.targetsUpdated !== 'number' ||
    !Number.isSafeInteger(value.targetsUpdated) ||
    value.targetsUpdated < 0 ||
    value.targetsUpdated > 10_000 ||
    (value.handle !== null && !isValidCompanyBotHandle(value.handle))
  ) {
    return null
  }

  return {
    schemaVersion: COMPANY_BOT_PROFILE_SCHEMA_VERSION,
    companyId: value.companyId,
    profileRevision: value.profileRevision,
    reconciledProfileRevision: value.reconciledProfileRevision,
    applied: value.applied,
    targetsUpdated: value.targetsUpdated,
    handle: value.handle === null ? null : (value.handle as string)
  }
}

/* ------------------------------------------------------------------ company-workspace/1.12 helpers */

export function parseCompanyWorkspaceCreateBotInput(
  value: unknown,
  homeserverName?: string | null
): CompanyWorkspaceCreateBotInput | null {
  if (
    !isPlainRecord(value) ||
    containsForbiddenRequestKey(value) ||
    !hasAllowedKeys(value, ['displayName', 'handle', 'avatarMxc'])
  ) {
    return null
  }

  let displayName: string | undefined

  if (value.displayName !== undefined) {
    if (!isNonEmptyBoundedString(value.displayName, 1, COMPANY_BOT_DISPLAY_NAME_MAX)) {
      return null
    }

    displayName = value.displayName
  }

  let handle: string | undefined

  if (value.handle !== undefined) {
    if (!isValidCompanyBotHandleInput(value.handle)) {
      return null
    }

    handle = value.handle
  }

  let avatarMxc: string | null | undefined

  if (Object.hasOwn(value, 'avatarMxc') && value.avatarMxc !== undefined) {
    if (value.avatarMxc !== null && !isValidCompanyBotMxcForHomeserver(value.avatarMxc, homeserverName)) {
      return null
    }

    avatarMxc = value.avatarMxc === null ? null : (value.avatarMxc as string)
  }

  return {
    ...(displayName !== undefined ? { displayName } : {}),
    ...(handle !== undefined ? { handle } : {}),
    ...(avatarMxc !== undefined ? { avatarMxc } : {})
  }
}

export function decodeCompanyWorkspaceCreateBotResult(value: unknown): CompanyWorkspaceCreateBotResult | null {
  if (
    !isPlainRecord(value) ||
    containsForbiddenResponseKey(value) ||
    !hasExactKeys(value, ['displayName', 'isNamed', 'handle', 'handleStatus', 'avatarMxc', 'profileRevision'])
  ) {
    return null
  }

  if (
    !isNonEmptyBoundedString(value.displayName, 1, COMPANY_BOT_VIEW_DISPLAY_NAME_MAX) ||
    typeof value.isNamed !== 'boolean' ||
    (value.handle !== null && !isValidCompanyBotHandle(value.handle)) ||
    typeof value.handleStatus !== 'string' ||
    !CREATE_HANDLE_STATUS_SET.has(value.handleStatus) ||
    (value.avatarMxc !== null && !isValidCompanyBotMxc(value.avatarMxc)) ||
    !isValidCompanyBotRevision(value.profileRevision)
  ) {
    return null
  }

  return {
    displayName: value.displayName,
    isNamed: value.isNamed,
    handle: value.handle === null ? null : (value.handle as string),
    handleStatus: value.handleStatus as CompanyBotCreateHandleStatus,
    avatarMxc: value.avatarMxc === null ? null : (value.avatarMxc as string),
    profileRevision: value.profileRevision
  }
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
  if (
    !isPlainRecord(value) ||
    containsForbiddenRequestKey(value) ||
    !hasAllowedKeys(value, [
      'companyId',
      'requestId',
      'expectedProfileRevision',
      'expectedDefinitionRevision',
      'displayName',
      'avatarMxc',
      'definition'
    ]) ||
    !isValidCompanyBotUuid(value.companyId)
  ) {
    return null
  }

  const { companyId, ...rest } = value
  const parsed = parseCompanyBotProfileWriteRequest(
    { schemaVersion: COMPANY_BOT_PROFILE_SCHEMA_VERSION, ...rest },
    homeserverName
  )

  if (!parsed) {
    return null
  }

  return {
    companyId,
    requestId: parsed.requestId,
    expectedProfileRevision: parsed.expectedProfileRevision,
    ...(parsed.expectedDefinitionRevision !== undefined
      ? { expectedDefinitionRevision: parsed.expectedDefinitionRevision }
      : {}),
    ...(parsed.displayName !== undefined ? { displayName: parsed.displayName } : {}),
    ...(parsed.avatarMxc !== undefined ? { avatarMxc: parsed.avatarMxc } : {}),
    ...(parsed.definition !== undefined ? { definition: parsed.definition } : {})
  }
}

export function parseMatrixCompanyBotHandleSetInput(value: unknown): MatrixCompanyBotHandleSetInput | null {
  if (
    !isPlainRecord(value) ||
    containsForbiddenRequestKey(value) ||
    !hasExactKeys(value, ['companyId', 'requestId', 'handle']) ||
    !isValidCompanyBotUuid(value.companyId) ||
    !isValidCompanyBotUuid(value.requestId) ||
    !isValidCompanyBotHandleInput(value.handle)
  ) {
    return null
  }

  return {
    companyId: value.companyId,
    requestId: value.requestId,
    handle: value.handle
  }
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
