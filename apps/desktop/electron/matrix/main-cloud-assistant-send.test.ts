import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

import ts from 'typescript'
import { describe, expect, it, vi } from 'vitest'

import { firstRunConversationRoom } from '../../shared/agent-conversation'
import { usableAgentRoom } from '../../shared/matrix-assistant-room'

import { AgentHomeHolds, type HoldReason } from './agent-home-placement/holds'
import { AgentHomeJournal } from './agent-home-placement/journal'
import { MemoryStore } from './agent-home-placement/mac.fixture'
import { logAppChatFailures } from './app-bots/open-chat'
import { assistantBlocked } from './assistant-policy'
import { sendAssistantMessage } from './assistant-send'
import { matrixCloudAgentAnswersInCloud } from './cloud-agent-placement'
import { MATRIX_CLOUD_AGENT_UNSUPPORTED } from './device/cloud-agent'
import { parseMatrixCommand, requireMatrixCaller } from './ipc-policy'
import { dispatchMatrixCommand } from './message-dispatch'
import { logNotesSelfOpenFailures } from './notes-self-log'

// Execute the actual main IPC and hold decisions, replacing external boundaries only.
const source = ts.createSourceFile(
  'main.ts',
  readFileSync(new URL('./main.ts', import.meta.url), 'utf8'),
  ts.ScriptTarget.Latest,
  true
)

function mainCode(name: string, context: Record<string, unknown>, ipc = false) {
  let found: ts.Node | undefined

  const visit = (node: ts.Node) => {
    if (!ipc && ts.isFunctionDeclaration(node) && node.name?.text === name) {
      found = node
    }

    if (
      ipc &&
      ts.isCallExpression(node) &&
      node.expression.getText(source).startsWith('ipcMain.') &&
      node.arguments[0]?.getText(source) === `channel.${name}`
    ) {
      found = node.arguments[1]
    }

    ts.forEachChild(node, visit)
  }

  visit(source)

  if (!found) {
    throw new Error(`Missing main callback ${name}`)
  }

  const code = ts.transpileModule(`(${found.getText(source)})`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }
  }).outputText

  const sandbox = {
    ...context,
    logNotesSelfOpenFailures,
    Error,
    AbortController,
    AbortSignal,
    console,
    clearTimeout,
    setTimeout,
    queueMicrotask
  }

  const executable = runInNewContext(code, sandbox)

  return executable
}


function fixture(options: {
  cloud?: boolean
  cloudOnly?: boolean
  reasons?: HoldReason[]
  moving?: boolean
  migration?: boolean
  hostReady?: boolean
} = {}) {
  const ui = { webContents: { mainFrame: { url: 'atum-matrix://ui/matrix.html' } } }
  const agent = { role: 'agent', operation: false, listener: { snapshot: () => ({ state: 'idle' }) } }
  const human = { queue: { command: vi.fn(async () => '$sent') } }
  const journal = new AgentHomeJournal(new MemoryStore())
  let holds = new AgentHomeHolds(journal)

  for (const reason of options.reasons ?? []) {
    holds.add('luna', reason)
  }

  // A completed move's durable stand-down survives restart; the IPC must accept that fact.
  if (options.reasons?.length === 1 && options.reasons[0] === 'standDown') {
    holds = new AgentHomeHolds(journal)
    holds.seed('luna')
  }

  const context: Record<string, unknown> = {
    ui, UI_URL: ui.webContents.mainFrame.url, requireMatrixCaller, logAppChatFailures,
    fenceDeviceBeforeOperationLock: vi.fn(), matrixDeviceStopFence: undefined,
    state: { state: 'ready' }, closing: false, operation: false, domainOperation: false,
    parseMatrixCommand, requireRoomAgent: () => agent,
    cloudPrincipal: () => 'luna', movingAgents: new Set(options.moving ? ['luna'] : []),
    homeMigrationForOwner: () => ({ holds: { held: () => options.migration ?? false } }),
    agentHome: { isHeld: (principal: string) => holds.has(principal), holds },
    isCloudAgent: () => options.cloud ?? true, isCloudOnlyAgent: () => options.cloudOnly ?? false,
    MATRIX_CLOUD_AGENT_UNSUPPORTED,
    cloudAgentMacRole: () => 'standby', matrixCloudAgentAnswersInCloud,
    account: { identity: () => ({ userId: '@owner:test' }) },
    hosts: new Map<string, unknown>([['human', human], ['agent', { ready: options.hostReady ?? false }]]),
    displayBroker: { currentEpoch: () => 1 },
    guardRoomCommand: vi.fn(async () => {}), dispatchMatrixCommand,
    matrixSdkCommandTimeout: () => 20_000, pendingMatrixDrafts: undefined,
    runtime: options.cloud === false ? {} : undefined, assistantBlocked,
    holdOperation: vi.fn(), noteCheckInOwnerMessage: vi.fn(),
    requireAssistantRoom: vi.fn(async () => {}), sendAssistantMessage,
    observeMessage: (send: () => unknown) => send(), rememberSentHere: vi.fn(),
    runHermes: vi.fn(async () => ({ state: 'published' })), matrixInvocationResult: (result: unknown) => result
  }

  context.dispatchSdkCommand = mainCode('dispatchSdkCommand', context)
  context.command = mainCode('command', context)
  context.isActivelyMovingAgent = mainCode('isActivelyMovingAgent', context)
  context.isMovingAgent = mainCode('isMovingAgent', context)
  context.refuseCloudAgent = mainCode('refuseCloudAgent', context)
  const invoke = mainCode('ui', context, true)

  const send = (extra: Record<string, unknown> = {}) => invoke({ sender: ui.webContents, senderFrame: ui.webContents.mainFrame }, {
    kind: 'sendAssistant', roomId: '!luna:test', body: 'Hello Luna', locale: 'en', ...extra
  })

  return { context, human, send }
}

