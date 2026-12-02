import { EventType, type MatrixClient, type Room } from 'matrix-js-sdk'

import {
  DRIVE_SHARE_EVENT_KEY,
  driveShareEventContent,
  driveShareTransactionId,
  type MatrixDriveShareSdkCommand
} from '../../shared/matrix-drive-share'

import { sendWithTransaction } from './turn'

/**
 * Send the exact event the platform's prepare returned (identity-forward/1 section 4.2). Nothing here builds
 * the event: the content must be the closed shape, the transaction ID must be `atum-ds-<requestId>`, and the
 * room must still be a two-person room with this account in it. The same transaction ID returns the same
 * event, so a retry never sends a second share.
 */
export async function sendDriveShareEvent(
  client: MatrixClient,
  room: Room,
  command: Pick<MatrixDriveShareSdkCommand, 'content' | 'matrixTransactionId'>
): Promise<string> {
  const parsed = driveShareEventContent.safeParse(command.content)
  const ownId = client.getUserId()
  const members = room.getMembers().filter(member => ['join', 'invite'].includes(member.membership ?? ''))
  const requestId = command.matrixTransactionId.slice('atum-ds-'.length)

  let transaction: string | undefined

  try {
    transaction = driveShareTransactionId(requestId)
  } catch {
    transaction = undefined
  }

  if (
    !parsed.success ||
    transaction !== command.matrixTransactionId ||
    !ownId ||
    members.length !== 2 ||
    !members.some(member => member.userId === ownId && member.membership === 'join') ||
    !room.maySendMessage()
  ) {
    throw new Error('matrix_drive_share_invalid')
  }

  const content = {
    msgtype: parsed.data.msgtype,
    body: parsed.data.body,
    [DRIVE_SHARE_EVENT_KEY]: { ...parsed.data[DRIVE_SHARE_EVENT_KEY] }
  }

  return sendWithTransaction(client, room.roomId, command.matrixTransactionId, () =>
    client.sendEvent(room.roomId, EventType.RoomMessage, content as never, command.matrixTransactionId))
}
