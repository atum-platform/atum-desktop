import { z } from 'zod'

import { MATRIX_ALIAS_CONTACTS_MAX, type MatrixAliasContact, type MatrixAliasErrorCode, type MatrixAliasRequest, type MatrixAliasView } from '../../shared/matrix-aliases'
import { MATRIX_INVITE_LINK_TOKEN_PATTERN } from '../../shared/matrix-invite-link'
import { strictWireObject } from '../../shared/strict-wire-object'

import type { NativeGrant } from './authorization'
import { readDomainJson } from './domain'
import { isJsonContentType, parseRetryAfter, readDomainErrorEnvelope } from './domain-http'

const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
const HANDLE = /^[a-z][a-z0-9_]{2,31}$/
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u
// The same address shape a conversation's invite accepts, so a found person can be messaged.
const MATRIX_USER = /^@[^:\s]+:[^\s]+$/
const PRINCIPAL_KINDS = ['human', 'agent', 'app', 'organization'] as const
// The local Matrix ID the contacts route accepts (spec/public-handles/v1.1), at most 255 bytes.
const CONTACT_USER = /^@[a-z0-9._=/-]{1,255}:[A-Za-z0-9.-]{1,253}(?::[0-9]{1,5})?$/u

const normalized = (value: string) => {
  const result = value.replace(/^@/, '').toLowerCase()

  return HANDLE.test(result) ? result : null
}

const UuidSchema = z.string().regex(UUID)
const HandleSchema = z.string().regex(HANDLE)
const MatrixUserSchema = z.string().max(1024).regex(MATRIX_USER)
const ContactUserSchema = z.string().regex(CONTACT_USER).refine(v => Buffer.byteLength(v, 'utf8') <= 255)
const GenerationSchema = z.int().min(1)
const HandleInputSchema = z.string().min(1).refine(v => Buffer.byteLength(v, 'utf8') <= 33)
const EmailSchema = z.string().max(254).regex(EMAIL).refine(v => v === v.trim() && v === v.toLowerCase())

export class MatrixAliasError extends Error {
  constructor(readonly code: MatrixAliasErrorCode, readonly retryAfterSeconds?: number) { super(`matrix_alias_${code}`) }
}

/** The longest wait a rename refusal names: the platform's 30 days, and a day's margin. */
const RENAME_WAIT_MAX_SECONDS = 31 * 86400

const AliasRequestSchema = z.union([
  strictWireObject({ action: z.literal('current'), assistantId: UuidSchema.optional() }),
  strictWireObject({ action: z.literal('check'), handle: HandleInputSchema, assistantId: UuidSchema.optional() }),
  strictWireObject({ action: z.literal('lookup'), handle: HandleInputSchema }),
  strictWireObject({ action: z.literal('search'), email: EmailSchema }),
  strictWireObject({
    action: z.literal('contacts'),
    matrixUsers: z.array(ContactUserSchema).min(1).max(MATRIX_ALIAS_CONTACTS_MAX).refine(u => new Set(u).size === u.length),
    schemaVersion: z.literal(2).optional()
  }),
  strictWireObject({ action: z.literal('claim'), handle: HandleInputSchema, requestId: UuidSchema, assistantId: UuidSchema.optional() }),
  strictWireObject({ action: z.literal('rename'), handle: HandleInputSchema, from: HandleInputSchema, requestId: UuidSchema, assistantId: UuidSchema.optional() }),
  strictWireObject({ action: z.literal('invite'), email: EmailSchema, locale: z.enum(['vi', 'en']), requestId: UuidSchema }),
  strictWireObject({ action: z.literal('accept'), token: z.string().regex(MATRIX_INVITE_LINK_TOKEN_PATTERN) })
])

