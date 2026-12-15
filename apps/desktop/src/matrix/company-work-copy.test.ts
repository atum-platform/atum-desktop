import { describe, expect, it } from 'vitest'

import { DESKTOP_LOCALES } from '../../shared/desktop-locale'

import lock from './__fixtures__/company-work-copy-lock-v1.json'
import {
  COMPANY_WORK_COPY_LOCALES,
  companyWorkCopy,
  companyWorkFormat,
  formatCompanyWorkCopy
} from './company-work-copy'

// The Neon lock (copy-space-work-split-phase2-v1-20261214) is the only source of these words:
// 279 keys × 5 locales = 1,395 strings, character for character, NFC, with matching positional tokens.

const TOKEN = /%\d\$(?:@|lld)/gu

function tokens(value: string): string[] {
  return [...value.matchAll(TOKEN)].map(match => match[0]).sort()
}

describe('company work copy', () => {
  it('carries all five desktop locales', () => {
    expect([...COMPANY_WORK_COPY_LOCALES].sort()).toEqual([...DESKTOP_LOCALES].sort())
    expect(Object.keys(lock.locales).sort()).toEqual([...DESKTOP_LOCALES].sort())
  })

  it('holds exactly the 279 locked keys in seven sections (37 + 99 + 52 + 24 + 27 + 32 + 8), 24 of them parameterized', () => {
    expect(lock.prefix).toBe('src.matrix.company-work-copy.copies')
    expect(Object.fromEntries(Object.entries(lock.sections).map(([section, keys]) => [section, keys.length]))).toEqual({
      1: 37, 2: 99, 3: 52, 4: 24, 5: 27, 6: 32, 7: 8
    })
    const all = Object.values(lock.sections).flat()
    expect(all).toHaveLength(279)
    expect(new Set(all).size).toBe(279)
    expect(Object.keys(companyWorkCopy('en'))).toEqual(all)
    expect(Object.values(lock.placeholders).filter(list => list.length > 0)).toHaveLength(24)
  })

  it('totals 1,395 non-empty strings', () => {
    const strings = DESKTOP_LOCALES.flatMap(locale => Object.values(companyWorkCopy(locale)))
    expect(strings).toHaveLength(1395)
    expect(strings.every(value => value.length > 0)).toBe(true)
  })

  it.each(DESKTOP_LOCALES)('%s is the locked copy verbatim', locale => {
    expect(companyWorkCopy(locale)).toEqual(lock.locales[locale])
  })

  it.each(DESKTOP_LOCALES)('%s is complete, NFC-normalized and keeps every positional token', locale => {
    const copy = companyWorkCopy(locale) as unknown as Record<string, string>
    const placeholders = lock.placeholders as Record<string, string[]>

    for (const [key, value] of Object.entries(copy)) {
      expect(value.length, key).toBeGreaterThan(0)
      expect(value.normalize('NFC'), key).toBe(value)
      expect(tokens(value), `${locale}.${key}`).toEqual(placeholders[key])
      expect(/\{[a-zA-Z]+\}/u.test(value), `${locale}.${key} raw brace`).toBe(false)
    }
  })

  it('never says internal or protocol words, and never exclaims', () => {
    const jargon =
      /(\bG-ACP\b|\bACP\b|\bRD-7\b|\bcgen\b|\binc\b|\blease\b|\bnonce\b|\bepoch\b|\bSQLite\b|\bSQL\b|\bRPC\b|\bMatrix\b|\bhomeserver\b|\bdaemon\b|\bsidecar\b|\bmTLS\b|\bJWT\b|SHA-256|\bPKCE\b|\bwebhook\b|\bcontainer\b|\bSPKI\b|\bHMAC\b|\bUUID\b|\bAPI\b|\bHTTP\b|\bOAuth\b|\btoken\b|\bassertion\b|\bcursor\b|\bpayload\b|\bendpoint\b|\btunnel\b|\brelay\b|\bsocket\b|\bticket\b|\bredeem\b|\bcache\b|\bHermes\b|\bSynapse\b|\bMAS\b|\bGBrain\b|\b(?:400|401|403|404|409|429|500|502|503)\b)/iu

    for (const locale of DESKTOP_LOCALES) {
      for (const [key, value] of Object.entries(companyWorkCopy(locale))) {
        expect(jargon.test(value), `${locale}.${key}`).toBe(false)
        expect(/[!！]/u.test(value), `${locale}.${key}`).toBe(false)
      }
    }

    for (const value of Object.values(companyWorkCopy('en'))) {
      expect(/please/iu.test(value)).toBe(false)
      expect(value.includes("'")).toBe(false)
      expect(value.includes('...')).toBe(false)
    }
  })

  it('ships no remote Allow once or Answer action (G-ACP HOLD): Deny and Review on host only', () => {
    const keys = Object.keys(companyWorkCopy('en'))
    expect(keys.filter(key => /allow|answer/iu.test(key))).toEqual([])
    expect(companyWorkCopy('en').requestDenyAction).toBe('Deny')
    expect(companyWorkCopy('en').requestReviewOnHostBadge).toBe('Review on host')
  })

  it('fills positional tokens by index, in any order the locale writes them', () => {
    const ja = companyWorkCopy('ja')
    expect(companyWorkFormat.entryHostListedSubtitle(ja, 'Atlas', 'Studio Mac')).toBe('Studio Mac の Atlas')
    expect(companyWorkFormat.hostModeActiveBody(companyWorkCopy('en'), 'Atlas', 'Acme')).toBe(
      'Hosting Atlas for Acme. Personal Work is separated and locked on this Mac account while designated.'
    )
    expect(companyWorkFormat.threadListCount(companyWorkCopy('en'), 1)).toBe('1 thread')
    expect(companyWorkFormat.threadListCount(companyWorkCopy('en'), 3)).toBe('3 threads')
    expect(companyWorkFormat.diffSummaryFiles(companyWorkCopy('vi'), 1)).toBe(companyWorkCopy('vi').diffSummaryFilesOne)
    expect(companyWorkFormat.replyStatusQueuedPosition(companyWorkCopy('en'), 2)).toBe('Queued · position 2')
    expect(formatCompanyWorkCopy('%1$@ and %2$@', 'A')).toBe('A and %2$@')
  })

  it('covers every parameterized key with a typed helper', () => {
    const parameterized = Object.entries(lock.placeholders).filter(([, list]) => list.length > 0).map(([key]) => key)
    const helpers = new Set(Object.keys(companyWorkFormat))
    const plural: Record<string, string> = { threadListCountMany: 'threadListCount', diffSummaryFilesCount: 'diffSummaryFiles' }

    for (const key of parameterized) {
      expect(helpers.has(plural[key] ?? key), key).toBe(true)
    }
  })

  it('falls back to English for an unknown locale', () => {
    expect(companyWorkCopy('xx').paneTitle).toBe('Company Work')
  })
})
