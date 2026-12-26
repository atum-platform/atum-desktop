/**
 * The authenticated to-device adapter of Rev 3 §3.8 and addendum §3.1. `MatrixRTCSession` is built
 * on `adapter.client` instead of the raw client (its narrow client type allows it); every member
 * passes through except three:
 *
 * - `on`/`off(ClientEvent.ToDeviceEvent)`: the SDK's key handler trusts a claimed device and accepts
 *   plaintext (ToDeviceKeyTransport.ts:149-169), so it is never attached to the raw client. The
 *   adapter listens to `ReceivedToDeviceMessage` (which carries the Olm decryption result) and hands
 *   the handler only keys from a live member's own, store-known device.
 * - `encryptAndSendToDevice`: device exclusion (F-2) first, then an outbound ledger bound to each
 *   recipient's membership instance, `C-F11` readiness, and the two public halves of the client's
 *   method with a revalidation cutoff between them (disposal, membership instance, F-2). It never
 *   throws for an unserved device: the SDK would swallow it and mark it served.
 *
 * Send, redelivery flush, key echo and inbound evaluation share one promise queue. Ledger payloads
 * live in memory only and are never logged.
 */
import { ClientEvent, DeviceVerification, EventType, type MatrixClient, MatrixEvent } from 'matrix-js-sdk'
import type { CallMembership, MatrixRTCSession } from 'matrix-js-sdk/lib/matrixrtc'
import type { ToDevicePayload } from 'matrix-js-sdk/lib/models/ToDeviceMessage'
import type { ReceivedToDeviceMessage } from 'matrix-js-sdk/lib/sync-accumulator'

import { CALL_KEY_DEADLINE_MS, type CallKeyRefusal } from '../../../shared/matrix-call'
import type { MatrixDeviceIsolation } from '../../../shared/matrix-device-isolation'

import { ensureCallPeersReady } from './call-peer-tracking'

/** The session's narrow client, plus the two public halves of `encryptAndSendToDevice`. */
export type CallRawClient = ConstructorParameters<typeof MatrixRTCSession>[0] &
  Pick<MatrixClient, 'getCrypto' | 'queueToDevice'>

/** F-2 verdict for one device: `unknown` (not in the local store yet) stays pending and is retried. */
export type CallDevicePolicy = (userId: string, deviceId: string) => Promise<'allowed' | 'excluded' | 'unknown'>

/**
 * Atum's effective device policy for media keys, the same rule as Megolm room keys
 * (device-isolation.ts:12-16): `signed` sends only to owner-signed devices (OnlySignedDevicesIsolationMode);
 * otherwise unverified devices are excluded unless key sharing is `all` (globalBlacklistUnverifiedDevices).
 * A blocked device is always excluded.
 */
export function atumDevicePolicy(
  raw: Pick<MatrixClient, 'getCrypto'>,
  isolation: MatrixDeviceIsolation,
  keySharing: 'verified' | 'all' | undefined
): CallDevicePolicy {
  return async (userId, deviceId) => {
    const crypto = raw.getCrypto()!
    const device = (await crypto.getUserDeviceInfo([userId], false)).get(userId)?.get(deviceId)

    if (!device) {
      return 'unknown'
    }

    if (device.verified === DeviceVerification.Blocked) {
      return 'excluded'
    }

    const status =
      isolation === 'signed' || keySharing !== 'all' ? await crypto.getDeviceVerificationStatus(userId, deviceId) : null

    const allowed =
      isolation === 'signed' ? status?.signedByOwner === true : keySharing === 'all' || status?.isVerified() === true

    return allowed ? 'allowed' : 'excluded'
  }
}

export interface CallKeyAdapterOptions {
  roomId: string
  /** The session's live memberships (`session.memberships`). */
  liveMembers: () => readonly Pick<CallMembership, 'sender' | 'deviceId' | 'createdTs'>[]
  /** Atum's device-exclusion policy (F-2), evaluated on first send, every retry, every echo and at enqueue. */
  devicePolicy: CallDevicePolicy
  /** A device's send or receive state changed. */
  onChange?: () => void
  /** A send failed inside the SDK (not an unready device): reported, retried by the next flush. */
  onError?: (error: unknown) => void
  now?: () => number
}

