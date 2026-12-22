import { isMatrixComposerSendTransactionId, type MatrixMessage, type MatrixRoom } from '../../shared/matrix'

import { matrixNewDay } from './message-time'

/** Messages from one sender within this long of each other read as one run. */
export const MESSAGE_RUN_MS = 5 * 60_000

/** Preserve user-visible identity, state and recovery behavior across connection changes. */
export function matrixRunBreak(
  previous: Pick<MatrixMessage, 'sender' | 'timestamp'> | undefined,
  next: Pick<MatrixMessage, 'id' | 'sender' | 'timestamp'>,
  firstUnreadId?: string
): boolean {
  return (
    !previous ||
    previous.sender !== next.sender ||
    next.timestamp - previous.timestamp > MESSAGE_RUN_MS ||
    matrixNewDay(previous.timestamp, next.timestamp) ||
    next.id === firstUnreadId
  )
}

/** Preserve user-visible identity, state and recovery behavior across connection changes. */
export function matrixRoomShowsSenders(room: Pick<MatrixRoom, 'appBot' | 'assistant' | 'direct'>): boolean {
  return !room.assistant && !room.direct && !room.appBot
}

/**
 * Stable render identity for an own message across its native Matrix SDK pending event (`~…`)
 * and confirmed server event (`$…`), or across a local turn (`local-q-…`) and its synced event:
 * the composer's own transaction (`atum-m-…`) when present, else its turn ID, else any own
 * transaction ID. Render identity only: `message.id` remains the Matrix event ID for commands,
 * receipts, replies, selection, and search.
 */
export function matrixMessageRenderKey(message: MatrixMessage): string | undefined {
  if (!message.own) {
    return undefined
  }

  if (message.transactionId && isMatrixComposerSendTransactionId(message.transactionId)) {
    return `txn:${message.transactionId}`
  }

  if (message.turn) {
    return `turn:${message.turn}`
  }

  return message.transactionId ? `txn:${message.transactionId}` : undefined
}
