import { describe, expect, it } from 'vitest'

import {
  firstLanguageFor,
  firstSignInLanguage,
  forgetFirstLanguage,
  markInstallSeeded,
  pendingFirstLanguage
} from './first-language'

function memory(values: Record<string, string> = {}) {
  return {
    values,
    getItem: (key: string) => values[key] ?? null,
    setItem: (key: string, value: string) => {
      values[key] = value
    },
    removeItem: (key: string) => {
      delete values[key]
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

  it('seeds the account from the window’s exact supported locale on first sign-in only, including retry', () => {
    const storage = memory()

    expect(firstSignInLanguage('ja', storage)).toBe('ja')
    expect(pendingFirstLanguage(storage)).toBe('ja')
    // A cancelled first sign-in tried again after the footer switched the window.
    expect(firstSignInLanguage('vi', storage)).toBe('vi')
    // Once the account took it (language.tsx forgets it), later sign-ins carry nothing.
    forgetFirstLanguage(storage)
    expect(firstSignInLanguage('en', storage)).toBeUndefined()
    expect(pendingFirstLanguage(storage)).toBeUndefined()
  })

  it('falls back to the desktop default for an unknown window locale', () => {
    const storage = memory()

    expect(firstSignInLanguage('fr', storage)).toBe('vi')
    expect(pendingFirstLanguage(storage)).toBe('vi')
  })

  it('never seeds an install that already played the story, already had a signed-in session, or has unreadable storage', () => {
    expect(firstSignInLanguage('en', memory({ 'io.atum.welcome.played': '1' }))).toBeUndefined()

    const upgraded = memory()
    markInstallSeeded(upgraded)
    expect(firstSignInLanguage('vi', upgraded)).toBeUndefined()

    expect(
      firstSignInLanguage('en', {
        getItem: () => {
          throw new Error('blocked')
        },
        setItem: () => {}
      })
    ).toBeUndefined()
  })

  it('never throws when the global localStorage getter itself throws SecurityError', () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('blocked', 'SecurityError')
      }
    })

    try {
      expect(pendingFirstLanguage()).toBeUndefined()
      expect(firstSignInLanguage('en')).toBeUndefined()
      expect(() => markInstallSeeded()).not.toThrow()
      expect(() => forgetFirstLanguage()).not.toThrow()
    } finally {
      if (original) {
        Object.defineProperty(globalThis, 'localStorage', original)
      }
    }
  })
})
