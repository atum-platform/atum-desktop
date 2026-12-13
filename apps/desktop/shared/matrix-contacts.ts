/**
 * `atum.contacts/1` — Frozen personal contacts wire contract, client sanitizers,
 * strict validators, and typed Electron IPC bridge definitions (`REQ-CONTACT-MANAGEMENT-01`).
 *
 * Pinned against `atum-platform` `spec/contacts/v1` (`PINNED-SHA256`).
 */

export const PERSONAL_CONTACTS_PROFILE = 'atum.contacts/1' as const
export const PERSONAL_CONTACTS_SCHEMA_VERSION = 1 as const
export const PERSONAL_CONTACTS_MAX_COUNT = 500 as const
export const PERSONAL_CONTACTS_PINNED_SHA256 =
  '7e2926a2e33c0f9f4690aa671921247fbd30032497bf66cd9daedb3bc3add4e5' as const

export const PERSONAL_CONTACTS_LIMITS = {
  maxContacts: PERSONAL_CONTACTS_MAX_COUNT,
  aliasMaxCodePoints: 120,
  relationshipMaxCodePoints: 64,
  noteMaxCodePoints: 1000,
  noteMaxUtf8Bytes: 4000,
  writesPerHour: 120,
  createsPerHour: 60
} as const

export const PERSONAL_CONTACTS_FORBIDDEN_CLIENT_KEYS = [
  'principal',
  'principalId',
  'owner',
  'ownerPrincipal',
  'subjectPrincipal',
  'requestId',
  'updatedVia'
] as const

export const PERSONAL_CONTACTS_FORBIDDEN_SERVER_KEYS = [
  'principal',
  'principalId',
  'owner',
  'ownerPrincipal',
  'subjectPrincipal',
  'handle',
  'displayName',
  'requestId',
  'updatedVia'
] as const

export type PersonalContactTextFieldKind = 'alias' | 'relationship' | 'note'
export type PersonalContactSubjectState = 'active' | 'unavailable'
export type PersonalContactConflictScope = 'book' | 'contact'

export type PersonalContactErrorCode =
  | 'invalid'
  | 'unauthenticated'
  | 'denied'
  | 'not_found'
  | 'subject_unavailable'
  | 'too_large'
  | 'rate_limited'
  | 'unavailable'

export interface PersonalContactSaveSubject {
  matrixUser: string
}

export interface PersonalContactSubject {
  matrixUser: string
  state: PersonalContactSubjectState
}

export interface PersonalContact {
  contactId: string
  subject: PersonalContactSubject
  alias: string | null
  relationship: string | null
  note: string | null
  revision: number
  createdAt: string
  updatedAt: string
  /**
   * Provenance (`spec/contacts/v2`, plan §4.4): `invite` for a contact the server added when an invitation
   * was accepted, `manual` once saved or kept by hand. Absent on the v1 wire, which never sends it.
   */
  origin?: PersonalContactOrigin
}

export type PersonalContactOrigin = 'invite' | 'manual'

export interface PersonalContactListResponse {
  schemaVersion: typeof PERSONAL_CONTACTS_SCHEMA_VERSION
  bookRevision: number
  contacts: PersonalContact[]
}

export interface PersonalContactReadResponse {
  schemaVersion: typeof PERSONAL_CONTACTS_SCHEMA_VERSION
  bookRevision: number
  contact: PersonalContact
}

export interface PersonalContactSaveRequest {
  schemaVersion: typeof PERSONAL_CONTACTS_SCHEMA_VERSION
  expectedBookRevision: number
  subject: PersonalContactSaveSubject
  alias?: string | null
  relationship?: string | null
  note?: string | null
}

export interface PersonalContactSaveResponse {
  schemaVersion: typeof PERSONAL_CONTACTS_SCHEMA_VERSION
  bookRevision: number
  contact: PersonalContact
}

export interface PersonalContactUpdateRequest {
  schemaVersion: typeof PERSONAL_CONTACTS_SCHEMA_VERSION
  expectedRevision: number
  alias?: string | null
  relationship?: string | null
  note?: string | null
}

export interface PersonalContactUpdateResponse {
  schemaVersion: typeof PERSONAL_CONTACTS_SCHEMA_VERSION
  bookRevision: number
  contact: PersonalContact
}

export interface PersonalContactRemoveRequest {
  schemaVersion: typeof PERSONAL_CONTACTS_SCHEMA_VERSION
  expectedRevision: number
}

