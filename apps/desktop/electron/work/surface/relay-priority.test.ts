import { randomUUID } from 'node:crypto'

import { describe, expect, it, vi } from 'vitest'

import { readOwnerMacs } from './owner-macs'
import { deviceServiceCall } from './platform'
import { RelayPriority } from './relay-priority'

const [a, b, c] = Array.from({ length: 3 }, () => randomUUID())

function setup() {
  const state = { scope: 'one' as string | undefined, now: 1_000_000 }
  const platform = vi.fn<typeof fetch>(async () => Response.json({ revision: 3, deviceOrder: [a, b] }))
  const onSaved = vi.fn()
  const call = deviceServiceCall({ endpoint: 'https://api.atum.test/device-services', bearer: async () => 'owner', fetch: platform })
  const priority = new RelayPriority({ scope: () => state.scope, call: () => call, onSaved, now: () => state.now, waitMs: 20 })
  const body = (n: number) => JSON.parse(String(platform.mock.calls[n][1]?.body))

  return { state, platform, onSaved, priority, body }
}

describe('owner Mac order', () => {
  it('reads and saves with the exact operations and nothing about the owner', async () => {
    const { priority, platform, onSaved, body } = setup()

    expect(await priority.read()).toEqual({ ok: true, revision: 3, deviceOrder: [a, b] })
    platform.mockResolvedValueOnce(Response.json({ revision: 4, deviceOrder: [b, a] }))
    expect(await priority.set(3, [b, a])).toEqual({ ok: true, revision: 4, deviceOrder: [b, a] })
    expect(body(0)).toEqual({ operation: 'work_relay_priority_read' })
    expect(body(1)).toEqual({ operation: 'work_relay_priority_set', expectedRevision: 3, deviceOrder: [b, a] })
    expect(onSaved).toHaveBeenCalledOnce()
    expect(await priority.current()).toEqual({ revision: 4, deviceOrder: [b, a] })
    expect(platform).toHaveBeenCalledTimes(2)
  })

  it.each([[400, 'invalid'], [403, 'denied'], [409, 'matrix_conflict'], [503, 'unavailable']] as const)(
    'keeps a %s refusal as %s, never as an empty order, and never retries the save', async (status, code) => {
      const { priority, platform, onSaved } = setup()
      platform.mockImplementation(async () => Response.json({ error: code }, { status }))

      expect(await priority.read()).toEqual({ ok: false, status, code })
      expect(await priority.set(3, [a])).toEqual({ ok: false, status, code })
      expect(platform).toHaveBeenCalledTimes(2)
      expect(onSaved).not.toHaveBeenCalled()
      expect(await priority.current()).toBeUndefined()
    }
  )

  it('reads an unknown shape, a lost network, another status and a floor refusal as unavailable', async () => {
    const { priority, platform } = setup()
    const unavailable = { ok: false, status: 503, code: 'unavailable' }

    for (const value of [
      {}, null, { revision: 1 }, { revision: 1, deviceOrder: [a, a] }, { revision: 1, deviceOrder: ['MAC'] },
      { revision: 0, deviceOrder: [a] }, { revision: 1.5, deviceOrder: [] }, { revision: 1, deviceOrder: [], owner: a },
      { revision: 1, deviceOrder: Array.from({ length: 17 }, () => randomUUID()) }
    ]) {
      platform.mockResolvedValueOnce(Response.json(value))
      expect(await priority.read()).toEqual(unavailable)
    }

    platform.mockRejectedValueOnce(new TypeError('offline'))
    expect(await priority.read()).toEqual(unavailable)
    platform.mockResolvedValueOnce(new Response(null, { status: 404 }))
    expect(await priority.read()).toEqual(unavailable)
    platform.mockResolvedValueOnce(Response.json(
      { error: 'conflict', details: { reason: 'fresh_acceptance_required', minimumAcceptanceEpoch: 2 } }, { status: 409 }
    ))
    expect(await priority.set(3, [a])).toEqual(unavailable)
  })

  it('refuses an invalid order here and a receipt that is not what was saved', async () => {
    const { priority, platform, onSaved } = setup()

    for (const [revision, order] of [[-1, [a]], [1, [a, a]], [1, ['x']], [1, Array.from({ length: 17 }, () => randomUUID())]] as const) {
      expect(await priority.set(revision, order)).toEqual({ ok: false, status: 400, code: 'invalid' })
    }

    expect(platform).not.toHaveBeenCalled()
    platform.mockResolvedValueOnce(Response.json({ revision: 4, deviceOrder: [a, b] }))
    expect(await priority.set(3, [b, a])).toMatchObject({ ok: false, status: 503 })
    platform.mockResolvedValueOnce(Response.json({ revision: 2, deviceOrder: [b, a] }))
    expect(await priority.set(3, [b, a])).toMatchObject({ ok: false, status: 503 })
    expect(onSaved).not.toHaveBeenCalled()
    // The platform keeps the revision when the order did not change.
    platform.mockResolvedValueOnce(Response.json({ revision: 3, deviceOrder: [b, a] }))
    expect(await priority.set(3, [b, a])).toEqual({ ok: true, revision: 3, deviceOrder: [b, a] })
  })

  it('never answers one account with what was read for another', async () => {
    const { priority, platform, state } = setup()
    platform.mockImplementationOnce(async () => {
      state.scope = 'two'

      return Response.json({ revision: 3, deviceOrder: [a] })
    })
    expect(await priority.read()).toMatchObject({ ok: false, status: 503 })
    platform.mockRejectedValue(new Error('offline'))
    expect(await priority.current()).toBeUndefined()
    state.scope = undefined
    expect(await priority.read()).toMatchObject({ ok: false, status: 503 })
    expect(await priority.current()).toBeUndefined()
  })

  it('keeps the last confirmed order for ranking through an outage and shares one refresh', async () => {
    const { priority, platform, state } = setup()
    await priority.current()
    await priority.current()
    expect(platform).toHaveBeenCalledTimes(1)
    state.now += 30_000
    platform.mockRejectedValue(new Error('offline'))
    expect(await Promise.all([priority.current(), priority.current()])).toEqual([
      { revision: 3, deviceOrder: [a, b] }, { revision: 3, deviceOrder: [a, b] }
    ])
    expect(platform).toHaveBeenCalledTimes(2)
    platform.mockReset().mockImplementation(async () => Response.json({ error: 'denied' }, { status: 403 }))
    expect(await priority.current()).toBeUndefined()
  })

  it('does not hold a Mac list back for a slow read', async () => {
    const { priority, platform } = setup()
    platform.mockImplementationOnce(() => new Promise(() => {}))
    expect(await priority.current()).toBeUndefined()
  })
})

