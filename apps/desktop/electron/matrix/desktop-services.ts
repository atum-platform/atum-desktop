import { randomUUID } from 'node:crypto'
import path from 'node:path'

import type { IpcMain, IpcMainEvent, IpcMainInvokeEvent } from 'electron'

import type { DiagnosticError, ProductEvent, TurnObservation } from '../../shared/atum-observability'
import {
  MATRIX_DESKTOP_SERVICES as channels,
  type MatrixDesktopServicesStatus,
  type MatrixRestartOpenWork
} from '../../shared/matrix-desktop-services'
import { AtumObservability, type ReportingSink } from '../atum-observability'
import { createReportingSink } from '../atum-reporting-sinks'
import {
  RESTART_REFUSAL,
  type RestartAttempt,
  type RestartBinding,
  restartExpired,
  restartRefusalLine
} from '../atum-staged-swap/restart-refusal'
import { loadOrCreateInstallationId } from '../desktop-installation'
import { type DesktopServicesConfig, readDesktopServicesConfig } from '../desktop-services-config'
import {
  createDesktopUpdateSettings,
  retireLegacyShipItState,
  sweepLegacyShipItQuarantines
} from '../desktop-update-settings'
import { createAtumUpdates } from '../t3-updates/service'
import type { DesktopUpdateSettings } from '../t3-updates/settings-contract'
import { workDesktopUpdateHandler } from '../t3-updates/work-handoff'

/**
 * A new Restart request, made at the press: its own consent, its own Later, the start of its one deadline, and the
 * account it is bound to (Sol R2 P1 #3). Only a desktop request carries consent (Sol R2 P1 #4).
 */
function restartAttempt(origin: 'desktop' | 'work', anyway: boolean, binding?: RestartBinding): RestartAttempt {
  return { origin, anyway: origin === 'desktop' && anyway, startedAt: performance.now(), binding, cancelled: false }
}

/** One instance owned by the Matrix main process, never by a room or SDK host. */
export class MatrixDesktopServices {
  private readonly reporting: AtumObservability
  private readonly updater: ReturnType<typeof createAtumUpdates>
  readonly workUpdate: ReturnType<typeof workDesktopUpdateHandler>
  private readonly started = Date.now()
  private shellReady = false
  private syncReady = false
  private previousBusy = false
  private previousSecurityBusy = false
  private previousInterruptible = false
  private restartRefusal: string | null = null
  private restartOpenWork: readonly MatrixRestartOpenWork[] | null = null
  /**
   * The one update install in flight, the request token admission reads: the window's, menu's or Settings' Restart
   * (`restart`), carrying its own consent (Restart anyway) and Later, or Work's commit (`workUpdate`), carrying none.
   * A second request of either kind while one runs is turned away before it can touch it (Sol R1 P1 #4, R2 P1 #4).
   */
  private restartRequest: RestartAttempt | null = null
  /** Requests admission was called for: one the updater refused before admission gets its cause here (`request`). */
  private readonly admissionRan = new WeakSet<RestartAttempt>()
  /** Sends in flight. Never a reason to refuse a restart, only to warn that it interrupts them (`interruptible`). */
  private pendingMessages = 0

