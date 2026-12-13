/**
 * Human-to-human calls (REQ-CALLS-VIDEO-MATRIX-RTC-01, Rev 3 + addendum Rev 3): the contract the
 * SDK-window signalling (D1) shares with the call engine (D2), the call UI (D3) and the window
 * policy (D4). Types and constants only; no behaviour. Media keys cross windows only on the key
 * channel, are never logged and never persisted.
 */

export const CALL_DECLINE_EVENT = 'org.matrix.msc4310.rtc.decline'
export const CALL_MEMBER_EVENT = 'org.matrix.msc3401.call.member'
/** F-7: every ring is sent with this lifetime, and receivers cap any ring at it. */
export const CALL_RING_LIFETIME_MS = 30_000
/** Addendum §3.1: a remote device still without keys both ways after this is shown as failed. */
export const CALL_KEY_DEADLINE_MS = 15_000
export const CALL_TOKEN_PATH = '/_synapse/client/atum/rtc/v1/get_token'
export const CALL_ENABLE_PATH = '/_synapse/client/atum/rtc/v1/enable'

export type CallIntent = 'audio' | 'video'

/** Every row of the §5.1 call state matrix, in its order, grouped by the matrix's sections. */
export const CALL_STATES = [
  ...(['not_eligible', 'not_enabled_for_account', 'calls_off'] as const),
  ...(['ringing_out', 'ringing_in', 'incoming_unvalidated', 'ring_failed_validation', 'busy'] as const),
  ...(['connecting', 'connected', 'waiting_for_keys', 'encryption_error', 'reconnecting', 'ended', 'removed'] as const),
  ...(['microphone_denied', 'camera_denied', 'screen_recording_denied'] as const),
  ...(['token_refused', 'service_unavailable', 'turn_on_failed', 'sfu_unreachable', 'quota_exhausted'] as const),
  ...(['call_full'] as const)
]

export type CallStateKind = (typeof CALL_STATES)[number]
export type CallEndReason = 'hung_up' | 'declined' | 'no_answer' | 'connection_lost' | 'secure_call_failed'

export interface CallState {
  kind: CallStateKind
  roomId: string
  intent?: CallIntent
  /** `ended`: why. `calls_off`: this person may turn calls on. `turn_on_failed`: conflict or restricted. */
  reason?: CallEndReason | 'can_turn_on' | 'conflict' | 'restricted'
}

/** UI → SDK window. */
export type CallCommand =
  | { type: 'start' | 'accept'; roomId: string; intent: CallIntent }
  | { type: 'decline'; roomId: string; ringEventId: string }
  | { type: 'hang_up' | 'turn_on_calls'; roomId: string }

/** SDK window → UI window: everything the call view shows, except keys. */
export type CallEvent =
  | { type: 'state'; state: CallState }
  | { type: 'ring'; roomId: string; ringEventId: string; sender: string; intent: CallIntent }
  | { type: 'grant'; roomId: string; grant: CallTokenGrant }

/** Addendum §3.1 per-device readiness of a key recipient, judged from the public crypto-store read. */
export type CallPeerVerdict = 'ready' | 'keys_unavailable' | 'key_target_unknown' | 'contract_broken'

/** Why the authenticated adapter refused an inbound media key (§3.8, addendum §3.1). */
export type CallKeyRefusal =
  | 'plaintext'
  | 'no_sender_device'
  | 'claimed_device_mismatch'
  | 'identity_key_mismatch'
  | 'wrong_room'
  | 'no_live_membership'
  | 'membership_replaced'
  | 'held_queue_full'

/** `sent`: our current key reached the SDK's to-device queue for this device. `received`: its key passed §3.8. */
export interface CallPeerStatus {
  userId: string
  deviceId: string
  sent: boolean
  received: boolean
  failed: boolean
}

/** SDK window → UI window over the main-process-relayed MessagePort: the only carrier of media keys. */
export type CallKeyChannelMessage =
  | { type: 'key'; rtcBackendIdentity: string; index: number; key: Uint8Array }
  | { type: 'peers'; peers: CallPeerStatus[] }
  | { type: 'closed' }

/** A homeserver `rtc_transports` entry (MSC4143). */
export type CallTransport = { type: string; [key: string]: unknown }

/** F-3: the body of `POST /_synapse/client/atum/rtc/v1/get_token`. Never carries `user_id`. */
export interface CallTokenRequest {
  room_id: string
  slot_id: 'm.call#ROOM'
  member: { id: string; claimed_device_id: string }
}

/** A token checked before use: `sub`, `video.room`, the compiled allowlist, `rtc_transports`. */
export interface CallTokenGrant {
  url: string
  jwt: string
  identity: string
}

/** Desktop SDK-window call configuration. Absent means calls are off (the default). */
export interface MatrixCallConfiguration {
  /** Server cohort hint for this account; the server stays the authority. */
  enabled: boolean
  /** The compiled SFU origin allowlist (§3.9). */
  sfuOrigins: readonly string[]
}
