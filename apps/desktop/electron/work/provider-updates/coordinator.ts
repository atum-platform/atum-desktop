import {
  PROVIDER_UPDATE_INSTANCES,
  PROVIDER_UPDATE_PLANS,
  type ProviderUpdateAction,
  type ProviderUpdatePlan,
  type ProviderUpdatePlanState,
  type ProviderUpdatesSnapshot
} from '../../../shared/matrix-provider-updates'

/**
 * REQ-PROVIDER-AUTO-UPDATE-01: keep ChatGPT, Claude, Antigravity and OpenCode current on this Mac.
 *
 * Everything that touches a plan is T3 Work's own: `server.refreshProviders` says which plans are
 * behind (`versionAdvisory`), `server.updateProvider` runs T3's one-click update (it already holds
 * one lock per installation and verifies the result), and `orchestration.subscribeShell` says which
 * threads have a run in flight. This class only decides *when*: never while a turn runs on a plan
 * that shares the installation, never offline, one update at a time, backing off after a failure,
 * and nothing at all after `stop()` (quit, sign-out, account switch, Work turned off).
 */

/** The native wire this coordinator drives (`wire.ts`). Each call is bound to one Work incarnation. */
export interface ProviderUpdateWire {
  /** `server.refreshProviders`: T3's provider snapshots, or undefined when Work cannot be reached. */
  check(signal: AbortSignal): Promise<unknown[] | undefined>
  /** Provider instance IDs that have a run in flight (`orchestration.subscribeShell`); undefined when unknown. */
  activeInstances(signal: AbortSignal): Promise<ReadonlySet<string> | undefined>
  /** `server.updateProvider`. `providers` is T3's snapshot after the update when it answered. */
  update(target: { provider: string; instanceId: string }, signal: AbortSignal): Promise<{ ok: boolean; providers?: unknown[] }>
}

export interface ProviderUpdateCoordinatorOptions {
  /** The wire for the live Work incarnation of the signed-in account, or undefined when Work is not running. */
  wire(): ProviderUpdateWire | undefined
  online(): boolean
  publish(snapshot: ProviderUpdatesSnapshot | null): void
  log?(line: string): void
  /** First check after `start()` (lets Work finish its own startup refresh). */
  initialDelayMs?: number
  /** Routine check cadence. */
  checkIntervalMs?: number
  /** How soon to look again while a turn holds a plan, or Work was unreachable. */
  idleRetryMs?: number
  /** First automatic retry after a failure; doubles each time up to `backoffMaxMs`. */
  backoffBaseMs?: number
  backoffMaxMs?: number
  /** How long `updated` stays before it reads as up to date. */
  updatedHoldMs?: number
  timers?: Pick<typeof globalThis, 'setTimeout' | 'clearTimeout'>
  now?(): number
}

interface NativePlan {
  instanceId: string
  driver: string
  behind: boolean
  running: boolean
}

interface PlanRecord {
  state: ProviderUpdatePlanState
  failures: number
  /** No automatic attempt before this time (after a failure). */
  retryAt: number
  /** `updated` reads as up to date after this time. */
  updatedUntil: number
}

const RUNNING_UPDATE = new Set(['queued', 'running'])

/** T3's provider snapshots → the plans it can update in one step. Plans T3 cannot update stay out of the row. */
export function projectNativePlans(providers: unknown): Map<ProviderUpdatePlan, NativePlan> {
  const plans = new Map<ProviderUpdatePlan, NativePlan>()
  const rows = Array.isArray(providers) ? providers : []

  for (const plan of PROVIDER_UPDATE_PLANS) {
    const instanceId = PROVIDER_UPDATE_INSTANCES[plan]

    const row = rows.find(each => (each as { instanceId?: unknown } | null)?.instanceId === instanceId) as {
      driver?: unknown
      enabled?: unknown
      installed?: unknown
      versionAdvisory?: { status?: unknown; canUpdate?: unknown }
      updateState?: { status?: unknown }
    } | undefined

    if (!row || typeof row.driver !== 'string' || row.enabled !== true || row.installed !== true || row.versionAdvisory?.canUpdate !== true) {
      continue
    }

    plans.set(plan, {
      instanceId,
      driver: row.driver,
      behind: row.versionAdvisory.status === 'behind_latest',
      running: typeof row.updateState?.status === 'string' && RUNNING_UPDATE.has(row.updateState.status)
    })
  }

  return plans
}

/** Every instance that runs the same driver shares its installation with the plan (T3's `instancesSharingInstallation`). */
function driverInstances(providers: unknown, driver: string): Set<string> {
  const ids = new Set<string>()

  for (const each of Array.isArray(providers) ? providers : []) {
    const row = each as { instanceId?: unknown; driver?: unknown } | null

    if (typeof row?.instanceId === 'string' && row.driver === driver) {ids.add(row.instanceId)}
  }

  return ids
}

