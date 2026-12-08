import { afterEach, expect, it, vi } from 'vitest'

import { ensureConnectMcpUrl } from './connect-endpoint'
import { createWorkLoopbackFetch, probeWorkLoopbackBootstrap, readWorkProviders, withLoopbackTimeout, workOwnerSocketUrl } from './provider-config'

afterEach(() => vi.unstubAllGlobals())

it('allows eight seconds for the owner ticket and forwards cancellation', async () => {
  const timeout = vi.spyOn(AbortSignal, 'timeout')
  const controller = new AbortController()
  const owner = { fetch: vi.fn(async (_url: string, _init: RequestInit) => Response.json({ ticket: 'fixture' })) }

  try {
    const url = await workOwnerSocketUrl('http://127.0.0.1:8137', owner, controller.signal)
    expect(timeout).toHaveBeenCalledExactlyOnceWith(8_000)
    expect(owner.fetch).toHaveBeenCalledExactlyOnceWith('http://127.0.0.1:8137/api/auth/websocket-ticket/rpc',
      { method: 'POST', credentials: 'include', redirect: 'error', signal: expect.any(AbortSignal) })
    expect(url?.href).toBe('ws://127.0.0.1:8137/ws?orchestrationProtocol=2&wsTicket=fixture')
    controller.abort()
    expect(owner.fetch.mock.calls[0][1].signal?.aborted).toBe(true)
  } finally {
    timeout.mockRestore()
  }
})

it('asks Work to re-probe its native providers on the periodic refresh', async () => {
  const providers = [{ driver: 'antigravity', auth: { status: 'authenticated', type: 'oauth-personal' } }]
  const send = vi.fn()

  class Socket extends EventTarget {
    constructor() {
      super()
      queueMicrotask(() => this.dispatchEvent(new Event('open')))
    }

    send(raw: string) {
      send(JSON.parse(raw))
      this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({
        _tag: 'Exit', requestId: '1', exit: { _tag: 'Success', value: { providers } }
      }) }))
    }

    close() {}
  }

  vi.stubGlobal('WebSocket', Socket)
  const owner = { fetch: vi.fn(async () => Response.json({ ticket: 'fixture' })) }

  expect(await readWorkProviders('http://127.0.0.1:8137', owner, true)).toEqual(providers)
  expect(send).toHaveBeenCalledExactlyOnceWith({
    _tag: 'Request', id: '1', tag: 'server.refreshProviders', payload: { workspaceSnapshotsOnDemand: true }, headers: []
  })
})

