import type { MatrixSnapshot, MatrixUiBridge } from '../../shared/matrix'
import { createMatrixSnapshotDecoder } from '../../shared/matrix-snapshot-lanes'

/**
 * The window's side of split snapshot delivery (M-C2, shared/matrix-snapshot-lanes.ts).
 *
 * Main sends a full snapshot, then roster / open-room / ephemeral deltas. They are merged here,
 * in the window's own world, so a typing tick crosses the context bridge as a few bytes and
 * React receives a snapshot whose untouched rooms and messages keep their identity.
 *
 * On subscribe (first mount or a window reload) the window asks for a fresh full snapshot with
 * a new generation. A delta from another generation, out of order, or before any full one is
 * dropped and asked for again: the window keeps showing what it has, never a merge of a stale
 * account or session into the current one.
 */
export function subscribeMatrixSnapshots(
  bridge: Pick<MatrixUiBridge, 'subscribe' | 'subscribeUpdates' | 'snapshotResync'>,
  listener: (snapshot: MatrixSnapshot) => void
): () => void {
  if (!bridge.subscribeUpdates || !bridge.snapshotResync) {
    return bridge.subscribe(listener)
  }

  const resync = bridge.snapshotResync.bind(bridge)
  const lanes = createMatrixSnapshotDecoder()
  let asking = true
  const ask = () => {
    // A failed ask lets the next dropped delta ask again.
    void resync().catch(() => {
      asking = false
    })
  }

  const unsubscribe = bridge.subscribeUpdates(update => {
    const snapshot = lanes.apply(update)

    if (snapshot) {
      if (update.kind === 'full') {
        asking = false
      }

      listener(snapshot)
    } else if (!asking) {
      asking = true
      ask()
    }
  })

  ask()

  return unsubscribe
}
