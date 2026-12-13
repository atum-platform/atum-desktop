import type { MatrixAppManageTarget } from '../../shared/matrix-apps'

/**
 * The binding a panel management dialog captured when it opened (account-settings plan §4.2 step 1),
 * as it crosses IPC with Disconnect and Withdraw (review R1 P1-5). Main compares it with its own
 * live state before any side effect and again right before the request leaves this Mac, following
 * the intake guard in main.ts. It is a precondition only: authority still comes from main's grant,
 * and nothing here is sent to the server.
 */

const KEYS = ['appVersionId', 'deviceId', 'roomId', 'scope', 'userId']

function bounded(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 512
}

/** The renderer's binding, read strictly: exactly these five fields, or null. */
export function appManageTarget(value: unknown): MatrixAppManageTarget | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null
  }

  const record = value as Record<string, unknown>

  if (Object.keys(record).sort().join() !== KEYS.join()) {
    return null
  }

  const { scope, userId, deviceId, roomId, appVersionId } = record

  if (!bounded(scope) || !bounded(userId) || !bounded(deviceId) || !bounded(appVersionId) || (roomId !== null && !bounded(roomId))) {
    return null
  }

  return { scope, userId, deviceId, roomId: roomId === null ? null : (roomId as string), appVersionId }
}

/** Every field of the dialog's binding still matches main's live state; no live state never matches. */
export function appManageTargetHolds(expected: MatrixAppManageTarget, live: MatrixAppManageTarget | null): boolean {
  return (
    live !== null &&
    live.scope === expected.scope &&
    live.userId === expected.userId &&
    live.deviceId === expected.deviceId &&
    live.roomId === expected.roomId &&
    live.appVersionId === expected.appVersionId
  )
}