it('P1-3: falls through from read-only bootstrap link-state {linked:false,linkableHere:false} to paired owner session to complete linking', async () => {
  const origin = 'http://127.0.0.1:8137'
  const connectHost = 'fresh-mac.example.test'
  let linked = false
  let ownerPaired = false

  // Direct loopback bootstrap auth on Work 0.1.31 is strictly read-only:
  // reports `{ linked: false, linkableHere: false }` on a fresh unlinked Work home.
  const directFetch = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input))
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer loopback-hmac-token')

    if (url.pathname === '/api/connect/link-state') {
      return Response.json(
        linked
          ? { linked: true, linkableHere: false, tunnelHostname: connectHost }
          : { linked: false, linkableHere: false }
      )
    }

    return new Response(null, { status: 403 })
  })

  // Cookie-authenticated owner session (paired via onNeedsOwnerPairing) sees `linkableHere: true`
  // and handles link-proof + relay-config mutations.
  const ownerFetch = vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input))
    if (url.pathname === '/api/connect/link-state') {
      expect(ownerPaired).toBe(true)

      return Response.json(
        linked
          ? { linked: true, linkableHere: true, tunnelHostname: connectHost }
          : { linked: false, linkableHere: true }
      )
    }
    if (url.pathname === '/.well-known/t3/environment') {
      return Response.json({ environmentId: 'env-fresh' })
    }
    if (url.pathname === '/api/connect/link-proof') {
      expect(init?.method).toBe('POST')

      return Response.json('signed-proof')
    }
    if (url.pathname === '/api/connect/relay-config') {
      expect(init?.method).toBe('POST')
      linked = true

      return Response.json({ ok: true })
    }

    return new Response(null, { status: 404 })
  })

  const relayFetch = vi.fn<typeof fetch>(async input => {
    const url = new URL(String(input))
    if (url.pathname === '/v1/client/environment-link-challenges') {
      return Response.json({ challenge: 'challenge-1' })
    }
    if (url.pathname === '/v1/client/environment-links') {
      return Response.json({
        ok: true,
        environmentId: 'env-fresh',
        cloudUserId: 'owner-1',
        relayIssuer: 'https://relay.atumplatform.com',
        endpoint: { providerKind: 'cloudflare_tunnel' },
        endpointRuntime: { providerKind: 'cloudflare_tunnel', connectorToken: 'connector-tok' },
        environmentCredential: 'env-cred',
        cloudMintPublicKey: 'mint-pub'
      })
    }

    return new Response(null, { status: 404 })
  })

  const onNeedsOwnerPairing = vi.fn(async () => {
    ownerPaired = true
  })
  const loopbackFetch = createWorkLoopbackFetch(
    origin,
    ownerFetch,
    () => 'loopback-hmac-token',
    directFetch,
    onNeedsOwnerPairing
  )

  const mcpUrl = await ensureConnectMcpUrl({
    origin,
    ownerFetch: loopbackFetch,
    relayFetch,
    assertion: async () => 'relay-assertion',
    current: () => true,
    signal: new AbortController().signal,
    disconnect: vi.fn(async () => undefined),
    canLink: () => true,
    rememberLink: vi.fn()
  })

  expect(onNeedsOwnerPairing).toHaveBeenCalledOnce()
  expect(linked).toBe(true)
  expect(mcpUrl).toBe(`https://${connectHost}/mcp`)

  // Once linked, direct loopback bootstrap handles read-only observation with zero owner fallback.
  ownerFetch.mockClear()
  const probe = await probeWorkLoopbackBootstrap(origin, 'loopback-hmac-token', undefined, directFetch)
  expect(probe).toEqual({ status: 'supported', linkState: { linked: true, linkableHere: false } })
  const stateResp = await loopbackFetch(`${origin}/api/connect/link-state`)
  expect(await stateResp.json()).toEqual({ linked: true, linkableHere: false, tunnelHostname: connectHost })
  expect(ownerFetch).not.toHaveBeenCalled()
})

it('R2 P1-3: gives cookie-backed retry a fresh 5 s deadline after a 5.1 s owner pairing', async () => {
  vi.useFakeTimers()
  try {
    const origin = 'http://127.0.0.1:8138'
    const connectHost = 'slow-pair-mac.example.test'
    let linked = false
    let ownerRetrySignalAborted: boolean | undefined

    const directFetch = vi.fn<typeof fetch>(async input => {
      const url = new URL(String(input))
      if (url.pathname === '/api/connect/link-state') {
        return Response.json(
          linked
            ? { linked: true, linkableHere: false, tunnelHostname: connectHost }
            : { linked: false, linkableHere: false }
        )
      }

      return new Response(null, { status: 403 })
    })

    const ownerFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input))

      if (init?.signal?.aborted) {
        throw init.signal.reason
      }

      if (url.pathname === '/api/connect/link-state') {
        ownerRetrySignalAborted = init?.signal?.aborted ?? false

        return Response.json(
          linked
            ? { linked: true, linkableHere: true, tunnelHostname: connectHost }
            : { linked: false, linkableHere: true }
        )
      }
      if (url.pathname === '/.well-known/t3/environment') {
        return Response.json({ environmentId: 'env-slow-pair' })
      }
      if (url.pathname === '/api/connect/link-proof') {
        return Response.json('signed-proof-slow')
      }
      if (url.pathname === '/api/connect/relay-config') {
        linked = true

        return Response.json({ ok: true })
      }

      return new Response(null, { status: 404 })
    })

    const relayFetch = vi.fn<typeof fetch>(async input => {
      const url = new URL(String(input))
      if (url.pathname === '/v1/client/environment-link-challenges') {
        return Response.json({ challenge: 'challenge-slow' })
      }
      if (url.pathname === '/v1/client/environment-links') {
        return Response.json({
          ok: true,
          environmentId: 'env-slow-pair',
          cloudUserId: 'owner-slow',
          relayIssuer: 'https://relay.atumplatform.com',
          endpoint: { providerKind: 'cloudflare_tunnel' },
          endpointRuntime: { providerKind: 'cloudflare_tunnel', connectorToken: 'connector-tok' },
          environmentCredential: 'env-cred',
          cloudMintPublicKey: 'mint-pub'
        })
      }

      return new Response(null, { status: 404 })
    })

    // Simulate a 5.1 s pairing (outliving the pre-pairing 5 s AbortSignal.timeout).
    const onNeedsOwnerPairing = vi.fn(
      () => new Promise<void>(resolve => { setTimeout(resolve, 5_100) })
    )
    const loopbackFetch = createWorkLoopbackFetch(
      origin,
      ownerFetch,
      () => 'loopback-hmac-token',
      directFetch,
      onNeedsOwnerPairing
    )

    const linking = ensureConnectMcpUrl({
      origin,
      ownerFetch: loopbackFetch,
      relayFetch,
      assertion: async () => 'relay-assertion',
      current: () => true,
      signal: new AbortController().signal,
      disconnect: vi.fn(async () => undefined),
      canLink: () => true,
      rememberLink: vi.fn()
    })

    await vi.advanceTimersByTimeAsync(5_100)
    const mcpUrl = await linking

    expect(onNeedsOwnerPairing).toHaveBeenCalledOnce()
    expect(ownerRetrySignalAborted).toBe(false)
    expect(linked).toBe(true)
    expect(mcpUrl).toBe(`https://${connectHost}/mcp`)
  } finally {
    vi.useRealTimers()
  }
})

