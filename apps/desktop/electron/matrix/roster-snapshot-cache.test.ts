import { afterEach, expect, it, vi } from 'vitest'

import type { MatrixCachedRosterRow, MatrixSnapshot } from '../../shared/matrix'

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
      preview: { kind: 'text', own: false, text: 'Secret E2EE message', sender: 'Bob', at: 40 }
    },
    {
      id: '!plain:test',
      name: 'Plain chat',
      membership: 'join',
      encrypted: false,
      preview: { kind: 'text', own: false, text: 'Plain preview', sender: 'Bob', at: 50 }
    },
    {
      id: '!request:test',
      name: 'Friend',
      membership: 'invite',
      encrypted: false,
      inviterId: '@friend:test',
      inviterName: 'Friend'
    }
  ],
  roomId: null,
  messages: [],
  error: null
}

const connecting: MatrixSnapshot = { ...ready, state: 'connecting', rooms: [] }
const startupSignedOut: MatrixSnapshot = {
  state: 'signed_out',
  identity: null,
  homeserver: 'https://matrix.test',
  rooms: [],
  roomId: null,
  messages: [],
  error: null
}

const sampleRows: MatrixCachedRosterRow[] = [
  {
    roomId: '!room:test',
    slot: 'chat',
    name: 'Alice’s chat',
    encrypted: true,
    peerAvatarMxc: 'mxc://matrix.test/avatar',
    unreadNotifications: 3,
    preview: { kind: 'text', own: false, text: 'Secret E2EE message', sender: 'Bob', at: 40 }
  },
  {
    roomId: '!plain:test',
    slot: 'chat',
    name: 'Plain chat',
    preview: { kind: 'text', own: false, text: 'Plain preview', sender: 'Bob', at: 50 }
  },
  {
    roomId: '!request:test',
    slot: 'request',
    name: 'Friend',
    inviterId: '@friend:test',
    inviterName: 'Friend'
  }
]

function fixture(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  const store = {
    getItem: vi.fn((key: string) => data.get(key) ?? null),
    setItem: vi.fn((key: string, next: string) => {
      data.set(key, next)
    }),
    removeItem: vi.fn((key: string) => {
      data.delete(key)
    })
  }

  return { data, store, launch: (delayMs = 2_000) => new MatrixRosterSnapshotCache(store, delayMs) }
}

afterEach(() => {
  vi.useRealTimers()
})

it('preserves cached rows across cold-launch initial signed_out frames before connecting (B1), strips E2EE preview words, and debounces writes', () => {
  vi.useFakeTimers()
  const { launch, store } = fixture({ 'roster-v1': '{"scope":"legacy","rows":[]}' })
  const first = launch(500)

  // Retired v1 slot is cleaned on startup.
  expect(store.removeItem).toHaveBeenCalledWith('roster-v1')

  first.save(ready, sampleRows)
  first.save(ready, sampleRows)
  expect(store.setItem).not.toHaveBeenCalled()

  vi.advanceTimersByTime(500)
  expect(store.setItem).toHaveBeenCalledOnce()
  expect(store.setItem.mock.calls[0]?.[0]).toBe('roster-v2')
  // Encrypted room preview text/sender are omitted at rest while plain room previews stay.
  expect(store.setItem.mock.calls[0]?.[1]).not.toContain('Secret E2EE message')
  expect(store.setItem.mock.calls[0]?.[1]).toContain('Plain preview')

  // Cold restart: initial signed_out before connecting MUST NOT wipe the cache!
  const restarted = launch(500)
  expect(restarted.view(startupSignedOut)).toBeUndefined()
  expect(store.removeItem).toHaveBeenCalledTimes(2) // only constructor v1 cleanups, never v2!

  expect(restarted.view(connecting)).toEqual([
    {
      roomId: '!room:test',
      slot: 'chat',
      name: 'Alice’s chat',
      encrypted: true,
      peerAvatarMxc: 'mxc://matrix.test/avatar',
      unreadNotifications: 3,
      preview: { kind: 'text', own: false, at: 40 }
    },
    {
      roomId: '!plain:test',
      slot: 'chat',
      name: 'Plain chat',
      preview: { kind: 'text', own: false, text: 'Plain preview', sender: 'Bob', at: 50 }
    },
    {
      roomId: '!request:test',
      slot: 'request',
      name: 'Friend',
      inviterId: '@friend:test',
      inviterName: 'Friend'
    }
  ])

  // Ready reconciles away cached rows without wiping them.
  expect(restarted.view(ready)).toBeUndefined()
  expect(restarted.view(connecting)).toHaveLength(3)
})

