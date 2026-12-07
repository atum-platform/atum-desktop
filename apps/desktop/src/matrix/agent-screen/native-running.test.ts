import { describe, expect, it } from 'vitest'

import { matrixHermesProgressEvent } from '../../../shared/matrix-progress-line'

import { agentScreenNativeRunning, agentScreenTool } from './native-running'

describe('agent screen native activity', () => {
  it('recognizes the tool names in native Hermes progress', () => {
    for (const name of ['browser_navigate', 'browser_click', 'browser_type', 'computer_use']) {
      expect(agentScreenTool(name)).toBe(true)
    }

    for (const name of ['web_search', 'web_extract', 'terminal', 'read_file', 'vision_analyze', 'browserish']) {
      expect(agentScreenTool(name)).toBe(false)
    }

    const progress = matrixHermesProgressEvent('tool.start', { name: 'browser_navigate' })
    expect(progress).toEqual({ kind: 'tool', name: 'browser_navigate' })
    expect(agentScreenNativeRunning({ state: 'running', tools: [{ name: 'browser_navigate', state: 'running' }] })).toBe(true)
    expect(agentScreenNativeRunning({ state: 'complete', tools: [{ name: 'browser_navigate', state: 'running' }] })).toBe(false)
  })
})
