import { WORK_STARTUP_PLAN_READY_WAIT_MS } from '../../../shared/matrix-work'
import type { WorkIncarnation } from '../sidecar/process'

export interface OwnerFetch {
  fetch(input: string, init: RequestInit): Promise<Response>
  /** Direct loopback HMAC bootstrap token (Work 0.1.31+) for headless Main auth without a WebView cookie. */
  bootstrapToken?(): string | undefined
}

export interface WorkSocketTarget {
  url: URL
  headers?: Record<string, string>
  authMode: 'bootstrap' | 'cookie'
}

export const WORK_PROVIDER_REFRESH = {
  tag: 'server.refreshProviders',
  payload: { workspaceSnapshotsOnDemand: true },
  timeoutMs: WORK_STARTUP_PLAN_READY_WAIT_MS
}

const LOOPBACK_ORIGIN_RE = /^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/u
const LOOPBACK_BOOTSTRAP_HTTP_PATHS = new Set(['/api/connect/link-state', '/api/auth/sessions'])
const loopbackCallerSignals = new WeakMap<AbortSignal, AbortSignal>()

/**
 * Combine a caller cancellation signal with a per-attempt timeout while remembering the caller
 * signal separately so a post-pairing retry can issue a fresh 5 s timeout without dropping caller abort.
 */
export function withLoopbackTimeout(callerSignal: AbortSignal, timeoutMs: number): AbortSignal {
  const combined = AbortSignal.any([callerSignal, AbortSignal.timeout(timeoutMs)])
  loopbackCallerSignals.set(combined, callerSignal)

  return combined
}

export function isLoopbackWorkOrigin(origin: string): boolean {
  return LOOPBACK_ORIGIN_RE.test(origin)
}

/**
 * Direct loopback WebSocket target using `desktopBootstrapToken` (Work 0.1.31+),
 * requiring zero hidden WebView or browser cookie.
 */
export function workBootstrapSocketTarget(origin: string, token: string | undefined): WorkSocketTarget | undefined {
  if (!isLoopbackWorkOrigin(origin) || !token) {return undefined}

  const url = new URL('/ws', origin)
  url.protocol = 'ws:'
  url.searchParams.set('orchestrationProtocol', '2')

  return {
    url,
    headers: { authorization: `Bearer ${token}` },
    authMode: 'bootstrap'
  }
}

export async function workOwnerSocketUrl(origin: string, owner: OwnerFetch, signal?: AbortSignal): Promise<URL | undefined> {
  if (!isLoopbackWorkOrigin(origin)) {return undefined}

  // `withLoopbackTimeout` remembers the caller's signal: a retry after owner pairing gets a fresh
  // timeout but still honours the caller's abort (teardown never pairs or retries).
  const ticket = await owner.fetch(`${origin}/api/auth/websocket-ticket/rpc`, {
    method: 'POST', credentials: 'include', redirect: 'error',
    signal: signal ? withLoopbackTimeout(signal, 8_000) : AbortSignal.timeout(8_000)
  })

  const body = ticket.ok ? await ticket.json() as { ticket?: unknown } : undefined

  if (typeof body?.ticket !== 'string' || !body.ticket) {return undefined}

  const url = new URL('/ws', origin)
  url.protocol = 'ws:'
  url.searchParams.set('orchestrationProtocol', '2')
  url.searchParams.set('wsTicket', body.ticket)

  return url
}

export async function workOwnerSocketTarget(
  origin: string,
  owner: OwnerFetch,
  signal?: AbortSignal,
  preferBootstrap = true
): Promise<WorkSocketTarget | undefined> {
  if (!isLoopbackWorkOrigin(origin)) {return undefined}

  if (preferBootstrap) {
    const token = owner.bootstrapToken?.()
    const direct = workBootstrapSocketTarget(origin, token)

    if (direct) {return direct}
  }

  const url = await workOwnerSocketUrl(origin, owner, signal)

  return url ? { url, authMode: 'cookie' } : undefined
}

export interface LoopbackBootstrapProbeResult {
  status: 'supported' | 'unsupported' | 'unavailable'
  linkState?: { linked?: boolean; linkableHere?: boolean; linkRevoked?: boolean }
}

