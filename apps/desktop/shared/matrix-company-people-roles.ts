/**
 * Team Space People & Roles v1 (`REQ-CONTACT-MANAGEMENT-01`, Wave P3).
 *
 * Frozen wire contract matching `atum-platform@e023de3da`:
 * - `GET /api/matrix/v1/companies/{companyId}/people-roles`
 * - `PATCH /api/matrix/v1/companies/{companyId}/people/{memberRef}/description`
 *
 * Zero permission coupling: `title` and `reportsTo` are purely descriptive facts
 * visible to active Team Space members and grant zero roles or capabilities.
 */

export const COMPANY_PEOPLE_ROLES_SCHEMA_VERSION = 1 as const
export const COMPANY_DESCRIPTION_TITLE_MAX_CODE_POINTS = 160 as const

const UUID_RE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u
const MEMBER_REF_RE = /^[A-Za-z0-9_-]{43}$/u
const SHA256_HEX_RE = /^[a-f0-9]{64}$/u

// Aligns 1:1 with Platform `0636` single-line canonical text hygiene:
// NFC, trimmed, single ASCII space separation, no control/bidi/line-sep/non-ASCII whitespace.
const BIDI_OR_LINE_SEP_RE = /[\u061C\u200E\u200F\u2028\u2029\u202A-\u202E\u2066-\u2069]/u
const HORIZONTAL_SPACE_RUN_RE = /[ \u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]+/gu
const NON_WS_CLASS =
  '[^ \\u0000-\\u001f\\u007f-\\u009f\\u00a0\\u061c\\u1680\\u2000-\\u200a\\u200e\\u200f\\u2028\\u2029\\u202a-\\u202e\\u202f\\u205f\\u2066-\\u2069\\u3000]'
const CANONICAL_TITLE_RE = new RegExp(`^${NON_WS_CLASS}+(?: ${NON_WS_CLASS}+)*$`, 'u')

function hasSingleLineControlChar(value: string): boolean {
  for (const ch of value) {
    const cp = ch.codePointAt(0)!

    if (cp <= 0x1f || (cp >= 0x7f && cp <= 0x9f)) {
      return true
    }
  }

  return false
}

export const COMPANY_PERSON_ROLES = ['owner', 'admin', 'member'] as const
export type CompanyPersonRole = (typeof COMPANY_PERSON_ROLES)[number]

export const COMPANY_PEOPLE_ROLES_ERROR_CODES = [
  'invalid',
  'unauthenticated',
  'denied',
  'not_found',
  'too_large',
  'rate_limited',
  'unavailable'
] as const
export type CompanyPeopleRolesErrorCode = (typeof COMPANY_PEOPLE_ROLES_ERROR_CODES)[number]

const PERSON_ROLE_SET: ReadonlySet<string> = new Set(COMPANY_PERSON_ROLES)
const ERROR_CODE_SET: ReadonlySet<string> = new Set(COMPANY_PEOPLE_ROLES_ERROR_CODES)

export interface CompanyChannelLeadEntry {
  readonly channelId: string
  readonly revision: number
}

export interface CompanyPeopleRolesViewer {
  readonly memberRef: string
  readonly role: CompanyPersonRole
}

export interface CompanyPersonRoleEntry {
  readonly memberRef: string
  readonly role: CompanyPersonRole
  readonly channelLeadOf: readonly CompanyChannelLeadEntry[]
  readonly title: string | null
  readonly reportsTo: string | null
  readonly descriptionRevision: number
}

export interface CompanyPeopleRolesResponse {
  readonly schemaVersion: typeof COMPANY_PEOPLE_ROLES_SCHEMA_VERSION
  readonly companyId: string
  readonly viewer: CompanyPeopleRolesViewer
  readonly snapshotDigest: string
  readonly people: readonly CompanyPersonRoleEntry[]
}

export interface CompanyMemberDescription {
  readonly memberRef: string
  readonly title: string | null
  readonly reportsTo: string | null
  readonly descriptionRevision: number
}

export interface CompanyMemberDescriptionPatchRequest {
  readonly schemaVersion: typeof COMPANY_PEOPLE_ROLES_SCHEMA_VERSION
  readonly expectedRevision: number
  readonly title?: string | null
  readonly reportsTo?: string | null
}

export interface CompanyMemberDescriptionPatchResponse {
  readonly schemaVersion: typeof COMPANY_PEOPLE_ROLES_SCHEMA_VERSION
  readonly companyId: string
  readonly description: CompanyMemberDescription
}

export interface CompanyMemberDescriptionConflictResponse {
  readonly schemaVersion: typeof COMPANY_PEOPLE_ROLES_SCHEMA_VERSION
  readonly error: 'conflict'
  readonly scope: 'description'
  readonly current: CompanyMemberDescription
}

