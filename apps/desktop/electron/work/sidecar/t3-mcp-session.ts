import { createHash, randomBytes } from 'node:crypto'

import { withLoopbackTimeout } from '../surface/provider-config'

export interface SecretStore {
  get(key: string): string | undefined
  set(key: string, value: string): void
  delete(key: string): void
}

export function memorySecretStore(): SecretStore {
  const map = new Map<string, string>()

  return { get: key => map.get(key), set: (key, value) => void map.set(key, value), delete: key => void map.delete(key) }
}

export interface SessionIdSource {
  sessionIds(): Promise<string[]>
  revokeSession(id: string): Promise<void>
}

const REDIRECT_BASE = 'http://127.0.0.1:9/cb'

interface IssueOptions {
  origin: string
  registrationEndpoint?: string
  ownerFetch: typeof fetch
  name: string
  access: string
  fetch?: typeof fetch
  now?: () => number
  signal?: AbortSignal
  onClientRegistered?(clientId: string): Promise<void> | void
}

/** The native DCR, pairing approval and PKCE exchange for Connect publication. */
export async function issueT3McpSession(
  input: IssueOptions
): Promise<{ token: string; sessionId: string; expiresAt: number; clientId: string }> {
  const { origin, fetch: request = fetch, now = Date.now, signal } = input
  const preTokenSignal = () =>
    signal ? withLoopbackTimeout(signal, 15_000) : AbortSignal.timeout(15_000)
  const post = async (url: string, body: object | URLSearchParams, failure: string, requestSignal: AbortSignal, owner = false) => {
    requestSignal.throwIfAborted()
    const form = body instanceof URLSearchParams
    const response = await (owner ? input.ownerFetch : request)(url, {
      method: 'POST',
      headers: { 'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json' },
      body: form ? body : JSON.stringify(body), credentials: owner ? 'include' : 'omit',
      redirect: 'error', signal: requestSignal
    })

    if (!response.ok) {throw new Error(failure)}

    return response.json().catch(() => {
      requestSignal.throwIfAborted()
      throw new Error(failure)
    })
  }
  // Include a fresh 192-bit per-mint nonce in the loopback redirect URI so Work's deterministic
  // client_id derivation (signed over name + redirect_uris) yields a unique, unguessable client_id
  // per mint: outside clients cannot collide and rotations get distinct IDs.
  const redirectUri = `${REDIRECT_BASE}/${randomBytes(24).toString('base64url')}`
  const { client_id } = await post(input.registrationEndpoint ?? `${origin}/oauth/mcp/register`, {
    client_name: input.name,
    redirect_uris: [redirectUri],
    token_endpoint_auth_method: 'none'
  }, 't3_oauth_register_failed', preTokenSignal())

  if (typeof client_id !== 'string' || !client_id) {throw new Error('t3_oauth_register_failed')}

  signal?.throwIfAborted()
  await input.onClientRegistered?.(client_id)
  signal?.throwIfAborted()

  const { credential: code, access } = await post(`${origin}/api/auth/pairing-token`, {
    label: 'oauth-owner', access: input.access
  }, 't3_pairing_code_unavailable', preTokenSignal(), true)

  if (typeof code !== 'string' || !code || access !== input.access) {throw new Error('t3_pairing_code_unavailable')}

  const verifier = randomBytes(32).toString('base64url')
  const state = randomBytes(24).toString('base64url')
  const resource = `${origin}/mcp`
  const { redirectTo } = await post(`${origin}/oauth/mcp/decision`, {
    authorization: {
      response_type: 'code', client_id, redirect_uri: redirectUri, state, resource,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256'
    },
    decision: { _tag: 'pairing-code', access: input.access, code }
  }, 't3_oauth_decision_failed', preTokenSignal())

  const callback = typeof redirectTo === 'string' ? new URL(redirectTo) : undefined
  const authCode = callback?.searchParams.get('code')

  if (!callback || !authCode || callback.searchParams.get('state') !== state ||
      `${callback.origin}${callback.pathname}` !== redirectUri || callback.username || callback.password) {
    throw new Error('t3_oauth_decision_failed')
  }

  const requestedAt = now()
  signal?.throwIfAborted()
  // Once sent, finish the exchange so withdrawal can revoke the minted session.
  const { access_token, expires_in } = await post(`${origin}/oauth/mcp/token`, new URLSearchParams({
    grant_type: 'authorization_code', code: authCode, redirect_uri: redirectUri, client_id, code_verifier: verifier, resource
  }), 't3_oauth_token_failed', AbortSignal.timeout(15_000))

  // T3 SessionStore signs base64url session claims containing sid. Read it only from the token exchanged
  // directly with loopback Work. A global list diff races concurrent sign-ins.
  if (typeof access_token !== 'string' || !/^[\w-]+\.[\w-]+$/u.test(access_token)) {
    throw new Error('t3_oauth_token_failed')
  }

  let claims: { kind?: unknown; sid?: unknown } | null

  try {
    claims = JSON.parse(Buffer.from(access_token.split('.')[0], 'base64url').toString('utf8'))
  } catch {
    throw new Error('t3_session_unidentified')
  }

  if (claims?.kind !== 'session' || typeof claims.sid !== 'string' ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iu.test(claims.sid)) {
    throw new Error('t3_session_unidentified')
  }

  return {
    token: access_token,
    sessionId: claims.sid,
    expiresAt: typeof expires_in === 'number' ? requestedAt + expires_in * 1000 : 0,
    clientId: client_id
  }
}
