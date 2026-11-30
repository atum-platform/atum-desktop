import { describe, expect, it } from 'vitest'

import { firstLanguageFor, firstLanguageNeeded } from './first-language'

function memory(values: Record<string, string> = {}) {
  return { getItem: (key: string) => values[key] ?? null }
}

describe('the first screen language', () => {
  it.each([
    [['vi-VN'], 'vi'],
    [['en-GB', 'vi'], 'en'],
    // Another language Atum speaks: the English option, not Vietnamese.
    [['ja-JP'], 'en'],
    // A language Atum does not speak: Atum's own default.
    [['fr-FR'], 'vi'],
    [undefined, 'vi']
  ] as const)('preselects %j as %s', (languages, expected) => {
    expect(firstLanguageFor(languages)).toBe(expected)
  })

  it('asks only while nothing is stored, and never when storage cannot be read', () => {
    expect(firstLanguageNeeded(memory())).toBe(true)
    expect(firstLanguageNeeded(memory({ 'io.atum.desktop.language': 'en' }))).toBe(false)
    expect(firstLanguageNeeded(memory({ 'io.atum.desktop.language.first': 'vi' }))).toBe(false)
    expect(
      firstLanguageNeeded({
        getItem: () => {
          throw new Error('blocked')
        }
      })
    ).toBe(false)
  })
})