  constructor(
    private readonly options: {
      configPath: string
      applicationIdentifier?: string
      home?: string
      userData: string
      version: string
      revision: string
      packaged: boolean
      supported: boolean
      busy: () => boolean
      /** A security write in flight: a pending Restart says "Finishing security setup…" (status `securityBusy`). */
      securityBusy?: () => boolean
      /** The account active at the press, bound to the request then (restart-refusal.ts `RestartBinding`). */
      restartBinding?: () => RestartBinding
      /** A turn running in this process or a Drive task granting files: a restart interrupts it (T3's warning). */
      interruptible?: () => boolean
      resources: string
      currentChannel: 'latest' | 'beta' | null
      /**
       * `attempt`: this request's consent (Restart anyway lets only open work through, never a write) and its Later.
       * main.ts binds it to the account it started on and to one deadline (restart-refusal.ts `waitForRestartWrites`).
       */
      admit: (expectedVersion: string, attempt: RestartAttempt) => Promise<string | null>
      native: Parameters<typeof createAtumUpdates>[0]['native']
      changed: (status: MatrixDesktopServicesStatus) => void
      updateSettings?: DesktopUpdateSettings
      log: (message: string) => void
      createSink?: (options: Parameters<typeof createReportingSink>[0]) => ReportingSink
    }
  ) {
    let config: DesktopServicesConfig = {
      observability: null,
      updateFeedUrl: null
    }

    try {
      config = readDesktopServicesConfig(options.configPath)
    } catch {
      options.log('[Matrix] Desktop services configuration is invalid')
    }

    let installationId: string

    try {
      installationId = loadOrCreateInstallationId(path.join(options.userData, 'desktop-installation.json'))
    } catch {
      // An unwritable diagnostic identity must never prevent account startup.
      installationId = randomUUID()
      config.observability = null
      options.log('[Matrix] Reporting identity could not be persisted')
    }

    this.reporting = new AtumObservability({
      installationId,
      settingsPath: path.join(options.userData, 'reporting-preference.json'),
      version: options.version,
      revision: options.revision,
      config: config.observability,
      packaged: options.packaged,
      composition: 'matrix',
      createSink: (enabled, id) =>
        (options.createSink ?? createReportingSink)({
          config: config.observability!,
          enabled,
          id,
          version: options.version,
          revision: options.revision,
          composition: 'matrix',
          sessionPath: path.join(options.userData, 'reporting-session.json')
        })
    })
    const legacyShipIt = options.supported && options.applicationIdentifier && options.home
      ? {
          applicationIdentifier: options.applicationIdentifier,
          cacheDirectory: path.join(options.home, 'Library', 'Caches', `${options.applicationIdentifier}.ShipIt`)
        }
      : null
    const settings = options.updateSettings ?? createDesktopUpdateSettings({
      file: path.join(options.userData, 'updates.json'),
      legacyMarkers: [
        path.join(options.userData, 'downloaded-update.json'),
        path.join(options.userData, 'pending-update.json')
      ],
      retireLegacyNativeState: legacyShipIt
        ? complete => retireLegacyShipItState({
            ...legacyShipIt,
            complete,
            progress: step => options.log(`[Matrix] Stock updater migration ${step}`)
          })
        : undefined,
      sweepLegacyNativeState: legacyShipIt
        ? () => sweepLegacyShipItQuarantines({
            ...legacyShipIt,
            progress: step => options.log(`[Matrix] Stock updater migration ${step}`)
          })
        : undefined
    })
    this.updater = createAtumUpdates({
      version: options.version,
      packaged: options.packaged,
      supported: options.supported,
      feedUrl: config.updateFeedUrl,
      resources: options.resources,
      userData: options.userData,
      currentChannel: options.currentChannel,
      native: options.native,
      admit: async version => {
        if (this.restartRequest) {this.admissionRan.add(this.restartRequest)}

        // The request in flight, never a borrowed one: an install no request owns gets no consent and is bound now.
        const refusal = await options.admit(version, this.restartRequest ?? restartAttempt('work', false))

        // 'stage-missing' / 'stage-lost' self-heal transparently; 'stage-tampered' sets hash_mismatch directly on update state.
        if (refusal && refusal !== 'stage-missing' && refusal !== 'stage-lost' && refusal !== 'stage-tampered') {
          this.restartRefused(refusal)
        }

        return refusal
      },
      onSelfHealReady: () => {
        if (this.restartRequest) {this.restartRequest.startedAt = performance.now()}
      },
      changed: () => this.changed(),
      log: options.log,
      settings
    })
    // Work commits through the same one-request slot as the window (Sol R2 P1 #4): never with desktop consent, and turned
    // away while a desktop Restart is in flight, as a desktop Restart is while Work's commit is.
    this.workUpdate = workDesktopUpdateHandler({
      state: () => this.updater.state(),
      checkNow: () => this.updater.checkNow(),
      download: () => this.updater.download(),
      setChannel: channel => this.updater.setChannel(channel),
      restart: version => this.request(restartAttempt('work', false, options.restartBinding?.()), version)
    })
  }

