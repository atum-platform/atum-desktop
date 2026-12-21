import { atom, type ReadableAtom } from 'nanostores'
import { createContext, useContext } from 'react'

import type { MatrixMessage, MatrixRoom, MatrixSnapshot } from '../../shared/matrix'

export const INITIAL_MATRIX_SNAPSHOT: MatrixSnapshot = {
  state: 'signed_out',
  identity: null,
  rooms: [],
  roomId: null,
  messages: [],
  error: null
}

/** Ephemeral display-only state (typing, presence, live activity) decoupled from structural slices. */
export interface MatrixEphemeralSlice {
  appTurn?: MatrixSnapshot['appTurn']
  hermesActivity?: MatrixSnapshot['hermesActivity']
  hermesListening?: MatrixSnapshot['hermesListening']
  presence?: MatrixSnapshot['presence']
  roomId: string | null
  roomTyping: Readonly<Record<string, readonly string[]>>
  typing: readonly string[]
}

/** Background sync & device-health status decoupled from composer, roster, and message bubbles. */
export interface MatrixSyncStatusSlice {
  cacheOnly?: true
  degraded?: true
  deviceAccessRepair?: boolean
  deviceControlRequired?: true
  deviceDamaged?: true
  disk?: MatrixSnapshot['disk']
  error: string | null
  ownerDeviceRepair?: MatrixSnapshot['ownerDeviceRepair']
  state: MatrixSnapshot['state']
}

