import type { IpcMainInvokeEvent, WebContents } from 'electron'
import { describe, expect, it, vi } from 'vitest'

import type { CompanyOnboardingStatusView } from '../../shared/matrix-company-onboarding'

import {
  buildCompanyOnboardingUrl,
  getCompanyOnboardingStatus,
  handleCompanyOnboardingGet,
  handleCompanyOnboardingRetry,
  retryCompanyOnboarding
} from './company-onboarding'

const RESOURCE = 'https://api.atum.test/api/matrix/v1'
const COMPANY_ID = '77000000-0000-4000-8000-00000000a004'
const OTHER_COMPANY_ID = '77000000-0000-4000-8000-00000000a099'
const REQUEST_ID = '77000000-0000-4000-8000-00000000a011'
const UI_URL = 'atum-matrix://ui/index.html'
const IDENTITY = { userId: '@owner:s4.test', deviceId: 'DEV1' } as const

function statusView(overrides: Partial<CompanyOnboardingStatusView> = {}): CompanyOnboardingStatusView {
  return {
    schemaVersion: 1,
    companyId: COMPANY_ID,
    eligible: true,
    held: false,
    isOwner: true,
    convergenceState: 'preparing',
    intentState: 'pending',
    adoptionState: 'unplanned',
    dmState: 'uncreated',
    roomId: null,
    agentUserId: '@cos_acme:s4.test',
    agentDisplayName: 'Evelyn',
    greetingState: 'pending',
    firstRunCompleted: false,
    canRetry: false,
    setupHints: {
      memberCount: 1,
      needsInvites: true,
      baseMacReady: false,
      funded: false
    },
    ...overrides
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  })
}

function makeIpcEvent(sender: WebContents): IpcMainInvokeEvent {
  return {
    sender,
    senderFrame: (sender as unknown as { mainFrame: unknown }).mainFrame
  } as unknown as IpcMainInvokeEvent
}

