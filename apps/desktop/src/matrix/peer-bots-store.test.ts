import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type {
  MatrixPeerBotBridge,
  MatrixPeerBotResponse,
  MatrixPeerBotRoom
} from '../../shared/matrix-peer-bots'

import {
  $matrixPeerBots,
  acceptMatrixPeerBotRoom,
  bindMatrixPeerBotsOwner,
  createPeerBotProposalDraft,
  findPendingPeerBotInvite,
  loadMatrixPeerBots,
  peerBotProposalDraftToRequest,
  proposeMatrixPeerBotRoom,
  resetMatrixPeerBotsStoreForTest,
  revokeMatrixPeerBotRoom,
  updatePeerBotProposalDraft
} from './peer-bots-store'
import { resetMatrixHandlesForTest } from './person-handles'

const OWNER = { userId: '@alice:atum.test', deviceId: 'DEV_A' }
const OTHER_OWNER = { userId: '@bob:atum.test', deviceId: 'DEV_B' }
const ASSISTANT_ID = '00000000-0000-4000-8000-aaaaaaaa1111'
const SECOND_ASSISTANT_ID = '00000000-0000-4000-8000-bbbbbbbb2222'

const incomingPendingRoom: MatrixPeerBotRoom = {
  room: '!incoming:atum.test',
  role: 'peer',
  state: 'pending_peer',
  myState: 'pending',
  peerState: 'active',
  myDailyTurns: 20,
  maxDepth: 3,
  myScope: null,
  peerOwnerMxid: '@bob:atum.test',
  peerAgentMxid: '@agent-0123456789abcdef0123:atum.test',
  revision: 1,
  createdAt: '2026-12-05T05:00:00Z',
  activatedAt: null,
  revokedAt: null
}

const outgoingPendingRoom: MatrixPeerBotRoom = {
  room: '!outgoing:atum.test',
  role: 'initiator',
  state: 'pending_peer',
  myState: 'active',
  peerState: 'pending',
  myDailyTurns: 25,
  maxDepth: 2,
  myScope: 'Only discuss scheduling.',
  peerOwnerMxid: '@carol:atum.test',
  peerAgentMxid: null,
  revision: 1,
  createdAt: '2026-12-05T04:00:00Z',
  activatedAt: null,
  revokedAt: null
}

