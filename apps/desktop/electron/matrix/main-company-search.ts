import { z } from 'zod'

import type { MatrixCompanyErrorCode } from '../../shared/matrix-company'
import { MatrixCompanyNativeError } from '../../shared/matrix-company-ai'
import {
  type MatrixCompanyMessageSearchOpenRequest,
  type MatrixCompanyMessageSearchOpenResponse,
  type MatrixCompanyMessageSearchRequest,
  type MatrixCompanyMessageSearchResponse,
  type MatrixCompanyMessageSearchSdkCommand,
  type MatrixCompanyMessageSearchTarget,
  type MatrixCompanyMessageSearchValue,
  type MatrixCompanySearchHit,
  MATRIX_COMPANY_MESSAGE_SEARCH_SNIPPET_MAX as SEARCH_SNIPPET_MAX
} from '../../shared/matrix-company-search'
import { parseMatrixCompanySearchQuery } from '../../shared/matrix-company-search-query'
import type { CompanyConversationDirectory15Response } from '../../shared/matrix-company-team-space'
import { strictWireObject } from '../../shared/strict-wire-object'

import { MatrixCompanyError } from './company'
import type { CompanyChannelDirectoryValue } from './company-directory'
import {
  parseTeamSpaceFilePage,
  parseTeamSpaceMessagePage,
  type TeamSpaceWave2Capabilities,
  teamSpaceWave2NotServed,
  type TeamSpaceWave2Route,
  teamSpaceWave2Routes
} from './company-team-space-wave2'
import { requireMatrixCaller } from './ipc-policy'

const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u
const ROOM_ID = /^![!-9;-~]{1,255}:[!-~]{1,255}$/u
const EVENT_ID = /^\$[!-~]{1,511}$/u
const USER_ID = /^@[!-9;-~]{1,255}:[!-~]{1,255}$/u
const NEXT_BATCH = /^[A-Za-z0-9._~-]+$/u
const MAX_DATE_MS = 8_640_000_000_000_000

const UuidSchema = z.string().regex(UUID)
const RoomIdSchema = z.string().regex(ROOM_ID)
const EventIdSchema = z.string().regex(EVENT_ID)
const UserIdSchema = z.string().regex(USER_ID)
const NextBatchSchema = z.string().max(4096).regex(NEXT_BATCH)

const SearchRequestSchema = strictWireObject({
  companyId: UuidSchema,
  query: z.string().refine(
    q => q.trim() === q && [...q].length >= 2 && [...q].length <= 200 && parseMatrixCompanySearchQuery(q).errors.length === 0
  ),
  limit: z.int().min(1).max(50),
  tab: z.enum(['messages', 'files']).optional(),
  fileType: z.enum(['all', 'images', 'pdfs', 'documents', 'other']).optional(),
  nextBatch: NextBatchSchema.optional()
})

const SearchOpenRequestSchema = strictWireObject({
  companyId: UuidSchema,
  channelId: UuidSchema,
  roomId: RoomIdSchema,
  eventId: EventIdSchema,
  threadRootId: EventIdSchema.optional()
})

const SearchResultFileSchema = strictWireObject({
  name: z.string().min(1).refine(name => [...name].length <= 512),
  type: z.enum(['images', 'pdfs', 'documents', 'other']),
  mimeType: z.string().max(255).optional(),
  size: z.int().min(0).optional()
})

const SearchResultItemSchema = strictWireObject({
  channelId: UuidSchema,
  roomId: RoomIdSchema,
  channelName: z.string(),
  eventId: EventIdSchema,
  sender: UserIdSchema,
  snippet: z.string().min(1).refine(text => [...text].length <= SEARCH_SNIPPET_MAX + 2),
  at: z.int().min(0).max(MAX_DATE_MS),
  threadRootId: EventIdSchema.optional(),
  file: SearchResultFileSchema.optional()
})

const SearchValueSchema = strictWireObject({
  schemaVersion: z.literal(1),
  companyId: UuidSchema,
  query: z.string(),
  coverage: strictWireObject({
    eligibleRooms: z.int().min(0),
    searchedRooms: z.int().min(0),
    truncated: z.boolean(),
    source: z.enum(['server', 'loaded_history']).optional(),
    encryptedRooms: z.int().min(0).optional()
  }),
  results: z.array(SearchResultItemSchema),
  nextBatch: NextBatchSchema.optional()
})

function invalid(): never {
  throw new MatrixCompanyError('invalid')
}

