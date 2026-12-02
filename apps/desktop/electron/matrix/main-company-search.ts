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
import {
  type MatrixCompanySearchFileType,
  type MatrixCompanySearchTab,
  parseMatrixCompanySearchQuery
} from '../../shared/matrix-company-search-query'
import type { CompanyConversationDirectory15Response } from '../../shared/matrix-company-team-space'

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
const MAX_DATE_MS = 8_640_000_000_000_000

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function exact(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key))
}

function invalid(): never {
  throw new MatrixCompanyError('invalid')
}

export function parseMatrixCompanySearchRequest(value: unknown): MatrixCompanyMessageSearchRequest {
  if (!object(value)) {return invalid()}

  const keys = ['companyId', 'query', 'limit', ...(value.tab === undefined ? [] : ['tab']),
    ...(value.fileType === undefined ? [] : ['fileType']), ...(value.nextBatch === undefined ? [] : ['nextBatch'])]

  const tab = (value.tab ?? 'messages') as MatrixCompanySearchTab
  const fileType = (value.fileType ?? 'all') as MatrixCompanySearchFileType

  if (!exact(value, keys) || !UUID.test(String(value.companyId)) || typeof value.query !== 'string' ||
    value.query.trim() !== value.query || [...value.query].length > 200 || !['messages', 'files'].includes(tab) ||
    !['all', 'images', 'pdfs', 'documents', 'other'].includes(fileType) ||
    [...value.query].length < 2 || parseMatrixCompanySearchQuery(value.query).errors.length > 0 ||
    (value.nextBatch !== undefined && (typeof value.nextBatch !== 'string' || value.nextBatch.length > 4096 ||
      !/^[A-Za-z0-9._~-]+$/u.test(value.nextBatch))) ||
    !Number.isSafeInteger(value.limit) || Number(value.limit) < 1 || Number(value.limit) > 50) {
    return invalid()
  }

  return {
    companyId: value.companyId as string,
    query: value.query,
    limit: Number(value.limit),
    ...(value.tab === undefined ? {} : { tab }),
    ...(value.fileType === undefined ? {} : { fileType }),
    ...(value.nextBatch === undefined ? {} : { nextBatch: value.nextBatch as string })
  }
}

export function parseMatrixCompanySearchOpenRequest(value: unknown): MatrixCompanyMessageSearchOpenRequest {
  if (!object(value)) { return invalid() }

  const keys = value.threadRootId === undefined
    ? ['companyId', 'channelId', 'roomId', 'eventId']
    : ['companyId', 'channelId', 'roomId', 'eventId', 'threadRootId']

  if (!exact(value, keys) ||
    !UUID.test(String(value.companyId)) || !UUID.test(String(value.channelId)) ||
    !ROOM_ID.test(String(value.roomId)) || !EVENT_ID.test(String(value.eventId)) ||
    (value.threadRootId !== undefined && !EVENT_ID.test(String(value.threadRootId)))) {
    return invalid()
  }

  return {
    companyId: value.companyId as string,
    channelId: value.channelId as string,
    roomId: value.roomId as string,
    eventId: value.eventId as string,
    ...(value.threadRootId === undefined ? {} : { threadRootId: value.threadRootId as string })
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
  if (!object(value) || !exact(value, ['schemaVersion', 'companyId', 'query', 'coverage', 'results',
    ...(value.nextBatch === undefined ? [] : ['nextBatch'])]) ||
    value.schemaVersion !== 1 || value.companyId !== request.companyId || value.query !== request.query ||
    !object(value.coverage) || !exact(value.coverage, ['eligibleRooms', 'searchedRooms', 'truncated',
      ...(value.coverage.source === undefined ? [] : ['source']),
      ...(value.coverage.encryptedRooms === undefined ? [] : ['encryptedRooms'])]) ||
    value.coverage.eligibleRooms !== authorized.length || !Number.isSafeInteger(value.coverage.searchedRooms) ||
    Number(value.coverage.searchedRooms) < 0 || Number(value.coverage.searchedRooms) > authorized.length ||
    typeof value.coverage.truncated !== 'boolean' ||
    (value.coverage.source !== undefined && !['server', 'loaded_history'].includes(String(value.coverage.source))) ||
    (value.coverage.encryptedRooms !== undefined && (!Number.isSafeInteger(value.coverage.encryptedRooms) ||
      Number(value.coverage.encryptedRooms) < 0 || Number(value.coverage.encryptedRooms) > authorized.length)) ||
    (value.nextBatch !== undefined && (typeof value.nextBatch !== 'string' || value.nextBatch.length > 4096 ||
      !/^[A-Za-z0-9._~-]+$/u.test(value.nextBatch))) ||
    !Array.isArray(value.results) || value.results.length > request.limit) {
    throw new Error('matrix_company_search_unavailable')
  }

  const rooms = new Map(authorized.map(room => [room.roomId, room]))
  const ids = new Set<string>()

  const results = value.results.map(raw => {
    if (!object(raw)) { throw new Error('matrix_company_search_unavailable') }

    const keys = ['channelId', 'roomId', 'channelName', 'eventId', 'sender', 'snippet', 'at',
      ...(raw.threadRootId === undefined ? [] : ['threadRootId']), ...(raw.file === undefined ? [] : ['file'])]

    const room = typeof raw.roomId === 'string' ? rooms.get(raw.roomId) : undefined

    if (!exact(raw, keys) || !room || raw.channelId !== room.channelId || raw.channelName !== room.channelName ||
      typeof raw.eventId !== 'string' || !EVENT_ID.test(raw.eventId) || ids.has(raw.eventId) ||
      typeof raw.sender !== 'string' || !USER_ID.test(raw.sender) || typeof raw.snippet !== 'string' ||
      raw.snippet.length < 1 || [...raw.snippet].length > SEARCH_SNIPPET_MAX + 2 || !Number.isSafeInteger(raw.at) ||
      Number(raw.at) < 0 || Number(raw.at) > MAX_DATE_MS ||
      (raw.threadRootId !== undefined && (typeof raw.threadRootId !== 'string' || !EVENT_ID.test(raw.threadRootId))) ||
      (raw.file !== undefined && (!object(raw.file) || !exact(raw.file, ['name', 'type',
        ...(raw.file.mimeType === undefined ? [] : ['mimeType']), ...(raw.file.size === undefined ? [] : ['size'])]) ||
        typeof raw.file.name !== 'string' || raw.file.name.length < 1 || [...raw.file.name].length > 512 ||
        !['images', 'pdfs', 'documents', 'other'].includes(String(raw.file.type)) ||
        (raw.file.mimeType !== undefined && (typeof raw.file.mimeType !== 'string' || raw.file.mimeType.length > 255)) ||
        (raw.file.size !== undefined && (!Number.isSafeInteger(raw.file.size) || Number(raw.file.size) < 0))))) {
      throw new Error('matrix_company_search_unavailable')
    }

    ids.add(raw.eventId)

    return raw as unknown as MatrixCompanyMessageSearchValue['results'][number]
  })

  return {
    schemaVersion: 1,
    companyId: request.companyId,
    query: request.query,
    coverage: value.coverage as MatrixCompanyMessageSearchValue['coverage'],
    results,
    ...(value.nextBatch === undefined ? {} : { nextBatch: value.nextBatch as string })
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
