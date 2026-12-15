import { describe, expect, it } from 'vitest'

import {
  FLEET_PRESENCE_CLOCK_SKEW_MS,
  FLEET_PRESENCE_ONLINE_WINDOW_MS
} from '../../../../packages/device-protocol/fleet-status'
import type { MatrixReachMac } from '../../shared/matrix-agent-sources'

import type { DeviceServiceRecord } from './device/enrollment'
import { isFleetPresenceOnline, isThisMacConnected, projectMacFleet } from './mac-fleet'

const sources = { messages: 'ready', browser: 'needs_permission', location: 'off', folders: 'ready' } as const

const row = (id: string, extra: Partial<DeviceServiceRecord> = {}) => ({ deviceServiceId: id, displayName: id, state: 'active',
  presence: { connected: true, lastSeenAt: 100_000 }, sourceProtocol: 1, sources, ...extra }) as DeviceServiceRecord

it('projects full authenticated fleet readiness, offline/old state and last seen into frozen macs[]', () => {
  const macs = projectMacFleet([row('A'), row('B', { presence: { connected: false, lastSeenAt: 99_000 } }),
    row('old', { sourceProtocol: undefined, sources: undefined }),
    row('expired', { presence: { connected: true, lastSeenAt: 1 } }), row('revoked', { state: 'revoked' })], undefined, 100_001)

  expect(macs).toEqual([
    { id: 'A', name: 'A', thisMac: false, state: 'needs_permission', sources, lastSeenAt: 100_000 },
    { id: 'B', name: 'B', thisMac: false, state: 'offline', sources, lastSeenAt: 99_000 },
    { id: 'old', name: 'old', thisMac: false, state: 'older', lastSeenAt: 100_000 },
    { id: 'expired', name: 'expired', thisMac: false, state: 'offline', sources, lastSeenAt: 1 }
  ])
  expect(projectMacFleet([row('legacy', { presence: undefined, sourceProtocol: undefined, sources: undefined })], undefined)[0]?.state).toBe('not_connected')
})

it('uses current permissions only for this Mac and cannot resurrect a missing enrollment', () => {
  const here: MatrixReachMac = { id: 'A', name: 'local', thisMac: true, state: 'needs_permission', sources: { ...sources, messages: 'needs_permission' } }
  const result = projectMacFleet([row('A'), row('B')], here, 100_001)
  expect(result[0]).toMatchObject({ id: 'A', name: 'A', thisMac: true, sources: { messages: 'needs_permission' } })
  expect(result[1]).toMatchObject({ id: 'B', thisMac: false, sources: { messages: 'ready' } })
  expect(projectMacFleet([], here)[0]?.state).toBe('not_connected')
})

