import { expect, it, vi } from 'vitest'

import { issueT3McpSession } from './t3-mcp-session'

it('preserves AbortError when aborted while streaming a pre-token JSON body', async () => {
  const controller = new AbortController()
  const calls: string[] = []
  let registerSignal: AbortSignal | undefined
  let readingJson!: () => void
  const jsonStarted = new Promise<void>(resolve => { readingJson = resolve })

  const mockFetch = vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input)
    calls.push(url)
    registerSignal = init?.signal ?? undefined

    return {
      ok: true,
      json: () => {
        readingJson()

        return new Promise((_resolve, reject) => {
          registerSignal?.addEventListener('abort', () => reject(new TypeError('body stream interrupted')), { once: true })
        })
      }
    } as unknown as Response
  })

  const issuing = issueT3McpSession({
    origin: 'http://127.0.0.1:4321',
    registrationEndpoint: 'https://mac.example.test/oauth/mcp/register',
    ownerFetch: vi.fn<typeof fetch>(),
    name: 'Atum Work',
    access: 'full-access',
    fetch: mockFetch,
    signal: controller.signal
  })

  await jsonStarted
  controller.abort()

  await expect(issuing).rejects.toMatchObject({ name: 'AbortError' })
  expect(calls).toEqual(['https://mac.example.test/oauth/mcp/register'])
  expect(calls.some(url => url.endsWith('/oauth/mcp/token'))).toBe(false)
})

it('invokes onClientRegistered right after DCR and before /oauth/mcp/decision and returns clientId', async () => {
  const sid = '00000000-0000-4000-8000-a00000000042'
  const token = `${Buffer.from(JSON.stringify({ kind: 'session', sid })).toString('base64url')}.sig`
  const sequence: string[] = []

  const request: typeof fetch = async (input, init) => {
    const url = new URL(String(input))
    sequence.push(url.pathname)

    switch (url.pathname) {
      case '/oauth/mcp/register':
        return Response.json({ client_id: 'registered-client-42' })
      case '/api/auth/pairing-token':
        return Response.json({ credential: 'pair-code', access: 'full-access' })
      case '/oauth/mcp/decision': {
        const { authorization } = JSON.parse(String(init?.body))
        const callback = new URL(authorization.redirect_uri)
        callback.searchParams.set('state', authorization.state)
        callback.searchParams.set('code', 'auth-code-42')

        return Response.json({ redirectTo: callback.href })
      }
      case '/oauth/mcp/token':
        return Response.json({ access_token: token, expires_in: 3600 })
      default:
        throw new Error(`unexpected ${url.pathname}`)
    }
  }

  const result = await issueT3McpSession({
    origin: 'http://127.0.0.1:4321',
    registrationEndpoint: 'https://mac.example.test/oauth/mcp/register',
    ownerFetch: request,
    name: 'Atum Work',
    access: 'full-access',
    fetch: request,
    now: () => 1_750_000_000_000,
    onClientRegistered: clientId => {
      sequence.push(`onClientRegistered:${clientId}`)
    }
  })

  expect(result).toEqual({
    token,
    sessionId: sid,
    expiresAt: 1_750_000_000_000 + 3_600_000,
    clientId: 'registered-client-42'
  })
  expect(sequence).toEqual([
    '/oauth/mcp/register',
    'onClientRegistered:registered-client-42',
    '/api/auth/pairing-token',
    '/oauth/mcp/decision',
    '/oauth/mcp/token'
  ])
})
