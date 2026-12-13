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
 * Scoped conditionally to `{ sessionId, childId }` when supplied so trailing cleanup of an aborted or
 * superseded attempt can never clear a newer session or child's registration.
 * Never throws; tolerates 404 on older Work builds or an already-exited child.
 */
export async function clearOwnerViewSessionOnDoor(input: {
  workOrigin: string
  connectorToken: string
  sessionId?: string
  childId?: string
  fetch?: typeof fetch
  signal?: AbortSignal
}): Promise<void> {
  const { workOrigin, connectorToken, sessionId, childId, signal } = input
  const request = input.fetch ?? fetch

  if (!LOOPBACK_ORIGIN_RE.test(workOrigin) || !connectorToken) {
    return
  }

  const url = new URL(`${workOrigin}${WORK_PHONE_DOOR_PREFIX}/local/owner-session`)

  if (sessionId) {
    url.searchParams.set('sessionId', sessionId)
  }

  if (childId) {
    url.searchParams.set('childId', childId)
  }

  const scopePayload =
    sessionId || childId
      ? {
          ...(sessionId ? { sessionId } : {}),
          ...(childId ? { childId } : {})
        }
      : undefined
  const timeoutSignal = signal ? withLoopbackTimeout(signal, 3_000) : AbortSignal.timeout(3_000)

  try {
    const response = await request(url.href, {
      method: 'DELETE',
      credentials: 'omit',
      redirect: 'error',
      headers: {
        authorization: `Bearer ${connectorToken}`,
        ...(scopePayload ? { 'content-type': 'application/json' } : {})
      },
      ...(scopePayload ? { body: JSON.stringify(scopePayload) } : {}),
      signal: timeoutSignal
    })

    await response.body?.cancel().catch(() => undefined)

    if (response.status === 405) {
      const fallback = await request(url.href, {
        method: 'POST',
        credentials: 'omit',
        redirect: 'error',
        headers: {
          authorization: `Bearer ${connectorToken}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          sessionId: null,
          ...(sessionId ? { expectedSessionId: sessionId } : {}),
          ...(childId ? { childId } : {})
        }),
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

interface AttemptedOwnerSession extends TrackedOwnerSession {
  clearedByLifecycle: boolean
  suppressRemoteClear: boolean
}

function sessionIdentityKey(entry: Pick<TrackedOwnerSession, 'workOrigin' | 'connectorToken' | 'childId' | 'sessionId'>): string {
  return JSON.stringify([entry.workOrigin, entry.connectorToken, entry.childId, entry.sessionId])
}

/**
 * Tracks and coordinates Desktop's §6.7 A-7 owner-view session registration with the verified Work child.
 *
 * Invariants:
 * - Never stamps or registers if the bound account or verified child changed mid-flight.
 * - Tracks attempted / in-flight POST registrations BEFORE awaiting HTTP responses so uncertain commits
 *   (abort, timeout, lost response) still trigger conditional `{ sessionId, childId }` DELETE cleanup.
 * - Trailing cleanup is always scoped to the exact `{ sessionId, childId }` so it can never delete a
 *   newer session or child's registration.
 * - Synchronously clears tracked registration on child exit, account switch, sign-out, Work off, or revocation.
 */
export class WorkPhoneOwnerSessionRegistrar {
  private readonly request: typeof fetch
  private active?: TrackedOwnerSession
  private readonly attempted = new Set<AttemptedOwnerSession>()
  private epoch = 0
  private inFlight?: { abort: AbortController; accountKey: string }
  private doorChain: Promise<void> = Promise.resolve()

  constructor(options: { fetch?: typeof fetch } = {}) {
    this.request = options.fetch ?? fetch
  }

  private enqueueDoor<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.doorChain.then(fn, fn)
    this.doorChain = run.then(
      () => undefined,
      () => undefined
    )

    return run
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

    this.inFlight?.abort.abort()
    // Serialize any prior uncertain-commit DELETEs strictly ahead of the replacement POST so
    // a stale cleanup can NEVER delete a fresh registration that reuses the same `(sessionId, childId)`.
    const staleAttempts = [...this.attempted].filter(
      existing => existing.accountKey === binding.accountKey
    )

    for (const stale of staleAttempts) {
      this.attempted.delete(stale)

      if (!stale.suppressRemoteClear && !stale.clearedByLifecycle) {
        stale.clearedByLifecycle = true
        void this.enqueueDoor(() =>
          clearOwnerViewSessionOnDoor({
            workOrigin: stale.workOrigin,
            connectorToken: stale.connectorToken,
            sessionId: stale.sessionId,
            childId: stale.childId,
            fetch: this.request
          })
        )
      }
    }

    const abort = new AbortController()
    const flight = { abort, accountKey: binding.accountKey }
    this.inFlight = flight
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

      return await this.enqueueDoor(async () => {
        if (!stillValid()) {
          return 'aborted'
        }

        // Record the attempt BEFORE awaiting HTTP so an abort, timeout, or lost response
        // (uncertain commit) still triggers conditional `{ sessionId, childId }` cleanup.
        const attempt: AttemptedOwnerSession = {
          ...binding,
          sessionId,
          clearedByLifecycle: false,
          suppressRemoteClear: false
        }
        this.attempted.add(attempt)

        if (exited) {
          void exited.then(() => {
            this.attempted.delete(attempt)
            attempt.suppressRemoteClear = true
          })
        }

        const status = await postOwnerViewSession({
          workOrigin: binding.workOrigin,
          connectorToken: binding.connectorToken,
          sessionId,
          fetch: this.request,
          signal: combinedSignal
        })

        if (status === 'unsupported') {
          this.attempted.delete(attempt)

          return stillValid() ? 'unsupported' : 'aborted'
        }

        if (!stillValid()) {
          this.attempted.delete(attempt)

          if (!attempt.suppressRemoteClear && (!attempt.clearedByLifecycle || status === 'registered')) {
            // Uncertain commit (failed/aborted) or acknowledged commit after binding/epoch moved on:
            // await conditional best-effort DELETE inside the serialized door queue so it finishes
            // STRICTLY BEFORE any subsequent replacement POST.
            attempt.clearedByLifecycle = true

            if (this.active && sessionIdentityKey(this.active) === sessionIdentityKey(attempt)) {
              this.active = undefined
            }

            await clearOwnerViewSessionOnDoor({
              workOrigin: attempt.workOrigin,
              connectorToken: attempt.connectorToken,
              sessionId: attempt.sessionId,
              childId: attempt.childId,
              fetch: this.request
            })
          }

          return 'aborted'
        }

        if (status !== 'registered') {
          // Uncertain commit (e.g. network timeout / lost response while binding still active):
          // immediately issue conditional best-effort DELETE scoped strictly to `{ sessionId, childId }`
          // so the door never retains an unacknowledged registration.
          this.attempted.delete(attempt)

          if (!attempt.suppressRemoteClear && !attempt.clearedByLifecycle) {
            attempt.clearedByLifecycle = true

            if (this.active && sessionIdentityKey(this.active) === sessionIdentityKey(attempt)) {
              this.active = undefined
            }

            await clearOwnerViewSessionOnDoor({
              workOrigin: attempt.workOrigin,
              connectorToken: attempt.connectorToken,
              sessionId: attempt.sessionId,
              childId: attempt.childId,
              fetch: this.request
            })
          }

          return status
        }

        this.attempted.delete(attempt)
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
      })
    } finally {
      if (this.inFlight === flight) {
        this.inFlight = undefined
      }
    }
  }

  /**
   * Synchronously drop tracked owner-session registration and abort any in-flight registration,
   * then issue conditional best-effort `{ sessionId, childId }` DELETEs for any acknowledged or
   * attempted/in-flight (uncertain commit) registrations.
   */
  clear(options: { clearRemote?: boolean; accountKey?: string } = {}): Promise<void> {
    const filterAccount = options.accountKey
    const matchesAccount = (accountKey: string): boolean => !filterAccount || accountKey === filterAccount
    const toClear = new Map<string, TrackedOwnerSession>()

    if (!filterAccount || this.inFlight?.accountKey === filterAccount) {
      this.epoch += 1
      this.inFlight?.abort.abort()
      this.inFlight = undefined
    }

    if (this.active && matchesAccount(this.active.accountKey)) {
      toClear.set(sessionIdentityKey(this.active), this.active)
      this.active = undefined
    }

    for (const attempt of [...this.attempted]) {
      if (!matchesAccount(attempt.accountKey)) {
        continue
      }

      this.attempted.delete(attempt)

      if (options.clearRemote === false) {
        attempt.suppressRemoteClear = true
      } else {
        attempt.clearedByLifecycle = true
        toClear.set(sessionIdentityKey(attempt), attempt)
      }
    }

    if (toClear.size === 0 || options.clearRemote === false) {
      return Promise.resolve()
    }

    const entries = [...toClear.values()]

    return this.enqueueDoor(async () => {
      await Promise.all(
        entries.map(entry =>
          clearOwnerViewSessionOnDoor({
            workOrigin: entry.workOrigin,
            connectorToken: entry.connectorToken,
            sessionId: entry.sessionId,
            childId: entry.childId,
            fetch: this.request
          })
        )
      )
    })
  }
}
