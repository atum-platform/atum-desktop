import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import type {
  ChatMemoryListResult,
  ChatMemoryPutRequest,
  ChatMemoryPutResult,
  ChatMemoryRoom,
  ChatMemoryRoomReadResult,
  MatrixChatMemoryBridge
} from '../../shared/matrix-chat-memory'

import {
  createChatMemoryStore,
  makeChatMemoryAccountKey,
  makeChatMemoryCacheKey,
  useChatMemoryProtectedSendGate
} from './chat-memory-store'

const ACCOUNT_A = { userId: '@alice:chat.example', deviceId: 'DEV_A' }
const ACCOUNT_B = { userId: '@bob:chat.example', deviceId: 'DEV_B' }

const ROOM_A = '!agentA:chat.example'
const ROOM_B = '!agentB:chat.example'
const ROOM_SUCCESSOR = '!agentA-v2:chat.example'

function makeRoom(overrides: Partial<ChatMemoryRoom> = {}): ChatMemoryRoom {
  return {
    roomId: ROOM_A,
    eligible: true,
    capability: { enforced: true },
    state: 'included',
    generation: 0,
    enforcement: 'confirmed',
    knowledgeBase: 'none',
    ...overrides
  }
}

function makeUuidFactory(): () => string {
  let n = 0

  return () => {
    n += 1

    return `00000000-0000-4000-8000-a${String(n).padStart(11, '0')}`
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void

  const promise = new Promise<T>(r => {
    resolve = r
  })

  return { promise, resolve }
}

function createFakeBridge(overrides: Partial<MatrixChatMemoryBridge> = {}) {
  const list = vi.fn<MatrixChatMemoryBridge['list']>(async () => ({ outcome: 'ok', revision: 0, rooms: [] }))

  const readRoom = vi.fn<MatrixChatMemoryBridge['readRoom']>(async roomId => ({
    outcome: 'ok',
    room: makeRoom({ roomId })
  }))

  const set = vi.fn<MatrixChatMemoryBridge['set']>(async input => ({
    outcome: 'ok',
    room: makeRoom({
      roomId: input.roomId,
      state: input.excluded ? 'excluded' : 'included',
      generation: input.expectedGeneration + 1
    })
  }))

  const effectiveList = overrides.list ?? list
  const effectiveReadRoom = overrides.readRoom ?? readRoom
  const effectiveSet = overrides.set ?? set

  const bridge: MatrixChatMemoryBridge = {
    list: effectiveList,
    readRoom: effectiveReadRoom,
    set: effectiveSet
  }

  return { bridge, list: effectiveList, readRoom: effectiveReadRoom, set: effectiveSet }
}

describe('Per-chat memory renderer store & §9.2 send-authority gate (T6.1–T6.13)', () => {
  const paused = makeRoom({ state: 'excluded', generation: 1 })

  it.each([
    { outcome: 'ok', room: makeRoom({ state: 'resuming', generation: 2 }) },
    { outcome: 'ok', room: makeRoom({ state: 'excluded', generation: 4 }) },
    { outcome: 'ok', room: { ...paused, capability: { enforced: false } } },
    { outcome: 'ineligible', reason: 'not_joined' },
    { outcome: 'unknown', reason: 'timeout' }
  ] satisfies ChatMemoryRoomReadResult[])('holds a delayed positive GET superseded by %j', async newer => {
    const slow = deferred<ChatMemoryRoomReadResult>()

    const readRoom = vi.fn<MatrixChatMemoryBridge['readRoom']>()
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValueOnce(newer)

    const store = createChatMemoryStore({ getBridge: () => createFakeBridge({ readRoom }).bridge })

    store.bindAccount(ACCOUNT_A)
    await store.turnOn(ROOM_A)
    const pending = store.authorizeProtectedSend({ roomId: ROOM_A })

    await store.refreshRoom(ROOM_A)
    slow.resolve({ outcome: 'ok', room: paused })
    expect((await pending).decision).toBe('hold')
    expect(store.getRoomView(ROOM_A).showProtectedBadge).toBe(
      newer.outcome === 'ok' && newer.room.generation === 4
    )
  })

  it('holds across a completed OFF, including when its response was lost', async () => {
    const slow = deferred<ChatMemoryRoomReadResult>()

    const { bridge } = createFakeBridge({
      readRoom: () => slow.promise,
      set: async () => ({ outcome: 'unknown', reason: 'network' })
    })

    const store = createChatMemoryStore({ getBridge: () => bridge })

    store.bindAccount(ACCOUNT_A)
    const pending = store.authorizeProtectedSend({ roomId: ROOM_A, intendedGeneration: 1 })

    await store.turnOff(ROOM_A, { expectedGeneration: 1 })
    slow.resolve({ outcome: 'ok', room: paused })
    expect((await pending).decision).toBe('hold')
    expect(store.getRoomView(ROOM_A).displayState).toBe('unknown')
    expect(store.getRoomView(ROOM_A).pendingRetry?.expectedGeneration).toBe(1)
  })

  it('holds the composer until both concurrent checks settle and isolates the other room', async () => {
    const slow = deferred<ChatMemoryRoomReadResult>()

    const readRoom = vi.fn<MatrixChatMemoryBridge['readRoom']>()
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValueOnce({ outcome: 'ok', room: paused })

    const store = createChatMemoryStore({ getBridge: () => createFakeBridge({ readRoom }).bridge })

    store.bindAccount(ACCOUNT_A)
    await store.turnOn(ROOM_A)
    const pending = store.authorizeProtectedSend({ roomId: ROOM_A })

    expect((await store.authorizeProtectedSend({ roomId: ROOM_A })).decision).toBe('release')
    expect(readRoom).toHaveBeenCalledTimes(2)
    expect(store.getRoomView(ROOM_A).composerHeld).toBe(true)
    expect(store.getRoomView(ROOM_B).composerHeld).toBe(false)
    slow.resolve({ outcome: 'ok', room: paused })
    await pending
    expect(store.getRoomView(ROOM_A).composerHeld).toBe(false)
  })

  it.each([
    { outcome: 'ineligible', reason: 'not_joined' },
    { outcome: 'not_owner_room' },
    { outcome: 'unauthorized' }
  ] satisfies ChatMemoryRoomReadResult[])('drops the badge on %j without a replacement Room', async failure => {
    const { bridge } = createFakeBridge({ readRoom: async () => failure })
    const store = createChatMemoryStore({ getBridge: () => bridge })

    store.bindAccount(ACCOUNT_A)
    await store.turnOn(ROOM_A)
    expect((await store.authorizeProtectedSend({ roomId: ROOM_A })).decision).toBe('hold')
    store.clearRoomError(ROOM_A)
    expect(store.getRoomView(ROOM_A).showProtectedBadge).toBe(false)
    expect(store.getRoomView(ROOM_A).displayState).toBe(failure.outcome === 'ineligible' ? 'ineligible' : 'unknown')
    expect(store.needsProtectedSendGate(ROOM_A)).toBe(true)
  })

  it('removes a stale badge when PUT refuses enforcement or eligibility without a Room', async () => {
    const set = vi.fn<MatrixChatMemoryBridge['set']>()
      .mockResolvedValueOnce({ outcome: 'enforcement_unavailable' })
      .mockResolvedValueOnce({ outcome: 'ineligible', reason: 'not_joined' })

    const { bridge } = createFakeBridge({ readRoom: async () => ({ outcome: 'ok', room: paused }), set })
    const store = createChatMemoryStore({ getBridge: () => bridge })

    store.bindAccount(ACCOUNT_A)

    for (const displayState of ['refused', 'ineligible']) {
      await store.refreshRoom(ROOM_A)
      expect(store.getRoomView(ROOM_A).showProtectedBadge).toBe(true)
      await store.turnOn(ROOM_A)
      expect(store.getRoomView(ROOM_A)).toMatchObject({ displayState, showProtectedBadge: false })
    }
  })

  it('keeps a timed-out ON gated and hides the badge on a failed list refresh', async () => {
    const { bridge } = createFakeBridge({
      list: async () => ({ outcome: 'unknown', reason: 'network' }),
      set: async () => ({ outcome: 'unknown', reason: 'timeout' }),
      readRoom: async () => ({ outcome: 'ok', room: paused })
    })

    const store = createChatMemoryStore({ getBridge: () => bridge })

    store.bindAccount(ACCOUNT_A)
    await store.turnOn(ROOM_A)
    expect(store.needsProtectedSendGate(ROOM_A)).toBe(true)
    await store.refreshRoom(ROOM_A)
    await store.loadAll()
    expect(store.getRoomView(ROOM_A)).toMatchObject({ displayState: 'unknown', showProtectedBadge: false })
  })

  it('never projects a mismatched send GET into the requested room', async () => {
    const { bridge } = createFakeBridge({ readRoom: async () => ({ outcome: 'ok', room: { ...paused, roomId: ROOM_B } }) })
    const store = createChatMemoryStore({ getBridge: () => bridge })

    store.bindAccount(ACCOUNT_A)
    expect((await store.authorizeProtectedSend({ roomId: ROOM_A, intendedGeneration: 1 })).decision).toBe('hold')
    expect(store.getRoomView(ROOM_A).room).toBeNull()
    expect(store.getRoomView(ROOM_B).room).toBeNull()
  })

  it('invalidates a composer check on a room switch and rejects an old callback after account change', async () => {
    const slow = deferred<ChatMemoryRoomReadResult>()
    const { bridge } = createFakeBridge({ readRoom: () => slow.promise })
    const store = createChatMemoryStore({ getBridge: () => bridge })

    store.bindAccount(ACCOUNT_A)
    await store.turnOn(ROOM_A)
    const hook = renderHook(id => useChatMemoryProtectedSendGate(store, id), { initialProps: ROOM_A })
    const authorize = hook.result.current.authorize
    let pending!: ReturnType<typeof authorize>

    act(() => { pending = authorize() })
    hook.rerender(ROOM_B)
    await act(async () => {
      slow.resolve({ outcome: 'ok', room: paused })
      expect((await pending).decision).toBe('hold')
    })
    expect(hook.result.current.room.room).toBeNull()
    hook.rerender(ROOM_A)
    const oldAccount = hook.result.current.authorize

    await act(async () => {
      store.bindAccount(ACCOUNT_B)
      await store.turnOn(ROOM_A)
      expect((await oldAccount()).decision).toBe('hold')
    })
    hook.unmount()
  })

  it('T6.1: delayed OFF arrives after device B turned ON -> 409 generation_conflict keeps room excluded', async () => {
    const excludedGen3 = makeRoom({
      roomId: ROOM_A,
      state: 'excluded',
      generation: 3,
      enforcement: 'confirmed',
      knowledgeBase: 'purged'
    })

    const { bridge, set } = createFakeBridge({
      set: vi.fn(async () => ({ outcome: 'generation_conflict' as const, room: excludedGen3 }))
    })

    const store = createChatMemoryStore({ getBridge: () => bridge, generateRequestId: makeUuidFactory() })

    store.bindAccount(ACCOUNT_A)
    // Device A initially thinks room is at gen 1 excluded and initiates OFF.
    await store.refreshRoom(ROOM_A)
    const result = await store.turnOff(ROOM_A, { expectedGeneration: 1 })

    expect(result).toEqual({
      outcome: 'generation_conflict',
      room: excludedGen3,
      requestId: '00000000-0000-4000-8000-a00000000001'
    })
    expect(set).toHaveBeenCalledTimes(1)

    const view = store.getRoomView(ROOM_A)

    expect(view.room).toEqual(excludedGen3)
    expect(view.displayState).toBe('on')
    expect(view.showProtectedBadge).toBe(true)
    expect(view.lastConflictRoom).toEqual(excludedGen3)
    expect(view.lastError?.code).toBe('generation_conflict')
  })

  it('T6.2: OFF reply lost (timeout/5xx) classifies honestly as unknown and replays identical requestId', async () => {
    const resumedRoom = makeRoom({
      roomId: ROOM_A,
      state: 'included',
      generation: 3,
      enforcement: 'confirmed',
      resumedAtMs: 1797159600000,
      knowledgeBase: 'purged'
    })

    const excludedGen1 = makeRoom({
      roomId: ROOM_A,
      state: 'excluded',
      generation: 1,
      enforcement: 'confirmed',
      knowledgeBase: 'purged'
    })

    const setCalls: ChatMemoryPutRequest[] = []

    const setMock = vi
      .fn<MatrixChatMemoryBridge['set']>()
      .mockImplementationOnce(async input => {
        setCalls.push(input)

        return { outcome: 'unknown', reason: 'timeout' }
      })
      .mockImplementationOnce(async input => {
        setCalls.push(input)

        return { outcome: 'ok', room: resumedRoom }
      })

    const { bridge } = createFakeBridge({
      readRoom: vi.fn(async () => ({ outcome: 'ok' as const, room: excludedGen1 })),
      set: setMock
    })

    const store = createChatMemoryStore({ getBridge: () => bridge, generateRequestId: makeUuidFactory() })

    store.bindAccount(ACCOUNT_A)
    await store.refreshRoom(ROOM_A)
    expect(store.getRoomView(ROOM_A).showProtectedBadge).toBe(true)

    const first = await store.turnOff(ROOM_A)

    expect(first.outcome).toBe('unknown')

    const unknownView = store.getRoomView(ROOM_A)

    // §9.2: timeout/5xx is honestly `unknown`, badge dropped, pendingRetry preserved for replay.
    expect(unknownView.displayState).toBe('unknown')
    expect(unknownView.statusUnknown).toBe(true)
    expect(unknownView.showProtectedBadge).toBe(false)
    expect(unknownView.pendingRetry).toEqual({
      targetExcluded: false,
      requestId: '00000000-0000-4000-8000-a00000000001',
      expectedGeneration: 1
    })

    // Replay via retryToggle reuses exact same requestId and expectedGeneration.
    const replay = await store.retryToggle(ROOM_A)

    expect(replay).toEqual({
      outcome: 'ok',
      room: resumedRoom,
      requestId: '00000000-0000-4000-8000-a00000000001',
      producedGeneration: 3
    })
    expect(setCalls).toHaveLength(2)
    expect(setCalls[0]!.requestId).toBe(setCalls[1]!.requestId)
    expect(setCalls[0]!.expectedGeneration).toBe(setCalls[1]!.expectedGeneration)
    expect(store.getRoomView(ROOM_A).displayState).toBe('off')
    expect(store.getRoomView(ROOM_A).pendingRetry).toBeNull()
  })

  it('T6.3: out-of-order responses reconcile monotonically to the highest generation', async () => {
    const slowOlderRead = deferred<ChatMemoryRoomReadResult>()
    const fastNewerRead = deferred<ChatMemoryRoomReadResult>()
    const slowOlderList = deferred<ChatMemoryListResult>()

    const readRoom = vi
      .fn<MatrixChatMemoryBridge['readRoom']>()
      .mockReturnValueOnce(slowOlderRead.promise)
      .mockReturnValueOnce(fastNewerRead.promise)

    const list = vi.fn<MatrixChatMemoryBridge['list']>().mockReturnValueOnce(slowOlderList.promise)

    const { bridge } = createFakeBridge({ readRoom, list })
    const store = createChatMemoryStore({ getBridge: () => bridge })

    store.bindAccount(ACCOUNT_A)

    const p1 = store.refreshRoom(ROOM_A)
    const p2 = store.refreshRoom(ROOM_A)
    const pList = store.loadAll()

    const gen4Excluded = makeRoom({
      roomId: ROOM_A,
      state: 'excluded',
      generation: 4,
      enforcement: 'confirmed',
      knowledgeBase: 'purged'
    })

    const gen1Included = makeRoom({ roomId: ROOM_A, state: 'included', generation: 1 })
    const gen2Resuming = makeRoom({ roomId: ROOM_A, state: 'resuming', generation: 2 })

    // Higher generation arrives first, then older single-room read and older list arrive late.
    fastNewerRead.resolve({ outcome: 'ok', room: gen4Excluded })
    await p2
    expect(store.getRoomView(ROOM_A).room?.generation).toBe(4)

    slowOlderRead.resolve({ outcome: 'ok', room: gen1Included })
    await p1
    slowOlderList.resolve({ outcome: 'ok', revision: 2, rooms: [gen2Resuming] })
    await pList

    // Must remain on generation 4, never regressed to gen 1 or gen 2.
    expect(store.getRoomView(ROOM_A).room).toEqual(gen4Excluded)
    expect(store.getRoomView(ROOM_A).displayState).toBe('on')
    expect(store.getRoomView(ROOM_A).showProtectedBadge).toBe(true)
  })

  it('T6.4: queued message behind ON at gen g holds when B turns OFF (g+2) AND STILL holds when B turns ON again at g+3', async () => {
    const onGen1 = makeRoom({
      roomId: ROOM_A,
      state: 'excluded',
      generation: 1,
      enforcement: 'confirmed',
      knowledgeBase: 'purged'
    })

    const offGen3 = makeRoom({
      roomId: ROOM_A,
      state: 'included',
      generation: 3,
      enforcement: 'confirmed',
      resumedAtMs: 1797159600000,
      knowledgeBase: 'purged'
    })

    const reExcludedGen4 = makeRoom({
      roomId: ROOM_A,
      state: 'excluded',
      generation: 4,
      enforcement: 'confirmed',
      knowledgeBase: 'purged'
    })

    const readRoom = vi
      .fn<MatrixChatMemoryBridge['readRoom']>()
      .mockResolvedValueOnce({ outcome: 'ok', room: offGen3 })
      .mockResolvedValueOnce({ outcome: 'ok', room: reExcludedGen4 })
      .mockResolvedValueOnce({ outcome: 'ok', room: reExcludedGen4 })

    const { bridge } = createFakeBridge({
      set: vi.fn(async () => ({ outcome: 'ok' as const, room: onGen1 })),
      readRoom
    })

    const store = createChatMemoryStore({ getBridge: () => bridge, generateRequestId: makeUuidFactory() })

    store.bindAccount(ACCOUNT_A)
    const onResult = await store.turnOn(ROOM_A)

    expect(onResult.outcome).toBe('ok')
    const producedGen = onResult.outcome === 'ok' ? onResult.producedGeneration : -1

    expect(producedGen).toBe(1)

    // Case 1: B completed OFF reaching g+2 (gen 3, included + confirmed) -> MUST HOLD!
    const decisionOff = await store.authorizeProtectedSend({
      roomId: ROOM_A,
      intendedGeneration: producedGen,
      queuedBehindTurnOn: true
    })

    expect(decisionOff).toEqual({
      decision: 'hold',
      reason: 'no_longer_paused',
      roomId: ROOM_A,
      intendedGeneration: 1,
      freshRoom: offGen3
    })

    // Case 2 (T6.4 variant): B turned ON again at g+3 (gen 4, excluded + confirmed + enforced) ->
    // MUST STILL HOLD because generation 4 !== intendedGeneration 1!
    const decisionReExcluded = await store.authorizeProtectedSend({
      roomId: ROOM_A,
      intendedGeneration: producedGen,
      queuedBehindTurnOn: true
    })

    expect(decisionReExcluded).toEqual({
      decision: 'hold',
      reason: 'generation_changed_still_paused',
      roomId: ROOM_A,
      intendedGeneration: 1,
      freshRoom: reExcludedGen4
    })

    // Only after owner explicitly re-confirms against generation 4 does a fresh GET release!
    const decisionReconfirmed = await store.authorizeProtectedSend({
      roomId: ROOM_A,
      intendedGeneration: 4,
      queuedBehindTurnOn: true
    })

    expect(decisionReconfirmed).toEqual({
      decision: 'release',
      accountKey: makeChatMemoryAccountKey(ACCOUNT_A),
      roomId: ROOM_A,
      generation: 4,
      room: reExcludedGen4
    })
  })

  it('T6.5: warm badge cache from 1ms ago is NEVER send authority; fresh GET sees resuming or included and holds', async () => {
    const excludedGen1 = makeRoom({
      roomId: ROOM_A,
      state: 'excluded',
      generation: 1,
      enforcement: 'confirmed',
      knowledgeBase: 'purged'
    })

    const resumingGen2 = makeRoom({
      roomId: ROOM_A,
      state: 'resuming',
      generation: 2,
      enforcement: 'confirmed',
      knowledgeBase: 'purged'
    })

    const readRoom = vi
      .fn<MatrixChatMemoryBridge['readRoom']>()
      .mockResolvedValueOnce({ outcome: 'ok', room: excludedGen1 })
      .mockResolvedValueOnce({ outcome: 'ok', room: resumingGen2 })

    const { bridge } = createFakeBridge({ readRoom })
    const store = createChatMemoryStore({ getBridge: () => bridge })

    store.bindAccount(ACCOUNT_A)
    await store.refreshRoom(ROOM_A)
    expect(store.getRoomView(ROOM_A).showProtectedBadge).toBe(true)

    // B starts OFF -> A sends immediately. Store MUST perform fresh single-room GET (call #2).
    const decision = await store.authorizeProtectedSend({ roomId: ROOM_A })

    expect(readRoom).toHaveBeenCalledTimes(2)
    expect(decision).toEqual({
      decision: 'hold',
      reason: 'resuming',
      roomId: ROOM_A,
      intendedGeneration: 1,
      freshRoom: resumingGen2
    })
    // Badge is immediately dropped when fresh GET reveals `resuming`.
    expect(store.getRoomView(ROOM_A).displayState).toBe('turning_off')
    expect(store.getRoomView(ROOM_A).showProtectedBadge).toBe(false)
  })

  it('T6.6: mixed rollout per-room capability AND runtime replaced under an excluded room drops badge & holds sends', async () => {
    const roomAExcluded = makeRoom({
      roomId: ROOM_A,
      eligible: true,
      capability: { enforced: true },
      state: 'excluded',
      generation: 1,
      enforcement: 'confirmed',
      knowledgeBase: 'purged'
    })

    const roomBUnenforced = makeRoom({
      roomId: ROOM_B,
      eligible: true,
      capability: { enforced: false },
      state: 'included',
      generation: 0,
      enforcement: 'confirmed',
      knowledgeBase: 'none'
    })

    const roomACapabilityDropped = makeRoom({
      roomId: ROOM_A,
      eligible: true,
      capability: { enforced: false },
      state: 'excluded',
      generation: 1, // SAME generation! Runtime replaced underneath!
      enforcement: 'confirmed',
      knowledgeBase: 'purged'
    })

    const { bridge } = createFakeBridge({
      list: vi.fn(async () => ({
        outcome: 'ok' as const,
        revision: 2,
        rooms: [roomAExcluded, roomBUnenforced]
      })),
      set: vi.fn(async input => {
        if (input.roomId === ROOM_B) {
          return { outcome: 'enforcement_unavailable' as const, message: 'runtime not updated' }
        }

        return { outcome: 'ok' as const, room: roomAExcluded }
      }),
      readRoom: vi.fn(async () => ({ outcome: 'ok' as const, room: roomACapabilityDropped }))
    })

    const store = createChatMemoryStore({ getBridge: () => bridge, generateRequestId: makeUuidFactory() })

    store.bindAccount(ACCOUNT_A)
    await store.loadAll()

    // Mixed rollout: ROOM_A is protected, ROOM_B refuses ON with enforcement_unavailable.
    expect(store.getRoomView(ROOM_A).showProtectedBadge).toBe(true)
    expect(store.getRoomView(ROOM_B).showProtectedBadge).toBe(false)

    const roomBToggle = await store.turnOn(ROOM_B)

    expect(roomBToggle.outcome).toBe('enforcement_unavailable')
    expect(store.getRoomView(ROOM_B).showProtectedBadge).toBe(false)
    expect(store.getRoomView(ROOM_B).lastError?.code).toBe('enforcement_unavailable')

    // Runtime replaced under ROOM_A (same generation, capability.enforced flips false):
    const sendDecision = await store.authorizeProtectedSend({ roomId: ROOM_A })

    expect(sendDecision).toEqual({
      decision: 'hold',
      reason: 'capability_lost',
      roomId: ROOM_A,
      intendedGeneration: 1,
      freshRoom: roomACapabilityDropped
    })
    expect(store.getRoomView(ROOM_A).displayState).toBe('refused')
    expect(store.getRoomView(ROOM_A).showProtectedBadge).toBe(false)
  })

  it('T6.7: store never emits an owner field on any PUT payload', async () => {
    const captured: unknown[] = []

    const { bridge } = createFakeBridge({
      set: vi.fn(async input => {
        captured.push(input)

        return {
          outcome: 'ok' as const,
          room: makeRoom({ roomId: input.roomId, state: 'excluded', generation: 1 })
        }
      })
    })

    const store = createChatMemoryStore({ getBridge: () => bridge, generateRequestId: makeUuidFactory() })

    store.bindAccount(ACCOUNT_A)
    await store.turnOn(ROOM_A)

    expect(captured).toHaveLength(1)
    expect(Object.keys(captured[0] as Record<string, unknown>).sort()).toEqual([
      'excluded',
      'expectedGeneration',
      'requestId',
      'roomId',
      'v'
    ])
    expect(captured[0]).not.toHaveProperty('owner')
  })

  it('T6.10: successor room never inherits predecessor badge or excluded flag; aliases are rejected', async () => {
    const predecessorExcluded = makeRoom({
      roomId: ROOM_A,
      eligible: true,
      capability: { enforced: true },
      state: 'excluded',
      generation: 2,
      enforcement: 'confirmed',
      knowledgeBase: 'purged'
    })

    const predecessorTombstoned = makeRoom({
      roomId: ROOM_A,
      eligible: false,
      ineligibleReason: 'room_tombstoned',
      capability: { enforced: false },
      state: 'excluded',
      generation: 2,
      enforcement: 'confirmed',
      knowledgeBase: 'purged'
    })

    const successorAbsent = makeRoom({
      roomId: ROOM_SUCCESSOR,
      eligible: true,
      capability: { enforced: true },
      state: 'included',
      generation: 0,
      enforcement: 'confirmed',
      knowledgeBase: 'none'
    })

    const { bridge } = createFakeBridge({
      list: vi.fn(async () => ({
        outcome: 'ok' as const,
        revision: 3,
        rooms: [predecessorExcluded]
      })),
      readRoom: vi.fn(async roomId => ({
        outcome: 'ok' as const,
        room: roomId === ROOM_SUCCESSOR ? successorAbsent : predecessorTombstoned
      }))
    })

    const store = createChatMemoryStore({ getBridge: () => bridge })

    store.bindAccount(ACCOUNT_A)
    await store.loadAll()

    expect(store.getRoomView(ROOM_A).showProtectedBadge).toBe(true)
    // Successor room starts with NO badge even before refresh.
    expect(store.getRoomView(ROOM_SUCCESSOR).showProtectedBadge).toBe(false)
    expect(store.getRoomView(ROOM_SUCCESSOR).displayState).toBe('unknown')

    await store.refreshRoom(ROOM_SUCCESSOR)
    await store.refreshRoom(ROOM_A)

    expect(store.getRoomView(ROOM_SUCCESSOR).showProtectedBadge).toBe(false)
    expect(store.getRoomView(ROOM_SUCCESSOR).displayState).toBe('off')
    expect(store.getRoomView(ROOM_A).displayState).toBe('ineligible')
    expect(store.getRoomView(ROOM_A).showProtectedBadge).toBe(false)

    // Aliases are strictly rejected.
    expect(await store.refreshRoom('#general:chat.example')).toEqual({ outcome: 'invalid' })
    expect(await store.turnOn('#general:chat.example')).toEqual({ outcome: 'invalid' })
  })

  it('T6.11: same owner with two personal agents maintains fully independent room rows and toggles', async () => {
    const roomAOn = makeRoom({ roomId: ROOM_A, state: 'excluded', generation: 1, knowledgeBase: 'purged' })
    const roomBOff = makeRoom({ roomId: ROOM_B, state: 'included', generation: 0, knowledgeBase: 'none' })

    const { bridge } = createFakeBridge({
      list: vi.fn(async () => ({ outcome: 'ok' as const, revision: 1, rooms: [roomAOn, roomBOff] })),
      set: vi.fn(async input => ({
        outcome: 'ok' as const,
        room: makeRoom({
          roomId: input.roomId,
          state: input.excluded ? 'excluded' : 'included',
          generation: input.expectedGeneration + 1
        })
      }))
    })

    const store = createChatMemoryStore({ getBridge: () => bridge, generateRequestId: makeUuidFactory() })

    store.bindAccount(ACCOUNT_A)
    await store.loadAll()

    expect(store.getRoomView(ROOM_A).showProtectedBadge).toBe(true)
    expect(store.getRoomView(ROOM_B).showProtectedBadge).toBe(false)

    // Turn ROOM_B ON — ROOM_A stays untouched at gen 1, ROOM_B independently reaches gen 1.
    await store.turnOn(ROOM_B)

    expect(store.getRoomView(ROOM_A).room?.generation).toBe(1)
    expect(store.getRoomView(ROOM_A).showProtectedBadge).toBe(true)
    expect(store.getRoomView(ROOM_B).room?.generation).toBe(1)
    expect(store.getRoomView(ROOM_B).showProtectedBadge).toBe(true)
  })

  it('T6.12: projects all 7 display states, holds composer while toggle is in flight, and isolates accounts on switch/sign-out', async () => {
    const inFlightPut = deferred<ChatMemoryPutResult>()
    const inFlightRead = deferred<ChatMemoryRoomReadResult>()

    const { bridge } = createFakeBridge({
      set: vi.fn(() => inFlightPut.promise),
      readRoom: vi.fn(() => inFlightRead.promise)
    })

    const store = createChatMemoryStore({ getBridge: () => bridge, generateRequestId: makeUuidFactory() })

    store.bindAccount(ACCOUNT_A)
    expect(store.getRoomView(ROOM_A).displayState).toBe('unknown')

    // Start ON toggle -> composer is held, displayState is turning_on, badge is FALSE!
    const togglePromise = store.turnOn(ROOM_A)

    expect(store.getRoomView(ROOM_A).displayState).toBe('turning_on')
    expect(store.getRoomView(ROOM_A).composerHeld).toBe(true)
    expect(store.getRoomView(ROOM_A).showProtectedBadge).toBe(false)

    // Attempting to authorize a send while toggle is in flight MUST HOLD immediately!
    expect(await store.authorizeProtectedSend({ roomId: ROOM_A, intendedGeneration: 1 })).toEqual({
      decision: 'hold',
      reason: 'toggle_in_flight',
      roomId: ROOM_A,
      intendedGeneration: 1,
      freshRoom: null
    })

    // Resolve toggle as `applying` -> badge still FALSE until confirmed!
    inFlightPut.resolve({
      outcome: 'ok',
      room: makeRoom({
        roomId: ROOM_A,
        state: 'excluded',
        generation: 1,
        enforcement: 'applying',
        knowledgeBase: 'reconciling'
      })
    })
    await togglePromise
    expect(store.getRoomView(ROOM_A).displayState).toBe('turning_on')
    expect(store.getRoomView(ROOM_A).showProtectedBadge).toBe(false)
    expect(store.getRoomView(ROOM_A).composerHeld).toBe(false)

    // Cache key strictly includes accountKey + canonical roomId.
    const expectedCacheKey = makeChatMemoryCacheKey(makeChatMemoryAccountKey(ACCOUNT_A), ROOM_A)

    expect(store.getState().entries.has(expectedCacheKey)).toBe(true)

    // Account switch while a send authorization GET is in flight MUST hold with `account_changed`
    // and synchronously wipe Account A's entries so nothing leaks into Account B!
    const sendCheck = store.authorizeProtectedSend({ roomId: ROOM_A, intendedGeneration: 1 })

    expect(store.getRoomView(ROOM_A).authorizingSend).toBe(true)
    expect(store.getRoomView(ROOM_A).composerHeld).toBe(true)

    store.bindAccount(ACCOUNT_B)
    expect(store.getState().entries.size).toBe(0)
    expect(store.getRoomView(ROOM_A).displayState).toBe('unknown')
    expect(store.getRoomView(ROOM_A).showProtectedBadge).toBe(false)

    inFlightRead.resolve({
      outcome: 'ok',
      room: makeRoom({ roomId: ROOM_A, state: 'excluded', generation: 1, enforcement: 'confirmed' })
    })
    expect(await sendCheck).toEqual({
      decision: 'hold',
      reason: 'account_changed',
      roomId: ROOM_A,
      intendedGeneration: 1,
      freshRoom: null
    })

    // Sign out resets cleanly.
    store.reset()
    expect(store.getState().accountKey).toBe('')
    expect(await store.loadAll()).toEqual({ outcome: 'unauthorized' })
  })

  it('T6.13: replayed PUT response showing excluded+confirmed is NEVER accepted as send authority when room has since resumed', async () => {
    const replayedExcludedGen1 = makeRoom({
      roomId: ROOM_A,
      state: 'excluded',
      generation: 1,
      enforcement: 'confirmed',
      knowledgeBase: 'purged'
    })

    const liveIncludedGen3 = makeRoom({
      roomId: ROOM_A,
      state: 'included',
      generation: 3,
      enforcement: 'confirmed',
      resumedAtMs: 1797159600000,
      knowledgeBase: 'purged'
    })

    const readRoom = vi.fn<MatrixChatMemoryBridge['readRoom']>(async () => ({
      outcome: 'ok',
      room: liveIncludedGen3
    }))

    const set = vi.fn<MatrixChatMemoryBridge['set']>(async () => ({
      // Server idempotent replay of an earlier ON requestId returns the stored excluded+confirmed outcome!
      outcome: 'ok',
      room: replayedExcludedGen1
    }))

    const { bridge } = createFakeBridge({ readRoom, set })
    const store = createChatMemoryStore({ getBridge: () => bridge, generateRequestId: makeUuidFactory() })

    store.bindAccount(ACCOUNT_A)

    // Replay of ON PUT returns excluded + confirmed (gen 1).
    const putResult = await store.turnOn(ROOM_A, {
      expectedGeneration: 0,
      requestId: '11111111-1111-4111-8111-1111111111aa'
    })

    expect(putResult.outcome).toBe('ok')
    expect(readRoom).not.toHaveBeenCalled()

    // Protected send MUST NOT trust that replayed PUT response; it MUST issue a fresh GET
    // and HOLD because the live room has since resumed to gen 3 `included`!
    const sendDecision = await store.authorizeProtectedSend({
      roomId: ROOM_A,
      intendedGeneration: 1,
      queuedBehindTurnOn: true
    })

    expect(readRoom).toHaveBeenCalledTimes(1)
    expect(readRoom).toHaveBeenCalledWith(ROOM_A, ACCOUNT_A)
    expect(sendDecision).toEqual({
      decision: 'hold',
      reason: 'no_longer_paused',
      roomId: ROOM_A,
      intendedGeneration: 1,
      freshRoom: liveIncludedGen3
    })
    expect(store.getRoomView(ROOM_A).displayState).toBe('off')
    expect(store.getRoomView(ROOM_A).showProtectedBadge).toBe(false)
  })
})
