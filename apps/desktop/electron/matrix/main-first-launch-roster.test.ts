import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

import ts from 'typescript'
import { describe, expect, it, vi } from 'vitest'

import { MATRIX_ASSISTANT_ROOM_TYPE } from '../../shared/matrix-assistant-room'
import { AGENT_MODEL_BOOTSTRAP_PROFILE } from '../work/surface/plan-contract'

import { MatrixAgentBootstrapCache } from './agent-bootstrap-cache'
import { matrixDefaultAgent } from './agent-routing'
import { projectAssistantRooms } from './assistant-policy'
import { matrixAssistantSetupRosterRetry, matrixAssistantSetupRunsLocally } from './assistant-setup'
import { matrixRosterAgentAnswersInCloud } from './cloud-agent-placement'
import { MatrixCloudModelChoices } from './cloud-model-choice'
import { MatrixModelBootstrapCoordinator } from './model-bootstrap'
import { MatrixModelDestinations } from './model-destinations'

// Run main's real setup ordering with only account/host I/O replaced.
const source = ts.createSourceFile('main.ts', readFileSync(new URL('./main.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true)

function mainFunction(name: string, context: Record<string, unknown>) {
  const node = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name)!

  return runInNewContext(ts.transpileModule(`(${node.getText(source)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
  }).outputText, context)
}

function setupFixture() {
  const enroll = vi.fn()
  const startHost = vi.fn()
  let resolve!: () => void
  const delayed = new Promise<void>(done => { resolve = done })

  const context: Record<string, unknown> = {
    account: { enrollment: () => ({ state: 'absent' }), appScope: () => ({}), readDomain: vi.fn(async () => {}), enrollHermes: enroll },
    config: { domain: {} }, closing: false, defaultAgent: {},
    isCloudOnlyAgent: () => false, isMovingAgent: () => false,
    matrixEnrollmentAuthority: () => ({ ok: true }), unusedRoot: () => false,
    agentPlacementKnown: () => false, agentRoster: { request: vi.fn() },
    assistantSetup: undefined, assistantSetupState: undefined, assistantSetupRetryAt: undefined, assistantSetupRetryCode: undefined, startupState: undefined,
    matrixAssistantSetupRosterRetry, matrixAssistantSetupRunsLocally, publish: vi.fn(), state: {},
    startHost, Date, console,
    syncAgents: vi.fn(async () => {
      await delayed
      context.agentPlacementKnown = () => true
      context.isCloudOnlyAgent = () => true
    })
  }

  return { context, enroll, startHost, resolve }
}

describe('cold-start placement before local enrollment', () => {
  it('does not enroll or show setup while the authenticated roster is delayed, then accepts cloud placement', async () => {
    const f = setupFixture()
    const pending = mainFunction('setUpAssistant', f.context)(false)
    await Promise.resolve()
    expect(f.enroll).not.toHaveBeenCalled()
    expect(f.context.assistantSetupState).toBeUndefined()
    f.resolve()
    await pending
    expect(f.enroll).not.toHaveBeenCalled()
    expect(f.startHost).not.toHaveBeenCalled()
    expect(f.context.assistantSetupState).toBeUndefined()
  })

  it('leaves failed roster discovery pending for retry, never missing setup', async () => {
    const f = setupFixture()
    f.context.syncAgents = async () => ({ ok: false, code: 'agent_roster_unavailable' })
    await mainFunction('setUpAssistant', f.context)(false)
    expect(f.enroll).not.toHaveBeenCalled()
    expect(f.context.assistantSetupState).toBeUndefined()
    expect(f.context.assistantSetupRetryAt).toBeGreaterThan(Date.now())
    expect(f.context.assistantSetupRetryCode).toBe('agent_roster_unavailable')
  })

  it('keeps rate_limited distinctly for true 429 enrollment rate limits', async () => {
    class MatrixEnrollmentRateLimited extends Error {
      constructor(readonly retryAfterMs: number) {
        super('matrix_enrollment_rate_limited')
      }
    }

    const f = setupFixture()
    f.context.MatrixEnrollmentRateLimited = MatrixEnrollmentRateLimited
    f.context.agentPlacementKnown = () => true
    f.context.isCloudOnlyAgent = () => false
    f.context.operation = false
    f.context.domainOperation = false
    f.context.stopHost = vi.fn(async () => {})
    f.context.account = {
      enrollment: () => ({ state: 'absent' }),
      appScope: () => ({}),
      identity: () => ({ userId: '@owner:test', deviceId: 'DEV1' }),
      readDomain: vi.fn(async () => {}),
      enrollHermes: vi.fn(async () => {
        throw new MatrixEnrollmentRateLimited(60_000)
      })
    }

    await mainFunction('setUpAssistant', f.context)(false)
    expect(f.context.assistantSetupState).toBeUndefined()
    expect(f.context.assistantSetupRetryAt).toBeGreaterThan(Date.now() + 30_000)
    expect(f.context.assistantSetupRetryCode).toBe('rate_limited')
  })
})

function startupFixture(scopeKnown = true, managed = false) {
  let finishDevice!: () => void
  let finishRoster!: () => void
  let scope = scopeKnown ? { accountKey: 'owner', generation: 1 } : null
  const device = new Promise<void>(resolve => { finishDevice = resolve })
  const roster = new Promise<void>(resolve => { finishRoster = resolve })
  const hosts = new Map<string, object>([['human', {}]])
  const accountReady = vi.fn(() => device)
  const startHost = vi.fn(async (_role: string) => {})
  const rosterRead = vi.fn()
  const reconcile = vi.fn()

  const syncAgents = vi.fn(async (beforeReconciliation?: Promise<void>) => {
    await roster
    rosterRead()
    if (!managed) {await beforeReconciliation}
    reconcile()
    context.agentRosterReadiness = { state: 'ready' }

    return { ok: true }
  })

  const context = {
    account: {
      identity: () => ({ userId: '@owner:test', deviceId: 'device' }),
      appScope: () => scope,
      sessionEnded: () => false,
      signOutPending: () => false
    },
    agentRoster: { request: vi.fn() }, brainActive: false, closing: false, cloudEnrollments: undefined,
    agentRosterReadiness: { state: 'loading' }, controllerHubRequired: () => !managed,
    config: { domain: {} }, console, deviceBootstrap: { accountReady }, deviceLaunch: 'interactive',
    hosts, publish: vi.fn(), setAgentRosterReadiness: vi.fn(), sourceGateSync: undefined, startHost, state: {},
    stopHost: vi.fn(), syncAgents, syncLocalBrain: vi.fn(), unusedRoot: () => false
  }

  return {
    context, accountReady, startHost, syncAgents, rosterRead, reconcile, finishDevice, finishRoster,
    grantScope: () => { scope = { accountKey: 'owner', generation: 1 } }
  }
}

describe('Desktop cold startup', () => {
  it('completes confirmed managed startup before Mac Access, then activates local services', async () => {
    const f = startupFixture(true, true)
    const done = mainFunction('startSdk', f.context)()
    f.finishRoster()

    try {
      await vi.waitFor(() => expect(f.reconcile).toHaveBeenCalledOnce())
      expect(await Promise.race([done.then(() => 'done'), new Promise(resolve => setTimeout(() => resolve('waiting'), 20))])).toBe('done')
      expect(f.startHost.mock.calls).toEqual([['human']])
      expect(f.context.syncLocalBrain).not.toHaveBeenCalled()
    } finally {
      f.finishDevice()
      await done
    }

    await vi.waitFor(() => expect(f.context.syncLocalBrain).toHaveBeenCalledOnce())
  })

  it('starts the roster read while Mac Access boots, before reconciling or starting the agent', async () => {
    const f = startupFixture()
    const done = mainFunction('startSdk', f.context)()

    await vi.waitFor(() => expect(f.syncAgents).toHaveBeenCalledOnce())
    f.finishRoster()
    await vi.waitFor(() => expect(f.rosterRead).toHaveBeenCalledOnce())
    expect(f.reconcile).not.toHaveBeenCalled()
    expect(f.startHost.mock.calls).toEqual([['human']])

    f.finishDevice()
    await done
    expect(f.reconcile).toHaveBeenCalledOnce()
    expect(f.startHost.mock.calls).toEqual([['human'], ['agent']])
  })

  it('reads the roster if the domain grant becomes available during Mac Access startup', async () => {
    const f = startupFixture(false)
    const done = mainFunction('startSdk', f.context)()

    await vi.waitFor(() => expect(f.accountReady).toHaveBeenCalledOnce())
    expect(f.syncAgents).not.toHaveBeenCalled()

    f.grantScope()
    f.finishDevice()
    f.finishRoster()
    await done
    expect(f.syncAgents).toHaveBeenCalledOnce()
    expect(f.startHost.mock.calls).toEqual([['human'], ['agent']])
  })

  it('leaves a replacement SDK host alone while older startup services finish', async () => {
    const f = startupFixture()
    const done = mainFunction('startSdk', f.context)()

    await vi.waitFor(() => expect(f.syncAgents).toHaveBeenCalledOnce())
    f.context.hosts.set('human', {})
    f.finishDevice()
    f.finishRoster()
    await done

    expect(f.context.syncLocalBrain).not.toHaveBeenCalled()
    expect(f.startHost.mock.calls).toEqual([['human']])
  })

  it('rejects an already fetched roster if its account changes before reconciliation', async () => {
    let finishDevice!: () => void
    const device = new Promise<void>(resolve => { finishDevice = resolve })
    const scope = { accountKey: 'owner', generation: 1 }
    let current = scope
    const sync = vi.fn(async () => ({ state: 'synced', roster: [], scope }))
    const reconcile = vi.fn()

    const context = {
      config: { domain: {} }, closing: false, agentsSync: undefined, state: {},
      account: { appScope: () => current },
      agentRosterReadiness: { state: 'ready' }, publish: vi.fn(), readinessPass: true,
      agentRoster: { sync, isCurrent: (_result: unknown, registered: typeof scope) => registered === scope, request: vi.fn() },
      reconcileMacSourceGates: reconcile
    }

    const pending = mainFunction('syncAgents', context)(device)
    await vi.waitFor(() => expect(sync).toHaveBeenCalledOnce())
    expect(reconcile).not.toHaveBeenCalled()
    current = { accountKey: 'another', generation: 1 }
    finishDevice()

    expect(await pending).toBe(true)
    expect(reconcile).not.toHaveBeenCalled()
    expect(context.agentRoster.request).toHaveBeenCalledOnce()
  })
})

it.each([
  { name: 'managed', roster: [{ principal: 'managed', status: 'active', runtime: 'hermes' }], waits: false },
  { name: 'mixed', roster: [{ principal: 'managed', status: 'active', runtime: 'hermes' }, { principal: 'legacy', status: 'active' }], waits: true }
])('reconciles the $name roster without unnecessary local startup or policy waits', async ({ roster, waits }) => {
  let finishDevice!: () => void
  const device = new Promise<void>(resolve => { finishDevice = resolve })
  let finishPolicies!: () => void
  const policyReads = new Promise<void>(resolve => { finishPolicies = resolve })
  const scope = { accountKey: 'owner', generation: 1 }
  const retain = vi.fn(() => policyReads)
  // Stop at the generation recheck after the policy gate. No runtime effects are needed in this test.
  const isCurrent = vi.fn().mockReturnValueOnce(true).mockReturnValue(false)

  const context = {
    config: { domain: {} }, closing: false, agentsSync: undefined, state: {},
    account: { appScope: () => scope },
    agentRosterReadiness: { state: 'ready' }, publish: vi.fn(), readinessPass: true,
    agentRoster: { sync: async () => ({ state: 'synced', roster, scope }), isCurrent, request: vi.fn() },
    executionPolicies: { retain }, reconcileMacSourceGates: vi.fn()
  }

  const pending = mainFunction('syncAgents', context)(device)

  try {
    if (waits) {
      await Promise.resolve()
      expect(retain).not.toHaveBeenCalled()
      finishDevice()
    }
    await vi.waitFor(() => expect(retain).toHaveBeenCalledExactlyOnceWith(roster.map(agent => agent.principal)))

    if (waits) {
      expect(isCurrent).toHaveBeenCalledTimes(1)
    } else {
      await vi.waitFor(() => expect(isCurrent).toHaveBeenCalledTimes(2))
    }
  } finally {
    finishDevice()
    finishPolicies()
    await pending
  }

  expect(isCurrent).toHaveBeenCalledTimes(2)
})

it('requires the hub only for authenticated legacy roster agents, including mixed accounts', () => {
  const scope = { accountKey: 'owner', generation: 1 }
  const context = { account: { appScope: () => scope }, hireRoster: undefined as unknown }
  const required = mainFunction('controllerHubRequired', context)
  // Unknown placement is distinct from a confirmed roster with no legacy agents.
  expect(required()).toBeUndefined()
  context.hireRoster = { scope, roster: [{ status: 'active', runtime: 'hermes' }] }
  expect(required()).toBe(false)
  context.hireRoster = { scope, roster: [{ status: 'active', runtime: 'hermes' }, { status: 'active', answering: 'cloud' }] }
  expect(required()).toBe(true)
  context.hireRoster = { scope: { ...scope, generation: 0 }, roster: [{ status: 'active' }] }
  expect(required()).toBeUndefined()
})

it('wants the device hub whenever any active roster agent answers in the cloud, including S2 Hermes', () => {
  const scope = { accountKey: 'owner', generation: 1 }
  const context = { account: { appScope: () => scope }, hireRoster: undefined as unknown, matrixRosterAgentAnswersInCloud }
  const wanted = mainFunction('controllerHubWanted', context)
  const required = mainFunction('controllerHubRequired', context)

  // Unknown roster waits rather than stopping or dialing.
  expect(wanted()).toBeUndefined()

  // S2-only account dials the hub while keeping legacy repair off (`controllerHubRequired` stays false).
  context.hireRoster = { scope, roster: [{ status: 'active', runtime: 'hermes', answering: 'local' }] }
  expect(wanted()).toBe(true)
  expect(required()).toBe(false)

  // S1 cloud agent also dials the hub.
  context.hireRoster = { scope, roster: [{ status: 'active', answering: 'cloud' }] }
  expect(wanted()).toBe(true)

  // Known roster with no active cloud-answering agents stops dialing.
  context.hireRoster = {
    scope,
    roster: [
      { status: 'active', answering: 'local' },
      { status: 'retired', runtime: 'hermes' }
    ]
  }
  expect(wanted()).toBe(false)

  // Neither a stale generation nor another account can start a connection.
  for (const stale of [{ ...scope, generation: 0 }, { ...scope, accountKey: 'other' }]) {
    context.hireRoster = { scope: stale, roster: [{ status: 'active', runtime: 'hermes' }] }
    expect(wanted()).toBeUndefined()
  }
})

it('reevaluates a roster that arrived during sleep after waking both transports', () => {
  const calls: string[] = []
  const context = {
    nativeMacSsh: { wake: () => calls.push('wake') },
    deviceIdentity: {
      resume: () => calls.push('resume'),
      connection: () => ({ start: () => calls.push('start') })
    }
  }
  mainFunction('resumeMacAccess', context)()
  expect(calls).toEqual(['wake', 'resume', 'start'])
})

it('fences the hub before SSH cleanup settles and rechecks placement only after explicit Connect', async () => {
  let paused = false
  let finish!: () => void
  const cleanup = new Promise<void>(resolve => { finish = resolve })
  const connection = { start: vi.fn(), stop: vi.fn() }
  const context = {
    controllerHubWanted: () => true,
    deviceIdentity: { connection: () => connection },
    matrixDeviceStopFence: vi.fn(),
    nativeMacSsh: {
      isPaused: () => paused,
      disconnect: vi.fn(() => { paused = true; return cleanup }),
      start: vi.fn(async (explicit: boolean) => { if (explicit) {paused = false} })
    }
  }
  const enabled = mainFunction('deviceHubEnabled', context)
  const setConnected = mainFunction('setMacAccessConnected', context)
  expect(enabled()).toBe(true)
  const pending = setConnected(false)
  expect(context.nativeMacSsh.disconnect).toHaveBeenCalledWith({ accountConnection: true })
  expect(context.matrixDeviceStopFence).toHaveBeenCalledWith('local_stop')
  expect(connection.stop).toHaveBeenCalledWith('stop')
  expect(enabled()).toBe(false)
  finish()
  await pending
  expect(enabled()).toBe(false)
  await setConnected(true)
  expect(context.nativeMacSsh.start).toHaveBeenCalledWith(true)
  expect(connection.start).toHaveBeenCalledOnce()
  expect(enabled()).toBe(true)
})

it('hydrates cached assistants, avatars, cloud placement, and models on cold start and preserves them across transient sync failure', async () => {
  const PRINCIPAL_1 = '11111111-1111-4111-8111-11111111a001'
  const PRINCIPAL_2 = '22222222-2222-4222-8222-22222222b002'
  const ASSISTANT_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const ASSISTANT_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
  const AVATAR_1 = `https://public-config.example.invalid/storage/v1/object/public/atum-avatars-v1/assistants/principals/${PRINCIPAL_1}/${ASSISTANT_1}/cccccccc-cccc-4ccc-8ccc-cccccccccccc.png`
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
  const DIGEST = 'a'.repeat(64)

  const disk = new Map<string, string>()
  const store = {
    getItem: (key: string) => disk.get(key) ?? null,
    setItem: (key: string, value: string) => {
      disk.set(key, value)
    },
    removeItem: (key: string) => {
      disk.delete(key)
    }
  }
  const cacheScope = { homeserver: 'https://matrix.test', accountKey: 'owner', userId: '@owner:test' }
  const writer = new MatrixAgentBootstrapCache(store, 0)
  writer.saveRoster(cacheScope, [
    {
      id: ASSISTANT_1,
      identityId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      principal: PRINCIPAL_1,
      isDefault: true,
      lifecycleRevision: 1,
      status: 'active',
      identityRevision: 2,
      definitionRevision: 3,
      displayName: 'Atum Moon',
      avatar: '',
      title: 'Chief of Staff',
      avatarUrl: AVATAR_1,
      matrixUser: '@moon:test',
      answering: 'cloud',
      runtime: 'hermes'
    },
    {
      id: ASSISTANT_2,
      identityId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      principal: PRINCIPAL_2,
      isDefault: false,
      lifecycleRevision: 1,
      status: 'active',
      identityRevision: 1,
      definitionRevision: 1,
      displayName: 'Raymond',
      avatar: '',
      title: 'Researcher',
      avatarUrl: null,
      matrixUser: '@raymond:test',
      answering: 'cloud',
      runtime: 'hermes'
    }
  ])
  writer.saveAvatar(cacheScope, ASSISTANT_1, AVATAR_1, PNG)
  writer.saveModelBootstrap(cacheScope, {
    profile: AGENT_MODEL_BOOTSTRAP_PROFILE,
    issuedAt: 1_700_000_000_000,
    snapshotRevision: 9,
    agents: [
      {
        agentPrincipal: PRINCIPAL_1,
        cloudOffer: {
          profile: 'atum.model-choice/1.1',
          agentPrincipal: PRINCIPAL_1,
          revision: 4,
          policyDigest: DIGEST,
          choice: { v: 2, source: 'atum', model: 'nhat-thuc', effort: 'high' },
          models: [
            {
              alias: 'nhat-thuc',
              providerModel: 'openai/gpt-5.4',
              efforts: ['medium', 'high'],
              defaultEffort: 'medium',
              eligibility: { state: 'ready' }
            }
          ]
        },
        destinations: {
          profile: 'atum.model-choice/1.3',
          agentPrincipal: PRINCIPAL_1,
          revision: 3,
          policyDigest: DIGEST,
          recommended: { source: 'atum', model: 'nguyet-thuc', effort: 'medium' },
          choices: [{ destination: 'cloud', source: 'atum', model: 'nhat-thuc', effort: 'high' }],
          dailyCap: { dailyProtons: 0, timeZone: 'Asia/Ho_Chi_Minh', warningPercent: 80, counts: 'atum_billed_only' },
          spend: { day: '2026-12-06', usedProtons: 0, state: 'normal', notice: 'none' }
        },
        workSelection: {
          revision: 1,
          selection: null,
          efforts: ['low', 'medium', 'high']
        },
        planEligibility: { plans: [] },
        homePlacementSummary: null
      }
    ]
  })

  const scope = { accountKey: 'owner', generation: 1 }
  const identity = { userId: '@owner:test', deviceId: 'DEV1' }
  const choices = new MatrixCloudModelChoices({
    scope: () => scope,
    call: vi.fn(async () => ({ status: 503, value: undefined })),
    changed: vi.fn()
  })
  const destinations = new MatrixModelDestinations({
    scope: () => scope,
    call: vi.fn(async () => ({ status: 503, value: undefined })),
    deviceNames: async () => ({}),
    offer: principal => choices.view(principal),
    here: () => 'cloud',
    thisDevice: () => undefined,
    changed: vi.fn()
  })
  const bootstrap = new MatrixModelBootstrapCoordinator({
    scope: () => scope,
    call: async () => {
      throw new Error('matrix_domain_unavailable')
    },
    onBootstrap: vi.fn()
  })

  const context: Record<string, unknown> = {
    closing: false,
    config: { domain: {}, server: 'https://matrix.test' },
    state: { homeserver: 'https://matrix.test' },
    account: {
      appScope: () => scope,
      identity: () => identity,
      retainedAgentPrincipal: () => undefined,
      agentEnrollments: () => []
    },
    agentBootstrapCache: new MatrixAgentBootstrapCache(store, 0),
    activeAgentCache: undefined,
    hireRoster: undefined,
    managedModel: true,
    agentRuntimeFor: vi.fn(),
    productDefaultPrincipal: undefined,
    agentCreation: false,
    cloudModelView: (principal: string) => choices.view(principal),
    matrixRosterAgentAnswersInCloud,
    cloudModelChoices: choices,
    modelDestinations: destinations,
    modelBootstrap: bootstrap,
    agentsSync: undefined,
    agentRosterReadiness: { state: 'loading' },
    agentRoster: {
      sync: vi.fn(async () => ({ state: 'failed' })),
      isCurrent: () => true,
      request: vi.fn()
    },
    publish: vi.fn(),
    setAgentRosterReadiness: vi.fn(),
    readinessFail: (code: string) => ({ ok: false, code }),
    setupFailureDetail: () => 'matrix_agent_roster_unavailable',
    reconcileMacSourceGates: vi.fn(),
    executionPolicies: undefined,
    matrixDefaultAgent,
    console
  }

  const hydrate = mainFunction('hydrateCachedAgentsAndModels', context)
  const sync = mainFunction('syncAgents', context)
  const view = mainFunction('agentViews', context)
  hydrate(scope, identity)
  expect(await sync()).toEqual({ ok: false, code: 'agent_roster_unavailable' })
  await bootstrap.refreshAgent(PRINCIPAL_1)
  expect(bootstrap.status().lastError).toBe('matrix_domain_unavailable')
  expect(context.hireRoster).toBeUndefined()
  expect(context.productDefaultPrincipal).toBeUndefined()
  expect(context.agentRuntimeFor).not.toHaveBeenCalled()

  const rows = view(identity.userId)
  expect(rows[0]).toMatchObject({
    name: 'Atum Moon', userId: '@moon:test', avatarUrl: PNG, answering: 'cloud', isDefault: true,
    cloudModel: { current: 'nhat-thuc' }, modelDestinations: { here: 'nhat-thuc' }
  })
  expect(rows[1]).toMatchObject({ name: 'Raymond', userId: '@raymond:test', answering: 'cloud' })
  const rooms = rows.map((row: { userId: string }) => ({
    id: '!' + row.userId, name: 'Chat · Oct 11', membership: 'join', roomType: MATRIX_ASSISTANT_ROOM_TYPE, plainAgent: true, encrypted: false,
    participants: [identity.userId, row.userId].map(userId => ({ userId, membership: 'join' }))
  }))
  const projected = projectAssistantRooms(rooms, null, undefined, rows, identity.userId)
  expect(projected.rooms.map(room => room.agentPrincipal)).toEqual([PRINCIPAL_1, PRINCIPAL_2])
  expect(projected.rooms.every(room => room.assistant)).toBe(true)

  // Simulate a late hydration after a live bootstrap has already updated the same revision.
  const live = writer.load(cacheScope)!.modelBootstrap!
  expect(choices.adoptBootstrapOffer(PRINCIPAL_1, {
    ...live.agents[0]!.cloudOffer, choice: { v: 2, source: 'atum', model: 'nguyet-thuc' }
  })).toBe(true)
  const current = choices.view(PRINCIPAL_1)
  expect(current?.current).toBe('nguyet-thuc')
  context.activeAgentCache = undefined
  hydrate(scope, identity)
  expect(choices.view(PRINCIPAL_1)).toBe(current)

  // An authoritative empty response must never fall through matrixDefaultAgent or retire local custody.
  context.agentRoster = { sync: async () => ({ state: 'synced', scope, roster: [] }), isCurrent: () => true, request: vi.fn() }
  await sync()
  expect(view(identity.userId)).toEqual([])
  expect(new MatrixAgentBootstrapCache(store).load(cacheScope)).toEqual({ roster: [], avatars: {} })
  context.activeAgentCache = undefined
  hydrate(scope, identity)
  expect(view(identity.userId)).toEqual([])
})
