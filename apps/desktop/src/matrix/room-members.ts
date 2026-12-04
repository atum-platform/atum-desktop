import type { Room } from 'matrix-js-sdk'

/** The SDK owns deduplication, retries, and reconciliation with in-flight sync. */
export async function loadMatrixRoomMembers(room: Room | null | undefined): Promise<void> {
  if (room && room.getMyMembership?.() === 'join' && room.membersLoaded?.() !== true) {
    await room.loadMembersIfNeeded?.()
  }
}