export interface PersonalContactRemoveResponse {
  schemaVersion: typeof PERSONAL_CONTACTS_SCHEMA_VERSION
  bookRevision: number
  contactId: string
  removed: true
}

export interface PersonalContactConflictResponse {
  schemaVersion: typeof PERSONAL_CONTACTS_SCHEMA_VERSION
  error: 'conflict'
  scope: PersonalContactConflictScope
  current: PersonalContact | null
  bookRevision: number
}

export interface PersonalContactLimitReachedResponse {
  schemaVersion: typeof PERSONAL_CONTACTS_SCHEMA_VERSION
  error: 'limit_reached'
  limit: typeof PERSONAL_CONTACTS_MAX_COUNT
  bookRevision: number
}

export interface PersonalContactErrorResponse {
  schemaVersion: typeof PERSONAL_CONTACTS_SCHEMA_VERSION
  error: PersonalContactErrorCode
}

export type PersonalContactCommonErrorResult =
  | { outcome: 'invalid' }
  | { outcome: 'unauthenticated' }
  | { outcome: 'denied' }
  | { outcome: 'too_large' }
  | { outcome: 'rate_limited'; retryAfterSeconds?: number }
  | { outcome: 'unavailable' }

export type PersonalContactListResult =
  | { outcome: 'ok'; bookRevision: number; contacts: PersonalContact[] }
  | { outcome: 'not_found' }
  | PersonalContactCommonErrorResult

export type PersonalContactReadResult =
  | { outcome: 'ok'; bookRevision: number; contact: PersonalContact }
  | { outcome: 'not_found' }
  | PersonalContactCommonErrorResult

export type PersonalContactSaveResult =
  | { outcome: 'ok'; bookRevision: number; contact: PersonalContact }
  | {
      outcome: 'conflict'
      scope: PersonalContactConflictScope
      current: PersonalContact | null
      bookRevision: number
    }
  | {
      outcome: 'limit_reached'
      limit: typeof PERSONAL_CONTACTS_MAX_COUNT
      bookRevision: number
    }
  | { outcome: 'subject_unavailable' }
  | { outcome: 'not_found' }
  | PersonalContactCommonErrorResult

export type PersonalContactUpdateResult =
  | { outcome: 'ok'; bookRevision: number; contact: PersonalContact }
  | {
      outcome: 'conflict'
      scope: PersonalContactConflictScope
      current: PersonalContact | null
      bookRevision: number
    }
  | { outcome: 'not_found' }
  | PersonalContactCommonErrorResult

export type PersonalContactRemoveResult =
  | { outcome: 'ok'; bookRevision: number; contactId: string; removed: true }
  | {
      outcome: 'conflict'
      scope: PersonalContactConflictScope
      current: PersonalContact | null
      bookRevision: number
    }
  | { outcome: 'not_found' }
  | PersonalContactCommonErrorResult

export interface PersonalContactBridgeIdentity {
  userId: string
  deviceId: string
}

export interface MatrixContactsBridge {
  list(identity?: PersonalContactBridgeIdentity): Promise<PersonalContactListResult>
  read(contactId: string, identity?: PersonalContactBridgeIdentity): Promise<PersonalContactReadResult>
  save(input: PersonalContactSaveRequest, identity?: PersonalContactBridgeIdentity): Promise<PersonalContactSaveResult>
  update(
    contactId: string,
    input: PersonalContactUpdateRequest,
    identity?: PersonalContactBridgeIdentity
  ): Promise<PersonalContactUpdateResult>
  remove(
    contactId: string,
    input: PersonalContactRemoveRequest,
    identity?: PersonalContactBridgeIdentity
  ): Promise<PersonalContactRemoveResult>
}

const UUID_RE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u
const MATRIX_USER_RE = /^@[a-z0-9._=/-]{1,255}:[A-Za-z0-9.-]{1,253}(?::[0-9]{1,5})?$/u
const ISO_UTC_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,6})?Z$/u

// Reject Unicode bidi overrides/isolates/marks and line/paragraph separators everywhere.
const BIDI_OR_LINE_SEP_RE = /[\u061C\u200E\u200F\u2028\u2029\u202A-\u202E\u2066-\u2069]/u
// Single-line fields reject all C0/DEL/C1 control characters (including CR, LF, TAB).
// eslint-disable-next-line no-control-regex
const SINGLE_LINE_CONTROL_RE = /[\u0000-\u001F\u007F-\u009F]/u
// Notes allow LF (\n), while rejecting every other C0/DEL/C1 control character.
// eslint-disable-next-line no-control-regex
const NOTE_CONTROL_RE = /[\u0000-\u0009\u000B-\u001F\u007F-\u009F]/u
const HORIZONTAL_SPACE_RUN_RE = /[ \u00A0\u1680\u2000-\u200A\u202F\u205F\u3000]+/gu

