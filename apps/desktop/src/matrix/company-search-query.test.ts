import { describe, expect, it } from 'vitest'

import {
  matrixCompanySearchDateMatches,
  matrixCompanySearchNeedsLoadedHistory,
  matrixCompanySearchTermMatches,
  parseMatrixCompanySearchQuery
} from '../../shared/matrix-company-search-query'

describe('Team space company search query', () => {
  it('parses operators, Unicode names, phrases, and plain terms without losing display chips', () => {
    const parsed = parseMatrixCompanySearchQuery('kế hoạch "ra mắt Việt Nam" from:@nguyễn in:#sản-phẩm after:2026-10-01 before:2026-11-01')

    expect(parsed).toMatchObject({
      terms: [{ value: 'kế', quoted: false }, { value: 'hoạch', quoted: false }, { value: 'ra mắt Việt Nam', quoted: true }],
      from: '@nguyễn',
      in: '#sản-phẩm',
      after: '2026-10-01',
      before: '2026-11-01',
      errors: [],
      serverTerm: 'kế hoạch ra mắt Việt Nam'
    })
    expect(parsed.chips.map(chip => chip.operator)).toEqual(['phrase', 'from', 'in', 'after', 'before'])
  })

  it.each([
    ['before:2026-02-30 launch', 'invalid_date'],
    ['after:2026-13-01 launch', 'invalid_date'],
    ['before:2026-10-01 after:2026-10-02 launch', 'invalid_range'],
    ['from:me from:@lan launch', 'duplicate_operator'],
    ['in:general launch', 'invalid_operator'],
    ['"unfinished phrase', 'unterminated_quote']
  ] as const)('rejects invalid query %j as %s', (query, error) => {
    expect(parseMatrixCompanySearchQuery(query).errors).toContain(error)
  })

  it('folds accents for every term and applies Mattermost\'s local calendar bounds: before and after leave their own day out', () => {
    const parsed = parseMatrixCompanySearchQuery('"Da Lat" kế hoạch after:2026-10-28 before:2026-10-31')
    expect(matrixCompanySearchTermMatches('Đà Lạt có KẾ HOẠCH mới', parsed)).toBe(true)
    expect(matrixCompanySearchTermMatches('Đà Lạt chưa có lịch', parsed)).toBe(false)
    expect(matrixCompanySearchDateMatches(new Date(2026, 9, 28, 23, 59).getTime(), parsed)).toBe(false)
    expect(matrixCompanySearchDateMatches(new Date(2026, 9, 29, 0, 0).getTime(), parsed)).toBe(true)
    expect(matrixCompanySearchDateMatches(new Date(2026, 9, 30, 23, 59).getTime(), parsed)).toBe(true)
    expect(matrixCompanySearchDateMatches(new Date(2026, 9, 31, 0).getTime(), parsed)).toBe(false)
  })

  it('reads on: as that one local day', () => {
    const parsed = parseMatrixCompanySearchQuery('launch on:2026-10-29')

    expect(parsed.on).toBe('2026-10-29')
    expect(matrixCompanySearchDateMatches(new Date(2026, 9, 29, 0, 0).getTime(), parsed)).toBe(true)
    expect(matrixCompanySearchDateMatches(new Date(2026, 9, 29, 23, 59).getTime(), parsed)).toBe(true)
    expect(matrixCompanySearchDateMatches(new Date(2026, 9, 30, 0, 0).getTime(), parsed)).toBe(false)
    expect(parseMatrixCompanySearchQuery('launch on:2026-10-29 before:2026-10-29').errors).toContain('invalid_range')
    expect(parseMatrixCompanySearchQuery('launch on:2026-10-29 on:2026-10-30').errors).toContain('duplicate_operator')
  })

  it('excludes words, phrases, channels and people with a hyphen', () => {
    const parsed = parseMatrixCompanySearchQuery('test -release -"go live" -in:#ops -in:#hr -from:@eric -from:me')

    expect(parsed.errors).toEqual([])
    expect(parsed.serverTerm).toBe('test')
    expect(parsed.excludedIn).toEqual(['#ops', '#hr'])
    expect(parsed.excludedFrom).toEqual(['@eric', 'me'])
    expect(parsed.chips.map(chip => chip.label)).toEqual(['-release', '-“go live”', '-in:#ops', '-in:#hr', '-from:@eric', '-from:me'])
    expect(matrixCompanySearchTermMatches('Test plan for Monday', parsed)).toBe(true)
    expect(matrixCompanySearchTermMatches('Test before the release', parsed)).toBe(false)
    expect(matrixCompanySearchTermMatches('Test, then go  live', parsed)).toBe(false)
    expect(parseMatrixCompanySearchQuery('test -before:2026-10-01').errors).toContain('invalid_operator')
  })

  it('takes a wildcard only at the end of a word, matching words that begin with it', () => {
    const parsed = parseMatrixCompanySearchQuery('rea*')

    expect(parsed.serverTerm).toBe('rea')
    expect(matrixCompanySearchTermMatches('We reached it', parsed)).toBe(true)
    expect(matrixCompanySearchTermMatches('Area status', parsed)).toBe(false)
    expect(parseMatrixCompanySearchQuery('*each').errors).toContain('invalid_operator')
    expect(parseMatrixCompanySearchQuery('re*ch').errors).toContain('invalid_operator')
  })

  it('keeps terms, phrases and files server-side and uses loaded history only without a term', () => {
    expect(matrixCompanySearchNeedsLoadedHistory(parseMatrixCompanySearchQuery('launch from:me in:#general'), 'messages')).toBe(false)
    expect(matrixCompanySearchNeedsLoadedHistory(parseMatrixCompanySearchQuery('"exact launch"'), 'messages')).toBe(false)
    expect(matrixCompanySearchNeedsLoadedHistory(parseMatrixCompanySearchQuery('before:2026-10-30'), 'messages')).toBe(true)
    expect(matrixCompanySearchNeedsLoadedHistory(parseMatrixCompanySearchQuery('launch'), 'files')).toBe(false)
  })
})
