import { createHash } from 'node:crypto'
import { lstatSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, it, vi } from 'vitest'

import { FORWARD_GRANT_ROTATION_GRACE_MS, ForwardGrantsStore } from './forward-grants'
import { WORK_T3_MCP_PROBE_TIMEOUT_MS, WORK_T3_MCP_SET_TIMEOUT_MS, WorkT3McpPublication } from './t3-mcp'
import { memorySecretStore } from './t3-mcp-session'

vi.mock('node:timers/promises', () => ({
  // Run the imported promise timer on Vitest's clock and keep cancellation tied to the real signal.
  setTimeout: (ms: number, _value: undefined, { signal }: { signal?: AbortSignal } = {}) => new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {return reject(signal.reason)}

    const cancel = () => {
      clearTimeout(timer)
      reject(signal?.reason)
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', cancel)
      resolve()
    }, ms)
    signal?.addEventListener('abort', cancel, { once: true })
  })
}))

const DAY = 86_400_000
const LOCAL = 'http://127.0.0.1:4321'
const CONNECT = 'https://mac.example.test'
const RELAY = 'https://relay.atumplatform.com'
const START = 1_750_000_000_000
const sessionId = (n: number) => `00000000-0000-4000-8000-a${n.toString(16).padStart(11, '0')}`
const bearer = (n: number) => `${Buffer.from(JSON.stringify({ kind: 'session', sid: sessionId(n) })).toString('base64url')}.signature`

function fixture() {
  const state = {
    missingHostname: false, managedTunnelActive: true, linkRevoked: false,
    connectOrigin: CONNECT, linked: true, linkableHere: false, relayUnavailable: false, linkResponseLost: false,
    badState: false, approvalDenied: false, registrationOrigin: undefined as string | undefined, probeUnavailable: false,
    metadataFailures: [] as number[], probeFailures: [] as number[],
    rejectedCredentials: new Set<string>()
  }
  const sessions = new Map<string, string>()
  const records: Array<{ url: string; init?: RequestInit }> = []
  let minted = 0
  let now = START
  const auth = {
    sessionIds: vi.fn(async (label?: string) => [...sessions.keys()].filter(id => !label || label === sessions.get(id))),
    revokeSession: vi.fn(async (id: string) => { sessions.delete(id) })
  }
  const request: typeof fetch = async (input, init) => {
    const url = new URL(String(input))
    records.push({ url: url.href, init })

    if (![LOCAL, state.connectOrigin, RELAY].includes(url.origin)) {throw new Error('unexpected fixture origin')}

    switch (url.pathname) {
      case '/mcp': {
        const authorization = new Headers(init?.headers).get('authorization') ?? ''

        if (state.rejectedCredentials.has(authorization.replace(/^Bearer /u, ''))) {
          return Response.json({ error: 'invalid_mcp_credential' }, {
            status: 401, headers: { 'www-authenticate': 'Bearer error="invalid_token"' }
          })
        }

        const status = state.probeFailures.shift()
        if (status || state.probeUnavailable) {return new Response(null, { status: status ?? 530 })}

        return Response.json({ jsonrpc: '2.0', id: 1, result: { supportedVersions: ['2026-07-28'] } })
      }
      case '/.well-known/oauth-authorization-server': {
        const status = state.metadataFailures.shift()
        if (status) {return new Response(null, { status })}

        return Response.json({ registration_endpoint: `${state.registrationOrigin ?? state.connectOrigin}/oauth/mcp/register` })
      }
      case '/oauth/mcp/register':
        return Response.json({ client_id: 'fixture-client' })
      case '/api/auth/pairing-token':
        return state.approvalDenied ? new Response(null, { status: 403 }) : Response.json({
          credential: 'pairing-fixture', access: 'full-access'
        })
      case '/api/connect/link-state':
        return Response.json({
          linked: state.linked, linkableHere: state.linkableHere, linkRevoked: state.linkRevoked,
          managedTunnelActive: state.linked && state.managedTunnelActive,
          tunnelHostname: state.missingHostname ? undefined : new URL(state.connectOrigin).hostname
        })
      case '/.well-known/t3/environment':
        return Response.json({ environmentId: 'env-fixture' })
      case '/v1/client/environment-link-challenges':
        return state.relayUnavailable ? new Response(null, { status: 503 }) : Response.json({ challenge: 'challenge' })
      case '/api/connect/link-proof':
        return Response.json('proof')
      case '/v1/client/environment-links':
        return Response.json({
          ok: true, environmentId: 'env-fixture', cloudUserId: 'owner', relayIssuer: RELAY,
          endpoint: { providerKind: 'cloudflare_tunnel' },
          endpointRuntime: { providerKind: 'cloudflare_tunnel', connectorToken: 'connector-fixture' },
          environmentCredential: 'environment-fixture', cloudMintPublicKey: 'mint-key-fixture'
        })
      case '/api/connect/relay-config':
        state.linked = true
        state.missingHostname = false
        if (state.linkResponseLost) {throw new Error('lost config reply')}

        return Response.json({ ok: true })
      case '/oauth/mcp/decision': {
        const { authorization } = JSON.parse(String(init?.body))
        const callback = new URL(authorization.redirect_uri)
        callback.searchParams.set('state', state.badState ? 'wrong' : authorization.state)
        callback.searchParams.set('code', 'fixture-code')

        return Response.json({ redirectTo: callback.href })
      }
      case '/oauth/mcp/token':
        sessions.set(sessionId(++minted), 'Atum Work')

        return Response.json({ access_token: bearer(minted), expires_in: 30 * 86_400 })
      default:
        throw new Error('unexpected fixture path')
    }
  }
  const target = {
    accountKey: 'owner', deviceServiceId: 'device-fixture', workOrigin: LOCAL, ownerFetch: vi.fn(request),
    assertion: vi.fn(async () => 'assertion'),
    store: memorySecretStore(), current: () => true, auth, call: vi.fn(async (_operation: string, _body: object) => {})
  }
  const newPublication = () => new WorkT3McpPublication(request, () => now)

  return { target, records, auth, state, sessions, request, newPublication, advance: (ms: number) => { now += ms } }
}

it('uses Connect for discovery and DCR, and loopback Work for pairing, approval and PKCE exchange', async () => {
  const { target, records, newPublication } = fixture()
  await newPublication().refresh(target)

  expect(records.map(row => row.url)).toEqual([
    `${LOCAL}/api/connect/link-state`,
    `${CONNECT}/.well-known/oauth-authorization-server`,
    `${CONNECT}/oauth/mcp/register`,
    `${LOCAL}/api/auth/pairing-token`,
    `${LOCAL}/oauth/mcp/decision`,
    `${LOCAL}/oauth/mcp/token`,
    `${CONNECT}/mcp`
  ])
  expect(records[0]?.init).toMatchObject({ credentials: 'include', redirect: 'error' })
  expect(target.ownerFetch.mock.calls.map(([url]) => url)).toEqual([
    `${LOCAL}/api/connect/link-state`, `${LOCAL}/api/auth/pairing-token`
  ])
  expect(target.assertion).not.toHaveBeenCalled()
  const registration = JSON.parse(String(records[2]?.init?.body))
  expect(records[2]?.init?.credentials).toBe('omit')
  expect(records[3]?.init).toMatchObject({ credentials: 'include', redirect: 'error' })
  expect(JSON.parse(String(records[3]?.init?.body))).toEqual({ label: 'oauth-owner', access: 'full-access' })
  const { authorization, decision } = JSON.parse(String(records[4]?.init?.body))
  const form = new URLSearchParams(records[5]?.init?.body as URLSearchParams)

  expect(decision).toEqual({ _tag: 'pairing-code', access: 'full-access', code: 'pairing-fixture' })
  expect(registration).toMatchObject({ client_name: 'Atum Work', redirect_uris: [authorization.redirect_uri], token_endpoint_auth_method: 'none' })
  expect(authorization).toMatchObject({
    response_type: 'code', client_id: 'fixture-client', resource: `${LOCAL}/mcp`,
    code_challenge_method: 'S256', code_challenge: createHash('sha256').update(form.get('code_verifier')!).digest('base64url')
  })
  expect(Object.fromEntries(form)).toMatchObject({
    grant_type: 'authorization_code', code: 'fixture-code', client_id: authorization.client_id,
    redirect_uri: authorization.redirect_uri, resource: authorization.resource
  })
  expect(target.call).toHaveBeenCalledWith('work_t3_mcp_set', {
    deviceServiceId: target.deviceServiceId, connectUrl: `${CONNECT}/mcp`, credential: bearer(1), expiresAt: START + 30 * DAY
  })
})

