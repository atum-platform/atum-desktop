import { afterEach, describe, expect, it } from 'vitest'

import { forgetMatrixModelNames, matrixModelName } from '../../shared/matrix-models'

import { keepAgentModelLabel, lastAgentModelLabel, learnMatrixModelNames, learnSnapshotModelNames } from './model-names'

afterEach(() => {
  window.localStorage.clear()
})

describe('the window’s memory of real model names', () => {
  it('learns the plain names a cloud offer carries and keeps them for the next launch', () => {
    forgetMatrixModelNames()
    expect(matrixModelName('nhat-thuc')).toBeUndefined()

    learnSnapshotModelNames({
      agents: [
        {
          cloudModel: {
            offered: ['nhat-thuc'],
            models: [{ alias: 'nhat-thuc', efforts: ['medium'], name: 'GPT-6.1 Terra' }]
          }
        }
      ]
    } as never)

    expect(matrixModelName('nhat-thuc')).toBe('GPT-6.1 Terra')
    expect(JSON.parse(window.localStorage.getItem('atum.matrix.model-names.v1')!)).toContainEqual({
      alias: 'nhat-thuc',
      name: 'GPT-6.1 Terra'
    })
  })

  it('never lets a row without a name clear a known one', () => {
    learnMatrixModelNames([{ alias: 'nguyet-thuc', name: 'GPT-6 Luna' }])
    learnMatrixModelNames([{ alias: 'nguyet-thuc' }])

    expect(matrixModelName('nguyet-thuc')).toBe('GPT-6 Luna')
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

  it('works without storage', () => {
    window.localStorage.setItem('atum.matrix.agent-model-labels.v1', '{not json')

    expect(lastAgentModelLabel('agent-a')).toBeUndefined()
    expect(() => keepAgentModelLabel('agent-a', 'GPT-6 Luna')).not.toThrow()
  })
})
