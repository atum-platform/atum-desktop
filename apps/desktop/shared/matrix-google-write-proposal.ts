/**
 * Google write confirmation cards (docs/google-write-confirmation.md), built to Shell's native
 * proposal card and owner endpoint contract.
 *
 * When the assistant wants to send an email or add or change a calendar event, Shell keeps the
 * exact draft as a pending proposal. The desktop reads the owner's pending proposals from
 * `GET /api/connections/google/proposals` (never from the conversation: nothing about a proposal is
 * posted into the room) and shows each as a native card in its agent's chat. The owner's Approve
 * or Decline is sent back with the digest of the draft the card rendered.
 *
 * The card authorises exactly what it shows: parsing is strict (exact keys, no extra field is
 * carried), every field the owner needs is rendered, and the digest is recomputed here from the
 * parsed draft with the platform's own canonical JSON. A draft whose digest is not the proposal's
 * is never offered for approval.
 */
import { z } from 'zod'

import { canonicalJson } from '../../../packages/device-protocol/canonical'

import { strictWireObject } from './strict-wire-object'

/** The bridge contract every owner proposal request names (`X-Atum-Host-Bridge-Contract`). */
export const MATRIX_GOOGLE_HOST_BRIDGE_CONTRACT = 'atum.s2.host-bridge/1.0.0'
export const MATRIX_GOOGLE_HOST_BRIDGE_HEADER = 'X-Atum-Host-Bridge-Contract'
/** The owner endpoints' path on the domain (`/{proposalId}/delivered|approve|decline` below it). */
export const MATRIX_GOOGLE_PROPOSALS_PATH = '/api/connections/google/proposals'

export interface MatrixGoogleWriteAttachment {
  filename: string
  mimeType: string
  /** Bytes. */
  size: number
  /** Hex SHA-256 of the file, once Shell knows it. */
  sha256?: string
}

/** The original a forward quotes, as Shell resolved it. */
export interface MatrixGoogleWriteForwarded {
  messageId: string
  from: string
  date: string
  subject: string
  quotePreview: string
  quoteLength: number
  truncated?: true
}

/** An email draft exactly as Shell resolved it (it carries no `action`). */
export interface MatrixGoogleWriteEmail {
  to: string[]
  cc?: string[]
  bcc?: string[]
  subject: string
  /** Plain text, shown exactly (line breaks kept, never rendered as markdown). */
  body: string
  /** The forwarded original appended under the body; empty when there is none. */
  quote: string
  references: string[]
  threadId?: string
  inReplyTo?: string
  forwarded?: MatrixGoogleWriteForwarded
  attachments: MatrixGoogleWriteAttachment[]
}

/** A calendar draft: the exact requested event fields. */
export interface MatrixGoogleWriteEvent {
  action: 'create_event' | 'update_event'
  sourceId: string
  /** Present exactly for `update_event`. */
  eventId?: string
  title: string
  /** RFC 3339 instants with an explicit offset. */
  start: string
  end: string
  location?: string
  description?: string
}

export type MatrixGoogleWriteDraft = MatrixGoogleWriteEmail | MatrixGoogleWriteEvent

export type MatrixGoogleWriteKind = 'send_email' | 'create_event' | 'update_event'

export interface MatrixGoogleWriteProposal {
  proposalId: string
  /** Server-bound agent id; one pending proposal per agent and room. */
  agent: string
  /** The Matrix room the card belongs in. */
  room: string
  /** 64 lowercase hex: SHA-256 of the draft's canonical JSON. */
  digest: string
  draft: MatrixGoogleWriteDraft
}

export type MatrixGoogleWriteAction = 'delivered' | 'approve' | 'decline'

/** What the renderer asks main to send: the card it shows and the digest it rendered. */
export interface MatrixGoogleWriteActionInput {
  proposalId: string
  digest: string
  action: MatrixGoogleWriteAction
}

/** Shell's refusal (400/401/403/409) or its unavailability (503, or no usable answer at all). */
export type MatrixGoogleWriteFailure = { state: 'refused' } | { state: 'unavailable' }

export type MatrixGoogleWriteListAnswer =
  | {
      state: 'ok'
      proposals: MatrixGoogleWriteProposal[]
      /** The owner's Work proposals (at most one). Absent from an older main. */
      work?: MatrixGoogleWorkProposal[]
      /** The Matrix user the list was read for; Work cards show only while it is the account on screen. */
      owner?: string
    }
  | MatrixGoogleWriteFailure

/** What Shell records for each action. Approve confirms; it never sends anything itself. */
export const MATRIX_GOOGLE_WRITE_STATUS = { delivered: 'delivered', approve: 'confirmed', decline: 'declined' } as const

