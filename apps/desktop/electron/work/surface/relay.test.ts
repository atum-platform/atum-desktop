import { describe, expect, it, vi } from 'vitest'

import { createOwnerRelay, WORK_RELAY_CACHE_TTL_MS } from './relay'

const principal = '00000000-0000-4000-8000-00000000b001'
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

/** The account's plan read for one plan (`work_subscription_read`): its consent and each Mac's fact. */
function accountRead(
  provider: 'codex' | 'claude' | 'antigravity',
  facts: readonly Record<string, unknown>[],
  devices: readonly string[] = []
) {
  return {
    issuedAt: NOW,
    consent: { provider, state: devices.length ? 'on' : 'off', agents: 'all', devices: [...devices], alsoWhenScheduled: false, revision: 1 },
    facts: facts.map(fact => ({ provider, ...fact }))
  }
}

/**
 * The device-services endpoint: selection reads and writes answer in order; the account's plan
 * reads answer by plan (absent is a 404, as for an account that reports no plans).
 */
function ownerRelay(
  replies: Response[],
  account: Partial<Record<string, unknown>> = {},
  catalogValue: typeof catalog | Record<string, unknown> = catalog,
  thisDevice?: string,
  options?: { bootstrapV2?: boolean; now?: () => number }
) {
  const queue = [...replies]

  const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
    if ((init?.method ?? 'GET').toUpperCase() === 'GET') {
      return new Response(null, { status: 404 })
    }

    const body = JSON.parse(init?.body as string) as { operation: string; provider?: string }

    if (body.operation === 'work_subscription_read') {
      const reply = body.provider ? account[body.provider] : undefined

      return reply ? Response.json(reply) : new Response(null, { status: 404 })
    }

    return queue.shift() ?? new Response(null, { status: 500 })
  })

  const bearer = vi.fn(async () => 'synthetic-test-bearer')
  const relay = createOwnerRelay(async () => catalogValue as typeof catalog, () => ({
    endpoint: 'https://example.test/device-services', bearer, fetch: fetcher
  }), options?.now ?? (() => NOW), undefined, () => thisDevice, {
    bootstrapV2: () => options?.bootstrapV2 ?? false
  })

  return {
    relay,
    bearer,
    fetcher,
    requests: () => fetcher.mock.calls
      .filter(([, init]) => (init?.method ?? 'GET').toUpperCase() === 'POST')
      .map(([, init]) => JSON.parse(init?.body as string) as { operation: string })
      .filter(body => body.operation !== 'work_subscription_read')
  }
}

