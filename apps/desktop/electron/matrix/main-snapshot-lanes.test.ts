import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

import ts from 'typescript'
import { describe, expect, it, vi } from 'vitest'

import { MATRIX_CHANNELS, type MatrixSnapshot } from '../../shared/matrix'
import {
  extractMainControlFacts,
  isAdmittedOrdinaryPersonalRoom,
  isMatrixMainControlFacts
} from '../../shared/matrix-display-port'
import {
  createMatrixSnapshotDecoder,
  createMatrixSnapshotEncoder,
  matrixEphemeralOnly,
  matrixSnapshotUpdate,
  matrixSnapshotValueEqual
} from '../../shared/matrix-snapshot-lanes'

import {
  buildMatrixDisplayDecision,
  buildMatrixUiControlState,
  controlFactsToMainSnapshot
} from './main-display-projection'

// The real main.ts callbacks (M-C2 non-human split delivery + C4B-1 human control facts & display decision).
const source = ts.createSourceFile(
  'main.ts',
  readFileSync(new URL('./main.ts', import.meta.url), 'utf8'),
  ts.ScriptTarget.Latest,
  true
)

function mainCode(context: Record<string, unknown>, ipc: string | undefined, helpers: string[]) {
  let found: ts.Node | undefined
  const declarations: string[] = []
  const visit = (node: ts.Node) => {
    if (ts.isFunctionDeclaration(node) && node.name && helpers.includes(node.name.text)) {
      declarations.push(node.getText(source))
    }
    if (
      ipc &&
      ts.isCallExpression(node) &&
      node.expression.getText(source) === 'ipcMain.on' &&
      node.arguments[0]?.getText(source) === `channel.${ipc}`
    ) {
      found = node.arguments[1]
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  expect(declarations).toHaveLength(helpers.length)

  const body = found ? `(${found.getText(source)})` : `({ ${helpers.join(', ')} })`
  const code = ts.transpileModule(`${declarations.join('\n')}\n${body}`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
  }).outputText
  const sandbox: Record<string, unknown> = { Error, console, Map, Set }
  Object.defineProperties(sandbox, Object.getOwnPropertyDescriptors(context))

  return runInNewContext(code, sandbox)
}

const owner = { userId: '@owner:test', deviceId: 'DEV' }
const base = (extra: Partial<MatrixSnapshot> = {}): MatrixSnapshot => ({
  state: 'ready',
  identity: owner,
  rooms: [{ id: '!a:test', name: 'A', membership: 'join', encrypted: true }],
  roomId: '!a:test',
  messages: [],
  error: null,
  ...extra
})

function harness(role: 'human' | 'agent' = 'agent') {
  const sdkSent: Array<{ channel: string; payload: unknown }> = []
  const uiSent: Array<{ channel: string; payload: unknown }> = []
  const host = {
    identity: owner,
    window: {
      isDestroyed: () => false,
      webContents: { send: (ch: string, payload: unknown) => sdkSent.push({ channel: ch, payload }) }
    },
    queue: { command: vi.fn(() => new Promise(() => {})) }
  } as Record<string, unknown>
  const hosts = new Map([[role, host]])
  const emit = vi.fn()
  const publish = vi.fn((next: MatrixSnapshot) => {
    vars.state = next
  })
  const tryMint = vi.fn()
  let generation = 0
  const vars = {
    state: base(),
    humanSelectionRevision: 0,
    humanDisplayDecisionRevision: 0,
    humanUnprojectedRooms: base().rooms,
    humanAppBotCandidates: [] as unknown[],
    humanAppBotEvidenceRoomId: null as string | null,
    humanAppBotEvidence: new Map(),
    lastDisplayDecision: null as unknown,
    lastUiControlState: null as unknown,
    lastSentUiControlState: null as unknown,
    humanPrepared: false,
    humanEngineError: null as string | null,
    deviceNamed: undefined as unknown,
    appLoadHost: undefined as unknown,
    cachedRoster: undefined as unknown
  }
  const ctx = {
    get state() {
      return vars.state
    },
    set state(value: MatrixSnapshot) {
      vars.state = value
    },
    get humanSelectionRevision() {
      return vars.humanSelectionRevision
    },
    set humanSelectionRevision(value: number) {
      vars.humanSelectionRevision = value
    },
    get humanDisplayDecisionRevision() {
      return vars.humanDisplayDecisionRevision
    },
    set humanDisplayDecisionRevision(value: number) {
      vars.humanDisplayDecisionRevision = value
    },
    get humanUnprojectedRooms() {
      return vars.humanUnprojectedRooms
    },
    set humanUnprojectedRooms(value: MatrixSnapshot['rooms']) {
      vars.humanUnprojectedRooms = value
    },
    get humanAppBotCandidates() {
      return vars.humanAppBotCandidates
    },
    set humanAppBotCandidates(value: unknown[]) {
      vars.humanAppBotCandidates = value
    },
    get humanAppBotEvidenceRoomId() {
      return vars.humanAppBotEvidenceRoomId
    },
    set humanAppBotEvidenceRoomId(value: string | null) {
      vars.humanAppBotEvidenceRoomId = value
    },
    get humanAppBotEvidence() {
      return vars.humanAppBotEvidence
    },
    get lastDisplayDecision() {
      return vars.lastDisplayDecision
    },
    set lastDisplayDecision(value: unknown) {
      vars.lastDisplayDecision = value
    },
    get lastUiControlState() {
      return vars.lastUiControlState
    },
    set lastUiControlState(value: unknown) {
      vars.lastUiControlState = value
    },
    get lastSentUiControlState() {
      return vars.lastSentUiControlState
    },
    set lastSentUiControlState(value: unknown) {
      vars.lastSentUiControlState = value
    },
    get humanPrepared() {
      return vars.humanPrepared
    },
    set humanPrepared(value: boolean) {
      vars.humanPrepared = value
    },
    get humanEngineError() {
      return vars.humanEngineError
    },
    set humanEngineError(value: string | null) {
      vars.humanEngineError = value
    },
    get deviceNamed() {
      return vars.deviceNamed
    },
    set deviceNamed(value: unknown) {
      vars.deviceNamed = value
    },
    get appLoadHost() {
      return vars.appLoadHost
    },
    set appLoadHost(value: unknown) {
      vars.appLoadHost = value
    },
    get cachedRoster() {
      return vars.cachedRoster
    },
    closing: false,
    config: { server: 'https://matrix.test' },
    account: { appScope: () => ({ accountKey: 'acct', generation: 1 }) },
    hosts,
    channel: MATRIX_CHANNELS,
    ipcMain: { emit },
    ui: {
      isDestroyed: () => false,
      webContents: { send: (ch: string, payload: unknown) => uiSent.push({ channel: ch, payload }) }
    },
    displayBroker: { activeGeneration: () => 'gen-live-1', tryMint },
    securitySheet: { sync: vi.fn() },
    queueMicrotask,
    uiControlStateFlushScheduled: false,
    pendingUiControlStateClearChat: false,
    requireHost: () => [role, host],
    createMatrixSnapshotDecoder,
    matrixSnapshotUpdate,
    matrixSnapshotValueEqual,
    matrixEphemeralOnly,
    isMatrixMainControlFacts,
    controlFactsToMainSnapshot,
    matrixHostLiveness: () => 'ready',
    ownerRepairPreservesWork: () => false,
    matrixHostEndsTurns: () => false,
    matrixTurnsNeedingHost: () => [],
    allAgents: () => [],
    refreshOwnerReaderTrust: vi.fn(),
    matrixLogCode: (e: string | null) => e,
    matrixChatTokenRefused: () => false,
    sessionChecks: { refused: vi.fn() },
    assistantRoomInvalidated: () => false,
    matrixHumanSnapshot: (s: MatrixSnapshot) => s,
    publish,
    reconcileDeviceControl: vi.fn(async () => {}),
    ownPresence: { refresh: vi.fn(async () => {}) },
    deviceApproval: { observe: vi.fn() },
    unverifiedDevices: { observe: vi.fn() },
    readMatrixMacModel: vi.fn(async () => 'Mac'),
    matrixDeviceName: (m: string) => `Atum · ${m}`,
    ownerUnlockDue: () => false,
    unlockOwner: vi.fn(async () => {}),
    resolveAppBotEvidence: vi.fn(async () => new Map()),
    companyProjection: (s: MatrixSnapshot) => s,
    isDisplayCleared: () => false,
    matrixApps: undefined,
    isAdmittedOrdinaryPersonalRoom,
    buildMatrixUiControlState,
    buildMatrixDisplayDecision,
    currentDisplayScopeKey: () => 'scope-1'
  }
  const receiveUpdate = mainCode(ctx, 'sdkSnapshotUpdate', []) as (event: unknown, update: unknown) => void
  const receiveFacts = mainCode(ctx, 'sdkControlFacts', []) as (event: unknown, facts: unknown) => void
  const emitDisplay = mainCode(ctx, undefined, ['emitUiControlStateAndDecision', 'scheduleUiControlStateAndDecision']) as {
    scheduleUiControlStateAndDecision(clearChat: boolean, immediate: boolean): void
    emitUiControlStateAndDecision(projected: MatrixSnapshot, clearChat: boolean): void
  }
  const sdk = createMatrixSnapshotEncoder(`sdk.${++generation}`)

  return {
    ctx: vars,
    host,
    emit,
    publish,
    tryMint,
    uiSent,
    sdkSent,
    receiveUpdate: (update: unknown) => receiveUpdate({}, update),
    receiveFacts: (facts: unknown) => receiveFacts({}, facts),
    emitDisplay,
    sdk
  }
}

describe('main’s split snapshot & C4B-1 direct display cutover', () => {
  it('shares one host scan and prevents a stopped scan from retaining a profile', async () => {
    const agent = { role: 'agent', closed: false }
    const enrollment = { state: 'ready', identity: { ...owner, executorId: 'e', principal: 'owner', agentPrincipal: 'a' } }
    const retainHermesProfile = vi.fn()
    const reconcileAgentHome = vi.fn(async () => '/home')
    const lifecycle = mainCode({
      closing: false, hosts: new Map(), startingHosts: new Map(), state: base(), runtime: {},
      agentOfRole: () => agent, enrollmentOf: () => enrollment, publish: vi.fn(),
      matrixHostApp: () => undefined, matrixHostAgent: () => undefined,
      isolationPolicy: { forHost: () => ({}) }, sdkRendererRecovery: { cancel: vi.fn() },
      hermesPages: undefined, turnsUsing: () => [], account: { retainHermesProfile }, reconcileAgentHome
    }, undefined, ['startHost', 'startHostInner', 'stopHost', 'sameAgentEnrollment'])

    const first = lifecycle.startHost('agent')
    const duplicate = lifecycle.startHost('agent')
    await Promise.resolve()
    expect(reconcileAgentHome).toHaveBeenCalledOnce()
    await lifecycle.stopHost('agent')
    await Promise.all([first, duplicate])
    expect(retainHermesProfile).not.toHaveBeenCalled()

    const restart = lifecycle.startHost('agent')
    await Promise.resolve()
    enrollment.state = 'withdrawn'
    await restart
    expect(reconcileAgentHome).toHaveBeenCalledTimes(2)
    expect(retainHermesProfile).not.toHaveBeenCalled()
  })

  it('coalesces ordinary bursts but clears immediately and invalidates queued delivery', async () => {
    const f = harness('human')
    const schedule = f.emitDisplay.scheduleUiControlStateAndDecision
    schedule(false, false)
    schedule(false, false)
    expect(f.uiSent).toHaveLength(0)
    await Promise.resolve()
    expect(f.uiSent).toHaveLength(1)
    schedule(false, false)
    f.ctx.state = base({ identity: null, state: 'signed_out', rooms: [], roomId: null })
    schedule(true, true)
    expect(f.uiSent.at(-1)?.payload).toMatchObject({ clearChat: true })
    await Promise.resolve()
    expect(f.uiSent).toHaveLength(2)
  })

  it('keeps non-human (agent) split snapshot updates merging and requesting snapshotFull on stale generation', () => {
    const f = harness('agent')
    const full = f.sdk.encode(base())!
    f.receiveUpdate(full)
    expect(f.emit).toHaveBeenCalledWith(MATRIX_CHANNELS.sdkSnapshot, {}, base())

    const rooms = [...base().rooms, { id: '!b:test', name: 'B', membership: 'join', encrypted: true }]
    f.receiveUpdate(f.sdk.encode(base({ rooms }))!)
    expect(f.emit).toHaveBeenLastCalledWith(MATRIX_CHANNELS.sdkSnapshot, {}, base({ rooms }))

    // Ephemeral ticks from an agent engine never emit or reach UI.
    f.emit.mockClear()
    f.receiveUpdate(f.sdk.ephemeral({ roomId: '!a:test', typing: ['@friend:test'] })!)
    expect(f.emit).not.toHaveBeenCalled()
    expect(f.uiSent).toEqual([])

    // Stale generation requests snapshotFull once.
    const old = createMatrixSnapshotEncoder('old-agent')
    old.encode(base())
    f.receiveUpdate(old.encode(base({ rooms: [] }))!)
    f.receiveUpdate(old.encode(base({ rooms: [], roomId: null }))!)
    expect((f.host.queue as { command: ReturnType<typeof vi.fn> }).command).toHaveBeenCalledTimes(1)
    expect((f.host.queue as { command: ReturnType<typeof vi.fn> }).command).toHaveBeenCalledWith({ kind: 'snapshotFull' }, 30_000)
  })

  it('rejects superseded human sdkSnapshotUpdate forwarding through main (C4B-1 §3.5.4 cutover)', () => {
    const f = harness('human')
    f.receiveUpdate(f.sdk.encode(base())!)
    f.receiveUpdate(f.sdk.ephemeral({ roomId: '!a:test', typing: ['@friend:test'] })!)

    expect(f.emit).not.toHaveBeenCalled()
    expect(f.uiSent).toEqual([])
  })

  it('accepts typed human sdkControlFacts without messages[], rejects smuggled messages[], and emits control state + display decision', () => {
    const f = harness('human')
    const facts = extractMainControlFacts(
      base({
        messages: [
          {
            id: '$m1',
            sender: '@alice:test',
            body: 'never crosses main',
            timestamp: 1,
            own: false,
            encrypted: true,
            decryptionFailed: false,
            pending: false,
            failed: false,
            attachment: false
          }
        ]
      }),
      'eng-1',
      4
    )

    // Smuggling messages[] over sdkControlFacts is strictly refused.
    f.receiveFacts({ ...facts, messages: [{ id: '$m1' }] })
    expect(f.publish).not.toHaveBeenCalled()

    // Valid control facts update main state (with messages: []) and trigger mint check.
    f.receiveFacts(facts)
    expect(f.publish).toHaveBeenCalledTimes(1)
    expect(f.ctx.state.messages).toEqual([])
    expect(f.ctx.humanSelectionRevision).toBe(4)
    expect(f.tryMint).toHaveBeenCalledTimes(1)

    // Emitting control state + display decision sends sanitized control state to UI and versioned decision to human SDK.
    f.emitDisplay.emitUiControlStateAndDecision(base(), false)
    expect(f.uiSent).toHaveLength(1)
    expect(f.uiSent[0]?.channel).toBe(MATRIX_CHANNELS.uiDisplayControlState)
    expect(Object.hasOwn((f.uiSent[0]?.payload as { host: Record<string, unknown> }).host, 'messages')).toBe(false)
    expect(f.sdkSent).toHaveLength(1)
    expect(f.sdkSent[0]?.channel).toBe(MATRIX_CHANNELS.sdkDisplayDecision)
    expect((f.sdkSent[0]?.payload as { personalPaginateRoomId: string | null }).personalPaginateRoomId).toBe('!a:test')

    // Re-emitting an unchanged control state & decision skips redundant IPC traffic.
    f.emitDisplay.emitUiControlStateAndDecision(base(), false)
    expect(f.uiSent).toHaveLength(1)
    expect(f.sdkSent).toHaveLength(1)
  })
})
