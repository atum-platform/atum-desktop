import { describe, expect, it } from 'vitest'

import type { MatrixMessage, MatrixRoom, MatrixSnapshot } from '../../shared/matrix'

import {
  $matrixComposer,
  $matrixEphemeral,
  $matrixOpenRoom,
  $matrixRoster,
  $matrixSyncStatus,
  createMatrixSnapshotStore,
  INITIAL_MATRIX_SNAPSHOT,
  publishMatrixSnapshot,
  resetMatrixSnapshotStore,
  stabilizeMatrixSnapshot
} from './snapshot-atoms'

function makeRoom(id: string, overrides: Partial<MatrixRoom> = {}): MatrixRoom {
  return {
    id,
    name: `Room ${id}`,
    membership: 'join',
    direct: true,
    encrypted: false,
    assistant: false,
    unread: false,
    unreadNotifications: 0,
    lastActiveAt: 1_000,
    ...overrides
  }
}

function makeMessage(id: string, overrides: Partial<MatrixMessage> = {}): MatrixMessage {
  return {
    id,
    sender: '@alice:test',
    own: false,
    encrypted: false,
    decryptionFailed: false,
    pending: false,
    failed: false,
    attachment: false,
    body: `Body for ${id}`,
    timestamp: 1_000,
    ...overrides
  }
}

function makeReadySnapshot(overrides: Partial<MatrixSnapshot> = {}): MatrixSnapshot {
  return {
    ...INITIAL_MATRIX_SNAPSHOT,
    state: 'ready',
    identity: { userId: '@me:test', deviceId: 'DEV1' },
    roomId: '!open:test',
    rooms: [
      makeRoom('!open:test', { name: 'Open Chat' }),
      makeRoom('!other:test', { name: 'Other Chat' })
    ],
    messages: [
      makeMessage('$m1', { body: 'First', timestamp: 1_000 }),
      makeMessage('$m2', { body: 'Second', timestamp: 2_000 }),
      makeMessage('$m3', { body: 'Third', own: true, sender: '@me:test', timestamp: 3_000 })
    ],
    ...overrides
  }
}