describe('cloud assistant owner send IPC', () => {
  it.each([[['standDown'] as HoldReason[]], [[] as HoldReason[]]])('posts with holds %j and an idle/unavailable standby without a local turn', async reasons => {
    const f = fixture({ reasons })
    await expect(f.send()).resolves.toEqual({ eventId: '$sent', result: { state: 'published' } })
    expect(f.context.guardRoomCommand).toHaveBeenCalledWith('send', '!luna:test')
    expect(f.human.queue.command).toHaveBeenCalledExactlyOnceWith({ kind: 'send', roomId: '!luna:test', body: 'Hello Luna' }, 20_000)
    expect(f.context.rememberSentHere).toHaveBeenCalledExactlyOnceWith('$sent')
    expect(f.context.runHermes).not.toHaveBeenCalled()
    expect(f.context.holdOperation).not.toHaveBeenCalled()
    expect(f.context.requireAssistantRoom).not.toHaveBeenCalled()
  })

  it.each<HoldReason>(['drain', 'quiesce', 'model'])('refuses a %s hold alongside stand-down', async reason => {
    const f = fixture({ reasons: ['standDown', reason] })
    await expect(f.send()).rejects.toThrow('matrix_agent_unavailable')
    expect(f.human.queue.command).not.toHaveBeenCalled()
    expect(f.context.runHermes).not.toHaveBeenCalled()
  })

  it.each([{ moving: true }, { migration: true }])('refuses an active migration %j', async options => {
    const f = fixture(options)
    await expect(f.send()).rejects.toThrow('matrix_agent_unavailable')
    expect(f.human.queue.command).not.toHaveBeenCalled()
  })

  it('drops a held send when the document pair is revoked during admission', async () => {
    const f = fixture()
    let epoch = 1
    f.context.displayBroker = { currentEpoch: () => epoch }
    f.context.guardRoomCommand = async () => { epoch++ }
    const invoke = mainCode('ui', f.context, true)
    const ui = f.context.ui as { webContents: { mainFrame: object } }

    await expect(invoke({ sender: ui.webContents, senderFrame: ui.webContents.mainFrame }, {
      kind: 'sendAssistant', roomId: '!luna:test', body: 'Hello Luna'
    })).rejects.toThrow('matrix_not_ready')
    expect(f.human.queue.command).not.toHaveBeenCalled()
  })

  it('refuses if a move starts while the room guard is pending', async () => {
    const f = fixture()

    f.context.guardRoomCommand = async () => { (f.context.movingAgents as Set<string>).add('luna') }

    // The IPC closes over its own sandbox, so construct it after replacing this boundary.
    const invoke = mainCode('ui', f.context, true)
    const ui = f.context.ui as { webContents: { mainFrame: object } }
    await expect(invoke({ sender: ui.webContents, senderFrame: ui.webContents.mainFrame }, {
      kind: 'sendAssistant', roomId: '!luna:test', body: 'Hello Luna'
    })).rejects.toThrow('matrix_agent_unavailable')
    expect(f.human.queue.command).not.toHaveBeenCalled()
  })

  it('refuses legacy local-only fallback under cloud-only with zero local invocation', async () => {
    const f = fixture({ cloud: false, hostReady: true })
    await expect(f.send()).rejects.toThrow('matrix_agent_unavailable')
    expect(f.context.requireAssistantRoom).not.toHaveBeenCalled()
    expect(f.context.runHermes).not.toHaveBeenCalled()
  })

  it('keeps a stood-down local agent fenced', async () => {
    const f = fixture({ cloud: false, hostReady: true, reasons: ['standDown'] })
    await expect(f.send()).rejects.toThrow('matrix_agent_unavailable')
    expect(f.human.queue.command).not.toHaveBeenCalled()
  })

  it('preserves the reply relation on a cloud send and rejects malformed event IDs', async () => {
    const f = fixture()
    await f.send({ replyTo: '$question' })
    expect(f.human.queue.command).toHaveBeenCalledExactlyOnceWith(
      { kind: 'send', roomId: '!luna:test', body: 'Hello Luna', replyTo: '$question' }, 20_000
    )
    await expect(f.send({ replyTo: 'invalid' })).rejects.toThrow('matrix_command_invalid')
    expect(f.human.queue.command).toHaveBeenCalledOnce()
  })

  it('forwards a validated composer transactionId to the SDK send command and rejects invalid shapes', async () => {
    const f = fixture()
    const transactionId = 'atum-m-12345678-90ab-4cde-8f01-23456789abcd'
    await expect(f.send({ transactionId })).resolves.toEqual({ eventId: '$sent', result: { state: 'published' } })
    expect(f.human.queue.command).toHaveBeenCalledExactlyOnceWith(
      { kind: 'send', roomId: '!luna:test', body: 'Hello Luna', transactionId },
      20_000
    )

    const bad = fixture()
    await expect(bad.send({ transactionId: 'atum-q-0123456789' })).rejects.toThrow('matrix_command_invalid')
    expect(bad.human.queue.command).not.toHaveBeenCalled()
  })
})

