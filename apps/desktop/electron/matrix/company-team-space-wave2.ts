import type { MatrixCompanyErrorCode } from '../../shared/matrix-company'
import {
  type MatrixCompanyNativeContext,
  MatrixCompanyNativeError,
  matrixCompanyNativeFetch,
  matrixCompanyStatusError
} from '../../shared/matrix-company-ai'
import type { MatrixCompanyMessageSearchTarget } from '../../shared/matrix-company-search'
import {
  MATRIX_SCHEDULED_POST_BODY_MAX,
  type MatrixScheduledPost,
  type MatrixScheduledPostError,
  type MatrixScheduledPostsResult
} from '../../shared/matrix-team-space-scheduled'

import { requireMatrixCaller } from './ipc-policy'

/**
 * Team Space Wave 2 on the Shell (spec/team-space-authority/v1/wave2.md, `Atum-Company-Wire: 1.13`):
 * capability discovery, full-history message search, file search and scheduled posts. Every feature is
 * used only while the Shell advertises it; without it the desktop keeps Matrix `/search` and hides
 * scheduling. Rooms always come from the current Shell directory: nothing here names a room the
 * directory does not admit.
 */
export const TEAM_SPACE_WAVE2_WIRE = '1.13'

export interface TeamSpaceWave2Capabilities {
  messageSearch: boolean
  fileSearch: boolean
  scheduledPosts: boolean
  channelModeration: boolean
}

export const TEAM_SPACE_WAVE2_NONE: TeamSpaceWave2Capabilities = Object.freeze({
  messageSearch: false, fileSearch: false, scheduledPosts: false, channelModeration: false
})

export interface TeamSpaceWave2Route {
  method: 'GET' | 'POST'
  path: string
  body?: unknown
  /** Message search also names the Matrix user, by the Matrix access token (`X-Atum-Matrix-Authorization`). */
  matrix?: boolean
}

const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u
const ROOM_ID = /^![!-9;-~]{1,255}:[!-~]{1,255}$/u
const EVENT_ID = /^\$[!-~]{1,511}$/u
const USER_ID = /^@[!-9;-~]{1,255}:[!-~]{1,255}$/u
const CURSOR = /^[A-Za-z0-9_-]{1,4096}$/u
const MAX_DATE_MS = 8_640_000_000_000_000

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function malformed(): never {
  throw new MatrixCompanyNativeError('unavailable')
}

/** One Wave 2 call on the native domain transport, on wire 1.13; a refusal throws its status's code. */
export async function requestTeamSpaceWave2(
  context: MatrixCompanyNativeContext,
  route: TeamSpaceWave2Route,
  matrixToken?: string
): Promise<unknown> {
  if (route.matrix && !matrixToken) {
    throw new MatrixCompanyNativeError('authentication')
  }

  const result = await matrixCompanyNativeFetch(context, {
    method: route.method,
    path: route.path,
    ...(route.body === undefined ? {} : { body: route.body }),
    headers: {
      'Atum-Company-Wire': TEAM_SPACE_WAVE2_WIRE,
      ...(route.matrix ? { 'X-Atum-Matrix-Authorization': `Bearer ${matrixToken}` } : {})
    }
  })

  if (result.status !== 200) {
    throw matrixCompanyStatusError(result.status)
  }

  return result.body
}

export const teamSpaceWave2Routes = {
  capabilities: (): TeamSpaceWave2Route => ({ method: 'GET', path: '/team-space/capabilities' }),
  search: (companyId: string, body: { query: string; timeZone?: string; limit: number; cursor?: string }): TeamSpaceWave2Route =>
    ({ method: 'POST', path: `/companies/${companyId}/search`, body, matrix: true }),
  fileSearch: (companyId: string, input: { q: string; limit: number; cursor?: string }): TeamSpaceWave2Route => {
    const query = new URLSearchParams({ q: input.q, limit: String(input.limit), ...(input.cursor ? { cursor: input.cursor } : {}) })

    return { method: 'GET', path: `/companies/${companyId}/files/search?${query.toString()}` }
  },
  scheduledList: (companyId: string): TeamSpaceWave2Route => ({ method: 'GET', path: `/companies/${companyId}/scheduled-posts` }),
  scheduledCreate: (companyId: string, body: Record<string, unknown>): TeamSpaceWave2Route =>
    ({ method: 'POST', path: `/companies/${companyId}/scheduled-posts`, body }),
  scheduledEdit: (companyId: string, postId: string, body: Record<string, unknown>): TeamSpaceWave2Route =>
    ({ method: 'POST', path: `/companies/${companyId}/scheduled-posts/${postId}`, body }),
  scheduledCancel: (companyId: string, postId: string, body: Record<string, unknown>): TeamSpaceWave2Route =>
    ({ method: 'POST', path: `/companies/${companyId}/scheduled-posts/${postId}/cancel`, body })
}