it('refuses cross-origin registration metadata and a callback with the wrong OAuth state', async () => {
  const { state, records, target, newPublication } = fixture()
  const publication = newPublication()

  state.registrationOrigin = 'https://foreign.example.test'
  await expect(publication.refresh(target)).rejects.toThrow('work_t3_mcp_invalid_registration_endpoint')
  expect(records.some(row => row.url.endsWith('/api/auth/pairing-token'))).toBe(false)

  state.registrationOrigin = undefined
  state.badState = true
  await expect(publication.refresh(target)).rejects.toThrow('t3_oauth_decision_failed')
  expect(records.some(row => row.url.endsWith('/oauth/mcp/token'))).toBe(false)
  expect(target.call).not.toHaveBeenCalled()
})

it('leaves publication pending when native Work refuses the owner approval', async () => {
  const { state, records, target, newPublication } = fixture()
  state.approvalDenied = true

  await expect(newPublication().refresh(target)).rejects.toThrow('t3_pairing_code_unavailable')
  expect(records.some(row => row.url.endsWith('/oauth/mcp/decision'))).toBe(false)
  expect(target.call).not.toHaveBeenCalled()
})

it('acknowledges one first publication after transient metadata and discovery failures', async () => {
  vi.useFakeTimers()
  try {
    const { state, records, target, newPublication } = fixture()
    state.metadataFailures = [530, 503]
    state.probeFailures = [530, 502]

    const refreshing = newPublication().refresh(target)
    await vi.advanceTimersByTimeAsync(500)
    await vi.advanceTimersByTimeAsync(1_000)
    await vi.advanceTimersByTimeAsync(500)
    await vi.advanceTimersByTimeAsync(1_000)
    await refreshing

    const calls = records.map(record => new URL(record.url).pathname)
    expect(calls.filter(path => path === '/.well-known/oauth-authorization-server')).toHaveLength(3)
    expect(calls.filter(path => path === '/mcp')).toHaveLength(3)
    expect(calls.filter(path => path === '/oauth/mcp/token')).toHaveLength(1)
    expect(target.call).toHaveBeenCalledExactlyOnceWith('work_t3_mcp_set', expect.objectContaining({ credential: bearer(1) }))
  } finally {
    vi.useRealTimers()
  }
})

it('reuses one live credential across relaunch, revokes orphans and replaces the session on renewal or URL change', async () => {
  const { state, records, target, sessions, auth, newPublication, advance } = fixture()
  sessions.set(sessionId(90), 'Other app')
  sessions.set(sessionId(91), 'Atum Work')
  const first = newPublication()
  await Promise.all([first.refresh(target), first.refresh(target)])
  expect(auth.revokeSession).toHaveBeenCalledExactlyOnceWith(sessionId(91))

  const next = newPublication()
  const restartedOrigin = 'http://127.0.0.1:5555'
  await next.refresh({
    ...target, workOrigin: restartedOrigin,
    ownerFetch: (input, init) => target.ownerFetch(String(input).replace(restartedOrigin, LOCAL), init)
  })
  advance(23 * DAY)
  await next.refresh(target)
  expect(records.filter(row => row.url.endsWith('/api/auth/pairing-token'))).toHaveLength(1)

  advance(1)
  await next.refresh(target)
  expect(target.call.mock.calls[1]?.[1]).toMatchObject({ credential: bearer(2), expiresAt: START + 53 * DAY + 1 })
  expect(auth.revokeSession).toHaveBeenLastCalledWith(sessionId(1))

  state.connectOrigin = 'https://other-mac.example.test'
  await next.refresh(target)
  expect(target.call.mock.calls[2]?.[1]).toMatchObject({ connectUrl: `${state.connectOrigin}/mcp`, credential: bearer(3) })
  expect(auth.revokeSession).toHaveBeenLastCalledWith(sessionId(2))
  expect([...sessions.keys()]).toEqual([sessionId(90), sessionId(3)])

  state.linked = false
  await next.refresh(target)
  expect(auth.revokeSession).toHaveBeenLastCalledWith(sessionId(3))
  expect(target.call).toHaveBeenLastCalledWith('work_t3_mcp_clear', { deviceServiceId: target.deviceServiceId })
})

it('replaces a listed session after native Connect rejects its bearer, preserving it during a tunnel outage', async () => {
  const { target, auth, state, sessions, newPublication, advance } = fixture()
  const publication = newPublication()
  await publication.refresh(target)
  advance(60_000)

  state.probeUnavailable = true
  await publication.refresh(target)
  expect(target.call).toHaveBeenCalledTimes(1)
  expect(auth.revokeSession).not.toHaveBeenCalled()

  state.probeUnavailable = false
  state.rejectedCredentials.add(bearer(1))
  expect(sessions.has(sessionId(1))).toBe(true)
  await publication.refresh(target)

  expect(target.call).toHaveBeenCalledTimes(2)
  expect(target.call).toHaveBeenLastCalledWith('work_t3_mcp_set', expect.objectContaining({
    credential: bearer(2), expiresAt: START + 30 * DAY + 60_000
  }))
  expect(auth.revokeSession).toHaveBeenCalledExactlyOnceWith(sessionId(1))

  await newPublication().refresh(target)
  expect(target.call).toHaveBeenCalledTimes(2)
})

it('rotates a legacy receipt once so its replacement can be validated on the next refresh', async () => {
  const { target, sessions, newPublication } = fixture()
  sessions.set(sessionId(90), 'Atum Work')
  target.store.set('t3-mcp-publication', JSON.stringify({
    published: {
      deviceServiceId: target.deviceServiceId, connectUrl: `${CONNECT}/mcp`,
      sessionId: sessionId(90), expiresAt: START + 30 * DAY
    }
  }))

  await newPublication().refresh(target)
  await newPublication().refresh(target)

  expect(target.call).toHaveBeenCalledTimes(1)
  expect(target.auth.revokeSession).toHaveBeenCalledExactlyOnceWith(sessionId(90))
})