  start(): Promise<boolean> { return this.updater.start() }
  status(): MatrixDesktopServicesStatus {
    return {
      reporting: this.reporting.status(),
      update: this.updater.status(),
      desktopUpdate: this.updater.state(),
      version: this.options.version,
      busy: this.busy(),
      securityBusy: this.securityBusy(),
      interruptible: this.interruptible(),
      restartRefusal: this.restartRefusal,
      restartOpenWork: this.restartOpenWork,
      installFailureCause: this.updater.installFailureCause()
    }
  }
  /**
   * Message sends are not part of it: a question to an assistant is a durable local turn that is re-sent after a
   * restart (local-turn.ts), exactly as T3 Code resumes its threads (docs/restart-refusal-honest-1212.md).
   */
  private busy() {
    return this.options.busy()
  }
  private securityBusy() {
    return Boolean(this.options.securityBusy?.())
  }
  /** Running work a restart would interrupt: shown as T3 Code's warning before Restart, never a refusal. */
  private interruptible() {
    return this.pendingMessages > 0 || Boolean(this.options.interruptible?.())
  }
  /** A refused update restart's coded cause, and the open work it names, for the window to say in words. */
  restartRefused(code: string, open?: readonly MatrixRestartOpenWork[]) {
    // Later while Restart waited: the person chose it, so there is nothing to say.
    if (code === RESTART_REFUSAL.cancelled) {return}

    this.restartRefusal = code
    this.restartOpenWork = open && open.length > 0 ? [...open] : null
    this.changed()
  }
  private changed() {
    this.options.changed(this.status())
  }
  refreshBusy() {
    const busy = this.busy()
    const securityBusy = this.securityBusy()
    const interruptible = this.interruptible()

    if (busy !== this.previousBusy || securityBusy !== this.previousSecurityBusy || interruptible !== this.previousInterruptible) {
      this.previousBusy = busy
      this.previousSecurityBusy = securityBusy
      this.previousInterruptible = interruptible
      this.changed()
    }
  }
  setEnabled(enabled: boolean) {
    this.reporting.setEnabled(enabled)
    this.changed()

    return this.status()
  }
  feedback(message: string) {
    return this.reporting.feedback(message)
  }
  capture(event: ProductEvent) {
    try {
      this.reporting.capture(event)
    } catch {
      /* Diagnostics never own execution. */
    }
  }
  error(error: DiagnosticError) {
    try {
      this.reporting.error(error)
    } catch {
      /* Diagnostics never own execution. */
    }
  }
  turn(observation: TurnObservation) {
    try {
      this.reporting.turn(0, observation)
    } catch {
      /* Diagnostics never own execution. */
    }
  }
  active() {
    this.capture({ name: 'app_active', properties: {} })
  }
  inactive() {}
  resumed() {}
  async message<T>(send: () => Promise<T>): Promise<T> {
    this.pendingMessages += 1
    this.refreshBusy()

    try {
      const result = await send()
      this.capture({
        name: 'matrix_message_sent',
        properties: { outcome: 'completed' }
      })

      return result
    } catch (error) {
      this.capture({
        name: 'matrix_message_sent',
        properties: { outcome: 'failed' }
      })
      throw error
    } finally {
      this.pendingMessages -= 1
      this.refreshBusy()
    }
  }
  ready() {
    if (this.shellReady) {
      return
    }

    this.shellReady = true
    this.capture({
      name: 'matrix_shell_ready',
      properties: {
        duration_ms: Math.min(86_400_000, Date.now() - this.started)
      }
    })
  }
  synced() {
    if (this.syncReady) {
      return
    }

    this.syncReady = true
    this.capture({
      name: 'matrix_sync_ready',
      properties: {
        duration_ms: Math.min(86_400_000, Date.now() - this.started)
      }
    })
  }
  workUpdatesAvailable() {
    return this.updater.state().enabled
  }
  setUpdateChannel(channel: unknown) {
    return this.updater.setChannel(channel)
  }
  checkUpdates() {
    return this.updater.checkNow()
  }
  downloadUpdate() {
    return this.updater.download()
  }
  /**
   * `anyway`: Restart anyway, after a warning named open work. The consent belongs to this request alone: a duplicate or
   * concurrent Restart is refused before it can change the one in flight.
   */
  restart(expectedVersion?: string, anyway = false) {
    // Bound at the press, before the updater refreshes its feed or waits on another update action (Sol R2 P1 #3).
    return this.request(restartAttempt('desktop', anyway, this.options.restartBinding?.()), expectedVersion)
  }
  private async request(request: RestartAttempt, expectedVersion?: string) {
    if (this.restartRequest) {return false}

    this.restartRequest = request

    if (this.restartRefusal !== null || this.restartOpenWork !== null) {
      this.restartRefusal = null
      this.restartOpenWork = null
      this.changed()
    }

    try {
      const restarted = await this.updater.restart(expectedVersion)

      if (!restarted) {this.refusedBeforeAdmission(request)}

      return restarted
    } finally {
      if (this.restartRequest === request) {this.restartRequest = null}
    }
  }
  /**
   * The vendored updater can refuse without calling admission: after waiting up to 90 s on another update action
   * (DesktopUpdates.ts `admitAfterActiveAction`), or a feed refresh and newer download, it returns a generic refusal.
   * Past the press-time ceiling that is this attempt's expiry, named like admission's (Sol R3 P1 #2); a quicker generic
   * refusal (no download, another install) keeps the updater's own state. Later is never a refusal.
   */
  private refusedBeforeAdmission(request: RestartAttempt) {
    if (this.admissionRan.has(request) || request.cancelled || !restartExpired(request)) {return}

    this.options.log(restartRefusalLine('admit', new Error(RESTART_REFUSAL.expired)))
    this.restartRefused(RESTART_REFUSAL.expired)
  }
  /** Later, while Restart waits on a sign-in or security write ("Finishing security setup…") or self-heals: it stops waiting. */
  cancelRestart() {
    // The desktop request's own Later: never Work's commit.
    if (this.restartRequest?.origin !== 'desktop') {return false}

    this.restartRequest.cancelled = true
    this.updater.cancelRestart()

    return true
  }
  endSession(success: boolean) {
    void this.updater.stop()
    this.reporting.endSession(!success)
  }
  crashed(delivery?: { delivered?: boolean }) {
    this.reporting.endSession(true, delivery)
  }
}

