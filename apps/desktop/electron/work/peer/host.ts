import type { ManagedLinkAcquireTarget, WorkManagedLinkOwner } from '../sidecar/managed-link'
import { withLoopbackTimeout } from '../surface/provider-config'

import type { PeerBinding } from './admission'
import { clearPeerHost, type PeerCall, setPeerHost, tunnelOrigin, uuid } from './platform'

const DEFAULT_TUNNEL_PROBE_TIMEOUT_MS = 5_000
const DEFAULT_SUSPEND_CLEAR_TIMEOUT_MS = 2_500
const DEFAULT_TUNNEL_RETRY_DELAYS_MS = [2_000, 4_000, 8_000, 12_000, 15_000, 15_000, 20_000, 20_000, 30_000, 30_000] as const
const TRANSIENT_TUNNEL_STATUSES = new Set([502, 503, 504, 522, 524, 530])

type ExternalProbeResult = 'ready' | 'retry' | 'rejected' | 'aborted'

function withAttemptTimeout(parent: AbortSignal, timeoutMs: number): { signal: AbortSignal; cleanup(): void } {
  const controller = new AbortController()

  if (parent.aborted) {
    controller.abort(parent.reason)

    return { signal: controller.signal, cleanup: () => undefined }
  }

  const onParentAbort = () => controller.abort(parent.reason)
  parent.addEventListener('abort', onParentAbort, { once: true })

  const timer = setTimeout(() => {
    controller.abort(Object.assign(new Error('tunnel_probe_timeout'), { name: 'TimeoutError' }))
  }, timeoutMs)

  timer.unref?.()

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer)
      parent.removeEventListener('abort', onParentAbort)
    }
  }
}

function raceWithAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal
): Promise<{ settled: true; value: T } | { settled: false }> {
  if (signal.aborted) {return Promise.resolve({ settled: false })}

  return new Promise(resolve => {
    const onAbort = () => resolve({ settled: false })
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      value => {
        signal.removeEventListener('abort', onAbort)
        resolve({ settled: true, value })
      },
      () => {
        signal.removeEventListener('abort', onAbort)
        resolve({ settled: true, value: undefined as T })
      }
    )
  })
}

function isRedirectError(error: unknown): boolean {
  const text = (value: unknown): string => {
    if (!value || typeof value !== 'object') {return ''}

    const message = 'message' in value && typeof value.message === 'string' ? value.message : ''
    const cause = 'cause' in value ? text(value.cause) : ''

    return `${message} ${cause}`
  }

  return /\bredirect(?:ed|s)?\b/iu.test(text(error))
}

export interface PeerHostOptions extends Omit<ManagedLinkAcquireTarget, 'signal'> {
  identity: Omit<PeerBinding, 'environmentId'>
  link: WorkManagedLinkOwner
  call: PeerCall
  /** External fetch used to prove end-to-end reachability over the Cloudflare tunnel (defaults to `globalThis.fetch`). */
  tunnelFetch?: typeof fetch
  /** Bounded backoff delays (ms) for transient post-wake tunnel blackouts. */
  tunnelRetryDelaysMs?: readonly number[]
  /** Per-attempt timeout (ms) for external tunnel readiness probes. */
  tunnelProbeTimeoutMs?: number
  /** Bounded timeout (ms) for best-effort `clearPeerHost` on macOS suspend. */
  suspendClearTimeoutMs?: number
  /** Random source in [0, 1) for retry jitter (defaults to `Math.random`). */
  random?: () => number
}

/** A publication belongs to one account, enrollment, route and verified child. */
export class PeerHost {
  private readonly abort = new AbortController()
  private awakeAbort = new AbortController()
  private suspended = false
  private suspendEpoch = 0
  private suspendClear: Promise<void> = Promise.resolve()
  private pending?: Promise<void>
  private published?: { binding: PeerBinding; endpoint: string; at: number }
  private renewAgain = false
  private attempted = false
  private needsClear = false
  private retryTimer?: ReturnType<typeof setTimeout>
  private retryAttempt = 0

  constructor(private readonly options: PeerHostOptions, private readonly now: () => number = Date.now) {}

  binding(): PeerBinding | undefined {
    const entry = this.published

    return entry && this.live() && this.now() < entry.at + 45 * 60_000 ? entry.binding : undefined
  }

