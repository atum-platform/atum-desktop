/**
 * `F-10` (addendum §5): the one owner of a joined call. The session runs on the authenticated
 * adapter, so it cannot be one of `client.matrixRTC`'s sessions (those are built on the raw client
 * and stay read-only discovery). This function is therefore the only place that joins, leaves or
 * stops a session, and `teardown()` is the only exit.
 */
import { EventType, type MatrixEvent, type Room, RoomStateEvent } from 'matrix-js-sdk'
import { CryptoEvent } from 'matrix-js-sdk/lib/crypto-api'
import {
  type CallMembership,
  type JoinSessionConfig,
  MatrixRTCSession,
  MatrixRTCSessionEvent
} from 'matrix-js-sdk/lib/matrixrtc'

import {
  CALL_KEY_DEADLINE_MS,
  CALL_RING_LIFETIME_MS,
  type CallEndReason,
  type CallIntent,
  type CallKeyChannelMessage,
  type CallPeerStatus,
  type CallTransport
} from '../../../shared/matrix-call'

import { type CallKeyAdapterOptions, type CallRawClient, createCallKeyAdapter } from './call-key-adapter'
import { assertCallPeerTrackingContract, CallRefusedError, ensureCallPeersReady } from './call-peer-tracking'
import { CallTokenError, type CallTokenOptions, requestCallToken } from './call-token'

export type CallRoom = ConstructorParameters<typeof MatrixRTCSession>[1] & Pick<Room, 'getJoinedMembers'>

export interface CallSessionOptions extends Pick<CallKeyAdapterOptions, 'devicePolicy' | 'onError' | 'now'> {
  intent: CallIntent
  /** A 1:1 room rings; a group notifies (B5, B6). */
  notification: 'ring' | 'notification'
  transports: CallTransport[]
  /** The key channel to the UI window. Closed by `teardown()`. */
  keyChannel: (message: CallKeyChannelMessage) => void
  onEnded?: (reason: CallEndReason) => void
  /** SDK timing knobs (tests); never the ring lifetime or media-key management. */
  joinConfig?: Pick<JoinSessionConfig, 'useKeyDelay' | 'keyRotationGracePeriodMs' | 'delayedLeaveEventRestartMs'>
}

const CALL_STATE_TYPES = new Set<string>([EventType.GroupCallMemberPrefix, EventType.RTCSlot])

