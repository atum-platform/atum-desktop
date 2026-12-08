import { createServer, type ServerResponse } from 'node:http'

import * as oidc from 'openid-client'

import { type DesktopLocale, desktopLocaleFor } from '../../shared/desktop-locale'
import type { MatrixSignInMethod } from '../../shared/matrix'

import { MATRIX_CALLBACK_PAGE_HEADERS, type MatrixCallbackPage, matrixCallbackPage } from './callback-page'

/** Ends a callback request on one of Atum's own pages (callback-page.ts). */
function page(res: ServerResponse, status: number, kind: MatrixCallbackPage) {
  res.writeHead(status, MATRIX_CALLBACK_PAGE_HEADERS).end(matrixCallbackPage(kind))
}

export interface NativeGrant {
  accessToken: string
  refreshToken: string
  issuer: string
  subject: string
  expiresAt?: number
}

/** Report a supported browser preference from the MAS sign-in trip, without retaining the header. */
function browserSignInLanguage(header: string | undefined): DesktopLocale | undefined {
  const languages = (header ?? '').split(',').map(entry => {
    const [tag = '', parameter] = entry.trim().split(';')
    const weight = parameter === undefined ? 1 : Number(parameter.trim().replace(/^q=/i, ''))

    return { tag: tag.trim(), weight }
  })

  return desktopLocaleFor(
    languages
      .filter(({ tag, weight }) => /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i.test(tag) && weight > 0 && weight <= 1)
      .sort((a, b) => b.weight - a.weight)
      .map(({ tag }) => tag)
  )
}

/** The only `atum_entry` values MAS reads (atum-platform docs/contracts/auth-entry-hint.md). */
const ENTRY_HINTS: ReadonlySet<string> = new Set<MatrixSignInMethod>(['apple', 'google', 'email', 'create'])

