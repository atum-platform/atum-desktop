import { createHash } from 'node:crypto'
import type { EventEmitter } from 'node:events'
import path from 'node:path'

import * as Effect from 'effect/Effect'
import { MacUpdater } from 'electron-updater'
import type { UpdateDownloadedEvent } from 'electron-updater'

import {
  ElectronUpdater,
  ElectronUpdaterCheckForUpdatesError,
  ElectronUpdaterDownloadUpdateError,
  ElectronUpdaterQuitAndInstallError
} from '../../vendor/t3-updates/apps/desktop/src/electron/ElectronUpdater'
import { rawFs, rawFsPromises } from '../atum-staged-swap/raw-fs'
import type { StagedSwap } from '../atum-staged-swap/stage'

const PREPARING_PROGRESS = Symbol('atum-preparing-progress')

const NON_ARCHIVE_FAILURE =
  /\b(?:ENOSPC|EACCES|EPERM|EROFS)\b|no space left|permission denied|operation not permitted|read-only file system|ineligible|identity|notarized|changed during verification|codesign|spctl|gktool|xattr/iu
const CORRUPT_ARCHIVE_FAILURE =
  /\/usr\/bin\/(?:unzip|ditto)\b|\b(?:unzip|ditto)\s+failed\b|end-of-central-directory|zipfile|pkzip|bad crc|invalid compressed data|archive must contain exactly one app|unsafe archive paths|invalid staged root/iu

interface DownloadHelperLike {
  readonly cacheDir?: string
}

/** True when a staging failure came from a corrupt or unreadable ZIP rather than disk, permissions, or trust checks. */
export function isCorruptArchiveError(error: unknown): boolean {
  if (!error) {return false}
  const parts: string[] = []
  const record = error as { code?: unknown; cmd?: unknown; message?: unknown; stderr?: unknown }

  for (const value of [record.code, record.cmd, record.message, record.stderr]) {
    if (typeof value === 'string' && value.length > 0) {parts.push(value)}
  }

  const text = parts.join('\n')

  return text.length > 0 && !NON_ARCHIVE_FAILURE.test(text) && CORRUPT_ARCHIVE_FAILURE.test(text)
}

async function resolveDownloadHelper(updater: MacUpdater): Promise<DownloadHelperLike | null> {
  const existing = Reflect.get(updater, 'downloadedUpdateHelper') as DownloadHelperLike | null | undefined

  if (existing?.cacheDir) {return existing}

  const getOrCreate = Reflect.get(updater, 'getOrCreateDownloadHelper')

  if (typeof getOrCreate === 'function') {
    try {
      const helper = await (getOrCreate as () => Promise<DownloadHelperLike | null>).call(updater)

      if (helper?.cacheDir) {return helper}
    } catch {
      // Dev/test environments without app-update.yml may not resolve a helper yet.
    }
  }

  return null
}

async function resolveRealDirectory(directory: string): Promise<string | null> {
  try {
    const stat = await rawFsPromises.lstat(directory)

    if (stat.isSymbolicLink() || !stat.isDirectory()) {return null}

    return await rawFsPromises.realpath(directory)
  } catch {
    return null
  }
}

async function unlinkContainedRegularFile(
  filePath: string,
  expectedDirReal: string
): Promise<{ removed: boolean; size: number }> {
  try {
    const stat = await rawFsPromises.lstat(filePath)

    if (stat.isSymbolicLink() || !stat.isFile()) {return { removed: false, size: 0 }}

    const fileReal = await rawFsPromises.realpath(filePath)

    if (path.dirname(fileReal) !== expectedDirReal || path.basename(fileReal) !== path.basename(filePath)) {
      return { removed: false, size: 0 }
    }

    await rawFsPromises.unlink(fileReal)

    return { removed: true, size: stat.size }
  } catch {
    return { removed: false, size: 0 }
  }
}

