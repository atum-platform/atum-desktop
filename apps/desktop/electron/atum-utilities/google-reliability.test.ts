import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { EncryptedStore } from '../encrypted-store'

import { desktopGmailApi, googleRead, ONE_CONSENT_SCOPES, refreshGoogle } from './google'
import { executeGoogleWrite, parseUtilityWrite } from './google-actions'

import { AtumUtilities, type UtilityAccount } from './index'

const cleanups: (() => void)[] = []

afterEach(() => {
  vi.useRealTimers()

  for (const cleanup of cleanups.splice(0).reverse()) {
    cleanup()
  }
})

const b64 = (value: string) => Buffer.from(value).toString('base64url')

function idToken(email: string) {
  const part = (value: unknown) => b64(JSON.stringify(value))

  return `${part({ alg: 'RS256' })}.${part({ email, email_verified: true })}.sig`
}

function memorySafeStorage() {
  return {
    isEncryptionAvailable: () => true,
    encryptString: (value: string) => Buffer.from(value, 'utf8').reverse(),
    decryptString: (value: Buffer) => Buffer.from(value).reverse().toString('utf8')
  }
}

describe('Google reliability hardening (retries, concurrency, token cache, 401 recovery)', () => {
  it('retries transient 429/5xx on idempotent GET reads respecting Retry-After, and never retries mutating writes', async () => {
    let getCalls = 0

    const getFetch = vi.fn(async () => {
      getCalls += 1

      if (getCalls === 1) {
        return new Response('rate limited', { status: 429, headers: { 'Retry-After': '0' } })
      }

      if (getCalls === 2) {
        return new Response('temporary outage', { status: 503 })
      }

      return Response.json({ items: [{ id: 'ev-1', summary: 'Standup', start: { dateTime: '2026-10-04T09:00:00Z' }, end: { dateTime: '2026-10-04T09:30:00Z' } }] })
    }) as unknown as typeof fetch

    const agenda = await googleRead(getFetch, 'token', 'calendar', {
      action: 'events',
      start: '2026-10-04T00:00:00Z',
      end: '2026-10-05T00:00:00Z'
    })

    expect(getCalls).toBe(3)
    expect(agenda.events).toHaveLength(1)

    // Gmail API retries GET 403 userRateLimitExceeded and 503, but NEVER retries POST/PUT writes.
    let gmailGetCalls = 0
    let gmailPostCalls = 0

    const gmailFetch = vi.fn(async (_url: string, init?: RequestInit) => {
      if (!init?.method || init.method === 'GET') {
        gmailGetCalls += 1

        if (gmailGetCalls === 1) {
          return Response.json({ error: { errors: [{ reason: 'userRateLimitExceeded' }] } }, { status: 403, headers: { 'Retry-After': '0' } })
        }

        return Response.json({ labels: [] })
      }

      gmailPostCalls += 1

      return new Response('server error', { status: 503 })
    }) as unknown as typeof fetch

    const api = desktopGmailApi(gmailFetch, 'token')
    await expect(api.json('labels')).resolves.toEqual({ labels: [] })
    expect(gmailGetCalls).toBe(2)

    await expect(api.json('threads/t1/modify', { method: 'POST', body: { removeLabelIds: ['INBOX'] } }))
      .rejects.toMatchObject({ code: 'network' })
    expect(gmailPostCalls).toBe(1)

    // Mutating write executeGoogleWrite NEVER retries HTTP 503.
    const writeFetch = vi.fn(async () => new Response('down', { status: 503 })) as unknown as typeof fetch
    const action = parseUtilityWrite({
      action: 'send-email',
      operationId: '00000000-0000-4000-8000-1111111111aa',
      sourceId: 's:mail',
      to: ['info@example.test'],
      subject: 'Hello',
      body: 'Body'
    })

    await expect(executeGoogleWrite(writeFetch, 'token', 'hello@example.test', 'primary', action))
      .rejects.toMatchObject({ code: 'outcome_unknown' })
    expect(writeFetch).toHaveBeenCalledTimes(1)

    // POST /token refresh NEVER retries 503 and maps invalid_grant directly to reconnect.
    const token503 = vi.fn(async () => new Response('down', { status: 503 })) as unknown as typeof fetch
    await expect(refreshGoogle(token503, { clientId: 'c.apps.googleusercontent.com', refreshToken: 'r', label: 'hello@example.test' }))
      .rejects.toMatchObject({ code: 'network' })
    expect(token503).toHaveBeenCalledTimes(1)

    const tokenRevoked = vi.fn(async () => Response.json({ error: 'invalid_grant' }, { status: 400 })) as unknown as typeof fetch
    await expect(refreshGoogle(tokenRevoked, { clientId: 'c.apps.googleusercontent.com', refreshToken: 'r', label: 'hello@example.test' }))
      .rejects.toMatchObject({ code: 'reconnect' })
  })

  it('bounds inbox metadata N+1 fan-out to 5 concurrent requests while preserving message order', async () => {
    const ids = Array.from({ length: 15 }, (_, index) => `msg-${index}`)
    let inFlight = 0
    let maxInFlight = 0

    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input))

      if (url.pathname.endsWith('/messages')) {
        return Response.json({ messages: ids.map(id => ({ id })) })
      }

      const id = url.pathname.split('/').at(-1)!
      inFlight += 1
      maxInFlight = Math.max(maxInFlight, inFlight)
      await new Promise(resolve => setTimeout(resolve, 10))
      inFlight -= 1

      return Response.json({
        id,
        threadId: `t-${id}`,
        snippet: `snippet-${id}`,
        payload: { headers: [{ name: 'Subject', value: `Subject ${id}` }] }
      })
    }) as unknown as typeof fetch

    const result = await googleRead(fetchImpl, 'token', 'email', { action: 'inbox', query: 'in:inbox' })

    expect(maxInFlight).toBeLessThanOrEqual(5)
    expect(maxInFlight).toBeGreaterThan(1)
    expect(result.messages.map((item: { id: string }) => item.id)).toEqual(ids)
  })

  it('coalesces concurrent refreshes, evicts cached token on 401 with single GET retry, isolates broken secondary calendars, and transitions invalid_grant to reconnect', async () => {
    const root = mkdtempSync(join(tmpdir(), 'atum-google-reliability-'))
    cleanups.push(() => rmSync(root, { recursive: true, force: true }))
    const account: UtilityAccount = { accountId: 'account-r', generation: 1, root }
    const owner = 'hello@example.test'

    let refreshCount = 0
    let currentValidToken = 'access-1'
    let failRefreshInvalidGrant = false
    let secondaryBroken = false

    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input))
      const params = new URLSearchParams(String(init?.body ?? ''))

      if (url.pathname === '/token') {
        if (params.get('grant_type') === 'refresh_token') {
          refreshCount += 1
          await new Promise(resolve => setTimeout(resolve, 15))

          if (failRefreshInvalidGrant) {
            return Response.json({ error: 'invalid_grant' }, { status: 400 })
          }

          return Response.json({ access_token: currentValidToken, expires_in: 3600 })
        }

        return Response.json({
          access_token: 'initial-access',
          refresh_token: 'refresh-1',
          id_token: idToken(owner),
          scope: ONE_CONSENT_SCOPES.join(' ')
        })
      }

      if (url.pathname.endsWith('/profile')) {
        return Response.json({ emailAddress: owner })
      }

      if (url.pathname.includes('/calendarList')) {
        return Response.json({
          items: [
            { id: 'primary-cal', summary: 'Primary', primary: true, accessRole: 'owner' },
            { id: 'secondary-cal', summary: 'Holidays', primary: false, accessRole: 'reader' }
          ]
        })
      }

      if (url.pathname.startsWith('/drive/')) {
        return Response.json({ user: { emailAddress: owner }, files: [] })
      }

      const auth = new Headers(init?.headers).get('authorization')

      if (url.pathname.includes('/events')) {
        if (auth !== `Bearer ${currentValidToken}` && auth !== 'Bearer initial-access') {
          return new Response('', { status: 401 })
        }

        if (secondaryBroken && url.pathname.includes('secondary-cal')) {
          return new Response('', { status: 404 })
        }

        return Response.json({
          items: [{ id: url.pathname.includes('primary-cal') ? 'ev-primary' : 'ev-secondary', summary: 'Meeting', start: { dateTime: '2026-10-04T09:00:00Z' }, end: { dateTime: '2026-10-04T10:00:00Z' } }]
        })
      }

      return Response.json({}, { status: 404 })
    }) as unknown as typeof fetch

    const manager = new AtumUtilities({
      account: () => account,
      apple: { available: { calendar: false }, calendar: vi.fn(async () => ({ calendars: [] })) },
      google: { clientId: 'example.apps.googleusercontent.com' },
      fetchImpl,
      openExternal: vi.fn(async (value: string) => {
        const url = new URL(value)
        await fetch(`${url.searchParams.get('redirect_uri')}?state=${url.searchParams.get('state')}&code=code`)
      }),
      safeStorage: memorySafeStorage()
    })

    const connected = await manager.connect({ provider: 'google', service: 'google' })
    const calendars = connected.status!.sources.filter(source => source.kind === 'calendar')
    await manager.setEnabled(calendars.map(cal => ({ id: cal.id, enabled: true })))
    refreshCount = 0

    // Concurrent reads coalesce onto ONE /token refresh.
    const range = { kind: 'calendar', action: 'events', start: '2026-10-04T00:00:00Z', end: '2026-10-05T00:00:00Z' }
    const controller = new AbortController()
    const cancelled = manager.read(account.accountId, account.generation, range, controller.signal)
    const [first, second] = await Promise.all([
      manager.read(account.accountId, account.generation, range) as Promise<any>,
      manager.read(account.accountId, account.generation, range) as Promise<any>,
      (async () => {
        controller.abort()
        await expect(cancelled).rejects.toMatchObject({ code: 'cancelled' })
      })()
    ])

    expect(refreshCount).toBe(1)
    expect(first.results).toHaveLength(2)
    expect(second.results).toHaveLength(2)

    // Subsequent read hits the warm cache with 0 extra refreshes.
    await manager.read(account.accountId, account.generation, range)
    expect(refreshCount).toBe(1)

    // Per-calendar isolation: broken 404 secondary calendar never blanks the primary calendar's agenda.
    secondaryBroken = true
    const isolated = await manager.read(account.accountId, account.generation, range) as any
    expect(isolated.partial).toBe(true)
    expect(isolated.results.map((r: any) => r.label)).toEqual(['Primary'])
    expect(isolated.failures).toMatchObject([{ label: 'Holidays', error: 'network' }])
    secondaryBroken = false

    // Token revocation on Google side: cached token returns 401 -> evict + single forced refresh + retry succeeds!
    currentValidToken = 'access-2'
    const recovered = await manager.read(account.accountId, account.generation, range) as any
    expect(refreshCount).toBe(2)
    expect(recovered.partial).toBe(false)
    expect(recovered.results).toHaveLength(2)

    // Refresh token revoked (invalid_grant): 401 evicts cache, refresh throws reconnect, source transitions to reconnect!
    currentValidToken = 'access-3'
    failRefreshInvalidGrant = true
    const revoked = await manager.read(account.accountId, account.generation, range) as any
    expect(revoked.partial).toBe(true)
    expect(revoked.failures.every((item: any) => item.error === 'reconnect')).toBe(true)
    expect(manager.savedStatus().sources.filter(source => source.kind === 'calendar').every(source => source.state === 'reconnect')).toBe(true)
  })

  it('allows legacy credentials without recorded scopes on write and marks source reconnect on write 401', async () => {
    const root = mkdtempSync(join(tmpdir(), 'atum-legacy-write-'))
    cleanups.push(() => rmSync(root, { recursive: true, force: true }))
    const account: UtilityAccount = { accountId: 'account-l', generation: 1, root }
    const safeStorage = memorySafeStorage()
    const store = new EncryptedStore(join(root, 'utilities.credentials.json'), safeStorage)

    // Legacy v3 credential where `scopes` was omitted (pre-scope-recording save).
    store.setItem('connections', JSON.stringify({
      version: 3,
      accounts: [{
        accountKey: 'g:legacy',
        credentials: { 'email-calendar': { clientId: 'c.apps.googleusercontent.com', refreshToken: 'r-legacy', label: 'hello@example.test' } }
      }],
      sources: [{
        id: 's:mail-legacy', kind: 'email', provider: 'google', accountKey: 'g:legacy',
        label: 'hello@example.test', state: 'connected', enabled: true, writable: true
      }],
      appleConnected: false,
      workspaceProtected: true
    }))

    const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input))

      if (url.pathname === '/token') {
        return Response.json({ access_token: 'legacy-token', expires_in: 3600 })
      }

      if (url.pathname.includes('/messages/send')) {
        return new Response('', { status: 401 })
      }

      return Response.json({})
    }) as unknown as typeof fetch

    const manager = new AtumUtilities({
      account: () => account,
      apple: { available: { calendar: false }, calendar: vi.fn(async () => ({ calendars: [] })) },
      google: { clientId: 'c.apps.googleusercontent.com' },
      fetchImpl,
      openExternal: vi.fn(),
      confirmWrite: vi.fn(async () => true),
      safeStorage
    })

    const send = () => manager.write(account.accountId, account.generation, {
      action: 'send-email',
      operationId: '00000000-0000-4000-8000-2222222222bb',
      sourceId: 's:mail-legacy',
      to: ['info@example.test'],
      subject: 'Legacy check',
      body: 'Hello'
    })
    const original = store.getItem('connections')!
    const saved = JSON.parse(original)
    saved.sources[0].writable = false
    store.setItem('connections', JSON.stringify(saved))
    await expect(send()).rejects.toMatchObject({ code: 'denied' })
    saved.sources[0].writable = true

    for (const scopes of [[], null, 'https://www.googleapis.com/auth/gmail.send']) {
      saved.accounts[0].credentials['email-calendar'].scopes = scopes
      store.setItem('connections', JSON.stringify(saved))
      await expect(send()).rejects.toMatchObject({ code: 'reconnect' })
    }

    expect(fetchImpl).not.toHaveBeenCalled()
    store.setItem('connections', original)
    await expect(send()).rejects.toMatchObject({ code: 'reconnect' })

    // Reached the send endpoint (legacy scopes defaulted properly) and honestly transitioned state to reconnect.
    expect(vi.mocked(fetchImpl).mock.calls.some(([url]) => String(url).includes('/messages/send'))).toBe(true)
    expect(manager.savedStatus().sources[0]?.state).toBe('reconnect')
  })
})
