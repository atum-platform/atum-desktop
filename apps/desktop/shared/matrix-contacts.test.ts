import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import {
  contactCodePointLength,
  isCanonicalContactText,
  isValidPersonalContactId,
  isValidPersonalContactMatrixUser,
  parsePersonalContactConflictResponse,
  parsePersonalContactErrorResponse,
  parsePersonalContactLimitReachedResponse,
  parsePersonalContactListResponse,
  parsePersonalContactReadResponse,
  parsePersonalContactRemoveRequest,
  parsePersonalContactRemoveResponse,
  parsePersonalContactSaveRequest,
  parsePersonalContactSaveResponse,
  parsePersonalContactUpdateRequest,
  parsePersonalContactUpdateResponse,
  PERSONAL_CONTACTS_FORBIDDEN_CLIENT_KEYS,
  PERSONAL_CONTACTS_FORBIDDEN_SERVER_KEYS,
  PERSONAL_CONTACTS_LIMITS,
  PERSONAL_CONTACTS_PINNED_SHA256,
  PERSONAL_CONTACTS_PROFILE,
  sanitizeContactAlias,
  sanitizeContactNote,
  sanitizeContactRelationship,
  sanitizeContactText
} from './matrix-contacts'

const packRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '__fixtures__', 'contacts-v1')

const contract = JSON.parse(readFileSync(path.join(packRoot, 'contract.json'), 'utf8')) as {
  contract_id: string
  version: number
  pack_files: string[]
  fixtures: Array<{
    file: string
    message: string
    expect: 'accept' | 'reject'
    violation?: string
  }>
}

const parsers: Record<string, (value: unknown) => unknown | null> = {
  'contacts.list.response': parsePersonalContactListResponse,
  'contacts.read.response': parsePersonalContactReadResponse,
  'contacts.save.request': parsePersonalContactSaveRequest,
  'contacts.save.response': parsePersonalContactSaveResponse,
  'contacts.update.request': parsePersonalContactUpdateRequest,
  'contacts.update.response': parsePersonalContactUpdateResponse,
  'contacts.remove.request': parsePersonalContactRemoveRequest,
  'contacts.remove.response': parsePersonalContactRemoveResponse,
  'contacts.conflict.response': parsePersonalContactConflictResponse,
  'contacts.limit_reached.response': parsePersonalContactLimitReachedResponse,
  'contacts.error.response': parsePersonalContactErrorResponse
}

describe('atum.contacts/1 frozen contract pack and strict wire parsers', () => {
  it('matches the pinned SHA-256 digest of the frozen platform pack byte-for-byte', () => {
    expect(`${contract.contract_id}/${contract.version}`).toBe(PERSONAL_CONTACTS_PROFILE)

    const digest = createHash('sha256')

    for (const file of contract.pack_files) {
      const name = Buffer.from(file, 'utf8')
      const body = readFileSync(path.join(packRoot, ...file.split('/')))
      const nameLen = Buffer.alloc(4)
      const bodyLen = Buffer.alloc(8)

      nameLen.writeUInt32BE(name.length)
      bodyLen.writeBigUInt64BE(BigInt(body.length))
      digest.update(nameLen).update(name).update(bodyLen).update(body)
    }

    const pinned = readFileSync(path.join(packRoot, 'PINNED-SHA256'), 'utf8').trim()
    const computed = digest.digest('hex')

    expect(pinned).toBe(PERSONAL_CONTACTS_PINNED_SHA256)
    expect(computed).toBe(pinned)
  })

  it('validates all 34 golden fixtures with zero skipped', () => {
    expect(contract.fixtures).toHaveLength(34)

    let accepted = 0
    let rejected = 0

    for (const fixture of contract.fixtures) {
      const parser = parsers[fixture.message]

      expect(parser, `missing parser for ${fixture.message}`).toBeTypeOf('function')
      const raw = JSON.parse(readFileSync(path.join(packRoot, ...fixture.file.split('/')), 'utf8')) as unknown
      const parsed = parser(raw)

      if (fixture.expect === 'accept') {
        expect(parsed, `expected accept for ${fixture.file}`).not.toBeNull()
        accepted += 1
      } else {
        expect(parsed, `expected reject (${fixture.violation ?? 'invalid'}) for ${fixture.file}`).toBeNull()
        rejected += 1
      }
    }

    expect(accepted + rejected).toBe(34)
    expect(accepted).toBeGreaterThan(0)
    expect(rejected).toBeGreaterThan(0)
  })
})

