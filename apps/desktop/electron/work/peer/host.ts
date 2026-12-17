import type { ManagedLinkAcquireTarget, WorkManagedLinkOwner } from '../sidecar/managed-link'
import { withLoopbackTimeout } from '../surface/provider-config'

import type { PeerBinding } from './admission'
import { clearPeerHost, type PeerCall, setPeerHost, tunnelOrigin, uuid } from './platform'

export interface PeerHostOptions extends Omit<ManagedLinkAcquireTarget, 'signal'> {
  identity: Omit<PeerBinding, 'environmentId'>
  link: WorkManagedLinkOwner
  call: PeerCall
}

/** A publication belongs to one account, enrollment, route and verified child. */
export class PeerHost {
  private readonly abort = new AbortController()
  private pending?: Promise<void>
  private published?: { binding: PeerBinding; endpoint: string; at: number }
  private renewAgain = false
  private attempted = false

  constructor(private readonly options: PeerHostOptions, private readonly now: () => number = Date.now) {}

  binding(): PeerBinding | undefined {
    const entry = this.published

    return entry && this.live() && this.now() < entry.at + 45 * 60_000 ? entry.binding : undefined
  }

  private live() {
    return !this.abort.signal.aborted && this.options.current()
  }

  refresh(force = false): Promise<void> {
    if (!this.live()) {return Promise.resolve()}

    if (this.pending) {
      this.renewAgain ||= force

      return this.pending
    }

    this.pending = this.publish(force).catch(() => {
      this.published = undefined
    }).finally(() => {
      this.pending = undefined

      if (this.renewAgain && this.live()) {
        this.renewAgain = false

        return this.refresh(true)
      }
    })

    return this.pending
  }

  private async publish(force: boolean) {
    const { link, identity, ownerFetch, workOrigin, call } = this.options
    const { signal } = this.abort
    const held = await link.hold('peer', { ...this.options, signal, current: () => this.live() })

    if (!this.live()) {return}
    const endpoint = tunnelOrigin.parse(held?.tunnelOrigin)
    const at = this.now()

    if (!force && this.published?.endpoint === endpoint && at - this.published.at < 20 * 60_000) {return}
    this.published = undefined

    const response = await ownerFetch(workOrigin + '/.well-known/t3/environment', {
      credentials: 'include', redirect: 'error', signal: withLoopbackTimeout(signal, 5_000)
    })

    if (!response.ok || !this.live()) {return}
    const environmentId = uuid.parse((await response.json()).environmentId)

    if (!this.live()) {return}
    const binding = { ...identity, environmentId }

    this.attempted = true
    await setPeerHost(call, {
      deviceServiceId: identity.deviceServiceId, routeEpoch: identity.routeEpoch,
      environmentId, endpoint, expiresAtMs: at + 45 * 60_000
    }, identity.enrollmentEpoch, at)

    if (this.live()) {this.published = { binding, endpoint, at }}
  }

  async stop(clear: PeerCall): Promise<void> {
    this.abort.abort()
    this.published = undefined
    const { link, accountKey, identity } = this.options

    const release = link.isHeld(accountKey, 'peer') || link.isPending(accountKey, 'peer')
      ? link.release('peer', { accountKey }).catch(() => undefined) : undefined

    // A late host_set must settle before the last clear. Local admission is already fenced.
    if (this.attempted) {
      await this.pending
      await clearPeerHost(clear, identity.deviceServiceId).catch(() => undefined)
    }

    await release
  }
}
