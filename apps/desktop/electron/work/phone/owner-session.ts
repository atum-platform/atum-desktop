import { withLoopbackTimeout } from '../surface/provider-config'

import { WORK_PHONE_DOOR_PREFIX } from './protocol'

const LOOPBACK_ORIGIN_RE = /^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/u
const SAFE_SESSION_ID_RE = /^[A-Za-z0-9:._-]{1,256}$/u

export type OwnerSessionRegisterStatus = 'registered' | 'unsupported' | 'failed' | 'aborted'

export interface OwnerSessionBinding {
  accountKey: string
  accountGeneration: number
  owner: string
  childId: string
  workOrigin: string
  connectorToken: string
}

export interface ActiveOwnerSessionRegistration {
  accountKey: string
  accountGeneration: number
  childId: string
  sessionId: string
}

/**
 * Extract the authenticated Work owner session ID from a `GET /api/auth/session` JSON payload (§6.7 A-7).
 * Returns `undefined` unless `authenticated === true` and a validated session ID string is present.
 */
export function extractOwnerSessionId(body: unknown): string | undefined {
  if (!body || typeof body !== 'object' || (body as { authenticated?: unknown }).authenticated !== true) {
    return undefined
  }

  const record = body as {
    sessionId?: unknown
    session?: { id?: unknown; sessionId?: unknown }
  }

  const candidate =
    typeof record.sessionId === 'string'
      ? record.sessionId
      : typeof record.session?.sessionId === 'string'
        ? record.session.sessionId
        : typeof record.session?.id === 'string'
          ? record.session.id
          : undefined

  return candidate && SAFE_SESSION_ID_RE.test(candidate) ? candidate : undefined
}

/**
 * Read the exact owner-view session ID from the owner partition's authenticated `GET /api/auth/session` route.
 */
export async function readOwnerViewSessionId(input: {
  workOrigin: string
  ownerFetch: typeof fetch
  signal: AbortSignal
}): Promise<string | undefined> {
  const { workOrigin, ownerFetch, signal } = input

  if (!LOOPBACK_ORIGIN_RE.test(workOrigin) || signal.aborted) {
    return undefined
  }

  try {
    const response = await ownerFetch(`${workOrigin}/api/auth/session`, {
      method: 'GET',
      credentials: 'include',
      redirect: 'error',
      signal: withLoopbackTimeout(signal, 5_000)
    })

    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)

      return undefined
    }

    return extractOwnerSessionId(await response.json().catch(() => undefined))
  } catch {
    return undefined
  }
}

/**
 * Register the exact Desktop owner-view session ID with the Work phone door over loopback
 * (`POST /atum/phone/v1/local/owner-session`, connector bearer; §6.7 A-7).
 *
 * Returns `'unsupported'` on HTTP 404 (fail-safe for older Work builds without the door route).
 */
export async function postOwnerViewSession(input: {
  workOrigin: string
  connectorToken: string
  sessionId: string
  fetch?: typeof fetch
  signal: AbortSignal
}): Promise<'registered' | 'unsupported' | 'failed'> {
  const { workOrigin, connectorToken, sessionId, signal } = input
  const request = input.fetch ?? fetch

  if (
    !LOOPBACK_ORIGIN_RE.test(workOrigin) ||
    !connectorToken ||
    !SAFE_SESSION_ID_RE.test(sessionId) ||
    signal.aborted
  ) {
    return 'failed'
  }

  try {
    const response = await request(`${workOrigin}${WORK_PHONE_DOOR_PREFIX}/local/owner-session`, {
      method: 'POST',
      credentials: 'omit',
      redirect: 'error',
      headers: {
        authorization: `Bearer ${connectorToken}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify({ sessionId }),
      signal: withLoopbackTimeout(signal, 5_000)
    })

    await response.body?.cancel().catch(() => undefined)

    if (response.status === 404) {
      return 'unsupported'
    }

    return response.ok ? 'registered' : 'failed'
  } catch {
    return 'failed'
  }
}

/**
 * Best-effort clear of the registered owner-view session on the Work phone door over loopback (§6.7 A-7).
 * Never throws; tolerates 404 on older Work builds or an already-exited child.
 */
export async function clearOwnerViewSessionOnDoor(input: {
  workOrigin: string
  connectorToken: string
  fetch?: typeof fetch
  signal?: AbortSignal
}): Promise<void> {
  const { workOrigin, connectorToken, signal } = input
  const request = input.fetch ?? fetch

  if (!LOOPBACK_ORIGIN_RE.test(workOrigin) || !connectorToken) {
    return
  }

  const timeoutSignal = signal ? withLoopbackTimeout(signal, 3_000) : AbortSignal.timeout(3_000)

  try {
    const response = await request(`${workOrigin}${WORK_PHONE_DOOR_PREFIX}/local/owner-session`, {
      method: 'DELETE',
      credentials: 'omit',
      redirect: 'error',
      headers: {
        authorization: `Bearer ${connectorToken}`
      },
      signal: timeoutSignal
    })

    await response.body?.cancel().catch(() => undefined)

    if (response.status === 405) {
      const fallback = await request(`${workOrigin}${WORK_PHONE_DOOR_PREFIX}/local/owner-session`, {
        method: 'POST',
        credentials: 'omit',
        redirect: 'error',
        headers: {
          authorization: `Bearer ${connectorToken}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({ sessionId: null }),
        signal: AbortSignal.timeout(3_000)
      })

      await fallback.body?.cancel().catch(() => undefined)
    }
  } catch {
    // Best-effort cleanup; child exit or account teardown already invalidates the door's memory.
  }
}