async function resolveValidatedCacheDir(
  updater: MacUpdater,
  downloadedFile?: string
): Promise<{ cacheDir: string; cacheDirReal: string } | null> {
  const helper = await resolveDownloadHelper(updater)
  const cacheDir = helper?.cacheDir ?? (
    downloadedFile && path.basename(path.dirname(downloadedFile)) === 'pending'
      ? path.dirname(path.dirname(downloadedFile))
      : undefined
  )

  if (!cacheDir) {return null}

  const cacheDirReal = await resolveRealDirectory(cacheDir)

  if (!cacheDirReal) {return null}

  return { cacheDir, cacheDirReal }
}

/** Reclaim the stale `update.zip` left behind by earlier differential-download runs. */
async function removeStaleDifferentialCache(
  updater: MacUpdater,
  downloadedFile?: string,
  log?: (line: string) => void
): Promise<void> {
  const resolved = await resolveValidatedCacheDir(updater, downloadedFile)

  if (!resolved) {return}

  const staleZip = path.join(resolved.cacheDir, 'update.zip')
  const outcome = await unlinkContainedRegularFile(staleZip, resolved.cacheDirReal)

  if (outcome.removed) {
    log?.(`[updates] reclaimed stale differential cache ${staleZip} (${outcome.size} bytes)`)
  }
}

async function purgePendingUpdateCache(
  updater: MacUpdater,
  downloadedFile: string,
  log?: (line: string) => void
): Promise<void> {
  const resolved = await resolveValidatedCacheDir(updater, downloadedFile)

  if (!resolved) {return}

  const pendingDir = path.join(resolved.cacheDir, 'pending')
  const pendingReal = await resolveRealDirectory(pendingDir)

  if (!pendingReal || pendingReal !== path.join(resolved.cacheDirReal, 'pending')) {return}

  const downloadedParent = path.resolve(path.dirname(downloadedFile))

  if (downloadedParent !== path.resolve(pendingDir) && downloadedParent !== pendingReal) {return}

  const removed: string[] = []
  const archiveCandidate = path.join(pendingDir, path.basename(downloadedFile))
  const archiveOutcome = await unlinkContainedRegularFile(archiveCandidate, pendingReal)

  if (archiveOutcome.removed) {removed.push(path.basename(archiveCandidate))}

  const infoFile = path.join(pendingDir, 'update-info.json')
  const infoOutcome = await unlinkContainedRegularFile(infoFile, pendingReal)

  if (infoOutcome.removed) {removed.push('update-info.json')}

  if (removed.length > 0) {
    log?.(`[updates] purged corrupt pending update cache ${pendingReal} (${removed.join(', ')})`)
  }
}

export interface RestartRecovery {
  version: string
  cancelled: boolean
  downloading: boolean
}

function isMissingFileError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {return false}
  const code = (error as NodeJS.ErrnoException).code

  return code === 'ENOENT' || code === 'ENOTDIR'
}

/** A cached path may have been redirected since electron-updater verified the transfer. */
async function validatePendingZip(updater: MacUpdater, file: string): Promise<boolean> {
  const helper = await resolveDownloadHelper(updater)

  if (!helper?.cacheDir) {return false}
  const pending = path.join(helper.cacheDir, 'pending')

  if (path.dirname(file) !== pending || !file.endsWith('.zip')) {throw new Error('Invalid update archive path')}
  try {
    for (const directory of [helper.cacheDir, pending]) {
      if (!(await rawFsPromises.lstat(directory)).isDirectory()) {throw new Error('Invalid update cache directory')}
    }
    const stat = await rawFsPromises.lstat(file)
    const parent = await rawFsPromises.realpath(pending)

    if (!stat.isFile() || stat.nlink !== 1 || await rawFsPromises.realpath(file) !== path.join(parent, path.basename(file))) {
      throw new Error('Invalid update archive path')
    }

    return true
  } catch (error) {
    if (isMissingFileError(error)) {return false}
    throw error
  }
}