it('keeps a pending bearer during an outage and drops it if Work later rejects it', async () => {
  vi.useFakeTimers()
  try {
    const { target, state, sessions, newPublication } = fixture()
    state.probeUnavailable = true
    const publication = newPublication()
    const failed = expect(publication.refresh(target)).rejects.toThrow('work_t3_mcp_probe_unavailable')
    for (const wait of [500, 1_000, 2_000]) {
      await vi.advanceTimersByTimeAsync(wait)
    }
    await failed
    expect(target.call).not.toHaveBeenCalled()
    expect(sessions.has(sessionId(1))).toBe(true)

    state.probeUnavailable = false
    state.rejectedCredentials.add(bearer(1))
    await expect(publication.refresh(target)).rejects.toThrow('work_t3_mcp_token_rejected')
    expect(target.call).not.toHaveBeenCalled()
    expect(sessions.has(sessionId(1))).toBe(false)

    await publication.refresh(target)
    expect(target.call).toHaveBeenCalledExactlyOnceWith('work_t3_mcp_set', expect.objectContaining({ credential: bearer(2) }))
  } finally {
    vi.useRealTimers()
  }
})

it.each([
  Object.assign(new Error('device_services_503'), { status: 503 }),
  new TypeError('fetch failed'),
  new DOMException('timed out', 'TimeoutError')
])('retries a transient Shell failure once with the same pending bearer (%s)', async error => {
  const { records, target, newPublication } = fixture()
  target.call.mockRejectedValueOnce(error)
  const publication = newPublication()
  await publication.refresh(target)

  expect(target.call).toHaveBeenCalledTimes(2)
  expect(target.call.mock.calls[1]).toEqual(target.call.mock.calls[0])
  expect(records.filter(row => row.url.endsWith('/oauth/mcp/token'))).toHaveLength(1)
  expect(publication.isPublished(target.store, target.deviceServiceId)).toBe(true)
})

it('keeps the same pending bearer across relaunch when both Shell attempts fail', async () => {
  const { records, target, newPublication } = fixture()
  target.call.mockRejectedValueOnce(new TypeError('reply lost')).mockRejectedValueOnce(new TypeError('reply lost again'))

  await expect(newPublication().refresh(target)).rejects.toThrow('reply lost again')
  expect(target.call).toHaveBeenCalledTimes(2)
  await newPublication().refresh(target)

  expect(records.filter(row => row.url.endsWith('/oauth/mcp/token'))).toHaveLength(1)
  expect(target.call).toHaveBeenCalledTimes(3)
  expect(target.call.mock.calls[1]).toEqual(target.call.mock.calls[0])
  expect(target.call.mock.calls[2]).toEqual(target.call.mock.calls[0])
})

it('revokes locally when the owner bearer has expired or the device revoke already deleted the Shell row', async () => {
  const { target, sessions, newPublication } = fixture()
  await newPublication().refresh(target)
  target.call.mockRejectedValueOnce(new Error('owner bearer expired'))
  const shell = { deviceServiceId: target.deviceServiceId, call: target.call }
  await expect(newPublication().clear(target, { shell })).rejects.toThrow('t3_mcp_shell_clear_failed')
  expect(sessions.size).toBe(0)

  await newPublication().refresh(target)
  target.call.mockClear()
  await newPublication().clear(target, { revokedDeviceServiceId: target.deviceServiceId })
  expect(sessions.size).toBe(0)
  expect(target.call).not.toHaveBeenCalled()
})

it('keeps the current credential when a delayed revoke names an earlier enrollment', async () => {
  const { target, sessions, newPublication } = fixture()
  await newPublication().refresh(target)
  await newPublication().clear(target, { revokedDeviceServiceId: 'old-device' })
  expect([...sessions.keys()]).toEqual([sessionId(1)])
})

it('retries a failed native revoke before ever reusing the retired credential', async () => {
  const { target, auth, sessions, newPublication } = fixture()
  await newPublication().refresh(target)
  auth.revokeSession.mockRejectedValueOnce(new Error('native revoke unavailable'))
  await expect(newPublication().clear(target)).rejects.toThrow('t3_mcp_native_revoke_failed')
  expect(sessions.has(sessionId(1))).toBe(true)

  await newPublication().refresh(target)
  expect([...sessions.keys()]).toEqual([sessionId(2)])
  expect(target.call).toHaveBeenLastCalledWith('work_t3_mcp_set', expect.objectContaining({ credential: bearer(2) }))
})

it('joins a publication in flight, then revokes and clears it', async () => {
  const { target, sessions, newPublication } = fixture()
  const publication = newPublication()
  let finishSet!: () => void
  const set = new Promise<void>(resolve => { finishSet = resolve })
  let startClear!: () => void
  const setStarted = new Promise<void>(resolve => { startClear = resolve })

  target.call.mockImplementationOnce(async () => {
    startClear()
    await set
  })

  const refresh = publication.refresh(target)
  await setStarted
  const retiring = publication.clear(target, { shell: { deviceServiceId: target.deviceServiceId, call: target.call } })
  expect(target.call).toHaveBeenCalledTimes(1)
  finishSet()
  await Promise.all([refresh, retiring])
  expect(target.call.mock.calls.map(([operation]) => operation)).toEqual(['work_t3_mcp_set', 'work_t3_mcp_clear'])
  expect(sessions.size).toBe(0)
})

it('tracks a queued refresh while clearing, then publishes only the current target', async () => {
  const { target, sessions, newPublication } = fixture()
  const publication = newPublication()
  await publication.refresh(target)
  let finishClear!: () => void
  const shellClear = new Promise<void>(resolve => { finishClear = resolve })
  const call = vi.fn(() => shellClear)
  const clear = publication.clear(target, { shell: { deviceServiceId: target.deviceServiceId, call } })
  await vi.waitFor(() => expect(call).toHaveBeenCalledOnce())
  const next = { ...target, deviceServiceId: 'next-device', call: vi.fn<typeof target.call>().mockResolvedValue(undefined) }
  let staleCurrent = true
  const stale = { ...next, deviceServiceId: 'stale-device', current: () => staleCurrent, call: vi.fn<typeof target.call>() }
  const pending = publication.refresh(next)
  const stalePending = publication.refresh(stale)
  staleCurrent = false

  expect(publication.refresh(next)).toBe(pending)
  expect(publication.isRefreshing(next.accountKey, next.deviceServiceId)).toBe(true)
  expect(next.call).not.toHaveBeenCalled()
  expect(publication.isPublished(next.store, next.deviceServiceId)).toBe(false)
  finishClear()
  await Promise.all([clear, pending, stalePending])

  expect(next.call).toHaveBeenCalledExactlyOnceWith('work_t3_mcp_set', expect.objectContaining({
    deviceServiceId: next.deviceServiceId, credential: bearer(2)
  }))
  expect(stale.call).not.toHaveBeenCalled()
  expect([...sessions.keys()]).toEqual([sessionId(2)])
  expect(publication.isPublished(next.store, next.deviceServiceId)).toBe(true)
  expect(publication.isRefreshing(next.accountKey, next.deviceServiceId)).toBe(false)
  expect(publication.isRefreshing(stale.accountKey, stale.deviceServiceId)).toBe(false)
})

it('continues a refresh for the new device after a different device publication fails', async () => {
  const { target, newPublication } = fixture()
  const publication = newPublication()
  let finishSet!: () => void
  const set = new Promise<void>(resolve => { finishSet = resolve })
  target.call.mockImplementationOnce(async () => {
    await set
    throw Object.assign(new Error('device_services_403'), { status: 403 })
  })
  const first = publication.refresh(target)
  await vi.waitFor(() => expect(target.call).toHaveBeenCalledOnce())
  const next = { ...target, deviceServiceId: 'next-device', call: vi.fn<typeof target.call>().mockResolvedValue(undefined) }
  const pending = publication.refresh(next)

  expect(publication.isRefreshing(next.accountKey, next.deviceServiceId)).toBe(true)
  expect(next.call).not.toHaveBeenCalled()
  finishSet()
  await expect(first).rejects.toThrow('device_services_403')
  await pending

  expect(target.call).toHaveBeenCalledOnce()
  expect(next.call).toHaveBeenCalledExactlyOnceWith('work_t3_mcp_set', expect.objectContaining({
    deviceServiceId: next.deviceServiceId, credential: bearer(2)
  }))
  expect(publication.isRefreshing(next.accountKey, next.deviceServiceId)).toBe(false)
})