export class ProviderUpdateCoordinator {
  private readonly options: Required<Omit<ProviderUpdateCoordinatorOptions, 'log' | 'timers' | 'now'>> &
    Pick<ProviderUpdateCoordinatorOptions, 'log'>
  private readonly timers: Pick<typeof globalThis, 'setTimeout' | 'clearTimeout'>
  private readonly now: () => number
  private readonly records = new Map<ProviderUpdatePlan, PlanRecord>()
  private providers: unknown[] | undefined
  private native = new Map<ProviderUpdatePlan, NativePlan>()
  private started = false
  private epoch = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  private holdTimer: ReturnType<typeof setTimeout> | undefined
  private controller: AbortController | undefined
  private cycle: Promise<void> | undefined
  private again = false
  private checking = false
  private offline = false
  private published: string | undefined

  constructor(options: ProviderUpdateCoordinatorOptions) {
    this.options = {
      initialDelayMs: 90_000,
      checkIntervalMs: 6 * 60 * 60_000,
      idleRetryMs: 60_000,
      backoffBaseMs: 5 * 60_000,
      backoffMaxMs: 6 * 60 * 60_000,
      updatedHoldMs: 10_000,
      ...options
    }
    this.timers = options.timers ?? globalThis
    this.now = options.now ?? Date.now
  }

  /** The window's read. Null before the first answer from Work, and after `stop()`. */
  snapshot(): ProviderUpdatesSnapshot | null {
    if (!this.started || (!this.providers && !this.offline)) {return null}
    const now = this.now()

    const plans = PROVIDER_UPDATE_PLANS.flatMap(plan => {
      const record = this.records.get(plan)

      if (!record || !this.native.has(plan)) {return []}
      const state = record.state === 'updated' && record.updatedUntil <= now ? 'up_to_date' : record.state

      return [{ plan, state }]
    })

    return { plans, checking: this.checking, offline: this.offline }
  }

  /** Work is up for the signed-in account. Idempotent. */
  start(): void {
    if (this.started) {return}
    this.started = true
    this.schedule(this.options.initialDelayMs)
  }

  /** Quit, sign-out, account switch, Work off or restarted: abort in flight, forget this account's state. */
  stop(): void {
    if (!this.started) {return}
    this.started = false
    this.epoch++
    this.controller?.abort()
    this.controller = undefined
    this.cycle = undefined
    this.again = false
    this.clearTimers()
    this.records.clear()
    this.native.clear()
    this.providers = undefined
    this.checking = false
    this.offline = false
    this.emit()
  }

  /** The network came back: look again soon rather than at the next routine check. */
  networkOnline(): void {
    if (!this.started || !this.offline) {return}
    this.schedule(0)
  }

  /**
   * The owner's manual fallback from Settings › Connections › AI plans. `check` looks now; `update` and
   * `retry` start the plan's update now (still only while no turn runs on it) and clear its backoff.
   */
  async act(action: ProviderUpdateAction, plan?: ProviderUpdatePlan): Promise<ProviderUpdatesSnapshot | null> {
    if (!this.started) {return null}

    if (action !== 'check') {
      for (const [each, record] of this.records) {
        if (plan && each !== plan) {continue}

        if (action === 'retry' ? record.state === 'failed' : record.state === 'available' || record.state === 'failed') {
          record.retryAt = 0
          record.failures = action === 'retry' ? 0 : record.failures
        }
      }
    }

    this.request()

    return this.snapshot()
  }

  /** One cycle at a time; a request during a cycle runs one more right after it. */
  private request() {
    if (this.cycle) {
      this.again = true

      return
    }

    this.clearTimer()

    const cycle: Promise<void> = this.run().finally(() => {
      if (this.cycle !== cycle) {return}
      this.cycle = undefined

      if (this.again && this.started) {
        this.again = false
        this.request()
      }
    })

    this.cycle = cycle
  }

  private schedule(delayMs: number) {
    this.clearTimer()

    if (!this.started) {return}
    this.timer = this.timers.setTimeout(() => {
      this.timer = undefined
      this.request()
    }, Math.max(0, delayMs))
    ;(this.timer as { unref?: () => void } | undefined)?.unref?.()
  }

  private async run(): Promise<void> {
    const epoch = this.epoch
    const live = () => this.started && this.epoch === epoch
    const wire = this.options.wire()

    if (!wire) {
      this.schedule(this.options.idleRetryMs)

      return
    }

    if (!this.options.online()) {
      this.offline = true
      this.emit()
      this.schedule(this.options.idleRetryMs)

      return
    }

    this.offline = false

    const controller = new AbortController()
    let unreachable = false

    this.controller = controller
    this.checking = true
    this.emit()

    try {
      const providers = await wire.check(controller.signal).catch(() => undefined)

      if (!live()) {return}
      this.checking = false

      if (!providers) {
        unreachable = true

        return
      }

      this.observe(providers)
      this.emit()
      await this.updateIdlePlans(wire, controller.signal, live)
    } finally {
      if (live()) {
        this.checking = false

        if (this.controller === controller) {this.controller = undefined}
        this.emit()
        this.schedule(unreachable ? this.options.idleRetryMs : this.nextDelay())
      }
    }
  }

