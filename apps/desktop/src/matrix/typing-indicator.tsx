import { AppCatalogAvatar } from '@/app/atum/app-catalog-presentation'
import { useI18n } from '@/i18n'
import { Check } from '@/lib/icons-core'
import { cn } from '@/lib/utils'

import type { AppDescriptor } from '../../shared/app-catalog'
import type { MatrixAgentView, MatrixMessage } from '../../shared/matrix'
import { matrixProgressLineText } from '../../shared/matrix-status-line-copy'

import type { MatrixChatCopy } from './chat-copy'
import { CompanyAIAvatar } from './company-ai-avatar'
import { MatrixPersonAvatar } from './member-avatar'

export interface MatrixTypingParticipant {
  id: string
  name: string
  agent?: MatrixAgentView
  app?: AppDescriptor
  avatarMxc?: null | string
  companyAI?: { name: string; principal: string }
}

/** Format the localized accessible label ("Linh is typing…", "Linh and Minh are typing…", etc.). */
export function formatMatrixTypingLabel(
  names: readonly string[],
  copy: Pick<MatrixChatCopy, 'typingOne' | 'typingSome' | 'typingMany'>,
  locale: string
): string {
  if (names.length === 0) {
    return ''
  }

  if (names.length === 1) {
    return copy.typingOne(names[0]!)
  }

  if (names.length <= 3) {
    return copy.typingSome(new Intl.ListFormat(locale, { type: 'conjunction' }).format(names))
  }

  return copy.typingMany
}

/** Compact visible typer names beside/above the three-dot bubble in group chats. */
export function formatMatrixTypingNames(names: readonly string[], maxVisible = 3): string {
  if (names.length === 0) {
    return ''
  }

  if (names.length <= maxVisible) {
    return names.join(', ')
  }

  const shown = Math.max(1, maxVisible - 1)

  return `${names.slice(0, shown).join(', ')} +${names.length - shown}`
}

/** Staggered three-dot typing animation primitive, with reduced-motion fallback. */
export function TypingDots({ className, size = 'md' }: { className?: string; size?: 'sm' | 'md' }) {
  return (
    <span
      aria-hidden
      className={cn('atum-typing-dots', size === 'sm' && 'atum-typing-dots--sm', className)}
      data-typing-dots={size}
    >
      <span className="atum-typing-dot motion-reduce:animate-none" />
      <span className="atum-typing-dot motion-reduce:animate-none" />
      <span className="atum-typing-dot motion-reduce:animate-none" />
    </span>
  )
}

/** Native iMessage-style incoming three-dot typing bubble matching incoming chat bubble tokens. */
export function TypingBubble({ className }: { className?: string }) {
  return (
    <span className={cn('atum-typing-bubble', className)} data-matrix-typing-bubble>
      <TypingDots size="md" />
    </span>
  )
}

/**
 * Compact inline three-dot typing indicator for roster rows (human DM, group, agent, app-bot).
 * Replaces the second-line preview text while typing/working; screen readers hear `label`.
 */
export function RosterTypingIndicator({
  className,
  id,
  label,
  names
}: {
  className?: string
  id?: string
  label: string
  /** Optional compact typer name(s) shown beside the dots in group rooms. */
  names?: string
}) {
  return (
    <span
      className={cn('inline-flex min-w-0 max-w-full shrink-0 items-center gap-1.5 text-(--atum-ink-muted)', className)}
      data-roster-typing
      id={id}
    >
      <TypingDots className="shrink-0" size="sm" />
      {names && (
        <span
          aria-hidden
          className="min-w-0 truncate text-(length:--atum-t-body) leading-(--atum-lh-body)"
          data-roster-typing-names
        >
          {names}
        </span>
      )}
      <span className="sr-only">{label}</span>
    </span>
  )
}

function TypingParticipantAvatar({
  className,
  locale,
  participant
}: {
  className: string
  locale: string
  participant: MatrixTypingParticipant
}) {
  if (participant.companyAI) {
    return (
      <CompanyAIAvatar
        className={className}
        name={participant.companyAI.name}
        principal={participant.companyAI.principal}
      />
    )
  }

  if (participant.app) {
    return <AppCatalogAvatar app={participant.app} className={className} locale={locale} tile />
  }

  return (
    <MatrixPersonAvatar
      agent={participant.agent}
      avatarMxc={participant.avatarMxc}
      className={className}
      id={participant.id}
      name={participant.name}
      presence={false}
    />
  )
}

/**
 * Unified transcript typing indicator across all chat types (human DM, group chat, agent chat,
 * app-bot chat, and Team Space channels/conversations/threads): one iMessage-style incoming
 * three-dot bubble, with sender avatar + display name(s) in multi-party rooms and an optional
 * quiet progress line + step list cleanly beneath the bubble while an agent works.
 */
