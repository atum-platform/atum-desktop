import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { dirname } from 'node:path'

import { z } from 'zod'

import { readJson, writeFileDurably } from '../session/files'

import { PEER_REVOKED_REASONS, type PeerRevokedReason, type PeerSessionBinding } from './binding'
import { LOWERCASE_UUID_RE } from './jwks'

const uuid = z.string().regex(LOWERCASE_UUID_RE)
const epoch = z.number().int().nonnegative()

/**
 * Peer access this Mac no longer allows. Work ends every peer grant, session, ticket and child grant it issued before
 * `issuedBefore` whose kept binding names this target and caller, except one that already carries the `keep` epochs.
 * It names peer bindings only: Work's own MCP credentials have separate custody and are never part of it.
 */
const revocation = z.strictObject({
  id: uuid,
  owner: uuid,
  targetDeviceId: uuid,
  /** Null: every peer of this target, phones included. */
  callerDeviceId: uuid.nullable(),
  keep: z.union([
    z.strictObject({ callerEnrollmentEpoch: epoch }),
    z.strictObject({ targetEnrollmentEpoch: epoch, targetRouteEpoch: epoch })
  ]).nullable(),
  /** Epoch milliseconds on this Mac, which also stamps the sessions. */
  issuedBefore: z.number().int().positive(),
  reason: z.enum(PEER_REVOKED_REASONS)
})

const self = z.strictObject({ owner: uuid, deviceServiceId: uuid, enrollmentEpoch: epoch, routeEpoch: epoch })

const journal = z.strictObject({
  version: z.literal(1),
  self: self.optional(),
  peers: z.record(uuid, epoch).optional(),
  owed: z.array(revocation).max(128)
})

export type PeerRevocation = z.infer<typeof revocation>
export type PeerSelf = z.infer<typeof self>

const MAX_OWED = 64
/** No peer session or platform binding lives longer than 30 days, so an older entry has nobody left to end. */
const OWED_LIFE_MS = 31 * 86_400_000
/** The platform's fixed assertion life, which dates a binding from its expiry. */
const ASSERTION_LIFE_MS = 90_000

const sameKeep = (a: PeerRevocation['keep'], b: PeerRevocation['keep']) => JSON.stringify(a) === JSON.stringify(b)

/**
 * The journal of peer access still owed an end, one per account home. A revocation is stored before it is sent and
 * leaves only once Work confirms it, so a crash, a stopped child or an older Work never loses one. It also remembers
 * which Macs and epochs were last confirmed, so a removal made while this app was closed is still noticed.
 */
export class PeerRevocations {
  private state: z.infer<typeof journal>
  private unreadable = false
  private pending?: Promise<boolean>

  constructor(
    private readonly file: string,
    private readonly now: () => number = Date.now,
    private readonly log: (line: string) => void = () => undefined
  ) {
    this.state = { version: 1, owed: [] }

    try {
      const value = readJson(file)

      if (value !== undefined) {this.state = journal.parse(value)}
    } catch {
      this.unreadable = true
      log('[atum-work] peer_revocations_unreadable')
    }
  }

  owed(): readonly PeerRevocation[] {
    return this.state.owed
  }

  private save(): void {
    // No Work home, no Work sessions to end. Never bring a deleted home back.
    if (!existsSync(dirname(this.file))) {return}

    try {
      writeFileDurably(this.file, JSON.stringify(this.state))
    } catch {
      // Still owed in memory. Work's own online check refuses these peers either way.
      this.log('[atum-work] peer_revocations_not_saved')
    }
  }

  revoke(
    target: Pick<PeerSelf, 'owner' | 'deviceServiceId'>,
    reason: PeerRevokedReason,
    callerDeviceId: string | null = null,
    keep: PeerRevocation['keep'] = null
  ): void {
    const parsed = revocation.safeParse({
      id: randomUUID(), owner: target.owner, targetDeviceId: target.deviceServiceId, callerDeviceId, keep,
      issuedBefore: this.now(), reason
    })

    if (!parsed.success) {
      this.log('[atum-work] peer_revocation_invalid')

      return
    }

    const entry = parsed.data

    const superseded = (old: PeerRevocation) => old.owner === entry.owner &&
      old.targetDeviceId === entry.targetDeviceId &&
      (entry.callerDeviceId === null || old.callerDeviceId === entry.callerDeviceId) &&
      (entry.keep === null || sameKeep(old.keep, entry.keep))

    const owed = this.state.owed.filter(old => !superseded(old) && old.issuedBefore > entry.issuedBefore - OWED_LIFE_MS)

    // Past the bound, every peer of this target pairs again instead of one being forgotten.
    this.state.owed = owed.length >= MAX_OWED
      ? [...owed.filter(old => old.targetDeviceId !== entry.targetDeviceId).slice(0, MAX_OWED - 1),
          { ...entry, callerDeviceId: null, keep: null }]
      : [...owed, entry]
    this.save()
  }

