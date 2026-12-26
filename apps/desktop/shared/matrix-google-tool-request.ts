import { z } from 'zod'

import {
  isMatrixGoogleToolAction,
  MATRIX_GOOGLE_COMPOSE_REQUEST_MAX_BYTES,
  MATRIX_GOOGLE_MAX_OUTGOING_ATTACHMENTS,
  MATRIX_GOOGLE_MAX_RECIPIENTS_PER_LIST,
  type MatrixGoogleToolAction
} from './matrix-google-tools'
import { strictWireObject } from './strict-wire-object'

export type MatrixGoogleAgendaWhen =
  | 'today'
  | 'tomorrow'
  | 'today_and_tomorrow'
  | 'next_7d'
  | 'past_30d'
  | 'past_365d'

/** How `search_drive` orders results: last modified (default) or last viewed by the owner. */
export type MatrixGoogleDriveSort = 'modified' | 'viewed'

/** What `mailbox` does to a thread or message; each is reversible and none sends or deletes for good. */
export const MATRIX_GOOGLE_MAILBOX_OPERATIONS = [
  'archive', 'unarchive', 'mark_read', 'mark_unread', 'star', 'unstar',
  'trash', 'untrash', 'add_labels', 'remove_labels'
] as const

export type MatrixGoogleMailboxOperation = (typeof MATRIX_GOOGLE_MAILBOX_OPERATIONS)[number]

/** One file on outgoing mail: the workspace file's name, its type, and its bytes as standard base64. */
export interface MatrixGoogleOutgoingAttachment {
  filename: string
  mimeType?: string
  data: string
}

/**
 * What an outgoing message (send_email, create_draft, update_draft) can carry beyond a plain To list.
 * `reply` and `forward` name a message in the same mailbox; the recipients, the Re:/Fwd: subject, the
 * thread headers and (forward) the quoted original and its files are then worked out from that message.
 */
export interface MatrixGoogleComposeFields {
  cc?: string[]
  bcc?: string[]
  reply?: { messageId: string; all?: boolean }
  forward?: { messageId: string; attachments?: boolean }
  attachments?: MatrixGoogleOutgoingAttachment[]
}

/** The one closed request grammar shared by Desktop's loopback and the cloud controller broker. */
export type MatrixGoogleToolRequest =
  | { action: 'status' }
  | { action: 'agenda'; when: MatrixGoogleAgendaWhen }
  | { action: 'waiting' }
  | { action: 'search_mail'; query: string; sourceId?: string; pageToken?: string }
  | { action: 'read_thread'; sourceId?: string; threadId: string }
  | { action: 'search_drive'; query?: string; sort?: MatrixGoogleDriveSort; modifiedAfter?: string }
  | { action: 'read_file'; sourceId: string; fileId: string }
  | ({
      action: 'send_email'
      sourceId: string
      /** Empty only when `reply` names who it answers. */
      to: string[]
      /** Empty only with `reply` or `forward`, which derive it (Re:/Fwd: of the original). */
      subject: string
      body: string
      threadId?: string
      inReplyTo?: string
      operationId?: string
    } & MatrixGoogleComposeFields)
  | { action: 'read_message'; sourceId: string; messageId: string; offset?: number }
  | { action: 'download_attachment'; sourceId: string; messageId: string; attachmentId: string }
  | { action: 'list_labels'; sourceId: string }
  | { action: 'list_drafts'; sourceId: string; pageToken?: string }
  | {
      action: 'mailbox'
      sourceId: string
      operation: MatrixGoogleMailboxOperation
      /** Exactly one of the two names what to change. */
      threadId?: string
      messageId?: string
      /** Label names or ids, for add_labels / remove_labels only. */
      labels?: string[]
    }
  | { action: 'create_label'; sourceId: string; name: string }
  | ({
      action: 'create_draft' | 'update_draft'
      sourceId: string
      draftId?: string
      to: string[]
      subject: string
      body: string
      threadId?: string
      inReplyTo?: string
    } & MatrixGoogleComposeFields)
  | {
      action: 'create_event' | 'update_event'
      sourceId: string
      eventId?: string
      title: string
      start: string
      end: string
      location?: string
      description?: string
      operationId?: string
    }

const textSchema = (max: number) => z.string().min(1).max(max)
const optionalTextSchema = (max: number) => z.string().max(max).optional()

const AgendaWhenSchema: z.ZodType<MatrixGoogleAgendaWhen> = z.enum([
  'today', 'tomorrow', 'today_and_tomorrow', 'next_7d', 'past_30d', 'past_365d'
])

