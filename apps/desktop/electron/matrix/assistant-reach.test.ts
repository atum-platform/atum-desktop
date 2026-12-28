import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  ASSISTANT_REACH_DEFAULT_CONTACT_MONTHLY_MICRO_USD,
  ASSISTANT_REACH_DEFAULT_MONTHLY_BUDGET_MICRO_USD,
  decodeAssistantReachBlocksResponse,
  decodeAssistantReachPolicy,
  decodeAssistantReachUnblockResponse,
  decodeContactAssistantStart,
  formatAssistantReachMicroUsd,
  parseAssistantReachBlockInput,
  parseAssistantReachDollars,
  parseAssistantReachUnblockInput,
  parseAssistantReachUpdateInput,
  parseContactAssistantStartInput
} from '../../shared/matrix-assistant-reach'

import {
  AssistantReachError,
  requestAssistantContactBlock,
  requestAssistantContactBlocks,
  requestAssistantContactUnblock,
  requestAssistantReachRead,
  requestAssistantReachUpdate,
  requestContactAssistantStart
} from './assistant-reach'
import { handleAssistantReachRequest } from './main-assistant-reach'

// Platform #1220 (Contacts W2, 0643) & #1229 (0645) wire, matched 1:1: GET/PUT …/agents/:id/access-policy,
// POST …/agents/:id/contacts/block, GET …/agents/:id/contacts/blocks, and POST …/agents/:id/contacts/unblock.
// Bearer only; Shell strips the reach keys and answers 503 while its switch is off.

const RESOURCE = 'https://api.test/api/matrix/v1'
const GRANT = { accessToken: 'mas-human-bearer-token' }
const AGENT = '0b6f5c9b-1c2d-4e5f-8a9b-0c1d2e3f4a5b'
const VISITOR_PRINCIPAL = '1a2b3c4d-5e6f-4a7b-8c9d-a0b1c2d3e4f5'
const OWNER = '@owner:test'
const BINH = '@binh:test'
const START_ROOM = '!assistant-chat:test'

const LEGACY_POLICY = {
  audienceMode: 'only_me',
  publicDiscoverable: false,
  publicBio: null,
  publicGreeting: null,
  strangerMonthlyMicroUsd: 0,
  strangerDailyTurns: 20,
  strangerMaxMonthlyVisitors: 50,
  payerMode: 'owner',
  fundingReady: true,
  revision: 4
}

const REACH_POLICY = {
  ...LEGACY_POLICY,
  contactsReach: false,
  contactMonthlyMicroUsd: 500_000,
  contactsMonthlyBudgetMicroUsd: 10_000_000,
  contactsAllocatedMicroUsd: 0,
  contactsSpendMicroUsd: 0
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers }
  })
}

function mockFetch(response: Response) {
  const fetchMock = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => response)
  vi.stubGlobal('fetch', fetchMock)

  return fetchMock
}

function assertClean(init: RequestInit | undefined, method: string) {
  expect(init?.method).toBe(method)
  expect(init?.redirect).toBe('error')
  expect(init?.credentials).toBe('omit')
  expect(init?.cache).toBe('no-store')
  const headers = new Headers(init?.headers)
  expect(headers.get('authorization')).toBe(`Bearer ${GRANT.accessToken}`)
  expect(headers.has('cookie')).toBe(false)
  expect(headers.has('x-atum-principal')).toBe(false)
}

