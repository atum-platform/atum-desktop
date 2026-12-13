import { useEffect, useState } from 'react'

import { CallMiniView, CallStage } from './call-view'
import { useCallExperience } from './context'
import { useCallCopy } from './copy'
import { CallNoticeCard } from './parts'
import { CallRingPanel } from './ring-panel'

/**
 * The window-level call layer: the incoming ring, this device's call (full over its own chat, small
 * elsewhere), and the one notice an outcome leaves. Mounted once by the chat shell; renders nothing
 * while calls are off.
 *
 * Navigation: the full stage shows only while its chat is open. Opening another chat keeps the call
 * small in the corner; Expand (or Return to call) brings it back, opening its chat through
 * `onOpenRoom` when needed.
 */
export function CallExperienceHost({
  currentRoomId,
  onOpenRoom
}: {
  currentRoomId: string | undefined
  onOpenRoom?(roomId: string): void
}) {
  const calls = useCallExperience()
  const copy = useCallCopy()
  const [minimized, setMinimized] = useState(false)
  const callRoom = calls?.snapshot.call?.roomId

  // A new call opens full; Minimize lasts for that call only.
  useEffect(() => setMinimized(false), [callRoom])

  if (!calls) {
    return null
  }

  const { call, notice, ring } = calls.snapshot
  const elsewhere = Boolean(call && call.roomId !== currentRoomId)
  const full = Boolean(call && !minimized && !elsewhere)

  return (
    <div className="pointer-events-none fixed inset-0 z-40" data-call-host>
      {call && full && (
        <div className="pointer-events-auto absolute inset-3 top-12" data-call-layer="full">
          <CallStage call={call} copy={copy} onMinimize={() => setMinimized(true)} source={calls.source} />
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
          <CallNoticeCard copy={copy} notice={notice} source={calls.source} />
        </div>
      )}
    </div>
  )
}
