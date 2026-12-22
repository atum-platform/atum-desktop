import { describe, expect, it } from 'vitest'

import {
  MATRIX_AGENT_SCOPES,
  matrixAgentAtRest,
  matrixAgentQuiet,
  MatrixAgentRuntime,
  matrixAgentScope
} from './agent-runtime'

describe('MatrixAgentRuntime', () => {
  it('scopes non-default agent vault keys by principal', () => {
    expect(matrixAgentScope('p-1')).toBe(`${MATRIX_AGENT_SCOPES}p-1:`)
  })

  it('reports quiet and at-rest only when idle and unlocked', () => {
    const agent = new MatrixAgentRuntime('agent')
    const idle = { busy: false, closing: false, conversationPending: false }

    expect(matrixAgentQuiet(agent, idle)).toBe(true)
    expect(matrixAgentAtRest(agent, idle)).toBe(true)

    agent.operation = true
    expect(matrixAgentQuiet(agent, idle)).toBe(false)
    agent.operation = false

    const release = agent.lock.tryAcquire('room', 'test')
    expect(release).toBeTruthy()
    expect(matrixAgentQuiet(agent, idle)).toBe(true)
    expect(matrixAgentAtRest(agent, idle)).toBe(false)
    release?.()
    expect(matrixAgentAtRest(agent, idle)).toBe(true)
  })
})