it('aborts a hung remote registration promptly on clear and still sweeps native sessions', async () => {
  const { records, request, target, auth } = fixture()
  let registrationSignal: AbortSignal | undefined
  const publication = new WorkT3McpPublication(async (input, init) => {
    if (!String(input).endsWith('/oauth/mcp/register')) {return request(input, init)}
    registrationSignal = init?.signal ?? undefined

    return new Promise<Response>((_resolve, reject) => {
      registrationSignal?.addEventListener('abort', () => reject(registrationSignal?.reason), { once: true })
    })
  })
  const refresh = publication.refresh(target)
  await vi.waitFor(() => expect(registrationSignal).toBeDefined())
  auth.sessionIds.mockClear()

  const clearedAt = performance.now()
  const clear = publication.clear(target)
  await expect(refresh).rejects.toMatchObject({ name: 'AbortError' })
  await clear

  expect(performance.now() - clearedAt).toBeLessThan(50)
  expect(registrationSignal?.aborted).toBe(true)
  expect(records.some(row => row.url.endsWith('/oauth/mcp/token'))).toBe(false)
  expect(auth.sessionIds).toHaveBeenCalledExactlyOnceWith('Atum Work')
})

it('aborts a hung non-current refresh promptly when a newer target queues without clear', async () => {
  const { request, target, sessions } = fixture()
  let staleSignal: AbortSignal | undefined
  let registerCalls = 0
  const publication = new WorkT3McpPublication(async (input, init) => {
    if (!String(input).endsWith('/oauth/mcp/register') || ++registerCalls > 1) {return request(input, init)}
    staleSignal = init?.signal ?? undefined

    return new Promise<Response>((_resolve, reject) => {
      staleSignal?.addEventListener('abort', () => reject(staleSignal?.reason), { once: true })
    })
  })
  let staleCurrent = true
  const stale = { ...target, current: () => staleCurrent, call: vi.fn<typeof target.call>().mockResolvedValue(undefined) }
  const first = publication.refresh(stale)
  await vi.waitFor(() => expect(staleSignal).toBeDefined())

  staleCurrent = false
  const next = {
    ...target, deviceServiceId: 'next-device', store: memorySecretStore(),
    call: vi.fn<typeof target.call>().mockResolvedValue(undefined)
  }
  const second = publication.refresh(next)
  expect(staleSignal?.aborted).toBe(true)

  await expect(first).rejects.toMatchObject({ name: 'AbortError' })
  await second

  expect(stale.call).not.toHaveBeenCalled()
  expect(next.call).toHaveBeenCalledExactlyOnceWith('work_t3_mcp_set', expect.objectContaining({
    deviceServiceId: 'next-device', credential: bearer(1)
  }))
  expect([...sessions.keys()]).toEqual([sessionId(1)])
  expect(publication.isPublished(next.store, next.deviceServiceId)).toBe(true)
})

it('lets an already-sent token exchange finish and sweeps its orphan if its reply is lost', async () => {
  const { request, target, auth, sessions } = fixture()
  let finishToken!: () => void
  const token = new Promise<void>(resolve => { finishToken = resolve })
  let tokenSignal: AbortSignal | undefined
  const publication = new WorkT3McpPublication(async (input, init) => {
    const response = await request(input, init)
    if (!String(input).endsWith('/oauth/mcp/token')) {return response}
    tokenSignal = init?.signal ?? undefined
    await token
    throw new TypeError('token reply lost')
  })
  const refresh = publication.refresh(target)
  await vi.waitFor(() => expect(tokenSignal).toBeDefined())
  const clear = publication.clear(target)

  expect(tokenSignal?.aborted).toBe(false)
  expect(sessions.has(sessionId(1))).toBe(true)
  finishToken()
  await expect(refresh).rejects.toThrow('token reply lost')
  await clear

  expect(auth.revokeSession).toHaveBeenCalledExactlyOnceWith(sessionId(1))
  expect(sessions.size).toBe(0)
  expect(target.call).not.toHaveBeenCalled()
})

it('retains a stalled managed link, backs off repair and republishes after wake with a fresh probe', async () => {
  vi.useFakeTimers()

  try {
    const { target, state, request, records, sessions } = fixture()
    const unlink = vi.fn()
    const publication = new WorkT3McpPublication(request, Date.now, undefined, unlink)
    await publication.refresh(target)
    state.missingHostname = true
    state.relayUnavailable = true
    publication.resetBackoff(target.accountKey)
    const failed = expect(publication.refresh(target)).rejects.toThrow('work_connect_unavailable')
    await vi.advanceTimersByTimeAsync(7_750)
    await failed
    expect(target.assertion).toHaveBeenCalledOnce()
    expect(publication.isPublished(target.store, target.deviceServiceId)).toBe(false)
    const coolingDown = publication.refresh(target)
    await vi.advanceTimersByTimeAsync(7_750)
    await coolingDown
    expect(target.assertion).toHaveBeenCalledOnce()
    expect(publication.isPublished(target.store, target.deviceServiceId)).toBe(false)
    expect(publication.lastTunnelProbe(target.deviceServiceId)).toBeUndefined()
    expect(publication.linkOwner().isHeld(target.accountKey, 'mcp')).toBe(true)
    expect(unlink).not.toHaveBeenCalled()

    state.relayUnavailable = false
    publication.resetBackoff(target.accountKey)
    const wake = publication.refresh(target)
    await vi.advanceTimersByTimeAsync(7_750)
    await wake
    expect(records.filter(row => row.url.endsWith('/api/connect/relay-config'))).toHaveLength(1)
    expect(target.call.mock.calls.map(([operation]) => operation)).toEqual(['work_t3_mcp_set', 'work_t3_mcp_set'])
    expect([...sessions.keys()]).toEqual([sessionId(1)])
    expect(publication.isPublished(target.store, target.deviceServiceId)).toBe(true)
    expect(publication.lastTunnelProbe(target.deviceServiceId)?.ok).toBe(true)
  } finally {
    vi.useRealTimers()
  }
})

it('does not apply a replacement connector if the owner unlinks during the relay exchange', async () => {
  vi.useFakeTimers()

  try {
    const { target, state, newPublication, records } = fixture()
    const publication = newPublication()
    await publication.refresh(target)
    state.missingHostname = true
    target.assertion.mockImplementationOnce(async () => {
      publication.linkOwner().blockConnectLink(target.accountKey, target.store)
      state.linked = false
      state.linkableHere = true

      return 'assertion'
    })
    const recovery = publication.refresh(target)
    await vi.advanceTimersByTimeAsync(7_750)
    await recovery
    publication.resetBackoff(target.accountKey)
    await publication.refresh(target)
    expect(records.some(row => row.url.endsWith('/environment-links'))).toBe(false)
    expect(records.some(row => row.url.endsWith('/api/connect/relay-config'))).toBe(false)
    expect(target.call).toHaveBeenLastCalledWith('work_t3_mcp_clear', { deviceServiceId: target.deviceServiceId })
    expect(publication.isPublished(target.store, target.deviceServiceId)).toBe(false)
  } finally {
    vi.useRealTimers()
  }
})