/** A day (`2026-10-27`) or an RFC 3339 instant; the executors normalize it before querying Drive. */
const MODIFIED_AFTER = /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2}))?$/
const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:T|$)/
/** Gmail ids are short; attachment ids are long opaque strings. */
const GMAIL_ID = /^[A-Za-z0-9_-]{1,200}$/
const ATTACHMENT_ID = /^[A-Za-z0-9_-]{1,1500}$/
const DRAFT_ID = /^[A-Za-z0-9_-]{1,200}$/
const MIME_TYPE = /^[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,126}\/[A-Za-z0-9][A-Za-z0-9!#$&^_.+-]{0,126}$/
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/
const MAX_MESSAGE_OFFSET = 50_000_000
const MAX_LABELS = 10

/** An opaque provider cursor. URLSearchParams performs encoding; only length/control bytes are ours to constrain. */
const PageTokenSchema = z.string().min(1).max(512).refine(value =>
  [...value].every(character => {
    const code = character.codePointAt(0)!
    return code >= 0x20 && code !== 0x7f
  })
)

/** A real calendar day: Date.parse would otherwise normalize 2026-02-31 into March. */
function realCalendarDay(value: string): boolean {
  const match = CALENDAR_DATE.exec(value)
  if (!match) {
    return false
  }
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(0)
  date.setUTCFullYear(year, month - 1, day)
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

const DriveModifiedAfterSchema = z
  .string()
  .max(64)
  .regex(MODIFIED_AFTER)
  .refine(value => realCalendarDay(value) && Number.isFinite(Date.parse(value)))

const GmailIdSchema = z.string().regex(GMAIL_ID)

/** A file name is one plain name: no control characters, no path separators. */
function plainFilename(value: string): boolean {
  return ![...value].some(character => {
    const code = character.charCodeAt(0)

    return code < 0x20 || code === 0x7f || character === '/' || character === '\\'
  })
}

const AddressListSchema = z.array(textSchema(254)).max(MATRIX_GOOGLE_MAX_RECIPIENTS_PER_LIST)

const OutgoingAttachmentSchema = strictWireObject({
  filename: textSchema(255).refine(plainFilename),
  mimeType: z.string().regex(MIME_TYPE).optional(),
  data: z.string().regex(BASE64).refine(value => value.length % 4 === 0)
}).transform((item): MatrixGoogleOutgoingAttachment => ({
  filename: item.filename,
  ...(item.mimeType !== undefined ? { mimeType: item.mimeType } : {}),
  data: item.data
}))

const OutgoingAttachmentsSchema = z
  .array(OutgoingAttachmentSchema)
  .min(1)
  .max(MATRIX_GOOGLE_MAX_OUTGOING_ATTACHMENTS)
  .refine(items => items.reduce((sum, item) => sum + item.data.length, 0) <= MATRIX_GOOGLE_COMPOSE_REQUEST_MAX_BYTES)

const ReplySchema = strictWireObject({
  messageId: GmailIdSchema,
  all: z.boolean().optional()
}).transform(part => ({
  messageId: part.messageId,
  ...(part.all === undefined ? {} : { all: part.all })
}))

const ForwardSchema = strictWireObject({
  messageId: GmailIdSchema,
  attachments: z.boolean().optional()
}).transform(part => ({
  messageId: part.messageId,
  ...(part.attachments === undefined ? {} : { attachments: part.attachments })
}))

const composeShape = {
  sourceId: textSchema(500),
  to: AddressListSchema.optional(),
  cc: AddressListSchema.nullish().transform(value => value ?? undefined),
  bcc: AddressListSchema.nullish().transform(value => value ?? undefined),
  subject: z.string().max(500).optional(),
  body: z.string().max(20_000),
  threadId: optionalTextSchema(200),
  inReplyTo: optionalTextSchema(1000),
  reply: ReplySchema.optional(),
  forward: ForwardSchema.optional(),
  attachments: OutgoingAttachmentsSchema.optional()
}

type ComposeInput = {
  to?: string[]
  cc?: string[]
  bcc?: string[]
  subject?: string
  body: string
  threadId?: string
  inReplyTo?: string
  reply?: { messageId: string; all?: boolean }
  forward?: { messageId: string; attachments?: boolean }
  attachments?: MatrixGoogleOutgoingAttachment[]
}

/**
 * The shared shape of an outgoing message. A `reply` or `forward` derives the recipients' base, the
 * subject and (reply) the thread from the message it names, so those fields are then absent; every
 * other message names its own To and Subject. Deeper checks (address syntax, sizes, headers) stay with
 * the adapter in gmail-compose.ts.
 */
function normalizeCompose(
  row: ComposeInput,
  action: 'send_email' | 'create_draft' | 'update_draft',
  ctx: z.RefinementCtx
) {
  const derived = row.reply !== undefined || row.forward !== undefined
  const to = row.to ?? []
  const subject = row.subject ?? ''

  if (row.reply !== undefined && row.forward !== undefined) {
    ctx.addIssue({ code: 'custom' })
    return z.NEVER
  }

  if (derived) {
    // Derived from the original: never a hand-written thread or reply header; a reply's To comes from the
    // message it answers (add people with cc or bcc), while a forward names its own To.
    if (row.threadId || row.inReplyTo || (row.reply !== undefined && to.length) ||
        (row.forward !== undefined && action === 'send_email' && !to.length)) {
      ctx.addIssue({ code: 'custom' })
      return z.NEVER
    }
  } else if (!subject || (action === 'send_email' ? !to.length : Boolean(row.threadId) !== Boolean(row.inReplyTo))) {
    ctx.addIssue({ code: 'custom' })
    return z.NEVER
  }

  return {
    to,
    subject,
    body: row.body,
    ...(row.cc?.length ? { cc: row.cc } : {}),
    ...(row.bcc?.length ? { bcc: row.bcc } : {}),
    ...(row.threadId ? { threadId: row.threadId } : {}),
    ...(row.inReplyTo ? { inReplyTo: row.inReplyTo } : {}),
    ...(row.reply ? { reply: row.reply } : {}),
    ...(row.forward ? { forward: row.forward } : {}),
    ...(row.attachments ? { attachments: row.attachments } : {})
  }
}

const eventBaseShape = {
  sourceId: textSchema(500),
  title: textSchema(500),
  start: textSchema(64),
  end: textSchema(64),
  location: optionalTextSchema(1000),
  description: optionalTextSchema(20_000),
  operationId: optionalTextSchema(36)
}

const ACTION_SCHEMAS: Record<MatrixGoogleToolAction, z.ZodType<MatrixGoogleToolRequest>> = {
  status: strictWireObject({ action: z.literal('status') }),
  waiting: strictWireObject({ action: z.literal('waiting') }),
  agenda: strictWireObject({
    action: z.literal('agenda'),
    when: AgendaWhenSchema.nullish()
  }).transform(row => ({ action: 'agenda' as const, when: row.when ?? 'today_and_tomorrow' })),
  search_mail: strictWireObject({
    action: z.literal('search_mail'),
    query: textSchema(500),
    sourceId: optionalTextSchema(500),
    pageToken: PageTokenSchema.optional()
  })
    // A page cursor belongs to one mailbox, so the next page always names that mailbox too.
    .refine(row => row.pageToken === undefined || Boolean(row.sourceId))
    .transform(row => ({
      action: 'search_mail' as const,
      query: row.query,
      ...(row.sourceId ? { sourceId: row.sourceId } : {}),
      ...(row.pageToken ? { pageToken: row.pageToken } : {})
    })),
  read_thread: strictWireObject({
    action: z.literal('read_thread'),
    sourceId: textSchema(500).optional(),
    threadId: textSchema(200)
  }).transform(row => ({
    action: 'read_thread' as const,
    ...(row.sourceId !== undefined ? { sourceId: row.sourceId } : {}),
    threadId: row.threadId
  })),
  search_drive: strictWireObject({
    action: z.literal('search_drive'),
    query: optionalTextSchema(500),
    sort: z.enum(['modified', 'viewed']).optional(),
    modifiedAfter: DriveModifiedAfterSchema.optional()
  }).transform(row => ({
    action: 'search_drive' as const,
    ...(row.query ? { query: row.query } : {}),
    ...(row.sort ? { sort: row.sort } : {}),
    ...(row.modifiedAfter ? { modifiedAfter: row.modifiedAfter } : {})
  })),
  read_file: strictWireObject({
    action: z.literal('read_file'),
    sourceId: textSchema(500),
    fileId: textSchema(200)
  }),
  send_email: strictWireObject({
    action: z.literal('send_email'),
    ...composeShape,
    operationId: optionalTextSchema(36)
  }).transform((row, ctx) => ({
    action: 'send_email' as const,
    sourceId: row.sourceId,
    ...normalizeCompose(row, 'send_email', ctx),
    ...(row.operationId ? { operationId: row.operationId } : {})
  })),
  read_message: strictWireObject({
    action: z.literal('read_message'),
    sourceId: textSchema(500),
    messageId: GmailIdSchema,
    offset: z.int().min(0).max(MAX_MESSAGE_OFFSET).optional()
  }).transform(row => ({
    action: 'read_message' as const,
    sourceId: row.sourceId,
    messageId: row.messageId,
    ...(row.offset ? { offset: row.offset } : {})
  })),
  download_attachment: strictWireObject({
    action: z.literal('download_attachment'),
    sourceId: textSchema(500),
    messageId: GmailIdSchema,
    attachmentId: z.string().regex(ATTACHMENT_ID)
  }),
  list_labels: strictWireObject({
    action: z.literal('list_labels'),
    sourceId: textSchema(500)
  }),
  list_drafts: strictWireObject({
    action: z.literal('list_drafts'),
    sourceId: textSchema(500),
    pageToken: PageTokenSchema.optional()
  }).transform(row => ({
    action: 'list_drafts' as const,
    sourceId: row.sourceId,
    ...(row.pageToken ? { pageToken: row.pageToken } : {})
  })),
  mailbox: strictWireObject({
    action: z.literal('mailbox'),
    sourceId: textSchema(500),
    operation: z.enum(MATRIX_GOOGLE_MAILBOX_OPERATIONS),
    threadId: GmailIdSchema.optional(),
    messageId: GmailIdSchema.optional(),
    labels: z.array(textSchema(225)).min(1).max(MAX_LABELS).optional()
  })
    // A change names one thread or one message, and only the label operations carry labels.
    .refine(row => {
      const labelled = row.operation === 'add_labels' || row.operation === 'remove_labels'

      return (row.threadId === undefined) !== (row.messageId === undefined) &&
        (labelled ? row.labels !== undefined : row.labels === undefined)
    })
    .transform(row => ({
      action: 'mailbox' as const,
      sourceId: row.sourceId,
      operation: row.operation,
      ...(row.threadId ? { threadId: row.threadId } : {}),
      ...(row.messageId ? { messageId: row.messageId } : {}),
      ...(row.labels ? { labels: row.labels } : {})
    })),
  create_label: strictWireObject({
    action: z.literal('create_label'),
    sourceId: textSchema(500),
    name: textSchema(225)
  }),
  create_draft: strictWireObject({
    action: z.literal('create_draft'),
    ...composeShape
  }).transform((row, ctx) => ({
    action: 'create_draft' as const,
    sourceId: row.sourceId,
    ...normalizeCompose(row, 'create_draft', ctx)
  })),
  update_draft: strictWireObject({
    action: z.literal('update_draft'),
    draftId: z.string().regex(DRAFT_ID),
    ...composeShape
  }).transform((row, ctx) => ({
    action: 'update_draft' as const,
    sourceId: row.sourceId,
    draftId: row.draftId,
    ...normalizeCompose(row, 'update_draft', ctx)
  })),
  create_event: strictWireObject({
    action: z.literal('create_event'),
    ...eventBaseShape
  }).transform(row => ({
    action: 'create_event' as const,
    sourceId: row.sourceId,
    title: row.title,
    start: row.start,
    end: row.end,
    ...(row.location !== undefined ? { location: row.location } : {}),
    ...(row.description !== undefined ? { description: row.description } : {}),
    ...(row.operationId ? { operationId: row.operationId } : {})
  })),
  update_event: strictWireObject({
    action: z.literal('update_event'),
    eventId: textSchema(1024),
    ...eventBaseShape
  }).transform(row => ({
    action: 'update_event' as const,
    sourceId: row.sourceId,
    eventId: row.eventId,
    title: row.title,
    start: row.start,
    end: row.end,
    ...(row.location !== undefined ? { location: row.location } : {}),
    ...(row.description !== undefined ? { description: row.description } : {}),
    ...(row.operationId ? { operationId: row.operationId } : {})
  }))
}

/** The assistant's request, shape-checked; deeper checks stay with the provider adapter. */
export function parseMatrixGoogleToolRequest(value: unknown): MatrixGoogleToolRequest | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }

  const action = (value as Record<string, unknown>).action

  if (!isMatrixGoogleToolAction(action)) {
    return null
  }

  const parsed = ACTION_SCHEMAS[action].safeParse(value)

  return parsed.success ? parsed.data : null
}
