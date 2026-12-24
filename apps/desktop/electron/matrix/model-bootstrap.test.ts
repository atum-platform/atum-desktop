import { describe, expect, it, vi } from 'vitest'

import { AgentModelBootstrapSchema } from '../work/surface/plan-contract'
import { createOwnerRelay } from '../work/surface/relay'

import { MatrixAssistantCards, registerMatrixAssistantCardsIpc } from './assistant-card'
import { MatrixCloudModelChoices } from './cloud-model-choice'
import {
  MatrixModelBootstrapCoordinator,
  MODEL_BOOTSTRAP_ERROR_COOLDOWN_MS,
  MODEL_BOOTSTRAP_TTL_MS,
  requestMatrixAgentModelBootstrap
} from './model-bootstrap'
import { MatrixModelDestinations } from './model-destinations'

const AGENT_1 = '00000000-0000-4000-8000-00000000a001'
const AGENT_2 = '00000000-0000-4000-8000-00000000a002'
const AGENT_65 = '00000000-0000-4000-8000-00000000a065'
const AGENT_66 = '00000000-0000-4000-8000-00000000a066'
const DEVICE_1 = '00000000-0000-4000-8000-00000000d001'
const DIGEST = 'a'.repeat(64)
const NOW = 1_800_000_000_000

function sampleAgentEntry(
  agentPrincipal: string,
  overrides?: {
    cloudModel?: 'nguyet-thuc' | 'nhat-thuc'
    workSelection?: { revision: number; selection: { provider: 'atum-work'; plan: 'codex' | 'claude'; model: string } | null; efforts: ('low' | 'medium' | 'high')[] }
  }
) {
  const cloudModel = overrides?.cloudModel ?? 'nhat-thuc'

  return {
    agentPrincipal,
    cloudOffer: {
      profile: 'atum.model-choice/1.1',
      agentPrincipal,
      revision: 3,
      policyDigest: DIGEST,
      choice: { v: 2, source: 'atum', model: cloudModel, effort: 'high' },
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
      agentPrincipal,
      revision: 4,
      policyDigest: DIGEST,
      recommended: { source: 'atum', model: 'nguyet-thuc', effort: 'medium' },
      choices: [{ destination: 'cloud', source: 'atum', model: cloudModel, effort: 'high' }],
      dailyCap: { dailyProtons: 0, timeZone: 'Asia/Ho_Chi_Minh', warningPercent: 80, counts: 'atum_billed_only' },
      spend: { day: '2026-12-06', usedProtons: 0, state: 'normal', notice: 'none' }
    },
    workSelection: overrides?.workSelection ?? { revision: 2, selection: null, efforts: ['low', 'medium', 'high'] },
    planEligibility: { plans: [] },
    homePlacementSummary: null
  }
}

function sampleBootstrap(
  revision = 5,
  options?: { agents?: ReturnType<typeof sampleAgentEntry>[]; includeAccount?: boolean }
) {
  const planEntry = (plan: 'codex' | 'claude' | 'antigravity' | 'opencode-go') => ({
    consent: { provider: plan, state: 'on', agents: 'all', devices: [DEVICE_1], alsoWhenScheduled: false, revision: 1 },
    facts: plan === 'codex'
      ? [{
          deviceServiceId: DEVICE_1,
          provider: plan,
          status: 'connected' as const,
          observedAt: NOW - 10_000,
          displayName: 'MacBook Pro',
          liveness: 'online' as const,
          livenessSource: 'heartbeat' as const,
          lastHeartbeatAt: NOW - 5_000,
          models: [{ id: 'gpt-6.2-astra', displayName: 'GPT-6.2 Astra', efforts: ['low', 'medium', 'high'], defaultEffort: 'medium' }]
        }]
      : [],
    rankedMachines: []
  })

  return {
    profile: 'atum.agent-model-bootstrap/1',
    issuedAt: NOW,
    snapshotRevision: revision,
    agents: options?.agents ?? [sampleAgentEntry(AGENT_1)],
    ...(options?.includeAccount === false
      ? {}
      : {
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
        })
  }
}