it.each(['unlinked', 'revoked', 'disabled'])('never repairs a native %s link on wake or network recovery', async reason => {
  const { target, state, newPublication } = fixture()
  const publication = newPublication()
  await publication.refresh(target)
  state.missingHostname = true
  state.linked = reason !== 'unlinked'

  if (reason === 'unlinked') {publication.linkOwner().blockConnectLink(target.accountKey, target.store)}
  state.linkRevoked = reason === 'revoked'
  state.managedTunnelActive = reason !== 'disabled'
  state.linkableHere = true

  for (const owner of [publication, newPublication()]) {
    owner.resetBackoff(target.accountKey)
    await owner.refresh(target)
    expect(owner.isPublished(target.store, target.deviceServiceId)).toBe(false)
    expect(owner.lastTunnelProbe(target.deviceServiceId)).toBeUndefined()
  }

  expect(target.assertion).not.toHaveBeenCalled()
  expect(target.call.mock.calls.filter(([operation]) => operation === 'work_t3_mcp_set')).toHaveLength(1)
})

it('respects a native unlink across relaunch, withdraws both credentials and accepts a new opt-in', async () => {
  const { target, state, sessions, newPublication } = fixture()
  Object.assign(state, { linked: false, linkableHere: true })
  await newPublication().refresh(target)
  expect(state.linked).toBe(true)
  expect([...sessions.keys()]).toEqual([sessionId(1)])

  newPublication().linkOwner().blockConnectLink(target.accountKey, target.store)
  state.linked = false
  await newPublication().refresh(target)
  await newPublication().refresh(target)
  expect(target.call.mock.calls.map(([operation]) => operation)).toEqual(['work_t3_mcp_set', 'work_t3_mcp_clear'])
  expect(target.assertion).toHaveBeenCalledTimes(2)
  expect(sessions.size).toBe(0)
  expect(state.linked).toBe(false)

  const publication = newPublication()
  publication.allowConnectLink(target.accountKey, target.store)
  await publication.refresh(target)
  expect(state.linked).toBe(true)
  expect([...sessions.keys()]).toEqual([sessionId(2)])
})

it('preserves unlink intent if Work applied the config but its reply was lost', async () => {
  const { target, state, newPublication } = fixture()
  Object.assign(state, { linked: false, linkableHere: true, linkResponseLost: true })
  await expect(newPublication().refresh(target)).rejects.toThrow('lost config reply')
  expect(state.linked).toBe(true)

  newPublication().linkOwner().blockConnectLink(target.accountKey, target.store)
  state.linked = false
  await newPublication().refresh(target)
  expect(state.linked).toBe(false)
  expect(target.assertion).toHaveBeenCalledTimes(2)
  expect(target.call).not.toHaveBeenCalled()
})

it('backs off failed link attempts exponentially, capped at 30 minutes', async () => {
  vi.useFakeTimers()
  try {
    const { target, state, newPublication, advance } = fixture()
    Object.assign(state, { linked: false, linkableHere: true, relayUnavailable: true })
    const publication = newPublication()
    const failed = expect(publication.refresh(target)).rejects.toThrow('work_connect_unavailable')

    await vi.advanceTimersByTimeAsync(0)
    expect(target.assertion).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(999)
    expect(target.assertion).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(target.assertion).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1_999)
    expect(target.assertion).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(target.assertion).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(4_999)
    expect(target.assertion).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(1)
    expect(target.assertion).toHaveBeenCalledTimes(4)
    await failed

    for (const [index, minutes] of [2, 4, 8, 16, 30, 30].entries()) {
      advance(minutes * 60_000 - 1)
      await publication.refresh(target)
      expect(target.assertion).toHaveBeenCalledTimes(index + 4)

      advance(1)
      await expect(publication.refresh(target)).rejects.toThrow('work_connect_unavailable')
      expect(target.assertion).toHaveBeenCalledTimes(index + 5)
    }

    state.relayUnavailable = false
    publication.allowConnectLink(target.accountKey, target.store)
    await publication.refresh(target)
    expect(state.linked).toBe(true)
  } finally {
    vi.useRealTimers()
  }
})

it('recovers a transient first link failure within the same refresh', async () => {
  vi.useFakeTimers()
  try {
    const { target, state, newPublication } = fixture()
    Object.assign(state, { linked: false, linkableHere: true, relayUnavailable: true })
    target.assertion.mockImplementationOnce(async () => 'assertion').mockImplementationOnce(async () => {
      state.relayUnavailable = false

      return 'assertion'
    })
    const publication = newPublication()
    const refreshing = publication.refresh(target)
    await vi.advanceTimersByTimeAsync(1_000)
    await vi.advanceTimersByTimeAsync(2_000)
    await refreshing

    expect(target.assertion).toHaveBeenCalledTimes(3)
    expect(publication.isPublished(target.store, target.deviceServiceId)).toBe(true)
  } finally {
    vi.useRealTimers()
  }
})

it('reports both withdrawal failures with safe codes and retries both after relaunch', async () => {
  const { target, state, auth, sessions, newPublication } = fixture()
  await newPublication().refresh(target)
  state.linked = false
  auth.revokeSession.mockRejectedValueOnce(new Error('native sensitive detail'))
  target.call.mockRejectedValueOnce(new Error('Shell sensitive detail'))

  await expect(newPublication().refresh(target)).rejects.toMatchObject({
    message: 't3_mcp_native_revoke_failed, t3_mcp_shell_clear_failed',
    failures: ['t3_mcp_native_revoke_failed', 't3_mcp_shell_clear_failed']
  })
  expect(sessions.has(sessionId(1))).toBe(true)
  expect(target.call).toHaveBeenLastCalledWith('work_t3_mcp_clear', { deviceServiceId: target.deviceServiceId })

  await newPublication().refresh(target)
  expect(sessions.size).toBe(0)
  expect(target.call.mock.calls.map(([operation]) => operation)).toEqual([
    'work_t3_mcp_set', 'work_t3_mcp_clear', 'work_t3_mcp_clear'
  ])
})

it('restores an acknowledged publication until the native session expires', async () => {
  const { target, advance, newPublication } = fixture()
  const { deviceServiceId, store } = target
  const publication = newPublication()

  expect(publication.isPublished(store, deviceServiceId)).toBe(false)
  await publication.refresh(target)
  expect(publication.isPublished(store, deviceServiceId)).toBe(true)

  const reopened = newPublication()
  expect(reopened.isPublished(store, deviceServiceId)).toBe(true)

  advance(31 * DAY)
  expect(reopened.isPublished(store, deviceServiceId)).toBe(false)
})

