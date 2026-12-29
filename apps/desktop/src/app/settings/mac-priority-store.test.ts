import { describe, expect, it, vi } from 'vitest'

import type { WorkOwnerMac, WorkOwnerMacsResult, WorkRelayPriorityResult } from '../../../shared/matrix-work-priority'
import { workRelayPriorityFailure } from '../../../shared/matrix-work-priority'

import { createMacPriorityStore, editMacOrder } from './mac-priority-store'

const [a, b, c] = [1, 2, 3].map(n => `69000000-0000-4000-8000-00000000000${n}`)
const macs: WorkOwnerMac[] = [a, b, c].map(id => ({ id, thisMac: id === a }))
const saved = (revision: number, deviceOrder: string[]): WorkRelayPriorityResult => ({ ok: true, revision, deviceOrder })

function setup() {
  const bridge = {
    readRelayPriority: vi.fn(async () => saved(3, [a, b])),
    setRelayPriority: vi.fn(async (revision: number, order: readonly string[]) => saved(revision + 1, [...order])),
    readOwnerMacs: vi.fn(async () => ({ ok: true as const, macs }) as WorkOwnerMacsResult)
  }

  return { bridge, ...createMacPriorityStore(bridge) }
}

describe('Mac order edits', () => {
  it('moves by one place, promotes an unplaced Mac last, and refuses what changes nothing', () => {
    expect(editMacOrder([a, b, c], { kind: 'up', id: c })).toEqual([a, c, b])
    expect(editMacOrder([a, b, c], { kind: 'down', id: a })).toEqual([b, a, c])
    expect(editMacOrder([a], { kind: 'up', id: b })).toEqual([a, b])
    expect(editMacOrder([a, b], { kind: 'remove', id: a })).toEqual([b])
    expect(editMacOrder([a, b], { kind: 'reset' })).toEqual([])

    expect(editMacOrder([a, b], { kind: 'up', id: a })).toBeNull()
    expect(editMacOrder([a, b], { kind: 'down', id: b })).toBeNull()
    expect(editMacOrder([a], { kind: 'down', id: b })).toBeNull()
    expect(editMacOrder([], { kind: 'reset' })).toBeNull()
    expect(editMacOrder(Array.from({ length: 16 }, (_, n) => `m${n}`), { kind: 'up', id: a })).toBeNull()
  })
})