export function parseMatrixCompanySearchRequest(value: unknown): MatrixCompanyMessageSearchRequest {
  const parsed = SearchRequestSchema.safeParse(value)

  if (!parsed.success) {return invalid()}

  const data = parsed.data

  return {
    companyId: data.companyId,
    query: data.query,
    limit: data.limit,
    ...(data.tab === undefined ? {} : { tab: data.tab }),
    ...(data.fileType === undefined ? {} : { fileType: data.fileType }),
    ...(data.nextBatch === undefined ? {} : { nextBatch: data.nextBatch })
  }
}

export function parseMatrixCompanySearchOpenRequest(value: unknown): MatrixCompanyMessageSearchOpenRequest {
  const parsed = SearchOpenRequestSchema.safeParse(value)

  if (!parsed.success) { return invalid() }

  const data = parsed.data

  return {
    companyId: data.companyId,
    channelId: data.channelId,
    roomId: data.roomId,
    eventId: data.eventId,
    ...(data.threadRootId === undefined ? {} : { threadRootId: data.threadRootId })
  }
}

export function matrixCompanySearchTargets(
  value: CompanyChannelDirectoryValue,
  conversations?: CompanyConversationDirectory15Response
): MatrixCompanyMessageSearchTarget[] {
  const channels: MatrixCompanyMessageSearchTarget[] = value.channels.flatMap(item => item.room.state === 'ready' &&
    ['active', 'archived'].includes(item.channel.state) ? [{
      channelId: item.channel.id,
      roomId: item.room.roomId,
      channelName: item.channel.displayName,
      state: item.channel.state as 'active' | 'archived',
      authorityGeneration: item.channel.authorityGeneration,
      channelGeneration: item.channel.channelGeneration
    }] : [])
  const conversationRows: MatrixCompanyMessageSearchTarget[] = (conversations?.conversations ?? []).flatMap(item =>
    item.room.state === 'ready' && ['active', 'read_only'].includes(item.state) ? [{
      targetType: 'conversation' as const,
      channelId: item.id,
      roomId: item.room.roomId,
      channelName: item.participants.map(person => person.displayName || (person.handle ? `@${person.handle}` : '')).filter(Boolean)
        .join(', ').slice(0, 80) || 'Conversation',
      state: item.state as 'active' | 'read_only',
      authorityGeneration: item.authorityGeneration,
      channelGeneration: item.conversationGeneration
    }] : [])
  return [...channels, ...conversationRows].sort((left, right) => left.channelId.localeCompare(right.channelId))
}

function fingerprint(value: readonly MatrixCompanyMessageSearchTarget[]): string {
  return JSON.stringify(value)
}

function parseSearchValue(
  value: unknown,
  request: MatrixCompanyMessageSearchRequest,
  authorized: MatrixCompanyMessageSearchTarget[]
): MatrixCompanyMessageSearchValue {
  const parsed = SearchValueSchema.safeParse(value)

  if (!parsed.success) {
    throw new Error('matrix_company_search_unavailable')
  }

  const data = parsed.data

  if (
    data.companyId !== request.companyId ||
    data.query !== request.query ||
    data.coverage.eligibleRooms !== authorized.length ||
    data.coverage.searchedRooms > authorized.length ||
    (data.coverage.encryptedRooms !== undefined && data.coverage.encryptedRooms > authorized.length) ||
    data.results.length > request.limit
  ) {
    throw new Error('matrix_company_search_unavailable')
  }

  const rooms = new Map(authorized.map(room => [room.roomId, room]))
  const ids = new Set<string>()

  for (const row of data.results) {
    const room = rooms.get(row.roomId)

    if (!room || row.channelId !== room.channelId || row.channelName !== room.channelName || ids.has(row.eventId)) {
      throw new Error('matrix_company_search_unavailable')
    }

    ids.add(row.eventId)
  }

  return {
    schemaVersion: 1,
    companyId: request.companyId,
    query: request.query,
    coverage: data.coverage,
    results: data.results,
    ...(data.nextBatch === undefined ? {} : { nextBatch: data.nextBatch })
  }
}

export interface MatrixCompanySearchContext {
  event: Parameters<typeof requireMatrixCaller>[0]
  ui: Parameters<typeof requireMatrixCaller>[1]
  uiUrl: string
  enabled: boolean
  closing: boolean
  available: () => boolean
  channels: (companyId: string) => Promise<CompanyChannelDirectoryValue>
  conversations?: (companyId: string) => Promise<CompanyConversationDirectory15Response>
  resolveHandle?: (handle: string) => Promise<string | null>
  sdk: (command: MatrixCompanyMessageSearchSdkCommand) => Promise<unknown>
  /**
   * Team Space Wave 2 on the Shell (wire 1.13). While it advertises `messageSearch` / `fileSearch`, those
   * tabs search the full history there; otherwise, or when it answers 404/503, Matrix `/search` carries on.
   */
  wave2?: {
    capabilities: () => Promise<TeamSpaceWave2Capabilities>
    /** A feature answered 404/503: read the capabilities again. */
    invalidate: () => void
    call: (companyId: string, route: TeamSpaceWave2Route) => Promise<unknown>
    /** This session's Matrix user, for `from:me`. */
    ownUserId: () => string | undefined
  }
}

