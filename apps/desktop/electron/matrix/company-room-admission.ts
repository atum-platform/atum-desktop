import type { MatrixRoom } from '../../shared/matrix'

/**
 * Owner-side Team Space admission for commands that name company rooms in bulk (older mentions, Mark category as
 * read, older threads) and for answers that carry room content (Saved). The renderer sends the room IDs its Shell
 * directory admits; main does not take that list on trust. Each command first takes a fence: main reads that
 * company's directories again and counts only that read or a later one. A confirmation from before a reconnect,
 * or from before the window saw a room leave its directory, therefore never admits a room. The answer is checked
 * again when it returns, because admission can end while the homeserver is being read. A failed, old or missing
 * read admits nothing.
 */
export interface CompanyAdmissionFence {
  channels: number
  conversations: number
}

export interface CompanyRoomAdmissionPorts {
  /** Main's own room snapshot (unprojected). */
  rooms(): readonly Pick<MatrixRoom, 'id' | 'membership' | 'companyChannel' | 'companyConversation'>[]
  /** A read of the channel directory that started after `since`, and is recent, lists this channel in this room. */
  channelListed(companyId: string, channelId: string, roomId: string, since: number): boolean
  /** The same for the conversation directory. */
  conversationListed(companyId: string, conversationId: string, roomId: string, since: number): boolean
  /** Reads both of this company's directories now and resolves when they answered (a failure admits nothing). */
  fence(companyId: string): Promise<CompanyAdmissionFence>
}

export function companyRoomAdmitted(
  ports: CompanyRoomAdmissionPorts,
  companyId: string,
  roomId: string,
  fence: CompanyAdmissionFence
): boolean {
  const room = ports.rooms().find(item => item.id === roomId)

  if (!room || room.membership !== 'join') {
    return false
  }

  if (room.companyChannel) {
    return room.companyChannel.companyId === companyId &&
      ports.channelListed(companyId, room.companyChannel.channelId, room.id, fence.channels)
  }

  const conversation = room.companyConversation

  // A group DM converted into a private channel keeps its room and its ID: the channel directory then lists it.
  return Boolean(conversation && conversation.companyId === companyId && (
    ports.conversationListed(companyId, conversation.conversationId, room.id, fence.conversations) ||
    ports.channelListed(companyId, conversation.conversationId, room.id, fence.channels)
  ))
}

export function admittedCompanyRoomIds(
  ports: CompanyRoomAdmissionPorts,
  companyId: string,
  roomIds: readonly string[],
  fence: CompanyAdmissionFence
): string[] {
  return roomIds.filter(roomId => companyRoomAdmitted(ports, companyId, roomId, fence))
}

/**
 * One bulk command under a fresh fence: the room list is narrowed before the homeserver is read. An older-mentions
 * answer carries room content, so it is narrowed again under a second fence taken after the homeserver answered:
 * the first fence's read may predate a withdrawal (or a reconnect) that happened while the page was being read.
 */
export async function runAdmittedCompanyCommand<T>(
  ports: CompanyRoomAdmissionPorts,
  input: { kind: string; companyId: string; roomIds: readonly string[] },
  run: (roomIds: string[]) => Promise<T>
): Promise<T | unknown> {
  const fence = await ports.fence(input.companyId)
  const result = await run(admittedCompanyRoomIds(ports, input.companyId, input.roomIds, fence))

  if (input.kind !== 'companyMentions') {
    return result
  }

  return admitCompanyMentionsPage(ports, input.companyId, result, await ports.fence(input.companyId))
}

function object(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** An older-mentions page, kept to rooms still admitted after the homeserver answered. */
export function admitCompanyMentionsPage(
  ports: CompanyRoomAdmissionPorts,
  companyId: string,
  page: unknown,
  fence: CompanyAdmissionFence
): unknown {
  if (!object(page) || !Array.isArray(page.items)) {
    return page
  }

  return {
    ...page,
    items: page.items.filter(item => object(item) && item.companyId === companyId &&
      typeof item.roomId === 'string' && companyRoomAdmitted(ports, companyId, item.roomId, fence))
  }
}

/**
 * Saved rows, from every company: a Team Space row keeps its name and text only while a fresh read of its own
 * company's directories admits its room. Otherwise it is returned as an unavailable pointer, which the person can
 * still remove.
 */
export async function admitSavedMessageRows(ports: CompanyRoomAdmissionPorts, rows: unknown): Promise<unknown> {
  if (!Array.isArray(rows)) {
    return rows
  }

  const companies = [...new Set(rows.flatMap(row =>
    object(row) && row.available === true && typeof row.companyId === 'string' ? [row.companyId] : []))]

  const fences = new Map(await Promise.all(companies.map(async companyId => [companyId, await ports.fence(companyId)] as const)))

  return rows.map(row => {
    if (!object(row) || row.available !== true) {
      return row
    }

    const fence = typeof row.companyId === 'string' ? fences.get(row.companyId) : undefined

    const admitted = fence !== undefined && typeof row.room_id === 'string' &&
      companyRoomAdmitted(ports, row.companyId as string, row.room_id, fence)

    return admitted ? row : { room_id: row.room_id, event_id: row.event_id, saved_at: row.saved_at, available: false }
  })
}