  private live() {
    return !this.abort.signal.aborted && !this.suspended && this.options.current()
  }

  private liveFor(epoch: number) {
    return this.live() && this.suspendEpoch === epoch
  }

  private clearRetryTimer() {
    if (this.retryTimer !== undefined) {
      clearTimeout(this.retryTimer)
      this.retryTimer = undefined
    }
  }

  private scheduleRetry(epoch: number) {
    if (!this.liveFor(epoch)) {return}

    const delays = this.options.tunnelRetryDelaysMs ?? DEFAULT_TUNNEL_RETRY_DELAYS_MS

    if (this.retryAttempt >= delays.length) {return}

    const baseDelay = delays[this.retryAttempt++]
    const jitter = 0.85 + 0.3 * (this.options.random ?? Math.random)()
    const waitMs = Math.max(1, Math.round(baseDelay * jitter))

    this.clearRetryTimer()

    const timer = setTimeout(() => {
      if (this.retryTimer !== timer) {return}
      this.retryTimer = undefined

      if (!this.liveFor(epoch)) {return}
      void this.refreshInternal(true, false)
    }, waitMs)

    timer.unref?.()
    this.retryTimer = timer
  }

  refresh(force = false): Promise<void> {
    return this.refreshInternal(force, force)
  }

  private refreshInternal(force: boolean, resetRetry: boolean): Promise<void> {
    if (!this.live()) {return Promise.resolve()}

    if (this.pending) {
      if (force) {
        this.renewAgain = true

        if (resetRetry) {this.retryAttempt = 0}
      }

      return this.pending
    }

    if (!force && this.retryTimer !== undefined) {return Promise.resolve()}

    this.clearRetryTimer()

    if (resetRetry) {this.retryAttempt = 0}

    const epoch = this.suspendEpoch
    const signal = this.awakeAbort.signal

    this.pending = this.publish(force, epoch, signal).catch(() => {
      this.published = undefined
    }).finally(() => {
      this.pending = undefined

      if (this.renewAgain && this.live()) {
        this.renewAgain = false
        this.clearRetryTimer()

        return this.refreshInternal(true, true)
      }
    })

    return this.pending
  }

  private async probeExternalTunnel(
    endpoint: string,
    expectedEnvironmentId: string,
    epoch: number,
    signal: AbortSignal
  ): Promise<ExternalProbeResult> {
    if (signal.aborted || !this.liveFor(epoch)) {return 'aborted'}

    const tunnelFetch = this.options.tunnelFetch ?? globalThis.fetch
    const timeoutMs = this.options.tunnelProbeTimeoutMs ?? DEFAULT_TUNNEL_PROBE_TIMEOUT_MS
    const attempt = withAttemptTimeout(signal, timeoutMs)

    try {
      const response = await tunnelFetch(`${endpoint}/.well-known/t3/environment`, {
        method: 'GET',
        credentials: 'omit',
        redirect: 'error',
        signal: attempt.signal
      })

      if (signal.aborted || !this.liveFor(epoch)) {
        await response.body?.cancel().catch(() => undefined)

        return 'aborted'
      }

      if (response.redirected || response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
        await response.body?.cancel().catch(() => undefined)

        return 'rejected'
      }

      if (TRANSIENT_TUNNEL_STATUSES.has(response.status)) {
        await response.body?.cancel().catch(() => undefined)

        return 'retry'
      }

      if (response.status !== 200) {
        await response.body?.cancel().catch(() => undefined)

        return 'rejected'
      }

      const payload = await response.json().catch(() => undefined) as { environmentId?: unknown } | undefined

      if (signal.aborted || !this.liveFor(epoch)) {return 'aborted'}

      const parsed = uuid.safeParse(payload?.environmentId)

      return parsed.success && parsed.data === expectedEnvironmentId ? 'ready' : 'rejected'
    } catch (error) {
      if (signal.aborted || !this.liveFor(epoch)) {return 'aborted'}

      if (isRedirectError(error)) {return 'rejected'}

      return 'retry'
    } finally {
      attempt.cleanup()
    }
  }

