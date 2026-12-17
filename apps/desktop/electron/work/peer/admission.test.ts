import { generateKeyPairSync, randomUUID, sign } from 'node:crypto'

import { describe, expect, it, vi } from 'vitest'

import { PeerAdmission, type PeerBinding } from './admission'

const origin = 'https://api.atumplatform.com'
const local = { owner: randomUUID(), deviceServiceId: randomUUID(), enrollmentEpoch: 2, routeEpoch: 3, environmentId: randomUUID() }
const caller = { id: randomUUID(), epoch: 4 }
const target = { id: local.deviceServiceId, epoch: 2, route: 3 }
const issued = 1_800_000_000
const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const jwk = { ...publicKey.export({ format: 'jwk' }), alg: 'EdDSA', use: 'sig', kid: 'current' }

function jwt(overrides = {}, headers = {}, key = privateKey) {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')

  const payload = {
    iss: origin, aud: 'atum-work-desktop-peer:' + target.id, sub: local.owner,
    iat: issued, exp: issued + 90, jti: randomUUID(), caller, target, env: local.environmentId, ...overrides
  }

  const header = { alg: 'EdDSA', typ: 'atum-work-desktop-peer+jwt', kid: jwk.kid, ...headers }
  const input = encode(header) + '.' + encode(payload)

  return input + '.' + sign(null, Buffer.from(input), key).toString('base64url')
}

function setup() {
  const state: { binding?: PeerBinding; time: number } = { binding: local, time: issued * 1000 }
  const request = vi.fn<typeof fetch>(async () => Response.json({ keys: [jwk] }))
  const admission = new PeerAdmission(origin, () => state.binding, request, () => state.time)
  const check = (token: string) => admission.verify(token, local.environmentId)

  return { state, request, check, admission }
}

describe('desktop peer admission', () => {
  it('pins the key endpoint, coalesces concurrent lookups, checks signatures and consumes each jti once', async () => {
    const { request, check } = setup()
    const token = jwt()

    expect(await Promise.all([check(token), check(token)])).toEqual([caller.id, undefined])
    expect(await check(jwt({}, {}, generateKeyPairSync('ed25519').privateKey))).toBeUndefined()
    expect(await check(jwt())).toBe(caller.id)
    expect(request).toHaveBeenCalledTimes(1)
    expect(request).toHaveBeenCalledWith(origin + '/api/work/desktop-peer/jwks',
      expect.objectContaining({ method: 'GET', credentials: 'omit', redirect: 'error', signal: expect.any(AbortSignal) }))
  })

  it('refreshes once for concurrent unknown kids and retires removed keys', async () => {
    const { request, check } = setup()

    expect(await check(jwt())).toBe(caller.id)
    const rotated = { kid: 'rotated' }
    request.mockImplementation(async () => Response.json({ keys: [{ ...jwk, ...rotated }] }))
    expect(await Promise.all([check(jwt({}, rotated)), check(jwt({}, rotated))])).toEqual([caller.id, caller.id])
    expect(request).toHaveBeenCalledTimes(2)
    expect(await check(jwt())).toBeUndefined()
  })

  it('rejects unavailable, malformed and ambiguous key sets and retries after recovery', async () => {
    const { request, check } = setup()
    const token = jwt()
    request.mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ keys: [jwk, jwk] }))
      .mockResolvedValueOnce(Response.json({ keys: [jwk, { x: 'bad' }] }))
      .mockResolvedValueOnce(Response.json({ keys: [{ ...jwk, use: undefined }] }))

    for (let n = 0; n < 5; n++) {expect(await check(token)).toBeUndefined()}
    expect(await check(token)).toBe(caller.id)
  })

  it.each([
    { iss: origin + '/' }, { aud: 'other' }, { sub: randomUUID() }, { caller: { ...caller, id: target.id } },
    { caller: { ...caller, epoch: -1 } }, { target: { ...target, id: randomUUID() } },
    { target: { ...target, epoch: 1 } }, { target: { ...target, route: 2 } }, { env: randomUUID() },
    { exp: issued + 96 }, { exp: issued }, { iat: issued + 11 }, { exp: issued - 6, iat: issued - 90 },
    { jti: '' }, { iat: 'bad' }
  ])('rejects invalid signed claims %j', async claims => {
    expect(await setup().check(jwt(claims))).toBeUndefined()
  })

  it.each([{ alg: 'none' }, { typ: 'JWT' }, { kid: '' }, { jku: 'https://example.invalid' }])(
    'rejects header %j before any key lookup', async header => {
      const { check, request } = setup()
      expect(await check(jwt({}, header))).toBeUndefined()
      expect(request).not.toHaveBeenCalled()
    }
  )

  it('fences sign-out, company custody, environment mismatch and revocation during key lookup', async () => {
    const { state, check, admission, request } = setup()
    const token = jwt()

    expect(await admission.verify(token, randomUUID())).toBeUndefined()
    state.binding = undefined
    expect(await check(token)).toBeUndefined()
    expect(request).not.toHaveBeenCalled()
    state.binding = local
    const pending = check(token)
    state.binding = undefined
    expect(await pending).toBeUndefined()
  })

  it('never skips the route check, even for a binding without a route epoch', async () => {
    const { state, check } = setup()
    state.binding = { ...local, routeEpoch: 0 }
    expect(await check(jwt())).toBeUndefined()
    expect(await check(jwt({ target: { ...target, route: 1 } }))).toBeUndefined()
  })

  it('bounds the replay cache and refuses new assertions while it is full', async () => {
    const { state, check } = setup()

    for (let n = 0; n < 1024; n++) {expect(await check(jwt())).toBe(caller.id)}
    expect(await check(jwt())).toBeUndefined()
    state.time += 95_001
    expect(await check(jwt({ iat: issued + 95, exp: issued + 185 }))).toBe(caller.id)
  })

  it('keeps replays fenced for the full accepted clock skew, then prunes them', async () => {
    const { state, check } = setup()
    const jti = randomUUID()
    state.time -= 10_000
    expect(await check(jwt({ jti }))).toBe(caller.id)
    state.time += 105_000
    expect(await check(jwt({ jti }))).toBeUndefined()
    expect(await check(jwt())).toBe(caller.id)
    state.time++
    expect(await check(jwt())).toBeUndefined()
    expect(await check(jwt({ jti, iat: issued + 95, exp: issued + 180 }))).toBe(caller.id)
  })
})
