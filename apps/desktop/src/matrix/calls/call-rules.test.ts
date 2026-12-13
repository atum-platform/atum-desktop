// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

import { CALL_STATES } from '../../../shared/matrix-call'

import {
  type CallRoomFacts,
  callRoomState,
  callStartKey,
  callStateForFailure,
  checkRing,
  declineCall,
  mayTurnOnCalls,
  type RingCheckInput,
  turnOnCalls
} from './call-rules'

const ME = '@me:atum.test'
const PEER = '@peer:atum.test'

const facts = (overrides: Partial<CallRoomFacts> = {}): CallRoomFacts => ({
  me: ME,
  joined: [ME, PEER],
  invited: [],
  powerLevels: { users: { [ME]: 100 }, users_default: 0, events: { 'org.matrix.msc3401.call.member': 0 } },
  isHuman: user => !user.startsWith('@agent-'),
  isLocal: user => user.endsWith(':atum.test'),
  accountEnabled: true,
  transportApproved: true,
  ...overrides
})

describe('§3.2 call-start and enablement rules', () => {
  it('a call may run in an eligible plain room with calls on', () => {
    expect(callRoomState(facts())).toBeNull()
  })

  it.each([
    ['an assistant room', { roomType: 'm.atum.assistant' }],
    ['a joined bot', { joined: [ME, PEER, '@agent-x:atum.test'] }],
    ['an invited bot', { invited: ['@agent-x:atum.test'] }],
    ['a remote member', { joined: [ME, '@peer:elsewhere.test'] }],
    ['no other joined human (pending invite)', { joined: [ME], invited: [PEER] }],
    ['no approved transport', { transportApproved: false }]
  ])('not eligible: %s', (_case, overrides) => {
    expect(callRoomState(facts(overrides as Partial<CallRoomFacts>))).toEqual({ kind: 'not_eligible' })
  })

  it('calls not enabled for the account', () => {
    expect(callRoomState(facts({ accountEnabled: false }))).toEqual({ kind: 'not_enabled_for_account' })
  })

  it('calls off: an admin may turn them on, a level-0 member may not, and a restriction cannot be lifted here', () => {
    const off = { users: { [ME]: 100 }, users_default: 0, events: {} }
    expect(callRoomState(facts({ powerLevels: off }))).toEqual({ kind: 'calls_off', reason: 'can_turn_on' })
    expect(callRoomState(facts({ powerLevels: { ...off, users: { [PEER]: 100 } } }))).toEqual({ kind: 'calls_off' })
    const restricted = { ...off, events: { 'org.matrix.msc3401.call.member': 50 } }
    expect(callRoomState(facts({ powerLevels: restricted }))).toEqual({ kind: 'calls_off' })
  })

  it('a new DM with one joined human and a pending invite may have calls turned on (no circle)', () => {
    const fresh = facts({ joined: [ME], invited: [PEER], powerLevels: { users: { [ME]: 100 }, events: {} } })
    expect(mayTurnOnCalls(fresh)).toBe(true)
    expect(callRoomState(fresh)).toEqual({ kind: 'not_eligible' })
    expect(mayTurnOnCalls(facts({ invited: ['@agent-x:atum.test'] }))).toBe(false)
  })
})

describe('§3.5 "Turn on calls" calls the guard resource and never writes power levels', () => {
  const reply = (status: number, body: object) => vi.fn(async () => new Response(JSON.stringify(body), { status }))

  it.each([
    [200, { status: 'enabled' }, 'enabled'],
    [200, { status: 'already_on' }, 'already_on'],
    [403, { errcode: 'M_FORBIDDEN', error: 'calls_restricted' }, 'restricted'],
    [409, { errcode: 'M_CONFLICT', error: 'conflict' }, 'conflict'],
    [403, { errcode: 'M_FORBIDDEN', reason: 'mixed_room', error: 'mixed_room' }, 'mixed_room']
  ])('%i %o → %s', async (status, body, expected) => {
    const fetch = reply(status, body)
    await expect(
      turnOnCalls({ homeserverUrl: 'https://chat.atum.test', accessToken: 'tok', roomId: '!r:atum.test', fetch })
    ).resolves.toBe(expected)
    const [url, init] = fetch.mock.calls[0] as unknown as [URL, RequestInit]
    expect(String(url)).toBe('https://chat.atum.test/_synapse/client/atum/rtc/v1/enable')
    expect(init).toMatchObject({ method: 'POST', headers: { Authorization: 'Bearer tok' } })
    expect(JSON.parse(String(init.body))).toEqual({ room_id: '!r:atum.test' })
  })
})