export interface MatrixSnapshotStore {
  /** Account-wide shell state excluding pure ephemeral updates (`presence`, open-room `typing`, background sync). */
  $account: ReadableAtom<MatrixSnapshot>
  /** Composer-scoped snapshot slice (stable across other rooms, presence, receipts, and background sync). */
  $composer: ReadableAtom<MatrixSnapshot>
  /** Ephemeral typing, presence, and live agent activity. */
  $ephemeral: ReadableAtom<MatrixEphemeralSlice>
  /** Open-room timeline and room state (stable across other rooms, presence, typing, and background sync). */
  $openRoom: ReadableAtom<MatrixSnapshot>
  /** Roster-scoped snapshot slice (stable across open-room messages, presence, wallet/store, and background sync). */
  $roster: ReadableAtom<MatrixSnapshot>
  /** Outer shell slice for `MatrixApp` (`identity`, language, appearance, startup, backfill). */
  $shell: ReadableAtom<MatrixSnapshot>
  /** Structurally stabilized full snapshot. */
  $snapshot: ReadableAtom<MatrixSnapshot>
  /** Background sync and device-health status slice. */
  $syncStatus: ReadableAtom<MatrixSyncStatusSlice>
  publish(next: MatrixSnapshot): MatrixSnapshot
  reset(next?: MatrixSnapshot): MatrixSnapshot
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function shallowEqualArray(left: readonly unknown[], right: readonly unknown[]): boolean {
  if (left === right) {
    return true
  }

  if (left.length !== right.length) {
    return false
  }

  for (let i = 0; i < left.length; i++) {
    if (!shallowEqualValue(left[i], right[i])) {
      return false
    }
  }

  return true
}

function shallowEqualObject(left: Record<string, unknown>, right: Record<string, unknown>): boolean {
  if (left === right) {
    return true
  }

  const leftKeys = Object.keys(left)
  const rightKeys = Object.keys(right)

  if (leftKeys.length !== rightKeys.length) {
    return false
  }

  for (let i = 0; i < leftKeys.length; i++) {
    const key = leftKeys[i]!

    if (!Object.prototype.hasOwnProperty.call(right, key)) {
      return false
    }

    if (!shallowEqualValue(left[key], right[key])) {
      return false
    }
  }

  return true
}

/** Bounded 2-level structural equality (fast, allocation-free, no `JSON.stringify`). */
export function shallowEqualValue(left: unknown, right: unknown, depth = 2): boolean {
  if (Object.is(left, right)) {
    return true
  }

  if (depth <= 0 || left === null || right === null || typeof left !== 'object' || typeof right !== 'object') {
    return false
  }

  if (Array.isArray(left) && Array.isArray(right)) {
    if (left.length !== right.length) {
      return false
    }

    for (let i = 0; i < left.length; i++) {
      if (!shallowEqualValue(left[i], right[i], depth - 1)) {
        return false
      }
    }

    return true
  }

  if (Array.isArray(left) || Array.isArray(right)) {
    return false
  }

  const leftObj = left as Record<string, unknown>
  const rightObj = right as Record<string, unknown>
  const leftKeys = Object.keys(leftObj)
  const rightKeys = Object.keys(rightObj)

  if (leftKeys.length !== rightKeys.length) {
    return false
  }

  for (let i = 0; i < leftKeys.length; i++) {
    const key = leftKeys[i]!

    if (!Object.prototype.hasOwnProperty.call(rightObj, key)) {
      return false
    }

    if (!shallowEqualValue(leftObj[key], rightObj[key], depth - 1)) {
      return false
    }
  }

  return true
}

function stabilizeValue<T>(previous: T, next: T, depth = 2): T {
  if (Object.is(previous, next)) {
    return previous
  }

  return shallowEqualValue(previous, next, depth) ? previous : next
}

function stabilizeListById<T extends { id: string }>(
  previous: readonly T[],
  next: readonly T[],
  depth = 3
): T[] {
  if (previous === next) {
    return previous as T[]
  }

  if (previous.length === 0 || next.length === 0) {
    return previous.length === 0 && next.length === 0 ? (previous as T[]) : (next as T[])
  }

  let byId: Map<string, T> | undefined
  let sameOrder = previous.length === next.length
  const stabilized: T[] = new Array(next.length)

  for (let i = 0; i < next.length; i++) {
    const candidate = next[i]!
    const sameSlot = i < previous.length && previous[i]!.id === candidate.id ? previous[i] : undefined

    let prior = sameSlot

    if (!prior) {
      if (!byId) {
        byId = new Map<string, T>()

        for (let j = 0; j < previous.length; j++) {
          byId.set(previous[j]!.id, previous[j]!)
        }
      }

      prior = byId.get(candidate.id)
    }

    if (prior && shallowEqualValue(prior, candidate, depth)) {
      stabilized[i] = prior

      if (!sameSlot) {
        sameOrder = false
      }
    } else {
      stabilized[i] = candidate
      sameOrder = false
    }
  }

  return sameOrder ? (previous as T[]) : stabilized
}

/**
 * Reuses object/array references from `previous` wherever values are structurally equal so
 * downstream memoized components and slice selectors see stable identities across snapshots.
 */
export function stabilizeMatrixSnapshot(previous: MatrixSnapshot, next: MatrixSnapshot): MatrixSnapshot {
  if (previous === next) {
    return previous
  }

  const rooms = stabilizeListById(previous.rooms, next.rooms, 3)
  const messages = stabilizeListById(previous.messages, next.messages, 3)

  const result: Record<string, unknown> = {}
  const prevRecord = previous as unknown as Record<string, unknown>
  const nextRecord = next as unknown as Record<string, unknown>
  const nextKeys = Object.keys(nextRecord)
  let changed = nextKeys.length !== Object.keys(prevRecord).length

  for (let i = 0; i < nextKeys.length; i++) {
    const key = nextKeys[i]!

    if (key === 'rooms') {
      result[key] = rooms

      if (rooms !== previous.rooms) {
        changed = true
      }

      continue
    }

    if (key === 'messages') {
      result[key] = messages

      if (messages !== previous.messages) {
        changed = true
      }

      continue
    }

    const prevVal = prevRecord[key]
    const nextVal = nextRecord[key]

    if (prevVal === nextVal) {
      result[key] = prevVal

      continue
    }

    const stabilized =
      Array.isArray(prevVal) && Array.isArray(nextVal)
        ? shallowEqualArray(prevVal, nextVal)
          ? prevVal
          : nextVal
        : isPlainObject(prevVal) && isPlainObject(nextVal)
          ? shallowEqualObject(prevVal, nextVal)
            ? prevVal
            : nextVal
          : stabilizeValue(prevVal, nextVal, 2)

    result[key] = stabilized

    if (stabilized !== prevVal) {
      changed = true
    }
  }

  return changed ? (result as unknown as MatrixSnapshot) : previous
}

function sameKeys(
  previous: MatrixSnapshot,
  next: MatrixSnapshot,
  keys: readonly (keyof MatrixSnapshot)[]
): boolean {
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]!

    if (!shallowEqualValue(previous[key], next[key], 2)) {
      return false
    }
  }

  return true
}