async function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise
  } catch (error) {
    return error instanceof AssistantReachError ? error.code : 'other'
  }

  return undefined
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('assistant reach wire (shared)', () => {
  it('reads the reach fields, and reports a legacy (switched-off) Shell as unsupported, never as Off', () => {
    expect(decodeAssistantReachPolicy(REACH_POLICY)).toEqual({
      revision: 4,
      audienceMode: 'only_me',
      supported: true,
      contactsReach: false,
      contactMonthlyMicroUsd: 500_000,
      contactsMonthlyBudgetMicroUsd: 10_000_000,
      contactsAllocatedMicroUsd: 0,
      contactsSpendMicroUsd: 0,
      fundingReady: true
    })
    expect(decodeAssistantReachPolicy(LEGACY_POLICY)).toMatchObject({ supported: false, contactsReach: false })
    // A half shape is refused.
    expect(decodeAssistantReachPolicy({ ...LEGACY_POLICY, contactsReach: true })).toBeNull()
    expect(decodeAssistantReachPolicy({ ...REACH_POLICY, audienceMode: 'everyone' })).toBeNull()
    expect(decodeAssistantReachPolicy({ ...REACH_POLICY, contactMonthlyMicroUsd: -1 })).toBeNull()
  })

  it('treats reach as effective only off only_me, and fills OD-6 defaults for an unconfigured policy', () => {
    expect(decodeAssistantReachPolicy({ ...REACH_POLICY, contactsReach: true })?.contactsReach).toBe(false)
    expect(
      decodeAssistantReachPolicy({ ...REACH_POLICY, audienceMode: 'friends', contactsReach: true })?.contactsReach
    ).toBe(true)
    expect(
      decodeAssistantReachPolicy({ ...REACH_POLICY, contactMonthlyMicroUsd: 0, contactsMonthlyBudgetMicroUsd: 0 })
    ).toMatchObject({
      contactMonthlyMicroUsd: ASSISTANT_REACH_DEFAULT_CONTACT_MONTHLY_MICRO_USD,
      contactsMonthlyBudgetMicroUsd: ASSISTANT_REACH_DEFAULT_MONTHLY_BUDGET_MICRO_USD
    })
  })

  it('validates writes like Shell: no reach on only_me, cap ≥ 1, budget ≥ cap, ranges', () => {
    const base = { assistantId: AGENT, expectedRevision: 4, audienceMode: 'friends', contactsReach: true }
    expect(parseAssistantReachUpdateInput({ ...base, contactMonthlyMicroUsd: 500_000, contactsMonthlyBudgetMicroUsd: 10_000_000 })).toEqual({
      ...base,
      contactMonthlyMicroUsd: 500_000,
      contactsMonthlyBudgetMicroUsd: 10_000_000
    })
    expect(parseAssistantReachUpdateInput({ ...base, audienceMode: 'only_me' })).toBeNull()
    expect(parseAssistantReachUpdateInput({ ...base, contactMonthlyMicroUsd: 0 })).toBeNull()
    expect(parseAssistantReachUpdateInput({ ...base, contactMonthlyMicroUsd: 600_000, contactsMonthlyBudgetMicroUsd: 500_000 })).toBeNull()
    expect(parseAssistantReachUpdateInput({ ...base, contactMonthlyMicroUsd: 10_000_001 })).toBeNull()
    expect(parseAssistantReachUpdateInput({ ...base, contactsMonthlyBudgetMicroUsd: 50_000_001 })).toBeNull()
    expect(parseAssistantReachUpdateInput({ ...base, publicBio: 'leak' })).toBeNull()
    expect(parseAssistantReachUpdateInput({ ...base, assistantId: '../x' })).toBeNull()
    expect(parseAssistantReachUpdateInput({ ...base, audienceMode: 'only_me', contactsReach: false })).not.toBeNull()
  })

  it('blocks only a person: never the owner, an assistant or an app', () => {
    expect(parseAssistantReachBlockInput({ assistantId: AGENT, visitorMxid: BINH, blockAllAssistants: false }, OWNER)).not.toBeNull()
    expect(parseAssistantReachBlockInput({ assistantId: AGENT, visitorMxid: OWNER, blockAllAssistants: false }, OWNER)).toBeNull()
    expect(
      parseAssistantReachBlockInput({ assistantId: AGENT, visitorMxid: '@agent-0123456789abcdef0123:test', blockAllAssistants: false })
    ).toBeNull()
    expect(parseAssistantReachBlockInput({ assistantId: AGENT, visitorMxid: '@app-x:test', blockAllAssistants: false })).toBeNull()
    expect(parseAssistantReachBlockInput({ assistantId: AGENT, visitorMxid: BINH })).toBeNull()
  })

  it('validates unblock inputs strictly: only allowed keys, optional boolean unblockAllAssistants, person MXID', () => {
    expect(parseAssistantReachUnblockInput({ assistantId: AGENT, visitorMxid: BINH }, OWNER)).toEqual({
      assistantId: AGENT,
      visitorMxid: BINH
    })
    expect(
      parseAssistantReachUnblockInput({ assistantId: AGENT, visitorMxid: BINH, unblockAllAssistants: false }, OWNER)
    ).toEqual({
      assistantId: AGENT,
      visitorMxid: BINH,
      unblockAllAssistants: false
    })
    expect(
      parseAssistantReachUnblockInput({ assistantId: AGENT, visitorMxid: BINH, unblockAllAssistants: true }, OWNER)
    ).toEqual({
      assistantId: AGENT,
      visitorMxid: BINH,
      unblockAllAssistants: true
    })
    expect(
      parseAssistantReachUnblockInput(
        { assistantId: AGENT, visitorMxid: BINH, unblockAllAssistants: true, leaveRoom: false },
        OWNER
      )
    ).toBeNull()
    expect(
      parseAssistantReachUnblockInput({ assistantId: AGENT, visitorMxid: BINH, blockAllAssistants: true }, OWNER)
    ).toBeNull()
    expect(
      parseAssistantReachUnblockInput({ assistantId: AGENT, visitorMxid: BINH, unblockAllAssistants: 'true' }, OWNER)
    ).toBeNull()
    expect(
      parseAssistantReachUnblockInput({ assistantId: AGENT, visitorMxid: BINH, unblockAllAssistants: null }, OWNER)
    ).toBeNull()
    expect(parseAssistantReachUnblockInput({ assistantId: AGENT, visitorMxid: OWNER }, OWNER)).toBeNull()
    expect(
      parseAssistantReachUnblockInput({ assistantId: AGENT, visitorMxid: '@agent-0123456789abcdef0123:test' })
    ).toBeNull()
    expect(parseAssistantReachUnblockInput({ assistantId: AGENT, visitorMxid: '@app-x:test' })).toBeNull()
    expect(parseAssistantReachUnblockInput({ assistantId: 'bad-id', visitorMxid: BINH })).toBeNull()
    const input = { assistantId: AGENT, visitorMxid: BINH }
    expect(parseAssistantReachUnblockInput(Object.assign(Object.create({ unblockAllAssistants: true }), input))).toBeNull()
    expect(parseAssistantReachUnblockInput({ ...input, [Symbol('other')]: 1 })).toBeNull()
    expect(parseContactAssistantStartInput(Object.create({ ownerMxid: BINH }))).toBeNull()
    expect(parseContactAssistantStartInput({ get ownerMxid() { throw new Error('unexpected read') } })).toBeNull()
  })

  it('decodes #1229 blocks response and rejects malformed entries fail-closed', () => {
    const valid = {
      blocks: [
        {
          visitorMxid: BINH,
          visitorPrincipal: VISITOR_PRINCIPAL,
          blockAllAssistants: false,
          blockedAt: '2026-12-14T01:23:45.678Z'
        },
        {
          visitorMxid: '@ana:test',
          visitorPrincipal: '2b3c4d5e-6f7a-4b8c-9d0e-f1a2b3c4d5e6',
          blockAllAssistants: true,
          blockedAt: '2026-12-14T02:00:00+00:00'
        }
      ]
    }
    expect(decodeAssistantReachBlocksResponse(valid)).toEqual(valid)
    expect(decodeAssistantReachBlocksResponse({ blocks: [] })).toEqual({ blocks: [] })

    expect(decodeAssistantReachBlocksResponse(null)).toBeNull()
    expect(decodeAssistantReachBlocksResponse({})).toBeNull()
    expect(decodeAssistantReachBlocksResponse({ blocks: 'nope' })).toBeNull()
    expect(
      decodeAssistantReachBlocksResponse({
        blocks: [{ ...valid.blocks[0], visitorPrincipal: 'not-a-uuid' }]
      })
    ).toBeNull()
    expect(
      decodeAssistantReachBlocksResponse({
        blocks: [{ ...valid.blocks[0], blockedAt: '' }]
      })
    ).toBeNull()
    expect(
      decodeAssistantReachBlocksResponse({
        blocks: [{ ...valid.blocks[0], blockedAt: 42 }]
      })
    ).toBeNull()
    const opaque = { blocks: [{ ...valid.blocks[0], blockedAt: '2026-12-14 01:23:45+00' }] }
    expect(decodeAssistantReachBlocksResponse(opaque)).toEqual(opaque)
    expect(
      decodeAssistantReachBlocksResponse({
        blocks: [{ ...valid.blocks[0], blockAllAssistants: 'true' }]
      })
    ).toBeNull()
    expect(
      decodeAssistantReachBlocksResponse({
        blocks: [{ ...valid.blocks[0], visitorMxid: '@agent-0123456789abcdef0123:test' }]
      })
    ).toBeNull()
  })

  it('decodes #1229 unblock response and enforces all wire invariants', () => {
    expect(
      decodeAssistantReachUnblockResponse(
        { blocked: false, unblocked: true, visitorMxid: BINH, blockedAllAssistants: false, clearedRows: 1 },
        BINH
      )
    ).toEqual({ blocked: false, unblocked: true, visitorMxid: BINH, blockedAllAssistants: false, clearedRows: 1 })
    expect(
      decodeAssistantReachUnblockResponse(
        { blocked: true, unblocked: false, visitorMxid: BINH, blockedAllAssistants: true, clearedRows: 0 },
        BINH
      )
    ).toEqual({ blocked: true, unblocked: false, visitorMxid: BINH, blockedAllAssistants: true, clearedRows: 0 })

    // Invariant: unblocked === !blocked
    expect(
      decodeAssistantReachUnblockResponse(
        { blocked: false, unblocked: false, visitorMxid: BINH, blockedAllAssistants: false, clearedRows: 1 },
        BINH
      )
    ).toBeNull()
    expect(
      decodeAssistantReachUnblockResponse(
        { blocked: true, unblocked: true, visitorMxid: BINH, blockedAllAssistants: false, clearedRows: 1 },
        BINH
      )
    ).toBeNull()
    // Invariant: blockedAllAssistants => blocked
    expect(
      decodeAssistantReachUnblockResponse(
        { blocked: false, unblocked: true, visitorMxid: BINH, blockedAllAssistants: true, clearedRows: 1 },
        BINH
      )
    ).toBeNull()
    // Invariant: clearedRows is safe integer >= 0
    expect(
      decodeAssistantReachUnblockResponse(
        { blocked: false, unblocked: true, visitorMxid: BINH, blockedAllAssistants: false, clearedRows: -1 },
        BINH
      )
    ).toBeNull()
    expect(
      decodeAssistantReachUnblockResponse(
        { blocked: false, unblocked: true, visitorMxid: BINH, blockedAllAssistants: false, clearedRows: 1.5 },
        BINH
      )
    ).toBeNull()
    expect(
      decodeAssistantReachUnblockResponse(
        {
          blocked: false,
          unblocked: true,
          visitorMxid: BINH,
          blockedAllAssistants: false,
          clearedRows: Number.MAX_SAFE_INTEGER + 1
        },
        BINH
      )
    ).toBeNull()
    // Mismatched visitorMxid
    expect(
      decodeAssistantReachUnblockResponse(
        { blocked: false, unblocked: true, visitorMxid: '@other:test', blockedAllAssistants: false, clearedRows: 1 },
        BINH
      )
    ).toBeNull()
  })

  it('formats and parses the locked US$ amounts', () => {
    expect(formatAssistantReachMicroUsd(500_000)).toBe('US$0.50')
    expect(formatAssistantReachMicroUsd(10_000_000)).toBe('US$10')
    expect(formatAssistantReachMicroUsd(2_250_000)).toBe('US$2.25')

    for (const micro of [1, 4_999, 500_001, 509_999, 9_999_999]) {
      expect(parseAssistantReachDollars(formatAssistantReachMicroUsd(micro), 10_000_000)).toBe(micro)
    }

    expect(formatAssistantReachMicroUsd(500_001)).toBe('US$0.500001')
    expect(parseAssistantReachDollars('0.0000001', 10_000_000)).toBeUndefined()
    expect(parseAssistantReachDollars('0.50', 10_000_000)).toBe(500_000)
    expect(parseAssistantReachDollars('US$10', 50_000_000)).toBe(10_000_000)
    expect(parseAssistantReachDollars('0', 10_000_000)).toBeUndefined()
    expect(parseAssistantReachDollars('11', 10_000_000)).toBeUndefined()
    expect(parseAssistantReachDollars('abc', 10_000_000)).toBeUndefined()
  })
})

