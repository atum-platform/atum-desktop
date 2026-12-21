import type { MatrixMessage, MatrixRoom, MatrixSnapshot } from './matrix'

/**
 * Split delivery of the person's `MatrixSnapshot` across the SDK -> main -> UI hops (M-C2).
 *
 * The SDK still projects one `MatrixSnapshot`; only its *delivery* is split. Each hop keeps
 * the receiver's last copy and sends just the top-level keys that changed, grouped by lane:
 *
 * - `roster`: the room list, sidebar and account-wide state (everything not open-room).
 * - `openRoom`: the open room's timeline and state (`MATRIX_OPEN_ROOM_KEYS`).
 * - `ephemeral`: `m.typing` and other people's `m.receipt` read ticks. These never cause a
 *   roster rebuild or an open-room timeline clone; they patch the receiver's copy in place.
 *
 * Every update carries the sender's `generation` (one per SDK start, account or UI load) and
 * a `sequence`. A receiver applies a delta only on top of the full snapshot of the same
 * generation, in order. Anything else (a stale account/session, a gap, no base after a
 * window reload) is dropped and the receiver asks for a fresh full snapshot instead.
 */

/** Top-level keys owned by the open room. Every other key travels on the roster lane. */
export const MATRIX_OPEN_ROOM_KEYS: ReadonlySet<string> = new Set<keyof MatrixSnapshot>([
  'roomId',
  'destination',
  'messages',
  'latestIncomingMessageId',
  'firstRunGreetingReplyId',
  'readMarkerEventId',
  'unreadFromEventId',
  'pinnedMessages',
  'threads',
  'membershipLines',
  'typing',
  'historyStart',
  'confirmedZeroOwnMessages',
  'members',
  'historyFocused',
  'canSend',
  'localTurns',
  'hermesPrompts'
])

export interface MatrixSnapshotPatch {
  set: Partial<MatrixSnapshot>
  /** Keys the receiver must drop (absent or `undefined` in the new snapshot). */
  unset?: string[]
}

/** Typing and other people's read receipts: display-only, never a roster or timeline rebuild. */
export interface MatrixEphemeralUpdate {
  /** The open room `typing`/`readBy` belong to; a receiver showing another room ignores them. */
  roomId: string | null
  /** Changed per-room typing only; an empty list means nobody types there now. */
  roomTyping?: Record<string, string[]>
  /** Who types in the open room, when it changed. */
  typing?: string[]
  /** Changed `readBy` of open-room messages, by message id. */
  readBy?: Record<string, string[]>
}

export type MatrixSnapshotUpdate =
  | { kind: 'full'; generation: string; sequence: number; snapshot: MatrixSnapshot }
  | {
      kind: 'delta'
      generation: string
      sequence: number
      roster?: MatrixSnapshotPatch
      openRoom?: MatrixSnapshotPatch
      ephemeral?: MatrixEphemeralUpdate
    }

const objectLike = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/** A lane patch touching only its own keys (`openRoom`: MATRIX_OPEN_ROOM_KEYS; `roster`: all others). */
const patchLike = (value: unknown, openRoom: boolean) =>
  value === undefined ||
  (objectLike(value) &&
    objectLike(value.set) &&
    Object.keys(value.set).every(key => MATRIX_OPEN_ROOM_KEYS.has(key) === openRoom) &&
    (value.unset === undefined ||
      (Array.isArray(value.unset) &&
        value.unset.every(key => typeof key === 'string' && MATRIX_OPEN_ROOM_KEYS.has(key) === openRoom))))

const listMap = (value: unknown) =>
  value === undefined ||
  (objectLike(value) &&
    Object.values(value).every(list => Array.isArray(list) && list.every(item => typeof item === 'string')))

/** The envelope's header and the shape of each lane; anything else is not an update. */
export function matrixSnapshotUpdate(value: unknown): value is MatrixSnapshotUpdate {
  if (
    !objectLike(value) ||
    typeof value.generation !== 'string' ||
    !Number.isSafeInteger(value.sequence) ||
    (value.sequence as number) < 0
  ) {
    return false
  }

  if (value.kind === 'full') {
    const snapshot = value.snapshot

    return objectLike(snapshot) && typeof snapshot.state === 'string' && Array.isArray(snapshot.rooms) && Array.isArray(snapshot.messages)
  }

  const ephemeral = value.ephemeral

  return (
    value.kind === 'delta' &&
    patchLike(value.roster, false) &&
    patchLike(value.openRoom, true) &&
    (ephemeral === undefined ||
      (objectLike(ephemeral) &&
        (ephemeral.roomId === null || typeof ephemeral.roomId === 'string') &&
        listMap(ephemeral.roomTyping) &&
        listMap(ephemeral.readBy) &&
        (ephemeral.typing === undefined ||
          (Array.isArray(ephemeral.typing) && ephemeral.typing.every(item => typeof item === 'string')))))
  )
}

