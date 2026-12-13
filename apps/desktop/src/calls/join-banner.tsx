import { Button } from '@/components/ui/button'

import { useCallExperience } from './context'
import { formatCallCopy, useCallCopy } from './copy'
import { PhoneIcon, VideoIcon } from './icons'

/**
 * "Call in progress" above the open chat when people here are already in a call this device has not
 * joined. Discovery is read-only; only the person's Join starts this device's own session.
 */
export function CallJoinBanner({ roomId }: { roomId: string | undefined }) {
  const calls = useCallExperience()
  const copy = useCallCopy()
  const room = roomId ? calls?.snapshot.rooms[roomId] : undefined

  if (!calls || !roomId || !room?.ongoing || room.availability !== null || calls.snapshot.call?.roomId === roomId) {
    return null
  }

  const { ongoing } = room
  const intent = ongoing.intent ?? 'audio'

  return (
    <section
      aria-label={copy.joinActiveCallBanner}
      className="my-2 flex items-center gap-3 rounded-(--atum-r-card) border border-(--atum-line) bg-(--atum-card) px-3.5 py-2.5 text-(--atum-ink)"
      data-call-join-banner
    >
      <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-(--atum-ok) text-[1rem] text-white">
        {intent === 'video' ? <VideoIcon /> : <PhoneIcon />}
      </span>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[0.8125rem] font-medium">{copy.joinActiveCallBanner}</span>
        {ongoing.participants > 0 && (
          <span className="truncate text-[0.75rem] text-(--atum-ink-muted)">
            {formatCallCopy(copy.joinActiveCallParticipants, { count: ongoing.participants })}
          </span>
        )}
      </div>
      <Button
        disabled={Boolean(calls.snapshot.call)}
        onClick={() => calls.source.start(roomId, intent)}
        size="sm"
        variant="default"
      >
        {copy.joinCall}
      </Button>
    </section>
  )
}
