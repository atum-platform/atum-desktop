import { describe, expect, it } from 'vitest'

import { DESKTOP_LOCALES } from '../../shared/desktop-locale'

import { CALL_SYSTEM_SETTINGS_URLS, callCopy, type CallCopyKey, formatCallCopy, formatCallDuration } from './copy'

const keys = Object.keys(callCopy('en')) as CallCopyKey[]
const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/gu)].map(match => match[1]).sort()

describe('call copy (Neon lock 2026-12-13)', () => {
  it('covers the whole lock: 71 lines in every language', () => {
    expect(keys).toHaveLength(71)

    for (const locale of DESKTOP_LOCALES) {
      expect(Object.keys(callCopy(locale)).sort(), locale).toEqual([...keys].sort())
    }
  })

  it.each(DESKTOP_LOCALES)('has every line non-empty, trimmed, NFC and with the same placeholders in %s', locale => {
    const copy = callCopy(locale)

    for (const key of keys) {
      const text = copy[key]

      expect(text.trim(), `${locale}.${key}`).toBe(text)
      expect(text.length, `${locale}.${key}`).toBeGreaterThan(0)
      expect(text.normalize('NFC'), `${locale}.${key}`).toBe(text)
      expect(placeholders(text), `${locale}.${key}`).toEqual(placeholders(callCopy('en')[key]))
    }
  })

  it.each(DESKTOP_LOCALES)('never names the machinery underneath in %s', locale => {
    const copy = callCopy(locale)

    for (const key of keys) {
      expect(copy[key], `${locale}.${key}`).not.toMatch(/\b(?:SFU|LiveKit|Matrix|token|WebRTC|cryptor|JWT)\b/iu)
    }
  })

  it('says the locked Vietnamese and English lines verbatim', () => {
    const vi = callCopy('vi')
    const en = callCopy('en')

    expect(vi.startVoiceCall).toBe('Gọi thoại')
    expect(vi.turnOnCalls).toBe('Bật cuộc gọi')
    expect(vi.callsOffTitle).toBe('Cuộc gọi đang tắt trong đoạn chat này')
    expect(vi.microphoneDeniedDesktop).toBe(
      'Chưa có quyền dùng micrô. Bạn vẫn có thể nghe, hoặc bật quyền trong Cài đặt hệ thống.'
    )
    expect(vi.assistantMicActive).toBe('Micrô đang được dùng để ghi âm tin nhắn. Dừng ghi âm rồi thử lại.')
    expect(vi.timelineCallDuration).toBe('Cuộc gọi · {duration}')
    expect(en.callsNotEnabledForAccount).toBe("Calls aren't available for your account yet.")
    expect(en.encryptionError).toBe("This call can't be secured.")
    expect(en.connectTimedOut).toBe('Could not connect in time. Try again.')
    expect(callCopy('zh-hant').startVideoCall).toBe('視訊通話')
    expect(callCopy('zh').startVideoCall).toBe('视频通话')
    expect(callCopy('ja').hangUp).toBe('終了')
  })

  it('keeps desktop permission lines on System Settings and phone lines on Settings', () => {
    expect(callCopy('en').microphoneDeniedDesktop).toContain('System Settings')
    expect(callCopy('en').microphoneDeniedPhone).not.toContain('System Settings')
    expect(callCopy('vi').cameraDeniedDesktop).toContain('Cài đặt hệ thống')
    expect(callCopy('vi').cameraDeniedPhone).not.toContain('hệ thống')
    expect(Object.values(CALL_SYSTEM_SETTINGS_URLS)).toEqual([
      'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
      'x-apple.systempreferences:com.apple.preference.security?Privacy_Camera',
      'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
    ])
  })

  it('falls back to English for an unknown language', () => {
    expect(callCopy('fr')).toBe(callCopy('en'))
  })

  it('fills placeholders and formats durations with digits only', () => {
    expect(formatCallCopy(callCopy('vi').joinActiveCallParticipants, { count: 3 })).toBe('3 người đang trong cuộc gọi')
    expect(formatCallCopy('{count} in call', {})).toBe('{count} in call')
    expect(formatCallDuration(0)).toBe('0:00')
    expect(formatCallDuration(65_400)).toBe('1:05')
    expect(formatCallDuration(3_723_000)).toBe('1:02:03')
    expect(formatCallDuration(-5)).toBe('0:00')
  })
})
