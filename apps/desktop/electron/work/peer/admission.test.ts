import { generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { PeerAdmission, type PeerBinding } from './admission'
import { PeerReplayLedger } from './replay'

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
  const verify = (token: string) => admission.verify(token, local.environmentId)
  const check = async (token: string) => (await verify(token))?.callerDeviceId

  return { state, request, check, verify, admission }
}

describe('desktop peer admission', () => {
  it('hands on everything the platform signed about both ends, not just a caller ID', async () => {
    const { verify } = setup()
    const jti = randomUUID()

    expect(await verify(jwt({ jti }))).toEqual({
      owner: local.owner, callerKind: 'desktop', callerDeviceId: caller.id, callerEnrollmentEpoch: 4,
      targetDeviceId: local.deviceServiceId, targetEnrollmentEpoch: 2, targetRouteEpoch: 3,
      targetEnvironmentId: local.environmentId, assertionId: jti, expiresAt: (issued + 90) * 1000
    })
  })

  it('keeps a phone a phone and refuses a caller kind its own epoch contradicts', async () => {
    const { verify } = setup()

    expect(await verify(jwt({ caller: { id: caller.id, epoch: 0, kind: 'mobile' } }))).toMatchObject({
      callerKind: 'mobile', callerEnrollmentEpoch: 0
    })
    // `/1` assertions name no kind.
    expect(await verify(jwt({ caller: { id: caller.id, epoch: 0 } }))).toMatchObject({ callerKind: 'mobile' })
    expect(await verify(jwt({ caller: { ...caller, kind: 'desktop' } }))).toMatchObject({ callerKind: 'desktop' })
    expect(await verify(jwt({ caller: { id: caller.id, epoch: 0, kind: 'desktop' } }))).toBeUndefined()
    expect(await verify(jwt({ caller: { ...caller, kind: 'mobile' } }))).toBeUndefined()
    expect(await verify(jwt({ caller: { ...caller, kind: 'tablet' } }))).toBeUndefined()
    expect(await verify(jwt({ jti: 'not-a-uuid' }))).toBeUndefined()
  })

  it('refuses a spent assertion after the app restarts, and admits nothing while the ledger is unreadable', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'peer-replay-'))
    const file = join(dir, 'peer-assertions.json')
    let time = issued * 1000
    const request = vi.fn<typeof fetch>(async () => Response.json({ keys: [jwk] }))

    const start = () => {
      const admission = new PeerAdmission(origin, () => local, request, () => time, new PeerReplayLedger(file))

      return async (token: string) => (await admission.verify(token, local.environmentId))?.callerDeviceId
    }

    try {
      const token = jwt()
      expect(await start()(token)).toBe(caller.id)
      expect(await start()(token)).toBeUndefined()
      expect(await start()(jwt())).toBe(caller.id)

      writeFileSync(file, 'not json')
      const check = start()
      expect(await check(jwt())).toBeUndefined()
      time += 110_000
      expect(await check(jwt({ iat: issued + 110, exp: issued + 200 }))).toBe(caller.id)

      // An ID that cannot be stored is not spent once, so it is not admitted at all.
      rmSync(file)
      mkdirSync(file)
      expect(await check(jwt({ iat: issued + 110, exp: issued + 200 }))).toBeUndefined()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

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