/** Owned top frames only. SDK/management pages get error reporting, never settings. */
export function installMatrixDesktopServicesIpc(options: {
  services: MatrixDesktopServices
  ipc: Pick<IpcMain, 'handle' | 'on'>
  requireUi: (event: IpcMainInvokeEvent | IpcMainEvent) => void
  requireDiagnostic: (event: IpcMainEvent) => void
}) {
  const { services, ipc } = options

  const handle = (channel: string, action: (...args: any[]) => unknown) =>
    ipc.handle(channel, (event, ...args) => {
      options.requireUi(event)

      return action(...args)
    })

  handle(channels.status, () => services.status())
  handle(channels.enabled, enabled => services.setEnabled(enabled))
  handle(channels.feedback, message => services.feedback(message))
  handle(channels.channel, channel => services.setUpdateChannel(channel))
  handle(channels.check, () => services.checkUpdates())
  handle(channels.download, () => services.downloadUpdate())
  handle(channels.restart, (expectedVersion, options) => {
    if (typeof expectedVersion !== 'string' || !/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(expectedVersion) || expectedVersion.length > 64) {
      return false
    }

    return services.restart(expectedVersion, (options as { anyway?: unknown } | undefined)?.anyway === true)
  })
  handle(channels.restartCancel, () => services.cancelRestart())

  for (const [channel, action] of [
    [channels.ready, () => services.ready()],
    [channels.active, () => services.active()]
  ] as const) {
    ipc.on(channel, event => {
      try {
        options.requireUi(event)
        action()
      } catch {
        /* Drop unowned senders. */
      }
    })
  }

  ipc.on(channels.error, (event, error) => {
    try {
      options.requireDiagnostic(event)

      if (!error || typeof error !== 'object') {
        return
      }

      services.error({
        operation: 'renderer',
        kind: error.kind,
        stack: error.stack
      })
    } catch {
      /* Drop unowned senders. */
    }
  })
}
