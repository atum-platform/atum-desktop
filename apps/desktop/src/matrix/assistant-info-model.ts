import { rosterConversationRoom } from '../../shared/agent-conversation'
import type { MatrixRoom, MatrixSnapshot } from '../../shared/matrix'
import { isAssistantRoom } from '../../shared/matrix-assistant-room'

import { matrixAgentDeskAgent } from './agent-desk-predicate'
import { resolveProjectedConversation } from './conversation-marker'

/**
 * The chat an assistant's card opens beside (one card place, owner 2026-11-26), resolved exactly as
 * the roster opens that assistant (app.tsx `openAssistant`): its marked main conversation first, else
 * the open chat when it is one of its 1:1s, else its latest. Only a chat whose panel shows this agent
 * (`matrixAgentDeskAgent`, what the window's panel reads) counts, so a request always has a panel to open.
 * None (it has no such chat yet): the sheet.
 */
export function matrixAssistantPanelRoom(
  snapshot: Pick<MatrixSnapshot, 'agents' | 'identity' | 'roomId' | 'rooms'>,
  principal: string
): MatrixRoom | undefined {
  const ownerId = snapshot.identity?.userId
  const agentId = snapshot.agents?.find(each => each.principal === principal)?.userId

  if (!ownerId || !agentId) {
    return undefined
  }

  const rooms = snapshot.rooms.filter(
    room =>
      isAssistantRoom(room, ownerId, agentId) && matrixAgentDeskAgent(snapshot as MatrixSnapshot, room)?.principal === principal
  )

  return rosterConversationRoom(rooms, snapshot.roomId, resolveProjectedConversation(rooms, ownerId, agentId).main)
}
