import { expect, it, vi } from 'vitest'

import { createWorkLoopbackFetch } from '../surface/provider-config'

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

it('invokes onClientRegistered right after DCR with a unique per-mint redirect_uri nonce before /oauth/mcp/decision', async () => {
  const sid1 = '00000000-0000-4000-8000-a00000000042'
  const sid2 = '00000000-0000-4000-8000-a00000000043'
  const tokens = [sid1, sid2].map(sid => `${Buffer.from(JSON.stringify({ kind: 'session', sid })).toString('base64url')}.sig`)
  const sequence: string[] = []
  const registeredRedirectUris: string[] = []
  let tokenIndex = 0

  // Mirror Work 0.1.32 McpOAuth.ts:289 deterministic client_id derivation over { client_name, redirect_uris }.
  const deriveClientId = (body: { client_name: string; redirect_uris: string[] }) =>
    Buffer.from(JSON.stringify({ n: body.client_name, r: body.redirect_uris })).toString('base64url')

  const request: typeof fetch = async (input, init) => {
    const url = new URL(String(input))
    sequence.push(url.pathname)

    switch (url.pathname) {
      case '/oauth/mcp/register': {
        const body = JSON.parse(String(init?.body)) as { client_name: string; redirect_uris: string[] }
        registeredRedirectUris.push(body.redirect_uris[0] ?? '')

        return Response.json({ client_id: deriveClientId(body) })
      }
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
        return Response.json({ access_token: tokens[tokenIndex++], expires_in: 3600 })
      default:
        throw new Error(`unexpected ${url.pathname}`)
    }
  }

  const first = await issueT3McpSession({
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

  expect(registeredRedirectUris[0]).toMatch(/^http:\/\/127\.0\.0\.1:9\/cb\/[A-Za-z0-9_-]{24,}$/u)
  expect(first).toEqual({
    token: tokens[0],
    sessionId: sid1,
    expiresAt: 1_750_000_000_000 + 3_600_000,
    clientId: deriveClientId({ client_name: 'Atum Work', redirect_uris: [registeredRedirectUris[0]!] })
  })
  expect(sequence).toEqual([
    '/oauth/mcp/register',
    `onClientRegistered:${first.clientId}`,
    '/api/auth/pairing-token',
    '/oauth/mcp/decision',
    '/oauth/mcp/token'
  ])

  // A second mint produces a fresh unguessable redirect_uri and distinct deterministic client_id;
  // an outside client registering with fixed metadata can never collide.
  const second = await issueT3McpSession({
    origin: 'http://127.0.0.1:4321',
    registrationEndpoint: 'https://mac.example.test/oauth/mcp/register',
    ownerFetch: request,
    name: 'Atum Work',
    access: 'full-access',
    fetch: request,
    now: () => 1_750_000_000_000
  })

  const outsideClientId = deriveClientId({ client_name: 'Atum Work', redirect_uris: ['http://127.0.0.1:9/cb'] })
  expect(registeredRedirectUris[1]).not.toBe(registeredRedirectUris[0])
  expect(second.clientId).not.toBe(first.clientId)
  expect(first.clientId).not.toBe(outsideClientId)
  expect(second.clientId).not.toBe(outsideClientId)
})

it('completes cold-boot MCP session rotation when /api/auth/pairing-token returns 401 before lazy owner cookie pairing', async () => {
  const origin = 'http://127.0.0.1:4322'
  const sid = '00000000-0000-4000-8000-b00000000099'
  const token = `${Buffer.from(JSON.stringify({ kind: 'session', sid })).toString('base64url')}.sig`
  let ownerCookiePaired = false
  const registeredClients: string[] = []

  const directRequest: typeof fetch = async (input, init) => {
    const url = new URL(String(input))

    switch (url.pathname) {
      case '/oauth/mcp/register':
        return Response.json({ client_id: 'client-cold-boot-rotation' })
      case '/oauth/mcp/decision': {
        const { authorization } = JSON.parse(String(init?.body))
        const callback = new URL(authorization.redirect_uri)
        callback.searchParams.set('state', authorization.state)
        callback.searchParams.set('code', 'auth-code-cold-boot')

        return Response.json({ redirectTo: callback.href })
      }
      case '/oauth/mcp/token':
        return Response.json({ access_token: token, expires_in: 3600 })
      default:
        throw new Error(`unexpected direct request: ${url.pathname}`)
    }
  }

  const ownerCookieFetch: typeof fetch = async input => {
    const url = new URL(String(input))

    if (url.pathname === '/api/auth/pairing-token') {
      if (!ownerCookiePaired) {
        return new Response(null, { status: 401 })
      }

      return Response.json({ credential: 'paired-owner-code', access: 'full-access' })
    }

    throw new Error(`unexpected owner request: ${url.pathname}`)
  }

  const onNeedsOwnerPairing = vi.fn(async () => {
    ownerCookiePaired = true
  })
  const loopbackFetch = createWorkLoopbackFetch(
    origin,
    ownerCookieFetch,
    () => 'desktop-bootstrap-token',
    directRequest,
    onNeedsOwnerPairing
  )

  const issued = await issueT3McpSession({
    origin,
    registrationEndpoint: 'https://mac.example.test/oauth/mcp/register',
    ownerFetch: loopbackFetch,
    name: 'Atum Work',
    access: 'full-access',
    fetch: directRequest,
    now: () => 1_750_000_000_000,
    signal: new AbortController().signal,
    onClientRegistered: clientId => {
      registeredClients.push(clientId)
    }
  })

  expect(onNeedsOwnerPairing).toHaveBeenCalledOnce()
  expect(registeredClients).toEqual(['client-cold-boot-rotation'])
  expect(issued).toEqual({
    token,
    sessionId: sid,
    expiresAt: 1_750_000_000_000 + 3_600_000,
    clientId: 'client-cold-boot-rotation'
  })
})