/** Library-owned OAuth; this adapter owns only the callback and commit lifetime. */
export async function authorizeNative<T>({
  config,
  issuer,
  scope,
  port = 0,
  callbackPath = '/',
  hosts,
  prepare,
  commit,
  discard,
  continueTo,
  onCallback,
  entry,
  // Browser registration, email verification and upstream MFA need more time
  // than an already-registered password login. Expiry is not user cancellation.
  timeoutMs = 15 * 60_000
}: {
  config: oidc.Configuration
  issuer: string
  scope: string
  port?: number
  /** Loopback callback path registered at MAS: `/` for RFC 8252 portless combined clients,
   * `/callback` only for legacy fixed-port Matrix-only configurations. */
  callbackPath?: '/' | '/callback'
  /** Loopback hosts to try in order (defaults to IPv4 then IPv6 loopback for portless `/`). */
  hosts?: ReadonlyArray<'127.0.0.1' | '::1'>
  prepare: (grant: NativeGrant, browserLanguage?: DesktopLocale) => Promise<T>
  commit: (value: T) => void
  discard: (grant: NativeGrant) => Promise<void>
  /** Next authorization in the same browser tab, if any. It may take a moment to be ready (the
   * caller bounds it); nothing it does fails the sign-in. */
  continueTo?: () => string | undefined | Promise<string | undefined>
  /** The browser is back with this authorization's answer: called once, after the state check
   * and before the code is redeemed, so the app can come to the front while the rest plays. */
  onCallback?: () => void
  /** The way in chosen on the welcome screen, sent as MAS's `atum_entry` hint so the browser
   * opens straight at Apple, Google, the email page or registration (atum-platform
   * docs/contracts/auth-entry-hint.md). Presentation only: MAS still owns the grant, PKCE and
   * state, and shows its ordinary chooser for a hint it can't honour. Absent for re-auth. */
  entry?: MatrixSignInMethod
  timeoutMs?: number
}) {
  // Every caller, not only the IPC boundary: nothing else rides on the authorization URL.
  if (entry !== undefined && !ENTRY_HINTS.has(entry)) {
    throw new Error('matrix_sign_in_entry_invalid')
  }

  const verifier = oidc.randomPKCECodeVerifier()
  const challenge = await oidc.calculatePKCECodeChallenge(verifier)
  const state = oidc.randomState()
  const nonce = oidc.randomNonce()
  let live = true
  let consumed = false
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  let timer: ReturnType<typeof setTimeout>
  let redirectUri: string

  const completed = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })

  void completed.catch(() => {})

  const finish = () => {
    live = false
    clearTimeout(timer)
    listener.close()
    listener.closeIdleConnections()
  }

  const cancel = () => {
    finish()
    reject(new Error('matrix_login_cancelled'))
  }

  const listener = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    let url: URL

    try {
      url = new URL(req.url ?? '/', redirectUri)
    } catch {
      page(res, 400, 'failed')

      return
    }

    const expected = new URL(redirectUri)

    if (
      req.method !== 'GET' ||
      req.headers.host !== expected.host ||
      url.origin !== expected.origin ||
      url.pathname !== callbackPath
    ) {
      page(res, 404, 'missing')

      return
    }

    if (!live || consumed || url.searchParams.getAll('state').length !== 1 || url.searchParams.get('state') !== state) {
      page(res, 400, 'failed')

      return
    }

    consumed = true
    let grant: NativeGrant | undefined
    let committed = false

    // The person is back from the browser: the app comes to the front now, while the code is
    // redeemed and any next step plays in the tab behind it. Never fails the callback.
    try {
      onCallback?.()
    } catch {
      // Bringing a window forward is a courtesy.
    }

    try {
      const tokens = await oidc.authorizationCodeGrant(config, url, {
        pkceCodeVerifier: verifier,
        expectedState: state,
        expectedNonce: nonce
      })

      const claims = tokens.claims()
      // Preserve issued credentials for cleanup even if identity validation fails.
      grant = {
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token ?? '',
        issuer: claims?.iss ?? '',
        subject: claims?.sub ?? '',
        ...(typeof tokens.expires_in === 'number' ? { expiresAt: Date.now() + tokens.expires_in * 1000 } : {})
      }

      if (!grant.refreshToken || !grant.subject || grant.issuer !== issuer) {
        throw new Error('invalid_identity')
      }

      const value = await prepare(grant, browserSignInLanguage(req.headers['accept-language']))

      if (!live) {
        throw new Error('expired_callback')
      }

      // This synchronous guarded commit is the ONLY persistence point. Async
      // prepare cannot save late credentials after cancellation or logout.
      commit(value)
      committed = true

      // Committed: nothing after this line may fail the sign-in. The caller learns the next
      // step's outcome from that step itself, so it is decided before the sign-in resolves.
      try {
        const next = await continueTo?.()

        if (next && httpsUrl(next)) {
          res.writeHead(302, { Location: next }).end()
        } else {
          page(res, 200, 'signed_in')
        }
      } catch {
        if (!res.headersSent) {
          page(res, 200, 'signed_in')
        }
      }

      resolve(value)
    } catch (error) {
      if (grant && !committed) {
        await discard(grant).catch(() => {})
      }

      page(res, 400, 'failed')
      const cancelled = error instanceof oidc.AuthorizationResponseError && error.error === 'access_denied'
      reject(new Error(cancelled ? 'matrix_login_cancelled' : 'matrix_login_failed'))
    } finally {
      finish()
    }
  })

  const listenOrder = hosts ?? (port === 0 && callbackPath === '/' ? (['127.0.0.1', '::1'] as const) : (['127.0.0.1'] as const))
  let lastError: unknown

  for (const host of listenOrder) {
    try {
      await new Promise<void>((yes, no) => {
        const onError = (error: Error) => {
          listener.off('listening', onListening)
          no(error)
        }
        const onListening = () => {
          listener.off('error', onError)
          yes()
        }
        listener.once('error', onError)
        listener.once('listening', onListening)
        listener.listen({ port, host, ...(host === '::1' ? { ipv6Only: true } : {}) })
      })
      lastError = undefined
      break
    } catch (error) {
      lastError = error
    }
  }

  if (lastError !== undefined) {
    listener.close()
    throw lastError
  }

  const address = listener.address()

  if (!address || typeof address === 'string') {
    listener.close()
    throw new Error('matrix_callback_unavailable')
  }

  const loopbackHost = address.family === 'IPv6' ? '[::1]' : '127.0.0.1'
  redirectUri = `http://${loopbackHost}:${address.port}${callbackPath}`
  timer = setTimeout(() => {
    finish()
    reject(new Error('matrix_login_timed_out'))
  }, timeoutMs)

  const authorizationUrl = oidc.buildAuthorizationUrl(config, {
    redirect_uri: redirectUri,
    response_type: 'code',
    scope,
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    ...(entry ? { atum_entry: entry } : {})
  }).href

  return { authorizationUrl, completed, cancel }
}

function httpsUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}
