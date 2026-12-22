import { describe, expect, it, vi } from 'vitest'

import { type DeviceServiceBearerRequest, deviceServiceCall, reportWorkHeartbeat } from './platform'

const endpoint = 'https://api.example.test/api/matrix/v1/device-services'
const deviceServiceId = '00000000-0000-4000-8000-00000000d001'
const accountId = '00000000-0000-4000-8000-00000000a001'

describe('deviceServiceCall', () => {
  it('succeeds on the first attempt without requesting a bearer force-refresh', async () => {
    const bearer = vi.fn(async (_request?: DeviceServiceBearerRequest) => 'fresh-token')
    const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer fresh-token')

      return Response.json({ ok: true })
    })

    const call = deviceServiceCall({ endpoint, bearer, fetch: fetcher })
    await expect(call('work_selection_read', { agentPrincipal: accountId })).resolves.toEqual({ ok: true })
    expect(bearer).toHaveBeenCalledTimes(1)
    expect(bearer).toHaveBeenCalledWith()
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('retries once with a force-refreshed bearer on HTTP 401 and succeeds', async () => {
    const seenHeaders: (string | null)[] = []
    const bearer = vi.fn(async (request?: DeviceServiceBearerRequest) =>
      request?.forceRefresh ? 'refreshed-token' : 'expired-token'
    )
    const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
      const auth = new Headers(init?.headers).get('authorization')
      seenHeaders.push(auth)

      if (auth === 'Bearer expired-token') {
        return new Response(null, { status: 401 })
      }

      return Response.json({
        deviceServiceId,
        routeEpoch: 1,
        tunnelState: 'online',
        liveness: 'online',
        livenessSource: 'heartbeat',
        lastHeartbeatAt: 1_700_000_000_000,
        recordedAt: 1_700_000_000_000
      })
    })

    const call = deviceServiceCall({ endpoint, bearer, fetch: fetcher })
    const reply = await reportWorkHeartbeat(call, {
      deviceServiceId,
      accountId,
      routeEpoch: 1,
      tunnelState: 'online',
      avgRttMs: 24
    })

    expect(reply.liveness).toBe('online')
    expect(seenHeaders).toEqual(['Bearer expired-token', 'Bearer refreshed-token'])
    expect(bearer).toHaveBeenCalledTimes(2)
    expect(bearer).toHaveBeenNthCalledWith(1)
    expect(bearer).toHaveBeenNthCalledWith(2, { forceRefresh: true, refused: 'expired-token' })
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('does not loop when the second attempt after force-refresh also returns HTTP 401', async () => {
    const bearer = vi.fn(async (request?: DeviceServiceBearerRequest) =>
      request?.forceRefresh ? 'second-bad-token' : 'first-bad-token'
    )
    const fetcher = vi.fn<typeof fetch>(async () => new Response(null, { status: 401 }))

    const call = deviceServiceCall({ endpoint, bearer, fetch: fetcher })
    await expect(call('work_heartbeat', { deviceServiceId })).rejects.toMatchObject({
      message: 'device_services_401',
      status: 401
    })

    expect(bearer).toHaveBeenCalledTimes(2)
    expect(bearer).toHaveBeenNthCalledWith(2, { forceRefresh: true, refused: 'first-bad-token' })
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('aborts with work_account_changed without retrying HTTP when account or generation changes during refresh', async () => {
    const bearer = vi.fn(async (request?: DeviceServiceBearerRequest) => {
      if (request?.forceRefresh) {
        throw new Error('work_account_changed')
      }

      return 'expired-token'
    })
    const fetcher = vi.fn<typeof fetch>(async () => new Response(null, { status: 401 }))

    const call = deviceServiceCall({ endpoint, bearer, fetch: fetcher })
    await expect(call('work_heartbeat', { deviceServiceId })).rejects.toThrow('work_account_changed')

    expect(bearer).toHaveBeenCalledTimes(2)
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('preserves HTTP 403 work_consent_required without triggering bearer force-refresh', async () => {
    const bearer = vi.fn(async (_request?: DeviceServiceBearerRequest) => 'valid-token')
    const fetcher = vi.fn<typeof fetch>(async () =>
      Response.json({ error: 'work_consent_required' }, { status: 403 })
    )

    const call = deviceServiceCall({ endpoint, bearer, fetch: fetcher })
    await expect(call('work_selection_set', {})).rejects.toMatchObject({
      message: 'device_services_403',
      status: 403,
      code: 'work_consent_required'
    })

    expect(bearer).toHaveBeenCalledTimes(1)
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('retries work_floor_read once on transient TimeoutError without retrying non-floor operations', async () => {
    const bearer = vi.fn(async () => 'valid-token')
    let floorCalls = 0
    const fetcher = vi.fn<typeof fetch>(async () => {
      floorCalls += 1
      if (floorCalls === 1) {
        throw new DOMException('timed out', 'TimeoutError')
      }

      return Response.json({ ok: true })
    })

    const call = deviceServiceCall({ endpoint, bearer, fetch: fetcher, floorTimeoutRetryDelayMs: 0 })
    await expect(call('work_floor_read', { deviceServiceId })).resolves.toEqual({ ok: true })
    expect(fetcher).toHaveBeenCalledTimes(2)

    const nonFloorFetcher = vi.fn<typeof fetch>(async () => {
      throw new DOMException('timed out', 'TimeoutError')
    })
    const nonFloorCall = deviceServiceCall({ endpoint, bearer, fetch: nonFloorFetcher, floorTimeoutRetryDelayMs: 0 })
    await expect(nonFloorCall('work_heartbeat', { deviceServiceId })).rejects.toMatchObject({ name: 'TimeoutError' })
    expect(nonFloorFetcher).toHaveBeenCalledTimes(1)
  })
})
