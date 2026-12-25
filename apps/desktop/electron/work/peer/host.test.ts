import { randomUUID } from 'node:crypto'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { WorkManagedLinkOwner } from '../sidecar/managed-link'
import { memorySecretStore } from '../sidecar/t3-mcp-session'
import { deviceServiceCall } from '../surface/platform'

import { PeerHost, type PeerHostOptions } from './host'
import { setPeerHost } from './platform'
import { createPeerProver } from './proof'
import { fixturePeerSigner } from './signer.fixture'

const start = 1_800_000_000_000
const signed = { contract: '1.1', proof: expect.objectContaining({ signature: expect.any(String) }) }
const identity = { deviceServiceId: randomUUID(), owner: randomUUID(), enrollmentEpoch: 2, routeEpoch: 4 }
const environmentId = randomUUID()
const prove = createPeerProver(identity, fixturePeerSigner().signer, () => start)
const workOrigin = 'http://127.0.0.1:43210'
const endpoint = 'https://api.atumplatform.com/api/matrix/v1/device-services'

function setup(overrides: Partial<PeerHostOptions> = {}) {
  const state = { now: start, live: true, tunnelHostname: 'mac.atumplatform.com' }

  const ownerFetch = vi.fn<typeof fetch>(async url => {
    if (url === workOrigin + '/api/connect/link-state') {
      return Response.json({ linked: true, tunnelHostname: state.tunnelHostname })
    }

    if (url === workOrigin + '/.well-known/t3/environment') {return Response.json({ environmentId })}

    throw new Error('unexpected request')
  })

  const tunnelFetch = vi.fn<typeof fetch>(async url => {
    if (url === `https://${state.tunnelHostname}/.well-known/t3/environment`) {
      return Response.json({ environmentId })
    }

    throw new Error(`unexpected external probe: ${String(url)}`)
  })

  const platform = vi.fn<typeof fetch>(async (_, init) => {
    const body = JSON.parse(String(init?.body))

    return Response.json({ ...body, ok: true, enrollmentEpoch: 2, cleared: true })
  })

  const call = deviceServiceCall({ endpoint, bearer: async () => 'owner', fetch: platform })
  const cleanup = vi.fn()
  const link = new WorkManagedLinkOwner(ownerFetch, () => state.now, cleanup)

  const options: PeerHostOptions = {
    link, identity, call, prove, accountKey: 'account', store: memorySecretStore(), workOrigin, ownerFetch,
    tunnelFetch, assertion: async () => 'unused', current: () => state.live,
    random: () => 0.5,
    ...overrides
  }

  const host = new PeerHost(options, () => state.now)

  return { host, state, options, link, cleanup, platform, call, tunnelFetch, ownerFetch }
}

