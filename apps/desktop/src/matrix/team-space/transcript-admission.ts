import type { MatrixRoom } from '../../../shared/matrix'

export interface CompanyTranscriptAdmissionInput {
  /** The open room, as this window's room list projects it. */
  room: Pick<MatrixRoom, 'id' | 'companyChannel' | 'companyConversation' | 'companyPrivateCos' | 'companyPrivateCosClaim'> | undefined
  /** The company the workspace shows. */
  companyId: string | undefined
  /** The ready, joined rooms the selected company's current Shell directories admit. */
  admittedRoomIds: readonly string[]
  /** Whether those directories have answered for this company (channels, and conversations when offered). */
  directoryReady: boolean
}

/**
 * Whether the open channel or company conversation may show its transcript: only while the current Shell
 * directory of the selected company names it. Matrix membership and the room's creation binding are not
 * authority. Before the directory answers, after it drops the room, or for another company's room, the
 * transcript stays closed. A converted group DM is admitted by the channel directory under its same room.
 *
 * Rooms that are not directory rooms (private CoS, notes to self) keep their own checks.
 */
export function companyTranscriptAdmitted({ room, companyId, admittedRoomIds, directoryReady }: CompanyTranscriptAdmissionInput): boolean {
  const binding = room?.companyChannel ?? room?.companyConversation

  if (!room || !binding || room.companyPrivateCos || room.companyPrivateCosClaim) {
    return true
  }

  return directoryReady && binding.companyId === companyId && admittedRoomIds.includes(room.id)
}
