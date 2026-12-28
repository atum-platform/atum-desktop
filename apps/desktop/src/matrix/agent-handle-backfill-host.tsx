import type { MatrixSnapshot } from '../../shared/matrix'

import { useMatrixAgentHandleBackfill } from './agent-handle-backfill'

export function AgentHandleBackfillHost({ snapshot }: { snapshot: MatrixSnapshot }): null {
  useMatrixAgentHandleBackfill(snapshot)

  return null
}
