import { type WorkRelayPriority, workRelayPriorityRank } from '../../../shared/matrix-work-priority'
import { sha256NodeHex } from '../company/crypto'
import type { WorkPeerEnvironmentsSnapshot } from '../sidecar/peer-contract'

/**
 * The peer snapshot with the owner's saved order on it. The order is part of the revision, so Work sorts again when
 * only the order changed. Without a known order the snapshot keeps the directory's own revision and no ranks.
 */
export function withPeerPriority(
  snapshot: WorkPeerEnvironmentsSnapshot, localId: string, priority: WorkRelayPriority | undefined
): WorkPeerEnvironmentsSnapshot {
  const rank = (id: string) => {
    const priorityRank = workRelayPriorityRank(priority, id)

    return priorityRank ? { priorityRank } : {}
  }

  return {
    // The same lossless 52-bit prefix the directory's own hash uses.
    ...snapshot,
    revision: priority && snapshot.revision !== 0
      ? Number.parseInt(sha256NodeHex(JSON.stringify([snapshot.revision, priority.revision, priority.deviceOrder])).slice(0, 13), 16)
      : snapshot.revision,
    peers: snapshot.peers.map(peer => ({ ...peer, ...rank(peer.id) })),
    localMac: { id: localId, ...rank(localId) }
  }
}
