// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

import { CallTokenError, type CallTokenOptions, requestCallToken } from './call-token'

const ROOM = '!room:atum.test'
const ME = '@me:atum.test'
const SFU = 'wss://sfu.atum.test'

const jwt = (claims: object) => ['e30', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'sig'].join('.')

const good = { url: SFU, jwt: jwt({ sub: `${ME}:DEV`, video: { room: ROOM, roomJoin: true } }) }

const respond = (status: number, body: object, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers })

function options(responses: Response[]) {
  const fetch = vi.fn(async () => responses.shift() ?? respond(500, {}))
  const sleep = vi.fn(async (_ms: number) => {})

  const opts: CallTokenOptions = {
    homeserverUrl: 'https://chat.atum.test',
    accessToken: 'device-token',
    roomId: ROOM,
    userId: ME,
    deviceId: 'DEV',
    identity: `${ME}:DEV`,
    transports: [{ type: 'livekit', url: SFU }],
    sfuOrigins: [SFU],
    fetch,
    sleep
  }

  return { opts, fetch, sleep }
}

describe('F-3 token route', () => {
  it('posts the device-bound body with the device bearer token, never user_id', async () => {
    const { opts, fetch } = options([respond(200, good)])
    await expect(requestCallToken(opts)).resolves.toEqual({ ...good, identity: `${ME}:DEV` })
    const [url, init] = fetch.mock.calls[0] as unknown as [URL, RequestInit]
    expect(String(url)).toBe('https://chat.atum.test/_synapse/client/atum/rtc/v1/get_token')
    expect(init.headers).toEqual({ Authorization: 'Bearer device-token', 'Content-Type': 'application/json' })
    const body = JSON.parse(String(init.body))
    expect(body).toEqual({
      room_id: ROOM,
      slot_id: 'm.call#ROOM',
      member: { id: `${ME}:DEV`, claimed_device_id: 'DEV' }
    })
    expect(JSON.stringify(body)).not.toContain('user_id')
  })

  it.each([
    ['module shape (no reason)', { errcode: 'M_FORBIDDEN', error: 'device_unverified' }],
    ['gate shape', { errcode: 'M_FORBIDDEN', reason: 'device_unverified', error: 'device_unverified' }]
  ])('403 device_unverified is terminal, never retried: %s', async (_shape, body) => {
    const { opts, fetch, sleep } = options([respond(403, body), respond(200, good)])
    await expect(requestCallToken(opts)).rejects.toEqual(new CallTokenError('device_unverified', 403))
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(sleep).not.toHaveBeenCalled()
  })

  it('403 identity_mismatch is terminal', async () => {
    const { opts, fetch } = options([respond(403, { reason: 'identity_mismatch' })])
    await expect(requestCallToken(opts)).rejects.toMatchObject({ reason: 'identity_mismatch' })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('403 no_membership is retried three times over two seconds, then refused', async () => {
    const refused = () => respond(403, { reason: 'no_membership' })
    const { opts, fetch, sleep } = options([refused(), refused(), refused(), refused(), respond(200, good)])
    await expect(requestCallToken(opts)).rejects.toMatchObject({ reason: 'no_membership' })
    expect(fetch).toHaveBeenCalledTimes(4)
    expect(sleep.mock.calls.map(([ms]) => ms).reduce((a, b) => a + b, 0)).toBeCloseTo(2000)
  })

  it('no_membership then success', async () => {
    const { opts } = options([respond(403, { reason: 'no_membership' }), respond(200, good)])
    await expect(requestCallToken(opts)).resolves.toMatchObject({ url: SFU })
  })

  it.each([
    ['registry_unknown', { 'Retry-After': '5' }, 5000],
    ['signer_unavailable', { 'Retry-After': '2' }, 2000],
    ['synapse_unavailable', {}, 5000],
    ['registry_unknown', { 'Retry-After': '60' }, 5000]
  ])(
    '503 %s waits Retry-After (capped at 5 s, 5 s when absent), at most three attempts',
    async (reason, headers, wait) => {
      const busy = () => respond(503, { errcode: 'M_UNAVAILABLE', reason, error: reason }, headers)
      const { opts, fetch, sleep } = options([busy(), busy(), busy(), respond(200, good)])
      await expect(requestCallToken(opts)).rejects.toMatchObject({ reason, status: 503 })
      expect(fetch).toHaveBeenCalledTimes(3)
      expect(sleep.mock.calls).toEqual([[wait], [wait]])
    }
  )

  it('429 M_LIMIT_EXCEEDED uses the same bounded backoff', async () => {
    const limited = () => respond(429, { errcode: 'M_LIMIT_EXCEEDED', error: 'rate_limited' }, { 'Retry-After': '1' })
    const { opts, fetch, sleep } = options([limited(), respond(200, good)])
    await expect(requestCallToken(opts)).resolves.toMatchObject({ url: SFU })
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(sleep.mock.calls).toEqual([[1000]])
  })

  it.each([
    ['sub of another device', { ...good, jwt: jwt({ sub: `${ME}:OTHER`, video: { room: ROOM } }) }, 'invalid_token'],
    ['another room', { ...good, jwt: jwt({ sub: `${ME}:DEV`, video: { room: '!other:atum.test' } }) }, 'invalid_token'],
    ['an undecodable JWT', { ...good, jwt: 'garbage' }, 'invalid_token'],
    ['an SFU off the compiled allowlist', { ...good, url: 'wss://evil.example' }, 'unapproved_sfu'],
    [
      'an allowlisted SFU the homeserver did not advertise',
      { ...good, url: 'wss://other.atum.test' },
      'unapproved_sfu'
    ],
    ['a non-websocket URL', { ...good, url: 'https://sfu.atum.test' }, 'unapproved_sfu']
  ])('refuses a grant with %s before anything is published', async (_case, body, reason) => {
    const { opts } = options([respond(200, body)])
    opts.sfuOrigins = [SFU, 'wss://other.atum.test']
    await expect(requestCallToken(opts)).rejects.toMatchObject({ reason })
  })

  it.each([
    ['two segments', ['e30', Buffer.from(JSON.stringify(good)).toString('base64url')].join('.')],
    ['four segments', `${good.jwt}.extra`],
    ['an empty signature', good.jwt.replace(/sig$/, '')],
    ['a non-base64url payload', 'e30.e30+/=.sig'],
    [
      'a payload that is not UTF-8',
      ['e30', Buffer.from([0x7b, 0xff, 0xfe, 0x7d]).toString('base64url'), 'sig'].join('.')
    ]
  ])('refuses a JWT with %s', async (_case, token) => {
    const { opts } = options([respond(200, { url: SFU, jwt: token })])
    await expect(requestCallToken(opts)).rejects.toMatchObject({ reason: 'invalid_token' })
  })

  it('decodes the payload as UTF-8', async () => {
    const claims = { sub: `${ME}:DEV`, video: { room: ROOM }, name: 'Nguyễn Văn Á' }
    const { opts } = options([respond(200, { url: SFU, jwt: jwt(claims) })])
    await expect(requestCallToken(opts)).resolves.toMatchObject({ identity: `${ME}:DEV` })
  })

  it('refuses a sub that disagrees with the session rtcBackendIdentity', async () => {
    const { opts } = options([respond(200, good)])
    opts.identity = 'hashed-identity'
    await expect(requestCallToken(opts)).rejects.toMatchObject({ reason: 'invalid_token' })
  })

  it('aborts immediately during retry backoff without firing zombie POST requests', async () => {
    const controller = new AbortController()
    const busy = respond(503, { errcode: 'M_UNAVAILABLE', reason: 'synapse_unavailable' }, { 'Retry-After': '5' })
    const { opts, fetch } = options([busy, respond(200, good)])
    delete opts.sleep
    opts.signal = controller.signal

    const started = Date.now()
    const promise = requestCallToken(opts)
    await Promise.resolve()
    await Promise.resolve()
    controller.abort(new Error('hung_up'))

    await expect(promise).rejects.toThrow('hung_up')
    expect(Date.now() - started).toBeLessThan(100)
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
