import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'

import ts from 'typescript'
import { describe, expect, it, vi } from 'vitest'

import { MATRIX_CHANNELS, type MatrixSnapshot } from '../../shared/matrix'
import {
  applyMatrixEphemeral,
  createMatrixSnapshotDecoder,
  createMatrixSnapshotEncoder,
  matrixEphemeralOnly,
  type MatrixSnapshotUpdate,
  matrixSnapshotUpdate
} from '../../shared/matrix-snapshot-lanes'

// The real main.ts callbacks (M-C2 split delivery), run against stand-ins for main's state.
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
  const sandbox: Record<string, unknown> = { Error, console }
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

function harness(role: 'human' | 'agent' = 'human') {
  const host = { identity: owner, queue: { command: vi.fn(() => new Promise(() => {})) } } as Record<string, unknown>
  const hosts = new Map([[role, host]])
  const sent: MatrixSnapshotUpdate[] = []
  const emit = vi.fn()
  let generation = 0
  // main's module variables: accessors, so both extracted callbacks share and update them.
  const vars = { state: base(), uiLaneFull: false, ephemeralOrigin: undefined as MatrixSnapshot | undefined }
  const ctx = {
    get state() {
      return vars.state
    },
    set state(value: MatrixSnapshot) {
      vars.state = value
    },
    get uiLaneFull() {
      return vars.uiLaneFull
    },
    set uiLaneFull(value: boolean) {
      vars.uiLaneFull = value
    },
    get ephemeralOrigin() {
      return vars.ephemeralOrigin
    },
    set ephemeralOrigin(value: MatrixSnapshot | undefined) {
      vars.ephemeralOrigin = value
    },
    closing: false,
    hosts,
    channel: MATRIX_CHANNELS,
    ipcMain: { emit },
    ui: { isDestroyed: () => false, webContents: { send: (_channel: string, update: MatrixSnapshotUpdate) => sent.push(update) } },
    uiLanes: createMatrixSnapshotEncoder(() => `ui.${++generation}`),
    requireHost: () => [role, host],
    createMatrixSnapshotDecoder,
    matrixSnapshotUpdate,
    matrixEphemeralOnly,
    applyMatrixEphemeral
  }
  const receive = mainCode(ctx, 'sdkSnapshotUpdate', ['publishEphemeral']) as (event: unknown, update: unknown) => void
  const ui = mainCode(ctx, undefined, ['sendUiSnapshot']) as { sendUiSnapshot(value: MatrixSnapshot): void }
  const sdk = createMatrixSnapshotEncoder(() => `sdk.${++generation}`)

  return { ctx: Object.assign(vars, { uiLanes: ctx.uiLanes }), host, emit, sent, receive: (update: unknown) => receive({}, update), sdk, ui }
}

describe('main’s split snapshot delivery (M-C2)', () => {
  it('runs the existing snapshot path for a full snapshot and restarts the window from a full one', () => {
    const f = harness()
    const full = f.sdk.encode(base())!

    f.receive(full)

    expect(f.emit).toHaveBeenCalledWith(MATRIX_CHANNELS.sdkSnapshot, {}, base())
    expect(f.ctx.uiLaneFull).toBe(true)
  })

  it('merges a roster delta into the host’s snapshot before the existing path sees it', () => {
    const f = harness()
    f.receive(f.sdk.encode(base())!)
    const rooms = [...base().rooms, { id: '!b:test', name: 'B', membership: 'join', encrypted: true }]

    f.receive(f.sdk.encode(base({ rooms }))!)

    expect(f.emit).toHaveBeenLastCalledWith(MATRIX_CHANNELS.sdkSnapshot, {}, base({ rooms }))
  })

  it('patches typing into main’s state and forwards only the ephemeral lane: no full publish, no clone', () => {
    const f = harness()
    f.receive(f.sdk.encode(base())!)
    f.ctx.uiLanes.full(f.ctx.state)
    const published = f.ctx.state
    f.emit.mockClear()

    f.receive(f.sdk.ephemeral({ roomId: '!a:test', roomTyping: { '!a:test': ['@friend:test'] }, typing: ['@friend:test'] })!)

    expect(f.emit).not.toHaveBeenCalled()
    expect(f.ctx.state.typing).toEqual(['@friend:test'])
    expect(f.ctx.state.rooms[0]?.typing).toEqual(['@friend:test'])
    expect(f.ctx.ephemeralOrigin).toBe(published)
    expect(f.sent).toEqual([
      expect.objectContaining({ kind: 'delta', ephemeral: expect.objectContaining({ typing: ['@friend:test'] }) })
    ])
    expect(f.sent[0]).not.toHaveProperty('roster')
    expect(f.sent[0]).not.toHaveProperty('openRoom')
  })

  it('never lets an agent engine’s typing touch the person’s window', () => {
    const f = harness('agent')
    f.receive(f.sdk.encode(base())!)
    f.emit.mockClear()

    f.receive(f.sdk.ephemeral({ roomId: '!a:test', typing: ['@friend:test'] })!)

    expect(f.ctx.state.typing).toBeUndefined()
    expect(f.sent).toEqual([])
    expect(f.emit).not.toHaveBeenCalled()
  })

  it('ignores a stale-generation delta and asks the seam once for a full snapshot', () => {
    const f = harness()
    const old = createMatrixSnapshotEncoder(() => 'old-engine')
    old.encode(base())
    f.receive(f.sdk.encode(base())!)
    f.emit.mockClear()

    f.receive(old.encode(base({ rooms: [] }))!)
    f.receive(old.encode(base({ rooms: [], roomId: null }))!)

    expect(f.emit).not.toHaveBeenCalled()
    expect((f.host.queue as { command: ReturnType<typeof vi.fn> }).command).toHaveBeenCalledTimes(1)
    expect((f.host.queue as { command: ReturnType<typeof vi.fn> }).command).toHaveBeenCalledWith({ kind: 'snapshotFull' }, 30_000)
  })

  it('rejects anything that is not a split update', () => {
    const f = harness()

    f.receive(base())
    f.receive({ kind: 'delta' })

    expect(f.emit).not.toHaveBeenCalled()
  })

  it('sends the window a full snapshot first, on account switch and on request, and deltas otherwise', () => {
    const f = harness()

    f.ui.sendUiSnapshot(base())
    f.ui.sendUiSnapshot(base({ messages: [{ id: '$1' } as never] }))
    f.ui.sendUiSnapshot(base({ messages: [{ id: '$1' } as never], identity: { userId: '@other:test', deviceId: 'D2' } }))
    f.ctx.uiLaneFull = true
    f.ui.sendUiSnapshot(base())

    expect(f.sent.map(update => update.kind)).toEqual(['full', 'delta', 'full', 'full'])
    expect(f.sent[1]).toHaveProperty('openRoom.set.messages')
    expect(new Set(f.sent.filter(update => update.kind === 'full').map(update => update.generation)).size).toBe(3)
    expect(f.ctx.uiLaneFull).toBe(false)
  })
})
