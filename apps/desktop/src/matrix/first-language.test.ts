import { describe, expect, it } from 'vitest'

import { firstLanguageFor, firstSignInLanguage, pendingFirstLanguage } from './first-language'

function memory(values: Record<string, string> = {}) {
  return {
    values,
    getItem: (key: string) => values[key] ?? null,
    setItem: (key: string, value: string) => {
      values[key] = value
    }
  }
}

describe('the first sign-in language', () => {
  it.each([
    [['vi-VN'], 'vi'],
    [['en-GB', 'vi'], 'en'],
    // Another language Atum speaks: English, not Vietnamese.
    [['ja-JP'], 'en'],
    // A language Atum does not speak: Atum's own default.
    [['fr-FR'], 'vi'],
    [undefined, 'vi']
  ] as const)('reads %j as %s', (languages, expected) => {
    expect(firstLanguageFor(languages)).toBe(expected)
  })

  it('seeds the account from the window on an install’s first sign-in only, including its retry', () => {
    const storage = memory()

    expect(firstSignInLanguage('en', storage)).toBe('en')
    expect(pendingFirstLanguage(storage)).toBe('en')
    // A cancelled first sign-in tried again after the footer switched the window.
    expect(firstSignInLanguage('vi', storage)).toBe('vi')
    // Once the account took it (language.tsx forgets it), later sign-ins carry nothing.
    delete storage.values['io.atum.desktop.language.first']
    expect(firstSignInLanguage('en', storage)).toBeUndefined()
    expect(pendingFirstLanguage(storage)).toBeUndefined()
  })

  it('never seeds an install that already played the first-launch story, or unreadable storage', () => {
    expect(firstSignInLanguage('en', memory({ 'io.atum.welcome.played': '1' }))).toBeUndefined()
    expect(
      firstSignInLanguage('en', {
        getItem: () => {
          throw new Error('blocked')
        },
        setItem: () => {}
      })
    ).toBeUndefined()
  })
})
