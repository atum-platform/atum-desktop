import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { MatrixMessage, MatrixRoom, MatrixSnapshot } from '../../shared/matrix'

import { cloudRoomAgent } from './cloud-status'
import {
  executeMatrixStop,
  matrixCloudStopProgressLine,
  matrixCloudStopScheduled,
  matrixCloudStopSettled,
  matrixCloudStopTarget,
  matrixShowCloudStop,
  type MatrixStopResult,
  type MatrixStopRoute,
  matrixStopRoute
} from './cloud-stop'
import { matrixUnansweredOwnerMessage } from './no-reply-predicate'

export interface MatrixCloudStop {
  /** The question the running cloud turn answers: Stop names it. Absent while nothing runs. */
  target?: string
  /** Stop is offered: a named turn, or a Hermes agent still working. */
  shown: boolean
  route: MatrixStopRoute
  /** Stop can be pressed now: a path exists and no press is in flight or settled. An unconfirmed
   * ("Stopping…") press can be sent again: the host's `stop_requested` is retryable (M-G3). */
  ready: boolean
  /** This target already has a Stop in flight or settled. */
  requested: boolean
  stopping: boolean
  stopped: boolean
  /** The route refused or could not be reached: the chat says so once. */
  refused: boolean
  /** Owner question events already released by Stop in this room, so stale banners stay quiet. */
  dismissedEvents: readonly string[]
  /** The composer's question is still open. A settled line ends the mic hold, not the no-reply banner. */
  awaiting: boolean
  stop(): void
}

interface StopAttempt {
  key: string
  roomId: string
  scheduled: boolean
  eventId?: string
  knownOwnEvents: ReadonlySet<string>
  knownTurnIds: ReadonlySet<string>
}

interface StopStatus extends StopAttempt {
  /** `unconfirmed`: a `stopping` press whose typing lapsed. Retryable and quiet, still awaiting S2's settled line. */
  result: MatrixStopResult | 'sending' | 'refused' | 'unconfirmed'
  released?: boolean
}

/** A press whose turn ended while still unconfirmed has settled; it no longer says "Stopping…". */
const settle = (result: StopStatus['result']) => (result === 'stopping' || result === 'unconfirmed' ? 'settled' : result)