export function parseTeamSpaceWave2Capabilities(value: unknown): TeamSpaceWave2Capabilities {
  if (!object(value) || value.schemaVersion !== 1) {return malformed()}

  const fields = ['messageSearch', 'fileSearch', 'scheduledPosts', 'channelModeration'] as const

  if (fields.some(field => typeof value[field] !== 'boolean')) {return malformed()}

  return Object.fromEntries(fields.map(field => [field, value[field]])) as unknown as TeamSpaceWave2Capabilities
}

/**
 * The installed Shell's Wave 2 capabilities, read at most every five minutes. An older Shell (404), a
 * disabled one (503) or a failed read advertises nothing for a minute, so the Matrix paths carry on.
 */
export function teamSpaceWave2CapabilityCache(
  read: () => Promise<unknown>,
  now: () => number = Date.now,
  { fresh = 5 * 60_000, failed = 60_000 } = {}
) {
  let held: { value: TeamSpaceWave2Capabilities; until: number } | undefined
  let reading: Promise<TeamSpaceWave2Capabilities> | undefined

  return {
    get(): Promise<TeamSpaceWave2Capabilities> {
      if (held && held.until > now()) {return Promise.resolve(held.value)}

      reading ??= read().then(parseTeamSpaceWave2Capabilities).then(
        value => {
          held = { value, until: now() + fresh }

          return value
        },
        () => {
          held = { value: TEAM_SPACE_WAVE2_NONE, until: now() + failed }

          return held.value
        }
      ).finally(() => { reading = undefined })

      return reading
    },
    /** A feature answered 404/503: read the capabilities again next time. */
    invalidate(): void {
      held = undefined
    }
  }
}

/** Whether a refusal means the feature is not served (older Shell, or switched off), so Matrix carries on. */
export function teamSpaceWave2NotServed(error: unknown): boolean {
  return error instanceof MatrixCompanyNativeError && (error.code === 'missing' || error.code === 'unavailable')
}

export interface TeamSpaceMessageHitPage {
  items: Array<{ targetId: string; roomId: string; eventId: string; sender: string; sentAtMs: number; body: string }>
  nextCursor: string | null
  partial: boolean
}

export function parseTeamSpaceMessagePage(value: unknown): TeamSpaceMessageHitPage {
  if (!object(value) || value.schemaVersion !== 1 || !Array.isArray(value.items) || value.items.length > 50 ||
    typeof value.partial !== 'boolean' || (value.nextCursor !== null && (typeof value.nextCursor !== 'string' || !CURSOR.test(value.nextCursor)))) {
    return malformed()
  }

  const items = value.items.map(item => {
    if (!object(item) || typeof item.targetId !== 'string' || !UUID.test(item.targetId) ||
      typeof item.roomId !== 'string' || !ROOM_ID.test(item.roomId) || typeof item.eventId !== 'string' ||
      !EVENT_ID.test(item.eventId) || typeof item.sender !== 'string' || !USER_ID.test(item.sender) ||
      !Number.isSafeInteger(item.sentAtMs) || Number(item.sentAtMs) < 0 || Number(item.sentAtMs) > MAX_DATE_MS ||
      typeof item.body !== 'string' || item.body.length > 64 * 1024) {
      return malformed()
    }

    return { targetId: item.targetId, roomId: item.roomId, eventId: item.eventId, sender: item.sender,
      sentAtMs: Number(item.sentAtMs), body: item.body }
  })

  return { items, nextCursor: value.nextCursor as string | null, partial: value.partial }
}

export type TeamSpaceFileHit =
  | { fileId: string; roomId: string; eventId: string }
  | { fileId: string; audience: { kind: 'channel' | 'conversation'; id: string } }