const SHELL_KEYS: readonly (keyof MatrixSnapshot)[] = [
  'state',
  'identity',
  'assistant',
  'agents',
  'agentRoster',
  'displayPreferences',
  'ownerLanguage',
  'startup',
  'readiness',
  'domainEnabled',
  'error',
  'firstRunMarker',
  'firstRunWelcome',
  'firstRunOpen'
]

const ROSTER_KEYS: readonly (keyof MatrixSnapshot)[] = [
  'state',
  'identity',
  'assistant',
  'agents',
  'agentRoster',
  'assistantSetup',
  'startup',
  'readiness',
  'rooms',
  'roomId',
  'destination',
  'domainEnabled',
  'apps',
  'appParticipants',
  'cachedRoster',
  'firstRunMarker',
  'firstRunWelcome',
  'rosterPrivateHistoryRevision',
  'ignoredUsers',
  'notesSelf',
  'companyWorkspaceEnabled',
  'founder',
  'security',
  'typing',
  'error',
  'homeserver',
  'officialAccounts',
  'petScope'
]

const OPEN_ROOM_ACCOUNT_KEYS: readonly (keyof MatrixSnapshot)[] = [
  'roomId',
  'state',
  'identity',
  'assistant',
  'assistantPath',
  'agents',
  'agentRoster',
  'apps',
  'appParticipants',
  'domainEnabled',
  'readiness',
  'linkedDocument',
  'security',
  'notesSelf',
  'savedMessages',
  'googleAssistant',
  'ownProfile',
  'ownerLanguage',
  'firstRunGreetingReplyId',
  'firstRunOpen',
  'firstRunProgress',
  'firstRunWelcome',
  'firstRunWorkPending',
  'founder',
  'companyDriveFilesEnabled',
  'deviceIsolation',
  'drafts',
  'error',
  'destination',
  'messages',
  'latestIncomingMessageId',
  'readMarkerEventId',
  'unreadFromEventId',
  'pinnedMessages',
  'threads',
  'membershipLines',
  'historyStart',
  'confirmedZeroOwnMessages',
  'members',
  'historyFocused',
  'canSend',
  'localTurns',
  'hermesPrompts',
  'hermesPromptNotice',
  'atumModel',
  'connectedModel',
  'localModel',
  'ownModel',
  'assistantSetup'
]

const COMPOSER_KEYS: readonly (keyof MatrixSnapshot)[] = [
  'roomId',
  'state',
  'identity',
  'assistant',
  'assistantPath',
  'agents',
  'apps',
  'appParticipants',
  'appTurn',
  'atumModel',
  'canSend',
  'companyDriveFilesEnabled',
  'confirmedZeroOwnMessages',
  'connectedModel',
  'deviceIsolation',
  'domainEnabled',
  'drafts',
  'error',
  'historyFocused',
  'linkedDocument',
  'localModel',
  'localTurns',
  'members',
  'notesSelf',
  'ownModel',
  'readiness'
]

/** Keys ignored by `MatrixAccountView` because dedicated leaf/ephemeral slices handle them. */
const ACCOUNT_VIEW_IGNORED_KEYS: ReadonlySet<string> = new Set<keyof MatrixSnapshot>([
  'presence',
  'degraded',
  'cacheOnly',
  'typing',
  'hermesListening',
  'appTurn'
])

function findRoom(snapshot: MatrixSnapshot, roomId: string | null): MatrixRoom | undefined {
  return roomId ? snapshot.rooms.find(room => room.id === roomId) : undefined
}

/** Room fields that affect an open conversation or composer (ignores ephemeral typing/unread on other rooms). */
function sameOpenRoomEntry(left: MatrixRoom | undefined, right: MatrixRoom | undefined, includeTyping: boolean): boolean {
  if (left === right) {
    return true
  }

  if (!left || !right) {
    return false
  }

  const leftRec = left as unknown as Record<string, unknown>
  const rightRec = right as unknown as Record<string, unknown>
  const keys = new Set([...Object.keys(leftRec), ...Object.keys(rightRec)])

  for (const key of keys) {
    if (!includeTyping && (key === 'typing' || key === 'unread' || key === 'unreadNotifications' || key === 'unreadMentions' || key === 'firstLine' || key === 'lastActiveAt')) {
      continue
    }

    if (!shallowEqualValue(leftRec[key], rightRec[key], 2)) {
      return false
    }
  }

  return true
}

