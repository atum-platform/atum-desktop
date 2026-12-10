import type { Room } from 'matrix-js-sdk'

/**
 * Lazy-loaded room members for the person's own SDK (M-C2, Astra R1 amendment #3).
 *
 * `lazyLoadMembers` keeps classic `/sync` small: the server sends only the members the
 * timeline needs. Atum still decides privacy from who is in a room (a private assistant chat,
 * a private meeting), so every room the roster can act on is completed with the SDK's own
 * `room.loadMembersIfNeeded()`:
 * - rooms up to `MATRIX_EAGER_MEMBER_ROOM_LIMIT` people (DMs, assistant chats, groups) in the
 *   background, a few at a time;
 * - the open room first, whatever its size (member list, @-mention picker, read ticks);
 * - large Team Space channels otherwise stay lazy until opened.
 * Until a room is complete its projection says `membersPartial`, and the privacy checks that
 * count members fail closed (shared/matrix-assistant-room.ts, electron/matrix/group-turns.ts).
 */
export const MATRIX_EAGER_MEMBER_ROOM_LIMIT = 64

/** Bounded parallel member loads, so a fresh sign-in never fans out one request per room. */
export const MATRIX_MEMBER_LOAD_CONCURRENCY = 3

const RETRY_MS = 30_000

/**
 * Whether this client holds every joined and invited member. Native first: `membersLoaded()`.
 * Otherwise the server's room summary (`m.joined_member_count` / `m.invited_member_count`, sent
 * with every lazy-loading sync) must match the members held: a two-person chat whose members
 * both spoke in the synced window needs no request at all. A store synced before lazy loading
 * holds every member already and has no summary, so it counts as complete.
 */
export function matrixMembersComplete(room: Room): boolean {
  if (room.membersLoaded()) {
    return true
  }

  let joined = 0
  let invited = 0

  for (const member of room.currentState.getMembers()) {
    if (member.membership === 'join') {
      joined++
    } else if (member.membership === 'invite') {
      invited++
    }
  }

  return joined >= room.getJoinedMemberCount() && invited >= room.getInvitedMemberCount()
}

/** Whether the background completer takes this room without it being opened. */
export function matrixEagerMemberRoom(room: Room): boolean {
  return room.getInvitedAndJoinedMemberCount() <= MATRIX_EAGER_MEMBER_ROOM_LIMIT
}

export function matrixLazyMemberLoader(input: {
  /** Republish once a room's members arrive. */
  changed(): void
  active(): boolean
  concurrency?: number
  now?: () => number
}) {
  const queue: Room[] = []
  const queued = new Set<string>()
  const retryAt = new Map<string, number>()
  const now = input.now ?? Date.now
  let running = 0

  const pump = () => {
    while (running < (input.concurrency ?? MATRIX_MEMBER_LOAD_CONCURRENCY) && queue.length) {
      const room = queue.shift()!
      queued.delete(room.roomId)
      running++
      void room
        .loadMembersIfNeeded()
        .then(
          () => {
            retryAt.delete(room.roomId)
          },
          () => {
            // A failed load is retried by a later pass, not in a loop.
            retryAt.set(room.roomId, now() + RETRY_MS)
          }
        )
        .finally(() => {
          running--

          if (input.active()) {
            input.changed()
            pump()
          }
        })
    }
  }

  return {
    /** Queue a joined room whose members are incomplete; `first` puts the open room ahead. */
    request(room: Room, first = false) {
      if (
        !input.active() ||
        room.getMyMembership() !== 'join' ||
        queued.has(room.roomId) ||
        (retryAt.get(room.roomId) ?? 0) > now() ||
        matrixMembersComplete(room)
      ) {
        return
      }

      queued.add(room.roomId)

      if (first) {
        queue.unshift(room)
      } else {
        queue.push(room)
      }

      pump()
    },
    /** Complete a room before a command that needs every member (never throws). */
    async complete(room: Room): Promise<void> {
      if (!matrixMembersComplete(room)) {
        await room.loadMembersIfNeeded().catch(() => {})
      }
    }
  }
}
