import { expect, it, vi } from 'vitest'

import { ensureConnectMcpUrl } from './connect-endpoint'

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

const LOCAL = 'http://127.0.0.1:12345'
const RELAY = 'https://relay.atumplatform.com'

function fixture() {
  const records: { url: string; init?: RequestInit }[] = []
  const state = { linked: false, linkRevoked: false, linkableHere: true, tunnelHostname: undefined as string | undefined }
  let current = true
  const link = {
    ok: true, environmentId: 'env-1', relayIssuer: RELAY, cloudUserId: 'owner-1',
    environmentCredential: 'env-secret', cloudMintPublicKey: 'mint-public-key',
    endpoint: { providerKind: 'cloudflare_tunnel' },
    endpointRuntime: { providerKind: 'cloudflare_tunnel', connectorToken: 'connector-secret' }
  }
  const record = (input: RequestInfo | URL, init?: RequestInit) => {
    records.push({ url: String(input), init })

    return new URL(String(input)).pathname
  }
  const ownerFetch: typeof fetch = async (input, init) => {
    switch (record(input, init)) {
      case '/api/connect/link-state': return Response.json(state)
      case '/.well-known/t3/environment': return Response.json({ environmentId: 'env-1' })
      case '/api/connect/link-proof': return Response.json('native-proof')
      case '/api/connect/relay-config':
        Object.assign(state, { linked: true, tunnelHostname: 'mac.example.test' })

        return Response.json({ ok: true })
      default: throw new Error('unexpected Work request')
    }
  }
  const relayFetch: typeof fetch = async (input, init) => {
    switch (record(input, init)) {
      case '/v1/client/environment-link-challenges': return Response.json({ challenge: 'native-challenge' })
      case '/v1/client/environment-links': return Response.json(link)
      default: throw new Error('unexpected relay request')
    }
  }
  const assertion = vi.fn(async () => 'owner-assertion')
  const disconnect = vi.fn(async () => {})
  let remembered = false
  const rememberLink = vi.fn(() => { remembered = true })

  return {
    records, state, link, assertion, disconnect, rememberLink, retire: () => { current = false },
    options: { origin: LOCAL, ownerFetch, relayFetch, assertion, disconnect, canLink: () => !remembered, rememberLink, current: () => current, signal: new AbortController().signal }
  }
}

it('links an unlinked Work instance through native T3 endpoints and then reads its assigned hostname', async () => {
  const { options, records, assertion, disconnect, link, rememberLink } = fixture()
  expect(await ensureConnectMcpUrl(options)).toBe('https://mac.example.test/mcp')
  expect(disconnect).not.toHaveBeenCalled()
  expect(assertion).toHaveBeenCalledTimes(2)
  expect(rememberLink).toHaveBeenCalledOnce()
  expect(records.map(row => row.url)).toEqual([
    `${LOCAL}/api/connect/link-state`,
    `${LOCAL}/.well-known/t3/environment`,
    `${RELAY}/v1/client/environment-link-challenges`,
    `${LOCAL}/api/connect/link-proof`,
    `${RELAY}/v1/client/environment-links`,
    `${LOCAL}/api/connect/relay-config`,
    `${LOCAL}/api/connect/link-state`
  ])
  for (const { url, init } of records) {
    const isRelay = url.startsWith(RELAY)
    expect(init).toMatchObject({ redirect: 'error', credentials: isRelay ? 'omit' : 'include' })
    expect(new Headers(init?.headers).get('authorization')).toBe(isRelay ? 'Bearer owner-assertion' : null)
  }
  const body = (i: number) => JSON.parse(String(records[i]?.init?.body))
  expect(body(2)).toMatchObject({ managedTunnelsEnabled: true })
  expect(body(3)).toEqual({
    challenge: 'native-challenge', relayIssuer: RELAY,
    endpoint: { providerKind: 'cloudflare_tunnel', httpBaseUrl: LOCAL, wsBaseUrl: 'ws://127.0.0.1:12345' },
    origin: { localHttpHost: '127.0.0.1', localHttpPort: 12345 }
  })
  expect(body(4)).toMatchObject({ proof: 'native-proof', managedTunnelsEnabled: true })
  expect(body(5)).toEqual({
    relayUrl: RELAY, relayIssuer: RELAY, cloudUserId: link.cloudUserId,
    environmentCredential: link.environmentCredential, cloudMintPublicKey: link.cloudMintPublicKey,
    endpointRuntime: link.endpointRuntime
  })
})

