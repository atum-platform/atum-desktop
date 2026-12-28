import type { MatrixRoom, MatrixSnapshot } from '../../shared/matrix'

import { personalChatActions } from './roster-model'

/**
 * Which side panel a chat's header toggle opens. A chat with people (a one-to-one chat with a
 * person, or a personal group) gets the conversation info panel: who they are, what was shared,
 * what you can do to the chat. Assistant, agent, app, Team Space and typed rooms are not personal
 * chats here and keep the workbench.
 */
export type MatrixConversationInfo = { kind: 'person'; userId?: string } | { kind: 'group' }

export function matrixConversationInfo(
  room: MatrixRoom | undefined,
  snapshot: MatrixSnapshot
): MatrixConversationInfo | null {
  if (!room) {
    return null
  }

  const actions = personalChatActions(room, snapshot)

  if (actions.end === 'delete') {
    return { kind: 'person', ...(actions.person ? { userId: actions.person } : {}) }
  }

  return actions.end === 'leave' ? { kind: 'group' } : null
}

interface RoomSharedLifecycleHandlers {
  reconcile(previous: MatrixSnapshot, next: MatrixSnapshot): void
  forget(): void
}

let registeredHandlers: RoomSharedLifecycleHandlers | null = null

/** Registered lazily by `person-info-model.ts` once loaded so eager startup has zero dependency on it. */
export function registerMatrixRoomSharedLifecycle(handlers: RoomSharedLifecycleHandlers): void {
  registeredHandlers = handlers
}

export function reconcileMatrixRoomSharedIfLoaded(previous: MatrixSnapshot, next: MatrixSnapshot): void {
  registeredHandlers?.reconcile(previous, next)
}

export function forgetMatrixRoomSharedIfLoaded(): void {
  registeredHandlers?.forget()
}
