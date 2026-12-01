import { EventType, type IEvent, type MatrixClient, type MatrixEvent, Method, type Room } from 'matrix-js-sdk'

import type { MatrixMessage, MatrixRoom } from '../../shared/matrix'
import type { MatrixCompanyActivityItem, MatrixCompanyMentionsPage } from '../../shared/matrix-company-activity'

import { matrixEventThreadRoot } from './attention'
import { companyAIAnswerProjection } from './company-ai-answer-projection'
import { matrixPersonName } from './person-name'

/** One `/notifications` page: Mattermost's Recent mentions also load a page at a time. */
export const MATRIX_COMPANY_MENTIONS_PAGE = 30

interface NotificationRow {
  event?: Partial<IEvent>
  read?: boolean
  room_id?: string
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined
}

/**
 * Older mentions for Mattermost's Recent mentions, from the homeserver's own record of this account's
 * highlights (Matrix `GET /notifications?only=highlight`): the whole history, not just what this device
 * has synced. The server decided each one was a mention by this account's push rules, sender power
 * for `@room` included.
 *
 * Kept to one company: the room must be joined and bound to `companyId` in the same projection the
 * sidebar uses. A redacted message is left out (the server's copy, or the one this device already
 * holds, says so), and so is anything that is not a readable message. Display only.
 */
export async function matrixCompanyMentionsPage(
  client: MatrixClient,
  rooms: () => readonly MatrixRoom[],
  companyId: string,
  admittedRoomIds: ReadonlySet<string>,
  project: (event: MatrixEvent, room: Room) => MatrixMessage | null,
  from?: string
): Promise<MatrixCompanyMentionsPage> {
  const response = await client.http.authedRequest<{ next_token?: unknown; notifications?: unknown }>(
    Method.Get,
    '/notifications',
    { only: 'highlight', limit: String(MATRIX_COMPANY_MENTIONS_PAGE), ...(from ? { from } : {}) }
  )

  // Read after the request returns, so a room left or revoked meanwhile is not used. It must be in the
  // renderer's current Shell directory and still joined and bound to this company here.
  const admitted = new Map(rooms().flatMap(room => {
    const binding = room.companyChannel ?? room.companyConversation

    return room.membership === 'join' && binding?.companyId === companyId && admittedRoomIds.has(room.id)
      ? [[room.id, binding.companyId] as const]
      : []
  }))

  const own = client.getSafeUserId()
  const mapper = client.getEventMapper()
  const items: MatrixCompanyActivityItem[] = []
  const rows = Array.isArray(response.notifications) ? response.notifications as NotificationRow[] : []

  for (const row of rows) {
    const raw = record(row?.event)
    const roomId = typeof row?.room_id === 'string' ? row.room_id : undefined
    const eventId = typeof raw?.event_id === 'string' ? raw.event_id : undefined
    const room = roomId ? client.getRoom(roomId) : null

    if (!roomId || !eventId?.startsWith('$') || !admitted.has(roomId) || !room || room.getMyMembership() !== 'join' ||
      raw?.type !== EventType.RoomMessage || record(record(raw.unsigned)?.redacted_because)) {
      continue
    }

    // The copy this device already holds is newer (an edit, a redaction) than the notification's.
    const event = room.findEventById(eventId) ?? mapper({ ...raw, room_id: roomId } as Partial<IEvent>)

    if (event.isRedacted() || event.getSender() === own) {
      continue
    }

    const message = project(event, room)

    if (!message || message.redacted || message.decryptionFailed || !message.body.trim()) {
      continue
    }

    const senderName = matrixPersonName(room.getMember(message.sender)?.name, message.sender)
    const threadRootId = matrixEventThreadRoot(event)

    items.push({
      companyId,
      roomId,
      eventId,
      kind: 'mention',
      body: message.body,
      senderId: message.sender,
      ...(senderName ? { senderName } : {}),
      sentAt: message.timestamp,
      unread: row.read !== true,
      ...(threadRootId ? { threadRootId } : {}),
      ...(companyAIAnswerProjection(message) ? { companyAIAnswer: true as const } : {})
    })
  }

  const next = typeof response.next_token === 'string' && response.next_token ? response.next_token : undefined

  return { items, ...(next ? { next } : {}) }
}