export type MatrixGoogleWriteActionAnswer =
  | { state: 'ok'; status: (typeof MATRIX_GOOGLE_WRITE_STATUS)[MatrixGoogleWriteAction] }
  | MatrixGoogleWriteFailure

/*
 * Work proposals (docs/google-write-confirmation.md, "Work"). The owner's own Work on this Mac can ask
 * for the same Google changes an assistant can, plus Gmail's mailbox, label and draft changes. Shell
 * lists them in the same owner list with `source: "work"` and no agent or room: they belong to the
 * account, never to an agent chat, and wait behind the same card and the same owner endpoint.
 */

/** What `mailbox` does to one conversation or one email. Each is reversible; none sends. */
export const MATRIX_GOOGLE_MAILBOX_OPERATIONS = [
  'archive',
  'unarchive',
  'mark_read',
  'mark_unread',
  'star',
  'unstar',
  'trash',
  'untrash',
  'add_labels',
  'remove_labels'
] as const

export type MatrixGoogleMailboxOperation = (typeof MATRIX_GOOGLE_MAILBOX_OPERATIONS)[number]

/** A Gmail draft to save or update: the resolved message plus where it goes. */
export interface MatrixGoogleWriteGmailDraft extends MatrixGoogleWriteEmail {
  action: 'create_draft' | 'update_draft'
  sourceId: string
  /** Present exactly for `update_draft`. */
  draftId?: string
}

/** A change to one conversation (`threadId`) or one email (`messageId`); exactly one is named. */
export interface MatrixGoogleWriteMailbox {
  action: 'mailbox'
  sourceId: string
  operation: MatrixGoogleMailboxOperation
  threadId?: string
  messageId?: string
  /** Label names, for add_labels / remove_labels only. */
  labels?: string[]
}

export interface MatrixGoogleWriteLabel {
  action: 'create_label'
  sourceId: string
  name: string
}

/** Every draft a Work proposal can carry: the seven Google changes. */
export type MatrixGoogleWorkDraft =
  | MatrixGoogleWriteDraft
  | MatrixGoogleWriteGmailDraft
  | MatrixGoogleWriteMailbox
  | MatrixGoogleWriteLabel

export type MatrixGoogleWorkKind = MatrixGoogleWriteKind | 'create_draft' | 'update_draft' | 'mailbox' | 'create_label'

export interface MatrixGoogleWorkProposal {
  proposalId: string
  /** 64 lowercase hex: SHA-256 of the draft's canonical JSON. */
  digest: string
  draft: MatrixGoogleWorkDraft
}

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u
const DIGEST = /^[0-9a-f]{64}$/u
const ROOM = /^![^\s,]{1,1023}$/u
const ADDRESS = /^[^\s@,<>]{1,200}@[^\s@,<>]{1,200}$/u
// RFC 3339 with an explicit offset: the instant Shell will write.
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/u
// In unicode mode a paired surrogate is one code point, so this matches only a lone one.
const LONE_SURROGATE = /[\uD800-\uDFFF]/u
const GMAIL_ID = /^[A-Za-z0-9_-]{1,200}$/u

const TEXT_MAX = 200_000
const LINE_MAX = 2_000
const LIST_MAX = 100
const LABELS_MAX = 10
/** More proposals than an owner could have open at once. */
const PROPOSALS_MAX = 200

const zUuid = z.string().regex(UUID)
const zDigest = z.string().regex(DIGEST)
const zRoom = z.string().regex(ROOM)
const zGmailId = z.string().regex(GMAIL_ID)
const zSize = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)

/** Lone surrogates cannot be digested canonically, so they are not a draft. */
const zText = (max = TEXT_MAX) => z.string().max(max).refine(s => !LONE_SURROGATE.test(s))
const zLine = (max = LINE_MAX) => zText(max).refine(s => !/[\r\n\0]/u.test(s))
const zFilled = zLine().refine(s => s.trim() !== '')
const zAddresses = z.array(zLine(254).regex(ADDRESS)).max(LIST_MAX)
const zInstant = z.string().regex(DATE_TIME).refine(s => Number.isFinite(Date.parse(s)))

const AttachmentSchema = strictWireObject({
  filename: zFilled,
  mimeType: zLine(),
  size: zSize,
  sha256: zDigest.optional()
})

const ForwardedSchema = strictWireObject({
  messageId: zLine(),
  from: zLine(),
  date: zLine(),
  subject: zLine(),
  quotePreview: zText(),
  quoteLength: zSize,
  truncated: z.literal(true).optional()
})

