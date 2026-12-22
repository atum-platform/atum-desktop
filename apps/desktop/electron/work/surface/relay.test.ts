import { describe, expect, it, vi } from 'vitest'

import type { WorkRelayPriority } from '../../../shared/matrix-work-priority'
import {
  MatrixModelBootstrapCoordinator,
  MODEL_BOOTSTRAP_ERROR_COOLDOWN_MS,
  MODEL_BOOTSTRAP_TTL_MS,
  requestMatrixAgentModelBootstrap
} from '../../matrix/model-bootstrap'

import { type AgentModelBootstrap, AgentModelBootstrapSchema } from './plan-contract'
import { createOwnerRelay } from './relay'

const principal = '00000000-0000-4000-8000-00000000b001'
const other = '00000000-0000-4000-8000-00000000b002'
const catalog = { published: true, plans: { codex: { state: 'connected' as const } } }
const claude = { provider: 'atum-work', plan: 'claude', model: 'claude-opus-5-5' }
const codex = { provider: 'atum-work', plan: 'codex', model: 'gpt-6.2-astra' }
const read = { operation: 'work_selection_read', agentPrincipal: principal }

const write = (expectedRevision: number) => ({
  operation: 'work_selection_set', agentPrincipal: principal, expectedRevision, requireConsent: true, selection: codex
})

const NOW = 1_800_000_000_000
const laptop = '00000000-0000-4000-8000-0000000000a1'
const mini = '00000000-0000-4000-8000-0000000000a2'

type PlanKey = 'codex' | 'claude' | 'antigravity' | 'opencode-go'

/** Build one plan's consent + facts for `accountSnapshot` (server `liveness` defaults to `online`). */
function accountPlan(
  provider: PlanKey,
  facts: readonly Record<string, unknown>[],
  devices: readonly string[] = []
) {
  return {
    consent: { provider, state: (devices.length ? 'on' : 'off') as 'on' | 'off', agents: 'all' as const, devices: [...devices], alsoWhenScheduled: false, revision: 1 },
    facts: facts.map(fact => ({
      provider,
      liveness: 'online' as const,
      livenessSource: 'heartbeat' as const,
      ...fact
    })),
    rankedMachines: []
  }
}

function makeBootstrap(options?: {
  revision?: number
  selection?: { revision: number; selection: Record<string, unknown> | null; efforts?: ('low' | 'medium' | 'high')[] }
  otherSelection?: { revision: number; selection: Record<string, unknown> | null; efforts?: ('low' | 'medium' | 'high')[] }
  plans?: Partial<Record<PlanKey, ReturnType<typeof accountPlan>>>
}) {
  const rev = options?.revision ?? 10
  const empty = (plan: PlanKey) => accountPlan(plan, [])
  const agents = [
    {
      agentPrincipal: principal,
      cloudOffer: {},
      destinations: {},
      workSelection: {
        revision: options?.selection?.revision ?? 0,
        selection: options?.selection?.selection ?? null,
        efforts: options?.selection?.efforts ?? (['low', 'medium', 'high'] as const)
      },
      planEligibility: { plans: [] },
      homePlacementSummary: null
    },
    ...(options?.otherSelection
      ? [{
          agentPrincipal: other,
          cloudOffer: {},
          destinations: {},
          workSelection: {
            revision: options.otherSelection.revision,
            selection: options.otherSelection.selection,
            efforts: options.otherSelection.efforts ?? (['low', 'medium', 'high'] as const)
          },
          planEligibility: { plans: [] },
          homePlacementSummary: null
        }]
      : [])
  ]

  return {
    profile: 'atum.agent-model-bootstrap/1' as const,
    issuedAt: NOW,
    snapshotRevision: rev,
    agents,
    accountSnapshot: {
      profile: 'atum.work-account-snapshot/1' as const,
      issuedAt: NOW,
      snapshotRevision: rev,
      accountConsent: { state: 'on' as const, alsoWhenScheduled: false, revision: 1, grantedAt: NOW - 60_000, pausedPlans: [] },
      plans: {
        codex: options?.plans?.codex ?? empty('codex'),
        claude: options?.plans?.claude ?? empty('claude'),
        antigravity: options?.plans?.antigravity ?? empty('antigravity'),
        'opencode-go': options?.plans?.['opencode-go'] ?? empty('opencode-go')
      },
      accountConnections: { profile: 'atum.account-connections/1', connections: [] },
      subscriptions: { chatGptRelay: {}, openCodeGo: {} }
    }
  }
}

/**
 * Owner relay wired for write/selection tests (device-services POST) and optional sharedBootstrap.
 */
