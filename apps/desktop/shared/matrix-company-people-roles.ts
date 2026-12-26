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

import { z } from 'zod'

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

const zUuid = z.string().regex(UUID_RE)
const zMemberRef = z.string().regex(MEMBER_REF_RE)
const zSnapshotDigest = z.string().regex(SHA256_HEX_RE)
const zDescriptionRevision = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)
const zChannelLeadRevision = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER)
const zPersonRole = z.enum(COMPANY_PERSON_ROLES)
const zErrorCode = z.enum(COMPANY_PEOPLE_ROLES_ERROR_CODES)
const zSchemaVersion = z.literal(COMPANY_PEOPLE_ROLES_SCHEMA_VERSION)

export function isValidCompanyPeopleRolesCompanyId(value: unknown): value is string {
  return zUuid.safeParse(value).success
}

export function isValidCompanyMemberRef(value: unknown): value is string {
  return zMemberRef.safeParse(value).success
}

export function isValidCompanySnapshotDigest(value: unknown): value is string {
  return zSnapshotDigest.safeParse(value).success
}

export function isValidCompanyDescriptionRevision(value: unknown): value is number {
  return zDescriptionRevision.safeParse(value).success
}

export function isValidCompanyChannelLeadRevision(value: unknown): value is number {
  return zChannelLeadRevision.safeParse(value).success
}

export function isCompanyPersonRole(value: unknown): value is CompanyPersonRole {
  return zPersonRole.safeParse(value).success
}

export function isCompanyPeopleRolesErrorCode(value: unknown): value is CompanyPeopleRolesErrorCode {
  return zErrorCode.safeParse(value).success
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

const zNullableTitle = z.string().refine(isCanonicalCompanyTitle).nullable()
const zNullableMemberRef = zMemberRef.nullable()

const ChannelLeadEntrySchema = z.strictObject({
  channelId: zUuid,
  revision: zChannelLeadRevision
})

const PeopleRolesViewerSchema = z.strictObject({
  memberRef: zMemberRef,
  role: zPersonRole
})

const PersonRoleEntrySchema = z.strictObject({
  memberRef: zMemberRef,
  role: zPersonRole,
  channelLeadOf: z.array(ChannelLeadEntrySchema),
  title: zNullableTitle,
  reportsTo: zNullableMemberRef,
  descriptionRevision: zDescriptionRevision
})

const PeopleRolesResponseSchema = z.strictObject({
  schemaVersion: zSchemaVersion,
  companyId: zUuid,
  viewer: PeopleRolesViewerSchema,
  snapshotDigest: zSnapshotDigest,
  people: z.array(PersonRoleEntrySchema)
})

const MemberDescriptionSchema = z.strictObject({
  memberRef: zMemberRef,
  title: zNullableTitle,
  reportsTo: zNullableMemberRef,
  descriptionRevision: zDescriptionRevision
})

const MemberDescriptionPatchRequestSchema = z
  .strictObject({
    schemaVersion: zSchemaVersion,
    expectedRevision: zDescriptionRevision,
    title: zNullableTitle.optional(),
    reportsTo: zNullableMemberRef.optional()
  })
  .refine(patch => patch.title !== undefined || patch.reportsTo !== undefined)

const MemberDescriptionUpdateInputSchema = z
  .strictObject({
    companyId: zUuid,
    memberRef: zMemberRef,
    expectedRevision: zDescriptionRevision,
    title: zNullableTitle.optional(),
    reportsTo: zNullableMemberRef.optional()
  })
  .refine(
    input =>
      (input.title !== undefined || input.reportsTo !== undefined) &&
      (input.reportsTo === undefined || input.reportsTo === null || input.reportsTo !== input.memberRef)
  )

const MemberDescriptionPatchResponseSchema = z.strictObject({
  schemaVersion: zSchemaVersion,
  companyId: zUuid,
  description: MemberDescriptionSchema
})

const MemberDescriptionConflictResponseSchema = z.strictObject({
  schemaVersion: zSchemaVersion,
  error: z.literal('conflict'),
  scope: z.literal('description'),
  current: MemberDescriptionSchema
})

const PeopleRolesErrorResponseSchema = z.strictObject({
  schemaVersion: zSchemaVersion,
  error: zErrorCode
})

function parseStrict<T>(schema: z.ZodType, value: unknown): T | null {
  const parsed = schema.safeParse(value)

  return parsed.success ? (parsed.data as T) : null
}

export function decodeCompanyChannelLeadEntry(value: unknown): CompanyChannelLeadEntry | null {
  return parseStrict<CompanyChannelLeadEntry>(ChannelLeadEntrySchema, value)
}

export function decodeCompanyPeopleRolesViewer(value: unknown): CompanyPeopleRolesViewer | null {
  return parseStrict<CompanyPeopleRolesViewer>(PeopleRolesViewerSchema, value)
}

export function decodeCompanyPersonRoleEntry(value: unknown): CompanyPersonRoleEntry | null {
  return parseStrict<CompanyPersonRoleEntry>(PersonRoleEntrySchema, value)
}

export function decodeCompanyPeopleRolesResponse(value: unknown): CompanyPeopleRolesResponse | null {
  return parseStrict<CompanyPeopleRolesResponse>(PeopleRolesResponseSchema, value)
}

export function decodeCompanyMemberDescription(value: unknown): CompanyMemberDescription | null {
  return parseStrict<CompanyMemberDescription>(MemberDescriptionSchema, value)
}

export function parseCompanyMemberDescriptionPatchRequest(value: unknown): CompanyMemberDescriptionPatchRequest | null {
  const parsed = MemberDescriptionPatchRequestSchema.safeParse(value)

  if (!parsed.success) {
    return null
  }

  return {
    schemaVersion: COMPANY_PEOPLE_ROLES_SCHEMA_VERSION,
    expectedRevision: parsed.data.expectedRevision,
    ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
    ...(parsed.data.reportsTo !== undefined ? { reportsTo: parsed.data.reportsTo } : {})
  }
}

export function parseMatrixCompanyMemberDescriptionUpdateInput(
  value: unknown
): MatrixCompanyMemberDescriptionUpdateInput | null {
  const parsed = MemberDescriptionUpdateInputSchema.safeParse(value)

  if (!parsed.success) {
    return null
  }

  return {
    companyId: parsed.data.companyId,
    memberRef: parsed.data.memberRef,
    expectedRevision: parsed.data.expectedRevision,
    ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
    ...(parsed.data.reportsTo !== undefined ? { reportsTo: parsed.data.reportsTo } : {})
  }
}

export function decodeCompanyMemberDescriptionPatchResponse(
  value: unknown
): CompanyMemberDescriptionPatchResponse | null {
  return parseStrict<CompanyMemberDescriptionPatchResponse>(MemberDescriptionPatchResponseSchema, value)
}

export function decodeCompanyMemberDescriptionConflictResponse(
  value: unknown
): CompanyMemberDescriptionConflictResponse | null {
  return parseStrict<CompanyMemberDescriptionConflictResponse>(MemberDescriptionConflictResponseSchema, value)
}

export function decodeCompanyPeopleRolesErrorResponse(value: unknown): CompanyPeopleRolesErrorResponse | null {
  return parseStrict<CompanyPeopleRolesErrorResponse>(PeopleRolesErrorResponseSchema, value)
}
