import { Button } from '@/components/ui/button'
import { Clock, ShieldLock } from '@/lib/icons'

import type { WaveAApproval } from '../../../../shared/matrix-team-space-board-wave-a'

import type { WaveABoardCopy } from './copy'
import { chip, countdown, useNow } from './parts'

const stateTone: Record<WaveAApproval['state'], string> = {
  pending: 'bg-(--ak-fill-selected) text-(--ak-ink)',
  approved: 'bg-(--ak-fill-quiet) text-(--ak-ink)',
  rejected: 'bg-(--ak-danger-fill) text-(--ak-danger)',
  expired: 'bg-(--ak-fill-quiet) text-(--ak-ink-3)',
  consumed: 'bg-(--ak-fill-quiet) text-(--ak-ink-3)'
}

/**
 * One approval on the card, reviewable in place: what kind of action it unlocks, the requester's summary, the
 * exact payload that will run (pinned by its SHA-256) and how long it stays decidable. A pending approval past
 * its clock reads as expired at once, before the server says so, and can no longer be decided here.
 */
export function ApprovalItem({ approval, busy, copy, onDecide }: {
  approval: WaveAApproval
  busy: boolean
  copy: WaveABoardCopy
  onDecide(decision: 'approve' | 'reject'): void
}) {
  const counting = approval.state === 'pending' || approval.state === 'approved'
  const now = useNow(counting)
  const left = counting ? countdown(approval.expiresAt, now) : null
  const state = counting && !left ? 'expired' : approval.state
  const decidable = approval.canDecide && state === 'pending'
  const payload = approval.payload ? JSON.stringify(approval.payload, null, 2) : null

  return (
    <article
      aria-label={`${copy.approvalKinds[approval.kind]}: ${approval.summary}`}
      className="grid gap-2 rounded-(--ak-r-md) border border-(--atum-panel-line) bg-(--ak-surface) p-3"
      data-wave-a-approval={approval.id}
      data-wave-a-approval-state={state}
    >
      <header className="flex flex-wrap items-center gap-1.5">
        <ShieldLock aria-hidden className="size-4 text-(--ak-ink-3)" />
        <span className="text-[0.8125rem] font-semibold text-(--ak-ink)">{copy.approvalKinds[approval.kind]}</span>
        <span className={`${chip} ${stateTone[state]}`} data-wave-a-approval-badge>{copy.approvalStates[state]}</span>
        {left && (
          <span className={`${chip} ms-auto text-(--ak-ink-3) tabular-nums`} data-wave-a-approval-countdown role="timer">
            <Clock aria-hidden className="size-3.5" />
            {copy.expiresIn(left)}
          </span>
        )}
      </header>
      <p className="text-[0.8125rem] leading-[1.125rem] break-words text-(--ak-ink-2)">{approval.summary}</p>
      <p className="text-[0.6875rem] text-(--ak-ink-3)">{copy.requiredTier[approval.requiredTier]}</p>
      {payload ? (
        <div className="grid gap-1">
          <span className="text-[0.6875rem] font-medium text-(--ak-ink-3)">{copy.payload}</span>
          <pre
            aria-label={copy.payload}
            className="max-h-48 overflow-auto rounded-(--ak-r-sm) bg-(--ak-fill-quiet) p-2 font-mono text-[0.6875rem] leading-4 break-all whitespace-pre-wrap text-(--ak-ink)"
            data-wave-a-approval-payload
            tabIndex={0}
          >
            {payload}
          </pre>
        </div>
      ) : (
        <p className="text-[0.6875rem] text-(--ak-ink-3) italic">{copy.payloadHidden}</p>
      )}
      <p className="flex min-w-0 items-center gap-1 text-[0.6875rem] text-(--ak-ink-3)" title={approval.payloadDigest}>
        <span className="shrink-0">{copy.payloadDigest}</span>
        <code className="min-w-0 truncate font-mono" data-wave-a-approval-digest>{approval.payloadDigest}</code>
      </p>
      {decidable && (
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => onDecide('approve')} size="sm" variant="default">
            {copy.approve}
          </Button>
          <Button disabled={busy} onClick={() => onDecide('reject')} size="sm" variant="outline">
            {copy.reject}
          </Button>
        </div>
      )}
    </article>
  )
}
