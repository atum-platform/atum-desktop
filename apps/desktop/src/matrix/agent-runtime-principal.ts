import type { MatrixAgentView } from '../../shared/matrix'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Resolves the agent UUID Shell expects in `/api/matrix/v1/agents/[assistantId]/...`
 * for `agent_runtime`-scoped routes (`guests`, `peer-bots`, `access-policy`, `contacts/*`).
 *
 * Shell forwards the `[assistantId]` URL segment directly as `p_agent`
 * (`atum_private.agent_runtime.agent` === `assistants.principal`), NOT `assistants.id`.
 * The separate roster record ID (`agent.assistantId`) only confirms an owner-authorized
 * platform record exists, so both UUIDs must be valid before any call is issued.
 */
export function agentRuntimePrincipal(agent: MatrixAgentView | undefined): string | undefined {
  return typeof agent?.assistantId === 'string' &&
    UUID_RE.test(agent.assistantId) &&
    typeof agent.principal === 'string' &&
    UUID_RE.test(agent.principal)
    ? agent.principal
    : undefined
}
