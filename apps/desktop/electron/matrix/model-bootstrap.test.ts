import { describe, expect, it, vi } from 'vitest'

import { createOwnerRelay } from '../work/surface/relay'

import { MatrixAssistantCards, registerMatrixAssistantCardsIpc } from './assistant-card'
import { MatrixCloudModelChoices } from './cloud-model-choice'
import {
  MatrixModelBootstrapCoordinator,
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

      // 2. Immediate next trigger retries on the fast path and recovers cleanly on 200 without restart.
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

      // 4. Next trigger recovers again to 200.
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
    expect(onError).toHaveBeenCalledWith('bootstrap_bad_schema')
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
})
