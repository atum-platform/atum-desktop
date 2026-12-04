import type { Room } from 'matrix-js-sdk'
import { expect, it, vi } from 'vitest'

import { loadMatrixRoomMembers } from './room-members'

it('waits for complete joined membership and propagates errors for authority callers', async () => {
  const load = vi.fn().mockResolvedValueOnce(true).mockRejectedValueOnce(new Error('offline'))
  const room = {
    getMyMembership: () => 'join',
    membersLoaded: () => false,
    loadMembersIfNeeded: load
  } as unknown as Room
  await loadMatrixRoomMembers(room)
  expect(load).toHaveBeenCalledOnce()
  await expect(loadMatrixRoomMembers(room)).rejects.toThrow('offline')
})

it('skips invites, already hydrated rooms, missing rooms, and SDK mocks without the loader', async () => {
  const load = vi.fn()
  const room = (membership: string, loaded: boolean) =>
    ({
      getMyMembership: () => membership,
      membersLoaded: () => loaded,
      loadMembersIfNeeded: load
    }) as unknown as Room
  await loadMatrixRoomMembers(room('invite', false))
  await loadMatrixRoomMembers(room('join', true))
  await loadMatrixRoomMembers(undefined)
  await loadMatrixRoomMembers({ getMyMembership: () => 'join' } as unknown as Room)
  expect(load).not.toHaveBeenCalled()
})
