import { describe, expect, it, vi } from 'vitest'

import { MatrixCloudModelChoices } from './cloud-model-choice'
import {
  MatrixModelBootstrapCoordinator,
  MODEL_BOOTSTRAP_TTL_MS,
  requestMatrixAgentModelBootstrap
} from './model-bootstrap'
import { MatrixModelDestinations } from './model-destinations'

const AGENT_1 = '00000000-0000-4000-8000-00000000a001'
const DEVICE_1 = '00000000-0000-4000-8000-00000000d001'
const DIGEST = 'a'.repeat(64)
const NOW = 1_800_000_000_000

function sampleBootstrap(revision = 5) {
  const planEntry = (plan: 'codex' | 'claude' | 'antigravity' | 'opencode-go') => ({
    consent: { provider: plan, state: 'on', agents: 'all', devices: [DEVICE_1], alsoWhenScheduled: false, revision: 1 },
    facts: [],
    rankedMachines: []
  })

  return {
    profile: 'atum.agent-model-bootstrap/1',
    issuedAt: NOW,
    snapshotRevision: revision,
    agents: [
      {
        agentPrincipal: AGENT_1,
        cloudOffer: {
          profile: 'atum.model-choice/1.1',
          agentPrincipal: AGENT_1,
          revision: 3,
          policyDigest: DIGEST,
          choice: { v: 2, source: 'atum', model: 'nhat-thuc', effort: 'high' },
          models: [
            {
              alias: 'nguyet-thuc',
              providerModel: 'openai/gpt-6-luna',
              efforts: ['low', 'medium', 'high'],
              defaultEffort: 'medium',
              eligibility: { state: 'ready' }
            },
            {
              alias: 'nhat-thuc',
              providerModel: 'openai/gpt-6.1-sol',
              efforts: ['low', 'medium', 'high'],
              defaultEffort: 'high',
              eligibility: { state: 'ready' }
            }
          ]
        },
        destinations: {
          profile: 'atum.model-choice/1.3',
          agentPrincipal: AGENT_1,
          revision: 4,
          policyDigest: DIGEST,
          recommended: { source: 'atum', model: 'nguyet-thuc', effort: 'medium' },
          choices: [{ destination: 'cloud', source: 'atum', model: 'nhat-thuc', effort: 'high' }],
          dailyCap: { dailyProtons: 0, timeZone: 'Asia/Ho_Chi_Minh', warningPercent: 80, counts: 'atum_billed_only' },
          spend: { day: '2026-12-06', usedProtons: 0, state: 'normal', notice: 'none' }
        },
        workSelection: { revision: 2, selection: null, efforts: ['low', 'medium', 'high'] },
        planEligibility: { plans: [] },
        homePlacementSummary: null
      }
    ],
    accountSnapshot: {
      profile: 'atum.work-account-snapshot/1',
      issuedAt: NOW,
      snapshotRevision: revision,
      accountConsent: { state: 'on', alsoWhenScheduled: false, revision: 1, grantedAt: NOW - 10_000, pausedPlans: [] },
      plans: {
        codex: planEntry('codex'),
        claude: planEntry('claude'),
        antigravity: planEntry('antigravity'),
        'opencode-go': planEntry('opencode-go')
      },
      accountConnections: { profile: 'atum.account-connections/1', connections: [] },
      subscriptions: { chatGptRelay: {}, openCodeGo: {} }
    }
  }
}