function ownerRelay(
  replies: Response[],
  account: Partial<Record<PlanKey, ReturnType<typeof accountPlan>>> = {},
  catalogValue: typeof catalog | Record<string, unknown> = catalog,
  thisDevice?: string,
  options?: {
    selection?: { revision: number; selection: Record<string, unknown> | null; efforts?: ('low' | 'medium' | 'high')[] }
    now?: () => number
    priority?: () => Promise<WorkRelayPriority | undefined>
  }
) {
  const queue = [...replies]
  const fetcher = vi.fn<typeof fetch>(async () => queue.shift() ?? new Response(null, { status: 500 }))
  const bearer = vi.fn(async () => 'synthetic-test-bearer')
  const bootstrap = makeBootstrap({ selection: options?.selection, plans: account }) as unknown as AgentModelBootstrap
  const hasShared = Object.keys(account).length > 0 || options?.selection !== undefined

  const relay = createOwnerRelay(
    async () => catalogValue as typeof catalog,
    () => ({ endpoint: 'https://example.test/api/matrix/v1/device-services', bearer, fetch: fetcher }),
    options?.now ?? (() => NOW),
    undefined,
    () => thisDevice,
    hasShared
      ? { sharedBootstrap: async () => ({ status: 'ok', bootstrap }), ...(options?.priority ? { priority: options.priority } : {}) }
      : undefined
  )

  return {
    relay,
    bearer,
    fetcher,
    requests: () => fetcher.mock.calls
      .filter(([, init]) => (init?.method ?? 'GET').toUpperCase() === 'POST')
      .map(([, init]) => JSON.parse(init?.body as string) as { operation: string })
  }
}

describe('owner plan selection', () => {
  it('restores the server selection and uses its revision after startup', async () => {
    const snapshot = { selection: claude, revision: 2 }
    const saved = { ...codex, revision: 3 }
    const { relay, requests } = ownerRelay(
      [Response.json(snapshot), Response.json(saved)],
      {},
      catalog,
      undefined,
      { selection: { ...snapshot, efforts: ['low'] } }
    )

    expect(await relay.readPlans(principal)).toEqual({ ...catalog, selection: { ...claude, revision: 2 }, selectionRevision: 2, status: 'ok' })
    expect(await relay.select(principal, codex.model)).toEqual(saved)
    expect(requests()).toEqual([read, write(2)])
  })

  it.each([0, 7])('writes a first-run selection against the observed empty revision %i', async revision => {
    const saved = { ...codex, revision: revision + 1 }
    const { relay, requests, bearer } = ownerRelay(
      [Response.json(saved)],
      {},
      catalog,
      undefined,
      { selection: { selection: null, revision } }
    )
    const plans = await relay.readPlans(principal)

    expect(plans?.selectionRevision).toBe(revision)
    expect(await relay.select(principal, codex.model, 'codex', undefined, plans?.selectionRevision)).toEqual(saved)
    expect(bearer).toHaveBeenCalledOnce()
    expect(requests()).toEqual([write(revision)])
  })

  it('leaves a newer selection alone when the first-run conditional write conflicts', async () => {
    const { relay, requests } = ownerRelay([new Response(null, { status: 409 })])

    await expect(relay.select(principal, codex.model, 'codex', undefined, 2)).rejects.toMatchObject({ status: 409 })
    expect(requests()).toEqual([write(2)])
  })

  it.each([200, 409])('re-reads and retries a conflict once, then handles HTTP %s', async status => {
    const saved = { ...codex, revision: 4 }

    const { relay, requests } = ownerRelay([
      Response.json({ revision: 2, selection: claude }), new Response(null, { status: 409 }),
      Response.json({ revision: 3, selection: null }),
      status === 200 ? Response.json(saved) : new Response(null, { status })
    ])

    const select = relay.select(principal, codex.model)

    if (status === 200) {
      await expect(select).resolves.toEqual(saved)
    } else {
      await expect(select).rejects.toMatchObject({ status })
    }

    expect(requests()).toEqual([read, write(2), read, write(3)])
  })

  it('rejects malformed snapshots before attempting a write', async () => {
    const { relay, requests } = ownerRelay([Response.json({ selection: null })])

    await expect(relay.select(principal, codex.model)).rejects.toThrow()
    expect(requests()).toEqual([read])
  })

  it('does not retry a denied selection and preserves structured work_consent_required code on 403 (P1-6)', async () => {
    const { relay, requests } = ownerRelay([
      Response.json({ revision: 0, selection: null }), new Response(null, { status: 403 })
    ])

    await expect(relay.select(principal, codex.model)).rejects.toMatchObject({ status: 403 })
    expect(requests()).toEqual([read, write(0)])

    const goDenied = ownerRelay([
      Response.json({ revision: 0, selection: null }),
      Response.json({ error: 'work_consent_required' }, { status: 403 })
    ])

    await expect(goDenied.relay.select(principal, 'deepseek-v4.1-flash', 'opencode-go')).rejects.toMatchObject({
      status: 403,
      code: 'work_consent_required'
    })
    expect(goDenied.requests()).toEqual([
      read,
      {
        operation: 'work_selection_set',
        agentPrincipal: principal,
        expectedRevision: 0,
        requireConsent: true,
        selection: { provider: 'atum-work', plan: 'opencode-go', model: 'deepseek-v4.1-flash' }
      }
    ])

    // Live Shell returns `{ error: "matrix_403", details: { reason: "work_consent_required" } }` on HTTP 403.
    const shellDenied = ownerRelay([
      Response.json({ revision: 0, selection: null }),
      Response.json({ error: 'matrix_403', details: { reason: 'work_consent_required' } }, { status: 403 })
    ])

    await expect(shellDenied.relay.select(principal, codex.model, 'codex')).rejects.toMatchObject({
      status: 403,
      code: 'work_consent_required'
    })
  })
})

