import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  requestPersonalContactList,
  requestPersonalContactRead,
  requestPersonalContactRemove,
  requestPersonalContacts,
  requestPersonalContactSave,
  requestPersonalContactUpdate
} from './contacts'

const RESOURCE = 'https://api.test/api/matrix/v1'
const GRANT = { accessToken: 'mas-human-bearer-token' }
const CONTACT_ID = '0b6f5c9b-1c2d-4e5f-8a9b-0c1d2e3f4a5b'

const SAMPLE_CONTACT = {
  contactId: CONTACT_ID,
  subject: { matrixUser: '@binh:chat.example', state: 'active' as const },
  alias: 'B\u00ecnh',
  relationship: 'friend',
  note: 'Met at the Hanoi meetup',
  revision: 2,
  createdAt: '2026-12-13T02:00:00Z',
  updatedAt: '2026-12-13T02:10:00Z'
}

const FORBIDDEN_HEADERS = [
  'cookie',
  'origin',
  'x-atum-principal',
  'x-atum-controller',
  'x-atum-runtime-credential',
  'x-atum-executor'
]

function jsonResponse(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...extraHeaders }
  })
}

function assertCleanNativeRequest(init: RequestInit | undefined, expectedMethod: string): void {
  expect(init?.method).toBe(expectedMethod)
  expect(init?.redirect).toBe('error')
  expect(init?.credentials).toBe('omit')
  expect(init?.cache).toBe('no-store')

  const headers = new Headers(init?.headers)

  expect(headers.get('authorization')).toBe(`Bearer ${GRANT.accessToken}`)
  expect(headers.get('accept')).toBe('application/json')

  for (const forbidden of FORBIDDEN_HEADERS) {
    expect(headers.has(forbidden), `must never send ${forbidden}`).toBe(false)
  }
}

