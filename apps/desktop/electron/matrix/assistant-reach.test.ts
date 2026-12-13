import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  ASSISTANT_REACH_DEFAULT_CONTACT_MONTHLY_MICRO_USD,
  ASSISTANT_REACH_DEFAULT_MONTHLY_BUDGET_MICRO_USD,
  decodeAssistantReachPolicy,
  formatAssistantReachMicroUsd,
  parseAssistantReachBlockInput,
  parseAssistantReachDollars,
  parseAssistantReachUpdateInput
} from '../../shared/matrix-assistant-reach'

import {
  AssistantReachError,
  requestAssistantContactBlock,
  requestAssistantReachRead,
  requestAssistantReachUpdate
} from './assistant-reach'
import { handleAssistantReachRequest } from './main-assistant-reach'

// Platform #1220 (Contacts W2, 0643) wire, matched 1:1: GET/PUT …/agents/:id/access-policy and
// POST …/agents/:id/contacts/block. Bearer only; Shell strips the reach keys while its switch is off.

const RESOURCE = 'https://api.test/api/matrix/v1'
const GRANT = { accessToken: 'mas-human-bearer-token' }
const AGENT = '0b6f5c9b-1c2d-4e5f-8a9b-0c1d2e3f4a5b'
const OWNER = '@owner:test'
const BINH = '@binh:test'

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
  })

  it('refuses stray keys, unknown ops, self-blocks and another account, without calling out', async () => {
    const ctx = context()

    const invalid = [
      { kind: 'assistant-reach', op: 'read', assistantId: AGENT, token: 'x' },
      { kind: 'assistant-reach', op: 'unblock', input: {} },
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
