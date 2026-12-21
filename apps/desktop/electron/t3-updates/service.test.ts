import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import * as Effect from 'effect/Effect'
import { expect, it, vi } from 'vitest'

import { confirmHealthyStart } from '../atum-staged-swap/cleanup'
import { recoverStagedSwap } from '../atum-staged-swap/recovery'
import { admitRestart, RESTART_REFUSAL } from '../atum-staged-swap/restart-refusal'
import {
  clearMarkers,
  legacyStageRoot,
  markShown,
  readInstallFailure,
  recordInstallFailure,
  stageRoot,
  writeJournal
} from '../atum-staged-swap/store'
import { MatrixDesktopServices } from '../matrix/desktop-services'

import { isCorruptArchiveError } from './mac'
import { createAtumUpdates } from './service'
import { DesktopObservability, formatObservabilityLine } from './services'
import { workDesktopUpdateHandler } from './work-handoff'

interface MockDownloadBehavior {
  beforeGetChannel?: () => Promise<void>
  sha512?: string
  emitHttpProgress?: number | null
  downloadedFile?: string
  cacheDir?: string
  throwOnConstruct?: Error
  offeredVersion?: string
  currentVersion?: string
  stageRoot?: string
  legacyStageRoot?: string
  handoffDirectory?: string
  onSelfHealReady?: () => void
  onChanged?: (state: ReturnType<ReturnType<typeof createAtumUpdates>['state']>, status: ReturnType<ReturnType<typeof createAtumUpdates>['status']>) => void
  downloadUpdateImpl?: (updater: EventEmitter) => Promise<void>
}

const mockControl = vi.hoisted(() => ({
  checks: 0,
  downloads: 0,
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
      if (mockControl.behavior.throwOnConstruct) {
        throw mockControl.behavior.throwOnConstruct
      }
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
      const version = mockControl.behavior.offeredVersion ?? '1.1.0'
      this.emit('update-available', { version, releaseNotes: 'Update notes' })
    }
    async downloadUpdate() {
      mockControl.downloads++
      if (mockControl.behavior.downloadUpdateImpl) {
        await mockControl.behavior.downloadUpdateImpl(this)

        return
      }
      if (mockControl.behavior.emitHttpProgress !== null && mockControl.behavior.emitHttpProgress !== undefined) {
        this.emit('download-progress', { percent: mockControl.behavior.emitHttpProgress })
      }
      const version = mockControl.behavior.offeredVersion ?? '1.1.0'
      const prepare = Reflect.get(this, 'updateDownloaded') as (zip: object, event: object) => Promise<void>
      await prepare({ info: { sha512: mockControl.behavior.sha512 } }, { version, downloadedFile: mockControl.behavior.downloadedFile ?? '/tmp/update.zip' })
    }
  }
}))

async function fixture(
  prepare: (zip?: string, version?: string) => Promise<void>,
  admit = vi.fn(async () => null as string | null),
  behavior: MockDownloadBehavior = {}
) {
  const directory = await mkdtemp(path.join(tmpdir(), 'atum-updater-'))
  mockControl.behavior = {
    emitHttpProgress: 99,
    downloadedFile: '/tmp/update.zip',
    cacheDir: undefined,
    throwOnConstruct: undefined,
    ...behavior
  }
  const install = vi.fn(async () => {})
  const logs: string[] = []
  let channel: 'latest' | 'beta' = 'latest'
  const service = createAtumUpdates({
    version: behavior.currentVersion ?? '1.0.0', packaged: true, supported: true, feedUrl: 'https://updates.example/',
    resources: directory, userData: directory, currentChannel: 'latest',
    stageRoot: behavior.stageRoot,
    legacyStageRoot: behavior.legacyStageRoot,
    handoffDirectory: behavior.handoffDirectory,
    onSelfHealReady: behavior.onSelfHealReady,
    settings: {
      migrate: async () => ({ applied: null, channel }),
      getChannel: async () => {
        await behavior.beforeGetChannel?.()
        return channel
      },
      setChannel: async value => {channel = value}
    },
    native: { stage: { prepare }, install },
    admit,
    changed: () => behavior.onChanged?.(service.state(), service.status()),
    log: line => logs.push(line),
    platform: 'darwin'
  })
  const dispose = async () => {
    await service.stop()
    await rm(directory, { recursive: true, force: true })
  }

  return { service, install, logs, directory, dispose }
}

it('holds early Settings requests until configuration completes and drops them on quit', async () => {
  for (const quit of [false, true]) {
    let resume!: () => void
    const gate = new Promise<void>(resolve => {resume = resolve})
    const beforeGetChannel = vi.fn(() => gate)
    const { service, dispose } = await fixture(async () => {}, undefined, { beforeGetChannel })
    try {
      const started = service.start()
      await vi.waitFor(() => expect(beforeGetChannel).toHaveBeenCalled())
      const check = service.checkNow()
      const stopping = quit ? service.stop() : undefined
      resume()
      expect(await started).toBe(!quit)
      expect(await check).toBe(!quit)
      await stopping
    } finally {
      resume()
      await dispose()
    }
  }
})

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

