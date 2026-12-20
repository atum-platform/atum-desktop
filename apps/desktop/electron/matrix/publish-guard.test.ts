import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  AdaptiveHealthScheduler,
  DemandInterval,
  HEALTH_INTERVAL_IDLE_MS,
  HEALTH_INTERVAL_RECOVERY_MS,
  hostProfilesEqual,
  PublishEffectTracker,
  retiredRoomsFingerprint,
  shouldPublishNonHumanHostUpdate
} from './publish-guard'
import { RETIRED_AGENT_ROOMS_RETRY_MS } from './retired-agent-rooms'

afterEach(() => {
  vi.useRealTimers()
})

describe('PublishEffectTracker', () => {
  it('retries Work binding when the welcome or enrollment arrives after chat is ready', () => {
    const tracker = new PublishEffectTracker()
    const enrolled = { state: 'active', deviceServiceId: 'mac', enrollmentEpoch: 1 }
    expect(tracker.workChanged('ready', undefined, false)).toBe(true)
    expect(tracker.workChanged('ready', undefined, false)).toBe(false)
    expect(tracker.workChanged('ready', undefined, true)).toBe(true)
    expect(tracker.workChanged('ready', enrolled, true)).toBe(true)
    expect(tracker.workChanged('ready', { ...enrolled }, true)).toBe(false)
    expect(tracker.workChanged('ready', { ...enrolled, enrollmentEpoch: 2 }, true)).toBe(true)
    expect(tracker.workChanged(null, undefined, false)).toBe(false)
    expect(tracker.workChanged('ready', enrolled, true)).toBe(true)
  })

  it('suppresses redundant scope activations, model refreshes, and sweeps on steady-state message publishes', () => {
    const tracker = new PublishEffectTracker()

    const initial = tracker.evaluate({
      closing: false,
      identityKey: '@alice:example.test\x00DEV1',
      appScopeKey: 'acct-1\x001',
      readyKey: '@alice:example.test\x00DEV1\x00acct-1\x001',
      selectedPrincipal: 'agent-1',
      welcomeKey: '@alice:example.test\x00DEV1\x00seen\x000',
      driveAutoConnectKey: '@alice:example.test\x00DEV1\x00acct-1\x001',
      retiredSweepKey: 'sweep-1',
      now: 1_000
    })

    expect(initial).toEqual({
      activateScope: true,
      activateReady: true,
      refreshAccount: true,
      refreshSelectedAgent: true,
      initMacSources: true,
      driveAutoConnect: true,
      sweepRetiredRooms: true,
      authOrSyncTransition: true
    })

    // Ordinary incoming chat message in the same room: zero side-effects re-triggered!
    const nextMessage = tracker.evaluate({
      closing: false,
      identityKey: '@alice:example.test\x00DEV1',
      appScopeKey: 'acct-1\x001',
      readyKey: '@alice:example.test\x00DEV1\x00acct-1\x001',
      selectedPrincipal: 'agent-1',
      welcomeKey: '@alice:example.test\x00DEV1\x00seen\x000',
      driveAutoConnectKey: '@alice:example.test\x00DEV1\x00acct-1\x001',
      retiredSweepKey: 'sweep-1',
      now: 2_000
    })

    expect(nextMessage).toEqual({
      activateScope: false,
      activateReady: false,
      refreshAccount: false,
      refreshSelectedAgent: false,
      initMacSources: false,
      driveAutoConnect: false,
      sweepRetiredRooms: false,
      authOrSyncTransition: false
    })

    // Switching selected room to another agent only triggers refreshSelectedAgent.
    const switchAgent = tracker.evaluate({
      closing: false,
      identityKey: '@alice:example.test\x00DEV1',
      appScopeKey: 'acct-1\x001',
      readyKey: '@alice:example.test\x00DEV1\x00acct-1\x001',
      selectedPrincipal: 'agent-2',
      welcomeKey: '@alice:example.test\x00DEV1\x00seen\x000',
      driveAutoConnectKey: '@alice:example.test\x00DEV1\x00acct-1\x001',
      retiredSweepKey: 'sweep-1',
      now: 3_000
    })

    expect(switchAgent.refreshSelectedAgent).toBe(true)
    expect(switchAgent.activateScope).toBe(false)
    expect(switchAgent.refreshAccount).toBe(false)
    expect(switchAgent.activateReady).toBe(false)

    // Retry window elapsed for retired-room sweep re-triggers only sweepRetiredRooms.
    const retrySweep = tracker.evaluate({
      closing: false,
      identityKey: '@alice:example.test\x00DEV1',
      appScopeKey: 'acct-1\x001',
      readyKey: '@alice:example.test\x00DEV1\x00acct-1\x001',
      selectedPrincipal: 'agent-2',
      welcomeKey: '@alice:example.test\x00DEV1\x00seen\x000',
      driveAutoConnectKey: '@alice:example.test\x00DEV1\x00acct-1\x001',
      retiredSweepKey: 'sweep-1',
      now: 1_000 + RETIRED_AGENT_ROOMS_RETRY_MS
    })

    expect(retrySweep.sweepRetiredRooms).toBe(true)
    expect(retrySweep.activateScope).toBe(false)
  })

  it('re-triggers activations cleanly after sign-out and sign-in of the same account', () => {
    const tracker = new PublishEffectTracker()

    tracker.evaluate({
      closing: false,
      identityKey: '@alice:example.test\x00DEV1',
      appScopeKey: 'acct-1\x001',
      readyKey: '@alice:example.test\x00DEV1\x00acct-1\x001',
      selectedPrincipal: 'agent-1',
      welcomeKey: '@alice:example.test\x00DEV1\x00seen\x000',
      driveAutoConnectKey: '@alice:example.test\x00DEV1\x00acct-1\x001',
      retiredSweepKey: null,
      now: 1_000
    })

    const signedOut = tracker.evaluate({
      closing: false,
      identityKey: null,
      appScopeKey: null,
      readyKey: null,
      selectedPrincipal: null,
      welcomeKey: null,
      driveAutoConnectKey: null,
      retiredSweepKey: null,
      now: 2_000
    })
    expect(signedOut.activateScope).toBe(true)
    expect(signedOut.activateReady).toBe(false)
    expect(signedOut.authOrSyncTransition).toBe(true)

    const signedInAgain = tracker.evaluate({
      closing: false,
      identityKey: '@alice:example.test\x00DEV1',
      appScopeKey: 'acct-1\x001',
      readyKey: '@alice:example.test\x00DEV1\x00acct-1\x001',
      selectedPrincipal: 'agent-1',
      welcomeKey: '@alice:example.test\x00DEV1\x00seen\x000',
      driveAutoConnectKey: '@alice:example.test\x00DEV1\x00acct-1\x001',
      retiredSweepKey: null,
      now: 3_000
    })
    expect(signedInAgain.activateScope).toBe(true)
    expect(signedInAgain.activateReady).toBe(true)
    expect(signedInAgain.refreshAccount).toBe(true)
    expect(signedInAgain.refreshSelectedAgent).toBe(true)
    expect(signedInAgain.driveAutoConnect).toBe(true)
  })
})

