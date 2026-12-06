import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { expect, it, vi } from 'vitest'

import { isCorruptArchiveError } from './mac'
import { createAtumUpdates } from './service'
import { formatObservabilityLine } from './services'
import { workDesktopUpdateHandler } from './work-handoff'

interface MockDownloadBehavior {
  emitHttpProgress?: number | null
  downloadedFile?: string
  cacheDir?: string
}

const mockControl = vi.hoisted(() => ({
  checks: 0,
  lastUpdater: null as null | {
    disableDifferentialDownload: boolean
    downloadedUpdateHelper: {
      cacheDir: string
      cacheDirForPendingUpdate: string
      clear: () => Promise<void>
    } | null
  },
  behavior: {
    emitHttpProgress: 99,
    downloadedFile: '/tmp/update.zip',
    cacheDir: undefined
  } as MockDownloadBehavior
}))

vi.mock('electron-updater', () => ({
  MacUpdater: class extends EventEmitter {
    channel = 'latest'
    disableDifferentialDownload = false
    downloadedUpdateHelper: {
      cacheDir: string
      cacheDirForPendingUpdate: string
      clear: () => Promise<void>
    } | null = null
    constructor() {
      super()
      if (mockControl.behavior.cacheDir) {
        const cacheDir = mockControl.behavior.cacheDir
        const pendingDir = path.join(cacheDir, 'pending')

        this.downloadedUpdateHelper = {
          cacheDir,
          cacheDirForPendingUpdate: pendingDir,
          clear: vi.fn(async () => {
            await rm(pendingDir, { recursive: true, force: true })
          })
        }
      }
      mockControl.lastUpdater = this
    }
    setFeedURL() {}
    async checkForUpdates() {
      mockControl.checks++
      this.emit('update-available', { version: '1.1.0', releaseNotes: 'Update notes' })
    }
    async downloadUpdate() {
      if (mockControl.behavior.emitHttpProgress !== null && mockControl.behavior.emitHttpProgress !== undefined) {
        this.emit('download-progress', { percent: mockControl.behavior.emitHttpProgress })
      }
      const prepare = Reflect.get(this, 'updateDownloaded') as (zip: object, event: object) => Promise<void>
      await prepare({}, { version: '1.1.0', downloadedFile: mockControl.behavior.downloadedFile ?? '/tmp/update.zip' })
    }
  }
}))

async function fixture(
  prepare: () => Promise<void>,
  admit = vi.fn(async () => null as string | null),
  behavior: MockDownloadBehavior = {}
) {
  const directory = await mkdtemp(path.join(tmpdir(), 'atum-updater-'))
  mockControl.behavior = {
    emitHttpProgress: 99,
    downloadedFile: '/tmp/update.zip',
    cacheDir: undefined,
    ...behavior
  }
  const install = vi.fn(async () => {})
  const logs: string[] = []
  let channel: 'latest' | 'beta' = 'latest'
  const service = createAtumUpdates({
    version: '1.0.0', packaged: true, supported: true, feedUrl: 'https://updates.example/',
    resources: directory, userData: directory, currentChannel: 'latest',
    settings: {
      migrate: async () => ({ applied: null, channel }),
      getChannel: async () => channel,
      setChannel: async value => {channel = value}
    },
    native: { stage: { prepare }, install },
    admit, changed: () => {}, log: line => logs.push(line), platform: 'darwin'
  })
  const dispose = async () => {
    await service.stop()
    await rm(directory, { recursive: true, force: true })
  }

  return { service, install, logs, directory, dispose }
}

it('auto-downloads, waits for verification, and installs only the admitted version', async () => {
  let finish!: () => void
  const prepare = vi.fn(() => new Promise<void>(resolve => {finish = resolve}))
  const admit = vi.fn(async () => null as string | null)
  const { service, install, dispose } = await fixture(prepare, admit)

  try {
    expect(await service.start()).toBe(true)
    await service.checkNow()
    await vi.waitFor(() => expect(prepare).toHaveBeenCalledOnce())
    expect(service.state().status).toBe('downloading')
    expect(await service.restart('1.1.0')).toBe(false)
    finish()
    await vi.waitFor(() => expect(service.state().status).toBe('downloaded'))
    expect(install).not.toHaveBeenCalled()
    expect(await service.restart('1.2.0')).toBe(false)
    admit.mockResolvedValueOnce('Local work is busy.')
    expect(await service.restart('1.1.0')).toBe(false)
    expect(service.state().message).toBe('Local work is busy.')
    expect(install).not.toHaveBeenCalled()
    expect(await service.restart('1.1.0')).toBe(true)
    expect(install).toHaveBeenCalledOnce()
  } finally {
    finish?.()
    await dispose()
  }
})

it('reports verification failure without offering install or looping', async () => {
  const prepare = vi.fn(async () => {throw new Error('Signature verification failed.')})
  const { service, install, dispose } = await fixture(prepare)
  try {
    expect(await service.start()).toBe(true)
    await service.checkNow()
    await vi.waitFor(() => expect(service.state().errorContext).toBe('download'))
    expect(service.state().downloadedVersion).toBeNull()
    expect(await service.restart('1.1.0')).toBe(false)
    expect(prepare).toHaveBeenCalledOnce()
    expect(install).not.toHaveBeenCalled()
  } finally {
    await dispose()
  }
})