/** Shell cursors are marked so a page is always continued where it began. */
const SHELL_CURSOR = 'atum~'

/** `from:me` names this session's Matrix user for the Shell, which has no "me". */
function shellQuery(query: string, ownUserId: string | undefined): string {
  return ownUserId ? query.replace(/(^|\s)(-?)from:me(?=\s|$)/giu, `$1$2from:${ownUserId}`) : query
}

function snippetOf(body: string): string {
  const characters = [...body]

  return characters.length <= SEARCH_SNIPPET_MAX ? body : `${characters.slice(0, SEARCH_SNIPPET_MAX).join('')}…`
}

/**
 * The Shell's full-history search, kept to the current directory's rooms (`targets`): each hit is re-read
 * by the SDK from the joined, bound room before it becomes a result row.
 */
async function shellSearch(
  request: MatrixCompanyMessageSearchRequest,
  targets: MatrixCompanyMessageSearchTarget[],
  context: MatrixCompanySearchContext,
  wave2: NonNullable<MatrixCompanySearchContext['wave2']>
): Promise<unknown> {
  const tab = request.tab ?? 'messages'
  const cursor = request.nextBatch?.slice(SHELL_CURSOR.length)
  const byRoom = new Map(targets.map(target => [target.roomId, target]))
  let hits: MatrixCompanySearchHit[]
  let next: string | null
  let partial = false

  if (tab === 'messages') {
    const page = parseTeamSpaceMessagePage(await wave2.call(request.companyId, teamSpaceWave2Routes.search(request.companyId, {
      query: shellQuery(request.query, wave2.ownUserId()),
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      limit: request.limit,
      ...(cursor ? { cursor } : {})
    })))

    hits = page.items.flatMap(item => byRoom.get(item.roomId)?.channelId === item.targetId
      ? [{ roomId: item.roomId, eventId: item.eventId, body: item.body }]
      : [])
    next = page.nextCursor
    partial = page.partial
  } else {
    const terms = parseMatrixCompanySearchQuery(request.query).serverTerm

    const page = parseTeamSpaceFilePage(await wave2.call(request.companyId, teamSpaceWave2Routes.fileSearch(request.companyId, {
      q: terms, limit: request.limit, ...(cursor ? { cursor } : {})
    })))

    hits = page.items.flatMap((item): MatrixCompanySearchHit[] => {
      if ('roomId' in item) {return byRoom.has(item.roomId) ? [{ roomId: item.roomId, eventId: item.eventId }] : []}

      // By target ID alone: a group DM converted into a private channel keeps its ID, and a file shared there before
      // the conversion keeps its conversation audience while the directory now names the room as a channel.
      const target = targets.find(value => value.channelId === item.audience.id)

      return target ? [{ roomId: target.roomId, fileId: item.fileId }] : []
    })
    next = page.nextCursor
  }

  const results = await context.sdk({ kind: 'companySearchHits', companyId: request.companyId, query: request.query, tab,
    ...(request.fileType ? { fileType: request.fileType } : {}), rooms: targets, hits })

  if (!Array.isArray(results)) {throw new Error('matrix_company_search_unavailable')}

  return {
    schemaVersion: 1,
    companyId: request.companyId,
    query: request.query,
    coverage: { eligibleRooms: targets.length, searchedRooms: targets.length,
      // A hit the SDK could not confirm (left meanwhile, or a file outside loaded history) is not shown.
      truncated: partial || results.length < hits.length, source: 'server' },
    results: (results as Array<{ snippet?: unknown }>).map(row => typeof row.snippet === 'string' ? { ...row, snippet: snippetOf(row.snippet) } : row),
    ...(next ? { nextBatch: `${SHELL_CURSOR}${next}` } : {})
  }
}

/**
 * The conversation directory, or none: an older Shell (no 1.5) or a failed read leaves conversations out of the
 * search scope (fail closed for them) while the channel directory still serves channel search.
 */
async function conversationsOrNone(
  context: MatrixCompanySearchContext,
  companyId: string
): Promise<CompanyConversationDirectory15Response | undefined> {
  try {
    return await context.conversations?.(companyId)
  } catch {
    return undefined
  }
}

type Refusal = { ok: false; error: MatrixCompanyErrorCode }

