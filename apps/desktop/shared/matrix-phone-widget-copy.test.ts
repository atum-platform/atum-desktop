import { expect, it } from 'vitest'

import { DESKTOP_LOCALES } from './desktop-locale'
import { matrixPhoneWidgetCopy } from './matrix-phone-widget-copy'

it('writes every phone widget word in every desktop locale', () => {
  for (const locale of DESKTOP_LOCALES) {
    const { updatedAt, unreadCount, a11yChatsUnread, a11yNamedUnread, ...words } = matrixPhoneWidgetCopy(locale)

    expect(Object.values(words).every(value => value.trim().length > 0)).toBe(true)
    expect(updatedAt('09:41')).toContain('09:41')
    expect(a11yChatsUnread(3)).toContain('3')
    expect(a11yNamedUnread('Minh', 3)).toContain('Minh')
    expect(a11yNamedUnread('Minh', 3)).toContain('3')
    for (const count of [0, 1, 2]) expect(unreadCount(count)).toContain(String(count))
  }
})

it('renders the unread count at 0, 1 and 2 with one wording, so no plural forms are needed', () => {
  const expected: Record<string, [string, string, string]> = {
    en: ['0 unread', '1 unread', '2 unread'],
    vi: ['0 chưa đọc', '1 chưa đọc', '2 chưa đọc'],
    ja: ['未読 0 件', '未読 1 件', '未読 2 件'],
    zh: ['0 条未读', '1 条未读', '2 条未读'],
    'zh-hant': ['0 則未讀', '1 則未讀', '2 則未讀']
  }
  for (const locale of DESKTOP_LOCALES) {
    const { unreadCount } = matrixPhoneWidgetCopy(locale)
    expect([0, 1, 2].map(unreadCount)).toEqual(expected[locale])
  }
})

it('keeps widget words free of message text, prices and the economics', () => {
  for (const locale of DESKTOP_LOCALES) {
    const copy = matrixPhoneWidgetCopy(locale)
    const text = JSON.stringify({ ...copy, sample: [copy.updatedAt('T'), copy.unreadCount(2), copy.a11yChatsUnread(2), copy.a11yNamedUnread('N', 2)] })
    expect(text).not.toMatch(/proton|bonus|VND|₫|\$|please|!/i)
    expect(text).not.toMatch(/Nguyệt Thực/)
  }
})