it('flushes pending debounced saves immediately on quit and skips redundant identical writes', () => {
  vi.useFakeTimers()
  const { launch, store } = fixture()
  const cache = launch(2_000)

  cache.save(ready, sampleRows)
  expect(store.setItem).not.toHaveBeenCalled()

  cache.flush()
  expect(store.setItem).toHaveBeenCalledOnce()

  // Identical save does not re-write disk.
  cache.save(ready, sampleRows)
  vi.advanceTimersByTime(5_000)
  expect(store.setItem).toHaveBeenCalledOnce()
})

it.each([{ identity: { userId: '@other:test', deviceId: 'OTHER' } }, { homeserver: 'https://different.test' }])(
  'clears the cache on account scope change %j',
  override => {
    const { launch, store } = fixture()
    const first = launch(0)
    first.save(ready, sampleRows)
    first.flush()

    const restarted = launch(0)
    expect(restarted.view({ ...connecting, ...override })).toBeUndefined()
    expect(store.removeItem).toHaveBeenCalledWith('roster-v2')
    expect(launch(0).view(connecting)).toBeUndefined()
  }
)

it('clears on explicit clear() and retries removal if disk delete fails transiently', () => {
  const { launch, store } = fixture()
  const cache = launch(0)
  cache.save(ready, sampleRows)
  cache.flush()

  store.removeItem.mockImplementationOnce(() => {
    throw new Error('disk_busy')
  })
  cache.clear()
  // In-memory copy is immediately gone.
  expect(cache.view(connecting)).toBeUndefined()
  // Next touch retried and completed the disk removal.
  expect(store.removeItem).toHaveBeenCalledWith('roster-v2')
  expect(launch(0).view(connecting)).toBeUndefined()
})

it('treats malformed disk payloads as a safe cache miss', () => {
  const badJson = fixture({ 'roster-v2': '{not-json' })
  expect(badJson.launch().view(connecting)).toBeUndefined()

  const badRow = fixture({
    'roster-v2': JSON.stringify({
      scope: JSON.stringify(['https://matrix.test', '@alice:test']),
      rows: [{ roomId: 'not-a-room', slot: 'chat', name: 'Bad' }]
    })
  })
  expect(badRow.launch().view(connecting)).toBeUndefined()
})

it('never overwrites a good snapshot on denied, offline or degraded sync and returns saved=false when skipping', () => {
  const { launch, store } = fixture()
  const cache = launch(0)
  expect(cache.save(ready, sampleRows)).toBe(true)
  cache.flush()

  expect(cache.view({ ...ready, state: 'error', rooms: [], error: 'matrix_sdk_start_failed' })).toHaveLength(3)
  expect(cache.view({ ...ready, state: 'offline', rooms: [] })).toHaveLength(3)
  expect(cache.save({ ...ready, degraded: true, rooms: [] }, [])).toBe(false)
  expect(cache.save({ ...ready, state: 'connecting', rooms: [] }, sampleRows)).toBe(false)
  expect(cache.save({ ...ready, state: 'offline', rooms: [] }, sampleRows)).toBe(false)
  expect(cache.save({ ...ready, error: 'matrix_sdk_start_failed' }, sampleRows)).toBe(false)
  expect(cache.save({ ...ready, identity: null }, sampleRows)).toBe(false)
  cache.flush()
  expect(store.setItem).toHaveBeenCalledOnce()

  // Identical healthy payload still reports saved: true without re-writing disk.
  expect(cache.save(ready, sampleRows)).toBe(true)
  cache.flush()
  expect(store.setItem).toHaveBeenCalledOnce()

  // Cache-only PREPARED snapshot must not overwrite disk cache.
  expect(cache.save({ ...ready, cacheOnly: true }, sampleRows)).toBe(false)

  // Revocation or sign-out errors must immediately clear disk cache and return undefined.
  expect(cache.view(connecting, { revoked: true })).toBeUndefined()
  expect(store.removeItem).toHaveBeenCalledWith('roster-v2')
  expect(cache.view(connecting)).toBeUndefined()

  expect(cache.save(ready, sampleRows)).toBe(true)
  cache.flush()
  expect(cache.view({ ...connecting, error: 'matrix_sign_out_pending' })).toBeUndefined()
  expect(cache.view(connecting)).toBeUndefined()
})