interface TrackedOwnerSession extends OwnerSessionBinding {
  sessionId: string
}

/**
 * Tracks and coordinates Desktop's §6.7 A-7 owner-view session registration with the verified Work child.
 *
 * Invariants:
 * - Never stamps or registers if the bound account or verified child changed mid-flight.
 * - If binding changes while POST is in flight, immediately clears the stale registration on the old child.
 * - Synchronously clears tracked registration on child exit, account switch, sign-out, Work off, or revocation.
 */
export class WorkPhoneOwnerSessionRegistrar {
  private readonly request: typeof fetch
  private active?: TrackedOwnerSession
  private epoch = 0
  private inFlightAbort?: AbortController

  constructor(options: { fetch?: typeof fetch } = {}) {
    this.request = options.fetch ?? fetch
  }

  current(): ActiveOwnerSessionRegistration | undefined {
    if (!this.active) {
      return undefined
    }

    return {
      accountKey: this.active.accountKey,
      accountGeneration: this.active.accountGeneration,
      childId: this.active.childId,
      sessionId: this.active.sessionId
    }
  }

  async register(input: {
    binding: OwnerSessionBinding
    isCurrent(): boolean
    readSessionId(signal: AbortSignal): Promise<string | undefined>
    exited?: Promise<void>
    signal?: AbortSignal
  }): Promise<OwnerSessionRegisterStatus> {
    const { binding, isCurrent, readSessionId, exited, signal } = input

    if (
      !LOOPBACK_ORIGIN_RE.test(binding.workOrigin) ||
      !binding.connectorToken ||
      !isCurrent() ||
      signal?.aborted
    ) {
      return 'aborted'
    }

    this.inFlightAbort?.abort()
    const abort = new AbortController()
    this.inFlightAbort = abort
    const myEpoch = ++this.epoch
    const combinedSignal = signal ? AbortSignal.any([signal, abort.signal]) : abort.signal

    const stillValid = (): boolean =>
      !combinedSignal.aborted && this.epoch === myEpoch && isCurrent()

    try {
      const sessionId = await readSessionId(combinedSignal)

      if (!stillValid()) {
        return 'aborted'
      }

      if (!sessionId || !SAFE_SESSION_ID_RE.test(sessionId)) {
        return 'failed'
      }

      const status = await postOwnerViewSession({
        workOrigin: binding.workOrigin,
        connectorToken: binding.connectorToken,
        sessionId,
        fetch: this.request,
        signal: combinedSignal
      })

      if (!stillValid()) {
        if (status === 'registered') {
          // Account or child changed while POST was in flight: best-effort clear on the old child immediately.
          void clearOwnerViewSessionOnDoor({
            workOrigin: binding.workOrigin,
            connectorToken: binding.connectorToken,
            fetch: this.request
          })
        }

        return 'aborted'
      }

      if (status !== 'registered') {
        return status
      }

      const tracked: TrackedOwnerSession = { ...binding, sessionId }
      this.active = tracked

      if (exited) {
        void exited.then(() => {
          if (this.active === tracked) {
            this.active = undefined
          }
        })
      }

      return 'registered'
    } finally {
      if (this.inFlightAbort === abort) {
        this.inFlightAbort = undefined
      }
    }
  }

  /**
   * Synchronously drop tracked owner-session registration and abort any in-flight registration,
   * then issue a best-effort clear on the previously registered child's door.
   */
  clear(options: { clearRemote?: boolean } = {}): Promise<void> {
    this.epoch += 1
    this.inFlightAbort?.abort()
    this.inFlightAbort = undefined
    const previous = this.active
    this.active = undefined

    if (!previous || options.clearRemote === false) {
      return Promise.resolve()
    }

    return clearOwnerViewSessionOnDoor({
      workOrigin: previous.workOrigin,
      connectorToken: previous.connectorToken,
      fetch: this.request
    })
  }
}