// REQ-LUNA-RETRY-01: the local-capability refusal names a settled cloud agent's state, and keeps every fence.
describe('refuseCloudAgent', () => {
  const refuse = (options: Parameters<typeof fixture>[0]) => () =>
    (fixture(options).context.refuseCloudAgent as (agent: unknown) => void)({})

  it('says a cloud-only agent on its steady-state stand-down is cloud-only, not unavailable', () => {
    expect(refuse({ cloudOnly: true, reasons: ['standDown'] })).toThrow(MATRIX_CLOUD_AGENT_UNSUPPORTED)
    expect(refuse({ cloudOnly: true })).toThrow(MATRIX_CLOUD_AGENT_UNSUPPORTED)
  })

  it.each<[string, Parameters<typeof fixture>[0]]>([
    ['a drain hold beside stand-down', { cloudOnly: true, reasons: ['standDown', 'drain'] }],
    ['a quiesce hold', { cloudOnly: true, reasons: ['quiesce'] }],
    ['an in-flight move', { cloudOnly: true, moving: true }],
    ['an owner migration hold', { cloudOnly: true, migration: true }]
  ])('keeps an active move (%s) unavailable for now', (_name, options) => {
    expect(refuse(options)).toThrow('matrix_agent_unavailable')
  })

  it('keeps the stand-down writer fence for an agent that is not cloud-only', () => {
    expect(refuse({ cloud: false, reasons: ['standDown'] })).toThrow('matrix_agent_unavailable')
  })

  it('lets a local agent with no hold through', () => {
    expect(refuse({ cloud: false })).not.toThrow()
  })
})

it('admits first learning in the cloud primary room without an enrolled local executor', () => {
  const primary = { userId: '@luna:test' }
  const room = { id: '!primary:test', membership: 'join', plainAgent: true }
  const linked = vi.fn(() => false)
  const select = mainCode('firstLearningRoom', {
    account: { identity: () => ({ userId: '@owner:test' }) },
    productAgent: () => primary,
    closing: false,
    state: { rooms: [room] },
    usableAgentRoom,
    agentOfRoom: () => primary,
    documents: { describe: linked },
    resolveProjectedConversation: () => ({ main: room.id }),
    firstRunConversationRoom
  })

  expect(select()).toBe(room.id)
  linked.mockReturnValue(true)
  expect(select()).toBeUndefined()
})