describe('electron/matrix/company-onboarding HTTP client', () => {
  it('builds canonical onboarding URLs and rejects invalid resource or companyId', () => {
    expect(buildCompanyOnboardingUrl(RESOURCE, COMPANY_ID)).toBe(
      `https://api.atum.test/api/matrix/v1/companies/${COMPANY_ID}/onboarding`
    )
    expect(buildCompanyOnboardingUrl('http://127.0.0.1:3000/api/matrix/v1/', COMPANY_ID)).toBe(
      `http://127.0.0.1:3000/api/matrix/v1/companies/${COMPANY_ID}/onboarding`
    )
    expect(buildCompanyOnboardingUrl('http://evil.example/api/matrix/v1', COMPANY_ID)).toBeNull()
    expect(buildCompanyOnboardingUrl(`${RESOURCE}?foo=bar`, COMPANY_ID)).toBeNull()
    expect(buildCompanyOnboardingUrl(RESOURCE, 'not-a-uuid')).toBeNull()
  })

  it('sends GET /onboarding and validates strict closed-key response', async () => {
    const view = statusView({ convergenceState: 'ready', roomId: '!cos:s4.test', firstRunCompleted: true })
    const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      expect(String(input)).toBe(`${RESOURCE}/companies/${COMPANY_ID}/onboarding`)
      expect(init?.method).toBe('GET')
      expect(init?.credentials).toBe('omit')
      expect(init?.redirect).toBe('error')
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer valid-token')

      return jsonResponse(view, 200)
    })

    const result = await getCompanyOnboardingStatus(RESOURCE, { accessToken: 'valid-token' }, COMPANY_ID, {
      signal: new AbortController().signal,
      fetcher: fetcher as unknown as typeof fetch
    })

    expect(result).toEqual({ ok: true, view })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('sends POST /onboarding with exact retry body { schemaVersion: 1, requestId, action: "retry" }', async () => {
    const view = statusView({ convergenceState: 'preparing', intentState: 'pending' })
    const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      expect(String(input)).toBe(`${RESOURCE}/companies/${COMPANY_ID}/onboarding`)
      expect(init?.method).toBe('POST')
      expect((init?.headers as Record<string, string>)['Content-Type']).toBe('application/json')
      expect(JSON.parse(String(init?.body))).toEqual({
        schemaVersion: 1,
        requestId: REQUEST_ID,
        action: 'retry'
      })

      return jsonResponse(view, 200)
    })

    const result = await retryCompanyOnboarding(
      RESOURCE,
      { accessToken: 'valid-token' },
      { companyId: COMPANY_ID, requestId: REQUEST_ID },
      {
        signal: new AbortController().signal,
        fetcher: fetcher as unknown as typeof fetch
      }
    )

    expect(result).toEqual({ ok: true, view })
  })

  it('maps 404, 403 rollout_held, 403 capability_off, 426, 401, and 503 cleanly', async () => {
    const cases: Array<{ status: number; body: unknown; expected: string }> = [
      { status: 404, body: { schemaVersion: 1, error: { code: 'not_found' } }, expected: 'not_found' },
      { status: 403, body: { error: 'rollout_held' }, expected: 'rollout_held' },
      { status: 403, body: { error: 'capability_off' }, expected: 'capability_off' },
      { status: 426, body: { schemaVersion: 1, error: { code: 'update_required' } }, expected: 'update_required' },
      { status: 401, body: { error: 'unauthenticated' }, expected: 'unauthenticated' },
      { status: 503, body: { schemaVersion: 1, error: { code: 'unavailable' } }, expected: 'unavailable' }
    ]

    for (const testCase of cases) {
      const fetcher = vi.fn(async () => jsonResponse(testCase.body, testCase.status))
      const res = await getCompanyOnboardingStatus(RESOURCE, { accessToken: 'tok' }, COMPANY_ID, {
        signal: new AbortController().signal,
        fetcher: fetcher as unknown as typeof fetch
      })

      expect(res).toEqual({ ok: false, error: testCase.expected, status: testCase.status })
    }

    // Non-JSON 404 (e.g. older server HTML 404) still maps cleanly to not_found.
    const html404 = vi.fn(async () => new Response('Not Found', { status: 404, headers: { 'content-type': 'text/plain' } }))
    const res404 = await getCompanyOnboardingStatus(RESOURCE, { accessToken: 'tok' }, COMPANY_ID, {
      signal: new AbortController().signal,
      fetcher: html404 as unknown as typeof fetch
    })

    expect(res404).toEqual({ ok: false, error: 'not_found', status: 404 })
  })

  it('fails closed on mismatched companyId, extra keys, or bad bearer token', async () => {
    const extraKeyFetch = vi.fn(async () => jsonResponse({ ...statusView(), secret: 'leaked' }, 200))
    const extraRes = await getCompanyOnboardingStatus(RESOURCE, { accessToken: 'tok' }, COMPANY_ID, {
      signal: new AbortController().signal,
      fetcher: extraKeyFetch as unknown as typeof fetch
    })

    expect(extraRes).toEqual({ ok: false, error: 'unavailable' })

    const wrongCompanyFetch = vi.fn(async () => jsonResponse(statusView({ companyId: OTHER_COMPANY_ID }), 200))
    const wrongRes = await getCompanyOnboardingStatus(RESOURCE, { accessToken: 'tok' }, COMPANY_ID, {
      signal: new AbortController().signal,
      fetcher: wrongCompanyFetch as unknown as typeof fetch
    })

    expect(wrongRes).toEqual({ ok: false, error: 'unavailable' })

    const badTokenRes = await getCompanyOnboardingStatus(RESOURCE, { accessToken: 'bad token\n' }, COMPANY_ID, {
      signal: new AbortController().signal,
      fetcher: extraKeyFetch as unknown as typeof fetch
    })

    expect(badTokenRes).toEqual({ ok: false, error: 'unauthenticated' })
  })
})

