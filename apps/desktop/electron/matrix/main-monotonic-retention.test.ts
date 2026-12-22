import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

import ts from 'typescript'
import { describe, expect, it, vi } from 'vitest'

import type { MatrixAgentView, MatrixIdentity, MatrixMessage, MatrixRoom, MatrixSnapshot } from '../../shared/matrix'
import { MATRIX_ASSISTANT_ROOM_TYPE } from '../../shared/matrix-assistant-room'
import { extractMainControlFacts, isMatrixMainControlFacts } from '../../shared/matrix-display-port'

import { projectAssistantRooms } from './assistant-policy'
import { matrixHostEndsTurns, matrixHostLiveness } from './host-health'
import { controlFactsToMainSnapshot } from './main-display-projection'
import { matrixEnrollmentAuthority, readMatrixAgentPresentation } from './main-enrollment'
import { MatrixRosterSnapshotCache } from './roster-snapshot-cache'
import { matrixHumanSnapshot } from './window-launch'

const source = ts.createSourceFile(
  'main.ts',
  readFileSync(new URL('./main.ts', import.meta.url), 'utf8'),
  ts.ScriptTarget.Latest,
  true
)

function mainCode(name: string, context: Record<string, unknown>, ipc = false, helpers: string[] = []) {
  let found: ts.Node | undefined
  const declarations: string[] = []
  const visit = (node: ts.Node) => {
    if (ts.isFunctionDeclaration(node) && node.name && helpers.includes(node.name.text)) {
      declarations.push(node.getText(source))
    }
    if (!ipc && ts.isFunctionDeclaration(node) && node.name?.text === name) {
      found = node
    }
    if (
      ipc &&
      ts.isCallExpression(node) &&
      node.expression.getText(source).startsWith('ipcMain.') &&
      node.arguments[0]?.getText(source) === `channel.${name}`
    ) {
      found = node.arguments[1]
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  if (!found) {
    throw new Error(`Missing main callback ${name}`)
  }

  const code = ts.transpileModule(`${declarations.join('\n')}\n(${found.getText(source)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
  }).outputText

  const sandbox: Record<string, unknown> = {
    Error,
    AbortController,
    AbortSignal,
    console,
    clearTimeout,
    setTimeout,
    queueMicrotask,
    Date,
    ephemeralOrigin: undefined
  }
  Object.defineProperties(sandbox, Object.getOwnPropertyDescriptors(context))

  return runInNewContext(code, sandbox)
}

const owner: MatrixIdentity = { userId: '@owner:test', deviceId: 'DEV1' }
const otherUser: MatrixIdentity = { userId: '@other:test', deviceId: 'DEV2' }
const agentUser = '@raymond:test'

const assistantRoom: MatrixRoom = {
  id: '!raymond:test',
  name: 'Raymond',
  membership: 'join',
  encrypted: false,
  plainAgent: true,
  roomType: MATRIX_ASSISTANT_ROOM_TYPE,
  participants: [
    { userId: owner.userId, membership: 'join' },
    { userId: agentUser, membership: 'join' }
  ],
  preview: { kind: 'text', own: false, text: 'Morning brief', sender: 'Raymond', at: 1_000 }
}

const sampleMessage: MatrixMessage = {
  id: '$m1',
  sender: agentUser,
  body: 'Morning brief',
  timestamp: 1_000,
  own: false,
  encrypted: false,
  decryptionFailed: false,
  pending: false,
  failed: false,
  attachment: false
}

const readyState = (): MatrixSnapshot => ({
  state: 'ready',
  identity: owner,
  rooms: [assistantRoom],
  roomId: assistantRoom.id,
  messages: [sampleMessage],
  error: null
})

describe('main.ts monotonic human snapshot retention', () => {
  it('preserves rooms, roomId, and messages across non-repair human SDK restarts, and clears on sign-out, account switch, or domainRevoked', () => {
    let state = readyState()
    let domainScopeSeenForUserId: string | undefined = owner.userId
    let scopeResult: { accountKey: string; generation: number } | null = { accountKey: 'acct', generation: 1 }
    let identityRead: () => MatrixIdentity | null = () => owner
    const host = { identity: owner }
    const published: MatrixSnapshot[] = []

    const context = {
      closing: false,
      config: { domain: { resource: 'https://domain.test' } },
      account: {
        appScope: () => scopeResult,
        identity: () => identityRead()
      },
      get domainScopeSeenForUserId() {
        return domainScopeSeenForUserId
      },
      hosts: new Map([['human', host]]),
      ownerRepairPreservesWork: () => false,
      get state() {
        return state
      },
      matrixHostLiveness,
      matrixHostEndsTurns,
      matrixTurnsNeedingHost: () => [],
      requireHost: () => ['human', host],
      agentOfRole: () => undefined,
      allAgents: () => [],
      stopListening: vi.fn(),
      scheduleContinuousListening: vi.fn(),
      humanEngineError: null,
      humanPrepared: false,
      refreshOwnerReaderTrust: vi.fn(),
      reconcileDeviceControl: vi.fn(async () => {}),
      ownPresence: { refresh: vi.fn(async () => {}) },
      deviceNamed: host,
      ownerUnlock: undefined,
      ownerUnlockRunning: false,
      ownerUnlockRetryAt: Infinity,
      appLoadHost: host,
      matrixLogCode: () => null,
      matrixChatTokenRefused: () => false,
      matrixHumanSnapshot,
      deviceApproval: { observe: vi.fn() },
      unverifiedDevices: { observe: vi.fn() },
      resolveAppBotEvidence: async () => new Map(),
      emitUiControlStateAndDecision: vi.fn(),
      companyProjection: (value: MatrixSnapshot) => value,
      isDisplayCleared: () => false,
      displayBroker: { tryMint: vi.fn(), revoke: vi.fn() },
      isMatrixMainControlFacts,
      controlFactsToMainSnapshot,
      humanSelectionRevision: 0,
      humanUnprojectedRooms: [] as MatrixRoom[],
      humanAppBotCandidates: [] as unknown[],
      humanAppBotEvidenceRoomId: null as string | null,
      humanAppBotEvidence: new Map(),
      matrixApps: undefined,
      publish: vi.fn((next: MatrixSnapshot) => {
        state = next
        published.push(next)
      })
    }

    const receiveRaw = mainCode('sdkControlFacts', context, true, [
      'isDomainGrantRevokedForUser',
      'mergeHumanNonReadySnapshot'
    ])
    const receiveLegacy = mainCode('sdkSnapshot', context, true, [])
    const receive = (event: unknown, snapshot: MatrixSnapshot) =>
      receiveRaw(event, extractMainControlFacts(snapshot, 'eng-1', 1))

    // Superseded human sdkSnapshot forwarding is strictly ignored (C4B-1 §3.5.4 cutover).
    receiveLegacy({}, { state: 'signed_out', identity: owner, rooms: [], roomId: null, messages: [], error: 'matrix_signed_out' })
    expect(state.rooms).toEqual([assistantRoom])

    // 1. Non-repair human restart emits empty `connecting` control facts -> preserves rooms & roomId!
    receive({}, { state: 'connecting', identity: owner, rooms: [], roomId: null, messages: [], error: null })
    expect(state.state).toBe('connecting')
    expect(state.rooms).toEqual([assistantRoom])
    expect(state.roomId).toBe(assistantRoom.id)
    expect(state.messages).toEqual([sampleMessage])

    // 2. Non-repair transient `offline` and `error` snapshots also preserve rooms, roomId, messages!
    receive({}, { state: 'offline', identity: owner, rooms: [], roomId: null, messages: [], error: null })
    expect(state.state).toBe('offline')
    expect(state.rooms).toEqual([assistantRoom])
    expect(state.roomId).toBe(assistantRoom.id)
    expect(state.messages).toEqual([sampleMessage])

    receive({}, { state: 'error', identity: owner, rooms: [], roomId: null, messages: [], error: 'matrix_sdk_start_failed' })
    expect(state.state).toBe('error')
    expect(state.error).toBe('matrix_sdk_start_failed')
    expect(state.rooms).toEqual([assistantRoom])
    expect(state.roomId).toBe(assistantRoom.id)
    expect(state.messages).toEqual([sampleMessage])

    // 3. Transient vault read failure while connecting is NOT domainRevoked -> still preserves!
    scopeResult = null
    identityRead = () => {
      throw new Error('matrix_vault_unavailable')
    }
    receive({}, { state: 'connecting', identity: owner, rooms: [], roomId: null, messages: [], error: null })
    expect(state.rooms).toEqual([assistantRoom])
    expect(state.roomId).toBe(assistantRoom.id)
    expect(state.messages).toEqual([sampleMessage])

    // 4. Genuine domainRevoked (vault readable, appScope null) -> clears!
    identityRead = () => owner
    receive({}, { state: 'connecting', identity: owner, rooms: [], roomId: null, messages: [], error: null })
    expect(state.rooms).toEqual([])
    expect(state.roomId).toBeNull()
    expect(state.messages).toEqual([])

    // 5. Account switch clears!
    state = readyState()
    scopeResult = { accountKey: 'acct-other', generation: 2 }
    domainScopeSeenForUserId = otherUser.userId
    host.identity = otherUser
    receive({}, { state: 'connecting', identity: otherUser, rooms: [], roomId: null, messages: [], error: null })
    expect(state.rooms).toEqual([])
    expect(state.roomId).toBeNull()
    expect(state.messages).toEqual([])

    // 6. Explicit sign-out clears!
    state = readyState()
    host.identity = owner
    domainScopeSeenForUserId = owner.userId
    receive({}, { state: 'signed_out', identity: owner, rooms: [], roomId: null, messages: [], error: 'matrix_signed_out' })
    expect(state.rooms).toEqual([])
    expect(state.roomId).toBeNull()
    expect(state.messages).toEqual([])
  })

  it('clears state and disk roster cache on explicit domainRevoked even on ready snapshots, during device repair, or when vault also throws, and merges partial cacheOnly snapshots until live sync', () => {
    let state = readyState()
    let domainRevokedFlag = false
    const clearCache = vi.fn()
    let repairActive = false
    const host = { identity: owner }

    const context = {
      closing: false,
      config: { domain: { resource: 'https://domain.test' } },
      account: {
        isDomainRevoked: () => domainRevokedFlag,
        appScope: () => null,
        identity: () => {
          throw new Error('matrix_vault_unavailable')
        }
      },
      rosterSnapshotCache: { clear: clearCache },
      domainScopeSeenForUserId: owner.userId,
      hosts: new Map([['human', host]]),
      ownerRepairPreservesWork: () => repairActive,
      get state() {
        return state
      },
      matrixHostLiveness,
      matrixHostEndsTurns,
      matrixTurnsNeedingHost: () => [],
      requireHost: () => ['human', host],
      agentOfRole: () => undefined,
      allAgents: () => [],
      stopListening: vi.fn(),
      scheduleContinuousListening: vi.fn(),
      humanEngineError: null,
      humanPrepared: false,
      refreshOwnerReaderTrust: vi.fn(),
      reconcileDeviceControl: vi.fn(async () => {}),
      ownPresence: { refresh: vi.fn(async () => {}) },
      deviceNamed: host,
      ownerUnlock: undefined,
      ownerUnlockRunning: false,
      ownerUnlockRetryAt: Infinity,
      appLoadHost: host,
      matrixLogCode: () => null,
      matrixChatTokenRefused: () => false,
      matrixHumanSnapshot,
      deviceApproval: { observe: vi.fn() },
      unverifiedDevices: { observe: vi.fn() },
      resolveAppBotEvidence: async () => new Map(),
      emitUiControlStateAndDecision: vi.fn(),
      companyProjection: (value: MatrixSnapshot) => value,
      isDisplayCleared: () => false,
      displayBroker: { tryMint: vi.fn(), revoke: vi.fn() },
      isMatrixMainControlFacts,
      controlFactsToMainSnapshot,
      humanSelectionRevision: 0,
      humanUnprojectedRooms: [] as MatrixRoom[],
      humanAppBotCandidates: [] as unknown[],
      humanAppBotEvidenceRoomId: null as string | null,
      humanAppBotEvidence: new Map(),
      matrixApps: undefined,
      publish: vi.fn((next: MatrixSnapshot) => {
        state = next
      })
    }

    const receiveRaw = mainCode('sdkControlFacts', context, true, [
      'isDomainGrantRevokedForUser',
      'mergeHumanNonReadySnapshot'
    ])
    const receive = (event: unknown, snapshot: MatrixSnapshot) =>
      receiveRaw(event, extractMainControlFacts(snapshot, 'eng-2', 1))

    // Partial cacheOnly PREPARED preserves previously known rooms missing from partial cache.
    const secondRoom: MatrixRoom = { ...assistantRoom, id: '!second:test', name: 'Second' }
    state = { ...readyState(), rooms: [assistantRoom, secondRoom] }
    receive({}, { state: 'ready', cacheOnly: true, identity: owner, rooms: [assistantRoom], roomId: null, messages: [], error: null })
    expect(state.rooms.map(r => r.id)).toEqual([assistantRoom.id, secondRoom.id])
    expect(state.roomId).toBe(assistantRoom.id)
    expect(state.messages).toEqual([sampleMessage])

    // Empty cacheOnly PREPARED stays connecting and retains prior rooms.
    receive({}, { state: 'ready', cacheOnly: true, identity: owner, rooms: [], roomId: null, messages: [], error: null })
    expect(state.state).toBe('connecting')
    expect(state.rooms.map(r => r.id)).toEqual([assistantRoom.id, secondRoom.id])

    // Authoritative live ready control facts replace room list cleanly (messages never cross main).
    receive({}, { state: 'ready', identity: owner, rooms: [assistantRoom], roomId: assistantRoom.id, messages: [sampleMessage], error: null })
    expect(state.rooms.map(r => r.id)).toEqual([assistantRoom.id])
    expect(state.messages).toEqual([])

    // Device repair with a different account identity must NEVER copy prior account rooms.
    repairActive = true
    host.identity = otherUser
    receive({}, { state: 'connecting', identity: otherUser, rooms: [], roomId: null, messages: [], error: null })
    expect(state.rooms).toEqual([])
    expect(state.roomId).toBeNull()
    expect(state.messages).toEqual([])

    // Explicit domainRevoked clears even on `ready` snapshot AND during `ownerRepairPreservesWork()`
    // AND even when vault read simultaneously throws, and clears rosterSnapshotCache!
    state = readyState()
    host.identity = owner
    domainRevokedFlag = true
    receive({}, { state: 'connecting', identity: owner, rooms: [], roomId: null, messages: [], error: null })
    expect(state.rooms).toEqual([])
    expect(state.roomId).toBeNull()
    expect(state.messages).toEqual([])
    expect(clearCache).toHaveBeenCalled()

    state = readyState()
    repairActive = false
    clearCache.mockClear()
    receive({}, { state: 'ready', identity: owner, rooms: [assistantRoom], roomId: assistantRoom.id, messages: [sampleMessage], error: null })
    expect(state.rooms).toEqual([])
    expect(state.roomId).toBeNull()
    expect(state.messages).toEqual([])
    expect(clearCache).toHaveBeenCalledOnce()
  })

  it('keeps cold-launch empty cacheOnly snapshots connecting and never restores redacted edits or departed rooms in cacheOnly merges (R2 P1-3 & P1-4)', () => {
    let state: MatrixSnapshot = {
      state: 'connecting',
      identity: owner,
      rooms: [],
      roomId: null,
      messages: [],
      error: null
    }
    const host = { identity: owner }
    const secondRoom: MatrixRoom = { ...assistantRoom, id: '!second:test', name: 'Second' }
    const editedMessage: MatrixMessage = {
      ...sampleMessage,
      id: '$orig-1',
      body: 'Edited text that gets redacted',
      timestamp: 2_000
    }

    const context = {
      closing: false,
      config: { domain: { resource: 'https://domain.test' } },
      account: {
        isDomainRevoked: () => false,
        appScope: () => ({ accountKey: 'acct', generation: 1 }),
        identity: () => owner
      },
      rosterSnapshotCache: { clear: vi.fn() },
      domainScopeSeenForUserId: owner.userId,
      hosts: new Map([['human', host]]),
      ownerRepairPreservesWork: () => false,
      get state() {
        return state
      },
      matrixHostLiveness,
      matrixHostEndsTurns,
      matrixTurnsNeedingHost: () => [],
      requireHost: () => ['human', host],
      agentOfRole: () => undefined,
      allAgents: () => [],
      stopListening: vi.fn(),
      scheduleContinuousListening: vi.fn(),
      humanEngineError: null,
      humanPrepared: false,
      refreshOwnerReaderTrust: vi.fn(),
      reconcileDeviceControl: vi.fn(async () => {}),
      ownPresence: { refresh: vi.fn(async () => {}) },
      deviceNamed: host,
      ownerUnlock: undefined,
      ownerUnlockRunning: false,
      ownerUnlockRetryAt: Infinity,
      appLoadHost: host,
      matrixLogCode: () => null,
      matrixChatTokenRefused: () => false,
      matrixHumanSnapshot,
      deviceApproval: { observe: vi.fn() },
      unverifiedDevices: { observe: vi.fn() },
      resolveAppBotEvidence: async () => new Map(),
      emitUiControlStateAndDecision: vi.fn(),
      companyProjection: (value: MatrixSnapshot) => value,
      isDisplayCleared: () => false,
      displayBroker: { tryMint: vi.fn(), revoke: vi.fn() },
      isMatrixMainControlFacts,
      controlFactsToMainSnapshot,
      humanSelectionRevision: 0,
      humanUnprojectedRooms: [] as MatrixRoom[],
      humanAppBotCandidates: [] as unknown[],
      humanAppBotEvidenceRoomId: null as string | null,
      humanAppBotEvidence: new Map(),
      matrixApps: undefined,
      publish: vi.fn((next: MatrixSnapshot) => {
        state = next
      })
    }

    const receiveRaw = mainCode('sdkControlFacts', context, true, [
      'isDomainGrantRevokedForUser',
      'mergeHumanNonReadySnapshot'
    ])
    const receive = (event: unknown, snapshot: MatrixSnapshot) =>
      receiveRaw(event, extractMainControlFacts(snapshot, 'eng-3', 1))

    // R2 P1-3: Cold launch with empty state receiving an empty cacheOnly ready snapshot
    // MUST stay 'connecting' so saved disk roster (rosterSnapshotCache) stays visible.
    receive({}, { state: 'ready', cacheOnly: true, identity: owner, rooms: [], roomId: null, messages: [], error: null })
    expect(state.state).toBe('connecting')
    expect(state.rooms).toEqual([])

    // R2 P1-4 (a): In cacheOnly mode, when SDK drops a redacted edit and emits messages: [] for
    // the selected room, main.ts must NOT restore the redacted edit text from current.messages!
    state = {
      ...readyState(),
      cacheOnly: true,
      rooms: [assistantRoom, secondRoom],
      roomId: assistantRoom.id,
      messages: [editedMessage]
    }
    receive({}, {
      state: 'ready',
      cacheOnly: true,
      identity: owner,
      rooms: [assistantRoom, secondRoom],
      roomId: assistantRoom.id,
      messages: [],
      redactedEventIds: ['$edit-1'],
      error: null
    })
    expect(state.roomId).toBe(assistantRoom.id)
    expect(state.messages).toEqual([])

    // Also verify initial transition into cacheOnly when SDK already projects roomId + empty messages
    // (after dropping a redacted edit) does NOT carry stale current.messages!
    state = {
      ...readyState(),
      rooms: [assistantRoom, secondRoom],
      roomId: assistantRoom.id,
      messages: [editedMessage]
    }
    receive({}, {
      state: 'ready',
      cacheOnly: true,
      identity: owner,
      rooms: [assistantRoom, secondRoom],
      roomId: assistantRoom.id,
      messages: [],
      redactedEventIds: ['$edit-1'],
      error: null
    })
    expect(state.roomId).toBe(assistantRoom.id)
    expect(state.messages).toEqual([])

    // R2 P1-4 (b): In cacheOnly mode, when SDK observes leave/kick and clears roomId + removes
    // the room (publishing departedRoomIds), main.ts must NOT re-inject the departed room or its selection!
    state = {
      ...readyState(),
      cacheOnly: true,
      rooms: [assistantRoom, secondRoom],
      roomId: assistantRoom.id,
      messages: [sampleMessage]
    }
    receive({}, {
      state: 'ready',
      cacheOnly: true,
      identity: owner,
      rooms: [secondRoom],
      roomId: null,
      messages: [],
      departedRoomIds: [assistantRoom.id],
      error: null
    })
    expect(state.rooms.map(r => r.id)).toEqual([secondRoom.id])
    expect(state.roomId).toBeNull()
    expect(state.messages).toEqual([])

    // Even when the departed room was the ONLY room in state, main.ts must NOT retain it or its messages!
    state = {
      ...readyState(),
      cacheOnly: true,
      rooms: [assistantRoom],
      roomId: assistantRoom.id,
      messages: [sampleMessage]
    }
    receive({}, {
      state: 'ready',
      cacheOnly: true,
      identity: owner,
      rooms: [],
      roomId: null,
      messages: [],
      departedRoomIds: [assistantRoom.id],
      error: null
    })
    expect(state.rooms).toEqual([])
    expect(state.roomId).toBeNull()
    expect(state.messages).toEqual([])
  })

  it('evicts departed rooms from disk fallback, honors explicit Discover/App selection on initial cacheOnly merge, and evicts redacted edits from carried messages (R3 P1-4)', () => {
    const storeData = new Map<string, string>()
    const diskStore = {
      getItem: (key: string) => storeData.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storeData.set(key, value)
      },
      removeItem: (key: string) => {
        storeData.delete(key)
      }
    }
    const rosterCache = new MatrixRosterSnapshotCache(diskStore, 0)
    const homeserver = 'https://matrix.test'
    let state: MatrixSnapshot = { ...readyState(), homeserver }
    const host = { identity: owner }
    const secondRoom: MatrixRoom = { ...assistantRoom, id: '!second:test', name: 'Second' }

    // Seed disk roster cache with assistantRoom so we prove departure evicts it from disk fallback.
    expect(
      rosterCache.save(state, [
        {
          roomId: assistantRoom.id,
          slot: 'chat',
          name: assistantRoom.name,
          preview: assistantRoom.preview
        }
      ])
    ).toBe(true)
    rosterCache.flush()
    expect(rosterCache.view({ ...state, state: 'connecting', rooms: [] })?.map(r => r.roomId)).toEqual([assistantRoom.id])

    let repairActive = false
    const context = {
      closing: false,
      config: { server: homeserver, domain: { resource: 'https://domain.test' } },
      account: {
        isDomainRevoked: () => false,
        appScope: () => ({ accountKey: 'acct', generation: 1 }),
        identity: () => owner
      },
      rosterSnapshotCache: rosterCache,
      domainScopeSeenForUserId: owner.userId,
      hosts: new Map([['human', host]]),
      ownerRepairPreservesWork: () => repairActive,
      get state() {
        return state
      },
      matrixHostLiveness,
      matrixHostEndsTurns,
      matrixTurnsNeedingHost: () => [],
      requireHost: () => ['human', host],
      agentOfRole: () => undefined,
      allAgents: () => [],
      stopListening: vi.fn(),
      scheduleContinuousListening: vi.fn(),
      humanEngineError: null,
      humanPrepared: false,
      refreshOwnerReaderTrust: vi.fn(),
      reconcileDeviceControl: vi.fn(async () => {}),
      ownPresence: { refresh: vi.fn(async () => {}) },
      deviceNamed: host,
      ownerUnlock: undefined,
      ownerUnlockRunning: false,
      ownerUnlockRetryAt: Infinity,
      appLoadHost: host,
      matrixLogCode: () => null,
      matrixChatTokenRefused: () => false,
      matrixHumanSnapshot,
      deviceApproval: { observe: vi.fn() },
      unverifiedDevices: { observe: vi.fn() },
      resolveAppBotEvidence: async () => new Map(),
      emitUiControlStateAndDecision: vi.fn(),
      companyProjection: (value: MatrixSnapshot) => value,
      isDisplayCleared: () => false,
      displayBroker: { tryMint: vi.fn(), revoke: vi.fn() },
      isMatrixMainControlFacts,
      controlFactsToMainSnapshot,
      humanSelectionRevision: 0,
      humanUnprojectedRooms: [] as MatrixRoom[],
      humanAppBotCandidates: [] as unknown[],
      humanAppBotEvidenceRoomId: null as string | null,
      humanAppBotEvidence: new Map(),
      matrixApps: undefined,
      publish: vi.fn((next: MatrixSnapshot) => {
        state = { ...next, homeserver }
      })
    }

    const receiveRaw = mainCode('sdkControlFacts', context, true, [
      'isDomainGrantRevokedForUser',
      'mergeHumanNonReadySnapshot'
    ])
    const receive = (event: unknown, snapshot: MatrixSnapshot) =>
      receiveRaw(event, extractMainControlFacts(snapshot, 'eng-4', 1))

    // R3 P1-4 (a): Departing the last live room clears live rooms AND evicts it from rosterSnapshotCache
    // (both in-memory and on disk) so cold fallback NEVER resurrects the departed room!
    receive({}, {
      state: 'ready',
      cacheOnly: true,
      identity: owner,
      rooms: [],
      roomId: null,
      messages: [],
      departedRoomIds: [assistantRoom.id],
      error: null
    })
    expect(state.rooms).toEqual([])
    expect(state.roomId).toBeNull()
    expect(rosterCache.view(state)).toBeUndefined()
    expect(new MatrixRosterSnapshotCache(diskStore, 0).view(state)).toBeUndefined()

    // Re-joining the previously departed room restores live state and disk fallback cleanly.
    receive({}, {
      state: 'ready',
      identity: owner,
      rooms: [assistantRoom],
      roomId: assistantRoom.id,
      messages: [sampleMessage],
      error: null
    })
    expect(state.rooms.map(r => r.id)).toEqual([assistantRoom.id])
    expect(
      rosterCache.save(state, [
        { roomId: assistantRoom.id, slot: 'chat', name: assistantRoom.name, preview: assistantRoom.preview }
      ])
    ).toBe(true)
    rosterCache.flush()
    expect(new MatrixRosterSnapshotCache(diskStore, 0).view({ ...state, state: 'connecting', rooms: [] })?.map(r => r.roomId)).toEqual([
      assistantRoom.id
    ])

    // R3 P1-4 (b): Explicit Discover or App destination on the FIRST cacheOnly merge must NOT
    // retain the old `roomId` or `messages`!
    state = { ...readyState(), homeserver, rooms: [assistantRoom, secondRoom], roomId: assistantRoom.id, messages: [sampleMessage] }
    receive({}, {
      state: 'ready',
      cacheOnly: true,
      identity: owner,
      rooms: [assistantRoom],
      roomId: null,
      destination: { kind: 'discover' },
      messages: [],
      error: null
    })
    expect(state.roomId).toBeNull()
    expect(state.destination).toEqual({ kind: 'discover' })
    expect(state.messages).toEqual([])
    expect(state.rooms.map(r => r.id)).toEqual([assistantRoom.id, secondRoom.id])

    state = { ...readyState(), homeserver, rooms: [assistantRoom], roomId: assistantRoom.id, messages: [sampleMessage] }
    receive({}, {
      state: 'ready',
      cacheOnly: true,
      identity: owner,
      rooms: [assistantRoom],
      roomId: null,
      destination: { kind: 'app', appId: 'app-notes' },
      messages: [],
      error: null
    })
    expect(state.roomId).toBeNull()
    expect(state.destination).toEqual({ kind: 'app', appId: 'app-notes' })
    expect(state.messages).toEqual([])

    // R4 P2: Same-identity device-repair merge must also honor explicit Discover / App destination!
    repairActive = true
    state = { ...readyState(), homeserver, rooms: [assistantRoom], roomId: assistantRoom.id, messages: [sampleMessage] }
    receive({}, {
      state: 'connecting',
      identity: owner,
      rooms: [],
      roomId: null,
      destination: { kind: 'discover' },
      messages: [],
      error: null
    })
    expect(state.roomId).toBeNull()
    expect(state.destination).toEqual({ kind: 'discover' })
    expect(state.messages).toEqual([])
    expect(state.rooms.map(r => r.id)).toEqual([assistantRoom.id])
    repairActive = false

    // R3 P1-4 (c): Initial cacheOnly message carry must evict messages whose EDIT event ID was redacted
    // (both via `editEventId` AND fail-closed when an edited message lacks `editEventId`).
    const editedWithId: MatrixMessage = {
      ...sampleMessage,
      id: '$root-edited-id',
      body: 'Redacted edit text via editEventId',
      edited: true,
      editedAt: 2_000,
      editEventId: '$edit-ev-1'
    }
    const editedWithoutId: MatrixMessage = {
      ...sampleMessage,
      id: '$root-edited-legacy',
      body: 'Redacted edit text without editEventId',
      edited: true,
      editedAt: 2_100
    }
    const cleanMessage: MatrixMessage = {
      ...sampleMessage,
      id: '$clean-msg',
      body: 'Still intact'
    }
    state = {
      ...readyState(),
      homeserver,
      rooms: [assistantRoom, secondRoom],
      roomId: assistantRoom.id,
      messages: [editedWithId, editedWithoutId, cleanMessage]
    }
    receive({}, {
      state: 'ready',
      cacheOnly: true,
      identity: owner,
      rooms: [assistantRoom],
      roomId: null,
      messages: [],
      redactedEventIds: ['$edit-ev-1'],
      error: null
    })
    expect(state.roomId).toBe(assistantRoom.id)
    expect(state.messages.map(m => m.id)).toEqual(['$clean-msg'])
  })
})

describe('main.ts transient appScope() participant retention', () => {
  it('retains last authoritative agents and primary across transient encrypted-store read hiccups, and clears on domainRevoked, sign-out, or identity switch', () => {
    const raymondView: MatrixAgentView = {
      principal: 'raymond-principal',
      userId: agentUser,
      name: 'Raymond',
      isDefault: true,
      ready: true,
      hermes: 'ready',
      atumModel: true
    }
    const primaryRuntime = {
      principal: undefined,
      agentPrincipal: 'raymond-principal',
      identity: { userId: agentUser, deviceId: 'AGENT1' },
      closed: false,
      ownModel: false,
      connectedModel: false,
      listener: { snapshot: () => undefined },
      continuous: undefined,
      invocation: undefined,
      promptNotice: undefined,
      setupState: undefined
    }

    let appScopeMock: () => { accountKey: string; generation: number } | null = () => ({ accountKey: 'acct', generation: 1 })
    let identityMock: () => MatrixIdentity | null = () => owner
    const agentViewsMock = vi.fn(() => [raymondView])
    const enrollmentOfMock = vi.fn(() => ({ state: 'ready' as const, identity: { userId: agentUser, deviceId: 'AGENT1' } }))
    const readinessOfMock = vi.fn(() => ({ phase: 'ready' as const, since: 100 }))
    const hermesStateMock = vi.fn(() => 'ready' as const)

    let state: MatrixSnapshot = readyState()
    let lastAuthoritativeParticipants: unknown
    let domainScopeSeenForUserId: string | undefined

    const revokeDisplay = vi.fn()
    const context: Record<string, unknown> = {
      closing: false,
      config: { domain: { resource: 'https://domain.test' }, server: 'https://matrix.test' },
      account: {
        appScope: () => appScopeMock(),
        identity: () => identityMock(),
        ownerLanguage: () => undefined
      },
      get state() {
        return state
      },
      set state(value: MatrixSnapshot) {
        state = value
      },
      get lastAuthoritativeParticipants() {
        return lastAuthoritativeParticipants
      },
      set lastAuthoritativeParticipants(value: unknown) {
        lastAuthoritativeParticipants = value
      },
      get domainScopeSeenForUserId() {
        return domainScopeSeenForUserId
      },
      set domainScopeSeenForUserId(value: string | undefined) {
        domainScopeSeenForUserId = value
      },
      lastAgentScreenScope: undefined,
      stopAgentScreen: undefined,
      deviceControlOwner: undefined,
      newSignIn: undefined,
      newSignInFor: undefined,
      founderChat: undefined,
      placedAgents: { reset: vi.fn() },
      executionPolicyLocalStates: new Map(),
      executionPolicyReenrollments: new Map(),
      executionPolicyRuntimeRestarts: new Map(),
      executionPolicyRuntimeRestarting: new Map(),
      executionPolicyListening: new Map(),
      store: undefined,
      pets: undefined,
      wallet: undefined,
      checkout: undefined,
      companyStore: undefined,
      officialAccounts: undefined,
      work: undefined,
      companyChannelConfirmations: { activate: vi.fn() },
      companyConversationConfirmations: { activate: vi.fn() },
      pendingMatrixDrafts: undefined,
      executionPolicies: undefined,
      cloudModelChoices: undefined,
      atumFreeConnection: undefined,
      providerConnections: undefined,
      chatGptTraining: undefined,
      videoConsent: undefined,
      chatGptCarry: undefined,
      modelDestinations: undefined,
      modelBootstrap: undefined,
      webPreviews: { clear: vi.fn() },
      webPreviewScope: () => '',
      syncLocalBrain: vi.fn(),
      syncExecutionDeviceNamesScope: vi.fn(),
      allAgents: () => [],
      matrixNewSignInSameScope: () => true,
      readMatrixAgentPresentation,
      agentViews: agentViewsMock,
      productAgent: () => primaryRuntime,
      agentActionsLog: { observe: vi.fn() },
      cloudAgentMacRole: () => undefined,
      isCloudAgent: () => false,
      isCloudOnlyAgent: () => false,
      matrixCloudAgentAnswersInCloud: () => false,
      readinessOf: readinessOfMock,
      matrixCloudAgentReadinessForUser: ({ local }: { local?: unknown }) => local,
      matrixCloudAgentSetupForUser: () => undefined,
      defaultAgent: primaryRuntime,
      assistantSetupState: undefined,
      matrixEnrollmentAuthority,
      enrollmentOf: enrollmentOfMock,
      hermesState: hermesStateMock,
      projectAssistantRooms,
      assistantInviteCoexistences: () => 0,
      assistantInviteCoexistenceLog: { line: vi.fn() },
      hiddenAssistantSelectionMove: undefined,
      command: vi.fn(async () => {}),
      applyMatrixPersonalPetOverlays: (rooms: MatrixRoom[]) => rooms,
      applyMatrixCompanyWorkspace: (value: MatrixSnapshot) => value,
      applyMatrixFirstRun: (value: MatrixSnapshot) => value,
      applyMatrixGoogleAssistant: (value: MatrixSnapshot) => value,
      applyMatrixLaunchNotice: (value: MatrixSnapshot) => value,
      localTurnView: () => undefined,
      matrixAgentModelView: () => ({}),
      managedModel: false,
      startupState: undefined,
      agentCleanupRequired: false,
      agentRosterReadiness: undefined,
      agentTurns: () => undefined,
      agentCreation: undefined,
      googleAssistant: { view: () => undefined },
      emailSignIn: { value: () => undefined, want: vi.fn() },
      official: undefined,
      matrixFounderView: () => undefined,
      rosterSnapshotCache: undefined,
      cachedRoster: undefined,
      cachedRosterView: () => undefined,
      launchSummary: { observe: vi.fn() },
      firstRunWelcome: { observe: vi.fn() },
      drive: undefined,
      ui: undefined,
      petOverlays: undefined,
      notifications: { reconcile: vi.fn() },
      appMenu: { apply: vi.fn() },
      desktopServices: undefined,
      refreshHermesHomeRoom: vi.fn(),
      refreshCronTicker: vi.fn(),
      scheduleConversationPreviews: vi.fn(),
      ownerDeviceRepair: { snapshot: () => undefined },
      deviceBootstrap: undefined,
      deviceIdentity: undefined,
      providerAccess: undefined,
      googleAuth: undefined,
      protectedFolderDeniedOwner: undefined,
      agentAvatars: { apply: (value: unknown) => value },
      matrixPersonalPetOverlayRooms: () => [],
      snapshotForWindow: (value: MatrixSnapshot) => value,
      companyProjection: (value: MatrixSnapshot) => value,
      firstRunGreeting: undefined,
      storeRuns: undefined,
      workspaceState: undefined,
      privateCosNotificationAuthority: { roomIds: () => new Set(), has: () => false },
      privateCosBoundRooms: () => new Set(),
      userProfile: () => undefined,
      displayBroker: { revoke: revokeDisplay },
      securitySheet: { cancel: vi.fn() },
      humanUnprojectedRooms: [] as MatrixRoom[],
      humanAppBotCandidates: [] as unknown[],
      humanAppBotEvidenceRoomId: null as string | null,
      humanAppBotEvidence: new Map()
    }

    // Verify the exact participant-retention block in `publish` via AST inspection + execution of the extracted block.
    const publishNode = (() => {
      let node: ts.FunctionDeclaration | undefined
      const walk = (n: ts.Node) => {
        if (ts.isFunctionDeclaration(n) && n.name?.text === 'publish') {
          node = n
        }
        ts.forEachChild(n, walk)
      }
      walk(source)
      return node!
    })()
    expect(publishNode).toBeDefined()

    const publishText = publishNode.getText(source)
    const startIdx = publishText.indexOf('const signOutOrEnded =')
    const endIdx = publishText.indexOf('const projection = projectAssistantRooms(')
    expect(startIdx).toBeGreaterThan(-1)
    expect(endIdx).toBeGreaterThan(startIdx)

    const participantBlock = publishText.slice(startIdx, endIdx)
    const runner = runInNewContext(
      ts.transpileModule(
        `(function runParticipants(next) {
          ${participantBlock}
          const projection = projectAssistantRooms(effectiveRooms, effectiveRoomId, primary?.identity, agentList, next.identity?.userId)
          return { agentList, primary, primaryReadiness, defaultAuthority, primaryHermes, effectiveRooms, effectiveRoomId, projection }
        })`,
        { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }
      ).outputText,
      context
    ) as (next: MatrixSnapshot) => {
      agentList: MatrixAgentView[] | undefined
      primary: typeof primaryRuntime | undefined
      primaryReadiness: unknown
      defaultAuthority: { ok: boolean }
      primaryHermes: string
      effectiveRooms: MatrixRoom[]
      effectiveRoomId: string | null
      projection: ReturnType<typeof projectAssistantRooms>
    }

    // 1. Healthy publish populates authoritative participants and maps the assistant room.
    const healthy = runner(readyState())
    expect(healthy.agentList).toEqual([raymondView])
    expect(healthy.primary).toBe(primaryRuntime)
    expect(healthy.primaryHermes).toBe('ready')
    expect(healthy.projection.rooms[0]?.agentPrincipal).toBe('raymond-principal')
    expect(agentViewsMock).toHaveBeenCalledTimes(1)

    // 2. Transient encrypted-store read hiccup (`appScope()` null + `identity()` throws):
    //    Retains last authoritative agents/primary & room mapping without reading vault custody!
    appScopeMock = () => null
    identityMock = () => {
      throw new Error('matrix_vault_unavailable')
    }
    enrollmentOfMock.mockImplementation(() => {
      throw new Error('matrix_vault_unavailable')
    })
    readinessOfMock.mockImplementation(() => {
      throw new Error('matrix_vault_unavailable')
    })
    hermesStateMock.mockImplementation(() => {
      throw new Error('matrix_vault_unavailable')
    })

    const duringHiccup = runner(readyState())
    expect(duringHiccup.agentList).toEqual([raymondView])
    expect(duringHiccup.primary).toBe(primaryRuntime)
    expect(duringHiccup.primaryHermes).toBe('ready')
    expect(duringHiccup.defaultAuthority).toEqual({ ok: true })
    expect(duringHiccup.projection.rooms[0]?.agentPrincipal).toBe('raymond-principal')
    expect(agentViewsMock).toHaveBeenCalledTimes(1)

    // 3. Genuine domainRevoked (vault readable -> `identity()` succeeds, `appScope()` stays null):
    //    Clears retained participants immediately without calling agentViews()!
    identityMock = () => owner
    const revoked = runner(readyState())
    expect(revoked.agentList).toBeUndefined()
    expect(revoked.primary).toBeUndefined()
    expect(revoked.primaryHermes).toBe('unavailable')
    expect(revoked.projection.rooms[0]?.agentPrincipal).toBeUndefined()
    expect(agentViewsMock).toHaveBeenCalledTimes(1)

    // 4. Re-populate, then verify identity switch clears retained participants.
    appScopeMock = () => ({ accountKey: 'acct', generation: 1 })
    enrollmentOfMock.mockImplementation(() => ({ state: 'ready', identity: { userId: agentUser, deviceId: 'AGENT1' } }))
    readinessOfMock.mockImplementation(() => ({ phase: 'ready', since: 100 }))
    hermesStateMock.mockImplementation(() => 'ready')
    expect(runner(readyState()).agentList).toEqual([raymondView])

    appScopeMock = () => null
    identityMock = () => {
      throw new Error('matrix_vault_unavailable')
    }
    const switched = runner({ ...readyState(), identity: otherUser })
    expect(switched.agentList).toBeUndefined()
    expect(switched.primary).toBeUndefined()

    // 5. Re-populate, then verify sign-out clears retained participants.
    appScopeMock = () => ({ accountKey: 'acct', generation: 1 })
    identityMock = () => owner
    expect(runner(readyState()).agentList).toEqual([raymondView])

    appScopeMock = () => null
    identityMock = () => {
      throw new Error('matrix_vault_unavailable')
    }
    const signedOut = runner({ ...readyState(), state: 'signed_out', identity: null })
    expect(signedOut.agentList).toBeUndefined()
    expect(signedOut.primary).toBeUndefined()

    // 6. Explicit account.isDomainRevoked() === true clears participants & disk cache even when vault throws!
    let explicitRevoked = false
    const clearCache = vi.fn()
    context.account = {
      isDomainRevoked: () => explicitRevoked,
      appScope: () => appScopeMock(),
      identity: () => identityMock(),
      ownerLanguage: () => undefined
    }
    context.rosterSnapshotCache = { clear: clearCache }
    appScopeMock = () => ({ accountKey: 'acct', generation: 1 })
    identityMock = () => owner
    expect(runner(readyState()).agentList).toEqual([raymondView])

    explicitRevoked = true
    appScopeMock = () => null
    identityMock = () => {
      throw new Error('matrix_vault_unavailable')
    }
    const explicitlyRevoked = runner(readyState())
    expect(explicitlyRevoked.agentList).toBeUndefined()
    expect(explicitlyRevoked.primary).toBeUndefined()
    expect(explicitlyRevoked.effectiveRooms).toEqual([])
    expect(explicitlyRevoked.effectiveRoomId).toBeNull()
    expect(revokeDisplay).toHaveBeenCalledWith('domain_revoked')
    expect(clearCache).toHaveBeenCalled()

    // 7. Sign-out pending failure path clears live chat state and disk cache.
    explicitRevoked = false
    clearCache.mockClear()
    const signOutPending = runner({ ...readyState(), state: 'error', error: 'matrix_sign_out_pending' })
    expect(signOutPending.agentList).toBeUndefined()
    expect(signOutPending.effectiveRooms).toEqual([])
    expect(signOutPending.effectiveRoomId).toBeNull()
    expect(clearCache).toHaveBeenCalled()
  })
})
