import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { DESKTOP_LOCALES } from '../../../shared/desktop-locale'

import { COMPANY_PEOPLE_ROLES_COPY_KEYS, companyPeopleRolesCopy, copies, formatCompanyPeopleRolesCopy } from './copy'

/** The lock's columns, in order; its `zh-Hant` column is desktop's `zh-hant`. */
const LOCK_COLUMNS = ['en', 'vi', 'ja', 'zh', 'zh-hant'] as const

function readLock(): Map<string, Record<(typeof LOCK_COLUMNS)[number], string>> {
  const text = readFileSync(resolve(__dirname, '__fixtures__/copy-lock-v1.md'), 'utf8')
  const rows = new Map<string, Record<(typeof LOCK_COLUMNS)[number], string>>()

  for (const line of text.split('\n')) {
    if (!line.startsWith('| `')) {
      continue
    }

    const cells = line.trim().replace(/^\|/u, '').replace(/\|$/u, '').split(' | ').map(cell => cell.trim())
    expect(cells).toHaveLength(6)
    const key = /^`([A-Za-z]+)`/u.exec(cells[0]!)![1]!
    expect(rows.has(key)).toBe(false)
    rows.set(key, Object.fromEntries(LOCK_COLUMNS.map((locale, index) => [locale, cells[index + 1]!])) as Record<(typeof LOCK_COLUMNS)[number], string>)
  }

  return rows
}

const JARGON = [
  /memberRef/iu,
  /snapshotDigest/iu,
  /schemaVersion/iu,
  /expectedRevision/iu,
  /descriptionRevision/iu,
  /\b409\b/u,
  /\b503\b/u,
  /\bAPI\b/u,
  /endpoint/iu,
  /cache/iu,
  /\bCAS\b/u
]

// People & roles is Team Space only: never personal contacts, guest access, or the Mac's address book.
const CROSS_DOMAIN = [
  /contact/iu,
  /guest/iu,
  /address[ -]?book/iu,
  /danh bạ/iu,
  /khách/iu,
  /連絡先/u,
  /ゲスト/u,
  /アドレス帳/u,
  /联系人/u,
  /通讯录/u,
  /访客/u,
  /聯絡人/u,
  /通訊錄/u,
  /訪客/u
]

describe('People & roles copy', () => {
  const lock = readLock()

  it('carries exactly the 72 locked keys in all five desktop locales', () => {
    expect(lock.size).toBe(72)
    expect([...COMPANY_PEOPLE_ROLES_COPY_KEYS]).toEqual([...lock.keys()])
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

    expect(compared).toBe(72)
  })

  it('is NFC-normalized, non-empty, and free of wire jargon and other domains', () => {
    let strings = 0

    for (const locale of DESKTOP_LOCALES) {
      for (const key of COMPANY_PEOPLE_ROLES_COPY_KEYS) {
        const value = copies[locale][key]

        strings += 1
        expect(value.trim()).not.toBe('')
        expect(value.normalize('NFC')).toBe(value)

        for (const pattern of [...JARGON, ...CROSS_DOMAIN]) {
          expect({ locale, key, match: pattern.test(value) }).toEqual({ locale, key, match: false })
        }
      }
    }

    expect(strings).toBe(360)
  })

  it('keeps every placeholder the English string uses, and fills them', () => {
    const slots = (value: string) => [...value.matchAll(/\{(\w+)\}/gu)].map(match => match[1]).sort()

    for (const key of COMPANY_PEOPLE_ROLES_COPY_KEYS) {
      for (const locale of DESKTOP_LOCALES) {
        expect({ key, locale, slots: slots(copies[locale][key]) }).toEqual({ key, locale, slots: slots(copies.en[key]) })
      }
    }

    expect(formatCompanyPeopleRolesCopy(copies.en.filteredCount, { shown: 2, total: 5 })).toBe('Showing 2 of 5')
    expect(formatCompanyPeopleRolesCopy(copies.vi.reportsToLine, { name: 'Bảo' })).toBe('Báo cáo cho Bảo')
    expect(formatCompanyPeopleRolesCopy(copies.ja.leadsChannel, {})).toBe('{channel} のリード')
    expect(companyPeopleRolesCopy('zh-hant').title).toBe('成員與角色')
  })
})
