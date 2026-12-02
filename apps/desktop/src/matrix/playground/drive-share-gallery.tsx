import { useState } from 'react'

import type { MatrixRoom } from '../../../shared/matrix'
import type { DriveShareReceipt, MatrixDriveShareBridge, MatrixDriveShareView } from '../../../shared/matrix-drive-share'
import { MatrixDriveShareCard } from '../drive-share-card'
import { MatrixDriveSendDialog } from '../drive-share-dialog'
import { $driveShareViews } from '../drive-share-store'

const A = '@user-a1b2c3d4:atum.test'
const B = '@user-b1b2c3d4:atum.test'

// contracts/atum-identity-forward-v1/fixtures/receipt.*.json
const receipt: DriveShareReceipt = {
  schemaVersion: 1, grantId: '91000000-0000-4000-8000-f00000000001', role: 'recipient', state: 'active', revision: 2,
  kind: 'file', counterpartMatrixUser: A, name: 'Q4 budget.pdf', createdAtMs: 1764547200000, activatedAtMs: 1764547201000
}

const CARDS: Array<{ label: string; grantId: string; view: MatrixDriveShareView }> = [
  { label: 'Sender · active', grantId: '91000000-0000-4000-8000-0000000000c1',
    view: { state: 'active', receipt: { ...receipt, role: 'grantor', counterpartMatrixUser: B } } },
  { label: 'Recipient · active', grantId: '91000000-0000-4000-8000-0000000000c2', view: { state: 'active', receipt } },
  { label: 'Revoked', grantId: '91000000-0000-4000-8000-0000000000c3',
    view: { state: 'revoked', receipt: { ...receipt, state: 'revoked', revision: 3 } } },
  { label: 'Unavailable', grantId: '91000000-0000-4000-8000-0000000000c4', view: { state: 'unavailable' } }
]

const rooms = [{
  id: '!dmab0001:atum.test', name: 'Bảo Trần', membership: 'join', direct: true,
  participants: [{ userId: A, membership: 'join' }, { userId: B, membership: 'join' }]
}] as unknown as MatrixRoom[]

const bridge: MatrixDriveShareBridge = {
  available: async () => true,
  share: async () => ({ ok: true, value: { grantId: receipt.grantId, eventId: '$e' } }),
  sendCopy: async () => ({ ok: true, value: { eventId: '$c' } }),
  receipt: async () => ({ state: 'active', receipt }),
  open: async () => ({ ok: true, value: { name: 'Q4 budget.pdf' } }),
  revoke: async () => ({ ok: true, value: { state: 'revoked' } }),
  sharedByMe: async () => ({ ok: true, value: [] })
}

/** identity-forward/1's card states and the Drive file picker, on contract fixtures. */
export function PlaygroundDriveShare({ picker }: { picker: boolean }) {
  useState(() => {
    for (const card of CARDS) {
      $driveShareViews.setKey(card.grantId, card.view)
    }

    return true
  })

  return (
    <div className="mx-auto grid w-full max-w-md gap-4 p-8" data-playground-drive-share>
      {CARDS.map(card => (
        <section className="grid gap-1.5" key={card.grantId}>
          <p className="text-xs font-semibold text-(--atum-ink-muted)">{card.label}</p>
          <MatrixDriveShareCard grantId={card.grantId} />
        </section>
      ))}
      {picker && (
        <MatrixDriveSendDialog
          bridge={bridge}
          defaultAssistantName="Atum"
          driveRevision={1}
          onClose={() => {}}
          ownerName="You"
          ownerUserId={A}
          rooms={rooms}
          row={{ id: '91000000-0000-4000-8000-0000000000d1', name: 'Q4 budget.pdf', size: 482113 }}
        />
      )}
    </div>
  )
}
