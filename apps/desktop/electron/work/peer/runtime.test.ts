import { randomUUID } from 'node:crypto'

import { describe, expect, it, vi } from 'vitest'

import { deviceServiceCall } from '../surface/platform'

import { type Peer, type PeerCall } from './platform'
import { createPeerProver } from './proof'
import { WorkPeerRuntime } from './runtime'
import { fixturePeerSigner } from './signer.fixture'

const deviceServiceId = randomUUID()
const start = 1_800_000_000_000

const prove = createPeerProver(
  { owner: randomUUID(), deviceServiceId, enrollmentEpoch: 3 }, fixturePeerSigner().signer, () => start
)

const peer: Peer = {
  deviceServiceId: randomUUID(), displayName: 'My Mac', enrollmentEpoch: 2, livenessState: 'online',
  lastSeenAt: null, reachable: true, endpoint: 'https://mac.trycloudflare.com', environmentId: randomUUID(),
  routeEpoch: 4, expiresAtMs: start + 300_000
}

const minted = {
  assertion: 'header.payload.signature', expiresAt: start / 1000 + 90, endpoint: peer.endpoint,
  environmentId: peer.environmentId, targetDeviceServiceId: peer.deviceServiceId,
  targetEnrollmentEpoch: 2, targetRouteEpoch: 4
}

const bootstrap = { bootstrapToken: 'opaque', environmentId: peer.environmentId, expiresAtMs: start + 60_000 }
const empty = { revision: 0, peers: [] }

function setup() {
  const state = { now: start, current: true, peers: [peer] }

  const call = vi.fn<PeerCall>(async operation =>
    operation === 'work_desktop_peers_read' ? { revision: 12, peers: state.peers } : minted)

  const request = vi.fn<typeof fetch>(async () => Response.json(bootstrap))
  const runtime = new WorkPeerRuntime(deviceServiceId, () => state.current, call, prove, request, () => state.now)

  return { state, call, request, runtime }
}