const CurrentResponseSchema = strictWireObject({ handle: HandleSchema, generation: GenerationSchema }).nullable()
const CheckCodeSchema = z.enum(['alias_invalid', 'alias_bot_suffix_required', 'alias_bot_suffix_reserved', 'alias_reserved', 'alias_unavailable'])
const CheckResponseSchema = strictWireObject({ handle: HandleSchema.nullable(), available: z.boolean(), code: CheckCodeSchema.nullable() })
const LookupResponseSchema = z.union([
  strictWireObject({
    handle: HandleSchema,
    state: z.literal('assigned'),
    principal: UuidSchema,
    kind: z.enum(PRINCIPAL_KINDS),
    generation: GenerationSchema,
    matrixUser: MatrixUserSchema.nullable()
  }),
  strictWireObject({ handle: z.null(), state: z.literal('invalid') }),
  strictWireObject({ handle: HandleSchema, state: z.enum(['available', 'unavailable']) })
])
const SearchResponseSchema = strictWireObject({ kind: z.literal('search'), matrixUser: MatrixUserSchema.nullable() })
const InviteResponseSchema = z.union([
  strictWireObject({ state: z.literal('invited'), expiresAt: z.int() }),
  strictWireObject({ state: z.literal('limited'), retryAfterSeconds: z.int().min(1).max(86400) })
])
const AcceptResponseSchema = z.union([
  strictWireObject({ state: z.literal('accepted'), inviterMatrixUser: MatrixUserSchema }),
  strictWireObject({ state: z.enum(['self', 'unavailable']) })
])
const ContactsV1Schema = strictWireObject({
  contacts: z.array(strictWireObject({ matrixUser: z.string(), handle: HandleSchema.nullable() }))
})
const ContactsV2EntrySchema = z.union([
  strictWireObject({ matrixUser: z.string(), status: z.literal('resolved'), handle: HandleSchema, generation: GenerationSchema }),
  strictWireObject({ matrixUser: z.string(), status: z.enum(['not_visible', 'unknown']), handle: z.null(), generation: z.null() })
])
const ContactsV2Schema = strictWireObject({
  contacts: z.array(ContactsV2EntrySchema),
  schemaVersion: z.literal(2),
  revision: z.int().min(0)
})
const ClaimResponseSchema = strictWireObject({
  handle: HandleSchema,
  state: z.literal('assigned'),
  principal: UuidSchema,
  generation: GenerationSchema,
  replayed: z.literal(true).optional()
})
const RenameResponseSchema = strictWireObject({
  handle: HandleSchema,
  state: z.literal('assigned'),
  principal: UuidSchema,
  generation: GenerationSchema,
  previous: HandleSchema,
  replayed: z.literal(true).optional()
})

/** Fixed operations only. No caller owner, principal, URL, bearer or arbitrary RPC. */
export function parseMatrixAliasRequest(value: unknown): MatrixAliasRequest {
  if (value !== null && typeof value === 'object' && Object.hasOwn(value, 'assistantId') && (value as Record<string, unknown>).assistantId === undefined) {
    throw new MatrixAliasError('invalid')
  }

  const parsed = AliasRequestSchema.safeParse(value)

  if (!parsed.success) { throw new MatrixAliasError('invalid') }

  const data = parsed.data

  if (data.action === 'contacts') {
    return { action: 'contacts', matrixUsers: [...data.matrixUsers], ...(data.schemaVersion === 2 ? { schemaVersion: 2 as const } : {}) }
  }

  if ('assistantId' in data && data.assistantId === undefined) {
    const rest = { ...data }
    delete rest.assistantId

    return rest as MatrixAliasRequest
  }

  return data as MatrixAliasRequest
}

export function parseMatrixAliasResponse(value: unknown, input: MatrixAliasRequest): MatrixAliasView {
  function invalid(): never { throw new MatrixAliasError('unavailable') }

  if (input.action === 'current') {
    const parsed = CurrentResponseSchema.safeParse(value)

    if (!parsed.success) { invalid() }

    return { kind: 'current', alias: parsed.data }
  }

  if (input.action === 'check') {
    const parsed = CheckResponseSchema.safeParse(value)

    if (!parsed.success || parsed.data.available !== (parsed.data.code === null) ||
      parsed.data.handle !== normalized(input.handle) || (parsed.data.available && parsed.data.handle === null)) { invalid() }

    return {
      kind: 'check',
      handle: parsed.data.handle ?? null,
      available: parsed.data.available,
      code: parsed.data.code ?? null
    }
  }

  if (input.action === 'lookup') {
    const parsed = LookupResponseSchema.safeParse(value)

    if (!parsed.success || parsed.data.handle !== normalized(input.handle)) { invalid() }

    if (parsed.data.state === 'assigned') {
      // The principal stays in main: a chat needs the Matrix address, never the domain identity.
      return {
        kind: 'lookup', handle: parsed.data.handle, state: 'assigned',
        principalKind: parsed.data.kind, matrixUser: parsed.data.matrixUser
      }
    }

    return { kind: 'lookup', handle: parsed.data.handle, state: parsed.data.state } as MatrixAliasView
  }

  if (input.action === 'search') {
    const parsed = SearchResponseSchema.safeParse(value)

    if (!parsed.success) { invalid() }

    return { kind: 'search', matrixUser: parsed.data.matrixUser }
  }

  if (input.action === 'invite') {
    const parsed = InviteResponseSchema.safeParse(value)

    if (!parsed.success) { invalid() }

    return { kind: 'invite', ...parsed.data }
  }

  if (input.action === 'accept') {
    const parsed = AcceptResponseSchema.safeParse(value)

    if (!parsed.success) { invalid() }

    return { kind: 'accept', ...parsed.data }
  }

  if (input.action === 'contacts') {
    if (input.schemaVersion === 2) {
      const parsed = ContactsV2Schema.safeParse(value)

      if (!parsed.success || parsed.data.contacts.length !== input.matrixUsers.length ||
        !parsed.data.contacts.every((entry, index) => entry.matrixUser === input.matrixUsers[index])) { invalid() }

      return { kind: 'contacts', contacts: parsed.data.contacts as MatrixAliasContact[], schemaVersion: 2 as const, revision: parsed.data.revision }
    }

    const parsed = ContactsV1Schema.safeParse(value)

    if (!parsed.success || parsed.data.contacts.length !== input.matrixUsers.length ||
      !parsed.data.contacts.every((entry, index) => entry.matrixUser === input.matrixUsers[index])) { invalid() }

    return { kind: 'contacts', contacts: parsed.data.contacts as MatrixAliasContact[] }
  }

  const rename = input.action === 'rename'

  if (value !== null && typeof value === 'object' && Object.hasOwn(value, 'replayed') && (value as Record<string, unknown>).replayed !== true) {
    invalid()
  }

  if (rename) {
    const parsed = RenameResponseSchema.safeParse(value)

    if (!parsed.success || parsed.data.handle !== normalized(input.handle) ||
      parsed.data.previous !== normalized(input.from) || parsed.data.previous === parsed.data.handle) { invalid() }

    return {
      kind: 'rename',
      handle: parsed.data.handle,
      generation: parsed.data.generation,
      previous: parsed.data.previous,
      ...(parsed.data.replayed ? { replayed: true as const } : {})
    }
  }

  const parsed = ClaimResponseSchema.safeParse(value)

  if (!parsed.success || parsed.data.handle !== normalized(input.handle)) { invalid() }

  // The principal stays in main, as for every directory answer.
  return {
    kind: 'claim',
    handle: parsed.data.handle,
    generation: parsed.data.generation,
    ...(parsed.data.replayed ? { replayed: true as const } : {})
  }
}

