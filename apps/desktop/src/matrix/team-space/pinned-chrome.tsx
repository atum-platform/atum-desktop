import { Tip } from '@/components/ui/tooltip'
import { PinFilled } from '@/lib/icons-core'

import { usePinnedMessagesCopy } from './pinned-copy'

/** The channel-header control stays visible at zero so the shared return path is discoverable. */
export function PinnedMessagesButton({ count, onClick, open }: { count: number; onClick(): void; open: boolean }) {
  const copy = usePinnedMessagesCopy()
  const label = count ? copy.pinnedMessageCount(count) : copy.pinnedMessages

  return (
    <Tip label={label}>
      <button
        aria-expanded={open}
        aria-label={label}
        className="ak-btn ak-btn--plain ak-btn--sm gap-1 px-2"
        data-matrix-pinned-button
        onClick={onClick}
        type="button"
      >
        <PinFilled aria-hidden className="size-4" />
        <span className="text-xs font-medium tabular-nums">{count}</span>
      </button>
    </Tip>
  )
}

/** The quiet shared marker shown on every currently pinned message. */
export function PinnedMessageMarker() {
  const copy = usePinnedMessagesCopy()

  return (
    <Tip label={copy.pinnedMessage}>
      <span
        aria-label={copy.pinnedMessage}
        className="inline-flex items-center text-(--atum-ink-faint)"
        data-matrix-pinned-marker
        role="img"
      >
        <PinFilled aria-hidden className="size-3.5" />
      </span>
    </Tip>
  )
}
