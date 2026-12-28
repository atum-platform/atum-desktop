import { useStore } from '@nanostores/react'
import { useMemo } from 'react'

import type { MatrixSnapshot } from '../../shared/matrix'

import { withoutFirstRunGreetingSeed } from './first-run-greeting-filter'
import { INITIAL_MATRIX_SNAPSHOT, useMatrixSnapshotStore } from './snapshot-atoms'

/** Account props skip message-only frames. Keep the transcript's scope and hidden-seed projection. */
export function useLiveRoomMessages(snapshot: MatrixSnapshot) {
  const open = useStore(useMatrixSnapshotStore().$openRoom)

  return useMemo(() =>
    open !== INITIAL_MATRIX_SNAPSHOT &&
    open.roomId === snapshot.roomId &&
    open.identity?.userId === snapshot.identity?.userId &&
    open.identity?.deviceId === snapshot.identity?.deviceId
      ? withoutFirstRunGreetingSeed(open).messages
      : snapshot.messages,
  [open, snapshot])
}
