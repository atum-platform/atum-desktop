import { useCallback, useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { File } from '@/lib/icons'

import type { DriveShareReceipt } from '../../shared/matrix-drive-share'

import { useDriveShareCopy } from './drive-share-copy'
import { $driveShareViews, readDriveShare, useDriveShareAvailable } from './drive-share-store'

/** This person's live shares from me, newest first. Ended ones are history, not something to act on. */
export function sharedWithPerson(items: readonly DriveShareReceipt[], userId: string): DriveShareReceipt[] {
  return items
    .filter(item => item.role === 'grantor' && item.counterpartMatrixUser === userId && item.state === 'active')
    .sort((left, right) => (right.activatedAtMs ?? right.createdAtMs) - (left.activatedAtMs ?? left.createdAtMs))
}

/**
 * "Shared by me" in a person chat's info panel: each file still shared with this person, with Stop sharing.
 * Hidden while the platform does not advertise identity-forward/1, and when nothing is shared.
 */
export function MatrixDriveSharedByMe({ userId }: { userId: string }) {
  const copy = useDriveShareCopy()
  const available = useDriveShareAvailable()
  const [items, setItems] = useState<DriveShareReceipt[]>([])
  const [stopping, setStopping] = useState<DriveShareReceipt>()

  const load = useCallback(async () => {
    const shares = window.atumMatrix.driveShares
    const result = shares ? await shares.sharedByMe().catch(() => undefined) : undefined

    setItems(result?.ok ? sharedWithPerson(result.value, userId) : [])
  }, [userId])

  useEffect(() => {
    if (available) {
      void load()
    }
  }, [available, load])

  if (!available || !items.length) {
    return null
  }

  return (
    <section aria-label={copy.sharedByMe} data-matrix-drive-shared-by-me>
      <h3 className="ak-section">{copy.sharedByMe}</h3>
      <div className="ak-group ak-group--plain">
        {items.map(item => (
          <div className="ak-row" data-matrix-drive-shared-by-me-row={item.grantId} key={item.grantId}>
            <span className="grid size-8 shrink-0 place-items-center rounded-(--ak-r-md) bg-(--ak-sunk) text-(--ak-ink-3)">
              <File aria-hidden className="size-4" />
            </span>
            <span className="ak-row-main">
              <span className="truncate [font:var(--ak-t-body-strong)]">{item.name ?? copy.sharedFile}</span>
            </span>
            <Button onClick={() => setStopping(item)} size="sm" type="button" variant="ghost">
              {copy.stopSharing}
            </Button>
          </div>
        ))}
      </div>
      <ConfirmDialog
        cancelLabel={copy.cancel}
        confirmLabel={copy.stopConfirm}
        description={copy.copiesStay}
        destructive
        dismissOnConfirm
        onClose={() => setStopping(undefined)}
        onConfirm={async () => {
          const target = stopping

          const result = target && window.atumMatrix.driveShares
            ? await window.atumMatrix.driveShares.revoke(target.grantId)
            : { ok: false as const, failure: 'unavailable' as const }

          if (!result.ok) {
            throw new Error(copy.failure[result.failure])
          }

          if (target) {
            $driveShareViews.setKey(target.grantId, { state: 'revoked', receipt: { ...target, state: 'revoked' } })
            void readDriveShare(target.grantId)
          }

          await load()
        }}
        open={Boolean(stopping)}
        title={copy.stopTitle}
      />
    </section>
  )
}