/**
 * Probe whether the running local `t3` server actually honors `desktopBootstrapToken` on loopback
 * (Work 0.1.31+) instead of assuming token presence means support (older Work 0.1.30 rejects it
 * with 401/403 and must fall back to the paired owner view).
 */
export async function probeWorkLoopbackBootstrap(
  origin: string,
  token: string | undefined,
  signal?: AbortSignal,
  directFetch: typeof fetch = fetch
): Promise<LoopbackBootstrapProbeResult> {
  if (!isLoopbackWorkOrigin(origin) || !token) {
    return { status: 'unsupported' }
  }

  try {
    const response = await directFetch(`${origin}/api/connect/link-state`, {
      method: 'GET',
      credentials: 'omit',
      redirect: 'error',
      headers: { authorization: `Bearer ${token}` },
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(5_000)]) : AbortSignal.timeout(5_000)
    })

    if (response.status === 401 || response.status === 403 || response.status === 404) {
      await response.body?.cancel().catch(() => undefined)

      return { status: 'unsupported' }
    }

    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)

      return { status: 'unavailable' }
    }

    const body = await response.json().catch(() => undefined) as
      | { linked?: unknown; linkableHere?: unknown; linkRevoked?: unknown }
      | undefined

    return {
      status: 'supported',
      ...(body && typeof body === 'object'
        ? {
            linkState: {
              ...(typeof body.linked === 'boolean' ? { linked: body.linked } : {}),
              ...(typeof body.linkableHere === 'boolean' ? { linkableHere: body.linkableHere } : {}),
              ...(typeof body.linkRevoked === 'boolean' ? { linkRevoked: body.linkRevoked } : {})
            }
          }
        : {})
    }
  } catch {
    return { status: 'unavailable' }
  }
}

/**
 * Loopback HTTP fetch that uses `Authorization: Bearer <desktopBootstrapToken>` on the two
 * Work 0.1.31+ allowlisted GET routes (`/api/connect/link-state` and `/api/auth/sessions`),
 * transparently falling back to cookie-authenticated `ownerFetch` on 401/403 (Work 0.1.30),
 * when a fresh unlinked Work 0.1.31 home needs owner pairing to establish its link
 * (`{ linked: false, linkableHere: false }`), or for non-allowlisted mutations (lazily pairing
 * the owner cookie once on a same-origin loopback 401 such as cold-boot `POST /api/auth/pairing-token`).
 */
