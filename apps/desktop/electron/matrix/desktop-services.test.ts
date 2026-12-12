import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { MATRIX_DESKTOP_SERVICES as channels } from '../../shared/matrix-desktop-services'

import { installMatrixDesktopServicesIpc, MatrixDesktopServices } from './desktop-services'
import { requireMatrixCaller } from './ipc-policy'

const temporary: string[] = []
afterEach(() => temporary.splice(0).forEach(directory => fs.rmSync(directory, { recursive: true, force: true })))

function harness() {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'matrix-services-'))
  temporary.push(userData)
  const configPath = path.join(userData, 'services.json')
  fs.writeFileSync(configPath, JSON.stringify({
    schemaVersion: 1,
    observability: {
      posthogKey: 'phc_test00000000', posthogHost: 'https://us.i.posthog.com',
      sentryDsn: 'https://abc@o1.ingest.sentry.io/1', environment: 'test'
    },
    updateFeedUrl: 'https://updates.example.com/desktop/matrix/candidate/mac/arm64/'
  }))
  const sink = {
    event: vi.fn(), error: vi.fn(), feedback: vi.fn(async () => true), discard: vi.fn(), endSession: vi.fn()
  }
  const options = {
    configPath,
    userData,
    version: '1.0.0',
    revision: 'a'.repeat(40),
    packaged: false,
    supported: true,
    busy: vi.fn(() => false),
    resources: userData,
    currentChannel: 'latest' as const,
    changed: vi.fn(),
    native: { stage: { prepare: vi.fn(async () => {}) }, install: vi.fn(async () => {}) },
    admit: vi.fn(async () => null),
    log: vi.fn(),
    createSink: vi.fn(() => sink)
  }
  const services = new MatrixDesktopServices(options)

  return { options, services, sink }
}

