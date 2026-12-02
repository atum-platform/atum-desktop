import { type ReactNode, useState } from 'react'

import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Loader } from '@/components/ui/loader'
import { File } from '@/lib/icons'

import type { MatrixDriveShareView } from '../../shared/matrix-drive-share'

import { type MatrixDriveShareCopy, useDriveShareCopy } from './drive-share-copy'
import { $driveShareViews, readDriveShare, useDriveShareView } from './drive-share-store'

/** What one card shows. Pure, so every state is testable without a bridge. */
export function driveShareCardModel(
  view: MatrixDriveShareView | 'loading' | undefined,
  copy: MatrixDriveShareCopy
): { name: string; line: string; tone: 'normal' | 'muted'; action?: 'open' | 'stop' } {
  if (view === undefined || view === 'loading') {
    return { name: copy.sharedFile, line: copy.loading, tone: 'muted' }
  }

  if (view.state === 'unavailable') {
    return { name: copy.sharedFile, line: copy.unavailable, tone: 'muted' }
  }

  // The name only ever comes from the authenticated receipt, never from the room event.
  const name = view.receipt?.name ?? copy.sharedFile

  if (view.state === 'revoked') {
    return { name, line: copy.revoked, tone: 'muted' }
  }

  return view.receipt.role === 'grantor'
    ? { name, line: copy.sharedState, tone: 'normal', action: 'stop' }
    : { name, line: copy.shared, tone: 'normal', action: 'open' }
}

/**
 * The card for an `io.atum.drive_share` message. Sender: the file, "Shared, can be revoked", and Stop
 * sharing (confirmed once). Recipient: Open, which streams the file in ranges through main. Both: "Access
 * was removed" after a revoke, "Not available" for anything the platform will not say more about.
 */
export function MatrixDriveShareCard({ grantId, meta }: { grantId: string; meta?: ReactNode }) {
  const copy = useDriveShareCopy()
  const view = useDriveShareView(grantId, true)
  const model = driveShareCardModel(view, copy)
  const [confirming, setConfirming] = useState(false)
  const [opening, setOpening] = useState(false)
  const [notice, setNotice] = useState<string>()

  const open = async () => {
    const shares = window.atumMatrix.driveShares

    if (!shares || opening) {
      return
    }

    setOpening(true)
    setNotice(undefined)

    try {
      const result = await shares.open(grantId)

      if (!result.ok) {
        setNotice(copy.failure[result.failure])

        if (result.failure === 'revoked' || result.failure === 'item_unavailable') {
          await readDriveShare(grantId)
        }
      }
    } catch {
      setNotice(copy.failure.unavailable)
    } finally {
      setOpening(false)
    }
  }

  const stop = async () => {
    const shares = window.atumMatrix.driveShares
    const result = shares ? await shares.revoke(grantId) : { ok: false as const, failure: 'unavailable' as const }

    if (!result.ok) {
      throw new Error(copy.failure[result.failure])
    }

    const current = $driveShareViews.get()[grantId]
    $driveShareViews.setKey(grantId, {
      state: result.value.state === 'revoked' ? 'revoked' : 'unavailable',
      ...(current && current !== 'loading' && 'receipt' in current && current.receipt ? { receipt: current.receipt } : {})
    } as MatrixDriveShareView)
    void readDriveShare(grantId)
  }

  return (
    <div
      className="atum-file-card flex max-w-80 min-w-56 items-center gap-2.5 py-2 ps-2.5 pe-1.5"
      data-matrix-drive-share={view === undefined || view === 'loading' ? 'loading' : view.state}
    >
      <span className="grid size-8 shrink-0 place-items-center rounded-(--ak-r-md) bg-(--ak-sunk,var(--atum-sunk)) text-(--atum-ink-muted)">
        <File aria-hidden className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span
          className={`block truncate text-(length:--atum-t-control) font-semibold ${model.tone === 'muted' ? 'text-(--atum-ink-muted)' : 'text-(--atum-ink)'}`}
          data-matrix-drive-share-name
        >
          {model.name}
        </span>
        <span className="flex items-center gap-2 text-(length:--atum-t-label) text-(--atum-ink-muted)">
          <span className="truncate" data-matrix-drive-share-line role="status">{notice ?? model.line}</span>
          {meta && <span className="ms-auto shrink-0">{meta}</span>}
        </span>
      </span>
      {model.action === 'open' && (
        <Button data-matrix-drive-share-open disabled={opening} onClick={() => void open()} size="sm" type="button" variant="secondary">
          {opening ? <Loader size="sm" /> : null}
          {opening ? copy.opening : copy.open}
        </Button>
      )}
      {model.action === 'stop' && (
        <>
          <Button data-matrix-drive-share-stop onClick={() => setConfirming(true)} size="sm" type="button" variant="ghost">
            {copy.stopSharing}
          </Button>
          <ConfirmDialog
            cancelLabel={copy.cancel}
            confirmLabel={copy.stopConfirm}
            description={copy.copiesStay}
            destructive
            dismissOnConfirm
            onClose={() => setConfirming(false)}
            onConfirm={stop}
            open={confirming}
            title={copy.stopTitle}
          />
        </>
      )}
    </div>
  )
}
