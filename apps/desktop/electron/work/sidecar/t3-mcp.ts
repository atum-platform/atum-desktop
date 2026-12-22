import { setTimeout as delay } from 'node:timers/promises'

import { listLoopbackWorkSessionIds } from '../surface/provider-config'

import {
  DEFAULT_FORWARD_GRANT_TTL_MS,
  FORWARD_GRANT_AUDIENCE,
  FORWARD_GRANT_ROTATION_GRACE_MS,
  type ForwardGrantAudience,
  type ForwardGrantsCustody
} from './forward-grants'
import { WorkManagedLinkOwner } from './managed-link'
import { issueT3McpSession, type SecretStore, type SessionIdSource } from './t3-mcp-session'

const RENEW_BEFORE_MS = 7 * 86_400_000
const SESSION_LABEL = 'Atum Work'
const STORE_KEY = 't3-mcp-publication'
const TUNNEL_RETRY_DELAYS_MS = [500, 1_000, 2_000]
const TUNNEL_UNAVAILABLE = new Set([502, 503, 504, 530])
export const WORK_T3_MCP_SET_TIMEOUT_MS = 15_000
export const WORK_T3_MCP_PROBE_TIMEOUT_MS = 15_000
const PROBE_TIMEOUT_RETRY_DELAY_MS = 500

interface Published {
  deviceServiceId: string
  connectUrl: string
  sessionId: string
  expiresAt: number
  /** Legacy records retained only the receipt. */
  credential?: string
  clientId?: string
  consentAudience?: ForwardGrantAudience
  consentRevision?: number
}

interface Pending extends Published {
  credential: string
}

interface PublicationState {
  published?: Published
  pending?: Pending
  // No prior bearer is retained. The grant file enforces the absolute deadline even while asleep.
  grace?: { sessionId: string; clientId: string; expiresAt: number }
  retiring?: true
}

type DeviceCall = (operation: string, body: Record<string, unknown>) => Promise<unknown>
type PublicationAuth = SessionIdSource & { sessionIds(label?: string): Promise<string[]> }

interface Custody {
  accountKey: string
  store: SecretStore
  auth: PublicationAuth
  forwardGrants?: ForwardGrantsCustody
}

interface PublicationTarget extends Custody {
  deviceServiceId: string
  workOrigin: string
  ownerFetch: typeof fetch
  /** Use direct loopback `GET /api/auth/sessions` (Work 0.1.31+) before falling back to `t3` CLI. */
  useLoopbackSessions?: boolean
  tunnelUnavailable?(): void
  assertion(): Promise<string>
  current(): boolean
  call: DeviceCall
}

interface ClearOptions {
  shell?: { deviceServiceId: string; call: DeviceCall }
  revokedDeviceServiceId?: string
  onNoLinkHolders?: () => Promise<void> | void
}

export class T3McpWithdrawalError extends Error {
  constructor(readonly failures: readonly string[]) {
    super(failures.join(', '))
  }
}

interface ActivePublication {
  target: PublicationTarget
  abort: AbortController
  done: Promise<void>
  epoch: number
}

interface InFlightRemoteSet {
  accountKey: string
  deviceServiceId: string
  clearedAfterWithdraw: boolean
  clearShell?: { deviceServiceId: string; call: DeviceCall }
}

export class WorkT3McpPublication {
  private running?: ActivePublication
  private readonly active = new Set<ActivePublication>()
  private readonly inFlightRemoteSets = new Set<InFlightRemoteSet>()
  private readonly queued = new Map<string, { target: PublicationTarget; done: Promise<void> }>()
  private clearing?: Promise<void>
  private checked?: { accountKey: string; workOrigin: string }
  private probeEpoch = 0
  private lastProbe?: { deviceServiceId: string; ok: boolean; rttMs?: number; at: number; epoch: number }
  private readonly managedLink: WorkManagedLinkOwner

