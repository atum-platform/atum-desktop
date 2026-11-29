import { expect, it } from 'vitest'

import { DESKTOP_LOCALES } from './desktop-locale'
import { matrixPhoneTrustCopy } from './matrix-phone-trust-copy'

it('writes every phone trust word in every desktop locale', () => {
  for (const locale of DESKTOP_LOCALES) {
    const { incomingBody, ...words } = matrixPhoneTrustCopy(locale)

    expect(Object.values(words).every(value => value.trim().length > 0)).toBe(true)
    expect(incomingBody('Mac mini')).toContain('Mac mini')
    expect(incomingBody(null)).not.toContain('null')
  }
})

it('uses security-copy’s terms, never the retired confirm wording', () => {
  expect(matrixPhoneTrustCopy('en').confirmTitle).toBe('Verify this iPhone')
  expect(matrixPhoneTrustCopy('ja').keySavedToast).toContain('復旧キー')
  for (const locale of DESKTOP_LOCALES) {
    const text = JSON.stringify(matrixPhoneTrustCopy(locale))
    expect(text).not.toMatch(/please|!|復元キー/i)
  }
})