it('R3 P1-3: 4.75 s owner pairing followed by a 650 ms cookie-backed request succeeds with a fresh 5 s timeout', async () => {
  vi.useFakeTimers()
  try {
    const origin = 'http://127.0.0.1:8139'
    const connectHost = 'mid-pair-mac.example.test'
    let linked = false

    const directFetch = vi.fn<typeof fetch>(async input => {
      const url = new URL(String(input))
      if (url.pathname === '/api/connect/link-state') {
        return Response.json(
          linked
            ? { linked: true, linkableHere: false, tunnelHostname: connectHost }
            : { linked: false, linkableHere: false }
        )
      }

      return new Response(null, { status: 403 })
    })

    // Cookie-backed link-state takes 650 ms (crossing the 5.0 s mark of the original pre-pairing deadline!).
    const ownerFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input))

      if (url.pathname === '/api/connect/link-state') {
        await new Promise<void>((resolve, reject) => {
          if (init?.signal?.aborted) {return reject(init.signal.reason)}
          const onAbort = () => {
            clearTimeout(timer)
            reject(init?.signal?.reason)
          }
          const timer = setTimeout(() => {
            init?.signal?.removeEventListener('abort', onAbort)
            resolve()
          }, 650)
          init?.signal?.addEventListener('abort', onAbort, { once: true })
        })

        return Response.json(
          linked
            ? { linked: true, linkableHere: true, tunnelHostname: connectHost }
            : { linked: false, linkableHere: true }
        )
      }
      if (url.pathname === '/.well-known/t3/environment') {
        return Response.json({ environmentId: 'env-mid-pair' })
      }
      if (url.pathname === '/api/connect/link-proof') {
        return Response.json('signed-proof-mid')
      }
      if (url.pathname === '/api/connect/relay-config') {
        linked = true

        return Response.json({ ok: true })
      }

      return new Response(null, { status: 404 })
    })

    const relayFetch = vi.fn<typeof fetch>(async input => {
      const url = new URL(String(input))
      if (url.pathname === '/v1/client/environment-link-challenges') {
        return Response.json({ challenge: 'challenge-mid' })
      }
      if (url.pathname === '/v1/client/environment-links') {
        return Response.json({
          ok: true,
          environmentId: 'env-mid-pair',
          cloudUserId: 'owner-mid',
          relayIssuer: 'https://relay.atumplatform.com',
          endpoint: { providerKind: 'cloudflare_tunnel' },
          endpointRuntime: { providerKind: 'cloudflare_tunnel', connectorToken: 'connector-tok' },
          environmentCredential: 'env-cred',
          cloudMintPublicKey: 'mint-pub'
        })
      }

      return new Response(null, { status: 404 })
    })

    // 4.75 s pairing leaves only 250 ms on the original pre-pairing deadline — must NOT abort the 650 ms retry!
    const onNeedsOwnerPairing = vi.fn(
      () => new Promise<void>(resolve => { setTimeout(resolve, 4_750) })
    )
    const loopbackFetch = createWorkLoopbackFetch(
      origin,
      ownerFetch,
      () => 'loopback-hmac-token',
      directFetch,
      onNeedsOwnerPairing
    )

    const linking = ensureConnectMcpUrl({
      origin,
      ownerFetch: loopbackFetch,
      relayFetch,
      assertion: async () => 'relay-assertion',
      current: () => true,
      signal: new AbortController().signal,
      disconnect: vi.fn(async () => undefined),
      canLink: () => true,
      rememberLink: vi.fn()
    })

    await vi.advanceTimersByTimeAsync(4_750)
    await vi.advanceTimersByTimeAsync(650)
    const mcpUrl = await linking

    expect(onNeedsOwnerPairing).toHaveBeenCalledOnce()
    expect(linked).toBe(true)
    expect(mcpUrl).toBe(`https://${connectHost}/mcp`)
  } finally {
    vi.useRealTimers()
  }
})