describe('B11 decline', () => {
  it('sends an msc4310 decline referencing the ring', async () => {
    const sendEvent = vi.fn(async () => ({ event_id: '$decline' }))
    await declineCall({ sendEvent } as never, '!r:atum.test', '$ring')
    expect(sendEvent).toHaveBeenCalledWith('!r:atum.test', 'org.matrix.msc4310.rtc.decline', {
      'm.relates_to': { rel_type: 'm.reference', event_id: '$ring' }
    })
  })
})

describe('§3.7 ring validation: six checks, three outcomes', () => {
  const now = 1_000_000
  const START = { sender: PEER, deviceId: 'PDEV', createdTs: now - 2000, eventId: '$member-first' }
  const MINE = { sender: ME, deviceId: 'DEV', createdTs: now - 500 }

  const ring = (overrides: Partial<RingCheckInput> = {}, content: Record<string, unknown> = {}): RingCheckInput => ({
    me: ME,
    now,
    ring: {
      sender: PEER,
      originServerTs: now - 1000,
      content: {
        notification_type: 'ring',
        lifetime: 30_000,
        sender_ts: now - 1000,
        'm.call.intent': 'video',
        'm.relates_to': { event_id: '$member-first', rel_type: 'm.reference' },
        ...content
      }
    },
    started: START,
    roomState: null,
    memberships: [START],
    myMembership: 'join',
    senderIsJoinedHuman: true,
    ignored: false,
    muted: false,
    focusMode: false,
    handled: new Set(),
    declinedByMe: false,
    busy: false,
    complete: true,
    ...overrides
  })

  it('a valid ring rings, with its intent', () => {
    expect(checkRing(ring())).toEqual({ outcome: 'ring', intent: 'video' })
  })

  it.each([
    ['room no longer eligible', ring({ roomState: { kind: 'calls_off' } }), 'missed', 'session'],
    ['caller cancelled (membership gone)', ring({ memberships: [] }), 'missed', 'session'],
    [
      'a stale ring for an earlier session start',
      ring({ started: { ...START, createdTs: now - 90_000 } }),
      'missed',
      'session'
    ],
    [
      'the referenced membership is not the caller',
      ring({ started: { ...START, sender: '@x:atum.test' } }),
      'missed',
      'session'
    ],
    ['stale: lifetime passed', ring({ now: now + 30_000 }), 'missed', 'expiry'],
    ['a 90 s lifetime is capped at 30 s', ring({ now: now + 40_000 }, { lifetime: 90_000 }), 'missed', 'expiry'],
    ['sender is me', ring({ ring: { ...ring().ring, sender: ME } }), 'none', 'sender'],
    ['sender not a joined human', ring({ senderIsJoinedHuman: false }), 'none', 'sender'],
    ['a group notification never rings', ring({}, { notification_type: 'notification' }), 'none', 'sender'],
    ['invited, not joined (Requests)', ring({ myMembership: 'invite' }), 'none', 'recipient'],
    ['ignored sender', ring({ ignored: true }), 'silent', 'ignore_mute'],
    ['muted room', ring({ muted: true }), 'silent', 'ignore_mute'],
    ['focus mode', ring({ focusMode: true }), 'silent', 'ignore_mute'],
    ['duplicate delivery', ring({ handled: new Set([callStartKey(START)]) }), 'none', 'prior_delivery'],
    ['answered on another device', ring({ memberships: [START, MINE] }), 'none', 'prior_delivery'],
    ['declined on another device', ring({ declinedByMe: true }), 'none', 'prior_delivery'],
    ['busy with another call', ring({ busy: true }), 'missed', 'busy']
  ])('%s → %s', (_case, input, outcome, failed) => {
    expect(checkRing(input)).toMatchObject({ outcome, failed })
  })

  it('simultaneous start: with my own live membership the other ring is treated as answered', () => {
    expect(checkRing(ring({ memberships: [MINE, START] })).outcome).toBe('none')
  })

  it.each([
    ['missing', { 'm.relates_to': undefined }],
    ['without an event ID', { 'm.relates_to': { rel_type: 'm.reference' } }],
    ['naming another event', { 'm.relates_to': { event_id: '$someone-else', rel_type: 'm.reference' } }]
  ])('a ring whose m.relates_to is %s never rings, even with a live start supplied', (_case, content) => {
    expect(checkRing(ring({}, content))).toMatchObject({ outcome: 'none', failed: 'session' })
  })

  it('a membership refresh (new event ID, same start) keeps a pending ring valid and never rings the start twice', () => {
    // The caller's live state event was refreshed (new event ID, same `created_ts`); the ring still
    // references, and the client fetched, the first membership event.
    const refreshedLive = [{ ...START, eventId: '$member-refresh' }]
    expect(checkRing(ring({ memberships: refreshedLive }))).toEqual({ outcome: 'ring', intent: 'video' })
    const handled = new Set([callStartKey(START)])

    // A second ring for the same admitted start, referencing the refreshed event: never presented again.
    const second = ring(
      { handled, memberships: refreshedLive, started: { ...START, eventId: '$member-refresh' } },
      { 'm.relates_to': { event_id: '$member-refresh', rel_type: 'm.reference' } }
    )

    expect(checkRing(second)).toMatchObject({ outcome: 'none', failed: 'prior_delivery' })
    // A genuinely new start (left and rejoined) is a new session and may ring once.
    const rejoined = { ...START, createdTs: now - 100, eventId: '$member-rejoin' }

    const fresh = ring(
      { handled, started: rejoined, memberships: [rejoined] },
      { 'm.relates_to': { event_id: '$member-rejoin', rel_type: 'm.reference' } }
    )

    expect(checkRing(fresh).outcome).toBe('ring')
  })

  it('a ring that cannot be validated shows the neutral notification', () => {
    expect(checkRing(ring({ complete: false }))).toEqual({ outcome: 'neutral' })
  })
})

