import { describe, expect, it, vi } from 'vitest'

import {
  MATRIX_EAGER_MEMBER_ROOM_LIMIT,
  matrixEagerMemberRoom,
  matrixLazyMemberLoader,
  matrixMembersComplete
} from './lazy-members'

type Fake = ReturnType<typeof fakeRoom>

function fakeRoom(
  roomId: string,
  input: { loaded?: boolean; held?: Array<'join' | 'invite'>; joined?: number; invited?: number; membership?: string } = {}
) {
  let loaded = input.loaded ?? false
  let release!: () => void
  let fail!: (error: Error) => void
  const room = {
    roomId,
    membersLoaded: () => loaded,
    getMyMembership: () => input.membership ?? 'join',
    currentState: { getMembers: () => (input.held ?? ['join']).map(membership => ({ membership })) },
    getJoinedMemberCount: () => input.joined ?? 1,
    getInvitedMemberCount: () => input.invited ?? 0,
    getInvitedAndJoinedMemberCount: () => (input.joined ?? 1) + (input.invited ?? 0),
    loadMembersIfNeeded: vi.fn(
      () =>
        new Promise<boolean>((resolve, reject) => {
          release = () => {
            loaded = true
            resolve(true)
          }
          fail = reject
        })
    )
  }

  return { room: room as never, raw: room, release: () => release(), fail: (error: Error) => fail(error) }
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0))

describe('lazy-loaded members for the person’s SDK (M-C2)', () => {
  it('counts a room complete natively, or when the server summary matches the members held', () => {
    expect(matrixMembersComplete(fakeRoom('!a', { loaded: true, joined: 9 }).room)).toBe(true)
    expect(matrixMembersComplete(fakeRoom('!b', { held: ['join', 'join'], joined: 2 }).room)).toBe(true)
    // A silent third member has not been sent with the lazy sync.
    expect(matrixMembersComplete(fakeRoom('!c', { held: ['join', 'join'], joined: 3 }).room)).toBe(false)
    expect(matrixMembersComplete(fakeRoom('!d', { held: ['join'], joined: 1, invited: 1 }).room)).toBe(false)
  })

  it('completes small rooms eagerly and leaves large channels until they are opened', () => {
    expect(matrixEagerMemberRoom(fakeRoom('!dm', { joined: 2 }).room)).toBe(true)
    expect(matrixEagerMemberRoom(fakeRoom('!channel', { joined: MATRIX_EAGER_MEMBER_ROOM_LIMIT + 1 }).room)).toBe(false)
  })

  it('loads a few rooms at a time, the open room first, and republishes after each', async () => {
    const changed = vi.fn()
    const loader = matrixLazyMemberLoader({ changed, active: () => true, concurrency: 1 })
    const rooms: Fake[] = ['!1', '!2', '!open'].map(id => fakeRoom(id, { held: ['join'], joined: 3 }))

    loader.request(rooms[0]!.room)
    loader.request(rooms[1]!.room)
    loader.request(rooms[2]!.room, true)
    // Asking again while queued or running is a no-op.
    loader.request(rooms[1]!.room)

    expect(rooms[0]!.raw.loadMembersIfNeeded).toHaveBeenCalledTimes(1)
    expect(rooms[2]!.raw.loadMembersIfNeeded).not.toHaveBeenCalled()

    rooms[0]!.release()
    await flush()
    expect(changed).toHaveBeenCalledTimes(1)
    // The open room jumped the queue.
    expect(rooms[2]!.raw.loadMembersIfNeeded).toHaveBeenCalledTimes(1)
    expect(rooms[1]!.raw.loadMembersIfNeeded).not.toHaveBeenCalled()

    rooms[2]!.release()
    await flush()
    rooms[1]!.release()
    await flush()
    expect(changed).toHaveBeenCalledTimes(3)
    expect(rooms[1]!.raw.loadMembersIfNeeded).toHaveBeenCalledTimes(1)
  })

  it('never asks for a room it is not in, one already complete, or after the SDK stopped', () => {
    let active = true
    const loader = matrixLazyMemberLoader({ changed: vi.fn(), active: () => active })
    const invited = fakeRoom('!invite', { membership: 'invite', joined: 3 })
    const complete = fakeRoom('!done', { held: ['join', 'join'], joined: 2 })
    const later = fakeRoom('!later', { joined: 3 })

    loader.request(invited.room)
    loader.request(complete.room)
    active = false
    loader.request(later.room)

    expect(invited.raw.loadMembersIfNeeded).not.toHaveBeenCalled()
    expect(complete.raw.loadMembersIfNeeded).not.toHaveBeenCalled()
    expect(later.raw.loadMembersIfNeeded).not.toHaveBeenCalled()
  })

  it('retries a failed load on a later pass, not in a loop', async () => {
    let now = 1_000
    const loader = matrixLazyMemberLoader({ changed: vi.fn(), active: () => true, now: () => now })
    const room = fakeRoom('!flaky', { joined: 3 })

    loader.request(room.room)
    room.fail(new Error('offline'))
    await flush()
    loader.request(room.room)
    expect(room.raw.loadMembersIfNeeded).toHaveBeenCalledTimes(1)

    now += 31_000
    loader.request(room.room)
    expect(room.raw.loadMembersIfNeeded).toHaveBeenCalledTimes(2)
  })
})