it('R2 P1-4: wake/resetBackoff never joins or accepts a pre-suspend probe resolving after reset', async () => {
  const { target, newPublication } = fixture()
  const publication = newPublication()

  // First establish a published tunnel so subsequent refreshes go straight to probing it.
  await publication.refresh(target)
  expect(publication.lastTunnelProbe(target.deviceServiceId)?.ok).toBe(true)

  // Replace the probe transport with a controllable deferred for the pre-suspend probe.
  let releasePreSuspendProbe!: () => void
  let mcpProbeCalls = 0
  const preSuspendGate = new Promise<void>(resolve => { releasePreSuspendProbe = resolve })
  const baseRequest = (publication as unknown as { request: typeof fetch }).request
  ;(publication as unknown as { request: typeof fetch }).request = async (input, init) => {
    const url = new URL(String(input))

    if (url.pathname === '/mcp') {
      mcpProbeCalls += 1
      const callNum = mcpProbeCalls

      if (callNum === 1) {
        // Pre-suspend probe hangs past resetBackoff and ignores abort to simulate a late response.
        await preSuspendGate

        return Response.json({ jsonrpc: '2.0', id: 1, result: { supportedVersions: ['2026-07-28'] } })
      }

      // Post-wake probe succeeds cleanly.
      return Response.json({ jsonrpc: '2.0', id: 1, result: { supportedVersions: ['2026-07-28'] } })
    }

    return baseRequest(input, init)
  }

  // Start a pre-suspend refresh whose /mcp probe is in flight.
  const preSuspendRefresh = publication.refresh(target)
  await vi.waitFor(() => expect(mcpProbeCalls).toBe(1))

  // Suspend / wake resets backoff and advances probeEpoch.
  const epochBefore = publication.currentProbeEpoch()
  publication.resetBackoff(target.accountKey)
  expect(publication.currentProbeEpoch()).toBe(epochBefore + 1)
  expect(publication.lastTunnelProbe(target.deviceServiceId)).toBeUndefined()

  // Resolve the stale pre-suspend probe AFTER resetBackoff: it MUST NOT populate lastTunnelProbe!
  releasePreSuspendProbe()
  await preSuspendRefresh
  expect(publication.lastTunnelProbe(target.deviceServiceId)).toBeUndefined()

  // Now post-wake refresh launches a brand-new probe (#2) and populates lastTunnelProbe cleanly!
  await publication.refresh(target)
  expect(mcpProbeCalls).toBe(2)
  expect(publication.lastTunnelProbe(target.deviceServiceId)?.ok).toBe(true)
})

it('R3 P1-4: stop() during an in-flight publication write keeps clear() serialized and never restores isPublished() === true', async () => {
  const { target, sessions, newPublication } = fixture()
  const publication = newPublication()

  let finishSet!: () => void
  let notifySetStarted!: () => void
  const setStarted = new Promise<void>(resolve => { notifySetStarted = resolve })
  const setDone = new Promise<void>(resolve => { finishSet = resolve })

  target.call.mockImplementation(async operation => {
    if (operation === 'work_t3_mcp_set') {
      notifySetStarted()
      await setDone
    }
  })

  const refresh = publication.refresh(target)
  await setStarted

  // Stop runs while `work_t3_mcp_set` is in flight, immediately followed by `clear()` (matching retire/setWork(false)).
  publication.stop()
  const clearing = publication.clear(target, {
    shell: { deviceServiceId: target.deviceServiceId, call: target.call }
  })

  // `clear()` MUST wait for the in-flight `work_t3_mcp_set` before sending `work_t3_mcp_clear`!
  await Promise.resolve()
  expect(target.call.mock.calls.map(([operation]) => operation)).toEqual(['work_t3_mcp_set'])
  expect(publication.isPublished(target.store, target.deviceServiceId)).toBe(false)

  // Now the late `work_t3_mcp_set` settles: it must NOT promote `isPublished()` to true, and `clear()` runs right after!
  finishSet()
  await Promise.all([refresh, clearing])

  expect(target.call.mock.calls.map(([operation]) => operation)).toEqual(['work_t3_mcp_set', 'work_t3_mcp_clear'])
  expect(publication.isPublished(target.store, target.deviceServiceId)).toBe(false)
  expect(sessions.size).toBe(0)
})

it('R4 P1-4: a timed-out remote set that resolves after stop()/clear() immediately triggers a trailing work_t3_mcp_clear', async () => {
  vi.useFakeTimers()
  try {
    const { target, sessions, newPublication } = fixture()
    const publication = newPublication()

    let resolveLateTransportSet!: () => void
    let remotePublished = false
    const lateSetPromise = new Promise<void>(resolve => {
      resolveLateTransportSet = () => {
        remotePublished = true
        resolve()
      }
    })
    let notifySetStarted!: () => void
    const setStarted = new Promise<void>(resolve => { notifySetStarted = resolve })

    target.call.mockImplementation(async operation => {
      if (operation === 'work_t3_mcp_set') {
        notifySetStarted()
        await lateSetPromise

        return
      }
      if (operation === 'work_t3_mcp_clear') {
        remotePublished = false
      }
    })

    const refresh = publication.refresh(target)
    await setStarted

    // Stop while `work_t3_mcp_set` is hung, then let the set timeout wrapper fire so `refresh` rejects.
    publication.stop()
    const refreshError = refresh.catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(WORK_T3_MCP_SET_TIMEOUT_MS)
    expect(await refreshError).toMatchObject({ name: 'TimeoutError' })

    // `clear()` completes while the underlying transport `work_t3_mcp_set` is still in flight.
    await publication.clear(target, {
      shell: { deviceServiceId: target.deviceServiceId, call: target.call }
    })
    expect(target.call.mock.calls.map(([operation]) => operation)).toEqual(['work_t3_mcp_set', 'work_t3_mcp_clear'])
    expect(publication.isPublished(target.store, target.deviceServiceId)).toBe(false)
    expect(sessions.size).toBe(0)

    // Now the late timed-out transport `work_t3_mcp_set` commits remotely AFTER `clear()` finished!
    resolveLateTransportSet()

    // Trailing best-effort `work_t3_mcp_clear` MUST fire immediately so remote state ends cleared!
    await vi.waitFor(() =>
      expect(target.call.mock.calls.map(([operation]) => operation)).toEqual([
        'work_t3_mcp_set',
        'work_t3_mcp_clear',
        'work_t3_mcp_clear'
      ])
    )
    expect(remotePublished).toBe(false)
    expect(publication.isPublished(target.store, target.deviceServiceId)).toBe(false)
  } finally {
    vi.useRealTimers()
  }
})

it('R5 P1-4: a timed-out remote set that commits then loses its response (rejects) after stop()/clear() still triggers a trailing work_t3_mcp_clear', async () => {
  vi.useFakeTimers()
  try {
    const { target, sessions, newPublication } = fixture()
    const publication = newPublication()

    let failLateTransportSetAfterCommit!: () => void
    let remotePublished = false
    const lateSetPromise = new Promise<void>((_, reject) => {
      failLateTransportSetAfterCommit = () => {
        remotePublished = true
        reject(new TypeError('network connection lost after server commit'))
      }
    })
    let notifySetStarted!: () => void
    const setStarted = new Promise<void>(resolve => { notifySetStarted = resolve })

    target.call.mockImplementation(async operation => {
      if (operation === 'work_t3_mcp_set') {
        notifySetStarted()
        await lateSetPromise

        return
      }
      if (operation === 'work_t3_mcp_clear') {
        remotePublished = false
      }
    })

    const refresh = publication.refresh(target)
    await setStarted

    publication.stop()
    const refreshError = refresh.catch((error: unknown) => error)
    await vi.advanceTimersByTimeAsync(WORK_T3_MCP_SET_TIMEOUT_MS)
    expect(await refreshError).toMatchObject({ name: 'TimeoutError' })

    await publication.clear(target, {
      shell: { deviceServiceId: target.deviceServiceId, call: target.call }
    })
    expect(target.call.mock.calls.map(([operation]) => operation)).toEqual(['work_t3_mcp_set', 'work_t3_mcp_clear'])
    expect(sessions.size).toBe(0)

    // Server commits the late set, then drops the HTTP response so remotePromise rejects.
    failLateTransportSetAfterCommit()

    await vi.waitFor(() =>
      expect(target.call.mock.calls.map(([operation]) => operation)).toEqual([
        'work_t3_mcp_set',
        'work_t3_mcp_clear',
        'work_t3_mcp_clear'
      ])
    )
    expect(remotePublished).toBe(false)
    expect(publication.isPublished(target.store, target.deviceServiceId)).toBe(false)
  } finally {
    vi.useRealTimers()
  }
})

