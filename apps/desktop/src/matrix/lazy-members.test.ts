import { describe, expect, it, vi } from 'vitest'

import {
  MATRIX_EAGER_MEMBER_ROOM_LIMIT,
  matrixEagerMemberRoom,
  matrixLazyMemberLoader,
  matrixMembersComplete
} from './lazy-members'

/** A room whose `loadMembersIfNeeded` hangs until released or failed, like a stalled /members. */
function fakeRoom(roomId: string, input: { loaded?: boolean; joined?: number; membership?: string } = {}) {
  let loaded = input.loaded ?? false
  let pending: { resolve(): void; reject(error: Error): void } | undefined
  let shared: Promise<boolean> | undefined

  const room = {
    roomId,
    membersLoaded: () => loaded,
    getMyMembership: () => input.membership ?? 'join',
    getJoinedMemberCount: () => input.joined ?? 1,
    getInvitedMemberCount: () => 0,
    getInvitedAndJoinedMemberCount: () => input.joined ?? 1,
    // The SDK's own dedupe: one promise per room until it settles (room.ts membersPromise).
    loadMembersIfNeeded: vi.fn(
      () =>
        (shared ??= new Promise<boolean>((resolve, reject) => {
          pending = {
            resolve: () => {
              loaded = true
              shared = undefined
              resolve(true)
            },
            reject: error => {
              shared = undefined
              reject(error)
            }
          }
        }))
    )
  }

  return { room: room as never, raw: room, release: () => pending?.resolve(), fail: (error: Error) => pending?.reject(error) }
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0))

