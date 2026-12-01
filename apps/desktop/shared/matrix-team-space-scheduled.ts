/**
 * Team Space scheduled posts (Mattermost's "Schedule message", audit gap 14) on the platform's contract:
 * spec/team-space-authority/v1/wave2.md, `C/scheduled-posts` on `Atum-Company-Wire: 1.13`. Delivery is
 * durable on the server, as the original author, and checked at send time against admission, archive and
 * posting rights. Main serves it only while the Shell advertises `scheduledPosts`; otherwise every surface
 * here stays hidden. Main also places each row in the room the current Shell directory gives its target,
 * so a row for a room the directory no longer admits is never shown.
 */

/**
 * Why a post could not be sent, in Mattermost's words (scheduled_post.go). Main maps the Shell's reasons
 * onto them (destination_unavailable, posting_denied, encrypted_room, thread_unavailable, expired).
 */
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

/** The Shell's limit on a scheduled body (12,000 characters). */
export const MATRIX_SCHEDULED_POST_BODY_MAX = 12_000

export interface MatrixScheduledPost {
  id: string
  companyId: string
  roomId: string
  threadRootId?: string
  body: string
  /** The Matrix HTML another client supplied (`org.matrix.custom.html`); kept across a reschedule. */
  formattedBody?: string
  /** When it goes out, epoch milliseconds. */
  scheduledAt: number
  /** The Shell's row revision: every edit, reschedule or cancel names it. */
  revision: number
  /** `sending` has been claimed by the publisher: it can no longer be edited or cancelled. */
  state: 'scheduled' | 'sending' | 'failed'
  /** Set when the server tried and could not send it; it can then be edited or deleted. */
  error?: MatrixScheduledPostError
}

export type MatrixScheduledPostsResult<T> = { ok: true; value: T } | { ok: false; error: string }

export interface MatrixScheduledPostsBridge {
  /** Whether the Shell serves scheduled posts now (its `scheduledPosts` capability). */
  available(): Promise<MatrixScheduledPostsResult<boolean>>
  list(input: { companyId: string }): Promise<MatrixScheduledPostsResult<MatrixScheduledPost[]>>
  schedule(input: {
    companyId: string
    roomId: string
    threadRootId?: string
    body: string
    scheduledAt: number
    /** One request, one post: a retried request never schedules twice. */
    requestId: string
  }): Promise<MatrixScheduledPostsResult<MatrixScheduledPost | null>>
  /**
   * Edit or reschedule: the whole draft again, at the revision it was read at. `roomId` is the room the row was
   * shown in: main refuses the change when the current directory no longer admits it.
   */
  update(input: {
    companyId: string
    id: string
    roomId: string
    expectedRevision: number
    threadRootId?: string
    body: string
    formattedBody?: string
    scheduledAt: number
    requestId: string
  }): Promise<MatrixScheduledPostsResult<MatrixScheduledPost | null>>
  cancel(input: { companyId: string; id: string; expectedRevision: number; requestId: string }): Promise<MatrixScheduledPostsResult<null>>
}

const ID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u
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
    (row.formattedBody !== undefined && (typeof row.formattedBody !== 'string' || row.formattedBody.length > MATRIX_SCHEDULED_POST_BODY_MAX * 4)) ||
    !stamp(row.scheduledAt) || !Number.isSafeInteger(row.revision) || (row.revision as number) < 1 ||
    !['scheduled', 'sending', 'failed'].includes(String(row.state)) ||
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
    ...(typeof row.formattedBody === 'string' ? { formattedBody: row.formattedBody } : {}),
    scheduledAt: row.scheduledAt as number,
    revision: row.revision as number,
    state: row.state as MatrixScheduledPost['state'],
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

/** The bridge main serves (it still answers `available: false` while the Shell does not advertise it). */
export function matrixScheduledPostsBridge(value: unknown): MatrixScheduledPostsBridge | undefined {
  const bridge = (value as { scheduledPosts?: Partial<MatrixScheduledPostsBridge> } | undefined)?.scheduledPosts

  return bridge && (['available', 'list', 'schedule', 'update', 'cancel'] as const).every(name => typeof bridge[name] === 'function')
    ? bridge as MatrixScheduledPostsBridge
    : undefined
}