it('transparently self-heals a missing staged bundle via fresh re-download when no local zip exists and completes Restart with a fresh authorization', async () => {
  const prepare = vi.fn(async () => {})
  const admit = vi.fn(async () => null as string | null)
  const onSelfHealReady = vi.fn()
  const observedStates: string[] = []
  const { service, install, dispose } = await fixture(prepare, admit, {
    onSelfHealReady,
    onChanged: (_state, status) => {observedStates.push(status.state)}
  })

  try {
    expect(await service.start()).toBe(true)
    await service.checkNow()
    await vi.waitFor(() => expect(service.state().status).toBe('downloaded'))

    observedStates.length = 0
    admit.mockResolvedValueOnce('stage-missing')
    const downloadsBefore = mockControl.downloads

    expect(await service.restart('1.1.0')).toBe(true)
    expect(prepare).toHaveBeenCalledTimes(2)
    expect(mockControl.downloads).toBe(downloadsBefore + 1)
    expect(onSelfHealReady).toHaveBeenCalledOnce()
    // Must obtain a fresh authorization after re-staging before installing.
    expect(admit).toHaveBeenCalledTimes(2)
    expect(install).toHaveBeenCalledOnce()
    expect(observedStates).not.toContain('error')
    expect(observedStates).toContain('preparing')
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
      expect(finishSecond).toBeTypeOf('function')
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
  expect(isCorruptArchiveError(new Error('Staged swap ineligible: disk (needs 5.1 GB free)'))).toBe(false)
  expect(isCorruptArchiveError(new Error('Staged app is not notarized'))).toBe(false)
  expect(isCorruptArchiveError(new Error('Command failed: /usr/bin/ditto: No space left on device'))).toBe(false)

  const corruptCache = await mkdtemp(path.join(tmpdir(), 'atum-corrupt-'))
  const corruptPending = path.join(corruptCache, 'pending')
  const corruptZip = path.join(corruptPending, 'Atum-1.1.0.zip')
  const unrelatedFile = path.join(corruptPending, 'unrelated.txt')
  await mkdir(corruptPending, { recursive: true })
  await writeFile(corruptZip, 'corrupt-bytes')
  await writeFile(path.join(corruptPending, 'update-info.json'), '{"fileName":"Atum-1.1.0.zip"}')
  await writeFile(unrelatedFile, 'keep-me')

  const corrupt = await fixture(
    async () => {throw new Error('unzip failed (exit 9): End-of-central-directory signature not found')},
    undefined,
    { cacheDir: corruptCache, downloadedFile: corruptZip, emitHttpProgress: null }
  )

  try {
    expect(await corrupt.service.start()).toBe(true)
    await corrupt.service.checkNow()
    await vi.waitFor(() => expect(corrupt.service.state().errorContext).toBe('download'))
    // Only the corrupt ZIP and update-info.json are removed; unrelated files stay intact and helper.clear() is never called.
    expect(await readdir(corruptPending)).toEqual(['unrelated.txt'])
    expect(await readFile(unrelatedFile, 'utf8')).toBe('keep-me')
    expect(mockControl.lastUpdater?.downloadedUpdateHelper?.clear).not.toHaveBeenCalled()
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

it('refuses to follow symlinks during corrupt-cache cleanup and stale differential cache reclamation', async () => {
  // Case 1: pending/ itself is a symlink pointing outside cacheDir.
  const outside1 = await mkdtemp(path.join(tmpdir(), 'atum-outside-dir-'))
  const cache1 = await mkdtemp(path.join(tmpdir(), 'atum-symlink-pending-'))
  const outsideZip = path.join(outside1, 'Atum-1.1.0.zip')
  const outsideInfo = path.join(outside1, 'update-info.json')
  const outsideVictim = path.join(outside1, 'victim.txt')
  await writeFile(outsideZip, 'outside-zip')
  await writeFile(outsideInfo, '{}')
  await writeFile(outsideVictim, 'do-not-delete')
  await symlink(outside1, path.join(cache1, 'pending'))

  const run1 = await fixture(
    async () => {throw new Error('unzip failed (exit 9): End-of-central-directory signature not found')},
    undefined,
    { cacheDir: cache1, downloadedFile: path.join(cache1, 'pending', 'Atum-1.1.0.zip'), emitHttpProgress: null }
  )

  try {
    expect(await run1.service.start()).toBe(true)
    await run1.service.checkNow()
    await vi.waitFor(() => expect(run1.service.state().errorContext).toBe('download'))
    expect(await readFile(outsideZip, 'utf8')).toBe('outside-zip')
    expect(await readFile(outsideInfo, 'utf8')).toBe('{}')
    expect(await readFile(outsideVictim, 'utf8')).toBe('do-not-delete')
    expect(mockControl.lastUpdater?.downloadedUpdateHelper?.clear).not.toHaveBeenCalled()
  } finally {
    await run1.dispose()
    await rm(cache1, { recursive: true, force: true })
    await rm(outside1, { recursive: true, force: true })
  }

  // Case 2: downloadedFile, update-info.json, and stale update.zip are symlinks pointing outside cacheDir.
  const outside2 = await mkdtemp(path.join(tmpdir(), 'atum-outside-files-'))
  const cache2 = await mkdtemp(path.join(tmpdir(), 'atum-symlink-files-'))
  const pending2 = path.join(cache2, 'pending')
  const outsideArchiveTarget = path.join(outside2, 'real.zip')
  const outsideInfoTarget = path.join(outside2, 'real-info.json')
  const outsideStaleTarget = path.join(outside2, 'real-stale.zip')
  await mkdir(pending2, { recursive: true })
  await writeFile(outsideArchiveTarget, 'outside-archive')
  await writeFile(outsideInfoTarget, 'outside-info')
  await writeFile(outsideStaleTarget, 'outside-stale')
  await symlink(outsideArchiveTarget, path.join(pending2, 'Atum-1.1.0.zip'))
  await symlink(outsideInfoTarget, path.join(pending2, 'update-info.json'))
  await symlink(outsideStaleTarget, path.join(cache2, 'update.zip'))

  const run2 = await fixture(
    async () => {throw new Error('unzip failed (exit 9): End-of-central-directory signature not found')},
    undefined,
    { cacheDir: cache2, downloadedFile: path.join(pending2, 'Atum-1.1.0.zip'), emitHttpProgress: null }
  )

  try {
    expect(await run2.service.start()).toBe(true)
    await run2.service.checkNow()
    await vi.waitFor(() => expect(run2.service.state().errorContext).toBe('download'))
    expect(await readFile(outsideArchiveTarget, 'utf8')).toBe('outside-archive')
    expect(await readFile(outsideInfoTarget, 'utf8')).toBe('outside-info')
    expect(await readFile(outsideStaleTarget, 'utf8')).toBe('outside-stale')
  } finally {
    await run2.dispose()
    await rm(cache2, { recursive: true, force: true })
    await rm(outside2, { recursive: true, force: true })
  }
})

it('sanitizes structured observability fields, redacts sensitive field keys, unregisters sink on setup failure, and keeps workDesktopUpdateHandler deadline above 4 minutes', async () => {
  const formatted = formatObservabilityLine('desktop-updater', 'error', 'download failed\nnext line', {
    cause: 'GET https://secret.example/token?a=1 Bearer abc123',
    token: 'super-secret-token-value',
    api_key: 'live-api-key-123',
    nested: { session: 'sess-999', safe: 'ok' },
    errorTag: 'ElectronUpdaterDownloadUpdateError',
    channel: 'latest'
  })

  expect(formatted).toContain('[desktop-updater] [error] download failed next line')
  expect(formatted).toContain('[redacted URL]')
  expect(formatted).toContain('[redacted credential]')
  expect(formatted).toContain('token=[redacted]')
  expect(formatted).toContain('api_key=[redacted]')
  expect(formatted).toContain('"session":"[redacted]"')
  expect(formatted).toContain('"safe":"ok"')
  expect(formatted).toContain('errorTag=ElectronUpdaterDownloadUpdateError')
  expect(formatted).not.toContain('secret.example')
  expect(formatted).not.toContain('abc123')
  expect(formatted).not.toContain('super-secret-token-value')
  expect(formatted).not.toContain('live-api-key-123')
  expect(formatted).not.toContain('sess-999')

  // If startup throws before the service is created, the observability log sink must be unregistered.
  const failed = await fixture(async () => {}, undefined, { throwOnConstruct: new Error('updater boom') })
  try {
    expect(await failed.service.start()).toBe(false)
    const countAfterFailure = failed.logs.length
    const logger = DesktopObservability.makeComponentLogger('desktop-updater')
    Effect.runSync(logger.logInfo('post-failure probe'))
    expect(failed.logs.length).toBe(countAfterFailure)
  } finally {
    await failed.dispose()
  }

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

it('breaks restart loops after a failed install, surfaces actionable error state, allows explicit manual retry, and auto-recovers for newer versions', async () => {
  const stageDir = await mkdtemp(path.join(tmpdir(), 'atum-breaker-'))
  recordInstallFailure(stageDir, '1.0.0', '1.1.0', 'Old bundle processes still running: AtumDriveEngine (pid=42 ppid=1)')

  const prepare = vi.fn(async () => {})
  const first = await fixture(prepare, undefined, { stageRoot: stageDir, offeredVersion: '1.1.0' })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })

  try {
    expect(await first.service.start()).toBe(true)
    // Immediately surfaces install failure state on startup.
    expect(first.service.status()).toMatchObject({
      state: 'error',
      version: '1.1.0',
      error: { stage: 'install', code: 'failed' }
    })
    expect(first.service.state()).toMatchObject({
      status: 'error',
      errorContext: 'install',
      canRetry: true
    })

    // Background startup check offers 1.1.0, which MUST NOT auto-download or auto-prepare.
    await vi.advanceTimersByTimeAsync(15_000)
    await Promise.resolve()
    await Promise.resolve()
    expect(prepare).not.toHaveBeenCalled()
    expect(first.logs.some(line => line.includes('auto-download paused for 1.1.0'))).toBe(true)

    // Explicit manual retry (clicking "Try again") clears the auto-download block and prepares 1.1.0.
    vi.useRealTimers()
    expect(await first.service.checkNow()).toBe(true)
    await vi.waitFor(() => {
      expect(prepare).toHaveBeenCalledOnce()
      expect(first.service.state().status).toBe('downloaded')
    })
  } finally {
    vi.useRealTimers()
    await first.dispose()
  }

  // Repeated failure (>=2 attempts) escalates Settings recovery to manual_download.
  recordInstallFailure(stageDir, '1.0.0', '1.1.0', 'Second install failure')
  const second = await fixture(vi.fn(async () => {}), undefined, { stageRoot: stageDir, offeredVersion: '1.1.0' })
  try {
    expect(await second.service.start()).toBe(true)
    expect(second.service.status().error?.recovery).toBe('manual_download')
  } finally {
    await second.dispose()
  }

  // A newer release (1.2.0) is NOT blocked by 1.1.0's circuit breaker.
  const prepareNewer = vi.fn(async () => {})
  const newer = await fixture(prepareNewer, undefined, { stageRoot: stageDir, offeredVersion: '1.2.0' })
  try {
    expect(await newer.service.start()).toBe(true)
    expect(await newer.service.checkNow()).toBe(true)
    await vi.waitFor(() => {
      expect(prepareNewer).toHaveBeenCalledOnce()
      expect(newer.service.state().downloadedVersion).toBe('1.2.0')
    })
  } finally {
    await newer.dispose()
  }

  // Running on the updated version (1.1.0) BEFORE health confirmation must NOT clear install-failure.json.
  const unconfirmed = await fixture(vi.fn(async () => {}), undefined, {
    stageRoot: stageDir,
    currentVersion: '1.1.0',
    offeredVersion: '1.2.0'
  })
  try {
    expect(await unconfirmed.service.start()).toBe(true)
    expect(readInstallFailure(stageDir)).toMatchObject({ fromVersion: '1.0.0', toVersion: '1.1.0', attempts: 2 })
  } finally {
    await unconfirmed.dispose()
  }

  // Once the updated version (1.1.0) has a confirmed healthy launch (`shown` marker, no pending journal),
  // the stale install-failure record is cleared.
  const confirmedHandoff = path.join(stageDir, 'confirmed-handoff')
  markShown(confirmedHandoff)
  const updated = await fixture(vi.fn(async () => {}), undefined, {
    stageRoot: stageDir,
    handoffDirectory: confirmedHandoff,
    currentVersion: '1.1.0',
    offeredVersion: '1.2.0'
  })
  try {
    expect(await updated.service.start()).toBe(true)
    expect(readInstallFailure(stageDir)).toBeNull()
  } finally {
    await updated.dispose()
    await rm(stageDir, { recursive: true, force: true })
  }
})

it('Later stops an install without an install error, at admission or at the final write check (Sol R2 P2)', async () => {
  const admit = vi.fn(async () => null as string | null)
  const { service, install, dispose } = await fixture(vi.fn(async () => {}), admit)

  try {
    expect(await service.start()).toBe(true)
    await service.checkNow()
    await vi.waitFor(() => expect(service.state().status).toBe('downloaded'))

    // Later during admission's wait: refused with the cancel code.
    admit.mockResolvedValueOnce('update_restart_cancelled')
    expect(await service.restart('1.1.0')).toBe(false)
    expect(service.state()).toMatchObject({ status: 'downloaded', errorContext: null, message: null })
    expect(service.status().error).toBeNull()

    // Later during the final write check, after quitAndInstall began: the updater's generic error never shows.
    install.mockRejectedValueOnce(new Error('update_restart_cancelled'))
    expect(await service.restart('1.1.0')).toBe(false)
    expect(service.state()).toMatchObject({ status: 'downloaded', errorContext: null, message: null })
    expect(service.status().error).toBeNull()

    // Any other install failure still says so.
    install.mockRejectedValueOnce(new Error('update_restart_security_timeout'))
    expect(await service.restart('1.1.0')).toBe(false)
    expect(service.state().errorContext).toBe('install')
  } finally {
    await dispose()
  }
})

it('names an unclean shutdown as the cause on the next launch, and a Retry clears it on the way back to Restart', async () => {
  const stageDir = await mkdtemp(path.join(tmpdir(), 'atum-cause-'))
  // What main.ts records when the quit before the swap was not clean (runtime-drain.ts matrixShutdownCause).
  recordInstallFailure(stageDir, '1.0.0', '1.1.0', 'update_shutdown_unclean step=work')
  const prepare = vi.fn(async () => {})
  const first = await fixture(prepare, undefined, { stageRoot: stageDir, offeredVersion: '1.1.0' })

  try {
    expect(await first.service.start()).toBe(true)
    expect(first.service.installFailureCause()).toBe('work')

    // Retry (the breaker's manual retry) re-verifies the update; once it is downloaded the window restarts to it.
    expect(await first.service.checkNow()).toBe(true)
    await vi.waitFor(() => expect(first.service.state().status).toBe('downloaded'))
    expect(first.service.installFailureCause()).toBeNull()
  } finally {
    await first.dispose()
    await rm(stageDir, { recursive: true, force: true })
  }

  // Any other install failure keeps its generic words: only a recorded shutdown step is named.
  const otherDir = await mkdtemp(path.join(tmpdir(), 'atum-cause-'))
  recordInstallFailure(otherDir, '1.0.0', '1.1.0', 'Old bundle processes still running: AtumDriveEngine (pid=42 ppid=1)')
  const second = await fixture(vi.fn(async () => {}), undefined, { stageRoot: otherDir, offeredVersion: '1.1.0' })

  try {
    expect(await second.service.start()).toBe(true)
    expect(second.service.installFailureCause()).toBeNull()
  } finally {
    await second.dispose()
    await rm(otherDir, { recursive: true, force: true })
  }
})

it('preserves install-failure attempts across unconfirmed replacement startups so two consecutive rollbacks escalate to manual_download', async () => {
  const home = await realpath(await mkdtemp(path.join(tmpdir(), 'atum-rollback-escalation-')))
  const id = 'com.atum.matrix-candidate'
  const root = stageRoot(home, id)
  const target = path.join(home, 'Applications', 'Atum.app')
  const backup = path.join(root, 'previous.app')
  const handoffDirectory = path.join(home, 'userdata', 'update-handoff')

  const stageSwap = async (attemptDir: string) => {
    const next = path.join(root, attemptDir, 'Atum.app')
    await rm(target, { recursive: true, force: true })
    await rm(backup, { recursive: true, force: true })
    await mkdir(path.dirname(target), { recursive: true })
    await mkdir(path.dirname(next), { recursive: true })
    await mkdir(target, { recursive: true })
    await mkdir(backup, { recursive: true })
    await writeFile(path.join(target, 'version.txt'), '1.1.0')
    await writeFile(path.join(backup, 'version.txt'), '1.0.0')
    clearMarkers(handoffDirectory)
    writeJournal(root, {
      v: 2,
      target,
      backup,
      next,
      fromVersion: '1.0.0',
      toVersion: '1.1.0',
      relaunch: true
    })
  }

  const runRollback = () => recoverStagedSwap({
    home,
    id,
    bundle: backup,
    handoffDirectory,
    exit: () => {},
    log: () => {},
    open: async () => {},
    verify: async () => {},
    terminate: async () => {}
  })

  try {
    // Attempt 1: A (1.0.0) -> B (1.1.0) swaps, B starts updater, then crashes before health confirmation -> rollback #1.
    await stageSwap('update-aaa111')
    const replacement1 = await fixture(vi.fn(async () => {}), undefined, {
      stageRoot: root,
      handoffDirectory,
      currentVersion: '1.1.0',
      offeredVersion: '1.1.0'
    })
    try {
      expect(await replacement1.service.start()).toBe(true)
    } finally {
      await replacement1.dispose()
    }
    expect(await runRollback()).toBe(true)
    expect(readInstallFailure(root)).toMatchObject({ fromVersion: '1.0.0', toVersion: '1.1.0', attempts: 1 })

    // Restored A (1.0.0) starts and confirms healthy: MUST preserve attempts=1 and offer Try again (no manual_download yet).
    clearTimeout(confirmHealthyStart({
      home,
      id,
      bundle: target,
      handoffDirectory,
      version: '1.0.0',
      log: () => {}
    }) ?? undefined)
    expect(readInstallFailure(root)).toMatchObject({ fromVersion: '1.0.0', toVersion: '1.1.0', attempts: 1 })
    const restored1 = await fixture(vi.fn(async () => {}), undefined, {
      stageRoot: root,
      handoffDirectory,
      currentVersion: '1.0.0',
      offeredVersion: '1.1.0'
    })
    try {
      expect(await restored1.service.start()).toBe(true)
      expect(restored1.service.status().error).toMatchObject({ stage: 'install', code: 'failed' })
      expect(restored1.service.status().error?.recovery).toBeUndefined()
    } finally {
      await restored1.dispose()
    }

    // Attempt 2: User retries A -> B (1.1.0). B runs service.start() BEFORE confirmHealthyStart() and then crashes -> rollback #2.
    await stageSwap('update-bbb222')
    const replacement2 = await fixture(vi.fn(async () => {}), undefined, {
      stageRoot: root,
      handoffDirectory,
      currentVersion: '1.1.0',
      offeredVersion: '1.1.0'
    })
    try {
      expect(await replacement2.service.start()).toBe(true)
      // Critical P1-2 invariant: B's updater startup MUST NOT clear install-failure.json while B is unconfirmed.
      expect(readInstallFailure(root)).toMatchObject({ fromVersion: '1.0.0', toVersion: '1.1.0', attempts: 1 })
      // B itself must not show A's install-failure banner while booting.
      expect(replacement2.service.status().state).not.toBe('error')
    } finally {
      await replacement2.dispose()
    }

    expect(await runRollback()).toBe(true)
    // Second rollback increments the preserved attempts=1 record to attempts=2.
    expect(readInstallFailure(root)).toMatchObject({ fromVersion: '1.0.0', toVersion: '1.1.0', attempts: 2 })

    // Restored A (1.0.0) now escalates recovery to manual_download ("Download Atum") and preserves it across healthy start.
    clearTimeout(confirmHealthyStart({
      home,
      id,
      bundle: target,
      handoffDirectory,
      version: '1.0.0',
      log: () => {}
    }) ?? undefined)
    const restored2 = await fixture(vi.fn(async () => {}), undefined, {
      stageRoot: root,
      handoffDirectory,
      currentVersion: '1.0.0',
      offeredVersion: '1.1.0'
    })
    try {
      expect(await restored2.service.start()).toBe(true)
      expect(restored2.service.status().error?.recovery).toBe('manual_download')
    } finally {
      await restored2.dispose()
    }

    // Once B (1.1.0) finally completes a healthy start, confirmHealthyStart clears install-failure.json.
    await stageSwap('update-ccc333')
    clearTimeout(confirmHealthyStart({
      home,
      id,
      bundle: target,
      handoffDirectory,
      version: '1.1.0',
      log: () => {}
    }) ?? undefined)
    expect(readInstallFailure(root)).toBeNull()
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

it('classifies staged-swap disk-space failures into code=disk_space with requiredBytes, surfaces status=error, and retries cleanly once space is freed', async () => {
  let failDisk = true
  const prepare = vi.fn(async () => {
    if (failDisk) {
      throw Object.assign(new Error('Staged swap ineligible: disk (needs 5.1 GB free)'), { requiredBytes: 5_080_000_000 })
    }
  })
  const { service, dispose } = await fixture(prepare)

  try {
    expect(await service.start()).toBe(true)
    await service.checkNow()
    await vi.waitFor(() => expect(service.state().errorContext).toBe('download'))

    expect(service.state().message).toContain('Staged swap ineligible: disk (needs 5.1 GB free)')
    expect(service.status()).toMatchObject({
      state: 'error',
      version: '1.1.0',
      error: {
        stage: 'download',
        code: 'disk_space',
        requiredBytes: 5_100_000_000
      }
    })

    // Once space is freed, retrying via Settings' checkNow() re-runs staging and reaches downloaded.
    failDisk = false
    expect(await service.checkNow()).toBe(true)
    await vi.waitFor(() => expect(service.state().status).toBe('downloaded'))
    expect(service.status()).toMatchObject({ state: 'downloaded', error: null })
    expect(prepare).toHaveBeenCalledTimes(2)
  } finally {
    await dispose()
  }

  // Fallback disk-space errors without a GB figure (bare staged-swap disk, ENOSPC) still classify as disk_space.
  for (const [errorFactory, expectedBytes] of [
    [() => new Error('Staged swap ineligible: disk'), undefined],
    [() => new Error('Insufficient free space: needs 5.4 GB free'), 5_400_000_000],
    [() => Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' }), undefined]
  ] as const) {
    const run = await fixture(async () => {throw errorFactory()})

    try {
      expect(await run.service.start()).toBe(true)
      await run.service.checkNow()
      await vi.waitFor(() => expect(run.service.state().errorContext).toBe('download'))
      expect(run.service.status().state).toBe('error')
      expect(run.service.status().error?.code).toBe('disk_space')
      expect(run.service.status().error?.requiredBytes).toBe(expectedBytes)
    } finally {
      await run.dispose()
    }
  }
})

it('self-heals Restart directly from local pending/*.zip with zero network download when staged dir vanished', async () => {
  const cacheDir = await mkdtemp(path.join(tmpdir(), 'atum-self-heal-local-'))
  const pendingZip = path.join(cacheDir, 'pending', 'Atum-1.1.0.zip')

  await mkdir(path.dirname(pendingZip), { recursive: true })
  await writeFile(pendingZip, 'verified-local-zip')

  const prepare = vi.fn(async () => {})
  const admit = vi.fn(async () => null as string | null)
  const onSelfHealReady = vi.fn()
  const observedStatuses: string[] = []
  const { service, install, dispose } = await fixture(prepare, admit, {
    cacheDir,
    downloadedFile: pendingZip,
    onSelfHealReady,
    onChanged: (_state, status) => {observedStatuses.push(status.state)}
  })

  try {
    expect(await service.start()).toBe(true)
    await service.checkNow()
    await vi.waitFor(() => expect(service.state().status).toBe('downloaded'))

    const checksBefore = mockControl.checks
    const downloadsBefore = mockControl.downloads

    observedStatuses.length = 0
    admit.mockResolvedValueOnce('stage-missing')

    expect(await service.restart('1.1.0')).toBe(true)
    // Re-staged from local zip without any fresh network download!
    expect(mockControl.downloads).toBe(downloadsBefore)
    // Only the initial installPrepared pre-check ran; local re-stage + final auto-restart skipped network checks.
    expect(mockControl.checks).toBe(checksBefore + 1)
    expect(prepare).toHaveBeenCalledTimes(2)
    expect(prepare).toHaveBeenLastCalledWith(pendingZip, '1.1.0')
    expect(onSelfHealReady).toHaveBeenCalledOnce()
    expect(admit).toHaveBeenCalledTimes(2)
    expect(install).toHaveBeenCalledOnce()
    expect(observedStatuses).toContain('preparing')
    expect(observedStatuses).not.toContain('error')
    expect(observedStatuses).not.toContain('downloading')
  } finally {
    await dispose()
    await rm(cacheDir, { recursive: true, force: true })
  }
})

it.each(['redirect', 'digest'] as const)('revalidates the original pending path and digest during recovery (%s)', async kind => {
  const cacheDir = await mkdtemp(path.join(tmpdir(), 'atum-recheck-'))
  const pending = path.join(cacheDir, 'pending')
  const file = path.join(pending, 'Atum.zip')

  await mkdir(pending)
  await writeFile(file, 'original')
  const prepare = vi.fn(async () => {})
  const admit = vi.fn(async () => null as string | null)
  const { service, install, dispose } = await fixture(prepare, admit, {
    cacheDir, downloadedFile: file, sha512: createHash('sha512').update('original').digest('base64')
  })

  try {
    await service.start()
    await service.checkNow()
    await vi.waitFor(() => expect(service.state().status).toBe('downloaded'))
    const before = mockControl.downloads

    admit.mockResolvedValueOnce('stage-missing')
    if (kind === 'redirect') {
      const other = path.join(cacheDir, 'other')

      await rename(pending, other)
      await symlink(other, pending)
      expect(await service.restart()).toBe(false)
      expect(prepare).toHaveBeenCalledOnce()
      expect(mockControl.downloads).toBe(before)
      expect(install).not.toHaveBeenCalled()
      expect(await readFile(file, 'utf8')).toBe('original')
    } else {
      await writeFile(file, 'stale')
      mockControl.behavior.downloadUpdateImpl = async updater => {
        await expect(stat(file)).rejects.toMatchObject({ code: 'ENOENT' })
        await writeFile(file, 'original')
        await Reflect.get(updater, 'updateDownloaded')({}, { version: '1.1.0', downloadedFile: file })
      }
      expect(await service.restart()).toBe(true)
      expect(mockControl.downloads).toBe(before + 1)
      expect(prepare).toHaveBeenCalledTimes(2)
      expect(install).toHaveBeenCalledOnce()
    }
  } finally {
    await dispose()
    await rm(cacheDir, { recursive: true, force: true })
  }
})

it('rejects a stale transfer before staging it and leaves an explicit retry', async () => {
  const prepare = vi.fn(async () => {})
  const admit = vi.fn(async () => null as string | null)
  const { service, install, dispose } = await fixture(prepare, admit)

  try {
    await service.start()
    await service.checkNow()
    await vi.waitFor(() => expect(service.state().status).toBe('downloaded'))
    admit.mockResolvedValueOnce('stage-missing')
    mockControl.behavior.downloadUpdateImpl = async updater => {
      await Reflect.get(updater, 'updateDownloaded')({}, { version: '1.0.5', downloadedFile: 'old.zip' })
    }
    expect(await service.restart()).toBe(false)
    expect(service.state()).toMatchObject({ errorContext: 'download', canRetry: true })
    expect(prepare).toHaveBeenCalledOnce()
    expect(install).not.toHaveBeenCalled()
  } finally {
    await dispose()
  }
})

it.skipIf(process.platform !== 'darwin').each(['healthy', 'owner', 'security'] as const)(
  'renews the deadline after three minutes without replacing the press-time binding (%s)', async outcome => {
    const userData = await mkdtemp(path.join(tmpdir(), 'atum-restart-clock-'))
    const configPath = path.join(userData, 'services.json')

    await writeFile(configPath, JSON.stringify({ schemaVersion: 1, updateFeedUrl: 'https://updates.example.com/mac/' }))
    let elapsed = 0
    const realNow = performance.now.bind(performance)
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => realNow() + elapsed)
    const install = vi.fn(async () => {})
    const restartBinding = vi.fn(() => ({ currentOwner: () => !elapsed || outcome !== 'owner', failuresBefore: 0 }))
    let admissions = 0

    mockControl.behavior = { downloadedFile: '/tmp/nonexistent-update.zip' }
    const services = new MatrixDesktopServices({
      configPath, userData, version: '1.0.0', revision: 'test', packaged: true, supported: true, resources: userData,
      currentChannel: 'latest', busy: () => false, changed: () => {}, log: () => {}, restartBinding,
      updateSettings: {
        migrate: async () => ({ applied: null, channel: 'latest' }), getChannel: async () => 'latest', setChannel: async () => {}
      },
      native: { stage: { prepare: async () => {
        if (admissions === 1) {elapsed += 180_000}
      } }, install },
      admit: async (_, attempt) => {
        admissions++
        const refusal = await admitRestart({ attempt, ...attempt.binding! }, () => ({
          gate: null, failures: elapsed && outcome === 'security' ? 1 : 0
        }))

        return refusal ?? (admissions === 1 ? 'stage-missing' : null)
      }
    })

    try {
      expect(await services.start()).toBe(true)
      await services.checkUpdates()
      await vi.waitFor(() => expect(services.status().update.state).toBe('downloaded'))
      expect(await services.restart('1.1.0')).toBe(outcome === 'healthy')
      expect(restartBinding).toHaveBeenCalledOnce()
      expect(admissions).toBe(2)
      expect(install).toHaveBeenCalledTimes(outcome === 'healthy' ? 1 : 0)
      expect(services.status().restartRefusal).toBe(outcome === 'healthy' ? null :
        outcome === 'owner' ? RESTART_REFUSAL.ownerChanged : RESTART_REFUSAL.securityFailed)
    } finally {
      clock.mockRestore()
      services.endSession(true)
      await rm(userData, { recursive: true, force: true })
    }
  }
)

it('Later during a fresh transfer keeps the verified result without restarting', async () => {
  let release!: () => void
  const admit = vi.fn(async () => null as string | null)
  const { service, install, dispose } = await fixture(async () => {}, admit)

  try {
    await service.start()
    await service.checkNow()
    await vi.waitFor(() => expect(service.state().status).toBe('downloaded'))
    admit.mockResolvedValueOnce('stage-missing')
    mockControl.behavior.downloadUpdateImpl = async updater => {
      updater.emit('download-progress', { percent: 40 })
      await new Promise<void>(resolve => {release = resolve})
      await Reflect.get(updater, 'updateDownloaded')({}, { version: '1.1.0', downloadedFile: 'fresh.zip' })
    }
    const pending = service.restart()

    await vi.waitFor(() => expect(service.status().progress).toBe(40))
    expect(service.cancelRestart()).toBe(true)
    expect(await pending).toBe(false)
    release()
    await vi.waitFor(() => expect(service.status().state).toBe('downloaded'))
    expect(admit).toHaveBeenCalledOnce()
    expect(install).not.toHaveBeenCalled()
  } finally {
    release?.()
    await dispose()
  }
})

it('Later wins while final recovery admission is outstanding', async () => {
  let release!: () => void
  const admit = vi.fn(async () => null as string | null)
  const { service, install, dispose } = await fixture(async () => {}, admit)

  try {
    await service.start()
    await service.checkNow()
    await vi.waitFor(() => expect(service.state().status).toBe('downloaded'))
    admit.mockResolvedValueOnce('stage-missing').mockImplementationOnce(() => new Promise(resolve => {
      release = () => resolve(null)
    }))
    const pending = service.restart()

    await vi.waitFor(() => expect(admit).toHaveBeenCalledTimes(2))
    expect(service.cancelRestart()).toBe(true)
    release()
    expect(await pending).toBe(false)
    expect(service.status()).toMatchObject({ state: 'downloaded', error: null })
    expect(install).not.toHaveBeenCalled()
  } finally {
    release?.()
    await dispose()
  }
})

it('falls back to 1 fresh re-download when local pending/*.zip is corrupt during self-healing Restart', async () => {
  const cacheDir = await mkdtemp(path.join(tmpdir(), 'atum-self-heal-corrupt-'))
  const pendingZip = path.join(cacheDir, 'pending', 'Atum-1.1.0.zip')

  await mkdir(path.dirname(pendingZip), { recursive: true })
  await writeFile(pendingZip, 'corrupt-zip')

  let attempt = 0
  const prepare = vi.fn(async () => {
    attempt++
    // 1st call: initial download; 2nd call: local re-stage sees corrupt archive; 3rd call: fresh download succeeds.
    if (attempt === 2) {
      throw new Error('/usr/bin/unzip failed: End-of-central-directory signature not found')
    }
  })
  const admit = vi.fn(async () => null as string | null)
  const observedStatuses: string[] = []
  const { service, install, dispose } = await fixture(prepare, admit, {
    cacheDir,
    downloadedFile: pendingZip,
    onChanged: (_state, status) => {observedStatuses.push(status.state)}
  })

  try {
    expect(await service.start()).toBe(true)
    await service.checkNow()
    await vi.waitFor(() => expect(service.state().status).toBe('downloaded'))

    const downloadsBefore = mockControl.downloads

    mockControl.behavior.downloadUpdateImpl = async updater => {
      await expect(stat(pendingZip)).rejects.toMatchObject({ code: 'ENOENT' })
      await writeFile(pendingZip, 'fresh-zip')
      await Reflect.get(updater, 'updateDownloaded')({}, { version: '1.1.0', downloadedFile: pendingZip })
    }
    observedStatuses.length = 0
    admit.mockResolvedValueOnce('stage-missing')

    expect(await service.restart('1.1.0')).toBe(true)
    expect(prepare).toHaveBeenCalledTimes(3)
    expect(mockControl.downloads).toBe(downloadsBefore + 1)
    expect(install).toHaveBeenCalledOnce()
    // Corrupt local zip was purged before re-download, and UI never flashed an error state during recovery!
    expect(observedStatuses).not.toContain('error')
  } finally {
    await dispose()
    await rm(cacheDir, { recursive: true, force: true })
  }
})

it('stops self-healing Restart cleanly with no error flash when user clicks Later (cancelRestart)', async () => {
  const cacheDir = await mkdtemp(path.join(tmpdir(), 'atum-self-heal-cancel-'))
  const pendingZip = path.join(cacheDir, 'pending', 'Atum-1.1.0.zip')

  await mkdir(path.dirname(pendingZip), { recursive: true })
  await writeFile(pendingZip, 'local-zip')

  let releaseSecondPrepare!: () => void
  let calls = 0
  const prepare = vi.fn(() => {
    calls++
    if (calls === 2) {
      return new Promise<void>(resolve => {releaseSecondPrepare = resolve})
    }

    return Promise.resolve()
  })
  const admit = vi.fn(async () => null as string | null)
  const { service, install, dispose } = await fixture(prepare, admit, {
    cacheDir,
    downloadedFile: pendingZip
  })

  try {
    expect(await service.start()).toBe(true)
    await service.checkNow()
    await vi.waitFor(() => expect(service.state().status).toBe('downloaded'))

    admit.mockResolvedValueOnce('stage-missing')
    const restarting = service.restart('1.1.0')

    await vi.waitFor(() => expect(calls).toBe(2))
    expect(service.status().state).toBe('preparing')

    // User clicks Later while local re-stage is running.
    expect(service.cancelRestart()).toBe(true)
    expect(await restarting).toBe(false)
    expect(install).not.toHaveBeenCalled()

    // Even when the background re-stage finishes, it leaves the update cleanly ready without auto-restarting or flashing error.
    releaseSecondPrepare()
    await vi.waitFor(() => expect(service.state().status).toBe('downloaded'))
    expect(service.status().error).toBeNull()
    expect(install).not.toHaveBeenCalled()
  } finally {
    releaseSecondPrepare?.()
    await dispose()
    await rm(cacheDir, { recursive: true, force: true })
  }
})

it('fails closed on real tamper (stage-tampered) and bounds recovery on ENOSPC, offline, and repeated stage-missing', async () => {
  // 1. Real tamper: never auto-restage or auto-install; surface hash_mismatch and drop downloadedVersion.
  {
    const prepare = vi.fn(async () => {})
    const admit = vi.fn(async () => null as string | null)
    const { service, install, dispose } = await fixture(prepare, admit)

    try {
      expect(await service.start()).toBe(true)
      await service.checkNow()
      await vi.waitFor(() => expect(service.state().status).toBe('downloaded'))

      admit.mockResolvedValueOnce('stage-tampered')
      expect(await service.restart('1.1.0')).toBe(false)
      expect(prepare).toHaveBeenCalledTimes(1)
      expect(install).not.toHaveBeenCalled()
      expect(service.state().downloadedVersion).toBeNull()
      expect(service.status()).toMatchObject({
        state: 'error',
        error: { stage: 'download', code: 'hash_mismatch' }
      })
    } finally {
      await dispose()
    }
  }

  // 2. ENOSPC during local re-stage: unrecoverable -> does NOT wastefully re-download; surfaces disk_space cleanly.
  {
    const cacheDir = await mkdtemp(path.join(tmpdir(), 'atum-self-heal-enospc-'))
    const pendingZip = path.join(cacheDir, 'pending', 'Atum-1.1.0.zip')

    await mkdir(path.dirname(pendingZip), { recursive: true })
    await writeFile(pendingZip, 'local-zip')

    let calls = 0
    const prepare = vi.fn(async () => {
      calls++
      if (calls === 2) {
        throw Object.assign(new Error('Staged swap ineligible: disk (needs 5.1 GB free)'), { requiredBytes: 5_100_000_000 })
      }
    })
    const admit = vi.fn(async () => null as string | null)
    const { service, install, dispose } = await fixture(prepare, admit, {
      cacheDir,
      downloadedFile: pendingZip
    })

    try {
      expect(await service.start()).toBe(true)
      await service.checkNow()
      await vi.waitFor(() => expect(service.state().status).toBe('downloaded'))

      const downloadsBefore = mockControl.downloads

      admit.mockResolvedValueOnce('stage-missing')
      expect(await service.restart('1.1.0')).toBe(false)
      expect(prepare).toHaveBeenCalledTimes(2)
      expect(mockControl.downloads).toBe(downloadsBefore)
      expect(install).not.toHaveBeenCalled()
      expect(service.status()).toMatchObject({
        state: 'error',
        error: { stage: 'download', code: 'disk_space', requiredBytes: 5_100_000_000 }
      })
    } finally {
      await dispose()
      await rm(cacheDir, { recursive: true, force: true })
    }
  }

  // 3. Offline during fresh re-download: bounded to 1 attempt, surfaces transport error cleanly.
  {
    let failNetwork = false
    const prepare = vi.fn(async () => {})
    const admit = vi.fn(async () => null as string | null)
    const { service, install, dispose } = await fixture(prepare, admit, {
      downloadUpdateImpl: async updater => {
        if (failNetwork) {
          throw new Error('net::ERR_INTERNET_DISCONNECTED')
        }
        const runPrepare = Reflect.get(updater, 'updateDownloaded') as (zip: object, event: object) => Promise<void>
        await runPrepare({}, { version: '1.1.0', downloadedFile: '/tmp/nonexistent-update.zip' })
      }
    })

    try {
      expect(await service.start()).toBe(true)
      await service.checkNow()
      await vi.waitFor(() => expect(service.state().status).toBe('downloaded'))

      failNetwork = true
      admit.mockResolvedValueOnce('stage-missing')
      expect(await service.restart('1.1.0')).toBe(false)
      expect(install).not.toHaveBeenCalled()
      expect(service.status()).toMatchObject({
        state: 'error',
        error: { stage: 'download', code: 'transport' }
      })
    } finally {
      await dispose()
    }
  }

  // 4. Repeated stage-missing even after recovery: strictly bounded to 1 recovery per Restart click (no infinite loop).
  {
    const prepare = vi.fn(async () => {})
    const admit = vi.fn(async () => 'stage-missing' as string | null)
    const { service, install, dispose } = await fixture(prepare, admit)

    try {
      expect(await service.start()).toBe(true)
      await service.checkNow()
      await vi.waitFor(() => expect(service.state().status).toBe('downloaded'))

      expect(await service.restart('1.1.0')).toBe(false)
      expect(prepare).toHaveBeenCalledTimes(2)
      expect(admit).toHaveBeenCalledTimes(2)
      expect(service.state()).toMatchObject({ status: 'available', errorContext: 'download', canRetry: true })
      expect(service.status().state).toBe('error')
      expect(install).not.toHaveBeenCalled()
    } finally {
      await dispose()
    }
  }
})

it('honors install-failure.json written in legacyStageRoot during 0.20.78 -> 0.20.79 transition', async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'atum-legacy-breaker-'))
  const id = 'com.atum.matrix-candidate'
  const currentRoot = stageRoot(home, id)
  const legacyRoot = legacyStageRoot(home, id)

  try {
    recordInstallFailure(legacyRoot, '0.20.78', '0.20.79', 'Rolled back after launch failure')
    const { service, dispose } = await fixture(vi.fn(async () => {}), undefined, {
      currentVersion: '0.20.78',
      offeredVersion: '0.20.79',
      stageRoot: currentRoot,
      legacyStageRoot: legacyRoot
    })

    try {
      expect(await service.start()).toBe(true)
      expect(service.status()).toMatchObject({
        state: 'error',
        version: '0.20.79',
        error: { stage: 'install', code: 'failed' }
      })
    } finally {
      await dispose()
    }
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})
