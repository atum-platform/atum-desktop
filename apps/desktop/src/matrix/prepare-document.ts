import { Attachment } from '@matrix-org/matrix-sdk-crypto-wasm'
import { EventType, type MatrixClient, MsgType } from 'matrix-js-sdk'

import { MATRIX_MAX_FILE_BYTES, type MatrixSdkCommand } from '../../shared/matrix'

import { joinedConversation } from './conversations'
import { plainRoomAnswer } from './plain-room'
import { type MatrixPreparedEvent, prepareMatrixEvent } from './prepare-event'

export interface MatrixPrepareDocumentPorts {
  /** The room's ordinary pre-send guard (sdk.ts `preSendGuard`), asked before the upload and again after it. */
  guard(roomId: string): Promise<void>
  /** The ordinary attachment upload (sdk.ts `uploadMatrixAttachment`): ciphertext only, with no file name. */
  upload(ciphertext: Uint8Array): Promise<{ content_uri: string }>
}

/**
 * Prepare one document for an encrypted room without sending it (docs/prepare-owner-document.md): the same
 * encrypted `m.file` an attachment is in such a room (the native attachment cipher, its ciphertext uploaded without a
 * name), made final by `prepareMatrixEvent`. The result is always `m.room.encrypted`, for someone else to send once.
 *
 * Only an encrypted room: one this client cannot confirm as encrypted is refused before anything is uploaded, and the
 * room is asked again after the upload. The name and the bytes leave this device only as ciphertext.
 */
export async function prepareMatrixDocument(
  client: MatrixClient,
  command: Extract<MatrixSdkCommand, { kind: 'prepareDocument' }>,
  ports: MatrixPrepareDocumentPorts
): Promise<MatrixPreparedEvent> {
  const { roomId, name, bytes } = command

  if (typeof name !== 'string' || !/^[^\\/\p{Cc}]{1,200}$/u.test(name) || !name.trim()) {
    throw new Error('matrix_command_invalid')
  }

  // By its tag, not `instanceof`: the bytes are a copy made across the host seam, in whichever realm copied them.
  if (Object.prototype.toString.call(bytes) !== '[object Uint8Array]' || bytes.byteLength > MATRIX_MAX_FILE_BYTES) {
    throw new Error('matrix_file_invalid')
  }

  const room = joinedConversation(client, roomId)
  // Sync can replace the room or change membership while the store, peer guard or SDK key sharing waits.
  // Check membership after the store answers, on the same room the guard reviewed.
  const checkRoom = async () => {
    if ((await plainRoomAnswer(client, room)) !== false || joinedConversation(client, roomId) !== room) {
      throw new Error('matrix_encrypted_room_required')
    }
  }

  const guardRoom = async () => {
    await checkRoom()
    await ports.guard(roomId)
    await checkRoom()
  }

  await guardRoom()

  const encrypted = Attachment.encrypt(bytes)
  let file: Record<string, unknown>

  try {
    const upload = await ports.upload(new Uint8Array(encrypted.encryptedData))

    file = { ...JSON.parse(encrypted.mediaEncryptionInfo!), url: upload.content_uri }
  } finally {
    encrypted.free()
  }

  await guardRoom()
  const prepared = await prepareMatrixEvent(client, room, EventType.RoomMessage, {
    msgtype: MsgType.File,
    body: name,
    info: { mimetype: 'application/octet-stream', size: bytes.byteLength },
    file
  })

  if (prepared.eventType !== EventType.RoomMessageEncrypted) {
    throw new Error('matrix_prepare_unsupported')
  }

  await checkRoom()
  return prepared
}