it('checks 15 seconds after startup and again at four hours', async () => {
  const { service, install, dispose } = await fixture(async () => {})
  const before = mockControl.checks
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  try {
    expect(await service.start()).toBe(true)
    await vi.advanceTimersByTimeAsync(14_999)
    expect(mockControl.checks).toBe(before)
    await vi.advanceTimersByTimeAsync(1)
    // The serialized download may refresh the offer after the startup check.
    expect(mockControl.checks).toBeGreaterThan(before)
    await vi.advanceTimersByTimeAsync(1000)
    const afterStartup = mockControl.checks
    await vi.advanceTimersByTimeAsync(4 * 60 * 60 * 1000 - 16_001)
    expect(mockControl.checks).toBe(afterStartup)
    await vi.advanceTimersByTimeAsync(1)
    expect(mockControl.checks).toBeGreaterThan(afterStartup)
    expect(install).not.toHaveBeenCalled()
  } finally {
    await dispose()
    vi.useRealTimers()
  }
})

it('restages a missing verified app without installing on the old authorization', async () => {
  const prepare = vi.fn(async () => {})
  const admit = vi.fn(async () => null as string | null)
  const { service, install, dispose } = await fixture(prepare, admit)

  try {
    expect(await service.start()).toBe(true)
    await service.checkNow()
    await vi.waitFor(() => expect(service.state().status).toBe('downloaded'))
    admit.mockResolvedValueOnce('stage-lost')
    expect(await service.restart('1.1.0')).toBe(false)
    await vi.waitFor(() => {
      expect(prepare).toHaveBeenCalledTimes(2)
      expect(service.state().status).toBe('downloaded')
    })
    expect(install).not.toHaveBeenCalled()
    expect(await service.restart('1.1.0')).toBe(true)
    expect(install).toHaveBeenCalledOnce()
  } finally {
    await dispose()
  }
})

it('forces disableDifferentialDownload=true and reclaims stale legacy update.zip', async () => {
  const cacheDir = await mkdtemp(path.join(tmpdir(), 'atum-cache-'))
  const staleZip = path.join(cacheDir, 'update.zip')
  const pendingZip = path.join(cacheDir, 'pending', 'Atum-1.1.0.zip')

  await mkdir(path.dirname(pendingZip), { recursive: true })
  await writeFile(staleZip, 'stale-757mb-copy')
  await writeFile(pendingZip, 'cached-zip')

  const { service, logs, dispose } = await fixture(async () => {}, undefined, {
    cacheDir,
    downloadedFile: pendingZip,
    emitHttpProgress: null
  })

  try {
    expect(await service.start()).toBe(true)
    expect(mockControl.lastUpdater?.disableDifferentialDownload).toBe(true)
    await service.checkNow()
    await vi.waitFor(() => expect(service.state().status).toBe('downloaded'))
    expect(mockControl.lastUpdater?.disableDifferentialDownload).toBe(true)
    await expect(stat(staleZip)).rejects.toThrow()
    expect(logs.some(line => line.includes('reclaimed stale differential cache'))).toBe(true)
  } finally {
    await dispose()
    await rm(cacheDir, { recursive: true, force: true })
  }
})

it('transitions cached ZIP downloads immediately to 100% / preparing and clamps raw HTTP progress to 99%', async () => {
  let finish!: () => void
  const prepare = vi.fn(() => new Promise<void>(resolve => {finish = resolve}))
  const { service, dispose } = await fixture(prepare, undefined, { emitHttpProgress: null })

  try {
    expect(await service.start()).toBe(true)
    await service.checkNow()
    await vi.waitFor(() => expect(prepare).toHaveBeenCalledOnce())
    expect(service.state().status).toBe('downloading')
    expect(service.state().downloadPercent).toBe(100)
    expect(service.status().state).toBe('preparing')
    finish()
    await vi.waitFor(() => expect(service.state().status).toBe('downloaded'))
  } finally {
    finish?.()
    await dispose()
  }

  // Raw HTTP download-progress events at 100% prior to updateDownloaded stay clamped at 99%.
  const observedPercents: Array<number | null> = []
  let finishSecond!: () => void
  const second = await fixture(() => new Promise<void>(resolve => {finishSecond = resolve}), undefined, { emitHttpProgress: 100 })
  try {
    expect(await second.service.start()).toBe(true)
    await second.service.checkNow()
    await vi.waitFor(() => {
      observedPercents.push(second.service.state().downloadPercent)
      expect(second.service.state().downloadPercent).toBe(100)
    })
    // Before updateDownloaded emitted synthetic 100%, raw HTTP 100 was clamped to 99.
    expect(second.logs.some(line => line.includes('download progress') && line.includes('percent=99'))).toBe(true)
    finishSecond()
    await vi.waitFor(() => expect(second.service.state().status).toBe('downloaded'))
  } finally {
    finishSecond?.()
    await second.dispose()
  }
})