/** Only `ephemeral` changed: no roster or open-room key moved. */
export function matrixEphemeralOnly(update: MatrixSnapshotUpdate): update is Extract<MatrixSnapshotUpdate, { kind: 'delta' }> & {
  ephemeral: MatrixEphemeralUpdate
} {
  return update.kind === 'delta' && !update.roster && !update.openRoom && Boolean(update.ephemeral)
}

type Equality = (key: string, previous: unknown, next: unknown) => boolean

function plainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function shallowObjectEqual(left: unknown, right: unknown): boolean {
  if (left === right) {
    return true
  }

  if (!plainObject(left) || !plainObject(right)) {
    return false
  }

  let leftCount = 0

  for (const key in left) {
    if (!Object.hasOwn(left, key)) {
      continue
    }

    leftCount++

    if (!Object.hasOwn(right, key) || left[key] !== right[key]) {
      return false
    }
  }

  let rightCount = 0

  for (const key in right) {
    if (Object.hasOwn(right, key)) {
      rightCount++
    }
  }

  return leftCount === rightCount
}

/**
 * Monotonic revision stamps attached to immutable snapshot lane values (e.g. `rooms[]`,
 * `messages[]`) by a producer. WeakMap-backed so stamps never leak memory and never alter
 * the wire format of `MatrixSnapshot` or `MatrixSnapshotUpdate`.
 */
interface SnapshotValueStamp {
  tracker: object
  revision: number
}

const snapshotValueStamps = new WeakMap<object, SnapshotValueStamp>()

/**
 * Associates an immutable snapshot value (object or array) with a producer's monotonic revision.
 * Two values stamped by the same tracker with the same revision compare equal in O(1) without
 * walking nested elements.
 */
export function stampMatrixSnapshotValue<T extends object>(value: T, tracker: object, revision: number): T {
  snapshotValueStamps.set(value, { tracker, revision })

  return value
}

/**
 * Allocation-free structural equality matching JSON snapshot semantics (own enumerable keys with
 * `undefined` values are treated as absent, just as `JSON.stringify` omits them), while taking
 * O(1) short-circuits on shared object/array references and matching revision stamps.
 */
export function matrixSnapshotValueEqual(left: unknown, right: unknown): boolean {
  if (left === right) {
    return true
  }

  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') {
    return typeof left === 'number' && typeof right === 'number' && Number.isNaN(left) && Number.isNaN(right)
  }

  const leftStamp = snapshotValueStamps.get(left)
  const rightStamp = snapshotValueStamps.get(right)

  if (leftStamp && rightStamp && leftStamp.tracker === rightStamp.tracker && leftStamp.revision === rightStamp.revision) {
    return true
  }

  const leftArray = Array.isArray(left)
  const rightArray = Array.isArray(right)

  if (leftArray || rightArray) {
    if (!leftArray || !rightArray || left.length !== right.length) {
      return false
    }

    for (let index = 0; index < left.length; index++) {
      if (!matrixSnapshotValueEqual(left[index], right[index])) {
        return false
      }
    }

    return true
  }

  if (left instanceof Date || right instanceof Date) {
    return left instanceof Date && right instanceof Date && left.getTime() === right.getTime()
  }

  if (ArrayBuffer.isView(left) || ArrayBuffer.isView(right)) {
    if (
      !ArrayBuffer.isView(left) ||
      !ArrayBuffer.isView(right) ||
      left.constructor !== right.constructor ||
      left.byteLength !== right.byteLength
    ) {
      return false
    }

    const a = new Uint8Array(left.buffer, left.byteOffset, left.byteLength)
    const b = new Uint8Array(right.buffer, right.byteOffset, right.byteLength)

    for (let index = 0; index < a.length; index++) {
      if (a[index] !== b[index]) {
        return false
      }
    }

    return true
  }

  const a = left as Record<string, unknown>
  const b = right as Record<string, unknown>
  let leftCount = 0

  for (const key in a) {
    if (!Object.hasOwn(a, key)) {
      continue
    }

    const aValue = a[key]

    if (aValue === undefined) {
      continue
    }

    leftCount++

    if (!Object.hasOwn(b, key) || !matrixSnapshotValueEqual(aValue, b[key])) {
      return false
    }
  }

  let rightCount = 0

  for (const key in b) {
    if (!Object.hasOwn(b, key)) {
      continue
    }

    if (b[key] !== undefined) {
      rightCount++
    }
  }

  return leftCount === rightCount
}

/**
 * Main's cheap equality: references, arrays element by element, and one level into each
 * element. Main's projections re-spread rooms (`{ ...room, assistant }`) without touching their
 * contents, so an untouched lane compares equal without serialising anything. A false
 * "changed" only resends a key; a false "equal" is impossible while snapshots stay immutable.
 */
