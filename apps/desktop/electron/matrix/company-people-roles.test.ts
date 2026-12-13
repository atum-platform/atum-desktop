import { describe, expect, it, vi } from 'vitest'

import {
  buildCompanyMemberDescriptionPatchUrl,
  buildCompanyPeopleRolesReadUrl,
  requestCompanyMemberDescriptionPatch,
  requestCompanyPeopleRoles
} from './company-people-roles'

const RESOURCE = 'https://api.example.test/api/matrix/v1'
const COMPANY_ID = '11111111-1111-4111-8111-1111111111aa'
const OTHER_COMPANY_ID = '33333333-3333-4333-8333-3333333333cc'
const CHANNEL_ID = '22222222-2222-4222-8222-2222222222bb'
const MEMBER_REF_A = 'A'.repeat(43)
const MEMBER_REF_B = 'B'.repeat(43)
const SNAPSHOT_DIGEST = 'ab'.repeat(32)
const GRANT = { accessToken: 'mas-human-access-token' }

const FORBIDDEN_HEADERS = [
  'cookie',
  'origin',
  'x-atum-principal',
  'x-atum-controller',
  'x-atum-runtime-credential',
  'x-atum-executor'
] as const

const samplePeopleRolesBody = {
  schemaVersion: 1,
  companyId: COMPANY_ID,
  viewer: { memberRef: MEMBER_REF_A, role: 'admin' },
  snapshotDigest: SNAPSHOT_DIGEST,
  people: [
    {
      memberRef: MEMBER_REF_A,
      role: 'admin',
      channelLeadOf: [{ channelId: CHANNEL_ID, revision: 2 }],
      title: 'Engineering manager',
      reportsTo: MEMBER_REF_B,
      descriptionRevision: 3
    },
    {
      memberRef: MEMBER_REF_B,
      role: 'owner',
      channelLeadOf: [],
      title: 'Founder',
      reportsTo: null,
      descriptionRevision: 1
    }
  ]
}

function jsonResponse(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...extraHeaders }
  })
}

