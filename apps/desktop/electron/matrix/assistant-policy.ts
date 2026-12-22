import { AGENT_ONE_CONVERSATION } from '../../shared/agent-conversation/enabled'
import type { MatrixCommand, MatrixIdentity, MatrixRoom, MatrixSdkCommand } from '../../shared/matrix'
import {
  companyPrivateCosMarked,
  isAgentCreatedAssistantInvitation,
  isAssistantRoom,
  isManagedSignupRoom,
  MATRIX_ASSISTANT_ROOM_TYPE,
  withoutPersonalAgent
} from '../../shared/matrix-assistant-room'
import { MATRIX_GROUP_AGENT_LIMIT } from '../../shared/matrix-group-room'
import { resolveProjectedConversation } from '../../src/matrix/conversation-marker'

export interface AssistantInviteProjection {
  agentId: string
  hiddenRoomId: string
  mainRoomId?: string
}

type RosterAgent = { principal: string; userId: string; managedSignupRoomId?: string | null }

/**
 * Reader identity is enrollment metadata, not the liveness of its SDK process. Each of the
 * owner's private rooms with one of their agents names that agent (display only).
 *
 * `assistant` marks the default assistant's own chats: the private room type, or an older
 * private chat made before that type (a direct room of just the owner and the assistant). A
 * group the assistant is a member of is a group: marking it would drop it from the groups
 * list and give it the assistant's composer. A company's private Chief of Staff room shares the
 * room type but is the company's (its marker wins): never marked, never given a personal agent.
 */
export function assistantRooms(
  rooms: MatrixRoom[],
  assistant?: MatrixIdentity,
  agents: readonly RosterAgent[] = [],
  ownerId?: string
): MatrixRoom[] {
  const agentIds = new Set([
    ...agents.map(agent => agent.userId),
    ...(assistant?.userId ? [assistant.userId] : [])
  ])

  const visibleRooms = AGENT_ONE_CONVERSATION
    ? rooms.filter(
        room => ![...agentIds].some(agentId => isAgentCreatedAssistantInvitation(room, ownerId, agentId))
      )
    : rooms

  return visibleRooms.map(room => {
    if (companyPrivateCosMarked(room)) {
      return { ...withoutPersonalAgent(room), assistant: false }
    }

    const agent = agents.find(each =>
      isAssistantRoom(room, ownerId, each.userId) ||
      (each.managedSignupRoomId === room.id && isManagedSignupRoom(room, ownerId, each.userId))
    )
    if (agent && agent.managedSignupRoomId === room.id && room.roomType === undefined) {
      return { ...room, assistant: true, agentPrincipal: agent.principal, managedSignupRoom: true, plainAgent: true, canInvite: false }
    }
    const participants = (room.participants ?? []).filter(member => ['join', 'invite'].includes(member.membership))

    return {
      ...room,
      assistant:
        (room.roomType === MATRIX_ASSISTANT_ROOM_TYPE && room.membership === 'join') ||
        Boolean(
          assistant &&
          !room.roomType &&
          room.direct &&
          participants.length === 2 &&
          participants.some(member => member.userId === assistant.userId)
        ),
      ...(agent ? { agentPrincipal: agent.principal } : {})
    }
  })
}

/** Count only known agent invitations that coexist with a joined room for the same pair. */
export function assistantInviteCoexistences(
  rooms: readonly MatrixRoom[],
  projected: readonly MatrixRoom[],
  agents: ReadonlyArray<{ principal: string; userId: string }>,
  ownerId?: string
): number {
  return agents.filter(
    agent =>
      rooms.some(room => isAgentCreatedAssistantInvitation(room, ownerId, agent.userId)) &&
      projected.some(room => isAssistantRoom(room, ownerId, agent.userId))
  ).length
}

/**
 * A selected controller invitation stays out of the renderer and names the joined conversation
 * main should select instead. The SDK selection is changed by main; this helper never fabricates
 * the joined room's messages under the invitation's selection.
 */
export function projectAssistantRooms(
  rooms: MatrixRoom[],
  selectedRoomId: string | null,
  assistant?: MatrixIdentity,
  agents: readonly RosterAgent[] = [],
  ownerId?: string
): { rooms: MatrixRoom[]; roomId: string | null; hiddenInvite?: AssistantInviteProjection } {
  const projected = assistantRooms(rooms, assistant, agents, ownerId)

  if (!selectedRoomId || projected.some(room => room.id === selectedRoomId)) {
    return { rooms: projected, roomId: selectedRoomId }
  }

  const hidden = rooms.find(room => room.id === selectedRoomId)
  const agent = agents.find(each => Boolean(hidden && isAgentCreatedAssistantInvitation(hidden, ownerId, each.userId)))

  if (!agent) {
    return { rooms: projected, roomId: selectedRoomId }
  }

  const joined = projected.filter(room => isAssistantRoom(room, ownerId, agent.userId))
  const mainRoomId =
    resolveProjectedConversation(joined, ownerId, agent.userId).main ??
    [...joined].sort((left, right) => (right.lastActiveAt ?? 0) - (left.lastActiveAt ?? 0) || left.id.localeCompare(right.id))[0]
      ?.id

  return {
    rooms: projected,
    roomId: null,
    hiddenInvite: {
      agentId: agent.userId,
      hiddenRoomId: selectedRoomId,
      ...(mainRoomId ? { mainRoomId } : {})
    }
  }
}