/** Structural room list check for `Conversation` (ignores unread badges, previews, typing, and lastActiveAt on other rooms). */
function sameConversationRoomList(
  prevRooms: readonly MatrixRoom[],
  nextRooms: readonly MatrixRoom[],
  roomId: string | null
): boolean {
  if (prevRooms === nextRooms) {
    return true
  }

  if (prevRooms.length !== nextRooms.length) {
    return false
  }

  for (let i = 0; i < prevRooms.length; i++) {
    const left = prevRooms[i]!
    const right = nextRooms[i]!

    if (left === right) {
      continue
    }

    if (left.id !== right.id) {
      return false
    }

    if (left.id === roomId) {
      // Selected room: compare everything except `typing` (which travels on `$ephemeral`).
      if (!sameOpenRoomEntry(left, right, false)) {
        return false
      }

      // Preserve unread count on the open room for Team Space "New messages" divider.
      if (left.unread !== right.unread || left.unreadNotifications !== right.unreadNotifications) {
        return false
      }

      continue
    }

    // Other rooms: only membership, identity/name, assistant binding, and conversation marker can affect
    // forwarding targets or `conversationMainInstead`. Unread badges, typing, and previews are ignored.
    if (
      left.membership !== right.membership ||
      left.name !== right.name ||
      left.assistant !== right.assistant ||
      left.agentPrincipal !== right.agentPrincipal ||
      left.direct !== right.direct ||
      left.roomType !== right.roomType ||
      !shallowEqualValue(left.conversation, right.conversation, 2)
    ) {
      return false
    }
  }

  return true
}

function openRoomAgentTurn(snapshot: MatrixSnapshot, roomId: string | null) {
  return roomId ? snapshot.agentTurns?.find(turn => turn.roomId === roomId) : undefined
}

function sameOpenRoomListening(previous: MatrixSnapshot, next: MatrixSnapshot, roomId: string | null): boolean {
  const prevListening = Boolean(
    roomId && previous.hermesListening?.state === 'listening' && previous.hermesListening.roomId === roomId
  )

  const nextListening = Boolean(
    roomId && next.hermesListening?.state === 'listening' && next.hermesListening.roomId === roomId
  )

  return prevListening === nextListening
}

function sameComposerMessages(previous: readonly MatrixMessage[], next: readonly MatrixMessage[]): boolean {
  if (previous === next) {
    return true
  }

  if (previous.length !== next.length) {
    return false
  }

  for (let i = 0; i < previous.length; i++) {
    const left = previous[i]!
    const right = next[i]!

    if (left === right) {
      continue
    }

    // Composer ignores read receipts (`readBy`) and `reactions` on messages.
    if (
      left.id !== right.id ||
      left.sender !== right.sender ||
      left.own !== right.own ||
      left.body !== right.body ||
      left.redacted !== right.redacted ||
      left.pending !== right.pending ||
      left.failed !== right.failed ||
      left.turn !== right.turn ||
      left.replyTo !== right.replyTo ||
      left.threadRootId !== right.threadRootId ||
      left.inThread !== right.inThread ||
      !shallowEqualValue(left.appBot, right.appBot, 2)
    ) {
      return false
    }
  }

  return true
}

function selectShellSlice(previous: MatrixSnapshot, next: MatrixSnapshot): MatrixSnapshot {
  return sameKeys(previous, next, SHELL_KEYS) ? previous : next
}

function selectAccountSlice(previous: MatrixSnapshot, next: MatrixSnapshot): MatrixSnapshot {
  if (previous === next) {
    return previous
  }

  const prevRec = previous as unknown as Record<string, unknown>
  const nextRec = next as unknown as Record<string, unknown>
  const keys = new Set([...Object.keys(prevRec), ...Object.keys(nextRec)])

  for (const key of keys) {
    if (ACCOUNT_VIEW_IGNORED_KEYS.has(key)) {
      continue
    }

    if (!shallowEqualValue(prevRec[key], nextRec[key], 2)) {
      return next
    }
  }

  return previous
}

function selectRosterSlice(previous: MatrixSnapshot, next: MatrixSnapshot): MatrixSnapshot {
  return sameKeys(previous, next, ROSTER_KEYS) ? previous : next
}

