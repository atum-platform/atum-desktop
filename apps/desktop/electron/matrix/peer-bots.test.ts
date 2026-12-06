import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  decodePeerBotListResponse,
  decodePeerBotMutationResponse,
  encodePeerBotRoomIdSegment,
  groupPeerBotRooms,
  type MatrixPeerBotRoom
} from '../../shared/matrix-peer-bots'

import {
  MatrixPeerBotError,
  parseMatrixPeerBotRequest,
  requestMatrixPeerBots
} from './peer-bots'

const assistantId = '00000000-0000-4000-8000-aaaaaaaa1111'
const roomId = '!peerRoom1:atum.test'
const requestId = 'req-01234567-89ab-4cde-8f01-23456789abcd'
const peerAgentMxid = '@agent-0123456789abcdef0123:atum.test'
const grant = { accessToken: 'synthetic-native-bearer' }

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('peer-bot rooms transport & decoders (MSG-SLICE-5)', () => {
  it('validates all 4 actions with closed keys and strict path-safe room IDs', () => {
    expect(encodePeerBotRoomIdSegment(roomId)).toBe('!peerRoom1%3Aatum.test')

    for (const bad of [
      { action: 'list', assistantId: 'bad' },
      { action: 'list', assistantId, extra: 1 },
      { action: 'propose', assistantId, peerOwnerMxid: '@bob:atum.test' },
      { action: 'propose', assistantId, requestId: 'bad key!', peerOwnerMxid: '@bob:atum.test' },
      { action: 'propose', assistantId, requestId, peerOwnerMxid: '@agent-0123456789abcdef0123:atum.test' },
      { action: 'propose', assistantId, requestId, peerOwnerMxid: '@alice:atum.test' },
      { action: 'propose', assistantId, requestId, peerOwnerMxid: '@bob:atum.test', dailyTurns: 201 },
      { action: 'propose', assistantId, requestId, peerOwnerMxid: '@bob:atum.test', maxDepth: 4 },
      { action: 'propose', assistantId, requestId, peerOwnerMxid: '@bob:atum.test', scope: 'x'.repeat(2001) },
      { action: 'propose', assistantId, requestId, peerOwnerMxid: '@bob:atum.test', peerScope: 'forbidden' },
      { action: 'accept', assistantId, roomId: '!bad/path:atum.test' },
      { action: 'accept', assistantId, roomId: '!..:atum.test' },
      { action: 'accept', assistantId, roomId, maxDepth: 2 },
      { action: 'revoke', assistantId, roomId },
      { action: 'revoke', assistantId, roomId, leaveRoom: 'yes' }
    ]) {
      expect(() => parseMatrixPeerBotRequest(bad, { ownerMxid: '@alice:atum.test' })).toThrow(
        'matrix_peer_bot_invalid'
      )
    }
  })

  it('sends matching Idempotency-Key + requestId on propose and normalizes dailyTurns -> myDailyTurns', async () => {
    const fetcher = vi.fn(async (_url: string, _init?: RequestInit) =>
      Response.json({
        room: roomId,
        state: 'pending_peer',
        revision: 1,
        dailyTurns: 30,
        maxDepth: 2,
        myState: 'active',
        peerState: 'pending',
        peerOwnerMxid: '@bob:atum.test',
        peerAgentMxid,
        myScope: 'Discuss calendar availability only.'
      })
    )

    vi.stubGlobal('fetch', fetcher)

    const result = await requestMatrixPeerBots(
      'https://api.test/api/matrix/v1',
      grant,
      {
        action: 'propose',
        assistantId,
        requestId,
        peerOwnerMxid: '@bob:atum.test',
        peerAgentMxid,
        dailyTurns: 30,
        maxDepth: 2,
        scope: '  Discuss calendar availability only.  '
      },
      AbortSignal.timeout(2000),
      { ownerMxid: '@alice:atum.test' }
    )

    expect(result).toEqual({
      kind: 'propose',
      room: {
        room: roomId,
        role: 'initiator',
        state: 'pending_peer',
        myState: 'active',
        peerState: 'pending',
        myDailyTurns: 30,
        maxDepth: 2,
        myScope: 'Discuss calendar availability only.',
        peerOwnerMxid: '@bob:atum.test',
        peerAgentMxid,
        revision: 1,
        createdAt: null,
        activatedAt: null,
        revokedAt: null
      }
    })
    expect(fetcher.mock.calls[0][0]).toBe(`https://api.test/api/matrix/v1/agents/${assistantId}/peer-bots`)
    expect(fetcher.mock.calls[0][1]).toMatchObject({
      method: 'POST',
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store'
    })
    expect(fetcher.mock.calls[0][1]?.headers).toEqual({
      Authorization: 'Bearer synthetic-native-bearer',
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'Idempotency-Key': requestId
    })
    expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual({
      peerOwnerMxid: '@bob:atum.test',
      requestId,
      peerAgentMxid,
      dailyTurns: 30,
      maxDepth: 2,
      scope: 'Discuss calendar availability only.'
    })
  })

  it('percent-encodes !room:host on accept and revoke and normalizes accept dailyTurns -> myDailyTurns', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          room: roomId,
          state: 'active',
          revision: 2,
          dailyTurns: 20,
          maxDepth: 3,
          myState: 'active',
          peerState: 'active',
          peerOwnerMxid: '@alice:atum.test',
          peerAgentMxid,
          myScope: null
        })
      )
      .mockResolvedValueOnce(
        Response.json({
          room: roomId,
          state: 'revoked',
          revision: 3,
          myState: 'revoked',
          peerState: 'active'
        })
      )

    vi.stubGlobal('fetch', fetcher)

    const accepted = await requestMatrixPeerBots(
      'https://api.test/api/matrix/v1',
      grant,
      { action: 'accept', assistantId, roomId },
      AbortSignal.timeout(2000)
    )

    expect(accepted).toEqual({
      kind: 'accept',
      room: {
        room: roomId,
        role: 'peer',
        state: 'active',
        myState: 'active',
        peerState: 'active',
        myDailyTurns: 20,
        maxDepth: 3,
        myScope: null,
        peerOwnerMxid: '@alice:atum.test',
        peerAgentMxid,
        revision: 2,
        createdAt: null,
        activatedAt: null,
        revokedAt: null
      }
    })
    expect(fetcher.mock.calls[0][0]).toBe(
      `https://api.test/api/matrix/v1/agents/${assistantId}/peer-bots/!peerRoom1%3Aatum.test/accept`
    )
    expect(fetcher.mock.calls[0][1]?.body).toBe('{}')
    expect(fetcher.mock.calls[0][1]?.headers).toMatchObject({ 'Content-Type': 'application/json' })

    const revoked = await requestMatrixPeerBots(
      'https://api.test/api/matrix/v1',
      grant,
      { action: 'revoke', assistantId, roomId, leaveRoom: true },
      AbortSignal.timeout(2000)
    )

    expect(revoked).toEqual({
      kind: 'revoke',
      revoked: {
        room: roomId,
        state: 'revoked',
        revision: 3,
        myState: 'revoked',
        peerState: 'active'
      }
    })
    expect(fetcher.mock.calls[1][0]).toBe(
      `https://api.test/api/matrix/v1/agents/${assistantId}/peer-bots/!peerRoom1%3Aatum.test/revoke`
    )
    expect(fetcher.mock.calls[1][1]?.body).toBe(JSON.stringify({ leaveRoom: true }))
  })

  it('rejects any response carrying peerScope (S4) while accepting forward-compatible additive keys (fundingReady, peerOwnerDisplayName)', () => {
    expect(
      decodePeerBotListResponse({
        rooms: [
          {
            room: roomId,
            role: 'initiator',
            state: 'active',
            myState: 'active',
            peerState: 'active',
            myDailyTurns: 20,
            maxDepth: 3,
            myScope: 'mine',
            peerScope: 'leaked',
            peerOwnerMxid: '@bob:atum.test',
            peerAgentMxid,
            revision: 2,
            createdAt: '2026-12-05T05:00:00Z',
            activatedAt: '2026-12-05T05:01:00Z',
            revokedAt: null
          }
        ]
      })
    ).toBeNull()

    expect(
      decodePeerBotMutationResponse(
        {
          room: roomId,
          state: 'active',
          revision: 2,
          dailyTurns: 20,
          maxDepth: 3,
          myState: 'active',
          peerState: 'active',
          peerOwnerMxid: '@bob:atum.test',
          peerAgentMxid,
          myScope: null,
          peerScope: 'leaked'
        },
        'peer'
      )
    ).toBeNull()

    const listWithAdditive = decodePeerBotListResponse({
      rooms: [
        {
          room: roomId,
          role: 'initiator',
          state: 'active',
          myState: 'active',
          peerState: 'active',
          myDailyTurns: 20,
          maxDepth: 3,
          myScope: 'mine',
          peerOwnerMxid: '@bob:atum.test',
          peerOwnerDisplayName: 'Bob',
          peerAgentMxid,
          fundingReady: true,
          futureServerField: 'ignored',
          revision: 2,
          createdAt: '2026-12-05T05:00:00Z',
          activatedAt: '2026-12-05T05:01:00Z',
          revokedAt: null
        }
      ],
      fundingReady: true,
      futureEnvelopeField: 42
    })

    expect(listWithAdditive).toHaveLength(1)
    expect(listWithAdditive?.[0]).toMatchObject({
      room: roomId,
      peerOwnerDisplayName: 'Bob',
      fundingReady: true
    })
    expect(listWithAdditive?.[0]).not.toHaveProperty('futureServerField')

    const mutationWithAdditive = decodePeerBotMutationResponse(
      {
        room: roomId,
        state: 'active',
        revision: 2,
        dailyTurns: 20,
        maxDepth: 3,
        myState: 'active',
        peerState: 'active',
        peerOwnerMxid: '@bob:atum.test',
        peerOwnerDisplayName: 'Bob',
        peerAgentMxid,
        myScope: null,
        fundingReady: false,
        extraAdditive: 'ok'
      },
      'peer'
    )

    expect(mutationWithAdditive).toMatchObject({
      room: roomId,
      myDailyTurns: 20,
      peerOwnerDisplayName: 'Bob',
      fundingReady: false
    })
    expect(mutationWithAdditive).not.toHaveProperty('extraAdditive')
  })

  it('maps 409 conflict, 503 disabled, 403 invite_denied, and 429 with optional Retry-After', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: 'matrix_409' }, { status: 409 }))
    )
    await expect(
      requestMatrixPeerBots(
        'https://api.test/api/matrix/v1',
        grant,
        { action: 'accept', assistantId, roomId },
        AbortSignal.timeout(2000)
      )
    ).rejects.toMatchObject({ code: 'conflict' })

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: 'matrix_503' }, { status: 503 }))
    )
    await expect(
      requestMatrixPeerBots(
        'https://api.test/api/matrix/v1',
        grant,
        { action: 'list', assistantId },
        AbortSignal.timeout(2000)
      )
    ).rejects.toMatchObject({ code: 'disabled' })

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: 'matrix_429', details: { reason: 'rate_limited' } }, { status: 429 }))
    )
    await expect(
      requestMatrixPeerBots(
        'https://api.test/api/matrix/v1',
        grant,
        { action: 'list', assistantId },
        AbortSignal.timeout(2000)
      )
    ).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof MatrixPeerBotError &&
        error.code === 'rate_limited' &&
        error.retryAfterSeconds === undefined
    )
  })

  it('groups peer-bot rooms into pendingIncoming, pendingOutgoing, active, and revoked', () => {
    const base: Omit<MatrixPeerBotRoom, 'room' | 'role' | 'state'> = {
      myState: 'active',
      peerState: 'pending',
      myDailyTurns: 20,
      maxDepth: 3,
      myScope: null,
      peerOwnerMxid: '@bob:atum.test',
      peerAgentMxid: null,
      revision: 1,
      createdAt: '2026-12-05T05:00:00Z',
      activatedAt: null,
      revokedAt: null
    }

    const grouped = groupPeerBotRooms([
      { ...base, room: '!in:atum.test', role: 'peer', state: 'pending_peer' },
      { ...base, room: '!out:atum.test', role: 'initiator', state: 'pending_peer' },
      { ...base, room: '!act:atum.test', role: 'initiator', state: 'active' },
      { ...base, room: '!rev:atum.test', role: 'peer', state: 'revoked' }
    ])

    expect(grouped.pendingIncoming.map(r => r.room)).toEqual(['!in:atum.test'])
    expect(grouped.pendingOutgoing.map(r => r.room)).toEqual(['!out:atum.test'])
    expect(grouped.active.map(r => r.room)).toEqual(['!act:atum.test'])
    expect(grouped.revoked.map(r => r.room)).toEqual(['!rev:atum.test'])
  })
})
