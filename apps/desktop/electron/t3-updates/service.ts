import path from 'node:path'

import * as NodeFileSystem from '@effect/platform-node/NodeFileSystem'
import * as Effect from 'effect/Effect'
import * as Exit from 'effect/Exit'
import * as Layer from 'effect/Layer'
import * as ManagedRuntime from 'effect/ManagedRuntime'
import * as Option from 'effect/Option'
import * as Scope from 'effect/Scope'

import {
  type AtumUpdateChannel,
  type AtumUpdateFailure,
  type AtumUpdateFailureStage,
  type AtumUpdateStatus,
  parseDiskSpaceUpdateError
} from '../../shared/atum-update-flow'
import * as DesktopState from '../../vendor/t3-updates/apps/desktop/src/app/DesktopState'
import { ElectronUpdater } from '../../vendor/t3-updates/apps/desktop/src/electron/ElectronUpdater'
import * as Policy from '../../vendor/t3-updates/apps/desktop/src/updates/DesktopUpdatePolicy'
import * as Updates from '../../vendor/t3-updates/apps/desktop/src/updates/DesktopUpdates'
import { createInitialDesktopUpdateState } from '../../vendor/t3-updates/apps/desktop/src/updates/updateMachine'
import type { DesktopRuntimeInfo, DesktopUpdateChannel, DesktopUpdateState } from '../../vendor/t3-updates/packages/contracts/src/desktopUpdates'
import { RESTART_REFUSAL } from '../atum-staged-swap/restart-refusal'
import {
  clearInstallFailure,
  hasJournal,
  type InstallFailureRecord,
  markerExists,
  readInstallFailure
} from '../atum-staged-swap/store'

import { createMacUpdatePort } from './mac'
import {
  DesktopAppSettings,
  DesktopBackendPool,
  DesktopConfig,
  DesktopEnvironment,
  DesktopSshEnvironment,
  ElectronWindow,
  registerDesktopObservabilityLogSink
} from './services'
import type { DesktopUpdateSettings } from './settings-contract'

const wireChannel = (channel: unknown): DesktopUpdateChannel => channel === 'beta' ? 'nightly' : 'latest'
const savedChannel = (channel: DesktopUpdateChannel): AtumUpdateChannel => channel === 'nightly' ? 'beta' : 'latest'

function classifyUpdateError(stage: AtumUpdateFailureStage, message: string): AtumUpdateFailure {
  const disk = parseDiskSpaceUpdateError(message)

  if (disk) {
    return {
      stage,
      code: 'disk_space',
      message,
      ...(disk.requiredBytes !== undefined ? { requiredBytes: disk.requiredBytes } : {})
    }
  }

  return { stage, code: 'failed', message }
}

interface Options {
  version: string
  packaged: boolean
  supported: boolean
  feedUrl: string | null
  resources: string
  userData: string
  currentChannel: AtumUpdateChannel | null
  settings: DesktopUpdateSettings
  native: Omit<Parameters<typeof createMacUpdatePort>[0], 'checkedOffer'>
  admit: (expectedVersion: string) => Promise<string | null>
  changed: () => void
  log: (line: string) => void
  /** The OS the updater targets; Atum ships its updater on macOS. Defaults to this process's. */
  platform?: NodeJS.Platform
  /** Override staged-swap root for install-failure circuit-breaker persistence (defaults to `native.stage.root`). */
  stageRoot?: string
  /** Override update-handoff directory used to check whether the running launch has already been confirmed healthy. */
  handoffDirectory?: string
}

