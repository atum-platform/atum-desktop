import { describe, expect, it } from 'vitest'

import { DESKTOP_LOCALES } from '../../../shared/desktop-locale'

import lock from './__fixtures__/copy-lock-v1.json'
import {
  formatContactsCount,
  PERSONAL_CONTACT_RELATIONSHIP_PRESETS,
  PERSONAL_CONTACTS_COPY_LOCALES,
  personalContactsCopy
} from './copy'

// The Neon lock (copy-contacts-v1-20261213) is the only source of these words: every locale,
// every key, character for character, NFC.

function strings(value: unknown, path = ''): Array<[string, string]> {
  if (typeof value === 'string') {
    return [[path, value]]
  }

  return Object.entries(value as Record<string, unknown>).flatMap(([key, inner]) =>
    strings(inner, path ? `${path}.${key}` : key)
  )
}

describe('Personal Contacts copy', () => {
  it('carries all five desktop locales', () => {
    expect([...PERSONAL_CONTACTS_COPY_LOCALES].sort()).toEqual([...DESKTOP_LOCALES].sort())
    expect(Object.keys(lock.locales).sort()).toEqual([...DESKTOP_LOCALES].sort())
  })

  it.each(DESKTOP_LOCALES)('%s is the locked copy verbatim', locale => {
    expect(personalContactsCopy(locale)).toEqual(lock.locales[locale])
  })

  it.each(DESKTOP_LOCALES)('%s is complete and NFC-normalized', locale => {
    const english = strings(personalContactsCopy('en')).map(([path]) => path)
    const entries = strings(personalContactsCopy(locale))

    expect(entries.map(([path]) => path)).toEqual(english)

    for (const [path, value] of entries) {
      expect(value.length, path).toBeGreaterThan(0)
      expect(value.normalize('NFC'), path).toBe(value)
    }
  })

  it('never says wire or internal words', () => {
    const jargon = /\b(MXID|principal|schemaVersion|bookRevision|revision|409|503|API|endpoint|cache)\b/iu

    for (const locale of DESKTOP_LOCALES) {
      for (const [path, value] of strings(personalContactsCopy(locale))) {
        expect(jargon.test(value), `${locale}.${path}`).toBe(false)
      }
    }
  })

  it('offers the six relationship suggestions in the locked order', () => {
    expect(PERSONAL_CONTACT_RELATIONSHIP_PRESETS).toEqual(['friend', 'family', 'colleague', 'partner', 'client', 'advisor'])
    expect(personalContactsCopy('vi').relationshipPreset.colleague).toBe('Đồng nghiệp')
  })

  it('counts with the locked forms', () => {
    expect(formatContactsCount(personalContactsCopy('en'), 1)).toBe('1 contact')
    expect(formatContactsCount(personalContactsCopy('en'), 3)).toBe('3 contacts')
    expect(formatContactsCount(personalContactsCopy('ja'), 12)).toBe('12件の連絡先')
    expect(formatContactsCount(personalContactsCopy('zh-hant'), 0)).toBe('0 位聯絡人')
  })

  it('falls back to English for an unknown locale', () => {
    expect(personalContactsCopy('xx').title).toBe('Contacts')
  })
})
