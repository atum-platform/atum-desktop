import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { useCallExperience } from './context'
import { formatCallDuration, useCallCopy } from './copy'
import { PhoneIcon, VideoIcon } from './icons'
import { callTimelineContent, type CallTimelineEntry } from './model'

/**
 * A call's line in the chat: running (with Join), missed, declined, or ended with its length or its
 * reason. A ring that failed validation or arrived while busy leaves only a missed item, never a
 * sound. A running call shows only where this person may join it. Calls off: nothing, as before
 * calls existed.
 */
export function CallTimelineCard({ entry, roomId }: { entry: CallTimelineEntry; roomId: string }) {
  const calls = useCallExperience()
  const copy = useCallCopy()

  if (!calls) {
    return null
  }

  const active = entry.outcome === 'active'
  const eligible = calls.snapshot.rooms[roomId]?.availability === null

  // A running call is news only where this person could join it; history always stays readable.
  if (active && !eligible) {
    return null
  }

  const content = callTimelineContent(copy, entry, formatCallDuration)
  const joinable = active && calls.snapshot.call?.roomId !== roomId

  return (
    <div
      className="my-1 inline-flex max-w-full items-center gap-3 rounded-(--atum-r-card) border border-(--atum-line) bg-(--atum-card) px-3 py-2 text-(--atum-ink)"
      data-call-timeline={entry.outcome}
    >
      <span
        aria-hidden
        className={cn(
          'inline-flex size-8 shrink-0 items-center justify-center rounded-full text-[1rem]',
          content.missed
            ? 'bg-(--atum-danger)/12 text-(--atum-danger)'
            : active
              ? 'bg-(--atum-ok) text-white'
              : 'bg-(--atum-hover) text-(--atum-ink-muted)'
        )}
      >
        {entry.intent === 'video' ? <VideoIcon /> : <PhoneIcon />}
      </span>
      <div className="flex min-w-0 flex-col">
        <span className={cn('truncate text-[0.8125rem] font-medium', content.missed && 'text-(--atum-danger)')}>
          {content.title}
        </span>
        {content.detail && <span className="truncate text-[0.75rem] text-(--atum-ink-muted)">{content.detail}</span>}
        {content.duration && (
          <span className="truncate text-[0.75rem] text-(--atum-ink-muted) tabular-nums">{content.duration}</span>
        )}
      </div>
      {joinable && (
        <Button
          className="ml-1"
          disabled={Boolean(calls.snapshot.call)}
          onClick={() => calls.source.start(roomId, entry.intent)}
          size="sm"
          variant="secondary"
        >
          {copy.joinCall}
        </Button>
      )}
    </div>
  )
}
