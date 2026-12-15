import {
  FLEET_PRESENCE_CLOCK_SKEW_MS,
  FLEET_PRESENCE_ONLINE_WINDOW_MS
} from '../../../../packages/device-protocol/fleet-status'
import type { MatrixReachMac } from '../../shared/matrix-agent-sources'

import type { DeviceEnrollmentRecord, DeviceServiceRecord } from './device/enrollment'

export interface ProjectMacFleetOptions {
  /** When `false` (S2 accounts), an online Mac without legacy S1 `sourceProtocol: 1` / `sources` projects as `'ready'` instead of `'older'`. Defaults to `true`. */
  legacySourcesRequired?: boolean
}

export interface LocalMacConnectivityInput {
  /** `controllerHubRequired()` from main: `false` on S2-only accounts; `true` or `undefined` uses legacy S1 presence. */
  hubRequired: boolean | undefined
  enrollment: (Pick<DeviceEnrollmentRecord, 'deviceServiceId' | 'state'> & Partial<Pick<DeviceEnrollmentRecord, 'enrollmentEpoch'>>) | null | undefined
  disconnected?: boolean
  legacyConnected: boolean
  rows: readonly DeviceServiceRecord[] | null | undefined
  workHeartbeatOnline: boolean
  nativeSshHealthy: boolean
  now?: number
}

/** True when server-verified `presence` is connected and within the 90 s liveness window (tolerating small forward clock skew). */
export function isFleetPresenceOnline(
  presence: DeviceServiceRecord['presence'] | undefined,
  now = Date.now()
): boolean {
  return Boolean(
    presence?.connected === true &&
    Number.isSafeInteger(presence.lastSeenAt) &&
    presence.lastSeenAt >= 0 &&
    presence.lastSeenAt <= now + FLEET_PRESENCE_CLOCK_SKEW_MS &&
    now - presence.lastSeenAt < FLEET_PRESENCE_ONLINE_WINDOW_MS
  )
}

/**
 * Determines whether this Mac (`here`) is currently connected.
 * - Legacy S1 (`hubRequired !== false`): strictly requires the legacy S1 controller hub `status_exchanged` connection.
 * - S2 (`hubRequired === false`): requires an active enrollment plus at least one live S2 liveness signal
 *   (server-verified fresh presence, last acknowledged Work heartbeat `'online'`, healthy local Native SSH,
 *   or a live controller hub `status_exchanged` connection).
 */
export function isThisMacConnected(input: LocalMacConnectivityInput): boolean {
  if (input.hubRequired !== false) {
    return input.legacyConnected
  }

  const { enrollment } = input

  if (input.disconnected || !enrollment || enrollment.state !== 'active') {
    return false
  }

  const now = input.now ?? Date.now()
  const row = input.rows?.find(item => item.deviceServiceId === enrollment.deviceServiceId)

  // A successful registry read takes precedence over local hints after revocation or rotation.
  if (input.rows && (!row || row.state !== 'active' ||
    (enrollment.enrollmentEpoch !== undefined && row.enrollmentEpoch !== enrollment.enrollmentEpoch))) {
    return false
  }

  return (
    isFleetPresenceOnline(row?.presence, now) ||
    input.workHeartbeatOnline ||
    input.nativeSshHealthy ||
    input.legacyConnected
  )
}

/** Owner registry is the only source of OTHER Macs' facts; this Mac owns its current permissions. */
export function projectMacFleet(
  rows: readonly DeviceServiceRecord[],
  here: MatrixReachMac | undefined,
  now = Date.now(),
  options?: ProjectMacFleetOptions
): MatrixReachMac[] {
  const legacySourcesRequired = options?.legacySourcesRequired !== false

  const macs = rows.filter(row => row.state === 'active').map((row): MatrixReachMac => {
    const seen = row.presence ? { lastSeenAt: row.presence.lastSeenAt } : {}

    if (row.deviceServiceId === here?.id) {return { ...here, name: row.displayName, ...seen }}
    const online = isFleetPresenceOnline(row.presence, now)
    const hasLegacySources = row.sourceProtocol === 1 && Boolean(row.sources)
    const needsPermission = Boolean(row.sources && Object.values(row.sources).includes('needs_permission'))

    return {
      id: row.deviceServiceId,
      name: row.displayName,
      thisMac: false,
      ...seen,
      state: !row.presence
        ? 'not_connected'
        : !online
          ? 'offline'
          : !hasLegacySources
            ? (legacySourcesRequired ? 'older' : (needsPermission ? 'needs_permission' : 'ready'))
            : needsPermission
              ? 'needs_permission'
              : 'ready',
      ...(row.sources ? { sources: { ...row.sources } } : {})
    }
  })

  // A local installation not yet enrolled still has the existing Connect affordance.
  if (here && !macs.some(mac => mac.id === here.id)) {macs.unshift({ ...here, state: 'not_connected' })}

  return macs
}
