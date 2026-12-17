import { setTimeout as delay } from 'node:timers/promises'

import { withLoopbackTimeout } from './provider-config'

const RELAY = 'https://relay.atumplatform.com'
const LINK_FEATURES = { managedTunnelsEnabled: true, notificationsEnabled: false, liveActivitiesEnabled: false }

export type ConnectDisconnectReason = 'revoked' | 'unlinked'

interface ConnectOptions {
  origin: string
  ownerFetch: typeof fetch
  relayFetch: typeof fetch
  assertion(): Promise<string>
  current(): boolean
  signal: AbortSignal
  disconnect(reason?: ConnectDisconnectReason): Promise<void>
  canLink(): boolean | 'recover' | 'defer'
  canRepairTunnel?(): boolean
  rememberLink(): void
}

function text(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

/** Read the native Connect state and establish a managed link if this Work home needs one. */
export async function ensureConnectMcpUrl(options: ConnectOptions): Promise<string | undefined> {
  const { origin, ownerFetch, relayFetch, signal, current } = options

  if (!/^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/u.test(origin)) {throw new Error('work_connect_unavailable')}

  const json = async (request: typeof fetch, url: string, init: RequestInit, timeout = 5_000) => {
    if (!current()) {throw new Error('work_account_changed')}
    if (signal.aborted) {throw signal.reason}

    const response = await request(url, { ...init, redirect: 'error', signal: withLoopbackTimeout(signal, timeout) })

    if (!current()) {throw new Error('work_account_changed')}
    if (signal.aborted) {throw signal.reason}
    if (!response.ok) {throw new Error('work_connect_unavailable')}

    return response.json()
  }
  const post = (payload: object) => ({
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload)
  })
  const readState = () => json(ownerFetch, `${origin}/api/connect/link-state`, { credentials: 'include' })
  let state = await readState()
  const wasLinked = state.linked === true

  const pendingTunnel = () => state.linked === true && state.linkRevoked !== true &&
    state.managedTunnelActive === true && !state.tunnelHostname

  const waitForHostname = async () => {
    // The native link can be committed before cloudflared supplies the hostname.
    for (const wait of [250, 500, 1_000, 1_500, 2_000, 2_500]) {
      if (!pendingTunnel()) {break}
      await delay(wait, undefined, { signal })
      state = await readState()
    }
  }

  await waitForHostname()

  if (state.linkRevoked === true) {
    await options.disconnect('revoked')

    return undefined
  }

  // A linked, publish-only home never requests a tunnel. An unlinked home needs
  // both native permission and the desktop owner's current consent.
  const repairing = pendingTunnel() && options.canRepairTunnel?.()

  if (state.linked === false || repairing) {
    // Distinguish a fresh unlinked home that is about to establish its managed link from an
    // unlinked/revoked home that cannot or will not re-link (so consumers like Phone do not
    // abort their own initial link acquisition before setup even starts).
    const allowed = repairing || (!wasLinked && state.linkableHere !== false && options.canLink())

    // Another consumer is linking or the relay is cooling down. Do not unlink
    // the last holder (which would also discard the retry budget).
    if (allowed === 'defer') {return undefined}

    if (!allowed) {
      await options.disconnect('unlinked')

      return undefined
    }

    const relay = async (path: string, payload: object, timeout: number) => {
      if (!current()) {throw new Error('work_account_changed')}
      const assertion = await options.assertion()
      const init = post(payload)

      return json(relayFetch, `${RELAY}/v1/client/${path}`, {
        ...init, credentials: 'omit', headers: { ...init.headers, authorization: `Bearer ${assertion}` }
      }, timeout)
    }

    const { environmentId } = await json(ownerFetch, `${origin}/.well-known/t3/environment`, { credentials: 'include' })
    const { challenge } = await relay('environment-link-challenges', LINK_FEATURES, 15_000)

    if (!text(environmentId) || !text(challenge)) {throw new Error('work_connect_invalid_challenge')}

    const local = new URL(origin)
    const proof = await json(ownerFetch, `${origin}/api/connect/link-proof`, {
      ...post({
        challenge,
        relayIssuer: RELAY,
        endpoint: { providerKind: 'cloudflare_tunnel', httpBaseUrl: local.origin, wsBaseUrl: `ws://${local.host}` },
        origin: { localHttpHost: local.hostname, localHttpPort: Number(local.port) }
      }),
      credentials: 'include'
    })

    if (!text(proof)) {throw new Error('work_connect_invalid_proof')}

    // The challenge and relay exchange can each outlast a user unlink. Recheck
    // the native intent before both the relay write and the local config write.
    const stillAuthorized = async () => {
      state = await readState()

      if (state.linkRevoked === true || (state.linked === false && (repairing || state.linkableHere === false))) {
        await options.disconnect(state.linkRevoked === true ? 'revoked' : 'unlinked')

        return false
      }

      return repairing ? pendingTunnel() : state.linked === false
    }

    const recheck = repairing || allowed === 'recover'

    if (recheck && !await stillAuthorized()) {return undefined}

    const link = await relay('environment-links', { ...LINK_FEATURES, proof }, 60_000)

    if (link.ok !== true || link.environmentId !== environmentId || link.endpoint?.providerKind !== 'cloudflare_tunnel' ||
        link.endpointRuntime?.providerKind !== 'cloudflare_tunnel' || !text(link.endpointRuntime.connectorToken) ||
        link.relayIssuer !== RELAY || !text(link.cloudUserId) || !text(link.environmentCredential) || !text(link.cloudMintPublicKey)) {
      throw new Error('work_connect_invalid_link')
    }

    if (recheck && !await stillAuthorized()) {return undefined}

    // Record custody before applying the config. An interrupted response may still have enabled the link.
    if (!current()) {throw new Error('work_account_changed')}
    options.rememberLink()
    await json(ownerFetch, `${origin}/api/connect/relay-config`, {
      ...post({
        relayUrl: RELAY, relayIssuer: link.relayIssuer, cloudUserId: link.cloudUserId,
        environmentCredential: link.environmentCredential, cloudMintPublicKey: link.cloudMintPublicKey, endpointRuntime: link.endpointRuntime
      }),
      credentials: 'include'
    }, 60_000)
    state = await readState()
    await waitForHostname()
  }

  if (state.linkRevoked === true) {
    await options.disconnect('revoked')
    return undefined
  }

  if (state.linked === false || (state.linked === true && (!state.tunnelHostname || state.managedTunnelActive === false))) {
    return undefined
  }

  if (state.linked !== true || typeof state.tunnelHostname !== 'string' || !/^[a-z0-9.-]+$/iu.test(state.tunnelHostname)) {
    throw new Error('work_connect_unavailable')
  }

  return new URL('/mcp', `https://${state.tunnelHostname}`).href
}