describe('assistant reach native client (#1220 routes)', () => {
  it('GETs the access policy with a clean bearer request', async () => {
    const fetchMock = mockFetch(json(REACH_POLICY))
    const policy = await requestAssistantReachRead(RESOURCE, GRANT, AGENT, new AbortController().signal)

    expect(policy.supported).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toBe(`${RESOURCE}/agents/${AGENT}/access-policy`)
    assertClean(fetchMock.mock.calls[0][1], 'GET')
    expect(fetchMock.mock.calls[0][1]?.body).toBeUndefined()
  })

  it('fails closed on an older Shell (404/405/501) and a switched-off one (matrix_503)', async () => {
    for (const status of [404, 405, 501]) {
      mockFetch(new Response('', { status }))
      expect(await codeOf(requestAssistantReachRead(RESOURCE, GRANT, AGENT, new AbortController().signal))).toBe('unsupported')
    }

    mockFetch(json({ error: 'matrix_503' }, 503))
    expect(await codeOf(requestAssistantReachRead(RESOURCE, GRANT, AGENT, new AbortController().signal))).toBe('disabled')
    mockFetch(json({ error: 'matrix_503', details: { reason: 'capacity_unavailable' } }, 503))
    expect(await codeOf(requestAssistantReachRead(RESOURCE, GRANT, AGENT, new AbortController().signal))).toBe('unavailable')
    mockFetch(new Response('gateway', { status: 503, headers: { 'content-type': 'text/plain' } }))
    expect(await codeOf(requestAssistantReachRead(RESOURCE, GRANT, AGENT, new AbortController().signal))).toBe('unavailable')
    mockFetch(json({ nope: true }))
    expect(await codeOf(requestAssistantReachRead(RESOURCE, GRANT, AGENT, new AbortController().signal))).toBe('unavailable')
    mockFetch(json({ error: 'matrix_401' }, 401))
    expect(await codeOf(requestAssistantReachRead(RESOURCE, GRANT, AGENT, new AbortController().signal))).toBe('authentication')
  })

  it('PUTs exactly the reach keys plus the two Shell requires', async () => {
    const fetchMock = mockFetch(json({ ...REACH_POLICY, audienceMode: 'friends', contactsReach: true, revision: 5 }))

    const policy = await requestAssistantReachUpdate(
      RESOURCE,
      GRANT,
      {
        assistantId: AGENT,
        expectedRevision: 4,
        audienceMode: 'friends',
        contactsReach: true,
        contactMonthlyMicroUsd: 500_000,
        contactsMonthlyBudgetMicroUsd: 10_000_000
      },
      new AbortController().signal
    )

    expect(policy).toMatchObject({ contactsReach: true, revision: 5 })
    expect(fetchMock.mock.calls[0][0]).toBe(`${RESOURCE}/agents/${AGENT}/access-policy`)
    assertClean(fetchMock.mock.calls[0][1], 'PUT')
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
      expectedRevision: 4,
      audienceMode: 'friends',
      contactsReach: true,
      contactMonthlyMicroUsd: 500_000,
      contactsMonthlyBudgetMicroUsd: 10_000_000
    })
  })

  it('maps the typed 409 refusals, keeping the allocated figure', async () => {
    const input = { assistantId: AGENT, expectedRevision: 4, audienceMode: 'friends' as const, contactsReach: true }

    for (const reason of ['funding_required', 'assistant_not_ready', 'payment_selection_required']) {
      mockFetch(json({ error: 'matrix_409', details: { reason } }, 409))
      expect(await codeOf(requestAssistantReachUpdate(RESOURCE, GRANT, input, new AbortController().signal))).toBe(reason)
    }

    mockFetch(json({ error: 'matrix_409', details: { reason: 'budget_below_allocated', allocatedMicroUsd: 1_500_000 } }, 409))
    const error = await requestAssistantReachUpdate(RESOURCE, GRANT, input, new AbortController().signal).catch(caught => caught)
    expect(error).toBeInstanceOf(AssistantReachError)
    expect(error.code).toBe('budget_below_allocated')
    expect(error.allocatedMicroUsd).toBe(1_500_000)

    mockFetch(json({ error: 'matrix_409', revision: 9 }, 409))
    expect(await codeOf(requestAssistantReachUpdate(RESOURCE, GRANT, input, new AbortController().signal))).toBe('conflict')
  })

  it('refuses to report a write as applied when Shell answers without the reach fields', async () => {
    mockFetch(json(LEGACY_POLICY))
    expect(
      await codeOf(
        requestAssistantReachUpdate(
          RESOURCE,
          GRANT,
          { assistantId: AGENT, expectedRevision: 4, audienceMode: 'friends', contactsReach: true },
          new AbortController().signal
        )
      )
    ).toBe('disabled')
  })

  it('never sends an invalid write', async () => {
    const fetchMock = mockFetch(json(REACH_POLICY))
    expect(
      await codeOf(
        requestAssistantReachUpdate(
          RESOURCE,
          GRANT,
          { assistantId: AGENT, expectedRevision: 4, audienceMode: 'only_me', contactsReach: true },
          new AbortController().signal
        )
      )
    ).toBe('invalid')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('POSTs a block and accepts only a matching positive receipt', async () => {
    const fetchMock = mockFetch(json({ blocked: true, visitorMxid: BINH, blockAllAssistants: true, roomsRevoked: 1, roomsTotal: 1 }))

    const receipt = await requestAssistantContactBlock(
      RESOURCE,
      GRANT,
      { assistantId: AGENT, visitorMxid: BINH, blockAllAssistants: true },
      new AbortController().signal,
      { ownerMxid: OWNER }
    )

    expect(receipt).toEqual({ visitorMxid: BINH, blockAllAssistants: true })
    expect(fetchMock.mock.calls[0][0]).toBe(`${RESOURCE}/agents/${AGENT}/contacts/block`)
    assertClean(fetchMock.mock.calls[0][1], 'POST')
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
      visitorMxid: BINH,
      blockAllAssistants: true,
      leaveRoom: true
    })

    mockFetch(json({ blocked: true, visitorMxid: '@other:test', blockAllAssistants: true }))
    expect(
      await codeOf(
        requestAssistantContactBlock(RESOURCE, GRANT, { assistantId: AGENT, visitorMxid: BINH, blockAllAssistants: true }, new AbortController().signal)
      )
    ).toBe('unavailable')
    mockFetch(json({ error: 'matrix_503' }, 503))
    expect(
      await codeOf(
        requestAssistantContactBlock(RESOURCE, GRANT, { assistantId: AGENT, visitorMxid: BINH, blockAllAssistants: false }, new AbortController().signal)
      )
    ).toBe('disabled')
    mockFetch(new Response('', { status: 429, headers: { 'Retry-After': '30' } }))

    const limited = await requestAssistantContactBlock(
      RESOURCE,
      GRANT,
      { assistantId: AGENT, visitorMxid: BINH, blockAllAssistants: false },
      new AbortController().signal
    ).catch(caught => caught)

    expect(limited.code).toBe('rate_limited')
    expect(limited.retryAfterSeconds).toBe(30)
  })

  it('never blocks the owner themselves', async () => {
    const fetchMock = mockFetch(json({}))
    expect(
      await codeOf(
        requestAssistantContactBlock(
          RESOURCE,
          GRANT,
          { assistantId: AGENT, visitorMxid: OWNER, blockAllAssistants: false },
          new AbortController().signal,
          { ownerMxid: OWNER }
        )
      )
    ).toBe('invalid')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('GETs persisted blocks with a clean bearer request and fails closed on 503/404/malformed', async () => {
    const entry = {
      visitorMxid: BINH,
      visitorPrincipal: VISITOR_PRINCIPAL,
      blockAllAssistants: true,
      blockedAt: '2026-12-14T01:00:00Z'
    }
    const fetchMock = mockFetch(json({ blocks: [entry] }))
    const response = await requestAssistantContactBlocks(RESOURCE, GRANT, AGENT, new AbortController().signal)

    expect(response).toEqual({ blocks: [entry] })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toBe(`${RESOURCE}/agents/${AGENT}/contacts/blocks`)
    assertClean(fetchMock.mock.calls[0][1], 'GET')
    expect(fetchMock.mock.calls[0][1]?.body).toBeUndefined()

    mockFetch(json({ error: 'matrix_503' }, 503))
    expect(await codeOf(requestAssistantContactBlocks(RESOURCE, GRANT, AGENT, new AbortController().signal))).toBe('disabled')

    mockFetch(new Response('', { status: 404 }))
    expect(await codeOf(requestAssistantContactBlocks(RESOURCE, GRANT, AGENT, new AbortController().signal))).toBe('unsupported')

    mockFetch(json({ blocks: [{ ...entry, visitorPrincipal: 'invalid-uuid' }] }))
    expect(await codeOf(requestAssistantContactBlocks(RESOURCE, GRANT, AGENT, new AbortController().signal))).toBe('unavailable')

    mockFetch(json({ error: 'matrix_403' }, 403))
    expect(await codeOf(requestAssistantContactBlocks(RESOURCE, GRANT, AGENT, new AbortController().signal))).toBe('denied')
  })

  it('POSTs unblock with strict keys, handles global vs per-assistant honest read-back, and rejects malformed envelopes', async () => {
    // Omitted unblockAllAssistants sends only visitorMxid
    let fetchMock = mockFetch(
      json({ blocked: false, unblocked: true, visitorMxid: BINH, blockedAllAssistants: false, clearedRows: 1 })
    )
    const perAssistant = await requestAssistantContactUnblock(
      RESOURCE,
      GRANT,
      { assistantId: AGENT, visitorMxid: BINH },
      new AbortController().signal,
      { ownerMxid: OWNER }
    )
    expect(perAssistant).toEqual({
      blocked: false,
      unblocked: true,
      visitorMxid: BINH,
      blockedAllAssistants: false,
      clearedRows: 1
    })
    expect(fetchMock.mock.calls[0][0]).toBe(`${RESOURCE}/agents/${AGENT}/contacts/unblock`)
    assertClean(fetchMock.mock.calls[0][1], 'POST')
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({ visitorMxid: BINH })

    // Honest read-back: per-assistant unblock when a global blockAllAssistants row remains active
    fetchMock = mockFetch(
      json({ blocked: true, unblocked: false, visitorMxid: BINH, blockedAllAssistants: true, clearedRows: 1 })
    )
    const stillGlobal = await requestAssistantContactUnblock(
      RESOURCE,
      GRANT,
      { assistantId: AGENT, visitorMxid: BINH, unblockAllAssistants: false },
      new AbortController().signal,
      { ownerMxid: OWNER }
    )
    expect(stillGlobal).toEqual({
      blocked: true,
      unblocked: false,
      visitorMxid: BINH,
      blockedAllAssistants: true,
      clearedRows: 1
    })
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
      visitorMxid: BINH,
      unblockAllAssistants: false
    })

    // Global unblock clears both per-assistant and global blocks
    fetchMock = mockFetch(
      json({ blocked: false, unblocked: true, visitorMxid: BINH, blockedAllAssistants: false, clearedRows: 2 })
    )
    const clearedGlobal = await requestAssistantContactUnblock(
      RESOURCE,
      GRANT,
      { assistantId: AGENT, visitorMxid: BINH, unblockAllAssistants: true },
      new AbortController().signal,
      { ownerMxid: OWNER }
    )
    expect(clearedGlobal).toEqual({
      blocked: false,
      unblocked: true,
      visitorMxid: BINH,
      blockedAllAssistants: false,
      clearedRows: 2
    })
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({
      visitorMxid: BINH,
      unblockAllAssistants: true
    })

    // Malformed envelope (violates blockedAllAssistants => blocked) fails closed
    for (const blockedAllAssistants of [true, false]) {
      mockFetch(json({ blocked: true, unblocked: false, visitorMxid: BINH, blockedAllAssistants, clearedRows: 0 }))
      expect(
        await codeOf(
          requestAssistantContactUnblock(
            RESOURCE,
            GRANT,
            { assistantId: AGENT, visitorMxid: BINH, unblockAllAssistants: true },
            new AbortController().signal
          )
        )
      ).toBe('unavailable')
    }

    mockFetch(json({ blocked: false, unblocked: true, visitorMxid: BINH, blockedAllAssistants: true, clearedRows: 1 }))
    expect(
      await codeOf(
        requestAssistantContactUnblock(
          RESOURCE,
          GRANT,
          { assistantId: AGENT, visitorMxid: BINH, unblockAllAssistants: true },
          new AbortController().signal
        )
      )
    ).toBe('unavailable')

    // 503 switch-off fails closed as disabled
    mockFetch(json({ error: 'matrix_503' }, 503))
    expect(
      await codeOf(
        requestAssistantContactUnblock(
          RESOURCE,
          GRANT,
          { assistantId: AGENT, visitorMxid: BINH, unblockAllAssistants: false },
          new AbortController().signal
        )
      )
    ).toBe('disabled')

    // Never unblocks the owner themselves or sends stray keys
    fetchMock = mockFetch(json({}))
    expect(
      await codeOf(
        requestAssistantContactUnblock(
          RESOURCE,
          GRANT,
          { assistantId: AGENT, visitorMxid: OWNER },
          new AbortController().signal,
          { ownerMxid: OWNER }
        )
      )
    ).toBe('invalid')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('reports an aborted request as cancelled', async () => {
    const controller = new AbortController()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        controller.abort()
        throw new DOMException('aborted', 'AbortError')
      })
    )
    expect(await codeOf(requestAssistantReachRead(RESOURCE, GRANT, AGENT, controller.signal))).toBe('cancelled')
  })
})

