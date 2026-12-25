import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { expect, it, vi } from 'vitest'

import type { PeerSessionBinding } from '../peer/binding'

import { ConnectorHttp } from './http'
import { ConnectorService } from './service'

const id = (n: number) => `68000000-0000-4000-8000-00000000000${n}`

const binding: PeerSessionBinding = {
  owner: id(1), callerKind: 'desktop', callerDeviceId: id(2), callerEnrollmentEpoch: 4, targetDeviceId: id(3),
  targetEnrollmentEpoch: 2, targetRouteEpoch: 3, targetEnvironmentId: id(4), assertionId: id(5), expiresAt: 1_800_000_090_000
}

it('authenticates the private channel and rejects browser and forged caller input', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'connector-http-'))

  const service = new ConnectorService(join(dir, 'receipts'), {
    current: () => true,
    resolve: async () => undefined,
    send: async () => '$never',
    read: async () => undefined,
    admit: async () => true
  })

  const http = new ConnectorHttp(service, 'fixture-secret')
  const endpoint = await http.start()

  try {
    expect((await fetch(endpoint, { method: 'POST' })).status).toBe(401)
    expect(
      (
        await fetch(endpoint, {
          method: 'POST',
          headers: { authorization: 'Bearer fixture-secret', origin: 'https://example.invalid' }
        })
      ).status
    ).toBe(404)
    expect(
      (
        await fetch(endpoint, {
          method: 'POST',
          headers: { authorization: 'Bearer fixture-secret' },
          body: JSON.stringify({
            caller: { threadId: 't', providerSessionId: 's', providerInstanceId: 'p', owner: 'forged' }
          })
        })
      ).status
    ).toBe(400)
  } finally {
    await http.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('authenticates peer verification and returns only the verified identity', async () => {
  const phone = { ...binding, callerKind: 'mobile', callerEnrollmentEpoch: 0 }
  const verify = vi.fn().mockResolvedValueOnce(binding).mockResolvedValueOnce(phone)
  const service = { cancel: vi.fn() } as unknown as ConnectorService
  const server = new ConnectorHttp(service, 'fixture', undefined, undefined, verify)
  const url = new URL('/desktop-peer/verify', await server.start())

  const post = (headers: Record<string, string>) => fetch(url, {
    method: 'POST', headers, body: JSON.stringify({ assertion: 'signed', environmentId: 'env', callerDeviceServiceId: 'forged' })
  })

  const auth = { authorization: 'Bearer fixture' }

  try {
    expect((await post({})).status).toBe(401)
    expect((await post({ ...auth, origin: 'https://example.invalid' })).status).toBe(404)
    expect(verify).not.toHaveBeenCalled()
    expect(await (await post(auth)).json()).toEqual({ ok: true, callerDeviceServiceId: id(2), ...binding })
    expect(verify).toHaveBeenCalledWith('signed', 'env')
    expect(await (await post(auth)).json()).toEqual({
      ok: true, callerDeviceServiceId: id(2), ...phone, mobileSessionRef: id(5)
    })
    expect((await post(auth)).status).toBe(401)
  } finally {
    await server.close()
  }
})

it('answers a peer check only with the platform decision, for an authenticated and complete binding', async () => {
  const check = vi.fn()
  const service = { cancel: vi.fn() } as unknown as ConnectorService
  const server = new ConnectorHttp(service, 'fixture', undefined, undefined, undefined, check)
  const url = new URL('/desktop-peer/check', await server.start())
  const auth = { authorization: 'Bearer fixture' }

  const post = (body: unknown = { version: 1, action: 'rpc', binding }, headers: Record<string, string> = auth) =>
    fetch(url, { method: 'POST', headers, body: JSON.stringify(body) })

  try {
    expect((await post(undefined, {})).status).toBe(401)
    expect((await post(undefined, { ...auth, origin: 'https://example.invalid' })).status).toBe(404)

    const { callerKind: _kind, ...unbound } = binding

    for (const body of [
      null, {}, { binding: id(2) }, { binding: unbound }, { binding: { ...binding, label: 'My Mac' } },
      { binding: { ...binding, callerEnrollmentEpoch: 0 } }, { binding, ok: true },
      { binding: { ...binding, callerId: id(9) } }, { binding, version: 2 }, { binding, action: '' }
    ]) {
      expect((await post(body && { version: 1, action: 'rpc', ...body })).status).toBe(400)
    }

    expect(check).not.toHaveBeenCalled()

    check.mockResolvedValueOnce('active').mockResolvedValueOnce({ revoked: 'epoch_changed' }).mockResolvedValueOnce('unavailable')
      .mockRejectedValueOnce(new Error('offline'))
    const active = await post()
    expect([active.status, await active.json()]).toEqual([200, { ok: true, status: 'current', assertionId: id(5) }])
    expect(check).toHaveBeenLastCalledWith(binding)
    const revoked = await post()
    expect([revoked.status, await revoked.json()]).toEqual([
      200, { ok: false, status: 'revoked', reason: 'epoch_changed', assertionId: id(5) }
    ])
    expect((await post()).status).toBe(503)
    expect((await post()).status).toBe(503)
    // Every action asks again.
    expect(check).toHaveBeenCalledTimes(4)

    // Work names the stored caller `callerId`, with the phone reference it was given.
    const { callerDeviceId, ...stored } = { ...binding, callerKind: 'mobile', callerEnrollmentEpoch: 0 }
    check.mockResolvedValueOnce('active')
    expect((await post({ version: 1, action: 'emit', binding: { ...stored, callerId: callerDeviceId, mobileSessionRef: id(5) } })).status)
      .toBe(200)
    expect(check).toHaveBeenLastCalledWith({ ...stored, callerDeviceId })
    expect((await post({ version: 1, action: 'emit', binding: { ...stored, callerId: callerDeviceId, mobileSessionRef: id(6) } })).status)
      .not.toBe(200)
  } finally {
    await server.close()
  }

  const older = new ConnectorHttp(service, 'fixture')
  const endpoint = new URL('/desktop-peer/check', await older.start())

  try {
    expect((await fetch(endpoint, { method: 'POST', headers: auth, body: '{}' })).status).toBe(404)
  } finally {
    await older.close()
  }
})

it('retires the old credential and fails closed across a replacement on the same account', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'connector-replacement-'))
  let reads = 0
  let unblockRead!: () => void

  const pendingRead = new Promise<void>(resolve => {
    unblockRead = resolve
  })

  let reading!: () => void

  const readStarted = new Promise<void>(resolve => {
    reading = resolve
  })

  let generation = 1
  const send = vi.fn(async () => '$question')

  const make = (bound: number, secret: string) =>
    new ConnectorHttp(
      new ConnectorService(join(dir, 'receipts'), {
        current: () => generation === bound,
        resolve: async () => ({ room: '!room:test', agent: '@agent:test' }),
        send,
        async read() {
          reads++

          if (bound === 1) {
            reading()
            await pendingRead
          }

          return { dataClass: 'non_google', body: 'answer' }
        },
        admit: async () => true
      }),
      secret
    )

  const old = make(1, 'old-fixture-secret')
  let replacement: ConnectorHttp | undefined
  const question = { agent: 'owned', question: 'hello', request_id: '6465392c-2c68-4b3b-ac27-9fdfdd9ddc82' }

  const ask = (endpoint: string, secret: string) =>
    fetch(endpoint, {
      method: 'POST',
      headers: { authorization: `Bearer ${secret}` },
      body: JSON.stringify({
        caller: { threadId: 'thread', providerSessionId: 'native', providerInstanceId: 'provider' },
        question,
        admission: 'e3aae2b0-4bed-4eda-8b16-61c8f593e031'
      })
    })

  try {
    const oldEndpoint = await old.start()
    const stale = ask(oldEndpoint, 'old-fixture-secret')
    await readStarted
    generation = 2
    unblockRead()
    expect(await (await stale).json()).toMatchObject({ state: 'cancelled' })
    await old.close()

    replacement = make(2, 'new-fixture-secret')
    const endpoint = await replacement.start()
    expect((await ask(endpoint, 'old-fixture-secret')).status).toBe(401)
    expect(await (await ask(endpoint, 'new-fixture-secret')).json()).toMatchObject({
      state: 'answered',
      answer: 'answer'
    })
    expect(reads).toBe(2)
    expect(send).toHaveBeenCalledTimes(1)
  } finally {
    unblockRead()
    await old.close()
    await replacement?.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('serves GET /native-consent only with valid connector bearer and no Origin header, returning 404 when unconfigured', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'connector-native-consent-'))
  const service = new ConnectorService(join(dir, 'receipts'), {
    current: () => true,
    resolve: async () => undefined,
    send: async () => '$never',
    read: async () => undefined,
    admit: async () => true
  })

  const grant = {
    clientId: 'connect-client-1',
    binding: {
      owner: 'owner-account-key',
      agent: 'atum-connect',
      generation: 'connect-v1',
      mac: 'mac-id-1',
      consent_revision: 1
    },
    actor: 'owner-account-key',
    audience: 'owner_schedule' as const,
    expiresAt: 1_750_000_000_000 + 86_400_000,
    enabled: true
  }
  let liveGrants = [grant]

  const unconfigured = new ConnectorHttp(service, 'fixture-secret')
  const configured = new ConnectorHttp(service, 'fixture-secret', undefined, () => liveGrants)

  try {
    const unconfiguredBase = new URL(await unconfigured.start()).origin
    const configuredBase = new URL(await configured.start()).origin

    // Without a configured reader: missing bearer -> 401; valid bearer -> 404.
    expect((await fetch(`${unconfiguredBase}/native-consent`)).status).toBe(401)
    expect(
      (await fetch(`${unconfiguredBase}/native-consent`, { headers: { authorization: 'Bearer fixture-secret' } })).status
    ).toBe(404)

    // With a configured reader: missing/wrong bearer -> 401; Origin header or wrong method -> 404.
    expect((await fetch(`${configuredBase}/native-consent`)).status).toBe(401)
    expect(
      (await fetch(`${configuredBase}/native-consent`, { headers: { authorization: 'Bearer wrong-secret' } })).status
    ).toBe(401)
    expect(
      (
        await fetch(`${configuredBase}/native-consent`, {
          headers: { authorization: 'Bearer fixture-secret', origin: 'https://example.invalid' }
        })
      ).status
    ).toBe(404)
    expect(
      (
        await fetch(`${configuredBase}/native-consent`, {
          method: 'POST',
          headers: { authorization: 'Bearer fixture-secret' }
        })
      ).status
    ).toBe(404)

    // Valid GET returns live grants with no-store cache control.
    const ok = await fetch(`${configuredBase}/native-consent`, {
      headers: { authorization: 'Bearer fixture-secret' }
    })
    expect(ok.status).toBe(200)
    expect(ok.headers.get('cache-control')).toBe('no-store')
    expect(await ok.json()).toEqual({ grants: [grant] })

    // Live revocation reflects immediately on the next GET.
    liveGrants = []
    const revoked = await fetch(`${configuredBase}/native-consent`, {
      headers: { authorization: 'Bearer fixture-secret' }
    })
    expect(revoked.status).toBe(200)
    expect(await revoked.json()).toEqual({ grants: [] })
  } finally {
    await unconfigured.close()
    await configured.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('reports slow or failing GET /native-consent without changing the normal wire contract', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'connector-native-consent-diag-'))

  const service = new ConnectorService(join(dir, 'receipts'), {
    current: () => true,
    resolve: async () => undefined,
    send: async () => '$never',
    read: async () => undefined,
    admit: async () => true
  })

  const diagnostics = vi.fn()
  let mode: 'fast' | 'slow' | 'throw' = 'fast'

  const server = new ConnectorHttp(
    service,
    'fixture-secret',
    undefined,
    () => {
      if (mode === 'throw') {
        throw new Error('grants_read_failed')
      }

      if (mode === 'slow') {
        const until = performance.now() + 30

        while (performance.now() < until) {
          // Simulate slow synchronous grant read.
        }
      }

      return []
    },
    undefined,
    undefined,
    {
      slowNativeConsentThresholdMs: 20,
      onSlowNativeConsent: diagnostics
    }
  )

  try {
    const base = new URL(await server.start()).origin
    const headers = { authorization: 'Bearer fixture-secret' }

    // Normal fast path: 200 and no diagnostic emitted.
    const fast = await fetch(`${base}/native-consent`, { headers })
    expect(fast.status).toBe(200)
    expect(await fast.json()).toEqual({ grants: [] })
    expect(diagnostics).not.toHaveBeenCalled()

    // Slow path: still returns 200, and invokes diagnostic hook.
    mode = 'slow'
    const slow = await fetch(`${base}/native-consent`, { headers })
    expect(slow.status).toBe(200)
    expect(await slow.json()).toEqual({ grants: [] })
    expect(diagnostics).toHaveBeenCalledTimes(1)
    expect(diagnostics.mock.calls[0][0]).toMatchObject({ status: 200, error: false })
    expect(diagnostics.mock.calls[0][0].durationMs).toBeGreaterThanOrEqual(20)

    // Throwing reader: returns 503 and invokes diagnostic hook with error=true.
    mode = 'throw'
    diagnostics.mockImplementationOnce(() => {
      throw new Error('log_sink_failed')
    })
    const failed = await fetch(`${base}/native-consent`, { headers })
    expect(failed.status).toBe(503)
    expect(await failed.json()).toEqual({ error: 'unavailable' })
    expect(diagnostics).toHaveBeenCalledTimes(2)
    expect(diagnostics.mock.calls[1][0]).toMatchObject({ status: 503, error: true })
  } finally {
    await server.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('guards reply() when the client disconnects before an async handler responds', async () => {
  let releaseVerify!: () => void
  let markStarted!: () => void
  const verifyStarted = new Promise<void>(resolve => {
    markStarted = resolve
  })
  const service = { cancel: vi.fn() } as unknown as ConnectorService
  const verify = vi.fn(async () => {
    markStarted()
    await new Promise<void>(done => {
      releaseVerify = done
    })

    return binding
  })

  const server = new ConnectorHttp(service, 'fixture-secret', undefined, undefined, verify)
  const url = new URL('/desktop-peer/verify', await server.start())

  try {
    const abort = new AbortController()
    const pending = fetch(url, {
      method: 'POST',
      headers: { authorization: 'Bearer fixture-secret' },
      body: JSON.stringify({ assertion: 'signed', environmentId: 'env' }),
      signal: abort.signal
    }).catch(() => undefined)

    await verifyStarted
    abort.abort()
    await pending
    releaseVerify()
    await new Promise(done => setTimeout(done, 20))

    // Server stays healthy after the disconnected client's handler finishes.
    const followUp = await fetch(url, { method: 'POST' })
    expect(followUp.status).toBe(401)
  } finally {
    await server.close()
  }
})