it('verifies room ownership and encryption against live room state, stripping spoofed encrypted and unknown room previews', () => {
  const { launch, store } = fixture()
  const cache = launch(0)

  // Explicit encrypted: false is malformed and rejected at the parser boundary.
  expect(
    cache.save(ready, [
      {
        roomId: '!room:test',
        slot: 'chat',
        name: 'Alice’s chat',
        encrypted: false as unknown as true,
        preview: { kind: 'text', own: false, text: 'Spoofed false secret', sender: 'Bob', at: 40 }
      }
    ])
  ).toBe(false)
  cache.flush()
  expect(store.setItem).not.toHaveBeenCalled()

  // Omitting encrypted (spoofing a plain room) for a live encrypted room and an unknown room must fail closed.
  expect(
    cache.save(ready, [
      {
        roomId: '!room:test',
        slot: 'chat',
        name: 'Alice’s chat',
        preview: { kind: 'text', own: false, text: 'Spoofed E2EE secret', sender: 'Bob', at: 40 }
      },
      {
        roomId: '!unknown:evil',
        slot: 'chat',
        name: 'Unknown room',
        preview: { kind: 'text', own: false, text: 'Leaked unknown secret', sender: 'Mallory', at: 60 }
      },
      {
        roomId: '!plain:test',
        slot: 'chat',
        name: 'Plain chat',
        preview: { kind: 'text', own: false, text: 'Plain preview', sender: 'Bob', at: 50 }
      }
    ])
  ).toBe(true)
  cache.flush()

  expect(store.setItem).toHaveBeenCalledOnce()
  const raw = store.setItem.mock.calls[0]?.[1] ?? ''
  expect(raw).not.toContain('Spoofed E2EE secret')
  expect(raw).not.toContain('Leaked unknown secret')
  expect(raw).not.toContain('Mallory')
  expect(raw).not.toContain('!unknown:evil')
  expect(raw).toContain('Plain preview')

  expect(launch(0).view(connecting)).toEqual([
    {
      roomId: '!room:test',
      slot: 'chat',
      name: 'Alice’s chat',
      encrypted: true,
      preview: { kind: 'text', own: false, at: 40 }
    },
    {
      roomId: '!plain:test',
      slot: 'chat',
      name: 'Plain chat',
      preview: { kind: 'text', own: false, text: 'Plain preview', sender: 'Bob', at: 50 }
    }
  ])
})

it('evicts departed rooms immediately from memory and disk fallback and allows re-joining cleanly (R3 P1-4a)', () => {
  const { launch, store } = fixture()
  const cache = launch(0)
  const twoRoomReady: MatrixSnapshot = { ...ready, rooms: ready.rooms.slice(0, 2) }
  const twoRows = sampleRows.slice(0, 2)

  expect(cache.save(twoRoomReady, twoRows)).toBe(true)
  cache.flush()
  expect(cache.view(connecting)?.map(row => row.roomId)).toEqual(['!room:test', '!plain:test'])

  // Depart one room: immediately pruned in memory AND persisted on disk.
  expect(cache.view({ ...connecting, departedRoomIds: ['!room:test'] })?.map(row => row.roomId)).toEqual(['!plain:test'])
  expect(launch(0).view(connecting)?.map(row => row.roomId)).toEqual(['!plain:test'])

  // Depart the last remaining room: fallback returns undefined and disk slot is removed so it never resurrects.
  expect(cache.view({ ...connecting, departedRoomIds: ['!plain:test'] })).toBeUndefined()
  expect(store.removeItem).toHaveBeenCalledWith('roster-v2')
  expect(launch(0).view(connecting)).toBeUndefined()

  // Re-joining the previously departed room saves and restores cleanly on subsequent cold launches.
  const rejoinedReady: MatrixSnapshot = { ...ready, rooms: [ready.rooms[1]!] }
  expect(cache.save(rejoinedReady, [sampleRows[1]!])).toBe(true)
  cache.flush()
  expect(launch(0).view(connecting)?.map(row => row.roomId)).toEqual(['!plain:test'])
})

it('evicts a departed room from disk even when a debounced empty save has not flushed yet (R4 P1-B)', () => {
  vi.useFakeTimers()
  const { launch, store } = fixture()
  const cache = launch(2_000)
  const oneRoomReady: MatrixSnapshot = { ...ready, rooms: [ready.rooms[1]!] }

  // 1. Persist a 1-room roster to disk.
  expect(cache.save(oneRoomReady, [sampleRows[1]!])).toBe(true)
  cache.flush()
  expect(launch(2_000).view(connecting)?.map(row => row.roomId)).toEqual(['!plain:test'])

  // 2. Queue a debounced empty roster save (in-memory becomes [], disk still holds '!plain:test').
  expect(cache.save({ ...ready, rooms: [] }, [])).toBe(true)
  expect(launch(2_000).view(connecting)?.map(row => row.roomId)).toEqual(['!plain:test'])

  // 3. Before the debounce timer fires, evictRooms(['!plain:test']) MUST clear disk synchronously!
  cache.evictRooms(['!plain:test'], oneRoomReady)
  expect(store.removeItem).toHaveBeenCalledWith('roster-v2')
  expect(launch(2_000).view(connecting)).toBeUndefined()
})
