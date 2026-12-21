import { describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => {
  // Main's one launch argument for the guest (electron-view.ts additionalArguments), present before the preload runs.
  process.argv.push('--atum-work-shell-material=sidebar')

  return {
    exposeInMainWorld: vi.fn(),
    invoke: vi.fn()
  }
})

vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: electron.exposeInMainWorld },
  ipcRenderer: { invoke: electron.invoke }
}))

import './preload'

import shellConstants from '../../../../../packages/atum-kit/dist/atum-shell.json'

import {
  WORK_PET_GET_CHANNEL,
  WORK_PET_OPEN_OVERLAY_CHANNEL,
  WORK_PET_OPEN_STORE_CHANNEL,
  WORK_PET_WRITE_CHANNEL
} from './pet-contract'
import { WORK_OPEN_HOST_SETTINGS_CHANNEL, WORK_SETTINGS_CLOSED_CHANNEL } from './settings-contract'
import {
  WORK_VIEW_STATE_CONFIRM_CHANNEL,
  WORK_VIEW_STATE_GET_CHANNEL,
  WORK_VIEW_STATE_KEYS,
  WORK_VIEW_STATE_MIRROR_CHANNEL
} from './view-state-contract'

function bridge(): Record<string, unknown> {
  return electron.exposeInMainWorld.mock.calls.find(
    ([name]) => name === 'atumWork'
  )?.[1] as Record<string, unknown>
}

describe('Work owner preload', () => {
  it('does not clear missing keys on first paint, during import or after a failed confirmation', async () => {
    const listeners = new Map<string, () => void>()
    const storage = new Map<string, string>()
    vi.stubGlobal('window', { addEventListener: (name: string, callback: () => void) => listeners.set(name, callback) })
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null })
    try {
      vi.resetModules()
      await import('./preload')
      const work = electron.exposeInMainWorld.mock.calls.at(-1)![1]
      electron.invoke.mockClear()
      electron.invoke.mockResolvedValue(true)
      listeners.get('DOMContentLoaded')!()
      expect(electron.invoke).not.toHaveBeenCalled()
      const origin = 'http://127.0.0.1:54300'
      electron.invoke.mockResolvedValueOnce({ version: 1, candidates: [{ origin }] })
      await work.getViewStateImport()
      storage.set(WORK_VIEW_STATE_KEYS.rightPanel, '{"tabs":[]}')
      listeners.get('blur')!()
      electron.invoke.mockResolvedValueOnce(false)
      await work.confirmViewStateImport([origin])
      listeners.get('pagehide')!()
      expect(electron.invoke).not.toHaveBeenCalledWith(WORK_VIEW_STATE_MIRROR_CHANNEL, expect.anything())
      await work.confirmViewStateImport([origin])
      expect(electron.invoke).toHaveBeenLastCalledWith(WORK_VIEW_STATE_MIRROR_CHANNEL, { rightPanelState: '{"tabs":[]}' })
      storage.clear()
      listeners.get('blur')!()
      expect(electron.invoke).toHaveBeenLastCalledWith(WORK_VIEW_STATE_MIRROR_CHANNEL, { rightPanelState: null })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('only invokes the two fixed peer channels and accepts no target from the guest', async () => {
    const work = bridge()

    electron.invoke.mockClear()
    await (work.getPeerEnvironments as () => Promise<unknown>)()
    await (work.refreshPeerEnvironments as () => Promise<unknown>)()
    expect(electron.invoke.mock.calls).toEqual([['atum:work:peer-environments'], ['atum:work:peer-environments-refresh']])
  })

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

  it('REQ-WORK-CHATS-UNIFIED-SHELL-01 S1: exposes static, frozen shell metadata and nothing callable with it', async () => {
    const work = bridge()
    const shell = work.shell as Record<string, unknown>

    expect(shell).toEqual({ version: shellConstants.version, material: 'sidebar' })
    expect(Object.isFrozen(shell)).toBe(true)
    expect(Object.values(shell).some(value => typeof value === 'function' || (value !== null && typeof value === 'object'))).toBe(false)

    // Reading it sends nothing to main.
    electron.invoke.mockClear()
    void shell.version
    void shell.material
    expect(electron.invoke).not.toHaveBeenCalled()
  })

  it('W1a Step 4: exposes view-state recovery get/confirm hooks and mirrors allowlisted localStorage keys after confirm', async () => {
    const work = bridge()
    expect(typeof work.getViewStateImport).toBe('function')
    expect(typeof work.confirmViewStateImport).toBe('function')

    const storage = new Map<string, string>([
      [WORK_VIEW_STATE_KEYS.rightPanel, '{"version":2,"tabs":["a"]}'],
      [WORK_VIEW_STATE_KEYS.presentationSlide, '{"version":1,"slide":3}'],
      ['secret:token', 'never-mirrored']
    ])
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null
    })

    electron.invoke.mockClear()
    electron.invoke.mockResolvedValue(true)
    electron.invoke.mockResolvedValueOnce({ version: 1, candidates: [{ origin: 'http://127.0.0.1:54300' }] })
    await (work.getViewStateImport as () => Promise<unknown>)()
    await (work.confirmViewStateImport as (origins: unknown) => Promise<unknown>)(['http://127.0.0.1:54300'])
    expect(electron.invoke.mock.calls).toEqual([
      [WORK_VIEW_STATE_GET_CHANNEL],
      [WORK_VIEW_STATE_CONFIRM_CHANNEL, ['http://127.0.0.1:54300']],
      [
        WORK_VIEW_STATE_MIRROR_CHANNEL,
        {
          rightPanelState: '{"version":2,"tabs":["a"]}',
          presentationSlideState: '{"version":1,"slide":3}'
        }
      ]
    ])

    // Unchanged localStorage sends no redundant mirror IPC on a second confirm.
    electron.invoke.mockClear()
    await (work.confirmViewStateImport as (origins: unknown) => Promise<unknown>)(['http://127.0.0.1:54301'])
    expect(electron.invoke.mock.calls).toEqual([
      [WORK_VIEW_STATE_CONFIRM_CHANNEL, ['http://127.0.0.1:54301']]
    ])
    vi.unstubAllGlobals()
  })
})
