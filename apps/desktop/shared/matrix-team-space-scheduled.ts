/**
 * Team Space scheduled posts (Mattermost's "Schedule message", audit gap 14): the client side of a
 * contract the platform owns. Delivery must be durable, keyed by author and request, and checked at
 * send time against membership, archive and posting rights, so it can only live on the server.
 *
 * STUB: the platform contract is not published yet (team-space wave 2 platform stream). Until main
 * exposes `scheduledPosts` on the company bridge, every surface here stays hidden. The shapes below
 * follow Mattermost's API (`/api/v4/posts/schedule`, `ScheduledPost` and its error codes,
 * server/public/model/scheduled_post.go) so the platform can adopt or amend them in one review.
 */

/** Mattermost's reasons a scheduled post could not be sent (scheduled_post.go). */
export const MATRIX_SCHEDULED_POST_ERRORS = [
  'unknown',
  'channel_archived',
  'channel_not_found',
  'no_channel_member',
  'no_channel_permission',
  'thread_deleted',
  'unable_to_send',
  'invalid_post',
  'user_missing'
] as const

export type MatrixScheduledPostError = (typeof MATRIX_SCHEDULED_POST_ERRORS)[number]

export const MATRIX_SCHEDULED_POST_BODY_MAX = 16_000

export interface MatrixScheduledPost {
  id: string
  companyId: string
  roomId: string
  threadRootId?: string
  body: string
  /** When it goes out, epoch milliseconds. */
  scheduledAt: number
  createdAt: number
  updatedAt: number
  /** Set when the server tried and could not send it; such a post is never retried (Mattermost). */
  error?: MatrixScheduledPostError
}

export type MatrixScheduledPostsResult<T> = { ok: true; value: T } | { ok: false; error: string }

export interface MatrixScheduledPostsBridge {
  list(input: { companyId: string }): Promise<MatrixScheduledPostsResult<MatrixScheduledPost[]>>
  schedule(input: {
    companyId: string
    roomId: string
    threadRootId?: string
    body: string
    scheduledAt: number
    /** One request, one post: a retried request never schedules twice. */
    requestId: string
  }): Promise<MatrixScheduledPostsResult<MatrixScheduledPost>>
  update(input: { companyId: string; id: string; body?: string; scheduledAt?: number }): Promise<MatrixScheduledPostsResult<MatrixScheduledPost>>
  cancel(input: { companyId: string; id: string }): Promise<MatrixScheduledPostsResult<null>>
  /** Send it now instead (Mattermost's "Send now"). */
  sendNow(input: { companyId: string; id: string }): Promise<MatrixScheduledPostsResult<null>>
}

const ID = /^[A-Za-z0-9_-]{1,128}$/u
const ROOM_ID = /^![!-9;-~]{1,255}:[!-~]{1,255}$/u
const EVENT_ID = /^\$[!-~]{1,511}$/u

function stamp(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) >= 0
}

/** Strict reader of one post from the bridge: anything malformed is left out, never half-shown. */
export function parseMatrixScheduledPost(value: unknown, companyId: string): MatrixScheduledPost | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {return null}

  const row = value as Record<string, unknown>

  if (
    typeof row.id !== 'string' || !ID.test(row.id) || row.companyId !== companyId ||
    typeof row.roomId !== 'string' || !ROOM_ID.test(row.roomId) ||
    (row.threadRootId !== undefined && (typeof row.threadRootId !== 'string' || !EVENT_ID.test(row.threadRootId))) ||
    typeof row.body !== 'string' || !row.body.trim() || row.body.length > MATRIX_SCHEDULED_POST_BODY_MAX ||
    !stamp(row.scheduledAt) || !stamp(row.createdAt) || !stamp(row.updatedAt) ||
    (row.error !== undefined && !MATRIX_SCHEDULED_POST_ERRORS.includes(row.error as MatrixScheduledPostError))
  ) {
    return null
  }

  return {
    id: row.id,
    companyId,
    roomId: row.roomId,
    ...(row.threadRootId ? { threadRootId: row.threadRootId as string } : {}),
    body: row.body,
    scheduledAt: row.scheduledAt as number,
    createdAt: row.createdAt as number,
    updatedAt: row.updatedAt as number,
    ...(row.error ? { error: row.error as MatrixScheduledPostError } : {})
  }
}

export type MatrixScheduleChoiceKind = 'tomorrow' | 'monday' | 'nextMonday'

export interface MatrixScheduleChoice {
  kind: MatrixScheduleChoiceKind
  at: Date
}

function nineAm(day: Date, offsetDays: number): Date {
  const value = new Date(day)
  value.setDate(value.getDate() + offsetDays)
  value.setHours(9, 0, 0, 0)

  return value
}

/**
 * Mattermost's quick choices beside Send (core_menu_options.tsx), at 9:00 in the person's own time:
 * Sunday offers tomorrow; Monday tomorrow and next Monday; Friday and Saturday Monday; Tuesday to
 * Thursday tomorrow and Monday. "Custom time" is always offered as well.
 */
export function matrixScheduleChoices(now: Date): MatrixScheduleChoice[] {
  const weekday = now.getDay() // 0 Sunday … 6 Saturday
  const untilMonday = (8 - weekday) % 7 || 7
  const tomorrow = { kind: 'tomorrow' as const, at: nineAm(now, 1) }
  const monday = { kind: 'monday' as const, at: nineAm(now, untilMonday) }

  if (weekday === 0) {return [tomorrow]}

  if (weekday === 1) {return [tomorrow, { kind: 'nextMonday', at: nineAm(now, 7) }]}

  if (weekday === 5 || weekday === 6) {return [monday]}

  return [tomorrow, monday]
}

/** The bridge, when main serves it; absent means scheduled posts are not available yet. */
export function matrixScheduledPostsBridge(value: unknown): MatrixScheduledPostsBridge | undefined {
  const bridge = (value as { scheduledPosts?: Partial<MatrixScheduledPostsBridge> } | undefined)?.scheduledPosts

  return bridge && (['list', 'schedule', 'update', 'cancel', 'sendNow'] as const).every(name => typeof bridge[name] === 'function')
    ? bridge as MatrixScheduledPostsBridge
    : undefined
}
