import { useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { NoticeBand } from '@/components/ui/error-state'
import { Loader } from '@/components/ui/loader'
import { useI18n } from '@/i18n'

import type { MatrixSnapshot } from '../../shared/matrix'
import { matrixApprovalCopy } from '../../shared/matrix-approval-copy'
import type { MatrixApprovalView } from '../../shared/matrix-security'

/** A wait this long with no answer from the other device says what it needs. */
export const MATRIX_APPROVAL_SLOW_MS = 20_000

function useApprovalCopy() {
  return matrixApprovalCopy(useI18n().locale)
}

/** Whether `since` is older than `ms`, re-checked while it is not. */
function useOlderThan(since: number, ms: number): boolean {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (now - since >= ms) {
      return
    }

    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(0, since + ms - now))

    return () => window.clearTimeout(timer)
  }, [ms, now, since])

  return now - since >= ms
}

/**
 * Safe status view for the requesting device inside normal UI (C4B-1 §3.1).
 * SAS numbers and confirmation gestures live exclusively inside main's isolated local security sheet.
 */
export function MatrixApprovalRequest({
  approval,
  onNoDevice,
  onUseKey
}: {
  approval: MatrixApprovalView
  onNoDevice(): void
  onUseKey(): void
}) {
  const copy = useApprovalCopy()
  const device = approval.deviceName ?? copy.otherDevice
  const slow = useOlderThan(approval.since, MATRIX_APPROVAL_SLOW_MS)
  const [pending, setPending] = useState(false)
  const ended = ['mismatch', 'declined', 'timeout', 'failed'].includes(approval.state)

  const openApprovalSheet = () => {
    setPending(true)
    void window.atumMatrix?.securitySheet
      ?.open({ kind: 'approval' })
      .catch(() => {})
      .finally(() => setPending(false))
  }

  const ending = {
    mismatch: copy.mismatch,
    declined: copy.declined,
    timeout: copy.timeout,
    failed: copy.failed
  } as const

  return (
    <div className="flex flex-col gap-3 text-start" data-matrix-approval-request={approval.state}>
      {approval.state === 'waiting' && (
        <>
          <p className="text-(--atum-ink-muted)">{copy.requestWaiting(device)}</p>
          <div className="flex items-center gap-2 text-(--atum-ink-muted)" role="status">
            <Loader aria-hidden="true" className="size-4" role="presentation" size="sm" />
            {slow ? copy.slow : null}
          </div>
        </>
      )}

      {approval.state === 'compare' && (
        <>
          <p className="text-(--atum-ink-muted)">{copy.requestCompare(device)}</p>
          <Button
            className="self-start"
            data-matrix-open-approval-sheet
            disabled={pending}
            onClick={openApprovalSheet}
            size="sm"
          >
            {approval.confirm ? copy.picked : copy.itsMe}
          </Button>
        </>
      )}

      {approval.state === 'unlocking' && (
        <div className="flex items-center gap-2 text-(--atum-ink-muted)" role="status">
          <Loader aria-hidden="true" className="size-4" role="presentation" size="sm" />
          {copy.unlocking}
        </div>
      )}

      {approval.state === 'done' && (
        <p className="text-(--atum-ink-muted)" role="status">
          {copy.done}
        </p>
      )}

      {ended && (
        <div className="flex flex-col items-start gap-2">
          <NoticeBand role="status" tone="notice">
            {ending[approval.state as keyof typeof ending]}
          </NoticeBand>
          <Button disabled={pending} onClick={openApprovalSheet} size="sm">
            {copy.tryAgain}
          </Button>
        </div>
      )}

      {approval.state !== 'done' && approval.state !== 'unlocking' && (
        <p className="flex flex-wrap items-center gap-x-1 text-(length:--atum-t-caption) text-(--atum-ink-muted)">
          <Button className="h-auto px-0" onClick={onUseKey} size="sm" variant="text">
            {copy.useKey}
          </Button>
          <span aria-hidden="true">·</span>
          <Button className="h-auto px-0" onClick={onNoDevice} size="sm" variant="text">
            {copy.noOtherDevice}
          </Button>
        </p>
      )}
    </div>
  )
}

/**
 * Safe status prompt for the approving device inside normal UI (C4B-1 §3.1).
 * Never renders SAS choices or invokes direct approval routes; opens main's isolated local
 * security sheet for the actual user decision and SAS match.
 */
