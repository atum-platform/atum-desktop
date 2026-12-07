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
import { WORK_OPEN_HOST_SETTINGS_CHANNEL, WORK_SETTINGS_CLOSED_CHANNEL } from './settings-contract'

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

  it('S1/S2: asks for Atum’s Settings only on a click or key press, says the host draws the frame, and reports a close', async () => {
    const work = bridge()
    const activation = { isActive: false }
    vi.stubGlobal('navigator', { userActivation: activation })

    electron.invoke.mockClear()
    expect(work.hostsSettingsFrame).toBe(true)
    expect(await (work.openSettings as (target: unknown) => Promise<unknown>)('work')).toBe(false)
    expect(electron.invoke).not.toHaveBeenCalled()

    activation.isActive = true
    await (work.openSettings as (target: unknown) => Promise<unknown>)('work')
    await (work.reportSettingsClosed as () => Promise<unknown>)()
    expect(electron.invoke.mock.calls).toEqual([[WORK_OPEN_HOST_SETTINGS_CHANNEL, 'work'], [WORK_SETTINGS_CLOSED_CHANNEL]])
    vi.unstubAllGlobals()
  })
})