  /** Why this binding already ended here. Work's own check learns of it even when Work never confirmed the notice. */
  endedReason(binding: PeerSessionBinding): PeerRevokedReason | undefined {
    return this.state.owed.find(({ callerDeviceId, issuedBefore, keep, owner, targetDeviceId }) =>
      owner === binding.owner && targetDeviceId === binding.targetDeviceId &&
      (callerDeviceId === null || callerDeviceId === binding.callerDeviceId) &&
      binding.expiresAt - ASSERTION_LIFE_MS <= issuedBefore &&
      !(keep && Object.entries(keep).every(([field, value]) => binding[field as keyof PeerSessionBinding] === value))
    )?.reason
  }

  /** Every peer of the Mac this home last served as. Nothing to end when it never started a peer session. */
  revokeAll(reason: PeerRevokedReason): void {
    if (this.state.self) {this.revoke(this.state.self, reason)}
  }

  /** This Mac's own enrollment and route, as each peer session starts. */
  observeSelf(next: PeerSelf): void {
    const previous = this.state.self

    if (this.unreadable) {
      this.unreadable = false
      this.revoke(next, 'session_revoked')
    } else if (previous && previous.deviceServiceId !== next.deviceServiceId) {
      this.state.peers = undefined
      this.revoke(previous, 'device_removed')
    } else if (previous && (previous.enrollmentEpoch !== next.enrollmentEpoch || previous.routeEpoch !== next.routeEpoch)) {
      this.revoke(next, previous.enrollmentEpoch === next.enrollmentEpoch ? 'route_changed' : 'epoch_changed', null, {
        targetEnrollmentEpoch: next.enrollmentEpoch, targetRouteEpoch: next.routeEpoch
      })
    }

    if (JSON.stringify(previous) !== JSON.stringify(next)) {
      this.state.self = { ...next }
      this.save()
    }
  }

  /** A directory the platform confirmed. `complete` is false when a row could not be read: nobody is gone then. */
  observeDirectory(
    target: Pick<PeerSelf, 'owner' | 'deviceServiceId'>,
    peers: readonly { deviceServiceId: string; enrollmentEpoch: number; companyRestricted?: boolean }[],
    complete: boolean
  ): void {
    const known = this.state.peers ?? {}
    const restricted = new Set(peers.filter(peer => peer.companyRestricted).map(peer => peer.deviceServiceId))
    const next = Object.fromEntries(peers.filter(peer => !peer.companyRestricted)
      .map(peer => [peer.deviceServiceId, peer.enrollmentEpoch]))

    for (const [id, enrollmentEpoch] of Object.entries(known)) {
      if (restricted.has(id)) {
        this.revoke(target, 'company_restricted', id)
      } else if (next[id] === undefined) {
        if (complete) {
          this.revoke(target, 'device_removed', id)
        } else {
          next[id] = enrollmentEpoch
        }
      } else if (next[id] !== enrollmentEpoch) {
        this.revoke(target, 'epoch_changed', id, { callerEnrollmentEpoch: next[id] })
      }
    }

    const ids = Object.keys(next)

    if (ids.length !== Object.keys(known).length || ids.some(id => known[id] !== next[id])) {
      this.state.peers = next
      this.save()
    }
  }

  /** Hands every owed revocation to Work. `send` answers true only once Work has confirmed that one. */
  flush(send: (entry: PeerRevocation) => Promise<boolean>): Promise<boolean> {
    this.pending ??= this.drain(send).finally(() => {this.pending = undefined})

    return this.pending
  }

  private async drain(send: (entry: PeerRevocation) => Promise<boolean>): Promise<boolean> {
    for (let entry = this.state.owed[0]; entry; entry = this.state.owed[0]) {
      const { id } = entry

      if (!(await send(entry).catch(() => false))) {
        this.log('[atum-work] peer_revocation_owed')

        return false
      }

      this.state.owed = this.state.owed.filter(old => old.id !== id)
      this.save()
    }

    return true
  }
}

export const PEER_REVOKE_PATH = '/atum-work/desktop-peer/revoke'

/** Desktop to its own Work child, over loopback, with the connector's secret. Safe to repeat. */
export function peerRevocationSender(
  origin: string, secret: string, request: typeof fetch = fetch, timeoutMs = 2_500
): (entry: PeerRevocation) => Promise<boolean> {
  return async entry => {
    const response = await request(new URL(PEER_REVOKE_PATH, origin), {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
      body: JSON.stringify({ version: 1, ...entry })
    })

    await response.body?.cancel().catch(() => undefined)

    // An older Work answers 404 (or its page): not a confirmation, so it stays owed until Work can act on it.
    return response.status === 204
  }
}
