import { type EventTimeline, type MatrixEvent, NotificationCountType, type Room } from 'matrix-js-sdk'

import type { MatrixMessage, MatrixRoom, MatrixRoomAppBot } from '../../shared/matrix'
import { matrixSnapshotValueEqual, stampMatrixSnapshotValue } from '../../shared/matrix-snapshot-lanes'

export interface RoomProjectionGuard {
  room: Room
  membership: string
  name: string
  liveTimeline: EventTimeline
  liveEventCount: number
  liveLastEventId: string | undefined
  pendingCount: number
  unreadTotal: number
  unreadHighlight: number
  plainVerdict: boolean | 'asking' | undefined
  plainNeedsAsk: boolean
  hasEncryptionState: boolean
  membersPartial: boolean
  direct: boolean
  replaced: boolean
  appBot: MatrixRoomAppBot | undefined
  companyPrivateCosAgent: string | undefined
  threadCount: number
  joinedMemberCount: number
  invitedMemberCount: number
  favouriteTag: boolean
  favouriteOrder: unknown
  lowPriorityTag: boolean
  markedUnread: boolean
  modelAccountData: MatrixEvent | undefined
  titleAccountData: MatrixEvent | undefined
  lookAccountData: MatrixEvent | undefined
  legacyMovedAccountData: MatrixEvent | undefined
  readyForDecrypt: boolean
}

export interface CachedRoomProjection {
  guard: RoomProjectionGuard
  projected: MatrixRoom
  needsPreviewBackfill: boolean
  previewUnreadable: boolean
}

function sameAppBot(left: MatrixRoomAppBot | undefined, right: MatrixRoomAppBot | undefined): boolean {
  if (left === right) {
    return true
  }

  if (!left || !right) {
    return false
  }

  return (
    left.appId === right.appId &&
    left.botUserId === right.botUserId &&
    left.current === right.current &&
    left.pointer === right.pointer &&
    left.hidden === right.hidden
  )
}

function sameStringList(left: readonly string[] | undefined, right: readonly string[] | undefined): boolean {
  const a = left ?? []
  const b = right ?? []

  if (a.length !== b.length) {
    return false
  }

  for (let index = 0; index < a.length; index++) {
    if (a[index] !== b[index]) {
      return false
    }
  }

  return true
}

function sameRoomGuard(
  previous: RoomProjectionGuard,
  next: RoomProjectionGuard,
  previewUnreadable: boolean
): boolean {
  if (
    previous.room !== next.room ||
    previous.membership !== next.membership ||
    previous.name !== next.name ||
    previous.liveTimeline !== next.liveTimeline ||
    previous.liveEventCount !== next.liveEventCount ||
    previous.liveLastEventId !== next.liveLastEventId ||
    previous.pendingCount !== next.pendingCount ||
    previous.unreadTotal !== next.unreadTotal ||
    previous.unreadHighlight !== next.unreadHighlight ||
    previous.plainVerdict !== next.plainVerdict ||
    previous.hasEncryptionState !== next.hasEncryptionState ||
    previous.membersPartial !== next.membersPartial ||
    previous.direct !== next.direct ||
    previous.replaced !== next.replaced ||
    previous.companyPrivateCosAgent !== next.companyPrivateCosAgent ||
    previous.threadCount !== next.threadCount ||
    previous.joinedMemberCount !== next.joinedMemberCount ||
    previous.invitedMemberCount !== next.invitedMemberCount ||
    previous.favouriteTag !== next.favouriteTag ||
    previous.favouriteOrder !== next.favouriteOrder ||
    previous.lowPriorityTag !== next.lowPriorityTag ||
    previous.markedUnread !== next.markedUnread ||
    previous.modelAccountData !== next.modelAccountData ||
    previous.titleAccountData !== next.titleAccountData ||
    previous.lookAccountData !== next.lookAccountData ||
    previous.legacyMovedAccountData !== next.legacyMovedAccountData ||
    !sameAppBot(previous.appBot, next.appBot)
  ) {
    return false
  }

  // If a room had an unreadable preview while offline/degraded and we just became ready,
  // re-project so `decryptEventIfNeeded` runs for that preview.
  if (previewUnreadable && !previous.readyForDecrypt && next.readyForDecrypt) {
    return false
  }

  return true
}

/**
 * Per-room dirty-set tracker + structural projection cache for `startMatrixSdk`.
 *
 * Unchanged rooms retain their exact cached `MatrixRoom` object reference (`Object.is`), and an
 * unchanged room list retains its exact `MatrixRoom[]` array reference with a monotonic revision
 * stamp so downstream lane diffing and React memoization skip untouched rooms in O(1).
 */
