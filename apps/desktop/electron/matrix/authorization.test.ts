import { request } from 'node:http'

import * as oidc from 'openid-client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { authorizeNative } from './authorization'

vi.mock('openid-client', async importOriginal => ({
  AuthorizationResponseError: (await importOriginal<typeof oidc>()).AuthorizationResponseError,
  randomPKCECodeVerifier: () => 'verifier',
  calculatePKCECodeChallenge: async () => 'challenge',
  randomState: () => 'state',
  randomNonce: () => 'nonce',
  buildAuthorizationUrl: (_config: unknown, parameters: Record<string, string>) =>
    new URL(`https://id.example/authorize?${new URLSearchParams(parameters)}`),
  authorizationCodeGrant: vi.fn()
}))

const flows: Array<{ cancel(): void }> = []
afterEach(() => {
  flows.splice(0).forEach(flow => flow.cancel())
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('native callback lifetime', () => {
  const options = () => ({
    config: {} as oidc.Configuration,
    issuer: 'https://id.example',
    scope: 'openid',
    port: 0,
    prepare: vi.fn(async () => 'prepared'),
    commit: vi.fn(),
    discard: vi.fn(async () => {})
  })

  const token = () => ({
    access_token: 'synthetic-access',
    refresh_token: 'synthetic-refresh',
    claims: () => ({ iss: 'https://id.example', sub: 'subject' })
  })

  it.each([
    ['en;q=0.4, vi-VN;q=0.9, ja;q=0', 'vi'],
    ['zh-TW, en;q=0.8', 'zh-hant'],
    ['fr-FR, en;q=0', undefined]
  ])('takes a supported signup preference from the authenticated browser callback (%s)', async (header, language) => {
    vi.mocked(oidc.authorizationCodeGrant).mockResolvedValue(token() as never)
    const input = options()
    const flow = await authorizeNative(input)
    flows.push(flow)
    const redirect = new URL(flow.authorizationUrl).searchParams.get('redirect_uri')!
    const response = await fetch(`${redirect}?state=state&code=code`, { headers: { 'Accept-Language': header } })

    expect(response.status).toBe(200)
    expect(await flow.completed).toBe('prepared')
    expect(input.prepare).toHaveBeenCalledWith(expect.objectContaining({ subject: 'subject' }), language)
  })

  it('continues the same browser tab into the next authorization after committing', async () => {
    vi.mocked(oidc.authorizationCodeGrant).mockResolvedValue(token() as never)
    const input = { ...options(), continueTo: () => 'https://id.example/authorize?client_id=domain' }
    const flow = await authorizeNative(input)
    flows.push(flow)
    const redirect = new URL(flow.authorizationUrl).searchParams.get('redirect_uri')!
    const response = await fetch(`${redirect}?state=state&code=code`, { redirect: 'manual' })
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('https://id.example/authorize?client_id=domain')
    expect(await flow.completed).toBe('prepared')
    expect(input.commit).toHaveBeenCalledTimes(1)
  })
  it('ends on the Atum page, and an unusable next step never fails a committed sign-in', async () => {
    for (const continueTo of [
      undefined,
      () => undefined,
      () => 'not a url',
      () => 'http://id.example/plain',
      async () => {
        throw new Error('not ready')
      }
    ]) {
      vi.mocked(oidc.authorizationCodeGrant).mockResolvedValue(token() as never)
      const flow = await authorizeNative({ ...options(), ...(continueTo ? { continueTo } : {}) })
      flows.push(flow)
      const redirect = new URL(flow.authorizationUrl).searchParams.get('redirect_uri')!
      const response = await fetch(`${redirect}?state=state&code=code`, { redirect: 'manual' })
      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toContain('text/html')
      const html = await response.text()
      expect(html).toContain('Đã đăng nhập Atum')
      expect(html).toContain('Signed in to Atum')
      expect(await flow.completed).toBe('prepared')
    }
  })
  it("Atum's pages load and run nothing, and name no token, state or server", async () => {
    vi.mocked(oidc.authorizationCodeGrant).mockResolvedValue(token() as never)
    const flow = await authorizeNative(options())
    flows.push(flow)
    const redirect = new URL(flow.authorizationUrl).searchParams.get('redirect_uri')!

    for (const [path, status, title] of [
      ['/elsewhere', 404, 'Atum'],
      ['/callback?state=state&code=code', 404, 'Atum'],
      ['/?state=wrong&code=code', 400, 'Chưa đăng nhập được'],
      ['/?state=state&code=code', 200, 'Đã đăng nhập Atum']
    ] as const) {
      const response = await fetch(new URL(path, redirect))
      expect(response.status).toBe(status)
      expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8')
      expect(response.headers.get('content-security-policy')).toContain("default-src 'none'")
      const html = await response.text()
      expect(html).toContain(`<h1>${title}</h1>`)
      expect(html).not.toMatch(/<script|src=|href=|synthetic-|state=|id\.example/)
    }
  })
  it('announces the callback once, after the state check and before the code is redeemed', async () => {
    const order: string[] = []
    vi.mocked(oidc.authorizationCodeGrant).mockImplementation(async () => {
      order.push('redeem')

      return token() as never
    })
    const onCallback = vi.fn(() => order.push('returned'))
    const flow = await authorizeNative({ ...options(), onCallback })
    flows.push(flow)
    const redirect = new URL(flow.authorizationUrl).searchParams.get('redirect_uri')!

    // A stray or forged request is not the person coming back.
    expect((await fetch(`${redirect}?state=wrong&code=code`)).status).toBe(400)
    expect(onCallback).not.toHaveBeenCalled()

    expect((await fetch(`${redirect}?state=state&code=code`)).status).toBe(200)
    expect(order).toEqual(['returned', 'redeem'])
    expect(await flow.completed).toBe('prepared')
  })
  it('never fails a sign-in because bringing the window forward threw', async () => {
    vi.mocked(oidc.authorizationCodeGrant).mockResolvedValue(token() as never)

    const flow = await authorizeNative({
      ...options(),
      onCallback: () => {
        throw new Error('window gone')
      }
    })

    flows.push(flow)
    const redirect = new URL(flow.authorizationUrl).searchParams.get('redirect_uri')!
    expect((await fetch(`${redirect}?state=state&code=code`)).status).toBe(200)
    expect(await flow.completed).toBe('prepared')
  })
  it('waits for a next step that takes a moment, then sends the same tab on', async () => {
    vi.mocked(oidc.authorizationCodeGrant).mockResolvedValue(token() as never)
    let ready!: (url: string) => void
    const next = new Promise<string>(resolve => (ready = resolve))
    const flow = await authorizeNative({ ...options(), continueTo: () => next })
    flows.push(flow)
    const settled = vi.fn()
    void flow.completed.then(settled)
    const redirect = new URL(flow.authorizationUrl).searchParams.get('redirect_uri')!
    const response = fetch(`${redirect}?state=state&code=code`, { redirect: 'manual' })
    await vi.waitFor(() => expect(oidc.authorizationCodeGrant).toHaveBeenCalled())
    // The sign-in resolves only once the next step is decided (the caller learns it from there).
    expect(settled).not.toHaveBeenCalled()
    ready('https://id.example/authorize?client_id=domain')
    expect((await response).headers.get('location')).toBe('https://id.example/authorize?client_id=domain')
    expect(await flow.completed).toBe('prepared')
  })
  it('sends no way-in hint for a plain authorization (re-auth, the domain grant)', async () => {
    const plain = await authorizeNative(options())
    flows.push(plain)
    const url = new URL(plain.authorizationUrl)
    expect(url.searchParams.has('atum_entry')).toBe(false)
    expect(url.searchParams.has('prompt')).toBe(false)
    plain.cancel()
  })
  it.each(['apple', 'google', 'email', 'create'] as const)(
    "sends the chosen way in as MAS's atum_entry=%s hint, with every guard unchanged",
    async entry => {
      const flow = await authorizeNative({ ...options(), entry })
      flows.push(flow)
      const url = new URL(flow.authorizationUrl)
      expect(url.searchParams.getAll('atum_entry')).toEqual([entry])
      // A new account uses the hint on the ordinary request, never prompt=create, which routes
      // to MAS's registration chooser first (docs/contracts/auth-entry-hint.md).
      expect(url.searchParams.has('prompt')).toBe(false)
      expect(url.searchParams.get('code_challenge_method')).toBe('S256')
      expect(url.searchParams.get('code_challenge')).toBeTruthy()
      expect(url.searchParams.get('state')).toBe('state')
      expect(url.searchParams.get('response_type')).toBe('code')
      expect(url.searchParams.get('redirect_uri')).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/)
      flow.cancel()
    }
  )
  it('binds distinct ephemeral ports on port 0 with RFC 8252 root path, avoiding fixed-port collisions', async () => {
    const first = await authorizeNative({ ...options(), port: undefined })
    const second = await authorizeNative({ ...options(), port: undefined })
    flows.push(first, second)
    const firstRedirect = new URL(new URL(first.authorizationUrl).searchParams.get('redirect_uri')!)
    const secondRedirect = new URL(new URL(second.authorizationUrl).searchParams.get('redirect_uri')!)
    expect(firstRedirect.hostname).toBe('127.0.0.1')
    expect(firstRedirect.pathname).toBe('/')
    expect(secondRedirect.pathname).toBe('/')
    expect(Number(firstRedirect.port)).toBeGreaterThan(0)
    expect(Number(secondRedirect.port)).toBeGreaterThan(0)
    expect(firstRedirect.port).not.toBe(secondRedirect.port)
  })
  it('supports IPv6 [::1] RFC 8252 loopback callback fallback and explicit legacy /callback path', async () => {
    vi.mocked(oidc.authorizationCodeGrant).mockResolvedValue(token() as never)
    const ipv6Flow = await authorizeNative({ ...options(), hosts: ['::1'] })
    flows.push(ipv6Flow)
    const ipv6Redirect = new URL(ipv6Flow.authorizationUrl).searchParams.get('redirect_uri')!
    expect(ipv6Redirect).toMatch(/^http:\/\/\[::1\]:\d+\/$/)
    expect((await fetch(new URL('/favicon.ico', ipv6Redirect))).status).toBe(404)
    expect((await fetch(`${ipv6Redirect}?state=state&code=code`)).status).toBe(200)
    expect(await ipv6Flow.completed).toBe('prepared')

    const legacyFlow = await authorizeNative({ ...options(), callbackPath: '/callback' })
    flows.push(legacyFlow)
    const legacyRedirect = new URL(legacyFlow.authorizationUrl).searchParams.get('redirect_uri')!
    expect(legacyRedirect).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/callback$/)
    expect((await fetch(`${legacyRedirect}?state=state&code=code`)).status).toBe(200)
    expect(await legacyFlow.completed).toBe('prepared')
  })
  it('refuses a way-in hint outside the contract from any caller, before listening', async () => {
    for (const entry of ['Apple', 'password', 'google&prompt=none', '']) {
      await expect(authorizeNative({ ...options(), entry: entry as never })).rejects.toThrow(
        'matrix_sign_in_entry_invalid'
      )
    }
  })
  it('checks state before library redemption and consumes the callback once', async () => {
    vi.mocked(oidc.authorizationCodeGrant).mockResolvedValue(token() as never)
    const input = options()
    const flow = await authorizeNative(input)
    flows.push(flow)
    const redirect = new URL(flow.authorizationUrl).searchParams.get('redirect_uri')!
    expect((await fetch(`${redirect}?state=wrong&code=code`)).status).toBe(400)
    expect(oidc.authorizationCodeGrant).not.toHaveBeenCalled()
    expect((await fetch(`${redirect}?state=state&code=code`)).status).toBe(200)
    expect(await flow.completed).toBe('prepared')
    expect(input.commit).toHaveBeenCalledTimes(1)
  })
  it('rejects malformed callback URLs without exiting the process or consuming the valid callback', async () => {
    vi.mocked(oidc.authorizationCodeGrant).mockResolvedValue(token() as never)
    const input = options()
    const flow = await authorizeNative(input)
    flows.push(flow)
    const redirect = new URL(new URL(flow.authorizationUrl).searchParams.get('redirect_uri')!)

    const status = await new Promise<number | undefined>((resolve, reject) => {
      const req = request({ hostname: redirect.hostname, port: redirect.port, path: '//[' }, response => {
        response.resume()
        resolve(response.statusCode)
      })

      req.on('error', reject)
      req.end()
    })

    expect(status).toBe(400)
    expect(oidc.authorizationCodeGrant).not.toHaveBeenCalled()
    expect((await fetch(`${redirect}?state=state&code=code`)).status).toBe(200)
    await expect(flow.completed).resolves.toBe('prepared')
  })
  it('owns the commit guard even when async preparation finishes after cancellation', async () => {
    vi.mocked(oidc.authorizationCodeGrant).mockResolvedValue(token() as never)
    let finish!: (value: string) => void
    let entered!: () => void

    const started = new Promise<void>(resolve => {
      entered = resolve
    })

    const input = {
      ...options(),
      prepare: async () => {
        entered()

        return new Promise<string>(resolve => {
          finish = resolve
        })
      }
    }

    const flow = await authorizeNative(input)
    flows.push(flow)
    const redirect = new URL(flow.authorizationUrl).searchParams.get('redirect_uri')!
    const response = fetch(`${redirect}?state=state&code=code`)
    await started
    flow.cancel()
    finish('late')
    expect((await response).status).toBe(400)
    await expect(flow.completed).rejects.toThrow('cancelled')
    expect(input.commit).not.toHaveBeenCalled()
    expect(input.discard).toHaveBeenCalledTimes(1)
  })
  it('reclaims an issued grant after identity preparation fails, without leaking provider errors', async () => {
    vi.mocked(oidc.authorizationCodeGrant).mockResolvedValue(token() as never)

    const input = {
      ...options(),
      prepare: async () => {
        throw new Error('private provider payload')
      }
    }

    const flow = await authorizeNative(input)
    flows.push(flow)
    const redirect = new URL(flow.authorizationUrl).searchParams.get('redirect_uri')!
    const response = await fetch(`${redirect}?state=state&code=code`)
    const html = await response.text()
    expect(html).not.toContain('private provider')
    expect(html).toContain('<h1>Chưa đăng nhập được</h1>')
    await expect(flow.completed).rejects.toThrow('matrix_login_failed')
    expect(input.discard).toHaveBeenCalledTimes(1)
  })
  it('keeps onboarding alive past three minutes and reports the fifteen-minute deadline distinctly', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const input = options()
    const flow = await authorizeNative(input)
    flows.push(flow)
    const settled = vi.fn()
    void flow.completed.then(settled, settled)
    await vi.advanceTimersByTimeAsync(180_001)
    expect(settled).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(720_000)
    await expect(flow.completed).rejects.toThrow('matrix_login_timed_out')
    expect(input.commit).not.toHaveBeenCalled()
  })
  it('discards a prepared grant arriving after timeout instead of committing it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    vi.mocked(oidc.authorizationCodeGrant).mockResolvedValue(token() as never)
    let finish!: (value: string) => void
    let entered!: () => void

    const started = new Promise<void>(resolve => {
      entered = resolve
    })

    const input = {
      ...options(),
      timeoutMs: 1000,
      prepare: async () => {
        entered()

        return new Promise<string>(resolve => {
          finish = resolve
        })
      }
    }

    const flow = await authorizeNative(input)
    flows.push(flow)
    const redirect = new URL(flow.authorizationUrl).searchParams.get('redirect_uri')!
    const response = fetch(`${redirect}?state=state&code=code`)
    await started
    await vi.advanceTimersByTimeAsync(1000)
    await expect(flow.completed).rejects.toThrow('matrix_login_timed_out')
    finish('late')
    expect((await response).status).toBe(400)
    expect(input.commit).not.toHaveBeenCalled()
    expect(input.discard).toHaveBeenCalledTimes(1)
  })
  it('treats an authenticated-state provider denial as cancellation, without exposing provider text', async () => {
    vi.mocked(oidc.authorizationCodeGrant).mockRejectedValue(
      new oidc.AuthorizationResponseError('denied', { cause: new URLSearchParams('error=access_denied') })
    )
    const input = options()
    const flow = await authorizeNative(input)
    flows.push(flow)
    const redirect = new URL(flow.authorizationUrl).searchParams.get('redirect_uri')!
    expect((await fetch(`${redirect}?state=wrong&error=access_denied`)).status).toBe(400)
    expect(oidc.authorizationCodeGrant).not.toHaveBeenCalled()
    await fetch(`${redirect}?state=state&error=access_denied`)
    await expect(flow.completed).rejects.toThrow('matrix_login_cancelled')
    expect(input.commit).not.toHaveBeenCalled()
  })
})