it('R4 P1-3: composes explicit caller abort with the fresh 5 s post-pairing timeout so aborting during cookie retry aborts immediately', async () => {
  vi.useFakeTimers()
  try {
    const origin = 'http://127.0.0.1:8140'
    let cookieRequestStarted = false
    let cookieRetryAborted = false
    const caller = new AbortController()

    const directFetch = vi.fn<typeof fetch>(async input => {
      const url = new URL(String(input))
      if (url.pathname === '/api/connect/link-state') {
        return Response.json({ linked: false, linkableHere: false })
      }

      return new Response(null, { status: 403 })
    })

    const ownerFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input))

      if (url.pathname === '/api/connect/link-state') {
        cookieRequestStarted = true

        return new Promise<Response>((_resolve, reject) => {
          if (init?.signal?.aborted) {
            cookieRetryAborted = true

            return reject(init.signal.reason)
          }
          init?.signal?.addEventListener('abort', () => {
            cookieRetryAborted = true
            reject(init.signal?.reason)
          }, { once: true })
        })
      }

      return new Response(null, { status: 404 })
    })

    const onNeedsOwnerPairing = vi.fn(
      () => new Promise<void>(resolve => { setTimeout(resolve, 4_750) })
    )
    const loopbackFetch = createWorkLoopbackFetch(
      origin,
      ownerFetch,
      () => 'loopback-hmac-token',
      directFetch,
      onNeedsOwnerPairing
    )

    const linking = ensureConnectMcpUrl({
      origin,
      ownerFetch: loopbackFetch,
      relayFetch: vi.fn(),
      assertion: async () => 'relay-assertion',
      current: () => true,
      signal: caller.signal,
      disconnect: vi.fn(async () => undefined),
      canLink: () => true,
      rememberLink: vi.fn()
    })

    await vi.advanceTimersByTimeAsync(4_750)
    await vi.waitFor(() => expect(cookieRequestStarted).toBe(true))

    const abortError = new Error('caller_cancelled_during_cookie_retry')
    caller.abort(abortError)

    await expect(linking).rejects.toThrow('caller_cancelled_during_cookie_retry')
    expect(cookieRetryAborted).toBe(true)
  } finally {
    vi.useRealTimers()
  }
})

