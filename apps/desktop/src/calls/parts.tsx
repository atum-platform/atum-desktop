import { type ComponentProps, type ReactNode, useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Tip } from '@/components/ui/tooltip'
import { AlertTriangle } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { type CallCopy, formatCallDuration } from './copy'
import {
  type CallExperienceSource,
  type CallNotice,
  callNoticeContent,
  type CallPerson,
  type CallRoomView
} from './model'

/** A person's face, or their initials on a calm tile. Never blank. */
export function CallAvatar({ className, person }: { className?: string; person: CallPerson }) {
  const [failed, setFailed] = useState(false)
  const initials = Array.from(person.name.trim()).slice(0, 1).join('').toLocaleUpperCase() || '·'

  return (
    <span
      aria-hidden
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-(--atum-mark-stone) font-medium text-white select-none',
        className
      )}
      data-call-avatar
    >
      {person.avatarUrl && !failed ? (
        <img alt="" className="size-full object-cover" onError={() => setFailed(true)} src={person.avatarUrl} />
      ) : (
        initials
      )}
    </span>
  )
}

/** Milliseconds since `since`, ticking once a second while mounted. */
export function useElapsed(since: number | undefined, now: () => number = Date.now) {
  const [at, setAt] = useState(now)

  useEffect(() => {
    if (since === undefined) {
      return undefined
    }

    setAt(now())
    const timer = setInterval(() => setAt(now()), 1000)

    return () => clearInterval(timer)
  }, [now, since])

  return since === undefined ? undefined : Math.max(0, at - since)
}

export function CallClock({ className, since }: { className?: string; since: number | undefined }) {
  const elapsed = useElapsed(since)

  return elapsed === undefined ? null : (
    <span className={cn('tabular-nums', className)} data-call-clock>
      {formatCallDuration(elapsed)}
    </span>
  )
}

/** One round call control. `pressed` marks a toggle that is in its "off" state (muted, camera off). */
export function CallControl({
  className,
  label,
  pressed,
  tone = 'neutral',
  tip,
  children,
  ...props
}: Omit<ComponentProps<'button'>, 'aria-label'> & {
  label: string
  pressed?: boolean
  tone?: 'neutral' | 'danger' | 'accept'
  /** Explains a disabled control (a refused permission); defaults to the label. */
  tip?: string
  children: ReactNode
}) {
  const button = (
    <button
      aria-label={label}
      aria-pressed={pressed}
      className={cn(
        'inline-flex size-11 shrink-0 items-center justify-center rounded-full text-[1.25rem] transition-colors duration-(--atum-dur-fast) outline-none focus-visible:ring-2 focus-visible:ring-white/70 disabled:cursor-not-allowed disabled:opacity-45',
        tone === 'danger' && 'bg-(--atum-danger) text-white hover:brightness-110',
        tone === 'accept' && 'bg-(--atum-ok) text-white hover:brightness-110',
        tone === 'neutral' &&
          (pressed ? 'bg-white text-neutral-900 hover:bg-white/90' : 'bg-white/12 text-white hover:bg-white/20'),
        className
      )}
      type="button"
      {...props}
    >
      {children}
    </button>
  )

  // A disabled button gets no pointer events, so the tip hangs on a wrapper that does.
  return (
    <Tip label={tip ?? label}>
      {props.disabled ? (
        <span className="inline-flex" tabIndex={0}>
          {button}
        </span>
      ) : (
        button
      )}
    </Tip>
  )
}

/**
 * One call outcome on its own card (§5.1: an error is never shown as an empty call). The words and
 * the actions come from `callNoticeContent`; a row §5.1 draws elsewhere renders nothing here.
 */
export function CallNoticeCard({
  className,
  copy,
  notice,
  onDismiss,
  onRetry,
  room,
  source
}: {
  className?: string
  copy: CallCopy
  notice: CallNotice
  /** Replaces `source.dismiss()` (the connect deadline's Close cancels the attempt). */
  onDismiss?: () => void
  /** Replaces `source.retry(notice)` (the connect deadline's Retry arms a fresh attempt window). */
  onRetry?: (notice: CallNotice) => void
  /** The notice room's current view, which gates "Turn on calls". */
  room: CallRoomView | undefined
  source: CallExperienceSource
}) {
  const content = callNoticeContent(copy, notice, room)

  if (!content) {
    return null
  }

  return (
    <div
      className={cn(
        'flex w-full max-w-[26rem] items-start gap-3 rounded-(--atum-r-card) border border-(--atum-line) bg-(--atum-card) px-4 py-3 text-(--atum-ink) shadow-(--atum-card-shadow)',
        className
      )}
      data-call-notice={notice.kind}
      role={content.tone}
    >
      {content.tone === 'alert' && (
        <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-(--atum-ink-muted)" />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p className="text-[0.8125rem] leading-(--atum-lh-body)">{content.message}</p>
        <div className="flex flex-wrap items-center gap-2">
          {content.actions.map(action => {
            switch (action) {
              case 'retry':
                return (
                  <Button
                    key={action}
                    onClick={() => (onRetry ? onRetry(notice) : source.retry(notice))}
                    size="sm"
                    variant="secondary"
                  >
                    {copy.retry}
                  </Button>
                )

              case 'settings':
                return (
                  <Button
                    key={action}
                    onClick={() => content.settings && source.openSystemSettings(content.settings)}
                    size="sm"
                    variant="secondary"
                  >
                    {copy.openSystemSettings}
                  </Button>
                )

              case 'turn_on':
                return (
                  <Button key={action} onClick={() => source.turnOnCalls(notice.roomId)} size="sm" variant="secondary">
                    {copy.turnOnCalls}
                  </Button>
                )

              default:
                return (
                  <Button
                    key={action}
                    onClick={() => (onDismiss ? onDismiss() : source.dismiss())}
                    size="sm"
                    variant="text"
                  >
                    {copy.dismiss}
                  </Button>
                )
            }
          })}
        </div>
      </div>
    </div>
  )
}