/** The composer and agent desk share the exact-source cloud Stop path. */
export function useMatrixCloudStop({
  messages,
  room,
  snapshot,
  working
}: {
  messages: readonly MatrixMessage[]
  /** Absent while no chat is open: then nothing runs and Stop is never offered. */
  room: MatrixRoom | undefined
  snapshot: MatrixSnapshot
  /** The agent is typing or a turn of this room is still being answered. */
  working: boolean
}): MatrixCloudStop {
  const [status, setStatus] = useState<StopStatus | null>(null)
  const [dismissed, setDismissed] = useState<readonly string[]>([])
  const inFlight = useRef<StopAttempt | null>(null)
  const cloudAssistant = Boolean(room && cloudRoomAgent(snapshot, room))
  const roomAgent = room ? snapshot.agents?.find(agent => agent.principal === room.agentPrincipal) : undefined

  const dismissEvent = useCallback((eventId: string) => {
    setDismissed(current => (current.includes(eventId) ? current : [...current, eventId]))
  }, [])

  useEffect(() => {
    inFlight.current = null
    setStatus(null)
    setDismissed([])
  }, [room?.id, roomAgent?.principal, snapshot.identity?.userId])

  const scheduled = roomAgent?.runtime === 'hermes' ? matrixCloudStopScheduled(messages, roomAgent.userId) : undefined
  const progressAgentId = roomAgent?.userId ?? (room?.assistant ? snapshot.assistant?.userId : undefined)
  const progressLine = matrixCloudStopProgressLine(messages, progressAgentId)
  const progressTarget = progressLine?.replyTo?.startsWith('$') ? progressLine.replyTo : undefined

  const localCloudHandoffs = (snapshot.localTurns ?? []).filter(
    turn =>
      turn.roomId === room?.id &&
      turn.route === 'cloud' &&
      turn.state === 'handed_off' &&
      !turn.answer &&
      turn.notice !== 'home_quiet'
  )
  const hasOtherLocalWorking = Boolean(
    snapshot.localTurns?.some(
      turn =>
        turn.roomId === room?.id &&
        (turn.state === 'waiting' ||
          turn.state === 'running' ||
          (turn.state === 'handed_off' && turn.route !== 'cloud')) &&
        !turn.answer &&
        turn.notice !== 'home_quiet'
    )
  )
  const hasOnlyLocalCloudHandoff =
    Boolean(room) &&
    !scheduled &&
    !(roomAgent?.userId && snapshot.typing?.includes(roomAgent.userId)) &&
    !(room?.assistant && snapshot.assistant?.userId && snapshot.typing?.includes(snapshot.assistant.userId)) &&
    !(snapshot.hermesActivity?.roomId === room?.id && snapshot.hermesActivity?.state === 'running') &&
    !hasOtherLocalWorking &&
    localCloudHandoffs.length > 0

  const baseLiveWorking = (working && !hasOnlyLocalCloudHandoff) || Boolean(scheduled)
  const isTurnLive = useCallback(
    (eventId?: string) =>
      baseLiveWorking || Boolean(progressLine && (!progressTarget || !eventId || progressTarget === eventId)),
    [baseLiveWorking, progressLine, progressTarget]
  )

  // Async Stop handlers read whether the addressed turn is still working when they complete,
  // not when Stop was pressed.
  const isTurnLiveRef = useRef(isTurnLive)

  useEffect(() => {
    isTurnLiveRef.current = isTurnLive
  }, [isTurnLive])

  // A stopped or refused press is released once its turn stops working. An unconfirmed one needs the
  // turn's own end, S2's settled `io.atum.progress`: a lapsed typing signal only drops "Stopping…" and
  // keeps Stop retryable on the same turn, and the press still settles if that line lands on a later
  // update (typing can drop before S2's settled reply). No client timer guesses at either.
  useEffect(() => {
    if (!status || status.roomId !== room?.id || status.scheduled || status.released) {
      return
    }

    if (status.result === 'sending' || isTurnLive(status.eventId)) {
      return
    }

    const unconfirmed = status.result === 'stopping' || status.result === 'unconfirmed'

    if (unconfirmed && !matrixCloudStopSettled(messages, progressAgentId, status.eventId)) {
      if (status.result === 'stopping') {
        setStatus(current => (current === status ? { ...current, result: 'unconfirmed' } : current))
      }

      return
    }

    if (status.eventId) {
      dismissEvent(status.eventId)
    }

    setStatus(current => (current === status ? { ...current, result: settle(current.result), released: true } : current))
  }, [dismissEvent, isTurnLive, messages, progressAgentId, room?.id, status])

  const hasNewerOwnMessage = Boolean(
    status &&
      status.roomId === room?.id &&
      (messages.some(
        message =>
          message.own &&
          !message.pending &&
          !message.failed &&
          !message.redacted &&
          !message.notice &&
          !status.knownOwnEvents.has(message.id)
      ) ||
        snapshot.localTurns?.some(turn => turn.roomId === room?.id && !status.knownTurnIds.has(turn.turnId)))
  )
  const statusTerminal = Boolean(
    status && (status.result === 'stopped' || status.result === 'settled' || status.result === 'refused')
  )

  useEffect(() => {
    if (!status || !hasNewerOwnMessage || !statusTerminal) {
      return
    }

    if ((status.released || status.result === 'stopped') && !status.scheduled && status.eventId) {
      dismissEvent(status.eventId)
    }

    setStatus(current => (current === status ? null : current))
  }, [dismissEvent, hasNewerOwnMessage, status, statusTerminal])

  const activeStatus = status && !(hasNewerOwnMessage && statusTerminal) ? status : null
  const dismissedEvents = dismissed

  const ignoredEvents = useMemo(
    () => (dismissedEvents.length ? new Set(dismissedEvents) : undefined),
    [dismissedEvents]
  )

  const activeProgressLine =
    progressLine && (!progressTarget || !ignoredEvents?.has(progressTarget)) ? progressLine : undefined
  const hasUndismissedLocalCloudHandoff = localCloudHandoffs.some(turn => {
    const question = messages.findLast(each => each.own && each.turn === turn.turnId)
    const eventId = question?.id.startsWith('$')
      ? question.id
      : messages === snapshot.messages
        ? turn.questionEventId
        : undefined

    return !eventId || !ignoredEvents?.has(eventId)
  })
  const showWorking =
    baseLiveWorking || Boolean(activeProgressLine) || (hasOnlyLocalCloudHandoff && hasUndismissedLocalCloudHandoff)

  const unanswered = cloudAssistant
    ? matrixUnansweredOwnerMessage(
        messages,
        new Set(
          [snapshot.assistant?.userId, ...(snapshot.agents ?? []).map(agent => agent.userId)].filter(
            (userId): userId is string => Boolean(userId)
          )
        ),
        ignoredEvents
      )
    : null

  const available = Boolean(room && cloudAssistant && room.membership === 'join' && window.atumMatrix.cloudAgent)

  const live =
    available && room
      ? matrixCloudStopTarget({
          messages,
          turns: snapshot.localTurns,
          roomId: room.id,
          unanswered,
          working,
          agentId: roomAgent?.runtime === 'hermes' ? roomAgent.userId : undefined,
          roomTimeline: messages === snapshot.messages,
          ignoredEvents
        })
      : undefined

  // The typing signal a question from another device shows through expires in moments, long
  // before a cloud turn does. Once Stop has named that question, keep naming it until the
  // question clears or the room changes, so the button does not vanish mid-turn.
  const latch = useRef<{ roomId: string; eventId: string } | null>(null)

  if (live && !ignoredEvents?.has(live)) {
    latch.current = live === unanswered?.id ? { roomId: room!.id, eventId: live } : null
  } else if (
    latch.current &&
    (!available ||
      latch.current.roomId !== room?.id ||
      latch.current.eventId !== unanswered?.id ||
      ignoredEvents?.has(latch.current.eventId))
  ) {
    latch.current = null
  }

  const target = scheduled ? undefined : live ?? latch.current?.eventId
  const route = matrixStopRoute({ runtime: roomAgent?.runtime, eventId: target, working: showWorking, scheduled })
  const key = route.kind === 'schedule'
    ? JSON.stringify([room?.id, roomAgent?.principal, route.schedule.job, route.schedule.execution])
    : target && JSON.stringify([room?.id, target])

  const current = activeStatus?.key === key ? activeStatus : null
  const released = Boolean(
    activeStatus?.released &&
      activeStatus.roomId === room?.id &&
      (current === activeStatus || (!key && !baseLiveWorking && !activeProgressLine))
  )
  const shown =
    !released &&
    matrixShowCloudStop({
      eventId: target,
      cloud: cloudAssistant,
      runtime: roomAgent?.runtime,
      working: showWorking
    })

  const requested = Boolean(current && !['refused', 'stopping', 'unconfirmed'].includes(current.result))
  const stopping = current?.result === 'sending' || current?.result === 'stopping'
  const stopped = Boolean(
    activeStatus?.scheduled === true &&
      activeStatus.result === 'stopped' &&
      activeStatus.roomId === room?.id &&
      (current === activeStatus || (!key && !scheduled))
  )
  const refused = Boolean(
    activeStatus?.result === 'refused' &&
      activeStatus.roomId === room?.id &&
      (current === activeStatus || (!key && activeStatus.released && !baseLiveWorking && !activeProgressLine))
  )
  const ready = available && route.kind !== 'unavailable' && !requested && !released

  const stop = () => {
    const stopTurn = window.atumMatrix.cloudAgent

    if (!room || !key || !ready || !stopTurn || inFlight.current?.key === key) {
      return
    }

    const eventId = route.kind === 'host' || route.kind === 'legacy' ? route.eventId : undefined
    const knownOwnEvents = new Set(
      messages
        .filter(message => message.own && !message.pending && !message.failed && !message.redacted && !message.notice)
        .map(message => message.id)
    )
    if (eventId) {
      knownOwnEvents.add(eventId)
    }
    const knownTurnIds = new Set(
      (snapshot.localTurns ?? []).filter(turn => turn.roomId === room.id).map(turn => turn.turnId)
    )

    const attempt: StopAttempt = {
      key,
      roomId: room.id,
      scheduled: route.kind === 'schedule',
      ...(eventId ? { eventId } : {}),
      knownOwnEvents,
      knownTurnIds
    }
    inFlight.current = attempt
    setStatus({ ...attempt, result: 'sending' })

    // One answer, success or failure: release at once when nothing was running, or when a confirmed
    // or refused press finds its turn no longer working (an unconfirmed one waits for the effect above).
    const finish = (result: StopStatus['result']) => {
      if (inFlight.current !== attempt) {
        return
      }

      const didRelease = result === 'settled' ||
        (result !== 'stopping' && !(attempt.scheduled || isTurnLiveRef.current(attempt.eventId)))

      if (didRelease && !attempt.scheduled && attempt.eventId) {
        dismissEvent(attempt.eventId)
      }

      setStatus({ ...attempt, result, ...(didRelease ? { released: true } : {}) })
    }

    void executeMatrixStop(route, room.id, stopTurn)
      .then(finish, () => finish('refused'))
      .finally(() => {
        if (inFlight.current === attempt) {
          inFlight.current = null
        }
      })
  }

  return {
    ...(target ? { target } : {}),
    shown,
    route,
    ready,
    requested,
    stopping,
    stopped,
    refused,
    dismissedEvents,
    awaiting: Boolean(unanswered && !matrixCloudStopSettled(messages, progressAgentId, unanswered.id)),
    stop
  }
}