export function parseTeamSpaceFilePage(value: unknown): { items: TeamSpaceFileHit[]; nextCursor: string | null } {
  if (!object(value) || value.schemaVersion !== 1 || !Array.isArray(value.items) || value.items.length > 50 ||
    (value.nextCursor !== null && (typeof value.nextCursor !== 'string' || !CURSOR.test(value.nextCursor)))) {
    return malformed()
  }

  const items = value.items.flatMap((item): TeamSpaceFileHit[] => {
    const file = object(item) ? item.file : undefined

    if (!object(item) || !object(file) || typeof file.file_id !== 'string' || !UUID.test(file.file_id)) {return malformed()}

    if (file.v === 1) {
      return typeof item.roomId === 'string' && ROOM_ID.test(item.roomId) && typeof item.eventId === 'string' &&
        EVENT_ID.test(item.eventId)
        ? [{ fileId: file.file_id, roomId: item.roomId, eventId: item.eventId }]
        : malformed()
    }

    const audience = file.audience

    if (file.v !== 2 || !object(audience)) {return malformed()}

    const id = audience.kind === 'channel' ? audience.channel_id : audience.kind === 'conversation' ? audience.conversation_id : undefined

    return typeof id === 'string' && UUID.test(id)
      ? [{ fileId: file.file_id, audience: { kind: audience.kind as 'channel' | 'conversation', id } }]
      : malformed()
  })

  return { items, nextCursor: value.nextCursor as string | null }
}

/** The Shell's failure reasons, told in the words the scheduled list already has (Mattermost's). */
const SCHEDULED_FAILURE: Readonly<Record<string, MatrixScheduledPostError>> = {
  destination_unavailable: 'channel_not_found',
  posting_denied: 'no_channel_permission',
  encrypted_room: 'unable_to_send',
  thread_unavailable: 'thread_deleted',
  expired: 'unable_to_send'
}

/**
 * One scheduled row from the Shell, placed in the room the current directory gives its target. A row whose
 * target the directory no longer admits is not shown (null); anything malformed fails the whole answer.
 */
export function teamSpaceScheduledPost(
  value: unknown,
  companyId: string,
  targets: readonly MatrixCompanyMessageSearchTarget[]
): MatrixScheduledPost | null {
  if (!object(value) || typeof value.id !== 'string' || !UUID.test(value.id) || !Number.isSafeInteger(value.revision) ||
    Number(value.revision) < 1 || (value.targetKind !== 'channel' && value.targetKind !== 'conversation') ||
    typeof value.targetId !== 'string' || !UUID.test(value.targetId) || typeof value.sendAt !== 'string' ||
    !Number.isFinite(Date.parse(value.sendAt)) || typeof value.state !== 'string' ||
    (value.failure !== null && value.failure !== undefined && typeof value.failure !== 'string')) {
    return malformed()
  }

  // Sent and cancelled rows are history, not the person's queue.
  if (value.state !== 'scheduled' && value.state !== 'sending' && value.state !== 'failed') {return null}

  const content = object(value.content) ? value.content : {}
  const relation = object(content['m.relates_to']) ? content['m.relates_to'] : undefined

  const threadRootId = relation?.rel_type === 'm.thread' && typeof relation.event_id === 'string' && EVENT_ID.test(relation.event_id)
    ? relation.event_id
    : undefined

  const body = content.body

  if (typeof body !== 'string' || !body.trim() || body.length > MATRIX_SCHEDULED_POST_BODY_MAX) {return malformed()}

  const formattedBody = content.format === 'org.matrix.custom.html' && typeof content.formatted_body === 'string' &&
    content.formatted_body.length <= MATRIX_SCHEDULED_POST_BODY_MAX * 4
    ? content.formatted_body
    : undefined

  const target = targets.find(item => item.channelId === value.targetId &&
    (item.targetType ?? 'channel') === value.targetKind)

  if (!target) {return null}

  return {
    id: value.id,
    companyId,
    roomId: target.roomId,
    ...(threadRootId ? { threadRootId } : {}),
    body,
    ...(formattedBody ? { formattedBody } : {}),
    scheduledAt: Date.parse(value.sendAt),
    revision: Number(value.revision),
    state: value.state,
    ...(value.state === 'failed' ? { error: SCHEDULED_FAILURE[String(value.failure)] ?? 'unknown' } : {})
  }
}