  /** Fold a fresh T3 snapshot into the plan records, keeping failures and backoff. */
  private observe(providers: unknown[]) {
    this.providers = providers
    this.native = projectNativePlans(providers)

    for (const plan of PROVIDER_UPDATE_PLANS) {
      const native = this.native.get(plan)

      if (!native) {
        this.records.delete(plan)

        continue
      }

      const record = this.records.get(plan) ?? { state: 'up_to_date', failures: 0, retryAt: 0, updatedUntil: 0 }

      record.state = native.running
        ? 'updating'
        : !native.behind
          ? (record.state === 'updated' && record.updatedUntil > this.now() ? 'updated' : 'up_to_date')
          : record.state === 'failed' ? 'failed' : 'available'

      if (!native.behind) {
        record.failures = 0
        record.retryAt = 0
      }

      this.records.set(plan, record)
    }
  }

  private async updateIdlePlans(wire: ProviderUpdateWire, signal: AbortSignal, live: () => boolean) {
    for (const plan of PROVIDER_UPDATE_PLANS) {
      const record = this.records.get(plan)
      const native = this.native.get(plan)

      if (!record || !native || !live()) {continue}

      if (record.state !== 'available' && record.state !== 'failed' && record.state !== 'waiting_for_turn') {continue}

      if (record.retryAt > this.now()) {continue}

      // Look again right before each update: an earlier update may have taken a while.
      const active = await wire.activeInstances(signal).catch(() => undefined)

      if (!live()) {return}
      const sharing = driverInstances(this.providers, native.driver)

      // Unknown means busy: never interrupt a turn.
      if (!active || [...sharing].some(id => active.has(id))) {
        record.state = 'waiting_for_turn'
        this.emit()

        continue
      }

      // The network can drop while the checks run: never start an installer offline.
      if (!this.options.online()) {
        this.offline = true
        record.state = 'available'
        this.emit()

        return
      }

      record.state = 'updating'
      this.emit()

      const result = await wire.update({ provider: native.driver, instanceId: native.instanceId }, signal)
        .catch(() => ({ ok: false as const, providers: undefined }))

      if (!live()) {return}
      const after = result.providers ? projectNativePlans(result.providers).get(plan) : undefined
      const status = result.providers ? this.updateStatus(result.providers, native.instanceId) : undefined

      if (result.providers) {
        this.providers = result.providers
        this.native = new Map([...this.native, ...projectNativePlans(result.providers)])
      }

      // Only a verified update counts. T3 answers `unchanged` when it could not verify the installed version or still
      // sees it behind: that stays retryable, with backoff, never "Updated".
      const verified = status === 'succeeded' || (status === undefined && after?.behind === false)

      if (result.ok && verified) {
        record.state = 'updated'
        record.failures = 0
        record.retryAt = 0
        record.updatedUntil = this.now() + this.options.updatedHoldMs
        this.holdRefresh()
      } else {
        record.state = 'failed'
        record.failures++
        record.retryAt = this.now() + Math.min(this.options.backoffMaxMs, this.options.backoffBaseMs * 2 ** (record.failures - 1))
        this.options.log?.(`[atum-work] provider_update_failed plan=${plan} failures=${record.failures}`)
      }

      this.emit()
    }
  }

  private updateStatus(providers: unknown[], instanceId: string): string | undefined {
    const row = providers.find(each => (each as { instanceId?: unknown } | null)?.instanceId === instanceId) as
      { updateState?: { status?: unknown } } | undefined

    return typeof row?.updateState?.status === 'string' ? row.updateState.status : undefined
  }

  private nextDelay(): number {
    const now = this.now()
    let delay = this.offline ? this.options.idleRetryMs : this.options.checkIntervalMs

    for (const record of this.records.values()) {
      // Waiting for a turn, or an update T3 started elsewhere (Work's own Settings): look again soon.
      if (record.state === 'waiting_for_turn' || record.state === 'updating') {delay = Math.min(delay, this.options.idleRetryMs)}

      if (record.state === 'failed' && record.retryAt > now) {delay = Math.min(delay, record.retryAt - now)}
    }

    return delay
  }

  /** `updated` turns into up to date by itself: republish once the hold ends. */
  private holdRefresh() {
    if (this.holdTimer !== undefined) {this.timers.clearTimeout(this.holdTimer)}
    this.holdTimer = this.timers.setTimeout(() => {
      this.holdTimer = undefined
      this.emit()
    }, this.options.updatedHoldMs + 10)
    ;(this.holdTimer as { unref?: () => void } | undefined)?.unref?.()
  }

  private emit() {
    const snapshot = this.snapshot()
    const key = JSON.stringify(snapshot)

    if (key === this.published) {return}
    this.published = key
    this.options.publish(snapshot)
  }

  private clearTimer() {
    if (this.timer !== undefined) {
      this.timers.clearTimeout(this.timer)
      this.timer = undefined
    }
  }

  private clearTimers() {
    this.clearTimer()

    if (this.holdTimer !== undefined) {
      this.timers.clearTimeout(this.holdTimer)
      this.holdTimer = undefined
    }
  }
}