// Exact canonical wire regexes matching spec/contacts/v1/contract.json 1:1.
const NON_WS_CLASS =
  '[^ \\u0000-\\u001f\\u007f-\\u009f\\u00a0\\u061c\\u1680\\u2000-\\u200a\\u200e\\u200f\\u2028\\u2029\\u202a-\\u202e\\u202f\\u205f\\u2066-\\u2069\\u3000]'

const CANONICAL_SINGLE_LINE_RE = new RegExp(`^${NON_WS_CLASS}+(?: ${NON_WS_CLASS}+)*$`, 'u')
const CANONICAL_NOTE_RE = new RegExp(`^${NON_WS_CLASS}+(?:(?: |\\n+)${NON_WS_CLASS}+)*$`, 'u')

const ERROR_CODES = new Set<PersonalContactErrorCode>([
  'invalid',
  'unauthenticated',
  'denied',
  'not_found',
  'subject_unavailable',
  'too_large',
  'rate_limited',
  'unavailable'
])

const utf8Encoder = new TextEncoder()

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasAllowedKeys(
  record: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[] = []
): boolean {
  for (const key of required) {
    if (!Object.hasOwn(record, key)) {
      return false
    }
  }

  for (const key of Object.keys(record)) {
    if (!required.includes(key) && !optional.includes(key)) {
      return false
    }
  }

  return true
}

function hasLoneSurrogate(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)

    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0

      if (next >= 0xdc00 && next <= 0xdfff) {
        i += 1

        continue
      }

      return true
    }

    if (code >= 0xdc00 && code <= 0xdfff) {
      return true
    }
  }

  return false
}

/** Counts Unicode scalar values (code points), NOT UTF-16 code units. */
export function contactCodePointLength(value: string): number {
  let count = 0

  for (const _cp of value) {
    count += 1
  }

  return count
}

function maxCodePointsFor(kind: PersonalContactTextFieldKind): number {
  if (kind === 'alias') {
    return PERSONAL_CONTACTS_LIMITS.aliasMaxCodePoints
  }

  if (kind === 'relationship') {
    return PERSONAL_CONTACTS_LIMITS.relationshipMaxCodePoints
  }

  return PERSONAL_CONTACTS_LIMITS.noteMaxCodePoints
}

export function isValidPersonalContactId(value: unknown): value is string {
  return typeof value === 'string' && value.length === 36 && UUID_RE.test(value)
}

export function isValidPersonalContactMatrixUser(value: unknown): value is string {
  if (typeof value !== 'string' || hasLoneSurrogate(value)) {
    return false
  }

  const len = contactCodePointLength(value)

  return len >= 4 && len <= 1024 && MATRIX_USER_RE.test(value)
}

export function isValidPersonalContactIsoUtc(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 20 && value.length <= 27 && ISO_UTC_RE.test(value)
}

