import { useEffect, useRef, useState } from 'react'

import { AppViewOverlayHold } from '@/store/use-app-view-overlay'

import { CallMiniView, CallStage } from './call-view'
import { useCallExperience } from './context'
import { useCallCopy } from './copy'
import {
  type ActiveCallView,
  CALL_CONNECT_TIMEOUT_MS,
  type CallExperienceSnapshot,
  type CallExperienceSource,
  type CallNotice,
  callRoomEligible
} from './model'
import { CallNoticeCard, useElapsed } from './parts'
import { CallRingPanel } from './ring-panel'

function eligibleConnectingCall(snapshot: CallExperienceSnapshot | undefined) {
  const call = snapshot?.call

  return call && call.kind === 'connecting' && callRoomEligible(snapshot.rooms[call.roomId]) ? call : undefined
}

/**
 * §5.1 connect deadline: one per connect attempt, timed from when the host first sees `connecting`
 * for that call (ringing time never counts), and kept above the full/mini switch so changing views
 * never restarts it. Subscribing to `source` distinguishes successive attempts in the same room
 * even when the source clears the old call and publishes a new `connecting` snapshot inside the
 * same React event, or replaces `connecting` directly on Retry.
 */
function useConnectAttemptTimedOut(
  source: CallExperienceSource | undefined,
  call: ActiveCallView | undefined
): { armRetry(): void; timedOut: boolean } {
  const [epoch, setEpoch] = useState(0)
  const [attempt, setAttempt] = useState<{
    epoch: number
    roomId: string
    source: CallExperienceSource
    startedAt: number
  }>()
  const pendingRetryRef = useRef<{ call: ActiveCallView; roomId: string } | undefined>(undefined)

  useEffect(() => {
    pendingRetryRef.current = undefined

    if (!source) {
      return undefined
    }

    let prevRoomId = eligibleConnectingCall(source.getSnapshot())?.roomId

    return source.subscribe(() => {
      const nextCall = eligibleConnectingCall(source.getSnapshot())
      const nextRoomId = nextCall?.roomId
      const pending = pendingRetryRef.current

      if (nextRoomId !== prevRoomId) {
        if (prevRoomId !== undefined) {
          setEpoch(count => count + 1)
        }

        pendingRetryRef.current = undefined
        prevRoomId = nextRoomId

        return
      }

      if (pending && nextCall && nextRoomId === pending.roomId && nextCall !== pending.call) {
        pendingRetryRef.current = undefined
        setEpoch(count => count + 1)
      }
    })
  }, [source])

  const connectingRoomId = call?.kind === 'connecting' ? call.roomId : undefined

  // Derived state, set during render, so the first `connecting` frame already has its start.
  if (
    !source ||
    !connectingRoomId ||
    attempt?.source !== source ||
    attempt?.roomId !== connectingRoomId ||
    attempt?.epoch !== epoch
  ) {
    const nextAttempt =
      source && connectingRoomId ? { epoch, roomId: connectingRoomId, source, startedAt: Date.now() } : undefined

    if (attempt !== nextAttempt) {
      setAttempt(nextAttempt)
    }
  }

  const elapsed = useElapsed(attempt?.startedAt)
  const armRetry = () => {
    if (call?.kind === 'connecting') {
      pendingRetryRef.current = { call, roomId: call.roomId }
    }
  }

  return {
    armRetry,
    timedOut: elapsed !== undefined && elapsed >= CALL_CONNECT_TIMEOUT_MS
  }
}

/**
 * The window-level call layer: the incoming ring, this device's call (full over its own chat, small
 * elsewhere), and the one notice an outcome leaves. Mounted once by the chat shell; renders nothing
 * while calls are off.
 *
 * Fail closed: a ring or a call is drawn only while `D1` says its room may call now. When a room
 * stops being eligible (a member, moderator or the server changed it), its ring panel and call
 * controls go at once, and a call this device is in is hung up rather than left running unseen.
 *
 * Navigation: the full stage shows only while its chat is the one on screen (`currentRoomId` is
 * undefined on Work, Drive, Discover and Team Space). Elsewhere the call stays small in the corner;
 * Expand (or Return to call) brings it back, opening its chat through `onOpenRoom` when needed.
 */
export function CallExperienceHost({
  currentRoomId,
  onOpenRoom
}: {
  /** The chat on screen, or undefined when another screen is. */
  currentRoomId: string | undefined
  onOpenRoom?(roomId: string): void
}) {
  const calls = useCallExperience()
  const copy = useCallCopy()
  const [minimized, setMinimized] = useState(false)
  const snapshot = calls?.snapshot
  const callRoom = snapshot?.call?.roomId
  const call = snapshot?.call && callRoomEligible(snapshot.rooms[snapshot.call.roomId]) ? snapshot.call : undefined
  const ring = snapshot?.ring && callRoomEligible(snapshot.rooms[snapshot.ring.roomId]) ? snapshot.ring : undefined
  const source = calls?.source
  const { armRetry, timedOut } = useConnectAttemptTimedOut(source, call)
  const hungUp = useRef<string>(undefined)

  // A new call opens full; Minimize lasts for that call only.
  useEffect(() => setMinimized(false), [callRoom])

  // A call whose room stopped being eligible is ended once, never kept running without controls.
  const orphaned = callRoom !== undefined && !call ? callRoom : undefined

  useEffect(() => {
    if (orphaned && source && hungUp.current !== orphaned) {
      hungUp.current = orphaned
      source.hangUp(orphaned)
    } else if (!orphaned) {
      hungUp.current = undefined
    }
  }, [orphaned, source])

  if (!calls || !snapshot) {
    return null
  }

  const { notice } = snapshot
  const elsewhere = Boolean(call && call.roomId !== currentRoomId)
  const full = Boolean(call && !minimized && !elsewhere)
  const hasOverlay = Boolean(call || ring || notice)

  const retryConnectTimeout = (timeoutNotice: CallNotice) => {
    armRetry()
    calls.source.retry(timeoutNotice)
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-40" data-call-host>
      {hasOverlay && <AppViewOverlayHold />}
      {call && full && (
        <div className="pointer-events-auto absolute inset-3 top-12" data-call-layer="full">
          <CallStage
            call={call}
            copy={copy}
            onMinimize={() => setMinimized(true)}
            onRetryTimeout={retryConnectTimeout}
            source={calls.source}
            timedOut={timedOut}
          />
        </div>
      )}
      {call && !full && (
        <div className="pointer-events-auto absolute right-4 bottom-4" data-call-layer="mini">
          <CallMiniView
            call={call}
            copy={copy}
            elsewhere={elsewhere}
            onExpand={() => {
              setMinimized(false)

              if (elsewhere) {
                onOpenRoom?.(call.roomId)
              }
            }}
            onRetryTimeout={retryConnectTimeout}
            source={calls.source}
            timedOut={timedOut}
          />
        </div>
      )}
      {ring && (
        <div className="pointer-events-auto absolute top-12 right-4" data-call-layer="ring">
          <CallRingPanel copy={copy} ring={ring} source={calls.source} />
        </div>
      )}
      {notice && (
        <div className="pointer-events-auto absolute inset-x-4 bottom-4 flex justify-center" data-call-layer="notice">
          <CallNoticeCard copy={copy} notice={notice} room={snapshot.rooms[notice.roomId]} source={calls.source} />
        </div>
      )}
    </div>
  )
}