describe('atum.contacts/1 sanitizers and canonical rules', () => {
  it('counts Unicode scalar values (code points) rather than UTF-16 code units', () => {
    const emoji61 = '\u{1F600}'.repeat(61)
    const emoji120 = '\u{1F600}'.repeat(120)
    const emoji121 = '\u{1F600}'.repeat(121)

    expect(emoji61.length).toBe(122)
    expect(contactCodePointLength(emoji61)).toBe(61)
    expect(isCanonicalContactText(emoji61, 'alias')).toBe(true)
    expect(isCanonicalContactText(emoji120, 'alias')).toBe(true)
    expect(isCanonicalContactText(emoji121, 'alias')).toBe(false)

    expect(sanitizeContactAlias(emoji61)).toBe(emoji61)
    expect(sanitizeContactAlias(emoji120)).toBe(emoji120)
    expect(sanitizeContactAlias(emoji121)).toBeNull()
  })

  it('normalizes NFC, trims, and collapses horizontal whitespace for alias and relationship', () => {
    expect(sanitizeContactAlias('  Bi\u0300nh   Nguy\u00ea\u0303n  ')).toBe('B\u00ecnh Nguy\u1ec5n')
    expect(sanitizeContactAlias('A\u00a0\u3000B')).toBe('A B')
    expect(sanitizeContactRelationship('  close\u00a0\u2009friend  ')).toBe('close friend')
    expect(sanitizeContactRelationship('\u{1F465}'.repeat(PERSONAL_CONTACTS_LIMITS.relationshipMaxCodePoints))).toBe(
      '\u{1F465}'.repeat(64)
    )
    expect(
      sanitizeContactRelationship('\u{1F465}'.repeat(PERSONAL_CONTACTS_LIMITS.relationshipMaxCodePoints + 1))
    ).toBeNull()
  })

  it('normalizes note text while preserving internal newlines and enforcing both code-point and UTF-8 byte caps', () => {
    expect(sanitizeContactNote(' \n  Line 1   here \n\n  Line 2 \u00a0 end  \n ')).toBe('Line 1 here\n\nLine 2 end')
    expect(sanitizeContactNote('Bi\u0300nh\nHanoi')).toBe('B\u00ecnh\nHanoi')

    const note1000Emoji = '\u{1F600}'.repeat(1000)

    expect(Buffer.byteLength(note1000Emoji, 'utf8')).toBe(4000)
    expect(sanitizeContactNote(note1000Emoji)).toBe(note1000Emoji)
    expect(isCanonicalContactText(note1000Emoji, 'note')).toBe(true)

    expect(sanitizeContactNote('\u{1F600}'.repeat(1001))).toBeNull()
    expect(isCanonicalContactText('\u{1F600}'.repeat(1001), 'note')).toBe(false)
  })

  it('rejects empty, whitespace-only, control, non-ASCII space on wire, bidi, and lone surrogate strings', () => {
    expect(sanitizeContactAlias('')).toBeNull()
    expect(sanitizeContactAlias('   \u00a0  ')).toBeNull()
    expect(sanitizeContactAlias('Line 1\nLine 2')).toBeNull()
    expect(sanitizeContactAlias('Tab\there')).toBeNull()
    expect(sanitizeContactAlias('B\u202einh')).toBeNull()
    expect(sanitizeContactAlias('B\u2066inh')).toBeNull()
    expect(sanitizeContactAlias('B\u061cinh')).toBeNull()
    expect(sanitizeContactAlias('B\u200einh')).toBeNull()
    expect(sanitizeContactAlias('B\u2028inh')).toBeNull()
    expect(sanitizeContactAlias('bad\ud800surrogate')).toBeNull()

    expect(sanitizeContactRelationship('colleague\r\nlead')).toBeNull()
    expect(sanitizeContactNote('note\r\nline')).toBeNull()
    expect(sanitizeContactNote('note\tindented')).toBeNull()
    expect(sanitizeContactNote('note\u0000nul')).toBeNull()
    expect(sanitizeContactNote('note\u2029para')).toBeNull()
    expect(sanitizeContactNote('note\u202ebidi')).toBeNull()
    expect(sanitizeContactNote('  \n\n  ')).toBeNull()
    expect(sanitizeContactText('bad\udc00surrogate', 'note')).toBeNull()

    // Strict wire predicate refuses anything not already canonical.
    expect(isCanonicalContactText(' Bi\u0300nh', 'alias')).toBe(false)
    expect(isCanonicalContactText('Bi\u0300nh', 'alias')).toBe(false)
    expect(isCanonicalContactText('A  B', 'alias')).toBe(false)
    expect(isCanonicalContactText('A\u00a0B', 'alias')).toBe(false)
    expect(isCanonicalContactText('Line 1 \nLine 2', 'note')).toBe(false)
    expect(isCanonicalContactText('Line 1\n Line 2', 'note')).toBe(false)
    expect(isCanonicalContactText('\nLine 1', 'note')).toBe(false)
    expect(isCanonicalContactText('Line 1\n', 'note')).toBe(false)
  })
})

