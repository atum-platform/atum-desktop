import { describe, expect, it, vi } from 'vitest'

import type { MatrixMessage, MatrixRoom, MatrixSnapshot } from './matrix'
import {
  applyMatrixEphemeral,
  carryMatrixEphemeral,
  createMatrixSnapshotDecoder,
  createMatrixSnapshotEncoder,
  matrixEphemeralOnly,
  matrixJsonSnapshotEquality,
  matrixShallowSnapshotEquality,
  matrixSnapshotUpdate,
  type MatrixSnapshotUpdate,
  matrixSnapshotValueEqual,
  matrixStructuralSnapshotEquality,
  stampMatrixSnapshotValue
} from './matrix-snapshot-lanes'

const room = (id: string, extra: Partial<MatrixRoom> = {}): MatrixRoom => ({
  id,
  name: id,
  membership: 'join',
  encrypted: true,
  participants: [{ userId: '@owner:test', membership: 'join' }],
  ...extra
})

const message = (id: string, extra: Partial<MatrixMessage> = {}): MatrixMessage =>
  ({ id, sender: '@owner:test', body: id, timestamp: 1, own: true, readBy: [], ...extra }) as MatrixMessage

const base = (extra: Partial<MatrixSnapshot> = {}): MatrixSnapshot => ({
  state: 'ready',
  identity: { userId: '@owner:test', deviceId: 'DEV' },
  rooms: [room('!a:test'), room('!b:test')],
  roomId: '!a:test',
  messages: [message('$1'), message('$2')],
  error: null,
  ...extra
})

let generations = 0
const encoder = (equality = matrixShallowSnapshotEquality) =>
  createMatrixSnapshotEncoder(`g${++generations}`, equality)