export function createAtumUpdates(options: Options) {
  const arch: DesktopRuntimeInfo['appArch'] = process.arch === 'arm64' || process.arch === 'x64' ? process.arch : 'other'
  const runtimeInfo = { appArch: arch, hostArch: arch, runningUnderArm64Translation: false }
  const disabled = !options.supported || !options.packaged || !options.feedUrl
  const failureRoot = options.stageRoot ?? options.native.stage.root
  const handoffDirectory = options.handoffDirectory ?? path.join(options.userData, 'update-handoff')
  let state = createInitialDesktopUpdateState(options.version, runtimeInfo, wireChannel(options.currentChannel))
  let offer: { version: string; channel: DesktopUpdateChannel } | null = null
  let lastAutoOffer: string | null = null
  let installFailure: InstallFailureRecord | null = null
  let manualRetryVersion: string | null = null
  let loggedBreakerKey: string | null = null
  let started: Promise<boolean> | undefined
  /** The last install was stopped by Later (`update_restart_cancelled`): its failure is not an install error. */
  let installCancelled = false
  let runtime: { stop: () => Promise<void>; run: <A, E>(effect: Effect.Effect<A,E,Updates.DesktopUpdates>) => Promise<A> } | undefined

  const run = <A, E>(operation: (updates: Updates.DesktopUpdates['Service']) => Effect.Effect<A,E>) =>
    runtime?.run(Effect.flatMap(Updates.DesktopUpdates, operation))

  const activeInstallFailure = (current: DesktopUpdateState): { version: string; reason: string; attempts: number } | null => {
    const candidate = installFailure && installFailure.fromVersion === options.version
      ? { version: installFailure.toVersion, reason: installFailure.reason, attempts: installFailure.attempts }
      : current.notAppliedVersion && current.notAppliedVersion !== options.version
        ? { version: current.notAppliedVersion, reason: '', attempts: 1 }
        : null

    if (!candidate) {return null}
    if (manualRetryVersion === candidate.version) {return null}
    if (current.status === 'checking' || current.status === 'downloading' || current.status === 'downloaded') {return null}
    if (current.availableVersion && current.availableVersion !== candidate.version) {return null}

    return candidate
  }

  const effectiveState = (): DesktopUpdateState => {
    const breaker = activeInstallFailure(state)

    if (!breaker) {return state}

    return {
      ...state,
      status: 'error',
      errorContext: 'install',
      message: breaker.reason
        ? `Update to ${breaker.version} did not finish: ${breaker.reason}`
        : `Update to ${breaker.version} did not finish. Please try again.`,
      canRetry: true,
      notAppliedVersion: state.notAppliedVersion ?? breaker.version
    }
  }

  const publish = (published: DesktopUpdateState) => {
    // Later is the person's choice, not a failed install: whether admission or the final write check stopped it, the
    // update stays ready with nothing to report, never the updater's generic quit-and-install error (Sol R2 P2).
    const cancelled = published.errorContext === 'install' &&
      (installCancelled || published.message === RESTART_REFUSAL.cancelled)
    const next = cancelled ? { ...published, message: null, errorContext: null } : published

    if (published.errorContext === 'install') {installCancelled = false}
    const stageLost = state.downloadedVersion !== null && next.downloadedVersion === null
    state = next
    options.changed()

    const key = next.availableVersion && `${next.channel}:${next.availableVersion}`
    if (next.availableVersion === null || stageLost) {lastAutoOffer = null}
    if (next.status === 'available' && next.errorContext === null && key && key !== lastAutoOffer) {
      const breaker = activeInstallFailure(next)

      if (breaker && breaker.version === next.availableVersion) {
        lastAutoOffer = key
        if (loggedBreakerKey !== key) {
          loggedBreakerKey = key
          options.log(
            `[updates] auto-download paused for ${breaker.version}: previous install attempt (${breaker.attempts}) did not apply${breaker.reason ? ` (${breaker.reason})` : ''}`
          )
        }

        return
      }

      lastAutoOffer = key
      // The normal service reservation waits for the in-flight check to finish.
      queueMicrotask(() => {
        void run(updates => updates.download)?.catch(error => {
          const detail = error instanceof Error ? error.message : String(error)

          options.log(`[updates] automatic download failed: ${detail}`)
        })
      })
    }
  }

  return {
    state: () => effectiveState(),
    /**
     * Why the update this launch couldn't install, when the quit before it was not clean: the step main.ts recorded
     * (`update_shutdown_unclean step=<cause>`, runtime-drain.ts `matrixShutdownCause`). Null for any other failure.
     */
    installFailureCause(): string | null {
      const breaker = activeInstallFailure(state)

      return breaker ? /^update_shutdown_unclean step=([a-z_]{1,32})$/u.exec(breaker.reason)?.[1] ?? null : null
    },
    status(): AtumUpdateStatus {
      const breaker = activeInstallFailure(state)

      if (breaker) {
        return {
          armed: state.enabled, packaged: options.packaged, channel: savedChannel(state.channel),
          state: 'error',
          version: breaker.version,
          checkedAt: state.checkedAt ? Date.parse(state.checkedAt) : null,
          progress: null,
          notes: state.releaseNotes[0]?.items ?? [],
          error: {
            stage: 'install',
            code: 'failed',
            message: breaker.reason || 'The update didn’t finish. Please try again.',
            ...(breaker.attempts >= 2 ? { recovery: 'manual_download' as const } : {})
          },
          requiredBelow: null
        }
      }

      const mappedState = state.status === 'disabled'
        ? 'unavailable'
        : state.status === 'available' && state.errorContext === 'download'
          ? 'error'
          : state.status === 'up-to-date' || state.status === 'available'
            ? 'idle'
            : state.status === 'downloading' && state.downloadPercent !== null && state.downloadPercent >= 100
              ? 'preparing'
              : state.status

      return {
        armed: state.enabled, packaged: options.packaged, channel: savedChannel(state.channel),
        state: mappedState,
        version: state.downloadedVersion ?? state.availableVersion,
        checkedAt: state.checkedAt ? Date.parse(state.checkedAt) : null,
        progress: state.downloadPercent,
        notes: state.releaseNotes[0]?.items ?? [],
        error: state.errorContext && state.message ? classifyUpdateError(state.errorContext, state.message) : null,
        requiredBelow: null
      }
    },
    start() {
      if (disabled) {return Promise.resolve(false)}
      started ??= (async () => {
        if (failureRoot) {
          const persisted = readInstallFailure(failureRoot)

          if (persisted && persisted.fromVersion === options.version) {
            installFailure = persisted
          } else {
            installFailure = null
            // Never clear an older version's install-failure record while a replacement launch is still unconfirmed
            // (journal still present or `shown` marker not yet written): otherwise a crash/rollback before
            // `confirmHealthyStart()` would reset `attempts` back to 1 indefinitely.
            if (persisted && !hasJournal(failureRoot) && markerExists(handoffDirectory, 'shown')) {
              clearInstallFailure(failureRoot)
            }
          }
        }
        const { channel, deferred } = await options.settings.migrate(options.version)
        if (deferred) {return false}
        state = createInitialDesktopUpdateState(options.version, runtimeInfo, wireChannel(channel))
        const releaseLogSink = registerDesktopObservabilityLogSink(options.log)

        try {
          const mac = createMacUpdatePort({
            ...options.native,
            install: () => options.native.install().catch((error: unknown) => {
              installCancelled = error instanceof Error && error.message === RESTART_REFUSAL.cancelled
              throw error
            }),
            log: options.log,
            checkedOffer: version => {offer = version ? { version, channel: state.channel } : null}
          })
          const settings = DesktopAppSettings.DesktopAppSettings
          const environment = DesktopEnvironment.DesktopEnvironment
          const layer = Layer.mergeAll(
            DesktopState.layer,
            NodeFileSystem.layer,
            Layer.succeed(ElectronUpdater, mac),
            Layer.succeed(DesktopConfig.DesktopConfig, {
              appImagePath: Option.none(), disableAutoUpdate: false, mockUpdates: false, mockUpdateServerPort: 0
            }),
            Layer.succeed(environment, {
              platform: options.platform ?? process.platform, runtimeInfo, appVersion: options.version, resourcesPath: options.resources,
              appUpdateYmlPath: path.join(options.resources, 'app-update.yml'),
              baseDir: path.join(options.userData, 'desktop-update'), path,
              defaultDesktopSettings: { updateChannel: wireChannel(channel) },
              isPackaged: options.packaged, isDevelopment: !options.packaged,
              releaseChannelOf: version => version === options.version
                ? wireChannel(options.currentChannel ?? channel)
                : offer?.version === version ? offer.channel : state.channel
            }),
            Layer.succeed(settings, {
              get: Effect.promise(async () => ({ updateChannel: wireChannel(await options.settings.getChannel()) })),
              setUpdateChannel: next => Effect.tryPromise({
                try: () => options.settings.setChannel(savedChannel(next)),
                catch: () => new DesktopAppSettings.DesktopSettingsWriteError('Could not save the update channel.')
              })
            }),
            Layer.succeed(DesktopBackendPool.DesktopBackendPool, {
              list: Effect.succeed([]),
              admit: version => Effect.tryPromise({
                try: () => options.admit(version),
                catch: () => 'Restart preparation failed. Try again.'
              }).pipe(Effect.catch(Effect.succeed))
            }),
            Layer.succeed(ElectronWindow.ElectronWindow, { sendAll: (_, status) => Effect.sync(() => publish(status)) }),
            Layer.succeed(DesktopSshEnvironment.DesktopSshEnvironment, { closeAllTunnels: Effect.void }),
            Policy.layerTest({ mode: 'auto', message: null, allowNightly: true, feedUrl: options.feedUrl ?? undefined })
          )
          const host = ManagedRuntime.make(Updates.layer.pipe(Layer.provide(layer)))
          const scope = Scope.makeUnsafe()
          runtime = {
            run: effect => host.runPromise(effect),
            stop: async () => {
              try {
                await Effect.runPromise(Scope.close(scope, Exit.void))
                await host.dispose()
              } finally {
                releaseLogSink()
              }
            }
          }
          await host.runPromise(Effect.flatMap(Updates.DesktopUpdates, service => service.configure).pipe(
            Effect.provideService(Scope.Scope, scope)
          ))
        } catch (error) {
          releaseLogSink()
          if (runtime) {
            const failedRuntime = runtime

            runtime = undefined
            await failedRuntime.stop().catch(() => undefined)
          }
          throw error
        }
        return state.enabled
      })().catch(error => {
        const detail = error instanceof Error ? error.message : String(error)

        options.log(`[updates] initialization failed: ${detail}`)
        return false
      })
      return started
    },
    stop: () => runtime?.stop(),
    async setChannel(channel: unknown) {
      if (channel !== 'latest' && channel !== 'beta') {return false}
      manualRetryVersion = null
      // The selected feed supplies release classification. Never authorize a downgrade.
      return Boolean(await run(updates => updates.setChannel(wireChannel(channel), { minimumVersion: options.version }))
        ?.catch(() => undefined))
    },
    async checkNow() {
      const breaker = activeInstallFailure(state)

      if (breaker) {
        manualRetryVersion = breaker.version
        lastAutoOffer = null
        loggedBreakerKey = null
        options.changed()
      } else if (state.status === 'available' && state.errorContext === 'download') {
        // Settings "Try again" calls checkNow(): a failed download keeps status='available', which
        // updates.check() treats as already offered. Re-run download (which refreshes the feed first).
        return (await run(updates => updates.download))?.accepted ?? false
      }

      const checked = (await run(updates => updates.check('manual')))?.checked ?? false

      // If the feed already had this version available, re-trigger download explicitly on manual retry.
      if (checked && manualRetryVersion && state.status === 'available' && state.availableVersion === manualRetryVersion) {
        const key = `${state.channel}:${state.availableVersion}`

        if (lastAutoOffer !== key) {
          lastAutoOffer = key
          queueMicrotask(() => {
            void run(updates => updates.download)?.catch(error => {
              const detail = error instanceof Error ? error.message : String(error)

              options.log(`[updates] manual retry download failed: ${detail}`)
            })
          })
        }
      }

      return checked
    },
    async download() {
      const breaker = activeInstallFailure(state)

      if (breaker) {
        manualRetryVersion = breaker.version
        lastAutoOffer = null
        loggedBreakerKey = null
        options.changed()
      }

      return (await run(updates => updates.download))?.accepted ?? false
    },
    async restart(expectedVersion = state.downloadedVersion) {
      if (!expectedVersion || expectedVersion !== state.downloadedVersion) {return false}
      const result = await run(updates => updates.installPrepared(expectedVersion))

      return Boolean(result?.accepted && !result.failed)
    }
  }
}