function selectOpenRoomSlice(previous: MatrixSnapshot, next: MatrixSnapshot): MatrixSnapshot {
  if (previous === next) {
    return previous
  }

  if (previous.hermes !== next.hermes || !sameKeys(previous, next, OPEN_ROOM_ACCOUNT_KEYS)) {
    return next
  }

  if (!sameConversationRoomList(previous.rooms, next.rooms, next.roomId)) {
    return next
  }

  if (!sameOpenRoomListening(previous, next, next.roomId)) {
    return next
  }

  const prevTurn = openRoomAgentTurn(previous, previous.roomId)
  const nextTurn = openRoomAgentTurn(next, next.roomId)

  if (!shallowEqualValue(prevTurn?.prompts, nextTurn?.prompts, 2) || prevTurn?.notice !== nextTurn?.notice) {
    return next
  }

  return previous
}

function selectComposerSlice(previous: MatrixSnapshot, next: MatrixSnapshot): MatrixSnapshot {
  if (previous === next) {
    return previous
  }

  if (previous.hermes !== next.hermes || !sameKeys(previous, next, COMPOSER_KEYS)) {
    return next
  }

  const prevRoom = findRoom(previous, previous.roomId)
  const nextRoom = findRoom(next, next.roomId)

  if (!sameOpenRoomEntry(prevRoom, nextRoom, false)) {
    return next
  }

  if (!sameComposerMessages(previous.messages, next.messages)) {
    return next
  }

  if (!sameOpenRoomListening(previous, next, next.roomId)) {
    return next
  }

  const prevActivityRunning = previous.hermesActivity?.roomId === previous.roomId && previous.hermesActivity?.state === 'running'
  const nextActivityRunning = next.hermesActivity?.roomId === next.roomId && next.hermesActivity?.state === 'running'

  if (prevActivityRunning !== nextActivityRunning) {
    return next
  }

  const prevTurn = openRoomAgentTurn(previous, previous.roomId)
  const nextTurn = openRoomAgentTurn(next, next.roomId)

  if (
    prevTurn?.activity?.state !== nextTurn?.activity?.state ||
    !shallowEqualValue(prevTurn?.prompts, nextTurn?.prompts, 2) ||
    prevTurn?.notice !== nextTurn?.notice
  ) {
    return next
  }

  // Only assistant rooms inspect `typing` inside `MatrixComposer` (for the Stop button).
  if (nextRoom?.assistant && !shallowEqualValue(previous.typing, next.typing, 1)) {
    return next
  }

  return previous
}

function buildEphemeralSlice(snapshot: MatrixSnapshot): MatrixEphemeralSlice {
  const roomTyping: Record<string, readonly string[]> = {}

  for (let i = 0; i < snapshot.rooms.length; i++) {
    const room = snapshot.rooms[i]!

    if (room.typing && room.typing.length > 0) {
      roomTyping[room.id] = room.typing
    }
  }

  return {
    roomId: snapshot.roomId,
    typing: snapshot.typing ?? [],
    roomTyping,
    presence: snapshot.presence,
    hermesActivity: snapshot.hermesActivity,
    hermesListening: snapshot.hermesListening,
    appTurn: snapshot.appTurn
  }
}

function selectEphemeralSlice(previous: MatrixEphemeralSlice, snapshot: MatrixSnapshot): MatrixEphemeralSlice {
  const next = buildEphemeralSlice(snapshot)

  return shallowEqualValue(previous, next, 3) ? previous : next
}

function buildSyncStatusSlice(snapshot: MatrixSnapshot): MatrixSyncStatusSlice {
  return {
    state: snapshot.state,
    degraded: snapshot.degraded,
    cacheOnly: snapshot.cacheOnly,
    error: snapshot.error,
    disk: snapshot.disk,
    deviceDamaged: snapshot.deviceDamaged,
    ownerDeviceRepair: snapshot.ownerDeviceRepair,
    deviceAccessRepair: snapshot.deviceAccessRepair,
    deviceControlRequired: snapshot.deviceControlRequired
  }
}

function selectSyncStatusSlice(previous: MatrixSyncStatusSlice, snapshot: MatrixSnapshot): MatrixSyncStatusSlice {
  const next = buildSyncStatusSlice(snapshot)

  return shallowEqualValue(previous, next, 2) ? previous : next
}