export function MatrixTypingIndicator({
  agentWorking = false,
  flat = false,
  label,
  line,
  onWatch,
  participants = [],
  showSenders = false,
  typing = false,
  watchAccessibleLabel,
  watchLabel
}: {
  agentWorking?: boolean
  /** Team Space Slack-style flat transcript layout: align with the 20px left gutter. */
  flat?: boolean
  label: string
  line?: MatrixMessage
  /** Opens the side panel on the agent's own tab (owner 11-11: never by itself). */
  onWatch?: () => void
  participants?: readonly MatrixTypingParticipant[]
  /** Group chats and Team Space channels/conversations show who is typing alongside the bubble. */
  showSenders?: boolean
  typing?: boolean
  watchAccessibleLabel?: string
  watchLabel?: string
}) {
  const { locale } = useI18n()
  const shown = line ? matrixProgressLineText(line.body, line.progress, line.presentation, locale) : ''
  const lines = shown.split('\n').map(value => value.trim()).filter(Boolean)
  const current = lines[0]

  const steps = lines.slice(1).map(value => ({
    done: /^[✓✔]/u.test(value),
    text: value.replace(/^[✓✔•◦]\s*/u, '')
  }))

  const visibleParticipants = showSenders ? participants.slice(0, 3) : []
  const senderLabel = showSenders ? formatMatrixTypingNames(participants.map(participant => participant.name)) : ''
  const singleSender = visibleParticipants.length === 1
  const indentUnderAvatar = showSenders && visibleParticipants.length > 0

  const progressIndent = !indentUnderAvatar
    ? undefined
    : flat
      ? visibleParticipants.length === 2
        ? 'ps-[3.75rem]'
        : visibleParticipants.length >= 3
          ? 'ps-[5.5rem]'
          : undefined
      : singleSender
        ? 'ps-9'
        : visibleParticipants.length === 2
          ? 'ps-12'
          : 'ps-16'

  return (
    <div
      aria-label={label}
      className={cn('flex flex-col items-start gap-1 py-2', flat && 'relative ps-[3.75rem] pe-5')}
      data-matrix-agent-typing={agentWorking && typing ? true : undefined}
      data-matrix-agent-working={agentWorking ? true : undefined}
      data-matrix-typing-indicator
      role="status"
    >
      {senderLabel && (
        <span
          aria-hidden
          className={cn(
            'flex min-w-0 max-w-full',
            !flat && (singleSender ? 'ps-11' : visibleParticipants.length > 1 ? 'ps-1' : undefined)
          )}
          data-matrix-typing-names
        >
          <span className="truncate text-(length:--atum-t-control) font-medium text-(--atum-ink-muted)">
            {senderLabel}
          </span>
        </span>
      )}
      <div className={cn('relative flex max-w-full gap-2', singleSender ? 'items-end' : 'items-center')}>
        {visibleParticipants.length > 0 && (
          <span
            aria-hidden
            className={cn(
              'flex shrink-0 items-center',
              flat
                ? singleSender
                  ? 'absolute -start-10 bottom-0 size-9 justify-center'
                  : 'gap-1'
                : singleSender
                  ? 'w-7 justify-center self-end'
                  : '-space-x-2'
            )}
            data-matrix-typing-avatars
          >
            {visibleParticipants.map(participant => (
              <span
                className={cn(
                  'inline-flex shrink-0',
                  !flat && 'rounded-full',
                  !flat && !singleSender && 'ring-2 ring-(--atum-main-bg,var(--atum-card))'
                )}
                data-matrix-typing-avatar={participant.id}
                key={participant.id}
              >
                <TypingParticipantAvatar
                  className={
                    singleSender
                      ? flat
                        ? 'size-9 shrink-0 text-sm leading-none'
                        : 'size-7 shrink-0 text-[0.6875rem] leading-none'
                      : 'size-6 shrink-0 text-[0.625rem] leading-none'
                  }
                  locale={locale}
                  participant={participant}
                />
              </span>
            ))}
          </span>
        )}
        <TypingBubble />
        {onWatch && watchLabel && (
          <button
            aria-label={watchAccessibleLabel}
            className="ak-btn ak-btn--plain ak-btn--sm shrink-0"
            data-matrix-agent-watch
            onClick={onWatch}
            type="button"
          >
            {watchLabel}
          </button>
        )}
      </div>
      {current && (
        <div
          className={cn('grid max-w-(--composer-width) gap-(--ak-s1)', indentUnderAvatar && 'mt-1', progressIndent)}
          data-matrix-progress-line
        >
          <p className="whitespace-pre-wrap [font:var(--ak-t-body)] text-(--ak-ink-2)">{current}</p>
          {steps.length > 0 && (
            <ul
              className="grid gap-(--ak-s1) rounded-(--ak-r-lg) bg-(--ak-fill-quiet) p-(--ak-s2)"
              data-matrix-steps-list
            >
              {steps.map((step, index) => (
                <li
                  className="flex items-center gap-(--ak-s2) [font:var(--ak-t-caption)] text-(--ak-ink-3)"
                  key={`${step.text}:${index}`}
                >
                  {step.done ? (
                    <Check aria-hidden className="ak-icon ak-icon--sm" />
                  ) : (
                    <span
                      aria-hidden
                      className="size-(--ak-i-sm) rounded-full border border-dotted border-(--ak-ink-3)"
                    />
                  )}
                  <span>{step.text}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * Agent working/typing entry point: renders the unified iMessage-style incoming three-dot typing
 * bubble with any live `io.atum.progress` step line and quiet step card cleanly beneath it.
 * A line with a valid agent-turns/1.5 descriptor is worded in the reader's current language;
 * checklist rows stay as written.
 */
export function MatrixAgentWorking({
  agent,
  avatarMxc,
  companyAI,
  flat,
  id,
  label,
  line,
  name,
  onWatch,
  showSenders,
  typing,
  watchLabel
}: {
  agent?: MatrixAgentView
  avatarMxc?: null | string
  companyAI?: { name: string; principal: string }
  flat?: boolean
  id: string
  line?: MatrixMessage
  name: string
  label: string
  /** Opens the side panel on the agent's own tab (owner 11-11: never by itself). */
  onWatch?: () => void
  showSenders?: boolean
  typing: boolean
  watchLabel?: string
}) {
  return (
    <MatrixTypingIndicator
      agentWorking
      flat={flat}
      label={label}
      line={line}
      onWatch={onWatch}
      participants={[{ agent, avatarMxc, companyAI, id, name }]}
      showSenders={showSenders}
      typing={typing}
      watchLabel={watchLabel}
    />
  )
}