  private async publish(force: boolean, epoch: number, signal: AbortSignal) {
    const { link, identity, ownerFetch, workOrigin, call } = this.options
    const held = await link.hold('peer', { ...this.options, signal, current: () => this.liveFor(epoch) })

    if (!this.liveFor(epoch)) {return}
    const endpoint = tunnelOrigin.parse(held?.tunnelOrigin)
    const at = this.now()

    if (!force && this.published?.endpoint === endpoint && at - this.published.at < 20 * 60_000) {return}
    this.published = undefined

    const response = await ownerFetch(workOrigin + '/.well-known/t3/environment', {
      credentials: 'include', redirect: 'error', signal: withLoopbackTimeout(signal, 5_000)
    })

    if (response.status !== 200 || !this.liveFor(epoch)) {
      await response.body?.cancel().catch(() => undefined)

      return
    }

    const environmentId = uuid.parse((await response.json()).environmentId)

    if (!this.liveFor(epoch)) {return}

    const probe = await this.probeExternalTunnel(endpoint, environmentId, epoch, signal)

    if (probe === 'retry') {
      this.scheduleRetry(epoch)

      return
    }

    if (probe !== 'ready' || !this.liveFor(epoch)) {
      this.clearRetryTimer()

      return
    }

    // Serialize after any previous suspend clear so a late clear cannot overwrite a resumed publish.
    await this.suspendClear

    if (!this.liveFor(epoch)) {return}

    const binding = { ...identity, environmentId }
    const setAt = this.now()

    this.attempted = true
    this.needsClear = true
    await setPeerHost(call, {
      deviceServiceId: identity.deviceServiceId, routeEpoch: identity.routeEpoch,
      environmentId, endpoint, expiresAtMs: setAt + 45 * 60_000
    }, identity.enrollmentEpoch, setAt)

    if (this.liveFor(epoch)) {
      this.retryAttempt = 0
      this.clearRetryTimer()
      this.published = { binding, endpoint, at: setAt }
    }
  }

  suspend(clear: PeerCall): Promise<void> {
    if (this.abort.signal.aborted || this.suspended) {return this.suspendClear}

    this.suspended = true
    const epoch = ++this.suspendEpoch
    this.renewAgain = false
    this.published = undefined
    this.clearRetryTimer()
    this.awakeAbort.abort()

    if (!this.needsClear) {return this.suspendClear}

    const inFlight = this.pending
    const previousClear = this.suspendClear
    const timeoutMs = this.options.suspendClearTimeoutMs ?? DEFAULT_SUSPEND_CLEAR_TIMEOUT_MS
    const { identity } = this.options

    const run = async () => {
      const budget = withAttemptTimeout(this.abort.signal, timeoutMs)

      try {
        await previousClear.catch(() => undefined)

        let settledInFlight = true

        if (inFlight) {
          const outcome = await raceWithAbort(inFlight, budget.signal)
          settledInFlight = outcome.settled
        }

        if (this.abort.signal.aborted || this.suspendEpoch !== epoch || !this.needsClear) {return}

        const cleared = await raceWithAbort(
          clearPeerHost(clear, identity.deviceServiceId).then(() => true, () => false),
          budget.signal
        )

        if (settledInFlight && cleared.settled && cleared.value && !this.abort.signal.aborted && this.suspendEpoch === epoch) {
          this.needsClear = false
        }
      } finally {
        budget.cleanup()
      }
    }

    const task = run().catch(() => undefined)
    this.suspendClear = task

    return task
  }

  resume(): void {
    if (this.abort.signal.aborted) {return}

    if (this.suspended) {
      this.suspended = false
      this.suspendEpoch += 1
      this.awakeAbort = new AbortController()
    }

    this.retryAttempt = 0
    this.clearRetryTimer()
  }

  async stop(clear: PeerCall): Promise<void> {
    this.abort.abort()
    this.awakeAbort.abort()
    this.suspendEpoch += 1
    this.renewAgain = false
    this.clearRetryTimer()
    this.published = undefined
    const { link, accountKey, identity } = this.options

    const release = link.isHeld(accountKey, 'peer') || link.isPending(accountKey, 'peer')
      ? link.release('peer', { accountKey }).catch(() => undefined) : undefined

    // A late host_set must settle before the last clear. Local admission is already fenced.
    if (this.attempted) {
      await this.pending
      await this.suspendClear

      if (this.needsClear) {
        await clearPeerHost(clear, identity.deviceServiceId).catch(() => undefined)
        this.needsClear = false
      }
    }

    await release
  }
}
