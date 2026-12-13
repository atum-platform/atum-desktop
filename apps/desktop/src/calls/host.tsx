import { useEffect, useRef, useState } from 'react'

import { CallMiniView, CallStage } from './call-view'
import { useCallExperience } from './context'
import { useCallCopy } from './copy'
import { CALL_CONNECT_TIMEOUT_MS, callRoomEligible } from './model'
import { CallNoticeCard, useElapsed } from './parts'
import { CallRingPanel } from './ring-panel'

/**
 * §5.1 connect deadline: one per connect attempt, timed from when the host first sees `connecting`
 * for that call (ringing time never counts), and kept above the full/mini switch so changing views
 * never restarts it. A new attempt starts when the call leaves `connecting` and comes back to it.
 */
function useConnectAttemptTimedOut(connectingRoomId: string | undefined) {
  const [attempt, setAttempt] = useState<{ roomId: string; startedAt: number }>()

  // Derived state, set during render, so the first `connecting` frame already has its start.
  if (attempt?.roomId !== connectingRoomId) {
    setAttempt(connectingRoomId ? { roomId: connectingRoomId, startedAt: Date.now() } : undefined)
  }

  const elapsed = useElapsed(attempt?.startedAt)

  return elapsed !== undefined && elapsed >= CALL_CONNECT_TIMEOUT_MS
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
  const timedOut = useConnectAttemptTimedOut(call?.kind === 'connecting' ? call.roomId : undefined)
  const hungUp = useRef<string>(undefined)

  // A new call opens full; Minimize lasts for that call only.
  useEffect(() => setMinimized(false), [callRoom])

  // A call whose room stopped being eligible is ended once, never kept running without controls.
  const orphaned = callRoom !== undefined && !call ? callRoom : undefined
  const source = calls?.source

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

  return (
    <div className="pointer-events-none fixed inset-0 z-40" data-call-host>
      {call && full && (
        <div className="pointer-events-auto absolute inset-3 top-12" data-call-layer="full">
          <CallStage
            call={call}
            copy={copy}
            onMinimize={() => setMinimized(true)}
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