describe('split MatrixSnapshot delivery (M-C2)', () => {
  it('starts with one full snapshot, then sends nothing while nothing changed', () => {
    const lanes = encoder()
    const first = base()

    expect(lanes.encode(first)).toMatchObject({ kind: 'full', sequence: 0, snapshot: first })
    expect(lanes.encode({ ...first })).toBeNull()
  })

  it('keeps roster changes on the roster lane and timeline changes on the open-room lane', () => {
    const lanes = encoder()
    const first = base()
    lanes.encode(first)

    const rooms = [...first.rooms, room('!c:test')]
    const roster = lanes.encode({ ...first, rooms })
    expect(roster).toMatchObject({ kind: 'delta', sequence: 1 })
    expect(roster).toHaveProperty('roster.set.rooms')
    expect(roster).not.toHaveProperty('openRoom')

    const open = lanes.encode({ ...first, rooms, messages: [message('$3')] })
    expect(open).toMatchObject({ kind: 'delta', sequence: 2 })
    expect(open).toHaveProperty('openRoom.set.messages')
    expect(open).not.toHaveProperty('roster')
  })

  it('treats re-spread rooms with untouched contents as unchanged (main’s projections)', () => {
    const lanes = encoder()
    const first = base()
    lanes.encode(first)

    expect(lanes.encode({ ...first, rooms: first.rooms.map(value => ({ ...value })) })).toBeNull()
  })

  it('compares content in the SDK, where every pass re-projects fresh objects', () => {
    const lanes = encoder(matrixJsonSnapshotEquality())
    lanes.encode(base())

    expect(lanes.encode(base())).toBeNull()
    expect(lanes.encode(base({ rooms: [room('!a:test', { name: 'Renamed' }), room('!b:test')] }))).toHaveProperty(
      'roster.set.rooms'
    )
  })

  it('carries removed keys so the receiver drops them', () => {
    const lanes = encoder()
    const decoder = createMatrixSnapshotDecoder()
    decoder.apply(lanes.encode(base({ typing: ['@friend:test'], degraded: true }))!)

    const update = lanes.encode(base())!
    expect(update).toMatchObject({ roster: { unset: ['degraded'] }, openRoom: { unset: ['typing'] } })
    const merged = decoder.apply(update)!
    expect(merged).not.toHaveProperty('degraded')
    expect(merged).not.toHaveProperty('typing')
  })

  it('sends typing and other people’s read ticks on the ephemeral lane only, with no roster or timeline clone', () => {
    const lanes = encoder()
    const decoder = createMatrixSnapshotDecoder()
    const first = base()
    const held = decoder.apply(lanes.encode(first)!)!

    const update = lanes.ephemeral({
      roomId: '!a:test',
      roomTyping: { '!b:test': ['@friend:test'] },
      typing: [],
      readBy: { '$2': ['@friend:test'] }
    })!

    expect(matrixEphemeralOnly(update)).toBe(true)
    expect(update).not.toHaveProperty('roster')
    expect(update).not.toHaveProperty('openRoom')

    const merged = decoder.apply(update)!
    // Only the room and the message that moved are new objects; everything else is the same one.
    expect(merged.rooms[0]).toBe(held.rooms[0])
    expect(merged.rooms[1]).toEqual({ ...held.rooms[1], typing: ['@friend:test'] })
    expect(merged.messages[0]).toBe(held.messages[0])
    expect(merged.messages[1]?.readBy).toEqual(['@friend:test'])
    expect(merged.identity).toBe(held.identity)

    // The next ordinary pass starts from what the receiver now holds: no echo of the tick.
    expect(lanes.encode(merged)).toBeNull()
  })

  it('applies open-room ticks only to the room they belong to', () => {
    const shown = base({ roomId: '!b:test', typing: [] })
    const next = applyMatrixEphemeral(shown, { roomId: '!a:test', typing: ['@friend:test'], readBy: { '$1': ['@x:test'] } })

    expect(next).toBe(shown)
  })

  it('clears a room’s typing when nobody types there any more', () => {
    const shown = base({ rooms: [room('!a:test', { typing: ['@friend:test'] })] })
    const next = applyMatrixEphemeral(shown, { roomId: '!a:test', roomTyping: { '!a:test': [] } })

    expect(next.rooms[0]).not.toHaveProperty('typing')
  })

  it('ignores a delta from a stale account/session generation, and any delta until the next full one', () => {
    const decoder = createMatrixSnapshotDecoder()
    const accountA = encoder()
    const accountB = encoder()
    const a = base()
    decoder.apply(accountA.encode(a)!)

    // Account switch: B's full snapshot replaces A's whole.
    const b = base({ identity: { userId: '@other:test', deviceId: 'DEV2' }, rooms: [room('!z:test')] })
    expect(decoder.apply(accountB.encode(b)!)).toBe(b)

    // A late delta from A never merges into B.
    const stale = accountA.encode({ ...a, rooms: [...a.rooms, room('!leak:test')] })!
    expect(stale.kind).toBe('delta')
    expect(decoder.apply(stale)).toBeNull()
    expect(decoder.current()).toBe(b)
  })

  it('drops an out-of-order delta and waits for a fresh full snapshot (gap, or a reloaded window)', () => {
    const lanes = encoder()
    const decoder = createMatrixSnapshotDecoder()
    const first = base()
    const full = lanes.encode(first)!

    const one = lanes.encode({ ...first, rooms: [room('!a:test')] })!
    const two = lanes.encode({ ...first, rooms: [room('!b:test')] })!

    // A window that reloaded holds no base: nothing merges.
    expect(decoder.apply(one)).toBeNull()
    decoder.apply(full)
    // Skipping `one` is a gap: refused, and so is everything after it until a full snapshot.
    expect(decoder.apply(two)).toBeNull()
    expect(decoder.apply(lanes.ephemeral({ roomId: '!a:test', typing: ['@x:test'] })!)).toBeNull()

    const resync = lanes.full(lanes.last()!)
    expect(resync.generation).not.toBe(full.generation)
    expect(decoder.apply(resync)?.rooms).toEqual([room('!b:test')])
  })

  it('ignores a delayed older-generation full snapshot or delta from the same sender (Sol R1 P2)', () => {
    const lanes = encoder()
    const decoder = createMatrixSnapshotDecoder()
    const first = lanes.encode(base())!
    const delayedDelta = lanes.encode(base({ roomId: '!b:test' }))!
    const newer = lanes.full(base({ rooms: [room('!new:test')] }))

    decoder.apply(newer)
    expect(decoder.apply(first)).toBeUndefined()
    expect(decoder.apply(delayedDelta)).toBeUndefined()
    // The newer base is intact and keeps merging.
    expect(decoder.current()?.rooms).toEqual([room('!new:test')])
    expect(decoder.apply(lanes.encode(base({ rooms: [room('!new:test')], roomId: '!c:test' }))!)?.roomId).toBe('!c:test')
  })

  it('accepts only well-formed envelopes', () => {
    const lanes = encoder()
    const full = lanes.encode(base())!

    expect(matrixSnapshotUpdate(full)).toBe(true)
    expect(matrixSnapshotUpdate(lanes.encode(base({ roomId: null }))!)).toBe(true)
    expect(matrixSnapshotUpdate(base())).toBe(false)
    expect(matrixSnapshotUpdate({ ...full, sequence: -1 })).toBe(false)
    expect(matrixSnapshotUpdate({ ...full, snapshot: { state: 'ready' } })).toBe(false)
    expect(matrixSnapshotUpdate({ kind: 'delta', generation: 'g#1', sequence: 1, roster: { set: [] } })).toBe(false)
    // Lane key ownership (Sol R2 P2): a roster patch never carries the timeline, and vice versa.
    expect(matrixSnapshotUpdate({ kind: 'delta', generation: 'g#1', sequence: 1, roster: { set: { messages: [] } } })).toBe(false)
    expect(matrixSnapshotUpdate({ kind: 'delta', generation: 'g#1', sequence: 1, openRoom: { set: { rooms: [] } } })).toBe(false)
    expect(matrixSnapshotUpdate({ kind: 'delta', generation: 'g#1', sequence: 1, openRoom: { set: {}, unset: ['rooms'] } })).toBe(false)
    expect(matrixSnapshotUpdate({ kind: 'delta', generation: 'g#1', sequence: 1, roster: { set: { rooms: [] } }, openRoom: { set: { messages: [] } } })).toBe(true)
    expect(matrixSnapshotUpdate({ kind: 'delta', generation: 'g#1', sequence: 1, ephemeral: { roomId: 1 } })).toBe(false)
    expect(
      matrixSnapshotUpdate({ kind: 'delta', generation: 'g#1', sequence: 1, ephemeral: { roomId: null, roomTyping: { '!a': [1] } } })
    ).toBe(false)
  })

  it('keeps newer typing and read ticks when main republishes an older derived snapshot', () => {
    const published = base()
    const ticked = applyMatrixEphemeral(published, {
      roomId: '!a:test',
      roomTyping: { '!a:test': ['@friend:test'] },
      typing: ['@friend:test'],
      readBy: { '$1': ['@friend:test'] }
    })
    const enriched = { ...published, messages: published.messages.map(value => ({ ...value, appBot: undefined })) }
    const carried = carryMatrixEphemeral(ticked, enriched)

    expect(carried.typing).toEqual(['@friend:test'])
    expect(carried.rooms[0]?.typing).toEqual(['@friend:test'])
    expect(carried.messages[0]?.readBy).toEqual(['@friend:test'])
  })

  it('round-trips a sequence of mixed lanes to the same snapshot the sender holds', () => {
    const lanes = encoder(matrixJsonSnapshotEquality())
    const decoder = createMatrixSnapshotDecoder()
    const steps: MatrixSnapshot[] = [
      base(),
      base({ rooms: [room('!a:test', { unread: 2 } as Partial<MatrixRoom>), room('!b:test')] }),
      base({ roomId: '!b:test', messages: [message('$9')] }),
      base({ roomId: '!b:test', messages: [message('$9')], security: undefined })
    ]
    let held: MatrixSnapshot | null = null

    for (const step of steps) {
      const update: MatrixSnapshotUpdate | null = lanes.encode(step)

      if (update) {
        held = decoder.apply(update)
      }

      expect(held).toEqual(JSON.parse(JSON.stringify(step)))
    }
  })

  it('diffs lanes without invoking JSON.stringify over unchanged or changed rooms and messages', () => {
    const lanes = encoder(matrixJsonSnapshotEquality())
    const decoder = createMatrixSnapshotDecoder()
    const roomA = room('!a:test')
    const roomB = room('!b:test')
    const msg1 = message('$1')
    const msg2 = message('$2')
    const first = base({ rooms: [roomA, roomB], messages: [msg1, msg2] })

    const stringifySpy = vi.spyOn(JSON, 'stringify')

    try {
      const initial = lanes.encode(first)!
      expect(decoder.apply(initial)).toBe(first)

      // Identical snapshot with freshly constructed wrapper objects and unchanged room/message refs.
      expect(lanes.encode(base({ rooms: [roomA, roomB], messages: [msg1, msg2] }))).toBeNull()

      // Only roomB changes; roomA and messages keep exact identity.
      const roomBNext = room('!b:test', { name: 'Updated B' })
      const rosterDelta = lanes.encode(base({ rooms: [roomA, roomBNext], messages: [msg1, msg2] }))!
      expect(rosterDelta).toMatchObject({ kind: 'delta', sequence: 1 })
      expect(rosterDelta).toHaveProperty('roster.set.rooms')
      expect(rosterDelta).not.toHaveProperty('openRoom')
      const afterRoster = decoder.apply(rosterDelta)!
      expect(afterRoster.rooms[0]).toBe(roomA)
      expect(afterRoster.rooms[1]).toBe(roomBNext)
      expect(afterRoster.messages).toBe(first.messages)

      // Only open-room messages append one new message; rooms keeps exact identity.
      const msg3 = message('$3')
      const openDelta = lanes.encode(base({ rooms: [roomA, roomBNext], messages: [msg1, msg2, msg3] }))!
      expect(openDelta).toMatchObject({ kind: 'delta', sequence: 2 })
      expect(openDelta).toHaveProperty('openRoom.set.messages')
      expect(openDelta).not.toHaveProperty('roster')
      const afterOpen = decoder.apply(openDelta)!
      expect(afterOpen.rooms).toBe(afterRoster.rooms)
      expect(afterOpen.messages).toEqual([msg1, msg2, msg3])

      expect(stringifySpy).not.toHaveBeenCalled()
    } finally {
      stringifySpy.mockRestore()
    }
  })

  it('matches JSON structural equality semantics and short-circuits on matching revision stamps', () => {
    expect(matrixSnapshotValueEqual({ a: 1, b: undefined }, { a: 1 })).toBe(true)
    expect(matrixSnapshotValueEqual({ a: 1, b: undefined }, { a: 1, c: undefined })).toBe(true)
    expect(matrixSnapshotValueEqual({ a: 1, b: null }, { a: 1 })).toBe(false)
    expect(matrixSnapshotValueEqual({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(true)
    expect(matrixSnapshotValueEqual([1, { x: 'ok' }], [1, { x: 'ok' }])).toBe(true)
    expect(matrixSnapshotValueEqual([1, { x: 'ok' }], [1, { x: 'diff' }])).toBe(false)
    expect(matrixSnapshotValueEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3]))).toBe(true)
    expect(matrixSnapshotValueEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 4]))).toBe(false)

    // Two distinct arrays stamped with the same tracker and monotonic revision compare equal in O(1).
    const tracker = {}
    const left = stampMatrixSnapshotValue([room('!a:test')], tracker, 7)
    const right = stampMatrixSnapshotValue([room('!a:test')], tracker, 7)
    expect(matrixStructuralSnapshotEquality('rooms', left, right)).toBe(true)

    // Different revision falls through to structural check.
    const changed = stampMatrixSnapshotValue([room('!a:test', { name: 'Changed' })], tracker, 8)
    expect(matrixStructuralSnapshotEquality('rooms', left, changed)).toBe(false)
  })
})
