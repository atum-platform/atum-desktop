import { useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import { DisclosureCaret } from '@/components/ui/disclosure-caret'
import { useI18n } from '@/i18n'
import { Check, Terminal, X } from '@/lib/icons'

import type { MatrixCommand } from '../../shared/matrix'
import type { MatrixNativeMacBridge } from '../../shared/matrix-native-mac'
import { matrixNativeMacCopy } from '../../shared/matrix-native-mac-copy'

import {
  type MatrixNativeApproval,
  matrixNativeApproval,
  type MatrixNativeApprovalState,
  NATIVE_APPROVE_KEY,
  NATIVE_DENY_KEY
} from './native-approval-predicate'

export {
  type MatrixNativeApproval,
  matrixNativeApproval,
  type MatrixNativeApprovalState,
  NATIVE_APPROVE_KEY,
  NATIVE_DENY_KEY
}

type Phase = 'idle' | 'approving' | 'denying' | 'failed' | 'unavailable'

/**
 * The card (Atum Kit Ask): what will run and where, the command on one line (all of it and the
 * reason one click away), Approve and Deny. Once answered it keeps one quiet line.
 */
export function MatrixNativeApprovalCard({
  approval,
  bridge = window.atumMatrix?.nativeMac,
  eventId,
  roomId,
  send = command => window.atumMatrix.command(command)
}: {
  approval: MatrixNativeApproval
  bridge?: MatrixNativeMacBridge
  eventId: string
  roomId: string
  send?: (command: MatrixCommand) => Promise<unknown>
}) {
  const { locale } = useI18n()
  const copy = matrixNativeMacCopy[locale].approval
  const [open, setOpen] = useState(false)
  const [phase, setPhase] = useState<Phase>('idle')
  const [answered, setAnswered] = useState<'approved' | 'denied'>()
  const detailsId = useId()
  const state = answered ?? approval.state

  const answer = async (key: string, result: 'approved' | 'denied') => {
    setPhase(result === 'approved' ? 'approving' : 'denying')

    try {
      if (result === 'approved') {
        const presence = await bridge?.confirmCommand(approval.command)

        if (presence !== 'confirmed') {
          setPhase(presence === 'declined' ? 'idle' : 'unavailable')

          return
        }
      }

      await send({ kind: 'react', roomId, eventId, key, reacted: true })
      setAnswered(result)
      setPhase('idle')
    } catch {
      setPhase('failed')
    }
  }

  const busy = phase === 'approving' || phase === 'denying'
  const asking = state === 'waiting'

  return (
    <section aria-label={copy.label} className="ak-ask w-full" data-matrix-native-approval={state}>
      <div className="ak-ask-head">
        <span className="ak-ask-mark">
          <Terminal aria-hidden className="ak-icon" />
        </span>
        <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)]">
          <p className="ak-ask-title">{copy.title}</p>
          <button
            aria-controls={open ? detailsId : undefined}
            aria-expanded={open}
            aria-label={copy.showAll}
            className="ak-ask-body flex min-w-0 items-center gap-1 text-start"
            data-matrix-native-approval-toggle
            onClick={() => setOpen(value => !value)}
            type="button"
          >
            <code className="min-w-0 truncate font-mono" data-matrix-native-approval-command>
              {approval.command}
            </code>
            <DisclosureCaret className="shrink-0 text-(--ak-ink-3)" open={open} />
          </button>
        </div>
      </div>
      {open && (
        <div className="grid gap-(--ak-s2) ps-11" id={detailsId}>
          <pre
            className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-(--ak-r-md) bg-(--ak-sunk) px-(--ak-s3) py-(--ak-s2) font-mono [font-size:12px] text-(--ak-ink)"
            data-matrix-native-approval-full
          >
            {approval.command}
          </pre>
          {approval.reason && (
            <p className="[font:var(--ak-t-callout)] text-(--ak-ink-3)">
              {copy.why}: {approval.reason}
            </p>
          )}
        </div>
      )}
      <div className="ak-ask-actions items-center">
        {state === 'approved' ? (
          <span className="ak-ask-line ak-ask-line--ok" role="status">
            <Check aria-hidden className="ak-icon" />
            {copy.approved}
          </span>
        ) : state === 'denied' ? (
          <span className="ak-ask-line" role="status">
            <X aria-hidden className="ak-icon" />
            {copy.denied}
          </span>
        ) : state === 'closed' ? (
          <span className="ak-ask-line" role="status">
            {copy.closed}
          </span>
        ) : phase === 'approving' ? (
          <span className="ak-ask-line" role="status">
            {copy.confirming}
          </span>
        ) : (
          <>
            {phase !== 'unavailable' && (
              <Button
                className="ak-btn ak-btn--primary ak-btn--sm"
                data-matrix-native-approval-approve
                disabled={busy || state !== 'waiting'}
                onClick={() => void answer(NATIVE_APPROVE_KEY, 'approved')}
                size="sm"
              >
                {copy.approve}
              </Button>
            )}
            <Button
              className="ak-btn ak-btn--plain ak-btn--sm"
              data-matrix-native-approval-deny
              disabled={busy || state !== 'waiting'}
              onClick={() => void answer(NATIVE_DENY_KEY, 'denied')}
              size="sm"
              variant="text"
            >
              {copy.deny}
            </Button>
          </>
        )}
      </div>
      {asking && (phase === 'failed' || phase === 'unavailable') && (
        <p
          className="ps-11 [font:var(--ak-t-callout)] text-(--ak-ink-3)"
          data-matrix-native-approval-note
          role="status"
        >
          {phase === 'failed' ? copy.sendFailed : copy.unavailable}
        </p>
      )}
    </section>
  )
}
