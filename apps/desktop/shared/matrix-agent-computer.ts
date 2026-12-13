import type { MatrixAgentView, MatrixRoom, MatrixSnapshot } from './matrix'
import { isAssistantRoom, isManagedSignupRoom } from './matrix-assistant-room'
import { matrixWorkingLine } from './matrix-transient-lines'

export const MATRIX_AGENT_COMPUTER_IPC = {
  watch: 'matrix:agent-computer:watch',
  read: 'matrix:agent-computer:read',
  change: 'matrix:agent-computer:change',
  close: 'matrix:agent-computer:close'
} as const

/** Never a snapshot field, a terminal tab, or an input to terminal.read.respond. */
export type ComputerStage =
  | { state: 'waiting' | 'unsupported' | 'unavailable' | 'disconnected' }
  | { state: 'running'; command: string }
  | { state: 'complete'; command: string; output: string; exitCode: number | null; truncated: boolean }

export interface ComputerTarget {
  roomId: string
  agentPrincipal: string
  eventId: string
  threadId: string
}

export interface MatrixAgentComputerBridge {
  watch(id: string, target: ComputerTarget): Promise<boolean>
  read(id: string): Promise<ComputerStage>
  subscribe(id: string, change: (clear: boolean) => void): () => void
  close(id: string): void
}

export function computerRoom(room: MatrixRoom | undefined, ownerId: string | undefined, agent: MatrixAgentView): boolean {
  return Boolean(room?.assistant && room.agentPrincipal === agent.principal && !room.appBot && !room.appGroup &&
    !room.companyChannel && !room.companyConversation && isAssistantRoom(room, ownerId, agent.userId) &&
    (!room.managedSignupRoom || (agent.managedSignupRoomId === room.id && isManagedSignupRoom(room, ownerId, agent.userId))) &&
    room.participants?.some(member => member.userId === agent.userId && member.membership === 'join'))
}

const event = /^\$[^\s]{1,511}$/u

/** Recomputed from the selected native timeline on every read. Never fall back to an
 * earlier message while a new one is pending, unproven, or awaiting admission. */
export function computerTarget(snapshot: MatrixSnapshot, agent: MatrixAgentView): ComputerTarget | undefined {
  const { identity, roomId, messages } = snapshot
  if (!roomId || !identity || snapshot.state !== 'ready' || snapshot.historyFocused ||
      !computerRoom(snapshot.rooms.find(room => room.id === roomId), identity.userId, agent)) {return}

  const question = messages.findLast(message => message.own || message.sender === identity.userId)
  if (!question?.own || question.sender !== identity.userId || question.redacted || question.decryptionFailed ||
      question.pending || question.failed || question.notice || !event.test(question.id)) {return}

  const line = matrixWorkingLine(messages, new Set([agent.userId]), agent.userId)
  if (line && (line.company || (line.progress && 'trigger' in line.progress && line.progress.trigger) ||
      (line.replyTo && line.replyTo !== question.id))) {return}

  const threadId = question.threadRootId ?? question.flatThreadRootId ?? ''
  if ((question.inThread || question.thread || threadId) && !event.test(threadId)) {return}

  return { roomId, agentPrincipal: agent.principal, eventId: question.id, threadId }
}
