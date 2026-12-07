import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { MatrixMessage, MatrixRoom, MatrixSnapshot } from '../../shared/matrix'

import { cloudRoomAgent } from './cloud-status'
import {
  executeMatrixStop,
  matrixCloudStopProgressLine,
  matrixCloudStopScheduled,
  matrixCloudStopTarget,
  matrixShowCloudStop,
  type MatrixStopResult,
  type MatrixStopRoute,
  matrixStopRoute
} from './cloud-stop'
import { matrixUnansweredOwnerMessage } from './no-reply-banner'

/** How long an unconfirmed Stop keeps saying "Stopping…" before it settles without a word. */
export const MATRIX_STOP_SETTLE_MS = 15_000

export interface MatrixCloudStop {
  /** The question the running cloud turn answers: Stop names it. Absent while nothing runs. */
  target?: string
  /** Stop is offered: a named turn, or a Hermes agent still working. */
  shown: boolean
  route: MatrixStopRoute
  /** Stop can be pressed now (a path exists and this press was not already sent). */
  ready: boolean
  /** This target already has a Stop in flight or settled. */
  requested: boolean
  stopping: boolean
  stopped: boolean
  /** The route refused or could not be reached: the chat says so once. */
  refused: boolean
  /** Owner question events already released by Stop in this room, so stale banners stay quiet. */
  dismissedEvents: readonly string[]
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
  result: MatrixStopResult | 'sending' | 'refused'
  released?: boolean
}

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

  // The settle timer and async Stop handlers read whether the addressed turn is still working
  // when they complete, not when Stop was pressed.
  const isTurnLiveRef = useRef(isTurnLive)

  useEffect(() => {
    isTurnLiveRef.current = isTurnLive
  }, [isTurnLive])

  useEffect(() => {
    if (status?.result !== 'stopping') {
      return
    }

    const settle = window.setTimeout(() => {
      // A turn still working after the wait did not stop: Stop re-arms so it can be pressed again.
      // A scheduled run re-arms likewise; otherwise the Stop settles quietly and releases the turn.
      const live = status.scheduled || isTurnLiveRef.current(status.eventId)

      if (live) {
        setStatus(current => (current === status ? null : current))
        return
      }

      if (!status.scheduled && status.eventId) {
        dismissEvent(status.eventId)
      }

      setStatus(current => (current === status ? { ...status, result: 'settled', released: true } : current))
    }, MATRIX_STOP_SETTLE_MS)

    return () => window.clearTimeout(settle)
  }, [dismissEvent, status])

  useEffect(() => {
    if (!status || status.roomId !== room?.id || status.scheduled || status.released) {
      return
    }

    if ((status.result === 'stopped' || status.result === 'refused') && !isTurnLive(status.eventId)) {
      if (status.eventId) {
        dismissEvent(status.eventId)
      }

      setStatus(current => (current === status ? { ...current, released: true } : current))
    }
  }, [dismissEvent, isTurnLive, room?.id, status])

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

  const requested = Boolean(current && current.result !== 'refused')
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

    void executeMatrixStop(route, room.id, stopTurn)
      .then(result => {
        if (inFlight.current === attempt) {
          const liveNow = attempt.scheduled || isTurnLiveRef.current(attempt.eventId)
          const didRelease = result === 'settled' || (result === 'stopped' && !liveNow)

          if (didRelease && !attempt.scheduled && attempt.eventId) {
            dismissEvent(attempt.eventId)
          }

          setStatus({ ...attempt, result, ...(didRelease ? { released: true } : {}) })
        }
      })
      .catch(() => {
        if (inFlight.current === attempt) {
          const liveNow = attempt.scheduled || isTurnLiveRef.current(attempt.eventId)
          const didRelease = !liveNow

          if (didRelease && !attempt.scheduled && attempt.eventId) {
            dismissEvent(attempt.eventId)
          }

          setStatus({ ...attempt, result: 'refused', ...(didRelease ? { released: true } : {}) })
        }
      })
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
    stop
  }
}