const EmailBaseFields = {
  to: zAddresses,
  cc: zAddresses.nullish(),
  bcc: zAddresses.nullish(),
  subject: zFilled,
  body: zText(),
  quote: zText(),
  references: z.array(zLine()).max(LIST_MAX),
  threadId: zFilled.optional(),
  inReplyTo: zFilled.optional(),
  forwarded: ForwardedSchema.optional(),
  attachments: z.array(AttachmentSchema).max(LIST_MAX)
} as const

const hasRecipients = (row: { to: string[]; cc?: string[] | null; bcc?: string[] | null }) =>
  row.to.length > 0 || (row.cc?.length ?? 0) > 0 || (row.bcc?.length ?? 0) > 0

const EmailSchema = strictWireObject(EmailBaseFields).refine(hasRecipients)

const CreateEventSchema = strictWireObject({
  action: z.literal('create_event'),
  sourceId: zFilled,
  title: zFilled,
  start: zInstant,
  end: zInstant,
  location: zLine().optional(),
  description: zText().optional()
})

const UpdateEventSchema = strictWireObject({
  action: z.literal('update_event'),
  sourceId: zFilled,
  eventId: zFilled,
  title: zFilled,
  start: zInstant,
  end: zInstant,
  location: zLine().optional(),
  description: zText().optional()
})

const CalendarSchema = z.union([CreateEventSchema, UpdateEventSchema])

const CreateDraftSchema = strictWireObject({
  action: z.literal('create_draft'),
  sourceId: zFilled,
  ...EmailBaseFields
}).refine(hasRecipients)

const UpdateDraftSchema = strictWireObject({
  action: z.literal('update_draft'),
  sourceId: zFilled,
  draftId: zGmailId,
  ...EmailBaseFields
}).refine(hasRecipients)

const MAILBOX_UNLABELLED_OPS = [
  'archive',
  'unarchive',
  'mark_read',
  'mark_unread',
  'star',
  'unstar',
  'trash',
  'untrash'
] as const

const hasOneTarget = (row: { threadId?: string; messageId?: string }) =>
  (row.threadId === undefined) !== (row.messageId === undefined)

const MailboxSchema = z.union([
  strictWireObject({
    action: z.literal('mailbox'),
    sourceId: zFilled,
    operation: z.enum(MAILBOX_UNLABELLED_OPS),
    threadId: zGmailId.optional(),
    messageId: zGmailId.optional()
  }).refine(hasOneTarget),
  strictWireObject({
    action: z.literal('mailbox'),
    sourceId: zFilled,
    operation: z.enum(['add_labels', 'remove_labels']),
    threadId: zGmailId.optional(),
    messageId: zGmailId.optional(),
    labels: z
      .array(zFilled.refine(s => s.length <= 225))
      .min(1)
      .max(LABELS_MAX)
  }).refine(hasOneTarget)
])

const LabelSchema = strictWireObject({
  action: z.literal('create_label'),
  sourceId: zFilled,
  name: zFilled.refine(s => s.length <= 225)
})

/** The draft exactly as given, or undefined for anything the card could not show faithfully. */
export function parseMatrixGoogleWriteDraft(value: unknown): MatrixGoogleWriteDraft | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined
  }

  // A calendar draft names its action; an email draft is Shell's resolved message and names none.
  const schema = Object.hasOwn(value, 'action') ? CalendarSchema : EmailSchema

  return schema.safeParse(value).success ? (value as MatrixGoogleWriteDraft) : undefined
}

export function matrixGoogleWriteKind(draft: MatrixGoogleWriteDraft): MatrixGoogleWriteKind {
  return 'action' in draft ? draft.action : 'send_email'
}

const WriteDraftSchema = z.custom<MatrixGoogleWriteDraft>(val => parseMatrixGoogleWriteDraft(val) !== undefined)

const ProposalSchema = strictWireObject({
  proposalId: zUuid,
  operationId: zUuid,
  agent: zUuid,
  room: zRoom,
  draft: WriteDraftSchema,
  digest: zDigest,
  status: z.literal('awaiting_owner')
})
  .refine(row => row.operationId === row.proposalId)
  .transform((row): MatrixGoogleWriteProposal => ({
    proposalId: row.proposalId,
    agent: row.agent,
    room: row.room,
    digest: row.digest,
    draft: row.draft
  }))

/** One entry of the pending list, or undefined for anything else (it then shows nothing). */
export function parseMatrixGoogleWriteProposal(value: unknown): MatrixGoogleWriteProposal | undefined {
  const parsed = ProposalSchema.safeParse(value)

  return parsed.success ? parsed.data : undefined
}