describe('lazy-loaded members for the person’s SDK (M-C2)', () => {
  it('trusts only the SDK’s authoritative load state, never a member count (Sol R1 P1 #1)', () => {
    expect(matrixMembersComplete(fakeRoom('!loaded', { loaded: true }).room)).toBe(true)
    // Absent summary: the SDK counts the members it holds, so counts always "match". Not complete.
    expect(matrixMembersComplete(fakeRoom('!fallback', { joined: 2 }).room)).toBe(false)
    // Zero or stale summary counts prove nothing either.
    expect(matrixMembersComplete(fakeRoom('!zero', { joined: 0 }).room)).toBe(false)
  })

  it('completes small rooms eagerly and leaves large channels until they are opened', () => {
    expect(matrixEagerMemberRoom(fakeRoom('!dm', { joined: 2 }).room)).toBe(true)
    expect(matrixEagerMemberRoom(fakeRoom('!channel', { joined: MATRIX_EAGER_MEMBER_ROOM_LIMIT + 1 }).room)).toBe(false)
  })

  it('loads background rooms a few at a time and republishes after each', async () => {
    const changed = vi.fn()
    const loader = matrixLazyMemberLoader({ changed, active: () => true, concurrency: 1 })
    const rooms = ['!1', '!2'].map(id => fakeRoom(id))

    loader.request(rooms[0]!.room)
    loader.request(rooms[1]!.room)
    loader.request(rooms[1]!.room)
    expect(rooms[0]!.raw.loadMembersIfNeeded).toHaveBeenCalledTimes(1)
    expect(rooms[1]!.raw.loadMembersIfNeeded).not.toHaveBeenCalled()

    rooms[0]!.release()
    await flush()
    expect(changed).toHaveBeenCalledTimes(1)
    expect(rooms[1]!.raw.loadMembersIfNeeded).toHaveBeenCalledTimes(1)
  })

  it('never starves a foreground load behind three stalled background /members (Sol R1 P1 #3)', async () => {
    const changed = vi.fn()
    const loader = matrixLazyMemberLoader({ changed, active: () => true })
    const stalled = ['!a', '!b', '!c'].map(id => fakeRoom(id))
    const queued = fakeRoom('!queued')
    const open = fakeRoom('!open')

    stalled.forEach(each => loader.request(each.room))
    loader.request(queued.room)
    expect(queued.raw.loadMembersIfNeeded).not.toHaveBeenCalled()

    // The open room (and Forward, Delete chat, peer review) loads at once, outside the slots.
    const opened = loader.complete(open.room)
    expect(open.raw.loadMembersIfNeeded).toHaveBeenCalledTimes(1)
    open.release()
    await expect(opened).resolves.toBe(true)

    // The stalled requests time out (media.ts MATRIX_MEMBERS_TIMEOUT_MS): their slots free up and
    // the queued room loads; the timed-out rooms wait for a later pass instead of looping.
    stalled.forEach(each => each.fail(new DOMException('timed out', 'TimeoutError') as unknown as Error))
    await flush()
    expect(queued.raw.loadMembersIfNeeded).toHaveBeenCalledTimes(1)
    loader.request(stalled[0]!.room)
    expect(stalled[0]!.raw.loadMembersIfNeeded).toHaveBeenCalledTimes(1)
  })

  it('never storms a failing open room: passive loads wait out the cooldown, forced ones try (Sol R2 P1 #3)', async () => {
    let now = 1_000
    const changed = vi.fn()
    const loader = matrixLazyMemberLoader({ changed, active: () => true, now: () => now })
    const room = fakeRoom('!open-failing')

    const first = loader.complete(room.room)
    room.fail(new Error('403'))
    await expect(first).resolves.toBe(false)
    // A failure changed nothing in the room: no republish, so no projection loop.
    expect(changed).not.toHaveBeenCalled()

    // Every later projection asks again within the cooldown: no request.
    for (let index = 0; index < 5; index++) {
      await expect(loader.complete(room.room)).resolves.toBe(false)
    }
    expect(room.raw.loadMembersIfNeeded).toHaveBeenCalledTimes(1)

    // An explicit action (Forward, Delete chat) still tries, and its caller fails closed.
    const forced = loader.complete(room.room, { force: true })
    room.fail(new Error('403'))
    await expect(forced).resolves.toBe(false)
    expect(room.raw.loadMembersIfNeeded).toHaveBeenCalledTimes(2)

    // After the cooldown a passive load tries again; a success republishes.
    now += 31_000
    const later = loader.complete(room.room)
    room.release()
    await expect(later).resolves.toBe(true)
    expect(changed).toHaveBeenCalledTimes(1)
  })

  it('a foreground load reports failure instead of throwing, and fails closed', async () => {
    const loader = matrixLazyMemberLoader({ changed: vi.fn(), active: () => true })
    const room = fakeRoom('!down')
    const result = loader.complete(room.room)

    room.fail(new Error('offline'))

    await expect(result).resolves.toBe(false)
    expect(matrixMembersComplete(room.room)).toBe(false)
  })

  it('never asks for a room it is not in, one already loaded, or after the SDK stopped', () => {
    let active = true
    const loader = matrixLazyMemberLoader({ changed: vi.fn(), active: () => active })
    const invited = fakeRoom('!invite', { membership: 'invite' })
    const loaded = fakeRoom('!done', { loaded: true })
    const later = fakeRoom('!later')

    loader.request(invited.room)
    loader.request(loaded.room)
    active = false
    loader.request(later.room)

    expect(invited.raw.loadMembersIfNeeded).not.toHaveBeenCalled()
    expect(loaded.raw.loadMembersIfNeeded).not.toHaveBeenCalled()
    expect(later.raw.loadMembersIfNeeded).not.toHaveBeenCalled()
  })

  it('retries a failed background load on a later pass, not in a loop', async () => {
    let now = 1_000
    const loader = matrixLazyMemberLoader({ changed: vi.fn(), active: () => true, now: () => now })
    const room = fakeRoom('!flaky')

    loader.request(room.room)
    room.fail(new Error('offline'))
    await flush()
    loader.request(room.room)
    expect(room.raw.loadMembersIfNeeded).toHaveBeenCalledTimes(1)

    now += 31_000
    loader.request(room.room)
    expect(room.raw.loadMembersIfNeeded).toHaveBeenCalledTimes(2)
  })

  it('hydrates the start’s rooms and settles when all are done, or at its deadline', async () => {
    vi.useFakeTimers()

    try {
      const loader = matrixLazyMemberLoader({ changed: vi.fn(), active: () => true })
      const done = fakeRoom('!done')
      const stuck = fakeRoom('!stuck')
      let settled = false

      void loader.hydrate([done.room, stuck.room], 8_000).then(() => {
        settled = true
      })
      done.release()
      await vi.advanceTimersByTimeAsync(0)
      expect(settled).toBe(false)

      await vi.advanceTimersByTimeAsync(8_000)
      expect(settled).toBe(true)

      let empty = false
      void loader.hydrate([], 8_000).then(() => {
        empty = true
      })
      await vi.advanceTimersByTimeAsync(0)
      expect(empty).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })
})