describe('peer discovery and exchange', () => {
  it('reports confirmed restrictions without exchanging credentials', async () => {
    const { runtime, call, request } = setup()

    call.mockResolvedValueOnce({ revision: 12, peers: [{ ...peer, companyRestricted: true }] })
    expect(await runtime.get()).toMatchObject({
      complete: true, peers: [{ companyRestricted: true, reachable: false, status: 'unavailable' }]
    })
    expect(request).not.toHaveBeenCalled()
  })

  it('admits only the live exchanged host as soon as discovery resolves, until host expiry', async () => {
    const { runtime, state } = setup()
    const url = peer.endpoint + '/.well-known/t3/environment'
    const socket = 'wss://mac.trycloudflare.com:443/ws'

    expect(runtime.isAllowedPeerUrl(url)).toBe(false)
    await runtime.get()
    expect(runtime.isAllowedPeerUrl(url)).toBe(true)
    expect(runtime.isAllowedPeerUrl(socket)).toBe(true)

    for (const denied of [
      'http://mac.trycloudflare.com', 'ws://mac.trycloudflare.com', 'https://mac.trycloudflare.com:444',
      'https://sibling.trycloudflare.com', 'https://mac.trycloudflare.com.example.org',
      'wss://user:pass' + '@mac.trycloudflare.com', 'invalid'
    ]) {
      expect(runtime.isAllowedPeerUrl(denied)).toBe(false)
    }

    state.now = bootstrap.expiresAtMs
    expect(runtime.isAllowedPeerUrl(socket)).toBe(true)
    state.now = peer.expiresAtMs!
    expect(runtime.isAllowedPeerUrl(socket)).toBe(false)
    state.now++
    expect(runtime.isAllowedPeerUrl(url)).toBe(false)
  })

  it('revokes a missing host before a slow new exchange and admits the replacement on refresh', async () => {
    const { runtime, state, request, call } = setup()
    const endpoint = 'https://other.atumplatform.com'
    await runtime.get()
    state.peers = [{ ...peer, endpoint }]
    call.mockResolvedValueOnce({ revision: 13, peers: state.peers }).mockResolvedValueOnce({ ...minted, endpoint })
    let finish!: (response: Response) => void
    request.mockImplementationOnce(() => new Promise(resolve => {finish = resolve}))
    const refresh = runtime.refresh(true)
    await vi.waitFor(() => expect(finish).toBeDefined())
    expect(runtime.isAllowedPeerUrl(peer.endpoint!)).toBe(false)
    expect(runtime.isAllowedPeerUrl(endpoint)).toBe(false)
    finish(Response.json(bootstrap))
    await refresh
    expect(runtime.isAllowedPeerUrl(endpoint)).toBe(true)
    state.peers = []
    await runtime.refresh()
    expect(runtime.isAllowedPeerUrl(endpoint)).toBe(false)
  })

  it('fences an inactive owner immediately and cannot repopulate a disposed runtime', async () => {
    const { runtime, state, request } = setup()
    await runtime.get()
    state.current = false
    expect(runtime.isAllowedPeerUrl(peer.endpoint!)).toBe(false)
    state.current = true
    request.mockImplementationOnce(async () => {
      runtime.dispose()

      return Response.json(bootstrap)
    })
    expect(await runtime.refresh(true)).toEqual(empty)
    expect(runtime.isAllowedPeerUrl(peer.endpoint!)).toBe(false)
    expect(await runtime.get()).toEqual(empty)
  })

  it('uses owner device-services auth only for discovery and mint and forwards just the assertion to the peer', async () => {
    const endpoint = 'https://api.atumplatform.com/api/matrix/v1/device-services'

    const platform = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ revision: 12, peers: [{ ...peer, private: 'hidden' }] }))
      .mockResolvedValueOnce(Response.json(minted))

    const call = deviceServiceCall({ endpoint, bearer: async () => 'owner', fetch: platform })
    const request = vi.fn<typeof fetch>(async () => Response.json({ ...bootstrap, private: 'hidden' }))
    const runtime = new WorkPeerRuntime(deviceServiceId, () => true, call, prove, request, () => start)

    expect(await runtime.get()).toEqual({ revision: 12, complete: true, peers: [{
      id: peer.deviceServiceId, label: 'My Mac', livenessState: 'online', reachable: true, status: 'ready',
      environmentId: peer.environmentId, httpBaseUrl: peer.endpoint, wsBaseUrl: 'wss://mac.trycloudflare.com',
      bootstrapToken: 'opaque', bootstrapExpiresAtMs: bootstrap.expiresAtMs
    }] })
    expect(platform.mock.calls.map(([url, init]) => {
      expect(url).toBe(endpoint)
      expect(init.headers).toMatchObject({ authorization: 'Bearer owner' })

      return JSON.parse(String(init.body))
    })).toEqual([
      { operation: 'work_desktop_peers_read', contract: '1.1', deviceServiceId },
      { operation: 'work_desktop_peer_assertion_mint', deviceServiceId, targetDeviceServiceId: peer.deviceServiceId, contract: '1.1',
        proof: expect.objectContaining({ signature: expect.any(String) }) }
    ])
    expect(request).toHaveBeenCalledWith(peer.endpoint + '/api/atum/desktop-peer/exchange', {
      method: 'POST', credentials: 'omit', redirect: 'error', headers: { 'content-type': 'application/json' },
      signal: expect.any(AbortSignal), body: JSON.stringify({ assertion: 'header.payload.signature' })
    })
  })

  it('accepts the Platform hash revision and zero-based enrollment epochs while keeping IPC numeric', async () => {
    const { runtime, call } = setup()

    call.mockResolvedValueOnce({ revision: 'a'.repeat(64), peers: [{ ...peer, enrollmentEpoch: 0 }] })
      .mockResolvedValueOnce({ ...minted, targetEnrollmentEpoch: 0 })
    expect(await runtime.get()).toMatchObject({ revision: 0xaaaaaaaaaaaaa, peers: [{ status: 'ready' }] })
  })

  it('rejects oversized peer responses, even without a content length', async () => {
    const { runtime, request } = setup()

    request.mockResolvedValueOnce(Response.json({ ...bootstrap, ignored: 'x'.repeat(16_384) }))
    expect((await runtime.get()).peers[0].status).toBe('unavailable')
  })

  it('honors a forced token refresh racing a periodic directory read', async () => {
    const { runtime, request, call } = setup()

    await runtime.get()
    const poll = runtime.refresh()
    await Promise.all([poll, runtime.refresh(true), runtime.refresh(true)])
    expect(request).toHaveBeenCalledTimes(2)
    expect(call).toHaveBeenCalledTimes(4)
  })

  it('coalesces concurrent reads, caches by epoch and refreshes early or on demand', async () => {
    const { state, call, request, runtime } = setup()

    await Promise.all([runtime.get(), runtime.get(), runtime.refresh()])
    await runtime.get()
    expect(call).toHaveBeenCalledTimes(2)
    await runtime.refresh()
    expect(request).toHaveBeenCalledTimes(1)
    await runtime.refresh(true)
    expect(request).toHaveBeenCalledTimes(2)
    state.now += 51_000
    await runtime.get()
    expect(request).toHaveBeenCalledTimes(3)
    state.peers = [{ ...peer, routeEpoch: 5 }]
    expect((await runtime.refresh()).peers[0]).toMatchObject({ status: 'unavailable', httpBaseUrl: null })
    expect(request).toHaveBeenCalledTimes(3)
  })

  it.each([400, 404, 503])('drops stale credentials on a %i read failure and recovers', async status => {
    const { runtime, call } = setup()

    await runtime.get()
    call.mockRejectedValueOnce(Object.assign(new Error(), { status }))
    expect(await runtime.refresh()).toEqual(empty)
    expect(runtime.isAllowedPeerUrl(peer.endpoint!)).toBe(false)
    expect((await runtime.refresh()).peers[0].status).toBe('ready')
  })

  it('skips self, duplicates and malformed rows and never mints for inactive peers', async () => {
    const { runtime, call, state } = setup()
    state.peers = [
      { ...peer, deviceServiceId }, { ...peer, displayName: '\n' },
      { ...peer, livenessState: 'sleeping' }, peer,
      { ...peer, deviceServiceId: randomUUID(), livenessState: 'offline' },
      { ...peer, deviceServiceId: randomUUID(), reachable: false, endpoint: null },
      { ...peer, deviceServiceId: randomUUID(), expiresAtMs: start }
    ]
    expect((await runtime.get()).peers.map(p => p.status)).toEqual(['sleeping', 'offline', 'unavailable', 'unavailable'])
    expect(call).toHaveBeenCalledTimes(1)
    expect(runtime.isAllowedPeerUrl(peer.endpoint!)).toBe(false)
  })

  it.each(['http://mac.atumplatform.com', 'https://mac.atumplatform.com/', 'https://mac.atumplatform.com:443',
    'https://mac.atumplatform.com.evil.test', 'https://bad' + '@mac.trycloudflare.com', 'https://bad.trycloudflare.com?',
    'https://atumplatform.com', 'https://mac..atumplatform.com', 'https://mac.trycloudflare.com#fragment'
  ])('rejects %s before mint', async endpoint => {
    const { runtime, call, state, request } = setup()
    state.peers = [{ ...peer, endpoint }]
    expect((await runtime.get()).peers[0].status).toBe('unavailable')
    expect(call).toHaveBeenCalledTimes(1)
    expect(request).not.toHaveBeenCalled()
  })

  it.each([{ assertion: 'invalid' }, { targetDeviceServiceId: randomUUID() }, { targetEnrollmentEpoch: 1 }, { targetRouteEpoch: 5 },
    { environmentId: randomUUID() }, { endpoint: 'https://other.atumplatform.com' }, { expiresAt: start }])(
    'rejects stale or mismatched mint %j', async change => {
      const { runtime, call, request } = setup()
      call.mockResolvedValueOnce({ revision: 1, peers: [peer] }).mockResolvedValueOnce({ ...minted, ...change })
      expect((await runtime.get()).peers[0].status).toBe('unavailable')
      expect(request).not.toHaveBeenCalled()
    }
  )

  it('isolates exchange failures, stale tokens, mismatched environments and outdated peers', async () => {
    const { runtime, request } = setup()
    request.mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce(Response.json({ ...bootstrap, expiresAtMs: start }))
      .mockResolvedValueOnce(Response.json({ ...bootstrap, environmentId: randomUUID() }))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))

    for (const status of ['unavailable', 'unavailable', 'unavailable', 'needs_update']) {
      const entry = (await runtime.refresh()).peers[0]
      expect(entry).toMatchObject({ status, reachable: false, httpBaseUrl: null, wsBaseUrl: null })
      expect(entry).not.toHaveProperty('bootstrapToken')
    }
  })

  it('discards results when the owner changes during exchange', async () => {
    const { runtime, state, request } = setup()
    request.mockImplementationOnce(async () => {
      state.current = false

      return Response.json(bootstrap)
    })
    expect(await runtime.get()).toEqual(empty)
    expect(await runtime.get()).toEqual(empty)
  })
})