describe('owner plan selection', () => {
  it('shares one live account plan read across assistants with 30 s TTL caching and re-reads after TTL expiry', async () => {
    const other = '00000000-0000-4000-8000-00000000b002'
    let clock = NOW
    const { relay, fetcher, requests } = ownerRelay([
      Response.json({ selection: codex, revision: 1 }),
      Response.json({ selection: claude, revision: 2 }),
      Response.json({ selection: null, revision: 3 }),
      Response.json({ selection: null, revision: 4 })
    ], {}, catalog, undefined, { now: () => clock })

    const [first, second] = await Promise.all([relay.readPlans(principal, 5), relay.readPlans(other, 5)])

    expect(first?.selection).toEqual({ ...codex, revision: 1 })
    expect(second?.selection).toEqual({ ...claude, revision: 2 })
    expect(requests()).toEqual([read, { ...read, agentPrincipal: other }])
    expect(fetcher).toHaveBeenCalledTimes(6)

    // Within 30 s TTL: reuses cached account plans (only selection read runs).
    await relay.readPlans(principal, 5)
    expect(fetcher).toHaveBeenCalledTimes(7)

    // Past 30 s TTL: refreshes account plans too.
    clock += WORK_RELAY_CACHE_TTL_MS
    await relay.readPlans(principal, 5)
    expect(fetcher).toHaveBeenCalledTimes(12)
  })

  it.each(['revision', 'bearer'] as const)('starts a separate account plan read when the %s changes', async key => {
    const { relay, fetcher, bearer } = ownerRelay([
      Response.json({ selection: null, revision: 1 }),
      Response.json({ selection: null, revision: 2 }),
      Response.json({ selection: null, revision: 3 })
    ])
    let finish!: () => void
    const waiting = new Promise<void>(resolve => {finish = resolve})
    const original = fetcher.getMockImplementation()!
    fetcher.mockImplementation(async (...args) => {
      const body = JSON.parse(args[1]?.body as string) as { operation: string }
      if (body.operation === 'work_subscription_read') {await waiting}

      return original(...args)
    })

    const first = relay.readPlans(principal, 5)
    try {
      await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(5))
      if (key === 'bearer') {bearer.mockResolvedValue('rotated-test-bearer')}
      const second = relay.readPlans(principal, key === 'revision' ? 6 : 5)
      await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(10))
      if (key === 'bearer') {bearer.mockResolvedValue('synthetic-test-bearer')}
      const again = relay.readPlans(principal, 5)
      await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(11))
      finish()
      await Promise.all([second, again])
    } finally {
      finish()
      await first
    }
  })

  it('negotiates model efforts for the legacy plans and keeps the Go catalog effort-free', async () => {
    const { relay, fetcher } = ownerRelay([Response.json({ selection: null, revision: 0 })])

    await relay.readPlans(principal)

    const reads = fetcher.mock.calls
      .map(([, init]) => ({ body: JSON.parse(init?.body as string), headers: new Headers(init?.headers) }))
      .filter(({ body }) => body.operation === 'work_subscription_read')

    expect(reads.map(({ body }) => [body.provider, body.modelEfforts])).toEqual([
      ['codex', true], ['claude', true], ['antigravity', true], ['opencode-go', undefined]
    ])
    expect(reads.every(({ headers }) => headers.get('x-atum-work-opencode-go') === '1')).toBe(true)
  })

  it('restores the server selection and uses its revision after startup', async () => {
    const snapshot = { selection: claude, revision: 2 }
    const saved = { ...codex, revision: 3 }
    const { relay, requests } = ownerRelay([Response.json(snapshot), Response.json(snapshot), Response.json(saved)])

    expect(await relay.readPlans(principal)).toEqual({ ...catalog, selection: { ...claude, revision: 2 }, selectionRevision: 2, status: 'ok' })
    expect(await relay.select(principal, codex.model)).toEqual(saved)
    expect(requests()).toEqual([read, read, write(2)])
  })

  it.each([0, 7])('writes a first-run selection against the observed empty revision %i', async revision => {
    const saved = { ...codex, revision: revision + 1 }
    const { relay, requests, bearer } = ownerRelay([Response.json({ selection: null, revision }), Response.json(saved)])
    const plans = await relay.readPlans(principal)

    expect(bearer).toHaveBeenCalledOnce()
    expect(plans?.selectionRevision).toBe(revision)
    expect(await relay.select(principal, codex.model, 'codex', undefined, plans?.selectionRevision)).toEqual(saved)
    expect(requests()).toEqual([read, write(revision)])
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
      claude: accountRead('claude', [
        { deviceServiceId: laptop, status: 'connected', observedAt: NOW, models: [first] },
        { deviceServiceId: mini, status: 'connected', observedAt: NOW, models: [second, haiku] }
      ], [laptop, mini])
    }
    const { relay } = ownerRelay([Response.json({ revision: 0, selection: null })], account,
      { published: true, plans: { claude: { state: 'connected', models: [first] } } }, laptop)

    expect((await relay.readPlans(principal))?.plans.claude?.models).toEqual([
      { ...opus, efforts: ['low', 'high'] },
      haiku
    ])

    const pinned = ownerRelay([Response.json({ revision: 1, selection: { ...claude, deviceServiceId: mini } })], account)
    expect((await pinned.relay.readPlans(principal))?.plans.claude?.models).toEqual([second, haiku])
  })

  it('lists every Mac that reports a plan, on while it reported within the hour and off once it went quiet', async () => {
    const { relay } = ownerRelay([Response.json({ revision: 1, selection: null })], {
      codex: accountRead('codex', [
        { deviceServiceId: laptop, status: 'connected', observedAt: NOW - 5 * 60_000, displayName: 'MacBook Air', models: [sol] },
        { deviceServiceId: mini, status: 'connected', observedAt: NOW - 3 * 60 * 60_000, displayName: 'Mac mini', models: [sol] }
      ], [laptop, mini])
    })

    const plans = await relay.readPlans(principal)

    expect(plans?.machines?.codex).toEqual([
      { id: laptop, name: 'MacBook Air', kind: 'laptop', online: true, models: [sol.id] },
      { id: mini, name: 'Mac mini', kind: 'mac-mini', online: false, models: [sol.id] }
    ])
    expect(plans?.machines?.claude).toBeUndefined()
  })

  it('marks the Mac the window runs on, so the place icon can prefer it (owner 2026-11-29)', async () => {
    const { relay } = ownerRelay([Response.json({ revision: 1, selection: null })], {
      codex: accountRead('codex', [
        { deviceServiceId: laptop, status: 'connected', observedAt: NOW, displayName: 'MacBook Air' },
        { deviceServiceId: mini, status: 'connected', observedAt: NOW, displayName: 'Mac mini' }
      ])
    }, catalog, laptop)

    const plans = await relay.readPlans(principal)

    expect(plans?.machines?.codex?.map(machine => [machine.id, machine.thisMac])).toEqual([[laptop, true], [mini, undefined]])
  })

  it('shows only the Macs the owner allowed once a plan is allowed on some', async () => {
    const { relay } = ownerRelay([Response.json({ revision: 1, selection: null })], {
      codex: accountRead('codex', [
        { deviceServiceId: laptop, status: 'connected', observedAt: NOW, displayName: 'MacBook Air' },
        { deviceServiceId: mini, status: 'connected', observedAt: NOW, displayName: 'Mac mini' }
      ], [mini])
    })

    expect((await relay.readPlans(principal))?.machines?.codex?.map(machine => machine.id)).toEqual([mini])
  })

  it('offers a plan another Mac serves while this Mac lacks it, and keeps this Mac\u2019s own catalog first', async () => {
    const { relay } = ownerRelay([Response.json({ revision: 1, selection: null })], {
      claude: accountRead('claude', [
        { deviceServiceId: mini, status: 'connected', observedAt: NOW, displayName: 'Mac mini', models: [opus] }
      ]),
      codex: accountRead('codex', [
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
    const { relay } = ownerRelay([Response.json({ revision: 0, selection: null })], {
      claude: accountRead('claude', [connected, ...others])
    }, { published: true, plans: { claude: { state: 'disconnected' } } }, laptop)

    const plans = await relay.readPlans(principal)
    expect(plans?.machines?.claude?.find(mac => mac.thisMac)?.online).toBe(false)
    expect(plans?.plans.claude).toEqual(remote ? { state: 'connected', models: [opus] } : { state: 'disconnected' })
  })

  it('excludes a locally signed-out Mac from another Mac’s model effort levels', async () => {
    const remoteOpus = { ...opus, efforts: ['low', 'high'], defaultEffort: 'high' }
    const { relay } = ownerRelay([Response.json({ revision: 0, selection: null })], {
      claude: accountRead('claude', [
        { deviceServiceId: laptop, status: 'connected', observedAt: NOW, models: [opus] },
        { deviceServiceId: mini, status: 'connected', observedAt: NOW, models: [remoteOpus] }
      ])
    }, { published: true, plans: { claude: { state: 'disconnected' } } }, laptop)

    const plans = await relay.readPlans(principal)
    expect(plans?.plans.claude).toEqual({ state: 'connected', models: [remoteOpus] })
  })

  it('still reads the selection when the account\u2019s plan facts cannot be read', async () => {
    const { relay } = ownerRelay([Response.json({ revision: 2, selection: claude })])

    expect(await relay.readPlans(principal)).toEqual({ ...catalog, selection: { ...claude, revision: 2 }, selectionRevision: 2, status: 'ok' })
  })
})

describe('a thinking level with a plan selection', () => {
  it('offers levels only once the platform advertises them, and writes the chosen level with the model', async () => {
    const saved = { ...codex, effort: 'high', revision: 3 }

    const { relay, requests, fetcher } = ownerRelay([
      Response.json({ revision: 2, selection: { ...codex, effort: 'low' }, efforts: ['low', 'medium', 'high'] }),
      Response.json({ revision: 2, selection: null }),
      Response.json(saved)
    ])

    const plans = await relay.readPlans(principal)

    expect(plans?.efforts).toEqual(['low', 'medium', 'high'])
    const headers = new Headers(fetcher.mock.calls[0]?.[1]?.headers)
    expect(headers.get('x-atum-work-selection-effort')).toBe('2')
    expect(headers.get('x-atum-work-opencode-go')).toBe('1')
    expect(plans?.selection).toEqual({ ...codex, effort: 'low', revision: 2 })
    expect(await relay.select(principal, codex.model, 'codex', 'high')).toEqual(saved)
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

describe('consolidated model-bootstrap v2, 304 ETag, 30 s TTL, 404 fallback, liveness, and zero error-as-empty', () => {
  const other = '00000000-0000-4000-8000-00000000b002'

  function bootstrapPayload(overrides?: {
    revision?: number
    liveness?: 'online' | 'degraded' | 'sleeping' | 'offline'
    livenessSource?: 'heartbeat' | 'legacy_fact'
    lastHeartbeatAt?: number
  }) {
    const rev = overrides?.revision ?? 10
    const liveness = overrides?.liveness ?? 'online'
    const livenessSource = overrides?.livenessSource ?? 'heartbeat'
    const lastHeartbeatAt = livenessSource === 'heartbeat' ? (overrides?.lastHeartbeatAt ?? NOW - 10_000) : undefined
    const makePlan = (plan: 'codex' | 'claude' | 'antigravity' | 'opencode-go', withFact = false) => ({
      consent: { provider: plan, state: 'on' as const, agents: 'all' as const, devices: [laptop, mini], alsoWhenScheduled: false, revision: 1 },
      facts: withFact
        ? [{
            deviceServiceId: laptop,
            provider: plan,
            status: 'connected' as const,
            observedAt: NOW - 120_000,
            displayName: 'MacBook Pro',
            liveness,
            livenessSource,
            ...(lastHeartbeatAt !== undefined ? { lastHeartbeatAt } : {}),
            models: [{ id: 'gpt-6.2-astra', displayName: 'GPT-6.2 Astra', efforts: ['low', 'medium', 'high'], defaultEffort: 'medium' }]
          }]
        : [],
      rankedMachines: []
    })

    return {
      profile: 'atum.agent-model-bootstrap/1' as const,
      issuedAt: NOW,
      snapshotRevision: rev,
      agents: [
        {
          agentPrincipal: principal,
          cloudOffer: {},
          destinations: {},
          workSelection: { revision: 3, selection: codex, efforts: ['low', 'medium', 'high'] },
          planEligibility: { plans: [] },
          homePlacementSummary: null
        },
        {
          agentPrincipal: other,
          cloudOffer: {},
          destinations: {},
          workSelection: { revision: 4, selection: claude, efforts: ['low', 'medium', 'high'] },
          planEligibility: { plans: [] },
          homePlacementSummary: null
        }
      ],
      accountSnapshot: {
        profile: 'atum.work-account-snapshot/1' as const,
        issuedAt: NOW,
        snapshotRevision: rev,
        accountConsent: { state: 'on' as const, alsoWhenScheduled: false, revision: 1, grantedAt: NOW - 60_000, pausedPlans: [] },
        plans: {
          codex: makePlan('codex', true),
          claude: makePlan('claude', false),
          antigravity: makePlan('antigravity', false),
          'opencode-go': makePlan('opencode-go', false)
        },
        accountConnections: { profile: 'atum.account-connections/1', connections: [] },
        subscriptions: { chatGptRelay: {}, openCodeGo: {} }
      }
    }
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

    const relay = createOwnerRelay(
      async () => catalog,
      () => ({ endpoint: 'https://example.test/api/matrix/v1/device-services', bearer: async () => 'synthetic-test-bearer', fetch: fetcher }),
      () => clock,
      undefined,
      () => laptop,
      { bootstrapV2: () => true }
    )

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
    clock += WORK_RELAY_CACHE_TTL_MS - 1_000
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

    const relay = createOwnerRelay(
      async () => catalog,
      () => ({ endpoint: 'https://example.test/api/matrix/v1/device-services', bearer: async () => 'synthetic-test-bearer', fetch: fetcher }),
      () => NOW,
      undefined,
      () => mini,
      { bootstrapV2: () => true }
    )

    const plans = await relay.readPlans(principal)
    expect(plans?.machines?.codex?.[0]).toMatchObject({
      id: laptop,
      online: false,
      liveness: 'sleeping',
      livenessSource: 'heartbeat'
    })
  })

  it('falls back cleanly to legacy endpoints when model-bootstrap returns 404', async () => {
    const methods: string[] = []
    const fetcher = vi.fn<typeof fetch>(async (url, init) => {
      const method = (init?.method ?? 'GET').toUpperCase()
      methods.push(`${method} ${new URL(String(url)).pathname}`)

      if (method === 'GET') {
        return new Response(null, { status: 404 })
      }

      const body = JSON.parse(String(init?.body)) as { operation: string }
      if (body.operation === 'work_selection_read') {
        return Response.json({ revision: 7, selection: claude })
      }

      return new Response(null, { status: 404 })
    })

    const relay = createOwnerRelay(
      async () => catalog,
      () => ({ endpoint: 'https://example.test/api/matrix/v1/device-services', bearer: async () => 'synthetic-test-bearer', fetch: fetcher }),
      () => NOW,
      undefined,
      () => laptop,
      { bootstrapV2: () => true }
    )

    const first = await relay.readPlans(principal, 1)
    expect(first?.selection).toEqual({ ...claude, revision: 7 })
    expect(methods[0]).toBe('GET /api/matrix/v1/agents/model-bootstrap')

    // Subsequent reads remember 404 and skip model-bootstrap.
    await relay.readPlans(principal, 2)
    expect(methods.filter(line => line.startsWith('GET'))).toHaveLength(1)
  })

  it('never swallows 500/network errors into empty state: preserves last verified snapshot as stale_cached or returns explicit error', async () => {
    let clock = NOW
    let fail = false

    const fetcher = vi.fn<typeof fetch>(async () => {
      if (fail) {
        return new Response(null, { status: 503 })
      }

      return new Response(JSON.stringify(bootstrapPayload({ revision: 11 })), {
        status: 200,
        headers: { 'content-type': 'application/json', etag: '"mb1-11-ok"' }
      })
    })

    // Cold error with nothing cached returns explicit error status (never silent undefined).
    fail = true
    const coldRelay = createOwnerRelay(
      async () => catalog,
      () => ({ endpoint: 'https://example.test/api/matrix/v1/device-services', bearer: async () => 'synthetic-test-bearer', fetch: fetcher }),
      () => clock,
      undefined,
      () => laptop,
      { bootstrapV2: () => true }
    )
    const coldFailed = await coldRelay.readPlans(principal)
    expect(coldFailed?.status).toBe('error')
    expect(coldFailed?.errorCode).toBe('bootstrap_503')

    // Warm refresh failure preserves last verified snapshot with status: 'stale_cached'.
    fail = false
    const warmRelay = createOwnerRelay(
      async () => catalog,
      () => ({ endpoint: 'https://example.test/api/matrix/v1/device-services', bearer: async () => 'synthetic-test-bearer', fetch: fetcher }),
      () => clock,
      undefined,
      () => laptop,
      { bootstrapV2: () => true }
    )
    const initial = await warmRelay.readPlans(principal)
    expect(initial?.status).toBe('ok')
    expect(initial?.selection).toEqual({ ...codex, revision: 3 })

    clock += WORK_RELAY_CACHE_TTL_MS + 1_000
    fail = true
    const stale = await warmRelay.readPlans(principal)
    expect(stale?.status).toBe('stale_cached')
    expect(stale?.errorCode).toBe('bootstrap_503')
    expect(stale?.selection).toEqual({ ...codex, revision: 3 })
    expect(stale?.machines?.codex?.[0]?.id).toBe(laptop)
  })

  it('P1-5: falls back cleanly to legacy endpoints on HTTP 400 from older Shells', async () => {
    const methods: string[] = []
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input))
      methods.push(`${init?.method ?? 'GET'} ${url.pathname}`)

      if (url.pathname.endsWith('/agents/model-bootstrap')) {
        return new Response(null, { status: 400 })
      }

      const body = JSON.parse(String(init?.body)) as { operation: string; provider?: string }

      if (body.operation === 'work_selection_read') {
        return Response.json({ revision: 7, selection: claude })
      }

      if (body.operation === 'work_subscription_read') {
        return Response.json({
          issuedAt: NOW,
          consent: { provider: body.provider ?? 'codex', state: 'on', agents: 'all', devices: [laptop], alsoWhenScheduled: false, revision: 1 },
          facts: []
        })
      }

      return new Response(null, { status: 404 })
    })

    const relay = createOwnerRelay(
      async () => catalog,
      () => ({ endpoint: 'https://example.test/api/matrix/v1/device-services', bearer: async () => 'synthetic-test-bearer', fetch: fetcher }),
      () => NOW,
      undefined,
      () => laptop,
      { bootstrapV2: () => true }
    )

    const first = await relay.readPlans(principal, 1)
    expect(first?.selection).toEqual({ ...claude, revision: 7 })
    expect(methods[0]).toBe('GET /api/matrix/v1/agents/model-bootstrap')

    await relay.readPlans(principal, 2)
    expect(methods.filter(line => line.startsWith('GET'))).toHaveLength(1)
  })

  it('P1-1: drops in-flight bootstrap response and skips onBootstrap/cache write on cross-account switch', async () => {
    let epoch = 'acct-A:1'
    let resolveFetch!: (response: Response) => void
    const onBootstrap = vi.fn()
    const fetcher = vi.fn<typeof fetch>(
      () => new Promise<Response>(resolve => { resolveFetch = resolve })
    )

    const relay = createOwnerRelay(
      async () => catalog,
      () => ({ endpoint: 'https://example.test/api/matrix/v1/device-services', bearer: async () => 'tok-shared', fetch: fetcher }),
      () => NOW,
      undefined,
      () => laptop,
      {
        bootstrapV2: () => true,
        accountEpoch: () => epoch,
        onBootstrap
      }
    )

    const inflight = relay.readPlans(principal, 0)
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1))

    // Account switches mid-flight before GET resolves.
    epoch = 'acct-B:2'
    resolveFetch(new Response(JSON.stringify(bootstrapPayload({ revision: 99 })), {
      status: 200,
      headers: { 'content-type': 'application/json', etag: '"mb1-99-a"' }
    }))

    expect(await inflight).toBeNull()
    expect(onBootstrap).not.toHaveBeenCalled()
  })

  it('P1-7: reuses seeded bootstrap and deduplicates concurrent reads across surface revisions into 1 GET', async () => {
    let resolveFetch!: (response: Response) => void
    const fetcher = vi.fn<typeof fetch>(
      () => new Promise<Response>(resolve => { resolveFetch = resolve })
    )

    const relay = createOwnerRelay(
      async () => catalog,
      () => ({ endpoint: 'https://example.test/api/matrix/v1/device-services', bearer: async () => 'synthetic-test-bearer', fetch: fetcher }),
      () => NOW,
      undefined,
      () => laptop,
      { bootstrapV2: () => true }
    )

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

  it('R2 P1-1: drops legacy fallback selection & account cache writes on mid-await cross-account switch', async () => {
    let epoch = 'acct-A:1'
    let releaseSelection!: () => void
    const selectionGate = new Promise<void>(resolve => { releaseSelection = resolve })
    let selectionCalls = 0
    let subscriptionCalls = 0

    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input))

      if (url.pathname.endsWith('/agents/model-bootstrap')) {
        return new Response(null, { status: 400 })
      }

      const body = JSON.parse(String(init?.body)) as { operation: string; provider?: string }

      if (body.operation === 'work_selection_read') {
        selectionCalls += 1
        if (selectionCalls === 1) {
          await selectionGate

          return Response.json({ revision: 9, selection: codex })
        }

        return Response.json({ revision: 2, selection: claude })
      }

      if (body.operation === 'work_subscription_read') {
        subscriptionCalls += 1

        return Response.json({
          issuedAt: NOW,
          consent: { provider: body.provider ?? 'codex', state: 'on', agents: 'all', devices: [laptop], alsoWhenScheduled: false, revision: 1 },
          facts: []
        })
      }

      return new Response(null, { status: 404 })
    })

    const relay = createOwnerRelay(
      async () => catalog,
      () => ({ endpoint: 'https://example.test/api/matrix/v1/device-services', bearer: async () => 'shared-tok', fetch: fetcher }),
      () => NOW,
      undefined,
      () => laptop,
      {
        bootstrapV2: () => true,
        accountEpoch: () => epoch
      }
    )

    const inflightA = relay.readPlans(principal, 1)
    await vi.waitFor(() => expect(selectionCalls).toBe(1))

    // Account switches mid-await while legacy work_selection_read is pending.
    epoch = 'acct-B:2'
    releaseSelection()

    // Old account's model MUST NOT be returned.
    expect(await inflightA).toBeNull()

    // New account read MUST NOT hit acct-A's account/selection cache — performs fresh legacy reads.
    const subsBeforeB = subscriptionCalls
    const resultB = await relay.readPlans(principal, 1)
    expect(resultB?.selection).toEqual({ ...claude, revision: 2 })
    expect(subscriptionCalls).toBeGreaterThan(subsBeforeB)
  })
})