/** Placed/pending-trust agents are cloud-owned before the roster says `answering: cloud`. */
export function assistantInviteAdoptionEnabled(input: { cloud: boolean; cloudOnly: boolean }): boolean {
  return input.cloud || input.cloudOnly
}

/**
 * What a command from the owner's window becomes on the owner's SDK. The owner's own
 * assistants (`agentId`, the default one, and `enrolledAgentIds`) are never invited as people:
 *
 * - a direct room with one of them is its private room (`createAssistant`);
 * - a group with some of them, at most MATRIX_GROUP_AGENT_LIMIT, is `createGroup`, and main
 *   then has each one join (owner-only by construction: this is the owner's own window, and
 *   only their enrolled assistants are recognised);
 * - inviting one of them to a group is `inviteAgent`, which the SDK checks is an ordinary
 *   group with room for another assistant;
 * - inviting anyone else is `inviteHuman`, which refuses their private rooms and any room
 *   that would show a newcomer an assistant's earlier transcript.
 */
export function assistantCommand(
  command: MatrixCommand,
  agentId?: string,
  domainOperation = false,
  enrolledAgentIds: readonly string[] = [],
  cloudAgentIds: readonly string[] = []
): MatrixSdkCommand {
  const agents = [...new Set([agentId, ...enrolledAgentIds].filter((id): id is string => Boolean(id)))]
  const own = (id: string) => agents.includes(id)

  if (command.kind === 'create' && command.invite.some(own)) {
    if (domainOperation) {
      throw new Error('matrix_not_ready')
    }

    if (command.direct) {
      if (command.invite.length !== 1) {
        throw new Error('matrix_private_assistant_room_required')
      }

      return {
        ...command,
        kind: 'createAssistant',
        direct: true,
        ...(AGENT_ONE_CONVERSATION && cloudAgentIds.includes(command.invite[0]!) ? { adoptAgentInvite: true } : {})
      }
    }

    const members = [...new Set(command.invite.filter(own))]

    if (members.length > MATRIX_GROUP_AGENT_LIMIT) {
      throw new Error('matrix_group_agents_full')
    }

    return { kind: 'createGroup', name: command.name, invite: command.invite.filter(id => !own(id)), agents: members }
  }

  if (command.kind === 'invite' && own(command.userId)) {
    if (domainOperation) {
      throw new Error('matrix_not_ready')
    }

    return { kind: 'inviteAgent', roomId: command.roomId, userId: command.userId, agentIds: agents }
  }

  // The marker survives enrollment removal; the invitation check must too.
  return command.kind === 'invite' ? { ...command, kind: 'inviteHuman', agentId, agentIds: agents } : command
}

export function assistantBlocked(input: {
  operation: boolean
  domainOperation: boolean
  invocation: boolean
  closing: boolean
  ready: boolean
  agentReady: boolean
  listening: boolean
  fromListener?: boolean
}) {
  return (
    input.operation ||
    input.domainOperation ||
    input.invocation ||
    input.closing ||
    !input.ready ||
    !input.agentReady ||
    (input.listening && !input.fromListener)
  )
}

/**
 * Lazy members (M-C2): whether a room still loading its members could yet be this pair's private
 * chat. What is already loaded is evidence: anyone else joined or invited, or the assistant
 * having left, proves it is not, at once. Otherwise only the unloaded remainder is unknown, and
 * every other property must still hold, judged as if the loaded owner and assistant were all.
 */
function partialRoomMayBePrivate(room: MatrixRoom, ownerId: string, agentId: string): boolean {
  const loaded = room.participants ?? []
  const present = (membership: string) => membership === 'join' || membership === 'invite'

  if (
    loaded.some(member => present(member.membership) && member.userId !== ownerId && member.userId !== agentId) ||
    // The assistant explicitly left or was banned (assistant rooms drop it from `participants`).
    room.departedMembers?.includes(agentId)
  ) {
    return false
  }

  const membership = (userId: string) => loaded.find(member => member.userId === userId)?.membership ?? 'join'

  return isAssistantRoom(
    {
      ...room,
      membersPartial: undefined,
      participants: [
        { userId: ownerId, membership: membership(ownerId) },
        { userId: agentId, membership: membership(agentId) }
      ]
    },
    ownerId,
    agentId
  )
}

export function assistantRoomInvalidated(
  rooms: MatrixRoom[],
  roomId: string | undefined,
  ownerId: string,
  agentId?: string
) {
  return Boolean(
    roomId &&
      agentId &&
      // A room still loading its members is unknown, not changed, unless what is loaded already
      // disproves it. Someone who joins arrives through sync as a member event, so a running turn
      // still ends on them.
      !rooms.some(
        room =>
          room.id === roomId &&
          (room.membersPartial === true
            ? partialRoomMayBePrivate(room, ownerId, agentId)
            : isAssistantRoom(room, ownerId, agentId))
      )
  )
}
