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

function row(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

function mentionItem(value: unknown): MatrixCompanyActivityItem | undefined {
  const item = row(value)

  if (!item || typeof item.companyId !== 'string' || !item.companyId || typeof item.roomId !== 'string' ||
    !ROOM_ID.test(item.roomId) || typeof item.eventId !== 'string' || !EVENT_ID.test(item.eventId) ||
    item.kind !== 'mention' || typeof item.body !== 'string' || typeof item.senderId !== 'string' ||
    typeof item.sentAt !== 'number' || !Number.isFinite(item.sentAt) || typeof item.unread !== 'boolean' ||
    (item.senderName !== undefined && typeof item.senderName !== 'string') ||
    (item.threadRootId !== undefined && (typeof item.threadRootId !== 'string' || !EVENT_ID.test(item.threadRootId))) ||
    (item.companyAIAnswer !== undefined && item.companyAIAnswer !== true)) {
    return undefined
  }

  return {
    companyId: item.companyId,
    roomId: item.roomId,
    eventId: item.eventId,
    kind: 'mention',
    body: item.body,
    senderId: item.senderId,
    ...(typeof item.senderName === 'string' && item.senderName ? { senderName: item.senderName } : {}),
    sentAt: item.sentAt,
    unread: item.unread,
    ...(item.threadRootId ? { threadRootId: item.threadRootId as string } : {}),
    ...(item.companyAIAnswer ? { companyAIAnswer: true as const } : {})
  }
}

/** The SDK's answer to `companyMentions`, read strictly: a malformed page is refused, never half-trusted. */
export function parseMatrixCompanyMentionsPage(value: unknown): MatrixCompanyMentionsPage | undefined {
  const page = row(value)

  if (!page || !Array.isArray(page.items) || page.items.length > MENTIONS_PAGE_MAX ||
    (page.next !== undefined && (typeof page.next !== 'string' || !page.next || page.next.length > 2048))) {
    return undefined
  }

  const items = page.items.map(mentionItem)

  if (items.some(item => !item)) {
    return undefined
  }

  return { items: items as MatrixCompanyActivityItem[], ...(page.next ? { next: page.next as string } : {}) }
}
