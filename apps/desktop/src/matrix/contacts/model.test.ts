import { describe, expect, it } from 'vitest'

import type { PersonalContact } from '../../../shared/matrix-contacts'

import { personalContactsCopy } from './copy'
import { checkContactField, contactFieldError, contactMatchesQuery, contactOutcomeMessage } from './model'

const copy = personalContactsCopy('en')

const contact = (patch: Partial<PersonalContact> = {}): PersonalContact => ({
  contactId: '00000000-0000-4000-8000-00000000c0a1',
  subject: { matrixUser: '@linh:test', state: 'active' },
  alias: 'Linh',
  relationship: 'Co-founder',
  note: 'Loves phở\nCall on Fridays',
  revision: 1,
  createdAt: '2026-12-13T00:00:00Z',
  updatedAt: '2026-12-13T00:00:00Z',
  ...patch
})

describe('checkContactField', () => {
  it('turns blank into a cleared field', () => {
    expect(checkContactField('', 'alias')).toEqual({ value: null })
    expect(checkContactField('   　 ', 'relationship')).toEqual({ value: null })
    expect(checkContactField('\n\n', 'note')).toEqual({ value: null })
  })

  it('canonicalizes like the platform: NFC, trimmed, spaces collapsed', () => {
    expect(checkContactField('  Linh   Trần ', 'alias')).toEqual({ value: 'Linh Trần' })
    expect(checkContactField('Tràn', 'alias')).toEqual({ value: 'Tràn' })
    expect(checkContactField(' line one  \n  line two ', 'note')).toEqual({ value: 'line one\nline two' })
  })

  it('counts code points, not UTF-16 units, against the limits', () => {
    expect(checkContactField('😀'.repeat(120), 'alias')).toEqual({ value: '😀'.repeat(120) })
    expect(checkContactField('😀'.repeat(121), 'alias')).toEqual({ error: 'tooLong' })
    expect(checkContactField('a'.repeat(64), 'relationship')).toEqual({ value: 'a'.repeat(64) })
    expect(checkContactField('a'.repeat(65), 'relationship')).toEqual({ error: 'tooLong' })
    expect(checkContactField('a'.repeat(1001), 'note')).toEqual({ error: 'tooLong' })
  })

  it('refuses controls, bidi overrides and a line break in a one-line field', () => {
    expect(checkContactField('Linh‮', 'alias')).toEqual({ error: 'invalid' })
    expect(checkContactField('a\u0007b', 'note')).toEqual({ error: 'invalid' })
    expect(checkContactField('one\ntwo', 'relationship')).toEqual({ error: 'invalid' })
  })

  it('names each failure with the locked words', () => {
    expect(contactFieldError(copy, 'alias', 'tooLong')).toBe(copy.errorAliasTooLong)
    expect(contactFieldError(copy, 'relationship', 'tooLong')).toBe(copy.errorRelationshipTooLong)
    expect(contactFieldError(copy, 'note', 'tooLong')).toBe(copy.errorNoteTooLong)
    expect(contactFieldError(copy, 'note', 'invalid')).toBe(copy.errorInvalidCharacters)
  })
})

describe('contactOutcomeMessage', () => {
  it('maps every failure to a plain sentence', () => {
    expect(contactOutcomeMessage(copy, { outcome: 'conflict', current: contact() })).toBe(copy.errorConflictUpdated)
    expect(contactOutcomeMessage(copy, { outcome: 'conflict', scope: 'contact', current: null })).toBe(
      copy.errorConflictRemoved
    )
    expect(contactOutcomeMessage(copy, { outcome: 'conflict', scope: 'book', current: null })).toBe(copy.staleBanner)
    expect(contactOutcomeMessage(copy, { outcome: 'conflict', current: null })).toBe(copy.errorConflictRemoved)
    expect(contactOutcomeMessage(copy, { outcome: 'limit_reached' })).toBe(copy.errorLimitReached)
    expect(contactOutcomeMessage(copy, { outcome: 'subject_unavailable' })).toBe(copy.errorSubjectUnavailable)
    expect(contactOutcomeMessage(copy, { outcome: 'rate_limited' })).toBe(copy.errorRateLimited)
    expect(contactOutcomeMessage(copy, { outcome: 'unauthenticated' })).toBe(copy.errorReauth)
    expect(contactOutcomeMessage(copy, { outcome: 'unavailable' })).toBe(copy.errorUnavailable)
    expect(contactOutcomeMessage(copy, { outcome: 'denied' })).toBe(copy.errorUnavailable)
    expect(contactOutcomeMessage(copy, { outcome: 'not_found' })).toBe(copy.errorUnavailable)
    expect(contactOutcomeMessage(copy, { outcome: 'invalid' })).toBe(copy.errorInvalidCharacters)
    expect(contactOutcomeMessage(copy, { outcome: 'too_large' })).toBe(copy.errorInvalidCharacters)
  })
})

describe('contactMatchesQuery', () => {
  const row = { contact: contact(), name: 'Linh', handle: '@linhtran' }

  it('finds by name, @handle, relationship or note, accent- and case-insensitively', () => {
    expect(contactMatchesQuery(row, '')).toBe(true)
    expect(contactMatchesQuery(row, 'LINH')).toBe(true)
    expect(contactMatchesQuery(row, '@linhtran')).toBe(true)
    expect(contactMatchesQuery(row, 'co-founder')).toBe(true)
    expect(contactMatchesQuery(row, 'pho')).toBe(true)
    expect(contactMatchesQuery(row, 'fridays linh')).toBe(true)
    expect(contactMatchesQuery(row, 'mom')).toBe(false)
  })
})
