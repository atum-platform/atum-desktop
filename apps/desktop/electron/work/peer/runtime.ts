import { z } from 'zod'

import { readBoundedText } from '../bounded-text'
import { securePeerOrigin } from '../session/view-policy'
import type { WorkPeerEnvironmentEntry, WorkPeerEnvironmentsSnapshot } from '../sidecar/peer-contract'

import { mintPeerAssertion, type Peer, type PeerCall, readPeers, tunnelOrigin, uuid } from './platform'
import type { PeerProver } from './proof'

const exchange = z.object({
  bootstrapToken: z.string().min(1).max(8192).regex(/^[!-~]+$/u),
  environmentId: uuid, expiresAtMs: z.number().int().positive()
})

const empty: WorkPeerEnvironmentsSnapshot = { revision: 0, peers: [] }
const refreshMargin = 10_000

function liveHost(peer: Peer, now: number): boolean {
  return !peer.companyRestricted && peer.livenessState !== 'sleeping' && peer.livenessState !== 'offline' && peer.reachable &&
    !!peer.environmentId && !!peer.routeEpoch && tunnelOrigin.safeParse(peer.endpoint).success &&
    !!peer.expiresAtMs && peer.expiresAtMs > now
}

function peerKey(peer: Peer): string {
  return JSON.stringify([peer.deviceServiceId, peer.enrollmentEpoch, peer.routeEpoch, peer.environmentId, peer.endpoint])
}

/** One instance per signed-in enrollment and Work child. No durable or cross-account tokens. */
export class WorkPeerRuntime {
  private snapshot = empty
  private hosts: readonly Peer[] = []
  private disposed = false
  private pending?: Promise<WorkPeerEnvironmentsSnapshot>
  private cache = new Map<string, z.infer<typeof exchange>>()
  private forceExchange = false
  private readAt = -Infinity

  constructor(
    private readonly deviceServiceId: string,
    private readonly isCurrent: () => boolean,
    private readonly call: PeerCall,
    private readonly prove: PeerProver,
    private readonly request: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
    /** Each directory the platform confirmed. A failed read is not a directory and never reaches it. */
    private readonly onDirectory?: (peers: readonly Peer[], complete: boolean) => void
  ) {}

  private current(): boolean {
    return !this.disposed && this.isCurrent()
  }

  dispose(): void {
    this.disposed = true
    this.clear()
  }

  private clear(): void {
    this.hosts = []
    this.cache.clear()
    this.snapshot = empty
  }

  isAllowedPeerUrl(url: string): boolean {
    const origin = securePeerOrigin(url)

    if (!origin || !this.current()) {return false}
    // A consumed bootstrap token can expire while the authenticated peer session is still live.
    const now = this.now()

    return this.hosts.some(host => host.endpoint === origin && liveHost(host, now) && this.cache.has(peerKey(host)))
  }

  get(): Promise<WorkPeerEnvironmentsSnapshot> {
    if (!this.current()) {return Promise.resolve(empty)}
    const now = this.now()

    if (now - this.readAt >= 30_000 || this.snapshot.peers.some(p =>
      p.status === 'ready' && p.bootstrapExpiresAtMs <= now + refreshMargin)) {
      return this.refresh()
    }

    return Promise.resolve(this.snapshot)
  }

  refresh(force = false): Promise<WorkPeerEnvironmentsSnapshot> {
    if (!this.current()) {return Promise.resolve(empty)}
    // Pairing credentials are one-use. A refresh racing a periodic directory read
    // must bypass its cached token while sharing the same platform request.
    this.forceExchange ||= force
    this.pending ??= this.discover().catch(() => {
      // Includes 400/404 during a staggered rollout. Never retain credentials on a failed read.
      this.clear()
      this.readAt = this.now()

      return empty
    }).finally(() => {
      this.pending = undefined
      this.forceExchange = false
    })

    return this.pending
  }

