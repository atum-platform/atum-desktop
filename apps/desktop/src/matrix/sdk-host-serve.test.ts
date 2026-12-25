import { describe, expect, it, vi } from 'vitest'

import type { MatrixSdkConfiguration, MatrixSnapshot } from '../../shared/matrix'
import type { MatrixEphemeralUpdate, MatrixSnapshotUpdate } from '../../shared/matrix-snapshot-lanes'

import type { MatrixSdkHostCommand, MatrixSdkHostPort } from './sdk-host-port'
import { serveMatrixSdk } from './sdk-host-serve'

type Publish = (snapshot: MatrixSnapshot, ephemeral?: MatrixEphemeralUpdate) => void

const snapshot = (extra: Partial<MatrixSnapshot> = {}): MatrixSnapshot => ({
  state: 'ready',
  identity: { userId: '@owner:test', deviceId: 'DEV' },
  rooms: [{ id: '!a:test', name: 'A', membership: 'join', encrypted: true }],
  roomId: '!a:test',
  messages: [],
  error: null,
  ...extra
})

function serve(split = true) {
  let publish!: Publish
  let listener!: (id: string, command: MatrixSdkHostCommand) => void
  const updates: MatrixSnapshotUpdate[] = []
  const wholes: MatrixSnapshot[] = []
  const results: Array<[string, boolean, unknown]> = []
  const host: MatrixSdkHostPort = {
    configuration: async () => ({ userId: '@owner:test', deviceId: 'DEV' }) as MatrixSdkConfiguration,
    refresh: vi.fn(),
    snapshot: value => wholes.push(value),
    ...(split ? { snapshotUpdate: (value: MatrixSnapshotUpdate) => updates.push(value) } : {}),
    invocation: vi.fn(),
    commands: next => {
      listener = next
    },
    result: (id, ok, value) => results.push([id, ok, value])
  }
  const resumeSync = vi.fn()
  const start = vi.fn(async (_config: unknown, _refresh: unknown, deliver: Publish) => {
    publish = deliver

    return { stop: vi.fn(), renewed: vi.fn(), resumeSync, command: vi.fn() }
  }) as unknown as Parameters<typeof serveMatrixSdk>[1]
  const { started } = serveMatrixSdk(host, start)

  return { started, updates, wholes, results, resumeSync, publish: (...args: Parameters<Publish>) => publish(...args), command: (id: string, value: MatrixSdkHostCommand) => listener(id, value) }
}

describe('SDK seam split delivery (M-C2)', () => {
  it('sends one initial full snapshot, then only the lanes that changed', async () => {
    const f = serve()
    await f.started

    f.publish(snapshot())
    f.publish(snapshot())
    f.publish(snapshot({ messages: [{ id: '$1', sender: '@owner:test', body: 'hi', timestamp: 1 } as never] }))

    expect(f.updates).toHaveLength(2)
    expect(f.updates[0]).toMatchObject({ kind: 'full', sequence: 0 })
    expect(f.updates[1]).toMatchObject({ kind: 'delta', sequence: 1, generation: f.updates[0]!.generation })
    expect(f.updates[1]).toHaveProperty('openRoom.set.messages')
    expect(f.updates[1]).not.toHaveProperty('roster')
    expect(f.wholes).toEqual([])
  })

  it('forwards typing/read ticks as an ephemeral-only delta, never a roster or timeline resend', async () => {
    const f = serve()
    await f.started
    f.publish(snapshot())

    const tick: MatrixEphemeralUpdate = { roomId: '!a:test', roomTyping: { '!a:test': ['@friend:test'] }, typing: ['@friend:test'] }
    f.publish(snapshot({ rooms: [{ id: '!a:test', name: 'A', membership: 'join', encrypted: true, typing: ['@friend:test'] }], typing: ['@friend:test'] }), tick)

    expect(f.updates[1]).toEqual({ kind: 'delta', generation: f.updates[0]!.generation, sequence: 1, ephemeral: tick })
  })

  it('re-sends the last snapshot whole under a new generation when the host asks', async () => {
    const f = serve()
    await f.started
    f.publish(snapshot())

    f.command('c1', { kind: 'snapshotFull' })

    expect(f.updates[1]).toMatchObject({ kind: 'full', sequence: 0 })
    expect(f.updates[1]!.generation).not.toBe(f.updates[0]!.generation)
    expect(f.results).toEqual([['c1', true, null]])
  })

  it('gives a host without split delivery the whole snapshot, as before', async () => {
    const f = serve(false)
    await f.started
    const value = snapshot()
    f.publish(value)

    expect(f.wholes).toEqual([value])
  })

  it('forwards resumeSync host command to sdk.resumeSync()', async () => {
    const f = serve()
    await f.started
    f.command('wake-1', { kind: 'resumeSync' })
    await vi.waitFor(() => expect(f.results).toEqual([['wake-1', true, null]]))
    expect(f.resumeSync).toHaveBeenCalledOnce()
  })
})