it('registers owner_schedule grant before /oauth/mcp/decision, syncs expiry, reuses across restart, and rotates legacy 0.20.65 records', async () => {
  const dir = mkdtempSync(join(tmpdir(), 't3-mcp-grants-'))

  try {
    const { target, state, sessions, request, advance } = fixture()
    let now = START
    const registeredClientIds: string[] = []
    const decisionObservedGrants: Array<{ clientId: string; active: boolean; audience?: string }> = []
    const grants = new ForwardGrantsStore({ root: dir, accountKey: target.accountKey, now: () => now })

    // Mirror Work 0.1.32 McpOAuth.ts:289 deterministic client_id derivation from { client_name, redirect_uris }.
    const customRequest: typeof fetch = async (input, init) => {
      const url = new URL(String(input))

      if (url.pathname === '/oauth/mcp/register') {
        const body = JSON.parse(String(init?.body)) as { client_name: string; redirect_uris: string[] }
        const clientId = `dcr-${Buffer.from(JSON.stringify([body.client_name, body.redirect_uris])).toString('base64url')}`
        registeredClientIds.push(clientId)

        return Response.json({ client_id: clientId })
      }

      if (url.pathname === '/oauth/mcp/decision') {
        const { authorization } = JSON.parse(String(init?.body))
        const match = grants.grants().find(g => g.clientId === authorization.client_id)
        decisionObservedGrants.push({
          clientId: authorization.client_id,
          active: Boolean(match?.enabled && match.binding.mac === grants.localMacId),
          audience: match?.audience
        })
      }

      return request(input, init)
    }

    const withGrants = { ...target, forwardGrants: grants }
    const makePub = () => new WorkT3McpPublication(customRequest, () => now)

    // Pre-seed a legacy 0.20.65 published record (no consentAudience / no clientId).
    sessions.set(sessionId(88), 'Atum Work')
    target.store.set('t3-mcp-publication', JSON.stringify({
      published: {
        deviceServiceId: target.deviceServiceId,
        connectUrl: `${CONNECT}/mcp`,
        sessionId: sessionId(88),
        expiresAt: START + 30 * DAY,
        credential: bearer(88)
      }
    }))

    // First refresh automatically rotates the legacy unconsented record to an owner_schedule-consented session.
    await makePub().refresh(withGrants)
    expect(registeredClientIds).toHaveLength(1)
    const firstClientId = registeredClientIds[0]!
    expect(decisionObservedGrants).toEqual([
      { clientId: firstClientId, active: true, audience: 'owner_schedule' }
    ])
    expect(target.auth.revokeSession).toHaveBeenCalledExactlyOnceWith(sessionId(88))
    expect(grants.grants()).toEqual([
      {
        clientId: firstClientId,
        binding: {
          owner: target.accountKey,
          agent: 'atum-connect',
          generation: 'connect-v1',
          mac: grants.localMacId,
          consent_revision: 1
        },
        actor: target.accountKey,
        audience: 'owner_schedule',
        expiresAt: START + 30 * DAY,
        enabled: true
      }
    ])

    // Reloading the store on a normal restart keeps localMacId, consentRevision=1, and reuses without re-minting.
    now += 60_000
    advance(60_000)
    const reloaded = new ForwardGrantsStore({ root: dir, accountKey: target.accountKey, now: () => now })
    expect(reloaded.localMacId).toBe(grants.localMacId)
    expect(reloaded.consentRevision).toBe(1)
    await makePub().refresh({ ...target, forwardGrants: reloaded })
    expect(registeredClientIds).toHaveLength(1)
    expect(target.call).toHaveBeenCalledTimes(1)

    // Zero-downtime rotation: deterministic DCR yields a distinct client_id via the per-mint redirect_uri nonce;
    // both old and new grants stay active until commit, then the previous grant is retained for the bounded
    // rotation grace window so in-flight executors do not immediately hit HTTP 403, and pruned once expired.
    now += 23 * DAY
    advance(23 * DAY)
    const grantsDuringSet: string[][] = []
    target.call.mockImplementationOnce(async () => {
      grantsDuringSet.push(reloaded.grants().map(g => g.clientId))
    })
    await makePub().refresh({ ...target, forwardGrants: reloaded })

    expect(registeredClientIds).toHaveLength(2)
    const secondClientId = registeredClientIds[1]!
    expect(secondClientId).not.toBe(firstClientId)
    expect(grantsDuringSet).toEqual([[firstClientId, secondClientId]])
    expect(reloaded.grants().map(g => ({ clientId: g.clientId, expiresAt: g.expiresAt }))).toEqual([
      { clientId: firstClientId, expiresAt: now + FORWARD_GRANT_ROTATION_GRACE_MS },
      { clientId: secondClientId, expiresAt: now + 30 * DAY }
    ])
    expect(reloaded.consentRevision).toBe(1)
    expect(state.linked).toBe(true)

    // A relaunch must not collect the prior bearer as an orphan before the grant expires.
    expect(sessions.has(sessionId(1))).toBe(true)
    await makePub().refresh({ ...target, forwardGrants: reloaded })
    expect(sessions.has(sessionId(1))).toBe(true)

    // Once the rotation grace window elapses, a routine refresh prunes the expired grace grant from disk.
    now += FORWARD_GRANT_ROTATION_GRACE_MS
    advance(FORWARD_GRANT_ROTATION_GRACE_MS)
    await makePub().refresh({ ...target, forwardGrants: reloaded })
    expect(sessions.has(sessionId(1))).toBe(false)
    expect(sessions.has(sessionId(2))).toBe(true)
    expect(reloaded.grants().map(g => g.clientId)).toEqual([secondClientId])
    expect(JSON.parse(readFileSync(reloaded.filePath, 'utf8')).map((g: { clientId: string }) => g.clientId)).toEqual([secondClientId])
    expect(reloaded.consentRevision).toBe(1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('cleans up orphan forward grant on failed mint without disturbing the active published grant', async () => {
  const dir = mkdtempSync(join(tmpdir(), 't3-mcp-orphan-grant-'))

  try {
    const { target, state, request, advance } = fixture()
    let now = START
    let clientSeq = 0
    const grants = new ForwardGrantsStore({ root: dir, accountKey: target.accountKey, now: () => now })

    const customRequest: typeof fetch = async (input, init) => {
      const url = new URL(String(input))
      if (url.pathname === '/oauth/mcp/register') {
        clientSeq += 1

        return Response.json({ client_id: `connect-client-${clientSeq}` })
      }

      return request(input, init)
    }

    const withGrants = { ...target, forwardGrants: grants }
    const pub = new WorkT3McpPublication(customRequest, () => now)
    await pub.refresh(withGrants)
    expect(grants.grants().map(g => g.clientId)).toEqual(['connect-client-1'])

    // Trigger rotation, then fail at /api/auth/pairing-token AFTER onClientRegistered ran for connect-client-2.
    now += 24 * DAY
    advance(24 * DAY)
    state.approvalDenied = true
    await expect(pub.refresh(withGrants)).rejects.toThrow('t3_pairing_code_unavailable')

    // Uncommitted grant for connect-client-2 is cleaned up; active grant for connect-client-1 remains intact.
    expect(clientSeq).toBe(2)
    expect(grants.grants().map(g => g.clientId)).toEqual(['connect-client-1'])
    expect(grants.consentRevision).toBe(1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('immediately revokes forward grants and bumps consentRevision on withdraw/clear even if native revoke fails', async () => {
  const dir = mkdtempSync(join(tmpdir(), 't3-mcp-revoke-grant-'))

  try {
    const { target, auth, request } = fixture()
    const grants = new ForwardGrantsStore({ root: dir, accountKey: target.accountKey, now: () => START })
    const withGrants = { ...target, forwardGrants: grants }
    const pub = new WorkT3McpPublication(request, () => START)

    await pub.refresh(withGrants)
    expect(grants.grants()).toHaveLength(1)
    expect(grants.consentRevision).toBe(1)

    // Delayed revoke for an earlier device enrollment must NOT revoke the current grant or bump revision.
    await pub.clear(withGrants, { revokedDeviceServiceId: 'earlier-device' })
    expect(grants.grants()).toHaveLength(1)
    expect(grants.consentRevision).toBe(1)

    // Even when native revoke fails, grants are cleared and mode-0600 file is rewritten immediately with bumped revision.
    auth.revokeSession.mockRejectedValueOnce(new Error('native revoke failed'))
    await expect(pub.clear(withGrants)).rejects.toThrow('t3_mcp_native_revoke_failed')

    expect(grants.grants()).toEqual([])
    expect(grants.consentRevision).toBe(2)
    expect(JSON.parse(readFileSync(grants.filePath, 'utf8'))).toEqual([])
    if (process.platform !== 'win32') {
      expect(lstatSync(grants.filePath).mode & 0o777).toBe(0o600)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('invalidates local forward grants immediately in clear() without waiting for a hanging work_t3_mcp_set', async () => {
  const dir = mkdtempSync(join(tmpdir(), 't3-mcp-immediate-revoke-'))

  try {
    const { target, request } = fixture()
    const grants = new ForwardGrantsStore({ root: dir, accountKey: target.accountKey, now: () => START })
    const withGrants = { ...target, forwardGrants: grants }
    const pub = new WorkT3McpPublication(request, () => START)

    let releaseRemoteSet!: () => void
    let remoteSetStarted!: () => void
    const setStarted = new Promise<void>(resolve => { remoteSetStarted = resolve })

    target.call.mockImplementationOnce(async operation => {
      expect(operation).toBe('work_t3_mcp_set')
      remoteSetStarted()
      await new Promise<void>(resolve => { releaseRemoteSet = resolve })
    })

    const refreshing = pub.refresh(withGrants)
    await setStarted
    expect(grants.grants()).toHaveLength(1)

    // Start clear() while work_t3_mcp_set is still hanging: local grants MUST be revoked synchronously
    // before awaiting the in-flight publication, while remote clear remains serialized behind it.
    const clearing = pub.clear(withGrants, {
      shell: { deviceServiceId: target.deviceServiceId, call: target.call }
    })

    expect(grants.grants()).toEqual([])
    expect(grants.consentRevision).toBe(2)
    expect(JSON.parse(readFileSync(grants.filePath, 'utf8'))).toEqual([])

    releaseRemoteSet()
    await Promise.all([refreshing, clearing])

    expect(grants.grants()).toEqual([])
    expect(grants.consentRevision).toBe(2)
    expect(target.call.mock.calls.map(([op]) => op)).toEqual(['work_t3_mcp_set', 'work_t3_mcp_clear'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('retries once on a transient tunnel probe TimeoutError with a 15s timeout before declaring unavailable', async () => {
  vi.useFakeTimers()
  try {
    const { target, request } = fixture()
    let probeCalls = 0
    const timeoutRequest: typeof fetch = async (input, init) => {
      const url = new URL(String(input))
      if (url.pathname === '/mcp') {
        probeCalls += 1
        if (probeCalls === 1) {
          throw new DOMException('probe timed out', 'TimeoutError')
        }
      }
      return request(input, init)
    }

    expect(WORK_T3_MCP_PROBE_TIMEOUT_MS).toBe(15_000)
    const pub = new WorkT3McpPublication(timeoutRequest, () => START)
    const refreshing = pub.refresh(target)
    await vi.advanceTimersByTimeAsync(500)
    await refreshing

    expect(probeCalls).toBe(2)
    expect(target.call).toHaveBeenCalledExactlyOnceWith('work_t3_mcp_set', expect.objectContaining({ credential: bearer(1) }))
    expect(pub.lastTunnelProbe(target.deviceServiceId)?.ok).toBe(true)
  } finally {
    vi.useRealTimers()
  }
})

it.each([true, false])('bounds cold tunnel timeouts and cancels the retry on stop (stop=%s)', async stop => {
  vi.useFakeTimers()
  try {
    const { target, request } = fixture()
    let probes = 0
    const pub = new WorkT3McpPublication(async (input, init) => {
      if (new URL(String(input)).pathname !== '/mcp') {return request(input, init)}
      probes++
      throw new DOMException('timeout', 'TimeoutError')
    }, () => START)
    const outcome = pub.refresh(target).catch((error: Error) => error.message)
    await vi.advanceTimersByTimeAsync(100)
    expect(probes).toBe(1)
    if (stop) {pub.stop()}
    await vi.advanceTimersByTimeAsync(10_000)
    expect(await outcome).toBe(stop ? undefined : 'work_t3_mcp_probe_unavailable')
    expect(probes).toBe(stop ? 1 : 2)
    expect(target.call).not.toHaveBeenCalled()
  } finally {
    vi.useRealTimers()
  }
})

it('immediately clears both active and rotation-grace grants on clear()/revokeAll()', async () => {
  const dir = mkdtempSync(join(tmpdir(), 't3-mcp-grace-revoke-'))
  try {
    const { target, request, advance } = fixture()
    let now = START
    let seq = 0
    const grants = new ForwardGrantsStore({ root: dir, accountKey: target.accountKey, now: () => now })
    const customRequest: typeof fetch = async (input, init) => {
      if (new URL(String(input)).pathname === '/oauth/mcp/register') {
        seq += 1
        return Response.json({ client_id: `rot-client-${seq}` })
      }
      return request(input, init)
    }

    const withGrants = { ...target, forwardGrants: grants }
    const pub = new WorkT3McpPublication(customRequest, () => now)
    await pub.refresh(withGrants)
    now += 24 * DAY
    advance(24 * DAY)
    await pub.refresh(withGrants)

    // Both old (grace) and new (active) grants exist immediately after routine rotation.
    expect(grants.grants().map(g => g.clientId)).toEqual(['rot-client-1', 'rot-client-2'])
    expect(grants.consentRevision).toBe(1)

    // Explicit clear() MUST immediately purge both active AND grace grants and bump consentRevision.
    const cleared = pub.clear(withGrants, { shell: { deviceServiceId: target.deviceServiceId, call: target.call } })
    expect(grants.grants()).toEqual([])
    expect(grants.consentRevision).toBe(2)
    await cleared
    expect(target.auth.revokeSession).toHaveBeenCalledWith(sessionId(1))
    expect(target.auth.revokeSession).toHaveBeenCalledWith(sessionId(2))
    expect(grants.grants()).toEqual([])
    expect(grants.consentRevision).toBe(2)
    expect(JSON.parse(readFileSync(grants.filePath, 'utf8'))).toEqual([])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
