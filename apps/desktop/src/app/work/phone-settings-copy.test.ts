import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { DESKTOP_LOCALES } from '../../../shared/desktop-locale'

import { copies, formatWorkPhoneCopy, WORK_PHONE_SETTINGS_COPY_KEYS, workPhoneSettingsCopy } from './phone-settings-copy'

/** The lock's locale columns, in order; its `zh-Hant` column is desktop's `zh-hant`. */
const LOCK_COLUMNS = ['en', 'vi', 'ja', 'zh', 'zh-hant'] as const

type LockRow = Record<(typeof LOCK_COLUMNS)[number], string>

function readLock(): Map<string, LockRow> {
  const text = readFileSync(resolve(__dirname, '__fixtures__/phone-settings-copy-lock-v1.md'), 'utf8')
  const rows = new Map<string, LockRow>()

  for (const line of text.split('\n')) {
    if (!line.startsWith('| `')) {
      continue
    }

    // Key | placeholders & types | en | vi | ja | zh | zh-Hant
    const cells = line.trim().replace(/^\|/u, '').replace(/\|$/u, '').split(' | ').map(cell => cell.trim())
    expect(cells).toHaveLength(7)
    const key = /^`([A-Za-z]+)`$/u.exec(cells[0]!)![1]!
    expect(rows.has(key)).toBe(false)
    rows.set(key, Object.fromEntries(LOCK_COLUMNS.map((locale, index) => [locale, cells[index + 2]!])) as LockRow)
  }

  return rows
}

/** The lock's banned wire, protocol and implementation words (lock "Plain human language"). */
const JARGON = [
  /HostStatement/iu,
  /ProjectAttestation/iu,
  /cls_gen/iu,
  /classGen/iu,
  /deviceServiceId/iu,
  /enrollmentEpoch/iu,
  /routeEpoch/iu,
  /grant_gen/iu,
  /\bSPKI\b/iu,
  /\bJWT\b/iu,
  /\bEdDSA\b/iu,
  /\bES256\b/iu,
  /loopback/iu,
  /sidecar/iu,
  /\bIPC\b/u,
  /SQLite/iu,
  /\bC[1-4]\b/u,
  /RD-7/iu,
  /\bP-[01]\b/u,
  /\bHMAC\b/u,
  /\bSHA\b/u,
  /\bUUID\b/iu,
  /endpoint/iu,
  /relay/iu,
  /tunnel/iu,
  /daemon/iu,
  /socket/iu,
  /cache/iu,
  /token/iu,
  /assertion/iu,
  /cursor/iu,
  /envelope/iu,
  /payload/iu,
  /\bAPI\b/u,
  /OAuth/iu,
  /\bACP\b/u,
  /Codex/iu,
  /Claude/iu,
  /\b(?:403|404|409|410|426|429|503)\b/u
]

describe('Phone access copy', () => {
  const lock = readLock()

  it('carries exactly the 143 locked keys, in lock order, in all five desktop locales', () => {
    expect(lock.size).toBe(143)
    expect([...WORK_PHONE_SETTINGS_COPY_KEYS]).toEqual([...lock.keys()])
    expect(Object.keys(copies).sort()).toEqual([...DESKTOP_LOCALES].sort())

    for (const locale of DESKTOP_LOCALES) {
      expect(Object.keys(copies[locale])).toEqual([...lock.keys()])
    }
  })

  it.each(LOCK_COLUMNS)('matches the lock character for character in %s', locale => {
    let compared = 0

    for (const [key, values] of lock) {
      expect({ key, value: copies[locale][key as keyof (typeof copies)['en']] }).toEqual({ key, value: values[locale] })
      compared += 1
    }

    expect(compared).toBe(143)
  })

  it('is NFC-normalized, non-empty, calm, and free of wire jargon', () => {
    let strings = 0

    for (const locale of DESKTOP_LOCALES) {
      for (const key of WORK_PHONE_SETTINGS_COPY_KEYS) {
        const value = copies[locale][key]

        strings += 1
        expect(value.trim()).not.toBe('')
        expect(value.normalize('NFC')).toBe(value)
        expect({ locale, key, exclamation: /[!！]/u.test(value) }).toEqual({ locale, key, exclamation: false })

        for (const pattern of JARGON) {
          expect({ locale, key, match: pattern.test(value) }).toEqual({ locale, key, match: false })
        }
      }
    }

    expect(strings).toBe(715)
  })

  it('says no "please" in English and uses typographic apostrophes and ellipses', () => {
    for (const key of WORK_PHONE_SETTINGS_COPY_KEYS) {
      const value = copies.en[key]

      expect({ key, please: /please/iu.test(value) }).toEqual({ key, please: false })
      expect({ key, straight: /'|\.\.\./u.test(value) }).toEqual({ key, straight: false })
    }
  })

  it('keeps every placeholder the English string uses, in every locale, and fills them', () => {
    const slots = (value: string) => [...value.matchAll(/\{(\w+)\}/gu)].map(match => match[1]).sort()

    for (const key of WORK_PHONE_SETTINGS_COPY_KEYS) {
      for (const locale of DESKTOP_LOCALES) {
        expect({ key, locale, slots: slots(copies[locale][key]) }).toEqual({ key, locale, slots: slots(copies.en[key]) })
      }
    }

    expect(formatWorkPhoneCopy(copies.en.summaryPhonesCount, { count: 3 })).toBe('3 paired phones')
    expect(formatWorkPhoneCopy(copies.en.permissionToggleAccessibilityLabel, { permission: 'Reply', phone: 'iPhone' })).toBe(
      'Allow Reply for iPhone'
    )
    expect(formatWorkPhoneCopy(copies.ja.pairModalNamedTitle, {})).toBe('{phone} をペアリング')
    expect(workPhoneSettingsCopy('zh-hant').paneTitle).toBe('手機存取')
    expect(workPhoneSettingsCopy('xx').paneTitle).toBe('Phone access')
  })
})
