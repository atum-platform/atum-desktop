import { readBoundedText } from '../bounded-text'
import type { ManagedLinkAcquireTarget, WorkManagedLinkOwner } from '../sidecar/managed-link'
import { withLoopbackTimeout } from '../surface/provider-config'

import type { PeerBinding } from './admission'
import { clearPeerHost, type PeerCall, setPeerHost, tunnelOrigin, uuid } from './platform'
import type { PeerProver } from './proof'

const DEFAULT_TUNNEL_PROBE_TIMEOUT_MS = 5_000
const DEFAULT_SUSPEND_CLEAR_TIMEOUT_MS = 2_500
const DEFAULT_TUNNEL_RETRY_DELAYS_MS = [2_000, 4_000, 8_000, 12_000, 15_000, 15_000, 20_000, 20_000, 30_000, 30_000] as const
const TRANSIENT_TUNNEL_STATUSES = new Set([502, 503, 504, 522, 524, 530])

type ExternalProbeResult = 'ready' | 'retry' | 'rejected' | 'aborted'

type PeerWrite = (operation: string, body: Record<string, unknown>, signal: AbortSignal) => Promise<unknown>

async function bounded(timeoutMs: number, run: (signal: AbortSignal) => Promise<void>): Promise<void> {
  const controller = new AbortController()
  const { signal } = controller
  const expired = new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }))
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  timer.unref?.()

  try {
    await Promise.race([run(signal), expired])
  } finally {
    clearTimeout(timer)
  }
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

function isTransientPeerError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {return false}

  if ('status' in error && typeof error.status === 'number') {
    return error.status >= 500 || error.status === 429 || error.status === 408
  }

  if (error instanceof DOMException) {
    return error.name === 'TimeoutError'
  }

  if (error instanceof TypeError) {
    return !isRedirectError(error)
  }

  if (error instanceof Error) {
    if (error.name === 'TimeoutError') {return true}

    const code = (error as NodeJS.ErrnoException).code

    if (typeof code === 'string' && /^(?:ECONNRESET|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EPIPE|ENETUNREACH|EHOSTUNREACH|UND_ERR_)/u.test(code)) {
      return true
    }
  }

  return false
}

export interface PeerHostOptions extends Omit<ManagedLinkAcquireTarget, 'signal'> {
  identity: Omit<PeerBinding, 'environmentId'>
  link: WorkManagedLinkOwner
  call: PeerWrite
  /** Signs each host write with this Mac's enrolled key. Held for the clear still owed at sign-out or quit. */
  prove: PeerProver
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
  private stopped = false
  private awakeAbort = new AbortController()
  private suspended = false
  private suspendEpoch = 0
  private lastWrite: Promise<void> = Promise.resolve()
  private suspendClear: Promise<void> = Promise.resolve()
  private pending?: Promise<void>
  private published?: { binding: PeerBinding; endpoint: string; at: number }
  private lastBinding?: PeerBinding
  private renewAgain = false
  private needsClear = false
  private retryTimer?: ReturnType<typeof setTimeout>
  private retryAttempt = 0

  constructor(private readonly options: PeerHostOptions, private readonly now: () => number = Date.now) {}

  binding(): PeerBinding | undefined {
    const entry = this.published

    return entry && this.live() && this.now() < entry.at + 45 * 60_000 ? entry.binding : undefined
  }

  /**
   * The binding sessions were admitted under. Unlike `binding()`, which admits new peers, it survives a lease renewal:
   * re-proving the tunnel every 20 minutes must not cut peers already here. Sleep and stop end it.
   */
  sessionBinding(): PeerBinding | undefined {
    return this.live() ? this.lastBinding : undefined
  }