describe('atum.contacts/1 strict schema edge cases', () => {
  const validContact = {
    contactId: '0b6f5c9b-1c2d-4e5f-8a9b-0c1d2e3f4a5b',
    subject: { matrixUser: '@binh:chat.example', state: 'active' as const },
    alias: 'B\u00ecnh',
    relationship: 'friend',
    note: 'Met in Hanoi',
    revision: 1,
    createdAt: '2026-12-13T02:00:00Z',
    updatedAt: '2026-12-13T02:00:00Z'
  }

  it('rejects uppercase UUIDs and invalid MXIDs', () => {
    expect(isValidPersonalContactId('0b6f5c9b-1c2d-4e5f-8a9b-0c1d2e3f4a5b')).toBe(true)
    expect(isValidPersonalContactId('0B6F5C9B-1C2D-4E5F-8A9B-0C1D2E3F4A5B')).toBe(false)
    expect(isValidPersonalContactId('../evil')).toBe(false)

    expect(isValidPersonalContactMatrixUser('@binh:chat.example')).toBe(true)
    expect(isValidPersonalContactMatrixUser('@binh:chat.example:8448')).toBe(true)
    expect(isValidPersonalContactMatrixUser('binh:chat.example')).toBe(false)
    expect(isValidPersonalContactMatrixUser('@UPPER:chat.example')).toBe(false)
  })

  it('rejects every forbidden client and server key', () => {
    for (const key of PERSONAL_CONTACTS_FORBIDDEN_CLIENT_KEYS) {
      expect(
        parsePersonalContactSaveRequest({
          schemaVersion: 1,
          expectedBookRevision: 0,
          subject: { matrixUser: '@binh:chat.example' },
          [key]: 'forged'
        }),
        `forbidden client key ${key} must be rejected`
      ).toBeNull()
    }

    for (const key of PERSONAL_CONTACTS_FORBIDDEN_SERVER_KEYS) {
      expect(
        parsePersonalContactListResponse({
          schemaVersion: 1,
          bookRevision: 1,
          contacts: [{ ...validContact, [key]: 'leaked' }]
        }),
        `forbidden server key ${key} must be rejected`
      ).toBeNull()
    }
  })

  it('enforces update field requirement, revision bounds, limit === 500, and explicit conflict.current', () => {
    expect(
      parsePersonalContactUpdateRequest({
        schemaVersion: 1,
        expectedRevision: 1,
        note: null
      })
    ).toEqual({
      schemaVersion: 1,
      expectedRevision: 1,
      note: null
    })

    expect(
      parsePersonalContactUpdateRequest({
        schemaVersion: 1,
        expectedRevision: 1
      })
    ).toBeNull()

    expect(
      parsePersonalContactUpdateRequest({
        schemaVersion: 1,
        expectedRevision: 0,
        alias: 'B\u00ecnh'
      })
    ).toBeNull()

    expect(
      parsePersonalContactRemoveRequest({
        schemaVersion: 1,
        expectedRevision: 0
      })
    ).toBeNull()

    expect(
      parsePersonalContactSaveRequest({
        schemaVersion: 1,
        expectedBookRevision: -1,
        subject: { matrixUser: '@binh:chat.example' }
      })
    ).toBeNull()

    expect(
      parsePersonalContactLimitReachedResponse({
        schemaVersion: 1,
        error: 'limit_reached',
        limit: 499,
        bookRevision: 500
      })
    ).toBeNull()

    expect(
      parsePersonalContactConflictResponse({
        schemaVersion: 1,
        error: 'conflict',
        scope: 'book',
        bookRevision: 3
      })
    ).toBeNull()

    expect(
      parsePersonalContactListResponse({
        schemaVersion: 1,
        bookRevision: 501,
        contacts: Array.from({ length: 501 }, () => validContact)
      })
    ).toBeNull()
  })
})
