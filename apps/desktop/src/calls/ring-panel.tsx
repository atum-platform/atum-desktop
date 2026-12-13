import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import type { CallCopy } from './copy'
import { PhoneDownIcon, PhoneIcon, VideoIcon } from './icons'
import type { CallExperienceSource, CallRing } from './model'
import { CallAvatar, CallControl } from './parts'

/**
 * An incoming call. `D1` hands over a ring only after the six checks of §3.7 pass, so a ring that
 * failed validation, or arrived while this device was busy, never reaches here (a missed-call item
 * appears in the timeline instead). A ring not yet validated is a neutral line with no answer
 * buttons. When the call is answered or declined on another device, `D1` withdraws the ring and the
 * panel goes away.
 */
export function CallRingPanel({
  className,
  copy,
  ring,
  source
}: {
  className?: string
  copy: CallCopy
  ring: CallRing
  source: CallExperienceSource
}) {
  if (!ring.validated) {
    return (
      <div
        className={cn(
          'flex w-80 items-center gap-3 rounded-(--atum-r-card) border border-(--atum-line) bg-(--atum-card) px-4 py-3 text-(--atum-ink) shadow-(--atum-card-shadow)',
          className
        )}
        data-call-ring="unvalidated"
        role="status"
      >
        <PhoneIcon className="size-4 shrink-0 text-(--atum-ink-muted)" />
        <p className="min-w-0 flex-1 text-[0.8125rem]">{copy.incomingUnvalidatedNotification}</p>
        <Button onClick={() => source.dismiss()} size="sm" variant="text">
          {copy.dismiss}
        </Button>
      </div>
    )
  }

  const video = ring.intent === 'video'
  const title = video ? copy.incomingVideoCall : copy.incomingVoiceCall

  return (
    <div
      aria-describedby="atum-call-ring-caller"
      aria-label={title}
      className={cn(
        'flex w-80 flex-col gap-4 rounded-(--atum-r-sheet) bg-neutral-900/95 p-5 text-white shadow-(--atum-sheet-shadow) backdrop-blur-xl',
        className
      )}
      data-call-ring={ring.intent}
      role="alertdialog"
    >
      <div className="flex items-center gap-3">
        <span className="relative inline-flex">
          <span
            aria-hidden
            className="absolute inset-0 animate-ping rounded-full bg-(--atum-ok)/30 motion-reduce:hidden"
          />
          <CallAvatar className="relative size-12 text-[1.125rem]" person={ring.caller} />
        </span>
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-[0.9375rem] font-semibold" id="atum-call-ring-caller">
            {ring.caller.name}
          </span>
          <span className="inline-flex items-center gap-1.5 text-[0.75rem] text-white/70" data-call-ring-badge>
            {video ? <VideoIcon /> : <PhoneIcon />}
            {title}
          </span>
        </div>
      </div>
      <div className="flex items-end justify-between gap-2">
        <div className="flex flex-col items-center gap-1">
          <CallControl label={copy.decline} onClick={() => source.decline(ring)} tone="danger">
            <PhoneDownIcon />
          </CallControl>
          <span aria-hidden className="text-[0.6875rem] text-white/70">
            {copy.decline}
          </span>
        </div>
        {video && (
          <div className="flex flex-col items-center gap-1">
            <CallControl label={copy.acceptVoiceOnly} onClick={() => source.accept(ring, 'audio')}>
              <PhoneIcon />
            </CallControl>
            <span aria-hidden className="text-[0.6875rem] text-white/70">
              {copy.acceptVoiceOnly}
            </span>
          </div>
        )}
        <div className="flex flex-col items-center gap-1">
          <CallControl autoFocus label={copy.accept} onClick={() => source.accept(ring, ring.intent)} tone="accept">
            {video ? <VideoIcon /> : <PhoneIcon />}
          </CallControl>
          <span aria-hidden className="text-[0.6875rem] text-white/70">
            {copy.accept}
          </span>
        </div>
      </div>
    </div>
  )
}
