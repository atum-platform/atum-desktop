import { z } from 'zod'

/** One page of older mentions from the homeserver (`/notifications?only=highlight`), kept to one company. */
export interface MatrixCompanyMentionsPage {
  items: MatrixCompanyActivityItem[]
  /** Continue here for the next older page; absent when the server has no more. */
  next?: string
}

/** One bounded, display-only entry in Team Space's account-local Activity inbox. */
export interface MatrixCompanyActivityItem {
  companyId: string
  roomId: string
  eventId: string
  kind: 'mention' | 'thread_reply'
  body: string
  senderId: string
  senderName?: string
  sentAt: number
  unread: boolean
  threadRootId?: string
  /** The message carries a Chief of Staff answer projection: an answer, never a status-only line. */
  companyAIAnswer?: true
}

const ROOM_ID = /^!.{1,1023}$/u
const EVENT_ID = /^\$.{1,1023}$/u
const MENTIONS_PAGE_MAX = 100

const MentionItemSchema = z.object({
  companyId: z.string().min(1),
  roomId: z.string().regex(ROOM_ID),
  eventId: z.string().regex(EVENT_ID),
  kind: z.literal('mention'),
  body: z.string(),
  senderId: z.string(),
  senderName: z.string().optional(),
  sentAt: z.number().finite(),
  unread: z.boolean(),
  threadRootId: z.string().regex(EVENT_ID).optional(),
  companyAIAnswer: z.literal(true).optional()
}).transform((item): MatrixCompanyActivityItem => ({
  companyId: item.companyId,
  roomId: item.roomId,
  eventId: item.eventId,
  kind: 'mention',
  body: item.body,
  senderId: item.senderId,
  ...(item.senderName ? { senderName: item.senderName } : {}),
  sentAt: item.sentAt,
  unread: item.unread,
  ...(item.threadRootId ? { threadRootId: item.threadRootId } : {}),
  ...(item.companyAIAnswer ? { companyAIAnswer: true as const } : {})
}))

const MentionsPageSchema = z.object({
  items: z.array(MentionItemSchema).max(MENTIONS_PAGE_MAX),
  next: z.string().min(1).max(2048).optional()
})

/** The SDK's answer to `companyMentions`, read strictly: a malformed page is refused, never half-trusted. */
export function parseMatrixCompanyMentionsPage(value: unknown): MatrixCompanyMentionsPage | undefined {
  const parsed = MentionsPageSchema.safeParse(value)

  if (!parsed.success) {
    return undefined
  }

  return { items: parsed.data.items, ...(parsed.data.next ? { next: parsed.data.next } : {}) }
}
