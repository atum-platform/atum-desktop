import { useI18n } from '@/i18n'
import { ChevronRight } from '@/lib/icons'

import type { MatrixAgentView } from '../../../shared/matrix'
import { CompanyAIAvatar } from '../company-ai-avatar'
import { MatrixPersonAvatar } from '../member-avatar'
import { matrixAgo } from '../message-time'
import { useMinuteNow } from '../minute-clock'
import { matrixThreadCopy } from '../thread-copy'

export function TeamSpaceRepliesDivider({ count }: { count: number }) {
  const { locale } = useI18n()

  return (
    <div className="-me-5 mt-2 flex items-center gap-3 text-xs text-(--atum-ink-muted)" data-team-space-replies-divider>
      <span className="shrink-0">{matrixThreadCopy(locale).replies(count)}</span>
      <span aria-hidden className="h-px flex-1 bg-(--atum-line)" />
    </div>
  )
}

export interface ThreadSummaryFace {
  id: string
  name: string
  avatarMxc?: null | string
  /** One of the owner's own agents wears its roster face. */
  agent?: MatrixAgentView
  /** The company's Chief of Staff wears the same face as on its channel rows. */
  companyAIPrincipal?: string
}

/** Slack shows up to five repliers' faces on the line. */
export const THREAD_SUMMARY_FACES_MAX = 5

/** Preserve user-visible identity, state and recovery behavior across connection changes. */
export function TeamSpaceThreadSummary({ faces, lastReplyAt, messageId, onOpen, replyCount, unread }: {
  faces: readonly ThreadSummaryFace[]
  lastReplyAt?: number
  messageId: string
  onOpen(): void
  replyCount: number
  unread: boolean
}) {
  const { locale } = useI18n()
  const copy = matrixThreadCopy(locale)
  const now = useMinuteNow()
  const when = lastReplyAt !== undefined && Number.isFinite(lastReplyAt) ? matrixAgo(lastReplyAt, locale, now) : undefined
  const shown = faces.slice(0, THREAD_SUMMARY_FACES_MAX)

  return (
    <button
      aria-label={[copy.replies(replyCount), unread ? copy.unread : undefined, when ? copy.lastReply(when) : undefined]
        .filter(Boolean)
        .join(', ')}
      className="group/thread-line -ms-1 flex w-full max-w-[36rem] min-w-0 items-center gap-(--ak-s2) rounded-(--ak-r-md) border border-transparent p-1 pe-(--ak-s2) text-start [font:var(--ak-t-body)] transition-colors duration-(--ak-dur-1) hover:border-(--ak-line) hover:bg-(--ak-surface) focus-visible:border-(--ak-line) focus-visible:bg-(--ak-surface) focus-visible:outline-2 focus-visible:outline-(--ak-focus)"
      data-matrix-thread-summary={messageId}
      data-thread-unread={unread || undefined}
      onClick={onOpen}
      type="button"
    >
      {shown.length > 0 && (
        <span aria-hidden className="flex shrink-0 gap-1" data-thread-summary-faces>
          {shown.map(face =>
            face.companyAIPrincipal ? (
              <CompanyAIAvatar
                className="size-6 shrink-0 text-[0.625rem] leading-none"
                key={face.id}
                name={face.name}
                principal={face.companyAIPrincipal}
              />
            ) : (
              <MatrixPersonAvatar
                agent={face.agent}
                avatarMxc={face.avatarMxc}
                className="size-6 shrink-0 text-[0.625rem] leading-none"
                id={face.id}
                key={face.id}
                name={face.name}
                presence={false}
              />
            )
          )}
        </span>
      )}
      <span className="shrink-0 font-semibold text-(--ak-ink) group-hover/thread-line:underline" data-thread-summary-count>
        {copy.replies(replyCount)}
      </span>
      {unread && <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-(--ak-ink)" data-team-space-thread-unread />}
      {when && (
        <span
          className="min-w-0 truncate text-(--ak-ink-3) group-hover/thread-line:hidden group-focus-visible/thread-line:hidden"
          data-team-space-last-reply
        >
          {copy.lastReply(when)}
        </span>
      )}
      <span
        className={`min-w-0 truncate text-(--ak-ink-3) group-hover/thread-line:inline group-focus-visible/thread-line:inline ${when ? 'hidden' : ''}`}
        data-team-space-view-thread
      >
        {copy.viewThread}
      </span>
      <ChevronRight
        aria-hidden
        className="ak-icon ak-icon--sm ms-auto shrink-0 text-(--ak-ink-3) opacity-0 group-hover/thread-line:opacity-100 group-focus-visible/thread-line:opacity-100"
      />
    </button>
  )
}