describe('personal desktop peer publication', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('publishes a 45 minute lease, renews after 20 minutes, on wake and on endpoint change', async () => {
    const { host, state, platform, call, tunnelFetch } = setup()

    await Promise.all([host.refresh(), host.refresh()])
    expect(tunnelFetch).toHaveBeenCalledTimes(1)
    expect(tunnelFetch).toHaveBeenCalledWith(
      'https://mac.atumplatform.com/.well-known/t3/environment',
      expect.objectContaining({ method: 'GET', credentials: 'omit', redirect: 'error' })
    )
    expect(platform).toHaveBeenCalledTimes(1)
    expect(platform).toHaveBeenCalledWith(endpoint, expect.objectContaining({
      headers: expect.objectContaining({ authorization: 'Bearer owner' }), method: 'POST', redirect: 'error'
    }))
    expect(JSON.parse(String(platform.mock.calls[0][1]?.body))).toEqual({
      operation: 'work_desktop_peer_host_set', deviceServiceId: identity.deviceServiceId, environmentId,
      routeEpoch: 4, expiresAtMs: start + 45 * 60_000, endpoint: 'https://mac.atumplatform.com', ...signed
    })
    expect(host.binding()).toEqual({ ...identity, environmentId })
    state.now += 19 * 60_000
    await host.refresh()
    expect(platform).toHaveBeenCalledTimes(1)
    state.now += 60_000
    await host.refresh()
    await host.refresh(true)
    state.tunnelHostname = 'rotated.trycloudflare.com'
    await host.refresh()
    expect(platform).toHaveBeenCalledTimes(4)
    expect(JSON.parse(String(platform.mock.calls[3][1]?.body)).endpoint).toBe('https://' + state.tunnelHostname)
    state.now += 45 * 60_000
    expect(host.binding()).toBeUndefined()
    await host.stop(call)
    expect(JSON.parse(String(platform.mock.calls[4][1]?.body))).toEqual({
      operation: 'work_desktop_peer_host_clear', deviceServiceId: identity.deviceServiceId, ...signed
    })
  })

  it('re-probes a tunnel change that races an active lease write', async () => {
    const { platform, host, state } = setup()

    platform.mockImplementationOnce(async (_, init) => {
      state.tunnelHostname = 'new.atumplatform.com'
      void host.refresh(true)

      return Response.json({ ...JSON.parse(String(init?.body)), ok: true, enrollmentEpoch: 2 })
    })
    await host.refresh()
    expect(platform).toHaveBeenCalledTimes(2)
    expect(JSON.parse(String(platform.mock.calls[1][1]?.body)).endpoint).toBe('https://new.atumplatform.com')
  })

  it('holds the link independently and immediately fences stale local bindings', async () => {
    const { state, options, link, cleanup, host, call } = setup()
    await link.hold('mcp', { ...options, signal: new AbortController().signal })
    await host.refresh()
    expect(link.holders('account')).toEqual(['mcp', 'peer'])
    await link.release('mcp', { accountKey: 'account' })
    expect(cleanup).not.toHaveBeenCalled()
    state.live = false
    expect(host.binding()).toBeUndefined()
    await host.stop(call)
    expect(link.holders('account')).toEqual([])
    expect(cleanup).toHaveBeenCalledOnce()
  })

  it('orders clear after an in-flight write on sign-out and never reopens admission', async () => {
    const { platform, host, call } = setup()
    await host.refresh()
    let finish!: () => void
    platform.mockImplementationOnce(async (_, init) => {
      await new Promise<void>(resolve => {finish = resolve})

      return Response.json({ ...JSON.parse(String(init?.body)), ok: true, enrollmentEpoch: 2 })
    })
    const pending = host.refresh(true)
    await vi.waitFor(() => expect(finish).toBeDefined())
    const stopped = host.stop(call)
    expect(host.binding()).toBeUndefined()
    expect(platform).toHaveBeenCalledTimes(2)
    finish()
    await Promise.all([stopped, pending])
    expect(host.binding()).toBeUndefined()
    expect(platform.mock.calls[2][1]?.body).toContain('work_desktop_peer_host_clear')
  })

  it('rejects invalid request expiry, unsupported Platform, wrong epoch and untrusted tunnels', async () => {
    const { state, call, platform, host } = setup()
    const input = { ...identity, environmentId, endpoint: 'https://mac.atumplatform.com' }

    for (const expiresAtMs of [start, start + 3_600_001]) {
      await expect(setPeerHost(call, prove, { ...input, expiresAtMs }, 2, start)).rejects.toThrow()
    }

    expect(platform).not.toHaveBeenCalled()
    platform.mockResolvedValueOnce(new Response(null, { status: 400 }))
      .mockImplementationOnce(async (_, init) => Response.json({
        ...JSON.parse(String(init?.body)), ok: true, enrollmentEpoch: 3
      }))
    await host.refresh()
    expect(host.binding()).toBeUndefined()
    await host.refresh()
    expect(host.binding()).toBeUndefined()
    state.tunnelHostname = 'mac.example.invalid'
    await host.refresh()
    expect(host.binding()).toBeUndefined()
    expect(platform).toHaveBeenCalledTimes(2)
  })

  it('gates publication on external tunnel readiness, retries transient 530/502/network failures, and publishes once recovered', async () => {
    vi.useFakeTimers()
    const { host, platform, tunnelFetch, call } = setup({ tunnelRetryDelaysMs: [1_000, 2_000, 4_000] })

    tunnelFetch
      .mockResolvedValueOnce(new Response(null, { status: 530 }))
      .mockResolvedValueOnce(new Response(null, { status: 502 }))
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(Response.json({ environmentId }))

    await host.refresh()
    expect(tunnelFetch).toHaveBeenCalledTimes(1)
    expect(platform).not.toHaveBeenCalled()
    expect(host.binding()).toBeUndefined()

    await vi.advanceTimersByTimeAsync(1_000)
    expect(tunnelFetch).toHaveBeenCalledTimes(2)
    expect(platform).not.toHaveBeenCalled()
    expect(host.binding()).toBeUndefined()

    await vi.advanceTimersByTimeAsync(2_000)
    expect(tunnelFetch).toHaveBeenCalledTimes(3)
    expect(platform).not.toHaveBeenCalled()
    expect(host.binding()).toBeUndefined()

    await vi.advanceTimersByTimeAsync(4_000)
    expect(tunnelFetch).toHaveBeenCalledTimes(4)
    expect(platform).toHaveBeenCalledTimes(1)
    expect(JSON.parse(String(platform.mock.calls[0][1]?.body))).toMatchObject({
      operation: 'work_desktop_peer_host_set',
      environmentId,
      endpoint: 'https://mac.atumplatform.com'
    })
    expect(host.binding()).toEqual({ ...identity, environmentId })
    expect(vi.getTimerCount()).toBe(0)

    await host.stop(call)
  })

  it('rejects external tunnel probes with mismatched environmentId, redirects, or 4xx without calling setPeerHost or retrying', async () => {
    vi.useFakeTimers()
    const { host, platform, tunnelFetch } = setup({ tunnelRetryDelaysMs: [1_000, 2_000] })

    const redirected = Response.json({ environmentId })
    Object.defineProperty(redirected, 'redirected', { value: true })

    const responses: Array<() => Promise<Response>> = [
      async () => Response.json({ environmentId: randomUUID() }),
      async () => new Response(null, { status: 302, headers: { location: 'https://other.example' } }),
      async () => redirected,
      async () => {
        throw new TypeError('fetch failed', { cause: new Error('unexpected redirect') })
      },
      async () => new Response(null, { status: 404 })
    ]

    for (const responder of responses) {
      tunnelFetch.mockImplementationOnce(responder)
      await host.refresh(true)
      expect(platform).not.toHaveBeenCalled()
      expect(host.binding()).toBeUndefined()
      expect(vi.getTimerCount()).toBe(0)
    }

    await vi.advanceTimersByTimeAsync(10_000)
    expect(tunnelFetch).toHaveBeenCalledTimes(responses.length)
    expect(platform).not.toHaveBeenCalled()
  })

  it('clears published peer host on suspend, fences in-flight publish from calling setPeerHost, and re-publishes on resume', async () => {
    vi.useFakeTimers()
    const { host, platform, tunnelFetch, call, link } = setup({ tunnelRetryDelaysMs: [1_000, 2_000] })

    // Initial publication succeeds.
    await host.refresh()
    expect(platform).toHaveBeenCalledTimes(1)
    expect(host.binding()).toEqual({ ...identity, environmentId })

    // Start a forced refresh whose external probe stays in flight when suspend arrives.
    let probeSignal: AbortSignal | undefined
    let finishProbe!: (response: Response) => void
    tunnelFetch.mockImplementationOnce(async (_url, init) => {
      probeSignal = init?.signal ?? undefined

      return new Promise<Response>(resolve => {finishProbe = resolve})
    })

    const inFlight = host.refresh(true)
    await vi.waitFor(() => expect(finishProbe).toBeDefined())

    const suspended = host.suspend(call)
    expect(host.binding()).toBeUndefined()
    expect(probeSignal?.aborted).toBe(true)

    // Even if the mock resolves with 200 after suspend, setPeerHost MUST NOT be called.
    finishProbe(Response.json({ environmentId }))
    await Promise.all([suspended, inFlight])

    expect(platform).toHaveBeenCalledTimes(2)
    expect(JSON.parse(String(platform.mock.calls[1][1]?.body))).toEqual({
      operation: 'work_desktop_peer_host_clear',
      deviceServiceId: identity.deviceServiceId,
      ...signed
    })
    // Suspend must keep the managed link held so cloudflared reconnects on wake.
    expect(link.holders('account')).toEqual(['peer'])

    // Refresh while suspended is ignored.
    await host.refresh(true)
    expect(platform).toHaveBeenCalledTimes(2)

    // Resume triggers re-probe: initial 530 blackout does not publish, retry publishes once 200 returns.
    tunnelFetch
      .mockResolvedValueOnce(new Response(null, { status: 530 }))
      .mockResolvedValueOnce(Response.json({ environmentId }))
    host.resume()
    await host.refresh(true)
    expect(platform).toHaveBeenCalledTimes(2)
    expect(host.binding()).toBeUndefined()

    await vi.advanceTimersByTimeAsync(1_000)
    expect(platform).toHaveBeenCalledTimes(3)
    expect(JSON.parse(String(platform.mock.calls[2][1]?.body))).toMatchObject({
      operation: 'work_desktop_peer_host_set',
      environmentId
    })
    expect(host.binding()).toEqual({ ...identity, environmentId })

    await host.stop(call)
  })

  it('does not call clearPeerHost on suspend if never published and cancels pending retries', async () => {
    vi.useFakeTimers()
    const { host, platform, tunnelFetch, call } = setup({ tunnelRetryDelaysMs: [1_000, 2_000] })

    tunnelFetch.mockResolvedValueOnce(new Response(null, { status: 530 }))
    await host.refresh()
    expect(vi.getTimerCount()).toBe(1)
    expect(platform).not.toHaveBeenCalled()

    await host.suspend(call)
    expect(vi.getTimerCount()).toBe(0)
    expect(platform).not.toHaveBeenCalled()

    tunnelFetch.mockResolvedValue(Response.json({ environmentId }))
    await vi.advanceTimersByTimeAsync(10_000)
    expect(tunnelFetch).toHaveBeenCalledTimes(1)
    expect(platform).not.toHaveBeenCalled()
  })

  it('aborts pending wake retries on stop and account switch with zero leaked timers or late setPeerHost', async () => {
    vi.useFakeTimers()

    // Case 1: stop() clears pending retry timer immediately and never publishes later.
    const first = setup({ tunnelRetryDelaysMs: [1_000, 2_000] })
    first.tunnelFetch.mockResolvedValueOnce(new Response(null, { status: 530 }))
    await first.host.refresh()
    expect(vi.getTimerCount()).toBe(1)

    await first.host.stop(first.call)
    expect(vi.getTimerCount()).toBe(0)

    first.tunnelFetch.mockResolvedValue(Response.json({ environmentId }))
    await vi.advanceTimersByTimeAsync(30_000)
    expect(first.tunnelFetch).toHaveBeenCalledTimes(1)
    expect(first.platform).not.toHaveBeenCalled()

    // Case 2: account switch / sign-out (`current()` flips false) prevents retry from probing or publishing.
    const second = setup({ tunnelRetryDelaysMs: [1_000, 2_000] })
    second.tunnelFetch.mockResolvedValueOnce(new Response(null, { status: 530 }))
    await second.host.refresh()
    expect(vi.getTimerCount()).toBe(1)

    second.state.live = false
    second.tunnelFetch.mockResolvedValue(Response.json({ environmentId }))
    await vi.advanceTimersByTimeAsync(30_000)
    expect(second.tunnelFetch).toHaveBeenCalledTimes(1)
    expect(second.platform).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('orders a rapid wake behind the old set and its clear, even if the set outlasts the sleep budget', async () => {
    vi.useFakeTimers()
    const { host, platform, call } = setup({ suspendClearTimeoutMs: 500 })
    let finishSet!: () => void
    let finishClear!: () => void
    platform.mockImplementationOnce(async (_, init) => {
      await new Promise<void>(resolve => {finishSet = resolve})

      return Response.json({ ...JSON.parse(String(init?.body)), ok: true, enrollmentEpoch: 2 })
    }).mockImplementationOnce(async () => {
      await new Promise<void>(resolve => {finishClear = resolve})

      return Response.json({ ok: true, cleared: true })
    })
    const pending = host.refresh()
    await vi.advanceTimersByTimeAsync(0)
    const suspended = host.suspend(call)
    host.resume()
    const wake = host.refresh(true)
    await vi.advanceTimersByTimeAsync(501)
    await suspended
    expect(platform).toHaveBeenCalledOnce()
    finishSet()
    await vi.advanceTimersByTimeAsync(0)
    expect(platform).toHaveBeenCalledTimes(2)
    expect(platform.mock.calls[1][1]?.body).toContain('work_desktop_peer_host_clear')
    finishClear()
    await Promise.all([pending, wake])
    expect(platform.mock.calls[2][1]?.body).toContain('work_desktop_peer_host_set')
    expect(host.binding()).toEqual({ ...identity, environmentId })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('fences an expired clear before wake and ignores its late result when deciding the final stop clear', async () => {
    vi.useFakeTimers()
    const { host, platform, call, link } = setup({ suspendClearTimeoutMs: 500 })
    await host.refresh()
    let finishClear!: () => void
    let clearSignal!: AbortSignal
    const suspended = host.suspend(async (_operation, _body, signal) => {
      clearSignal = signal
      await new Promise<void>(resolve => {finishClear = resolve})

      return { ok: true, cleared: true }
    })
    host.resume()
    const wake = host.refresh(true)
    await vi.advanceTimersByTimeAsync(499)
    expect(platform).toHaveBeenCalledOnce()
    expect(clearSignal.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await Promise.all([suspended, wake])
    expect(clearSignal.aborted).toBe(true)
    expect(platform).toHaveBeenCalledTimes(2)
    finishClear()
    await vi.advanceTimersByTimeAsync(0)
    await host.stop(call)
    expect(platform.mock.calls[2][1]?.body).toContain('work_desktop_peer_host_clear')
    expect(link.holders('account')).toEqual([])
    expect(vi.getTimerCount()).toBe(0)
  })

  it('releases on stop but waits for a pending suspend clear before retrying a failed withdrawal', async () => {
    vi.useFakeTimers()
    const { host, platform, call, link } = setup()
    await host.refresh()
    let failClear!: () => void
    const suspended = host.suspend(() => new Promise((_resolve, reject) => {failClear = () => reject(new Error('offline'))}))
    await vi.advanceTimersByTimeAsync(0)
    const stopped = host.stop(call)
    await vi.advanceTimersByTimeAsync(0)
    expect(link.holders('account')).toEqual([])
    expect(platform).toHaveBeenCalledOnce()
    failClear()
    await Promise.all([suspended, stopped])
    expect(platform.mock.calls[1][1]?.body).toContain('work_desktop_peer_host_clear')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('retries a broken 200 body and cancels oversized environment responses', async () => {
    vi.useFakeTimers()
    const { host, tunnelFetch, platform } = setup({ tunnelRetryDelaysMs: [100] })
    const broken = new ReadableStream({ start(controller) {controller.error(new TypeError('terminated'))} })
    const cancel = vi.fn()
    const oversized = new ReadableStream({ start(controller) {controller.enqueue(new Uint8Array(65_537))}, cancel })
    tunnelFetch.mockResolvedValueOnce(new Response(broken)).mockResolvedValueOnce(new Response(oversized))
    await host.refresh()
    await vi.advanceTimersByTimeAsync(100)
    expect(tunnelFetch).toHaveBeenCalledTimes(2)
    expect(cancel).toHaveBeenCalledOnce()
    expect(platform).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })

  it('orders suspend clear after an already in-flight setPeerHost and never advertises after suspend', async () => {
    const { host, platform, call } = setup()
    let finishSet!: () => void

    platform.mockImplementationOnce(async (_, init) => {
      await new Promise<void>(resolve => {finishSet = resolve})

      return Response.json({ ...JSON.parse(String(init?.body)), ok: true, enrollmentEpoch: 2 })
    })

    const pending = host.refresh()
    await vi.waitFor(() => expect(finishSet).toBeDefined())

    const suspended = host.suspend(call)
    expect(host.binding()).toBeUndefined()
    // Clear must wait for the already in-flight setPeerHost before sending work_desktop_peer_host_clear.
    expect(platform).toHaveBeenCalledTimes(1)

    finishSet()
    await Promise.all([suspended, pending])

    expect(host.binding()).toBeUndefined()
    expect(platform).toHaveBeenCalledTimes(2)
    expect(JSON.parse(String(platform.mock.calls[0][1]?.body)).operation).toBe('work_desktop_peer_host_set')
    expect(JSON.parse(String(platform.mock.calls[1][1]?.body)).operation).toBe('work_desktop_peer_host_clear')
  })

  it('retries when managed link has no tunnelOrigin yet and when ownerFetch/setPeerHost hit transient 5xx/network errors, but never retries permanent 4xx', async () => {
    vi.useFakeTimers()
    const { host, platform, ownerFetch, link, call } = setup({ tunnelRetryDelaysMs: [500, 1_000, 2_000, 4_000] })

    // 1. Link not ready yet (missing tunnelOrigin) -> schedules retry instead of throwing ZodError.
    vi.spyOn(link, 'hold').mockResolvedValueOnce({ tunnelOrigin: undefined } as unknown as Awaited<ReturnType<typeof link.hold>>)

    // 2. Next attempt: link succeeds, ownerFetch /.well-known/t3/environment fails transiently with 503.
    let envCalls = 0
    ownerFetch.mockImplementation(async url => {
      if (url === workOrigin + '/api/connect/link-state') {
        return Response.json({ linked: true, tunnelHostname: 'mac.atumplatform.com' })
      }

      if (url === workOrigin + '/.well-known/t3/environment') {
        envCalls += 1

        if (envCalls === 1) {return new Response(null, { status: 503 })}

        return Response.json({ environmentId })
      }

      throw new Error(`unexpected request: ${String(url)}`)
    })

    // 3. Next attempt: setPeerHost fails transiently with 503.
    platform.mockResolvedValueOnce(new Response(null, { status: 503 }))
    // 4. Next attempt: setPeerHost fails transiently with network TypeError.
    platform.mockRejectedValueOnce(new TypeError('fetch failed'))

    await host.refresh()
    expect(host.binding()).toBeUndefined()
    expect(vi.getTimerCount()).toBe(1)

    await vi.advanceTimersByTimeAsync(500)
    expect(host.binding()).toBeUndefined()
    expect(envCalls).toBe(1)
    expect(platform).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(1)

    await vi.advanceTimersByTimeAsync(1_000)
    expect(host.binding()).toBeUndefined()
    expect(platform).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(1)

    await vi.advanceTimersByTimeAsync(2_000)
    expect(host.binding()).toBeUndefined()
    expect(platform).toHaveBeenCalledTimes(2)
    expect(vi.getTimerCount()).toBe(1)

    await vi.advanceTimersByTimeAsync(4_000)
    expect(platform).toHaveBeenCalledTimes(3)
    expect(host.binding()).toEqual({ ...identity, environmentId })
    expect(vi.getTimerCount()).toBe(0)

    // Permanent 403 refusal must NOT schedule a retry.
    platform.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'caller_denied' }), { status: 403 }))
    await host.refresh(true)
    expect(host.binding()).toBeUndefined()
    expect(vi.getTimerCount()).toBe(0)

    await host.stop(call)
  })
})
