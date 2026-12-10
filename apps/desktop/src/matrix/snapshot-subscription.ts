import type { MatrixSnapshot, MatrixUiBridge } from '../../shared/matrix'
import { createMatrixSnapshotDecoder, matrixSnapshotUpdate } from '../../shared/matrix-snapshot-lanes'

/** How long an asked-for full snapshot may take before a refused delta may ask again. */
export const MATRIX_SNAPSHOT_RESYNC_WAIT_MS = 5_000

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
 * account or session into the current one. One ask is outstanding at a time; it lapses when it
 * fails or when no full snapshot arrives within `MATRIX_SNAPSHOT_RESYNC_WAIT_MS`.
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
  let asking: ReturnType<typeof setTimeout> | undefined

  const settle = () => {
    clearTimeout(asking)
    asking = undefined
  }

  const ask = () => {
    if (asking) {
      return
    }

    asking = setTimeout(settle, MATRIX_SNAPSHOT_RESYNC_WAIT_MS)
    // A failed ask lets the next refused delta ask again.
    void resync().catch(settle)
  }

  const unsubscribe = bridge.subscribeUpdates(update => {
    const snapshot = matrixSnapshotUpdate(update) ? lanes.apply(update) : null

    if (snapshot) {
      if (update.kind === 'full') {
        settle()
      }

      listener(snapshot)
    } else if (snapshot === null) {
      ask()
    }
  })

  ask()

  return () => {
    settle()
    unsubscribe()
  }
}
