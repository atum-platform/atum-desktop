import { useEffect, useReducer, useRef } from 'react'

/** The longest the mic waits out an agent that has not begun (or resumed) its turn. A silent agent then
 * gives the mic back: the turn hold never sticks. */
export const MATRIX_COMPOSER_TURN_HOLD_MS = 12_000

interface Hold {
  since: number
  /** The waiting question has been seen still open; it closing (answered, failed, dismissed) ends the hold. */
  seen: boolean
}

/**
 * Whether the composer's voice-note mic stays out of the way across one agent turn.
 *
 * The footer reads three signals that do not overlap in time: `sending` clears when the server accepts the
 * message, the agent's typing (Stop) begins a moment later, and typing can lapse between deliveries mid-turn.
 * Read raw, the mic beside Send appears in each gap and vanishes again (owner 2026-12-14). This bridges those
 * gaps only: it holds from an accepted send to an agent until Stop takes Send's slot, and across a Stop that
 * drops while the question is still open. It lets go the moment the question is answered, failed or dismissed,
 * and never after more than `MATRIX_COMPOSER_TURN_HOLD_MS` without a live turn.
 */
export function useMatrixComposerTurnHold({
  agent,
  sentAt,
  live,
  awaiting
}: {
  /** The room is an agent's chat; a people chat has no turn to wait for. */
  agent: boolean
  /** When this composer's last send to the room was accepted (a new value arms the hold). */
  sentAt: number | null
  /** Stop (or the local run) holds Send's slot: the turn is visibly live. */
  live: boolean
  /** An owner question in this chat still waits on its answer. */
  awaiting: boolean
}): boolean {
  const hold = useRef<Hold | null>(null)
  const armed = useRef(sentAt)
  const wasLive = useRef(live)
  const [, wake] = useReducer((tick: number) => tick + 1, 0)
  const now = Date.now()

  if (!agent || live) {
    // Stop owns the slot (or there is no agent): nothing to bridge.
    hold.current = null
  } else if (sentAt !== null && sentAt !== armed.current) {
    hold.current = { since: sentAt, seen: awaiting }
  } else if (wasLive.current && awaiting) {
    // Stop let go while the question is still open (a typing lapse between deliveries): the turn is not over.
    hold.current = { since: now, seen: true }
  }

  armed.current = sentAt
  wasLive.current = live

  if (hold.current) {
    if (awaiting) {
      hold.current.seen = true
    } else if (hold.current.seen) {
      hold.current = null
    }
  }

  if (hold.current && now - hold.current.since >= MATRIX_COMPOSER_TURN_HOLD_MS) {
    hold.current = null
  }

  const until = hold.current ? hold.current.since + MATRIX_COMPOSER_TURN_HOLD_MS : null

  useEffect(() => {
    if (until === null) {
      return
    }

    const timer = window.setTimeout(wake, Math.max(0, until - Date.now()))

    return () => window.clearTimeout(timer)
  }, [until])

  return hold.current !== null
}
