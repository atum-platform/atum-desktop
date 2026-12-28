import { atom } from 'nanostores'

import type { MatrixMessage, MatrixThread } from '../../shared/matrix'

export interface MatrixHistoryReveal {
  roomId: string
  eventId: string
  /** `unread`: a Mark as Unread return point older than the loaded window; it gives up quietly. */
  owner?: 'company' | 'pinned' | 'roster' | 'unread'
  threadRootId?: string
  accountKey?: string
}

/** Search lives in the header; the distant transcript owns how much DOM to reveal. */
export const $matrixHistoryReveal = atom<MatrixHistoryReveal | null>(null)

export function revealMatrixHistoryMessage(
  roomId: string,
  eventId: string,
  owner: 'chat' | 'company' | 'pinned' | 'roster' | 'unread' = 'chat',
  threadRootId?: string,
  accountKey?: string
): void {
  $matrixHistoryReveal.set({
    roomId,
    eventId,
    ...(owner === 'chat' ? {} : { owner }),
    ...(threadRootId ? { threadRootId } : {}),
    ...(accountKey ? { accountKey } : {})
  })
}

export function clearMatrixHistoryReveal(
  roomId?: string,
  owner: 'chat' | 'company' | 'pinned' | 'roster' = 'chat'
): void {
  const current = $matrixHistoryReveal.get()
  if ((!roomId || current?.roomId === roomId) && (current?.owner ?? 'chat') === owner) {
    $matrixHistoryReveal.set(null)
  }
}

/** Retire only the request an async reveal attempt actually consumed. */
export function clearExactMatrixHistoryReveal(reveal: MatrixHistoryReveal): void {
  if ($matrixHistoryReveal.get() === reveal) {
    $matrixHistoryReveal.set(null)
  }
}

/** Whether a company deep link is present in the exact transcript it belongs to. */
export function companyHistoryRevealProjected(
  reveal: MatrixHistoryReveal,
  messages: readonly MatrixMessage[],
  threads: readonly MatrixThread[] = []
): boolean {
  if (!reveal.threadRootId) {
    return messages.some(message => message.id === reveal.eventId)
  }

  const thread = threads.find(candidate => candidate.root.id === reveal.threadRootId)

  return Boolean(
    thread && (thread.root.id === reveal.eventId || thread.replies.some(message => message.id === reveal.eventId))
  )
}