export const matrixShallowSnapshotEquality: Equality = (_key, previous, next) => {
  if (previous === next) {
    return true
  }

  if (Array.isArray(previous) && Array.isArray(next)) {
    if (previous.length !== next.length) {
      return false
    }

    for (let index = 0; index < previous.length; index++) {
      if (!shallowObjectEqual(previous[index], next[index])) {
        return false
      }
    }

    return true
  }

  return shallowObjectEqual(previous, next)
}

/**
 * Structural/referential equality for SDK snapshots: compares content without `JSON.stringify`,
 * short-circuiting in O(1) on cached room/message object references and matching revision stamps.
 */
export const matrixStructuralSnapshotEquality: Equality = (_key, previous, next) =>
  matrixSnapshotValueEqual(previous, next)

/**
 * The SDK's equality: compares snapshot content via fast structural/referential equality
 * (zero `JSON.stringify`), leveraging cached room/message references and revision stamps.
 */
export function matrixJsonSnapshotEquality(): Equality {
  return matrixStructuralSnapshotEquality
}

function sameList(left: readonly string[] | undefined, right: readonly string[] | undefined): boolean {
  const a = left ?? []
  const b = right ?? []

  return a.length === b.length && a.every((value, index) => value === b[index])
}

/** Applies typing and read ticks to a snapshot copy, touching only the rooms/messages that moved. */
export function applyMatrixEphemeral(snapshot: MatrixSnapshot, update: MatrixEphemeralUpdate): MatrixSnapshot {
  let next = snapshot
  const roomTyping = update.roomTyping

  if (roomTyping) {
    let changed = false

    const rooms = snapshot.rooms.map((room): MatrixRoom => {
      const typing = roomTyping[room.id]

      if (!typing || sameList(room.typing, typing)) {
        return room
      }

      changed = true

      if (typing.length) {
        return { ...room, typing }
      }

      const { typing: _cleared, ...rest } = room

      return rest
    })

    if (changed) {
      next = { ...next, rooms }
    }
  }

  if (update.roomId !== snapshot.roomId) {
    return next
  }

  if (update.typing && !sameList(snapshot.typing, update.typing)) {
    next = { ...next, typing: update.typing }
  }

  const readBy = update.readBy

  if (readBy) {
    let changed = false

    const messages = snapshot.messages.map((message): MatrixMessage => {
      const readers = readBy[message.id]

      if (!readers || sameList(message.readBy, readers)) {
        return message
      }

      changed = true

      return { ...message, readBy: readers }
    })

    if (changed) {
      next = { ...next, messages }
    }
  }

  return next
}

/**
 * Keeps the newest typing/read ticks when main republishes an older derived snapshot (for
 * example app-bot display enrichment that started before an ephemeral update arrived).
 */
export function carryMatrixEphemeral(from: MatrixSnapshot, into: MatrixSnapshot): MatrixSnapshot {
  const roomTyping: Record<string, string[]> = {}

  for (const room of from.rooms) {
    roomTyping[room.id] = room.typing ?? []
  }

  const readBy: Record<string, string[]> = {}

  if (from.roomId === into.roomId) {
    for (const message of from.messages) {
      if (message.readBy) {
        readBy[message.id] = message.readBy
      }
    }
  }

  return applyMatrixEphemeral(into, {
    roomId: from.roomId,
    roomTyping,
    ...(from.roomId === into.roomId ? { typing: from.typing ?? [], readBy } : {})
  })
}

function applyPatch(snapshot: MatrixSnapshot, patch: MatrixSnapshotPatch): MatrixSnapshot {
  const next = { ...snapshot, ...patch.set } as Record<string, unknown>

  for (const key of patch.unset ?? []) {
    delete next[key]
  }

  return next as unknown as MatrixSnapshot
}

/** A generation is `<source>#<n>`: one source per sender (an engine start, a main boot), and
 * `n` grows with every full snapshot that source sends. */
function parseGeneration(value: string): { source: string; n: number } {
  const at = value.lastIndexOf('#')
  const n = Number(value.slice(at + 1))

  return at > 0 && Number.isSafeInteger(n) ? { source: value.slice(0, at), n } : { source: value, n: -1 }
}

/**
 * The sending side of one hop. `encode` diffs against what the receiver holds; `ephemeral`
 * forwards typing/read ticks and records them so the next diff starts from the same copy.
 */
