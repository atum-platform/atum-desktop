import { type ComponentProps } from 'react'

import { useI18n } from '@/i18n'

import type { MatrixAgentView, MatrixMessage } from '../../../shared/matrix'
import { matrixDayLabel, matrixNewDay } from '../message-time'
import { matrixChatMicroCopy } from '../mobile-micro-copy'

export const THREAD_SUMMARY_FACES_MAX = 5

/** Kept as re-exports for the existing Team Space call sites. */
export const teamSpaceNewDay = matrixNewDay
export const teamSpaceDayLabel = matrixDayLabel

/** A line across the column with its words in a pill at the centre: the day, or where unread
 * starts. Colours live in styles.css (`.atum-divider`), so a chat's look can retint them. In
 * Team Space (`flat`) it is its own full-bleed row between messages, never inside one's tint. */
interface DividerLineProps extends ComponentProps<'div'> {
  flat: boolean
}

function DividerLine({ children, className, flat, ...props }: DividerLineProps) {
  return (
    <div
      className={`atum-divider relative flex h-7 w-full items-center justify-center ${className ?? ''}`}
      data-team-space-divider-row={flat || undefined}
      role="separator"
      {...props}
    >
      <span aria-hidden className="atum-divider-line absolute inset-x-0 top-1/2 h-px" />
      {children}
    </div>
  )
}

const dividerPill = 'atum-divider-pill relative rounded-full px-3 py-0.5 text-xs font-semibold'

/** Slack's day line: a hairline across the column with the day in a pill at its centre. When the
 * first unread message is also the day's first, the line shows one marker only: the "New messages"
 * pill, never two lines (owner 2026-11-07) and never two pills side by side (owner 2026-11-18).
 * Unread is the news; the day stays in the line's accessible name and the pill's tooltip, and its
 * own pill returns once the room is read. */
export function TeamSpaceDayDivider({
  flat = true,
  onJumpToNew,
  timestamp
}: {
  flat?: boolean
  /** Set when the first unread message starts this day: the unread pill joins the day line. */
  onJumpToNew?: () => void
  timestamp: number
}) {
  const { locale } = useI18n()
  const label = teamSpaceDayLabel(timestamp, locale)

  if (!onJumpToNew) {
    return (
      <DividerLine aria-label={label} className="mt-2 mb-1" data-team-space-day flat={flat}>
        <span aria-hidden className={dividerPill}>
          {label}
        </span>
      </DividerLine>
    )
  }

  const newLabel = matrixChatMicroCopy[locale].readMarker

  return (
    <DividerLine
      aria-label={`${label}, ${newLabel}`}
      className="mt-2 mb-1"
      data-divider-emphasis
      data-team-space-day
      data-team-space-new-messages
      flat={flat}
    >
      <button className={dividerPill} onClick={onJumpToNew} title={label} type="button">
        {newLabel}
      </button>
    </DividerLine>
  )
}

/** The first still-loaded message covered by the room's unread count. Matrix
 * owns the count; the renderer only places the divider among the messages it
 * can actually show. */
export function teamSpaceFirstUnreadMessageId(
  messages: readonly MatrixMessage[],
  unreadCount: number
): string | undefined {
  if (!Number.isFinite(unreadCount) || unreadCount <= 0) {
    return undefined
  }

  const received = messages.filter(message => !message.own && !message.thread)
  const offset = Math.max(0, received.length - Math.floor(unreadCount))

  return received[offset]?.id
}

/** The unread line: the day line's shape, centred, in the stronger ink. Its pill doubles as the
 * jump target without adding another floating control to the transcript. */
export function TeamSpaceNewMessagesDivider({ flat = true, onJump }: { flat?: boolean; onJump(): void }) {
  const { locale } = useI18n()
  const label = matrixChatMicroCopy[locale].readMarker

  return (
    <DividerLine aria-label={label} className="my-1" data-divider-emphasis data-team-space-new-messages flat={flat}>
      <button className={dividerPill} onClick={onJump} type="button">
        {label}
      </button>
    </DividerLine>
  )
}

/** Under a thread's first message in the thread panel: how many replies follow, then a hairline. */
export interface ThreadSummaryFace {
  id: string
  name: string
  avatarMxc?: string | null
  agent?: MatrixAgentView
  companyAIPrincipal?: string
}
