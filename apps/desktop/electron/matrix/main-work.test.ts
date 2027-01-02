import { createHash, createHmac } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

import type { IpcMainInvokeEvent } from 'electron'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { MATRIX_COMPANY_WORK_IPC } from '../../shared/company-work/ipc'
import { MATRIX_WORK_IPC, type MatrixWorkProjection, WORK_STARTUP_PLAN_READY_WAIT_MS, type WorkAttentionSnapshot, type WorkBootstrapUpdatedEvent, type WorkSidebarSnapshot, type WorkSurfaceModeSnapshot } from '../../shared/matrix-work'
import { fixturePeerSigner } from '../work/peer/signer.fixture'
import { type OpenOwnerView, type OwnerViewPort, WorkSession, workSessionPaths } from '../work/session'
import * as t3Auth from '../work/session/t3-auth'
import { WorkHost } from '../work/sidecar/host'
import type { WorkPeerEnvironmentsSnapshot } from '../work/sidecar/peer-contract'
import * as sidecarProcess from '../work/sidecar/process'
import type { WorkIncarnation } from '../work/sidecar/process'
import { createKeychainSecretStore } from '../work/sidecar/secret-store'
import { WorkT3McpPublication } from '../work/sidecar/t3-mcp'
import * as workSurface from '../work/surface'
import * as modelDefault from '../work/surface/model-default'
import { WorkPlanFacts } from '../work/surface/plan-facts'
import * as providerConfig from '../work/surface/provider-config'

import { matrixRosterAgentAnswersInCloud } from './cloud-agent-placement'
import { createMatrixWork, jitterWorkIntervalMs, MATRIX_WORK_MODEL_ROLE, type MatrixWorkDeps, readShippedPin, readWorkAccess, WORK_HEARTBEAT_INTERVAL_MS, WORK_MCP_REFRESH_INTERVAL_MS, WORK_MCP_STAGGER_OFFSET_MS, WORK_MIN_AVAILABLE_MICRO_PROTONS, WORK_TIMER_JITTER_RATIO, WorkModelKeys } from './main-work'
import { matrixCloudOnlyReadiness, MatrixReadinessMonitor } from './readiness'

const { handlers } = vi.hoisted(() => ({ handlers: new Map<string, (event: unknown, value?: unknown) => Promise<unknown>>() }))

vi.mock('electron', () => ({
  ipcMain: { handle: () => undefined },
  session: { fromPartition: () => ({}) },
  WebContentsView: class {}
}))

const peerSigner = fixturePeerSigner().signer

describe('readWorkAccess', () => {
  const probe = (answer: unknown) => ({
    baseUrl: () => 'http://127.0.0.1:1/v1',
    probe: vi.fn(async () => answer as { ok: true } | { ok: false; code: string })
  })

  const rich = async () => ({ balances: { available: WORK_MIN_AVAILABLE_MICRO_PROTONS } })

  it('needs a real balance AND the model path: ok is allowed, out of Protons is empty, anything else is unknown', async () => {
    expect(await readWorkAccess(probe({ ok: true }), rich)).toBe('allowed')
    expect(await readWorkAccess(probe({ ok: false, code: 'out_of_protons' }), rich)).toBe('empty')

    for (const code of ['setup_required', 'sign_in_required', 'ai_unavailable']) {
      expect(await readWorkAccess(probe({ ok: false, code }), rich)).toBe('unavailable')
    }
  })

  it('a catalog that answers does not make an owner with no Protons eligible: the wallet is read first and decides', async () => {
    const port = probe({ ok: true })

    expect(await readWorkAccess(port, async () => ({ balances: { available: 0 } }))).toBe('empty')
    expect(await readWorkAccess(port, async () => ({ balances: { available: WORK_MIN_AVAILABLE_MICRO_PROTONS - 1 } }))).toBe('empty')
    expect(port.probe).not.toHaveBeenCalled()
  })

  it('an unreadable or malformed wallet is unavailable, never allowed', async () => {
    const port = probe({ ok: true })

    expect(await readWorkAccess(port, async () => { throw new Error('offline') })).toBe('unavailable')
    expect(await readWorkAccess(port, async () => ({ balances: { available: Number.NaN } }))).toBe('unavailable')
    expect(await readWorkAccess(port, async () => ({}) as never)).toBe('unavailable')
  })

  it('asks as Work\'s own role, and a probe that throws is unavailable, never allowed', async () => {
    const port = probe({ ok: true })
    await readWorkAccess(port, rich)
    expect(port.probe).toHaveBeenCalledWith(MATRIX_WORK_MODEL_ROLE)

    expect(
      await readWorkAccess(
        {
          baseUrl: () => undefined,
          probe: async () => {
            throw new Error('down')
          }
        },
        rich
      )
    ).toBe('unavailable')
  })
})

describe('WorkModelKeys', () => {
  function lab() {
    const state = { scope: { accountKey: 'a', generation: 1 } as { accountKey: string; generation: number } | null, closing: false }
    const aborted: string[] = []
    const keys = new WorkModelKeys({ scope: () => state.scope, closing: () => state.closing, abort: role => void aborted.push(role) })

    return { state, aborted, keys }
  }

  it('offers the key only for the account and generation it was minted for, and is stable within them', () => {
    const { keys } = lab()
    const key = keys.mint()

    expect(keys.mint()).toBe(key)
    expect(keys.keys()).toEqual([[key, MATRIX_WORK_MODEL_ROLE]])
  })

  it('an account or generation change drops the key at once, with no retirement call, and cancels the forwards on their way', () => {
    for (const next of [{ accountKey: 'b', generation: 1 }, { accountKey: 'a', generation: 2 }, null]) {
      const { state, aborted, keys } = lab()
      keys.mint()
      state.scope = next

      expect(keys.keys()).toEqual([])
      expect(aborted).toEqual([MATRIX_WORK_MODEL_ROLE])
    }
  })

  it('forget is synchronous, idempotent, and aborts once; a new mint is a different key', () => {
    const { aborted, keys } = lab()
    const first = keys.mint()

    keys.forget()
    keys.forget()
    expect(keys.keys()).toEqual([])
    expect(aborted).toHaveLength(1)
    expect(keys.mint()).not.toBe(first)
  })

  it('mints nothing while signed out or quitting', () => {
    const { state, keys } = lab()

    state.closing = true
    expect(() => keys.mint()).toThrow('work_model_unavailable')
    state.closing = false
    state.scope = null
    expect(() => keys.mint()).toThrow('work_model_unavailable')
  })

  it('minting under a new generation replaces a stale key rather than reusing it', () => {
    const { state, keys } = lab()
    const old = keys.mint()

    state.scope = { accountKey: 'a', generation: 2 }
    expect(keys.mint()).not.toBe(old)
  })
})


