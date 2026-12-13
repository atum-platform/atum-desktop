import { describe, expect, it } from 'vitest'

import {
  COMPANY_DESCRIPTION_TITLE_MAX_CODE_POINTS,
  COMPANY_PEOPLE_ROLES_ERROR_CODES,
  COMPANY_PEOPLE_ROLES_SCHEMA_VERSION,
  companyPeopleRolesCodePointLength,
  decodeCompanyMemberDescriptionConflictResponse,
  decodeCompanyMemberDescriptionPatchResponse,
  decodeCompanyPeopleRolesErrorResponse,
  decodeCompanyPeopleRolesResponse,
  isCanonicalCompanyTitle,
  isValidCompanyMemberRef,
  isValidCompanyPeopleRolesCompanyId,
  parseCompanyMemberDescriptionPatchRequest,
  parseMatrixCompanyMemberDescriptionUpdateInput,
  sanitizeCompanyTitle
} from './matrix-company-people-roles'

const companyId = '11111111-1111-4111-8111-1111111111aa'
const channelId = '22222222-2222-4222-8222-2222222222bb'
const memberRefA = 'A'.repeat(43)
const memberRefB = 'B'.repeat(43)
const snapshotDigest = 'ab'.repeat(32)

describe('matrix-company-people-roles shared wire models & validators', () => {
  it('validates companyId and memberRef strictly before URL interpolation', () => {
    expect(isValidCompanyPeopleRolesCompanyId(companyId)).toBe(true)
    expect(isValidCompanyPeopleRolesCompanyId(companyId.toUpperCase())).toBe(false)
    expect(isValidCompanyPeopleRolesCompanyId('../other')).toBe(false)
    expect(isValidCompanyPeopleRolesCompanyId(`${companyId}?x=1`)).toBe(false)

    expect(isValidCompanyMemberRef(memberRefA)).toBe(true)
    expect(isValidCompanyMemberRef('a-_0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcd')).toBe(true)
    expect(isValidCompanyMemberRef('A'.repeat(42))).toBe(false)
    expect(isValidCompanyMemberRef('A'.repeat(44))).toBe(false)
    expect(isValidCompanyMemberRef(`${'A'.repeat(42)}/`)).toBe(false)
    expect(isValidCompanyMemberRef(`${'A'.repeat(42)}+`)).toBe(false)
  })

  it('validates GET people-roles responses strictly and rejects leaked or malformed fields', () => {
    const valid = {
      schemaVersion: COMPANY_PEOPLE_ROLES_SCHEMA_VERSION,
      companyId,
      viewer: { memberRef: memberRefA, role: 'member' },
      snapshotDigest,
      people: [
        {
          memberRef: memberRefA,
          role: 'member',
          channelLeadOf: [],
          title: null,
          reportsTo: memberRefB,
          descriptionRevision: 0
        },
        {
          memberRef: memberRefB,
          role: 'admin',
          channelLeadOf: [{ channelId, revision: 2 }],
          title: 'Engineering manager',
          reportsTo: null,
          descriptionRevision: 4
        }
      ]
    }

    expect(decodeCompanyPeopleRolesResponse(valid)).toEqual(valid)

    // Reject unknown/leaked principal or handle fields, wrong schemaVersion, bad digest, short memberRef, bad lead revision.
    expect(
      decodeCompanyPeopleRolesResponse({
        ...valid,
        people: [{ ...valid.people[0], principalId: companyId }]
      })
    ).toBeNull()
    expect(
      decodeCompanyPeopleRolesResponse({
        ...valid,
        extra: true
      })
    ).toBeNull()
    expect(
      decodeCompanyPeopleRolesResponse({
        ...valid,
        schemaVersion: 2
      })
    ).toBeNull()
    expect(
      decodeCompanyPeopleRolesResponse({
        ...valid,
        snapshotDigest: 'not-a-sha256'
      })
    ).toBeNull()
    expect(
      decodeCompanyPeopleRolesResponse({
        ...valid,
        viewer: { memberRef: 'short', role: 'owner' }
      })
    ).toBeNull()
    expect(
      decodeCompanyPeopleRolesResponse({
        ...valid,
        people: [
          {
            ...valid.people[1],
            channelLeadOf: [{ channelId, revision: 0 }]
          }
        ]
      })
    ).toBeNull()
    expect(
      decodeCompanyPeopleRolesResponse({
        ...valid,
        people: [
          {
            ...valid.people[0],
            role: 'superadmin'
          }
        ]
      })
    ).toBeNull()
  })

  it('validates PATCH description requests, IPC update inputs, responses, typed 409 conflicts, and error envelopes', () => {
    expect(
      parseCompanyMemberDescriptionPatchRequest({
        schemaVersion: 1,
        expectedRevision: 0,
        title: 'Staff Engineer',
        reportsTo: memberRefB
      })
    ).toEqual({
      schemaVersion: 1,
      expectedRevision: 0,
      title: 'Staff Engineer',
      reportsTo: memberRefB
    })

    expect(
      parseCompanyMemberDescriptionPatchRequest({
        schemaVersion: 1,
        expectedRevision: 3,
        title: null,
        reportsTo: null
      })
    ).toEqual({
      schemaVersion: 1,
      expectedRevision: 3,
      title: null,
      reportsTo: null
    })

    // Must provide at least one editable field and zero unknown/role keys.
    expect(
      parseCompanyMemberDescriptionPatchRequest({
        schemaVersion: 1,
        expectedRevision: 0
      })
    ).toBeNull()
    expect(
      parseCompanyMemberDescriptionPatchRequest({
        schemaVersion: 1,
        expectedRevision: 0,
        title: 'Lead',
        role: 'owner'
      })
    ).toBeNull()
    expect(
      parseCompanyMemberDescriptionPatchRequest({
        schemaVersion: 1,
        expectedRevision: -1,
        title: 'Lead'
      })
    ).toBeNull()

    // IPC update input enforces valid companyId, valid memberRef, no self-reporting, and closed keys.
    expect(
      parseMatrixCompanyMemberDescriptionUpdateInput({
        companyId,
        memberRef: memberRefA,
        expectedRevision: 1,
        title: 'Design Lead',
        reportsTo: memberRefB
      })
    ).toEqual({
      companyId,
      memberRef: memberRefA,
      expectedRevision: 1,
      title: 'Design Lead',
      reportsTo: memberRefB
    })
    expect(
      parseMatrixCompanyMemberDescriptionUpdateInput({
        companyId,
        memberRef: memberRefA,
        expectedRevision: 1,
        reportsTo: memberRefA
      })
    ).toBeNull()
    expect(
      parseMatrixCompanyMemberDescriptionUpdateInput({
        companyId,
        memberRef: memberRefA,
        expectedRevision: 1,
        title: 'Design Lead',
        role: 'admin'
      })
    ).toBeNull()

    const description = {
      memberRef: memberRefA,
      title: 'Staff Engineer',
      reportsTo: memberRefB,
      descriptionRevision: 2
    }

    expect(
      decodeCompanyMemberDescriptionPatchResponse({
        schemaVersion: 1,
        companyId,
        description
      })
    ).toEqual({
      schemaVersion: 1,
      companyId,
      description
    })

    expect(
      decodeCompanyMemberDescriptionConflictResponse({
        schemaVersion: 1,
        error: 'conflict',
        scope: 'description',
        current: description
      })
    ).toEqual({
      schemaVersion: 1,
      error: 'conflict',
      scope: 'description',
      current: description
    })

    expect(
      decodeCompanyMemberDescriptionConflictResponse({
        schemaVersion: 1,
        error: 'conflict',
        scope: 'book',
        current: description
      })
    ).toBeNull()

    for (const error of COMPANY_PEOPLE_ROLES_ERROR_CODES) {
      expect(decodeCompanyPeopleRolesErrorResponse({ schemaVersion: 1, error })).toEqual({
        schemaVersion: 1,
        error
      })
    }

    expect(decodeCompanyPeopleRolesErrorResponse({ schemaVersion: 1, error: 'conflict' })).toBeNull()
    expect(decodeCompanyPeopleRolesErrorResponse({ schemaVersion: 2, error: 'invalid' })).toBeNull()
  })

  it('aligns title NFC, trimming, whitespace, control, bidi, surrogate, and 160-code-point bounds with 0636 SQL', () => {
    expect(companyPeopleRolesCodePointLength('\u{1F600}'.repeat(160))).toBe(160)
    expect(isCanonicalCompanyTitle('Tr\u01b0\u1edfng nh\u00f3m K\u1ef9 thu\u1eadt')).toBe(true)
    expect(isCanonicalCompanyTitle('\u{1F600}'.repeat(COMPANY_DESCRIPTION_TITLE_MAX_CODE_POINTS))).toBe(true)
    expect(isCanonicalCompanyTitle('\u{1F600}'.repeat(COMPANY_DESCRIPTION_TITLE_MAX_CODE_POINTS + 1))).toBe(false)

    expect(isCanonicalCompanyTitle('')).toBe(false)
    expect(isCanonicalCompanyTitle('   ')).toBe(false)
    expect(isCanonicalCompanyTitle(' Lead ')).toBe(false)
    expect(isCanonicalCompanyTitle('Lead  Manager')).toBe(false)
    expect(isCanonicalCompanyTitle('Bi\u0300nh Lead')).toBe(false)
    expect(isCanonicalCompanyTitle('Lead\nManager')).toBe(false)
    expect(isCanonicalCompanyTitle('Lead\rManager')).toBe(false)
    expect(isCanonicalCompanyTitle('Lead\tManager')).toBe(false)
    expect(isCanonicalCompanyTitle('Lead\u00a0Manager')).toBe(false)
    expect(isCanonicalCompanyTitle('Lead\u3000Manager')).toBe(false)
    expect(isCanonicalCompanyTitle('Lead\u202eManager')).toBe(false)
    expect(isCanonicalCompanyTitle('Lead\u2066Manager')).toBe(false)
    expect(isCanonicalCompanyTitle('Lead\u0085Manager')).toBe(false)
    expect(isCanonicalCompanyTitle('Lead\u2028Manager')).toBe(false)

    expect(sanitizeCompanyTitle('  Bi\u0300nh   Lead\u00a0Team\u3000Now  ')).toBe('B\u00ecnh Lead Team Now')
    expect(sanitizeCompanyTitle('   ')).toBeNull()
    expect(sanitizeCompanyTitle('Lead\nBreak')).toBeNull()
    expect(sanitizeCompanyTitle('Lead\tTab')).toBeNull()
    expect(sanitizeCompanyTitle('Lead\u202eBidi')).toBeNull()
    expect(sanitizeCompanyTitle('\u{1F600}'.repeat(161))).toBeNull()

    // Unpaired UTF-16 surrogates are rejected everywhere.
    for (const malformed of ['Lead\ud800', 'Lead\udc00', '\udc00\ud800', 'A\ud83dB']) {
      expect(isCanonicalCompanyTitle(malformed)).toBe(false)
      expect(sanitizeCompanyTitle(malformed)).toBeNull()
      expect(
        parseCompanyMemberDescriptionPatchRequest({
          schemaVersion: 1,
          expectedRevision: 0,
          title: malformed
        })
      ).toBeNull()
    }

    expect(
      parseCompanyMemberDescriptionPatchRequest({
        schemaVersion: 1,
        expectedRevision: 0,
        title: 'Lead \u{1F600}'
      })
    ).toEqual({
      schemaVersion: 1,
      expectedRevision: 0,
      title: 'Lead \u{1F600}'
    })
  })
})