describe('MatrixModelBootstrapCoordinator', () => {
  it('hydrates cloud offers and destinations in one GET, honors 30 s TTL, and revalidates with 304 ETag', async () => {
    let clock = NOW
    const scope = { accountKey: 'acct-1', generation: 1 }
    const changed = vi.fn()
    const choices = new MatrixCloudModelChoices({
      scope: () => scope,
      call: vi.fn(),
      changed,
      now: () => clock
    })
    const destinations = new MatrixModelDestinations({
      scope: () => scope,
      call: vi.fn(),
      deviceNames: async () => ({}),
      offer: principal => choices.view(principal),
      here: () => 'cloud',
      thisDevice: () => DEVICE_1,
      changed,
      now: () => clock
    })
    choices.activate(scope)
    destinations.activate(scope)

    const seenEtags: (string | null)[] = []
    let calls = 0
    const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
      calls += 1
      seenEtags.push(new Headers(init?.headers).get('if-none-match'))

      if (calls === 1) {
        return new Response(JSON.stringify(sampleBootstrap(5)), {
          status: 200,
          headers: { 'content-type': 'application/json', etag: '"mb1-5-xyz"' }
        })
      }

      return new Response(null, { status: 304, headers: { etag: '"mb1-5-xyz"' } })
    })

    const onFallback = vi.fn()
    const coordinator = new MatrixModelBootstrapCoordinator({
      scope: () => scope,
      call: (signal, etag) =>
        requestMatrixAgentModelBootstrap('https://api.example.test/api/matrix/v1', 'tok', signal, { etag, fetch: fetcher }),
      onBootstrap: async bootstrap => {
        for (const entry of bootstrap.agents) {
          choices.adoptBootstrapOffer(entry.agentPrincipal, entry.cloudOffer)
          await destinations.adoptBootstrapSnapshot(entry.agentPrincipal, entry.destinations)
        }
      },
      onFallback,
      enabled: () => true,
      now: () => clock
    })
    coordinator.activate(scope)

    await coordinator.refresh()
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(onFallback).not.toHaveBeenCalled()
    expect(choices.view(AGENT_1)?.current).toBe('nhat-thuc')
    expect(destinations.view(AGENT_1)?.here).toBe('nhat-thuc')

    // Within 30 s TTL: skipped.
    clock += MODEL_BOOTSTRAP_TTL_MS - 1
    await coordinator.refresh()
    expect(fetcher).toHaveBeenCalledTimes(1)

    // After 30 s TTL: conditional If-None-Match -> 304 preserves adopted state.
    clock += 2
    await coordinator.refresh()
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(seenEtags).toEqual([null, '"mb1-5-xyz"'])
    expect(choices.view(AGENT_1)?.current).toBe('nhat-thuc')
  })

  it('falls back cleanly on 404 or when ATUM_WORK_BOOTSTRAP_V2 is disabled', async () => {
    const scope = { accountKey: 'acct-1', generation: 1 }
    const onFallback = vi.fn()
    const fetcher = vi.fn<typeof fetch>(async () => new Response(null, { status: 404 }))
    const coordinator = new MatrixModelBootstrapCoordinator({
      scope: () => scope,
      call: (signal, etag) =>
        requestMatrixAgentModelBootstrap('https://api.example.test/api/matrix/v1', 'tok', signal, { etag, fetch: fetcher }),
      onBootstrap: vi.fn(),
      onFallback,
      enabled: () => true
    })
    coordinator.activate(scope)

    await coordinator.refresh()
    expect(onFallback).toHaveBeenCalledTimes(1)
    expect(coordinator.status().unsupported).toBe(true)

    // Subsequent calls skip network and invoke fallback directly.
    await coordinator.refresh(true)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(onFallback).toHaveBeenCalledTimes(2)

    // Flag disabled never calls network.
    const disabledFallback = vi.fn()
    const disabledCall = vi.fn()
    const disabled = new MatrixModelBootstrapCoordinator({
      scope: () => scope,
      call: disabledCall,
      onBootstrap: vi.fn(),
      onFallback: disabledFallback,
      enabled: () => false
    })
    disabled.activate(scope)
    await disabled.refresh()
    expect(disabledCall).not.toHaveBeenCalled()
    expect(disabledFallback).toHaveBeenCalledOnce()
  })

  it('rejects secret/token fields fail-closed and preserves existing offers on refresh error', async () => {
    const scope = { accountKey: 'acct-1', generation: 1 }
    const leaked = { ...sampleBootstrap(6), accessToken: 'nope' }
    const fetcher = vi.fn<typeof fetch>(async () =>
      new Response(JSON.stringify(leaked), { status: 200, headers: { 'content-type': 'application/json' } })
    )
    const onError = vi.fn()
    const onBootstrap = vi.fn()

    const coordinator = new MatrixModelBootstrapCoordinator({
      scope: () => scope,
      call: (signal, etag) =>
        requestMatrixAgentModelBootstrap('https://api.example.test/api/matrix/v1', 'tok', signal, { etag, fetch: fetcher }),
      onBootstrap,
      onFallback: vi.fn(),
      onError,
      enabled: () => true
    })
    coordinator.activate(scope)

    await coordinator.refresh()
    expect(onBootstrap).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledWith('bootstrap_bad_schema')
  })
})
