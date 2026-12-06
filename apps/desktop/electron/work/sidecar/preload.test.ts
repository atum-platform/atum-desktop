import { describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => ({
  exposeInMainWorld: vi.fn(),
  invoke: vi.fn()
}))

vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: electron.exposeInMainWorld },
  ipcRenderer: { invoke: electron.invoke }
}))

import './preload'

import {
  WORK_PET_GET_CHANNEL,
  WORK_PET_OPEN_OVERLAY_CHANNEL,
  WORK_PET_OPEN_STORE_CHANNEL,
  WORK_PET_WRITE_CHANNEL
} from './pet-contract'

function bridge(): Record<string, unknown> {
  return electron.exposeInMainWorld.mock.calls.find(
    ([name]) => name === 'atumWork'
  )?.[1] as Record<string, unknown>
}

describe('Work owner preload', () => {
  it('exposes Work pet bridge hooks and does not expose Matrix-DM learning bounce hooks on window.atumWork', async () => {
    const work = bridge()

    expect(work).toBeDefined()
    expect('submitLearning' in work).toBe(false)
    expect('supportsLearningAttachments' in work).toBe(false)
    expect(work.hostsThreadTitle).toBe(true)
    expect(typeof work.getDeliverable).toBe('function')
    expect(typeof work.openDeliverable).toBe('function')
    expect(typeof work.getPet).toBe('function')
    expect(typeof work.writePet).toBe('function')
    expect(typeof work.openPetStore).toBe('function')
    expect(typeof work.openPetOverlay).toBe('function')

    electron.invoke.mockClear()
    await (work.getPet as () => Promise<unknown>)()
    await (work.writePet as (patch: unknown) => Promise<unknown>)({ enabled: false, expectedRevision: 2 })
    await (work.openPetStore as () => Promise<unknown>)()
    await (work.openPetOverlay as () => Promise<unknown>)()

    expect(electron.invoke.mock.calls).toEqual([
      [WORK_PET_GET_CHANNEL],
      [WORK_PET_WRITE_CHANNEL, { enabled: false, expectedRevision: 2 }],
      [WORK_PET_OPEN_STORE_CHANNEL],
      [WORK_PET_OPEN_OVERLAY_CHANNEL]
    ])
  })
})
