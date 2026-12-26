/**
 * A hand-off from the app panel to the chat's setup card (account-settings plan §4.4, slice 5 R1
 * P1-1). Withdraw or Disconnect in the panel changes consent or the link without changing anything
 * the already-mounted card reads by, so the card could keep its old, completed answer. When the
 * panel hands off (Connect, Reconnect, Agree again), it raises this scope's generation; the card for
 * exactly that owner, device, room and app version reads again from the start.
 */

import { useStore } from '@nanostores/react'
import { map } from 'nanostores'

import type { AppDescriptor } from '../../../shared/app-catalog'
import type { MatrixSnapshot } from '../../../shared/matrix'

const $generations = map<Record<string, number>>({})

/** The card's own scope: never shared across an account, device, room or app version. */
export function appBotSetupScope(
  app: Pick<AppDescriptor, 'app_id' | 'app_version_id'>,
  snapshot: Pick<MatrixSnapshot, 'identity' | 'roomId'>
): string {
  return JSON.stringify([snapshot.identity?.userId, snapshot.identity?.deviceId, snapshot.roomId, app.app_id, app.app_version_id])
}

export function requestAppBotSetupRefresh(scope: string): void {
  $generations.setKey(scope, ($generations.get()[scope] ?? 0) + 1)
}

/** This scope's hand-off generation; it changes only when the panel hands off to this card. */
export function useAppBotSetupRefresh(scope: string): number {
  const generations = useStore($generations, { keys: [scope] })

  return generations[scope] ?? 0
}