it('uses a linked hostname and waits for a pending tunnel without creating another link', async () => {
  const { options, state, records, assertion, disconnect } = fixture()
  state.linked = true
  expect(await ensureConnectMcpUrl(options)).toBeUndefined()
  state.tunnelHostname = 'mac.example.test'
  expect(await ensureConnectMcpUrl(options)).toBe('https://mac.example.test/mcp')
  expect(assertion).not.toHaveBeenCalled()
  expect(disconnect).not.toHaveBeenCalled()
  expect(records).toHaveLength(2)
})

it('rereads a linked managed tunnel while its hostname is being assigned', async () => {
  vi.useFakeTimers()
  try {
    const { options, assertion, disconnect } = fixture()
    let calls = 0
    const read = vi.fn<typeof fetch>(async () => Response.json({
      linked: true, managedTunnelActive: true,
      tunnelHostname: ++calls >= 6 ? 'mac.example.test' : undefined
    }))

    const connecting = ensureConnectMcpUrl({ ...options, ownerFetch: read })
    for (const wait of [250, 500, 1_000, 1_500, 2_000]) {
      await vi.advanceTimersByTimeAsync(wait)
    }

    expect(await connecting).toBe('https://mac.example.test/mcp')
    expect(read).toHaveBeenCalledTimes(6)
    expect(assertion).not.toHaveBeenCalled()
    expect(disconnect).not.toHaveBeenCalled()
  } finally {
    vi.useRealTimers()
  }
})

it('stops polling a pending tunnel when the account leaves', async () => {
  vi.useFakeTimers()
  try {
    const { options } = fixture()
    const controller = new AbortController()
    const ownerFetch = vi.fn<typeof fetch>(async () => Response.json({ linked: true, managedTunnelActive: true }))
    const connecting = ensureConnectMcpUrl({ ...options, ownerFetch, signal: controller.signal })

    await vi.advanceTimersByTimeAsync(250)
    expect(ownerFetch).toHaveBeenCalledTimes(2)

    controller.abort()
    await expect(connecting).rejects.toMatchObject({ name: 'AbortError' })
    expect(ownerFetch).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
  }
})

it('withdraws publication on revocation or when the caller denies linking', async () => {
  const { options, state, disconnect, assertion, rememberLink } = fixture()
  Object.assign(state, { linked: true, linkRevoked: true, tunnelHostname: 'mac.example.test' })
  expect(await ensureConnectMcpUrl(options)).toBeUndefined()
  expect(disconnect).toHaveBeenCalledExactlyOnceWith('revoked')
  expect(assertion).not.toHaveBeenCalled()

  disconnect.mockClear()
  rememberLink()
  Object.assign(state, { linked: false, linkRevoked: false, linkableHere: true, tunnelHostname: undefined })
  expect(await ensureConnectMcpUrl(options)).toBeUndefined()
  expect(disconnect).toHaveBeenCalledExactlyOnceWith('unlinked')
  expect(assertion).not.toHaveBeenCalled()
})

it('rechecks revocation after the relay exchange before writing a recovered config', async () => {
  const { options, state, disconnect, records } = fixture()

  const result = await ensureConnectMcpUrl({
    ...options, canLink: () => 'recover', relayFetch: async (input, init) => {
      const response = await options.relayFetch(input, init)

      if (String(input).endsWith('/environment-links')) {state.linkRevoked = true}

      return response
    }
  })

  expect(result).toBeUndefined()
  expect(disconnect).toHaveBeenCalledExactlyOnceWith('revoked')
  expect(records.some(row => row.url.endsWith('/relay-config'))).toBe(false)
})

it('refuses non-loopback Work, an unexpected environment and a stale account', async () => {
  const { options, records, link, assertion, retire } = fixture()
  await expect(ensureConnectMcpUrl({ ...options, origin: 'https://external.example.test' })).rejects.toThrow('work_connect_unavailable')
  expect(records).toHaveLength(0)

  link.environmentId = 'different-env'
  await expect(ensureConnectMcpUrl(options)).rejects.toThrow('work_connect_invalid_link')
  expect(records.some(row => row.url.endsWith('/relay-config'))).toBe(false)

  records.splice(0)
  assertion.mockImplementationOnce(async () => { retire(); return 'stale-assertion' })
  await expect(ensureConnectMcpUrl(options)).rejects.toThrow('work_account_changed')
  expect(records.every(row => row.url.startsWith(LOCAL))).toBe(true)
})
