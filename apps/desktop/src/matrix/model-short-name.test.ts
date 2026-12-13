import { describe, expect, it } from 'vitest'

import { modelShortName, resolveModelShortName, shortChipLabel } from './model-short-name'

describe('T3’s modelShortName', () => {
  // Upstream's own cases (packages/provider-core/src/modelShortName.test.ts at ed478ae0).
  it.each([
    ['Claude Opus 5.5', ['Claude '], 'Opus 5.5'],
    ['GPT-6.1-Sol', ['GPT-'], '6.1 Sol'],
    ['Grok 4 Pro', [], undefined],
    ['GPT-5.5', ['GPT-'], undefined]
  ] as const)('gives %s on families %j the short name %s', (name, families, expected) => {
    expect(modelShortName(name, families)).toBe(expected)
  })
})

describe('resolveModelShortName beside a provider mark', () => {
  it('drops the family word the mark already says', () => {
    expect(resolveModelShortName({ name: 'Claude Sonnet 5.5' }, 'claudeAgent')).toBe('Sonnet 5.5')
    expect(resolveModelShortName({ name: 'Gemini 4 Neon' }, 'antigravity')).toBe('4 Neon')
    expect(resolveModelShortName({ name: 'GPT-6.2-Sol' }, 'codex')).toBe('6.2 Sol')
  })

  it('keeps a name that is only a version or a variant', () => {
    expect(resolveModelShortName({ name: 'GPT-5.5' }, 'codex')).toBeUndefined()
    expect(resolveModelShortName({ name: 'Gemini 4 Pro' }, 'acpRegistry')).toBeUndefined()
  })

  it('prefers a short name the catalog gives', () => {
    expect(resolveModelShortName({ name: 'Claude Sonnet 5.5', shortName: 'Sonnet' }, 'claudeAgent')).toBe('Sonnet')
  })
})

describe('shortChipLabel', () => {
  it('shortens the model part and keeps the plan and the level', () => {
    expect(shortChipLabel('Claude Sonnet 5.5 · High', 'claudeAgent')).toBe('Sonnet 5.5 · High')
    expect(shortChipLabel('ChatGPT · GPT-6.1-Sol · Medium', 'codex')).toBe('ChatGPT · 6.1 Sol · Medium')
    expect(shortChipLabel('Nguyệt Thực', 'acpRegistry')).toBe('Nguyệt Thực')
  })
})
