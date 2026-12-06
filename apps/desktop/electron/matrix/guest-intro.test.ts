import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  formatGuestIntroServerPrefix,
  GUEST_INTRO_MESSAGE_MAX,
  GUEST_MONTHLY_MICRO_USD_MAX,
  GUEST_MONTHLY_MICRO_USD_MIN
} from '../../shared/matrix-guest-intro'

import {
  MatrixGuestIntroError,
  parseMatrixGuestIntroRequest,
  parseMatrixGuestSetRequest,
  requestMatrixGuestIntro,
  requestMatrixGuestList,
  requestMatrixGuestSet
} from './guest-intro'

const assistantId = '00000000-0000-4000-8000-aaaaaaaa1111'
const ownerId = '00000000-0000-4000-8000-bbbbbbbb2222'
const contactId = '00000000-0000-4000-8000-cccccccc3333'
const grant = { accessToken: 'synthetic-native-bearer' }

const wireContact = {
  id: contactId,
  owner: ownerId,
  agent: assistantId,
  mxid: '@bob:atum.test',
  room: '!guestroom:atum.test',
  enabled: true,
  monthly_micro_usd: 5_000_000,
  revision: 2,
  intro_event: '$intro-evt-1',
  intro_sent_at: '2026-12-05T05:00:00Z'
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('guest intro & contacts transport (MSG-SLICE-4)', () => {
  it('enforces monthly cap 1..10_000_000, intro 1..2000 trimmed, human non-bot/non-self MXID, and closed keys', () => {
    expect(formatGuestIntroServerPrefix('Alice')).toBe("I'm Alice's assistant.")

    expect(
      parseMatrixGuestIntroRequest(
        {
          assistantId,
          mxid: '@bob:atum.test',
          monthlyMicroUsd: GUEST_MONTHLY_MICRO_USD_MIN,
          introMessage: '  Hi Bob!  '
        },
        { ownerMxid: '@alice:atum.test' }
      )
    ).toEqual({
      assistantId,
      mxid: '@bob:atum.test',
      monthlyMicroUsd: 1,
      introMessage: 'Hi Bob!'
    })

    for (const invalid of [
      { assistantId: 'bad', mxid: '@bob:atum.test', monthlyMicroUsd: 100, introMessage: 'hi' },
      { assistantId, mxid: '@agent-0123456789abcdef0123:atum.test', monthlyMicroUsd: 100, introMessage: 'hi' },
      { assistantId, mxid: '@app-helper:atum.test', monthlyMicroUsd: 100, introMessage: 'hi' },
      { assistantId, mxid: '@alice:atum.test', monthlyMicroUsd: 100, introMessage: 'hi' },
      { assistantId, mxid: '@bob:atum.test', monthlyMicroUsd: 0, introMessage: 'hi' },
      { assistantId, mxid: '@bob:atum.test', monthlyMicroUsd: GUEST_MONTHLY_MICRO_USD_MAX + 1, introMessage: 'hi' },
      { assistantId, mxid: '@bob:atum.test', monthlyMicroUsd: 1.5, introMessage: 'hi' },
      { assistantId, mxid: '@bob:atum.test', monthlyMicroUsd: 100, introMessage: '   ' },
      {
        assistantId,
        mxid: '@bob:atum.test',
        monthlyMicroUsd: 100,
        introMessage: 'a'.repeat(GUEST_INTRO_MESSAGE_MAX + 1)
      },
      { assistantId, mxid: '@bob:atum.test', monthlyMicroUsd: 100, introMessage: 'hi', extra: 1 }
    ]) {
      expect(() => parseMatrixGuestIntroRequest(invalid, { ownerMxid: '@alice:atum.test' })).toThrow(
        'matrix_guest_intro_invalid'
      )
    }

    expect(() =>
      parseMatrixGuestSetRequest({
        assistantId,
        mxid: '@bob:atum.test',
        room: 'not-a-room',
        enabled: true,
        monthlyMicroUsd: 100
      })
    ).toThrow('matrix_guest_intro_invalid')
  })

  it('sends exact 3-key POST .../guests/intro and decodes snake_case contact to camelCase', async () => {
    const fetcher = vi.fn(async (_url: string, _init?: RequestInit) =>
      Response.json({
        contact: wireContact,
        room: '!guestroom:atum.test',
        introEventId: '$intro-evt-1'
      })
    )

    vi.stubGlobal('fetch', fetcher)

    const result = await requestMatrixGuestIntro(
      'https://api.test/api/matrix/v1',
      grant,
      {
        assistantId,
        mxid: '@bob:atum.test',
        monthlyMicroUsd: 5_000_000,
        introMessage: '  Ask my assistant about the trip.  '
      },
      AbortSignal.timeout(2000),
      { ownerMxid: '@alice:atum.test' }
    )

    expect(result).toEqual({
      contact: {
        id: contactId,
        owner: ownerId,
        agent: assistantId,
        mxid: '@bob:atum.test',
        room: '!guestroom:atum.test',
        enabled: true,
        monthlyMicroUsd: 5_000_000,
        revision: 2,
        introEvent: '$intro-evt-1',
        introSentAt: '2026-12-05T05:00:00Z'
      },
      room: '!guestroom:atum.test',
      introEventId: '$intro-evt-1'
    })

    expect(fetcher.mock.calls[0][0]).toBe(`https://api.test/api/matrix/v1/agents/${assistantId}/guests/intro`)
    expect(fetcher.mock.calls[0][1]).toMatchObject({
      method: 'POST',
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      body: JSON.stringify({
        mxid: '@bob:atum.test',
        monthlyMicroUsd: 5_000_000,
        introMessage: 'Ask my assistant about the trip.'
      })
    })
    expect(fetcher.mock.calls[0][1]?.headers).toEqual({
      Authorization: 'Bearer synthetic-native-bearer',
      Accept: 'application/json',
      'Content-Type': 'application/json'
    })
  })

  it('lists and updates guest contacts with exact wire contracts', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ contacts: [wireContact] }))
      .mockResolvedValueOnce(Response.json({ contact: { ...wireContact, enabled: false, revision: 3 } }))

    vi.stubGlobal('fetch', fetcher)

    const list = await requestMatrixGuestList(
      'https://api.test/api/matrix/v1',
      grant,
      assistantId,
      AbortSignal.timeout(2000)
    )

    expect(list).toHaveLength(1)
    expect(list[0]?.monthlyMicroUsd).toBe(5_000_000)
    expect(fetcher.mock.calls[0][0]).toBe(`https://api.test/api/matrix/v1/agents/${assistantId}/guests`)
    expect(fetcher.mock.calls[0][1]).toMatchObject({ method: 'GET', credentials: 'omit', redirect: 'error' })

    const updated = await requestMatrixGuestSet(
      'https://api.test/api/matrix/v1',
      grant,
      {
        assistantId,
        mxid: '@bob:atum.test',
        room: '!guestroom:atum.test',
        enabled: false,
        monthlyMicroUsd: 5_000_000
      },
      AbortSignal.timeout(2000)
    )

    expect(updated.enabled).toBe(false)
    expect(updated.revision).toBe(3)
    expect(fetcher.mock.calls[1][0]).toBe(`https://api.test/api/matrix/v1/agents/${assistantId}/guests`)
    expect(fetcher.mock.calls[1][1]?.body).toBe(
      JSON.stringify({
        enabled: false,
        monthlyMicroUsd: 5_000_000,
        mxid: '@bob:atum.test',
        room: '!guestroom:atum.test'
      })
    )
  })

  it('maps 403 invite_denied, 403 room_audience_invalid, 503 disabled, and 429 with or without Retry-After', async () => {
    const input = {
      assistantId,
      mxid: '@bob:atum.test',
      monthlyMicroUsd: 1_000_000,
      introMessage: 'Hello Bob'
    }

    // 403 invite_denied
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({ error: 'matrix_403', details: { reason: 'invite_denied' } }, { status: 403 })
      )
    )
    await expect(
      requestMatrixGuestIntro('https://api.test/api/matrix/v1', grant, input, AbortSignal.timeout(2000))
    ).rejects.toMatchObject({ code: 'invite_denied' })

    // 403 room_audience_invalid
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({ error: 'matrix_403', details: { reason: 'room_audience_invalid' } }, { status: 403 })
      )
    )
    await expect(
      requestMatrixGuestIntro('https://api.test/api/matrix/v1', grant, input, AbortSignal.timeout(2000))
    ).rejects.toMatchObject({ code: 'room_audience_invalid' })

    // 429 WITHOUT Retry-After header (Synapse-proxied 429 contract subtlety)
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({ error: 'matrix_429', details: { reason: 'rate_limited' } }, { status: 429 })
      )
    )
    await expect(
      requestMatrixGuestIntro('https://api.test/api/matrix/v1', grant, input, AbortSignal.timeout(2000))
    ).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof MatrixGuestIntroError &&
        error.code === 'rate_limited' &&
        error.retryAfterSeconds === undefined
    )

    // 429 WITH Retry-After header
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: 'matrix_429', details: { reason: 'rate_limited' } }), {
            status: 429,
            headers: { 'Content-Type': 'application/json', 'Retry-After': '15' }
          })
      )
    )
    await expect(
      requestMatrixGuestIntro('https://api.test/api/matrix/v1', grant, input, AbortSignal.timeout(2000))
    ).rejects.toMatchObject({ code: 'rate_limited', retryAfterSeconds: 15 })

    // 503 matrix_503 -> disabled; non-JSON 503 -> unavailable
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: 'matrix_503' }, { status: 503 }))
    )
    await expect(
      requestMatrixGuestIntro('https://api.test/api/matrix/v1', grant, input, AbortSignal.timeout(2000))
    ).rejects.toMatchObject({ code: 'disabled' })

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('upstream bad gateway', { status: 503 }))
    )
    await expect(
      requestMatrixGuestIntro('https://api.test/api/matrix/v1', grant, input, AbortSignal.timeout(2000))
    ).rejects.toMatchObject({ code: 'unavailable' })
  })

  it('ignores unknown additive server keys on guests list/intro/set responses while keeping outbound requests closed', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          contacts: [{ ...wireContact, fundingReady: true, peerOwnerDisplayName: 'Bob' }],
          fundingReady: true,
          futureMeta: 'v2'
        })
      )
      .mockResolvedValueOnce(
        Response.json({
          contact: { ...wireContact, futureFlag: true },
          room: '!guestroom:atum.test',
          introEventId: '$intro-evt-1',
          fundingReady: true
        })
      )

    vi.stubGlobal('fetch', fetcher)

    const list = await requestMatrixGuestList(
      'https://api.test/api/matrix/v1',
      grant,
      assistantId,
      AbortSignal.timeout(2000)
    )

    expect(list).toHaveLength(1)
    expect(list[0]?.mxid).toBe('@bob:atum.test')

    const intro = await requestMatrixGuestIntro(
      'https://api.test/api/matrix/v1',
      grant,
      {
        assistantId,
        mxid: '@bob:atum.test',
        monthlyMicroUsd: 5_000_000,
        introMessage: 'Hi Bob'
      },
      AbortSignal.timeout(2000)
    )

    expect(intro.introEventId).toBe('$intro-evt-1')
    expect(intro.contact.monthlyMicroUsd).toBe(5_000_000)
  })
})
