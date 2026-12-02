import { describe, expect, it, vi } from 'vitest'

import { createPowerReporter, deviceServiceCall, WORK_SELECTION_DEVICE_HEADER } from './platform'

const mac = '00000000-0000-4000-8000-0000000000a2'
const other = '00000000-0000-4000-8000-0000000000a1'

function endpoint(reply: (body: Record<string, unknown>) => Response = body => Response.json({ deviceServiceId: body.deviceServiceId })) {
  const fetcher = vi.fn<typeof fetch>(async (_url, init) => reply(JSON.parse(init?.body as string) as Record<string, unknown>))
  const call = deviceServiceCall({ endpoint: 'https://example.test/device-services', bearer: async () => 'synthetic-test-bearer', fetch: fetcher })
  const sent = () => fetcher.mock.calls.map(([, init]) => JSON.parse(init?.body as string) as Record<string, unknown>)

  return { call, fetcher, sent }
}

describe('the keep-awake report (device-service 1.8, work-route 1.5 work_power_report)', () => {
  it('sends this Mac’s setting once, with the Mac-choice header, and again when the setting toggles', async () => {
    const { call, fetcher, sent } = endpoint()
    const power = createPowerReporter()

    await power.report(call, 'account|1', mac, true)
    await power.report(call, 'account|1', mac, true)
    expect(sent()).toEqual([{ operation: 'work_power_report', deviceServiceId: mac, keepAwake: true }])
    expect(new Headers(fetcher.mock.calls[0]?.[1]?.headers).get(WORK_SELECTION_DEVICE_HEADER)).toBe('1')

    // The owner turns keep-awake off: the new value goes at once; turning it back on goes again.
    await power.report(call, 'account|1', mac, false)
    await power.report(call, 'account|1', mac, true)
    expect(sent().map(body => body.keepAwake)).toEqual([true, false, true])
  })

  it('reports again for a new account or a new Mac, and after sign-out forgets what it sent', async () => {
    const { call, sent } = endpoint()
    const power = createPowerReporter()

    await power.report(call, 'account|1', mac, true)
    await power.report(call, 'account|2', mac, true)
    await power.report(call, 'account|2', other, true)
    power.forget()
    await power.report(call, 'account|2', other, true)

    expect(sent()).toHaveLength(4)
  })

  it('keeps a failed report owed, so the next refresh sends it', async () => {
    let fail = true
    const { call, sent } = endpoint(body => (fail ? new Response(null, { status: 503 }) : Response.json({ deviceServiceId: body.deviceServiceId })))
    const power = createPowerReporter()

    await expect(power.report(call, 'account|1', mac, true)).rejects.toMatchObject({ status: 503 })
    fail = false
    await power.report(call, 'account|1', mac, true)
    await power.report(call, 'account|1', mac, true)

    expect(sent()).toHaveLength(2)
  })

  it('does not take a reply naming another Mac as an acknowledgement', async () => {
    const { call, sent } = endpoint(() => Response.json({ deviceServiceId: other }))
    const power = createPowerReporter()

    await expect(power.report(call, 'account|1', mac, true)).rejects.toMatchObject({ status: 502 })
    await expect(power.report(call, 'account|1', mac, true)).rejects.toMatchObject({ status: 502 })
    expect(sent()).toHaveLength(2)
  })

  it('shares one request between concurrent reports of the same fact', async () => {
    const { call, sent } = endpoint()
    const power = createPowerReporter()

    await Promise.all([power.report(call, 'account|1', mac, true), power.report(call, 'account|1', mac, true)])

    expect(sent()).toHaveLength(1)
  })

  it('never sends the Mac-choice header on the Mac’s own plan report or sync pull', async () => {
    const { call, fetcher } = endpoint(() => Response.json({}))

    await call('work_subscription_report', {})
    await call('work_sync_pull', {})

    for (const [, init] of fetcher.mock.calls) {
      expect(new Headers(init?.headers).get(WORK_SELECTION_DEVICE_HEADER)).toBeNull()
    }
  })
})
