import { useMemo, useState } from 'react'

import type { MatrixRoom } from '../../shared/matrix'
import type { MatrixDriveRow } from '../../shared/matrix-drive'
import type { MatrixDriveShareBridge } from '../../shared/matrix-drive-share'

import { useDriveShareCopy } from './drive-share-copy'
import { MatrixForwardDialog } from './forward-dialog'
import { type MatrixForwardTarget, matrixForwardTargets } from './forward-targets'
import { directPartner } from './people'

export interface MatrixDriveShareTarget extends MatrixForwardTarget {
  recipientMatrixUser: string
}

/** Two-person chats with a person (never an assistant, an app, a group or a company room). */
export function matrixDriveShareTargets(input: {
  rooms: readonly MatrixRoom[]
  ownerUserId?: string
  defaultAssistantName: string
}): MatrixDriveShareTarget[] {
  const owner = input.ownerUserId

  if (!owner) {
    return []
  }

  return matrixForwardTargets({
    rooms: input.rooms,
    ownerUserId: owner,
    sourceRoomId: '',
    encryptedFile: false,
    defaultAssistantName: input.defaultAssistantName
  }).flatMap(target => {
    const recipientMatrixUser = target.assistant ? undefined : directPartner(target.room, owner)

    return recipientMatrixUser ? [{ ...target, recipientMatrixUser }] : []
  })
}

/** The Drive view's "Send to…": the Forward picker with "Share access" (default) or "Send a copy". */
export function MatrixDriveSendDialog({
  bridge,
  defaultAssistantName,
  driveRevision,
  onClose,
  ownerName,
  ownerUserId,
  rooms,
  row
}: {
  bridge: MatrixDriveShareBridge
  defaultAssistantName: string
  driveRevision: number
  onClose(): void
  ownerName: string
  ownerUserId?: string
  rooms: readonly MatrixRoom[]
  row: Pick<MatrixDriveRow, 'id' | 'name' | 'size'>
}) {
  const copy = useDriveShareCopy()
  const [mode, setMode] = useState<'share' | 'copy'>('share')

  const targets = useMemo(
    () => matrixDriveShareTargets({ rooms, ownerUserId, defaultAssistantName }),
    [defaultAssistantName, ownerUserId, rooms]
  )

  const send = async (target: MatrixForwardTarget) => {
    const recipient = targets.find(item => item.room.id === target.room.id)?.recipientMatrixUser

    if (!recipient) {
      throw new Error(copy.failure.not_direct)
    }

    const result = mode === 'share'
      ? await bridge.share({ rowId: row.id, driveRevision, roomId: target.room.id, recipientMatrixUser: recipient })
      : await bridge.sendCopy({ rowId: row.id, roomId: target.room.id })

    if (!result.ok) {
      throw new Error(copy.failure[result.failure])
    }
  }

  return (
    <MatrixForwardDialog
      drive={{ name: row.name, size: row.size, mode, onMode: setMode }}
      onOpenChange={open => {
        if (!open) {
          onClose()
        }
      }}
      onSend={send}
      open
      sourceName={ownerName}
      targets={targets}
    />
  )
}