describe('Electron personal contacts HTTP client (atum.contacts/1)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('calls fixed URLs for all 5 routes with clean MAS bearer headers', async () => {
    const calls: Array<{ url: string; init: RequestInit | undefined }> = []

    const responses = [
      jsonResponse({ schemaVersion: 1, bookRevision: 4, contacts: [SAMPLE_CONTACT] }, 200),
      jsonResponse({ schemaVersion: 1, bookRevision: 4, contact: SAMPLE_CONTACT }, 200),
      jsonResponse({ schemaVersion: 1, bookRevision: 5, contact: SAMPLE_CONTACT }, 201),
      jsonResponse({ schemaVersion: 1, bookRevision: 6, contact: { ...SAMPLE_CONTACT, revision: 3 } }, 200),
      jsonResponse({ schemaVersion: 1, bookRevision: 7, contactId: CONTACT_ID, removed: true }, 200)
    ]

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, init })

        return responses.shift()!
      })
    )

    const signal = AbortSignal.timeout(5_000)

    expect(await requestPersonalContacts(RESOURCE, GRANT, { op: 'list' }, signal)).toEqual({
      outcome: 'ok',
      bookRevision: 4,
      contacts: [SAMPLE_CONTACT]
    })

    expect(await requestPersonalContacts(RESOURCE, GRANT, { op: 'read', contactId: CONTACT_ID }, signal)).toEqual({
      outcome: 'ok',
      bookRevision: 4,
      contact: SAMPLE_CONTACT
    })

    expect(
      await requestPersonalContacts(
        RESOURCE,
        GRANT,
        {
          op: 'save',
          input: {
            schemaVersion: 1,
            expectedBookRevision: 4,
            subject: { matrixUser: '@binh:chat.example' },
            alias: 'B\u00ecnh'
          }
        },
        signal
      )
    ).toEqual({
      outcome: 'ok',
      bookRevision: 5,
      contact: SAMPLE_CONTACT
    })

    expect(
      await requestPersonalContacts(
        RESOURCE,
        GRANT,
        {
          op: 'update',
          contactId: CONTACT_ID,
          input: { schemaVersion: 1, expectedRevision: 2, relationship: 'colleague' }
        },
        signal
      )
    ).toEqual({
      outcome: 'ok',
      bookRevision: 6,
      contact: { ...SAMPLE_CONTACT, revision: 3 }
    })

    expect(
      await requestPersonalContacts(
        RESOURCE,
        GRANT,
        {
          op: 'remove',
          contactId: CONTACT_ID,
          input: { schemaVersion: 1, expectedRevision: 3 }
        },
        signal
      )
    ).toEqual({
      outcome: 'ok',
      bookRevision: 7,
      contactId: CONTACT_ID,
      removed: true
    })

    expect(calls.map(c => c.url)).toEqual([
      `${RESOURCE}/contacts`,
      `${RESOURCE}/contacts/${CONTACT_ID}`,
      `${RESOURCE}/contacts`,
      `${RESOURCE}/contacts/${CONTACT_ID}`,
      `${RESOURCE}/contacts/${CONTACT_ID}`
    ])
    assertCleanNativeRequest(calls[0]!.init, 'GET')
    assertCleanNativeRequest(calls[1]!.init, 'GET')
    assertCleanNativeRequest(calls[2]!.init, 'POST')
    assertCleanNativeRequest(calls[3]!.init, 'PATCH')
    assertCleanNativeRequest(calls[4]!.init, 'DELETE')
  })

  it('validates UUID format and request payloads before issuing any network request', async () => {
    const fetchSpy = vi.fn()

    vi.stubGlobal('fetch', fetchSpy)
    const signal = AbortSignal.timeout(5_000)

    expect(await requestPersonalContactRead(RESOURCE, GRANT, '../admin', signal)).toEqual({ outcome: 'invalid' })
    expect(await requestPersonalContactRead(RESOURCE, GRANT, CONTACT_ID.toUpperCase(), signal)).toEqual({
      outcome: 'invalid'
    })
    expect(
      await requestPersonalContactUpdate(
        RESOURCE,
        GRANT,
        'not-a-uuid',
        { schemaVersion: 1, expectedRevision: 1, alias: 'B\u00ecnh' },
        signal
      )
    ).toEqual({ outcome: 'invalid' })
    expect(
      await requestPersonalContactRemove(RESOURCE, GRANT, 'not-a-uuid', { schemaVersion: 1, expectedRevision: 1 }, signal)
    ).toEqual({ outcome: 'invalid' })
    expect(
      await requestPersonalContactSave(
        RESOURCE,
        GRANT,
        {
          schemaVersion: 1,
          expectedBookRevision: 0,
          subject: { matrixUser: '@binh:chat.example' },
          alias: '  untrimmed  '
        },
        signal
      )
    ).toEqual({ outcome: 'invalid' })

    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('parses every conflict, limit_reached, 404, rate_limited, and error status cleanly without ever returning an empty list', async () => {
    const signal = AbortSignal.timeout(5_000)

    // 409 conflict (book, current: null)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(
          { schemaVersion: 1, error: 'conflict', scope: 'book', current: null, bookRevision: 9 },
          409
        )
      )
    )
    expect(
      await requestPersonalContactSave(
        RESOURCE,
        GRANT,
        { schemaVersion: 1, expectedBookRevision: 8, subject: { matrixUser: '@binh:chat.example' } },
        signal
      )
    ).toEqual({
      outcome: 'conflict',
      scope: 'book',
      current: null,
      bookRevision: 9
    })

    // 409 conflict (contact, current: Contact)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(
          { schemaVersion: 1, error: 'conflict', scope: 'contact', current: SAMPLE_CONTACT, bookRevision: 10 },
          409
        )
      )
    )
    expect(
      await requestPersonalContactUpdate(
        RESOURCE,
        GRANT,
        CONTACT_ID,
        { schemaVersion: 1, expectedRevision: 1, note: 'New note' },
        signal
      )
    ).toEqual({
      outcome: 'conflict',
      scope: 'contact',
      current: SAMPLE_CONTACT,
      bookRevision: 10
    })

    // 409 limit_reached
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({ schemaVersion: 1, error: 'limit_reached', limit: 500, bookRevision: 500 }, 409)
      )
    )
    expect(
      await requestPersonalContactSave(
        RESOURCE,
        GRANT,
        { schemaVersion: 1, expectedBookRevision: 500, subject: { matrixUser: '@new:chat.example' } },
        signal
      )
    ).toEqual({
      outcome: 'limit_reached',
      limit: 500,
      bookRevision: 500
    })

    // 404 subject_unavailable on POST
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ schemaVersion: 1, error: 'subject_unavailable' }, 404))
    )
    expect(
      await requestPersonalContactSave(
        RESOURCE,
        GRANT,
        { schemaVersion: 1, expectedBookRevision: 0, subject: { matrixUser: '@bot:chat.example' } },
        signal
      )
    ).toEqual({ outcome: 'subject_unavailable' })

    // 404 not_found JSON on GET /contacts (feature disabled)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ schemaVersion: 1, error: 'not_found' }, 404))
    )
    expect(await requestPersonalContactList(RESOURCE, GRANT, signal)).toEqual({ outcome: 'not_found' })

    // Non-contract HTML 404 must become unavailable, never not_found
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<html>Not Found</html>', { status: 404, headers: { 'content-type': 'text/html' } }))
    )
    expect(await requestPersonalContactList(RESOURCE, GRANT, signal)).toEqual({ outcome: 'unavailable' })

    // 400 / 401 / 403 / 413 / 429 / 503
    const statusMap: Array<[number, Record<string, string>, unknown]> = [
      [400, {}, { outcome: 'invalid' }],
      [401, {}, { outcome: 'unauthenticated' }],
      [403, {}, { outcome: 'denied' }],
      [413, {}, { outcome: 'too_large' }],
      [429, { 'Retry-After': '120' }, { outcome: 'rate_limited', retryAfterSeconds: 120 }],
      [429, {}, { outcome: 'rate_limited' }],
      [503, {}, { outcome: 'unavailable' }]
    ]

    for (const [status, headers, expected] of statusMap) {
      vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ schemaVersion: 1, error: 'unavailable' }, status, headers)))
      expect(await requestPersonalContactList(RESOURCE, GRANT, signal)).toEqual(expected)
    }

    // Network failure -> unavailable (NEVER empty list)
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('network down'))))
    expect(await requestPersonalContactList(RESOURCE, GRANT, signal)).toEqual({ outcome: 'unavailable' })

    // Malformed 200 JSON (leaked field) -> unavailable (NEVER empty list)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          schemaVersion: 1,
          bookRevision: 1,
          contacts: [{ ...SAMPLE_CONTACT, principal: 'leaked-uuid' }]
        })
      )
    )
    expect(await requestPersonalContactList(RESOURCE, GRANT, signal)).toEqual({ outcome: 'unavailable' })

    // Bare 409 without body -> unavailable
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 409 })))
    expect(
      await requestPersonalContactRemove(RESOURCE, GRANT, CONTACT_ID, { schemaVersion: 1, expectedRevision: 1 }, signal)
    ).toEqual({ outcome: 'unavailable' })
  })
})
