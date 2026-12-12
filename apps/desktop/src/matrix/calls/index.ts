/**
 * The SDK window's one registration point for calls (`D1`). Default off: without a `calls`
 * configuration that the host enables for this account nothing is registered and chat behaves
 * exactly as before. The server cohort and `rtc_transports` stay the authority; `D3`/`D4` reach the
 * controller through `matrixCallsFor(client)`. Discovery of running calls (join banner) stays
 * read-only on the SDK's own `client.matrixRTC`; nothing joins from there.
 */
import type { MatrixClient, Room } from 'matrix-js-sdk'

import type { CallIntent, CallTransport, MatrixCallConfiguration } from '../../../shared/matrix-call'
import { matrixDeviceIsolation, type MatrixDeviceIsolation } from '../../../shared/matrix-device-isolation'

import { atumDevicePolicy } from './call-key-adapter'
import { turnOnCalls } from './call-rules'
import { type CallSession, type CallSessionOptions, startCallSession } from './call-session'

const controllers = new WeakMap<MatrixClient, MatrixCalls>()
/** The guard's prefix rule for agents; the server re-checks with its bot registry files. */
const isHuman = (userId: string) => !userId.startsWith('@agent-')

export function registerMatrixCalls(
  client: MatrixClient,
  configuration: {
    deviceIsolation?: MatrixDeviceIsolation
    keySharing?: 'verified' | 'all'
    calls?: MatrixCallConfiguration
  }
) {
  const calls = configuration.calls

  if (!calls?.enabled) {
    return undefined
  }

  const auth = () => ({ homeserverUrl: client.getHomeserverUrl(), accessToken: client.getAccessToken() ?? '' })

  // F-2: media keys follow the same effective device policy as room keys.
  const devicePolicy = atumDevicePolicy(
    client,
    matrixDeviceIsolation(configuration.deviceIsolation),
    configuration.keySharing
  )

  const controller = {
    /**
     * §3.2: called by `createConversation` right after this client's own `createRoom` succeeded, for
     * a direct or group room. Human invitees only; the guard re-checks. Never rejects: on any failure
     * the room is simply left with calls off and the explicit action stays available.
     */
    roomCreated: async (roomId: string, invite: readonly string[]) =>
      invite.every(isHuman) ? turnOnCalls({ ...auth(), roomId }).catch(() => 'left_with_calls_off') : 'not_human',
    transports: () => client._unstable_getRTCTransports() as Promise<CallTransport[]>,
    turnOnCalls: (roomId: string) => turnOnCalls({ ...auth(), roomId }),
    start: (
      room: Room,
      intent: CallIntent,
      options: Pick<CallSessionOptions, 'keyChannel' | 'onEnded' | 'transports'>
    ) =>
      startCallSession(client, room, {
        ...options,
        intent,
        notification: room.getInvitedAndJoinedMemberCount() === 2 ? 'ring' : 'notification',
        devicePolicy
      }),
    /** Bound to the joined session: refused until its own membership is acknowledged (§4). */
    token: (call: CallSession, transports: CallTransport[]) =>
      call.token({ ...auth(), transports, sfuOrigins: calls.sfuOrigins })
  }

  controllers.set(client, controller)

  return controller
}

export type MatrixCalls = NonNullable<ReturnType<typeof registerMatrixCalls>>
export const matrixCallsFor = (client: MatrixClient) => controllers.get(client)