export function MatrixApprovalSheet({
  open: shown,
  snapshot
}: {
  open?: boolean
  snapshot: Pick<MatrixSnapshot, 'security'>
}) {
  const copy = useApprovalCopy()
  const approval = snapshot.security?.approval
  const [dismissed, setDismissed] = useState<number>()
  const open = approval?.role === 'approve' && approval.since !== dismissed && (shown ?? true)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const sheet = window.atumMatrix?.securitySheet
  const name = approval?.deviceName ?? copy.newDevice

  useEffect(() => {
    setFailed(false)
    setPending(false)
  }, [approval?.state])

  const run = (work: () => Promise<unknown> | undefined) => {
    setPending(true)
    setFailed(false)
    void Promise.resolve(work())
      .catch(() => setFailed(true))
      .finally(() => setPending(false))
  }

  const close = () => {
    setDismissed(approval?.since)
    run(() => sheet?.cancel())
  }
  const openSecuritySheet = () =>
    run(async () => {
      if (!sheet) {
        throw new Error('matrix_security_sheet_unavailable')
      }

      const result = await sheet.open({ kind: 'approval' })

      if (result.status !== 'opened') {
        throw new Error(result.code)
      }
    })

  const content = useRef<HTMLDivElement>(null)
  const live = approval && ['asked', 'waiting', 'compare', 'unlocking'].includes(approval.state)

  return (
    <Dialog onOpenChange={value => !value && !pending && close()} open={open}>
      <DialogContent
        className="atum-sheet max-w-[28rem]"
        data-matrix-approval-sheet={approval?.state}
        onOpenAutoFocus={event => {
          event.preventDefault()
          content.current?.focus({ preventScroll: true })
        }}
        ref={content}
        showCloseButton={false}
        tabIndex={-1}
      >
        <DialogHeader>
          <DialogTitle>{copy.approveTitle}</DialogTitle>
          <DialogDescription>{name}</DialogDescription>
        </DialogHeader>

        {approval?.state === 'asked' && <p className="mt-4 text-(--atum-ink-muted)">{copy.approveAsk}</p>}

        {approval?.state === 'waiting' && (
          <div className="mt-4 flex items-center gap-2 text-(--atum-ink-muted)" role="status">
            <Loader aria-hidden="true" className="size-4" role="presentation" size="sm" />
            {copy.approveWaiting}
          </div>
        )}

        {approval?.state === 'compare' && !approval.picked && (
          <p className="mt-4 text-(--atum-ink-muted)">{copy.approveBody}</p>
        )}

        {approval?.state === 'compare' && approval.picked && (
          <div
            className="mt-4 flex items-center gap-2 text-(--atum-ink-muted)"
            data-matrix-approval-tap-there
            role="status"
          >
            <Loader aria-hidden="true" className="size-4" role="presentation" size="sm" />
            {copy.approveTapThere(approval.deviceName)}
          </div>
        )}

        {approval?.state === 'unlocking' && (
          <div className="mt-4 flex items-center gap-2 text-(--atum-ink-muted)" role="status">
            <Loader aria-hidden="true" className="size-4" role="presentation" size="sm" />
            {copy.sending}
          </div>
        )}

        {approval?.state === 'done' && <p className="mt-4 text-(--atum-ink-muted)">{copy.approved(name)}</p>}
        {approval?.state === 'mismatch' && <p className="mt-4 text-(--atum-ink-muted)">{copy.approveMismatch}</p>}
        {approval?.state === 'declined' && <p className="mt-4 text-(--atum-ink-muted)">{copy.approveDeclined}</p>}
        {approval?.state === 'timeout' && <p className="mt-4 text-(--atum-ink-muted)">{copy.timeout}</p>}
        {approval?.state === 'failed' && (
          <p className="mt-4 text-(--atum-ink-muted)" data-matrix-approval-failed role="status">
            {approval.failure === 'there'
              ? copy.approveUnfinished(approval.deviceName)
              : copy.approveFailed(approval.deviceName)}
          </p>
        )}

        {failed && (
          <NoticeBand className="mt-3" role="status" tone="failure">
            {copy.actionFailed}
          </NoticeBand>
        )}

        {live && <p className="mt-4 text-(length:--atum-t-caption) text-(--atum-ink-faint)">{copy.footer}</p>}

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          {live ? (
            <>
              <Button disabled={pending} onClick={close} variant="text">
                {copy.close}
              </Button>
              <Button data-matrix-open-approval-sheet disabled={pending} onClick={openSecuritySheet}>
                {copy.itsMe}
              </Button>
            </>
          ) : (
            <>
              <Button disabled={pending} onClick={close} variant={approval?.state === 'timeout' ? 'text' : undefined}>
                {copy.close}
              </Button>
              {(approval?.state === 'timeout' || approval?.state === 'declined' || approval?.state === 'mismatch') && (
                <Button data-matrix-open-approval-sheet disabled={pending} onClick={openSecuritySheet}>
                  {approval.state === 'timeout' ? copy.tryAgain : copy.signThatOut}
                </Button>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
