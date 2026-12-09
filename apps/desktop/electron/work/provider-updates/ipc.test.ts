import { describe, expect, it, vi } from 'vitest'

import { MATRIX_WORK_IPC, parseMatrixWorkRequest } from '../../../shared/matrix-work'
import { registerMatrixWorkIpc } from '../surface/ipc'

import { activeInstancesFromShell } from './wire'

describe('background AI plan update requests', () => {
  it('admits only the read and the three manual actions, for known plans, with no extra fields', () => {
    expect(parseMatrixWorkRequest({ kind: 'readProviderUpdates' })).toEqual({ kind: 'readProviderUpdates' })
    expect(parseMatrixWorkRequest({ kind: 'providerUpdateAction', action: 'check' })).toEqual({ kind: 'providerUpdateAction', action: 'check' })
    expect(parseMatrixWorkRequest({ kind: 'providerUpdateAction', action: 'update', plan: 'claude' }))
      .toEqual({ kind: 'providerUpdateAction', action: 'update', plan: 'claude' })
    expect(parseMatrixWorkRequest({ kind: 'providerUpdateAction', action: 'retry', plan: 'opencode' }))
      .toEqual({ kind: 'providerUpdateAction', action: 'retry', plan: 'opencode' })

    expect(parseMatrixWorkRequest({ kind: 'readProviderUpdates', plan: 'codex' })).toBeNull()
    expect(parseMatrixWorkRequest({ kind: 'providerUpdateAction', action: 'install' })).toBeNull()
    expect(parseMatrixWorkRequest({ kind: 'providerUpdateAction', action: 'update', plan: 'kiro' })).toBeNull()
    expect(parseMatrixWorkRequest({ kind: 'providerUpdateAction', action: 'update', plan: undefined })).toBeNull()
    expect(parseMatrixWorkRequest({ kind: 'providerUpdateAction', action: 'update', command: 'npm i -g x' })).toBeNull()
  })

  it('answers through the owner-checked Work channel, and refuses before reaching the coordinator', async () => {
    let handler!: (event: unknown, value: unknown) => Promise<unknown>
    const ipc = { handle: vi.fn((_channel: string, fn: typeof handler) => void (handler = fn)) }
    const snapshot = { plans: [{ plan: 'codex' as const, state: 'available' as const }], checking: false, offline: false }
    const providerUpdates = { snapshot: vi.fn(() => snapshot), act: vi.fn(async () => snapshot) }

    const requireUi = vi.fn((event: unknown) => {
      if (event !== 'ui') {throw new Error('matrix_ui_required')}
    })

    registerMatrixWorkIpc(ipc as never, {} as never, requireUi, providerUpdates)

    expect(ipc.handle).toHaveBeenCalledWith(MATRIX_WORK_IPC.request, expect.any(Function))
    await expect(handler('ui', { kind: 'readProviderUpdates' })).resolves.toEqual(snapshot)
    await expect(handler('ui', { kind: 'providerUpdateAction', action: 'update', plan: 'codex' })).resolves.toEqual(snapshot)
    expect(providerUpdates.act).toHaveBeenCalledWith('update', 'codex')

    await expect(handler('guest', { kind: 'providerUpdateAction', action: 'update' })).rejects.toThrow('matrix_ui_required')
    await expect(handler('ui', { kind: 'providerUpdateAction', action: 'bogus' })).rejects.toThrow('matrix_work_request_invalid')
    expect(providerUpdates.act).toHaveBeenCalledTimes(1)
  })

  it('reads nothing on a host without the coordinator', async () => {
    let handler!: (event: unknown, value: unknown) => Promise<unknown>
    const ipc = { handle: vi.fn((_channel: string, fn: typeof handler) => void (handler = fn)) }

    registerMatrixWorkIpc(ipc as never, {} as never, vi.fn())

    await expect(handler('ui', { kind: 'readProviderUpdates' })).resolves.toBeNull()
    await expect(handler('ui', { kind: 'providerUpdateAction', action: 'check' })).resolves.toBeNull()
  })
})

describe('activeInstancesFromShell', () => {
  it('names the instances whose thread has a run in flight, from the shell snapshot item', () => {
    const active = activeInstancesFromShell([{
      kind: 'snapshot',
      snapshot: {
        threads: [
          { providerInstanceId: 'codex', activeRunId: 'run-1', status: 'running' },
          { providerInstanceId: 'claudeAgent', activeRunId: null, status: 'idle' },
          { providerInstanceId: 'antigravity', activeRunId: null, status: 'waiting' },
          { providerInstanceId: 'opencode', activeRunId: null, status: 'completed' }
        ]
      }
    }])

    expect([...active ?? []].sort()).toEqual(['antigravity', 'codex'])
    expect(activeInstancesFromShell([{ kind: 'synchronized' }])).toBeUndefined()
  })
})