it('lets an enrolled Matrix host join its chat without invoking a local assistant', async () => {
  const f = fixture({ cloud: false, hostReady: true })
  const connectAgentRoom = vi.fn()
  const ui = f.context.ui as { webContents: { mainFrame: object } }
  const invoke = mainCode('ui', {
    ...f.context,
    state: { state: 'ready', rooms: [{ id: '!luna:test', membership: 'join', encrypted: true }] },
    enrollmentOf: () => ({ state: 'ready' }),
    usableAgentRoom,
    connectAgentRoom
  }, true)

  await invoke({ sender: ui.webContents, senderFrame: ui.webContents.mainFrame }, {
    kind: 'connectHermes', roomId: '!luna:test'
  })
  expect(connectAgentRoom).toHaveBeenCalledOnce()
  expect(f.context.runHermes).not.toHaveBeenCalled()
})

it('cancels model setup without interrupting an unrelated app dispatch', async () => {
  const f = fixture()
  const abort = new AbortController()
  const selected = { invocation: { setup: false, abort } }
  const ui = f.context.ui as { webContents: { mainFrame: object } }
  const invoke = mainCode('ui', { ...f.context, requireProductAgent: () => selected, publish: vi.fn() }, true)
  const event = { sender: ui.webContents, senderFrame: ui.webContents.mainFrame }
  await invoke(event, { kind: 'cancelHermes' })
  expect(abort.signal.aborted).toBe(false)
  selected.invocation.setup = true
  await invoke(event, { kind: 'cancelHermes' })
  expect(abort.signal.aborted).toBe(true)
})

it('deterministically rejects retired local execution, listening, prompt, catalog, and Mac-setup IPC requests', async () => {
  const f = fixture()
  const ui = f.context.ui as { webContents: { mainFrame: object } }
  const event = { sender: ui.webContents, senderFrame: ui.webContents.mainFrame }
  const invoke = mainCode('ui', {
    ...f.context,
    account: { identity: () => ({ userId: '@u:test' }) },
    allAgents: () => [{ closed: false, agentPrincipal: 'luna' }],
    anyOperation: () => false,
    closing: false,
    cloudPrincipal: (agent: { agentPrincipal?: string }) => agent.agentPrincipal,
    executionPolicies: { read: vi.fn() },
    operation: false
  }, true)

  for (const retired of [
    { kind: 'configureHermes', model: { baseUrl: 'https://example.invalid/v1', model: 'm', apiKey: '' } },
    { kind: 'subscriptionCatalog', roomId: '!luna:test' },
    { kind: 'modelCatalog', roomId: '!luna:test' },
    { kind: 'selectModelRoute', roomId: '!luna:test', routeId: 'openai-codex:gpt-6', target: 'agent_default' },
    { kind: 'listenHermes', roomId: '!luna:test' },
    { kind: 'setContinuousListening', roomId: '!luna:test', enabled: true },
    { kind: 'stopListeningHermes', roomId: '!luna:test' },
    { kind: 'respondHermes', response: { id: 'p1', kind: 'approval', choice: 'once' } },
    { kind: 'executionPolicy', action: 'save', agentPrincipal: 'luna', update: {} },
    { kind: 'executionPolicy', action: 'off', agentPrincipal: 'luna', off: {} }
  ]) {
    await expect(invoke(event, retired)).rejects.toThrow('matrix_command_invalid')
  }
})

it.each([
  { kind: 'executionPolicy', action: 'save' },
  { kind: 'executionPolicy', action: 'off' },
  { kind: 'agentHome', action: 'prepare' },
  { kind: 'agentHome', action: 'preflight', target: 'mac-old' }
])('rejects retired $kind action $action before resolving stale account state', async request => {
  const { context } = fixture()
  const ui = context.ui as { webContents: { mainFrame: object } }
  const event = { sender: ui.webContents, senderFrame: ui.webContents.mainFrame }
  const invoke = mainCode('ui', { ...context, executionPolicies: undefined, agentHome: undefined, closing: true }, true)

  await expect(invoke(event, { ...request, agentPrincipal: 'old' })).rejects.toThrow('matrix_command_invalid')
})