  private async discover(): Promise<WorkPeerEnvironmentsSnapshot> {
    const directory = await readPeers(this.call, this.deviceServiceId)

    if (!this.current()) {return empty}
    // Revoke missing hosts immediately, even while another peer's exchange is pending.
    this.hosts = directory.peers
    this.onDirectory?.(directory.peers, directory.complete)
    const next = new Map<string, z.infer<typeof exchange>>()
    const forced = this.forceExchange
    let peers = await Promise.all(directory.peers.map(peer => this.resolve(peer, next, forced)))

    if (!forced && this.forceExchange && this.current() && [...next].some(([key, token]) => token === this.cache.get(key))) {
      next.clear()
      peers = await Promise.all(directory.peers.map(peer => this.resolve(peer, next, true)))
    }

    if (!this.current()) {return empty}
    this.cache = next
    this.readAt = this.now()
    // Another peer may have used the whole timeout while a cached token was expiring.
    this.snapshot = {
      revision: directory.revision, complete: directory.complete,
      peers: peers.map(entry => entry.status === 'ready' && entry.bootstrapExpiresAtMs <= this.readAt
        ? {
            id: entry.id, label: entry.label, livenessState: entry.livenessState, environmentId: entry.environmentId,
            reachable: false, status: 'unavailable', httpBaseUrl: null, wsBaseUrl: null
          }
        : entry)
    }

    return this.snapshot
  }

  private async resolve(peer: Peer, next: typeof this.cache, force: boolean): Promise<WorkPeerEnvironmentEntry> {
    const { deviceServiceId: id, displayName: label, livenessState, environmentId, endpoint } = peer

    const policy = peer.companyRestricted === undefined ? {} : { companyRestricted: peer.companyRestricted }
    const inactive = (status: WorkPeerEnvironmentEntry['status']): WorkPeerEnvironmentEntry => ({
      ...policy, id, label, livenessState, environmentId, reachable: false, status, httpBaseUrl: null, wsBaseUrl: null
    })

    if (peer.companyRestricted) {return inactive('unavailable')}
    if (livenessState === 'sleeping' || livenessState === 'offline') {return inactive(livenessState)}

    if (!liveHost(peer, this.now())) {return inactive('unavailable')}

    const key = peerKey(peer)
    let token = !force && this.cache.get(key)

    try {
      if (!token || token.expiresAtMs <= this.now() + refreshMargin) {
        const minted = await mintPeerAssertion(this.call, this.prove, this.deviceServiceId, peer)
        const expires = minted.expiresAt < 1e12 ? minted.expiresAt * 1000 : minted.expiresAt

        if (!this.current() || expires <= this.now() || peer.expiresAtMs <= this.now()) {return inactive('unavailable')}

        const response = await this.request(endpoint + '/api/atum/desktop-peer/exchange', {
          method: 'POST', credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(5_000),
          headers: { 'content-type': 'application/json' }, body: JSON.stringify({ assertion: minted.assertion })
        })

        if (!response.ok) {
          await response.body?.cancel()

          return inactive(response.status === 404 || response.status === 405 ? 'needs_update' : 'unavailable')
        }

        const body = await readBoundedText(response, 16_384)

        if (!body.ok) {return inactive('unavailable')}
        token = exchange.parse(JSON.parse(body.text))
      }

      const bootstrapExpiresAtMs = Math.min(token.expiresAtMs, peer.expiresAtMs)

      if (token.environmentId !== environmentId || bootstrapExpiresAtMs <= this.now()) {return inactive('unavailable')}
      next.set(key, token)

      return {
        ...policy, id, label, livenessState, environmentId, reachable: true, status: 'ready',
        httpBaseUrl: endpoint, wsBaseUrl: 'wss://' + new URL(endpoint).host,
        bootstrapToken: token.bootstrapToken, bootstrapExpiresAtMs
      }
    } catch {
      return inactive('unavailable')
    }
  }
}
