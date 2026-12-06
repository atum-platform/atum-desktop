import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { forgetMatrixModelNames, matrixModelName } from '../../shared/matrix-models'

import {
  AGENT_MODEL_BOOTSTRAP_CACHE_KEY,
  agentModelName,
  bindModelNamesAccount,
  keepAgentModelFace,
  keepAgentModelLabel,
  lastAgentModelFace,
  lastAgentModelLabel,
  learnAgentModelNames,
  learnSnapshotModelNames,
  resetModelNamesForTests
} from './model-names'

const A = '@owner-a:atum.test'
const B = '@owner-b:atum.test'

/** A fresh launch: nothing in memory, storage as the last launch left it. */
function restart() {
  resetModelNamesForTests()
  forgetMatrixModelNames()
}

beforeEach(() => {
  restart()
  bindModelNamesAccount(A)
})

afterEach(() => {
  window.localStorage.clear()
})

describe('the window’s memory of real model names', () => {
  it('learns the plain names each agent’s offer carries and keeps them for the next launch', () => {
    expect(matrixModelName('nhat-thuc')).toBeUndefined()

    learnSnapshotModelNames({
      agents: [
        {
          principal: 'agent-1',
          cloudModel: {
            offered: ['nhat-thuc'],
            models: [{ alias: 'nhat-thuc', efforts: ['medium'], name: 'GPT-6.1 Terra' }]
          }
        }
      ]
    } as never)

    expect(matrixModelName('nhat-thuc')).toBe('GPT-6.1 Terra')
    expect(agentModelName('agent-1', 'nhat-thuc')).toBe('GPT-6.1 Terra')

    restart()
    expect(matrixModelName('nhat-thuc')).toBeUndefined()
    bindModelNamesAccount(A)
    expect(matrixModelName('nhat-thuc')).toBe('GPT-6.1 Terra')
    expect(agentModelName('agent-1', 'nhat-thuc')).toBe('GPT-6.1 Terra')
  })

  it('never lets a row without a name clear a known one', () => {
    learnAgentModelNames('agent-1', [{ alias: 'nguyet-thuc', name: 'GPT-6 Luna' }])
    learnAgentModelNames('agent-1', [{ alias: 'nguyet-thuc' }])

    expect(matrixModelName('nguyet-thuc')).toBe('GPT-6 Luna')
    expect(agentModelName('agent-1', 'nguyet-thuc')).toBe('GPT-6 Luna')
  })

  it('r2 P3: never learns or restores a retired moniker, from an offer or from storage', () => {
    learnAgentModelNames('agent-1', [
      { alias: 'nguyet-thuc', name: 'Nguyệt Thực 1.3' },
      { alias: 'nhat-thuc', name: 'NHAT_THUC' }
    ])
    expect(matrixModelName('nguyet-thuc')).toBeUndefined()
    expect(agentModelName('agent-1', 'nhat-thuc')).toBeUndefined()

    window.localStorage.setItem(
      'atum.matrix.model-names.v2',
      JSON.stringify({ [A]: { 'agent-1': { 'nguyet-thuc': 'Binh Minh 1.1', 'nhat-thuc': 'GPT-6.1 Sol' } } })
    )
    window.localStorage.setItem('atum.matrix.agent-model-labels.v2', JSON.stringify({ [A]: { 'agent-1': 'Thái Cực' } }))
    restart()
    bindModelNamesAccount(A)

    expect(agentModelName('agent-1', 'nguyet-thuc')).toBeUndefined()
    expect(agentModelName('agent-1', 'nhat-thuc')).toBe('GPT-6.1 Sol')
    expect(lastAgentModelLabel('agent-1')).toBeUndefined()

    keepAgentModelLabel('agent-1', 'Nguyet Thuc · Thorough')
    expect(lastAgentModelLabel('agent-1')).toBeUndefined()
  })

  it('r2 P4: account B never sees a name or a chip label account A learned', () => {
    learnAgentModelNames('agent-a', [{ alias: 'nguyet-thuc', name: 'GPT-6 Luna (A)' }])
    keepAgentModelLabel('agent-shared', 'GPT-6.1 Sol · Thorough')
    expect(matrixModelName('nguyet-thuc')).toBe('GPT-6 Luna (A)')
    expect(lastAgentModelLabel('agent-shared')).toBe('GPT-6.1 Sol · Thorough')

    bindModelNamesAccount(B)
    expect(matrixModelName('nguyet-thuc')).toBeUndefined()
    expect(agentModelName('agent-a', 'nguyet-thuc')).toBeUndefined()
    expect(lastAgentModelLabel('agent-shared')).toBeUndefined()

    // Signing out forgets too, and a cold start as B restores none of A's names.
    learnAgentModelNames('agent-b', [{ alias: 'nguyet-thuc', name: 'GPT-6 Luna (B)' }])
    bindModelNamesAccount(null)
    expect(matrixModelName('nguyet-thuc')).toBeUndefined()
    expect(lastAgentModelLabel('agent-shared')).toBeUndefined()

    restart()
    bindModelNamesAccount(B)
    expect(matrixModelName('nguyet-thuc')).toBe('GPT-6 Luna (B)')
    expect(agentModelName('agent-a', 'nguyet-thuc')).toBeUndefined()
    expect(lastAgentModelLabel('agent-shared')).toBeUndefined()

    // A's own names come back only for A.
    bindModelNamesAccount(A)
    expect(agentModelName('agent-a', 'nguyet-thuc')).toBe('GPT-6 Luna (A)')
    expect(lastAgentModelLabel('agent-shared')).toBe('GPT-6.1 Sol · Thorough')
  })

  it('r2 P4: removes the unscoped storage from before the account binding', () => {
    window.localStorage.setItem('atum.matrix.model-names.v1', JSON.stringify([{ alias: 'nguyet-thuc', name: 'GPT-6 Luna' }]))
    window.localStorage.setItem('atum.matrix.agent-model-labels.v1', JSON.stringify({ 'agent-1': 'GPT-6 Luna' }))
    restart()
    bindModelNamesAccount(B)

    expect(window.localStorage.getItem('atum.matrix.model-names.v1')).toBeNull()
    expect(window.localStorage.getItem('atum.matrix.agent-model-labels.v1')).toBeNull()
    expect(matrixModelName('nguyet-thuc')).toBeUndefined()
    expect(lastAgentModelLabel('agent-1')).toBeUndefined()
  })

  it('r2 P5: each agent keeps the name its own offer gave, across a restart', () => {
    // One snapshot carries a fresh offer for agent-new and an older one for agent-old.
    learnSnapshotModelNames({
      agents: [
        { principal: 'agent-new', cloudModel: { offered: ['default'], models: [{ alias: 'nguyet-thuc', efforts: [], name: 'GPT-6.2 Luna' }] } },
        { principal: 'agent-old', cloudModel: { offered: ['default'], models: [{ alias: 'nguyet-thuc', efforts: [], name: 'GPT-6 Luna' }] } }
      ]
    } as never)

    expect(agentModelName('agent-new', 'nguyet-thuc')).toBe('GPT-6.2 Luna')
    expect(agentModelName('agent-old', 'nguyet-thuc')).toBe('GPT-6 Luna')

    restart()
    bindModelNamesAccount(A)
    expect(agentModelName('agent-new', 'nguyet-thuc')).toBe('GPT-6.2 Luna')
    expect(agentModelName('agent-old', 'nguyet-thuc')).toBe('GPT-6 Luna')
    expect(agentModelName('agent-unknown', 'nguyet-thuc')).toBeUndefined()
  })

  it('keeps the last name each agent’s chip showed, bounded and per agent', () => {
    expect(lastAgentModelLabel('agent-a')).toBeUndefined()

    keepAgentModelLabel('agent-a', 'Claude Opus 5.5')
    keepAgentModelLabel('agent-b', 'GPT-6.1 Sol · Thorough')
    keepAgentModelLabel('agent-c', '   ')
    keepAgentModelLabel(undefined, 'GPT-6 Luna')

    expect(lastAgentModelLabel('agent-a')).toBe('Claude Opus 5.5')
    expect(lastAgentModelLabel('agent-b')).toBe('GPT-6.1 Sol · Thorough')
    expect(lastAgentModelLabel('agent-c')).toBeUndefined()
    expect(lastAgentModelLabel(undefined)).toBeUndefined()
  })

  it('keeps nothing before an account is bound', () => {
    restart()
    keepAgentModelLabel('agent-a', 'GPT-6 Luna')
    learnAgentModelNames('agent-a', [{ alias: 'nguyet-thuc', name: 'GPT-6 Luna' }])

    expect(lastAgentModelLabel('agent-a')).toBeUndefined()
    expect(window.localStorage.getItem('atum.matrix.agent-model-labels.v2')).toBeNull()
    expect(window.localStorage.getItem('atum.matrix.model-names.v2')).toBeNull()
  })

  it('works without storage', () => {
    window.localStorage.setItem('atum.matrix.agent-model-labels.v2', '{not json')

    expect(lastAgentModelLabel('agent-a')).toBeUndefined()
    expect(() => keepAgentModelLabel('agent-a', 'GPT-6 Luna')).not.toThrow()
  })

  it('persists versioned account-scoped AgentModelBootstrapCache across cold restarts and wipes it cleanly on sign-out / account switch', () => {
    keepAgentModelFace('agent-1', {
      displayName: 'Claude Opus 5.5 · High',
      provider: 'claude-plan',
      providerLabel: 'Claude',
      plan: 'claude',
      model: 'claude-opus-5-5',
      effort: 'High',
      machineSummary: { onlineCount: 2, totalCount: 2, primaryName: 'MacBook Pro', thisMac: true },
      selectionRevision: 7
    })

    // Cold restart for the SAME account restores the full face immediately at 0 ms.
    restart()
    expect(lastAgentModelFace('agent-1')).toBeUndefined()
    bindModelNamesAccount(A)
    expect(lastAgentModelFace('agent-1')).toMatchObject({
      displayName: 'Claude Opus 5.5 · High',
      provider: 'claude-plan',
      plan: 'claude',
      model: 'claude-opus-5-5',
      effort: 'High',
      machineSummary: { onlineCount: 2, totalCount: 2, primaryName: 'MacBook Pro', thisMac: true },
      selectionRevision: 7
    })

    // Switching to Account B wipes Account A's durable SWR bootstrap cache completely.
    bindModelNamesAccount(B)
    expect(lastAgentModelFace('agent-1')).toBeUndefined()
    expect(window.localStorage.getItem(AGENT_MODEL_BOOTSTRAP_CACHE_KEY)).toBeNull()

    // Account B saves its own face; signing out (null) wipes it from localStorage too.
    keepAgentModelFace('agent-b', {
      displayName: 'GPT-6.2 Astra',
      provider: 'openai-codex',
      plan: 'codex',
      model: 'gpt-6.2-astra'
    })
    expect(window.localStorage.getItem(AGENT_MODEL_BOOTSTRAP_CACHE_KEY)).not.toBeNull()
    bindModelNamesAccount(null)
    expect(lastAgentModelFace('agent-b')).toBeUndefined()
    expect(window.localStorage.getItem(AGENT_MODEL_BOOTSTRAP_CACHE_KEY)).toBeNull()
  })
})
