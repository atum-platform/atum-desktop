import { useLayoutEffect, useReducer, useRef } from 'react'

import type { MatrixMessage } from '../../shared/matrix'

import { matrixCloudStopSettled } from './cloud-stop'
import { matrixAgentReplyKind } from './no-reply-predicate'

/** Longest gap to bridge before an agent begins or resumes its turn. */
export const MATRIX_COMPOSER_TURN_HOLD_MS = 12_000

export interface MatrixComposerSend {
  agent: string
  eventId: string
  at: number
}

/** A question can arrive with its answer, even before the send promise resolves. Look for the
 * accepted event itself, since an older question may close before this one even syncs. */
function closed(sent: MatrixComposerSend, messages: readonly MatrixMessage[], dismissed: readonly string[]): boolean {
  const { agent, eventId } = sent
  if (dismissed.includes(eventId) || matrixCloudStopSettled(messages, agent, eventId)) {
    return true
  }

  const index = messages.findLastIndex(message => message.own && message.id === eventId)
  const question = messages[index]
  if (question?.failed || question?.redacted) {
    return true
  }

  // A direct reply can beat the local echo. An unaddressed answer needs timeline order.
  return messages.some((message, position) => {
    if (message.sender !== agent) {
      return false
    }

    const kind = matrixAgentReplyKind(message)
    if (!kind) {
      return false
    }

    if (message.replyTo) {
      return message.replyTo === eventId
    }

    return kind === 'notice' ? Boolean(question?.turn && message.turn === question.turn) : index >= 0 && position > index
  })
}

interface Bridge {
  agent?: string
  live: boolean
  sent: MatrixComposerSend | null
  /** Keep tracking a locally accepted event across Stop, including before its echo. */
  question: MatrixComposerSend | null
  until: number | null
}

/** Bridge Send → Stop and lapses of Stop without ever extending Stop itself. Only committed
 * renders consume a send or a live transition. The keyed composer owns the single deadline. */
export function useMatrixComposerTurnHold({
  agent, sent, live, awaiting, messages, dismissedEvents
}: {
  agent?: string
  sent: MatrixComposerSend | null
  live: boolean
  awaiting: boolean
  messages: readonly MatrixMessage[]
  dismissedEvents: readonly string[]
}): boolean {
  const previous = useRef<Bridge>({ agent, live, sent: null, question: null, until: null })
  const [tick, wake] = useReducer((current: number) => current + 1, 0)
  const prior = previous.current
  const accepted = sent && sent !== prior.sent && sent.agent === agent ? sent : null
  const sameAgent = agent && agent === prior.agent
  let question = accepted ?? (sameAgent ? prior.question : null)
  let until = sameAgent ? prior.until : null
  const now = Date.now()

  if (question && closed(question, messages, dismissedEvents)) {
    question = null
    until = null
  } else if (!agent || live || (!question && !awaiting)) {
    until = null
  } else if (accepted || (sameAgent && prior.live)) {
    until = (accepted?.at ?? now) + MATRIX_COMPOSER_TURN_HOLD_MS
  }

  if (until !== null && until <= now) {
    until = null
    question = null
  }

  useLayoutEffect(() => {
    previous.current = { agent, live, sent, question, until }
  })

  useLayoutEffect(() => {
    if (until === null) {
      return
    }

    const timer = window.setTimeout(wake, Math.max(0, until - Date.now()))

    return () => window.clearTimeout(timer)
  }, [until, tick]) // Recheck the remaining delay if the timer fired before the wall-clock deadline.

  return until !== null
}