describe('contact assistant start (POST /public-agents/start, REQ-CONTACTS-MESSAGE-ASSISTANT-01)', () => {
  afterEach(() => vi.unstubAllGlobals())

  const OK = {
    room: START_ROOM,
    state: 'active',
    sessionId: null,
    attribution: { ownerMxid: BINH, ownerDisplayName: 'Bình', assistantDisplayName: 'Atum', kind: 'assistant' },
    reused: false
  }

  it('validates the closed input: a person, never the caller, an assistant or an app, nothing else', () => {
    expect(parseContactAssistantStartInput({ ownerMxid: BINH }, OWNER)).toEqual({ ownerMxid: BINH })

    for (const value of [
      { ownerMxid: OWNER },
      { ownerMxid: '@agent-abc:test' },
      { ownerMxid: '@APP-moon:test' },
      { ownerMxid: 'binh:test' },
      { ownerMxid: BINH, introNote: 'hi' },
      { handle: 'binh' },
      null,
      [BINH]
    ]) {
      expect(parseContactAssistantStartInput(value, OWNER)).toBeNull()
    }
  })

  it('decodes the 200 body: reused/state/attribution read, extra keys ignored, a foreign attribution refused', () => {
    expect(decodeContactAssistantStart(OK, BINH)).toEqual({
      room: START_ROOM,
      state: 'active',
      reused: false,
      attribution: { ownerMxid: BINH, ownerDisplayName: 'Bình', assistantDisplayName: 'Atum' }
    })
    expect(decodeContactAssistantStart({ ...OK, state: 'preparing', reused: true, futureKey: { a: 1 } }, BINH)).toEqual({
      room: START_ROOM,
      state: 'preparing',
      reused: true,
      attribution: { ownerMxid: BINH, ownerDisplayName: 'Bình', assistantDisplayName: 'Atum' }
    })
    expect(decodeContactAssistantStart({ room: START_ROOM }, BINH)).toEqual({ room: START_ROOM })
    expect(decodeContactAssistantStart({ room: START_ROOM, state: 'queued', reused: 'yes' }, BINH)).toEqual({ room: START_ROOM })

    for (const value of [
      { ...OK, room: '#alias:test' },
      { ...OK, room: '!nodomain' },
      { ...OK, room: 42 },
      { ...OK, attribution: { ...OK.attribution, ownerMxid: '@someone-else:test' } },
      { ...OK, attribution: 'binh' },
      null,
      [OK]
    ]) {
      expect(decodeContactAssistantStart(value, BINH)).toBeNull()
    }
  })

  it('POSTs exactly {ownerMxid} with a clean bearer request', async () => {
    const fetchMock = mockFetch(json(OK))
    const start = await requestContactAssistantStart(RESOURCE, GRANT, { ownerMxid: BINH }, new AbortController().signal, {
      ownerMxid: OWNER
    })

    expect(start).toMatchObject({ room: START_ROOM, state: 'active', reused: false })
    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe(`${RESOURCE}/public-agents/start`)
    assertClean(init, 'POST')
    expect(JSON.parse(String(init?.body))).toEqual({ ownerMxid: BINH })
  })

  it('reports a reused chat and a preparing one', async () => {
    mockFetch(json({ ...OK, reused: true, state: 'preparing' }))
    expect(
      await requestContactAssistantStart(RESOURCE, GRANT, { ownerMxid: BINH }, new AbortController().signal)
    ).toMatchObject({ reused: true, state: 'preparing' })
  })

  it('never calls out for the caller, an assistant, an app, or a stray key', async () => {
    const fetchMock = mockFetch(json(OK))

    for (const input of [{ ownerMxid: OWNER }, { ownerMxid: '@agent-1:test' }, { ownerMxid: '@app-1:test' }, { ownerMxid: BINH, introNote: 'x' }]) {
      expect(
        await codeOf(requestContactAssistantStart(RESOURCE, GRANT, input as never, new AbortController().signal, { ownerMxid: OWNER }))
      ).toBe('invalid')
    }

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('maps 403 (any reason) and 404 to refusals, 429 with Retry-After, 401 and 503 to transient', async () => {
    const cases: Array<[Response, string, number?]> = [
      [json({ error: 'matrix_403', details: { reason: 'friends_only' } }, 403), 'denied'],
      [json({ error: 'matrix_403', details: { reason: 'invite_denied' } }, 403), 'denied'],
      [json({ error: 'matrix_403', details: { reason: 'blocked' } }, 403), 'denied'],
      [json({ error: 'matrix_404' }, 404), 'unsupported'],
      [json({ error: 'matrix_429', details: { reason: 'rate_limited' } }, 429, { 'Retry-After': '120' }), 'rate_limited', 120],
      [json({ error: 'matrix_401' }, 401), 'authentication'],
      [json({ error: 'matrix_503' }, 503), 'disabled'],
      [json({ error: 'matrix_503', details: { reason: 'x' } }, 503), 'unavailable'],
      [json({ room: 'not-a-room' }), 'unavailable']
    ]

    for (const [response, code, after] of cases) {
      mockFetch(response)

      try {
        await requestContactAssistantStart(RESOURCE, GRANT, { ownerMxid: BINH }, new AbortController().signal)
        expect.unreachable()
      } catch (error) {
        expect(error).toBeInstanceOf(AssistantReachError)
        expect((error as AssistantReachError).code).toBe(code)
        expect((error as AssistantReachError).retryAfterSeconds).toBe(after)
      }
    }
  })

  it('reports a network failure as unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))))
    expect(await codeOf(requestContactAssistantStart(RESOURCE, GRANT, { ownerMxid: BINH }, new AbortController().signal))).toBe(
      'unavailable'
    )
  })
})

describe('assistant reach IPC handler', () => {
  const mainFrame = { url: 'app://ui/index.html' }
  const ui = { mainFrame }
  const event = { sender: ui, senderFrame: mainFrame }

  function context(patch: Partial<Parameters<typeof handleAssistantReachRequest>[1]> = {}) {
    return {
      event,
      ui,
      uiUrl: 'app://ui/index.html',
      closing: false,
      available: () => true,
      currentIdentity: () => ({ userId: OWNER, deviceId: 'DEV' }),
      read: vi.fn(async () => decodeAssistantReachPolicy(REACH_POLICY)!),
      update: vi.fn(async () => decodeAssistantReachPolicy(REACH_POLICY)!),
      block: vi.fn(async () => ({ visitorMxid: BINH, blockAllAssistants: false })),
      listBlocks: vi.fn(async () => ({
        blocks: [
          {
            visitorMxid: BINH,
            visitorPrincipal: VISITOR_PRINCIPAL,
            blockAllAssistants: false,
            blockedAt: '2026-12-14T01:00:00Z'
          }
        ]
      })),
      unblock: vi.fn(async () => ({
        blocked: false,
        unblocked: true,
        visitorMxid: BINH,
        blockedAllAssistants: false,
        clearedRows: 1
      })),
      startContactAssistant: vi.fn(async () => ({ room: START_ROOM, state: 'active' as const, reused: false })),
      ...patch
    } as unknown as Parameters<typeof handleAssistantReachRequest>[1]
  }

  const identity = { userId: OWNER, deviceId: 'DEV' }

  it('reads, writes and blocks through closed envelopes', async () => {
    const ctx = context()
    expect(await handleAssistantReachRequest({ kind: 'assistant-reach', op: 'read', assistantId: AGENT, identity }, ctx)).toMatchObject({
      ok: true,
      policy: { supported: true }
    })
    expect(
      await handleAssistantReachRequest(
        {
          kind: 'assistant-reach',
          op: 'update',
          input: { assistantId: AGENT, expectedRevision: 4, audienceMode: 'friends', contactsReach: true },
          identity
        },
        ctx
      )
    ).toMatchObject({ ok: true })
    expect(
      await handleAssistantReachRequest(
        { kind: 'assistant-reach', op: 'block', input: { assistantId: AGENT, visitorMxid: BINH, blockAllAssistants: false }, identity },
        ctx
      )
    ).toEqual({ ok: true, receipt: { visitorMxid: BINH, blockAllAssistants: false } })
    expect(
      await handleAssistantReachRequest({ kind: 'assistant-reach', op: 'list-blocks', assistantId: AGENT, identity }, ctx)
    ).toEqual({
      ok: true,
      blocks: [
        {
          visitorMxid: BINH,
          visitorPrincipal: VISITOR_PRINCIPAL,
          blockAllAssistants: false,
          blockedAt: '2026-12-14T01:00:00Z'
        }
      ]
    })
    expect(
      await handleAssistantReachRequest(
        {
          kind: 'assistant-reach',
          op: 'unblock',
          input: { assistantId: AGENT, visitorMxid: BINH, unblockAllAssistants: true },
          identity
        },
        ctx
      )
    ).toEqual({
      ok: true,
      receipt: { blocked: false, unblocked: true, visitorMxid: BINH, blockedAllAssistants: false, clearedRows: 1 }
    })
  })

  it('refuses stray keys, unknown ops, self-blocks/self-unblocks and another account, without calling out', async () => {
    const ctx = context()

    const invalid = [
      { kind: 'assistant-reach', op: 'read', assistantId: AGENT, token: 'x' },
      { kind: 'assistant-reach', op: 'list-blocks', assistantId: AGENT, extra: true },
      { kind: 'assistant-reach', op: 'delete-blocks', input: {} },
      { kind: 'assistant-reach', op: 'unblock', input: {} },
      {
        kind: 'assistant-reach',
        op: 'unblock',
        input: { assistantId: AGENT, visitorMxid: BINH, unblockAllAssistants: true, extra: 1 },
        identity
      },
      { kind: 'assistant-reach', op: 'unblock', input: { assistantId: AGENT, visitorMxid: OWNER }, identity },
      { kind: 'assistant-reach', op: 'block', input: { assistantId: AGENT, visitorMxid: OWNER, blockAllAssistants: false }, identity },
      { kind: 'assistant-reach', op: 'update', input: { assistantId: AGENT, expectedRevision: 1, audienceMode: 'only_me', contactsReach: true } }
    ]

    for (const request of invalid) {
      expect(await handleAssistantReachRequest(request, ctx)).toEqual({ ok: false, code: 'invalid' })
    }

    expect(
      await handleAssistantReachRequest(
        { kind: 'assistant-reach', op: 'read', assistantId: AGENT, identity: { userId: '@other:test', deviceId: 'DEV' } },
        ctx
      )
    ).toEqual({ ok: false, code: 'authentication' })
    expect(ctx.read).not.toHaveBeenCalled()
    expect(ctx.block).not.toHaveBeenCalled()
    expect(ctx.update).not.toHaveBeenCalled()
    expect(ctx.listBlocks).not.toHaveBeenCalled()
    expect(ctx.unblock).not.toHaveBeenCalled()
  })

  it('starts a contact assistant chat through a closed envelope, never for oneself or another account', async () => {
    const ctx = context()

    expect(
      await handleAssistantReachRequest(
        { kind: 'assistant-reach', op: 'start-contact-assistant', input: { ownerMxid: BINH }, identity },
        ctx
      )
    ).toEqual({ ok: true, start: { room: START_ROOM, state: 'active', reused: false } })
    expect(ctx.startContactAssistant).toHaveBeenCalledWith({ ownerMxid: BINH }, identity)

    expect(
      await handleAssistantReachRequest(
        { kind: 'assistant-reach', op: 'start-contact-assistant', input: { ownerMxid: OWNER }, identity },
        ctx
      )
    ).toEqual({ ok: false, code: 'invalid' })
    expect(
      await handleAssistantReachRequest(
        {
          kind: 'assistant-reach',
          op: 'start-contact-assistant',
          input: { ownerMxid: BINH },
          identity: { userId: '@other:test', deviceId: 'DEV' }
        },
        ctx
      )
    ).toEqual({ ok: false, code: 'authentication' })
    expect(ctx.startContactAssistant).toHaveBeenCalledTimes(1)

    expect(
      await handleAssistantReachRequest(
        { kind: 'assistant-reach', op: 'start-contact-assistant', input: { ownerMxid: BINH }, identity },
        context({ startContactAssistant: vi.fn(async () => Promise.reject(new AssistantReachError('rate_limited', 60))) })
      )
    ).toEqual({ ok: false, code: 'rate_limited', retryAfterSeconds: 60 })
    expect(
      await handleAssistantReachRequest(
        { kind: 'assistant-reach', op: 'start-contact-assistant', input: { ownerMxid: BINH }, identity },
        context({ startContactAssistant: vi.fn(async () => Promise.reject(new AssistantReachError('denied'))) })
      )
    ).toEqual({ ok: false, code: 'denied' })
  })

  it('answers unavailable while closing, and maps native errors', async () => {
    expect(
      await handleAssistantReachRequest({ kind: 'assistant-reach', op: 'read', assistantId: AGENT }, context({ closing: true }))
    ).toEqual({ ok: false, code: 'unavailable' })
    expect(
      await handleAssistantReachRequest(
        { kind: 'assistant-reach', op: 'read', assistantId: AGENT },
        context({ read: vi.fn(async () => Promise.reject(new AssistantReachError('unsupported'))) })
      )
    ).toEqual({ ok: false, code: 'unsupported' })
    expect(
      await handleAssistantReachRequest(
        { kind: 'assistant-reach', op: 'update', input: { assistantId: AGENT, expectedRevision: 4, audienceMode: 'friends', contactsReach: true } },
        context({ update: vi.fn(async () => Promise.reject(new AssistantReachError('budget_below_allocated', undefined, 250_000))) })
      )
    ).toEqual({ ok: false, code: 'budget_below_allocated', allocatedMicroUsd: 250_000 })
    expect(
      await handleAssistantReachRequest(
        { kind: 'assistant-reach', op: 'read', assistantId: AGENT },
        context({ read: vi.fn(async () => Promise.reject(new AssistantReachError('cancelled'))) })
      )
    ).toEqual({ ok: false, code: 'unavailable' })
  })
})