describe('MatrixModelBootstrapCoordinator', () => {
  it('hydrates cloud offers and destinations in one GET, honors 30 s TTL, and revalidates with 304 ETag', async () => {
    let clock = NOW
    const scope = { accountKey: 'acct-1', generation: 1 }
    const publish = vi.fn()
    const choicesCall = vi.fn()
    const destinationsCall = vi.fn()
    const choices = new MatrixCloudModelChoices({
      scope: () => scope,
      call: choicesCall,
      changed: publish
    })
    const destinations = new MatrixModelDestinations({
      scope: () => scope,
      call: destinationsCall,
      deviceNames: async () => ({}),
      offer: principal => choices.view(principal),
      here: () => 'cloud',
      thisDevice: () => DEVICE_1,
      changed: publish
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

    const coordinator = new MatrixModelBootstrapCoordinator({
      scope: () => scope,
      call: (signal, etag, principals) =>
        requestMatrixAgentModelBootstrap('https://api.example.test/api/matrix/v1', 'tok', signal, {
          etag,
          includeAccount: !principals?.length,
          ...(principals?.length ? { principals } : {}),
          fetch: fetcher
        }),
      onBootstrap: async (bootstrap, meta) => {
        let dirty = false

        for (const entry of bootstrap.agents) {
          if (!meta.isCurrent()) {return}
          if (choices.adoptBootstrapOffer(entry.agentPrincipal, entry.cloudOffer, { notify: false })) {dirty = true}
          if (!meta.isCurrent()) {return}
          if (await destinations.adoptBootstrapSnapshot(entry.agentPrincipal, entry.destinations, { notify: false })) {dirty = true}
          if (!meta.isCurrent()) {return}
        }

        if (dirty && meta.isCurrent()) {publish()}
      },
      now: () => clock
    })
    coordinator.activate(scope)

    await coordinator.refresh()
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(choicesCall).not.toHaveBeenCalled()
    expect(destinationsCall).not.toHaveBeenCalled()
    expect(publish).toHaveBeenCalledTimes(1)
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

  it.each([404, 400, 405] as const)(
    'treats HTTP %i as a transient error (no permanent latch) and recovers cleanly on subsequent 200 without restart',
    async transientStatus => {
      let clock = NOW
      const scope = { accountKey: 'acct-1', generation: 1 }
      const onError = vi.fn()
      const onBootstrap = vi.fn()
      let step = 0

      const fetcher = vi.fn<typeof fetch>(async () => {
        step += 1

        if (step === 1 || step === 3) {
          return new Response(null, { status: transientStatus })
        }

        return new Response(JSON.stringify(sampleBootstrap(step === 2 ? 10 : 12)), {
          status: 200,
          headers: { 'content-type': 'application/json', etag: `"mb1-${step}"` }
        })
      })

      const coordinator = new MatrixModelBootstrapCoordinator({
        scope: () => scope,
        call: (signal, etag) =>
          requestMatrixAgentModelBootstrap('https://api.example.test/api/matrix/v1', 'tok', signal, { etag, fetch: fetcher }),
        onBootstrap,
        onError,
        now: () => clock
      })
      coordinator.activate(scope)

      // 1. Cold transient 404/400/405: returns explicit error, never latches unsupported.
      const coldError = await coordinator.readForRelay()
      expect(coldError).toEqual({ status: 'error', errorCode: `bootstrap_${transientStatus}` })
      expect(onError).toHaveBeenCalledWith(`bootstrap_${transientStatus}`)
      expect(coordinator.status().lastError).toBe(`bootstrap_${transientStatus}`)

      // 2. After error cooldown, next trigger retries and recovers cleanly on 200 without restart.
      clock += MODEL_BOOTSTRAP_ERROR_COOLDOWN_MS + 1
      const recovered = await coordinator.readForRelay()
      expect(recovered.status).toBe('ok')
      if (recovered.status === 'ok') {
        expect(recovered.bootstrap.snapshotRevision).toBe(10)
      }
      expect(coordinator.status().lastError).toBeUndefined()
      expect(onBootstrap).toHaveBeenCalledTimes(1)

      // 3. After TTL expiry, another transient 404/400/405 keeps last good snapshot as stale_cached.
      clock += MODEL_BOOTSTRAP_TTL_MS + 1
      const stale = await coordinator.readForRelay()
      expect(stale.status).toBe('stale_cached')
      if (stale.status === 'stale_cached') {
        expect(stale.errorCode).toBe(`bootstrap_${transientStatus}`)
        expect(stale.bootstrap.snapshotRevision).toBe(10)
      }

      // 4. After error cooldown, next trigger recovers again to 200.
      clock += MODEL_BOOTSTRAP_ERROR_COOLDOWN_MS + 1
      const recoveredAgain = await coordinator.readForRelay()
      expect(recoveredAgain.status).toBe('ok')
      if (recoveredAgain.status === 'ok') {
        expect(recoveredAgain.bootstrap.snapshotRevision).toBe(12)
      }
      expect(fetcher).toHaveBeenCalledTimes(4)
    }
  )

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
      onError
    })
    coordinator.activate(scope)

    await coordinator.refresh()
    expect(onBootstrap).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledWith('bootstrap_bad_schema', 'redacted:custom')
    expect(String(onError.mock.calls[0]?.[1] ?? '')).not.toContain('accessToken')
    expect(String(onError.mock.calls[0]?.[1] ?? '')).not.toContain('nope')
  })

  it('Astra (c): collapses 2N bootstrap adoptions for N agents into 1 single publish(state) while preserving single-agent writes and account-switch fences', async () => {
    let activeScope = { accountKey: 'acct-A', generation: 1 }
    const agents = [
      '00000000-0000-4000-8000-00000000a001',
      '00000000-0000-4000-8000-00000000a002',
      '00000000-0000-4000-8000-00000000a003',
      '00000000-0000-4000-8000-00000000a004',
      '00000000-0000-4000-8000-00000000a005'
    ]
    const publish = vi.fn()

    const writeOfferResponse = {
      ...sampleAgentEntry(agents[0]!, { cloudModel: 'nguyet-thuc' }).cloudOffer,
      revision: 4
    }
    const choices = new MatrixCloudModelChoices({
      scope: () => activeScope,
      call: vi.fn(async () => ({ status: 200, value: writeOfferResponse })),
      changed: publish
    })
    const destinations = new MatrixModelDestinations({
      scope: () => activeScope,
      call: vi.fn(),
      deviceNames: async () => ({}),
      offer: principal => choices.view(principal),
      here: () => 'cloud',
      thisDevice: () => DEVICE_1,
      changed: publish
    })
    choices.activate(activeScope)
    destinations.activate(activeScope)

    const payload = sampleBootstrap(20, { agents: agents.map(id => sampleAgentEntry(id)) })
    const fetcher = vi.fn<typeof fetch>(async () =>
      new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } })
    )

    const coordinator = new MatrixModelBootstrapCoordinator({
      scope: () => activeScope,
      call: (signal, etag) =>
        requestMatrixAgentModelBootstrap('https://api.example.test/api/matrix/v1', 'tok-A', signal, { etag, fetch: fetcher }),
      onBootstrap: async (bootstrap, meta) => {
        if (!meta.isCurrent()) {return}
        let dirty = false

        for (const entry of bootstrap.agents) {
          if (!meta.isCurrent()) {return}
          if (choices.adoptBootstrapOffer(entry.agentPrincipal, entry.cloudOffer, { notify: false })) {dirty = true}
          if (!meta.isCurrent()) {return}
          if (await destinations.adoptBootstrapSnapshot(entry.agentPrincipal, entry.destinations, { notify: false })) {dirty = true}
          if (!meta.isCurrent()) {return}
        }

        if (dirty && meta.isCurrent()) {publish()}
      }
    })
    coordinator.activate(activeScope)

    // One bootstrap batch with N = 5 agents adopts 5 offers + 5 destination snapshots with EXACTLY 1 publish (not 2N = 10).
    await coordinator.refresh()
    expect(publish).toHaveBeenCalledTimes(1)
    for (const id of agents) {
      expect(choices.view(id)?.current).toBe('nhat-thuc')
      expect(destinations.view(id)?.here).toBe('nhat-thuc')
    }

    // Ordinary single-agent write still triggers publish immediately.
    expect(await choices.write(agents[0]!, 'nguyet-thuc')).toBe(true)
    expect(publish).toHaveBeenCalledTimes(2)
    expect(choices.view(agents[0]!)?.current).toBe('nguyet-thuc')

    // Account switch immediately revokes all cached entries.
    activeScope = { accountKey: 'acct-B', generation: 2 }
    choices.activate(activeScope)
    destinations.activate(activeScope)
    coordinator.activate(activeScope)
    for (const id of agents) {
      expect(choices.view(id)).toBeUndefined()
      expect(destinations.view(id)).toBeUndefined()
    }
  })

  it('P1-1: aborts cross-account adoption mid-flight across await boundaries on account switch', async () => {
    let activeScope = { accountKey: 'acct-A', generation: 1 }
    const adopted: string[] = []
    const published: number[] = []
    let releaseAdopt!: () => void
    const adoptGate = new Promise<void>(resolve => { releaseAdopt = resolve })

    const payload = sampleBootstrap(9, { agents: [sampleAgentEntry(AGENT_1), sampleAgentEntry(AGENT_2)] })

    const fetcher = vi.fn<typeof fetch>(async () =>
      new Response(JSON.stringify(payload), { status: 200, headers: { 'content-type': 'application/json' } })
    )

    const coordinator = new MatrixModelBootstrapCoordinator({
      scope: () => activeScope,
      call: (signal, etag) =>
        requestMatrixAgentModelBootstrap('https://api.example.test/api/matrix/v1', 'tok-A', signal, { etag, fetch: fetcher }),
      onBootstrap: async (bootstrap, meta) => {
        for (const entry of bootstrap.agents) {
          if (!meta.isCurrent()) {return}
          adopted.push(entry.agentPrincipal)
          await adoptGate
          if (!meta.isCurrent()) {return}
        }
        if (meta.isCurrent()) {
          published.push(bootstrap.snapshotRevision)
        }
      }
    })
    coordinator.activate(activeScope)

    const running = coordinator.refresh()
    await vi.waitFor(() => expect(adopted).toEqual([AGENT_1]))

    // Switch account mid-flight while awaiting the first destination adoption!
    activeScope = { accountKey: 'acct-B', generation: 2 }
    coordinator.activate(activeScope)
    releaseAdopt()
    await running

    // Second agent from acct-A is NEVER adopted, and no publish / IPC bootstrapUpdated lands in acct-B.
    expect(adopted).toEqual([AGENT_1])
    expect(published).toEqual([])
  })

  it('P1-7: cold picker makes exactly 1 bootstrap GET (0 per-agent GETs) and deduplicates concurrent Main + Work reads', async () => {
    const scope = { accountKey: 'acct-1', generation: 1 }
    let resolveFetch!: (response: Response) => void
    const urls: string[] = []
    const fetcher = vi.fn<typeof fetch>(input => {
      urls.push(String(input))

      return new Promise<Response>(resolve => { resolveFetch = resolve })
    })
    const choicesCall = vi.fn()
    const destinationsCall = vi.fn()
    const choices = new MatrixCloudModelChoices({ scope: () => scope, call: choicesCall, changed: vi.fn() })
    const destinations = new MatrixModelDestinations({
      scope: () => scope,
      call: destinationsCall,
      deviceNames: async () => ({}),
      offer: principal => choices.view(principal),
      here: () => 'cloud',
      thisDevice: () => DEVICE_1,
      changed: vi.fn()
    })
    choices.activate(scope)
    destinations.activate(scope)

    const coordinator = new MatrixModelBootstrapCoordinator({
      scope: () => scope,
      call: (signal, etag, principals) =>
        requestMatrixAgentModelBootstrap('https://api.example.test/api/matrix/v1', 'tok-1', signal, {
          etag,
          includeAccount: !principals?.length,
          ...(principals?.length ? { principals } : {}),
          fetch: fetcher
        }),
      onBootstrap: async (bootstrap, meta) => {
        for (const entry of bootstrap.agents) {
          if (!meta.isCurrent()) {return}
          choices.adoptBootstrapOffer(entry.agentPrincipal, entry.cloudOffer, { notify: false })
          await destinations.adoptBootstrapSnapshot(entry.agentPrincipal, entry.destinations, { notify: false })
        }
      },
      now: () => NOW
    })
    coordinator.activate(scope)

    const relay = createOwnerRelay(
      async () => ({ published: true, plans: { codex: { state: 'connected' } } }),
      () => ({ endpoint: 'https://api.example.test/api/matrix/v1/device-services', bearer: async () => 'tok-1', fetch: fetcher }),
      () => NOW,
      undefined,
      () => DEVICE_1,
      {
        accountEpoch: () => `${scope.accountKey}:${scope.generation}`,
        sharedBootstrap: principal => coordinator.readForRelay(false, principal),
        onInvalidate: () => coordinator.invalidate()
      }
    )

    // Launch Main refresh and cold picker reads for multiple agents at different surface revisions concurrently.
    const mainPromise = coordinator.refresh()
    const workRev0 = relay.readPlans(AGENT_1, 0)
    const workRev1 = relay.readPlans(AGENT_1, 1)
    const workRev2 = relay.readPlans(AGENT_2, 2)

    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1))
    resolveFetch(new Response(JSON.stringify(sampleBootstrap(12, {
      agents: [sampleAgentEntry(AGENT_1), sampleAgentEntry(AGENT_2)]
    })), {
      status: 200,
      headers: { 'content-type': 'application/json', etag: '"mb1-12-shared"' }
    }))

    const [, p0, p1, p2] = await Promise.all([mainPromise, workRev0, workRev1, workRev2])
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(urls).toEqual(['https://api.example.test/api/matrix/v1/agents/model-bootstrap?includeAccount=1'])
    expect(choicesCall).not.toHaveBeenCalled()
    expect(destinationsCall).not.toHaveBeenCalled()
    expect(p0?.status).toBe('ok')
    expect(p1?.status).toBe('ok')
    expect(p2?.status).toBe('ok')

    // Subsequent Work read at another surface revision still reuses Main's cached snapshot with 0 extra GETs.
    const p3 = await relay.readPlans(AGENT_1, 9)
    expect(p3?.status).toBe('ok')
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('Astra (a): covers >64-agent principals via targeted ?principals= bootstrap without per-agent legacy fan-out', async () => {
    let clock = NOW
    let activeScope = { accountKey: 'acct-1', generation: 1 }
    const publish = vi.fn()
    const urls: string[] = []
    const choices = new MatrixCloudModelChoices({ scope: () => activeScope, call: vi.fn(), changed: publish })
    const destinations = new MatrixModelDestinations({
      scope: () => activeScope,
      call: vi.fn(),
      deviceNames: async () => ({}),
      offer: principal => choices.view(principal),
      here: () => 'cloud',
      thisDevice: () => DEVICE_1,
      changed: publish
    })
    choices.activate(activeScope)
    destinations.activate(activeScope)

    const selection65 = { provider: 'atum-work' as const, plan: 'codex' as const, model: 'gpt-6.2-astra' }
    const fetcher = vi.fn<typeof fetch>(async input => {
      const url = String(input)
      urls.push(url)
      const parsed = new URL(url)
      const principals = parsed.searchParams.get('principals')

      if (!principals) {
        // Unfiltered 64-agent page: contains AGENT_1, omits AGENT_65 and AGENT_66.
        return new Response(JSON.stringify(sampleBootstrap(30, { agents: [sampleAgentEntry(AGENT_1)] })), {
          status: 200,
          headers: { 'content-type': 'application/json', etag: '"mb1-30"' }
        })
      }

      if (principals === AGENT_65) {
        return new Response(JSON.stringify(sampleBootstrap(30, {
          includeAccount: false,
          agents: [sampleAgentEntry(AGENT_65, {
            cloudModel: 'nguyet-thuc',
            workSelection: { revision: 9, selection: selection65, efforts: ['low', 'medium', 'high'] }
          })]
        })), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      }

      if (principals === AGENT_66) {
        return new Response(JSON.stringify(sampleBootstrap(30, {
          includeAccount: false,
          agents: [sampleAgentEntry(AGENT_66, { cloudModel: 'nhat-thuc' })]
        })), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      }

      return new Response(null, { status: 404 })
    })

    const coordinator = new MatrixModelBootstrapCoordinator({
      scope: () => activeScope,
      call: (signal, etag, principals) =>
        requestMatrixAgentModelBootstrap('https://api.example.test/api/matrix/v1', 'tok-1', signal, {
          etag,
          includeAccount: !principals?.length,
          ...(principals?.length ? { principals } : {}),
          fetch: fetcher
        }),
      onBootstrap: async (bootstrap, meta) => {
        let dirty = false

        for (const entry of bootstrap.agents) {
          if (!meta.isCurrent()) {return}
          if (choices.adoptBootstrapOffer(entry.agentPrincipal, entry.cloudOffer, { notify: false })) {dirty = true}
          if (!meta.isCurrent()) {return}
          if (await destinations.adoptBootstrapSnapshot(entry.agentPrincipal, entry.destinations, { notify: false })) {dirty = true}
          if (!meta.isCurrent()) {return}
        }

        if (dirty && meta.isCurrent()) {publish()}
      },
      now: () => clock
    })
    coordinator.activate(activeScope)

    const relay = createOwnerRelay(
      async () => ({ published: true, plans: { codex: { state: 'connected' } } }),
      () => ({ endpoint: 'https://api.example.test/api/matrix/v1/device-services', bearer: async () => 'tok-1', fetch: fetcher }),
      () => clock,
      undefined,
      () => DEVICE_1,
      {
        accountEpoch: () => `${activeScope.accountKey}:${activeScope.generation}`,
        sharedBootstrap: principal => coordinator.readForRelay(false, principal),
        onInvalidate: () => coordinator.invalidate()
      }
    )

    // Initial unfiltered bootstrap hydrates AGENT_1.
    await coordinator.refresh()
    expect(urls).toEqual(['https://api.example.test/api/matrix/v1/agents/model-bootstrap?includeAccount=1'])

    // refreshAgent for an agent already in the 64-agent page issues 0 extra GETs.
    await coordinator.refreshAgent(AGENT_1)
    expect(urls).toHaveLength(1)

    // Relay read for >64th agent (AGENT_65) issues 1 targeted ?principals= GET, reuses accountSnapshot, and hydrates offers/destinations.
    const plans65 = await relay.readPlans(AGENT_65)
    expect(plans65?.status).toBe('ok')
    expect(plans65?.selection).toEqual({ ...selection65, revision: 9 })
    expect(plans65?.machines?.codex?.[0]).toMatchObject({ id: DEVICE_1, online: true })
    expect(choices.view(AGENT_65)?.current).toBe('nguyet-thuc')
    expect(destinations.view(AGENT_65)?.here).toBe('nguyet-thuc')
    expect(urls).toEqual([
      'https://api.example.test/api/matrix/v1/agents/model-bootstrap?includeAccount=1',
      `https://api.example.test/api/matrix/v1/agents/model-bootstrap?includeAccount=0&principals=${AGENT_65}`
    ])

    // Cached targeted lookup within TTL issues 0 extra GETs.
    await relay.readPlans(AGENT_65)
    await coordinator.refreshAgent(AGENT_65)
    expect(urls).toHaveLength(2)

    // Direct refreshAgent for another >64th agent (AGENT_66) hydrates via targeted bootstrap.
    await coordinator.refreshAgent(AGENT_66)
    expect(choices.view(AGENT_66)?.current).toBe('nhat-thuc')
    expect(urls).toHaveLength(3)
    expect(urls[2]).toBe(`https://api.example.test/api/matrix/v1/agents/model-bootstrap?includeAccount=0&principals=${AGENT_66}`)

    // Account switch drops targeted cache cleanly.
    activeScope = { accountKey: 'acct-2', generation: 2 }
    choices.activate(activeScope)
    destinations.activate(activeScope)
    coordinator.activate(activeScope)
    expect(choices.view(AGENT_65)).toBeUndefined()
  })

  it('R2 P1-7: invalidation mid-flight neither runs Main adoption for the stale snapshot nor returns stale snapshot as ok to Work', async () => {
    const scope = { accountKey: 'acct-1', generation: 1 }
    let fetchCount = 0
    let releaseSecondFetch!: (response: Response) => void
    let releaseAdoptGate!: () => void
    const adoptGate = new Promise<void>(resolve => { releaseAdoptGate = resolve })
    const adoptedRevisions: number[] = []
    const finalizedRevisions: number[] = []

    const fetcher = vi.fn<typeof fetch>(async () => {
      fetchCount += 1

      if (fetchCount === 1) {
        return new Response(JSON.stringify(sampleBootstrap(10)), {
          status: 200,
          headers: { 'content-type': 'application/json', etag: '"mb1-10"' }
        })
      }

      if (fetchCount === 2) {
        return new Promise<Response>(resolve => { releaseSecondFetch = resolve })
      }

      return new Response(JSON.stringify(sampleBootstrap(12)), {
        status: 200,
        headers: { 'content-type': 'application/json', etag: '"mb1-12"' }
      })
    })

    const coordinator = new MatrixModelBootstrapCoordinator({
      scope: () => scope,
      call: (signal, etag) =>
        requestMatrixAgentModelBootstrap('https://api.example.test/api/matrix/v1', 'tok-1', signal, { etag, fetch: fetcher }),
      onBootstrap: async (bootstrap, meta) => {
        if (!meta.isCurrent()) {return}
        adoptedRevisions.push(bootstrap.snapshotRevision)

        if (bootstrap.snapshotRevision === 10) {
          await adoptGate
        }

        if (!meta.isCurrent()) {return}
        finalizedRevisions.push(bootstrap.snapshotRevision)
      },
      now: () => NOW
    })
    coordinator.activate(scope)

    // Case A: Invalidation fires while Main's onBootstrap is awaiting destination adoption ->
    // `meta.isCurrent()` flips false so stale rev 10 NEVER finalizes!
    const initialRefresh = coordinator.refresh()
    await vi.waitFor(() => expect(adoptedRevisions).toEqual([10]))
    coordinator.invalidate()
    releaseAdoptGate()
    await initialRefresh
    expect(finalizedRevisions).toEqual([])

    // Case B: Invalidation fires mid-flight while `readForRelay()` is awaiting GET #2 (stale rev 11) ->
    // Main NEVER adopts rev 11 AND `readForRelay()` re-fetches GET #3 and returns fresh rev 12 (never stale rev 10/11)!
    const relayRead = coordinator.readForRelay()
    await vi.waitFor(() => expect(fetchCount).toBe(2))

    coordinator.invalidate()
    releaseSecondFetch(new Response(JSON.stringify(sampleBootstrap(11)), {
      status: 200,
      headers: { 'content-type': 'application/json', etag: '"mb1-11-stale"' }
    }))

    const outcome = await relayRead
    expect(outcome.status).toBe('ok')
    if (outcome.status === 'ok') {
      expect(outcome.bootstrap.snapshotRevision).toBe(12)
    }
    expect(adoptedRevisions).not.toContain(11)
    expect(finalizedRevisions).toEqual([12])
  })

  it('Sol R1 P1-1: interrupted 2-agent adoption batch followed by invalidate + 304 completes adoption for both agents and fires publish', async () => {
    let clock = NOW
    const scope = { accountKey: 'acct-1', generation: 1 }
    const publish = vi.fn()
    let releaseFirstAdopt!: () => void
    const firstAdoptGate = new Promise<void>(resolve => { releaseFirstAdopt = resolve })
    let deviceNameReads = 0

    const choices = new MatrixCloudModelChoices({
      scope: () => scope,
      call: vi.fn(),
      changed: publish
    })
    const destinations = new MatrixModelDestinations({
      scope: () => scope,
      call: vi.fn(),
      deviceNames: async () => {
        deviceNameReads += 1

        if (deviceNameReads === 1) {
          await firstAdoptGate
        }

        return {}
      },
      offer: principal => choices.view(principal),
      here: () => 'cloud',
      thisDevice: () => DEVICE_1,
      changed: publish
    })
    choices.activate(scope)
    destinations.activate(scope)

    const seenEtags: (string | null)[] = []
    let fetchCount = 0
    const payload = sampleBootstrap(15, {
      agents: [
        sampleAgentEntry(AGENT_1, { cloudModel: 'nhat-thuc' }),
        sampleAgentEntry(AGENT_2, { cloudModel: 'nguyet-thuc' })
      ]
    })
    const fetcher = vi.fn<typeof fetch>(async (_input, init) => {
      fetchCount += 1
      seenEtags.push(new Headers(init?.headers).get('if-none-match'))

      if (fetchCount === 1) {
        return new Response(JSON.stringify(payload), {
          status: 200,
          headers: { 'content-type': 'application/json', etag: '"mb1-15-p11"' }
        })
      }

      return new Response(null, { status: 304, headers: { etag: '"mb1-15-p11"' } })
    })

    const onBootstrap = vi.fn(async (bootstrap: ReturnType<typeof sampleBootstrap>, meta: { isCurrent(): boolean }) => {
      if (!meta.isCurrent()) {return}
      let dirty = false

      for (const entry of bootstrap.agents) {
        if (!meta.isCurrent()) {return}
        if (choices.adoptBootstrapOffer(entry.agentPrincipal, entry.cloudOffer, { notify: false })) {dirty = true}
        if (!meta.isCurrent()) {return}
        if (await destinations.adoptBootstrapSnapshot(entry.agentPrincipal, entry.destinations, { notify: false })) {dirty = true}
        if (!meta.isCurrent()) {return}
      }

      if (dirty && meta.isCurrent()) {publish()}
    })

    const coordinator = new MatrixModelBootstrapCoordinator({
      scope: () => scope,
      call: (signal, etag) =>
        requestMatrixAgentModelBootstrap('https://api.example.test/api/matrix/v1', 'tok-1', signal, { etag, fetch: fetcher }),
      onBootstrap: (bootstrap, meta) => onBootstrap(bootstrap as ReturnType<typeof sampleBootstrap>, meta),
      now: () => clock
    })
    coordinator.activate(scope)

    // 1. Start initial 2-agent bootstrap; pause while adopting AGENT_1 destinations.
    const first = coordinator.refresh()
    await vi.waitFor(() => expect(deviceNameReads).toBe(1))

    // Invalidate mid-adoption (e.g. wake or concurrent write), then let AGENT_1's await settle.
    coordinator.invalidate()
    releaseFirstAdopt()
    await first

    // AGENT_1 was partially adopted, AGENT_2 is still unadopted, and publish never fired.
    expect(choices.view(AGENT_1)?.current).toBe('nhat-thuc')
    expect(choices.view(AGENT_2)).toBeUndefined()
    expect(destinations.view(AGENT_2)).toBeUndefined()
    expect(publish).toHaveBeenCalledTimes(0)

    // 2. Next refresh receives 304 Not Modified for the same ETag: MUST finish adopting AGENT_2 and publish!
    await coordinator.refresh()
    expect(fetchCount).toBe(2)
    expect(seenEtags).toEqual([null, '"mb1-15-p11"'])
    expect(choices.view(AGENT_1)?.current).toBe('nhat-thuc')
    expect(destinations.view(AGENT_1)?.here).toBe('nhat-thuc')
    expect(choices.view(AGENT_2)?.current).toBe('nguyet-thuc')
    expect(destinations.view(AGENT_2)?.here).toBe('nguyet-thuc')
    expect(publish).toHaveBeenCalledTimes(1)

    // Coordinator now reports ok and a subsequent 304 after TTL does not redundantly re-adopt.
    const relay = await coordinator.readForRelay()
    expect(relay.status).toBe('ok')
    clock += MODEL_BOOTSTRAP_TTL_MS + 1
    await coordinator.refresh()
    expect(fetchCount).toBe(3)
    expect(onBootstrap).toHaveBeenCalledTimes(2)
    expect(publish).toHaveBeenCalledTimes(1)
  })

  it('Sol R1 P1-3: opening a 65th (out-of-page) agent card via matrix:assistants:read while an in-page room stays selected hydrates offer, destinations, and publishes', async () => {
    const scope = { accountKey: 'acct-1', generation: 1 }
    const publish = vi.fn()
    const choicesCall = vi.fn()
    const destinationsCall = vi.fn()
    const urls: string[] = []

    const choices = new MatrixCloudModelChoices({ scope: () => scope, call: choicesCall, changed: publish })
    const destinations = new MatrixModelDestinations({
      scope: () => scope,
      call: destinationsCall,
      deviceNames: async () => ({}),
      offer: principal => choices.view(principal),
      here: () => 'cloud',
      thisDevice: () => DEVICE_1,
      changed: publish
    })
    choices.activate(scope)
    destinations.activate(scope)

    const fetcher = vi.fn<typeof fetch>(async input => {
      const url = String(input)
      urls.push(url)
      const principals = new URL(url).searchParams.get('principals')

      if (!principals) {
        return new Response(JSON.stringify(sampleBootstrap(40, { agents: [sampleAgentEntry(AGENT_1)] })), {
          status: 200,
          headers: { 'content-type': 'application/json', etag: '"mb1-40"' }
        })
      }

      if (principals === AGENT_65) {
        return new Response(JSON.stringify(sampleBootstrap(40, {
          includeAccount: false,
          agents: [sampleAgentEntry(AGENT_65, { cloudModel: 'nguyet-thuc' })]
        })), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      }

      return new Response(null, { status: 404 })
    })

    const coordinator = new MatrixModelBootstrapCoordinator({
      scope: () => scope,
      call: (signal, etag, principals) =>
        requestMatrixAgentModelBootstrap('https://api.example.test/api/matrix/v1', 'tok-1', signal, {
          etag,
          includeAccount: !principals?.length,
          ...(principals?.length ? { principals } : {}),
          fetch: fetcher
        }),
      onBootstrap: async (bootstrap, meta) => {
        if (!meta.isCurrent()) {return}
        let dirty = false

        for (const entry of bootstrap.agents) {
          if (!meta.isCurrent()) {return}
          if (choices.adoptBootstrapOffer(entry.agentPrincipal, entry.cloudOffer, { notify: false })) {dirty = true}
          if (!meta.isCurrent()) {return}
          if (await destinations.adoptBootstrapSnapshot(entry.agentPrincipal, entry.destinations, { notify: false })) {dirty = true}
          if (!meta.isCurrent()) {return}
        }

        if (dirty && meta.isCurrent()) {publish()}
      },
      now: () => NOW
    })
    coordinator.activate(scope)

    // Initial unfiltered bootstrap hydrates in-page AGENT_1 (which stays the selected chat).
    await coordinator.refresh()
    expect(publish).toHaveBeenCalledTimes(1)
    expect(destinations.view(AGENT_65)).toBeUndefined()
    expect(choices.view(AGENT_65)).toBeUndefined()

    // Wire real MatrixAssistantCards + IPC registration with main.ts's `opened` hook.
    const handlers = new Map<string, (event: unknown, arg: unknown) => Promise<unknown>>()
    const cards = new MatrixAssistantCards({
      agents: () => [
        { principal: AGENT_1, assistantId: 'asst_1', isDefault: true, name: 'Atum' },
        { principal: AGENT_65, assistantId: 'asst_65', isDefault: false, name: 'Agent 65' }
      ],
      opened: principal => {
        void coordinator.refreshAgent(principal)
      },
      read: async assistantId => ({
        assistant: {
          id: assistantId,
          principal: assistantId === 'asst_65' ? AGENT_65 : AGENT_1,
          identityId: assistantId,
          displayName: assistantId === 'asst_65' ? 'Agent 65' : 'Atum',
          avatar: null,
          avatarUrl: null,
          isDefault: assistantId !== 'asst_65',
          lifecycleRevision: 1,
          status: 'active',
          identityRevision: 1,
          definitionRevision: 1
        },
        definition: { schemaVersion: 1, soul: '# Agent 65', modelAlias: 'nguyet-thuc', reasoning: null, skills: [] },
        definitionRevision: 1,
        identityRevision: 1
      }),
      write: vi.fn(),
      avatar: vi.fn()
    })
    registerMatrixAssistantCardsIpc(
      { handle: (channel, fn) => { handlers.set(channel, fn as (event: unknown, arg: unknown) => Promise<unknown>) } },
      cards,
      () => {}
    )

    // Opening in-page AGENT_1's card issues 0 extra HTTP GETs.
    const card1 = await handlers.get('matrix:assistants:read')!({}, AGENT_1)
    expect(card1).toMatchObject({ ok: true })
    expect(urls).toHaveLength(1)

    // Opening out-of-page AGENT_65's card directly from roster while AGENT_1 remains selected
    // triggers one targeted ?includeAccount=0&principals=<AGENT_65> GET, hydrates both offer & destinations, and publishes!
    const card65 = await handlers.get('matrix:assistants:read')!({}, AGENT_65)
    expect(card65).toMatchObject({ ok: true })
    await vi.waitFor(() => {
      expect(destinations.view(AGENT_65)?.here).toBe('nguyet-thuc')
      expect(choices.view(AGENT_65)?.current).toBe('nguyet-thuc')
    })
    expect(publish).toHaveBeenCalledTimes(2)
    expect(urls).toEqual([
      'https://api.example.test/api/matrix/v1/agents/model-bootstrap?includeAccount=1',
      `https://api.example.test/api/matrix/v1/agents/model-bootstrap?includeAccount=0&principals=${AGENT_65}`
    ])
    expect(choicesCall).not.toHaveBeenCalled()
    expect(destinationsCall).not.toHaveBeenCalled()
  })

  it('parses full Platform-shaped payload with UUID-string rankedMachines & planEligibility.machines, non-v4 UUIDs, heartbeat liveness, and non-ASCII model names; still rejects forbidden fields', async () => {
    const NON_V4_AGENT = '11a1b2c3-d4e5-0f10-1a2b-3c4d5e6f7a00'
    const MAC_1 = '11a1b2c3-d4e5-0f10-1a2b-3c4d5e6f7a01'
    const MAC_2 = '22b2c3d4-e5f6-0a20-2b3c-4d5e6f7a8b02'

    const codexModel = {
      id: 'gpt-6.2-astra',
      displayName: 'GPT-6.2 Astra — Tiếng Việt (Preview)',
      efforts: ['low', 'medium', 'high'] as const,
      defaultEffort: 'medium' as const
    }

    const claudeModel = {
      id: 'claude-opus-5-5',
      displayName: 'Claude Opus 5.5 • Bản chuẩn',
      efforts: ['low', 'high', 'max'] as const,
      defaultEffort: 'high' as const
    }

    const antigravityModel = {
      id: 'gemini-3-pro',
      displayName: 'Gemini 3 Pro — 日本語対応',
      efforts: ['medium', 'high'] as const,
      defaultEffort: 'high' as const
    }

    const opencodeModel = {
      id: 'deepseek-v4.1-flash',
      displayName: 'DeepSeek v4.1 Flash — Rápido',
      efforts: ['low', 'medium'] as const,
      defaultEffort: 'medium' as const
    }

    const realisticPayload = {
      profile: 'atum.agent-model-bootstrap/1' as const,
      issuedAt: NOW,
      snapshotRevision: 42,
      agents: [
        {
          ...sampleAgentEntry(NON_V4_AGENT, {
            workSelection: {
              revision: 7,
              selection: { provider: 'atum-work', plan: 'codex', model: codexModel.id },
              efforts: ['low', 'medium', 'high']
            }
          }),
          planEligibility: {
            plans: [
              { plan: 'codex' as const, status: 'selectable' as const, models: [codexModel], machines: [MAC_1, MAC_2] },
              { plan: 'claude' as const, status: 'selectable' as const, models: [claudeModel], machines: [MAC_1, MAC_2] },
              { plan: 'antigravity' as const, status: 'selectable' as const, models: [antigravityModel], machines: [MAC_1] },
              { plan: 'opencode-go' as const, status: 'connect' as const, models: [opencodeModel], machines: [MAC_2] }
            ]
          },
          homePlacementSummary: {
            locationKind: 'mac' as const,
            deviceServiceId: MAC_1,
            homeEpoch: 3,
            placementRevision: 8,
            moveInProgress: false
          }
        }
      ],
      accountSnapshot: {
        profile: 'atum.work-account-snapshot/1' as const,
        issuedAt: NOW,
        snapshotRevision: 42,
        accountConsent: { state: 'on' as const, alsoWhenScheduled: false, revision: 2, grantedAt: NOW - 30_000, pausedPlans: [] },
        plans: {
          codex: {
            consent: { provider: 'codex' as const, state: 'on' as const, agents: 'all' as const, devices: [MAC_1, MAC_2], alsoWhenScheduled: false, revision: 2 },
            facts: [
              {
                deviceServiceId: MAC_1,
                provider: 'codex' as const,
                status: 'connected' as const,
                observedAt: NOW - 10_000,
                displayName: 'MacBook Pro',
                liveness: 'online' as const,
                livenessSource: 'heartbeat' as const,
                lastHeartbeatAt: NOW - 2_000,
                avgRttMs: 37,
                models: [codexModel]
              },
              {
                deviceServiceId: MAC_2,
                provider: 'codex' as const,
                status: 'connected' as const,
                observedAt: NOW - 12_000,
                displayName: 'Mac mini',
                liveness: 'online' as const,
                livenessSource: 'heartbeat' as const,
                lastHeartbeatAt: NOW - 3_000,
                avgRttMs: 54,
                models: [codexModel]
              }
            ],
            rankedMachines: [MAC_1, MAC_2]
          },
          claude: {
            consent: { provider: 'claude' as const, state: 'on' as const, agents: 'all' as const, devices: [MAC_1, MAC_2], alsoWhenScheduled: false, revision: 1 },
            facts: [
              {
                deviceServiceId: MAC_1,
                provider: 'claude' as const,
                status: 'connected' as const,
                observedAt: NOW - 10_000,
                displayName: 'MacBook Pro',
                liveness: 'online' as const,
                livenessSource: 'heartbeat' as const,
                lastHeartbeatAt: NOW - 2_000,
                avgRttMs: 37,
                models: [claudeModel]
              }
            ],
            rankedMachines: [MAC_1, MAC_2]
          },
          antigravity: {
            consent: { provider: 'antigravity' as const, state: 'on' as const, agents: 'all' as const, devices: [MAC_1], alsoWhenScheduled: false, revision: 1 },
            facts: [
              {
                deviceServiceId: MAC_1,
                provider: 'antigravity' as const,
                status: 'connected' as const,
                observedAt: NOW - 10_000,
                displayName: 'MacBook Pro',
                liveness: 'online' as const,
                livenessSource: 'heartbeat' as const,
                lastHeartbeatAt: NOW - 2_000,
                avgRttMs: 37,
                models: [antigravityModel]
              }
            ],
            rankedMachines: [MAC_1]
          },
          'opencode-go': {
            consent: { provider: 'opencode-go' as const, state: 'on' as const, agents: 'all' as const, devices: [MAC_2], alsoWhenScheduled: false, revision: 1 },
            facts: [
              {
                deviceServiceId: MAC_2,
                provider: 'opencode-go' as const,
                status: 'connected' as const,
                observedAt: NOW - 10_000,
                displayName: 'Mac mini',
                liveness: 'online' as const,
                livenessSource: 'heartbeat' as const,
                lastHeartbeatAt: NOW - 3_000,
                avgRttMs: 54,
                models: [opencodeModel]
              }
            ],
            rankedMachines: [MAC_2]
          }
        },
        accountConnections: { profile: 'atum.account-connections/1', connections: [] },
        subscriptions: { chatGptRelay: {}, openCodeGo: {} }
      }
    }

    // 1. Zod schema parses the full Platform contract cleanly.
    const parsed = AgentModelBootstrapSchema.safeParse(realisticPayload)
    expect(parsed.success).toBe(true)

    // 2. End-to-end coordinator + relay projection preserves all machines, liveness, non-ASCII model names & selection.
    const scope = { accountKey: 'acct-real', generation: 1 }

    const fetcher = vi.fn<typeof fetch>(async () =>
      new Response(JSON.stringify(realisticPayload), {
        status: 200,
        headers: { 'content-type': 'application/json', etag: '"mb1-42-real"' }
      })
    )

    const coordinator = new MatrixModelBootstrapCoordinator({
      scope: () => scope,
      call: (signal, etag) =>
        requestMatrixAgentModelBootstrap('https://api.example.test/api/matrix/v1', 'tok-real', signal, { etag, fetch: fetcher }),
      onBootstrap: vi.fn(),
      now: () => NOW
    })

    coordinator.activate(scope)

    const relay = createOwnerRelay(
      async () => ({ published: true, plans: { codex: { state: 'connected' } } }),
      () => ({ endpoint: 'https://api.example.test/api/matrix/v1/device-services', bearer: async () => 'tok-real', fetch: fetcher }),
      () => NOW,
      undefined,
      () => MAC_1,
      {
        accountEpoch: () => `${scope.accountKey}:${scope.generation}`,
        sharedBootstrap: principal => coordinator.readForRelay(false, principal),
        onInvalidate: () => coordinator.invalidate()
      }
    )

    const plans = await relay.readPlans(NON_V4_AGENT)
    expect(plans?.status).toBe('ok')
    expect(plans?.selection).toEqual({ provider: 'atum-work', plan: 'codex', model: codexModel.id, revision: 7 })
    expect(plans?.machines?.codex).toEqual([
      {
        id: MAC_1,
        name: 'MacBook Pro',
        kind: 'laptop',
        online: true,
        liveness: 'online',
        livenessSource: 'heartbeat',
        lastHeartbeatAt: NOW - 2_000,
        models: [codexModel.id],
        thisMac: true
      },
      {
        id: MAC_2,
        name: 'Mac mini',
        kind: 'mac-mini',
        online: true,
        liveness: 'online',
        livenessSource: 'heartbeat',
        lastHeartbeatAt: NOW - 3_000,
        models: [codexModel.id]
      }
    ])
    expect(plans?.plans.codex?.models?.[0]?.displayName).toBe(codexModel.displayName)
    expect(plans?.plans.claude?.models?.[0]?.displayName).toBe(claudeModel.displayName)
    expect(plans?.plans.antigravity?.models?.[0]?.displayName).toBe(antigravityModel.displayName)
    expect(plans?.plans['opencode-go']?.models?.[0]?.displayName).toBe(opencodeModel.displayName)
    expect(fetcher).toHaveBeenCalledTimes(1)

    // 3. withoutSecrets still rejects forbidden secret/token/url fields nested anywhere inside the payload.
    for (const forbidden of [
      { key: 'url', value: 'https://forbidden.example.test' },
      { key: 'baseUrl', value: 'https://api.example.test' },
      { key: 'api_key', value: 'synthetic-forbidden-value' },
      { key: 'bearerToken', value: 'synthetic-forbidden-value' }
    ]) {
      const poisoned = {
        ...realisticPayload,
        accountSnapshot: {
          ...realisticPayload.accountSnapshot,
          subscriptions: { ...realisticPayload.accountSnapshot.subscriptions, [forbidden.key]: forbidden.value }
        }
      }

      const bad = AgentModelBootstrapSchema.safeParse(poisoned)
      expect(bad.success).toBe(false)
    }
  })

  it('on bootstrap_bad_schema: logs safe structural issue paths without values, hydrates via fallback, stops 1-2s spam with cooldown, and recovers on force / cooldown / account switch', async () => {
    let clock = NOW
    let activeScope = { accountKey: 'acct-A', generation: 1 }
    const publish = vi.fn()
    const onError = vi.fn()
    const entry1 = sampleAgentEntry(AGENT_1, { cloudModel: 'nhat-thuc' })

    const choicesCall = vi.fn(async () => ({ status: 200, value: entry1.cloudOffer }))
    const destinationsCall = vi.fn(async () => ({ status: 200, value: entry1.destinations }))
    const choices = new MatrixCloudModelChoices({ scope: () => activeScope, call: choicesCall, changed: publish })

    const destinations = new MatrixModelDestinations({
      scope: () => activeScope,
      call: destinationsCall,
      deviceNames: async () => ({}),
      offer: principal => choices.view(principal),
      here: () => 'cloud',
      thisDevice: () => DEVICE_1,
      changed: publish
    })

    choices.activate(activeScope)
    destinations.activate(activeScope)

    const malformed = {
      ...sampleBootstrap(50, { agents: [entry1] }),
      agents: [
        {
          ...entry1,
          planEligibility: {
            plans: [
              {
                plan: 'codex',
                status: 'selectable',
                models: [],
                machines: [{ id: DEVICE_1, leakedNote: 'SENSITIVE_VALUE_NEVER_LOG' }]
              }
            ]
          }
        }
      ]
    }

    let serveValid = false

    const bootstrapFetch = vi.fn<typeof fetch>(async () =>
      new Response(JSON.stringify(serveValid ? sampleBootstrap(51, { agents: [sampleAgentEntry(AGENT_1, { cloudModel: 'nguyet-thuc' })] }) : malformed), {
        status: 200,
        headers: { 'content-type': 'application/json', etag: serveValid ? '"mb1-51"' : '"mb1-50-bad"' }
      })
    )

    const coordinator = new MatrixModelBootstrapCoordinator({
      scope: () => activeScope,
      call: (signal, etag, principals) =>
        requestMatrixAgentModelBootstrap('https://api.example.test/api/matrix/v1', 'tok', signal, {
          etag,
          includeAccount: !principals?.length,
          ...(principals?.length ? { principals } : {}),
          fetch: bootstrapFetch
        }),
      onBootstrap: async (bootstrap, meta) => {
        if (!meta.isCurrent()) {return}
        let dirty = false

        for (const entry of bootstrap.agents) {
          if (!meta.isCurrent()) {return}

          if (choices.adoptBootstrapOffer(entry.agentPrincipal, entry.cloudOffer, { notify: false })) {dirty = true}

          if (!meta.isCurrent()) {return}

          if (await destinations.adoptBootstrapSnapshot(entry.agentPrincipal, entry.destinations, { notify: false })) {dirty = true}

          if (!meta.isCurrent()) {return}
        }

        if (dirty && meta.isCurrent()) {publish()}
      },
      onError,
      onFallback: async (principal, meta) => {
        if (!meta.isCurrent()) {return}
        const needOffer = meta.force || !choices.answered(principal)
        const needDestinations = meta.force || !destinations.snapshot(principal)

        if (!needOffer && !needDestinations) {return}

        await Promise.all([
          needOffer ? choices.reload(principal) : undefined,
          needDestinations ? destinations.read(principal) : undefined
        ])
      },
      now: () => clock
    })

    coordinator.activate(activeScope)

    // 1. Cold malformed payload -> logs safe structural path:code only (never payload values) and hydrates via fallback!
    await coordinator.refreshAgent(AGENT_1)
    expect(bootstrapFetch).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledWith(
      'bootstrap_bad_schema',
      'agents.0.planEligibility.plans.0.machines.0:invalid_type'
    )
    expect(String(onError.mock.calls[0]?.[1] ?? '')).not.toContain('SENSITIVE_VALUE_NEVER_LOG')
    expect(choicesCall).toHaveBeenCalledTimes(1)
    expect(destinationsCall).toHaveBeenCalledTimes(1)
    expect(choices.answered(AGENT_1)).toBe(true)
    expect(choices.view(AGENT_1)?.current).toBe('nhat-thuc')
    expect(destinations.view(AGENT_1)?.here).toBe('nhat-thuc')

    // 2. Back-to-back non-forced refresh / refreshAgent ticks every 1-2s during cooldown do NOT spam HTTP or logs!
    for (let tick = 0; tick < 4; tick += 1) {
      clock += 1_500
      await coordinator.refresh()
      await coordinator.refreshAgent(AGENT_1)
    }

    expect(bootstrapFetch).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledTimes(1)
    expect(choicesCall).toHaveBeenCalledTimes(1)
    expect(destinationsCall).toHaveBeenCalledTimes(1)

    // 3. Explicit force=true bypasses cooldown immediately and recovers once server returns valid payload.
    serveValid = true
    await coordinator.refresh(true)
    expect(bootstrapFetch).toHaveBeenCalledTimes(2)
    expect(coordinator.status().lastError).toBeUndefined()
    expect(choices.view(AGENT_1)?.current).toBe('nguyet-thuc')

    // 4. Subsequent error after TTL still honors cooldown and recovers once cooldown elapses.
    serveValid = false
    clock += MODEL_BOOTSTRAP_TTL_MS + 1
    await coordinator.refresh()
    expect(bootstrapFetch).toHaveBeenCalledTimes(3)
    expect(coordinator.status().lastError).toBe('bootstrap_bad_schema')

    clock += 2_000
    await coordinator.refresh()
    expect(bootstrapFetch).toHaveBeenCalledTimes(3)

    serveValid = true
    clock += MODEL_BOOTSTRAP_ERROR_COOLDOWN_MS + 1
    await coordinator.refresh()
    expect(bootstrapFetch).toHaveBeenCalledTimes(4)
    expect(coordinator.status().lastError).toBeUndefined()

    // 5. Account switch immediately clears error cooldown so the new account fetches right away.
    serveValid = false
    clock += MODEL_BOOTSTRAP_TTL_MS + 1
    await coordinator.refresh()
    expect(bootstrapFetch).toHaveBeenCalledTimes(5)

    serveValid = true
    activeScope = { accountKey: 'acct-B', generation: 2 }
    choices.activate(activeScope)
    destinations.activate(activeScope)
    coordinator.activate(activeScope)
    await coordinator.refresh()
    expect(bootstrapFetch).toHaveBeenCalledTimes(6)
    expect(coordinator.status().lastError).toBeUndefined()
  })

  it('does not trigger fallback on 401 auth errors and discards stale fallback results across account switches', async () => {
    let activeScope = { accountKey: 'acct-A', generation: 1 }
    const publish = vi.fn()
    const entry1 = sampleAgentEntry(AGENT_1, { cloudModel: 'nhat-thuc' })
    let releaseReload!: () => void
    const reloadGate = new Promise<void>(resolve => { releaseReload = resolve })
    let authFail = true

    const choicesCall = vi.fn(async () => {
      await reloadGate

      return { status: 200, value: entry1.cloudOffer }
    })

    const destinationsCall = vi.fn(async () => {
      await reloadGate

      return { status: 200, value: entry1.destinations }
    })

    const choices = new MatrixCloudModelChoices({ scope: () => activeScope, call: choicesCall, changed: publish })

    const destinations = new MatrixModelDestinations({
      scope: () => activeScope,
      call: destinationsCall,
      deviceNames: async () => ({}),
      offer: principal => choices.view(principal),
      here: () => 'cloud',
      thisDevice: () => DEVICE_1,
      changed: publish
    })

    choices.activate(activeScope)
    destinations.activate(activeScope)

    const bootstrapFetch = vi.fn<typeof fetch>(async () => {
      if (authFail) {
        return new Response(null, { status: 401 })
      }

      return new Response(JSON.stringify({ profile: 'wrong-profile' }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    })

    const onFallback = vi.fn(async (principal: string, meta: { isCurrent(): boolean }) => {
      if (!meta.isCurrent()) {return}
      await Promise.all([choices.reload(principal), destinations.read(principal)])
    })

    const coordinator = new MatrixModelBootstrapCoordinator({
      scope: () => activeScope,
      call: (signal, etag) =>
        requestMatrixAgentModelBootstrap('https://api.example.test/api/matrix/v1', 'tok', signal, { etag, fetch: bootstrapFetch }),
      onBootstrap: vi.fn(),
      onFallback,
      now: () => NOW
    })

    coordinator.activate(activeScope)

    // 1. 401 auth error must NOT trigger fallback hydration.
    await coordinator.refreshAgent(AGENT_1)
    expect(coordinator.status().lastError).toBe('matrix_s1_authentication')
    expect(onFallback).not.toHaveBeenCalled()
    expect(choicesCall).not.toHaveBeenCalled()
    expect(destinationsCall).not.toHaveBeenCalled()

    // 2. Non-auth schema error starts fallback; switching account mid-flight discards stale acct-A results cleanly.
    authFail = false
    const pending = coordinator.refreshAgent(AGENT_1)
    await vi.waitFor(() => {
      expect(choicesCall).toHaveBeenCalledTimes(1)
      expect(destinationsCall).toHaveBeenCalledTimes(1)
    })

    activeScope = { accountKey: 'acct-B', generation: 2 }
    choices.activate(activeScope)
    destinations.activate(activeScope)
    coordinator.activate(activeScope)
    releaseReload()
    await pending

    expect(choices.view(AGENT_1)).toBeUndefined()
    expect(choices.answered(AGENT_1)).toBe(false)
    expect(destinations.view(AGENT_1)).toBeUndefined()
    expect(publish).not.toHaveBeenCalled()
  })

  it('redacts unknown or secret-bearing response keys in schema diagnostics (P1-1)', async () => {
    const base = sampleBootstrap(1, { agents: [sampleAgentEntry(AGENT_1)], includeAccount: true })
    const leakyPayload = {
      ...base,
      accountSnapshot: {
        ...base.accountSnapshot!,
        accountConnections: {
          profile: 'atum.account-connections/1',
          attacker_bearer_token_sk_live_abc: 'never-log-value',
          '987654': { api_key_secret_xyz: 'hidden' }
        }
      }
    }

    const fetcher = vi.fn<typeof fetch>(
      async () =>
        new Response(JSON.stringify(leakyPayload), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
    )

    const result = await requestMatrixAgentModelBootstrap('https://api.example.test/api/matrix/v1', 'tok', new AbortController().signal, {
      fetch: fetcher
    })

    expect(result.status).toBe('error')

    if (result.status === 'error') {
      expect(result.errorCode).toBe('bootstrap_bad_schema')
      expect(result.detail).toBe('accountSnapshot.accountConnections.redacted.redacted:custom,accountSnapshot.accountConnections.redacted:custom')
      expect(result.detail).not.toContain('attacker_bearer_token_sk_live_abc')
      expect(result.detail).not.toContain('987654')
      expect(result.detail).not.toContain('api_key_secret_xyz')
      expect(result.detail).not.toContain('never-log-value')
    }
  })

  it('recovers cloud offer after a cold fallback 503 once cooldown expires while bootstrap remains invalid (P1-2)', async () => {
    let clock = NOW
    const activeScope = { accountKey: 'acct-A', generation: 1 }
    const publish = vi.fn()
    const entry1 = sampleAgentEntry(AGENT_1, { cloudModel: 'nhat-thuc' })
    let offerUp = false

    const choicesCall = vi.fn(async () =>
      offerUp ? { status: 200, value: entry1.cloudOffer } : { status: 503, value: undefined }
    )

    const destinationsCall = vi.fn(async () => ({ status: 200, value: entry1.destinations }))

    const choices = new MatrixCloudModelChoices({ scope: () => activeScope, call: choicesCall, changed: publish })
    const destinations = new MatrixModelDestinations({
      scope: () => activeScope,
      call: destinationsCall,
      deviceNames: async () => ({}),
      offer: principal => choices.view(principal),
      here: () => 'cloud',
      thisDevice: () => DEVICE_1,
      changed: publish
    })

    choices.activate(activeScope)
    destinations.activate(activeScope)

    const bootstrapFetch = vi.fn<typeof fetch>(
      async () =>
        new Response(JSON.stringify({ profile: 'wrong-profile' }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
    )

    const coordinator = new MatrixModelBootstrapCoordinator({
      scope: () => activeScope,
      call: (signal, etag) =>
        requestMatrixAgentModelBootstrap('https://api.example.test/api/matrix/v1', 'tok', signal, { etag, fetch: bootstrapFetch }),
      onBootstrap: vi.fn(),
      onFallback: async (principal, meta) => {
        if (!meta.isCurrent()) {
          return
        }

        const needOffer = meta.force || !choices.view(principal)
        const needDestinations = meta.force || !destinations.snapshot(principal)

        if (!needOffer && !needDestinations) {
          return
        }

        await Promise.all([
          needOffer ? choices.reload(principal) : undefined,
          needDestinations ? destinations.read(principal) : undefined
        ])
      },
      now: () => clock
    })

    coordinator.activate(activeScope)

    // 1. Cold bootstrap_bad_schema + fallback offer 503 -> answered becomes true, view remains undefined.
    await coordinator.refreshAgent(AGENT_1)
    expect(choicesCall).toHaveBeenCalledTimes(1)
    expect(destinationsCall).toHaveBeenCalledTimes(1)
    expect(choices.answered(AGENT_1)).toBe(true)
    expect(choices.view(AGENT_1)).toBeUndefined()

    // 2. Within cooldown, non-forced refresh does NOT hammer the offer endpoint.
    offerUp = true
    clock += 2_000
    await coordinator.refreshAgent(AGENT_1)
    expect(choicesCall).toHaveBeenCalledTimes(1)

    // 3. Once cooldown expires, non-forced refresh retries the missing offer and recovers without requiring force=true.
    clock += MODEL_BOOTSTRAP_ERROR_COOLDOWN_MS
    await coordinator.refreshAgent(AGENT_1)
    expect(choicesCall).toHaveBeenCalledTimes(2)
    expect(destinationsCall).toHaveBeenCalledTimes(1)
    expect(choices.view(AGENT_1)?.current).toBe('nhat-thuc')
  })

  it('omits If-None-Match on forced refresh so liveness recovery fetches a fresh 200 snapshot while normal refresh keeps 304 revalidation', async () => {
    let clock = NOW
    const scope = { accountKey: 'acct-force', generation: 1 }
    const seenEtags: (string | null)[] = []
    let revision = 1

    const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
      const etag = new Headers(init?.headers).get('if-none-match')
      seenEtags.push(etag)

      if (etag === '"mb1-1"') {
        return new Response(null, { status: 304, headers: { etag: '"mb1-1"' } })
      }

      revision += 1

      return new Response(JSON.stringify(sampleBootstrap(revision)), {
        status: 200,
        headers: { 'content-type': 'application/json', etag: '"mb1-1"' }
      })
    })

    const onBootstrap = vi.fn()
    const coordinator = new MatrixModelBootstrapCoordinator({
      scope: () => scope,
      call: (signal, etag) =>
        requestMatrixAgentModelBootstrap('https://api.example.test/api/matrix/v1', 'tok', signal, { etag, fetch: fetcher }),
      onBootstrap,
      now: () => clock
    })
    coordinator.activate(scope)

    await coordinator.refresh()
    expect(seenEtags).toEqual([null])
    expect(onBootstrap).toHaveBeenCalledTimes(1)

    // Normal TTL expiry sends If-None-Match and honors 304.
    clock += MODEL_BOOTSTRAP_TTL_MS + 1
    await coordinator.refresh()
    expect(seenEtags).toEqual([null, '"mb1-1"'])
    expect(onBootstrap).toHaveBeenCalledTimes(1)

    // Forced refresh (e.g. heartbeat/tunnel recovery) omits If-None-Match and adopts fresh 200 snapshot.
    coordinator.invalidate()
    await coordinator.refresh(true)
    expect(seenEtags).toEqual([null, '"mb1-1"', null])
    expect(onBootstrap).toHaveBeenCalledTimes(2)
  })

  it('preserves seeded cached models and destinations across transient matrix_domain_unavailable failures and still refreshes live once reachable', async () => {
    const scope = { accountKey: 'acct-cold-cache', generation: 1 }
    const publish = vi.fn()
    const cachedEntry = sampleAgentEntry(AGENT_1, { cloudModel: 'nhat-thuc' })
    const cachedBootstrap = AgentModelBootstrapSchema.parse(sampleBootstrap(4, { agents: [cachedEntry], includeAccount: true }))
    const liveBase = sampleAgentEntry(AGENT_1, { cloudModel: 'nguyet-thuc' })
    const liveEntry = {
      ...liveBase,
      cloudOffer: { ...liveBase.cloudOffer, revision: 5 },
      destinations: { ...liveBase.destinations, revision: 5 }
    }
    const liveBootstrap = AgentModelBootstrapSchema.parse(sampleBootstrap(5, { agents: [liveEntry], includeAccount: true }))

    let online = false
    const onFallback = vi.fn()
    const choices = new MatrixCloudModelChoices({
      scope: () => scope,
      call: vi.fn(async () => ({ status: 503, value: undefined })),
      changed: publish
    })
    const destinations = new MatrixModelDestinations({
      scope: () => scope,
      call: vi.fn(async () => ({ status: 503, value: undefined })),
      deviceNames: async () => ({}),
      offer: principal => choices.view(principal),
      here: () => 'cloud',
      thisDevice: () => DEVICE_1,
      changed: publish
    })

    choices.activate(scope)
    destinations.activate(scope)

    const coordinator = new MatrixModelBootstrapCoordinator({
      scope: () => scope,
      call: async () => {
        if (!online) {
          throw new Error('matrix_domain_unavailable')
        }

        return {
          status: 200 as const,
          bootstrap: liveBootstrap,
          etag: '"mb-live"',
          bearer: 'tok',
          resource: 'https://api.example.test/api/matrix/v1'
        }
      },
      onBootstrap: async bootstrap => {
        for (const entry of bootstrap.agents) {
          choices.adoptBootstrapOffer(entry.agentPrincipal, entry.cloudOffer, { notify: false })
          await destinations.adoptBootstrapSnapshot(entry.agentPrincipal, entry.destinations, { notify: false })
        }
      },
      onFallback
    })
    coordinator.activate(scope)

    // Hydrate from persisted cache before live bootstrap fetch runs.
    expect(choices.adoptBootstrapOffer(AGENT_1, cachedEntry.cloudOffer, { notify: false })).toBe(true)
    expect(destinations.seedCachedSnapshot(AGENT_1, cachedEntry.destinations)).toBe(true)
    expect(coordinator.seedCached(scope, cachedBootstrap)).toBe(true)

    expect(choices.view(AGENT_1)?.current).toBe('nhat-thuc')
    expect(destinations.view(AGENT_1)?.here).toBe('nhat-thuc')

    // Cold-start live fetch fails transiently with matrix_domain_unavailable: cached models stay intact!
    await coordinator.refreshAgent(AGENT_1)
    expect(coordinator.status().lastError).toBe('matrix_domain_unavailable')
    expect(choices.view(AGENT_1)?.current).toBe('nhat-thuc')
    expect(destinations.view(AGENT_1)?.here).toBe('nhat-thuc')
    expect(onFallback).not.toHaveBeenCalled()

    const relayResult = await coordinator.readForRelay(false, AGENT_1)
    expect(relayResult.status).toBe('stale_cached')

    // Once network recovers, a forced refresh supersedes the cached selection with live state.
    online = true
    await coordinator.refresh(true)
    expect(coordinator.seedCached(scope, cachedBootstrap)).toBe(false)
    expect(destinations.seedCachedSnapshot(AGENT_1, cachedEntry.destinations)).toBe(false)
    expect(choices.view(AGENT_1)?.current).toBe('nguyet-thuc')
    expect(destinations.view(AGENT_1)?.here).toBe('nguyet-thuc')
  })
})
