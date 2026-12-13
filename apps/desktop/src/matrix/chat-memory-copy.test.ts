import { describe, expect, it } from 'vitest'

import { DESKTOP_LOCALES } from '../../shared/desktop-locale'
import {
  CHAT_MEMORY_ERROR_CODES,
  CHAT_MEMORY_INELIGIBLE_REASONS,
  findForbiddenChatMemoryTerms
} from '../../shared/matrix-chat-memory'

import {
  CHAT_MEMORY_COPY_KEYS,
  CHAT_MEMORY_COPY_LOCALES,
  chatMemoryCopy,
  chatMemoryErrorCopyKey,
  chatMemoryIneligibleCopyKey,
  copies,
  formatChatMemoryResumedSubtitle
} from './chat-memory-copy'

const FORBIDDEN_BY_LOCALE = {
  vi: ['ẩn danh', 'riêng tư', 'bí mật', 'dấu vết', 'biến mất', 'mã hóa'],
  ja: ['シークレット', 'プライベート', '秘密', '非公開', '非表示', 'オフレコ', '痕跡', '消える', '暗号化'],
  zh: ['无痕', '隐身', '隐私', '私密', '秘密', '保密', '隐藏', '痕迹', '消失', '加密'],
  'zh-hant': ['無痕', '隱身', '隱私', '私密', '秘密', '保密', '隱藏', '痕跡', '消失', '加密']
} as const

// Plain human language boundary: zero internal, protocol, HTTP, or implementation jargon.
const JARGON_PATTERNS = [
  /\bAPI\b/u,
  /\bHTTP\b/u,
  /\b(?:400|401|403|409|422|503)\b/u,
  /\bGET\b/u,
  /\bPUT\b/u,
  /\bSQL\b/u,
  /\bMatrix\b/iu,
  /roomId/iu,
  /\bgeneration\b/iu,
  /\bepoch\b/iu,
  /\btoken\b/iu,
  /\bcursor\b/iu,
  /\bcache\b/iu,
  /\bbinding\b/iu,
  /\bplacement\b/iu,
  /\bruntime\b/iu,
  /\bincarnation\b/iu,
  /\btombstoned?\b/iu,
  /\bGBrain\b/iu,
  /\bHermes\b/iu,
  /\bSynapse\b/iu,
  /\bMAS\b/u,
  /\bUUID\b/iu,
  /\bendpoint\b/iu,
  /\bpayload\b/iu,
  /\breconciling\b/iu,
  /\bpurged\b/iu,
  /\bexcluded\b/iu,
  /\bincluded\b/iu,
  /\bapplying\b/iu,
  /\bineligible\b/iu
]

