import { describe, expect, it } from 'vitest'

import type { MatrixAgentView } from '../../shared/matrix'

import { agentRuntimePrincipal } from './agent-runtime-principal'

const ASSISTANT_ID = '00000000-0000-4000-8000-aaaaaaaa1111'
const AGENT_PRINCIPAL = '00000000-0000-4000-8000-dddddddd4444'

const baseAgent = (patch: Partial<MatrixAgentView> = {}): MatrixAgentView =>
  ({
    principal: AGENT_PRINCIPAL,
    assistantId: ASSISTANT_ID,
    userId: '@agent-0123456789abcdef0123:atum.test',
    name: 'Lan',
    isDefault: false,
    ready: true,
    hermes: 'ready',
    atumModel: true,
    ...patch
  }) as MatrixAgentView

describe('agentRuntimePrincipal', () => {
  it('returns agent.principal (never agent.assistantId) when both UUIDs are valid and distinct', () => {
    expect(agentRuntimePrincipal(baseAgent())).toBe(AGENT_PRINCIPAL)
    expect(agentRuntimePrincipal(baseAgent())).not.toBe(ASSISTANT_ID)
  })

  it('returns undefined when agent.assistantId is missing or invalid', () => {
    expect(agentRuntimePrincipal(baseAgent({ assistantId: undefined }))).toBeUndefined()
    expect(agentRuntimePrincipal(baseAgent({ assistantId: 'not-a-uuid' }))).toBeUndefined()
  })

  it('returns undefined when agent.principal is missing or not a UUID', () => {
    expect(agentRuntimePrincipal(baseAgent({ principal: '' }))).toBeUndefined()
    expect(agentRuntimePrincipal(baseAgent({ principal: 'agent-lan' }))).toBeUndefined()
  })

  it('returns undefined when agent is undefined', () => {
    expect(agentRuntimePrincipal(undefined)).toBeUndefined()
  })
})
