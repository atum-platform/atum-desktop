import type { MatrixAgentView, MatrixRoom, MatrixSnapshot } from '../../shared/matrix'

/** The owner's agent whose own 1:1 chat this is; a group, a company room or an app chat has none. */
export function matrixAgentDeskAgent(
  snapshot: MatrixSnapshot,
  room: MatrixRoom | undefined
): MatrixAgentView | undefined {
  if (
    !room?.assistant ||
    !room.agentPrincipal ||
    room.companyChannel ||
    room.companyConversation ||
    room.companyPrivateCos ||
    room.companyPrivateCosClaim ||
    room.appBot
  ) {
    return undefined
  }

  return snapshot.agents?.find(agent => agent.principal === room.agentPrincipal)
}