const ProposalListEnvelopeSchema = strictWireObject({
  proposals: z.array(z.unknown()).max(PROPOSALS_MAX)
})

/**
 * The pending list's body. A malformed entry is dropped on its own; only one proposal per agent
 * and room is kept (Shell retains one, so a second is a race and the first stands).
 */
export function parseMatrixGoogleWriteProposalList(value: unknown): MatrixGoogleWriteProposal[] | undefined {
  const parsed = ProposalListEnvelopeSchema.safeParse(value)

  if (!parsed.success) {
    return undefined
  }

  const seen = new Set<string>()

  return parsed.data.proposals.flatMap(entry => {
    const proposal = parseMatrixGoogleWriteProposal(entry)
    const slot = proposal && matrixGoogleWriteSlot(proposal)

    if (!proposal || !slot || seen.has(slot)) {
      return []
    }

    seen.add(slot)

    return [proposal]
  })
}

/** The one-pending-proposal slot a proposal holds. */
export function matrixGoogleWriteSlot(proposal: Pick<MatrixGoogleWriteProposal, 'agent' | 'room'>): string {
  return `${proposal.agent}\n${proposal.room}`
}

/** Lowercase hex SHA-256 of the UTF-8 canonical JSON (the platform's `canonicalJson`). */
export async function matrixGoogleWriteDigest(value: MatrixGoogleWriteDraft | MatrixGoogleWorkDraft): Promise<string> {
  const bytes = new Uint8Array(
    await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalJson(value)))
  )

  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

const ActionInputSchema = strictWireObject({
  proposalId: zUuid,
  digest: zDigest,
  action: z.enum(['delivered', 'approve', 'decline'])
})

/** The action request's own shape, as main re-reads it from the window. */
export function parseMatrixGoogleWriteActionInput(value: unknown): MatrixGoogleWriteActionInput | undefined {
  const parsed = ActionInputSchema.safeParse(value)

  return parsed.success ? parsed.data : undefined
}

const WorkActionDraftSchemas: Record<string, z.ZodType> = {
  create_draft: CreateDraftSchema,
  update_draft: UpdateDraftSchema,
  mailbox: MailboxSchema,
  create_label: LabelSchema
}

/** A Work draft exactly as given, or undefined for anything the card could not show faithfully. */
export function parseMatrixGoogleWorkDraft(value: unknown): MatrixGoogleWorkDraft | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined
  }

  const action = (value as Record<string, unknown>).action

  if (typeof action === 'string' && Object.hasOwn(WorkActionDraftSchemas, action)) {
    return WorkActionDraftSchemas[action]!.safeParse(value).success ? (value as MatrixGoogleWorkDraft) : undefined
  }

  return parseMatrixGoogleWriteDraft(value)
}

export function matrixGoogleWorkKind(draft: MatrixGoogleWorkDraft): MatrixGoogleWorkKind {
  return 'action' in draft ? draft.action : 'send_email'
}

const WorkDraftSchema = z.custom<MatrixGoogleWorkDraft>(val => parseMatrixGoogleWorkDraft(val) !== undefined)

const WorkProposalSchema = strictWireObject({
  proposalId: zUuid,
  operationId: zUuid,
  agent: z.null(),
  room: z.null(),
  draft: WorkDraftSchema,
  digest: zDigest,
  status: z.literal('awaiting_owner'),
  source: z.literal('work')
})
  .refine(row => row.operationId === row.proposalId)
  .transform((row): MatrixGoogleWorkProposal => ({
    proposalId: row.proposalId,
    digest: row.digest,
    draft: row.draft
  }))

/** One Work entry of the owner list, or undefined for anything else (an agent's entry included). */
export function parseMatrixGoogleWorkProposal(value: unknown): MatrixGoogleWorkProposal | undefined {
  const parsed = WorkProposalSchema.safeParse(value)

  return parsed.success ? parsed.data : undefined
}

/**
 * The owner list's Work entries. Shell keeps one open Work proposal per owner (a new one supersedes
 * the last), so only the first well-formed one is kept; a second is a race and the first stands.
 */
export function parseMatrixGoogleWorkProposalList(value: unknown): MatrixGoogleWorkProposal[] | undefined {
  const parsed = ProposalListEnvelopeSchema.safeParse(value)

  if (!parsed.success) {
    return undefined
  }

  for (const entry of parsed.data.proposals) {
    const proposal = parseMatrixGoogleWorkProposal(entry)

    if (proposal) {
      return [proposal]
    }
  }

  return []
}
