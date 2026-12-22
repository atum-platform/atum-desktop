import { randomUUID } from 'node:crypto'

import { expect, it } from 'vitest'

import type { WorkPeerEnvironmentsSnapshot } from '../sidecar/peer-contract'

import { withPeerPriority } from './priority'

it('ranks peers and this Mac by full device id and changes the revision when only the order did', () => {
  const [local, a, b, stranger] = Array.from({ length: 4 }, () => randomUUID())

  const peer = (id: string) => ({
    id, label: 'Mac', livenessState: 'offline' as const, reachable: false, status: 'offline' as const, environmentId: null,
    httpBaseUrl: null, wsBaseUrl: null
  })

  const snapshot: WorkPeerEnvironmentsSnapshot = { revision: 12, peers: [peer(a), peer(b)] }
  const ranked = (order: string[], revision = 5) => withPeerPriority(snapshot, local, { revision, deviceOrder: order })

  expect(withPeerPriority(snapshot, local, undefined)).toEqual({ ...snapshot, localMac: { id: local } })
  expect(ranked([b, local, stranger])).toEqual({
    revision: expect.any(Number), peers: [peer(a), { ...peer(b), priorityRank: 1 }], localMac: { id: local, priorityRank: 2 }
  })
  expect(withPeerPriority({ revision: 0, peers: [] }, local, { revision: 5, deviceOrder: [a] }).revision).toBe(0)
  expect(withPeerPriority({ ...snapshot, complete: true }, local, undefined).complete).toBe(true)
  expect(Number.isSafeInteger(ranked([b]).revision)).toBe(true)
  expect(ranked([b, local]).revision).toBe(ranked([b, local]).revision)
  expect(ranked([b, local]).revision).not.toBe(ranked([local, b], 6).revision)
  // Back to Automatic is a change too, and carries no ranks.
  expect(ranked([], 7)).toEqual({ revision: expect.any(Number), peers: snapshot.peers, localMac: { id: local } })
  expect(ranked([], 7).revision).not.toBe(snapshot.revision)
})
