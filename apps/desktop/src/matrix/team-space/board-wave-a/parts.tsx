import { useEffect, useState } from 'react'

import { AtumAssistantAvatar } from '@/app/atum/assistant-avatar'
import { Tip } from '@/components/ui/tooltip'
import { Calendar, Flag, Robot, User } from '@/lib/icons'

import type { WaveABall, WaveACard, WaveADue, WaveAReadPriority } from '../../../../shared/matrix-team-space-board-wave-a'
import { startVisibleInterval } from '../../visible-interval'

import type { WaveABoardCopy } from './copy'

export interface WaveAMember {
  memberRef: string
  displayName: string
}

export interface WaveAAgent {
  agentId: string
  /** Plain model or bot name, e.g. "GPT-6 Luna"; never translated. */
  name: string
}

export const chip = 'inline-flex h-5 shrink-0 items-center gap-1 rounded-(--ak-r-xs) px-1.5 text-[0.6875rem] leading-none font-medium'

const priorityTone: Record<WaveAReadPriority, string> = {
  urgent: 'text-(--ak-danger)',
  high: 'text-(--ak-ink)',
  medium: 'text-(--ak-ink-2)',
  normal: 'text-(--ak-ink-2)',
  low: 'text-(--ak-ink-3)',
  none: 'text-(--ak-ink-4)'
}

/** A flag whose weight carries the priority; the words are always there for assistive tech and the tooltip. */
export function PriorityMark({ copy, priority, withLabel = false }: {
  copy: WaveABoardCopy
  priority: WaveAReadPriority
  withLabel?: boolean
}) {
  const label = copy.priorities[priority]
  const filled = priority === 'urgent' || priority === 'high'

  return (
    <Tip label={label}>
      <span
        className={`inline-flex shrink-0 items-center gap-1 text-[0.6875rem] font-medium ${priorityTone[priority]}`}
        data-wave-a-priority={priority}
      >
        <Flag aria-hidden className={filled ? 'size-3.5 fill-current' : priority === 'none' ? 'size-3.5 opacity-60' : 'size-3.5'} />
        {withLabel ? label : <span className="sr-only">{label}</span>}
      </span>
    </Tip>
  )
}

const ballTone: Record<string, string> = {
  needs_action: 'bg-(--ak-fill-selected) text-(--ak-ink)',
  review_needed: 'bg-(--ak-fill-selected) text-(--ak-ink)',
  approval_needed: 'bg-(--ak-danger-fill) text-(--ak-danger)',
  bot_running: 'bg-(--ak-fill-quiet) text-(--ak-ink-2)',
  waiting_funding: 'bg-(--ak-fill-quiet) text-(--ak-ink-2)',
  blocked_dependency: 'bg-(--ak-danger-fill) text-(--ak-danger)'
}

/** Whose move it is: the reason, and the person or bot holding it. */
export function BallChip({ agents, ball, copy, members, viewerMemberRef }: {
  agents: WaveAAgent[]
  ball: WaveABall | null
  copy: WaveABoardCopy
  members: WaveAMember[]
  viewerMemberRef?: string
}) {
  if (!ball || ball.reason === 'done' || ball.reason === 'cancelled') {
    return null
  }

  const reason = copy.balls[ball.reason] ?? ball.reason

  const holder = ball.kind === 'bot'
    ? agentName(agents, ball.actor, copy)
    : ball.actor && ball.actor === viewerMemberRef
      ? copy.you
      : members.find(member => member.memberRef === ball.actor)?.displayName

  return (
    <span
      className={`${chip} max-w-48 ${ballTone[ball.reason] ?? 'bg-(--ak-fill-quiet) text-(--ak-ink-3)'}`}
      data-wave-a-ball={ball.reason}
    >
      {ball.kind === 'bot' && <Robot aria-hidden className="size-3" />}
      <span className="truncate">{holder ? `${reason} · ${holder}` : reason}</span>
    </span>
  )
}

