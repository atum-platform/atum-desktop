import { describe, expect, it, vi } from 'vitest'

import type { MatrixSnapshot } from '../../shared/matrix'
import { createMatrixSnapshotEncoder, type MatrixSnapshotUpdate } from '../../shared/matrix-snapshot-lanes'

import { MATRIX_SNAPSHOT_RESYNC_WAIT_MS, subscribeMatrixSnapshots } from './snapshot-subscription'

const snapshot = (userId: string, extra: Partial<MatrixSnapshot> = {}): MatrixSnapshot => ({
  state: 'ready',
  identity: { userId, deviceId: 'DEV' },
  rooms: [],
  roomId: null,
  messages: [],
  error: null,
  ...extra
})

function bridge() {
  let push!: (update: MatrixSnapshotUpdate) => void
  const snapshotResync = vi.fn(async () => {})
  const unsubscribe = vi.fn()

  return {
    snapshotResync,
    unsubscribe,
    push: (update: MatrixSnapshotUpdate) => push(update),
    value: {
      subscribe: vi.fn(() => () => {}),
      subscribeUpdates: (listener: (update: MatrixSnapshotUpdate) => void) => {
        push = listener

        return unsubscribe
      },
      snapshotResync
    }
  }
}

let generation = 0
const encoder = () => createMatrixSnapshotEncoder(`main.${++generation}`)

describe('the window’s split snapshot subscription (M-C2)', () => {
  it('asks for a fresh full snapshot on (re)load and hydrates from it', () => {
    const b = bridge()
    const seen: MatrixSnapshot[] = []
    subscribeMatrixSnapshots(b.value, value => seen.push(value))

    expect(b.snapshotResync).toHaveBeenCalledTimes(1)

    const lanes = encoder()
    const first = snapshot('@owner:test', { rooms: [{ id: '!a:test', name: 'A', membership: 'join', encrypted: true }] })
    b.push(lanes.encode(first)!)
    b.push(lanes.ephemeral({ roomId: null, roomTyping: { '!a:test': ['@friend:test'] } })!)

    expect(seen).toHaveLength(2)
    expect(seen[1]?.rooms[0]?.typing).toEqual(['@friend:test'])
  })

  it('never merges a delta from a stale account or session, and asks again once', () => {
    const b = bridge()
    const seen: MatrixSnapshot[] = []
    subscribeMatrixSnapshots(b.value, value => seen.push(value))

    const old = encoder()
    const current = encoder()
    const a = snapshot('@a:test')
    old.encode(a)
    b.push(current.encode(snapshot('@b:test'))!)
    // An update from account A's generation arrives after B's full snapshot.
    b.push(old.encode({ ...a, roomId: '!leak:test' })!)
    b.push(old.encode({ ...a, roomId: '!leak2:test' })!)

    expect(seen.map(value => value.identity?.userId)).toEqual(['@b:test'])
    // One ask on load, one after the first refused delta; not one per refused delta.
    expect(b.snapshotResync).toHaveBeenCalledTimes(2)

    // The answer is a new full snapshot: the window starts over from it.
    b.push(current.full(snapshot('@b:test', { roomId: '!b:test' })))
    expect(seen.at(-1)?.roomId).toBe('!b:test')
  })

  it('lets the next refused delta ask again when an ask fails or never delivers (Sol R1 P2)', async () => {
    vi.useFakeTimers()

    try {
      const b = bridge()
      b.snapshotResync.mockRejectedValueOnce(new Error('main busy'))
      subscribeMatrixSnapshots(b.value, () => {})
      await vi.advanceTimersByTimeAsync(0)

      const stale = encoder()
      stale.encode(snapshot('@x:test'))
      // The failed ask lapsed: a refused delta asks again at once.
      b.push(stale.encode(snapshot('@x:test', { roomId: '!r:test' }))!)
      expect(b.snapshotResync).toHaveBeenCalledTimes(2)

      // This ask is accepted but no full snapshot comes: it lapses after its wait.
      b.push(stale.encode(snapshot('@x:test', { roomId: '!s:test' }))!)
      expect(b.snapshotResync).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(MATRIX_SNAPSHOT_RESYNC_WAIT_MS)
      b.push(stale.encode(snapshot('@x:test', { roomId: '!t:test' }))!)
      expect(b.snapshotResync).toHaveBeenCalledTimes(3)
    } finally {
      vi.useRealTimers()
    }
  })

  it('falls back to whole snapshots on a bridge without split delivery', () => {
    const subscribe = vi.fn(() => () => {})
    const listener = vi.fn()

    subscribeMatrixSnapshots({ subscribe }, listener)

    expect(subscribe).toHaveBeenCalledWith(listener)
  })
})
