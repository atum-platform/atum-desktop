/**
 * The client's copies of the server's rules (Rev 3 §3.2, §3.5, §3.7, §5.1). The server is the
 * authority for membership and tokens; these decide what this device shows and whether a ring
 * may sound. Pure functions plus the one "Turn on calls" request: Atum never writes
 * `m.room.power_levels` for calls itself.
 */
import type { MatrixClient } from 'matrix-js-sdk'

import {
  CALL_DECLINE_EVENT,
  CALL_ENABLE_PATH,
  CALL_MEMBER_EVENT,
  CALL_RING_LIFETIME_MS,
  type CallIntent,
  type CallState,
  type CallStateKind
} from '../../../shared/matrix-call'

export interface CallRoomFacts {
  me: string
  /** `m.room.create` `type`: assistant and app-group rooms have one; ordinary human rooms do not. */
  roomType?: string
  joined: readonly string[]
  invited: readonly string[]
  powerLevels: {
    users?: Record<string, number>
    users_default?: number
    events?: Record<string, number>
    state_default?: number
  }
  isHuman: (userId: string) => boolean
  isLocal: (userId: string) => boolean
  /** The account's cohort hint (display only). */
  accountEnabled: boolean
  /** The homeserver advertised an `rtc_transports` entry on the compiled allowlist. */
  transportApproved: boolean
}

const levelOf = (facts: CallRoomFacts, userId: string) =>
  facts.powerLevels.users?.[userId] ?? facts.powerLevels.users_default ?? 0

/** Enablement rule (§3.2): base conditions, and the requester may send `m.room.power_levels`. */
export function mayTurnOnCalls(facts: CallRoomFacts) {
  const needed = facts.powerLevels.events?.['m.room.power_levels'] ?? facts.powerLevels.state_default ?? 50

  return baseConditions(facts) && facts.joined.includes(facts.me) && levelOf(facts, facts.me) >= needed
}

function baseConditions(facts: CallRoomFacts) {
  const members = [...facts.joined, ...facts.invited]

  return facts.roomType === undefined && members.every(user => facts.isHuman(user) && facts.isLocal(user))
}

/** Call-start rule (§3.2) mapped to what the room shows: `null` means a call may run. */
export function callRoomState(facts: CallRoomFacts): Pick<CallState, 'kind' | 'reason'> | null {
  if (!baseConditions(facts) || !facts.transportApproved || facts.joined.filter(facts.isHuman).length < 2) {
    return { kind: 'not_eligible' }
  }

  if (!facts.accountEnabled) {
    return { kind: 'not_enabled_for_account' }
  }

  const entry = facts.powerLevels.events?.[CALL_MEMBER_EVENT]

  if (entry === undefined || facts.joined.some(user => levelOf(facts, user) < entry)) {
    return mayTurnOnCalls(facts) && entry === undefined
      ? { kind: 'calls_off', reason: 'can_turn_on' }
      : { kind: 'calls_off' }
  }

  return null
}

export type TurnOnCallsResult = 'enabled' | 'already_on' | 'conflict' | 'restricted' | (string & {})