export function agentName(agents: WaveAAgent[], agentId: string | null, copy: WaveABoardCopy): string {
  if (!agentId) {
    return copy.bot
  }

  // A bot the roster does not name yet reads as a plain company bot, never a fragment of its id.
  return agents.find(agent => agent.agentId === agentId)?.name ?? copy.unnamedBot
}

export function LabelChips({ labels, max = 3 }: { labels: string[]; max?: number }) {
  if (labels.length === 0) {
    return null
  }

  const shown = labels.slice(0, max)

  return (
    <span className="flex min-w-0 items-center gap-1" data-wave-a-labels>
      {shown.map(label => (
        <span className={`${chip} max-w-28 bg-(--ak-fill-quiet) text-(--ak-ink-2)`} key={label}>
          <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-(--atum-accent)" />
          <span className="truncate">{label}</span>
        </span>
      ))}
      {labels.length > max && <span className={`${chip} text-(--ak-ink-3)`}>+{labels.length - max}</span>}
    </span>
  )
}

export function dueLabel(due: WaveADue | null, locale: string): string | null {
  if (!due) {
    return null
  }

  const value = due.kind === 'date' ? Date.parse(`${due.date}T12:00:00`) : Date.parse(due.at)

  if (!Number.isFinite(value)) {
    return null
  }

  return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(value)
}

export function isOverdue(card: Pick<WaveACard, 'due' | 'stateGroup'>, now: number): boolean {
  if (!card.due || card.stateGroup === 'completed' || card.stateGroup === 'cancelled') {
    return false
  }

  const value = card.due.kind === 'date' ? Date.parse(`${card.due.date}T23:59:59`) : Date.parse(card.due.at)

  return Number.isFinite(value) && value < now
}

export function DueChip({ card, locale }: { card: WaveACard; locale: string }) {
  const label = dueLabel(card.due, locale)

  if (!label) {
    return null
  }

  const overdue = isOverdue(card, Date.now())

  return (
    <span
      className={overdue ? `${chip} bg-(--ak-danger-fill) text-(--ak-danger)` : `${chip} text-(--ak-ink-3)`}
      data-wave-a-due={overdue ? 'overdue' : 'set'}
    >
      <Calendar aria-hidden className="size-3.5" />
      {label}
    </span>
  )
}

export function OwnerFaces({ card, copy, members }: { card: WaveACard; copy: WaveABoardCopy; members: WaveAMember[] }) {
  const owners = card.owners
    .map(owner => members.find(member => member.memberRef === owner))
    .filter((owner): owner is WaveAMember => Boolean(owner))

  if (owners.length === 0) {
    return (
      <span
        className="grid size-5 shrink-0 place-items-center rounded-full border border-dashed border-(--ak-line-2) text-(--ak-ink-4)"
        data-wave-a-unassigned
      >
        <User aria-hidden className="size-3" />
        <span className="sr-only">{copy.unassigned}</span>
      </span>
    )
  }

  return (
    <span aria-label={copy.owners} className="flex shrink-0 -space-x-1.5" role="group">
      {owners.slice(0, 3).map(owner => (
        <AtumAssistantAvatar
          className="size-5 text-[0.5rem] leading-none ring-1 ring-(--ak-surface)"
          id={owner.memberRef}
          key={owner.memberRef}
          name={owner.displayName}
        />
      ))}
    </span>
  )
}

export function KeyChip({ shortKey }: { shortKey: string }) {
  return (
    <span className="shrink-0 font-mono text-[0.6875rem] leading-none text-(--ak-ink-3) tabular-nums" data-wave-a-key>
      {shortKey}
    </span>
  )
}

/** Live clock for countdowns; ticks only while something on screen is counting. */
export function useNow(active: boolean, intervalMs = 1_000): number {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!active) {
      return
    }

    setNow(Date.now())

    return startVisibleInterval(() => setNow(Date.now()), intervalMs)
  }, [active, intervalMs])

  return now
}

export function countdown(expiresAt: string, now: number): string | null {
  const left = Date.parse(expiresAt) - now

  if (!Number.isFinite(left) || left <= 0) {
    return null
  }

  const seconds = Math.ceil(left / 1_000)
  const minutes = Math.floor(seconds / 60)

  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`
}