export interface CompanyPeopleRolesErrorResponse {
  readonly schemaVersion: typeof COMPANY_PEOPLE_ROLES_SCHEMA_VERSION
  readonly error: CompanyPeopleRolesErrorCode
}

export interface MatrixCompanyMemberDescriptionUpdateInput {
  readonly companyId: string
  readonly memberRef: string
  readonly expectedRevision: number
  readonly title?: string | null
  readonly reportsTo?: string | null
}

export type MatrixCompanyPeopleRolesReadResult =
  | { readonly outcome: 'ok'; readonly data: CompanyPeopleRolesResponse }
  | { readonly outcome: CompanyPeopleRolesErrorCode; readonly retryAfterSeconds?: number }

export type MatrixCompanyMemberDescriptionPatchResult =
  | { readonly outcome: 'ok'; readonly companyId: string; readonly description: CompanyMemberDescription }
  | { readonly outcome: 'conflict'; readonly scope: 'description'; readonly current: CompanyMemberDescription }
  | { readonly outcome: CompanyPeopleRolesErrorCode; readonly retryAfterSeconds?: number }

export interface MatrixCompanyPeopleRolesBridge {
  read(
    companyId: string,
    identity?: { userId: string; deviceId: string }
  ): Promise<MatrixCompanyPeopleRolesReadResult>
  updateDescription(
    input: MatrixCompanyMemberDescriptionUpdateInput,
    identity?: { userId: string; deviceId: string }
  ): Promise<MatrixCompanyMemberDescriptionPatchResult>
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasExactKeys(value: Record<string, unknown>, expected: readonly string[]): boolean {
  const keys = Object.keys(value)

  return keys.length === expected.length && expected.every(key => Object.hasOwn(value, key))
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  const allowedSet = new Set(allowed)

  return Object.keys(value).every(key => allowedSet.has(key))
}

function hasUnpairedSurrogate(value: string): boolean {
  for (const ch of value) {
    const cp = ch.codePointAt(0)!

    if (cp >= 0xd800 && cp <= 0xdfff) {
      return true
    }
  }

  return false
}

export function companyPeopleRolesCodePointLength(value: string): number {
  let count = 0

  for (const _cp of value) {
    count += 1
  }

  return count
}

export function isValidCompanyPeopleRolesCompanyId(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value)
}

export function isValidCompanyMemberRef(value: unknown): value is string {
  return typeof value === 'string' && MEMBER_REF_RE.test(value)
}

export function isValidCompanySnapshotDigest(value: unknown): value is string {
  return typeof value === 'string' && SHA256_HEX_RE.test(value)
}