describe('retiredRoomsFingerprint & non-human host publish guard', () => {
  it('returns null in O(1) when there are no retired users and tracks joined room membership changes otherwise', () => {
    expect(retiredRoomsFingerprint('@alice:example.test', [], [{ id: '!r1', membership: 'join' }])).toBeNull()

    const fp1 = retiredRoomsFingerprint('@alice:example.test', ['@old:example.test'], [
      { id: '!r1', membership: 'join', participants: [{ userId: '@alice:example.test' }, { userId: '@old:example.test' }] }
    ])
    const fp2 = retiredRoomsFingerprint('@alice:example.test', ['@old:example.test'], [
      { id: '!r1', membership: 'join', participants: [{ userId: '@old:example.test' }, { userId: '@alice:example.test' }] }
    ])
    const fp3 = retiredRoomsFingerprint('@alice:example.test', ['@old:example.test'], [])

    expect(fp1).toBe(fp2)
    expect(fp1).not.toBe(fp3)
  })

  it('skips full publish on non-human hosts unless readiness, liveness, profile, turn-end, or error changed', () => {
    expect(
      hostProfilesEqual(
        { userId: '@bot:example.test', displayName: 'Bot', avatarUrl: 'mxc://a' },
        { userId: '@bot:example.test', displayName: 'Bot', avatarUrl: 'mxc://a' }
      )
    ).toBe(true)
    expect(
      hostProfilesEqual(
        { userId: '@bot:example.test', displayName: 'Bot', avatarUrl: 'mxc://a' },
        { userId: '@bot:example.test', displayName: 'Bot 2', avatarUrl: 'mxc://a' }
      )
    ).toBe(false)

    expect(
      shouldPublishNonHumanHostUpdate({
        readyChanged: false,
        degradedChanged: false,
        profileChanged: false,
        endedTurns: false,
        errorState: false
      })
    ).toBe(false)
    expect(
      shouldPublishNonHumanHostUpdate({
        readyChanged: true,
        degradedChanged: false,
        profileChanged: false,
        endedTurns: false,
        errorState: false
      })
    ).toBe(true)
  })
})

