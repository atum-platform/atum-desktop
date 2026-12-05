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

function bridge(): Record<string, unknown> {
  return electron.exposeInMainWorld.mock.calls.find(
    ([name]) => name === 'atumWork'
  )?.[1] as Record<string, unknown>
}

describe('Work owner preload', () => {
  it('does not expose Matrix-DM learning bounce hooks on window.atumWork', () => {
    const work = bridge()

    expect(work).toBeDefined()
    expect('submitLearning' in work).toBe(false)
    expect('supportsLearningAttachments' in work).toBe(false)
    expect(work.hostsThreadTitle).toBe(true)
    expect(typeof work.getDeliverable).toBe('function')
    expect(typeof work.openDeliverable).toBe('function')
  })
})
