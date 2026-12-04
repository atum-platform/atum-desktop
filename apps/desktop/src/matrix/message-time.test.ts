import { describe, expect, it } from 'vitest'

import { matrixClock, matrixDayLabel, matrixRosterTime, matrixTranscriptFormats } from './message-time'

const zone = { timeZone: 'Asia/Ho_Chi_Minh' }
const at = (value: string) => Date.parse(value)

describe('Matrix message time', () => {
  it('uses the app locale and a pinned local time zone', () => {
    const timestamp = at('2026-10-29T07:32:00.000Z')

    expect(matrixClock(timestamp, 'en', zone)).toBe('2:32 PM')
    expect(matrixClock(timestamp, 'vi', zone)).toBe('14:32')
    const formats = matrixTranscriptFormats('vi', zone.timeZone)
    expect(formats.clock.format(timestamp)).toBe('14:32')
    expect(formats.fullDate.format(timestamp)).toBe('Thứ Năm, 29 tháng 10, 2026')
  })

  it('labels calendar days relative to local midnight for any supplied now', () => {
    const now = at('2026-10-31T05:00:00.000Z')

    expect(matrixDayLabel(at('2026-10-31T00:01:00.000Z'), 'en', now, zone)).toBe('Today')
    expect(matrixDayLabel(at('2026-10-30T16:59:00.000Z'), 'vi', now, zone)).toBe('Hôm qua')
    expect(matrixDayLabel(at('2026-10-29T07:32:00.000Z'), 'en', now, zone)).toBe('Thursday, October 29')
    expect(matrixDayLabel(at('2025-12-03T07:32:00.000Z'), 'en', now, zone)).toBe('Wednesday, December 3, 2025')
  })

  it('dates a roster row: the clock today, the weekday this week, a short date beyond', () => {
    const now = at('2026-12-03T05:00:00.000Z') // Thursday, 12:00 in Ho Chi Minh City

    expect(matrixRosterTime(at('2026-12-03T07:32:00.000Z'), 'vi', now, zone)).toBe('14:32')
    expect(matrixRosterTime(at('2026-12-03T07:32:00.000Z'), 'en', now, zone)).toBe('2:32 PM')
    // Yesterday and earlier this week: the short weekday.
    expect(matrixRosterTime(at('2026-11-30T07:32:00.000Z'), 'en', now, zone)).toBe('Mon')
    expect(matrixRosterTime(at('2026-11-30T07:32:00.000Z'), 'vi', now, zone)).toBe('Thứ 2')
    expect(matrixRosterTime(at('2026-12-02T16:30:00.000Z'), 'en', now, zone)).toBe('Wed')
    // A week or more: a short date, with the year once it is another year's.
    expect(matrixRosterTime(at('2026-11-26T07:32:00.000Z'), 'en', now, zone)).toBe('11/26')
    expect(matrixRosterTime(at('2026-11-26T07:32:00.000Z'), 'vi', now, zone)).toBe('26/11')
    expect(matrixRosterTime(at('2025-11-03T07:32:00.000Z'), 'en', now, zone)).toBe('11/3/25')
    expect(matrixRosterTime(at('2025-11-03T07:32:00.000Z'), 'vi', now, zone)).toBe('3/11/25')
  })

  it('shows a clock for a message from a clock ahead of ours, and nothing for no time', () => {
    const now = at('2026-12-03T05:00:00.000Z')

    expect(matrixRosterTime(at('2026-12-04T01:00:00.000Z'), 'vi', now, zone)).toBe('8:00')
    expect(matrixRosterTime(Number.NaN, 'vi', now, zone)).toBeUndefined()
    expect(matrixRosterTime(0, 'vi', now, zone)).toBeUndefined()
  })
})