describe('DemandInterval & AdaptiveHealthScheduler', () => {
  it('cannot re-arm a health beat after teardown begins inside a callback', () => {
    vi.useFakeTimers()
    const scheduler = new AdaptiveHealthScheduler({ isSteadyState: () => true, onBeat: () => scheduler.stop() })
    scheduler.start()
    vi.advanceTimersByTime(HEALTH_INTERVAL_IDLE_MS)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('arms DemandInterval only while active and disarms automatically when idle', () => {
    vi.useFakeTimers()
    let needed = false
    const onTick = vi.fn()
    const timer = new DemandInterval(1_000, onTick, () => needed)

    timer.sync()
    expect(timer.active).toBe(false)
    vi.advanceTimersByTime(10_000)
    expect(onTick).not.toHaveBeenCalled()

    needed = true
    timer.sync()
    expect(timer.active).toBe(true)
    vi.advanceTimersByTime(2_500)
    expect(onTick).toHaveBeenCalledTimes(2)

    needed = false
    vi.advanceTimersByTime(1_000)
    expect(timer.active).toBe(false)
    expect(onTick).toHaveBeenCalledTimes(2)

    vi.advanceTimersByTime(5_000)
    expect(onTick).toHaveBeenCalledTimes(2)
  })

  it('stretches idle safety-net cadence to 60s and tightens to 15s during recovery', () => {
    vi.useFakeTimers()
    let steady = true
    const onBeat = vi.fn()
    const scheduler = new AdaptiveHealthScheduler({
      isSteadyState: () => steady,
      onBeat
    })

    scheduler.start()
    expect(scheduler.intervalMs).toBe(HEALTH_INTERVAL_IDLE_MS)
    vi.advanceTimersByTime(30_000)
    expect(onBeat).not.toHaveBeenCalled()
    vi.advanceTimersByTime(30_000)
    expect(onBeat).toHaveBeenCalledTimes(1)

    // Going offline/reconnecting switches immediately to 15s recovery cadence.
    steady = false
    scheduler.notifyTransition()
    expect(scheduler.intervalMs).toBe(HEALTH_INTERVAL_RECOVERY_MS)
    vi.advanceTimersByTime(15_000)
    expect(onBeat).toHaveBeenCalledTimes(2)

    // Immediate transition beat + return to steady state.
    steady = true
    scheduler.notifyTransition(true)
    expect(onBeat).toHaveBeenCalledTimes(3)
    expect(scheduler.intervalMs).toBe(HEALTH_INTERVAL_IDLE_MS)

    scheduler.stop()
    vi.advanceTimersByTime(120_000)
    expect(onBeat).toHaveBeenCalledTimes(3)
  })
})