describe('the owner\u2019s Macs on each plan', () => {
  const sol = { id: 'gpt-6.2-sol', displayName: 'GPT-6.2 Sol' }
  const opus = { id: 'claude-opus-5-5', displayName: 'Claude Opus 5.5' }

  it('combines catalogs and only offers common levels for Macs serving the same model', async () => {
    const first = { ...opus, efforts: ['low', 'high', 'max'], defaultEffort: 'high' }
    const second = { ...opus, efforts: ['low', 'high', 'xhigh'], defaultEffort: 'low' }
    const haiku = { id: 'claude-haiku-5-5', displayName: 'Claude Haiku 5.5', efforts: ['high', 'max'], defaultEffort: 'max' }
    const account = {
      claude: accountPlan('claude', [
        { deviceServiceId: laptop, status: 'connected', observedAt: NOW, models: [first] },
        { deviceServiceId: mini, status: 'connected', observedAt: NOW, models: [second, haiku] }
      ], [laptop, mini])
    }
    const { relay } = ownerRelay([], account,
      { published: true, plans: { claude: { state: 'connected', models: [first] } } }, laptop,
      { selection: { revision: 0, selection: null } })

    expect((await relay.readPlans(principal))?.plans.claude?.models).toEqual([
      { ...opus, efforts: ['low', 'high'] },
      haiku
    ])

    const pinned = ownerRelay([], account, catalog, undefined,
      { selection: { revision: 1, selection: { ...claude, deviceServiceId: mini } } })
    expect((await pinned.relay.readPlans(principal))?.plans.claude?.models).toEqual([second, haiku])
  })

  it('uses server liveness as sole authority (no 90-minute client observedAt ghost-online fallback)', async () => {
    const { relay } = ownerRelay([], {
      codex: accountPlan('codex', [
        { deviceServiceId: laptop, status: 'connected', observedAt: NOW - 5 * 60_000, liveness: 'online', displayName: 'MacBook Air', models: [sol] },
        { deviceServiceId: mini, status: 'connected', observedAt: NOW - 1_000, liveness: 'sleeping', displayName: 'Mac mini', models: [sol] },
        { deviceServiceId: '00000000-0000-4000-8000-0000000000a3', status: 'connected', observedAt: NOW - 1_000, liveness: undefined, livenessSource: undefined, displayName: 'iMac', models: [sol] }
      ], [laptop, mini, '00000000-0000-4000-8000-0000000000a3'])
    })

    const plans = await relay.readPlans(principal)

    expect(plans?.machines?.codex).toEqual([
      { id: laptop, name: 'MacBook Air', kind: 'laptop', online: true, liveness: 'online', livenessSource: 'heartbeat', models: [sol.id] },
      { id: mini, name: 'Mac mini', kind: 'mac-mini', online: false, liveness: 'sleeping', livenessSource: 'heartbeat', models: [sol.id] },
      { id: '00000000-0000-4000-8000-0000000000a3', name: 'iMac', kind: 'desktop', online: false, models: [sol.id] }
    ])
    expect(plans?.machines?.claude).toBeUndefined()
  })

  it('marks the Mac the window runs on, so the place icon can prefer it (owner 2026-11-29)', async () => {
    const { relay } = ownerRelay([], {
      codex: accountPlan('codex', [
        { deviceServiceId: laptop, status: 'connected', observedAt: NOW, displayName: 'MacBook Air' },
        { deviceServiceId: mini, status: 'connected', observedAt: NOW, displayName: 'Mac mini' }
      ])
    }, catalog, laptop)

    const plans = await relay.readPlans(principal)

    expect(plans?.machines?.codex?.map(machine => [machine.id, machine.thisMac])).toEqual([[laptop, true], [mini, undefined]])
  })

  it('ranks and sorts the Macs by the saved order, and shows the same Macs when the order is unknown', async () => {
    const third = '00000000-0000-4000-8000-0000000000a3'
    const facts = [laptop, third, mini].map(deviceServiceId => ({ deviceServiceId, status: 'connected', observedAt: NOW }))

    const read = async (priority: () => Promise<WorkRelayPriority | undefined>) =>
      (await ownerRelay([], { codex: accountPlan('codex', facts) }, catalog, laptop, { priority }).relay.readPlans(principal))
        ?.machines?.codex?.map(machine => [machine.id, machine.priorityRank])

    // A place for a Mac that does not serve this plan is still a place: ranks are the order's own.
    expect(await read(async () => ({ revision: 4, deviceOrder: [mini, '00000000-0000-4000-8000-0000000000a9', laptop] })))
      .toEqual([[mini, 1], [laptop, 3], [third, undefined]])
    const unranked = [[laptop, undefined], [third, undefined], [mini, undefined]]
    expect(await read(async () => ({ revision: 5, deviceOrder: [] }))).toEqual(unranked)
    expect(await read(async () => undefined)).toEqual(unranked)
    expect(await read(async () => {throw new Error('offline')})).toEqual(unranked)
  })

  it('shows only the Macs the owner allowed once a plan is allowed on some', async () => {
    const { relay } = ownerRelay([], {
      codex: accountPlan('codex', [
        { deviceServiceId: laptop, status: 'connected', observedAt: NOW, displayName: 'MacBook Air' },
        { deviceServiceId: mini, status: 'connected', observedAt: NOW, displayName: 'Mac mini' }
      ], [mini])
    })

    expect((await relay.readPlans(principal))?.machines?.codex?.map(machine => machine.id)).toEqual([mini])
  })

  it('offers a plan another Mac serves while this Mac lacks it, and keeps this Mac\u2019s own catalog first', async () => {
    const { relay } = ownerRelay([], {
      claude: accountPlan('claude', [
        { deviceServiceId: mini, status: 'connected', observedAt: NOW, displayName: 'Mac mini', models: [opus] }
      ]),
      codex: accountPlan('codex', [
        { deviceServiceId: mini, status: 'connected', observedAt: NOW, displayName: 'Mac mini', models: [{ id: 'other', displayName: 'Other' }] }
      ])
    }, { published: true, plans: { codex: { state: 'connected', models: [sol] } } })

    const plans = await relay.readPlans(principal)

    expect(plans?.plans.claude).toEqual({ state: 'connected', models: [opus] })
    expect(plans?.plans.codex).toEqual({ state: 'connected', models: [sol, { id: 'other', displayName: 'Other' }] })
  })

  it.each([false, true])('honors a local sign-out while its connected account fact is still fresh (remote available: %s)', async remote => {
    const connected = { deviceServiceId: laptop, status: 'connected', observedAt: NOW, models: [sol] }
    const others = remote ? [{ ...connected, deviceServiceId: mini, models: [opus] }] : []
    const { relay } = ownerRelay([], {
      claude: accountPlan('claude', [connected, ...others])
    }, { published: true, plans: { claude: { state: 'disconnected' } } }, laptop)

    const plans = await relay.readPlans(principal)
    expect(plans?.machines?.claude?.find(mac => mac.thisMac)?.online).toBe(false)
    expect(plans?.plans.claude).toEqual(remote ? { state: 'connected', models: [opus] } : { state: 'disconnected' })
  })

  it('excludes a locally signed-out Mac from another Mac’s model effort levels', async () => {
    const remoteOpus = { ...opus, efforts: ['low', 'high'], defaultEffort: 'high' }
    const { relay } = ownerRelay([], {
      claude: accountPlan('claude', [
        { deviceServiceId: laptop, status: 'connected', observedAt: NOW, models: [opus] },
        { deviceServiceId: mini, status: 'connected', observedAt: NOW, models: [remoteOpus] }
      ])
    }, { published: true, plans: { claude: { state: 'disconnected' } } }, laptop)

    const plans = await relay.readPlans(principal)
    expect(plans?.plans.claude).toEqual({ state: 'connected', models: [remoteOpus] })
  })
})

