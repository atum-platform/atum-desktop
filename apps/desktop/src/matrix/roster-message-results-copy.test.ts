import { expect, it } from 'vitest'

import { rosterSearchCopy } from './roster-message-results-copy'

const LOCALES = ['en', 'vi', 'ja', 'zh', 'zh-hant'] as const

it('keeps desktop’s search words and adds the phone’s coverage words in every locale', () => {
  expect(rosterSearchCopy('en').searched(1)).toBe('Searched 1 chat')
  expect(rosterSearchCopy('en').searched(3)).toBe('Searched 3 chats')
  expect(rosterSearchCopy('en').phone.deviceChats(1)).toBe('1 private chat on this device')
  expect(rosterSearchCopy('en').phone.deviceChats(2)).toBe('2 private chats on this device')
  for (const locale of LOCALES) {
    const { phone, searchIn, plain, device, latest, company, partial } = rosterSearchCopy(locale)
    expect([searchIn, plain, device, latest, company, partial, phone.privatePlaceholder, phone.historyIncomplete,
      phone.deviceUnavailable, phone.plainFailed].every(value => value.trim().length > 0)).toBe(true)
    expect(phone.deviceChats(4)).toContain('4')
    expect(phone.earliestMatch('12 Nov')).toContain('12 Nov')
  }
})