export function createWorkLoopbackFetch(
  origin: string,
  ownerFetch: typeof fetch,
  bootstrapToken?: () => string | undefined,
  directFetch: typeof fetch = fetch,
  onNeedsOwnerPairing?: () => Promise<void> | void
): typeof fetch {
  const retryAfterOwnerPairing = async (
    input: RequestInfo | URL,
    init: RequestInit | undefined,
    retryTimeoutMs: number
  ): Promise<Response> => {
    const priorSignal = init?.signal
    const isTimeoutAbort = Boolean(
      priorSignal?.aborted &&
      (priorSignal.reason as { name?: string } | undefined)?.name === 'TimeoutError'
    )
    const callerSignal = priorSignal
      ? (loopbackCallerSignals.get(priorSignal) ?? (isTimeoutAbort ? undefined : priorSignal))
      : undefined

    if (callerSignal?.aborted) {
      throw callerSignal.reason
    }

    await onNeedsOwnerPairing?.()

    if (callerSignal?.aborted) {
      throw callerSignal.reason
    }

    // Owner pairing can take up to 20 s, consuming most or all of the pre-pairing deadline.
    // Compose any explicit caller cancellation signal with a brand-new timeout for the retry.
    const retryTimeout = AbortSignal.timeout(retryTimeoutMs)
    const freshSignal = callerSignal
      ? AbortSignal.any([callerSignal, retryTimeout])
      : retryTimeout

    return ownerFetch(input, { ...init, signal: freshSignal })
  }

  return async (input, init) => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const method = (init?.method ?? 'GET').toUpperCase()
    const token = bootstrapToken?.()

    let needsOwnerPairingRetry = false
    let sameOriginLoopback = false

    if (isLoopbackWorkOrigin(origin)) {
      try {
        sameOriginLoopback = new URL(rawUrl).origin === origin
      } catch {
        sameOriginLoopback = false
      }
    }

    if (token && method === 'GET' && sameOriginLoopback) {
      try {
        const parsed = new URL(rawUrl)

        if (LOOPBACK_BOOTSTRAP_HTTP_PATHS.has(parsed.pathname)) {
          const headers = new Headers(init?.headers)
          headers.delete('origin')
          headers.set('authorization', `Bearer ${token}`)
          const response = await directFetch(rawUrl, {
            ...init,
            method: 'GET',
            credentials: 'omit',
            redirect: 'error',
            headers
          })

          if (response.status !== 401 && response.status !== 403 && response.status !== 404) {
            if (parsed.pathname === '/api/connect/link-state' && response.ok) {
              // Work 0.1.31 read-only bootstrap auth returns `{ linked: false, linkableHere: false }`
              // on fresh unlinked Work homes. Fall through to the paired owner session so initial
              // cloud linking can complete while keeping bootstrap auth read-only once linked.
              const body = await response.clone().json().catch(() => undefined) as
                | { linked?: unknown; linkRevoked?: unknown }
                | undefined

              if (body?.linked === false && body?.linkRevoked !== true) {
                await response.body?.cancel().catch(() => undefined)
                needsOwnerPairingRetry = true
              }
            }

            if (!needsOwnerPairingRetry) {
              return response
            }
          } else {
            await response.body?.cancel().catch(() => undefined)
          }
        }
      } catch {
        // Fall through to cookie-backed ownerFetch on loopback bootstrap transport error.
      }
    }

    if (needsOwnerPairingRetry) {
      return retryAfterOwnerPairing(input, init, 5_000)
    }

    const response = await ownerFetch(input, init)

    // Cold-boot headless Work 0.1.31+ homes skip mounting the hidden owner view when already linked.
    // Any cookie-authenticated loopback mutation (such as `POST /api/auth/pairing-token` during an
    // MCP session rotation or renewal) gets 401 until the owner cookie is paired once.
    const canReplayBody = !(init?.body instanceof ReadableStream) && !(input instanceof Request && input.bodyUsed)
    if (response.status === 401 && sameOriginLoopback && onNeedsOwnerPairing && canReplayBody) {
      await response.body?.cancel().catch(() => undefined)

      return retryAfterOwnerPairing(input, init, 15_000)
    }

    return response
  }
}

/**
 * List client session IDs over direct loopback `GET /api/auth/sessions` (Work 0.1.31+),
 * avoiding a `t3` CLI subprocess spawn on startup/refresh. Returns `undefined` when the
 * server lacks `/api/auth/sessions` or rejects loopback auth so callers fall back to CLI.
 */
export async function listLoopbackWorkSessionIds(
  origin: string,
  loopbackFetch: typeof fetch,
  label?: string,
  signal?: AbortSignal
): Promise<string[] | undefined> {
  if (!isLoopbackWorkOrigin(origin)) {return undefined}

  try {
    const response = await loopbackFetch(`${origin}/api/auth/sessions`, {
      method: 'GET',
      credentials: 'include',
      redirect: 'error',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(5_000)]) : AbortSignal.timeout(5_000)
    })

    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)

      return undefined
    }

    const body = (await response.json()) as { sessions?: unknown }

    if (!Array.isArray(body?.sessions)) {return undefined}

    const ids: string[] = []

    for (const item of body.sessions) {
      if (!item || typeof item !== 'object') {continue}
      const row = item as { sessionId?: unknown; label?: unknown; client?: { label?: unknown } }
      const sessionId = typeof row.sessionId === 'string' && row.sessionId ? row.sessionId : undefined

      if (!sessionId) {continue}
      const rowLabel = typeof row.label === 'string'
        ? row.label
        : typeof row.client?.label === 'string'
          ? row.client.label
          : undefined

      if (label === undefined || rowLabel === label) {
        ids.push(sessionId)
      }
    }

    return ids
  } catch {
    return undefined
  }
}