describe('createMatrixWork', () => {
  const roots: string[] = []

  afterEach(() => {
    handlers.clear()
    vi.restoreAllMocks()

    for (const root of roots.splice(0)) {
      rmSync(root, { force: true, recursive: true })
    }
  })

  function build(overrides: Partial<MatrixWorkDeps> = {}, withRuntime = false) {
    const root = mkdtempSync(join(tmpdir(), 'mw-'))
    roots.push(root)
    const resources = join(root, 'resources')
    const workPreload = join(root, 'matrix-work-preload.js')

    if (withRuntime) {
      mkdirSync(join(resources, 'work-runtime'), { recursive: true })
      writeFileSync(join(resources, 'work-runtime', 't3'), '')
      writeFileSync(workPreload, '')
    }

    const logs: string[] = []
    const published: (MatrixWorkProjection | WorkSurfaceModeSnapshot | WorkSidebarSnapshot | WorkAttentionSnapshot | null)[] = []
    const bootstrapEvents: WorkBootstrapUpdatedEvent[] = []
    const state = { closing: false }

    const deps: MatrixWorkDeps = {
      userData: join(root, 'userData'),
      home: join(root, 'home'),
      resources,
      workPreload,
      safeStorage: { isEncryptionAvailable: () => true, encryptString: (value: string) => Buffer.from(value), decryptString: (value: Buffer) => value.toString() } as never,
      ui: () => ({ isDestroyed: () => false, isFocused: () => true }) as never,
      ipcMain: { handle: (channel: string, handler: never) => void handlers.set(channel, handler) },
      requireUi: () => undefined,
      sessionFromPartition: () => ({ clearStorageData: async () => {}, clearCache: async () => {}, clearAuthCache: async () => {} }) as never,
      model: { baseUrl: () => 'http://127.0.0.1:9/v1', probe: async () => ({ ok: true }) },
      wallet: async () => ({ balances: { available: WORK_MIN_AVAILABLE_MICRO_PROTONS } }),
      scope: () => ({ accountKey: 'a'.repeat(64), generation: 1 }),
      ownerPrincipal: () => '67000000-0000-4000-8000-0000000000a1',
      deviceServiceId: () => '67000000-0000-4000-8000-0000000000d1',
      deviceEnrollmentEpoch: () => 1,
      deviceSigner: () => peerSigner,
      localDeviceServiceId: () => '67000000-0000-4000-8000-0000000000d1',
      deviceServicesEndpoint: () => 'https://api.example.test/api/matrix/v1/device-services',
      companyWorkFetch: async () => new Response(null, { status: 404 }),
      bearer: async () => 'bearer',
      shellMcp: {
        resource: 'https://api.example.test/api/matrix/v1',
        matrixToken: () => 'matrix-fixture',
        refreshMatrixToken: async () => 'matrix-refreshed-fixture'
      },
      prepareChatGptConnect: async () => undefined,
      ownerHost: () => undefined,
      agentMatrixUser: async () => null,
      eligiblePlanAgents: async () => [],
      openProtons: async () => {},
      publish: (channel, projection) => {
        if (channel === MATRIX_WORK_IPC.bootstrapUpdated) {
          bootstrapEvents.push(projection as WorkBootstrapUpdatedEvent)
        } else {
          published.push(projection as MatrixWorkProjection | WorkSurfaceModeSnapshot | WorkSidebarSnapshot | WorkAttentionSnapshot | null)
        }
      },
      closing: () => state.closing,
      log: line => void logs.push(line),
      ...overrides
    }

    return { work: createMatrixWork(deps), logs, published, bootstrapEvents, state, deps }
  }

  const read = () => handlers.get(MATRIX_WORK_IPC.request)!({} as IpcMainInvokeEvent, { kind: 'read' })

  it.each([false, true])('publishes the shared startup catalog only while the Work owner is current (quit=%s)', async quit => {
    const { work, published } = build({ deviceServicesEndpoint: () => undefined }, true)
    const incarnation: WorkIncarnation = {
      id: 'work-instance', accountKey: 'a'.repeat(64), generation: 1, origin: 'http://127.0.0.1:34291',
      home: '/unused-fixture', pid: 123, exited: new Promise(() => {}), takePairingUrl: () => undefined
    }
    const view = { close: vi.fn(), onClosed: vi.fn() } as unknown as OwnerViewPort
    const probe = vi.spyOn(providerConfig, 'readWorkProviders')
    let finish!: (providers: unknown[]) => void
    const refresh = new Promise<unknown[]>(resolve => {finish = resolve})
    vi.spyOn(modelDefault, 'watchWorkModelDefault').mockReturnValue({ ready: Promise.resolve(), refresh })
    vi.spyOn(WorkHost.prototype, 'current').mockReturnValue(incarnation)
    vi.spyOn(WorkSession.prototype, 'openOwnerView').mockResolvedValue({ state: 'paired', incarnation, view })

    try {
      await work.activate()
      await handlers.get(MATRIX_WORK_IPC.request)!({} as IpcMainInvokeEvent, { kind: 'open' })
      expect(probe).not.toHaveBeenCalled()
      expect(published.at(-1)).toMatchObject({ view: 'ready', plansReady: false })

      if (quit) {
        await work.quit()
        finish([])
        await delay(0)
        expect(published.at(-1)).toBeNull()
      } else {
        finish([])
        await vi.waitFor(() => expect(published.at(-1)).toMatchObject({ view: 'ready', plansReady: true }))
      }
      expect(probe).not.toHaveBeenCalled()
    } finally {
      await work.quit()
    }
  })

  it('registers the window\'s one Work channel at once, and answers "no Work here" until an account is bound', async () => {
    build()

    expect(handlers.has(MATRIX_WORK_IPC.request)).toBe(true)
    expect(await read()).toBeNull()
  })

  it.each(['first run', 'Model Picker'])('records Antigravity consent from %s while Claude is still reporting', async entry => {
    const { work, deps } = build({}, true)
    const incarnation: WorkIncarnation = {
      id: 'work-instance', accountKey: 'a'.repeat(64), generation: 1, origin: 'http://127.0.0.1:34291',
      home: '/unused-fixture', pid: 123, exited: new Promise(() => {}), takePairingUrl: () => undefined
    }
    const view = { close: vi.fn(), onClosed: vi.fn() } as unknown as OwnerViewPort
    const principal = '67000000-0000-4000-8000-0000000000a2'
    const model = 'gemini-3-flash'
    let finish!: () => void
    const slowReport = new Promise<void>(resolve => {finish = resolve})
    let claudeStarted = false
    let accountConsentOn = false
    const writes: string[] = []
    const fetcher = vi.fn<typeof fetch>(async (_, options) => {
      const body = JSON.parse(String(options?.body))

      switch (body.operation) {
        case 'work_subscription_report': {
          const { deviceServiceId, provider, observedAt, state } = body
          if (body.provider === 'claude') {
            claudeStarted = true
            await slowReport
          }
          writes.push(`report:${provider}`)
          return Response.json({ deviceServiceId, provider, observedAt, state, recordedAt: observedAt })
        }

        case 'work_subscription_read':
          return Response.json({
            issuedAt: 1,
            consent: { provider: body.provider, state: 'off', agents: [], devices: [], alsoWhenScheduled: false, revision: 0 },
            facts: [{ provider: body.provider, deviceServiceId: deps.deviceServiceId(), status: 'connected' }]
          })
        case 'work_consent_set': {
          const { provider, agents, devices, alsoWhenScheduled } = body
          writes.push('consent')
          return Response.json({ provider, agents, devices, alsoWhenScheduled, state: 'on', revision: 1 })
        }

        case 'work_account_consent_read':
          return Response.json(
            accountConsentOn
              ? { state: 'on', alsoWhenScheduled: true, revision: 1, grantedAt: 1, pausedPlans: [] }
              : { state: 'off', alsoWhenScheduled: false, revision: 0, pausedPlans: [] }
          )

        case 'work_account_consent_set':
          accountConsentOn = true
          writes.push('account_consent')
          return Response.json({ state: 'on', alsoWhenScheduled: body.alsoWhenScheduled, revision: 1, grantedAt: 1, pausedPlans: [] })

        case 'work_selection_read':
          return Response.json({ selection: null, revision: 0 })

        case 'work_selection_set':
          writes.push('selection')
          return Response.json({ ...body.selection, revision: 1 })

        default: return new Response(null, { status: 404 })
      }
    })
    vi.stubGlobal('fetch', fetcher)
    const providers = [
      {
        instanceId: 'claudeAgent', driver: 'claudeAgent', enabled: true, installed: true, status: 'warning',
        auth: { status: 'unauthenticated' }, models: []
      },
      {
        instanceId: 'antigravity', driver: 'antigravity', enabled: true, installed: true, status: 'ready',
        auth: { status: 'authenticated', type: 'oauth-personal', label: 'Google AI Pro' },
        models: [{ slug: model, name: 'Gemini Flash', isCustom: false }]
      }
    ]
    vi.spyOn(modelDefault, 'watchWorkModelDefault').mockReturnValue({
      ready: Promise.resolve(), refresh: Promise.resolve(providers)
    })
    vi.spyOn(WorkHost.prototype, 'current').mockReturnValue(incarnation)
    vi.spyOn(WorkSession.prototype, 'openOwnerView').mockResolvedValue({ state: 'paired', incarnation, view })

    const invoke = (request: unknown) => handlers.get(MATRIX_WORK_IPC.request)!({} as IpcMainInvokeEvent, request)

    try {
      await work.activate()
      await invoke({ kind: 'open' })
      await vi.waitFor(() => expect(claudeStarted).toBe(true))
      const firstRun = entry === 'first run'

      if (firstRun) {
        await expect(invoke({
          kind: 'setPlanConsent', plan: 'antigravity',
          consent: { agents: [principal], macs: [deps.deviceServiceId()], alsoWhenScheduled: true }
        })).resolves.toEqual({ state: 'on' })

        await expect(invoke({
          kind: 'selectRelay', principal, plan: 'antigravity', model, expectedRevision: 0
        })).resolves.toEqual({ provider: 'atum-work', plan: 'antigravity', model, revision: 1 })
        expect(writes).toEqual(['report:antigravity', 'consent', 'selection'])
      } else {
        // Unconsented model picker selection returns pendingSelection + needsConsent without writing selection or consent.
        await expect(invoke({
          kind: 'selectRelay', principal, plan: 'antigravity', model
        })).resolves.toEqual({
          provider: 'atum-work', plan: 'antigravity', model, revision: 0,
          needsConsent: true, consentProblem: 'revoked',
          pendingSelection: { principal, plan: 'antigravity', model }
        })
        expect(writes).not.toContain('selection')
        expect(writes).not.toContain('account_consent')

        // After explicit account consent, completing selectRelay reports and saves cleanly.
        await expect(invoke({
          kind: 'setAccountConsent', input: { alsoWhenScheduled: true }
        })).resolves.toMatchObject({ state: 'on', alsoWhenScheduled: true })
        await expect(invoke({
          kind: 'selectRelay', principal, plan: 'antigravity', model
        })).resolves.toEqual({ provider: 'atum-work', plan: 'antigravity', model, revision: 1 })
        expect(writes).toContain('report:antigravity')
        expect(writes).toContain('account_consent')
        expect(writes).toContain('selection')
        expect(writes.indexOf('account_consent')).toBeLessThan(writes.indexOf('selection'))
      }
      const requests = fetcher.mock.calls.map(([, options]) => JSON.parse(String(options?.body)))

      if (firstRun) {
        expect(requests.filter(body => body.operation === 'work_consent_set')).toEqual([{
          operation: 'work_consent_set', provider: 'antigravity', agents: [principal],
          devices: [deps.deviceServiceId()], alsoWhenScheduled: true
        }])
      } else {
        expect(requests.filter(body => body.operation === 'work_account_consent_set')).toEqual([{
          operation: 'work_account_consent_set', alsoWhenScheduled: true
        }])
      }
    } finally {
      finish()
      await work.quit()
      vi.unstubAllGlobals()
    }
  })

  it('removes both legacy manifest files when Desktop starts while signed out', async () => {
    const { deps } = build({ scope: () => null })
    const root = join(deps.userData, 'work-accounts', 'a'.repeat(32))
    const { userdata } = workSessionPaths({ root })
    mkdirSync(userdata, { recursive: true })
    const manifest = join(userdata, 'managed-mcp-servers.json')
    writeFileSync(manifest, 'old config')
    writeFileSync(`${manifest}.next`, 'interrupted write')

    createMatrixWork(deps)

    await vi.waitFor(() => {
      expect(existsSync(manifest)).toBe(false)
      expect(existsSync(`${manifest}.next`)).toBe(false)
    })
  })

  it('readies a cloud Hermes agent and exposes Work without any local agent enrollment', async () => {
    const enroll = vi.fn(async () => { throw new Error('matrix_enrollment_unavailable') })
    const identity = vi.fn(async () => '67000000-0000-4000-8000-0000000000a1')
    const { work } = build({ ownerPrincipal: identity }, true)

    const readiness = new MatrixReadinessMonitor({
      gate: matrixCloudOnlyReadiness([
        { step: 'signed_in', check: async () => ({ ok: true }) },
        { step: 'assistant', check: enroll }
      ], () => matrixRosterAgentAnswersInCloud({ runtime: 'hermes', answering: 'local' })),
      watch: [],
      onChange: () => {}
    })

    try {
      readiness.start()
      await vi.waitFor(() => expect(readiness.current.phase).toBe('ready'))
      await work.activate()
      expect(await read()).not.toBeNull()
      expect(enroll).not.toHaveBeenCalled()
      await work.activate()
      expect(identity).toHaveBeenCalledOnce()
    } finally {
      readiness.stop()
      await work.quit()
    }
  })

  it('keeps Work absent on account identity refusal and recovers on the next activation', async () => {
    const identity = vi.fn<MatrixWorkDeps['ownerPrincipal']>()
      .mockRejectedValueOnce(new Error('matrix_domain_connection_required'))
      .mockResolvedValue('67000000-0000-4000-8000-0000000000a1')

    const { work } = build({ ownerPrincipal: identity }, true)

    await work.activate()
    expect(await read()).toBeNull()
    await work.activate()
    expect(await read()).not.toBeNull()
    await work.quit()
  })

  it('keeps a second sign-in responsive while the previous owner lookup is still in flight', async () => {
    let generation = 1
    let answer!: (value: string) => void
    const first = new Promise<string>(resolve => {answer = resolve})
    const identity = vi.fn().mockReturnValueOnce(first).mockResolvedValue('67000000-0000-4000-8000-0000000000a2')
    const { work } = build({ scope: () => ({ accountKey: 'a'.repeat(64), generation }), ownerPrincipal: identity }, true)

    try {
      const previous = work.activate()
      generation++
      const next = work.activate()
      answer('67000000-0000-4000-8000-0000000000a1')
      await Promise.all([previous, next])
      expect(identity).toHaveBeenCalledTimes(2)
      expect(work.attached()).toBe(true)
    } finally {
      await work.quit()
    }
  })

  it('withdraws Work when the enrollment changes even within the same Matrix generation', async () => {
    let device = '67000000-0000-4000-8000-0000000000d1'
    const { work } = build({ deviceServiceId: () => device }, true)

    try {
      await work.activate()
      expect(work.attached()).toBe(true)
      device = '67000000-0000-4000-8000-0000000000d2'
      const next = work.activate()
      const during = work.attached()
      await next
      expect(during).toBe(false)
      expect(work.attached()).toBe(true)
    } finally {
      await work.quit()
    }
  })

  it('removes Work synchronously before SSH teardown, even with the old sign-in still readable', async () => {
    let generation = 1
    const { work, deps } = build({ scope: () => ({ accountKey: 'a'.repeat(64), generation }) }, true)

    try {
      await work.activate()
      expect(work.attached()).toBe(true)
      work.beginSignOut(deps.deviceServiceId())
      expect(work.modelRoute()).toBe('refused')
      expect(work.attached()).toBe(false)
      await work.activate()
      expect(await read()).toBeNull()
      await work.retire(deps.deviceServiceId())
      await work.activate()
      expect(work.attached()).toBe(false)
      generation++
      await work.activate()
      expect(work.attached()).toBe(true)
    } finally {
      await work.quit()
    }
  })

  it('withdraws local Work immediately on a matching revocation and waits for a different enrollment', async () => {
    let device = '67000000-0000-4000-8000-0000000000d1'
    const { work } = build({ deviceServiceId: () => device, localDeviceServiceId: () => device }, true)
    const stop = vi.spyOn(WorkHost.prototype, 'stop').mockResolvedValue(undefined)

    try {
      await work.activate()
      await work.revokeT3Mcp('elsewhere')
      expect(work.attached()).toBe(true)
      expect(work.modelRoute()).toBe('open')
      const revoked = work.revokeT3Mcp(device)
      const attached = work.attached()
      const route = work.modelRoute()
      await revoked
      expect(attached).toBe(false)
      expect(route).toBe('refused')
      expect(stop).toHaveBeenCalledOnce()
      await work.activate()
      expect(work.attached()).toBe(false)
      device = '67000000-0000-4000-8000-0000000000d2'
      await work.activate()
      expect(work.attached()).toBe(true)
    } finally {
      stop.mockRestore()
      await work.quit()
    }
  })

  it('keeps the new account detached when the prior server failed to stop', async () => {
    let generation = 1
    const { work } = build({ scope: () => ({ accountKey: 'a'.repeat(64), generation }) }, true)
    const stop = vi.spyOn(WorkHost.prototype, 'stop').mockRejectedValue(new Error('stop_failed'))

    try {
      await work.activate()
      expect(work.attached()).toBe(true)
      generation++
      await work.activate()
      await work.activate()
      expect(work.attached()).toBe(false)
      expect(await read()).toBeNull()
      expect(work.modelRoute()).toBe('refused')
      stop.mockResolvedValue(undefined)
      await work.activate()
      expect(work.attached()).toBe(true)
    } finally {
      stop.mockRestore()
      await work.quit()
    }
  })

  it('discards a late identity answer after the signed-in account changes', async () => {
    let answer!: (value: string) => void
    let scope = { accountKey: 'a'.repeat(64), generation: 1 }

    const { work } = build({
      scope: () => scope,
      ownerPrincipal: () => new Promise(resolve => { answer = resolve })
    }, true)

    const starting = work.activate()
    scope = { accountKey: 'b'.repeat(64), generation: 2 }
    answer('67000000-0000-4000-8000-0000000000a1')
    await starting
    expect(await read()).toBeNull()
    await work.quit()
  })

  it('draws no Work entry in a build without the staged runtime or the owner-view preload, and says why once', async () => {
    const { logs, work } = build()

    await work.activate()

    expect(await read()).toBeNull()
    expect(logs).toEqual(['[atum-work] bind_failed work_not_in_this_build'])
  })

  it('reads the Personal floor before startup even with company rollout off and no optional Work block', async () => {
    const start = vi.spyOn(WorkHost.prototype, 'start')
    const { work } = build({
      companyWorkEnabled: () => false,
      companyWorkFetch: async (_url, options) => {
        const body = JSON.parse(String(options?.body))
        expect(body.operation).toBe('work_floor_read')
        expect(new Headers(options?.headers).get('Atum-Work-Floor')).toBe('1')
        return Response.json({
          deviceServiceId: body.deviceServiceId, routeEpoch: 7, minimumAcceptanceEpoch: 8,
          companyHost: false, cutoffPending: true, acceptance: 'none'
        })
      }
    }, true)

    try {
      await work.activate()
      const snapshot = await handlers.get(MATRIX_COMPANY_WORK_IPC.request)!({}, { kind: 'hostStatus' })
      expect(snapshot).toMatchObject({
        capability: { capable: false },
        personalFloor: { routeEpoch: 7, minimumAcceptanceEpoch: 8, drainRequired: true, freshAcceptanceRequired: true }
      })
      expect(start).not.toHaveBeenCalled()
    } finally {
      await work.quit()
    }
  })

  it('shares overlapping healthy floor reads without treating the second 200 as a state conflict', async () => {
    const fetchFloor = vi.fn<typeof fetch>(async (_url, options) => {
      await delay(10)

      return Response.json({
        deviceServiceId: JSON.parse(String(options?.body)).deviceServiceId, routeEpoch: 7,
        minimumAcceptanceEpoch: null, companyHost: false, cutoffPending: false, acceptance: 'current'
      })
    })

    const { work, logs } = build({ companyWorkFetch: fetchFloor })

    try {
      for (let i = 0; i < 3; i++) {
        await Promise.all([work.activate(), work.activate(), work.activate()])
      }

      expect(logs.filter(line => line.includes('floor_read_failed'))).toEqual([])
      expect(fetchFloor).toHaveBeenCalledTimes(3)
    } finally {
      await work.quit()
    }
  })

  it('ignores stale enrollment replies and logs only closed-set floor error reasons', async () => {
    let epoch = 1

    const { work, logs, deps } = build({
      deviceEnrollmentEpoch: () => epoch,
      companyWorkFetch: async (_url, options) => {
        if (epoch === 1) {
          epoch++

          return Response.json({
            deviceServiceId: JSON.parse(String(options?.body)).deviceServiceId, routeEpoch: 1,
            minimumAcceptanceEpoch: 2, companyHost: false, cutoffPending: true, acceptance: 'none'
          })
        }

        if (epoch === 2) {return Response.json({ unexpected: 'sensitive' })}
        throw new Error('sensitive')
      }
    })

    try {
      await work.activate()
      expect(existsSync(join(deps.userData, 'work-accounts', 'a'.repeat(32), 'work', 'personal-floor.json'))).toBe(false)
      await work.activate()
      await work.activate()
      epoch++
      await work.activate()
      await work.activate()
      expect(logs.filter(line => line.includes('floor_read_failed'))).toEqual([
        '[atum-work] floor_read_failed work_floor_read_invalid_reply', '[atum-work] floor_read_failed unavailable'
      ])
    } finally {
      await work.quit()
    }
  })

  it('logs one floor warning per outage across repeated activations and rearms after a successful read', async () => {
    let status = 503

    const { work, logs } = build({
      companyWorkFetch: async (_url, options) => status === 200
        ? Response.json({
            deviceServiceId: JSON.parse(String(options?.body)).deviceServiceId, routeEpoch: 1,
            minimumAcceptanceEpoch: null, companyHost: false, cutoffPending: false, acceptance: 'none'
          })
        : new Response(null, { status })
    })

    const warnings = () => logs.filter(line => line.startsWith('[atum-work] floor_read_failed'))

    try {
      await work.activate()
      await work.activate()
      expect(warnings()).toEqual(['[atum-work] floor_read_failed http_503'])
      status = 200
      await work.activate()
      status = 404
      await work.activate()
      expect(warnings()).toHaveLength(1)
      status = 503
      await work.activate()
      expect(warnings()).toHaveLength(2)
    } finally {
      await work.quit()
    }
  })

  it('retries work_floor_read with bounded backoff on transient TimeoutError without permanently latching failedFloorKey', async () => {
    vi.useFakeTimers()
    let calls = 0

    const { work, logs } = build({
      companyWorkFetch: async (_url, options) => {
        calls += 1
        if (calls <= 2) {
          throw new DOMException('floor timed out', 'TimeoutError')
        }

        return Response.json({
          deviceServiceId: JSON.parse(String(options?.body)).deviceServiceId, routeEpoch: 2,
          minimumAcceptanceEpoch: null, companyHost: false, cutoffPending: false, acceptance: 'current'
        })
      }
    })

    const warnings = () => logs.filter(line => line.startsWith('[atum-work] floor_read_failed'))

    try {
      // First activation hits TimeoutError (deviceServiceCall retries once -> 2 failed calls -> throws TimeoutError).
      const activate = work.activate()
      await vi.advanceTimersByTimeAsync(1_000)
      await activate

      expect(calls).toBe(2)
      expect(warnings()).toEqual(['[atum-work] floor_read_failed timeout'])

      // Bounded 5s backoff timer automatically retries and recovers cleanly without manual reload.
      await vi.advanceTimersByTimeAsync(5_000)
      await vi.waitFor(() => expect(calls).toBe(3))
      expect(warnings()).toEqual(['[atum-work] floor_read_failed timeout'])
    } finally {
      vi.useRealTimers()
      await work.quit()
    }
  })

  it.each(['account', 'sign-out', 'enrollment'])('cancels the floor timeout retry after %s changes', async change => {
    vi.useFakeTimers()
    let generation = 1
    let epoch = 1
    const fetchFloor = vi.fn<typeof fetch>(async () => {throw new DOMException('timeout', 'TimeoutError')})
    const { work } = build({
      scope: () => ({ accountKey: 'a'.repeat(64), generation }),
      deviceEnrollmentEpoch: () => epoch,
      companyWorkFetch: fetchFloor
    })

    try {
      const activating = work.activate()
      await vi.advanceTimersByTimeAsync(100)
      expect(fetchFloor).toHaveBeenCalledTimes(1)
      if (change === 'sign-out') {work.beginSignOut()}
      if (change === 'account') {generation++}
      if (change === 'enrollment') {epoch++}
      await vi.advanceTimersByTimeAsync(90_000)
      await activating
      expect(fetchFloor).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
      await work.quit()
    }
  })

  it('surfaces a floor refusal on retry and cancels further backoff', async () => {
    vi.useFakeTimers()
    const fetchFloor = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockRejectedValueOnce(new DOMException('timeout', 'TimeoutError'))
      .mockRejectedValueOnce(new DOMException('timeout', 'TimeoutError'))
      .mockResolvedValue(new Response(null, { status: 403 }))
    const { work, logs } = build({ companyWorkFetch: fetchFloor })
    try {
      await work.activate()
      const activating = work.activate()
      await vi.advanceTimersByTimeAsync(1_000)
      await activating
      await vi.advanceTimersByTimeAsync(90_000)
      expect(fetchFloor).toHaveBeenCalledTimes(4)
      expect(logs).toContain('[atum-work] floor_read_failed http_403')
    } finally {
      vi.useRealTimers()
      await work.quit()
    }
  })

  it('applies bounded ±15% jitter and staggers MCP refresh against the heartbeat timer', () => {
    expect(WORK_TIMER_JITTER_RATIO).toBe(0.15)
    expect(WORK_MCP_STAGGER_OFFSET_MS).toBeGreaterThan(0)
    expect(jitterWorkIntervalMs(WORK_HEARTBEAT_INTERVAL_MS, () => 0)).toBe(25_500)
    expect(jitterWorkIntervalMs(WORK_HEARTBEAT_INTERVAL_MS, () => 0.5)).toBe(30_000)
    expect(jitterWorkIntervalMs(WORK_HEARTBEAT_INTERVAL_MS, () => 1)).toBe(34_500)
    expect(jitterWorkIntervalMs(WORK_MCP_REFRESH_INTERVAL_MS, () => 0)).toBe(51_000)
    expect(jitterWorkIntervalMs(WORK_MCP_REFRESH_INTERVAL_MS, () => 1)).toBe(69_000)
  })

  it('keeps Work visible while the optional local model proxy is down', async () => {
    const { logs, work } = build({ model: { baseUrl: () => undefined, probe: async () => ({ ok: false, code: 'setup_required' }) } }, true)

    await work.activate()

    expect(await read()).not.toBeNull()
    expect(logs).not.toContain('[atum-work] bind_failed work_model_unavailable')
    await work.quit()
  })

  it('has no account to bind before the owner principal and this Mac\'s enrollment exist, or while the app quits', async () => {
    for (const overrides of [
      { ownerPrincipal: () => undefined },
      { deviceServiceId: () => undefined },
      { scope: () => null }
    ] satisfies Partial<MatrixWorkDeps>[]) {
      const { logs, work } = build(overrides, true)
      await work.activate()
      expect(logs).toEqual([])
    }

    const quitting = build({}, true)
    quitting.state.closing = true
    await quitting.work.activate()
    expect(quitting.logs).toEqual([])
  })

  it.each([true, false])('keeps speculative Work private until enrollment (enrolls: %s)', async enrolls => {
    vi.useFakeTimers()
    let device: string | undefined
    const { work, deps } = build({
      deviceServiceId: () => device,
      localDeviceServiceId: () => device,
      firstRunNeedsWork: () => true
    }, true)
    const incarnation: WorkIncarnation = {
      id: 'prepared', accountKey: 'a'.repeat(64), generation: 1, origin: 'http://127.0.0.1:34291',
      home: workSessionPaths({ root: join(deps.userData, 'work-accounts', 'a'.repeat(32)) }).home,
      pid: 123, exited: new Promise(() => {}), takePairingUrl: () => undefined
    }
    const start = vi.spyOn(WorkSession.prototype, 'start').mockResolvedValue(incarnation)
    const open = vi.spyOn(WorkSession.prototype, 'openOwnerView').mockResolvedValue({ state: 'failed', reason: 'fixture' })
    const stop = vi.spyOn(WorkHost.prototype, 'stop').mockResolvedValue(undefined)

    try {
      await work.activate()
      await vi.advanceTimersByTimeAsync(WORK_STARTUP_PLAN_READY_WAIT_MS - 1)
      expect(start).toHaveBeenCalledOnce()
      expect(stop).not.toHaveBeenCalled()
      expect(work.attached()).toBe(false)
      expect(await read()).toBeNull()
      expect(work.modelKeys()).toEqual([])
      expect(open).not.toHaveBeenCalled()

      if (enrolls) {
        device = '67000000-0000-4000-8000-0000000000d1'
        await work.activate()
        expect(work.attached()).toBe(true)
        expect(open).toHaveBeenCalledOnce()
        expect(start).toHaveBeenCalledOnce()
        await vi.advanceTimersByTimeAsync(1)
        expect(stop).not.toHaveBeenCalled()
      } else {
        await vi.advanceTimersByTimeAsync(1)
        expect(stop).toHaveBeenCalledOnce()
        expect(work.attached()).toBe(false)
        expect(await read()).toBeNull()
        expect(work.modelKeys()).toEqual([])
      }
    } finally {
      vi.useRealTimers()
      await work.quit()
    }
  })

  it('the installed composition recovers an update that crashed during its restore BEFORE any server opens the home', async () => {
    const { work, deps } = build({}, true)
    const root = join(deps.userData, 'work-accounts', 'a'.repeat(32))
    const paths = workSessionPaths({ root })
    const snapshot = Buffer.from('snapshot-before-the-update')
    mkdirSync(paths.userdata, { recursive: true })
    mkdirSync(paths.snapshot, { recursive: true })
    writeFileSync(join(paths.snapshot, 'statev2.sqlite'), snapshot)

    writeFileSync(
      join(paths.snapshot, 'manifest.json'),
      JSON.stringify({ id: 'snap-1', from: '0.1.10', to: '0.1.11', files: [{ name: 'statev2.sqlite', sha256: createHash('sha256').update(snapshot).digest('hex'), size: snapshot.length }] })
    )

    // the app died halfway through the restore: the live file is a torn mix and the marker says "started"
    writeFileSync(paths.database, 'half-restored-garbage')
    writeFileSync(paths.marker, JSON.stringify({ version: 1, id: 'm1', reason: 'update', restore: 'started', snapshotId: 'snap-1', at: new Date().toISOString() }))

    try {
      await work.activate()

      expect(readFileSync(paths.database)).toEqual(snapshot)
      expect(JSON.parse(readFileSync(paths.marker, 'utf8')).restore).toBe('done')
      // the interrupted snapshot is gone only after the restore completed; it was never reused as a live home
      expect(existsSync(paths.snapshot)).toBe(false)
    } finally {
      await work.quit()
    }
  })

  describe('prepareUpdate: Work release identity vs server binary integrity', () => {
    const ARCHIVE = 'ff5a2704b8dd2647d521a08cdc4a238778bc15fedece021937600a0e4ed8b48a'
    const OTHER_ARCHIVE = 'a'.repeat(64)

    /** A packaged runtime: `t3` bytes and the manifest a release writes (`sha256` as shipped after signing). */
    function stagePin(resources: string, pin: { version: string; server: string; archiveSha256?: string; sha256?: string }) {
      mkdirSync(join(resources, 'work-runtime'), { recursive: true })
      writeFileSync(join(resources, 'work-runtime', 't3'), pin.server)
      writeFileSync(join(resources, 'work-runtime', 'pin.json'), JSON.stringify({
        version: pin.version,
        sha256: pin.sha256 ?? createHash('sha256').update(pin.server).digest('hex'),
        ...(pin.archiveSha256 ? { archiveSha256: pin.archiveSha256 } : {})
      }))
    }

    function live(current: Parameters<typeof stagePin>[1], staged: Parameters<typeof stagePin>[1], terminal = false) {
      const built = build({}, true)
      const next = join(built.deps.resources, '..', 'staged', 'Contents', 'Resources')
      stagePin(built.deps.resources, current)
      stagePin(next, staged)

      const incarnation: WorkIncarnation = {
        id: 'work-instance', accountKey: 'a'.repeat(64), generation: 1, origin: 'http://127.0.0.1:34291',
        home: '/unused-fixture', pid: 123, exited: new Promise(() => {}), takePairingUrl: () => undefined
      }
      vi.spyOn(WorkHost.prototype, 'current').mockReturnValue(incarnation)

      const attached = vi.spyOn(sidecarProcess, 'workHasAttachedTerminal').mockResolvedValue(terminal)

      return { ...built, next, attached }
    }

    it('carries Work over when Desktop repackages the same Work release with a re-signed server (0.20.73 -> 0.20.74)', async () => {
      const { work, next } = live(
        { version: '0.1.40', server: 't3 signed by build 0.20.73', archiveSha256: ARCHIVE },
        { version: '0.1.40', server: 't3 signed by build 0.20.74', archiveSha256: ARCHIVE }
      )

      await expect(work.prepareUpdate(next)).resolves.toMatchObject({ accountKey: 'a'.repeat(64), pin: '0.1.40' })
      work.cancelPreparedUpdate()
    })

    it('still accepts the identical server binary, with or without archive identity', async () => {
      const { work, next } = live({ version: '0.1.40', server: 'same' }, { version: '0.1.40', server: 'same', archiveSha256: ARCHIVE })

      await expect(work.prepareUpdate(next)).resolves.toMatchObject({ pin: '0.1.40' })
      work.cancelPreparedUpdate()
    })

    it('refuses the same Work version staged from a different release archive', async () => {
      const { work, next } = live(
        { version: '0.1.40', server: 'a', archiveSha256: ARCHIVE },
        { version: '0.1.40', server: 'b', archiveSha256: OTHER_ARCHIVE }
      )

      await expect(work.prepareUpdate(next)).rejects.toThrow('work_update_pin_incompatible')
    })

    it.each([
      ['the running build', { version: '0.1.40', server: 'a' }, { version: '0.1.40', server: 'b', archiveSha256: ARCHIVE }],
      ['the staged build', { version: '0.1.40', server: 'a', archiveSha256: ARCHIVE }, { version: '0.1.40', server: 'b' }]
    ])('keeps the binary-exact rule when %s records no archive identity (legacy pin)', async (_side, current, staged) => {
      const { work, next } = live(current, staged)

      await expect(work.prepareUpdate(next)).rejects.toThrow('work_update_pin_legacy_mismatch')
    })

    it('refuses an older Work release', async () => {
      const { work, next } = live(
        { version: '0.1.40', server: 'a', archiveSha256: ARCHIVE },
        { version: '0.1.39', server: 'b', archiveSha256: OTHER_ARCHIVE }
      )

      await expect(work.prepareUpdate(next)).rejects.toThrow('work_update_pin_downgrade')
    })

    it('still verifies the staged server against its own digest when the release identity matches', async () => {
      const { work, next } = live(
        { version: '0.1.40', server: 'a', archiveSha256: ARCHIVE },
        { version: '0.1.40', server: 'tampered after signing', archiveSha256: ARCHIVE, sha256: 'b'.repeat(64) }
      )

      await expect(work.prepareUpdate(next)).rejects.toThrow('work_pin_unverified')
    })

    it('still refuses while a terminal is attached to Work when the release identity matches', async () => {
      const { work, next, attached } = live(
        { version: '0.1.40', server: 'a', archiveSha256: ARCHIVE },
        { version: '0.1.40', server: 'b', archiveSha256: ARCHIVE },
        true
      )

      await expect(work.prepareUpdate(next)).rejects.toThrow('work_update_terminal_active')
      expect(attached).toHaveBeenCalledWith(123)
    })

    it('Restart anyway never runs the terminal probe, so a probe that fails cannot hold it (Sol R1 P2)', async () => {
      const { work, next, attached } = live(
        { version: '0.1.40', server: 'a', archiveSha256: ARCHIVE },
        { version: '0.1.40', server: 'b', archiveSha256: ARCHIVE }
      )

      attached.mockRejectedValue(new Error('ps failed'))

      await expect(work.prepareUpdate(next, true)).resolves.toMatchObject({ pin: '0.1.40' })
      expect(attached).not.toHaveBeenCalled()
      work.cancelPreparedUpdate()
    })

    it('reads archive identity only from a well-formed digest', () => {
      const { deps } = build({}, true)
      stagePin(deps.resources, { version: '0.1.40', server: 'a', archiveSha256: 'not-a-digest' })

      expect(readShippedPin(deps.resources)).not.toHaveProperty('archiveSha256')
      stagePin(deps.resources, { version: '0.1.40', server: 'a', archiveSha256: ARCHIVE })
      expect(readShippedPin(deps.resources)).toMatchObject({ version: '0.1.40', archiveSha256: ARCHIVE })
    })
  })

  it('leaves Work stopped when the shell updates before an account is bound', async () => {
    const { work } = build({ scope: () => null }, true)

    await expect(work.prepareUpdate('/unused-staged-resources')).resolves.toBeNull()
    expect(work.modelKeys()).toEqual([])
    work.cancelPreparedUpdate()
  })

  it('offers no model key until a server has asked for one', () => {
    expect(build().work.modelKeys()).toEqual([])
  })

  it('marks Work off for the initiating account before the native publication clear finishes', async () => {
    let scope = { accountKey: 'a'.repeat(64), generation: 1 }
    const { work, deps } = build({ scope: () => scope }, true)
    const offPath = (key: string) => join(deps.userData, 'work-accounts', key.slice(0, 32), 'work-disabled')
    let finish!: (reply: Response) => void
    const request = vi.fn(() => new Promise<Response>(resolve => {finish = resolve}))
    vi.stubGlobal('fetch', request)

    try {
      await work.activate()
      const stopping = handlers.get(MATRIX_WORK_IPC.request)!({}, { kind: 'setWork', on: false })
      await vi.waitFor(() => expect(request).toHaveBeenCalledOnce())
      expect(existsSync(offPath(scope.accountKey))).toBe(true)

      scope = { accountKey: 'b'.repeat(64), generation: 2 }
      finish(Response.json({ deviceServiceId: deps.deviceServiceId() }))
      await stopping
      expect(existsSync(offPath(scope.accountKey))).toBe(false)
    } finally {
      vi.unstubAllGlobals()
      await work.quit()
    }
  })

  it('clears the enrolled Mac on sign-out even if Work never started this run', async () => {
    const { work } = build({ deviceServiceId: () => undefined })
    const request = vi.fn(async () => Response.json({ ok: true }))
    vi.stubGlobal('fetch', request)

    try {
      await work.retire('retiring-device')
      expect(request).toHaveBeenCalledWith('https://api.example.test/api/matrix/v1/device-services', expect.objectContaining({
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer bearer' },
        body: JSON.stringify({ operation: 'work_t3_mcp_clear', deviceServiceId: 'retiring-device' })
      }))
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('ignores another Mac’s revoke even without an active enrollment or publication record', async () => {
    const { work, deps, logs } = build({ deviceServiceId: () => undefined })

    await work.revokeT3Mcp('another-device')
    expect(logs).toEqual([])

    // A local revocation still reaches native cleanup after the enrollment was marked revoked.
    // This fixture has no T3 executable, so the cleanup attempt reports a safe failure code.
    await work.revokeT3Mcp(deps.localDeviceServiceId()!)
    expect(logs).toEqual(['[atum-work] t3_mcp_native_revoke_failed'])
  })

  it('waits for the current Work incarnation to have an owner session before refreshing MCP', async () => {
    const { work, deps } = build({
      sessionFromPartition: () => ({ fetch: async () => new Response(null, { status: 401 }) }) as never
    }, true)
    const running = {
      id: 'first', accountKey: deps.scope()!.accountKey, generation: 1, origin: 'http://127.0.0.1:8123',
      home: deps.home, pid: 1, exited: new Promise<void>(() => {}), takePairingUrl: () => undefined
    }
    let finishPairing!: (outcome: OpenOwnerView) => void
    const ownerView = vi.spyOn(WorkSession.prototype, 'openOwnerView')
      .mockReturnValue(new Promise(resolve => {finishPairing = resolve}))
    const current = vi.spyOn(WorkHost.prototype, 'current').mockReturnValue(running)
    const refresh = vi.spyOn(WorkT3McpPublication.prototype, 'refresh').mockResolvedValue(undefined)
    const enableReporting = () => work.setMacPlanFactsEnabled(deps.deviceServiceId()!, true)

    try {
      await work.activate()
      const opening = handlers.get(MATRIX_WORK_IPC.request)!({}, { kind: 'open' })
      expect(ownerView).toHaveBeenCalledOnce()

      await enableReporting()
      expect(refresh).not.toHaveBeenCalled()

      finishPairing({ state: 'paired', incarnation: running, view: { onClosed: () => {} } as never })
      await opening
      expect(refresh).toHaveBeenCalledOnce()

      await enableReporting()
      expect(refresh).toHaveBeenCalledTimes(2)

      current.mockReturnValue({ ...running, id: 'replacement' })
      await enableReporting()
      expect(refresh).toHaveBeenCalledTimes(2)
    } finally {
      finishPairing({ state: 'failed', reason: 'test_cleanup' })
      await work.quit()
      ownerView.mockRestore()
      current.mockRestore()
      refresh.mockRestore()
    }
  })

  it('clears the remembered desktop link only when the owner turns Work back on', async () => {
    const { work, deps } = build({}, true)
    const root = join(deps.userData, 'work-accounts', 'a'.repeat(32))
    const store = createKeychainSecretStore({ account: { root }, safeStorage: deps.safeStorage })
    const marker = 't3-mcp-desktop-link'
    const setWork = (on: boolean) => handlers.get(MATRIX_WORK_IPC.request)!({} as IpcMainInvokeEvent, { kind: 'setWork', on })

    store.set(marker, 'linked')
    await work.activate()
    await setWork(true)
    expect(store.get(marker)).toBe('linked')

    await setWork(false)
    expect(store.get(marker)).toBe('linked')
    await setWork(true)
    expect(store.get(marker)).toBeUndefined()
    await work.quit()
  })

  it('retire and quit with nothing bound are harmless', async () => {
    const { work } = build({ deviceServiceId: () => undefined })

    await expect(work.retire()).resolves.toBeUndefined()
    await expect(work.quit()).resolves.toBeUndefined()
  })

  it('starts headless t3 with verified Work 0.1.31 loopback desktopBootstrapToken and hydrates cached freshness without opening a hidden WebView', async () => {
    const { work, published, bootstrapEvents, logs } = build({ deviceServicesEndpoint: () => undefined }, true)
    const incarnation: WorkIncarnation = {
      id: 'headless-incarnation',
      accountKey: 'a'.repeat(64),
      generation: 1,
      origin: 'http://127.0.0.1:34295',
      home: '/unused-fixture',
      pid: 456,
      exited: new Promise(() => {}),
      takePairingUrl: () => undefined,
      desktopBootstrapToken: () => 'loopback-bootstrap-hmac'
    }

    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async input => {
      if (String(input).endsWith('/api/connect/link-state')) {
        return Response.json({ linked: true, linkableHere: false, tunnelHostname: 'mac.example.test' })
      }

      return new Response(null, { status: 404 })
    }))

    let pushProviders!: (providers: unknown[]) => void
    const watch = vi.spyOn(modelDefault, 'watchWorkModelDefault').mockImplementation((_origin, owner, _signal, _current, onProviders) => {
      expect(owner.bootstrapToken?.()).toBe('loopback-bootstrap-hmac')
      pushProviders = providers => onProviders?.(providers)

      return { ready: Promise.resolve(), refresh: new Promise(() => {}) }
    })
    const openOwnerView = vi.spyOn(WorkSession.prototype, 'openOwnerView')
    const startSession = vi.spyOn(WorkSession.prototype, 'start').mockResolvedValue(incarnation)
    const current = vi.spyOn(WorkHost.prototype, 'current').mockReturnValue(incarnation)

    try {
      await work.activate()
      await vi.waitFor(() => expect(watch).toHaveBeenCalledOnce())
      // Heavy Electron WebContentsView stays lazy — never opened during headless relay startup.
      expect(openOwnerView).not.toHaveBeenCalled()
      expect(startSession).not.toHaveBeenCalled()

      // Disk-cached provider snapshot tagged `freshness: 'cached'` settles plansReady immediately.
      const snapshot = [{
        instanceId: 'codex',
        driver: 'codex',
        enabled: true,
        installed: true,
        status: 'ready',
        freshness: 'cached',
        auth: { status: 'authenticated', type: 'chatgpt' },
        models: [{ slug: 'gpt-6.2-astra', name: 'GPT-6.2 Astra', isCustom: false }]
      }]
      pushProviders(snapshot)
      pushProviders(snapshot)
      expect(logs.filter(line => line.startsWith('[atum-work] plan='))).toHaveLength(4)

      await vi.waitFor(() => expect(published.at(-1)).toMatchObject({ plansReady: true }))
      expect(bootstrapEvents.at(-1)).toMatchObject({ reason: 'plan_status' })
    } finally {
      vi.unstubAllGlobals()
      await work.quit()
      current.mockRestore()
      startSession.mockRestore()
      openOwnerView.mockRestore()
      watch.mockRestore()
    }
  })

  it('P1-2: falls back automatically to openOwnerView when older Work 0.1.30 rejects loopback desktopBootstrapToken with 401', async () => {
    const { work } = build({ deviceServicesEndpoint: () => undefined }, true)
    const incarnation: WorkIncarnation = {
      id: 'legacy-0130-incarnation',
      accountKey: 'a'.repeat(64),
      generation: 1,
      origin: 'http://127.0.0.1:34296',
      home: '/unused-fixture',
      pid: 457,
      exited: new Promise(() => {}),
      takePairingUrl: () => undefined,
      desktopBootstrapToken: () => 'ignored-by-work-0130'
    }

    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async input => {
      if (String(input).endsWith('/api/connect/link-state')) {
        return new Response(null, { status: 401 })
      }

      return new Response(null, { status: 404 })
    }))

    const openOwnerView = vi.spyOn(WorkSession.prototype, 'openOwnerView').mockResolvedValue({
      state: 'failed',
      reason: 'fixture_stop'
    } as Awaited<ReturnType<WorkSession['openOwnerView']>>)
    const current = vi.spyOn(WorkHost.prototype, 'current').mockReturnValue(incarnation)
    const watch = vi.spyOn(modelDefault, 'watchWorkModelDefault')

    try {
      await work.activate()
      await vi.waitFor(() => expect(openOwnerView).toHaveBeenCalledOnce())
      expect(watch).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
      await work.quit()
      current.mockRestore()
      openOwnerView.mockRestore()
      watch.mockRestore()
    }
  })

  it('P1-4: never advertises online on wake with missing/failed probe, emits online only after fresh passing probe, and serializes suspend after in-flight online', async () => {
    let userActive = true
    const { work, deps, bootstrapEvents } = build({ userActive: () => userActive }, true)
    const incarnation: WorkIncarnation = {
      id: 'heartbeat-incarnation',
      accountKey: 'a'.repeat(64),
      generation: 1,
      origin: 'http://127.0.0.1:34297',
      home: '/unused-fixture',
      pid: 458,
      exited: new Promise(() => {}),
      takePairingUrl: () => undefined,
      desktopBootstrapToken: () => 'loopback-hb-token'
    }

    const heartbeats: { tunnelState: string; deviceServiceId: string; accountId: string; routeEpoch: number; avgRttMs?: number }[] = []
    let releaseSlowOnline: (() => void) | undefined
    let holdNextOnline = false

    const fetcher = vi.fn<typeof fetch>(async (url, init) => {
      if (String(url).endsWith('/api/connect/link-state')) {
        return Response.json({ linked: true, linkableHere: false, tunnelHostname: 'mac.example.test' })
      }

      const body = JSON.parse(String(init?.body)) as {
        operation: string
        deviceServiceId: string
        accountId: string
        routeEpoch: number
        tunnelState?: string
        avgRttMs?: number
      }

      if (body.operation === 'work_selection_read') {
        return Response.json({ revision: 0, selection: null })
      }

      if (body.operation === 'work_heartbeat' && body.tunnelState) {
        if (body.tunnelState === 'online' && holdNextOnline) {
          holdNextOnline = false
          await new Promise<void>(resolve => { releaseSlowOnline = resolve })
        }

        heartbeats.push({
          tunnelState: body.tunnelState,
          deviceServiceId: body.deviceServiceId,
          accountId: body.accountId,
          routeEpoch: body.routeEpoch,
          ...(body.avgRttMs !== undefined ? { avgRttMs: body.avgRttMs } : {})
        })

        return Response.json({
          deviceServiceId: body.deviceServiceId,
          routeEpoch: body.routeEpoch,
          tunnelState: body.tunnelState,
          liveness: body.tunnelState,
          livenessSource: 'heartbeat',
          lastHeartbeatAt: Date.now(),
          recordedAt: Date.now()
        })
      }

      return Response.json({ ok: true })
    })
    vi.stubGlobal('fetch', fetcher)

    let probeState: { ok: boolean; rttMs?: number; at: number } | undefined
    let probeOutcomeOnRefresh: { ok: boolean; rttMs?: number } | undefined

    const current = vi.spyOn(WorkHost.prototype, 'current').mockReturnValue(incarnation)
    const watch = vi.spyOn(modelDefault, 'watchWorkModelDefault').mockReturnValue({
      ready: Promise.resolve(),
      refresh: new Promise(() => {})
    })
    const resetBackoff = vi.spyOn(WorkT3McpPublication.prototype, 'resetBackoff').mockImplementation(() => {
      probeState = undefined
    })
    const isPublished = vi.spyOn(WorkT3McpPublication.prototype, 'isPublished').mockReturnValue(true)
    const lastProbe = vi.spyOn(WorkT3McpPublication.prototype, 'lastTunnelProbe').mockImplementation(() => probeState)
    const refreshMcp = vi.spyOn(WorkT3McpPublication.prototype, 'refresh').mockImplementation(async () => {
      if (probeOutcomeOnRefresh) {
        probeState = { ...probeOutcomeOnRefresh, at: Date.now() }
      }
    })

    try {
      await work.activate()
      await vi.waitFor(() => expect(watch).toHaveBeenCalledOnce())
      // Mark Work host ready so mcpTimer is active for tunnel refreshes (mirroring real runtime).
      await work.setMacPlanFactsEnabled(deps.deviceServiceId()!, true)
      // Give initial refreshT3Mcp a tick; probeOutcomeOnRefresh is undefined -> NO `online` heartbeat!
      await new Promise(resolve => setTimeout(resolve, 20))
      expect(heartbeats.some(row => row.tunnelState === 'online')).toBe(false)

      // (a1) Suspend emits `sleeping` and clears isHeartbeatOnline.
      expect(work.isHeartbeatOnline(deps.deviceServiceId())).toBe(false)
      work.suspend()
      await vi.waitFor(() => expect(heartbeats.at(-1)?.tunnelState).toBe('sleeping'))
      expect(work.isHeartbeatOnline(deps.deviceServiceId())).toBe(false)

      // (a2) Wake with MISSING probe (tunnel refresh did not verify probe) MUST NOT emit `online`!
      probeOutcomeOnRefresh = undefined
      work.wake()
      await new Promise(resolve => setTimeout(resolve, 30))
      expect(resetBackoff).toHaveBeenCalled()
      expect(bootstrapEvents.some(event => event.reason === 'wake')).toBe(true)
      expect(heartbeats.some(row => row.tunnelState === 'online')).toBe(false)
      expect(work.isHeartbeatOnline(deps.deviceServiceId())).toBe(false)

      // (a3) Wake with FAILED probe MUST NOT emit `online` (emits `degraded` only).
      probeOutcomeOnRefresh = { ok: false }
      work.wake()
      await vi.waitFor(() => expect(heartbeats.at(-1)?.tunnelState).toBe('degraded'))
      expect(heartbeats.some(row => row.tunnelState === 'online')).toBe(false)
      expect(work.isHeartbeatOnline(deps.deviceServiceId())).toBe(false)

      // (b) Wake with fresh PASSING probe DOES emit `online` (with RTT) once refresh completes!
      probeOutcomeOnRefresh = { ok: true, rttMs: 42 }
      work.wake()
      await vi.waitFor(() => expect(heartbeats.at(-1)?.tunnelState).toBe('online'))
      expect(work.isHeartbeatOnline(deps.deviceServiceId())).toBe(true)
      expect(work.isHeartbeatOnline('00000000-0000-4000-8000-ffffffffffff')).toBe(false)
      probeState = { ok: true, at: Date.now() - 90_000 }
      expect(work.isHeartbeatOnline(deps.deviceServiceId())).toBe(false)
      probeState = { ok: false, at: Date.now() }
      expect(work.isHeartbeatOnline(deps.deviceServiceId())).toBe(false)
      expect(heartbeats.at(-1)).toMatchObject({
        tunnelState: 'online',
        deviceServiceId: deps.deviceServiceId(),
        accountId: '67000000-0000-4000-8000-0000000000a1',
        routeEpoch: 1,
        avgRttMs: 42
      })

      // (c) `suspend()` arriving while an earlier `online` write is in flight serializes cleanly so
      // `sleeping` is ALWAYS the final heartbeat (never clobbered by the older `online` write!).
      holdNextOnline = true
      probeOutcomeOnRefresh = { ok: true, rttMs: 18 }
      work.networkOnline()
      await vi.waitFor(() => expect(releaseSlowOnline).toBeDefined())

      work.suspend()
      expect(work.isHeartbeatOnline(deps.deviceServiceId())).toBe(false)
      releaseSlowOnline?.()
      await vi.waitFor(() => expect(heartbeats.at(-1)?.tunnelState).toBe('sleeping'))
      expect(work.isHeartbeatOnline(deps.deviceServiceId())).toBe(false)
      // Confirm the ordering of the tail writes: the in-flight online completed BEFORE sleeping was sent.
      expect(heartbeats.slice(-2).map(row => row.tunnelState)).toEqual(['online', 'sleeping'])

      // A network edge and a background renderer read during DarkWake are not a user resume.
      userActive = false
      refreshMcp.mockClear()
      work.activity()
      work.tunnelReady(deps.deviceServiceId())
      work.networkOnline()
      await read()
      expect(refreshMcp).not.toHaveBeenCalled()
      expect(work.isHeartbeatOnline()).toBe(false)
      userActive = true

      // Missed resume: focus/macOS reopen, a foreground status read or Wi-Fi returning
      // must each recover immediately, even if publication was withdrawn while asleep.
      const picker = () => handlers.get(MATRIX_WORK_IPC.request)!({}, {
        kind: 'readAgentPlans', principal: '67000000-0000-4000-8000-0000000000b1'
      })

      for (const signal of [() => work.activity(), read, picker, () => work.networkOnline()]) {
        refreshMcp.mockClear()
        isPublished.mockReturnValue(false)
        refreshMcp.mockImplementationOnce(async () => {
          isPublished.mockReturnValue(true)
          probeState = { ok: true, rttMs: 23, at: Date.now() }
        })
        await signal()
        work.activity()
        await vi.waitFor(() => expect(work.isHeartbeatOnline()).toBe(true))
        expect(heartbeats.at(-1)).toMatchObject({ tunnelState: 'online', avgRttMs: 23 })
        expect(refreshMcp).toHaveBeenCalledOnce()
        work.suspend()
        await vi.waitFor(() => expect(heartbeats.at(-1)?.tunnelState).toBe('sleeping'))
      }
    } finally {
      releaseSlowOnline?.()
      vi.unstubAllGlobals()
      current.mockRestore()
      watch.mockRestore()
      resetBackoff.mockRestore()
      isPublished.mockRestore()
      lastProbe.mockRestore()
      refreshMcp.mockRestore()
      await work.quit()
    }
  })

  it('provisions mode-0600 native-forward.json, ATUM_WORK_MAC_ID, allowedAgents, and GET /native-consent before spawning WorkSidecar', async () => {
    const agentUuid = '00000000-0000-4000-8000-a00000000002'
    const { work, deps } = build({
      eligiblePlanAgents: async () => [agentUuid.toUpperCase(), 'ignored-non-uuid']
    }, true)
    const accountRoot = join(deps.userData, 'work-accounts', 'a'.repeat(32))
    const paths = workSessionPaths({ root: accountRoot })
    let capturedEnv: Record<string, string> | undefined
    let capturedFileExistedBeforeSpawn = false

    let liveIncarnation: WorkIncarnation | undefined
    const current = vi.spyOn(WorkHost.prototype, 'current').mockImplementation(() => liveIncarnation)
    const startHost = vi.spyOn(WorkHost.prototype, 'start').mockImplementation(async function (this: unknown) {
      const options = (this as {
        options: {
          prepare?(signal: AbortSignal): Promise<void>
          gatewayEnvironment(): Record<string, string>
          ready?(): void
        }
      }).options
      const controller = new AbortController()
      await options.prepare?.(controller.signal)
      capturedEnv = options.gatewayEnvironment()
      capturedFileExistedBeforeSpawn = Boolean(
        capturedEnv.ATUM_WORK_FORWARD_GRANTS_FILE && existsSync(capturedEnv.ATUM_WORK_FORWARD_GRANTS_FILE)
      )

      const incarnation: WorkIncarnation = {
        id: 'forward-grants-incarnation',
        accountKey: 'a'.repeat(64),
        generation: 1,
        origin: 'http://127.0.0.1:34298',
        home: paths.home,
        pid: 459,
        exited: new Promise<void>(() => {}),
        takePairingUrl: () => undefined,
        desktopBootstrapToken: () => 'loopback-fg-token'
      }
      liveIncarnation = incarnation
      options.ready?.()

      return incarnation
    })

    let capturedForwardGrants: {
      registerClient(clientId: string): unknown
      readonly consentRevision: number
    } | undefined
    const refreshMcp = vi.spyOn(WorkT3McpPublication.prototype, 'refresh').mockImplementation(async target => {
      capturedForwardGrants = target.forwardGrants
      target.forwardGrants?.registerClient('connect-client-live')
    })
    const watch = vi.spyOn(modelDefault, 'watchWorkModelDefault').mockReturnValue({
      ready: Promise.resolve(),
      refresh: new Promise(() => {})
    })
    const realFetch = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input)
      if (url.startsWith('http://127.0.0.1:34298/api/connect/link-state')) {
        return Response.json({ linked: true, linkableHere: false, tunnelHostname: 'mac.example.test' })
      }
      if (url.startsWith('http://127.0.0.1:')) {
        return realFetch(input, init)
      }

      return Response.json({ ok: true })
    }))

    try {
      await work.activate()
      await vi.waitFor(() => expect(capturedEnv).toBeDefined())

      const grantsFile = capturedEnv!.ATUM_WORK_FORWARD_GRANTS_FILE
      const macId = capturedEnv!.ATUM_WORK_MAC_ID
      const connectorUrl = capturedEnv!.ATUM_WORK_CONNECTOR_URL
      const connectorToken = capturedEnv!.ATUM_WORK_CONNECTOR_TOKEN

      expect(capturedFileExistedBeforeSpawn).toBe(true)
      expect(grantsFile).toBe(join(accountRoot, 'work', 'native-forward.json'))
      expect(macId).toBeTruthy()
      expect(connectorUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/ask$/u)
      expect(connectorToken).toBeTruthy()
      expect(capturedEnv!.ATUM_WORK_POLICY_OWNER).toBe('a'.repeat(64))
      const signedPolicy = () => JSON.parse(readFileSync(`${grantsFile}.policy`, 'utf8'))
      expect(lstatSync(`${grantsFile}.policy`).mode & 0o777).toBe(0o600)

      if (process.platform !== 'win32') {
        expect(lstatSync(grantsFile!).mode & 0o777).toBe(0o600)
      }

      await vi.waitFor(() => expect(capturedForwardGrants).toBeDefined())

      // Loopback GET /native-consent serves the live grant whose binding.mac === ATUM_WORK_MAC_ID
      // and includes canonical lowercase allowedAgents once the parallel eligiblePlanAgents() resolves.
      const consentUrl = `${new URL(connectorUrl!).origin}/native-consent`
      expect((await realFetch(consentUrl)).status).toBe(401)
      let payload!: {
        grants: Array<{
          clientId: string
          audience: string
          actor: string
          allowedAgents?: string[]
          enabled: boolean
          binding: { mac: string; owner: string; consent_revision: number }
        }>
      }
      await vi.waitFor(async () => {
        const consentRes = await realFetch(consentUrl, {
          headers: { authorization: `Bearer ${connectorToken}` }
        })
        expect(consentRes.status).toBe(200)
        payload = await consentRes.json()
        expect(payload.grants).toHaveLength(1)
        expect(payload.grants[0]?.allowedAgents).toEqual([agentUuid])
      })
      expect(payload.grants[0]).toMatchObject({
        clientId: 'connect-client-live',
        audience: 'owner_schedule',
        actor: 'a'.repeat(64),
        allowedAgents: [agentUuid],
        enabled: true,
        binding: {
          owner: 'a'.repeat(64),
          agent: 'atum-connect',
          generation: 'connect-v1',
          mac: macId,
          consent_revision: 1
        }
      })

      // Revoking immediately empties GET /native-consent and mode-0600 file.
      const { body, hmac } = signedPolicy()
      expect(body).toMatchObject({ consentGranted: true, revoked: false, hostId: macId, generation: 1 })
      expect(hmac).toBe(createHmac('sha256', connectorToken!).update('atum-forward-policy-v1\n')
        .update(JSON.stringify([body, payload.grants])).digest('hex'))
      capturedForwardGrants!.registerClient('previous-client')
      work.beginSignOut()
      expect(signedPolicy().body).toMatchObject({ consentGranted: false, revoked: true, generation: 2 })
      expect(capturedForwardGrants!.consentRevision).toBe(2)
      expect(JSON.parse(readFileSync(grantsFile!, 'utf8'))).toEqual([])
      const afterRevoke = await realFetch(consentUrl, {
        headers: { authorization: `Bearer ${connectorToken}` }
      })
      expect(await afterRevoke.json()).toEqual({ grants: [] })
      expect(JSON.parse(readFileSync(grantsFile!, 'utf8'))).toEqual([])
    } finally {
      vi.unstubAllGlobals()
      current.mockRestore()
      startHost.mockRestore()
      refreshMcp.mockRestore()
      watch.mockRestore()
      await work.quit()
    }
  })

  it('retries work_heartbeat once on HTTP 401 with force-refresh and aborts if account generation changes during refresh', async () => {
    let activeScope = { accountKey: 'a'.repeat(64), generation: 1 }
    let abortDuringRefresh = false
    const bearer = vi.fn(async (request?: { forceRefresh?: boolean; refused?: string }) => {
      if (request?.forceRefresh && abortDuringRefresh) {
        activeScope = { accountKey: 'a'.repeat(64), generation: 2 }

        return 'wrong-generation-bearer'
      }

      return request?.forceRefresh ? 'fresh-bearer' : 'expired-bearer'
    })
    const { work, deps, logs } = build({
      scope: () => activeScope,
      bearer
    }, true)
    const incarnation: WorkIncarnation = {
      id: 'hb-401-incarnation',
      accountKey: 'a'.repeat(64),
      generation: 1,
      origin: 'http://127.0.0.1:34299',
      home: '/unused-fixture',
      pid: 460,
      exited: new Promise(() => {}),
      takePairingUrl: () => undefined,
      desktopBootstrapToken: () => 'hb-401-loopback-token'
    }

    const seenAuthHeaders: (string | null)[] = []
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input)

      if (url.startsWith('http://127.0.0.1:34299/api/connect/link-state')) {
        return Response.json({ linked: true, linkableHere: false, tunnelHostname: 'mac.example.test' })
      }

      const body = (init?.body ? JSON.parse(String(init.body)) : {}) as {
        operation?: string
        deviceServiceId?: string
        routeEpoch?: number
        tunnelState?: string
      }

      if (body.operation === 'work_heartbeat') {
        const auth = new Headers(init?.headers).get('authorization')
        seenAuthHeaders.push(auth)

        if (auth === 'Bearer expired-bearer') {
          return new Response(null, { status: 401 })
        }

        return Response.json({
          deviceServiceId: body.deviceServiceId,
          routeEpoch: body.routeEpoch,
          tunnelState: body.tunnelState ?? 'online',
          liveness: body.tunnelState ?? 'online',
          livenessSource: 'heartbeat',
          lastHeartbeatAt: Date.now(),
          recordedAt: Date.now()
        })
      }

      return Response.json({ ok: true })
    })
    vi.stubGlobal('fetch', fetcher)

    const current = vi.spyOn(WorkHost.prototype, 'current').mockReturnValue(incarnation)
    const watch = vi.spyOn(modelDefault, 'watchWorkModelDefault').mockReturnValue({
      ready: Promise.resolve(),
      refresh: new Promise(() => {})
    })
    const isPublished = vi.spyOn(WorkT3McpPublication.prototype, 'isPublished').mockReturnValue(true)
    const lastProbe = vi.spyOn(WorkT3McpPublication.prototype, 'lastTunnelProbe').mockReturnValue({
      ok: true,
      rttMs: 14,
      at: Date.now()
    })
    const refreshMcp = vi.spyOn(WorkT3McpPublication.prototype, 'refresh').mockResolvedValue(undefined)

    try {
      await work.activate()
      await vi.waitFor(() => expect(seenAuthHeaders).toEqual(['Bearer expired-bearer', 'Bearer fresh-bearer']))
      expect(bearer).toHaveBeenCalledWith({ forceRefresh: true, refused: 'expired-bearer' })
      expect(logs.some(line => line.includes('registry_401'))).toBe(false)

      // Account generation changes during force-refresh: retry MUST abort with work_account_changed
      // and NEVER send the new generation's bearer on the old request!
      abortDuringRefresh = true
      work.tunnelReady(deps.deviceServiceId()!)
      await vi.waitFor(() => expect(seenAuthHeaders).toHaveLength(3))
      await delay(20)
      expect(seenAuthHeaders).toEqual(['Bearer expired-bearer', 'Bearer fresh-bearer', 'Bearer expired-bearer'])
      expect(seenAuthHeaders).not.toContain('Bearer wrong-generation-bearer')
    } finally {
      vi.unstubAllGlobals()
      current.mockRestore()
      watch.mockRestore()
      isPublished.mockRestore()
      lastProbe.mockRestore()
      refreshMcp.mockRestore()
      await work.quit()
    }
  })

  it('holds plan availability pending until the first publication attempt settles, then invalidates on settle and on a replaced record (REQ-COLD-BOOT-RELAY-MODEL-ERROR-P0)', async () => {
    const { work, deps, bootstrapEvents } = build({}, true)

    const incarnation: WorkIncarnation = {
      id: 'publication-settle-incarnation',
      accountKey: 'a'.repeat(64),
      generation: 1,
      origin: 'http://127.0.0.1:34301',
      home: '/unused-fixture',
      pid: 462,
      exited: new Promise(() => {}),
      takePairingUrl: () => undefined,
      desktopBootstrapToken: () => 'publication-settle-loopback-token'
    }

    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (input, init) => {
      if (String(input).startsWith('http://127.0.0.1:34301/api/connect/link-state')) {
        return Response.json({ linked: true, linkableHere: false, tunnelHostname: 'mac.example.test' })
      }

      const body = (init?.body ? JSON.parse(String(init.body)) : {}) as { operation?: string; deviceServiceId?: string; routeEpoch?: number }

      return body.operation === 'work_heartbeat'
        ? Response.json({
            deviceServiceId: body.deviceServiceId, routeEpoch: body.routeEpoch, tunnelState: 'online', liveness: 'online',
            livenessSource: 'heartbeat', lastHeartbeatAt: Date.now(), recordedAt: Date.now()
          })
        : Response.json({ ok: true })
    }))

    const current = vi.spyOn(WorkHost.prototype, 'current').mockReturnValue(incarnation)
    const watch = vi.spyOn(modelDefault, 'watchWorkModelDefault').mockReturnValue({ ready: Promise.resolve(), refresh: new Promise(() => {}) })
    const lastProbe = vi.spyOn(WorkT3McpPublication.prototype, 'lastTunnelProbe').mockReturnValue({ ok: true, rttMs: 9, at: Date.now() })
    // The cold boot: no acknowledged record until the attempt (held open here) publishes one.
    let record: string | undefined
    const publicationKey = vi.spyOn(WorkT3McpPublication.prototype, 'publicationKey').mockImplementation(() => record)
    const isPublished = vi.spyOn(WorkT3McpPublication.prototype, 'isPublished').mockImplementation(() => record !== undefined)
    let settle!: () => void

    const refreshMcp = vi.spyOn(WorkT3McpPublication.prototype, 'refresh').mockImplementation(() => new Promise<void>(resolve => {
      settle = () => { record = 'record-a'; resolve() }
    }))

    const planStatus = () => bootstrapEvents.filter(event => event.reason === 'plan_status').length
    const pending = async () => ((await read()) as MatrixWorkProjection | null)?.publicationPending

    try {
      await work.activate()
      await vi.waitFor(() => expect(refreshMcp).toHaveBeenCalled())
      expect(await pending()).toBe(true)
      const before = planStatus()

      // The attempt settles: no longer pending, and the window is told to re-read (after the bounded heartbeat wait).
      settle()
      await vi.waitFor(() => expect(planStatus()).toBe(before + 1))
      expect(await pending()).toBeUndefined()

      // A later refresh that leaves the record as it was says nothing.
      refreshMcp.mockImplementation(async () => {})
      await work.setMacPlanFactsEnabled(deps.deviceServiceId()!, true)
      await delay(20)
      expect(planStatus()).toBe(before + 1)

      // A refresh that drops the record and publishes a new one reads `true → true`, yet it still invalidates.
      refreshMcp.mockImplementation(async () => { record = 'record-b' })
      await work.setMacPlanFactsEnabled(deps.deviceServiceId()!, true)
      await vi.waitFor(() => expect(planStatus()).toBe(before + 2))
    } finally {
      vi.unstubAllGlobals()
      current.mockRestore()
      watch.mockRestore()
      lastProbe.mockRestore()
      publicationKey.mockRestore()
      isPublished.mockRestore()
      refreshMcp.mockRestore()
      await work.quit()
    }
  })

  describe('a Claude sign-in that lapses and is signed in again in Work (REQ-RELAY-CHIP-AFTER-REAUTH)', () => {
    const claude = (signedIn: boolean) => [{
      instanceId: 'claudeAgent', driver: 'claudeAgent', enabled: true, installed: true,
      status: signedIn ? 'ready' : 'error',
      auth: signedIn ? { status: 'authenticated', type: 'claude.ai' } : { status: 'unauthenticated' },
      models: [{ slug: 'claude-sonnet-5-5', name: 'Claude Sonnet 5.5', isCustom: false }]
    }]

    async function signInFixture(origin: string) {
      const built = build({}, true)

      const incarnation: WorkIncarnation = {
        id: `reauth-${origin}`, accountKey: 'a'.repeat(64), generation: 1, origin, home: '/unused-fixture', pid: 470,
        exited: new Promise(() => {}), takePairingUrl: () => undefined, desktopBootstrapToken: () => 'reauth-loopback-token'
      }
      // Each Claude report to the platform can be held open, as a slow platform would hold it.

      const reports: string[] = []
      let hold: Promise<void> | undefined
      let refuse = false

      vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (input, init) => {
        if (String(input).startsWith(`${origin}/api/connect/link-state`)) {
          return Response.json({ linked: true, linkableHere: false, tunnelHostname: 'mac.example.test' })
        }

        const body = (init?.body ? JSON.parse(String(init.body)) : {}) as Record<string, unknown>

        if (body.operation === 'work_subscription_report') {
          if (body.provider === 'claude' && hold) {await hold}

          if (body.provider === 'claude' && refuse) {return new Response(null, { status: 503 })}
          reports.push(`${String(body.provider)}:${String(body.state)}`)

          return Response.json({ deviceServiceId: body.deviceServiceId, provider: body.provider, observedAt: body.observedAt,
            state: body.state, recordedAt: body.observedAt })
        }

        return Response.json({ ok: true })
      }))

      let host: WorkHost | undefined
      let pushProviders!: (providers: unknown[]) => void

      const spies = [
        vi.spyOn(WorkHost.prototype, 'current').mockImplementation(function (this: WorkHost) {
          host = this

          return incarnation
        }),
        vi.spyOn(modelDefault, 'watchWorkModelDefault').mockImplementation((_origin, _owner, _signal, _current, onProviders) => {
          pushProviders = providers => onProviders?.(providers)

          return { ready: Promise.resolve(), refresh: new Promise(() => {}) }
        }),
        vi.spyOn(WorkT3McpPublication.prototype, 'refresh').mockResolvedValue(undefined),
        vi.spyOn(WorkT3McpPublication.prototype, 'isPublished').mockReturnValue(false)
      ]

      const planStatus = () => built.bootstrapEvents.filter(event => event.reason === 'plan_status').length

      const holdClaudeReport = () => {
        let release!: () => void
        hold = new Promise<void>(resolve => {release = resolve})

        return () => {
          hold = undefined
          release()
        }
      }

      await built.work.activate()
      await vi.waitFor(() => expect(pushProviders).toBeDefined())

      return {
        ...built, reports, planStatus, holdClaudeReport, push: (providers: unknown[]) => pushProviders(providers),
        refuseClaudeReports: (value: boolean) => {refuse = value},
        settingsRoute: (onSettings: boolean | null) =>
          (host as unknown as { options: { settingsRouteChanged?(value: boolean | null): void } }).options.settingsRouteChanged?.(onSettings),
        restore: async () => {
          vi.unstubAllGlobals()
          await built.work.quit()

          for (const spy of spies) {spy.mockRestore()}
        }
      }
    }

    it('re-reads the plans once the platform has the new sign-in, so a lapsed sign-in\'s error does not stick after the owner signs in again', async () => {
      const fixture = await signInFixture('http://127.0.0.1:34311')
      const { reports, planStatus, holdClaudeReport, push } = fixture

      try {
        // Signed in.
        push(claude(true))
        await vi.waitFor(() => expect(reports).toContain('claude:connected'))
        await delay(20)

        // The sign-in lapses. The window re-reads at once, but the platform still holds "connected" for this Mac.
        let release = holdClaudeReport()
        let before = planStatus()
        push(claude(false))
        await vi.waitFor(() => expect(planStatus()).toBe(before + 1))
        await delay(20)
        expect(planStatus()).toBe(before + 1)
        // Once the platform has the lapse, the window reads again and the chip shows it.
        release()
        await vi.waitFor(() => expect(reports.at(-1)).toBe('claude:disconnected'))
        await vi.waitFor(() => expect(planStatus()).toBe(before + 2))

        // The owner signs in again in Work. The first read still finds "disconnected" on the platform: without a read after
        // the report lands, the chip kept that error until a restart.
        release = holdClaudeReport()
        before = planStatus()
        push(claude(true))
        await vi.waitFor(() => expect(planStatus()).toBe(before + 1))
        await delay(20)
        expect(planStatus()).toBe(before + 1)
        release()
        await vi.waitFor(() => expect(reports.at(-1)).toBe('claude:connected'))
        await vi.waitFor(() => expect(planStatus()).toBe(before + 2))

        // An unchanged repeat sends nothing new, and asks the window for nothing.
        before = planStatus()
        push(claude(true))
        await delay(20)
        expect(planStatus()).toBe(before)

        // The platform refuses a report: the next beat retries it, and the window reads again when that one lands.
        const read = vi.spyOn(providerConfig, 'readWorkProviders').mockResolvedValue(claude(false))

        try {
          fixture.refuseClaudeReports(true)
          before = planStatus()
          push(claude(false))
          await vi.waitFor(() => expect(fixture.logs).toContain('[atum-work] plan_fact_refresh_failed'))
          expect(planStatus()).toBe(before + 1)
          fixture.refuseClaudeReports(false)
          await fixture.work.setMacPlanFactsEnabled(fixture.deps.deviceServiceId()!, true)
          await vi.waitFor(() => expect(reports.at(-1)).toBe('claude:disconnected'))
          await vi.waitFor(() => expect(planStatus()).toBe(before + 2))
        } finally {
          read.mockRestore()
        }
      } finally {
        await fixture.restore()
      }
    })

    it('re-reads Work\'s plans every beat while a sign-in has lapsed, and at once when the owner leaves Work\'s Settings', async () => {
      const fixture = await signInFixture('http://127.0.0.1:34312')
      const { push, reports, deps, work, settingsRoute } = fixture
      let native = claude(true)
      const read = vi.spyOn(providerConfig, 'readWorkProviders').mockImplementation(async () => native)
      const start = Date.now()
      let now = start
      const clock = vi.spyOn(Date, 'now').mockImplementation(() => now)
      const beat = () => work.setMacPlanFactsEnabled(deps.deviceServiceId()!, true)

      try {
        push(claude(true))
        await vi.waitFor(() => expect(reports).toContain('claude:connected'))

        // Signed in: Work's plans are re-read every 5 minutes, not on every 60 s beat.
        now = start + 50_000
        await beat()
        await delay(10)
        expect(read).not.toHaveBeenCalled()

        // The sign-in lapses: Work never re-checks by itself when the owner signs in again, so each beat re-reads.
        native = claude(false)
        push(claude(false))
        await vi.waitFor(() => expect(reports.at(-1)).toBe('claude:disconnected'))
        now = start + 100_000
        await beat()
        await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(1))

        // The owner signs in again in Work; the next beat finds it and reports it.
        native = claude(true)
        now = start + 150_000
        await beat()
        await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2))
        await vi.waitFor(() => expect(reports.at(-1)).toBe('claude:connected'))

        // Signed in again: back to the 5-minute cadence.
        now = start + 200_000
        await beat()
        await delay(10)
        expect(read).toHaveBeenCalledTimes(2)

        // Leaving Work's Settings, where a plan is signed in again, re-reads at once.
        settingsRoute(true)
        expect(read).toHaveBeenCalledTimes(2)
        settingsRoute(false)
        await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(3))
        // A view that goes away is not the owner leaving Settings.
        settingsRoute(true)
        settingsRoute(null)
        await delay(10)
        expect(read).toHaveBeenCalledTimes(3)
      } finally {
        clock.mockRestore()
        read.mockRestore()
        await fixture.restore()
      }
    })
  })

  it('triggers fresh probe, work_heartbeat, model-bootstrap invalidation/refresh, and bootstrapUpdated on tunnel and heartbeat recovery without spamming steady-state online', async () => {
    const invalidateBootstrap = vi.fn()
    const refreshBootstrap = vi.fn()
    const { work, deps, bootstrapEvents } = build({
      invalidateBootstrap,
      refreshBootstrap
    }, true)
    const incarnation: WorkIncarnation = {
      id: 'hb-recovery-incarnation',
      accountKey: 'a'.repeat(64),
      generation: 1,
      origin: 'http://127.0.0.1:34300',
      home: '/unused-fixture',
      pid: 461,
      exited: new Promise(() => {}),
      takePairingUrl: () => undefined,
      desktopBootstrapToken: () => 'hb-recovery-loopback-token'
    }

    let failHeartbeat = true
    let heartbeatAttempts = 0
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input)

      if (url.startsWith('http://127.0.0.1:34300/api/connect/link-state')) {
        return Response.json({ linked: true, linkableHere: false, tunnelHostname: 'mac.example.test' })
      }

      const body = (init?.body ? JSON.parse(String(init.body)) : {}) as {
        operation?: string
        deviceServiceId?: string
        routeEpoch?: number
        tunnelState?: string
      }

      if (body.operation === 'work_heartbeat') {
        heartbeatAttempts += 1

        if (failHeartbeat) {
          return new Response(null, { status: 503 })
        }

        return Response.json({
          deviceServiceId: body.deviceServiceId,
          routeEpoch: body.routeEpoch,
          tunnelState: body.tunnelState ?? 'online',
          liveness: body.tunnelState ?? 'online',
          livenessSource: 'heartbeat',
          lastHeartbeatAt: Date.now(),
          recordedAt: Date.now()
        })
      }

      return Response.json({ ok: true })
    })
    vi.stubGlobal('fetch', fetcher)

    let probeState: { ok: boolean; rttMs?: number; at: number } | undefined = { ok: true, rttMs: 21, at: Date.now() }
    const current = vi.spyOn(WorkHost.prototype, 'current').mockReturnValue(incarnation)
    const watch = vi.spyOn(modelDefault, 'watchWorkModelDefault').mockReturnValue({
      ready: Promise.resolve(),
      refresh: new Promise(() => {})
    })
    const resetBackoff = vi.spyOn(WorkT3McpPublication.prototype, 'resetBackoff').mockImplementation(() => {
      probeState = undefined
    })
    const isPublished = vi.spyOn(WorkT3McpPublication.prototype, 'isPublished').mockReturnValue(true)
    const lastProbe = vi.spyOn(WorkT3McpPublication.prototype, 'lastTunnelProbe').mockImplementation(() => probeState)
    const refreshMcp = vi.spyOn(WorkT3McpPublication.prototype, 'refresh').mockImplementation(async () => {
      probeState = { ok: true, rttMs: 17, at: Date.now() }
    })

    try {
      await work.activate()
      await vi.waitFor(() => expect(heartbeatAttempts).toBe(1))

      // Failed initial heartbeat must NOT claim recovery or refresh bootstrap.
      expect(refreshBootstrap).not.toHaveBeenCalled()
      expect(bootstrapEvents.some(event => event.reason === 'heartbeat')).toBe(false)

      // Mismatched deviceServiceId on tunnelReady is ignored.
      work.tunnelReady('00000000-0000-4000-8000-ffffffffffff')
      await delay(20)
      expect(resetBackoff).not.toHaveBeenCalled()

      // Native SSH tunnel recovery for this device resets backoff, re-probes, sends online heartbeat,
      // and on transition to online invalidates + refreshes model-bootstrap and pushes bootstrapUpdated.
      failHeartbeat = false
      work.tunnelReady(deps.deviceServiceId()!)
      await vi.waitFor(() => expect(refreshBootstrap).toHaveBeenCalledTimes(1))
      expect(resetBackoff).toHaveBeenCalledTimes(1)
      expect(invalidateBootstrap).toHaveBeenCalled()
      expect(bootstrapEvents.filter(event => event.reason === 'heartbeat')).toHaveLength(1)

      // Subsequent steady-state online heartbeat (without prior failure/tunnelReady) does NOT spam bootstrap refresh.
      const beforeInvalidate = invalidateBootstrap.mock.calls.length
      await work.setMacPlanFactsEnabled(deps.deviceServiceId()!, true)
      await vi.waitFor(() => expect(heartbeatAttempts).toBe(3))
      await delay(20)
      expect(refreshBootstrap).toHaveBeenCalledTimes(1)
      expect(invalidateBootstrap).toHaveBeenCalledTimes(beforeInvalidate)
      expect(bootstrapEvents.filter(event => event.reason === 'heartbeat')).toHaveLength(1)

      // After a transient failure, the next online heartbeat transitions back to online and refreshes bootstrap again.
      failHeartbeat = true
      await work.setMacPlanFactsEnabled(deps.deviceServiceId()!, true)
      await vi.waitFor(() => expect(heartbeatAttempts).toBe(4))

      failHeartbeat = false
      await work.setMacPlanFactsEnabled(deps.deviceServiceId()!, true)
      await vi.waitFor(() => expect(refreshBootstrap).toHaveBeenCalledTimes(2))
      expect(bootstrapEvents.filter(event => event.reason === 'heartbeat')).toHaveLength(2)
    } finally {
      vi.unstubAllGlobals()
      current.mockRestore()
      watch.mockRestore()
      resetBackoff.mockRestore()
      isPublished.mockRestore()
      lastProbe.mockRestore()
      refreshMcp.mockRestore()
      await work.quit()
    }
  })

  it('does not let a deferred in-flight online heartbeat suppress the recovery bootstrap refresh after tunnelReady()', async () => {
    const invalidateBootstrap = vi.fn()
    const refreshBootstrap = vi.fn()
    const { work, deps, bootstrapEvents } = build({
      invalidateBootstrap,
      refreshBootstrap
    }, true)
    const incarnation: WorkIncarnation = {
      id: 'hb-deferred-incarnation',
      accountKey: 'a'.repeat(64),
      generation: 1,
      origin: 'http://127.0.0.1:34301',
      home: '/unused-fixture',
      pid: 462,
      exited: new Promise(() => {}),
      takePairingUrl: () => undefined,
      desktopBootstrapToken: () => 'hb-deferred-loopback-token'
    }

    let heartbeatAttempts = 0
    let releaseSecondHeartbeat: (() => void) | undefined
    const secondHeartbeatInFlight = new Promise<void>(resolve => {
      releaseSecondHeartbeat = resolve
    })
    let notifySecondHeartbeatArrived: (() => void) | undefined
    const secondHeartbeatArrived = new Promise<void>(resolve => {
      notifySecondHeartbeatArrived = resolve
    })
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input)

      if (url.startsWith('http://127.0.0.1:34301/api/connect/link-state')) {
        return Response.json({ linked: true, linkableHere: false, tunnelHostname: 'mac.example.test' })
      }

      const body = (init?.body ? JSON.parse(String(init.body)) : {}) as {
        operation?: string
        deviceServiceId?: string
        routeEpoch?: number
        tunnelState?: string
      }

      if (body.operation === 'work_heartbeat') {
        heartbeatAttempts += 1

        if (heartbeatAttempts === 2) {
          notifySecondHeartbeatArrived?.()
          await secondHeartbeatInFlight
        }

        return Response.json({
          deviceServiceId: body.deviceServiceId,
          routeEpoch: body.routeEpoch,
          tunnelState: body.tunnelState ?? 'online',
          liveness: body.tunnelState ?? 'online',
          livenessSource: 'heartbeat',
          lastHeartbeatAt: Date.now(),
          recordedAt: Date.now()
        })
      }

      return Response.json({ ok: true })
    })
    vi.stubGlobal('fetch', fetcher)

    let probeState: { ok: boolean; rttMs?: number; at: number } | undefined = { ok: true, rttMs: 18, at: Date.now() }
    let probeEpoch = 1
    let releaseFreshProbe: (() => void) | undefined
    const freshProbeReady = new Promise<void>(resolve => {
      releaseFreshProbe = resolve
    })
    let holdNextProbe = false
    const current = vi.spyOn(WorkHost.prototype, 'current').mockReturnValue(incarnation)
    const watch = vi.spyOn(modelDefault, 'watchWorkModelDefault').mockReturnValue({
      ready: Promise.resolve(),
      refresh: new Promise(() => {})
    })
    const currentProbeEpochSpy = vi.spyOn(WorkT3McpPublication.prototype, 'currentProbeEpoch').mockImplementation(() => probeEpoch)
    const resetBackoff = vi.spyOn(WorkT3McpPublication.prototype, 'resetBackoff').mockImplementation(() => {
      probeEpoch += 1
      probeState = undefined
    })
    const isPublished = vi.spyOn(WorkT3McpPublication.prototype, 'isPublished').mockReturnValue(true)
    const lastProbe = vi.spyOn(WorkT3McpPublication.prototype, 'lastTunnelProbe').mockImplementation(() => probeState)
    const refreshMcp = vi.spyOn(WorkT3McpPublication.prototype, 'refresh').mockImplementation(async () => {
      if (holdNextProbe) {
        holdNextProbe = false
        await freshProbeReady
      }
      probeState = { ok: true, rttMs: 15, at: Date.now() }
    })

    try {
      // 1. Initial acknowledged online heartbeat completes.
      await work.activate()
      await vi.waitFor(() => expect(refreshBootstrap).toHaveBeenCalledTimes(1))
      expect(heartbeatAttempts).toBe(1)
      expect(bootstrapEvents.filter(event => event.reason === 'heartbeat')).toHaveLength(1)

      // 2. Start a second periodic online heartbeat and hold its HTTP response in flight.
      const periodic = work.setMacPlanFactsEnabled(deps.deviceServiceId()!, true)
      await secondHeartbeatArrived
      expect(heartbeatAttempts).toBe(2)

      // 3. While the second heartbeat is in flight, tunnelReady() clears lastAcknowledgedHeartbeat
      //    and starts a fresh probe (held briefly so the stale response lands first).
      holdNextProbe = true
      work.tunnelReady(deps.deviceServiceId()!)
      await delay(10)

      // 4. Resolve the stale in-flight heartbeat BEFORE the fresh recovery heartbeat runs.
      //    Its response must NOT restore lastAcknowledgedHeartbeat to 'online'.
      releaseSecondHeartbeat?.()
      await periodic
      await delay(15)
      expect(refreshBootstrap).toHaveBeenCalledTimes(1)

      // 5. Complete the fresh probe -> the recovery online heartbeat MUST still fire both
      //    the 'heartbeat' bootstrapUpdated event and a forced refreshBootstrap().
      releaseFreshProbe?.()
      await vi.waitFor(() => expect(heartbeatAttempts).toBe(3))
      await vi.waitFor(() => expect(refreshBootstrap).toHaveBeenCalledTimes(2))
      expect(bootstrapEvents.filter(event => event.reason === 'heartbeat')).toHaveLength(2)
    } finally {
      releaseSecondHeartbeat?.()
      releaseFreshProbe?.()
      vi.unstubAllGlobals()
      current.mockRestore()
      watch.mockRestore()
      currentProbeEpochSpy.mockRestore()
      resetBackoff.mockRestore()
      isPublished.mockRestore()
      lastProbe.mockRestore()
      refreshMcp.mockRestore()
      await work.quit()
    }
  })

  it('still emits the final offline heartbeat on quit even when Electron sets closing=true and advances generation via account.close()', async () => {
    let isClosing = false
    let generation = 1
    let activeDeviceId: string | undefined = '00000000-0000-4000-8000-0000000000a1'
    const { work } = build({
      closing: () => isClosing,
      scope: () => ({ accountKey: 'a'.repeat(64), generation }),
      deviceServiceId: () => activeDeviceId
    }, true)
    const incarnation: WorkIncarnation = {
      id: 'hb-quit-offline-incarnation',
      accountKey: 'a'.repeat(64),
      generation: 1,
      origin: 'http://127.0.0.1:34302',
      home: '/unused-fixture',
      pid: 463,
      exited: new Promise(() => {}),
      takePairingUrl: () => undefined,
      desktopBootstrapToken: () => 'hb-quit-offline-loopback-token'
    }

    const heartbeatStates: string[] = []
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = String(input)

      if (url.startsWith('http://127.0.0.1:34302/api/connect/link-state')) {
        return Response.json({ linked: true, linkableHere: false, tunnelHostname: 'mac.example.test' })
      }

      const body = (init?.body ? JSON.parse(String(init.body)) : {}) as {
        operation?: string
        deviceServiceId?: string
        routeEpoch?: number
        tunnelState?: string
      }

      if (body.operation === 'work_heartbeat' && body.tunnelState) {
        heartbeatStates.push(body.tunnelState)

        return Response.json({
          deviceServiceId: body.deviceServiceId,
          routeEpoch: body.routeEpoch,
          tunnelState: body.tunnelState,
          liveness: body.tunnelState,
          livenessSource: 'heartbeat',
          lastHeartbeatAt: Date.now(),
          recordedAt: Date.now()
        })
      }

      return Response.json({ ok: true })
    })
    vi.stubGlobal('fetch', fetcher)

    const current = vi.spyOn(WorkHost.prototype, 'current').mockReturnValue(incarnation)
    const watch = vi.spyOn(modelDefault, 'watchWorkModelDefault').mockReturnValue({
      ready: Promise.resolve(),
      refresh: new Promise(() => {})
    })
    const isPublished = vi.spyOn(WorkT3McpPublication.prototype, 'isPublished').mockReturnValue(true)
    const lastProbe = vi.spyOn(WorkT3McpPublication.prototype, 'lastTunnelProbe').mockReturnValue({
      ok: true,
      rttMs: 14,
      at: Date.now()
    })
    const refreshMcp = vi.spyOn(WorkT3McpPublication.prototype, 'refresh').mockResolvedValue(undefined)

    try {
      await work.activate()
      await vi.waitFor(() => expect(heartbeatStates).toContain('online'))

      isClosing = true
      const quitPromise = work.quit()
      // Simulate Electron main.ts:28027 (deviceIdentity.signOut) and main.ts:28051 (account.close)
      // running synchronously in the same tick right after work.quit() is invoked.
      activeDeviceId = undefined
      generation += 1
      await quitPromise
      await vi.waitFor(() => expect(heartbeatStates).toContain('offline'))
    } finally {
      vi.unstubAllGlobals()
      current.mockRestore()
      watch.mockRestore()
      isPublished.mockRestore()
      lastProbe.mockRestore()
      refreshMcp.mockRestore()
    }
  })

  describe('Work managed-link and desktop peer lifecycle', () => {
    /**
     * Keeps `WorkHost` and `WorkSidecar.current()` (including the real `runtimeAccount()` gate)
     * intact while replacing only child-process launch with an in-memory incarnation.
     */
    function stubPersonalWorkHost(config: {
      id: string
      origin: string
      home: string
      pid: number
      bootstrapToken: string
      onStart?: (ctx: {
        gateway: Record<string, string>
        host: WorkHost
        incarnation: WorkIncarnation
        peerEnvironments?: (refresh: boolean) => Promise<WorkPeerEnvironmentsSnapshot>
      }) => void
    }) {
      let host: WorkHost | undefined
      let live: WorkIncarnation | undefined
      const realHostStart = WorkHost.prototype.start

      vi.spyOn(t3Auth, 'createT3AuthCli').mockReturnValue({
        sessionIds: async () => [], revokeSession: async () => {}, pairingIds: async () => [], revokePairing: async () => true
      })

      vi.spyOn(WorkHost.prototype, 'start').mockImplementation(async function (this: WorkHost, input) {
        host = this
        // Only the synchronous launch check needs the supported target. Restore before any async work.
        const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
        const arch = Object.getOwnPropertyDescriptor(process, 'arch')!

        try {
          Object.defineProperties(process, { platform: { value: 'darwin' }, arch: { value: 'arm64' } })

          return realHostStart.call(this, input)
        } finally {
          Object.defineProperties(process, { platform, arch })
        }
      })

      vi.spyOn(sidecarProcess.WorkSidecar.prototype, 'start').mockImplementation(async function (this: unknown) {
        const self = this as {
          options: {
            account: { key: string; generation: number; root: string }
            prepare?(signal: AbortSignal): Promise<void>
            gatewayEnvironment(): Record<string, string>
            revokeCredentials(): void
            ready?(): void
            current(): boolean
          }
          live?: WorkIncarnation
          teardown?: Promise<void>
          controller?: AbortController
        }

        if (!self.options.current()) {
          throw new Error('work_unavailable')
        }

        const controller = new AbortController()
        self.controller = controller
        await self.options.prepare?.(controller.signal)
        const gateway = self.options.gatewayEnvironment()
        mkdirSync(config.home, { recursive: true })
        let finish!: () => void
        const exited = new Promise<void>(resolve => { finish = resolve })
        controller.signal.addEventListener('abort', () => {
          self.options.revokeCredentials()
          self.live = undefined
          finish()
        }, { once: true })

        live = {
          id: config.id,
          accountKey: self.options.account.key,
          generation: self.options.account.generation,
          origin: config.origin,
          home: config.home,
          pid: config.pid,
          exited,
          takePairingUrl: () => undefined,
          desktopBootstrapToken: () => config.bootstrapToken
        }
        self.live = live
        self.teardown = exited

        const hostOptions = host as unknown as {
          options: { peerEnvironments?(refresh: boolean): Promise<WorkPeerEnvironmentsSnapshot> }
        }

        config.onStart?.({ gateway, host: host!, incarnation: live, peerEnvironments: hostOptions.options.peerEnvironments })
        self.options.ready?.()

        return live
      })

      return { host: () => host, incarnation: () => live }
    }

    it('heals lost Connect config at startup, publishes MCP and peer, and respects Disconnect this Mac', async () => {
      const environmentId = '67000000-0000-4000-8000-0000000000e1'
      const guest = vi.spyOn(workSurface, 'createWorkGuestHost')

      const remote = {
        deviceServiceId: '67000000-0000-4000-8000-0000000000d2', displayName: 'Other Mac',
        enrollmentEpoch: 1, routeEpoch: 2, livenessState: 'online', lastSeenAt: null, reachable: true,
        endpoint: 'https://remote.atumplatform.com', environmentId: '67000000-0000-4000-8000-0000000000e2',
        expiresAtMs: Date.now() + 300_000
      }

      const realFetch = globalThis.fetch
      const directory = { peers: [remote], priority: { revision: 2, deviceOrder: [remote.deviceServiceId] } }
      const revocations: Record<string, unknown>[] = []
      const checks: Record<string, unknown>[] = []
      let checkReply = () => Response.json({})
      let gateway: Record<string, string> = {}
      let readPeerSnapshot!: (refresh: boolean) => Promise<WorkPeerEnvironmentsSnapshot>
      const releasedAccounts: string[] = []
      const operations: string[] = []
      let unlinkCalls = 0
      const tunnelHostname = 'mac-link.work-tunnel.atumplatform.com'
      const linkState = { linked: false, linkRevoked: false, linkableHere: true, tunnelHostname: '' }
      const relayIssuer = 'https://relay.atumplatform.com'

      const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
        const url = String(input)

        if (url === remote.endpoint + '/api/atum/desktop-peer/exchange') {
          return Response.json({ bootstrapToken: 'fixture', environmentId: remote.environmentId, expiresAtMs: Date.now() + 60_000 })
        }

        if (url === 'http://127.0.0.1:34319/.well-known/t3/environment' ||
            url === `https://${tunnelHostname}/.well-known/t3/environment`) {return Response.json({ environmentId })}

        if (url.startsWith('http://127.0.0.1:34319/api/connect/link-state')) {return Response.json(linkState)}

        switch (new URL(url).pathname) {
          case '/api/auth/sessions': return Response.json({ sessions: [] })

          case '/v1/client/environment-link-challenges': return Response.json({ challenge: 'challenge' })

          case '/api/connect/link-proof': return Response.json('proof')

          case '/v1/client/environment-links': return Response.json({
            ok: true, environmentId, relayIssuer, cloudUserId: 'owner', environmentCredential: 'fixture',
            cloudMintPublicKey: 'fixture', endpoint: { providerKind: 'cloudflare_tunnel' },
            endpointRuntime: { providerKind: 'cloudflare_tunnel', connectorToken: 'fixture' }
          })

          case '/api/connect/relay-config':
            operations.push(`${init?.method} relay-config`)
            Object.assign(linkState, { linked: true, tunnelHostname })

            return Response.json({ ok: true })

          case '/api/connect/unlink':
            unlinkCalls += 1
            Object.assign(linkState, { linked: false, tunnelHostname: '' })

            return Response.json({ ok: true })

          case '/.well-known/oauth-authorization-server':
            return Response.json({ registration_endpoint: `https://${tunnelHostname}/oauth/mcp/register` })

          case '/oauth/mcp/register': return Response.json({ client_id: 'fixture-client' })

          case '/api/auth/pairing-token': return Response.json({ credential: 'fixture', access: 'full-access' })
          case '/oauth/mcp/decision': {
            const { authorization } = JSON.parse(String(init?.body))

            return Response.json({ redirectTo: `${authorization.redirect_uri}?state=${authorization.state}&code=fixture` })
          }

          case '/oauth/mcp/token': {
            const claims = Buffer.from(JSON.stringify({ kind: 'session', sid: environmentId })).toString('base64url')

            return Response.json({ access_token: `${claims}.fixture`, expires_in: 2_592_000 })
          }

          case '/mcp': return Response.json({ result: { supportedVersions: ['2026-07-28'] } })

          case '/atum-work/desktop-peer/revoke':
            expect(new Headers(init?.headers).get('authorization')).toBe(`Bearer ${gateway.ATUM_WORK_CONNECTOR_TOKEN}`)
            revocations.push(JSON.parse(String(init?.body)))

            return new Response(null, { status: 204 })
        }

        if (url.startsWith('http://127.0.0.1:')) {return realFetch(input, init)}

        const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
        const op = String(body.operation ?? '')
        operations.push(op)

        if (op.startsWith('work_desktop_peer_')) {
          expect(body).toMatchObject({ contract: '1.1', proof: { payload: { operation: op }, signature: expect.any(String) } })
        }

        if (op === 'work_desktop_peer_check') {
          checks.push(body)

          return checkReply()
        }

        if (op === 'work_relay_priority_read') {return Response.json(directory.priority)}

        if (op === 'work_desktop_peer_host_set') {return Response.json({ ...body, ok: true, enrollmentEpoch: 1 })}

        if (op === 'work_desktop_peer_host_clear') {return Response.json({ ok: true, cleared: true })}

        if (op === 'work_desktop_peers_read') {return Response.json({ revision: 1, peers: directory.peers })}

        if (op === 'work_desktop_peer_assertion_mint') {
          return Response.json({
            assertion: 'header.payload.signature', endpoint: remote.endpoint, environmentId: remote.environmentId,
            targetDeviceServiceId: remote.deviceServiceId, targetEnrollmentEpoch: remote.enrollmentEpoch,
            targetRouteEpoch: remote.routeEpoch, expiresAt: Date.now() + 60_000
          })
        }

        return Response.json({ ok: true })
      })

      const accountKey = 'a'.repeat(64)
      let activeScope: { accountKey: string; generation: number } = { accountKey, generation: 1 }
      let activeDeviceId: string | undefined = '67000000-0000-4000-8000-0000000000d1'

      const { work, deps } = build({
        scope: () => activeScope,
        deviceServiceId: () => activeDeviceId,
        connectAssertion: async () => 'assertion',
        onWorkManagedLinkReleased: releasedAccount => {
          releasedAccounts.push(releasedAccount)
        }
      }, true)

      const account = { root: join(deps.userData, 'work-accounts', 'a'.repeat(32)) }
      const paths = workSessionPaths(account)
      createKeychainSecretStore({ account, safeStorage: deps.safeStorage }).set('t3-mcp-desktop-link', 'linked')
      expect(new WorkPlanFacts(account.root).enabled()).toBe(true)
      let liveIncarnation: WorkIncarnation | undefined
      let linkOwner: ReturnType<WorkT3McpPublication['linkOwner']> | undefined

      const refresh = WorkT3McpPublication.prototype.refresh
      vi.spyOn(WorkT3McpPublication.prototype, 'refresh').mockImplementation(async function (
        this: WorkT3McpPublication,
        target
      ) {
        linkOwner = this.linkOwner()
        await refresh.call(this, target)
      })
      vi.spyOn(WorkSession.prototype, 'openOwnerView').mockImplementation(async () => ({
        state: 'paired', incarnation: liveIncarnation!,
        view: { close: vi.fn(), onClosed: vi.fn() } as unknown as OwnerViewPort
      }))

      const hostStub = stubPersonalWorkHost({
        id: 'peer-disconnect',
        origin: 'http://127.0.0.1:34319',
        home: paths.home,
        pid: 519,
        bootstrapToken: 'loopback-link-token',
        onStart: ctx => {
          gateway = ctx.gateway
          liveIncarnation = ctx.incarnation
          readPeerSnapshot = ctx.peerEnvironments!
        }
      })

      vi.spyOn(WorkPlanFacts.prototype, 'withdraw').mockResolvedValue(undefined)
      vi.spyOn(modelDefault, 'watchWorkModelDefault').mockReturnValue({ ready: Promise.resolve(), refresh: new Promise(() => {}) })
      vi.stubGlobal('fetch', mockFetch)

      try {
        await work.activate()
        const allowed = guest.mock.calls[0][0].isAllowedPeerRequest!

        await vi.waitFor(() => {
          expect(allowed(liveIncarnation!, remote.endpoint)).toBe(true)
          expect(linkOwner?.holders(accountKey)).toEqual(['mcp', 'peer'])
          expect(operations.filter(op => op === 'POST relay-config')).toHaveLength(1)
          expect(operations).toContain('work_t3_mcp_set')
          expect(operations).toContain('work_desktop_peer_host_set')
          expect(operations).toContain('work_heartbeat')
        })

        expect(allowed({ ...liveIncarnation! }, remote.endpoint)).toBe(false)
        expect(allowed({ ...liveIncarnation!, accountKey: 'company:other' }, remote.endpoint)).toBe(false)
        vi.spyOn(WorkHost.prototype, 'companyCustodyLocked').mockReturnValueOnce(true)
        expect(allowed(liveIncarnation!, remote.endpoint)).toBe(false)
        vi.spyOn(deps, 'scope').mockReturnValueOnce({ accountKey: 'b'.repeat(64), generation: 2 })
        expect(allowed(liveIncarnation!, remote.endpoint)).toBe(false)
        expect(allowed(liveIncarnation!, remote.endpoint)).toBe(true)

        // The snapshot carries the owner's order, and a change to the order alone changes its revision.
        const placed = await readPeerSnapshot(false)
        expect(placed.peers).toEqual([expect.objectContaining({ id: remote.deviceServiceId, priorityRank: 1 })])
        expect(placed.localMac).toEqual({ id: deps.deviceServiceId() })
        directory.priority = { revision: 3, deviceOrder: [deps.deviceServiceId()!, remote.deviceServiceId] }
        await handlers.get(MATRIX_WORK_IPC.request)!({}, { kind: 'readRelayPriority' })
        const reordered = await readPeerSnapshot(false)
        expect(reordered.peers[0].priorityRank).toBe(2)
        expect(reordered.localMac).toEqual({ id: deps.deviceServiceId(), priorityRank: 1 })
        expect(reordered.revision).not.toBe(placed.revision)

        // The target asks the platform itself for each action, and only for the binding it published.
        const binding = {
          owner: '67000000-0000-4000-8000-0000000000a1', callerKind: 'desktop', callerDeviceId: remote.deviceServiceId,
          callerEnrollmentEpoch: 1, targetDeviceId: deps.deviceServiceId(), targetEnrollmentEpoch: 1, targetRouteEpoch: 1,
          targetEnvironmentId: environmentId, assertionId: '67000000-0000-4000-8000-0000000000f1', expiresAt: Date.now() + 90_000
        }

        const check = async (input: unknown = binding, token = gateway.ATUM_WORK_CONNECTOR_TOKEN) =>
        {
          const response = await realFetch(new URL('/desktop-peer/check', gateway.ATUM_WORK_CONNECTOR_URL), {
            method: 'POST', headers: { authorization: `Bearer ${token}` },
            body: JSON.stringify({ version: 1, action: 'rpc', binding: input })
          })

          const answer = await response.json() as { status?: string; reason?: string }

          return answer.reason ?? answer.status ?? response.status
        }

        checkReply = () => Response.json({ ok: true, assertionId: binding.assertionId, checkedAtMs: 1 })
        expect(await check()).toBe('current')
        expect(checks[0]).toMatchObject({ deviceServiceId: deps.deviceServiceId(), binding: { callerId: remote.deviceServiceId, routeEpoch: 1 } })
        checkReply = () => Response.json({ error: 'binding_revoked' }, { status: 403 })
        expect(await check()).toBe('session_revoked')
        checkReply = () => Response.json({ error: 'desktop_peer_policy_unavailable' }, { status: 503 })
        expect(await check()).toBe('unavailable')

        checkReply = () => {throw new TypeError('offline')}
        expect(await check()).toBe('unavailable')
        expect(checks).toHaveLength(4)

        for (const [stale, reason] of [
          [{ targetEnrollmentEpoch: 2 }, 'epoch_changed'], [{ targetRouteEpoch: 9 }, 'route_changed'],
          [{ targetEnvironmentId: remote.environmentId }, 'route_changed'],
          [{ owner: remote.deviceServiceId }, 'session_revoked'],
          [{ targetDeviceId: '67000000-0000-4000-8000-0000000000d9' }, 'session_revoked']
        ] as const) {
          expect(await check({ ...binding, ...stale })).toBe(reason)
        }

        expect(await check(binding, 'forged')).toBe(401)
        expect(checks).toHaveLength(4)

        // A Mac removed from the account loses its sessions here. This Mac's own MCP credentials are not part of that.
        const grantsBefore = readFileSync(gateway.ATUM_WORK_FORWARD_GRANTS_FILE, 'utf8')
        expect(JSON.parse(grantsBefore)).toEqual([expect.objectContaining({ clientId: 'fixture-client', enabled: true })])
        expect(revocations).toEqual([])
        directory.peers = []
        await readPeerSnapshot(true)
        await vi.waitFor(() => expect(revocations).toEqual([expect.objectContaining({
          reason: 'device_removed', callerDeviceId: remote.deviceServiceId, targetDeviceId: deps.deviceServiceId(), keep: null
        })]))
        expect(readFileSync(gateway.ATUM_WORK_FORWARD_GRANTS_FILE, 'utf8')).toBe(grantsBefore)
        directory.peers = [remote]
        await readPeerSnapshot(true)
        expect(revocations).toHaveLength(1)

        // Sleep is not a removal. The peers wait and nothing is owed.
        work.suspend()
        expect(await check()).toBe('unavailable')
        work.wake()
        await vi.waitFor(async () => {
          checkReply = () => Response.json({ ok: true, assertionId: binding.assertionId, checkedAtMs: 1 })
          expect(await check()).toBe('current')
        })
        expect(revocations).toHaveLength(1)

        // A later config loss may get the same hostname before either cached
        // publication expires. Both rows still need a fresh acknowledgement.
        operations.length = 0
        Object.assign(linkState, { linked: false, tunnelHostname: '' })
        await work.setMacPlanFactsEnabled(deps.deviceServiceId()!, true)
        await vi.waitFor(() => {
          expect(operations.filter(op => op === 'POST relay-config')).toHaveLength(1)
          expect(operations).toContain('work_t3_mcp_set')
          expect(operations).toContain('work_desktop_peer_host_set')
        })

        // "Disconnect this Mac" turns plan reporting off. The Mac must leave the peer directory and drop its tunnel.
        await work.setMacPlanFactsEnabled(deps.deviceServiceId()!, false)
        expect(allowed(liveIncarnation!, remote.endpoint)).toBe(false)
        expect(new WorkPlanFacts(account.root).enabled()).toBe(false)
        expect(operations).toContain('work_t3_mcp_clear')
        expect(linkState.linked).toBe(false)
        expect(operations).toContain('work_desktop_peer_host_clear')
        expect(revocations.at(-1)).toMatchObject({ reason: 'host_withdrawn', callerDeviceId: null, keep: null })
        expect(linkOwner!.holders(accountKey)).toEqual([])
        expect(releasedAccounts).toEqual([accountKey])

        // Wake, network recovery and the publication timer must not re-advertise or re-link a disconnected Mac.
        operations.length = 0
        work.tunnelReady(deps.deviceServiceId())
        await new Promise(resolve => setTimeout(resolve, 50))
        expect(linkOwner!.holders(accountKey)).toEqual([])
        expect(linkOwner!.isPending(accountKey)).toBe(false)
        expect(operations).not.toContain('POST relay-config')
        expect(operations).not.toContain('work_t3_mcp_set')
        expect(operations).not.toContain('work_desktop_peer_host_set')

        // Reconnecting publishes again.
        await work.setMacPlanFactsEnabled(deps.deviceServiceId()!, true)
        await vi.waitFor(() => {
          expect(allowed(liveIncarnation!, remote.endpoint)).toBe(true)
          expect(linkOwner!.holders(accountKey)).toEqual(['mcp', 'peer'])
          expect(operations).toContain('POST relay-config')
          expect(operations).toContain('work_t3_mcp_set')
          expect(operations).toContain('work_desktop_peer_host_set')
        })
        // Sign-out immediately fences normal host/UI/account access while still telling the retiring
        // personal Work child about peer revocation and unlinking when the last managed-link holder releases.
        const signOutDeviceId = activeDeviceId!
        const unlinksBeforeSignOut = unlinkCalls
        await linkOwner!.releaseAll('b'.repeat(64))
        expect(unlinkCalls).toBe(unlinksBeforeSignOut)
        expect(linkState.linked).toBe(true)
        work.beginSignOut(signOutDeviceId)
        expect(allowed(liveIncarnation!, remote.endpoint)).toBe(false)
        expect(work.enabled()).toBe(false)
        expect(hostStub.host()?.current()).toBeUndefined()
        expect(await work.linkedRelay(new AbortController().signal)).toBeNull()
        expect(await check()).toBe('unavailable')

        // A wrong account must never receive retiring child access or unlink rights.
        const savedScope = activeScope
        activeScope = { accountKey: 'b'.repeat(64), generation: 2 }
        expect(allowed(liveIncarnation!, remote.endpoint)).toBe(false)
        expect(hostStub.host()?.current()).toBeUndefined()
        activeScope = savedScope
        // Repeated sign-out or another account releasing its link must not cause a second unlink.
        work.beginSignOut(signOutDeviceId)
        await linkOwner!.releaseAll('b'.repeat(64))
        expect(unlinkCalls).toBe(unlinksBeforeSignOut + 1)

        // Match real sign-out ordering: device identity signs out before work.retire(workDevice).
        activeDeviceId = undefined
        await work.retire(signOutDeviceId)
        const owedAfterSignOut = (JSON.parse(readFileSync(join(paths.work, 'peer-revocations.json'), 'utf8')) as { owed: unknown[] }).owed
        expect({
          revocationReason: revocations.at(-1)?.reason,
          revocationCaller: revocations.at(-1)?.callerDeviceId,
          owedAfterSignOut: owedAfterSignOut.length,
          unlinksDuringSignOut: unlinkCalls - unlinksBeforeSignOut,
          linked: linkState.linked,
          holders: linkOwner!.holders(accountKey)
        }).toEqual({
          revocationReason: 'signed_out',
          revocationCaller: null,
          owedAfterSignOut: 0,
          unlinksDuringSignOut: 1,
          linked: false,
          holders: []
        })
      } finally {
        vi.unstubAllGlobals()
        await work.quit().catch(() => undefined)
      }
    })

    it('Sol R3 P1 #2: pairs the owner session when headless Work returns 401 on POST /api/connect/unlink and logs managed_link_unlink_failed on error', async () => {
      const environmentId = '67000000-0000-4000-8000-0000000000e1'
      const realFetch = globalThis.fetch
      const logs: string[] = []
      let ownerPaired = false
      let forceUnlinkError = false
      let unlinkAttempts = 0
      const linkState = { linked: true, linkRevoked: false, linkableHere: false, tunnelHostname: 'mac-headless.work-tunnel.atumplatform.com' }

      const partitionFetch = vi.fn<typeof fetch>(async (input, init) => {
        const url = String(input)

        if (url === 'http://127.0.0.1:34318/api/connect/unlink' && init?.method === 'POST') {
          unlinkAttempts += 1

          if (forceUnlinkError) {
            return new Response(null, { status: 500 })
          }

          if (!ownerPaired) {
            return new Response(null, { status: 401 })
          }

          return Response.json({ ok: true })
        }

        if (url === 'http://127.0.0.1:34318/.well-known/t3/environment' ||
            url === `https://${linkState.tunnelHostname}/.well-known/t3/environment`) {
          return Response.json({ environmentId })
        }

        if (url.startsWith('http://127.0.0.1:34318/api/connect/link-state')) {
          return Response.json(linkState)
        }

        return realFetch(input, init)
      })

      const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
        const url = String(input)

        if (url === 'http://127.0.0.1:34318/.well-known/t3/environment' ||
            url === `https://${linkState.tunnelHostname}/.well-known/t3/environment`) {
          return Response.json({ environmentId })
        }

        if (url.startsWith('http://127.0.0.1:34318/api/connect/link-state')) {
          return Response.json(linkState)
        }

        if (url.startsWith('http://127.0.0.1:')) {
          return realFetch(input, init)
        }

        const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
        const op = String(body.operation ?? '')

        if (op === 'work_desktop_peer_host_set') {
          return Response.json({ ...body, ok: true, enrollmentEpoch: 1 })
        }

        if (op === 'work_desktop_peer_host_clear') {
          return Response.json({ ok: true, cleared: true })
        }

        if (op === 'work_desktop_peers_read') {
          return Response.json({ revision: 1, peers: [] })
        }

        return Response.json({ ok: true })
      })

      const { work, deps } = build({
        log: line => { logs.push(line) },
        sessionFromPartition: () => ({
          fetch: partitionFetch,
          clearStorageData: async () => {},
          clearCache: async () => {},
          clearAuthCache: async () => {}
        }) as never
      }, true)

      const accountRoot = join(deps.userData, 'work-accounts', 'a'.repeat(32))
      const paths = workSessionPaths({ root: accountRoot })
      let capturedLinkOwner: ReturnType<WorkT3McpPublication['linkOwner']> | undefined
      const fakeView = { close: vi.fn(), onClosed: vi.fn() } as unknown as OwnerViewPort

      const openOwnerSpy = vi.spyOn(WorkSession.prototype, 'openOwnerView').mockImplementation(async () => {
        ownerPaired = true

        return { state: 'paired', incarnation: hostStub.incarnation()!, view: fakeView }
      })

      vi.spyOn(WorkT3McpPublication.prototype, 'refresh').mockImplementation(async function (this: WorkT3McpPublication) {
        capturedLinkOwner = this.linkOwner()
      })

      const hostStub = stubPersonalWorkHost({
        id: 'peer-headless-unlink',
        origin: 'http://127.0.0.1:34318',
        home: paths.home,
        pid: 518,
        bootstrapToken: 'loopback-link-token'
      })

      vi.spyOn(modelDefault, 'watchWorkModelDefault').mockReturnValue({ ready: Promise.resolve(), refresh: new Promise(() => {}) })
      vi.stubGlobal('fetch', mockFetch)

      try {
        await work.activate()
        await vi.waitFor(() => {
          expect(capturedLinkOwner?.holders('a'.repeat(64))).toEqual(['peer'])
        })
        expect(openOwnerSpy).toHaveBeenCalledTimes(0)

        // Cold headless child: first POST /api/connect/unlink gets 401 -> pairs owner view -> retries 200.
        await capturedLinkOwner!.release('peer', { accountKey: 'a'.repeat(64) })
        expect(openOwnerSpy).toHaveBeenCalledTimes(1)
        expect(unlinkAttempts).toBe(2)
        expect(logs).toContain('[atum-work] managed_link_released')
        expect(logs).not.toContain('[atum-work] managed_link_unlink_failed')

        // Failed unlink logs managed_link_unlink_failed instead of managed_link_released.
        logs.length = 0
        forceUnlinkError = true
        await capturedLinkOwner!.releaseAll('a'.repeat(64))
        expect(logs).toContain('[atum-work] managed_link_unlink_failed')
        expect(logs).not.toContain('[atum-work] managed_link_released')
      } finally {
        vi.unstubAllGlobals()
        await work.quit().catch(() => undefined)
      }
    })

    it.each(['sign-out', 'direct retirement'])('gates post-wake re-publication on tunnel 200 and stops retries on %s', async path => {
      const environmentId = '67000000-0000-4000-8000-0000000000e9'
      const realFetch = globalThis.fetch
      const tunnelHostname = 'mac-wake.work-tunnel.atumplatform.com'
      const linkState = { linked: true, linkRevoked: false, linkableHere: false, tunnelHostname }
      const operations: string[] = []
      let externalStatus = 200
      let externalProbes = 0
      let unlinkCalls = 0
      let suspendDuringSet = false
      let online = true
      let release!: () => void
      const unlinkResponse = new Promise<void>(resolve => {release = resolve})

      const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
        const url = String(input)

        if (url === 'http://127.0.0.1:34320/.well-known/t3/environment') {
          return Response.json({ environmentId })
        }

        if (url === `https://${tunnelHostname}/.well-known/t3/environment`) {
          externalProbes += 1

          if (externalStatus !== 200) {
            return new Response(null, { status: externalStatus })
          }

          return Response.json({ environmentId })
        }

        if (url.startsWith('http://127.0.0.1:34320/api/connect/link-state')) {
          return Response.json(linkState)
        }

        if (url === 'http://127.0.0.1:34320/api/connect/unlink') {
          unlinkCalls += 1
          await unlinkResponse

          return path === 'sign-out' ? Response.json({ ok: true }) : new Response(null, { status: 401 })
        }

        if (url.startsWith('http://127.0.0.1:')) {
          return realFetch(input, init)
        }

        const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
        const op = String(body.operation ?? '')
        operations.push(op)

        if (op === 'work_desktop_peer_host_set') {
          if (suspendDuringSet) {
            suspendDuringSet = false
            work.suspend()

            return new Response(null, { status: 401 })
          }

          return Response.json({ ...body, ok: true, enrollmentEpoch: 1 })
        }

        if (op === 'work_desktop_peer_host_clear') {
          return Response.json({ ok: true, cleared: true })
        }

        if (op === 'work_desktop_peers_read') {
          return Response.json({ revision: 1, peers: [] })
        }

        return Response.json({ ok: true })
      })

      const { work, deps, logs } = build({ online: () => online }, true)
      const accountRoot = join(deps.userData, 'work-accounts', 'a'.repeat(32))
      const paths = workSessionPaths({ root: accountRoot })
      let capturedLinkOwner: ReturnType<WorkT3McpPublication['linkOwner']> | undefined

      vi.spyOn(WorkT3McpPublication.prototype, 'refresh').mockImplementation(async function (this: WorkT3McpPublication) {
        capturedLinkOwner = this.linkOwner()
      })

      const hostStub = stubPersonalWorkHost({
        id: 'peer-wake-gate',
        origin: 'http://127.0.0.1:34320',
        home: paths.home,
        pid: 520,
        bootstrapToken: 'loopback-wake-token'
      })

      vi.spyOn(modelDefault, 'watchWorkModelDefault').mockReturnValue({ ready: Promise.resolve(), refresh: new Promise(() => {}) })
      vi.stubGlobal('fetch', mockFetch)

      try {
        // 1. Initial publish verifies external tunnel and advertises peer host.
        await work.activate()
        await vi.waitFor(() => {
          expect(operations).toContain('work_desktop_peer_host_set')
        })
        expect(externalProbes).toBeGreaterThanOrEqual(1)

        // 2. Suspend clears peer host reachability without unlinking the managed tunnel.
        operations.length = 0
        work.suspend()
        await vi.waitFor(() => {
          expect(operations).toContain('work_desktop_peer_host_clear')
        })
        expect(unlinkCalls).toBe(0)
        expect(capturedLinkOwner?.holders('a'.repeat(64))).toEqual(['peer'])

        // 3. Wake during post-hibernate Cloudflare 530 blackout does NOT publish until tunnel returns 200.
        operations.length = 0
        externalStatus = 530
        const probesBeforeWake = externalProbes
        work.wake()
        await vi.waitFor(() => {
          expect(externalProbes).toBeGreaterThan(probesBeforeWake)
        })
        await delay(50)
        expect(operations).not.toContain('work_desktop_peer_host_set')

        // 4. Once cloudflared reconnects (external probe returns 200), wake retry publishes automatically.
        externalStatus = 200
        await vi.waitFor(() => {
          expect(operations).toContain('work_desktop_peer_host_set')
        }, { timeout: 5_000 })

        // A 401 that arrives across suspend must not dispatch a refreshed set.
        operations.length = 0
        suspendDuringSet = true
        work.tunnelReady(deps.deviceServiceId())
        await vi.waitFor(() => {
          expect(operations).toContain('work_desktop_peer_host_clear')
        })
        expect(operations.filter(op => op === 'work_desktop_peer_host_set')).toHaveLength(1)

        // 5. Wake before Wi-Fi, then sign out with a retry pending.
        operations.length = 0
        externalStatus = 530
        const probesBeforeSecondWake = externalProbes
        online = false
        work.wake()
        await delay(0)
        expect(externalProbes).toBe(probesBeforeSecondWake)
        online = true
        work.networkOnline()
        await vi.waitFor(() => {
          expect(externalProbes).toBeGreaterThan(probesBeforeSecondWake)
        })
        const exited = vi.fn()
        void hostStub.incarnation()!.exited.then(exited)
        const pair = vi.spyOn(WorkSession.prototype, 'openOwnerView')
        logs.length = 0

        if (path === 'sign-out') {work.beginSignOut()}
        const retired = work.retire()

        try {
          expect(work.enabled()).toBe(false)
          expect(hostStub.host()?.current()).toBeUndefined()
          await delay(0)
          expect(unlinkCalls).toBe(1)
          expect(exited).not.toHaveBeenCalled()
        } finally {
          release()
          await retired
        }

        expect(exited).toHaveBeenCalledOnce()
        expect(unlinkCalls).toBe(1)
        expect(pair).not.toHaveBeenCalled()
        expect(logs.filter(line => /managed_link_(released|unlink_failed)/.test(line))).toEqual([
          path === 'sign-out' ? '[atum-work] managed_link_released' : '[atum-work] managed_link_unlink_failed'
        ])
        expect(capturedLinkOwner?.holders('a'.repeat(64))).toEqual([])
        externalStatus = 200
        const probesAfterRetire = externalProbes
        await delay(50)
        expect(externalProbes).toBe(probesAfterRetire)
        expect(operations).not.toContain('work_desktop_peer_host_set')
      } finally {
        vi.unstubAllGlobals()
        await work.quit().catch(() => undefined)
      }
    })

    it('immediately retries failed headless startup on wake/networkOnline when Work is not running, without letting awake activity() spam retries', async () => {
      const { work, logs } = build({ deviceServicesEndpoint: () => undefined }, true)
      const incarnation: WorkIncarnation = {
        id: 'headless-wake-recovery',
        accountKey: 'a'.repeat(64),
        generation: 1,
        origin: 'http://127.0.0.1:34299',
        home: '/unused-fixture',
        pid: 459,
        exited: new Promise(() => {}),
        takePairingUrl: () => undefined,
        desktopBootstrapToken: () => 'loopback-bootstrap-hmac'
      }

      vi.stubGlobal('fetch', vi.fn<typeof fetch>(async input => {
        if (String(input).endsWith('/api/connect/link-state')) {
          return Response.json({ linked: true, linkableHere: false, tunnelHostname: 'mac.example.test' })
        }

        return new Response(null, { status: 404 })
      }))

      let running: WorkIncarnation | undefined
      let attempts = 0
      const current = vi.spyOn(WorkHost.prototype, 'current').mockImplementation(() => running)
      const startSession = vi.spyOn(WorkSession.prototype, 'start').mockImplementation(async () => {
        attempts += 1
        if (attempts === 1) {
          throw Object.assign(new Error('disk full'), { code: 'work_update_insufficient_space' })
        }

        running = incarnation

        return incarnation
      })
      const watch = vi.spyOn(modelDefault, 'watchWorkModelDefault').mockReturnValue({
        ready: Promise.resolve(),
        refresh: new Promise(() => {})
      })

      try {
        await work.activate()
        await vi.waitFor(() => expect(logs).toContain('[work-surface] headless_start_failed work_update_insufficient_space'))
        expect(attempts).toBe(1)

        // Ordinary awake UI activity must not reset or bypass headless retry backoff.
        work.activity()
        await delay(20)
        expect(attempts).toBe(1)

        // System wake / networkOnline immediately retries the failed headless startup.
        work.wake()
        await vi.waitFor(() => expect(watch).toHaveBeenCalledOnce())
        expect(attempts).toBe(2)
      } finally {
        vi.unstubAllGlobals()
        await work.quit().catch(() => undefined)
        watch.mockRestore()
        startSession.mockRestore()
        current.mockRestore()
      }
    })
  })
})