it('lazily pairs the owner cookie once on a cold-boot 401 from POST /api/auth/pairing-token and refreshes the retry deadline', async () => {
  vi.useFakeTimers()
  try {
    const origin = 'http://127.0.0.1:8141'
    let paired = false
    let pairingTokenAttempts = 0

    const ownerFetch = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input))

      if (url.pathname === '/api/auth/pairing-token' && init?.method === 'POST') {
        pairingTokenAttempts += 1

        if (!paired) {
          return new Response(null, { status: 401 })
        }

        // Wait 650 ms on the retried request; the initial pre-pairing 15 s timeout has already elapsed
        // after 14.75 s pairing, so only a refreshed post-pairing deadline can succeed here.
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, 650)
          init.signal?.addEventListener('abort', () => {
            clearTimeout(timer)
            reject(init.signal?.reason)
          }, { once: true })
        })

        return Response.json({ credential: 'fresh-pair-code', access: 'full-access' })
      }

      return new Response(null, { status: 404 })
    })

    const onNeedsOwnerPairing = vi.fn(
      () => new Promise<void>(resolve => {
        setTimeout(() => {
          paired = true
          resolve()
        }, 14_750)
      })
    )

    const loopbackFetch = createWorkLoopbackFetch(
      origin,
      ownerFetch,
      () => 'loopback-hmac-token',
      vi.fn(),
      onNeedsOwnerPairing
    )

    const caller = new AbortController()
    const requestPromise = loopbackFetch(`${origin}/api/auth/pairing-token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ label: 'oauth-owner', access: 'full-access' }),
      credentials: 'include',
      redirect: 'error',
      signal: withLoopbackTimeout(caller.signal, 15_000)
    })

    await vi.advanceTimersByTimeAsync(14_750)
    await vi.advanceTimersByTimeAsync(650)
    const response = await requestPromise

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ credential: 'fresh-pair-code', access: 'full-access' })
    expect(onNeedsOwnerPairing).toHaveBeenCalledOnce()
    expect(pairingTokenAttempts).toBe(2)
  } finally {
    vi.useRealTimers()
  }
})

it('retries same-origin 401 at most once and never pairs on 403 or cross-origin 401', async () => {
  const origin = 'http://127.0.0.1:8142'
  const onNeedsOwnerPairing = vi.fn(async () => undefined)
  const ownerFetch = vi.fn<typeof fetch>(async input => {
    const url = new URL(String(input))

    if (url.pathname === '/api/auth/pairing-token') {
      return new Response(null, { status: 401 })
    }
    if (url.pathname === '/api/forbidden') {
      return new Response(null, { status: 403 })
    }

    return new Response(null, { status: 401 })
  })

  const loopbackFetch = createWorkLoopbackFetch(
    origin,
    ownerFetch,
    () => 'loopback-hmac-token',
    vi.fn(),
    onNeedsOwnerPairing
  )

  const stillUnauthorized = await loopbackFetch(`${origin}/api/auth/pairing-token`, { method: 'POST', body: '{}' })
  expect(stillUnauthorized.status).toBe(401)
  expect(onNeedsOwnerPairing).toHaveBeenCalledOnce()
  expect(ownerFetch).toHaveBeenCalledTimes(2)

  onNeedsOwnerPairing.mockClear()
  ownerFetch.mockClear()

  const forbidden = await loopbackFetch(`${origin}/api/forbidden`, { method: 'POST', body: '{}' })
  expect(forbidden.status).toBe(403)
  expect(onNeedsOwnerPairing).not.toHaveBeenCalled()
  expect(ownerFetch).toHaveBeenCalledOnce()

  const crossOrigin = await loopbackFetch('https://relay.example.test/api/auth/pairing-token', { method: 'POST', body: '{}' })
  expect(crossOrigin.status).toBe(401)
  expect(onNeedsOwnerPairing).not.toHaveBeenCalled()
})

it('aborts cleanly if the caller cancels while waiting on owner pairing after a loopback 401', async () => {
  const origin = 'http://127.0.0.1:8143'
  const caller = new AbortController()
  let finishPairing!: () => void
  const onNeedsOwnerPairing = vi.fn(() => new Promise<void>(resolve => { finishPairing = resolve }))
  const ownerFetch = vi.fn<typeof fetch>(async () => new Response(null, { status: 401 }))

  const loopbackFetch = createWorkLoopbackFetch(
    origin,
    ownerFetch,
    () => 'loopback-hmac-token',
    vi.fn(),
    onNeedsOwnerPairing
  )

  const pending = loopbackFetch(`${origin}/api/auth/pairing-token`, {
    method: 'POST',
    body: '{}',
    signal: withLoopbackTimeout(caller.signal, 15_000)
  })

  await vi.waitFor(() => expect(onNeedsOwnerPairing).toHaveBeenCalledOnce())
  caller.abort(new Error('work_refresh_aborted'))
  finishPairing()

  await expect(pending).rejects.toThrow('work_refresh_aborted')
  expect(ownerFetch).toHaveBeenCalledOnce()
})