/** Named native domain resource. Redirects and cookies cannot move the MAS bearer. */
export async function requestMatrixAlias(resource: string, grant: NativeGrant, value: MatrixAliasRequest, signal: AbortSignal): Promise<MatrixAliasView> {
  const input = parseMatrixAliasRequest(value)
  signal.throwIfAborted()
  const query = new URLSearchParams()

  if (input.action === 'check' || input.action === 'lookup') {
    // The wire value is the normalized handle the response is checked against, whoever called.
    const handle = normalized(input.handle)

    if (!handle) { throw new MatrixAliasError('invalid') }
    query.set('handle', handle)
  }

  if ('assistantId' in input && input.assistantId) { query.set('assistantId', input.assistantId) }
  const read = input.action !== 'claim' && input.action !== 'rename' && input.action !== 'search' && input.action !== 'contacts' &&
    input.action !== 'invite' && input.action !== 'accept'

  const body = input.action === 'search'
    ? JSON.stringify({ email: input.email })
    : input.action === 'invite'
    ? JSON.stringify({ email: input.email, locale: input.locale, requestId: input.requestId })
    : input.action === 'accept'
    ? JSON.stringify({ token: input.token })
    : input.action === 'contacts'
    ? JSON.stringify({ matrixUsers: input.matrixUsers, ...(input.schemaVersion===2 ? {schemaVersion:2} : {}) })
    : input.action === 'claim' || input.action === 'rename'
    ? JSON.stringify({
      handle: input.handle,
      ...(input.action === 'rename' ? { from: input.from } : {}),
      requestId: input.requestId,
      ...(input.assistantId ? { assistantId: input.assistantId } : {})
    })
    : undefined

  const response = await fetch(`${resource}/aliases/${input.action}${read && query.size ? `?${query}` : ''}`, {
    method: read ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${grant.accessToken}`, Accept: 'application/json', ...(!read ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body } : {}),
    redirect: 'error', credentials: 'omit', cache: 'no-store', signal
  })

  if (response.status !== 200) {
    let code: MatrixAliasErrorCode = ({ 400: 'invalid', 401: 'authentication', 403: 'denied', 404: 'missing', 409: 'conflict', 429: 'limit' } as const)[response.status] ?? 'unavailable'

    // The domain authority answers JSON, so its 404 means the target is gone. Any other 404 is a
    // Shell without this route (rename, before 0208's Shell): unavailable, and the change can be
    // retried once it is deployed. Never "this assistant is no longer available".
    if (code === 'missing' && !isJsonContentType(response)) { code = 'unavailable' }
    // A check budget waits at most a day; a rename can wait the rest of its 30 days.
    const seconds = parseRetryAfter(response.headers, input.action === 'rename' ? RENAME_WAIT_MAX_SECONDS : 86400)

    // Only a change reads its refusal: the reader consumes (and closes) the body itself.
    if (code === 'denied' && !read) {
      if ((await readDomainErrorEnvelope(response, 1024)).reason === 'alias_claims_closed') { code = 'closed' }
    } else { await response.body?.cancel() }

    throw new MatrixAliasError(code, code === 'limit' ? seconds : undefined)
  }

  if (!isJsonContentType(response)) { await response.body?.cancel(); throw new MatrixAliasError('unavailable') }

  try {
    const result = parseMatrixAliasResponse(await readDomainJson(response), input)
    signal.throwIfAborted()

    return result
  } catch { throw new MatrixAliasError('unavailable') }
}
