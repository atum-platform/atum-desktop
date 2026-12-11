import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { type PlanCapabilities, type PlanFactTarget, WorkPlanFacts } from './plan-facts'
import { createWorkConsentClient } from './platform'

const deviceServiceId = '00000000-0000-4000-8000-00000000d001'
const accountId = '00000000-0000-4000-8000-00000000a001'
const agent = '00000000-0000-4000-8000-00000000b001'
const roots: string[] = []
const models = [{ id: 'gpt-6.2-astra', displayName: 'GPT-6.2 Astra' }]

afterEach(() => {
  for (const root of roots.splice(0)) {rmSync(root, { recursive: true, force: true })}
})

interface RequestBody {
  operation: string
  deviceServiceId: string
  routeEpoch: number
  provider: string
  observedAt: number
  state: string
}

function acknowledges(body: RequestBody) {
  const { deviceServiceId, provider, observedAt, state } = body

  return Response.json({ deviceServiceId, provider, observedAt, state, recordedAt: observedAt })
}

function fixture(reply: (body: RequestBody) => Response | Promise<Response> = acknowledges, publishedEpoch?: number) {
  const root = mkdtempSync(join(tmpdir(), 'plan-facts-'))
  roots.push(root)
  const bodies: RequestBody[] = []
  const fetcher = vi.fn<typeof fetch>(async (_, options) => {
    if (!options?.body) {
      const work = publishedEpoch === undefined ? undefined : { gateId: { accountId, deviceServiceId, routeEpoch: publishedEpoch } }

      return Response.json({ deviceServices: [{ deviceServiceId, work }] })
    }
    const body = JSON.parse(String(options.body)) as RequestBody
    bodies.push(body)

    return reply(body)
  })
  const target: PlanFactTarget = {
    account: { key: 'fixture', root, accountId }, deviceServiceId, home: join('/Users', 'fixture'),
    platform: { endpoint: 'https://example.test/device-services', bearer: async () => 'fixture-bearer', fetch: fetcher }
  }

  return { root, target, bodies, fetcher }
}