describe('company-people-roles Electron HTTP client', () => {
  it('validates companyId and memberRef strictly before URL interpolation', () => {
    expect(buildCompanyPeopleRolesReadUrl(RESOURCE, COMPANY_ID)).toBe(
      `${RESOURCE}/companies/${COMPANY_ID}/people-roles`
    )
    expect(buildCompanyPeopleRolesReadUrl(`${RESOURCE}/`, COMPANY_ID)).toBe(
      `${RESOURCE}/companies/${COMPANY_ID}/people-roles`
    )
    expect(buildCompanyPeopleRolesReadUrl(RESOURCE, '../evil')).toBeNull()
    expect(buildCompanyPeopleRolesReadUrl(RESOURCE, `${COMPANY_ID}?extra=1`)).toBeNull()
    expect(buildCompanyPeopleRolesReadUrl('http://remote.example.test/api/matrix/v1', COMPANY_ID)).toBeNull()

    expect(buildCompanyMemberDescriptionPatchUrl(RESOURCE, COMPANY_ID, MEMBER_REF_A)).toBe(
      `${RESOURCE}/companies/${COMPANY_ID}/people/${MEMBER_REF_A}/description`
    )
    expect(buildCompanyMemberDescriptionPatchUrl(RESOURCE, COMPANY_ID, 'short')).toBeNull()
    expect(buildCompanyMemberDescriptionPatchUrl(RESOURCE, COMPANY_ID, `${'A'.repeat(42)}/`)).toBeNull()
    expect(buildCompanyMemberDescriptionPatchUrl(RESOURCE, '../evil', MEMBER_REF_A)).toBeNull()
  })

  it('sends fixed GET route with MAS bearer only, strict fetch options, and zero forbidden headers', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => jsonResponse(samplePeopleRolesBody, 200))
    const signal = AbortSignal.timeout(5_000)

    const result = await requestCompanyPeopleRoles(RESOURCE, GRANT, COMPANY_ID, signal, fetcher)

    expect(result).toEqual({ outcome: 'ok', data: samplePeopleRolesBody })
    expect(fetcher).toHaveBeenCalledTimes(1)

    const [url, init] = fetcher.mock.calls[0]!

    expect(url).toBe(`${RESOURCE}/companies/${COMPANY_ID}/people-roles`)
    expect(init?.method).toBe('GET')
    expect(init?.redirect).toBe('error')
    expect(init?.credentials).toBe('omit')
    expect(init?.cache).toBe('no-store')
    expect(init?.body).toBeUndefined()

    const headers = new Headers(init?.headers)

    expect(headers.get('authorization')).toBe(`Bearer ${GRANT.accessToken}`)
    expect(headers.get('accept')).toBe('application/json')

    for (const forbidden of FORBIDDEN_HEADERS) {
      expect(headers.has(forbidden), `forbidden header ${forbidden}`).toBe(false)
    }
  })

  it('fails closed locally on invalid companyId or bearer without calling fetch', async () => {
    const fetcher = vi.fn<typeof fetch>()

    expect(
      await requestCompanyPeopleRoles(RESOURCE, GRANT, '../traversal', AbortSignal.timeout(5_000), fetcher)
    ).toEqual({ outcome: 'invalid' })
    expect(
      await requestCompanyPeopleRoles(RESOURCE, { accessToken: '' }, COMPANY_ID, AbortSignal.timeout(5_000), fetcher)
    ).toEqual({ outcome: 'unauthenticated' })
    expect(
      await requestCompanyPeopleRoles(
        RESOURCE,
        { accessToken: 'bad token' },
        COMPANY_ID,
        AbortSignal.timeout(5_000),
        fetcher
      )
    ).toEqual({ outcome: 'unauthenticated' })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('maps GET HTTP statuses, non-JSON, schema drift, companyId mismatch, and network errors', async () => {
    const cases: ReadonlyArray<readonly [number, unknown, Record<string, string>, unknown]> = [
      [400, { schemaVersion: 1, error: 'invalid' }, {}, { outcome: 'invalid' }],
      [401, { schemaVersion: 1, error: 'unauthenticated' }, {}, { outcome: 'unauthenticated' }],
      [403, { schemaVersion: 1, error: 'denied' }, {}, { outcome: 'denied' }],
      [404, { schemaVersion: 1, error: 'not_found' }, {}, { outcome: 'not_found' }],
      [413, { schemaVersion: 1, error: 'too_large' }, {}, { outcome: 'too_large' }],
      [
        429,
        { schemaVersion: 1, error: 'rate_limited' },
        { 'Retry-After': '45' },
        { outcome: 'rate_limited', retryAfterSeconds: 45 }
      ],
      [503, { schemaVersion: 1, error: 'unavailable' }, {}, { outcome: 'unavailable' }],
      [500, { schemaVersion: 1, error: 'unavailable' }, {}, { outcome: 'unavailable' }]
    ]

    for (const [status, body, headers, expected] of cases) {
      const fetcher = vi.fn<typeof fetch>(async () => jsonResponse(body, status, headers))
      const result = await requestCompanyPeopleRoles(RESOURCE, GRANT, COMPANY_ID, AbortSignal.timeout(5_000), fetcher)

      expect(result, `status ${status}`).toEqual(expected)
    }

    // Mismatched companyId in 200 payload is refused as unavailable.
    const wrongCompany = vi.fn<typeof fetch>(async () =>
      jsonResponse({ ...samplePeopleRolesBody, companyId: OTHER_COMPANY_ID }, 200)
    )

    expect(
      await requestCompanyPeopleRoles(RESOURCE, GRANT, COMPANY_ID, AbortSignal.timeout(5_000), wrongCompany)
    ).toEqual({ outcome: 'unavailable' })

    // Unknown leaked field in 200 payload is refused as unavailable.
    const leakedPrincipal = vi.fn<typeof fetch>(async () =>
      jsonResponse(
        {
          ...samplePeopleRolesBody,
          people: [{ ...samplePeopleRolesBody.people[0], principalId: COMPANY_ID }]
        },
        200
      )
    )

    expect(
      await requestCompanyPeopleRoles(RESOURCE, GRANT, COMPANY_ID, AbortSignal.timeout(5_000), leakedPrincipal)
    ).toEqual({ outcome: 'unavailable' })

    // Non-JSON 200 and network failure both map to unavailable.
    const nonJson = vi.fn<typeof fetch>(async () => new Response('ok', { status: 200 }))

    expect(
      await requestCompanyPeopleRoles(RESOURCE, GRANT, COMPANY_ID, AbortSignal.timeout(5_000), nonJson)
    ).toEqual({ outcome: 'unavailable' })

    const networkFail = vi.fn<typeof fetch>(async () => {
      throw new TypeError('network down')
    })

    expect(
      await requestCompanyPeopleRoles(RESOURCE, GRANT, COMPANY_ID, AbortSignal.timeout(5_000), networkFail)
    ).toEqual({ outcome: 'unavailable' })
  })

  it('sends fixed PATCH description route with closed body, strict fetch options, and handles 200 + typed 409 conflict', async () => {
    const updatedDescription = {
      memberRef: MEMBER_REF_A,
      title: 'Staff Engineer',
      reportsTo: MEMBER_REF_B,
      descriptionRevision: 4
    }
    const fetcher = vi.fn<typeof fetch>(async () =>
      jsonResponse({ schemaVersion: 1, companyId: COMPANY_ID, description: updatedDescription }, 200)
    )

    const okResult = await requestCompanyMemberDescriptionPatch(
      RESOURCE,
      GRANT,
      {
        companyId: COMPANY_ID,
        memberRef: MEMBER_REF_A,
        expectedRevision: 3,
        title: 'Staff Engineer',
        reportsTo: MEMBER_REF_B
      },
      AbortSignal.timeout(5_000),
      fetcher
    )

    expect(okResult).toEqual({ outcome: 'ok', companyId: COMPANY_ID, description: updatedDescription })

    const [url, init] = fetcher.mock.calls[0]!

    expect(url).toBe(`${RESOURCE}/companies/${COMPANY_ID}/people/${MEMBER_REF_A}/description`)
    expect(init?.method).toBe('PATCH')
    expect(init?.redirect).toBe('error')
    expect(init?.credentials).toBe('omit')
    expect(init?.cache).toBe('no-store')
    expect(JSON.parse(String(init?.body))).toEqual({
      schemaVersion: 1,
      expectedRevision: 3,
      title: 'Staff Engineer',
      reportsTo: MEMBER_REF_B
    })

    const headers = new Headers(init?.headers)

    expect(headers.get('authorization')).toBe(`Bearer ${GRANT.accessToken}`)
    expect(headers.get('content-type')).toBe('application/json')

    for (const forbidden of FORBIDDEN_HEADERS) {
      expect(headers.has(forbidden), `forbidden header ${forbidden}`).toBe(false)
    }

    // Typed 409 conflict with scope: 'description' and current.
    const conflictCurrent = {
      memberRef: MEMBER_REF_A,
      title: 'Principal Engineer',
      reportsTo: null,
      descriptionRevision: 5
    }
    const conflictFetcher = vi.fn<typeof fetch>(async () =>
      jsonResponse(
        {
          schemaVersion: 1,
          error: 'conflict',
          scope: 'description',
          current: conflictCurrent
        },
        409
      )
    )

    expect(
      await requestCompanyMemberDescriptionPatch(
        RESOURCE,
        GRANT,
        {
          companyId: COMPANY_ID,
          memberRef: MEMBER_REF_A,
          expectedRevision: 3,
          title: 'Staff Engineer'
        },
        AbortSignal.timeout(5_000),
        conflictFetcher
      )
    ).toEqual({ outcome: 'conflict', scope: 'description', current: conflictCurrent })

    // Bare 409 or wrong scope / wrong memberRef is refused as unavailable.
    const bareConflict = vi.fn<typeof fetch>(async () => jsonResponse({ error: 'conflict' }, 409))

    expect(
      await requestCompanyMemberDescriptionPatch(
        RESOURCE,
        GRANT,
        { companyId: COMPANY_ID, memberRef: MEMBER_REF_A, expectedRevision: 3, title: null },
        AbortSignal.timeout(5_000),
        bareConflict
      )
    ).toEqual({ outcome: 'unavailable' })

    const wrongRefConflict = vi.fn<typeof fetch>(async () =>
      jsonResponse(
        {
          schemaVersion: 1,
          error: 'conflict',
          scope: 'description',
          current: { ...conflictCurrent, memberRef: MEMBER_REF_B }
        },
        409
      )
    )

    expect(
      await requestCompanyMemberDescriptionPatch(
        RESOURCE,
        GRANT,
        { companyId: COMPANY_ID, memberRef: MEMBER_REF_A, expectedRevision: 3, title: null },
        AbortSignal.timeout(5_000),
        wrongRefConflict
      )
    ).toEqual({ outcome: 'unavailable' })
  })

  it('rejects invalid PATCH inputs (self-reporting, empty patch, non-canonical title, bad memberRef) before fetch', async () => {
    const fetcher = vi.fn<typeof fetch>()

    expect(
      await requestCompanyMemberDescriptionPatch(
        RESOURCE,
        GRANT,
        { companyId: COMPANY_ID, memberRef: MEMBER_REF_A, expectedRevision: 0, reportsTo: MEMBER_REF_A },
        AbortSignal.timeout(5_000),
        fetcher
      )
    ).toEqual({ outcome: 'invalid' })

    expect(
      await requestCompanyMemberDescriptionPatch(
        RESOURCE,
        GRANT,
        { companyId: COMPANY_ID, memberRef: MEMBER_REF_A, expectedRevision: 0 },
        AbortSignal.timeout(5_000),
        fetcher
      )
    ).toEqual({ outcome: 'invalid' })

    expect(
      await requestCompanyMemberDescriptionPatch(
        RESOURCE,
        GRANT,
        { companyId: COMPANY_ID, memberRef: MEMBER_REF_A, expectedRevision: 0, title: 'Lead\nManager' },
        AbortSignal.timeout(5_000),
        fetcher
      )
    ).toEqual({ outcome: 'invalid' })

    expect(
      await requestCompanyMemberDescriptionPatch(
        RESOURCE,
        GRANT,
        { companyId: COMPANY_ID, memberRef: '../bad', expectedRevision: 0, title: 'Lead' },
        AbortSignal.timeout(5_000),
        fetcher
      )
    ).toEqual({ outcome: 'invalid' })

    expect(fetcher).not.toHaveBeenCalled()
  })
})
