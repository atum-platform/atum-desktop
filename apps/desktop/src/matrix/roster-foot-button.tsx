import type { ReactNode } from 'react'

import { useI18n } from '@/i18n'
import { Compass } from '@/lib/icons-core'

type DataAttributes = Record<`data-${string}`, boolean | string>

/** The quiet action row that closes a roster section (owner, 2026-11-27): a dashed circle where an
 * avatar would be, holding the action's glyph, so it reads as an action, never as a person or chat.
 * `foot` names the wrapper's marker; the other `data-*` props land on the button. */
export function RosterFootButton({
  disabled,
  foot,
  icon,
  label,
  onClick,
  ...data
}: { disabled?: boolean; foot: `data-${string}`; icon: ReactNode; label: string; onClick(): void } & DataAttributes) {
  return (
    <div className="atum-row flex h-12 items-center" {...{ [foot]: true }}>
      <button
        className="group flex min-w-0 flex-1 items-center gap-2.5 self-stretch rounded-[inherit] ps-2 pe-2 text-left text-(--atum-ink-muted) hover:text-(--atum-ink) focus-visible:text-(--atum-ink) disabled:opacity-45 disabled:hover:text-(--atum-ink-muted)"
        data-roster-row
        disabled={disabled}
        onClick={onClick}
        type="button"
        {...data}
      >
        <span
          aria-hidden
          className="grid size-7 shrink-0 place-items-center rounded-full border border-dashed border-(--atum-line-strong) group-hover:border-(--atum-ink-faint) group-focus-visible:border-(--atum-ink-faint)"
        >
          {icon}
        </span>
        <span className="min-w-0 flex-1 truncate text-(length:--atum-t-ui) leading-(--atum-lh-ui) font-medium">
          {label}
        </span>
      </button>
    </div>
  )
}

/** The last row of the chats (REQ-CHATS-DISCOVER-FOOTER-01, owner 2026-12-14): the way to find more,
 * as New assistant closes the Assistants. Same place, label and glyph as the rail's Discover. */
export function DiscoverRosterButton({ onClick }: { onClick(): void }) {
  const { t } = useI18n()

  return (
    <RosterFootButton
      data-atum-roster-discover
      foot="data-atum-chats-foot"
      icon={<Compass className="size-3.5" />}
      label={t.matrixShell.discover}
      onClick={onClick}
    />
  )
}
