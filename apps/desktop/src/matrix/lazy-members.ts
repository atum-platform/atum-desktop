import type { Room } from 'matrix-js-sdk'
import { atom } from 'nanostores'

/**
 * Lazy-loaded room members for the person's own SDK (M-C2, Astra R1 amendment #3).
 *
 * `lazyLoadMembers` keeps classic `/sync` small: the server sends only the members the
 * timeline needs. Atum still decides privacy from who is in a room (a private assistant chat,
 * a private meeting, an official bot's one-to-one chat), so it trusts only the SDK's own
 * authoritative load state, `room.membersLoaded()` after `room.loadMembersIfNeeded()`:
 * never a member count, which the SDK falls back to computing from the very members it holds
 * when the server summary is absent, and which can be stale.
 *
 * - On every start the person's SDK hydrates its joined rooms of up to
 *   `MATRIX_EAGER_MEMBER_ROOM_LIMIT` people (DMs, assistant and bot chats, groups) before it
 *   reports ready, bounded by `MATRIX_MEMBER_GATE_MS` (sdk.ts).
 * - Later rooms of that size hydrate in the background, a few at a time.
 * - Foreground needs (the open room, Forward, Delete chat, peer review) never queue behind the
 *   background slots: they load directly.
 * - Every `/members` request has a deadline (media.ts `MATRIX_MEMBERS_TIMEOUT_MS`), so a stalled
 *   request rejects, the SDK clears its promise and a later pass may try again.
 * Until a room is loaded its projection says `membersPartial`, and the privacy checks that
 * count members fail closed (shared/matrix-assistant-room.ts, electron/matrix/group-turns.ts).
 */
export const MATRIX_EAGER_MEMBER_ROOM_LIMIT = 64

/** Bounded parallel background loads, so a fresh sign-in never fans out one request per room. */
export const MATRIX_MEMBER_LOAD_CONCURRENCY = 3

/** The longest the person's SDK withholds `ready` while its small rooms hydrate on start. */
export const MATRIX_MEMBER_GATE_MS = 8_000

const RETRY_MS = 30_000

/** Whether this client holds every member, by the SDK's authoritative load state only. */
export function matrixMembersComplete(room: Room): boolean {
  return room.membersLoaded()
}

/** Members this client already holds as left or banned, for a partial room's projection. */
export function matrixDepartedMembers(room: Room): { departedMembers?: string[] } {
  const departed = room.currentState
    .getMembers()
    .filter(member => member.membership === 'leave' || member.membership === 'ban')
    .map(member => member.userId)

  return departed.length ? { departedMembers: departed } : {}
}

/** Whether the background completer (and the start gate) takes this room without it being opened. */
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
  const inflight = new Set<string>()
  const retryAt = new Map<string, number>()
  const foreground = new Map<string, Promise<boolean>>()
  const $settled = atom(0)
  const notifySettled = () => $settled.set($settled.get() + 1)
  const now = input.now ?? Date.now
  let running = 0

  const load = (room: Room) =>
    room.loadMembersIfNeeded().then(
      () => {
        retryAt.delete(room.roomId)
      },
      () => {
        // A failed or timed-out load is retried by a later pass, not in a loop.
        retryAt.set(room.roomId, now() + RETRY_MS)
      }
    )

  const pump = () => {
    while (running < (input.concurrency ?? MATRIX_MEMBER_LOAD_CONCURRENCY) && queue.length) {
      const room = queue.shift()!
      queued.delete(room.roomId)
      inflight.add(room.roomId)
      running++
      void load(room).finally(() => {
        running--
        inflight.delete(room.roomId)
        notifySettled()

        if (input.active()) {
          input.changed()
          pump()
        }
      })
    }
  }

  const eligible = (room: Room) =>
    input.active() &&
    room.getMyMembership() === 'join' &&
    (retryAt.get(room.roomId) ?? 0) <= now() &&
    !matrixMembersComplete(room)

  const request = (room: Room) => {
    if (queued.has(room.roomId) || inflight.has(room.roomId) || foreground.has(room.roomId) || !eligible(room)) {
      return
    }

    queued.add(room.roomId)
    queue.push(room)
    pump()
  }

  return {
    /** Queue a joined room whose members are not loaded (background slots). */
    request,
    /**
     * Load a room now, outside the background slots. Never throws; resolves whether the room is
     * complete afterwards.
     * - Passive (the open room, from the projection): honours the room's failure cooldown, and
     *   only a successful load republishes, so a failing `/members` never loops projections.
     * - `force` (an explicit action: Forward, Delete chat): tries even inside the cooldown, and
     *   its caller fails closed on `false`.
     */
    complete(room: Room, options: { force?: boolean } = {}): Promise<boolean> {
      if (matrixMembersComplete(room)) {
        return Promise.resolve(true)
      }

      const pending = foreground.get(room.roomId)

      if (pending) {
        return pending
      }

      if (!options.force && (retryAt.get(room.roomId) ?? 0) > now()) {
        return Promise.resolve(false)
      }

      const done = room
        .loadMembersIfNeeded()
        .then(
          () => {
            retryAt.delete(room.roomId)

            return true
          },
          () => {
            retryAt.set(room.roomId, now() + RETRY_MS)

            return false
          }
        )
        .then(loaded => {
          foreground.delete(room.roomId)
          notifySettled()

          // A failure changed nothing in the room: no republish, so no projection loop.
          if (loaded && input.active()) {
            input.changed()
          }

          return matrixMembersComplete(room)
        })

      foreground.set(room.roomId, done)

      return done
    },
    /** Queue `rooms` and resolve once every one has settled, or after `deadlineMs`. */
    hydrate(rooms: readonly Room[], deadlineMs: number): Promise<void> {
      rooms.forEach(request)

      return new Promise<void>(resolve => {
        let done = false
        let unsubscribe: (() => void) | undefined

        const finish = () => {
          if (done) {
            return
          }

          done = true
          clearTimeout(timer)
          unsubscribe?.()
          unsubscribe = undefined
          resolve()
        }

        const check = () => {
          if (rooms.every(room => !queued.has(room.roomId) && !inflight.has(room.roomId) && !foreground.has(room.roomId))) {
            finish()
          }
        }

        const timer = setTimeout(() => finish(), deadlineMs)
        unsubscribe = $settled.listen(check)
        check()
      })
    }
  }
}