  constructor(
    private readonly request: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
    managedLink?: WorkManagedLinkOwner,
    private readonly onNoLinkHolders?: (accountKey: string) => Promise<void> | void
  ) {
    this.managedLink = managedLink ?? new WorkManagedLinkOwner(request, now, onNoLinkHolders)
  }

  /** Shared managed-link owner so MCP publication and phone access coordinate link custody (§7.1). */
  linkOwner(): WorkManagedLinkOwner {
    return this.managedLink
  }

  /** Monotonic epoch incremented on sleep/wake/network/stop resets so pre-reset probes can never qualify as fresh. */
  currentProbeEpoch(): number {
    return this.probeEpoch
  }

  refresh(target: PublicationTarget): Promise<void> {
    if (!target.current()) {return Promise.resolve()}

    const key = JSON.stringify([target.accountKey, target.deviceServiceId])
    const queued = this.queued.get(key)
    if (queued?.target.current()) {return queued.done}

    const running = this.running
    if (!this.clearing && running?.target.accountKey === target.accountKey &&
        running.target.deviceServiceId === target.deviceServiceId &&
        running.epoch === this.probeEpoch &&
        !running.abort.signal.aborted && running.target.current()) {return running.done}
    if (running && (running.epoch !== this.probeEpoch || !running.target.current())) {running.abort.abort()}
    const activeRunning = running && running.epoch === this.probeEpoch ? running.done : undefined
    const blocker = this.clearing ?? activeRunning
    if (!blocker) {return this.start(target)}

    // Keep the refresh visible while another target publishes or a withdrawal finishes.
    const done: Promise<void> = blocker.catch(() => undefined).then(() => {
      if (this.queued.get(key)?.done !== done) {return}
      this.queued.delete(key)

      return this.refresh(target)
    })
    this.queued.set(key, { target, done })

    return done
  }

  private start(target: PublicationTarget): Promise<void> {
    const abort = new AbortController()
    const epoch = this.probeEpoch
    const entry: ActivePublication = {
      target,
      abort,
      epoch,
      done: Promise.resolve()
    }
    const done = Promise.resolve().then(() => this.publish(target, abort.signal, epoch)).finally(() => {
      this.active.delete(entry)
      if (this.running === entry) {this.running = undefined}
    })
    entry.done = done
    this.active.add(entry)
    this.running = entry

    return done
  }

  allowConnectLink(accountKey: string, store: SecretStore): void {
    this.managedLink.allowConnectLink(accountKey, store)
  }

  /** Immediately clear transient link retry cooldown, abort pre-wake refresh, and advance probe epoch. */
  resetBackoff(accountKey?: string): void {
    this.probeEpoch += 1
    this.managedLink.resetBackoff(accountKey)
    this.lastProbe = undefined
    if (!accountKey || this.checked?.accountKey === accountKey) {
      this.checked = undefined
    }
    if (this.running && (!accountKey || this.running.target.accountKey === accountKey)) {
      this.running.abort.abort()
      this.running = undefined
    }
    for (const [key, queued] of this.queued) {
      if (!accountKey || queued.target.accountKey === accountKey) {
        this.queued.delete(key)
      }
    }
  }

  /** Latest tunnel probe outcome for this device in the current probe epoch, used by 30 s `work_heartbeat`. */
  lastTunnelProbe(deviceServiceId: string): { ok: boolean; rttMs?: number; at: number } | undefined {
    return this.lastProbe?.deviceServiceId === deviceServiceId && this.lastProbe.epoch === this.probeEpoch
      ? { ok: this.lastProbe.ok, ...(this.lastProbe.rttMs !== undefined ? { rttMs: this.lastProbe.rttMs } : {}), at: this.lastProbe.at }
      : undefined
  }

  /** Only an acknowledged, unexpired publication counts. No online check is needed. */
  isPublished(store: SecretStore, deviceServiceId: string): boolean {
    try {
      const { published, retiring } = this.load(store)
      return !retiring && published?.deviceServiceId === deviceServiceId && published.expiresAt > this.now()
    } catch {
      return false
    }
  }

