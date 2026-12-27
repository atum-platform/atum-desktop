import { z } from 'zod'

import type { MatrixAliasRequest, MatrixAliasView } from '../../shared/matrix-aliases'
import {
  type MatrixPeoplePrivacyResponse,
  matrixPeopleSearchRefusal,
  type MatrixPeopleSearchRequest,
  type MatrixPeopleSearchResponse,
  type MatrixPeopleSearchSdkCommand,
  type MatrixPeopleSearchValue
} from '../../shared/matrix-people-search'
import { strictWireObject } from '../../shared/strict-wire-object'

import { MatrixAliasError } from './aliases'
import { requireMatrixCaller } from './ipc-policy'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u
const HANDLE = /^[a-z][a-z0-9_]{2,31}$/u
const USER_ID = /^@[^:\s]+:[^\s]+$/u

const PeopleSearchRequestSchema = strictWireObject({
  query: z.string().refine(q => q === q.trim() && [...q].length >= 2 && [...q].length <= 80),
  limit: z.int().min(1).max(25)
})

const PeopleSearchItemSchema = z.object({
  userId: z.string().regex(USER_ID),
  name: z.string().refine(name => name.trim().length > 0 && [...name].length <= 255),
  handle: z.string().regex(HANDLE).optional(),
  avatarUrl: z.string().optional()
})

const PeopleSearchValueSchema = z.object({
  results: z.array(PeopleSearchItemSchema),
  limited: z.boolean()
})

interface Context {
  event: Parameters<typeof requireMatrixCaller>[0]
  ui: Parameters<typeof requireMatrixCaller>[1]
  uiUrl: string
  closing: boolean
  available(): boolean
  alias(input: MatrixAliasRequest): Promise<MatrixAliasView>
  sdk(command: MatrixPeopleSearchSdkCommand): Promise<unknown>
}

function gate(context: Context) {
  requireMatrixCaller(context.event, context.ui, context.uiUrl)
  return context.closing ? 'unavailable' as const : !context.available() ? 'authentication' as const : null
}

function parse(input: unknown): MatrixPeopleSearchRequest | null {
  const parsed = PeopleSearchRequestSchema.safeParse(input)

  return parsed.success ? parsed.data : null
}

function value(raw: unknown, limit: number): MatrixPeopleSearchValue {
  const parsed = PeopleSearchValueSchema.safeParse(raw)

  if (!parsed.success || parsed.data.results.length > limit) {
    throw new Error('matrix_people_search_unavailable')
  }

  const seen = new Set<string>()
  const results = parsed.data.results.map(person => {
    if (seen.has(person.userId)) {
      throw new Error('matrix_people_search_unavailable')
    }

    seen.add(person.userId)

    return {
      userId: person.userId,
      name: person.name,
      ...(person.handle ? { handle: person.handle } : {}),
      ...(person.avatarUrl ? { avatarUrl: person.avatarUrl } : {})
    }
  })

  return { results, limited: parsed.data.limited }
}

function refusal(error: unknown): MatrixPeopleSearchResponse {
  return error instanceof MatrixAliasError
    ? { ok: false, error: error.code, ...(error.retryAfterSeconds ? { retryAfterSeconds: error.retryAfterSeconds } : {}) }
    : matrixPeopleSearchRefusal(error)
}

export async function handleMatrixPeopleSearch(input: unknown, context: Context): Promise<MatrixPeopleSearchResponse> {
  const refused = gate(context)
  if (refused) {
    return { ok: false, error: refused }
  }
  const request = parse(input)
  if (!request) {
    return { ok: false, error: 'invalid' }
  }
  try {
    const email = request.query.toLowerCase()
    const handle = request.query.replace(/^@/, '').toLowerCase()
    let query = request.query.startsWith('@') ? request.query.slice(1) : request.query
    let exactUserId: string | undefined
    if (EMAIL.test(email)) {
      const found = await context.alias({ action: 'search', email })
      if (found.kind !== 'search') {
        throw new Error('matrix_people_search_unavailable')
      }
      if (!found.matrixUser) {
        return { ok: true, value: { results: [], limited: false } }
      }
      query = found.matrixUser
      exactUserId = found.matrixUser
    }
    let exactHandle: MatrixPeopleSearchValue['results'][number] | undefined
    if (!exactUserId && HANDLE.test(handle)) {
      try {
        const found = await context.alias({ action: 'lookup', handle })
        if (found.kind === 'lookup' && found.state === 'assigned' && found.principalKind === 'human' && found.matrixUser) {
          exactHandle = { userId: found.matrixUser, name: `@${handle}`, handle }
        }
      } catch {
        // Handle lookup is an additive public-alias path. A spent/unavailable alias
        // budget must not turn the independent native name search into an empty result.
      }
    }
    try {
      const raw = await context.sdk({ kind: 'peopleSearch', query, limit: request.limit, ...(exactUserId ? { exactUserId } : {}) })
      const directory = value(raw, request.limit)
      if (!exactHandle) {
        return { ok: true, value: directory }
      }
      const matched = directory.results.findIndex(person => person.userId === exactHandle.userId)
      if (matched >= 0) {
        return {
          ok: true,
          value: {
            ...directory,
            results: directory.results.map((person, index) => index === matched
              ? { ...person, handle: exactHandle.handle }
              : person)
          }
        }
      }
      const results = [exactHandle, ...directory.results].slice(0, request.limit)
      return { ok: true, value: { results, limited: directory.limited || results.length <= directory.results.length } }
    } catch (error) {
      if (exactHandle) {
        return { ok: true, value: { results: [exactHandle], limited: false } }
      }
      throw error
    }
  } catch (error) { return refusal(error) }
}

export async function handleMatrixPeoplePrivacy(
  input: unknown,
  context: Context
): Promise<MatrixPeoplePrivacyResponse> {
  const refused = gate(context)
  if (refused) {
    return { ok: false, error: refused }
  }
  try {
    const write = input && typeof input === 'object' && !Array.isArray(input) && Object.keys(input).length === 1 &&
      typeof Reflect.get(input, 'enabled') === 'boolean'
    const read = input && typeof input === 'object' && !Array.isArray(input) && Object.keys(input).length === 0
    if (!write && !read) {
      return { ok: false, error: 'invalid' }
    }
    const enabled = await context.sdk(write
      ? { kind: 'peoplePrivacyWrite', enabled: Reflect.get(input, 'enabled') as boolean }
      : { kind: 'peoplePrivacyRead' })
    if (typeof enabled !== 'boolean') {
      throw new Error('matrix_people_privacy_unavailable')
    }
    return { ok: true, enabled }
  } catch { return { ok: false, error: 'unavailable' } }
}
