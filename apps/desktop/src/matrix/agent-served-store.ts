import { atom } from 'nanostores'

import type { MatrixRoom, MatrixRoomServed, MatrixSnapshot } from '../../shared/matrix'

/**
 * Where each assistant's latest turn ran (agent-turns/1.7 `io.atum.served`), by agent principal: the newest receipt
 * across that agent's rooms with this account. The place icon and the picker's "Now:" line read it wherever they are
 * drawn (roster row, chat header, card), so it lives here rather than in one surface's props. Display only.
 */
export const $agentServed = atom<Readonly<Record<string, MatrixRoomServed>>>({})

function same(left: Readonly<Record<string, MatrixRoomServed>>, right: Readonly<Record<string, MatrixRoomServed>>): boolean {
  const keys = Object.keys(left)

  if (keys.length !== Object.keys(right).length) {
    return false
  }

  return keys.every(key => {
    const a = left[key]!
    const b = right[key]

    return Boolean(b) && a.at === b!.at && a.place === b!.place &&
      (a.place === 'mac' ? b!.place === 'mac' && a.deviceServiceId === b!.deviceServiceId : true)
  })
}

/** The newest receipt per agent principal across the rooms the snapshot lists. */
export function agentServedOfRooms(rooms: readonly Pick<MatrixRoom, 'agentPrincipal' | 'served'>[]): Record<string, MatrixRoomServed> {
  const byAgent: Record<string, MatrixRoomServed> = {}

  for (const room of rooms) {
    if (!room.agentPrincipal || !room.served) {
      continue
    }

    const known = byAgent[room.agentPrincipal]

    if (!known || room.served.at > known.at) {
      byAgent[room.agentPrincipal] = room.served
    }
  }

  return byAgent
}

/** Every snapshot: a new account's or a signed-out window holds none of the previous account's receipts. */
export function bindAgentServedFromSnapshot(snapshot: Pick<MatrixSnapshot, 'rooms'> | null | undefined): void {
  const next = agentServedOfRooms(snapshot?.rooms ?? [])

  if (!same($agentServed.get(), next)) {
    $agentServed.set(next)
  }
}
