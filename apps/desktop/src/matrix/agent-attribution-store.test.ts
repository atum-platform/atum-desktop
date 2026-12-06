import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type {
  MatrixAgentAttributionBridge,
  MatrixAgentAttributionResult
} from '../../shared/matrix-agent-attribution'
import {
  matrixAssistantInviter,
  matrixBlockableInviter,
  matrixCandidateAssistantInviter
} from '../../shared/matrix-invitation'

import {
  $matrixAgentAttribution,
  AGENT_ATTRIBUTION_DEBOUNCE_MS,
  AGENT_ATTRIBUTION_VERIFIED_TTL_MS,
  bindMatrixAgentAttributionOwner,
  getMatrixAgentAttributionEntry,
  requestMatrixAgentAttributionLookup,
  resetMatrixAgentAttributionStoreForTest,
  retryMatrixAgentAttribution
} from './agent-attribution-store'
import { bindMatrixHandleOwnerFromSnapshot, resetMatrixHandlesForTest } from './person-handles'

const OWNER = { userId: '@alice:atum.test', deviceId: 'DEV_A' }
const OTHER_OWNER = { userId: '@bob:atum.test', deviceId: 'DEV_B' }
const AGENT_1 = '@agent-0123456789abcdef0123:atum.test'
const AGENT_2 = '@agent-fedcba9876543210fedc:atum.test'
const REMOTE_AGENT = '@agent-0123456789abcdef0123:evil.test'