/**
 * Creates an isolated nanostores snapshot store split into domain slices.
 * Each slice preserves referential identity (`prev === next`) when its relevant fields
 * have not changed, preventing unrelated background updates from cascading re-renders.
 */
export function createMatrixSnapshotStore(initialSnapshot: MatrixSnapshot = INITIAL_MATRIX_SNAPSHOT): MatrixSnapshotStore {
  const $snapshot = atom<MatrixSnapshot>(initialSnapshot)
  const $shell = atom<MatrixSnapshot>(initialSnapshot)
  const $account = atom<MatrixSnapshot>(initialSnapshot)
  const $roster = atom<MatrixSnapshot>(initialSnapshot)
  const $openRoom = atom<MatrixSnapshot>(initialSnapshot)
  const $composer = atom<MatrixSnapshot>(initialSnapshot)
  const $ephemeral = atom<MatrixEphemeralSlice>(buildEphemeralSlice(initialSnapshot))
  const $syncStatus = atom<MatrixSyncStatusSlice>(buildSyncStatusSlice(initialSnapshot))

  const publish = (rawNext: MatrixSnapshot): MatrixSnapshot => {
    const prev = $snapshot.get()
    const stabilized = stabilizeMatrixSnapshot(prev, rawNext)

    if (stabilized !== prev) {
      $snapshot.set(stabilized)
    }

    const nextShell = selectShellSlice($shell.get(), stabilized)

    if (nextShell !== $shell.get()) {
      $shell.set(nextShell)
    }

    const nextAccount = selectAccountSlice($account.get(), stabilized)

    if (nextAccount !== $account.get()) {
      $account.set(nextAccount)
    }

    const nextRoster = selectRosterSlice($roster.get(), stabilized)

    if (nextRoster !== $roster.get()) {
      $roster.set(nextRoster)
    }

    const nextOpenRoom = selectOpenRoomSlice($openRoom.get(), stabilized)

    if (nextOpenRoom !== $openRoom.get()) {
      $openRoom.set(nextOpenRoom)
    }

    const nextComposer = selectComposerSlice($composer.get(), stabilized)

    if (nextComposer !== $composer.get()) {
      $composer.set(nextComposer)
    }

    const nextEphemeral = selectEphemeralSlice($ephemeral.get(), stabilized)

    if (nextEphemeral !== $ephemeral.get()) {
      $ephemeral.set(nextEphemeral)
    }

    const nextSyncStatus = selectSyncStatusSlice($syncStatus.get(), stabilized)

    if (nextSyncStatus !== $syncStatus.get()) {
      $syncStatus.set(nextSyncStatus)
    }

    return stabilized
  }

  const reset = (next: MatrixSnapshot = INITIAL_MATRIX_SNAPSHOT): MatrixSnapshot => {
    $snapshot.set(next)
    $shell.set(next)
    $account.set(next)
    $roster.set(next)
    $openRoom.set(next)
    $composer.set(next)
    $ephemeral.set(buildEphemeralSlice(next))
    $syncStatus.set(buildSyncStatusSlice(next))

    return next
  }

  return {
    $snapshot,
    $shell,
    $account,
    $roster,
    $openRoom,
    $composer,
    $ephemeral,
    $syncStatus,
    publish,
    reset
  }
}

const defaultStore = createMatrixSnapshotStore(INITIAL_MATRIX_SNAPSHOT)

export const $matrixSnapshot = defaultStore.$snapshot
export const $matrixShell = defaultStore.$shell
export const $matrixAccount = defaultStore.$account
export const $matrixRoster = defaultStore.$roster
export const $matrixOpenRoom = defaultStore.$openRoom
export const $matrixComposer = defaultStore.$composer
export const $matrixEphemeral = defaultStore.$ephemeral
export const $matrixSyncStatus = defaultStore.$syncStatus

export function publishMatrixSnapshot(next: MatrixSnapshot): MatrixSnapshot {
  return defaultStore.publish(next)
}

export function resetMatrixSnapshotStore(next: MatrixSnapshot = INITIAL_MATRIX_SNAPSHOT): MatrixSnapshot {
  return defaultStore.reset(next)
}

export const MatrixSnapshotStoreContext = createContext<MatrixSnapshotStore>(defaultStore)

export function useMatrixSnapshotStore(): MatrixSnapshotStore {
  return useContext(MatrixSnapshotStoreContext)
}