describe('Matrix desktop services', () => {
  it('keeps missing or invalid optional configuration from breaking the app', async () => {
    const test = harness()

    for (const contents of [null, '{broken']) {
      if (contents === null) {fs.rmSync(test.options.configPath)} else {fs.writeFileSync(test.options.configPath, contents)}
      const services = new MatrixDesktopServices(test.options)
      expect(services.status().reporting.configured).toBe(false)
      expect(await services.start()).toBe(false)
      await expect(services.restart()).resolves.toBe(false)
    }
  })

  it('never reads a message in flight as busy: a restart re-sends it, as T3 Code resumes its threads', async () => {
    const test = harness()
    await test.services.start()
    let finish!: (value: string) => void
    const pending = test.services.message(() => new Promise<string>(resolve => {finish = resolve}))
    expect(test.services.status().busy).toBe(false)
    finish('sent')
    await expect(pending).resolves.toBe('sent')
    expect(test.services.status().busy).toBe(false)
  })

  it('reads a send in flight, a running turn or a Drive task as interruptible (a warning), never as busy', async () => {
    const test = harness()
    const interruptible = vi.fn(() => false)
    const services = new MatrixDesktopServices({ ...test.options, interruptible })
    await services.start()
    expect(services.status().interruptible).toBe(false)
    let finish!: (value: string) => void
    const pending = services.message(() => new Promise<string>(resolve => {finish = resolve}))
    expect(services.status()).toMatchObject({ interruptible: true, busy: false })
    finish('sent')
    await pending
    expect(services.status().interruptible).toBe(false)
    interruptible.mockReturnValue(true)
    expect(services.status()).toMatchObject({ interruptible: true, busy: false })
    test.options.changed.mockClear()
    services.refreshBusy()
    expect(test.options.changed).toHaveBeenCalledWith(expect.objectContaining({ interruptible: true }))
  })

  it('busy is main’s narrow gate alone (an account write), never the count of anything else', () => {
    const test = harness()
    test.options.busy.mockReturnValue(true)
    expect(test.services.status().busy).toBe(true)
    test.options.busy.mockReturnValue(false)
    expect(test.services.status().busy).toBe(false)
  })

  it('carries a refused restart’s coded cause in status, and clears it on the next Restart', async () => {
    const test = harness()
    expect(test.services.status().restartRefusal).toBeNull()

    test.services.restartRefused('work_update_pin_incompatible')
    expect(test.services.status().restartRefusal).toBe('work_update_pin_incompatible')
    expect(test.options.changed).toHaveBeenLastCalledWith(expect.objectContaining({ restartRefusal: 'work_update_pin_incompatible' }))

    await test.services.restart('1.1.0')
    expect(test.services.status().restartRefusal).toBeNull()
  })

  it('carries the open work a Restart found, and clears it on the next Restart', async () => {
    const test = harness()
    const open = [{ kind: 'terminal', count: 1 }, { kind: 'download', count: 2 }] as const

    test.services.restartRefused('update_restart_open_work', open)
    expect(test.services.status()).toMatchObject({ restartRefusal: 'update_restart_open_work', restartOpenWork: open })

    await test.services.restart('1.1.0')
    expect(test.services.status()).toMatchObject({ restartRefusal: null, restartOpenWork: null })
  })

  it('Restart anyway travels with its own request to admission; IPC passes only a literal true', async () => {
    const test = harness()
    const updater = (test.services as unknown as { updater: { restart: (version?: string) => Promise<boolean> } }).updater
    const seen: boolean[] = []

    // The updater calls `admit` inside its restart: admission reads the request it was given, never a shared flag.
    updater.restart = async () => {
      seen.push((test.services as unknown as { restartRequest: { anyway: boolean } }).restartRequest.anyway)

      return false
    }

    await test.services.restart('1.1.0', true)
    await test.services.restart('1.1.0')
    expect(seen).toEqual([true, false])
    expect((test.services as unknown as { restartRequest: unknown }).restartRequest).toBeNull()

    const handles = new Map<string, (...args: any[]) => any>()
    installMatrixDesktopServicesIpc({
      services: test.services,
      ipc: { handle: (name, callback) => {handles.set(name, callback)}, on: vi.fn() } as any,
      requireUi: () => {},
      requireDiagnostic: () => {}
    })
    const restart = vi.spyOn(test.services, 'restart').mockResolvedValue(false)
    await handles.get(channels.restart)!({}, '1.1.0', { anyway: true })
    await handles.get(channels.restart)!({}, '1.1.0', { anyway: 'yes' })
    await handles.get(channels.restart)!({}, '1.1.0')
    expect(restart.mock.calls).toEqual([['1.1.0', true], ['1.1.0', false], ['1.1.0', false]])
  })

  it('a duplicate or concurrent Restart is turned away before it can change the one in flight (Sol R1 P1 #4)', async () => {
    const test = harness()
    const updater = (test.services as unknown as { updater: { restart: (version?: string) => Promise<boolean> } }).updater
    let admit!: () => void
    const admitted: boolean[] = []

    // The accepted Restart anyway is still waiting in admission when a second, stale request arrives.
    updater.restart = vi.fn(async () => {
      await new Promise<void>(resolve => {admit = resolve})
      admitted.push((test.services as unknown as { restartRequest: { anyway: boolean } }).restartRequest.anyway)

      return true
    })

    test.services.restartRefused('update_restart_open_work', [{ kind: 'terminal', count: 1 }])
    const first = test.services.restart('1.1.0', true)
    await Promise.resolve()

    await expect(test.services.restart('0.9.0')).resolves.toBe(false)
    await expect(test.services.restart('1.1.0', true)).resolves.toBe(false)
    expect(updater.restart).toHaveBeenCalledOnce()

    admit()
    await expect(first).resolves.toBe(true)
    // The first request's consent survived the others.
    expect(admitted).toEqual([true])
  })

  it('Later stops a Restart waiting on a write, and is not reported as a refusal', async () => {
    const test = harness()
    const updater = (test.services as unknown as { updater: { restart: (version?: string) => Promise<boolean> } }).updater
    const request = () => (test.services as unknown as { restartRequest: { cancelled: boolean } | null }).restartRequest

    expect(test.services.cancelRestart()).toBe(false)

    updater.restart = async () => {
      // admission sees the cancel on its next poll and refuses with the cancel code.
      expect(test.services.cancelRestart()).toBe(true)
      expect(request()?.cancelled).toBe(true)
      test.services.restartRefused('update_restart_cancelled')

      return false
    }

    await expect(test.services.restart('1.1.0')).resolves.toBe(false)
    expect(test.services.status().restartRefusal).toBeNull()
    expect(request()).toBeNull()
  })

  it('says a security write is in flight (status `securityBusy`) so a pending Restart can say "Finishing security setup…"', () => {
    const test = harness()
    let security = false
    const services = new MatrixDesktopServices({ ...test.options, securityBusy: () => security })

    expect(services.status().securityBusy).toBe(false)
    security = true
    services.refreshBusy()
    expect(services.status().securityBusy).toBe(true)
    expect(test.options.changed).toHaveBeenLastCalledWith(expect.objectContaining({ securityBusy: true }))
  })

  it('accepts settings IPC only from the owned top frame', () => {
    const test = harness()
    const ui = { mainFrame: { url: 'atum-matrix://ui/matrix.html' } }
    const sdk = { mainFrame: { url: 'atum-matrix://sdk/matrix-sdk.html' } }
    const handles = new Map<string, (...args: any[]) => any>()
    installMatrixDesktopServicesIpc({
      services: test.services,
      ipc: {
        handle: (name, callback) => {handles.set(name, callback)},
        on: vi.fn()
      } as any,
      requireUi: event => requireMatrixCaller(event, ui, ui.mainFrame.url),
      requireDiagnostic: event => requireMatrixCaller(event, ui, ui.mainFrame.url)
    })
    expect(() => handles.get(channels.channel)!({ sender: sdk, senderFrame: sdk.mainFrame }, 'beta'))
      .toThrow('matrix_ipc_denied')
  })
})