it('purges pending cache on corrupt archive failures, preserves it on disk/identity errors, and forwards structured error logs', async () => {
  expect(isCorruptArchiveError(new Error('unzip failed (exit 9): End-of-central-directory signature not found'))).toBe(true)
  expect(isCorruptArchiveError(new Error('Archive must contain exactly one app'))).toBe(true)
  expect(isCorruptArchiveError(new Error('Staged swap ineligible: disk'))).toBe(false)
  expect(isCorruptArchiveError(new Error('Staged app is not notarized'))).toBe(false)
  expect(isCorruptArchiveError(new Error('Command failed: /usr/bin/ditto: No space left on device'))).toBe(false)

  const corruptCache = await mkdtemp(path.join(tmpdir(), 'atum-corrupt-'))
  const corruptPending = path.join(corruptCache, 'pending')
  const corruptZip = path.join(corruptPending, 'Atum-1.1.0.zip')
  await mkdir(corruptPending, { recursive: true })
  await writeFile(corruptZip, 'corrupt-bytes')
  await writeFile(path.join(corruptPending, 'update-info.json'), '{"fileName":"Atum-1.1.0.zip"}')

  const corrupt = await fixture(
    async () => {throw new Error('unzip failed (exit 9): End-of-central-directory signature not found')},
    undefined,
    { cacheDir: corruptCache, downloadedFile: corruptZip, emitHttpProgress: null }
  )

  try {
    expect(await corrupt.service.start()).toBe(true)
    await corrupt.service.checkNow()
    await vi.waitFor(() => expect(corrupt.service.state().errorContext).toBe('download'))
    expect(await readdir(corruptPending).catch(() => [])).toEqual([])
    expect(corrupt.logs.some(line => line.includes('purged corrupt pending update cache'))).toBe(true)
    expect(corrupt.logs.some(line =>
      line.includes('[desktop-updater] [error]') &&
      line.includes('errorTag=ElectronUpdaterDownloadUpdateError') &&
      line.includes('cause=') &&
      line.includes('End-of-central-directory') &&
      line.includes('channel=latest')
    )).toBe(true)
  } finally {
    await corrupt.dispose()
    await rm(corruptCache, { recursive: true, force: true })
  }

  // Non-archive error (e.g. disk/notarization) must NOT purge the valid cached ZIP.
  const keptCache = await mkdtemp(path.join(tmpdir(), 'atum-kept-'))
  const keptPending = path.join(keptCache, 'pending')
  const keptZip = path.join(keptPending, 'Atum-1.1.0.zip')
  await mkdir(keptPending, { recursive: true })
  await writeFile(keptZip, 'valid-zip-bytes')

  const kept = await fixture(
    async () => {throw new Error('Staged swap ineligible: disk')},
    undefined,
    { cacheDir: keptCache, downloadedFile: keptZip, emitHttpProgress: null }
  )

  try {
    expect(await kept.service.start()).toBe(true)
    await kept.service.checkNow()
    await vi.waitFor(() => expect(kept.service.state().errorContext).toBe('download'))
    expect(await readdir(keptPending)).toContain('Atum-1.1.0.zip')
  } finally {
    await kept.dispose()
    await rm(keptCache, { recursive: true, force: true })
  }
})

it('sanitizes structured observability fields and keeps workDesktopUpdateHandler deadline above 4 minutes', async () => {
  const formatted = formatObservabilityLine('desktop-updater', 'error', 'download failed\nnext line', {
    cause: 'GET https://secret.example/token?a=1 Bearer abc123',
    errorTag: 'ElectronUpdaterDownloadUpdateError',
    channel: 'latest'
  })

  expect(formatted).toContain('[desktop-updater] [error] download failed next line')
  expect(formatted).toContain('[redacted URL]')
  expect(formatted).toContain('[redacted credential]')
  expect(formatted).toContain('errorTag=ElectronUpdaterDownloadUpdateError')
  expect(formatted).not.toContain('secret.example')
  expect(formatted).not.toContain('abc123')

  const timeoutSpy = vi.spyOn(AbortSignal, 'timeout')
  try {
    const reports: unknown[] = []
    const controller = new AbortController()
    const handler = workDesktopUpdateHandler({
      state: () => ({
        enabled: true, status: 'downloading', channel: 'latest', currentVersion: '1.0.0',
        hostArch: 'arm64', appArch: 'arm64', runningUnderArm64Translation: false,
        availableVersion: '1.1.0', downloadedVersion: null, releaseNotes: [], omittedReleaseCount: 0,
        downloadPercent: 50, checkedAt: null, message: null, errorContext: null, canRetry: false
      }),
      checkNow: async () => true,
      download: async () => true,
      setChannel: async () => true,
      restart: async () => true
    })

    handler(
      { type: 'requestDesktopUpdate', requestId: 'req-1' },
      { current: () => true, signal: controller.signal, report: payload => {reports.push(payload)} }
    )
    expect(timeoutSpy).toHaveBeenCalledWith(8 * 60_000)
    controller.abort()
    expect(reports.length).toBeGreaterThanOrEqual(1)
  } finally {
    timeoutSpy.mockRestore()
  }
})