describe('§5.1 state matrix', () => {
  it('lists every row once', () => {
    expect(new Set(CALL_STATES).size).toBe(CALL_STATES.length)
    expect(CALL_STATES).toHaveLength(24)
  })

  it.each([
    ['device_unverified', 'token_refused'],
    ['identity_mismatch', 'token_refused'],
    ['no_membership', 'token_refused'],
    ['registry_unknown', 'service_unavailable'],
    ['synapse_unavailable', 'service_unavailable'],
    ['rate_limited', 'service_unavailable'],
    ['call_full', 'call_full'],
    ['unapproved_sfu', 'sfu_unreachable'],
    ['quota_exceeded', 'quota_exhausted'],
    ['calls_not_enabled', 'not_enabled_for_account'],
    ['calls_off', 'calls_off'],
    ['conflict', 'turn_on_failed'],
    ['restricted', 'turn_on_failed'],
    ['not_joined', 'removed'],
    ['keys_unavailable', 'encryption_error'],
    ['contract_broken', 'encryption_error'],
    ['secure_call_failed', 'encryption_error'],
    ['constructor', 'token_refused']
  ])('%s → %s', (code, state) => {
    expect(callStateForFailure(code)).toBe(state)
    expect(CALL_STATES).toContain(state)
  })
})
