import { atom } from 'nanostores'

import { isMatrixComposerSendTransactionId, type MatrixMessage } from '../../shared/matrix'

/**
 * Your message, on screen the moment you press Send: a pending placeholder in this window that
 * yields to the own row with the same identity — an ordinary send's own Matrix transaction
 * (`transactionId`), or the local turn / room event main names once it takes the words. Never
 * matched by words or time, and never "failed": a failed ordinary message is matrix-js-sdk's
 * pending event (NOT_SENT), with its one Retry (`resend`) and Discard (`discard`). Display only.
 */
export interface MatrixOutgoingEcho {
  id: string
  accountUserId: string
  roomId: string
  threadRootId?: string
  transactionId?: string
  /** Learned once main takes the words: the local turn or room event that stands in for it. */
  turnId?: string
  eventId?: string
  body: string
  createdAt: number
  /** The message this one answers: its quote shows at once, so nothing jumps when the real one lands. */
  replyTo?: string
  mentions?: MatrixMessage['mentions']
}

export type MatrixEchoPlace = Pick<MatrixOutgoingEcho, 'accountUserId' | 'roomId' | 'threadRootId'>

export const $outgoingEchoes = atom<readonly MatrixOutgoingEcho[]>([])

let sequence = 0

export function addOutgoingEcho(echo: Omit<MatrixOutgoingEcho, 'id' | 'createdAt'>, now = Date.now()): string {
  sequence += 1
  const id = `echo-${now.toString(36)}-${sequence}`
  $outgoingEchoes.set([...$outgoingEchoes.get(), { ...echo, id, createdAt: now }])

  return id
}

/** Main took the words: the echo now yields to that local turn or room event. */
export function settleOutgoingEcho(id: string, found: { turnId?: string; eventId?: string }) {
  $outgoingEchoes.set($outgoingEchoes.get().map(echo => (echo.id === id ? { ...echo, ...found } : echo)))
}

export function dropOutgoingEchoes(ids: readonly string[]) {
  const gone = new Set(ids)
  const current = $outgoingEchoes.get()
  const next = current.filter(echo => !gone.has(echo.id))

  if (next.length !== current.length) {
    $outgoingEchoes.set(next)
  }
}

/**
 * This place's echoes that no own row has taken over yet, as pending messages to draw after
 * `messages`. `gone` lists the echoes to drop: those an own row took over, and every echo of an
 * account other than the one signed in now.
 */
export function pendingOutgoingEchoes(
  messages: readonly MatrixMessage[],
  echoes: readonly MatrixOutgoingEcho[],
  place: MatrixEchoPlace
): { pending: MatrixMessage[]; gone: string[] } {
  const pending: MatrixMessage[] = []
  const gone: string[] = []

  for (const echo of echoes) {
    // Another account's echoes go (an account switch); none goes while no one is known yet.
    if (echo.accountUserId !== place.accountUserId) {
      if (place.accountUserId) {
        gone.push(echo.id)
      }

      continue
    }

    if (echo.roomId !== place.roomId || echo.threadRootId !== place.threadRootId) {
      continue
    }

    const taken = messages.some(
      message =>
        message.own &&
        ((echo.transactionId !== undefined && message.transactionId === echo.transactionId) ||
          (echo.turnId !== undefined && message.turn === echo.turnId) ||
          (echo.eventId !== undefined && message.id === echo.eventId))
    )

    if (taken) {
      gone.push(echo.id)

      continue
    }

    pending.push({
      id: echo.id,
      sender: echo.accountUserId,
      body: echo.body,
      timestamp: echo.createdAt,
      own: true,
      encrypted: true,
      decryptionFailed: false,
      pending: true,
      failed: false,
      attachment: false,
      ...(echo.replyTo ? { replyTo: echo.replyTo } : {}),
      ...(echo.mentions ? { mentions: echo.mentions } : {})
    })
  }

  return { pending, gone }
}

/**
 * The one identity your message keeps on screen from Send to the server's row, so the transcript
 * keeps the same DOM node through echo → SDK pending event (`~…`) → synced event (`$…`): the
 * composer's own transaction (`atum-m-…`) when it has one, else its local turn, else any other own
 * transaction. Render identity only: `message.id` stays the Matrix event ID for every command,
 * receipt, reply, selection and search. Nothing for other people's messages, or for a message with
 * neither (a reload from another device), which keeps its event ID.
 */
export function matrixMessageRenderKey(
  message: MatrixMessage,
  echoes: readonly MatrixOutgoingEcho[] = []
): string | undefined {
  if (!message.own) {
    return undefined
  }

  const echo = echoes.find(candidate => candidate.id === message.id)
  const transactionId = echo ? echo.transactionId : message.transactionId
  const turn = echo ? echo.turnId : message.turn

  if (transactionId && isMatrixComposerSendTransactionId(transactionId)) {
    return `txn:${transactionId}`
  }

  if (turn) {
    return `turn:${turn}`
  }

  return transactionId ? `txn:${transactionId}` : undefined
}