  private live() {
    return !this.stopped && !this.suspended && this.options.current()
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
    const attempt = AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])

    try {
      const response = await tunnelFetch(`${endpoint}/.well-known/t3/environment`, {
        method: 'GET',
        credentials: 'omit',
        redirect: 'error',
        signal: attempt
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

      const body = await readBoundedText(response, 16_384)

      if (signal.aborted || !this.liveFor(epoch)) {return 'aborted'}
      if (attempt.aborted) {return 'retry'}
      if (body.ok === false) {return body.code === 'unavailable' ? 'retry' : 'rejected'}

      const payload = JSON.parse(body.text) as { environmentId?: unknown } | null
      const parsed = uuid.safeParse(payload?.environmentId)

      return parsed.success && parsed.data === expectedEnvironmentId ? 'ready' : 'rejected'
    } catch (error) {
      if (signal.aborted || !this.liveFor(epoch)) {return 'aborted'}

      if (error instanceof SyntaxError || isRedirectError(error)) {return 'rejected'}

      return 'retry'
    }
  }

  private async publish(force: boolean, epoch: number, signal: AbortSignal) {
    const { link, identity, ownerFetch, workOrigin, call, prove } = this.options
    // Probe only after an earlier sleep's clear, so wake uses fresh evidence.
    await this.lastWrite
    if (!this.liveFor(epoch)) {return}
    let held: Awaited<ReturnType<WorkManagedLinkOwner['hold']>>

    try {
      held = await link.hold('peer', { ...this.options, signal, current: () => this.liveFor(epoch) })
    } catch (error) {
      if (this.liveFor(epoch) && !signal.aborted && isTransientPeerError(error)) {
        this.scheduleRetry(epoch)

        return
      }

      throw error
    }

    if (!this.liveFor(epoch)) {return}

    if (!held?.tunnelOrigin) {
      this.scheduleRetry(epoch)

      return
    }

    const endpoint = tunnelOrigin.parse(held.tunnelOrigin)
    const at = this.now()

    if (!force && this.published?.endpoint === endpoint && at - this.published.at < 20 * 60_000) {return}
    this.published = undefined

    let response: Response

    try {
      response = await ownerFetch(workOrigin + '/.well-known/t3/environment', {
        credentials: 'include', redirect: 'error', signal: withLoopbackTimeout(signal, 5_000)
      })
    } catch (error) {
      if (this.liveFor(epoch) && !signal.aborted && isTransientPeerError(error)) {
        this.scheduleRetry(epoch)

        return
      }

      throw error
    }

    if (response.status !== 200 || !this.liveFor(epoch)) {
      await response.body?.cancel().catch(() => undefined)

      if (this.liveFor(epoch) && (response.status >= 500 || response.status === 429 || response.status === 408)) {
        this.scheduleRetry(epoch)
      }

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

    const binding = { ...identity, environmentId }
    const setAt = this.now()

    this.needsClear = true

    const write = setPeerHost((operation, body) => call(operation, body, signal), prove, {
      deviceServiceId: identity.deviceServiceId, routeEpoch: identity.routeEpoch,
      environmentId, endpoint, expiresAtMs: setAt + 45 * 60_000
    }, identity.enrollmentEpoch, setAt)
    this.lastWrite = write.catch(() => undefined)

    try {
      await write
    } catch (error) {
      if (this.liveFor(epoch) && !signal.aborted && isTransientPeerError(error)) {
        this.scheduleRetry(epoch)

        return
      }

      throw error
    }

    if (this.liveFor(epoch)) {
      this.retryAttempt = 0
      this.clearRetryTimer()
      this.published = { binding, endpoint, at: setAt }
      this.lastBinding = binding
    }
  }

  suspend(clear: PeerWrite): Promise<void> {
    if (this.stopped || this.suspended) {return this.suspendClear}

    this.suspended = true
    this.suspendEpoch += 1
    this.renewAgain = false
    this.published = undefined
    this.lastBinding = undefined
    this.clearRetryTimer()
    this.awakeAbort.abort()

    if (!this.needsClear) {return this.suspendClear}

    const timeoutMs = this.options.suspendClearTimeoutMs ?? DEFAULT_SUSPEND_CLEAR_TIMEOUT_MS
    const { identity } = this.options

    // pending may include a queued wake refresh. Wait only for the actual write.
    // A slow set can outlast the caller's budget, but its trailing clear is still owed.
    this.lastWrite = this.lastWrite.then(() => {
      if (this.stopped || !this.needsClear) {return}

      return bounded(timeoutMs, async signal => {
        await clearPeerHost((operation, body) => clear(operation, body, signal), this.options.prove, identity.deviceServiceId)

        if (!signal.aborted) {this.needsClear = false}
      })
    }).catch(() => undefined)
    this.suspendClear = bounded(timeoutMs, () => this.lastWrite)

    return this.suspendClear
  }

  resume(): void {
    if (this.stopped) {return}

    if (this.suspended) {
      this.suspended = false
      this.suspendEpoch += 1
      this.awakeAbort = new AbortController()
    }

    this.retryAttempt = 0
    this.clearRetryTimer()
  }

  async stop(clear: PeerCall): Promise<void> {
    this.stopped = true
    this.awakeAbort.abort()
    this.suspendEpoch += 1
    this.renewAgain = false
    this.clearRetryTimer()
    this.published = undefined
    this.lastBinding = undefined
    const { link, accountKey, identity, prove } = this.options

    const release = link.isHeld(accountKey, 'peer') || link.isPending(accountKey, 'peer')
      ? link.release('peer', { accountKey }).catch(() => undefined) : undefined

    // A late host_set must settle before the last clear. Local admission is already fenced.
    await this.lastWrite
    if (this.needsClear) {
      await clearPeerHost(clear, prove, identity.deviceServiceId).catch(() => undefined)
      this.needsClear = false
    }

    await release
  }
}