export function isValidCompanyDescriptionRevision(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

export function isValidCompanyChannelLeadRevision(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
}

export function isCompanyPersonRole(value: unknown): value is CompanyPersonRole {
  return typeof value === 'string' && PERSON_ROLE_SET.has(value)
}

export function isCompanyPeopleRolesErrorCode(value: unknown): value is CompanyPeopleRolesErrorCode {
  return typeof value === 'string' && ERROR_CODE_SET.has(value)
}

/**
 * Exact canonical wire predicate for Team Space member `title` matching Platform `0636` SQL 1:1.
 */
export function isCanonicalCompanyTitle(value: string): boolean {
  if (hasUnpairedSurrogate(value)) {
    return false
  }

  if (value.normalize('NFC') !== value) {
    return false
  }

  const cpLen = companyPeopleRolesCodePointLength(value)

  if (cpLen < 1 || cpLen > COMPANY_DESCRIPTION_TITLE_MAX_CODE_POINTS) {
    return false
  }

  return CANONICAL_TITLE_RE.test(value)
}

/**
 * Client-side helper to normalize user-entered titles into canonical wire form.
 * Returns `null` if the input contains disallowed characters or is empty / over 160 Unicode scalar values.
 */
export function sanitizeCompanyTitle(raw: string): string | null {
  if (hasUnpairedSurrogate(raw)) {
    return null
  }

  if (BIDI_OR_LINE_SEP_RE.test(raw) || hasSingleLineControlChar(raw)) {
    return null
  }

  const normalized = raw
    .normalize('NFC')
    .replace(HORIZONTAL_SPACE_RUN_RE, ' ')
    .replace(/^ +| +$/gu, '')

  return isCanonicalCompanyTitle(normalized) ? normalized : null
}

function decodeNullableTitle(value: unknown): { ok: true; value: string | null } | { ok: false } {
  if (value === null) {
    return { ok: true, value: null }
  }

  if (typeof value === 'string' && isCanonicalCompanyTitle(value)) {
    return { ok: true, value }
  }

  return { ok: false }
}

function decodeNullableMemberRef(value: unknown): { ok: true; value: string | null } | { ok: false } {
  if (value === null) {
    return { ok: true, value: null }
  }

  if (isValidCompanyMemberRef(value)) {
    return { ok: true, value }
  }

  return { ok: false }
}

export function decodeCompanyChannelLeadEntry(value: unknown): CompanyChannelLeadEntry | null {
  if (
    !isPlainObject(value) ||
    !hasExactKeys(value, ['channelId', 'revision']) ||
    !isValidCompanyPeopleRolesCompanyId(value.channelId) ||
    !isValidCompanyChannelLeadRevision(value.revision)
  ) {
    return null
  }

  return { channelId: value.channelId, revision: value.revision }
}

export function decodeCompanyPeopleRolesViewer(value: unknown): CompanyPeopleRolesViewer | null {
  if (
    !isPlainObject(value) ||
    !hasExactKeys(value, ['memberRef', 'role']) ||
    !isValidCompanyMemberRef(value.memberRef) ||
    !isCompanyPersonRole(value.role)
  ) {
    return null
  }

  return { memberRef: value.memberRef, role: value.role }
}

export function decodeCompanyPersonRoleEntry(value: unknown): CompanyPersonRoleEntry | null {
  if (
    !isPlainObject(value) ||
    !hasExactKeys(value, ['memberRef', 'role', 'channelLeadOf', 'title', 'reportsTo', 'descriptionRevision']) ||
    !isValidCompanyMemberRef(value.memberRef) ||
    !isCompanyPersonRole(value.role) ||
    !Array.isArray(value.channelLeadOf) ||
    !isValidCompanyDescriptionRevision(value.descriptionRevision)
  ) {
    return null
  }

  const title = decodeNullableTitle(value.title)
  const reportsTo = decodeNullableMemberRef(value.reportsTo)

  if (!title.ok || !reportsTo.ok) {
    return null
  }

  const channelLeadOf: CompanyChannelLeadEntry[] = []

  for (const item of value.channelLeadOf) {
    const decoded = decodeCompanyChannelLeadEntry(item)

    if (!decoded) {
      return null
    }

    channelLeadOf.push(decoded)
  }

  return {
    memberRef: value.memberRef,
    role: value.role,
    channelLeadOf,
    title: title.value,
    reportsTo: reportsTo.value,
    descriptionRevision: value.descriptionRevision
  }
}

export function decodeCompanyPeopleRolesResponse(value: unknown): CompanyPeopleRolesResponse | null {
  if (
    !isPlainObject(value) ||
    !hasExactKeys(value, ['schemaVersion', 'companyId', 'viewer', 'snapshotDigest', 'people']) ||
    value.schemaVersion !== COMPANY_PEOPLE_ROLES_SCHEMA_VERSION ||
    !isValidCompanyPeopleRolesCompanyId(value.companyId) ||
    !isValidCompanySnapshotDigest(value.snapshotDigest) ||
    !Array.isArray(value.people)
  ) {
    return null
  }

  const viewer = decodeCompanyPeopleRolesViewer(value.viewer)

  if (!viewer) {
    return null
  }

  const people: CompanyPersonRoleEntry[] = []

  for (const item of value.people) {
    const decoded = decodeCompanyPersonRoleEntry(item)

    if (!decoded) {
      return null
    }

    people.push(decoded)
  }

  return {
    schemaVersion: COMPANY_PEOPLE_ROLES_SCHEMA_VERSION,
    companyId: value.companyId,
    viewer,
    snapshotDigest: value.snapshotDigest,
    people
  }
}

export function decodeCompanyMemberDescription(value: unknown): CompanyMemberDescription | null {
  if (
    !isPlainObject(value) ||
    !hasExactKeys(value, ['memberRef', 'title', 'reportsTo', 'descriptionRevision']) ||
    !isValidCompanyMemberRef(value.memberRef) ||
    !isValidCompanyDescriptionRevision(value.descriptionRevision)
  ) {
    return null
  }

  const title = decodeNullableTitle(value.title)
  const reportsTo = decodeNullableMemberRef(value.reportsTo)

  if (!title.ok || !reportsTo.ok) {
    return null
  }

  return {
    memberRef: value.memberRef,
    title: title.value,
    reportsTo: reportsTo.value,
    descriptionRevision: value.descriptionRevision
  }
}

export function parseCompanyMemberDescriptionPatchRequest(value: unknown): CompanyMemberDescriptionPatchRequest | null {
  if (
    !isPlainObject(value) ||
    !hasOnlyKeys(value, ['schemaVersion', 'expectedRevision', 'title', 'reportsTo']) ||
    value.schemaVersion !== COMPANY_PEOPLE_ROLES_SCHEMA_VERSION ||
    !isValidCompanyDescriptionRevision(value.expectedRevision)
  ) {
    return null
  }

  const hasTitle = value.title !== undefined
  const hasReportsTo = value.reportsTo !== undefined

  if (!hasTitle && !hasReportsTo) {
    return null
  }

  let parsedTitle: string | null | undefined

  if (hasTitle) {
    const decoded = decodeNullableTitle(value.title)

    if (!decoded.ok) {
      return null
    }

    parsedTitle = decoded.value
  }

  let parsedReportsTo: string | null | undefined

  if (hasReportsTo) {
    const decoded = decodeNullableMemberRef(value.reportsTo)

    if (!decoded.ok) {
      return null
    }

    parsedReportsTo = decoded.value
  }

  return {
    schemaVersion: COMPANY_PEOPLE_ROLES_SCHEMA_VERSION,
    expectedRevision: value.expectedRevision,
    ...(hasTitle ? { title: parsedTitle } : {}),
    ...(hasReportsTo ? { reportsTo: parsedReportsTo } : {})
  }
}

export function parseMatrixCompanyMemberDescriptionUpdateInput(
  value: unknown
): MatrixCompanyMemberDescriptionUpdateInput | null {
  if (
    !isPlainObject(value) ||
    !hasOnlyKeys(value, ['companyId', 'memberRef', 'expectedRevision', 'title', 'reportsTo']) ||
    !isValidCompanyPeopleRolesCompanyId(value.companyId) ||
    !isValidCompanyMemberRef(value.memberRef)
  ) {
    return null
  }

  const patch = parseCompanyMemberDescriptionPatchRequest({
    schemaVersion: COMPANY_PEOPLE_ROLES_SCHEMA_VERSION,
    expectedRevision: value.expectedRevision,
    ...(value.title !== undefined ? { title: value.title } : {}),
    ...(value.reportsTo !== undefined ? { reportsTo: value.reportsTo } : {})
  })

  if (!patch) {
    return null
  }

  if (patch.reportsTo !== undefined && patch.reportsTo !== null && patch.reportsTo === value.memberRef) {
    return null
  }

  return {
    companyId: value.companyId,
    memberRef: value.memberRef,
    expectedRevision: patch.expectedRevision,
    ...(patch.title !== undefined ? { title: patch.title } : {}),
    ...(patch.reportsTo !== undefined ? { reportsTo: patch.reportsTo } : {})
  }
}

export function decodeCompanyMemberDescriptionPatchResponse(
  value: unknown
): CompanyMemberDescriptionPatchResponse | null {
  if (
    !isPlainObject(value) ||
    !hasExactKeys(value, ['schemaVersion', 'companyId', 'description']) ||
    value.schemaVersion !== COMPANY_PEOPLE_ROLES_SCHEMA_VERSION ||
    !isValidCompanyPeopleRolesCompanyId(value.companyId)
  ) {
    return null
  }

  const description = decodeCompanyMemberDescription(value.description)

  if (!description) {
    return null
  }

  return {
    schemaVersion: COMPANY_PEOPLE_ROLES_SCHEMA_VERSION,
    companyId: value.companyId,
    description
  }
}

export function decodeCompanyMemberDescriptionConflictResponse(
  value: unknown
): CompanyMemberDescriptionConflictResponse | null {
  if (
    !isPlainObject(value) ||
    !hasExactKeys(value, ['schemaVersion', 'error', 'scope', 'current']) ||
    value.schemaVersion !== COMPANY_PEOPLE_ROLES_SCHEMA_VERSION ||
    value.error !== 'conflict' ||
    value.scope !== 'description'
  ) {
    return null
  }

  const current = decodeCompanyMemberDescription(value.current)

  if (!current) {
    return null
  }

  return {
    schemaVersion: COMPANY_PEOPLE_ROLES_SCHEMA_VERSION,
    error: 'conflict',
    scope: 'description',
    current
  }
}

export function decodeCompanyPeopleRolesErrorResponse(value: unknown): CompanyPeopleRolesErrorResponse | null {
  if (
    !isPlainObject(value) ||
    !hasExactKeys(value, ['schemaVersion', 'error']) ||
    value.schemaVersion !== COMPANY_PEOPLE_ROLES_SCHEMA_VERSION ||
    !isCompanyPeopleRolesErrorCode(value.error)
  ) {
    return null
  }

  return {
    schemaVersion: COMPANY_PEOPLE_ROLES_SCHEMA_VERSION,
    error: value.error
  }
}
