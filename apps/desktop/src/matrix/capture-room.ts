import type { MatrixClient, MatrixEvent, Room } from 'matrix-js-sdk'

declare module 'matrix-js-sdk' {
  interface AccountDataEvents {
    'io.atum.capture_room': Record<string, unknown>
  }
}

/**
 * Legacy voice capture rooms carry this Matrix state event and/or are pointed to by this
 * user account-data event. Desktop hides them client-side without leaving or deleting them
 * on the server so history remains intact until Platform runs its retirement migration.
 */
export const MATRIX_CAPTURE_ROOM_EVENT_TYPE = 'io.atum.capture_room'

function isBoundedRoomId(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.startsWith('!') &&
    value.length > 1 &&
    value.length <= 1024 &&
    !/\s/u.test(value)
  )
}

/** The capture room ID stored in user account data `io.atum.capture_room`, if valid. */
export function captureRoomAccountDataId(client: Pick<MatrixClient, 'getAccountData'>): string | null {
  try {
    const content: unknown = client.getAccountData?.(MATRIX_CAPTURE_ROOM_EVENT_TYPE)?.getContent?.()

    if (!content || typeof content !== 'object' || Array.isArray(content)) {
      return null
    }

    const record = content as Record<string, unknown>

    if (isBoundedRoomId(record.room_id)) {
      return record.room_id
    }

    if (isBoundedRoomId(record.roomId)) {
      return record.roomId
    }
  } catch {
    // Malformed or unavailable account data must never break room projection.
  }

  return null
}

/** Whether the room's live state carries a non-redacted `io.atum.capture_room` state event. */
export function hasCaptureRoomStateEvent(room: Pick<Room, 'currentState'> | null | undefined): boolean {
  const state = room?.currentState

  if (!state?.getStateEvents) {
    return false
  }

  const all = state.getStateEvents(MATRIX_CAPTURE_ROOM_EVENT_TYPE) as MatrixEvent | MatrixEvent[] | null | undefined

  if (Array.isArray(all)) {
    return all.some(event => Boolean(event && !event.isRedacted?.()))
  }

  if (all) {
    return !all.isRedacted?.()
  }

  const emptyKey = state.getStateEvents(MATRIX_CAPTURE_ROOM_EVENT_TYPE, '')

  return Boolean(emptyKey && !Array.isArray(emptyKey) && !emptyKey.isRedacted?.())
}

/**
 * Client-side classification for orphaned voice capture rooms: true when the room carries
 * an `io.atum.capture_room` state event OR its `roomId` matches user account data
 * `io.atum.capture_room`. Never leaves or deletes the room on the server.
 */
export function isCaptureRoom(
  client: Pick<MatrixClient, 'getAccountData'>,
  room: Pick<Room, 'roomId' | 'currentState'> | null | undefined,
  accountDataRoomId: string | null = captureRoomAccountDataId(client)
): boolean {
  if (!room) {
    return false
  }

  if (accountDataRoomId && room.roomId === accountDataRoomId) {
    return true
  }

  return hasCaptureRoomStateEvent(room)
}
