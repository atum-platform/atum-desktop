import { expect, it } from 'vitest'

import { DESKTOP_LOCALES } from './desktop-locale'
import { matrixPhoneCaptureCopy, type MatrixPhoneCaptureCopy } from './matrix-phone-capture-copy'

// Every leaf rendered with sample arguments, so formatters are checked like plain strings.
const rendered = (copy: MatrixPhoneCaptureCopy): Record<string, string> => {
  const out: Record<string, string> = {}
  const sample = (fn: (...args: never[]) => string): string[] => {
    switch (fn.length) {
      case 2:
        return [(fn as (a: string, b: string) => string)('ARG1', 'ARG2')]
      default:
        return [(fn as (a: unknown) => string)('ARG1'), (fn as (a: unknown) => string)(2)]
    }
  }
  const walk = (node: unknown, path: string) => {
    if (typeof node === 'string') out[path] = node
    else if (typeof node === 'function') sample(node as never).forEach((text, index) => (out[`${path}#${index}`] = text))
    else for (const [key, value] of Object.entries(node as object)) walk(value, path ? `${path}.${key}` : key)
  }
  walk(copy, '')
  return out
}

it('writes every phone capture word in every desktop locale, with the same keys', () => {
  const keys = Object.keys(rendered(matrixPhoneCaptureCopy('en'))).sort()
  for (const locale of DESKTOP_LOCALES) {
    const words = rendered(matrixPhoneCaptureCopy(locale))
    expect(Object.keys(words).sort()).toEqual(keys)
    for (const [key, value] of Object.entries(words)) expect(value.trim().length, `${locale} ${key}`).toBeGreaterThan(0)
  }
})

it('puts every argument into the sentence', () => {
  for (const locale of DESKTOP_LOCALES) {
    const copy = matrixPhoneCaptureCopy(locale)
    for (const fn of [copy.status.queued, copy.status.sent, copy.status.stopAgent, copy.confirm.send, copy.receipt.inboxJevDown, copy.receipt.command, copy.receipt.agentUnavailable, copy.receipt.confirm, copy.receipt.uncertain, copy.receipt.stopped])
      expect(fn('Raymond')).toContain('Raymond')
    for (const fn of [copy.receipt.inbox, copy.receipt.cancelled]) expect(fn('Dentist')).toContain('Dentist')
    expect(copy.receipt.inboxHint('Dentist', 'Raymond')).toMatch(/Dentist.*Raymond/)
    expect(copy.receipt.drive('2026-12', 'note.md')).toContain('Voice notes/2026-12/note.md')
    expect(copy.notice.queued('book the dentist')).toContain('book the dentist')
    for (const fn of [copy.settings.statusWaiting, copy.settings.statusConfirm, copy.recovered, copy.confirm.banner])
      for (const count of [0, 1, 2]) expect(fn(count)).toContain(String(count))
    // With no assistant yet, the example name is left out, never printed as null.
    for (const fn of [copy.settings.intro, copy.rules.agent]) {
      expect(fn('Raymond')).toContain('Raymond')
      expect(fn(null)).not.toContain('null')
    }
  }
})

it('says the plan’s English and Vietnamese, with English plurals', () => {
  const en = matrixPhoneCaptureCopy('en')
  const vi = matrixPhoneCaptureCopy('vi')
  expect(`${en.status.queued('Raymond')} · ${en.status.stop}`).toBe('Queued for Raymond · Stop')
  expect(`${vi.status.queued('Raymond')} · ${vi.status.stop}`).toBe('Đang chờ gửi cho Raymond · Dừng')
  expect(en.notify.stop).toBe('Stop')
  expect(en.rules.queued).toBe('Tasks wait 10 seconds before they start, so you can stop them.')
  expect(en.notice.queued('Raymond, book the dentist')).toBe('🎙 Queued: “Raymond, book the dentist” · Starts in 10 s')
  expect(en.notice.cancelled).toBe('Cancelled · saved to Inbox')
  expect(en.recovered(1)).toBe('1 recording recovered after Atum closed')
  expect(en.recovered(2)).toBe('2 recordings recovered after Atum closed')
  expect(en.settings.statusConfirm(1)).toBe('1 needs your OK')
  expect(en.settings.statusConfirm(2)).toBe('2 need your OK')
  expect(en.confirm.banner(1)).toBe('1 voice request needs your OK')
  expect(en.confirm.banner(3)).toBe('3 voice requests need your OK')
  expect(vi.settings.title).toBe('Ghi âm nhanh')
  // The Action button instructions name the control as the Settings app shows it in that language.
  for (const locale of DESKTOP_LOCALES) {
    const copy = matrixPhoneCaptureCopy(locale)
    expect(copy.setup.button.body).toContain(`Atum › ${copy.control.name}`)
    expect(copy.setup.button.other).toContain(copy.control.name)
  }
})

it('never asks for an OK because the phone was locked, and never shows prices', () => {
  for (const locale of DESKTOP_LOCALES) {
    const text = Object.values(rendered(matrixPhoneCaptureCopy(locale))).join('\n')
    expect(text).not.toMatch(/proton|bonus|VND|₫|\$|please/i)
    expect(text).not.toMatch(/Nguyệt Thực/)
    expect(text).not.toMatch(/locked|khóa màn hình|ロック中|已锁定|已鎖定/i)
  }
  // The Voice capture chat keeps one name on every device, whatever the language.
  for (const locale of DESKTOP_LOCALES) expect(matrixPhoneCaptureCopy(locale).room.name).toBe('Voice capture')
})
