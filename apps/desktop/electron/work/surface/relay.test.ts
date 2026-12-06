import { describe, expect, it, vi } from 'vitest'

import { createOwnerRelay } from './relay'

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
  thisDevice?: string
) {
  const queue = [...replies]

  const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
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
  }), () => NOW, undefined, () => thisDevice)

  return {
    relay,
    bearer,
    fetcher,
    requests: () => fetcher.mock.calls
      .map(([, init]) => JSON.parse(init?.body as string) as { operation: string })
      .filter(body => body.operation !== 'work_subscription_read')
  }
}

describe('owner plan selection', () => {
  it('shares one live account plan read across assistants and reads their selections independently', async () => {
    const other = '00000000-0000-4000-8000-00000000b002'
    const { relay, fetcher, requests } = ownerRelay([
      Response.json({ selection: codex, revision: 1 }),
      Response.json({ selection: claude, revision: 2 }),
      Response.json({ selection: null, revision: 3 })
    ])

    const [first, second] = await Promise.all([relay.readPlans(principal, 5), relay.readPlans(other, 5)])

    expect(first?.selection).toEqual({ ...codex, revision: 1 })
    expect(second?.selection).toEqual({ ...claude, revision: 2 })
    expect(requests()).toEqual([read, { ...read, agentPrincipal: other }])
    expect(fetcher).toHaveBeenCalledTimes(6)

    await relay.readPlans(principal, 5)
    expect(fetcher).toHaveBeenCalledTimes(11)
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

    expect(await relay.readPlans(principal)).toEqual({ ...catalog, selection: { ...claude, revision: 2 }, selectionRevision: 2 })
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

    expect(await relay.readPlans(principal)).toEqual({ ...catalog, selection: { ...claude, revision: 2 }, selectionRevision: 2 })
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