describe('electron/matrix/company-onboarding IPC handlers', () => {
  it('enforces requireMatrixCaller, closed keys, enabled flag, and identity fence before and after await', async () => {
    const mainFrame = { url: UI_URL, top: null as unknown }
    mainFrame.top = mainFrame
    const ui = { id: 1, mainFrame } as unknown as WebContents
    const otherSender = { id: 2, mainFrame } as unknown as WebContents
    const get = vi.fn(async () => ({ ok: true as const, view: statusView() }))
    const retry = vi.fn(async () => ({ ok: true as const, view: statusView() }))

    // Foreign sender is rejected by requireMatrixCaller.
    await expect(
      handleCompanyOnboardingGet(
        { kind: 'companyOnboardingGet', companyId: COMPANY_ID },
        {
          event: makeIpcEvent(otherSender),
          ui,
          uiUrl: UI_URL,
          enabled: true,
          closing: false,
          available: () => true,
          currentIdentity: () => IDENTITY,
          get
        }
      )
    ).rejects.toThrow()

    // Capability off returns capability_off without calling backend.
    expect(
      await handleCompanyOnboardingGet(
        { kind: 'companyOnboardingGet', companyId: COMPANY_ID },
        {
          event: makeIpcEvent(ui),
          ui,
          uiUrl: UI_URL,
          enabled: false,
          closing: false,
          available: () => true,
          currentIdentity: () => IDENTITY,
          get
        }
      )
    ).toEqual({ ok: false, error: 'capability_off' })

    // Extra keys fail closed as invalid.
    expect(
      await handleCompanyOnboardingRetry(
        { kind: 'companyOnboardingRetry', companyId: COMPANY_ID, requestId: REQUEST_ID, actor: 'forged' },
        {
          event: makeIpcEvent(ui),
          ui,
          uiUrl: UI_URL,
          enabled: true,
          closing: false,
          available: () => true,
          currentIdentity: () => IDENTITY,
          retry
        }
      )
    ).toEqual({ ok: false, error: 'invalid' })

    // Mismatched identity fence is rejected as unauthenticated.
    expect(
      await handleCompanyOnboardingGet(
        { kind: 'companyOnboardingGet', companyId: COMPANY_ID, identity: { userId: '@other:s4.test', deviceId: 'DEV2' } },
        {
          event: makeIpcEvent(ui),
          ui,
          uiUrl: UI_URL,
          enabled: true,
          closing: false,
          available: () => true,
          currentIdentity: () => IDENTITY,
          get
        }
      )
    ).toEqual({ ok: false, error: 'unauthenticated' })

    // Account switch during in-flight request rejects stale reply.
    let current = IDENTITY as { userId: string; deviceId: string }
    const switched = await handleCompanyOnboardingGet(
      { kind: 'companyOnboardingGet', companyId: COMPANY_ID, identity: IDENTITY },
      {
        event: makeIpcEvent(ui),
        ui,
        uiUrl: UI_URL,
        enabled: true,
        closing: false,
        available: () => true,
        currentIdentity: () => current,
        get: async () => {
          current = { userId: '@switched:s4.test', deviceId: 'DEV9' }

          return { ok: true, view: statusView() }
        }
      }
    )

    expect(switched).toEqual({ ok: false, error: 'unavailable' })

    // Happy path get & retry succeed.
    expect(
      await handleCompanyOnboardingGet(
        { kind: 'companyOnboardingGet', companyId: COMPANY_ID, identity: IDENTITY },
        {
          event: makeIpcEvent(ui),
          ui,
          uiUrl: UI_URL,
          enabled: true,
          closing: false,
          available: () => true,
          currentIdentity: () => IDENTITY,
          get
        }
      )
    ).toEqual({ ok: true, view: statusView() })

    expect(
      await handleCompanyOnboardingRetry(
        { kind: 'companyOnboardingRetry', companyId: COMPANY_ID, requestId: REQUEST_ID, identity: IDENTITY },
        {
          event: makeIpcEvent(ui),
          ui,
          uiUrl: UI_URL,
          enabled: true,
          closing: false,
          available: () => true,
          currentIdentity: () => IDENTITY,
          retry
        }
      )
    ).toEqual({ ok: true, view: statusView() })
    expect(retry).toHaveBeenCalledWith({ companyId: COMPANY_ID, requestId: REQUEST_ID }, IDENTITY)
  })
})
