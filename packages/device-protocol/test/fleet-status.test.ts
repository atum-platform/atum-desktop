import { describe, expect, it } from 'vitest'

import {
  FLEET_PRESENCE_CLOCK_SKEW_MS,
  fleetStatus
} from '../fleet-status'

describe('fleetStatus presence clock-skew & S2 compatibility', () => {
  const now = 1_700_000_000_000

  it('preserves server presence within forward clock-skew tolerance without requiring legacy sources', () => {
    expect(
      fleetStatus({ presence: { connected: true, lastSeenAt: now + 1 } }, now)
    ).toEqual({ presence: { connected: true, lastSeenAt: now + 1 } })

    expect(
      fleetStatus({ presence: { connected: true, lastSeenAt: now + FLEET_PRESENCE_CLOCK_SKEW_MS } }, now)
    ).toEqual({ presence: { connected: true, lastSeenAt: now + FLEET_PRESENCE_CLOCK_SKEW_MS } })
  })

  it('drops presence when lastSeenAt exceeds forward clock-skew tolerance or is invalid', () => {
    expect(
      fleetStatus({ presence: { connected: true, lastSeenAt: now + FLEET_PRESENCE_CLOCK_SKEW_MS + 1 } }, now)
    ).toEqual({})

    expect(
      fleetStatus({ presence: { connected: true, lastSeenAt: -1 } }, now)
    ).toEqual({})

    expect(
      fleetStatus({ presence: { connected: 'yes', lastSeenAt: now } }, now)
    ).toEqual({})
  })
})