/** The newest payload addressed to one device, for one membership instance (its `created_ts`). */
interface LedgerEntry {
  userId: string
  deviceId: string
  membershipTs: number
  type: string
  content: ToDevicePayload
  delivered: boolean
}

/** A held key keeps why it was held and, when it had one, the sender's membership instance then. */
type Held = {
  message: ReceivedToDeviceMessage
  at: number
  reason: 'sender_device_unknown' | 'no_live_membership'
  membershipTs?: number
}

const HELD_CAP = 32
const at = (userId: string, deviceId: string) => JSON.stringify([userId, deviceId])
type Handler = (event: MatrixEvent) => void

export function createCallKeyAdapter(raw: CallRawClient, options: CallKeyAdapterOptions) {
  const now = options.now ?? Date.now
  const handlers = new Set<Handler>()
  const ledger = new Map<string, LedgerEntry>()
  /** Inbound health, per membership instance: the user/device pair and its creation time. */
  const received = new Set<string>()
  const echoed = new Set<string>()
  const refusals: Partial<Record<CallKeyRefusal, number>> = {}
  let held: Held[] = []
  let queue = Promise.resolve()
  let disposed = false

  // A failed task is reported, never rethrown: the SDK swallows send errors and marks targets served.
  const enqueue = (task: () => Promise<void>) => (queue = queue.then(task).catch(error => options.onError?.(error)))
  const refuse = (reason: CallKeyRefusal) => void (refusals[reason] = (refusals[reason] ?? 0) + 1)

  const live = (userId: string, deviceId: string) =>
    options.liveMembers().find(member => member.sender === userId && member.deviceId === deviceId)

  /** The entry still addresses the device's current live membership instance. */
  const current = (entry: LedgerEntry) => live(entry.userId, entry.deviceId)?.createdTs() === entry.membershipTs

  /** F-2 and membership: confirmed-excluded or departed entries leave the ledger; unknown ones stay pending. */
  async function authorized(entries: readonly LedgerEntry[]) {
    const allowed = new Set<LedgerEntry>()

    for (const entry of entries) {
      const verdict = current(entry) ? await options.devicePolicy(entry.userId, entry.deviceId) : 'excluded'

      if (verdict === 'allowed') {
        allowed.add(entry)
      } else if (verdict === 'excluded' && ledger.get(at(entry.userId, entry.deviceId)) === entry) {
        ledger.delete(at(entry.userId, entry.deviceId))
      }
    }

    return allowed
  }

  /** Send steps 2–5. First sends, ledger retries and key echoes all take this one path. */
  async function deliver(type: string, content: ToDevicePayload, entries: readonly LedgerEntry[]) {
    const ready = (await ensureCallPeersReady(raw, entries)).filter(entry => entry.verdict === 'ready')
    const readyKeys = new Set(ready.map(r => at(r.userId, r.deviceId)))

    const targets = [
      ...(await authorized(entries.filter(entry => readyKeys.has(at(entry.userId, entry.deviceId)))))
    ]

    if (!disposed && targets.length > 0) {
      const targetsByKey = new Map<string, LedgerEntry>()

      for (const entry of targets) {
        const key = at(entry.userId, entry.deviceId)

        if (!targetsByKey.has(key)) {
          targetsByKey.set(key, entry)
        }
      }

      const batch = await raw.getCrypto()!.encryptToDeviceMessages(type, targets, content)

      // Each recipient gets its own boundary: its final F-2 verdict, then synchronously disposal, the
      // same live membership instance and the newest payload, and its own `queueToDevice` call in the
      // same tick. A verdict is never reused across another recipient's await.
      for (const message of batch.batch) {
        const entry = targetsByKey.get(at(message.userId, message.deviceId))
        const allowed = entry && (await authorized([entry])).has(entry)

        if (allowed && !disposed && current(entry) && ledger.get(at(entry.userId, entry.deviceId)) === entry) {
          const queued = raw.queueToDevice({ eventType: batch.eventType, batch: [message] })

          // Delivered only once the SDK's queue has stored it; a failed write stays undelivered for the
          // next flush, is reported, and never stops the remaining recipients.
          try {
            await queued

            if (!disposed && ledger.get(at(entry.userId, entry.deviceId)) === entry) {
              entry.delivered = true
            }
          } catch (error) {
            options.onError?.(error)
          }
        }
      }
    }

    options.onChange?.()
  }

  const encryptAndSendToDevice: MatrixClient['encryptAndSendToDevice'] = (type, targets, content) =>
    enqueue(async () => {
      const entries: LedgerEntry[] = []

      for (const { userId, deviceId } of targets) {
        const membership = live(userId, deviceId)

        // F-2 first: a device the store holds and the policy refuses is never recorded or sent to.
        if (membership && (await options.devicePolicy(userId, deviceId)) !== 'excluded') {
          entries.push({ userId, deviceId, membershipTs: membership.createdTs(), type, content, delivered: false })
        }
      }

      if (!disposed && entries.length > 0) {
        entries.forEach(entry => ledger.set(at(entry.userId, entry.deviceId), entry))
        await deliver(type, content, entries)
      }
    })

  async function evaluate(message: ReceivedToDeviceMessage, receivedAt: number, heldAs?: Held) {
    const heldFor = heldAs?.reason
    const info = message.encryptionInfo
    const content = message.message.content as { room_id?: unknown; member?: { claimed_device_id?: unknown } }
    const late = now() - receivedAt > CALL_KEY_DEADLINE_MS

    const early: CallKeyRefusal | undefined = !info
      ? 'plaintext'
      : !info.senderDevice
        ? 'no_sender_device'
        : content.room_id !== options.roomId
          ? 'wrong_room'
          : content.member?.claimed_device_id !== info.senderDevice
            ? 'claimed_device_mismatch'
            : // A key first held for lack of a membership expires 15 s after receipt, whatever exists now.
              heldFor === 'no_live_membership' && late
              ? 'no_live_membership'
              : undefined

    if (early || !info?.senderDevice) {
      return refuse(early ?? 'no_sender_device')
    }

    // Store only: never `downloadUncached`, an HTTP read that bypasses the store.
    const devices = await raw.getCrypto()!.getUserDeviceInfo([info.sender], false)
    const stored = devices.get(info.sender)?.get(info.senderDevice)?.getIdentityKey()
    const membership = live(info.sender, info.senderDevice)
    const expiredNow = now() - receivedAt > CALL_KEY_DEADLINE_MS

    if (disposed) {
      return
    }

    // Re-checked after the store read: the 15 s window may have closed while it was in flight.
    if (heldFor === 'no_live_membership' && expiredNow) {
      return refuse('no_live_membership')
    }

    // A key held for an unknown device belongs to the membership instance it arrived under.
    if (heldAs?.membershipTs !== undefined && membership?.createdTs() !== heldAs.membershipTs) {
      return refuse('membership_replaced')
    }

    if (stored !== undefined && stored !== info.senderCurve25519KeyBase64) {
      return refuse('identity_key_mismatch')
    }

    if (stored === undefined || !membership) {
      // Authenticated, but the store or the membership is not there yet: held, never installed.
      // A device unknown to the store is held while its membership lives; otherwise for 15 s.
      const reason = heldFor ?? (membership ? 'sender_device_unknown' : 'no_live_membership')
      const membershipTs = heldAs?.membershipTs ?? (reason === 'sender_device_unknown' ? membership?.createdTs() : undefined)
      const expired = !membership && expiredNow

      return expired || held.length >= HELD_CAP
        ? refuse(expired ? 'no_live_membership' : 'held_queue_full')
        : void held.push({ message, at: receivedAt, reason, membershipTs })
    }

    const event = new MatrixEvent({ ...message.message, sender: info.sender })
    // Flagged encrypted the way the SDK's sync flags the deprecated event (sync.ts:2072).
    event.makeEncrypted(EventType.RoomMessageEncrypted, { ciphertext: '' }, stored, '')
    handlers.forEach(handler => handler(event))
    const mark = `${at(info.sender, info.senderDevice)}|${membership.createdTs()}`
    received.add(mark)
    options.onChange?.()
    // Key echo: once per peer membership instance, re-send the newest payload already addressed to
    // that instance, through the same authorization path as every other send.
    const entry = ledger.get(at(info.sender, info.senderDevice))

    if (entry && entry.membershipTs === membership.createdTs() && !echoed.has(mark)) {
      echoed.add(mark)
      await deliver(entry.type, entry.content, [entry])
    }
  }

  const onReceived = (message: ReceivedToDeviceMessage) => {
    if (!disposed && message.message.type === EventType.CallEncryptionKeysPrefix) {
      const receivedAt = now()
      void enqueue(() => evaluate(message, receivedAt))
    }
  }

  /** Event IDs returned for this session's own non-empty membership writes (never pre-existing state). */
  const acknowledged = new Set<string>()
  const ownKey = (stateKey: string) => stateKey.includes(`${raw.getUserId()}_${raw.getDeviceId()}_`)

  const overrides: Record<PropertyKey, unknown> = {
    encryptAndSendToDevice,
    async sendStateEvent(...args: Parameters<MatrixClient['sendStateEvent']>) {
      const [, type, content, stateKey] = args
      const response = await raw.sendStateEvent(...args)
      const own = type === EventType.GroupCallMemberPrefix && ownKey(stateKey ?? '')

      if (own && Object.keys(content as object).length > 0 && !disposed) {
        acknowledged.add(response.event_id)
      } else if (own) {
        acknowledged.clear()
      }

      return response
    },
    on(event: string, handler: Handler) {
      if (event !== ClientEvent.ToDeviceEvent) {
        raw.on(event as never, handler as never)
      } else if (!disposed) {
        if (handlers.size === 0) {
          raw.on(ClientEvent.ReceivedToDeviceMessage, onReceived)
        }

        handlers.add(handler)
      }

      return client
    },
    off(event: string, handler: Handler) {
      if (event !== ClientEvent.ToDeviceEvent) {
        raw.off(event as never, handler as never)
      } else if (handlers.delete(handler) && handlers.size === 0) {
        raw.off(ClientEvent.ReceivedToDeviceMessage, onReceived)
      }

      return client
    }
  }

  const client: CallRawClient = new Proxy(raw, {
    get(target, property, receiver) {
      if (property in overrides) {
        return overrides[property]
      }

      const value = Reflect.get(target, property, receiver)

      return typeof value === 'function' ? value.bind(target) : value
    }
  })

  return {
    client,
    /** Redelivery (addendum §3.1), on `DevicesUpdated` and on every `MembershipsChanged`. */
    flush: () =>
      enqueue(async () => {
        for (const [key, entry] of ledger) {
          if (!current(entry)) {
            ledger.delete(key)
          } else if (!entry.delivered && !disposed) {
            await deliver(entry.type, entry.content, [entry])
          }
        }

        const pending = held
        held = []

        for (const item of pending) {
          if (!disposed) {
            await evaluate(item.message, item.at, item)
          }
        }
      }),
    /** Whether a `DevicesUpdated` for these users concerns this call. */
    concerns: (userIds: readonly string[]) =>
      [...ledger.values()].some(entry => !entry.delivered && userIds.includes(entry.userId)) ||
      held.some(item => userIds.includes(item.message.encryptionInfo!.sender)),
    /** Both directions for the device's current membership instance only. */
    status: (userId: string, deviceId: string) => {
      const ts = live(userId, deviceId)?.createdTs()
      const entry = ledger.get(at(userId, deviceId))

      return {
        sent: ts !== undefined && entry?.membershipTs === ts && entry.delivered,
        received: ts !== undefined && received.has(`${at(userId, deviceId)}|${ts}`)
      }
    },
    /** T1 + T3 of `teardown()`. Synchronous; afterwards nothing is enqueued, installed or flushed. */
    dispose() {
      disposed = true
      raw.off(ClientEvent.ReceivedToDeviceMessage, onReceived)
      handlers.clear()
      ledger.clear()
      held = []
      echoed.clear()
      received.clear()
      acknowledged.clear()
    },
    /** Whether this event ID was returned for one of this session's own membership writes. */
    acknowledges: (eventId: string | undefined) => eventId !== undefined && acknowledged.has(eventId),
    idle: () => queue,
    stats: () => ({ refusals: { ...refusals }, ledger: ledger.size, held: held.length, echoMarks: echoed.size })
  }
}

export type CallKeyAdapter = ReturnType<typeof createCallKeyAdapter>