describe('owner Macs', () => {
  const directory = async () => ({
    [a]: { displayName: 'MacBook Air', thisMac: true }, [b]: { displayName: 'Mac mini', thisMac: false },
    [c]: { displayName: ' ', thisMac: false }
  })

  it('joins only what each source said, by full id', async () => {
    expect(await readOwnerMacs({
      directory, onlineHere: () => true,
      liveness: async () => new Map([[b, 'sleeping' as const], [randomUUID(), 'online' as const]]),
      companyHost: async id => {
        if (id === c) {throw new Error('unreachable')}

        return id === b
      }
    })).toEqual({ ok: true, macs: [
      { id: a, name: 'MacBook Air', thisMac: true, liveness: 'online', companyOnly: false },
      { id: b, name: 'Mac mini', thisMac: false, liveness: 'sleeping', companyOnly: true },
      { id: c, thisMac: false }
    ] })
  })

  it('guesses nothing when a source is out, and names no Macs without the registry', async () => {
    const out = async () => {throw new Error('offline')}

    expect(await readOwnerMacs({ directory, onlineHere: () => false, liveness: out, companyHost: out })).toEqual({ ok: true, macs: [
      { id: a, name: 'MacBook Air', thisMac: true }, { id: b, name: 'Mac mini', thisMac: false }, { id: c, thisMac: false }
    ] })
    expect(await readOwnerMacs({ directory: out, onlineHere: () => true, liveness: async () => new Map(), companyHost: async () => true }))
      .toEqual({ ok: false })
  })
})