export function createRoomProjectionCache() {
  const entries = new Map<string, CachedRoomProjection>()
  const dirtyRooms = new Set<string>()
  const typingDirtyRooms = new Set<string>()
  const roomRevisions = new Map<string, number>()
  const unreadByRoom = new Map<string, { total: number; highlight: number }>()
  const roomsTracker = {}
  const messagesTracker = {}

  let dirtyAll = true
  let lastRooms: MatrixRoom[] = []
  let roomsRev = 0

  let lastMessagesRoomId: string | null = null
  let lastMessages: MatrixMessage[] = []
  let lastMessagesById = new Map<string, MatrixMessage>()
  let messagesRev = 0

  const bumpRoomRevision = (roomId: string) => {
    roomRevisions.set(roomId, (roomRevisions.get(roomId) ?? 0) + 1)
  }

  const markAllDirty = () => {
    dirtyAll = true
  }

  const markRoomDirty = (roomId: string | undefined) => {
    if (!roomId) {
      dirtyAll = true

      return
    }

    dirtyRooms.add(roomId)
  }

  const evictRoom = (roomId: string) => {
    entries.delete(roomId)
    dirtyRooms.delete(roomId)
    typingDirtyRooms.delete(roomId)
    roomRevisions.delete(roomId)
    unreadByRoom.delete(roomId)

    // Any room whose upgrade link pointed at `roomId` must re-project its successor/predecessor.
    for (const [id, entry] of entries) {
      if (entry.projected.successor?.roomId === roomId || entry.projected.predecessor?.roomId === roomId) {
        dirtyRooms.add(id)
      }
    }
  }

  return {
    markAllDirty,
    markRoomDirty,
    evictRoom,
    markTypingDirty(roomId: string | undefined) {
      if (roomId) {
        typingDirtyRooms.add(roomId)
      }
    },
    clearTypingDirty(roomIds: readonly string[]) {
      for (const id of roomIds) {
        typingDirtyRooms.delete(id)
      }
    },
    isRoomDirty(roomId: string): boolean {
      return dirtyAll || dirtyRooms.has(roomId)
    },
    isTypingDirty(roomId: string): boolean {
      return typingDirtyRooms.has(roomId)
    },
    cachedEntry(roomId: string): CachedRoomProjection | undefined {
      return entries.get(roomId)
    },
    /**
     * Tracks per-room server unread counts across steady `/sync` ticks, dirtying ONLY the rooms
     * whose counts actually changed (or rooms added/removed).
     */
    observeUnreadCounts(rooms: readonly Room[]): boolean {
      let moved = false
      const seen = new Set<string>()

      for (const room of rooms) {
        const id = room.roomId
        seen.add(id)
        const total = room.getUnreadNotificationCount(NotificationCountType.Total)
        const highlight = room.getUnreadNotificationCount(NotificationCountType.Highlight)
        const previous = unreadByRoom.get(id)

        if (!previous || previous.total !== total || previous.highlight !== highlight) {
          unreadByRoom.set(id, { total, highlight })
          dirtyRooms.add(id)
          moved = true
        }
      }

      if (unreadByRoom.size !== seen.size) {
        for (const id of unreadByRoom.keys()) {
          if (!seen.has(id)) {
            unreadByRoom.delete(id)
            evictRoom(id)
            moved = true
          }
        }
      }

      return moved
    },
    getReusable(
      roomId: string,
      guard: RoomProjectionGuard,
      readTyping: () => string[] | undefined
    ): CachedRoomProjection | undefined {
      if (dirtyAll || dirtyRooms.has(roomId) || guard.plainNeedsAsk) {
        return undefined
      }

      const cached = entries.get(roomId)

      if (!cached || !sameRoomGuard(cached.guard, guard, cached.previewUnreadable)) {
        return undefined
      }

      if (typingDirtyRooms.has(roomId)) {
        typingDirtyRooms.delete(roomId)
        const nextTyping = readTyping()

        if (!sameStringList(cached.projected.typing, nextTyping)) {
          if (nextTyping?.length) {
            cached.projected = { ...cached.projected, typing: nextTyping }
          } else {
            const { typing: _cleared, ...rest } = cached.projected
            cached.projected = rest
          }

          bumpRoomRevision(roomId)
        }
      }

      cached.guard = guard

      return cached
    },
    commitProjected(
      roomId: string,
      guard: RoomProjectionGuard,
      projected: MatrixRoom,
      needsPreviewBackfill: boolean,
      previewUnreadable: boolean
    ): MatrixRoom {
      const previous = entries.get(roomId)?.projected
      const stable = previous && matrixSnapshotValueEqual(previous, projected) ? previous : projected

      if (stable !== previous) {
        bumpRoomRevision(roomId)
      }

      entries.set(roomId, {
        guard,
        projected: stable,
        needsPreviewBackfill,
        previewUnreadable
      })
      typingDirtyRooms.delete(roomId)

      return stable
    },
    finalizeRooms(rooms: MatrixRoom[], activeRoomIds: ReadonlySet<string>): MatrixRoom[] {
      for (const id of entries.keys()) {
        if (!activeRoomIds.has(id)) {
          entries.delete(id)
          typingDirtyRooms.delete(id)
          roomRevisions.delete(id)
        }
      }

      dirtyAll = false
      dirtyRooms.clear()

      if (rooms.length === lastRooms.length && rooms.every((room, index) => room === lastRooms[index])) {
        return lastRooms
      }

      lastRooms = rooms
      roomsRev++
      stampMatrixSnapshotValue(lastRooms, roomsTracker, roomsRev)

      return lastRooms
    },
    /**
     * Keeps cached `MatrixRoom` entries and `lastRooms` aligned after `publishEphemeral` patches
     * room typing in place on `lastPublished`.
     */
    syncEphemeral(rooms: readonly MatrixRoom[], processedRoomIds: readonly string[]): void {
      for (const id of processedRoomIds) {
        typingDirtyRooms.delete(id)
      }

      let changed = false

      for (const room of rooms) {
        const entry = entries.get(room.id)

        if (entry && entry.projected !== room) {
          entry.projected = room
          bumpRoomRevision(room.id)
          changed = true
        }
      }

      if (changed || rooms !== lastRooms) {
        lastRooms = rooms as MatrixRoom[]
        roomsRev++
        stampMatrixSnapshotValue(lastRooms, roomsTracker, roomsRev)
      }
    },
    /**
     * Preserves exact `MatrixMessage` object identity for unchanged messages in the open room
     * and reuses the `MatrixMessage[]` array reference + revision stamp when nothing changed.
     */
    stabilizeMessages(roomId: string | null, messages: MatrixMessage[]): MatrixMessage[] {
      if (roomId === lastMessagesRoomId && messages === lastMessages) {
        return lastMessages
      }

      if (roomId !== lastMessagesRoomId) {
        lastMessagesRoomId = roomId

        if (messages.length === 0 && lastMessages.length === 0) {
          return lastMessages
        }

        lastMessages = messages
        lastMessagesById = new Map(messages.map(value => [value.id, value]))
        messagesRev++
        stampMatrixSnapshotValue(lastMessages, messagesTracker, messagesRev)

        return lastMessages
      }

      let allSame = messages.length === lastMessages.length
      const stabilized = new Array<MatrixMessage>(messages.length)
      const nextById = new Map<string, MatrixMessage>()

      for (let index = 0; index < messages.length; index++) {
        const candidate = messages[index]!
        const previous = lastMessagesById.get(candidate.id)
        const stable = previous && matrixSnapshotValueEqual(previous, candidate) ? previous : candidate
        stabilized[index] = stable
        nextById.set(stable.id, stable)

        if (allSame && stable !== lastMessages[index]) {
          allSame = false
        }
      }

      if (allSame) {
        return lastMessages
      }

      lastMessages = stabilized
      lastMessagesById = nextById
      messagesRev++
      stampMatrixSnapshotValue(lastMessages, messagesTracker, messagesRev)

      return lastMessages
    },
    syncEphemeralMessages(roomId: string | null, messages: MatrixMessage[]): void {
      if (roomId !== lastMessagesRoomId) {
        return
      }

      if (messages === lastMessages) {
        return
      }

      lastMessages = messages
      lastMessagesById = new Map(messages.map(value => [value.id, value]))
      messagesRev++
      stampMatrixSnapshotValue(lastMessages, messagesTracker, messagesRev)
    },
    roomsRevision: () => roomsRev,
    roomRevision: (roomId: string) => roomRevisions.get(roomId) ?? 0,
    messagesRevision: () => messagesRev,
    reset() {
      entries.clear()
      dirtyRooms.clear()
      typingDirtyRooms.clear()
      roomRevisions.clear()
      unreadByRoom.clear()
      dirtyAll = true
      lastRooms = []
      lastMessagesRoomId = null
      lastMessages = []
      lastMessagesById.clear()
    }
  }
}

export type RoomProjectionCache = ReturnType<typeof createRoomProjectionCache>