describe('agent-attribution-store (MSG-SLICE-4 / MSG-SLICE-5)', () => {
  let now = 1_700_000_000_000

  beforeEach(() => {
    vi.useFakeTimers()
    now = 1_700_000_000_000
    resetMatrixHandlesForTest()
    resetMatrixAgentAttributionStoreForTest({ now: () => now })
  })

  afterEach(() => {
    resetMatrixAgentAttributionStoreForTest()
    resetMatrixHandlesForTest()
    vi.useRealTimers()
  })

  it('keeps matrixAssistantInviter/matrixBlockableInviter strict while matrixCandidateAssistantInviter flags friend bots for lookup', () => {
    const facts = {
      identity: OWNER,
      assistant: { userId: '@agent-aaaaaaaaaaaaaaaaaaaa:atum.test' } as never,
      agents: [],
      apps: undefined,
      appParticipants: [],
      officialAccounts: [{ userId: '@support:atum.test', label: 'Support' }] as never,
      founder: { userId: '@founder:atum.test' } as never
    }

    // Friend's bot is NOT own assistant, IS a candidate for attribution lookup, and REMAINS blockable (S8)
    expect(matrixAssistantInviter(facts, AGENT_1)).toBe(false)
    expect(matrixCandidateAssistantInviter(facts, AGENT_1)).toBe(true)
    expect(matrixBlockableInviter(facts, AGENT_1)).toBe(true)

    // Remote spoofed @agent-* is neither assistant nor candidate
    expect(matrixCandidateAssistantInviter(facts, REMOTE_AGENT)).toBe(false)

    // Own assistant remains non-blockable (S8)
    expect(matrixAssistantInviter(facts, '@agent-aaaaaaaaaaaaaaaaaaaa:atum.test')).toBe(true)
    expect(matrixBlockableInviter(facts, '@agent-aaaaaaaaaaaaaaaaaaaa:atum.test')).toBe(false)
  })

  it('pre-filters non-eligible MXIDs and chunks 25 eligible MXIDs into deduplicated batches of 20 + 5', async () => {
    const lookup = vi.fn<MatrixAgentAttributionBridge['lookup']>(async mxids => ({
      ok: true,
      agents: Object.fromEntries(
        mxids.slice(0, 1).map(mxid => [
          mxid,
          {
            ownerMxid: '@bob:atum.test',
            ownerDisplayName: 'Bob',
            assistantDisplayName: 'Atum',
            kind: 'assistant' as const
          }
        ])
      )
    }))

    bindMatrixAgentAttributionOwner(OWNER)

    const twentyFive = Array.from(
      { length: 25 },
      (_, index) => `@agent-${index.toString(16).padStart(20, '0')}:atum.test`
    )

    requestMatrixAgentAttributionLookup(
      [
        '@human:atum.test',
        '@app-0123456789abcdef0123:atum.test',
        REMOTE_AGENT,
        ...twentyFive,
        twentyFive[0],
        undefined
      ],
      { bridge: { lookup } }
    )

    // Immediate loading state for eligible MXIDs only
    expect(getMatrixAgentAttributionEntry(twentyFive[0])).toEqual({ status: 'loading' })
    expect(getMatrixAgentAttributionEntry('@human:atum.test')).toBeUndefined()
    expect(getMatrixAgentAttributionEntry(REMOTE_AGENT)).toBeUndefined()

    await vi.advanceTimersByTimeAsync(AGENT_ATTRIBUTION_DEBOUNCE_MS)

    expect(lookup).toHaveBeenCalledTimes(2)
    expect(lookup.mock.calls[0][0]).toHaveLength(20)
    expect(lookup.mock.calls[1][0]).toHaveLength(5)
    expect(lookup.mock.calls[0][1]).toEqual(OWNER)

    expect(getMatrixAgentAttributionEntry(twentyFive[0])).toMatchObject({
      status: 'verified',
      data: { ownerDisplayName: 'Bob', kind: 'assistant' }
    })
    expect(getMatrixAgentAttributionEntry(twentyFive[1])).toMatchObject({
      status: 'unverified'
    })
  })

  it('never caches 503/429/unavailable as unverified, respects 429 Retry-After, and recovers on explicit retry', async () => {
    const lookup = vi
      .fn<MatrixAgentAttributionBridge['lookup']>()
      .mockResolvedValueOnce({ ok: false, code: 'rate_limited', retryAfterSeconds: 30 })
      .mockResolvedValueOnce({
        ok: true,
        agents: {
          [AGENT_1]: {
            ownerMxid: '@bob:atum.test',
            ownerDisplayName: 'Bob',
            assistantDisplayName: 'Atum',
            kind: 'assistant'
          }
        }
      })

    bindMatrixAgentAttributionOwner(OWNER)
    requestMatrixAgentAttributionLookup([AGENT_1], { bridge: { lookup } })

    await vi.advanceTimersByTimeAsync(AGENT_ATTRIBUTION_DEBOUNCE_MS)

    expect(getMatrixAgentAttributionEntry(AGENT_1)).toMatchObject({
      status: 'error',
      code: 'rate_limited',
      retryAfterMs: 30_000
    })

    // Automatic lookup during error state does not hot-loop or overwrite with unverified
    requestMatrixAgentAttributionLookup([AGENT_1], { bridge: { lookup } })
    await vi.advanceTimersByTimeAsync(1_000)
    expect(lookup).toHaveBeenCalledTimes(1)

    // Explicit user retry clears error and resolves verified entry
    retryMatrixAgentAttribution(AGENT_1, { lookup })
    await vi.advanceTimersByTimeAsync(0)

    expect(lookup).toHaveBeenCalledTimes(2)
    expect(getMatrixAgentAttributionEntry(AGENT_1)).toMatchObject({
      status: 'verified',
      data: { ownerMxid: '@bob:atum.test', ownerDisplayName: 'Bob' }
    })
  })

  it('wipes entries synchronously on account switch or sign-out and discards late prior-generation responses', async () => {
    let resolveLookup!: (value: MatrixAgentAttributionResult) => void

    const lookup = vi.fn<MatrixAgentAttributionBridge['lookup']>(
      () =>
        new Promise<MatrixAgentAttributionResult>(resolve => {
          resolveLookup = resolve
        })
    )

    bindMatrixAgentAttributionOwner(OWNER)
    requestMatrixAgentAttributionLookup([AGENT_1, AGENT_2], { bridge: { lookup } })
    await vi.advanceTimersByTimeAsync(AGENT_ATTRIBUTION_DEBOUNCE_MS)
    expect(lookup).toHaveBeenCalledTimes(1)

    // Switch account before response lands
    bindMatrixAgentAttributionOwner(OTHER_OWNER)
    expect($matrixAgentAttribution.get().entries).toEqual({})

    resolveLookup({
      ok: true,
      agents: {
        [AGENT_1]: {
          ownerMxid: '@carol:atum.test',
          ownerDisplayName: 'Carol',
          assistantDisplayName: 'Atum',
          kind: 'assistant'
        }
      }
    })
    await Promise.resolve()
    await Promise.resolve()

    // Late response from Account A is discarded — Account B sees empty entries
    expect($matrixAgentAttribution.get().owner).toBe(OTHER_OWNER.userId)
    expect($matrixAgentAttribution.get().entries).toEqual({})

    // Also verifies handle-owner snapshot sign-out clears store synchronously
    bindMatrixHandleOwnerFromSnapshot({ identity: OTHER_OWNER, state: 'ready' })
    bindMatrixHandleOwnerFromSnapshot({ identity: null, state: 'signed_out' })
    expect($matrixAgentAttribution.get().owner).toBe('')
    expect($matrixAgentAttribution.get().entries).toEqual({})
  })

  it('expires verified attribution fail-closed on read once the 5-minute TTL elapses', async () => {
    const lookup = vi.fn<MatrixAgentAttributionBridge['lookup']>(async () => ({
      ok: true,
      agents: {
        [AGENT_1]: {
          ownerMxid: '@bob:atum.test',
          ownerDisplayName: 'Bob',
          assistantDisplayName: 'Atum',
          kind: 'assistant' as const
        }
      }
    }))

    bindMatrixAgentAttributionOwner(OWNER)
    requestMatrixAgentAttributionLookup([AGENT_1], { bridge: { lookup } })
    await vi.advanceTimersByTimeAsync(AGENT_ATTRIBUTION_DEBOUNCE_MS)

    const fresh = getMatrixAgentAttributionEntry(AGENT_1)
    expect(fresh).toMatchObject({
      status: 'verified',
      fetchedAt: now,
      expiresAt: now + AGENT_ATTRIBUTION_VERIFIED_TTL_MS
    })

    // 1 ms before expiry: still valid
    now += AGENT_ATTRIBUTION_VERIFIED_TTL_MS - 1
    expect(getMatrixAgentAttributionEntry(AGENT_1)?.status).toBe('verified')

    // At exact 5-minute TTL boundary: fail-closed (never returns stale verified entry)
    now += 1
    expect(getMatrixAgentAttributionEntry(AGENT_1)).toBeUndefined()
  })
})