describe('snapshot-atoms slice isolation & referential stability', () => {
  it('reuses identical snapshot & nested object references when a freshly cloned payload has no changes', () => {
    const base = makeReadySnapshot()
    const cloned = structuredClone(base)
    const stabilized = stabilizeMatrixSnapshot(base, cloned)

    expect(stabilized).toBe(base)
    expect(stabilized.rooms).toBe(base.rooms)
    expect(stabilized.messages).toBe(base.messages)
  })

  it('preserves $shell, $account, $roster, $openRoom, $composer, and $syncStatus identity on ephemeral presence updates', () => {
    const store = createMatrixSnapshotStore(INITIAL_MATRIX_SNAPSHOT)
    store.publish(makeReadySnapshot())

    const shellBefore = store.$shell.get()
    const accountBefore = store.$account.get()
    const rosterBefore = store.$roster.get()
    const openRoomBefore = store.$openRoom.get()
    const composerBefore = store.$composer.get()
    const syncBefore = store.$syncStatus.get()
    const ephemeralBefore = store.$ephemeral.get()

    store.publish(
      makeReadySnapshot({
        presence: {
          users: [{ userId: '@alice:test', state: 'online' }]
        }
      })
    )

    expect(store.$ephemeral.get()).not.toBe(ephemeralBefore)
    expect(store.$shell.get()).toBe(shellBefore)
    expect(store.$account.get()).toBe(accountBefore)
    expect(store.$roster.get()).toBe(rosterBefore)
    expect(store.$openRoom.get()).toBe(openRoomBefore)
    expect(store.$composer.get()).toBe(composerBefore)
    expect(store.$syncStatus.get()).toBe(syncBefore)
  })

  it('preserves $shell, $account, $roster, $openRoom, $composer, and $ephemeral identity on background sync status updates', () => {
    const store = createMatrixSnapshotStore(INITIAL_MATRIX_SNAPSHOT)
    store.publish(makeReadySnapshot())

    const shellBefore = store.$shell.get()
    const accountBefore = store.$account.get()
    const rosterBefore = store.$roster.get()
    const openRoomBefore = store.$openRoom.get()
    const composerBefore = store.$composer.get()
    const ephemeralBefore = store.$ephemeral.get()
    const syncBefore = store.$syncStatus.get()

    store.publish(makeReadySnapshot({ degraded: true, cacheOnly: true }))

    expect(store.$syncStatus.get()).not.toBe(syncBefore)
    expect(store.$syncStatus.get().degraded).toBe(true)
    expect(store.$syncStatus.get().cacheOnly).toBe(true)
    expect(store.$shell.get()).toBe(shellBefore)
    expect(store.$account.get()).toBe(accountBefore)
    expect(store.$roster.get()).toBe(rosterBefore)
    expect(store.$openRoom.get()).toBe(openRoomBefore)
    expect(store.$composer.get()).toBe(composerBefore)
    expect(store.$ephemeral.get()).toBe(ephemeralBefore)
  })

  it('preserves $openRoom, $composer, and $shell identity when another room gets an unread badge, preview, or typing', () => {
    const store = createMatrixSnapshotStore(INITIAL_MATRIX_SNAPSHOT)
    store.publish(makeReadySnapshot())

    const shellBefore = store.$shell.get()
    const rosterBefore = store.$roster.get()
    const openRoomBefore = store.$openRoom.get()
    const composerBefore = store.$composer.get()

    store.publish(
      makeReadySnapshot({
        rooms: [
          makeRoom('!open:test', { name: 'Open Chat' }),
          makeRoom('!other:test', {
            name: 'Other Chat',
            unread: true,
            unreadNotifications: 3,
            firstLine: 'Ping!',
            lastActiveAt: 9_999,
            typing: ['@bob:test']
          })
        ]
      })
    )

    expect(store.$roster.get()).not.toBe(rosterBefore)
    expect(store.$openRoom.get()).toBe(openRoomBefore)
    expect(store.$composer.get()).toBe(composerBefore)
    expect(store.$shell.get()).toBe(shellBefore)
  })

  it('preserves $openRoom, $composer, and $account identity when someone types in the open human room', () => {
    const store = createMatrixSnapshotStore(INITIAL_MATRIX_SNAPSHOT)
    store.publish(makeReadySnapshot())

    const accountBefore = store.$account.get()
    const openRoomBefore = store.$openRoom.get()
    const composerBefore = store.$composer.get()
    const ephemeralBefore = store.$ephemeral.get()

    store.publish(makeReadySnapshot({ typing: ['@alice:test'] }))

    expect(store.$ephemeral.get()).not.toBe(ephemeralBefore)
    expect(store.$ephemeral.get().typing).toEqual(['@alice:test'])
    expect(store.$account.get()).toBe(accountBefore)
    expect(store.$openRoom.get()).toBe(openRoomBefore)
    expect(store.$composer.get()).toBe(composerBefore)
  })

  it('preserves untouched MatrixMessage identities and $composer/$roster when readBy changes on one message', () => {
    const store = createMatrixSnapshotStore(INITIAL_MATRIX_SNAPSHOT)
    store.publish(makeReadySnapshot())

    const openRoomBefore = store.$openRoom.get()
    const composerBefore = store.$composer.get()
    const rosterBefore = store.$roster.get()
    const m1Before = openRoomBefore.messages[0]
    const m2Before = openRoomBefore.messages[1]
    const m3Before = openRoomBefore.messages[2]

    store.publish(
      makeReadySnapshot({
        messages: [
          makeMessage('$m1', { body: 'First', timestamp: 1_000 }),
          makeMessage('$m2', { body: 'Second', timestamp: 2_000 }),
          makeMessage('$m3', {
            body: 'Third',
            own: true,
            sender: '@me:test',
            timestamp: 3_000,
            readBy: ['@alice:test']
          })
        ]
      })
    )

    const openRoomAfter = store.$openRoom.get()
    expect(openRoomAfter).not.toBe(openRoomBefore)
    expect(openRoomAfter.messages[0]).toBe(m1Before)
    expect(openRoomAfter.messages[1]).toBe(m2Before)
    expect(openRoomAfter.messages[2]).not.toBe(m3Before)
    expect(store.$composer.get()).toBe(composerBefore)
    expect(store.$roster.get()).toBe(rosterBefore)
  })

  it('updates $composer when agent typing changes in an assistant room', () => {
    const store = createMatrixSnapshotStore(INITIAL_MATRIX_SNAPSHOT)
    const assistantBase = makeReadySnapshot({
      assistant: { userId: '@atum:test', deviceId: 'BOT1' },
      rooms: [makeRoom('!open:test', { name: 'Atum', assistant: true })]
    })

    store.publish(assistantBase)

    const composerBefore = store.$composer.get()

    store.publish({ ...assistantBase, typing: ['@atum:test'] })

    expect(store.$composer.get()).not.toBe(composerBefore)
  })

  it('exposes module-level singleton slice atoms with clean reset', () => {
    resetMatrixSnapshotStore()
    publishMatrixSnapshot(makeReadySnapshot())

    const openRoomRef = $matrixOpenRoom.get()
    const composerRef = $matrixComposer.get()
    const rosterRef = $matrixRoster.get()

    publishMatrixSnapshot(makeReadySnapshot({ degraded: true }))

    expect($matrixSyncStatus.get().degraded).toBe(true)
    expect($matrixOpenRoom.get()).toBe(openRoomRef)
    expect($matrixComposer.get()).toBe(composerRef)
    expect($matrixRoster.get()).toBe(rosterRef)
    expect($matrixEphemeral.get().roomId).toBe('!open:test')

    resetMatrixSnapshotStore()
    expect($matrixOpenRoom.get().state).toBe('signed_out')
  })
})