export type TeamSpaceScheduledRequest =
  | { op: 'available' }
  | { op: 'list'; companyId: string }
  | { op: 'schedule'; companyId: string; roomId: string; threadRootId?: string; body: string; scheduledAt: number; requestId: string }
  | {
      op: 'update'
      companyId: string
      id: string
      roomId: string
      expectedRevision: number
      threadRootId?: string
      body: string
      formattedBody?: string
      scheduledAt: number
      requestId: string
    }
  | { op: 'cancel'; companyId: string; id: string; expectedRevision: number; requestId: string }

function invalid(): never {
  throw new MatrixCompanyNativeError('invalid')
}

export function parseTeamSpaceScheduledRequest(value: unknown): TeamSpaceScheduledRequest {
  if (!object(value)) {return invalid()}

  const keys = Object.keys(value)
  const only = (allowed: string[]) => keys.every(key => allowed.includes(key)) || invalid()
  const uuid = (field: string) => typeof value[field] === 'string' && UUID.test(value[field]) ? value[field] : invalid()

  const draft = () => {
    const body = value.body
    const at = value.scheduledAt

    if (typeof body !== 'string' || !body.trim() || body.length > MATRIX_SCHEDULED_POST_BODY_MAX || body.includes('\u0000') ||
      !Number.isSafeInteger(at) || Number(at) < 0 || Number(at) > MAX_DATE_MS ||
      (value.threadRootId !== undefined && (typeof value.threadRootId !== 'string' || !EVENT_ID.test(value.threadRootId)))) {
      return invalid()
    }

    const formatted = value.formattedBody

    if (formatted !== undefined && (typeof formatted !== 'string' || !formatted || formatted.length > MATRIX_SCHEDULED_POST_BODY_MAX * 4 ||
      formatted.includes('\u0000'))) {
      return invalid()
    }

    return { body, scheduledAt: Number(at), ...(value.threadRootId ? { threadRootId: value.threadRootId as string } : {}),
      ...(typeof formatted === 'string' ? { formattedBody: formatted } : {}) }
  }

  const revision = () => Number.isSafeInteger(value.expectedRevision) && Number(value.expectedRevision) > 0
    ? Number(value.expectedRevision)
    : invalid()

  switch (value.op) {
    case 'available':
      only(['op'])

      return { op: 'available' }

    case 'list':
      only(['op', 'companyId'])

      return { op: 'list', companyId: uuid('companyId') }

    case 'schedule':
      only(['op', 'companyId', 'roomId', 'threadRootId', 'body', 'scheduledAt', 'requestId'])

      return { op: 'schedule', companyId: uuid('companyId'),
        roomId: typeof value.roomId === 'string' && ROOM_ID.test(value.roomId) ? value.roomId : invalid(),
        requestId: uuid('requestId'), ...draft() }

    case 'update':
      only(['op', 'companyId', 'id', 'roomId', 'expectedRevision', 'threadRootId', 'body', 'formattedBody', 'scheduledAt', 'requestId'])

      return { op: 'update', companyId: uuid('companyId'), id: uuid('id'),
        roomId: typeof value.roomId === 'string' && ROOM_ID.test(value.roomId) ? value.roomId : invalid(),
        expectedRevision: revision(), requestId: uuid('requestId'), ...draft() }

    case 'cancel':
      only(['op', 'companyId', 'id', 'expectedRevision', 'requestId'])

      return { op: 'cancel', companyId: uuid('companyId'), id: uuid('id'), expectedRevision: revision(), requestId: uuid('requestId') }

    default:
      return invalid()
  }
}

export interface TeamSpaceScheduledContext {
  event: Parameters<typeof requireMatrixCaller>[0]
  ui: Parameters<typeof requireMatrixCaller>[1]
  uiUrl: string
  enabled: boolean
  closing: boolean
  available: () => boolean
  capabilities: () => Promise<TeamSpaceWave2Capabilities>
  /** The company's current Shell directory, as search targets (channels and conversations). */
  targets: (companyId: string) => Promise<MatrixCompanyMessageSearchTarget[]>
  call: (companyId: string, route: TeamSpaceWave2Route) => Promise<unknown>
}

