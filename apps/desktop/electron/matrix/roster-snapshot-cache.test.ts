import { expect, it, vi } from 'vitest'

import type { MatrixSnapshot } from '../../shared/matrix'

import { MatrixRosterSnapshotCache } from './roster-snapshot-cache'

const ready: MatrixSnapshot = {
  state: 'ready',
  identity: { userId: '@alice:test', deviceId: 'ALICE' },
  homeserver: 'https://matrix.test',
  rooms: [
    {
      id: '!room:test',
      name: 'Alice’s chat',
      membership: 'join',
      encrypted: true,
      peerAvatarMxc: 'mxc://matrix.test/avatar',
      unreadNotifications: 3,
      preview: { kind: 'text', own: false, text: 'Last message', at: 40 }
    },
    {
      id: '!request:test',
      name: 'Friend',
      membership: 'invite',
      encrypted: false,
      inviterId: '@friend:test'
    },
    {
      id: '!company:test',
      name: 'Company',
      membership: 'join',
      encrypted: false,
      companyChannel: { companyId: 'company', channelId: 'channel' }
    }
  ],
  roomId: null,
  messages: [],
  error: null
}

const connecting = { ...ready, state: 'connecting', rooms: [] } as const

function fixture() {
  let value: string | null = null
  const store = {
    getItem: vi.fn(() => value),
    setItem: vi.fn((_key: string, next: string) => {
      value = next
    }),
    removeItem: vi.fn(() => {
      value = null
    })
  }

  return { store, launch: () => new MatrixRosterSnapshotCache(store) }
}

it('hydrates bounded display fields on a cold launch and reconciles at ready', () => {
  const { launch, store } = fixture()
  const first = launch()
  expect(first.update(ready)).toBeUndefined()
  first.update(ready)
  expect(store.setItem).toHaveBeenCalledOnce()

  const restarted = launch()
  expect(restarted.update({ ...connecting, rooms: [] })).toEqual([
    {
      roomId: '!room:test',
      name: 'Alice’s chat',
      avatarMxc: 'mxc://matrix.test/avatar',
      unreadCount: 3,
      category: 'chat',
      preview: { kind: 'text', own: false, text: 'Last message', at: 40 }
    },
    {
      roomId: '!request:test',
      name: 'Friend',
      unreadCount: 0,
      category: 'request'
    }
  ])
  expect(restarted.update({ ...ready, rooms: [] })).toBeUndefined()
  expect(launch().update({ ...connecting, rooms: [] })).toBeUndefined()
})

it.each([{ identity: { userId: '@other:test', deviceId: 'OTHER' } }, { homeserver: 'https://different.test' }])(
  'clears the cache on account scope change %j',
  override => {
    const { launch, store } = fixture()
    launch().update(ready)
    expect(launch().update({ ...connecting, rooms: [], ...override })).toBeUndefined()
    expect(store.removeItem).toHaveBeenCalledOnce()
    expect(launch().update({ ...connecting, rooms: [] })).toBeUndefined()
  }
)

it('clears on logout and requires a known identity before hydration', () => {
  const { launch, store } = fixture()
  const cache = launch()
  cache.update(ready)
  expect(cache.update({ ...connecting, rooms: [], identity: null })).toBeUndefined()
  expect(store.removeItem).not.toHaveBeenCalled()
  cache.update({ ...ready, identity: null, state: 'signed_out', rooms: [] })
  expect(store.removeItem).toHaveBeenCalledOnce()
  expect(launch().update({ ...connecting, rooms: [] })).toBeUndefined()
})

it('never overwrites a good snapshot on denied, offline or degraded sync', () => {
  const { launch, store } = fixture()
  const cache = launch()
  cache.update(ready)
  expect(cache.update({ ...ready, state: 'error', rooms: [], error: 'matrix_sdk_start_failed' })).toHaveLength(2)
  expect(cache.update({ ...ready, state: 'offline', rooms: [] })).toHaveLength(2)
  expect(cache.update({ ...ready, degraded: true, rooms: [] })).toBeUndefined()
  expect(store.setItem).toHaveBeenCalledOnce()
})