describe('a thinking level with a plan selection', () => {
  it('offers levels only once the platform advertises them, and writes the chosen level with the model', async () => {
    const saved = { ...codex, effort: 'high', revision: 3 }

    const { relay, requests, fetcher } = ownerRelay(
      [Response.json({ revision: 2, selection: null }), Response.json(saved)],
      {},
      catalog,
      undefined,
      { selection: { revision: 2, selection: { ...codex, effort: 'low' }, efforts: ['low', 'medium', 'high'] } }
    )

    const plans = await relay.readPlans(principal)

    expect(plans?.efforts).toEqual(['low', 'medium', 'high'])
    expect(plans?.selection).toEqual({ ...codex, effort: 'low', revision: 2 })
    expect(await relay.select(principal, codex.model, 'codex', 'high')).toEqual(saved)
    const headers = new Headers(fetcher.mock.calls[0]?.[1]?.headers)
    expect(headers.get('x-atum-work-selection-effort')).toBe('2')
    expect(headers.get('x-atum-work-opencode-go')).toBe('1')
    expect(requests().at(-1)).toEqual({ ...write(2), selection: { ...codex, effort: 'high' } })
  })

  it('keeps the explicit Mac on both the Max write and the native-default clear', async () => {
    const selection = { ...codex, deviceServiceId: laptop }
    const { relay, requests } = ownerRelay([
      Response.json({ revision: 1, selection }),
      Response.json({ ...selection, revision: 2, effort: 'max' }),
      Response.json({ revision: 2, selection: { ...selection, effort: 'max' } }),
      Response.json({ ...selection, revision: 3 })
    ])
    await relay.select(principal, codex.model, 'codex', 'max')
    await relay.select(principal, codex.model, 'codex')

    expect(requests()).toEqual([
      read, { ...write(1), selection: { ...selection, effort: 'max' } },
      read, { ...write(2), selection }
    ])
  })

  it('does not retry a write against a different Mac after a concurrent pin change', async () => {
    const selection = { ...codex, deviceServiceId: laptop }
    const { relay, requests } = ownerRelay([
      Response.json({ revision: 1, selection }),
      new Response(null, { status: 409 }),
      Response.json({ revision: 2, selection: { ...selection, deviceServiceId: mini } })
    ])

    await expect(relay.select(principal, codex.model, 'codex', 'max')).rejects.toMatchObject({ status: 409 })
    expect(requests()).toEqual([read, { ...write(1), selection: { ...selection, effort: 'max' } }, read])
  })

  it('writes no level when none was chosen, so today\u2019s platform takes the pick unchanged', async () => {
    const { relay, requests } = ownerRelay([Response.json({ revision: 0, selection: null }), Response.json({ ...codex, revision: 1 })])

    await relay.select(principal, codex.model)

    expect(requests()).toEqual([read, write(0)])
    expect((await ownerRelay([Response.json({ revision: 0, selection: null })]).relay.readPlans(principal))?.efforts).toBeUndefined()
  })
})

