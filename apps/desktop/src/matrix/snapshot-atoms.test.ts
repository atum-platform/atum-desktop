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

  it('updates $composer when agent typing changes in an assistant room without re-rendering $account', () => {
    const store = createMatrixSnapshotStore(INITIAL_MATRIX_SNAPSHOT)
    const assistantBase = makeReadySnapshot({
      assistant: { userId: '@atum:test', deviceId: 'BOT1' },
      rooms: [makeRoom('!open:test', { name: 'Atum', assistant: true })]
    })

    store.publish(assistantBase)

    const accountBefore = store.$account.get()
    const composerBefore = store.$composer.get()
    const ephemeralBefore = store.$ephemeral.get()

    store.publish({ ...assistantBase, typing: ['@atum:test'] })

    expect(store.$composer.get()).not.toBe(composerBefore)
    expect(store.$ephemeral.get()).not.toBe(ephemeralBefore)
    expect(store.$ephemeral.get().typing).toEqual(['@atum:test'])
    expect(store.$account.get()).toBe(accountBefore)
  })

  it('preserves $account identity on typing ticks in company channels and private CoS rooms', () => {
    for (const roomOverrides of [
      { companyChannel: { companyId: 'co-1', channelId: 'ch-1' } },
      {
        companyPrivateCos: {
          v: 1 as const,
          classification: 'company_private_cos' as const,
          companyId: 'co-1',
          membershipIncarnation: 'inc-1',
          executorId: 'exec-1'
        },
        companyPrivateCosBound: true as const
      }
    ]) {
      const store = createMatrixSnapshotStore(INITIAL_MATRIX_SNAPSHOT)
      const base = makeReadySnapshot({
        rooms: [makeRoom('!open:test', { name: 'Team Room', ...roomOverrides })]
      })

      store.publish(base)
      const accountBefore = store.$account.get()
      const openRoomBefore = store.$openRoom.get()

      store.publish({ ...base, typing: ['@cos:test'] })

      expect(store.$account.get()).toBe(accountBefore)
      expect(store.$openRoom.get()).toBe(openRoomBefore)
      expect(store.$ephemeral.get().typing).toEqual(['@cos:test'])
    }
  })

  it('projects secondary agent work and clears it when the account signs out', () => {
    const base = makeReadySnapshot()
    const store = createMatrixSnapshotStore(base)
    const other = createMatrixSnapshotStore()
    const roomId = base.roomId!
    const activity = { roomId, invocationId: 'run', state: 'running' as const, text: 'Working', tools: [] }

    store.publish({ ...base, agentTurns: [{ roomId, activity }] })
    expect(store.$ephemeral.get().hermesActivity).toEqual(activity)
    expect(store.$roster.get().agentTurns?.[0]?.activity).toEqual(activity)
    expect(store.$composer.get().agentTurns?.[0]?.activity).toEqual(activity)
    expect(other.$ephemeral.get().hermesActivity).toBeUndefined()

    store.publish(INITIAL_MATRIX_SNAPSHOT)
    expect(store.$ephemeral.get().hermesActivity).toBeUndefined()
    for (const atom of [store.$shell, store.$account, store.$roster, store.$openRoom, store.$composer]) {
      expect(atom.get().identity).toBeNull()
      expect(atom.get().messages).toEqual([])
    }
  })

  it('propagates isolated changes to listening, forwarding permissions, and composer edit eligibility', () => {
    const base = makeReadySnapshot()
    const store = createMatrixSnapshotStore(base)
    const hermesListening = {
      roomId: base.roomId!, state: 'paused' as const, mode: 'continuous' as const, expiresAt: 10, queued: 1
    }

    store.publish({ ...base, hermesListening })
    expect(store.$listening.get()).toEqual(hermesListening)
    expect(store.$ephemeral.get().hermesListening).toEqual(hermesListening)

    const rooms = [base.rooms[0]!, { ...base.rooms[1]!, canSend: false, encrypted: true }]
    store.publish({ ...base, hermesListening, rooms })
    expect(store.$openRoom.get().rooms[1]).toMatchObject({ canSend: false, encrypted: true })

    const messages = base.messages.map(message => message.own ? { ...message, decryptionFailed: true } : message)
    store.publish({ ...base, hermesListening, rooms, messages })
    expect(store.$composer.get().messages[2]?.decryptionFailed).toBe(true)
    expect(store.$openRoom.get().messages[2]?.decryptionFailed).toBe(true)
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

  it('keeps $composer stable on incoming human messages and $account stable on open-room metadata changes', () => {
    const base = makeReadySnapshot()
    const store = createMatrixSnapshotStore(base)
    const composerBefore = store.$composer.get()

    // An incoming human message in an ordinary chat should not re-render $composer.
    store.publish(
      makeReadySnapshot({
        messages: [
          ...base.messages,
          makeMessage('$m4', { body: 'Incoming ping', timestamp: 4_000 })
        ]
      })
    )
    expect(store.$composer.get()).toBe(composerBefore)

    // Open-room-only metadata changes should not re-render $account.
    const accountBeforeMetadata = store.$account.get()
    store.publish({
      ...store.$snapshot.get(),
      readMarkerEventId: '$m3',
      unreadFromEventId: '$m2',
      historyStart: true,
      historyFocused: true,
      confirmedZeroOwnMessages: true
    })
    expect(store.$account.get()).toBe(accountBeforeMetadata)
  })

  it('keeps $account stable when messages arrive or stream while updating $openRoom', () => {
    const base = makeReadySnapshot()
    const store = createMatrixSnapshotStore(base)
    const accountBefore = store.$account.get()
    const openRoomBefore = store.$openRoom.get()

    store.publish(
      makeReadySnapshot({
        messages: [
          ...base.messages,
          makeMessage('$m4', { body: 'Streaming chunk 1', timestamp: 4_000 })
        ]
      })
    )

    expect(store.$account.get()).toBe(accountBefore)
    expect(store.$openRoom.get()).not.toBe(openRoomBefore)
    expect(store.$openRoom.get().messages).toHaveLength(4)

    store.publish(
      makeReadySnapshot({
        messages: [
          ...base.messages,
          makeMessage('$m4', { body: 'Streaming chunk 1 + chunk 2', timestamp: 4_000 })
        ]
      })
    )

    expect(store.$account.get()).toBe(accountBefore)
    expect(store.$openRoom.get().messages[3]?.body).toBe('Streaming chunk 1 + chunk 2')
  })

  it('isolates $account from room typing, drafts, hermesListening, and hermesActivity while updating dedicated leaf slices', () => {
    const base = makeReadySnapshot()
    const store = createMatrixSnapshotStore(base)

    // 1. A typing pulse in another room updates $roster and $ephemeral without re-rendering $account.
    const accountBeforeTyping = store.$account.get()
    const rosterBefore = store.$roster.get()
    store.publish({
      ...base,
      rooms: [base.rooms[0]!, { ...base.rooms[1]!, typing: ['@bob:test'] }]
    })
    expect(store.$account.get()).toBe(accountBeforeTyping)
    expect(store.$roster.get()).not.toBe(rosterBefore)
    expect(store.$ephemeral.get().roomTyping['!other:test']).toEqual(['@bob:test'])

    // 2. A saved draft updates $drafts and $composer without re-rendering $account.
    const accountBeforeDraft = store.$account.get()
    const composerBeforeDraft = store.$composer.get()
    const drafts = {
      writable: true,
      records: [{ room_id: '!open:test', text: 'hello draft', updated_at: 5_000 }]
    }
    store.publish({ ...store.$snapshot.get(), drafts })
    expect(store.$account.get()).toBe(accountBeforeDraft)
    expect(store.$drafts.get()).toEqual(drafts)
    expect(store.$composer.get()).not.toBe(composerBeforeDraft)
    expect(store.$composer.get().drafts).toEqual(drafts)

    // 3. Listening updates $listening, $ephemeral, $composer, and $openRoom without re-rendering $account.
    const accountBeforeListening = store.$account.get()
    const composerBeforeListening = store.$composer.get()
    const openRoomBeforeListening = store.$openRoom.get()
    const hermesListening = {
      roomId: '!open:test',
      state: 'listening' as const,
      mode: 'continuous' as const,
      expiresAt: 10_000,
      queued: 0
    }
    store.publish({ ...store.$snapshot.get(), hermesListening })
    expect(store.$account.get()).toBe(accountBeforeListening)
    expect(store.$listening.get()).toEqual(hermesListening)
    expect(store.$ephemeral.get().hermesListening).toEqual(hermesListening)
    expect(store.$composer.get()).not.toBe(composerBeforeListening)
    expect(store.$openRoom.get()).not.toBe(openRoomBeforeListening)

    // 4. Primary agent activity updates $ephemeral (including rawHermesActivity) without re-rendering $account.
    const accountBeforeActivity = store.$account.get()
    const hermesActivity = {
      roomId: '!open:test',
      invocationId: 'inv-1',
      state: 'running' as const,
      text: 'Thinking...',
      tools: []
    }
    store.publish({ ...store.$snapshot.get(), hermesActivity })
    expect(store.$account.get()).toBe(accountBeforeActivity)
    expect(store.$ephemeral.get().hermesActivity).toEqual(hermesActivity)
    expect(store.$ephemeral.get().rawHermesActivity).toEqual(hermesActivity)

    // A later step of the same turn updates $ephemeral immediately while $account stays untouched.
    const nextStep = { ...hermesActivity, text: 'Reading the file...' }
    store.publish({ ...store.$snapshot.get(), hermesActivity: nextStep })
    expect(store.$account.get()).toBe(accountBeforeActivity)
    expect(store.$ephemeral.get().hermesActivity).toEqual(nextStep)
    expect(store.$ephemeral.get().rawHermesActivity).toEqual(nextStep)
  })
})