async function archiveMatches(file: string, sha512: string): Promise<boolean> {
  const digest = createHash('sha512')
  const handle = await rawFsPromises.open(file, rawFs.constants.O_RDONLY | rawFs.constants.O_NOFOLLOW)

  for await (const bytes of handle.createReadStream()) {digest.update(bytes)}

  return digest.digest(/^[a-f0-9]{128}$/iu.test(sha512) ? 'hex' : 'base64') === sha512
}

/** Stock Mac transfer and cache handling, with the Squirrel proxy seam replaced. */
export function createMacUpdatePort(options: {
  stage: Pick<StagedSwap, 'prepare'> & Partial<Pick<StagedSwap, 'root' | 'legacyRoot'>>
  install: () => Promise<void>
  developmentConfigPath?: string
  checkedOffer: (version: string | null) => void
  recovery?: () => RestartRecovery | undefined
  log?: (line: string) => void
}) {
  // The npm package declares this implementation method private. It is invoked by
  // the stock transfer after the ZIP has passed its normal cache and digest checks.
  const updater = new MacUpdater()

  // Atum's R2 feed does not publish `.blockmap` files; differential downloads always 404
  // and leak a duplicate 757 MB `update.zip` in the updater cache.
  updater.disableDifferentialDownload = true
  if (options.developmentConfigPath) {
    updater.forceDevUpdateConfig = true
    updater.updateConfigPath = options.developmentConfigPath
  }

  void removeStaleDifferentialCache(updater, undefined, options.log)

  const events = updater as unknown as EventEmitter
  let lastDownloaded: { version: string; downloadedFile: string; sha512?: string } | null = null
  let recoveringVersion: string | undefined

  const emitPreparing = () => {
    events.emit('download-progress', {
      percent: 100,
      transferred: 0,
      total: 0,
      bytesPerSecond: 0,
      [PREPARING_PROGRESS]: true
    })
  }

  Object.defineProperty(updater, 'updateDownloaded', {
    value: async (zipFileInfo: { info?: { sha512?: string } }, event: UpdateDownloadedEvent) => {
      if (recoveringVersion && event.version !== recoveringVersion) {
        throw new Error('The requested update is no longer available.')
      }
      // Cached ZIPs emit zero HTTP download-progress events; immediately signal 100% so the UI shows Preparing.
      emitPreparing()
      if (await resolveDownloadHelper(updater) && !await validatePendingZip(updater, event.downloadedFile)) {
        throw new Error('The pending update archive is missing.')
      }
      await removeStaleDifferentialCache(updater, event.downloadedFile, options.log)
      try {
        await options.stage.prepare(event.downloadedFile, event.version)
      } catch (error) {
        if (isCorruptArchiveError(error)) {
          await purgePendingUpdateCache(updater, event.downloadedFile, options.log)
        }
        throw error
      }
      lastDownloaded = { version: event.version, downloadedFile: event.downloadedFile, sha512: zipFileInfo.info?.sha512 }
      events.emit('update-downloaded', event)
    }
  })
  // Bus gets an error handler before the first Electron operation.
  events.on('error', () => undefined)

  const performDownloadOrLocalRestage = async (): Promise<void> => {
    const recovery = options.recovery?.()

    if (!recovery) {
      await updater.downloadUpdate()

      return
    }

    // A ready state always came through updateDownloaded in this process. Never select
    // a different file named by writable update-info.json. The stage verifies the
    // exact version, signing identity, notarization and seal again before publishing.
    const local = lastDownloaded

    if (local?.version === recovery.version && await validatePendingZip(updater, local.downloadedFile)) {
      emitPreparing()
      const file = local.downloadedFile

      try {
        // electron-updater checks only existence for an in-process cache hit.
        if (local.sha512 && !await archiveMatches(file, local.sha512)) {
          throw new Error('Update archive checksum mismatch')
        }
        await options.stage.prepare(file, recovery.version)
        events.emit('update-downloaded', { version: recovery.version, downloadedFile: file })

        return
      } catch (error) {
        const missing = isMissingFileError(error) && (error as NodeJS.ErrnoException).path === file
        const corrupt = isCorruptArchiveError(error) || (error instanceof Error && error.message === 'Update archive checksum mismatch')

        if (!missing && !corrupt) {throw error}
        if (corrupt) {
          await purgePendingUpdateCache(updater, file, options.log)
          if (await validatePendingZip(updater, file)) {throw error}
        }
      }
    }

    // One ordinary transfer under the same reservation. Restart already refreshed the feed.
    if (recovery.cancelled) {throw new Error('Update download cancelled')}
    recovery.downloading = true
    recoveringVersion = recovery.version
    lastDownloaded = null
    try {
      await updater.downloadUpdate()
    } finally {
      recoveringVersion = undefined
    }
  }

  return ElectronUpdater.of({
    setFeedURL: feed => Effect.sync(() => updater.setFeedURL(feed)),
    // The service controls auto-download through its normal serialized download
    // action. Starting it inside the native checker would bypass that reservation.
    setAutoDownload: () => Effect.sync(() => {updater.autoDownload = false}),
    setAutoInstallOnAppQuit: () => Effect.sync(() => {updater.autoInstallOnAppQuit = false}),
    setChannel: channel => Effect.sync(() => {updater.channel = channel === 'nightly' ? 'beta' : channel}),
    setAllowPrerelease: value => Effect.sync(() => {updater.allowPrerelease = value}),
    allowDowngrade: Effect.sync(() => updater.allowDowngrade),
    setAllowDowngrade: () => Effect.sync(() => {updater.allowDowngrade = false}),
    setFullChangelog: value => Effect.sync(() => {updater.fullChangelog = value}),
    setDisableDifferentialDownload: () => Effect.sync(() => {updater.disableDifferentialDownload = true}),
    // Both the recovery download and its final admission stay on the offer checked at Restart.
    checkForUpdates: Effect.suspend(() => options.recovery?.() ? Effect.void : Effect.tryPromise({
      try: () => updater.checkForUpdates(),
      catch: cause => new ElectronUpdaterCheckForUpdatesError({ channel: updater.channel, cause })
    }).pipe(Effect.asVoid)),
    downloadUpdate: Effect.suspend(() => Effect.tryPromise({
      try: () => performDownloadOrLocalRestage(),
      catch: cause => new ElectronUpdaterDownloadUpdateError({ channel: updater.channel, cause })
    }).pipe(Effect.asVoid)),
    quitAndInstall: ({ isSilent, isForceRunAfter }) => Effect.tryPromise({
      try: options.install,
      catch: cause => new ElectronUpdaterQuitAndInstallError({
        channel: updater.channel, isSilent, isForceRunAfter, cause
      })
    }),
    on: <Args extends ReadonlyArray<unknown>>(event: string, listener: (...args: Args) => void) => {
      const forward = (...args: Args) => {
        if (event === 'update-available' && typeof (args[0] as UpdateDownloadedEvent | undefined)?.version === 'string') {
          options.checkedOffer((args[0] as UpdateDownloadedEvent).version)
        } else if (event === 'update-not-available') {
          options.checkedOffer(null)
        } else if (event === 'download-progress' && args[0] && typeof args[0] === 'object') {
          const progress = args[0] as Record<PropertyKey, unknown> & { percent?: unknown }

          // Reserve 100% strictly for the preparing/staging phase entered in `updateDownloaded`.
          if (typeof progress.percent === 'number' && !progress[PREPARING_PROGRESS]) {
            const clamped = Math.min(99, Math.max(0, progress.percent))

            listener(...([{ ...progress, percent: clamped }, ...args.slice(1)] as unknown as Args))

            return
          }
        }
        listener(...args)
      }

      return Effect.acquireRelease(
        Effect.sync(() => {events.on(event, forward)}),
        () => Effect.sync(() => {events.off(event, forward)})
      )
    }
  })
}