/** The guard's conditional one-key write (§3.5). At room creation and from the explicit action only. */
export async function turnOnCalls(options: {
  homeserverUrl: string
  accessToken: string
  roomId: string
  fetch?: typeof fetch
}): Promise<TurnOnCallsResult> {
  const response = await (options.fetch ?? fetch)(new URL(CALL_ENABLE_PATH, options.homeserverUrl), {
    method: 'POST',
    headers: { Authorization: `Bearer ${options.accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ room_id: options.roomId })
  })

  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>

  if (response.ok) {
    return body.status === 'already_on' ? 'already_on' : 'enabled'
  }

  const reason = String(body.reason ?? body.error ?? body.errcode ?? response.status)

  return reason === 'calls_restricted' ? 'restricted' : response.status === 409 ? 'conflict' : reason
}

/** B11/B22: a decline is a reference to the ring; every device of this account stops ringing on it. */
export const declineCall = (client: Pick<MatrixClient, 'sendEvent'>, roomId: string, ringEventId: string) =>
  client.sendEvent(
    roomId,
    CALL_DECLINE_EVENT as never,
    { 'm.relates_to': { rel_type: 'm.reference', event_id: ringEventId } } as never
  )

/** A membership's start identity, stable across the SDK's refreshes (they keep `created_ts`). */
export interface CallStart {
  sender: string
  deviceId: string
  createdTs: number
}

export const callStartKey = (start: CallStart) => `${start.sender}|${start.deviceId}|${start.createdTs}`

/**
 * A ring and the state fetched for it, never a cached copy (§3.7). `started`: the call membership event
 * the ring's `m.relates_to.event_id` references, fetched by that event ID (its start identity survives
 * the SDK's refreshes, which change only the live state event's ID).
 * `memberships`: the room's live, unexpired call memberships now. `handled`: session starts
 * (`callStartKey`) already presented or handled on this device. `declinedByMe`: a decline from this
 * account relates to the ring. `busy`: ringing or in another call. `complete`: false when the checks
 * could not run (offline, undecryptable, the referenced membership could not be fetched).
 */
export interface RingCheckInput extends Record<
  'ignored' | 'muted' | 'focusMode' | 'declinedByMe' | 'busy' | 'complete',
  boolean
> {
  me: string
  now: number
  ring: { sender: string; originServerTs: number; content: Record<string, unknown> }
  started: (CallStart & { eventId: string }) | undefined
  roomState: ReturnType<typeof callRoomState>
  memberships: readonly CallStart[]
  myMembership: string
  senderIsJoinedHuman: boolean
  handled: ReadonlySet<string>
}

export type RingCheck = 'session' | 'sender' | 'recipient' | 'expiry' | 'ignore_mute' | 'prior_delivery' | 'busy'

/** `ring` sounds; `missed` is a silent missed-call item; `silent` and `none` show nothing; `neutral` is the plain notification. */
export type RingOutcome = 'ring' | 'missed' | 'silent' | 'none' | 'neutral'

export function checkRing(input: RingCheckInput): { outcome: RingOutcome; failed?: RingCheck; intent?: CallIntent } {
  if (!input.complete) {
    return { outcome: 'neutral' }
  }

  const { ring, me, started } = input
  const content = ring.content
  const lifetime = typeof content.lifetime === 'number' ? Math.min(content.lifetime, CALL_RING_LIFETIME_MS) : 0
  const relates = (content['m.relates_to'] as { event_id?: unknown } | undefined)?.event_id
  // The ring must reference exactly the membership event that was fetched for it.
  const referenced = typeof relates === 'string' && relates === started?.eventId
  const startKey = started && referenced && started.sender === ring.sender ? callStartKey(started) : undefined
  // The caller's session start is still live, whatever event ID its latest refresh has.
  const session = startKey !== undefined && input.memberships.some(m => callStartKey(m) === startKey)
  const answeredByMe = input.memberships.some(m => m.sender === me)
  const intent: CallIntent = content['m.call.intent'] === 'video' ? 'video' : 'audio'

  // Order matters only for the outcome of a ring failing several checks: duplicates and
  // answered/declined calls say nothing; cancelled and expired rings leave a missed item.
  const checks: Array<[RingCheck, boolean, RingOutcome]> = [
    ['recipient', input.myMembership === 'join', 'none'],
    ['sender', ring.sender !== me && input.senderIsJoinedHuman && content.notification_type === 'ring', 'none'],
    ['session', referenced, 'none'],
    ['prior_delivery', startKey === undefined || !input.handled.has(startKey), 'none'],
    ['prior_delivery', !answeredByMe && !input.declinedByMe, 'none'],
    ['ignore_mute', !input.ignored && !input.muted && !input.focusMode, 'silent'],
    ['session', input.roomState === null && session, 'missed'],
    ['expiry', ring.originServerTs + lifetime > input.now, 'missed'],
    ['busy', !input.busy, 'missed']
  ]

  const failed = checks.find(([, pass]) => !pass)

  return failed ? { outcome: failed[2], failed: failed[0], intent } : { outcome: 'ring', intent }
}

const FAILURE_STATES: Array<[CallStateKind, string[]]> = [
  ['service_unavailable', ['registry_unknown', 'signer_unavailable', 'synapse_unavailable', 'rate_limited']],
  ['encryption_error', ['contract_broken', 'keys_unavailable', 'secure_call_failed']],
  ['removed', ['not_joined', 'mixed_room', 'no_peer']],
  ['turn_on_failed', ['conflict', 'restricted']],
  ['not_enabled_for_account', ['calls_not_enabled']],
  ['sfu_unreachable', ['unapproved_sfu']],
  ['quota_exhausted', ['quota_exceeded']],
  ['call_full', ['call_full']],
  ['calls_off', ['calls_off']]
]

/** §5.1: the state a refusal or failure code is shown as. Anything else is a refused token. */
export const callStateForFailure = (code: string): CallStateKind =>
  FAILURE_STATES.find(([, codes]) => codes.includes(code))?.[0] ?? 'token_refused'
