import { describe, expect, it } from 'vitest'

import { atumChatGptModelVisible, matrixSubscriptionLabel } from './subscriptions'

describe('subscription helpers', () => {
  it('keeps Hermes context aliases out of Atum publication without hiding their base models', () => {
    expect(atumChatGptModelVisible('gpt-6-sol')).toBe(true)
    expect(atumChatGptModelVisible('gpt-6-sol-900k')).toBe(false)
    expect(atumChatGptModelVisible('gpt-5.6-luna-900K')).toBe(false)
  })

  it('provides untranslated provider labels', () => {
    expect(matrixSubscriptionLabel('openai-codex')).toBe('ChatGPT')
    expect(matrixSubscriptionLabel('opencode-go')).toBe('OpenCode Go')
  })
})
