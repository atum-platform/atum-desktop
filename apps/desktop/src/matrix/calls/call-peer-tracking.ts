/**
 * Contract `C-F11` (addendum §3.1): call peers in plain rooms are tracked in the crypto layer.
 *
 * matrix-js-sdk 42.4.0 encrypts to-device messages only for devices its OlmMachine already stores,
 * and only an encrypted room makes the OlmMachine track a user (rust-crypto/RoomEncryptor.ts:213-214).
 * No public API tracks a user. This file makes the same two calls the SDK makes for an encrypted
 * room, through two TypeScript-private members of RustCrypto. It is the ONLY file allowed to name
 * them (test F11-6). Success is never inferred from those calls: every verdict comes from the public
 * store read `getUserDeviceInfo(users, false)`. Retire with the upstream change of addendum §3.6.
 */
import { UserId } from '@matrix-org/matrix-sdk-crypto-wasm'
import type { MatrixClient } from 'matrix-js-sdk'

import type { CallPeerVerdict } from '../../../shared/matrix-call'

interface TrackingInternals {
  olmMachine?: { updateTrackedUsers?: (users: UserId[]) => Promise<void> }
  outgoingRequestsManager?: { doProcessOutgoingRequests?: () => Promise<void> }
}

export type CallRefusal = 'contract_broken' | 'keys_unavailable'

export class CallRefusedError extends Error {
  constructor(readonly code: CallRefusal) {
    super(code)
  }
}

export interface CallPeerTarget {
  userId: string
  deviceId?: string
}

type Client = Pick<MatrixClient, 'getCrypto'>

function trackingInternals(client: Client) {
  const internals = client.getCrypto() as unknown as TrackingInternals | undefined
  const track = internals?.olmMachine?.updateTrackedUsers
  const flush = internals?.outgoingRequestsManager?.doProcessOutgoingRequests

  if (typeof track !== 'function' || typeof flush !== 'function') {
    throw new CallRefusedError('contract_broken')
  }

  return {
    track: (users: string[]) =>
      track.call(
        internals!.olmMachine,
        users.map(user => new UserId(user))
      ),
    flush: () => flush.call(internals!.outgoingRequestsManager)
  }
}

/** Synchronous; runs before the session is joined, so a broken contract refuses before any membership exists. */
export function assertCallPeerTrackingContract(client: Client, session: { _onRTCSessionMemberUpdate?: unknown }) {
  trackingInternals(client)

  if (typeof session._onRTCSessionMemberUpdate !== 'function') {
    throw new CallRefusedError('contract_broken')
  }
}

/** One verdict per target. Throws only `contract_broken`. */
export async function ensureCallPeersReady<T extends CallPeerTarget>(client: Client, targets: readonly T[]) {
  const crypto = client.getCrypto()

  if (!crypto) {
    throw new CallRefusedError('contract_broken')
  }

  const users = [...new Set(targets.map(target => target.userId))]
  let devices = await crypto.getUserDeviceInfo(users, false)
  const untracked = users.filter(user => !devices.has(user))

  if (untracked.length > 0) {
    const internals = trackingInternals(client)

    // The SDK's own sequence for an encrypted room. Neither result means success: a resolved
    // flush proves nothing about `/keys/query`, and a rejection only means the manager stopped.
    // Either way the store re-read below is the only judge.
    await internals
      .track(untracked)
      .then(internals.flush)
      .catch(() => undefined)
    devices = await crypto.getUserDeviceInfo(users, false)
  }

  return targets.map(target => {
    const known = devices.get(target.userId)

    const verdict: CallPeerVerdict = !known
      ? 'contract_broken'
      : known.size === 0
        ? 'keys_unavailable'
        : target.deviceId === undefined || known.has(target.deviceId)
          ? 'ready'
          : 'key_target_unknown'

    return { ...target, verdict }
  })
}
