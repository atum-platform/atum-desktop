import type { MatrixRoom } from '../../shared/matrix'

/**
 * Owner-side Team Space admission for commands that name company rooms in bulk (older mentions, Mark category as
 * read, older threads) and for answers that carry room content (Saved). The renderer sends the room IDs its Shell
 * directory admits; main does not take that list on trust. It keeps only rooms its own latest, recent directory
 * read lists for that company, and checks the answer again when it returns, because admission can end while the
 * homeserver is being read. A failed, old or missing read admits nothing.
 */
export interface CompanyRoomAdmissionPorts {
  /** Main's own room snapshot (unprojected). */
  rooms(): readonly Pick<MatrixRoom, 'id' | 'membership' | 'companyChannel' | 'companyConversation'>[]
  /** The channel directory's latest recent read lists this channel in this room. */
  channelListed(companyId: string, channelId: string, roomId: string): boolean
  /** The conversation directory's latest recent read lists this conversation in this room. */
  conversationListed(companyId: string, conversationId: string, roomId: string): boolean
}

export function companyRoomAdmitted(ports: CompanyRoomAdmissionPorts, companyId: string, roomId: string): boolean {
  const room = ports.rooms().find(item => item.id === roomId)

  if (!room || room.membership !== 'join') {
    return false
  }

  if (room.companyChannel) {
    return room.companyChannel.companyId === companyId && ports.channelListed(companyId, room.companyChannel.channelId, room.id)
  }

  const conversation = room.companyConversation

  // A group DM converted into a private channel keeps its room and its ID: the channel directory then lists it.
  return Boolean(conversation && conversation.companyId === companyId && (
    ports.conversationListed(companyId, conversation.conversationId, room.id) ||
    ports.channelListed(companyId, conversation.conversationId, room.id)
  ))
}

export function admittedCompanyRoomIds(ports: CompanyRoomAdmissionPorts, companyId: string, roomIds: readonly string[]): string[] {
  return roomIds.filter(roomId => companyRoomAdmitted(ports, companyId, roomId))
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** An older-mentions page, kept to rooms still admitted after the homeserver answered. */
export function admitCompanyMentionsPage(ports: CompanyRoomAdmissionPorts, companyId: string, page: unknown): unknown {
  if (!object(page) || !Array.isArray(page.items)) {
    return page
  }

  return {
    ...page,
    items: page.items.filter(item => object(item) && item.companyId === companyId &&
      typeof item.roomId === 'string' && companyRoomAdmitted(ports, companyId, item.roomId))
  }
}

/**
 * Saved rows: a Team Space row keeps its name and text only while main's directory reads admit its room. Otherwise
 * it is returned as an unavailable pointer, which the person can still remove.
 */
export function admitSavedMessageRows(ports: CompanyRoomAdmissionPorts, rows: unknown): unknown {
  if (!Array.isArray(rows)) {
    return rows
  }

  return rows.map(row => {
    if (!object(row) || row.available !== true) {
      return row
    }

    const admitted = typeof row.companyId === 'string' && typeof row.room_id === 'string' &&
      companyRoomAdmitted(ports, row.companyId, row.room_id)

    return admitted ? row : { room_id: row.room_id, event_id: row.event_id, saved_at: row.saved_at, available: false }
  })
}
