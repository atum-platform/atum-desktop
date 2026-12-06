import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  decodeMatrixAgentAttributionResponse,
  filterEligibleAgentMxids,
  isQueryEligibleAgentMxid
} from '../../shared/matrix-agent-attribution'

import {
  MatrixAgentAttributionError,
  parseMatrixAgentAttributionRequest,
  requestMatrixAgentAttribution
} from './agent-attribution'

const grant = { accessToken: 'synthetic-native-bearer' }
const agentA = '@agent-0123456789abcdef0123:atum.test'
const agentB = '@agent-fedcba9876543210fedc:atum.test'
const remoteAgent = '@agent-0123456789abcdef0123:other.test'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('agent attribution shared pre-filter and transport', () => {
  it('filters strictly to same-homeserver @agent-<20hex>:<host> MXIDs', () => {
    expect(isQueryEligibleAgentMxid(agentA, 'atum.test')).toBe(true)
    expect(isQueryEligibleAgentMxid(remoteAgent, 'atum.test')).toBe(false)
    expect(isQueryEligibleAgentMxid('@alice:atum.test', 'atum.test')).toBe(false)
    expect(isQueryEligibleAgentMxid('@app-0123456789abcdef0123:atum.test', 'atum.test')).toBe(false)
    expect(isQueryEligibleAgentMxid('@agent-0123456789ABCDEF0123:atum.test', 'atum.test')).toBe(false)
    expect(isQueryEligibleAgentMxid('@agent-01234:atum.test', 'atum.test')).toBe(false)
    expect(isQueryEligibleAgentMxid(undefined, 'atum.test')).toBe(false)
    expect(isQueryEligibleAgentMxid(agentA, '')).toBe(false)

    expect(
      filterEligibleAgentMxids(
        [
          '@alice:atum.test',
          '@app-0123456789abcdef0123:atum.test',
          agentA,
          remoteAgent,
          agentA,
          agentB,
          undefined
        ],
        'atum.test'
      )
    ).toEqual([agentA, agentB])
  })

  it('rejects empty, >20, human, @app-*, malformed, and extra-key requests before network', () => {
    const twentyOne = Array.from(
      { length: 21 },
      (_, i) => `@agent-${i.toString(16).padStart(20, '0')}:atum.test`
    )

    for (const invalid of [
      null,
      {},
      { mxids: [] },
      { mxids: twentyOne },
      { mxids: ['@alice:atum.test'] },
      { mxids: ['@app-0123456789abcdef0123:atum.test'] },
      { mxids: [agentA, '@bob:atum.test'] },
      { mxids: [agentA], owner: 'extra' },
      { mxids: [`@agent-0123456789abcdef0123:${'a'.repeat(240)}.test`] }
    ]) {
      expect(() => parseMatrixAgentAttributionRequest(invalid)).toThrow('matrix_agent_attribution_invalid')
    }

    expect(parseMatrixAgentAttributionRequest({ mxids: [agentA, agentB, agentA] })).toEqual({
      mxids: [agentA, agentB]
    })
  })

  it('uses fixed URL, Bearer-only headers, credentials omit, redirect error, cache no-store, no query', async () => {
    const fetcher = vi.fn(async (_url: string, _init?: RequestInit) =>
      Response.json({
        agents: {
          [agentA]: {
            ownerMxid: '@alice:atum.test',
            ownerDisplayName: 'Alice',
            assistantDisplayName: 'Atum',
            kind: 'assistant'
          }
        }
      })
    )

    vi.stubGlobal('fetch', fetcher)

    const result = await requestMatrixAgentAttribution(
      'https://api.test/api/matrix/v1',
      grant,
      [agentA, agentB, agentA],
      AbortSignal.timeout(2000)
    )

    expect(result).toEqual({
      [agentA]: {
        ownerMxid: '@alice:atum.test',
        ownerDisplayName: 'Alice',
        assistantDisplayName: 'Atum',
        kind: 'assistant'
      }
    })
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher.mock.calls[0][0]).toBe('https://api.test/api/matrix/v1/agents/attribution')
    expect(fetcher.mock.calls[0][1]).toMatchObject({
      method: 'POST',
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      body: JSON.stringify({ mxids: [agentA, agentB] })
    })
    expect(fetcher.mock.calls[0][1]?.headers).toEqual({
      Authorization: 'Bearer synthetic-native-bearer',
      Accept: 'application/json',
      'Content-Type': 'application/json'
    })
  })

  it('allows valid zero-enumeration empty map on 200 and rejects unexpected keys or corrupted entries', () => {
    expect(decodeMatrixAgentAttributionResponse({ agents: {} }, [agentA])).toEqual({})

    for (const invalid of [
      {},
      { agents: [] },
      {
        agents: {
          [agentB]: {
            ownerMxid: '@bob:atum.test',
            ownerDisplayName: 'Bob',
            assistantDisplayName: 'Helper',
            kind: 'assistant'
          }
        }
      },
      {
        agents: {
          [agentA]: {
            ownerMxid: '@alice:atum.test',
            ownerDisplayName: '   ',
            assistantDisplayName: 'Atum',
            kind: 'assistant'
          }
        }
      },
      {
        agents: {
          [agentA]: {
            ownerMxid: 'not-a-mxid',
            ownerDisplayName: 'Alice',
            assistantDisplayName: 'Atum',
            kind: 'assistant'
          }
        }
      }
    ]) {
      expect(decodeMatrixAgentAttributionResponse(invalid, [agentA])).toBeNull()
    }
  })

  it('supports forward-compatible company-bot attribution (ownerMxid: null + ownerKind: organization), ignores extra keys, and downgrades unknown kind/ownerKind without failing the batch', () => {
    const agentC = '@agent-11111111111111111111:atum.test'
    const agentD = '@agent-22222222222222222222:atum.test'

    const decoded = decodeMatrixAgentAttributionResponse(
      {
        agents: {
          [agentA]: {
            ownerMxid: null,
            ownerKind: 'organization',
            ownerDisplayName: 'Acme Corp',
            assistantDisplayName: 'Acme Desk',
            kind: 'assistant',
            futureBadge: 'verified_org'
          },
          [agentB]: {
            ownerMxid: '@bob:atum.test',
            ownerDisplayName: 'Bob',
            assistantDisplayName: 'Future Bot',
            kind: 'future_agent_kind'
          },
          [agentC]: {
            ownerMxid: null,
            ownerKind: 'future_owner_kind',
            ownerDisplayName: 'Guild',
            assistantDisplayName: 'Guild Bot',
            kind: 'assistant'
          },
          [agentD]: {
            ownerDisplayName: 'NoMxid Org',
            assistantDisplayName: 'Org Bot',
            kind: 'assistant',
            ownerKind: 'organization'
          }
        },
        schemaVersion: 2
      },
      [agentA, agentB, agentC, agentD]
    )

    // Unknown kind / ownerKind entries are downgraded to unverified (omitted), while valid entries succeed
    expect(decoded).toEqual({
      [agentA]: {
        ownerMxid: null,
        ownerKind: 'organization',
        ownerDisplayName: 'Acme Corp',
        assistantDisplayName: 'Acme Desk',
        kind: 'assistant'
      },
      [agentD]: {
        ownerMxid: null,
        ownerKind: 'organization',
        ownerDisplayName: 'NoMxid Org',
        assistantDisplayName: 'Org Bot',
        kind: 'assistant'
      }
    })
  })

  it('maps 429 Retry-After and non-200 statuses to explicit errors (never empty {})', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: 'matrix_429', details: { reason: 'rate_limited' } }), {
            status: 429,
            headers: { 'Content-Type': 'application/json', 'Retry-After': '42' }
          })
      )
    )

    await expect(
      requestMatrixAgentAttribution('https://api.test/api/matrix/v1', grant, [agentA], AbortSignal.timeout(2000))
    ).rejects.toMatchObject({ code: 'rate_limited', retryAfterSeconds: 42 })

    for (const [status, expectedCode] of [
      [400, 'invalid'],
      [401, 'authentication'],
      [403, 'forbidden'],
      [503, 'unavailable'],
      [500, 'unavailable']
    ] as const) {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(JSON.stringify({ error: `matrix_${status}` }), { status }))
      )

      await expect(
        requestMatrixAgentAttribution('https://api.test/api/matrix/v1', grant, [agentA], AbortSignal.timeout(2000))
      ).rejects.toSatisfy(
        (error: unknown) => error instanceof MatrixAgentAttributionError && error.code === expectedCode
      )
    }
  })
})