const NATIVE_TO_COMPANY: Readonly<Record<string, MatrixCompanyErrorCode>> = {
  authentication: 'authentication', denied: 'denied', missing: 'missing', conflict: 'conflict', limit: 'limit',
  invalid: 'invalid', cancelled: 'cancelled'
}

function failure(error: unknown): { ok: false; error: MatrixCompanyErrorCode } {
  if (error instanceof Error && error.message === 'matrix_domain_signed_out') {return { ok: false, error: 'authentication' }}

  return { ok: false, error: error instanceof MatrixCompanyNativeError ? NATIVE_TO_COMPANY[error.code] ?? 'unavailable' : 'unavailable' }
}

/**
 * Scheduled posts (Mattermost's "Schedule message") on the Shell's `C/scheduled-posts`. The renderer names
 * rooms; main places each in the current directory's channel or conversation, so a room the directory does
 * not admit can be neither scheduled into nor shown.
 */
export async function handleTeamSpaceScheduled(
  input: unknown,
  context: TeamSpaceScheduledContext
): Promise<MatrixScheduledPostsResult<unknown>> {
  requireMatrixCaller(context.event, context.ui, context.uiUrl)

  if (!context.enabled || context.closing) {return { ok: false, error: 'unavailable' }}

  if (!context.available()) {return { ok: false, error: 'authentication' }}

  try {
    const request = parseTeamSpaceScheduledRequest(input)
    const served = (await context.capabilities()).scheduledPosts

    if (request.op === 'available') {return { ok: true, value: served }}

    if (!served) {return { ok: false, error: 'unavailable' }}

    const sendAt = (at: number) => new Date(at).toISOString()

    switch (request.op) {
      case 'list': {
        const raw = await context.call(request.companyId, teamSpaceWave2Routes.scheduledList(request.companyId))

        if (!object(raw) || raw.schemaVersion !== 1 || !Array.isArray(raw.items)) {return malformed()}

        const targets = await context.targets(request.companyId)

        return { ok: true, value: raw.items.flatMap(item => teamSpaceScheduledPost(item, request.companyId, targets) ?? []) }
      }

      case 'schedule': {
        const targets = await context.targets(request.companyId)
        const target = targets.find(item => item.roomId === request.roomId)

        if (!target || target.state !== 'active') {return { ok: false, error: 'denied' }}

        const raw = await context.call(request.companyId, teamSpaceWave2Routes.scheduledCreate(request.companyId, {
          requestId: request.requestId,
          targetKind: target.targetType ?? 'channel',
          targetId: target.channelId,
          sendAt: sendAt(request.scheduledAt),
          body: request.body,
          ...(request.threadRootId ? { threadRootEventId: request.threadRootId } : {})
        }))

        return { ok: true, value: object(raw) ? teamSpaceScheduledPost(raw.item, request.companyId, targets) : malformed() }
      }

      case 'update': {
        // An edit, a reschedule or Send now changes a row only while the current directory still admits the room it
        // was shown in; the row itself (and its text) stays on the Shell either way.
        const before = await context.targets(request.companyId)
        const target = before.find(item => item.roomId === request.roomId)

        if (!target || target.state !== 'active') {return { ok: false, error: 'denied' }}

        const raw = await context.call(request.companyId, teamSpaceWave2Routes.scheduledEdit(request.companyId, request.id, {
          requestId: request.requestId,
          expectedRevision: request.expectedRevision,
          sendAt: sendAt(request.scheduledAt),
          body: request.body,
          ...(request.formattedBody ? { formattedBody: request.formattedBody } : {}),
          ...(request.threadRootId ? { threadRootEventId: request.threadRootId } : {})
        }))

        return { ok: true, value: object(raw) ? teamSpaceScheduledPost(raw.item, request.companyId, await context.targets(request.companyId)) : malformed() }
      }

      case 'cancel':
        await context.call(request.companyId, teamSpaceWave2Routes.scheduledCancel(request.companyId, request.id, {
          requestId: request.requestId, expectedRevision: request.expectedRevision
        }))

        return { ok: true, value: null }
    }
  } catch (error) {
    return failure(error)
  }
}
