import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it, vi } from 'vitest'

import {
  buildCompanyBotHandleCheckUrl,
  buildCompanyBotHandleUrl,
  buildCompanyBotProfileUrl,
  requestCompanyBotHandleCheck,
  requestCompanyBotHandleSet,
  requestCompanyBotProfileRead,
  requestCompanyBotProfileWrite
} from './company-bot-profile'

const here = dirname(fileURLToPath(import.meta.url))
const fixturesRoot = resolve(here, '../../contracts/atum-company-bot-profile-v1/fixtures')

function readFixture(file: string): unknown {
  return JSON.parse(readFileSync(resolve(fixturesRoot, file), 'utf8'))
}

function jsonResponse(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...extraHeaders }
  })
}

const RESOURCE = 'https://api.example.test/api/matrix/v1'
const COMPANY_ID = 'd6e07954-be2e-42d0-bcda-7b9efe7e02ce'
const OTHER_COMPANY_ID = '33333333-3333-4333-8333-3333333333cc'
const REQUEST_ID = '11111111-1111-4111-8111-1111111111aa'
const GRANT = { accessToken: 'mas-human-access-token' }

describe('company-bot-profile/v1 Electron HTTP client', () => {
  it('validates companyId and handle strictly before URL interpolation', () => {
    expect(buildCompanyBotProfileUrl(RESOURCE, COMPANY_ID)).toBe(`${RESOURCE}/companies/${COMPANY_ID}/bot-profile`)
    expect(buildCompanyBotProfileUrl(`${RESOURCE}/`, COMPANY_ID)).toBe(`${RESOURCE}/companies/${COMPANY_ID}/bot-profile`)
    expect(buildCompanyBotProfileUrl(RESOURCE, '../evil')).toBeNull()
    expect(buildCompanyBotProfileUrl('http://remote.example.test/api/matrix/v1', COMPANY_ID)).toBeNull()

    expect(buildCompanyBotHandleUrl(RESOURCE, COMPANY_ID)).toBe(`${RESOURCE}/companies/${COMPANY_ID}/bot-profile/handle`)
    expect(buildCompanyBotHandleCheckUrl(RESOURCE, COMPANY_ID, '@evelyn_bot')).toBe(
      `${RESOURCE}/companies/${COMPANY_ID}/bot-profile/handle/check?handle=%40evelyn_bot`
    )
    expect(buildCompanyBotHandleCheckUrl(RESOURCE, COMPANY_ID, '')).toBeNull()
    expect(buildCompanyBotHandleCheckUrl(RESOURCE, COMPANY_ID, 'bad\nline')).toBeNull()
  })

  it('reads owner and member profile views and rejects leaked definition on non-owner views', async () => {
    const ownerFixture = readFixture('profile-view-owner.response.json')
    const memberFixture = readFixture('profile-view-member.response.json')
    const leakedFixture = readFixture('profile-view-member-leaks-definition.reject.json')

    const ownerFetcher = vi.fn<typeof fetch>(async () => jsonResponse(ownerFixture, 200))
    const ownerRes = await requestCompanyBotProfileRead(RESOURCE, GRANT, COMPANY_ID, AbortSignal.timeout(5_000), ownerFetcher)

    expect(ownerRes).toEqual({ outcome: 'ok', profile: ownerFixture })

    const [url, init] = ownerFetcher.mock.calls[0]!

    expect(url).toBe(`${RESOURCE}/companies/${COMPANY_ID}/bot-profile`)
    expect(init?.method).toBe('GET')
    expect(init?.redirect).toBe('error')
    expect(init?.credentials).toBe('omit')
    expect(init?.cache).toBe('no-store')

    const memberFetcher = vi.fn<typeof fetch>(async () => jsonResponse(memberFixture, 200))
    const memberRes = await requestCompanyBotProfileRead(RESOURCE, GRANT, COMPANY_ID, AbortSignal.timeout(5_000), memberFetcher)

    expect(memberRes).toEqual({ outcome: 'ok', profile: memberFixture })
    expect(memberRes.outcome === 'ok' && 'definition' in memberRes.profile).toBe(false)

    const leakedFetcher = vi.fn<typeof fetch>(async () => jsonResponse(leakedFixture, 200))
    const leakedRes = await requestCompanyBotProfileRead(RESOURCE, GRANT, COMPANY_ID, AbortSignal.timeout(5_000), leakedFetcher)

    expect(leakedRes).toEqual({ outcome: 'unavailable' })

    const mismatchFetcher = vi.fn<typeof fetch>(async () => jsonResponse(ownerFixture, 200))
    const mismatchRes = await requestCompanyBotProfileRead(
      RESOURCE,
      GRANT,
      OTHER_COMPANY_ID,
      AbortSignal.timeout(5_000),
      mismatchFetcher
    )

    expect(mismatchRes).toEqual({ outcome: 'unavailable' })
  })

  it('writes owner profile with CAS revision, rejects HTTPS and foreign-homeserver avatars before network I/O', async () => {
    const ownerFixture = readFixture('profile-view-owner.response.json')
    const fetcher = vi.fn<typeof fetch>(async () => jsonResponse(ownerFixture, 200))

    // Rejects HTTPS URL client-side with zero fetch calls
    const httpsRes = await requestCompanyBotProfileWrite(
      RESOURCE,
      GRANT,
      {
        companyId: COMPANY_ID,
        requestId: REQUEST_ID,
        expectedProfileRevision: 1,
        avatarMxc: 'https://storage.example/avatar.png'
      },
      AbortSignal.timeout(5_000),
      { homeserverName: 'atumplatform.com', fetcher }
    )

    expect(httpsRes).toEqual({ outcome: 'invalid' })
    expect(fetcher).not.toHaveBeenCalled()

    // Rejects foreign homeserver mxc:// client-side
    const foreignMxcRes = await requestCompanyBotProfileWrite(
      RESOURCE,
      GRANT,
      {
        companyId: COMPANY_ID,
        requestId: REQUEST_ID,
        expectedProfileRevision: 1,
        avatarMxc: 'mxc://other.example/EvelynPortrait01'
      },
      AbortSignal.timeout(5_000),
      { homeserverName: 'atumplatform.com', fetcher }
    )

    expect(foreignMxcRes).toEqual({ outcome: 'invalid' })
    expect(fetcher).not.toHaveBeenCalled()

    // Accepts canonical workspace homeserver mxc://
    const okRes = await requestCompanyBotProfileWrite(
      RESOURCE,
      GRANT,
      {
        companyId: COMPANY_ID,
        requestId: REQUEST_ID,
        expectedProfileRevision: 1,
        displayName: 'Evelyn',
        avatarMxc: 'mxc://atumplatform.com/EvelynPortrait01'
      },
      AbortSignal.timeout(5_000),
      { homeserverName: 'atumplatform.com', fetcher }
    )

    expect(okRes).toEqual({ outcome: 'ok', profile: ownerFixture })
    expect(fetcher).toHaveBeenCalledTimes(1)

    const [, init] = fetcher.mock.calls[0]!

    expect(init?.method).toBe('POST')
    expect(JSON.parse(String(init?.body))).toEqual({
      schemaVersion: 1,
      requestId: REQUEST_ID,
      expectedProfileRevision: 1,
      displayName: 'Evelyn',
      avatarMxc: 'mxc://atumplatform.com/EvelynPortrait01'
    })
  })

  it('maps CAS revision_conflict, name_reserved, and denied errors cleanly', async () => {
    const conflictFetcher = vi.fn<typeof fetch>(async () =>
      jsonResponse({ schemaVersion: 1, error: { code: 'revision_conflict' } }, 409)
    )
    const conflictRes = await requestCompanyBotProfileWrite(
      RESOURCE,
      GRANT,
      { companyId: COMPANY_ID, requestId: REQUEST_ID, expectedProfileRevision: 1, displayName: 'Evelyn' },
      AbortSignal.timeout(5_000),
      { fetcher: conflictFetcher }
    )

    expect(conflictRes).toEqual({ outcome: 'revision_conflict' })

    const reservedFetcher = vi.fn<typeof fetch>(async () =>
      jsonResponse({ schemaVersion: 1, error: { code: 'name_reserved' } }, 400)
    )
    const reservedRes = await requestCompanyBotProfileWrite(
      RESOURCE,
      GRANT,
      { companyId: COMPANY_ID, requestId: REQUEST_ID, expectedProfileRevision: 1, displayName: 'Evelyn' },
      AbortSignal.timeout(5_000),
      { fetcher: reservedFetcher }
    )

    expect(reservedRes).toEqual({ outcome: 'name_reserved' })

    const deniedFetcher = vi.fn<typeof fetch>(async () =>
      jsonResponse({ schemaVersion: 1, error: { code: 'denied' } }, 403)
    )
    const deniedRes = await requestCompanyBotProfileWrite(
      RESOURCE,
      GRANT,
      { companyId: COMPANY_ID, requestId: REQUEST_ID, expectedProfileRevision: 1, displayName: 'Evelyn' },
      AbortSignal.timeout(5_000),
      { fetcher: deniedFetcher }
    )

    expect(deniedRes).toEqual({ outcome: 'denied' })
  })

  it('checks handle availability and sets handles with pending, assigned, and 30-day rename_too_soon cooldown handling', async () => {
    const checkFixture = readFixture('handle-check.response.json')
    const assignedFixture = readFixture('handle-write-assigned.response.json')
    const pendingFixture = readFixture('handle-write-pending.response.json')
    const renameTooSoonFixture = readFixture('error-rename-too-soon.response.json')

    const checkFetcher = vi.fn<typeof fetch>(async () => jsonResponse(checkFixture, 200))
    const checkRes = await requestCompanyBotHandleCheck(
      RESOURCE,
      GRANT,
      COMPANY_ID,
      '@evelyn_bot',
      AbortSignal.timeout(5_000),
      checkFetcher
    )

    expect(checkRes).toEqual({ outcome: 'ok', check: checkFixture })

    const assignedFetcher = vi.fn<typeof fetch>(async () => jsonResponse(assignedFixture, 200))
    const assignedRes = await requestCompanyBotHandleSet(
      RESOURCE,
      GRANT,
      { companyId: COMPANY_ID, requestId: REQUEST_ID, handle: '@evelyn_bot' },
      AbortSignal.timeout(5_000),
      assignedFetcher
    )

    expect(assignedRes).toEqual({ outcome: 'ok', handle: assignedFixture })

    const pendingFetcher = vi.fn<typeof fetch>(async () => jsonResponse(pendingFixture, 200))
    const pendingRes = await requestCompanyBotHandleSet(
      RESOURCE,
      GRANT,
      { companyId: COMPANY_ID, requestId: REQUEST_ID, handle: '@evelyn_bot' },
      AbortSignal.timeout(5_000),
      pendingFetcher
    )

    expect(pendingRes).toEqual({ outcome: 'ok', handle: pendingFixture })

    const cooldownFetcher = vi.fn<typeof fetch>(async () => jsonResponse(renameTooSoonFixture, 429))
    const cooldownRes = await requestCompanyBotHandleSet(
      RESOURCE,
      GRANT,
      { companyId: COMPANY_ID, requestId: REQUEST_ID, handle: '@evelyn_bot' },
      AbortSignal.timeout(5_000),
      cooldownFetcher
    )

    expect(cooldownRes).toEqual({ outcome: 'rename_too_soon', retryAfterSeconds: 2_592_000 })

    // Missing _bot suffix rejected client-side before fetch
    const missingSuffixFetcher = vi.fn<typeof fetch>()
    const missingSuffixRes = await requestCompanyBotHandleSet(
      RESOURCE,
      GRANT,
      { companyId: COMPANY_ID, requestId: REQUEST_ID, handle: 'evelyn' },
      AbortSignal.timeout(5_000),
      missingSuffixFetcher
    )

    expect(missingSuffixRes).toEqual({ outcome: 'invalid' })
    expect(missingSuffixFetcher).not.toHaveBeenCalled()
  })
})