export function openWorkWebSocket(target: WorkSocketTarget): WebSocket {
  if (target.headers) {
    // Node/Electron undici WebSocket accepts `{ headers }` as the 2nd argument for direct loopback bearer auth.
    return new (WebSocket as unknown as new (url: URL, init?: { headers?: Record<string, string> }) => WebSocket)(
      target.url,
      { headers: target.headers }
    )
  }

  return new WebSocket(target.url)
}

const pending = new WeakMap<WorkIncarnation, Promise<unknown>>()

/** Concurrent Settings and Work reads share the owner RPC only while that incarnation is answering. */
export async function readCurrentWorkProviders(
  bound: { key: string; generation: number }, current: () => WorkIncarnation | null | undefined, owner: OwnerFetch
): Promise<unknown> {
  const running = current()
  if (!running || running.accountKey !== bound.key || running.generation !== bound.generation) {return undefined}

  let read = pending.get(running)
  if (!read) {
    const effectiveOwner: OwnerFetch = running.desktopBootstrapToken
      ? { fetch: owner.fetch.bind(owner), bootstrapToken: () => running.desktopBootstrapToken?.() }
      : owner
    read = readWorkProviders(running.origin, effectiveOwner).finally(() => pending.delete(running))
    pending.set(running, read)
  }
  const providers = await read
  return current() === running ? providers : undefined
}

function readProvidersOverSocket(
  target: WorkSocketTarget, refresh: boolean, signal?: AbortSignal
): Promise<{ ok: boolean; providers?: unknown }> {
  return new Promise(resolve => {
    if (signal?.aborted) {return resolve({ ok: false })}
    const socket = openWorkWebSocket(target)
    let settled = false

    const finish = (ok: boolean, providers?: unknown) => {
      if (settled) {return}
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      resolve({ ok, providers })
      socket.close()
    }
    const abort = () => finish(false)

    const timer = setTimeout(() => finish(false), refresh ? WORK_PROVIDER_REFRESH.timeoutMs : 5_000)

    signal?.addEventListener('abort', abort, { once: true })

    socket.addEventListener('open', () => {
      const { tag, payload } = refresh ? WORK_PROVIDER_REFRESH : { tag: 'server.getConfig', payload: {} }
      socket.send(JSON.stringify({ _tag: 'Request', id: '1', tag, payload, headers: [] }))
    }, { once: true })
    socket.addEventListener('message', event => {
      if (typeof event.data !== 'string' || event.data.length > 4_000_000) {return finish(false)}

      try {
        const frame = JSON.parse(event.data) as { _tag?: string; requestId?: string; exit?: { _tag?: string; value?: { providers?: unknown } } }

        if (frame._tag === 'Exit' && frame.requestId === '1') {
          finish(frame.exit?._tag === 'Success', frame.exit?._tag === 'Success' ? frame.exit.value?.providers : undefined)
        }
      } catch {
        finish(false)
      }
    })
    socket.addEventListener('error', () => finish(false), { once: true })
    socket.addEventListener('close', () => finish(false), { once: true })
  })
}

/**
 * Read-only Work owner RPC. Prefers direct loopback bootstrap auth (Work 0.1.31+) with cookie fallback (Work 0.1.30).
 * An aborted `signal` closes the socket at once and skips the cookie fallback.
 */
export async function readWorkProviders(origin: string, owner: OwnerFetch, refresh = false, signal?: AbortSignal): Promise<unknown> {
  try {
    if (signal?.aborted) {return undefined}
    const primary = await workOwnerSocketTarget(origin, owner, signal, true)

    if (!primary || signal?.aborted) {return undefined}

    const first = await readProvidersOverSocket(primary, refresh, signal)

    if (first.ok || primary.authMode !== 'bootstrap' || signal?.aborted) {
      return first.providers
    }

    // Older Work 0.1.30 rejects loopback bearer WS upgrade: fall back cleanly to cookie ticket auth.
    const fallback = await workOwnerSocketTarget(origin, owner, signal, false)

    if (!fallback || signal?.aborted) {return undefined}

    return (await readProvidersOverSocket(fallback, refresh, signal)).providers
  } catch {
    return undefined
  }
}