export async function startCallSession(raw: CallRawClient, room: CallRoom, options: CallSessionOptions) {
  const me = { userId: raw.getUserId()!, deviceId: raw.getDeviceId()! }
  const now = options.now ?? Date.now
  /** When each remote membership instance (`user|device|created_ts`) was first seen. */
  const firstSeen = new Map<string, { userId: string; deviceId: string; at: number }>()
  let live: MatrixRTCSession | undefined
  let keyChannel: CallSessionOptions['keyChannel'] | undefined = options.keyChannel
  let deadline: ReturnType<typeof setTimeout> | undefined
  let ending: Promise<boolean> | undefined
  const tokenAbort = new AbortController()

  const adapter = createCallKeyAdapter(raw, {
    roomId: room.roomId,
    liveMembers: () => live?.memberships ?? [],
    devicePolicy: options.devicePolicy,
    onError: options.onError,
    now,
    onChange: () => keyChannel?.({ type: 'peers', peers: peers() })
  })

  const session = new MatrixRTCSession(adapter.client as never, room, { application: 'm.call', id: 'ROOM' })
  live = session

  const peers = (): CallPeerStatus[] =>
    [...firstSeen.values()].map(({ userId, deviceId, at }) => {
      const { sent, received } = adapter.status(userId, deviceId)

      return { userId, deviceId, sent, received, failed: now() - at >= CALL_KEY_DEADLINE_MS && !(sent && received) }
    })

  try {
    assertCallPeerTrackingContract(raw, session)
    const others = room.getJoinedMembers().flatMap(({ userId }) => (userId === me.userId ? [] : [{ userId }]))
    const verdicts = others.length > 0 ? (await ensureCallPeersReady(raw, others)).map(each => each.verdict) : []

    if (verdicts.includes('contract_broken')) {
      throw new CallRefusedError('contract_broken')
    }

    // Nobody here could receive a key: the signature of a failed `/keys/query`.
    if (verdicts.length > 0 && verdicts.every(verdict => verdict === 'keys_unavailable')) {
      throw new CallRefusedError('keys_unavailable')
    }
  } catch (error) {
    adapter.dispose()
    await session.stop()
    throw error
  }

  // §3.1 deadline: one timer, re-armed for the next device still inside its 15 s.
  const checkDeadline = () => {
    clearTimeout(deadline)
    const statuses = peers()

    if (statuses.some(peer => peer.failed) && !statuses.some(peer => peer.sent && peer.received)) {
      return void teardown('secure_call_failed')
    }

    keyChannel?.({ type: 'peers', peers: statuses })
    const waits = [...firstSeen.values()].map(peer => peer.at + CALL_KEY_DEADLINE_MS - now()).filter(wait => wait > 0)
    deadline = waits.length > 0 ? setTimeout(checkDeadline, Math.min(...waits)) : undefined
  }

  const onRoomState = (event: MatrixEvent) =>
    event.getRoomId() === room.roomId &&
    CALL_STATE_TYPES.has(event.getType()) &&
    void session._onRTCSessionMemberUpdate()

  const onDevicesUpdated = (userIds: string[]) => adapter.concerns(userIds) && void adapter.flush()

  const onMemberships = (_old: CallMembership[], memberships: CallMembership[]) => {
    const remote = new Map(
      memberships
        .filter(m => m.sender !== me.userId || m.deviceId !== me.deviceId)
        .map(m => [`${m.sender}|${m.deviceId}|${m.createdTs()}`, { userId: m.sender, deviceId: m.deviceId, at: now() }])
    )

    for (const key of firstSeen.keys()) {
      if (!remote.delete(key)) {
        firstSeen.delete(key)
      }
    }

    remote.forEach((peer, key) => firstSeen.set(key, peer))
    checkDeadline()
    void adapter.flush()
  }

  const onKey = (key: Uint8Array, index: number, _membership: unknown, rtcBackendIdentity: string) =>
    keyChannel?.({ type: 'key', rtcBackendIdentity, index, key })

  const onFatal = () => void teardown('connection_lost')
  const onJoinState = (joined: boolean) => void (joined || teardown('connection_lost'))

  const detach = [
    listen(raw, RoomStateEvent.Events, onRoomState),
    listen(raw, CryptoEvent.DevicesUpdated, onDevicesUpdated),
    listen(session, MatrixRTCSessionEvent.MembershipsChanged, onMemberships),
    listen(session, MatrixRTCSessionEvent.EncryptionKeyChanged, onKey),
    listen(session, MatrixRTCSessionEvent.MembershipManagerError, onFatal),
    listen(session, MatrixRTCSessionEvent.JoinStateChanged, onJoinState)
  ]

  /**
   * Idempotent: the guard is set first, so a re-entrant or second call returns the same promise.
   * T1–T3 run synchronously and alone stop every key path; only then are the external callbacks
   * told, each isolated, and T4/T5 (orderly SDK cleanup) always run, whatever a callback threw.
   */
  function teardown(reason: CallEndReason = 'hung_up') {
    if (ending) {
      return ending
    }

    let cleaned!: () => void
    ending = new Promise<void>(resolve => (cleaned = resolve)).then(async () => {
      try {
        return await session.leaveRoomSession(5000) // T4: false after a fatal error cleared `activated`
      } finally {
        await session.stop() // T5
      }
    })

    try {
      tokenAbort.abort()
      adapter.dispose() // T1 (and T3's ledger, held keys and echo marks)
      detach.forEach(off => off()) // T2
      clearTimeout(deadline) // T3
      firstSeen.clear()
      live = undefined
      const channel = keyChannel
      keyChannel = undefined

      for (const notify of [() => channel?.({ type: 'closed' }), () => options.onEnded?.(reason)]) {
        try {
          notify()
        } catch (error) {
          try {
            options.onError?.(error)
          } catch {
            // A failing error reporter must not abort teardown either; T4/T5 still run below.
          }
        }
      }
    } finally {
      cleaned()
    }

    return ending
  }

  /** F-3, bound to this session: only once its own membership is acknowledged, checked against its identity. */
  async function token(request: Omit<CallTokenOptions, 'roomId' | 'userId' | 'deviceId' | 'identity'>) {
    const own = session.memberships.find(m => m.sender === me.userId && m.deviceId === me.deviceId)

    // `isJoined()` turns true when joining starts and an older own membership may sit in room state:
    // only an event ID returned for this session's own write unlocks a token.
    if (ending || !session.isJoined() || !own || !adapter.acknowledges(own.eventId)) {
      throw new CallTokenError('no_membership')
    }

    const signal = request.signal ? AbortSignal.any([tokenAbort.signal, request.signal]) : tokenAbort.signal

    return requestCallToken({ ...request, signal, roomId: room.roomId, ...me, identity: own.rtcBackendIdentity })
  }

  session.joinRTCSession({ ...me, memberId: `${me.userId}:${me.deviceId}` }, options.transports, undefined, {
    ...options.joinConfig,
    manageMediaKeys: true,
    notificationType: options.notification,
    callIntent: options.intent,
    notificationLifetimeMs: CALL_RING_LIFETIME_MS
  })

  return { session, adapter, peers, teardown, token }
}

export type CallSession = Awaited<ReturnType<typeof startCallSession>>

type Emitter = Record<'on' | 'off', (event: string, listener: (...args: never[]) => unknown) => unknown>

function listen(target: unknown, event: string, listener: (...args: never[]) => unknown) {
  ;(target as Emitter).on(event, listener)

  return () => void (target as Emitter).off(event, listener)
}