  /**
   * The identity of the publication `isPublished` accepts (its session and expiry), or undefined. A refresh that drops a
   * record and publishes a new one reads `true → true` through `isPublished`; this tells the two records apart.
   */
  publicationKey(store: SecretStore, deviceServiceId: string): string | undefined {
    if (!this.isPublished(store, deviceServiceId)) {return undefined}

    try {
      const { published } = this.load(store)

      return published ? `${published.sessionId}:${published.expiresAt}` : 'published'
    } catch {
      return 'published'
    }
  }

  isRefreshing(accountKey: string, deviceServiceId: string): boolean {
    return (this.running?.target.accountKey === accountKey && this.running.target.deviceServiceId === deviceServiceId) ||
      this.queued.has(JSON.stringify([accountKey, deviceServiceId]))
  }

  private load(store: SecretStore): PublicationState {
    const raw = store.get(STORE_KEY)

    return raw ? JSON.parse(raw) as PublicationState : {}
  }

  private async revoke(auth: PublicationAuth, sessionId: string): Promise<void> {
    try {
      await auth.revokeSession(sessionId)
    } catch (error) {
      if (await auth.sessionIds().then(ids => ids.includes(sessionId), () => true)) {throw error}
    }
  }

  private async probe(
    connectUrl: string,
    credential: string,
    signal: AbortSignal,
    deviceServiceId?: string,
    expectedEpoch?: number
  ): Promise<'accepted' | 'rejected' | 'unavailable' | 'timeout'> {
    // Native stateless discovery authenticates the bearer without opening a session or calling a tool.
    const version = '2026-07-28'
    const canRecord = () => Boolean(
      deviceServiceId && !signal.aborted && (expectedEpoch === undefined || expectedEpoch === this.probeEpoch)
    )
    const body = JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'server/discover',
      params: {
        _meta: {
          'io.modelcontextprotocol/protocolVersion': version,
          'io.modelcontextprotocol/clientCapabilities': {},
          'io.modelcontextprotocol/clientInfo': { name: SESSION_LABEL, version: '1.0.0' }
        }
      }
    })

    let startedAt = this.now()
    let response: Response | undefined
    let accepted = false
    let timedOut = false

    // Allow 1 bounded retry on transient probe timeout under heavy CPU load before
    // treating the tunnel as unavailable and tearing down/re-registering MCP publication.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      startedAt = this.now()
      const timeoutSignal = AbortSignal.timeout(WORK_T3_MCP_PROBE_TIMEOUT_MS)
      timedOut = false

      try {
        response = await this.request(connectUrl, {
          method: 'POST', credentials: 'omit', redirect: 'error',
          signal: AbortSignal.any([signal, timeoutSignal]),
          headers: {
            authorization: `Bearer ${credential}`, accept: 'application/json, text/event-stream',
            'content-type': 'application/json', 'mcp-method': 'server/discover', 'mcp-protocol-version': version
          },
          body
        })
        if (response.ok) {
          const reply = await response.json()
          accepted = Array.isArray(reply?.result?.supportedVersions) && reply.result.supportedVersions.includes(version)
        }
        break
      } catch (error) {
        response = undefined
        const errorName = error instanceof Error || error instanceof DOMException ? error.name : undefined
        timedOut = !signal.aborted && (timeoutSignal.aborted || errorName === 'TimeoutError')

        if (!timedOut || attempt === 1) {
          break
        }

        try {
          await delay(PROBE_TIMEOUT_RETRY_DELAY_MS, undefined, { signal })
        } catch {
          break
        }
        if (signal.aborted) {break}
      }
    }

    if (response?.status === 401 && response.headers.get('www-authenticate')?.includes('error="invalid_token"')) {
      await response.body?.cancel().catch(() => undefined)
      if (canRecord()) {
        this.lastProbe = { deviceServiceId: deviceServiceId!, ok: false, at: this.now(), epoch: this.probeEpoch }
      }

      return 'rejected'
    }

    // A proxy response or an outage is inconclusive. Only native discovery proves acceptance.
    if (!response?.ok) {await response?.body?.cancel().catch(() => undefined)}

    if (canRecord()) {
      const rttMs = Math.max(0, Math.min(600_000, Math.round(this.now() - startedAt)))
      this.lastProbe = {
        deviceServiceId: deviceServiceId!,
        ok: accepted,
        ...(accepted ? { rttMs } : {}),
        at: this.now(),
        epoch: this.probeEpoch
      }
    }

    // Do not multiply the two full timeout windows by the cold-tunnel HTTP retry loop.
    return accepted ? 'accepted' : timedOut ? 'timeout' : 'unavailable'
  }

  private async publish(target: PublicationTarget, signal: AbortSignal, epoch: number): Promise<void> {
    const current = () => !signal.aborted && epoch === this.probeEpoch && target.current()

    if (!current()) {return}

    const { accountKey, deviceServiceId, workOrigin, auth, store } = target
    let state = this.load(store)
    const shell = { deviceServiceId, call: target.call }
    const otherDevice = [state.published, state.pending].some(record => record && record.deviceServiceId !== deviceServiceId)

    if (state.retiring || otherDevice) {
      await this.withdraw(target, otherDevice ? {} : { shell })
      state = {}
      this.checked = { accountKey, workOrigin }
    }

    if (state.grace && (state.grace.expiresAt <= this.now() ||
        !target.forwardGrants?.hasActiveGrant(state.grace.clientId, this.now(), FORWARD_GRANT_AUDIENCE))) {
      target.forwardGrants?.remove(state.grace.clientId)
      await this.revoke(auth, state.grace.sessionId)
      if (!current()) {return}
      delete state.grace
      store.set(STORE_KEY, JSON.stringify(state))
    }

    const checked = () => this.checked?.accountKey === accountKey && this.checked.workOrigin === workOrigin

    const tunnelUnavailable = () => {
      target.tunnelUnavailable?.()

      if (this.lastProbe?.deviceServiceId === deviceServiceId) {this.lastProbe = undefined}

      // A dropped connector may have lost its remote row. Keep the credential,
      // but require fresh discovery and work_t3_mcp_set before heartbeating.
      if (!state.pending && state.published?.credential) {
        state = { grace: state.grace, pending: { ...state.published, credential: state.published.credential } }
        store.set(STORE_KEY, JSON.stringify(state))
      }
    }
    const linkEndpoint = await this.managedLink.hold('mcp', {
      accountKey,
      store,
      workOrigin,
      ownerFetch: target.ownerFetch,
      assertion: target.assertion,
      signal,
      current,
      tunnelUnavailable,
      disconnect: async () => {
        if (!current()) {return}

        if (state.published || state.pending) {
          await this.withdraw(target, { shell }, false, false)
          state = {}
        } else if (!checked()) {
          // An interrupted mint may have left a native session before a record could be written.
          await this.withdraw(target, {}, false, false)
        }
        this.checked = { accountKey, workOrigin }
      }
    })
    const connectUrl = linkEndpoint?.mcpUrl
    if (!current()) {return}

    if (!checked()) {
      const loopbackSessions = target.useLoopbackSessions
        ? await listLoopbackWorkSessionIds(workOrigin, target.ownerFetch, SESSION_LABEL, signal)
        : undefined
      const sessions = loopbackSessions ?? await auth.sessionIds(SESSION_LABEL)
      const known = [state.published?.sessionId, state.pending?.sessionId, state.grace?.sessionId]
      await Promise.all(sessions.filter(id => !known.includes(id)).map(id => this.revoke(auth, id)))

      // An auth reset or native revoke can invalidate a stored session even though its advertised expiry is later.
      const live = (record?: Published) => record && sessions.includes(record.sessionId)
      const published = live(state.published) ? state.published : undefined
      const pending = live(state.pending) ? state.pending : undefined

      const grace = state.grace && sessions.includes(state.grace.sessionId) ? state.grace : undefined

      if (published !== state.published || pending !== state.pending || grace !== state.grace) {
        state = { published, pending, grace }
        store.set(STORE_KEY, JSON.stringify(state))
        target.forwardGrants?.keepOnly(
          [published?.clientId, pending?.clientId, grace?.clientId].filter((id): id is string => Boolean(id))
        )
      }

      this.checked = { accountKey, workOrigin }
    }

    if (!current()) {return}

    if (!connectUrl) {
      tunnelUnavailable()

      return
    }

    const reusable = (record: Published) => {
      if (record.deviceServiceId !== deviceServiceId ||
          record.connectUrl !== connectUrl ||
          record.expiresAt - this.now() < RENEW_BEFORE_MS) {
        return false
      }

      if (!target.forwardGrants) {return true}

      return record.consentAudience === FORWARD_GRANT_AUDIENCE &&
        Boolean(record.clientId) &&
        record.consentRevision === target.forwardGrants.consentRevision &&
        target.forwardGrants.hasActiveGrant(record.clientId!, this.now(), FORWARD_GRANT_AUDIENCE)
    }
    const { pending, published } = state

    if (pending && !reusable(pending)) {
      await this.revoke(auth, pending.sessionId)
      if (pending.clientId && pending.clientId !== published?.clientId) {
        target.forwardGrants?.remove(pending.clientId)
      }
      delete state.pending
      store.set(STORE_KEY, JSON.stringify(state))
    }
    if (!state.pending && published?.credential && reusable(published) &&
        await this.probe(connectUrl, published.credential, signal, deviceServiceId, epoch) !== 'rejected') {
      target.forwardGrants?.pruneExpired?.()

      return
    }
    if (!current()) {return}

    if (!state.pending) {
      const connect = new URL(connectUrl)
      const readMetadata = () => this.request(`${connect.origin}/.well-known/oauth-authorization-server`, {
        redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)])
      }).catch(() => undefined)
      let response = await readMetadata()
      for (const wait of published ? [] : TUNNEL_RETRY_DELAYS_MS) {
        if (!current() || (response && !TUNNEL_UNAVAILABLE.has(response.status))) {break}
        await response?.body?.cancel().catch(() => undefined)
        await delay(wait, undefined, { signal })
        if (!current()) {return}
        response = await readMetadata()
      }

      if (!current()) {return}
      if (!response?.ok) {
        await response?.body?.cancel().catch(() => undefined)
        throw new Error('work_t3_mcp_invalid_metadata')
      }
      const { registration_endpoint } = await response.json()
      const registration = typeof registration_endpoint === 'string' ? new URL(registration_endpoint) : undefined

      if (!registration || registration.origin !== connect.origin || registration.username || registration.password) {
        throw new Error('work_t3_mcp_invalid_registration_endpoint')
      }
      if (!current()) {return}

      // Let the local exchange finish if retirement starts during mint. Clear joins this task and can then revoke it.
      this.checked = undefined
      let registeredClientId: string | undefined
      const grantRevision = target.forwardGrants?.consentRevision
      let issued: Awaited<ReturnType<typeof issueT3McpSession>>

      try {
        issued = await issueT3McpSession({
          origin: workOrigin, registrationEndpoint: registration.href, ownerFetch: target.ownerFetch,
          name: SESSION_LABEL, access: 'full-access', fetch: this.request, now: this.now, signal,
          onClientRegistered: target.forwardGrants
            ? clientId => {
                if (!current()) {
                  throw new Error('work_t3_mcp_aborted')
                }
                target.forwardGrants!.registerClient(clientId, {
                  audience: FORWARD_GRANT_AUDIENCE,
                  expiresAt: this.now() + DEFAULT_FORWARD_GRANT_TTL_MS
                })
                registeredClientId = clientId
              }
            : undefined
        })
      } catch (error) {
        if (registeredClientId && registeredClientId !== state.published?.clientId) {
          try {
            target.forwardGrants?.remove(registeredClientId)
          } catch {
            // Preserve the primary mint failure if cleanup cannot write disk.
          }
        }
        throw error
      }

      const { token, sessionId, expiresAt, clientId } = issued

      try {
        if (Buffer.byteLength(token) > 8192 || !Number.isSafeInteger(expiresAt) || expiresAt <= this.now()) {
          throw new Error('work_t3_mcp_invalid_token')
        }

        target.forwardGrants?.updateExpiry(clientId, expiresAt)

        state.pending = {
          deviceServiceId, connectUrl, sessionId, expiresAt, credential: token,
          clientId,
          ...(target.forwardGrants ? {
            consentAudience: FORWARD_GRANT_AUDIENCE,
            consentRevision: grantRevision ?? target.forwardGrants.consentRevision
          } : {})
        }
        store.set(STORE_KEY, JSON.stringify(state))
      } catch (error) {
        if (clientId && clientId !== state.published?.clientId) {
          try {
            target.forwardGrants?.remove(clientId)
          } catch {
            // Preserve the primary failure if cleanup cannot write disk.
          }
        }
        await this.revoke(auth, sessionId)
        throw error
      }
    }

    if (!current()) {return}

    // Keep the candidate in encrypted storage until C1 acknowledges it, so an ambiguous response retries the same token.
    const { credential, sessionId, expiresAt } = state.pending
    let acceptance = await this.probe(connectUrl, credential, signal, deviceServiceId, epoch)
    for (const wait of published ? [] : TUNNEL_RETRY_DELAYS_MS) {
      if (acceptance !== 'unavailable' || !current()) {break}
      await delay(wait, undefined, { signal })
      if (!current()) {return}
      acceptance = await this.probe(connectUrl, credential, signal, deviceServiceId, epoch)
    }

    if (!current()) {return}
    if (acceptance === 'rejected') {
      await this.revoke(auth, sessionId)
      if (state.pending.clientId && state.pending.clientId !== published?.clientId) {
        target.forwardGrants?.remove(state.pending.clientId)
      }
      delete state.pending
      store.set(STORE_KEY, JSON.stringify(state))
      throw new Error('work_t3_mcp_token_rejected')
    }
    if (acceptance !== 'accepted') {throw new Error('work_t3_mcp_probe_unavailable')}

    const runRemoteSet = async (): Promise<void> => {
      const record: InFlightRemoteSet = {
        accountKey,
        deviceServiceId,
        clearedAfterWithdraw: false
      }
      this.inFlightRemoteSets.add(record)

      const remotePromise = Promise.resolve().then(() =>
        target.call('work_t3_mcp_set', { deviceServiceId, connectUrl, credential, expiresAt })
      )

      // Track the underlying remote `set` independently of our timeout wrapper: if a timed-out `set`
      // settles AFTER `clear()` already withdrew the device — whether resolved OR rejected after a
      // lost response on a server-committed write — issue a trailing best-effort clear so remote
      // state cannot stay published.
      const onSettled = (): void => {
        this.inFlightRemoteSets.delete(record)
        if (record.clearedAfterWithdraw && record.clearShell) {
          void Promise.resolve()
            .then(() => record.clearShell!.call('work_t3_mcp_clear', { deviceServiceId: record.clearShell!.deviceServiceId }))
            .catch(() => undefined)
        }
      }
      void remotePromise.then(onSettled, onSettled)

      const timerAbort = new AbortController()
      const timeout = delay(WORK_T3_MCP_SET_TIMEOUT_MS, undefined, { signal: timerAbort.signal }).then(() => {
        throw new DOMException('work_t3_mcp_set_timeout', 'TimeoutError')
      })

      try {
        await Promise.race([remotePromise, timeout])
      } finally {
        timerAbort.abort()
        void timeout.catch(() => undefined)
      }
    }

    try {
      await runRemoteSet()
    } catch (error) {
      const transient = error instanceof Error && 'status' in error
        ? typeof error.status === 'number' && error.status >= 500 && error.status < 600
        : error instanceof TypeError || (error instanceof DOMException && error.name === 'TimeoutError')
      if (!transient || !current()) {throw error}
      await runRemoteSet()
    }
    // If stop()/resetBackoff()/clear() superseded this run while `work_t3_mcp_set` was in flight,
    // never promote `state.pending` into `published` (so `isPublished()` stays false while `clear()`
    // revokes `state.pending` and sends `work_t3_mcp_clear`).
    if (!current()) {return}

    // Native authentication precedes forward admission. Keep both halves only for a
    // routine renewal on the same endpoint, never for rejected or superseded consent.
    const now = this.now()
    const grace = published?.clientId && state.pending.clientId && published.clientId !== state.pending.clientId &&
      published.connectUrl === connectUrl && published.expiresAt - now < RENEW_BEFORE_MS && published.expiresAt > now &&
      published.consentAudience === FORWARD_GRANT_AUDIENCE &&
      published.consentRevision === target.forwardGrants?.consentRevision &&
      target.forwardGrants?.hasActiveGrant(published.clientId, now, FORWARD_GRANT_AUDIENCE)
      ? {
          sessionId: published.sessionId, clientId: published.clientId,
          expiresAt: Math.min(published.expiresAt, now + FORWARD_GRANT_ROTATION_GRACE_MS)
        }
      : undefined
    if (state.pending.clientId) {
      target.forwardGrants?.keepOnly([state.pending.clientId], grace && new Map([[grace.clientId, grace.expiresAt]]))
    }
    store.set(STORE_KEY, JSON.stringify({ published: state.pending, grace }))
    this.checked = undefined

    if (state.grace) {await this.revoke(auth, state.grace.sessionId)}
    if (published && !grace) {await this.revoke(auth, published.sessionId)}
    this.checked = { accountKey, workOrigin }
  }

  stop(): void {
    this.probeEpoch += 1
    this.queued.clear()
    for (const entry of this.active) {
      entry.abort.abort()
    }
    this.running = undefined
    this.lastProbe = undefined
  }

  private async withdraw(
    target: Custody,
    options: ClearOptions = {},
    grantsRevoked = false,
    releaseManagedLink = true
  ): Promise<void> {
    const { shell, revokedDeviceServiceId } = options

    // If the keychain is locked, the native session list can still identify the relay sessions by label.
    let state: PublicationState = {}

    try {
      state = this.load(target.store)
      const recorded = state.pending ?? state.published

      if (revokedDeviceServiceId && recorded && recorded.deviceServiceId !== revokedDeviceServiceId) {return}
      if ((recorded || shell) && !state.retiring) {
        target.store.set(STORE_KEY, JSON.stringify({ ...state, retiring: true }))
      }
    } catch {
      // A failed keychain write must never stop the native revoke.
    }

    // Clear/disable forward grants and bump consentRevision before awaiting native/remote revoke
    // so Work's McpHttpServer returns 403 within <=1s even if native revoke is slow or fails.
    if (target.forwardGrants && (!grantsRevoked || target.forwardGrants.hasGrants())) {
      try {
        target.forwardGrants.revokeAll()
      } catch {
        // Never block native or remote revocation if the local grant file cannot be updated.
      }
    }

    const ids = new Set([state.published?.sessionId, state.pending?.sessionId, state.grace?.sessionId].filter(id => id !== undefined))
    const revokeNative = async () => {
      // Revoke recorded sessions even if session listing fails. Also recover mints interrupted before the store write.
      const results = await Promise.allSettled([...ids].map(id => this.revoke(target.auth, id)))

      if (results.some(result => result.status === 'rejected')) {throw new Error('t3_mcp_native_revoke_failed')}

      const orphans = await target.auth.sessionIds(SESSION_LABEL)
      await Promise.all(orphans.filter(id => !ids.has(id)).map(id => this.revoke(target.auth, id)))
    }

    this.checked = undefined
    const [native, remote] = await Promise.allSettled([
      revokeNative(),
      shell && Promise.resolve().then(() => shell.call('work_t3_mcp_clear', { deviceServiceId: shell.deviceServiceId }))
    ])
    const failures: string[] = []

    if (native.status === 'rejected') {failures.push('t3_mcp_native_revoke_failed')}
    if (remote.status === 'rejected') {failures.push('t3_mcp_shell_clear_failed')}
    if (failures.length) {throw new T3McpWithdrawalError(failures)}

    if (releaseManagedLink) {
      const onNoHolders =
        options.onNoLinkHolders ??
        (this.onNoLinkHolders ? () => this.onNoLinkHolders!(target.accountKey) : undefined)
      await this.managedLink.release('mcp', {
        accountKey: target.accountKey,
        ...(onNoHolders ? { onNoHolders } : {})
      })
    }
    target.store.delete(STORE_KEY)
  }

  async clear(target: Custody, options: ClearOptions = {}): Promise<void> {
    // A device-revoke callback and retirement can overlap. Serialize both with publication (including
    // any in-flight run already aborted by stop()/resetBackoff()) and each other.
    const previous = this.clearing
    const matchingActive = [...this.active].filter(entry => entry.target.accountKey === target.accountKey)
    const queuedDevice = options.revokedDeviceServiceId ?? options.shell?.deviceServiceId
    for (const [key, queued] of this.queued) {
      if (queued.target.accountKey === target.accountKey && (!queuedDevice || queued.target.deviceServiceId === queuedDevice)) {
        this.queued.delete(key)
      }
    }
    for (const entry of matchingActive) {
      if (!options.revokedDeviceServiceId || entry.target.deviceServiceId === options.revokedDeviceServiceId) {
        entry.abort.abort()
      }
    }

    // Invalidate local forward grants immediately BEFORE waiting for any in-flight `work_t3_mcp_set`
    // (which can take up to 15s to time out), so Work's McpHttpServer fails closed with 403 within <=1s.
    let grantsRevoked = false

    if (target.forwardGrants) {
      let matchesDevice = true

      if (options.revokedDeviceServiceId) {
        try {
          const state = this.load(target.store)
          const recorded = state.pending ?? state.published

          if (recorded && recorded.deviceServiceId !== options.revokedDeviceServiceId) {
            matchesDevice = false
          }
        } catch {
          // If the keychain cannot be read, fail closed and revoke local grants.
        }
      }

      if (matchesDevice) {
        try {
          target.forwardGrants.revokeAll()
          grantsRevoked = true
        } catch {
          // Never block serialized native/remote withdrawal if the local grant file cannot be updated.
        }
      }
    }

    const done = (async () => {
      await previous?.catch(() => undefined)
      await Promise.allSettled(matchingActive.map(entry => entry.done))

      // Any remote `work_t3_mcp_set` still pending after active publications settled (e.g. timed
      // out earlier) must trigger a trailing best-effort `work_t3_mcp_clear` if it subsequently
      // resolves and commits on the server.
      for (const record of this.inFlightRemoteSets) {
        if (record.accountKey === target.accountKey &&
            (!options.revokedDeviceServiceId || record.deviceServiceId === options.revokedDeviceServiceId)) {
          record.clearedAfterWithdraw = true
          if (options.shell) {
            record.clearShell = options.shell
          }
        }
      }

      await this.withdraw(target, options, grantsRevoked)
    })()
    this.clearing = done

    try {
      await done
    } finally {
      if (this.clearing === done) {this.clearing = undefined}
    }
  }
}
