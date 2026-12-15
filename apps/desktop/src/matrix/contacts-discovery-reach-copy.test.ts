import { describe, expect, it } from 'vitest'

import { DESKTOP_LOCALES } from '../../shared/desktop-locale'

import lock from './__fixtures__/contacts-discovery-reach-copy-lock-v1.json'
import {
  CONTACTS_DISCOVERY_REACH_COPY_LOCALES,
  contactsDiscoveryReachCopy,
  formatReachCopy
} from './contacts-discovery-reach-copy'

// The Neon lock (copy-contacts-discovery-reach-v1-20261213 + locked-copy-contacts-default-and-s2-notices-20261215)
// is the only source of these words: 197 keys × 5 locales, character for character, NFC, with matching positional tokens.

const TOKEN = /%\d\$(?:@|lld)/gu

function tokens(value: string): string[] {
  return [...value.matchAll(TOKEN)].map(match => match[0]).sort()
}

describe('contacts discovery & reach copy', () => {
  it('carries all five desktop locales', () => {
    expect([...CONTACTS_DISCOVERY_REACH_COPY_LOCALES].sort()).toEqual([...DESKTOP_LOCALES].sort())
    expect(Object.keys(lock.locales).sort()).toEqual([...DESKTOP_LOCALES].sort())
  })

  it('holds exactly the 197 locked keys in four sections (19 + 49 + 69 + 60), 41 of them parameterized', () => {
    expect(lock.sections['1']).toHaveLength(19)
    expect(lock.sections['2']).toHaveLength(49)
    expect(lock.sections['3']).toHaveLength(69)
    expect(lock.sections['4']).toHaveLength(60)
    const all = Object.values(lock.sections).flat()
    expect(all).toHaveLength(197)
    expect(new Set(all).size).toBe(197)
    expect(Object.keys(contactsDiscoveryReachCopy('en'))).toEqual(all)
    expect(Object.values(lock.placeholders).filter(list => list.length > 0)).toHaveLength(41)
  })

  it.each(DESKTOP_LOCALES)('%s is the locked copy verbatim', locale => {
    expect(contactsDiscoveryReachCopy(locale)).toEqual(lock.locales[locale])
  })

  it.each(DESKTOP_LOCALES)('%s is complete, NFC-normalized and keeps every positional token', locale => {
    const copy = contactsDiscoveryReachCopy(locale) as unknown as Record<string, string>
    const placeholders = lock.placeholders as Record<string, string[]>

    for (const [key, value] of Object.entries(copy)) {
      expect(value.length, key).toBeGreaterThan(0)
      expect(value.normalize('NFC'), key).toBe(value)
      expect(tokens(value), `${locale}.${key}`).toEqual(placeholders[key])
      expect(/\{[a-zA-Z]+\}/u.test(value), `${locale}.${key} raw brace`).toBe(false)
    }
  })

  it('never says wire, internal, or protocol words, and never exclaims', () => {
    const jargon =
      /(matrix-strangers|\bOD-\d|\b(?:400|401|403|404|409|429|503)\b|\b0643\b|\bSQL\b|\bAPI\b|\bHTTP\b|\bMXID\b|\bMatrix\b|\bSynapse\b|\bMAS\b|\bHermes\b|\bRPC\b|only_me|friends_only|\bbroker\b|\btoken\b|\boutbox\b)/u

    for (const locale of DESKTOP_LOCALES) {
      for (const [key, value] of Object.entries(contactsDiscoveryReachCopy(locale))) {
        expect(jargon.test(value), `${locale}.${key}`).toBe(false)
        expect(/[!！]/u.test(value), `${locale}.${key}`).toBe(false)
      }
    }

    for (const value of Object.values(contactsDiscoveryReachCopy('en'))) {
      expect(/please/iu.test(value)).toBe(false)
      expect(value.includes("'")).toBe(false)
      expect(value.includes('...')).toBe(false)
    }
  })

  it('keeps visitor refusals uniform and neutral: no block, cap, Keep or setting is named', () => {
    for (const locale of DESKTOP_LOCALES) {
      const copy = contactsDiscoveryReachCopy(locale)
      const visitor = [copy.visitorRefusalUnavailable, copy.visitorRefusalTryLater, copy.visitorPausedNotice]

      for (const line of visitor) {
        expect(line).not.toContain(copy.blockConfirmAction)
        expect(line).not.toContain(copy.keepAction)
        expect(line).not.toContain('US$')
      }
    }

    expect(contactsDiscoveryReachCopy('en').visitorRefusalUnavailable).toBe('This assistant isn’t accepting messages right now.')
  })

  it('discloses the Contacts-only default-ON ceilings, blocklist summary and prepaid Protons billing in English and Vietnamese', () => {
    const en = contactsDiscoveryReachCopy('en')
    const vi = contactsDiscoveryReachCopy('vi')
    expect(en.reachDefaultsNote).toBe('On for saved contacts by default — capped at US$0.50 per contact and US$10 total per month.')
    expect(vi.reachDefaultsNote).toBe('Bật mặc định cho liên hệ đã lưu — giới hạn US$0.50 mỗi liên hệ và tổng US$10 mỗi tháng.')
    expect(en.reachBlocklistSummary).toBe('Block any contact anytime from their profile, or turn this off with one tap.')
    expect(vi.reachBlocklistSummary).toBe('Chặn bất kỳ liên hệ nào từ trang cá nhân của họ, hoặc tắt ngay chỉ với một chạm.')
    expect(en.reachToggleSubtitleOff).toBe('Off — only you can message your assistant.')
    expect(vi.reachToggleSubtitleOff).toBe('Đang tắt — chỉ mình bạn có thể nhắn tin cho trợ lý.')
    expect(en.policyModeSavedContactsLabel).toBe('Saved contacts (Default)')
    expect(vi.policyModeSavedContactsLabel).toBe('Liên hệ đã lưu (Mặc định)')
    expect(en.reachConfirmBillingLine).toContain('prepaid Protons')
    expect(vi.reachConfirmBillingLine).toContain('Proton trả trước')
  })

  it('fills positional tokens by index, in any order the locale writes them', () => {
    const ja = contactsDiscoveryReachCopy('ja')
    expect(formatReachCopy(ja.suggestionsSaveAllProgress, 2, 5)).toBe('5 件中 2 件を保存中…')
    expect(formatReachCopy(contactsDiscoveryReachCopy('en').reachToggleSubtitleOn, 'US$0.50', 'US$10')).toBe(
      'Saved contacts can message your assistant by default, capped at US$0.50 per contact and US$10 total per month.'
    )
    expect(formatReachCopy(contactsDiscoveryReachCopy('en').blockAssistantConfirmTitle, 'Bình')).toBe(
      'Block Bình from your assistant?'
    )
    expect(formatReachCopy('%1$@ and %2$@', 'A')).toBe('A and %2$@')
  })

  it('falls back to English for an unknown locale', () => {
    expect(contactsDiscoveryReachCopy('xx').inviteAcceptProvenanceBadge).toBe('Added via invitation')
  })
})
