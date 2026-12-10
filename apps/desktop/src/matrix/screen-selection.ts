import { Codecs, persistentAtom } from '@/lib/persisted'

import type { MatrixRoom, MatrixSnapshot } from '../../shared/matrix'
import { teamSpacePresentation } from '../../shared/matrix-company-channel-room'
import { matrixNotesSelfCompanyId } from '../../shared/matrix-notes-self'

/**
 * Each screen keeps its own selection (REQ-DESKTOP-SHELL-POLISH-ISOLATION-01, owner 2026-12-10: "go to teamspace ->
 * open a chat -> switch back to Chats screen -> the teamspace chat is still open"). Matrix has one selected room for
 * the window; Chats remembers its last personal chat (last-chat.ts) and Team Space remembers its last room per
 * company here, so switching screens restores each one's own room and never shows the other's.
 */

type SelectionSnapshot = Pick<MatrixSnapshot, 'identity' | 'rooms'> & Partial<Pick<MatrixSnapshot, 'notesSelf'>>

/** Whether a room belongs to Team Space: a channel, a company conversation, a company bot DM, or a company's notes. */
export function matrixTeamSpaceSelection(
  room: MatrixRoom | null | undefined,
  snapshot: Partial<Pick<MatrixSnapshot, 'notesSelf'>>
): boolean {
  return teamSpacePresentation(room, snapshot)
}

/** The company a Team Space room belongs to, from its binding (or its notes scope); a display hint, never authority. */
export function matrixTeamSpaceRoomCompanyId(
  room: MatrixRoom | null | undefined,
  snapshot: Partial<Pick<MatrixSnapshot, 'notesSelf'>>
): string | undefined {
  return room
    ? room.companyChannel?.companyId ??
        room.companyConversation?.companyId ??
        room.companyPrivateCos?.companyId ??
        matrixNotesSelfCompanyId(snapshot.notesSelf, room.id)
    : undefined
}

/**
 * The last Team Space room each signed-in account had open, per company and across companies: room ids only, never
 * content. Keys are `account\ncompany` and `account` alone (the most recent company).
 */
export const $matrixLastTeamSpaceRoom = persistentAtom<Record<string, string>>(
  'atum.desktop.lastTeamSpaceRoom.v1',
  {},
  Codecs.stringRecord
)

const MAX_REMEMBERED = 64

export function rememberMatrixTeamSpaceRoom(account: string, companyId: string | undefined, roomId: string): void {
  const current = $matrixLastTeamSpaceRoom.get()
  const keys = companyId ? [`${account}\n${companyId}`, account] : [account]

  if (keys.every(key => current[key] === roomId)) {
    return
  }

  // Newest last; the oldest fall off so the record stays small.
  const rest = Object.entries(current).filter(([key]) => !keys.includes(key))
  const next = [...rest, ...keys.map(key => [key, roomId] as const)].slice(-MAX_REMEMBERED)

  $matrixLastTeamSpaceRoom.set(Object.fromEntries(next))
}

/**
 * The Team Space room to restore: the account's last one in `companyId` (the company on screen), else its last one
 * anywhere, while it is still a joined Team Space room (of that company, when one is named). Undefined leaves Team
 * Space on its own home.
 */
export function matrixTeamSpaceRoomToOpen(snapshot: SelectionSnapshot, companyId?: string): string | undefined {
  const account = snapshot.identity?.userId

  if (!account) {
    return undefined
  }

  const remembered = $matrixLastTeamSpaceRoom.get()

  for (const key of companyId ? [`${account}\n${companyId}`, account] : [account]) {
    const room = snapshot.rooms.find(each => each.id === remembered[key] && each.membership === 'join')

    if (
      room &&
      matrixTeamSpaceSelection(room, snapshot) &&
      (!companyId || matrixTeamSpaceRoomCompanyId(room, snapshot) === companyId)
    ) {
      return room.id
    }
  }

  return undefined
}