describe('S2 fleet projection, clock-skew tolerance, and thisMac liveness', () => {
  const now = 200_000

  it('tolerates small forward server clock skew (up to 30 s) and enforces the 90 s online window', () => {
    expect(isFleetPresenceOnline({ connected: true, lastSeenAt: now + 1 }, now)).toBe(true)
    expect(isFleetPresenceOnline({ connected: true, lastSeenAt: now + FLEET_PRESENCE_CLOCK_SKEW_MS }, now)).toBe(true)
    expect(isFleetPresenceOnline({ connected: true, lastSeenAt: now + FLEET_PRESENCE_CLOCK_SKEW_MS + 1 }, now)).toBe(false)
    expect(isFleetPresenceOnline({ connected: true, lastSeenAt: now - (FLEET_PRESENCE_ONLINE_WINDOW_MS - 1) }, now)).toBe(true)
    expect(isFleetPresenceOnline({ connected: true, lastSeenAt: now - FLEET_PRESENCE_ONLINE_WINDOW_MS }, now)).toBe(false)
    expect(isFleetPresenceOnline({ connected: false, lastSeenAt: now }, now)).toBe(false)
    expect(isFleetPresenceOnline({ connected: true, lastSeenAt: now + 0.5 }, now)).toBe(false)
    expect(isFleetPresenceOnline({ connected: true, lastSeenAt: -1 }, 0)).toBe(false)

    const skewed = projectMacFleet(
      [row('skewed', { presence: { connected: true, lastSeenAt: now + 15_000 }, sourceProtocol: undefined, sources: undefined })],
      undefined,
      now,
      { legacySourcesRequired: false }
    )
    expect(skewed[0]?.state).toBe('ready')
  })

  it('projects online S2 Macs without legacy S1 sources as ready (never older) while preserving needs_permission', () => {
    const s2Rows = [
      row('s2-online', { presence: { connected: true, lastSeenAt: now - 5_000 }, sourceProtocol: undefined, sources: undefined }),
      row('s2-perm', { presence: { connected: true, lastSeenAt: now - 5_000 }, sourceProtocol: undefined, sources }),
      row('s2-offline', { presence: { connected: false, lastSeenAt: now - 5_000 }, sourceProtocol: undefined, sources: undefined }),
      row('s2-unseen', { presence: undefined, sourceProtocol: undefined, sources: undefined })
    ]

    const projected = projectMacFleet(s2Rows, undefined, now, { legacySourcesRequired: false })
    expect(projected.map(mac => [mac.id, mac.state])).toEqual([
      ['s2-online', 'ready'],
      ['s2-perm', 'needs_permission'],
      ['s2-offline', 'offline'],
      ['s2-unseen', 'not_connected']
    ])

    // Legacy S1 accounts (default / legacySourcesRequired: true) keep the 'older' classification.
    expect(projectMacFleet([s2Rows[0]], undefined, now)[0]?.state).toBe('older')
  })

  it('evaluates thisMac connectivity using S2 liveness signals when controllerHubRequired is false and preserves legacy S1 otherwise', () => {
    const activeEnrollment = { deviceServiceId: 'mac-here', state: 'active' as const }
    const freshRow = row('mac-here', { presence: { connected: true, lastSeenAt: now + 5_000 }, sourceProtocol: undefined, sources: undefined })
    const staleRow = row('mac-here', { presence: { connected: true, lastSeenAt: now - 120_000 }, sourceProtocol: undefined, sources: undefined })
    const live = { hubRequired: false, enrollment: activeEnrollment, legacyConnected: false,
      rows: [freshRow], workHeartbeatOnline: true, nativeSshHealthy: true, now }
    expect(isThisMacConnected({ ...live, disconnected: true })).toBe(false)
    expect(isThisMacConnected({ ...live, rows: [{ ...freshRow, state: 'revoked' }] })).toBe(false)
    expect(isThisMacConnected({ ...live, enrollment: { ...activeEnrollment, enrollmentEpoch: 3 },
      rows: [{ ...freshRow, enrollmentEpoch: 4 }] })).toBe(false)

    // Legacy S1 (`hubRequired: true` or `undefined`): strictly uses legacyConnected.
    expect(isThisMacConnected({
      hubRequired: true, enrollment: activeEnrollment, legacyConnected: false,
      rows: [freshRow], workHeartbeatOnline: true, nativeSshHealthy: true, now
    })).toBe(false)
    expect(isThisMacConnected({
      hubRequired: undefined, enrollment: activeEnrollment, legacyConnected: false,
      rows: [freshRow], workHeartbeatOnline: true, nativeSshHealthy: true, now
    })).toBe(false)
    expect(isThisMacConnected({
      hubRequired: true, enrollment: activeEnrollment, legacyConnected: true,
      rows: null, workHeartbeatOnline: false, nativeSshHealthy: false, now
    })).toBe(true)

    // S2 (`hubRequired: false`): requires active enrollment + any of the 4 live S2 signals (including hub `legacyConnected`).
    expect(isThisMacConnected({
      hubRequired: false, enrollment: null, legacyConnected: true,
      rows: [freshRow], workHeartbeatOnline: true, nativeSshHealthy: true, now
    })).toBe(false)
    expect(isThisMacConnected({
      hubRequired: false, enrollment: { deviceServiceId: 'mac-here', state: 'revoked' }, legacyConnected: true,
      rows: [freshRow], workHeartbeatOnline: true, nativeSshHealthy: true, now
    })).toBe(false)
    expect(isThisMacConnected({
      hubRequired: false, enrollment: activeEnrollment, legacyConnected: false,
      rows: [freshRow], workHeartbeatOnline: false, nativeSshHealthy: false, now
    })).toBe(true)
    expect(isThisMacConnected({
      hubRequired: false, enrollment: activeEnrollment, legacyConnected: false,
      rows: [staleRow], workHeartbeatOnline: true, nativeSshHealthy: false, now
    })).toBe(true)
    expect(isThisMacConnected({
      hubRequired: false, enrollment: activeEnrollment, legacyConnected: false,
      rows: null, workHeartbeatOnline: false, nativeSshHealthy: true, now
    })).toBe(true)
    expect(isThisMacConnected({
      hubRequired: false, enrollment: activeEnrollment, legacyConnected: true,
      rows: [staleRow], workHeartbeatOnline: false, nativeSshHealthy: false, now
    })).toBe(true)
    expect(isThisMacConnected({
      hubRequired: false, enrollment: activeEnrollment, legacyConnected: true,
      rows: null, workHeartbeatOnline: false, nativeSshHealthy: false, now
    })).toBe(true)
    expect(isThisMacConnected({ ...live, legacyConnected: true, disconnected: true })).toBe(false)
    expect(isThisMacConnected({ ...live, legacyConnected: true, rows: [{ ...freshRow, state: 'revoked' }] })).toBe(false)
    expect(isThisMacConnected({
      hubRequired: false, enrollment: activeEnrollment, legacyConnected: false,
      rows: [staleRow], workHeartbeatOnline: false, nativeSshHealthy: false, now
    })).toBe(false)
  })
})