describe('peer-bots-store (MSG-SLICE-5)', () => {
  beforeEach(() => {
    resetMatrixHandlesForTest()
    resetMatrixPeerBotsStoreForTest()
  })

  afterEach(() => {
    resetMatrixPeerBotsStoreForTest()
    resetMatrixHandlesForTest()
  })

  it('models explicit disabled/error/ready grouped states and detects pending incoming invites', async () => {
    const bridge: MatrixPeerBotBridge = {
      request: vi
        .fn()
        .mockResolvedValueOnce({ ok: false, code: 'disabled' })
        .mockResolvedValueOnce({ ok: false, code: 'unavailable' })
        .mockResolvedValueOnce({
          ok: true,
          value: { kind: 'list', rooms: [incomingPendingRoom, outgoingPendingRoom] }
        })
    }

    bindMatrixPeerBotsOwner(OWNER)

    await loadMatrixPeerBots(ASSISTANT_ID, bridge)
    expect($matrixPeerBots.get().byAssistant[ASSISTANT_ID]?.list).toEqual({ status: 'disabled' })

    await loadMatrixPeerBots(ASSISTANT_ID, bridge)
    expect($matrixPeerBots.get().byAssistant[ASSISTANT_ID]?.list).toEqual({
      status: 'error',
      code: 'unavailable'
    })

    await loadMatrixPeerBots(ASSISTANT_ID, bridge)
    const list = $matrixPeerBots.get().byAssistant[ASSISTANT_ID]?.list
    expect(list?.status).toBe('ready')

    if (list?.status === 'ready') {
      expect(list.grouped.pendingIncoming).toEqual([incomingPendingRoom])
      expect(list.grouped.pendingOutgoing).toEqual([outgoingPendingRoom])
      expect(list.grouped.active).toEqual([])
      expect(list.grouped.revoked).toEqual([])
    }

    // Safe Invite Preview matcher finds ONLY incoming pending_peer rooms
    expect(findPendingPeerBotInvite('!incoming:atum.test')).toEqual({
      assistantId: ASSISTANT_ID,
      room: incomingPendingRoom
    })
    expect(findPendingPeerBotInvite('!outgoing:atum.test')).toBeUndefined()
  })

  it('locks concurrent room mutations, applies server response, and refreshes from server', async () => {
    let resolveAccept!: (response: MatrixPeerBotResponse) => void

    const activeRoom: MatrixPeerBotRoom = {
      ...incomingPendingRoom,
      state: 'active',
      myState: 'active',
      revision: 2,
      activatedAt: '2026-12-05T06:00:00Z'
    }

    const request = vi
      .fn<MatrixPeerBotBridge['request']>()
      .mockResolvedValueOnce({ ok: true, value: { kind: 'list', rooms: [incomingPendingRoom] } })
      .mockImplementationOnce(
        () =>
          new Promise<MatrixPeerBotResponse>(resolve => {
            resolveAccept = resolve
          })
      )
      .mockResolvedValueOnce({ ok: true, value: { kind: 'list', rooms: [activeRoom] } })
      .mockResolvedValueOnce({
        ok: true,
        value: {
          kind: 'revoke',
          revoked: {
            room: '!incoming:atum.test',
            state: 'revoked',
            revision: 3,
            myState: 'revoked',
            peerState: 'active'
          }
        }
      })
      .mockResolvedValueOnce({
        ok: true,
        value: {
          kind: 'list',
          rooms: [{ ...activeRoom, state: 'revoked', myState: 'revoked', revision: 3 }]
        }
      })

    const bridge: MatrixPeerBotBridge = { request }
    bindMatrixPeerBotsOwner(OWNER)

    await loadMatrixPeerBots(ASSISTANT_ID, bridge)

    // Double-click accept: second call rejected by optimistic lock before hitting bridge
    const firstAccept = acceptMatrixPeerBotRoom(
      { action: 'accept', assistantId: ASSISTANT_ID, roomId: '!incoming:atum.test', dailyTurns: 20 },
      bridge
    )

    const duplicateAccept = await acceptMatrixPeerBotRoom(
      { action: 'accept', assistantId: ASSISTANT_ID, roomId: '!incoming:atum.test', dailyTurns: 20 },
      bridge
    )

    expect(duplicateAccept).toEqual({ ok: false, code: 'conflict' })

    resolveAccept({ ok: true, value: { kind: 'accept', room: { ...activeRoom, activatedAt: null } } })
    const acceptResult = await firstAccept
    expect(acceptResult.ok).toBe(true)

    // Wait for background server-confirmed refresh to finish
    await Promise.resolve()
    await Promise.resolve()

    const afterAccept = $matrixPeerBots.get().byAssistant[ASSISTANT_ID]?.list
    expect(afterAccept?.status).toBe('ready')

    if (afterAccept?.status === 'ready') {
      expect(afterAccept.grouped.active).toEqual([activeRoom])
      expect(afterAccept.grouped.pendingIncoming).toEqual([])
    }

    // Revoke moves room to revoked and refreshes
    const revokeResult = await revokeMatrixPeerBotRoom(
      { action: 'revoke', assistantId: ASSISTANT_ID, roomId: '!incoming:atum.test', leaveRoom: true },
      bridge
    )

    expect(revokeResult.ok).toBe(true)
    await Promise.resolve()
    await Promise.resolve()

    const afterRevoke = $matrixPeerBots.get().byAssistant[ASSISTANT_ID]?.list
    expect(afterRevoke?.status).toBe('ready')

    if (afterRevoke?.status === 'ready') {
      expect(afterRevoke.grouped.revoked[0]?.revision).toBe(3)
      expect(afterRevoke.grouped.active).toEqual([])
    }
  })

  it('keeps proposal requestId stable across retries and rotates ONLY on field edits', async () => {
    let seq = 0
    resetMatrixPeerBotsStoreForTest({ uuid: () => `uuid-${++seq}` })

    const draft1 = createPeerBotProposalDraft({ peerOwnerMxid: '@bob:atum.test' })
    expect(draft1.requestId).toBe('uuid-1')

    // No-op update keeps identical requestId
    const sameDraft = updatePeerBotProposalDraft(draft1, { peerOwnerMxid: '@bob:atum.test' })
    expect(sameDraft).toBe(draft1)
    expect(sameDraft.requestId).toBe('uuid-1')

    // Retrying proposal sends exact same requestId
    const request = vi
      .fn<MatrixPeerBotBridge['request']>()
      .mockResolvedValueOnce({ ok: false, code: 'unavailable' })
      .mockResolvedValueOnce({ ok: true, value: { kind: 'propose', room: outgoingPendingRoom } })
      .mockResolvedValueOnce({ ok: true, value: { kind: 'list', rooms: [outgoingPendingRoom] } })

    bindMatrixPeerBotsOwner(OWNER)
    const payload = peerBotProposalDraftToRequest(ASSISTANT_ID, draft1)
    await proposeMatrixPeerBotRoom(payload, { request })
    await proposeMatrixPeerBotRoom(payload, { request })

    expect(request.mock.calls[0][0]).toMatchObject({ action: 'propose', requestId: 'uuid-1' })
    expect(request.mock.calls[1][0]).toMatchObject({ action: 'propose', requestId: 'uuid-1' })

    // Editing any input field rotates requestId
    const edited = updatePeerBotProposalDraft(draft1, { dailyTurns: 50 })
    expect(edited.requestId).toBe('uuid-2')
  })

  it('wipes state synchronously on account switch and discards late responses', async () => {
    let resolveList!: (response: MatrixPeerBotResponse) => void

    const bridge: MatrixPeerBotBridge = {
      request: vi.fn(
        () =>
          new Promise<MatrixPeerBotResponse>(resolve => {
            resolveList = resolve
          })
      )
    }

    bindMatrixPeerBotsOwner(OWNER)
    const pending = loadMatrixPeerBots(ASSISTANT_ID, bridge)

    bindMatrixPeerBotsOwner(OTHER_OWNER)
    expect($matrixPeerBots.get().byAssistant).toEqual({})

    resolveList({ ok: true, value: { kind: 'list', rooms: [incomingPendingRoom] } })
    await pending

    expect($matrixPeerBots.get().owner).toBe(OTHER_OWNER.userId)
    expect($matrixPeerBots.get().byAssistant).toEqual({})
  })

  it('keeps cached ready rooms visible during background revalidation and dedupes concurrent requests per agent', async () => {
    let resolveRefresh!: (response: MatrixPeerBotResponse) => void

    const request = vi
      .fn<MatrixPeerBotBridge['request']>()
      .mockResolvedValueOnce({ ok: true, value: { kind: 'list', rooms: [outgoingPendingRoom] } })
      .mockImplementationOnce(
        () =>
          new Promise<MatrixPeerBotResponse>(resolve => {
            resolveRefresh = resolve
          })
      )

    const bridge: MatrixPeerBotBridge = { request }
    bindMatrixPeerBotsOwner(OWNER)

    await loadMatrixPeerBots(ASSISTANT_ID, bridge)
    expect($matrixPeerBots.get().byAssistant[ASSISTANT_ID]?.list).toMatchObject({
      status: 'ready',
      rooms: [outgoingPendingRoom]
    })

    // Background revalidation keeps existing ready rooms visible and dedupes concurrent calls
    const first = loadMatrixPeerBots(ASSISTANT_ID, bridge, { background: true })
    const second = loadMatrixPeerBots(ASSISTANT_ID, bridge, { background: true })

    expect(request).toHaveBeenCalledTimes(2)
    expect($matrixPeerBots.get().byAssistant[ASSISTANT_ID]?.list).toMatchObject({
      status: 'ready',
      rooms: [outgoingPendingRoom]
    })

    resolveRefresh({ ok: true, value: { kind: 'list', rooms: [incomingPendingRoom, outgoingPendingRoom] } })
    await Promise.all([first, second])

    expect($matrixPeerBots.get().byAssistant[ASSISTANT_ID]?.list).toMatchObject({
      status: 'ready',
      rooms: [incomingPendingRoom, outgoingPendingRoom]
    })
    expect(findPendingPeerBotInvite('!incoming:atum.test')).toEqual({
      assistantId: ASSISTANT_ID,
      room: incomingPendingRoom
    })
  })

  it('invalidates pre-mutation in-flight list requests and discards stale rev-1 responses after revoke', async () => {
    const activeRev1: MatrixPeerBotRoom = {
      ...incomingPendingRoom,
      state: 'active',
      myState: 'active',
      revision: 1,
      activatedAt: '2026-12-05T06:00:00Z'
    }

    const revokedRev2: MatrixPeerBotRoom = {
      ...activeRev1,
      state: 'revoked',
      myState: 'revoked',
      revision: 2,
      revokedAt: '2026-12-05T07:00:00Z'
    }

    let resolveStaleList!: (response: MatrixPeerBotResponse) => void
    let resolveFreshList!: (response: MatrixPeerBotResponse) => void

    const request = vi
      .fn<MatrixPeerBotBridge['request']>()
      // 1) Initial load seeds active rev-1 room
      .mockResolvedValueOnce({ ok: true, value: { kind: 'list', rooms: [activeRev1] } })
      // 2) Background list refresh starts while room is still active (rev 1)
      .mockImplementationOnce(
        () =>
          new Promise<MatrixPeerBotResponse>(resolve => {
            resolveStaleList = resolve
          })
      )
      // 3) Revoke succeeds -> rev 2 revoked
      .mockResolvedValueOnce({
        ok: true,
        value: {
          kind: 'revoke',
          revoked: {
            room: activeRev1.room,
            state: 'revoked',
            revision: 2,
            myState: 'revoked',
            peerState: 'active'
          }
        }
      })
      // 4) Post-revoke refresh MUST start a NEW request instead of reusing the stale in-flight list
      .mockImplementationOnce(
        () =>
          new Promise<MatrixPeerBotResponse>(resolve => {
            resolveFreshList = resolve
          })
      )

    const bridge: MatrixPeerBotBridge = { request }
    bindMatrixPeerBotsOwner(OWNER)

    await loadMatrixPeerBots(ASSISTANT_ID, bridge)

    // Start background refresh while room is still active (rev 1)
    const staleRefresh = loadMatrixPeerBots(ASSISTANT_ID, bridge, { background: true })
    expect(request).toHaveBeenCalledTimes(2)

    // Revoke succeeds while the pre-mutation list request is still in flight
    const revokeResult = await revokeMatrixPeerBotRoom(
      { action: 'revoke', assistantId: ASSISTANT_ID, roomId: activeRev1.room, leaveRoom: true },
      bridge
    )

    expect(revokeResult.ok).toBe(true)

    // Post-revoke refresh started a brand new list request (call #4), NOT reusing call #2
    expect(request).toHaveBeenCalledTimes(4)
    expect(request.mock.calls[3][0]).toEqual({ action: 'list', assistantId: ASSISTANT_ID })

    // Stale rev-1 list response resolves late -> MUST be discarded; room stays revoked (rev 2)
    resolveStaleList({ ok: true, value: { kind: 'list', rooms: [activeRev1] } })
    await staleRefresh

    const afterStale = $matrixPeerBots.get().byAssistant[ASSISTANT_ID]?.list
    expect(afterStale?.status).toBe('ready')

    if (afterStale?.status === 'ready') {
      expect(afterStale.grouped.active).toEqual([])
      expect(afterStale.grouped.revoked).toHaveLength(1)
      expect(afterStale.grouped.revoked[0]?.state).toBe('revoked')
      expect(afterStale.grouped.revoked[0]?.revision).toBe(2)
    }

    // Fresh post-revoke list response resolves -> confirmed rev-2 revoked state persists
    resolveFreshList({ ok: true, value: { kind: 'list', rooms: [revokedRev2] } })
    await Promise.resolve()
    await Promise.resolve()

    const afterFresh = $matrixPeerBots.get().byAssistant[ASSISTANT_ID]?.list
    expect(afterFresh?.status).toBe('ready')

    if (afterFresh?.status === 'ready') {
      expect(afterFresh.grouped.active).toEqual([])
      expect(afterFresh.grouped.revoked).toEqual([revokedRev2])
    }
  })

  it.each(['approve', 'decline'] as const)(
    'prunes unassigned proposal from sibling assistant and discards sibling late rev-1 list after %s',
    async mode => {
      const acceptedRev2: MatrixPeerBotRoom = {
        ...incomingPendingRoom,
        state: 'active',
        myState: 'active',
        revision: 2,
        activatedAt: '2026-12-05T06:00:00Z'
      }

      const revokedRev2: MatrixPeerBotRoom = {
        ...incomingPendingRoom,
        state: 'revoked',
        myState: 'revoked',
        revision: 2,
        revokedAt: '2026-12-05T06:00:00Z'
      }

      let resolveStaleA!: (response: MatrixPeerBotResponse) => void
      let resolveStaleB!: (response: MatrixPeerBotResponse) => void
      let resolveFreshA!: (response: MatrixPeerBotResponse) => void
      let resolveFreshB!: (response: MatrixPeerBotResponse) => void

      const listCallCount: Record<string, number> = { [ASSISTANT_ID]: 0, [SECOND_ASSISTANT_ID]: 0 }

      const request = vi.fn<MatrixPeerBotBridge['request']>(async input => {
        if (input.action === 'list') {
          listCallCount[input.assistantId] = (listCallCount[input.assistantId] ?? 0) + 1
          const callNum = listCallCount[input.assistantId]

          // Call 1 seeds both assistants with unassigned proposal P (rev 1)
          if (callNum === 1) {
            return { ok: true, value: { kind: 'list', rooms: [incomingPendingRoom] } }
          }

          // Call 2 is an in-flight pre-mutation rev-1 refresh for both assistants
          if (callNum === 2) {
            return new Promise<MatrixPeerBotResponse>(resolve => {
              if (input.assistantId === ASSISTANT_ID) {
                resolveStaleA = resolve
              } else {
                resolveStaleB = resolve
              }
            })
          }

          // Call 3 is the fresh post-mutation rev-2 refresh
          return new Promise<MatrixPeerBotResponse>(resolve => {
            if (input.assistantId === ASSISTANT_ID) {
              resolveFreshA = resolve
            } else {
              resolveFreshB = resolve
            }
          })
        }

        if (input.action === 'accept') {
          return { ok: true, value: { kind: 'accept', room: acceptedRev2 } }
        }

        if (input.action === 'revoke') {
          return {
            ok: true,
            value: {
              kind: 'revoke',
              revoked: {
                room: incomingPendingRoom.room,
                state: 'revoked',
                revision: 2,
                myState: 'revoked',
                peerState: 'active'
              }
            }
          }
        }

        return { ok: false, code: 'invalid' }
      })

      const bridge: MatrixPeerBotBridge = { request }
      bindMatrixPeerBotsOwner(OWNER)

      // Both assistants initially load unassigned proposal P (rev 1)
      await Promise.all([
        loadMatrixPeerBots(ASSISTANT_ID, bridge),
        loadMatrixPeerBots(SECOND_ASSISTANT_ID, bridge)
      ])
      expect(findPendingPeerBotInvite(incomingPendingRoom.room)).toBeTruthy()

      // Both assistants start background list refreshes before Assistant A mutates P
      const staleRefreshA = loadMatrixPeerBots(ASSISTANT_ID, bridge, { background: true })
      const staleRefreshB = loadMatrixPeerBots(SECOND_ASSISTANT_ID, bridge, { background: true })
      expect(listCallCount[ASSISTANT_ID]).toBe(2)
      expect(listCallCount[SECOND_ASSISTANT_ID]).toBe(2)

      // Assistant A approves or declines P (rev 2)
      const mutationResult =
        mode === 'approve'
          ? await acceptMatrixPeerBotRoom(
              { action: 'accept', assistantId: ASSISTANT_ID, roomId: incomingPendingRoom.room, dailyTurns: 20 },
              bridge
            )
          : await revokeMatrixPeerBotRoom(
              { action: 'revoke', assistantId: ASSISTANT_ID, roomId: incomingPendingRoom.room, leaveRoom: true },
              bridge
            )

      expect(mutationResult.ok).toBe(true)

      // Immediately after mutation: sibling B's cached list has P pruned, invite lookup is empty,
      // and both A and B started fresh post-mutation list requests (call #3).
      expect(findPendingPeerBotInvite(incomingPendingRoom.room)).toBeUndefined()
      expect(listCallCount[ASSISTANT_ID]).toBe(3)
      expect(listCallCount[SECOND_ASSISTANT_ID]).toBe(3)

      const siblingAfterMutation = $matrixPeerBots.get().byAssistant[SECOND_ASSISTANT_ID]?.list
      expect(siblingAfterMutation?.status).toBe('ready')

      if (siblingAfterMutation?.status === 'ready') {
        expect(siblingAfterMutation.grouped.pendingIncoming).toEqual([])
      }

      // Delayed pre-mutation rev-1 responses from BOTH B and A resolve late -> MUST be discarded!
      resolveStaleB({ ok: true, value: { kind: 'list', rooms: [incomingPendingRoom] } })
      resolveStaleA({ ok: true, value: { kind: 'list', rooms: [incomingPendingRoom] } })
      await Promise.all([staleRefreshA, staleRefreshB])

      expect(findPendingPeerBotInvite(incomingPendingRoom.room)).toBeUndefined()

      const siblingAfterStale = $matrixPeerBots.get().byAssistant[SECOND_ASSISTANT_ID]?.list
      expect(siblingAfterStale?.status).toBe('ready')

      if (siblingAfterStale?.status === 'ready') {
        expect(siblingAfterStale.grouped.pendingIncoming).toEqual([])
      }

      // Fresh post-mutation rev-2 responses resolve cleanly without resurfacing P as pending
      resolveFreshA({
        ok: true,
        value: { kind: 'list', rooms: [mode === 'approve' ? acceptedRev2 : revokedRev2] }
      })
      resolveFreshB({ ok: true, value: { kind: 'list', rooms: [] } })
      await Promise.resolve()
      await Promise.resolve()

      expect(findPendingPeerBotInvite(incomingPendingRoom.room)).toBeUndefined()
      const finalA = $matrixPeerBots.get().byAssistant[ASSISTANT_ID]?.list
      const finalB = $matrixPeerBots.get().byAssistant[SECOND_ASSISTANT_ID]?.list
      expect(finalA?.status).toBe('ready')
      expect(finalB?.status).toBe('ready')

      if (finalA?.status === 'ready') {
        expect(finalA.grouped.pendingIncoming).toEqual([])

        if (mode === 'approve') {
          expect(finalA.grouped.active).toEqual([acceptedRev2])
        } else {
          expect(finalA.grouped.revoked).toEqual([revokedRev2])
        }
      }

      if (finalB?.status === 'ready') {
        expect(finalB.rooms).toEqual([])
      }
    }
  )

  it.each(['propose', 'accept', 'revoke'] as const)(
    'does not leave a loading sibling assistant stuck when %s fails with 503 disabled',
    async action => {
      let resolveSiblingList!: (response: MatrixPeerBotResponse) => void

      const request = vi.fn<MatrixPeerBotBridge['request']>(async input => {
        if (input.action === 'list') {
          return new Promise<MatrixPeerBotResponse>(resolve => {
            resolveSiblingList = resolve
          })
        }

        return { ok: false, code: 'disabled' }
      })

      const bridge: MatrixPeerBotBridge = { request }
      bindMatrixPeerBotsOwner(OWNER)

      // Sibling assistant B starts loading its peer-bot list
      const siblingLoad = loadMatrixPeerBots(SECOND_ASSISTANT_ID, bridge)
      expect($matrixPeerBots.get().byAssistant[SECOND_ASSISTANT_ID]?.list).toEqual({ status: 'loading' })

      // Assistant A's mutation returns 503 disabled
      const mutationResult =
        action === 'propose'
          ? await proposeMatrixPeerBotRoom(
              {
                action: 'propose',
                assistantId: ASSISTANT_ID,
                requestId: 'req-503-sibling',
                peerOwnerMxid: '@bob:atum.test',
                peerAgentMxid: null,
                dailyTurns: 20,
                maxDepth: 3,
                scope: null
              },
              bridge
            )
          : action === 'accept'
            ? await acceptMatrixPeerBotRoom(
                { action: 'accept', assistantId: ASSISTANT_ID, roomId: incomingPendingRoom.room, dailyTurns: 20 },
                bridge
              )
            : await revokeMatrixPeerBotRoom(
                { action: 'revoke', assistantId: ASSISTANT_ID, roomId: incomingPendingRoom.room, leaveRoom: true },
                bridge
              )

      expect(mutationResult).toEqual({ ok: false, code: 'disabled' })
      expect($matrixPeerBots.get().byAssistant[ASSISTANT_ID]?.list).toEqual({ status: 'disabled' })
      // Sibling B transitions immediately to disabled instead of staying stuck in loading
      expect($matrixPeerBots.get().byAssistant[SECOND_ASSISTANT_ID]?.list).toEqual({ status: 'disabled' })

      // When sibling B's pre-503 in-flight list resolves late, it is discarded and sibling B remains disabled
      resolveSiblingList({ ok: true, value: { kind: 'list', rooms: [incomingPendingRoom] } })
      await siblingLoad

      expect($matrixPeerBots.get().byAssistant[SECOND_ASSISTANT_ID]?.list).toEqual({ status: 'disabled' })
      expect(findPendingPeerBotInvite(incomingPendingRoom.room)).toBeUndefined()
    }
  )
})
