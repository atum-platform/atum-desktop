import type { MatrixAgentView } from '../../shared/matrix'
import { matrixAgentAnswersInCloud } from '../../shared/matrix-agent-actions'

/** What an agent's row says about it, when not simply ready. One agent's trouble shows on its
 * own row and never blocks another's composer (per-agent runtime plan §2.8, review B12). */
export function agentStatus(agent: MatrixAgentView): 'agentSettingUp' | 'agentUnavailable' | undefined {
  // A cloud-only assistant has no local setup to finish or fail: the cloud answers it.
  if (matrixAgentAnswersInCloud(agent)) {
    return undefined
  }

  if (
    agent.setup === 'failed' ||
    agent.setup === 'action_required' ||
    agent.readiness?.phase === 'blocked' ||
    agent.readiness?.phase === 'degraded'
  ) {
    return 'agentUnavailable'
  }

  return agent.setup === 'working' || agent.readiness?.phase !== 'ready' ? 'agentSettingUp' : undefined
}