export function isValidPersonalContactBookRevision(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

export function isValidPersonalContactRevision(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
}

/**
 * Exact canonical wire predicate matching `spec/contacts/v1/contract.json` 1:1.
 * Enforces Unicode scalar-value bounds, NFC normalization, canonical whitespace,
 * and rejects control chars, non-ASCII whitespace, and bidi controls/overrides.
 */
export function isCanonicalContactText(value: unknown, kind: PersonalContactTextFieldKind): value is string {
  if (typeof value !== 'string' || hasLoneSurrogate(value)) {
    return false
  }

  if (value.normalize('NFC') !== value) {
    return false
  }

  const cpLen = contactCodePointLength(value)

  if (cpLen < 1 || cpLen > maxCodePointsFor(kind)) {
    return false
  }

  if (kind === 'note') {
    if (utf8Encoder.encode(value).byteLength > PERSONAL_CONTACTS_LIMITS.noteMaxUtf8Bytes) {
      return false
    }

    return CANONICAL_NOTE_RE.test(value)
  }

  return CANONICAL_SINGLE_LINE_RE.test(value)
}

/**
 * Client-side input sanitizer converting user-entered text into canonical
 * `atum.contacts/1` wire form. Returns `null` when empty, over limit, or
 * containing disallowed control/bidi/separator characters.
 */
export function sanitizeContactText(raw: string, kind: PersonalContactTextFieldKind): string | null {
  if (typeof raw !== 'string' || hasLoneSurrogate(raw) || BIDI_OR_LINE_SEP_RE.test(raw)) {
    return null
  }

  if (kind === 'note') {
    if (NOTE_CONTROL_RE.test(raw)) {
      return null
    }

    const normalized = raw
      .normalize('NFC')
      .replace(HORIZONTAL_SPACE_RUN_RE, ' ')
      .replace(/ *\n */gu, '\n')
      .replace(/^[ \n]+|[ \n]+$/gu, '')

    const cpLen = contactCodePointLength(normalized)

    if (cpLen < 1 || cpLen > PERSONAL_CONTACTS_LIMITS.noteMaxCodePoints) {
      return null
    }

    if (utf8Encoder.encode(normalized).byteLength > PERSONAL_CONTACTS_LIMITS.noteMaxUtf8Bytes) {
      return null
    }

    return isCanonicalContactText(normalized, 'note') ? normalized : null
  }

  if (SINGLE_LINE_CONTROL_RE.test(raw)) {
    return null
  }

  const normalized = raw
    .normalize('NFC')
    .replace(HORIZONTAL_SPACE_RUN_RE, ' ')
    .replace(/^ +| +$/gu, '')

  const cpLen = contactCodePointLength(normalized)

  if (cpLen < 1 || cpLen > maxCodePointsFor(kind)) {
    return null
  }

  return isCanonicalContactText(normalized, kind) ? normalized : null
}

export function sanitizeContactAlias(raw: string): string | null {
  return sanitizeContactText(raw, 'alias')
}

export function sanitizeContactRelationship(raw: string): string | null {
  return sanitizeContactText(raw, 'relationship')
}

export function sanitizeContactNote(raw: string): string | null {
  return sanitizeContactText(raw, 'note')
}

function parseNullableCanonicalText(value: unknown, kind: PersonalContactTextFieldKind): string | null | undefined {
  if (value === null) {
    return null
  }

  return isCanonicalContactText(value, kind) ? value : undefined
}

export function parsePersonalContactSubject(value: unknown): PersonalContactSubject | null {
  if (!isPlainObject(value) || !hasAllowedKeys(value, ['matrixUser', 'state'])) {
    return null
  }

  if (!isValidPersonalContactMatrixUser(value.matrixUser)) {
    return null
  }

  if (value.state !== 'active' && value.state !== 'unavailable') {
    return null
  }

  return {
    matrixUser: value.matrixUser,
    state: value.state
  }
}

export function parsePersonalContact(value: unknown): PersonalContact | null {
  if (
    !isPlainObject(value) ||
    !hasAllowedKeys(value, [
      'contactId',
      'subject',
      'alias',
      'relationship',
      'note',
      'revision',
      'createdAt',
      'updatedAt'
    ], ['origin'])
  ) {
    return null
  }

  if (value.origin !== undefined && value.origin !== 'invite' && value.origin !== 'manual') {
    return null
  }

  if (!isValidPersonalContactId(value.contactId)) {
    return null
  }

  const subject = parsePersonalContactSubject(value.subject)

  if (!subject) {
    return null
  }

  const alias = parseNullableCanonicalText(value.alias, 'alias')
  const relationship = parseNullableCanonicalText(value.relationship, 'relationship')
  const note = parseNullableCanonicalText(value.note, 'note')

  if (alias === undefined || relationship === undefined || note === undefined) {
    return null
  }

  if (
    !isValidPersonalContactRevision(value.revision) ||
    !isValidPersonalContactIsoUtc(value.createdAt) ||
    !isValidPersonalContactIsoUtc(value.updatedAt)
  ) {
    return null
  }

  return {
    contactId: value.contactId,
    subject,
    alias,
    relationship,
    note,
    revision: value.revision,
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
    ...(value.origin === 'invite' || value.origin === 'manual' ? { origin: value.origin } : {})
  }
}

export function parsePersonalContactListResponse(value: unknown): PersonalContactListResponse | null {
  if (!isPlainObject(value) || !hasAllowedKeys(value, ['schemaVersion', 'bookRevision', 'contacts'])) {
    return null
  }

  if (
    value.schemaVersion !== PERSONAL_CONTACTS_SCHEMA_VERSION ||
    !isValidPersonalContactBookRevision(value.bookRevision) ||
    !Array.isArray(value.contacts) ||
    value.contacts.length > PERSONAL_CONTACTS_MAX_COUNT
  ) {
    return null
  }

  const contacts: PersonalContact[] = []

  for (const item of value.contacts) {
    const parsed = parsePersonalContact(item)

    if (!parsed) {
      return null
    }

    contacts.push(parsed)
  }

  return {
    schemaVersion: PERSONAL_CONTACTS_SCHEMA_VERSION,
    bookRevision: value.bookRevision,
    contacts
  }
}

export function parsePersonalContactReadResponse(value: unknown): PersonalContactReadResponse | null {
  if (!isPlainObject(value) || !hasAllowedKeys(value, ['schemaVersion', 'bookRevision', 'contact'])) {
    return null
  }

  if (
    value.schemaVersion !== PERSONAL_CONTACTS_SCHEMA_VERSION ||
    !isValidPersonalContactBookRevision(value.bookRevision)
  ) {
    return null
  }

  const contact = parsePersonalContact(value.contact)

  if (!contact) {
    return null
  }

  return {
    schemaVersion: PERSONAL_CONTACTS_SCHEMA_VERSION,
    bookRevision: value.bookRevision,
    contact
  }
}

export function parsePersonalContactSaveRequest(value: unknown): PersonalContactSaveRequest | null {
  if (
    !isPlainObject(value) ||
    !hasAllowedKeys(value, ['schemaVersion', 'expectedBookRevision', 'subject'], ['alias', 'relationship', 'note'])
  ) {
    return null
  }

  if (
    value.schemaVersion !== PERSONAL_CONTACTS_SCHEMA_VERSION ||
    !isValidPersonalContactBookRevision(value.expectedBookRevision)
  ) {
    return null
  }

  if (
    !isPlainObject(value.subject) ||
    !hasAllowedKeys(value.subject, ['matrixUser']) ||
    !isValidPersonalContactMatrixUser(value.subject.matrixUser)
  ) {
    return null
  }

  const out: PersonalContactSaveRequest = {
    schemaVersion: PERSONAL_CONTACTS_SCHEMA_VERSION,
    expectedBookRevision: value.expectedBookRevision,
    subject: { matrixUser: value.subject.matrixUser }
  }

  if (Object.hasOwn(value, 'alias') && value.alias !== undefined) {
    const alias = parseNullableCanonicalText(value.alias, 'alias')

    if (alias === undefined) {
      return null
    }

    out.alias = alias
  }

  if (Object.hasOwn(value, 'relationship') && value.relationship !== undefined) {
    const relationship = parseNullableCanonicalText(value.relationship, 'relationship')

    if (relationship === undefined) {
      return null
    }

    out.relationship = relationship
  }

  if (Object.hasOwn(value, 'note') && value.note !== undefined) {
    const note = parseNullableCanonicalText(value.note, 'note')

    if (note === undefined) {
      return null
    }

    out.note = note
  }

  return out
}

export function parsePersonalContactSaveResponse(value: unknown): PersonalContactSaveResponse | null {
  return parsePersonalContactReadResponse(value)
}

export function parsePersonalContactUpdateRequest(value: unknown): PersonalContactUpdateRequest | null {
  if (
    !isPlainObject(value) ||
    !hasAllowedKeys(value, ['schemaVersion', 'expectedRevision'], ['alias', 'relationship', 'note'])
  ) {
    return null
  }

  if (
    value.schemaVersion !== PERSONAL_CONTACTS_SCHEMA_VERSION ||
    !isValidPersonalContactRevision(value.expectedRevision)
  ) {
    return null
  }

  const out: PersonalContactUpdateRequest = {
    schemaVersion: PERSONAL_CONTACTS_SCHEMA_VERSION,
    expectedRevision: value.expectedRevision
  }

  let fieldCount = 0

  if (Object.hasOwn(value, 'alias') && value.alias !== undefined) {
    const alias = parseNullableCanonicalText(value.alias, 'alias')

    if (alias === undefined) {
      return null
    }

    out.alias = alias
    fieldCount += 1
  }

  if (Object.hasOwn(value, 'relationship') && value.relationship !== undefined) {
    const relationship = parseNullableCanonicalText(value.relationship, 'relationship')

    if (relationship === undefined) {
      return null
    }

    out.relationship = relationship
    fieldCount += 1
  }

  if (Object.hasOwn(value, 'note') && value.note !== undefined) {
    const note = parseNullableCanonicalText(value.note, 'note')

    if (note === undefined) {
      return null
    }

    out.note = note
    fieldCount += 1
  }

  if (fieldCount < 1) {
    return null
  }

  return out
}

export function parsePersonalContactUpdateResponse(value: unknown): PersonalContactUpdateResponse | null {
  return parsePersonalContactReadResponse(value)
}

export function parsePersonalContactRemoveRequest(value: unknown): PersonalContactRemoveRequest | null {
  if (!isPlainObject(value) || !hasAllowedKeys(value, ['schemaVersion', 'expectedRevision'])) {
    return null
  }

  if (
    value.schemaVersion !== PERSONAL_CONTACTS_SCHEMA_VERSION ||
    !isValidPersonalContactRevision(value.expectedRevision)
  ) {
    return null
  }

  return {
    schemaVersion: PERSONAL_CONTACTS_SCHEMA_VERSION,
    expectedRevision: value.expectedRevision
  }
}

export function parsePersonalContactRemoveResponse(value: unknown): PersonalContactRemoveResponse | null {
  if (!isPlainObject(value) || !hasAllowedKeys(value, ['schemaVersion', 'bookRevision', 'contactId', 'removed'])) {
    return null
  }

  if (
    value.schemaVersion !== PERSONAL_CONTACTS_SCHEMA_VERSION ||
    !isValidPersonalContactBookRevision(value.bookRevision) ||
    !isValidPersonalContactId(value.contactId) ||
    value.removed !== true
  ) {
    return null
  }

  return {
    schemaVersion: PERSONAL_CONTACTS_SCHEMA_VERSION,
    bookRevision: value.bookRevision,
    contactId: value.contactId,
    removed: true
  }
}

export function parsePersonalContactConflictResponse(value: unknown): PersonalContactConflictResponse | null {
  if (!isPlainObject(value) || !hasAllowedKeys(value, ['schemaVersion', 'error', 'scope', 'current', 'bookRevision'])) {
    return null
  }

  if (
    value.schemaVersion !== PERSONAL_CONTACTS_SCHEMA_VERSION ||
    value.error !== 'conflict' ||
    (value.scope !== 'book' && value.scope !== 'contact') ||
    !isValidPersonalContactBookRevision(value.bookRevision)
  ) {
    return null
  }

  if (value.current === null) {
    return {
      schemaVersion: PERSONAL_CONTACTS_SCHEMA_VERSION,
      error: 'conflict',
      scope: value.scope,
      current: null,
      bookRevision: value.bookRevision
    }
  }

  const current = parsePersonalContact(value.current)

  if (!current) {
    return null
  }

  return {
    schemaVersion: PERSONAL_CONTACTS_SCHEMA_VERSION,
    error: 'conflict',
    scope: value.scope,
    current,
    bookRevision: value.bookRevision
  }
}

export function parsePersonalContactLimitReachedResponse(value: unknown): PersonalContactLimitReachedResponse | null {
  if (!isPlainObject(value) || !hasAllowedKeys(value, ['schemaVersion', 'error', 'limit', 'bookRevision'])) {
    return null
  }

  if (
    value.schemaVersion !== PERSONAL_CONTACTS_SCHEMA_VERSION ||
    value.error !== 'limit_reached' ||
    value.limit !== PERSONAL_CONTACTS_MAX_COUNT ||
    !isValidPersonalContactBookRevision(value.bookRevision)
  ) {
    return null
  }

  return {
    schemaVersion: PERSONAL_CONTACTS_SCHEMA_VERSION,
    error: 'limit_reached',
    limit: PERSONAL_CONTACTS_MAX_COUNT,
    bookRevision: value.bookRevision
  }
}

export function parsePersonalContactErrorResponse(value: unknown): PersonalContactErrorResponse | null {
  if (!isPlainObject(value) || !hasAllowedKeys(value, ['schemaVersion', 'error'])) {
    return null
  }

  if (
    value.schemaVersion !== PERSONAL_CONTACTS_SCHEMA_VERSION ||
    typeof value.error !== 'string' ||
    !ERROR_CODES.has(value.error as PersonalContactErrorCode)
  ) {
    return null
  }

  return {
    schemaVersion: PERSONAL_CONTACTS_SCHEMA_VERSION,
    error: value.error as PersonalContactErrorCode
  }
}