describe('Per-chat memory pause 5-locale copy lock (REQ-AGENT-INCOGNITO-01 / §12)', () => {
  it('contains exactly 115 keys across all 5 desktop locales (575 localized strings)', () => {
    expect(CHAT_MEMORY_COPY_KEYS).toHaveLength(115)
    expect(new Set(CHAT_MEMORY_COPY_KEYS).size).toBe(115)
    expect([...CHAT_MEMORY_COPY_LOCALES].sort()).toEqual([...DESKTOP_LOCALES].sort())
    expect(Object.keys(copies).sort()).toEqual([...DESKTOP_LOCALES].sort())

    let totalStrings = 0

    for (const locale of DESKTOP_LOCALES) {
      const table = copies[locale]

      expect(Object.keys(table)).toEqual([...CHAT_MEMORY_COPY_KEYS])

      for (const key of CHAT_MEMORY_COPY_KEYS) {
        const value = table[key]

        totalStrings += 1
        expect(value.trim(), `${locale}.${key} must be non-empty`).not.toBe('')
        expect(value.normalize('NFC'), `${locale}.${key} must be Unicode NFC`).toBe(value)
      }
    }

    expect(totalStrings).toBe(575)
  })

  it('enforces zero §12 forbidden terms across all 5 locales', () => {
    for (const locale of DESKTOP_LOCALES) {
      for (const key of CHAT_MEMORY_COPY_KEYS) {
        const value = copies[locale][key]

        expect(
          findForbiddenChatMemoryTerms(value),
          `${locale}.${key} violated English §12 forbidden terms`
        ).toEqual([])

        if (locale !== 'en') {
          const localizedForbidden = FORBIDDEN_BY_LOCALE[locale]

          for (const term of localizedForbidden) {
            expect(
              value.toLowerCase().includes(term.toLowerCase()),
              `${locale}.${key} contained forbidden localized term '${term}'`
            ).toBe(false)
          }

          if (locale === 'vi') {
            // Standalone word 'ẩn' must not appear in Vietnamese copy.
            expect(
              /(?:^|[^\p{L}])ẩn(?:[^\p{L}]|$)/iu.test(value),
              `vi.${key} contained forbidden word 'ẩn'`
            ).toBe(false)
          }
        }
      }
    }
  })

  it('keeps calm, jargon-free human language with typographic punctuation in English', () => {
    for (const locale of DESKTOP_LOCALES) {
      for (const key of CHAT_MEMORY_COPY_KEYS) {
        const value = copies[locale][key]

        expect({ locale, key, exclamation: /[!！]/u.test(value) }).toEqual({
          locale,
          key,
          exclamation: false
        })

        for (const pattern of JARGON_PATTERNS) {
          expect({ locale, key, pattern: pattern.source, match: pattern.test(value) }).toEqual({
            locale,
            key,
            pattern: pattern.source,
            match: false
          })
        }
      }
    }

    for (const key of CHAT_MEMORY_COPY_KEYS) {
      const en = copies.en[key]

      expect({ key, please: /\bplease\b/iu.test(en) }).toEqual({ key, please: false })
      expect({ key, straightAsciiPunct: /'|\.\.\./u.test(en) }).toEqual({
        key,
        straightAsciiPunct: false
      })
    }
  })

  it('maintains %1$@ placeholder parity across all 5 locales and formats resumed subtitle', () => {
    const placeholderRe = /%\d+\$[@a-z]+/gu

    for (const key of CHAT_MEMORY_COPY_KEYS) {
      const expectedTokens = key === 'stateOffResumedSubtitle' ? ['%1$@'] : []

      for (const locale of DESKTOP_LOCALES) {
        const tokens = copies[locale][key].match(placeholderRe) ?? []

        expect({ locale, key, tokens }).toEqual({ locale, key, tokens: expectedTokens })
      }
    }

    expect(formatChatMemoryResumedSubtitle(copies.en, '14:30')).toBe(
      'Memory resumed. Messages sent after 14:30 can be saved; earlier messages stay out of memory.'
    )
    expect(formatChatMemoryResumedSubtitle(copies.vi, '14:30')).toContain('14:30')
    expect(formatChatMemoryResumedSubtitle(copies.ja, '14:30')).toContain('14:30')
    expect(formatChatMemoryResumedSubtitle(copies.zh, '14:30')).toContain('14:30')
    expect(formatChatMemoryResumedSubtitle(copies['zh-hant'], '14:30')).toContain('14:30')
  })

  it('resolves locales (including zh-Hant casing and unknown fallback) and maps every contract enum', () => {
    expect(chatMemoryCopy('en').badgeActive).toBe('Memory paused')
    expect(chatMemoryCopy('vi').badgeActive).toBe('Đã tạm dừng ghi nhớ')
    expect(chatMemoryCopy('ja').badgeActive).toBe('記憶を一時停止中')
    expect(chatMemoryCopy('zh').badgeActive).toBe('记忆已暂停')
    expect(chatMemoryCopy('zh-hant').badgeActive).toBe('記憶已暫停')
    expect(chatMemoryCopy('zh-Hant').badgeActive).toBe('記憶已暫停')
    expect(chatMemoryCopy('unknown-locale').badgeActive).toBe('Memory paused')

    for (const reason of CHAT_MEMORY_INELIGIBLE_REASONS) {
      const key = chatMemoryIneligibleCopyKey(reason)

      expect(copies.en[key]).toBeTruthy()
    }

    expect(chatMemoryIneligibleCopyKey(undefined)).toBe('ineligibleFallback')

    for (const code of CHAT_MEMORY_ERROR_CODES) {
      const key = chatMemoryErrorCopyKey(code)

      expect(copies.en[key]).toBeTruthy()
    }

    expect(chatMemoryErrorCopyKey('network_unknown')).toBe('errorNetworkUnknown')
  })
})