describe('single shared bootstrap reader, 304 ETag, 30 s TTL, 404->200 recovery, liveness, and zero error-as-empty', () => {
  function wiredRelay(
    fetcher: typeof fetch,
    options?: {
      now?: () => number
      device?: string
      scope?: () => { accountKey: string; generation: number }
    }
  ) {
    const getScope = options?.scope ?? (() => ({ accountKey: 'acct-1', generation: 1 }))
    const coordinator = new MatrixModelBootstrapCoordinator({
      scope: getScope,
      call: (signal, etag, principals) =>
        requestMatrixAgentModelBootstrap('https://example.test/api/matrix/v1', 'synthetic-test-bearer', signal, {
          etag,
          includeAccount: !principals?.length,
          ...(principals?.length ? { principals } : {}),
          fetch: fetcher
        }),
      onBootstrap: vi.fn(),
      now: options?.now ?? (() => NOW)
    })
    coordinator.activate(getScope())

    const relay = createOwnerRelay(
      async () => catalog,
      () => ({ endpoint: 'https://example.test/api/matrix/v1/device-services', bearer: async () => 'synthetic-test-bearer', fetch: fetcher }),
      options?.now ?? (() => NOW),
      undefined,
      () => options?.device ?? laptop,
      {
        accountEpoch: () => {
          const s = getScope()

          return `${s.accountKey}:${s.generation}`
        },
        sharedBootstrap: p => coordinator.readForRelay(false, p),
        onInvalidate: () => coordinator.invalidate()
      }
    )

    return { relay, coordinator }
  }

  function bootstrapPayload(overrides?: {
    revision?: number
    liveness?: 'online' | 'degraded' | 'sleeping' | 'offline'
    livenessSource?: 'heartbeat' | 'legacy_fact'
    lastHeartbeatAt?: number
  }) {
    const liveness = overrides?.liveness ?? 'online'
    const livenessSource = overrides?.livenessSource ?? 'heartbeat'
    const lastHeartbeatAt = livenessSource === 'heartbeat' ? (overrides?.lastHeartbeatAt ?? NOW - 10_000) : undefined

    return makeBootstrap({
      revision: overrides?.revision ?? 10,
      selection: { revision: 3, selection: codex, efforts: ['low', 'medium', 'high'] },
      otherSelection: { revision: 4, selection: claude, efforts: ['low', 'medium', 'high'] },
      plans: {
        codex: accountPlan('codex', [{
          deviceServiceId: laptop,
          status: 'connected' as const,
          observedAt: NOW - 120_000,
          displayName: 'MacBook Pro',
          liveness,
          livenessSource,
          ...(lastHeartbeatAt !== undefined ? { lastHeartbeatAt } : {}),
          models: [{ id: 'gpt-6.2-astra', displayName: 'GPT-6.2 Astra', efforts: ['low', 'medium', 'high'], defaultEffort: 'medium' }]
        }], [laptop, mini])
      }
    })
  }

  it('serves multiple agents from one GET /agents/model-bootstrap?includeAccount=1 call, honors 30 s TTL, and revalidates with If-None-Match -> 304', async () => {
    let clock = NOW
    const seenHeaders: Headers[] = []
    let callCount = 0

    const fetcher = vi.fn<typeof fetch>(async (url, init) => {
      callCount += 1
      seenHeaders.push(new Headers(init?.headers))
      expect(String(url)).toBe('https://example.test/api/matrix/v1/agents/model-bootstrap?includeAccount=1')
      expect(init?.method).toBe('GET')

      if (callCount === 1) {
        return new Response(JSON.stringify(bootstrapPayload({ revision: 10, liveness: 'online' })), {
          status: 200,
          headers: { 'content-type': 'application/json', etag: '"mb1-10-abc"' }
        })
      }

      return new Response(null, { status: 304, headers: { etag: '"mb1-10-abc"' } })
    })

    const { relay } = wiredRelay(fetcher, { now: () => clock, device: laptop })

    // Both agents resolve in ONE HTTP call.
    const [first, second] = await Promise.all([relay.readPlans(principal, 1), relay.readPlans(other, 1)])
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(first?.status).toBe('ok')
    expect(first?.selection).toEqual({ ...codex, revision: 3 })
    expect(second?.selection).toEqual({ ...claude, revision: 4 })
    expect(first?.machines?.codex?.[0]).toMatchObject({
      id: laptop,
      online: true,
      liveness: 'online',
      livenessSource: 'heartbeat',
      thisMac: true
    })

    // Within 30 s TTL: 0 additional HTTP calls.
    clock += MODEL_BOOTSTRAP_TTL_MS - 1_000
    const warm = await relay.readPlans(principal, 1)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(warm?.selection).toEqual({ ...codex, revision: 3 })

    // After 30 s TTL: sends If-None-Match and reuses snapshot on 304 Not Modified.
    clock += 2_000
    const revalidated = await relay.readPlans(other, 1)
    expect(fetcher).toHaveBeenCalledTimes(2)
    expect(seenHeaders[1]?.get('if-none-match')).toBe('"mb1-10-abc"')
    expect(revalidated?.status).toBe('ok')
    expect(revalidated?.selection).toEqual({ ...claude, revision: 4 })
  })

  it('honors 0606 server-derived sleeping/degraded liveness instead of 90-minute legacy ghost-online', async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      new Response(JSON.stringify(bootstrapPayload({ liveness: 'sleeping', livenessSource: 'heartbeat' })), {
        status: 200,
        headers: { 'content-type': 'application/json', etag: '"mb1-10-sleep"' }
      })
    )

    const { relay } = wiredRelay(fetcher, { device: mini })
    const plans = await relay.readPlans(principal)

    expect(plans?.machines?.codex?.[0]).toMatchObject({
      id: laptop,
      online: false,
      liveness: 'sleeping',
      livenessSource: 'heartbeat'
    })
  })

  it('treats 404/400/503 as transient errors, preserves stale_cached when warm, and recovers on next 200 without restart', async () => {
    let clock = NOW
    let mode: '404' | '503' | '200' = '404'

    const fetcher = vi.fn<typeof fetch>(async () => {
      if (mode !== '200') {
        return new Response(null, { status: Number(mode) })
      }

      return new Response(JSON.stringify(bootstrapPayload({ revision: 11 })), {
        status: 200,
        headers: { 'content-type': 'application/json', etag: '"mb1-11-ok"' }
      })
    })

    const { relay } = wiredRelay(fetcher, { now: () => clock, device: laptop })

    // Cold 404 returns explicit error (no legacy fallback fan-out, no permanent latch).
    const coldFailed = await relay.readPlans(principal)
    expect(coldFailed?.status).toBe('error')
    expect(coldFailed?.errorCode).toBe('bootstrap_404')

    // Next trigger recovers after error cooldown on 200.
    clock += MODEL_BOOTSTRAP_ERROR_COOLDOWN_MS + 1
    mode = '200'
    const recovered = await relay.readPlans(principal)
    expect(recovered?.status).toBe('ok')
    expect(recovered?.selection).toEqual({ ...codex, revision: 3 })

    // Warm refresh 503 preserves last verified snapshot as stale_cached.
    clock += MODEL_BOOTSTRAP_TTL_MS + 1_000
    mode = '503'
    const stale = await relay.readPlans(principal)
    expect(stale?.status).toBe('stale_cached')
    expect(stale?.errorCode).toBe('bootstrap_503')
    expect(stale?.selection).toEqual({ ...codex, revision: 3 })
    expect(stale?.machines?.codex?.[0]?.id).toBe(laptop)

    // Subsequent 200 recovers back to ok after error cooldown.
    clock += MODEL_BOOTSTRAP_ERROR_COOLDOWN_MS + 1
    mode = '200'
    const okAgain = await relay.readPlans(principal)
    expect(okAgain?.status).toBe('ok')
    expect(fetcher).toHaveBeenCalledTimes(4)
  })

  it('P1-1: drops in-flight bootstrap response on cross-account switch', async () => {
    let scope = { accountKey: 'acct-A', generation: 1 }
    let resolveFetch!: (response: Response) => void
    const fetcher = vi.fn<typeof fetch>(
      () => new Promise<Response>(resolve => { resolveFetch = resolve })
    )

    const { relay, coordinator } = wiredRelay(fetcher, { scope: () => scope, device: laptop })

    const inflight = relay.readPlans(principal, 0)
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1))

    // Account switches mid-flight before GET resolves.
    scope = { accountKey: 'acct-B', generation: 2 }
    coordinator.activate(scope)
    resolveFetch(new Response(JSON.stringify(bootstrapPayload({ revision: 99 })), {
      status: 200,
      headers: { 'content-type': 'application/json', etag: '"mb1-99-a"' }
    }))

    expect(await inflight).toBeNull()
  })

  it('P1-7: deduplicates concurrent reads across surface revisions into 1 GET', async () => {
    let resolveFetch!: (response: Response) => void
    const fetcher = vi.fn<typeof fetch>(
      () => new Promise<Response>(resolve => { resolveFetch = resolve })
    )

    const { relay } = wiredRelay(fetcher, { device: laptop })

    const r0 = relay.readPlans(principal, 0)
    const r1 = relay.readPlans(principal, 1)
    const r2 = relay.readPlans(other, 2)

    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1))
    resolveFetch(new Response(JSON.stringify(bootstrapPayload({ revision: 15 })), {
      status: 200,
      headers: { 'content-type': 'application/json', etag: '"mb1-15-ok"' }
    }))

    const [p0, p1, p2] = await Promise.all([r0, r1, r2])
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(p0?.selection).toEqual({ ...codex, revision: 3 })
    expect(p1?.selection).toEqual({ ...codex, revision: 3 })
    expect(p2?.selection).toEqual({ ...claude, revision: 4 })
  })

  it.each([17, 32, 64, 80])('reads %i eligible models across Macs in one bootstrap', async count => {
    const models = Array.from({ length: count }, (_, index) => ({ id: 'model-' + index, displayName: 'Model ' + index }))
    const devices = Array.from({ length: Math.ceil(count / 16) }, (_, index) =>
      '00000000-0000-4000-8000-0000000000a' + (index + 1)
    )

    const facts = devices.map((deviceServiceId, index) => ({
      deviceServiceId, status: 'connected', observedAt: NOW, models: models.slice(index * 16, index * 16 + 16)
    }))
    const base = makeBootstrap({ plans: { codex: accountPlan('codex', facts, devices) } })
    const row = { plan: 'codex', status: 'selectable', machines: devices, models }
    const payload = { ...base, agents: [{ ...base.agents[0], planEligibility: { plans: [row] } }] }
    const fetcher = vi.fn<typeof fetch>(async () => Response.json(payload))
    const { relay } = wiredRelay(fetcher, { device: laptop })
    const result = await relay.readPlans(principal)

    expect(fetcher).toHaveBeenCalledOnce()
    expect(result?.status).toBe('ok')
    expect(result?.plans.codex?.models?.map(model => model.id)).toEqual(models.map(model => model.id))
    expect(result?.machines?.codex?.map(machine => machine.models)).toEqual(facts.map(fact => fact.models.map(model => model.id)))
  })

  it('keeps each Mac fact capped at 16 and rejects unnegotiated model fields', () => {
    const models = Array.from({ length: 17 }, (_, index) => ({ id: 'model-' + index, displayName: 'Model ' + index }))
    const base = makeBootstrap()
    const row = { plan: 'codex', status: 'selectable', machines: [laptop] }
    const acceptsFact = (count: number) => {
      const fact = { deviceServiceId: laptop, status: 'connected', observedAt: NOW, models: models.slice(0, count) }

      return AgentModelBootstrapSchema.safeParse(makeBootstrap({
        plans: { codex: accountPlan('codex', [fact], [laptop]) }
      })).success
    }

    expect(acceptsFact(16)).toBe(true)
    expect(acceptsFact(17)).toBe(false)

    for (const extra of [{ isLegacy: true }, { shortName: 'Model' }]) {
      const invalid = { ...row, models: [{ ...models[0], ...extra }] }

      expect(AgentModelBootstrapSchema.safeParse({
        ...base, agents: [{ ...base.agents[0], planEligibility: { plans: [invalid] } }]
      }).success).toBe(false)
    }
  })

  it('projects realistic Platform bootstrap payload with non-empty UUID-string rankedMachines & planEligibility.machines, non-v4 UUIDs, and non-ASCII displayName', async () => {
    const macA = '11a1b2c3-d4e5-0f10-1a2b-3c4d5e6f7a11'
    const macB = '22b2c3d4-e5f6-0a20-2b3c-4d5e6f7a8b22'
    const agentNonV4 = '33c3d4e5-f6a7-0b30-3c4d-5e6f7a8b9c33'

    const model = {
      id: 'gpt-6.2-astra',
      displayName: 'GPT-6.2 Astra — Tiếng Việt',
      efforts: ['low', 'medium', 'high'] as const,
      defaultEffort: 'medium' as const
    }

    const payload = {
      profile: 'atum.agent-model-bootstrap/1',
      issuedAt: NOW,
      snapshotRevision: 21,
      agents: [
        {
          agentPrincipal: agentNonV4,
          cloudOffer: {},
          destinations: {},
          workSelection: {
            revision: 5,
            selection: { provider: 'atum-work', plan: 'codex', model: model.id, deviceServiceId: macA },
            efforts: ['low', 'medium', 'high']
          },
          planEligibility: {
            plans: [
              { plan: 'codex', status: 'selectable', models: [model], machines: [macA, macB] },
              { plan: 'claude', status: 'unavailable', models: [], machines: [macA] },
              { plan: 'antigravity', status: 'unavailable', models: [], machines: [] },
              { plan: 'opencode-go', status: 'connect', models: [], machines: [macB] }
            ]
          },
          homePlacementSummary: null
        }
      ],
      accountSnapshot: {
        profile: 'atum.work-account-snapshot/1',
        issuedAt: NOW,
        snapshotRevision: 21,
        accountConsent: { state: 'on', alsoWhenScheduled: false, revision: 1, grantedAt: NOW - 60_000, pausedPlans: [] },
        plans: {
          codex: {
            ...accountPlan('codex', [
              { deviceServiceId: macA, status: 'connected', observedAt: NOW - 5_000, displayName: 'MacBook Pro', lastHeartbeatAt: NOW - 2_000, avgRttMs: 28, models: [model] },
              { deviceServiceId: macB, status: 'connected', observedAt: NOW - 5_000, displayName: 'Mac mini', lastHeartbeatAt: NOW - 3_000, avgRttMs: 41, models: [model] }
            ], [macA, macB]),
            rankedMachines: [macA, macB]
          },
          claude: { ...accountPlan('claude', [], [macA]), rankedMachines: [macA] },
          antigravity: { ...accountPlan('antigravity', []), rankedMachines: [] },
          'opencode-go': { ...accountPlan('opencode-go', [], [macB]), rankedMachines: [macB] }
        },
        accountConnections: { profile: 'atum.account-connections/1', connections: [] },
        subscriptions: { chatGptRelay: {}, openCodeGo: {} }
      }
    }

    const fetcher = vi.fn<typeof fetch>(async () =>
      new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'content-type': 'application/json', etag: '"mb1-21-real"' }
      })
    )

    const { relay } = wiredRelay(fetcher, { device: macA })
    const plans = await relay.readPlans(agentNonV4)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(plans?.status).toBe('ok')
    expect(plans?.selection).toEqual({ provider: 'atum-work', plan: 'codex', model: model.id, deviceServiceId: macA, revision: 5 })
    expect(plans?.machines?.codex).toEqual([
      { id: macA, name: 'MacBook Pro', kind: 'laptop', online: true, liveness: 'online', livenessSource: 'heartbeat', lastHeartbeatAt: NOW - 2_000, models: [model.id], thisMac: true },
      { id: macB, name: 'Mac mini', kind: 'mac-mini', online: true, liveness: 'online', livenessSource: 'heartbeat', lastHeartbeatAt: NOW - 3_000, models: [model.id] }
    ])
    expect(plans?.plans.codex?.models?.[0]?.displayName).toBe(model.displayName)
  })

  it('falls back cleanly to work_selection_read on cold bootstrap_bad_schema while preserving account-switch fences', async () => {
    let scope = { accountKey: 'acct-1', generation: 1 }
    let releaseSelection!: (response: Response) => void
    let selectionCalls = 0

    const fetcher = vi.fn<typeof fetch>(async (url, init) => {
      if (String(url).includes('/agents/model-bootstrap')) {
        return new Response(JSON.stringify({ profile: 'malformed-bootstrap' }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      }

      selectionCalls += 1
      expect(init?.method).toBe('POST')

      if (selectionCalls === 1) {
        return Response.json({ revision: 6, selection: claude, efforts: ['low', 'medium', 'high'] })
      }

      return new Promise<Response>(resolve => { releaseSelection = resolve })
    })

    const { relay, coordinator } = wiredRelay(fetcher, { scope: () => scope, device: laptop })

    // 1. Cold bootstrap_bad_schema falls back to work_selection_read and surfaces honest stale_cached status.
    const fallbackPlans = await relay.readPlans(principal)
    expect(fallbackPlans).toMatchObject({
      ...catalog,
      selection: { ...claude, revision: 6 },
      selectionRevision: 6,
      efforts: ['low', 'medium', 'high'],
      status: 'stale_cached',
      errorCode: 'bootstrap_bad_schema'
    })
    expect(selectionCalls).toBe(1)

    // 2. Account switch mid-fallback drops stale selection response cleanly.
    const inflight = relay.readPlans(principal)
    await vi.waitFor(() => expect(selectionCalls).toBe(2))

    scope = { accountKey: 'acct-2', generation: 2 }
    coordinator.activate(scope)
    releaseSelection(Response.json({ revision: 7, selection: codex }))

    expect(await inflight).toBeNull()
  })

  it('propagates 401 bearer force-refresh through ownerOptions for work_selection_read and work_selection_set', async () => {
    const bearer = vi.fn(async (request?: { forceRefresh?: boolean; refused?: string }) =>
      request?.forceRefresh ? 'refreshed-selection-bearer' : 'stale-selection-bearer'
    )
    const seenAuth: (string | null)[] = []
    const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
      const auth = new Headers(init?.headers).get('authorization')
      seenAuth.push(auth)

      if (auth === 'Bearer stale-selection-bearer') {
        return new Response(null, { status: 401 })
      }

      const body = JSON.parse(String(init?.body)) as { operation: string }

      if (body.operation === 'work_selection_read') {
        return Response.json({ revision: 1, selection: null })
      }

      return Response.json({ provider: 'atum-work', plan: 'antigravity', model: 'gemini-4-neon', revision: 2 })
    })

    const relay = createOwnerRelay(
      async () => catalog,
      () => ({ endpoint: 'https://api.example.test/api/matrix/v1/device-services', bearer, fetch: fetcher })
    )

    const saved = await relay.select(principal, 'gemini-4-neon', 'antigravity')
    expect(saved).toEqual({ provider: 'atum-work', plan: 'antigravity', model: 'gemini-4-neon', revision: 2 })
    expect(bearer).toHaveBeenCalledWith({ forceRefresh: true, refused: 'stale-selection-bearer' })
    // Refreshed bearer is reused for the subsequent work_selection_set without another 401!
    expect(seenAuth).toEqual([
      'Bearer stale-selection-bearer',
      'Bearer refreshed-selection-bearer',
      'Bearer refreshed-selection-bearer'
    ])
  })
})
