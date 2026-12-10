import { Codecs, persistentAtom } from '@/lib/persisted'

import type { MatrixRoom, MatrixSnapshot } from '../../shared/matrix'
import { isAssistantRoom } from '../../shared/matrix-assistant-room'
import { teamSpacePresentation } from '../../shared/matrix-company-channel-room'
import { matrixManagedFirstRunRoom } from '../../shared/matrix-first-run-place'

import { agentRoomId, primaryAgent } from './room-agent'
import { sortConversations } from './room-navigation'

/**
 * The last personal Chat each signed-in account had open, by Matrix user id: room ids only, never
 * transcript content. It survives a relaunch, so Chat opens where the person left it.
 */
export const $matrixLastChatByAccount = persistentAtom<Record<string, string>>(
  'atum.desktop.lastChatByAccount.v1',
  {},
  Codecs.stringRecord
)

export function rememberMatrixLastChat(account: string, roomId: string): void {
  const current = $matrixLastChatByAccount.get()

  if (current[account] !== roomId) {
    $matrixLastChatByAccount.set({ ...current, [account]: roomId })
  }
}

/** A room that is Chat's to show: never Team Space's, a company's "You" notes included (screen-selection.ts). */
function personalRoom(room: MatrixRoom, snapshot: Partial<Pick<MatrixSnapshot, 'notesSelf'>>): boolean {
  return !teamSpacePresentation(room, snapshot)
}

function homeRoom(
  snapshot: Pick<MatrixSnapshot, 'rooms'> & Partial<Pick<MatrixSnapshot, 'notesSelf'>>,
  roomId: string | undefined
): MatrixRoom | undefined {
  return roomId
    ? snapshot.rooms.find(room => room.id === roomId && room.membership === 'join' && personalRoom(room, snapshot))
    : undefined
}

/**
 * The account's last Chat, while it is still a joined personal conversation. A former assistant's
 * chat (read-only history once its enrollment was replaced) is not one to land in.
 */
export function matrixRememberedChat(
  snapshot: Pick<MatrixSnapshot, 'agents' | 'assistant' | 'identity' | 'rooms'> & Partial<Pick<MatrixSnapshot, 'notesSelf'>>
): string | undefined {
  const account = snapshot.identity?.userId
  const room = account ? homeRoom(snapshot, $matrixLastChatByAccount.get()[account]) : undefined

  const formerAssistant =
    room?.assistant &&
    !isAssistantRoom(room, account, snapshot.assistant?.userId) &&
    !snapshot.agents?.some(agent => agent.principal === room.agentPrincipal)

  return formerAssistant ? undefined : room?.id
}

/**
 * The conversation Chat shows when nothing is selected. A managed first launch waits for its
 * welcome room (null while pending). Otherwise use the last joined Chat, then the primary agent's
 * conversation. With `anyConversation` (the person pressed Chats)
 * and no agent at all, once the roster is known, the most recent personal conversation. A launch
 * leaves that choice to the person.
 */
export function matrixChatRoomToOpen(
  snapshot: MatrixSnapshot,
  { anyConversation = false }: { anyConversation?: boolean } = {}
): string | null | undefined {
  const account = snapshot.identity?.userId

  if (!account) {
    return undefined
  }

  if (!anyConversation) {
    const managedRoom = matrixManagedFirstRunRoom(snapshot)

    if (managedRoom !== undefined) {
      return managedRoom
    }

    if (snapshot.agentRoster?.state === 'loading' && snapshot.firstRunMarker !== 'answered' &&
        snapshot.firstRunWelcome !== 'done' && snapshot.firstRunWelcome !== 'dismissed') {
      return null
    }
  }

  const remembered = matrixRememberedChat(snapshot)

  if (remembered) {
    return remembered
  }

  const primary = primaryAgent(snapshot)
  const primaryRoom = primary ? homeRoom(snapshot, agentRoomId(snapshot, primary.principal)) : undefined

  if (primaryRoom) {
    return primaryRoom.id
  }

  const homeRooms = snapshot.rooms.filter(room => personalRoom(room, snapshot))
  const assistantRoom = homeRooms.find(room => isAssistantRoom(room, account, snapshot.assistant?.userId))

  if (assistantRoom) {
    return assistantRoom.id
  }

  // An unavailable platform default is not permission to enter another agent's history.
  return anyConversation && !snapshot.assistant && !primary && snapshot.agentRoster?.state !== 'loading'
    ? sortConversations(homeRooms)[0]?.id
    : undefined
}
