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
  enrollment: Pick<DeviceEnrollmentRecord, 'deviceServiceId' | 'state'> | null | undefined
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
    presence.lastSeenAt <= now + FLEET_PRESENCE_CLOCK_SKEW_MS &&
    now - presence.lastSeenAt < FLEET_PRESENCE_ONLINE_WINDOW_MS
  )
}

/**
 * Determines whether this Mac (`here`) is currently connected.
 * - Legacy S1 (`hubRequired !== false`): strictly requires the legacy S1 controller hub `status_exchanged` connection.
 * - S2 (`hubRequired === false`): requires an active enrollment plus at least one live S2 liveness signal
 *   (server-verified fresh presence, last acknowledged Work heartbeat `'online'`, or healthy local Native SSH).
 */
export function isThisMacConnected(input: LocalMacConnectivityInput): boolean {
  if (input.hubRequired !== false) {
    return input.legacyConnected
  }

  const { enrollment } = input

  if (!enrollment || enrollment.state !== 'active') {
    return false
  }

  const now = input.now ?? Date.now()
  const rowOnline = Boolean(
    input.rows?.some(
      row =>
        row.state === 'active' &&
        row.deviceServiceId === enrollment.deviceServiceId &&
        isFleetPresenceOnline(row.presence, now)
    )
  )

  return rowOnline || input.workHeartbeatOnline || input.nativeSshHealthy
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