describe('native Work plan facts', () => {
  it('confirms the selected plan while another provider is still reporting', async () => {
    let finish!: () => void
    const inFlight = new Promise<void>(resolve => {finish = resolve})
    const { root, target, bodies } = fixture(async body => {
      if (body.provider === 'claude') {await inFlight}

      return acknowledges(body)
    })
    const reporter = new WorkPlanFacts(root)
    const batch = reporter.refresh(target, async () => ({ claude: { state: 'disconnected' } }))
    await vi.waitFor(() => expect(bodies).toHaveLength(1))

    const selected = vi.fn()
    const saving = reporter.refresh(target, async () => ({ codex: { state: 'connected', models } }), 'codex').then(selected)

    try {
      await vi.waitFor(() => expect(selected).toHaveBeenCalledOnce())
      expect(bodies.map(body => body.provider)).toEqual(['claude', 'codex'])
    } finally {
      finish()
      await Promise.all([batch, saving])
    }
  })

  it('reports a newly signed-out plan after a pending connected report', async () => {
    let finish!: () => void
    const inFlight = new Promise<void>(resolve => {finish = resolve})
    const { root, target, bodies } = fixture(async body => {
      if (body.state === 'connected') {await inFlight}

      return acknowledges(body)
    })
    const reporter = new WorkPlanFacts(root)
    const connected = reporter.refresh(target, async () => ({ antigravity: { state: 'connected' } }))
    await vi.waitFor(() => expect(bodies).toHaveLength(1))
    const signedOut = reporter.refresh(target, async () => ({ antigravity: { state: 'disconnected' } }))

    finish()
    await Promise.all([connected, signedOut])
    expect(bodies.map(({ state }) => state)).toEqual(['connected', 'disconnected'])
  })

  it.each([undefined, 5])('enrolls metadata for a reporting refusal, using the published epoch %s when available', async epoch => {
    const { root, target, bodies } = fixture(body => {
      if (body.operation === 'work_enroll') {return Response.json({ deviceServiceId, work: null })}

      return bodies.some(item => item.operation === 'work_enroll')
        ? acknowledges(body) : new Response(null, { status: epoch === undefined ? 404 : 409 })
    }, epoch)
    const reporter = new WorkPlanFacts(root)
    const read = async () => ({ codex: { state: 'connected' as const, models } })

    await reporter.refresh(target, read)
    await reporter.refresh(target, read)

    expect(bodies).toEqual([
      expect.objectContaining({ operation: 'work_subscription_report', routeEpoch: 1 }),
      {
        operation: 'work_enroll', deviceServiceId, socketPath: expect.stringMatching(/^\/Users\/fixture\/\.atum\/w\/[a-f0-9]{12}\/g$/u),
        gateId: { accountId, deviceServiceId, routeEpoch: epoch ?? 1 }
      },
      expect.objectContaining({ operation: 'work_subscription_report', routeEpoch: epoch ?? 1, accountId, models })
    ])
  })

  it('says whether the platform\'s copy changed, so the window re-reads only after a sign-in change lands (REQ-RELAY-CHIP-AFTER-REAUTH)', async () => {
    let refuse = false
    const { root, target, bodies } = fixture(body => (refuse ? new Response(null, { status: 503 }) : acknowledges(body)))
    const reporter = new WorkPlanFacts(root)
    let plans: PlanCapabilities = { claude: { state: 'connected', models } }
    const read = async () => plans

    expect(await reporter.refresh(target, read, 'claude')).toBe(true)
    // An unchanged plan within the refresh window is not sent again.
    expect(await reporter.refresh(target, read, 'claude')).toBe(false)

    // The sign-in lapses, then the owner signs in again: each change is a new acknowledged fact.
    plans = { claude: { state: 'disconnected' } }
    expect(await reporter.refresh(target, read, 'claude')).toBe(true)
    // The first report of the new sign-in fails; the retry that lands is still the change.
    plans = { claude: { state: 'connected', models } }
    refuse = true
    await expect(reporter.refresh(target, read, 'claude')).rejects.toThrow('work_plan_fact_report_failed')
    refuse = false
    expect(await reporter.refresh(target, read, 'claude')).toBe(true)
    expect(await reporter.refresh(target, read, 'claude')).toBe(false)
    expect(bodies.map(body => body.state)).toEqual(['connected', 'disconnected', 'connected', 'connected'])

    // A plan the native read does not name is not reported.
    expect(await reporter.refresh(target, async () => ({}), 'codex')).toBe(false)
  })

  it('reports a landed change even when a sibling plan\'s report is refused in the same batch', async () => {
    let refuseCodex = true
    const { root, target, bodies } = fixture(body =>
      (refuseCodex && body.provider === 'codex' ? new Response(null, { status: 503 }) : acknowledges(body)))
    const reporter = new WorkPlanFacts(root)
    const read = async (): Promise<PlanCapabilities> => ({ claude: { state: 'connected', models }, codex: { state: 'connected', models } })

    // Claude's sign-in lands while Codex's report is refused: the change still reaches the caller.
    expect(await reporter.refresh(target, read)).toBe(true)
    // The refused plan was not recorded, so the next beat sends it again.
    refuseCodex = false
    expect(await reporter.refresh(target, read)).toBe(true)
    expect(await reporter.refresh(target, read)).toBe(false)
    expect(bodies.filter(body => body.provider === 'claude')).toHaveLength(1)
  })

  it('reuses a repair when another provider returns a delayed refusal for the same route', async () => {
    let finish!: () => void
    const inFlight = new Promise<void>(resolve => {finish = resolve})
    const { root, target, bodies } = fixture(async body => {
      if (body.operation === 'work_enroll') {return Response.json({ deviceServiceId, work: null })}
      const first = bodies.filter(row => row.provider === body.provider).length === 1

      if (!first) {return acknowledges(body)}
      if (body.provider === 'claude') {await inFlight}
      return new Response(null, { status: 404 })
    })
    const reporter = new WorkPlanFacts(root)
    const batch = reporter.refresh(target, async () => ({ claude: { state: 'disconnected' }, codex: { state: 'connected' } }))

    try {
      await vi.waitFor(() => expect(bodies.filter(body => body.provider === 'codex')).toHaveLength(2))
    } finally {
      finish()
      await batch
    }
    expect(bodies.filter(body => body.operation === 'work_enroll')).toHaveLength(1)
    expect(bodies.filter(body => body.provider === 'claude')).toHaveLength(2)
  })

  it('refreshes an unchanged plan after the device enrollment rotates', async () => {
    const { root, target, bodies } = fixture()
    const reporter = new WorkPlanFacts(root)
    const read = async () => ({ claude: { state: 'connected' as const } })

    await reporter.refresh({ ...target, enrollmentEpoch: 1 }, read)
    await reporter.refresh({ ...target, enrollmentEpoch: 1 }, read)
    expect(bodies).toHaveLength(1)

    await reporter.refresh({ ...target, enrollmentEpoch: 2 }, read)
    expect(bodies).toHaveLength(2)
    expect(bodies[1].observedAt).toBeGreaterThan(bodies[0].observedAt)
  })

  it('drains reports from the old enrollment before reporting a different plan on the new one', async () => {
    let finish!: () => void
    const inFlight = new Promise<void>(resolve => {finish = resolve})
    const { root, target, bodies } = fixture(async body => {
      if (body.provider === 'claude') {await inFlight}

      return acknowledges(body)
    })
    const reporter = new WorkPlanFacts(root)
    const old = reporter.refresh({ ...target, enrollmentEpoch: 1 }, async () => ({ claude: { state: 'connected' } }))
    await vi.waitFor(() => expect(bodies).toHaveLength(1))

    const read = vi.fn(async (): Promise<PlanCapabilities> => ({ codex: { state: 'connected' } }))
    const next = reporter.refresh({ ...target, enrollmentEpoch: 2 }, read, 'codex')

    try {
      await new Promise(resolve => setImmediate(resolve))
      expect(read).not.toHaveBeenCalled()
    } finally {
      finish()
      await Promise.all([old, next])
    }
    expect(bodies.map(body => body.provider)).toEqual(['claude', 'codex'])
  })

  it('reads the old opt-out and epoch, withdraws every plan, and persists the next opt-in outside the ledger', async () => {
    const { root, target, bodies } = fixture()
    const legacy = join(root, 'work', 'gate')
    mkdirSync(legacy, { recursive: true })
    const path = join(legacy, 'ledger.sqlite')
    const db = new DatabaseSync(path)
    db.exec("CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT); INSERT INTO meta VALUES ('route_epoch','7'), ('plan_fact_reporting','off')")
    db.close()

    const reporter = new WorkPlanFacts(root)
    const read = vi.fn(async () => ({ antigravity: { state: 'connected' as const } }))
    await reporter.refresh(target, read)

    expect(read).not.toHaveBeenCalled()
    expect(bodies.map(body => body.provider)).toEqual(['codex', 'claude', 'antigravity', 'opencode-go'])
    expect(bodies.every(body => body.state === 'disconnected' && body.routeEpoch === 7)).toBe(true)
    reporter.setEnabled(true)

    const restarted = new WorkPlanFacts(root)
    await restarted.refresh(target, read)
    expect(bodies.at(-1)).toMatchObject({ provider: 'antigravity', state: 'connected', routeEpoch: 7 })
    const history = new DatabaseSync(path, { readOnly: true })

    try {
      expect(history.prepare("SELECT v FROM meta WHERE k = 'plan_fact_reporting'").get()?.v).toBe('off')
    } finally {
      history.close()
    }
  })

  it('orders withdrawal after an in-flight report and retries an unacknowledged withdrawal', async () => {
    let finish!: () => void
    const inFlight = new Promise<void>(resolve => {finish = resolve})
    let refuseCodex = true
    const { root, target, bodies } = fixture(async body => {
      if (body.state === 'connected') {await inFlight}
      if (body.state === 'disconnected' && body.provider === 'codex' && refuseCodex) {
        return acknowledges({ ...body, state: 'connected', observedAt: body.observedAt - 1 })
      }

      return acknowledges(body)
    })
    const reporter = new WorkPlanFacts(root)
    const refresh = reporter.refresh(target, async () => ({ codex: { state: 'connected' } }))
    await vi.waitFor(() => expect(bodies).toHaveLength(1))
    reporter.setEnabled(false)
    const withdrawal = reporter.withdraw(target)
    expect(reporter.enabled()).toBe(false)
    try {
      await new Promise(resolve => setImmediate(resolve))
      expect(bodies).toHaveLength(1)
    } finally {
      finish()
    }
    await refresh
    await expect(withdrawal).rejects.toThrow('work_plan_fact_report_failed')
    refuseCodex = false
    await reporter.refresh(target, async () => {throw new Error('unexpected native read')})

    const codex = bodies.filter(body => body.provider === 'codex')
    expect(codex.map(body => body.state)).toEqual(['connected', 'disconnected', 'disconnected'])
    expect(codex[2].observedAt).toBeGreaterThan(codex[1].observedAt)
  })

  it('reads provider-scoped consent with the platform model-object catalog', async () => {
    const consent = { provider: 'codex', state: 'on', agents: [agent], devices: [deviceServiceId], alsoWhenScheduled: true, revision: 4 }
    const facts = [{ provider: 'codex', deviceServiceId, status: 'connected', models }]
    const { target, bodies } = fixture(() => Response.json({ issuedAt: 10, consent, facts }))

    await expect(createWorkConsentClient(target.platform).read('codex')).resolves.toEqual({ issuedAt: 10, consent, facts })
    expect(bodies).toEqual([{ operation: 'work_subscription_read', provider: 'codex' }])
  })

  it('writes an existing all-owner scope as the platform literal', async () => {
    const input = { provider: 'codex' as const, agents: 'all' as const, devices: [deviceServiceId], alsoWhenScheduled: true }
    const receipt = { ...input, state: 'on', revision: 2 }
    const { target, bodies } = fixture(() => Response.json(receipt))

    await expect(createWorkConsentClient(target.platform).set(input)).resolves.toEqual(receipt)
    expect(bodies).toEqual([{ operation: 'work_consent_set', ...input }])
  })

  it('reads, sets, and revokes account-level Work consent and rejects malformed replies', async () => {
    const offRecord = { state: 'off', alsoWhenScheduled: false, revision: 0, pausedPlans: [] }
    const onRecord = { state: 'on', alsoWhenScheduled: true, revision: 1, grantedAt: 100, pausedPlans: [] }
    const revokedRecord = { state: 'off', alsoWhenScheduled: false, revision: 2, grantedAt: 100, revokedAt: 200, pausedPlans: [] }
    const replies = [offRecord, onRecord, onRecord, revokedRecord, { state: 'off', alsoWhenScheduled: true, revision: 0, pausedPlans: [] }]
    let index = 0
    const { target, bodies } = fixture(() => Response.json(replies[index++]))
    const client = createWorkConsentClient(target.platform)

    await expect(client.readAccountConsent()).resolves.toEqual(offRecord)
    await expect(client.setAccountConsent({ alsoWhenScheduled: true })).resolves.toEqual(onRecord)
    await expect(client.setAccountConsent({ alsoWhenScheduled: true, resumePlan: 'claude' })).resolves.toEqual(onRecord)
    await expect(client.revokeAccountConsent()).resolves.toEqual(revokedRecord)
    await expect(client.readAccountConsent()).rejects.toThrow('device_services_bad_reply')

    expect(bodies).toEqual([
      { operation: 'work_account_consent_read' },
      { operation: 'work_account_consent_set', alsoWhenScheduled: true },
      { operation: 'work_account_consent_set', alsoWhenScheduled: true, resumePlan: 'claude' },
      { operation: 'work_account_consent_revoke' },
      { operation: 'work_account_consent_read' }
    ])
  })

  it('sends the first run’s onlyIfUntouched grant and carries the platform’s 0616 refusal as its code (NF-2)', async () => {
    const onRecord = { state: 'on', alsoWhenScheduled: true, revision: 1, grantedAt: 100, pausedPlans: [] }
    const refusal = { error: 'matrix_409', details: { reason: 'work_account_consent_already_configured' } }
    const replies = [Response.json(onRecord), Response.json(refusal, { status: 409 }), Response.json({ error: 'matrix_409' }, { status: 409 })]
    let index = 0
    const { target, bodies } = fixture(() => replies[index++]!)
    const client = createWorkConsentClient(target.platform)

    await expect(client.setAccountConsent({ alsoWhenScheduled: true, onlyIfUntouched: true })).resolves.toEqual(onRecord)
    // The code is the message, so it survives the IPC hop to the window.
    await expect(client.setAccountConsent({ alsoWhenScheduled: true, onlyIfUntouched: true })).rejects.toMatchObject({
      message: 'work_account_consent_already_configured', status: 409, code: 'work_account_consent_already_configured'
    })
    // Any other conflict stays a plain status error.
    await expect(client.setAccountConsent({ alsoWhenScheduled: true, onlyIfUntouched: true })).rejects.toThrow('device_services_409')

    expect(bodies).toEqual([
      { operation: 'work_account_consent_set', alsoWhenScheduled: true, onlyIfUntouched: true },
      { operation: 'work_account_consent_set', alsoWhenScheduled: true, onlyIfUntouched: true },
      { operation: 'work_account_consent_set', alsoWhenScheduled: true, onlyIfUntouched: true }
    ])
  })

  it('recovers work_heartbeat from HTTP 401 via single bearer force-refresh and stops after a second 401', async () => {
    const root = mkdtempSync(join(tmpdir(), 'plan-facts-401-'))
    roots.push(root)
    const logs: string[] = []
    let failSecondAttempt = false
    const bearer = vi.fn(async (request?: { forceRefresh?: boolean; refused?: string }) =>
      request?.forceRefresh ? 'fresh-bearer' : 'stale-bearer'
    )
    const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
      const auth = new Headers(init?.headers).get('authorization')

      if (auth === 'Bearer stale-bearer' || failSecondAttempt) {
        return new Response(null, { status: 401 })
      }

      const body = JSON.parse(String(init?.body)) as { deviceServiceId: string; routeEpoch: number; tunnelState: string }

      return Response.json({
        deviceServiceId: body.deviceServiceId,
        routeEpoch: body.routeEpoch,
        tunnelState: body.tunnelState,
        liveness: body.tunnelState,
        livenessSource: 'heartbeat',
        lastHeartbeatAt: 1_700_000_000_000,
        recordedAt: 1_700_000_000_000
      })
    })
    const target: PlanFactTarget = {
      account: { key: 'fixture', root, accountId },
      deviceServiceId,
      home: join('/Users', 'fixture'),
      platform: { endpoint: 'https://example.test/device-services', bearer, fetch: fetcher }
    }
    const reporter = new WorkPlanFacts(root, line => logs.push(line))

    await expect(reporter.heartbeat(target, 'online', 19)).resolves.toBe(true)
    expect(logs).toEqual([])
    expect(bearer).toHaveBeenNthCalledWith(2, { forceRefresh: true, refused: 'stale-bearer' })
    expect(fetcher).toHaveBeenCalledTimes(2)

    failSecondAttempt = true
    await expect(reporter.heartbeat(target, 'online', 19)).resolves.toBe(false)
    expect(logs).toEqual(['[atum-work] heartbeat state=online report=registry_401'])
    expect(fetcher).toHaveBeenCalledTimes(4)
  })

  it('retries GET device-services once with a force-refreshed bearer during route-epoch enrollment', async () => {
    const root = mkdtempSync(join(tmpdir(), 'plan-facts-enroll-401-'))
    roots.push(root)
    let enrolled = false
    const bearer = vi.fn(async (request?: { forceRefresh?: boolean; refused?: string }) =>
      request?.forceRefresh ? 'fresh-enroll-bearer' : 'stale-enroll-bearer'
    )
    const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
      const auth = new Headers(init?.headers).get('authorization')

      if (!init?.body) {
        if (auth === 'Bearer stale-enroll-bearer') {
          return new Response(null, { status: 401 })
        }

        return Response.json({
          deviceServices: [{ deviceServiceId, work: { gateId: { accountId, deviceServiceId, routeEpoch: 3 } } }]
        })
      }

      const body = JSON.parse(String(init.body)) as RequestBody

      if (body.operation === 'work_enroll') {
        enrolled = true

        return Response.json({ deviceServiceId, work: null })
      }

      return enrolled ? acknowledges(body) : new Response(null, { status: 409 })
    })
    const target: PlanFactTarget = {
      account: { key: 'fixture', root, accountId },
      deviceServiceId,
      home: join('/Users', 'fixture'),
      platform: { endpoint: 'https://example.test/device-services', bearer, fetch: fetcher }
    }
    const reporter = new WorkPlanFacts(root)

    await reporter.refresh(target, async () => ({ antigravity: { state: 'connected' as const } }))
    expect(enrolled).toBe(true)
    expect(reporter.routeEpoch()).toBe(3)
    expect(bearer).toHaveBeenCalledWith({ forceRefresh: true, refused: 'stale-enroll-bearer' })
  })
})
