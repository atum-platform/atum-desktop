import { randomUUID } from 'node:crypto'

import { describe, expect, it, vi } from 'vitest'

import { WorkManagedLinkOwner } from '../sidecar/managed-link'
import { memorySecretStore } from '../sidecar/t3-mcp-session'
import { deviceServiceCall } from '../surface/platform'

import { PeerHost } from './host'
import { setPeerHost } from './platform'

const start = 1_800_000_000_000
const identity = { deviceServiceId: randomUUID(), owner: randomUUID(), enrollmentEpoch: 2, routeEpoch: 4 }
const environmentId = randomUUID()
const workOrigin = 'http://127.0.0.1:43210'
const endpoint = 'https://api.atumplatform.com/api/matrix/v1/device-services'

function setup() {
  const state = { now: start, live: true, tunnelHostname: 'mac.atumplatform.com' }

  const ownerFetch = vi.fn<typeof fetch>(async url => {
    if (url === workOrigin + '/api/connect/link-state') {
      return Response.json({ linked: true, tunnelHostname: state.tunnelHostname })
    }

    if (url === workOrigin + '/.well-known/t3/environment') {return Response.json({ environmentId })}

    throw new Error('unexpected request')
  })

  const platform = vi.fn<typeof fetch>(async (_, init) => {
    const body = JSON.parse(String(init.body))

    return Response.json({ ...body, ok: true, enrollmentEpoch: 2, cleared: true })
  })

  const call = deviceServiceCall({ endpoint, bearer: async () => 'owner', fetch: platform })
  const cleanup = vi.fn()
  const link = new WorkManagedLinkOwner(ownerFetch, () => state.now, cleanup)

  const options = {
    link, identity, call, accountKey: 'account', store: memorySecretStore(), workOrigin, ownerFetch,
    assertion: async () => 'unused', current: () => state.live
  }

  const host = new PeerHost(options, () => state.now)

  return { host, state, options, link, cleanup, platform, call }
}

describe('personal desktop peer publication', () => {
  it('publishes a 45 minute lease, renews after 20 minutes, on wake and on endpoint change', async () => {
    const { host, state, platform, call } = setup()

    await Promise.all([host.refresh(), host.refresh()])
    expect(platform).toHaveBeenCalledTimes(1)
    expect(platform).toHaveBeenCalledWith(endpoint, expect.objectContaining({
      headers: expect.objectContaining({ authorization: 'Bearer owner' }), method: 'POST', redirect: 'error'
    }))
    expect(JSON.parse(String(platform.mock.calls[0][1].body))).toEqual({
      operation: 'work_desktop_peer_host_set', deviceServiceId: identity.deviceServiceId, environmentId,
      routeEpoch: 4, expiresAtMs: start + 45 * 60_000, endpoint: 'https://mac.atumplatform.com'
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
    expect(JSON.parse(String(platform.mock.calls[3][1].body)).endpoint).toBe('https://' + state.tunnelHostname)
    state.now += 45 * 60_000
    expect(host.binding()).toBeUndefined()
    await host.stop(call)
    expect(JSON.parse(String(platform.mock.calls[4][1].body))).toEqual({
      operation: 'work_desktop_peer_host_clear', deviceServiceId: identity.deviceServiceId
    })
  })

  it('re-probes a tunnel change that races an active lease write', async () => {
    const { platform, host, state } = setup()

    platform.mockImplementationOnce(async (_, init) => {
      state.tunnelHostname = 'new.atumplatform.com'
      void host.refresh(true)

      return Response.json({ ...JSON.parse(String(init.body)), ok: true, enrollmentEpoch: 2 })
    })
    await host.refresh()
    expect(platform).toHaveBeenCalledTimes(2)
    expect(JSON.parse(String(platform.mock.calls[1][1].body)).endpoint).toBe('https://new.atumplatform.com')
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

      return Response.json({ ...JSON.parse(String(init.body)), ok: true, enrollmentEpoch: 2 })
    })
    const pending = host.refresh(true)
    await vi.waitFor(() => expect(finish).toBeDefined())
    const stopped = host.stop(call)
    expect(host.binding()).toBeUndefined()
    expect(platform).toHaveBeenCalledTimes(2)
    finish()
    await Promise.all([stopped, pending])
    expect(host.binding()).toBeUndefined()
    expect(platform.mock.calls[2][1].body).toContain('work_desktop_peer_host_clear')
  })

  it('rejects invalid request expiry, unsupported Platform, wrong epoch and untrusted tunnels', async () => {
    const { state, call, platform, host } = setup()
    const input = { ...identity, environmentId, endpoint: 'https://mac.atumplatform.com' }

    for (const expiresAtMs of [start, start + 3_600_001]) {
      await expect(setPeerHost(call, { ...input, expiresAtMs }, 2, start)).rejects.toThrow()
    }

    expect(platform).not.toHaveBeenCalled()
    platform.mockResolvedValueOnce(new Response(null, { status: 400 }))
      .mockImplementationOnce(async (_, init) => Response.json({
        ...JSON.parse(String(init.body)), ok: true, enrollmentEpoch: 3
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
})