function gate(context: MatrixCompanySearchContext): Refusal | null {
  requireMatrixCaller(context.event, context.ui, context.uiUrl)

  if (!context.enabled || context.closing) { return { ok: false, error: 'unavailable' } }

  if (!context.available()) { return { ok: false, error: 'authentication' } }

  return null
}

function errorResult(error: unknown): Refusal {
  if (error instanceof Error && error.message === 'matrix_domain_signed_out') {
    return { ok: false, error: 'authentication' }
  }

  if (error instanceof MatrixCompanyNativeError) {
    const code = (['authentication', 'denied', 'missing', 'conflict', 'limit', 'invalid', 'cancelled'] as const)
      .find(value => value === error.code)

    return { ok: false, error: code ?? 'unavailable' }
  }

  return error instanceof MatrixCompanyError
    ? { ok: false, error: error.code }
    : { ok: false, error: 'unavailable' }
}

export async function handleMatrixCompanySearch(
  input: unknown,
  context: MatrixCompanySearchContext
): Promise<MatrixCompanyMessageSearchResponse> {
  const refused = gate(context)

  if (refused) { return refused }

  try {
    const request = parseMatrixCompanySearchRequest(input)
    const parsed = parseMatrixCompanySearchQuery(request.query)
    const before = matrixCompanySearchTargets(await context.channels(request.companyId), await conversationsOrNone(context, request.companyId))

    // Each `from:` handle (with or without `@`) is resolved here; a full user ID or `me` needs nothing.
    const handles = [...new Set(parsed.fromAll.map(value => value.replace(/^@/u, '')).filter(value => /^[a-z][a-z0-9_]{2,31}$/u.test(value)))]
    const senderUserIds = context.resolveHandle && handles.length
      ? (await Promise.all(handles.slice(0, 20).map(handle => context.resolveHandle!(handle)))).filter((id): id is string => Boolean(id))
      : []

    const tab = request.tab ?? 'messages'
    const continuesShell = request.nextBatch?.startsWith(SHELL_CURSOR) === true
    const served = context.wave2 ? await context.wave2.capabilities() : undefined

    const shell = Boolean(served && (tab === 'messages' ? served.messageSearch
      : served.fileSearch && parseMatrixCompanySearchQuery(request.query).serverTerm.length > 0))

    // A page is continued by the search that began it; capabilities that changed meanwhile restart it.
    if (continuesShell !== shell && request.nextBatch) {
      return { ok: false, error: 'cancelled' }
    }

    let raw: unknown

    try {
      raw = shell && context.wave2 ? await shellSearch(request, before, context, context.wave2) : undefined
    } catch (error) {
      if (!teamSpaceWave2NotServed(error) || continuesShell) {throw error}
      context.wave2?.invalidate()
    }

    raw ??= await context.sdk({ kind: 'companyMessageSearch', ...request,
      ...(senderUserIds.length ? { senderUserIds } : {}), rooms: before })

    const after = matrixCompanySearchTargets(await context.channels(request.companyId), await conversationsOrNone(context, request.companyId))

    if (fingerprint(before) !== fingerprint(after)) {
      return { ok: false, error: 'cancelled' }
    }

    return { ok: true, value: parseSearchValue(raw, request, after) }
  } catch (error) {
    return errorResult(error)
  }
}

export async function handleMatrixCompanySearchOpen(
  input: unknown,
  context: MatrixCompanySearchContext
): Promise<MatrixCompanyMessageSearchOpenResponse> {
  const refused = gate(context)

  if (refused) { return refused }

  try {
    const request = parseMatrixCompanySearchOpenRequest(input)

    const read = async () => matrixCompanySearchTargets(await context.channels(request.companyId), await context.conversations?.(request.companyId))
      .find(room => room.channelId === request.channelId && room.roomId === request.roomId)

    const before = await read()

    if (!before) { return { ok: false, error: 'denied' } }
    // Validate the exact event without selecting it, then put the current platform
    // authority read on the far side of that network operation. Selection is a
    // second trusted SDK command and repeats the local joined/binding check.
    await context.sdk({ kind: 'companyMessageOpen', ...request,
      ...(before.targetType ? { targetType: before.targetType } : {}) })
    const after = await read()

    if (!after) { return { ok: false, error: 'denied' } }

    if (fingerprint([before]) !== fingerprint([after])) {
      return { ok: false, error: 'cancelled' }
    }

    await context.sdk({
      kind: 'companyMessageSelect',
      companyId: request.companyId,
      channelId: request.channelId,
      roomId: request.roomId,
      ...(after.targetType ? { targetType: after.targetType } : {})
    })

    return { ok: true }
  } catch (error) {
    return errorResult(error)
  }
}