describe('Mac order store', () => {
  it('can remove a company-only Mac from an old personal order but cannot promote or add one', async () => {
    const { bridge, edit, load } = setup()
    bridge.readOwnerMacs.mockResolvedValue({ ok: true, macs: macs.map(mac => ({ ...mac, companyOnly: mac.id !== a })) })
    await load()
    await edit({ kind: 'up', id: b })
    await edit({ kind: 'up', id: c })
    expect(bridge.setRelayPriority).not.toHaveBeenCalled()

    await edit({ kind: 'remove', id: b })
    expect(bridge.setRelayPriority).toHaveBeenCalledExactlyOnceWith(3, [a])
  })

  it('saves against the revision it shows, and takes the platform receipt as the new one', async () => {
    const { $state, bridge, edit, load } = setup()
    await load()
    const saving = edit({ kind: 'up', id: b })
    expect($state.get()).toMatchObject({ order: [b, a], note: 'saving' })
    // One save at a time: a second edit cannot overtake the first.
    await edit({ kind: 'reset' })
    await saving
    expect(bridge.setRelayPriority).toHaveBeenCalledExactlyOnceWith(3, [b, a])
    expect($state.get()).toMatchObject({ revision: 4, order: [b, a], note: 'saved' })
  })

  it('loads the newer order on a conflict and never saves over it by itself', async () => {
    const { $state, bridge, edit, load } = setup()
    await load()
    bridge.setRelayPriority.mockResolvedValueOnce(workRelayPriorityFailure(409))
    bridge.readRelayPriority.mockResolvedValueOnce(saved(7, [c]))
    await edit({ kind: 'reset' })
    expect(bridge.setRelayPriority).toHaveBeenCalledTimes(1)
    expect($state.get()).toMatchObject({ revision: 7, order: [c], note: 'conflict' })
    await edit({ kind: 'up', id: a })
    expect(bridge.setRelayPriority).toHaveBeenLastCalledWith(7, [c, a])
  })

  it.each([400, 403, 503] as const)('keeps the order when a save is refused with %s', async status => {
    const { $state, bridge, edit, load } = setup()
    await load()
    bridge.setRelayPriority.mockResolvedValueOnce(workRelayPriorityFailure(status))
    await edit({ kind: 'reset' })
    expect($state.get()).toMatchObject({ status: 'ready', revision: 3, order: [a, b], note: 'write_failed' })
  })

  it('does not call a save failed when only its answer was lost', async () => {
    const { $state, bridge, edit, load } = setup()
    await load()
    bridge.setRelayPriority.mockRejectedValueOnce(new Error('timeout'))
    bridge.readRelayPriority.mockResolvedValueOnce(saved(4, [b, a]))
    await edit({ kind: 'up', id: b })
    expect($state.get()).toMatchObject({ revision: 4, order: [b, a], note: 'saved' })
  })

  it('shows no order when neither the save nor the read after it can be confirmed', async () => {
    const { $state, bridge, edit, load } = setup()
    await load()
    bridge.setRelayPriority.mockResolvedValueOnce(workRelayPriorityFailure(503))
    bridge.readRelayPriority.mockResolvedValueOnce(workRelayPriorityFailure(503))
    await edit({ kind: 'reset' })
    expect($state.get()).toEqual({ status: 'error' })
  })

  it.each([[400, 'error'], [403, 'denied'], [503, 'error']] as const)('reads a %s as %s, never as Automatic', async (status, shown) => {
    const { $state, bridge, load } = setup()
    bridge.readRelayPriority.mockResolvedValueOnce(workRelayPriorityFailure(status))
    await load()
    expect($state.get()).toEqual({ status: shown })
  })

  it('reads a failed device list as an error, never as an account without Macs', async () => {
    const { $state, bridge, load } = setup()
    bridge.readOwnerMacs.mockResolvedValueOnce({ ok: false })
    await load()
    expect($state.get()).toEqual({ status: 'error' })
  })

  it('keeps the last order through a failed refresh, says so, and drops it once refused', async () => {
    const { $state, bridge, load } = setup()
    await load()
    bridge.readRelayPriority.mockResolvedValueOnce(workRelayPriorityFailure(503))
    bridge.readOwnerMacs.mockResolvedValueOnce({ ok: false })
    await load()
    expect($state.get()).toMatchObject({ order: [a, b], macs, note: 'read_failed' })
    await load()
    expect($state.get()).not.toHaveProperty('note')
    bridge.readRelayPriority.mockResolvedValueOnce(workRelayPriorityFailure(403))
    await load()
    expect($state.get()).toEqual({ status: 'denied' })
  })

  it('ignores a read that a save or a newer read has overtaken', async () => {
    const { $state, bridge, edit, load } = setup()
    await load()
    let finish!: (value: WorkRelayPriorityResult) => void
    bridge.readRelayPriority.mockReturnValueOnce(new Promise(resolve => {finish = resolve}))
    const slow = load()
    await edit({ kind: 'up', id: b })
    finish(saved(3, [a, b]))
    await slow
    expect($state.get()).toMatchObject({ revision: 4, order: [b, a], note: 'saved' })

    // The same receipt read again keeps its word; a newer order does not inherit it.
    bridge.readRelayPriority.mockResolvedValueOnce(saved(4, [b, a]))
    await load()
    expect($state.get()).toMatchObject({ note: 'saved' })
    bridge.readRelayPriority.mockResolvedValueOnce(saved(5, [c]))
    await load()
    expect($state.get()).toMatchObject({ revision: 5, order: [c] })
    expect($state.get()).not.toHaveProperty('note')
  })
})