export function createMatrixSnapshotEncoder(source: string, equality: Equality = matrixShallowSnapshotEquality) {
  let last: MatrixSnapshot | undefined
  let fulls = 0
  let current = `${source}#${fulls}`
  let sequence = 0

  const full = (snapshot: MatrixSnapshot): MatrixSnapshotUpdate => {
    current = `${source}#${++fulls}`
    sequence = 0
    last = snapshot

    return { kind: 'full', generation: current, sequence, snapshot }
  }

  return {
    full,
    /** What the receiver holds now (undefined before the first full snapshot). */
    last: () => last,
    /** Next send starts over from a full snapshot (account switch, recovery, reload). */
    reset() {
      last = undefined
    },
    encode(next: MatrixSnapshot): MatrixSnapshotUpdate | null {
      if (!last) {
        return full(next)
      }

      if (last === next) {
        return null
      }

      const previous = last
      const prevRecord = previous as unknown as Record<string, unknown>
      const nextRecord = next as unknown as Record<string, unknown>
      const roster: MatrixSnapshotPatch = { set: {} }
      const openRoom: MatrixSnapshotPatch = { set: {} }
      let rosterChanged = false
      let openRoomChanged = false

      for (const key in nextRecord) {
        if (!Object.hasOwn(nextRecord, key)) {
          continue
        }

        const nextValue = nextRecord[key]
        const prevValue = prevRecord[key]
        const isOpenRoom = MATRIX_OPEN_ROOM_KEYS.has(key)
        const lane = isOpenRoom ? openRoom : roster

        if (nextValue === undefined) {
          if (prevValue !== undefined) {
            ;(lane.unset ??= []).push(key)
            if (isOpenRoom) {
              openRoomChanged = true
            } else {
              rosterChanged = true
            }
          }
        } else if (prevValue === undefined || (prevValue !== nextValue && !equality(key, prevValue, nextValue))) {
          ;(lane.set as Record<string, unknown>)[key] = nextValue
          if (isOpenRoom) {
            openRoomChanged = true
          } else {
            rosterChanged = true
          }
        }
      }

      for (const key in prevRecord) {
        if (!Object.hasOwn(prevRecord, key) || Object.hasOwn(nextRecord, key)) {
          continue
        }

        if (prevRecord[key] !== undefined) {
          const isOpenRoom = MATRIX_OPEN_ROOM_KEYS.has(key)
          const lane = isOpenRoom ? openRoom : roster
          ;(lane.unset ??= []).push(key)
          if (isOpenRoom) {
            openRoomChanged = true
          } else {
            rosterChanged = true
          }
        }
      }

      last = next

      if (!rosterChanged && !openRoomChanged) {
        return null
      }

      return {
        kind: 'delta',
        generation: current,
        sequence: ++sequence,
        ...(rosterChanged ? { roster } : {}),
        ...(openRoomChanged ? { openRoom } : {})
      }
    },
    ephemeral(update: MatrixEphemeralUpdate, patched?: MatrixSnapshot): MatrixSnapshotUpdate | null {
      if (!last) {
        return patched ? full(patched) : null
      }

      last = patched ?? applyMatrixEphemeral(last, update)

      return { kind: 'delta', generation: current, sequence: ++sequence, ephemeral: update }
    }
  }
}

export type MatrixSnapshotEncoder = ReturnType<typeof createMatrixSnapshotEncoder>

/**
 * The receiving side of one hop. `apply` returns:
 * - the merged snapshot;
 * - `null` when the update cannot be applied (no base yet, another source's delta, or out of
 *   order): the caller asks the sender for a full snapshot and keeps showing what it has;
 * - `undefined` for a delayed update from an older generation of the same source than the one
 *   held (generations only move forward): ignored, nothing to do.
 */
export function createMatrixSnapshotDecoder() {
  let generation: string | undefined
  /** The newest generation seen, kept even while waiting for a full snapshot. */
  let newest: { source: string; n: number } | undefined
  let sequence = 0
  let current: MatrixSnapshot | undefined

  const older = (value: string) => {
    const parsed = parseGeneration(value)

    return Boolean(newest && parsed.source === newest.source && parsed.n < newest.n)
  }

  return {
    current: () => current,
    generation: () => generation,
    apply(update: MatrixSnapshotUpdate): MatrixSnapshot | null | undefined {
      if (older(update.generation)) {
        return undefined
      }

      if (update.kind === 'full') {
        generation = update.generation
        newest = parseGeneration(update.generation)
        sequence = update.sequence
        current = update.snapshot

        return current
      }

      if (!current || update.generation !== generation || update.sequence !== sequence + 1) {
        // Fence: a stale account/session or a gap never merges; wait for the next full one.
        generation = undefined

        return null
      }

      sequence = update.sequence
      let next = current

      if (update.roster) {
        next = applyPatch(next, update.roster)
      }

      if (update.openRoom) {
        next = applyPatch(next, update.openRoom)
      }

      if (update.ephemeral) {
        next = applyMatrixEphemeral(next, update.ephemeral)
      }

      current = next

      return next
    }
  }
}

export type MatrixSnapshotDecoder = ReturnType<typeof createMatrixSnapshotDecoder>
