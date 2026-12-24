import {
  type AgentModelBootstrap,
  type AgentModelBootstrapEntry,
  AgentModelBootstrapSchema
} from '../work/surface/plan-contract'

import { readDomainJson } from './domain'

/**
 * Consolidated single-call `GET /api/matrix/v1/agents/model-bootstrap?includeAccount=1`
 * coordinator for Desktop Main.
 *
 * The single HTTP reader for model offers, destination choices, and Work relay account/selection
 * state. Uses conditional `If-None-Match` (`304 Not Modified`) with a 30 s TTL in-memory cache
 * invalidated on account switch, write, or wake, plus targeted `?principals=...` lookups for
 * agents beyond the 64-agent unfiltered page. Never latches unsupported on transient 4xx/5xx errors
 * and never blanks out known-good cached state on error.
 */

export const MODEL_BOOTSTRAP_TTL_MS = 30_000
export const MODEL_BOOTSTRAP_ERROR_COOLDOWN_MS = 10_000
const MODEL_BOOTSTRAP_TIMEOUT_MS = 15_000
const MAX_RESPONSE_BYTES = 1024 * 1024
const MAX_TARGETED_PRINCIPALS = 64
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu

function isBootstrapAuthError(errorCode: string | undefined): boolean {
  return errorCode === 'matrix_s1_authentication' || errorCode === 'bootstrap_401'
}

/** Allowlisted structural keys from `AgentModelBootstrapSchema`; unknown response-controlled keys are always redacted. */
const ALLOWED_BOOTSTRAP_DIAGNOSTIC_KEYS = new Set([
  'profile',
  'issuedAt',
  'snapshotRevision',
  'agents',
  'agentPrincipal',
  'cloudOffer',
  'destinations',
  'workSelection',
  'revision',
  'selection',
  'provider',
  'plan',
  'model',
  'effort',
  'deviceServiceId',
  'efforts',
  'planEligibility',
  'plans',
  'status',
  'models',
  'id',
  'displayName',
  'defaultEffort',
  'machines',
  'homePlacementSummary',
  'locationKind',
  'homeEpoch',
  'placementRevision',
  'moveInProgress',
  'accountSnapshot',
  'accountConsent',
  'state',
  'alsoWhenScheduled',
  'grantedAt',
  'revokedAt',
  'pausedPlans',
  'codex',
  'claude',
  'antigravity',
  'opencode-go',
  'consent',
  'devices',
  'facts',
  'observedAt',
  'liveness',
  'livenessSource',
  'lastHeartbeatAt',
  'avgRttMs',
  'rankedMachines',
  'accountConnections',
  'accountId',
  'connections',
  'providers',
  'subscriptions',
  'chatGptRelay',
  'openCodeGo'
])

/** Safe structural schema failure summary (allowlisted paths + Zod codes only; never logs response-controlled keys/values). */
export function summarizeBootstrapSchemaIssues(
  issues: readonly { path: readonly PropertyKey[]; code: string }[]
): string {
  const summary = issues
    .slice(0, 3)
    .map(issue => {
      const path = issue.path
        .map(segment => {
          if (typeof segment === 'number' && Number.isInteger(segment) && segment >= 0) {
            return String(segment)
          }

          if (typeof segment === 'string' && ALLOWED_BOOTSTRAP_DIAGNOSTIC_KEYS.has(segment)) {
            return segment
          }

          return 'redacted'
        })
        .join('.')

      return `${path || 'root'}:${issue.code}`
    })
    .join(',')

  return summary || 'root:invalid_schema'
}

export interface ModelBootstrapScope {
  accountKey: string
  generation: number
}

export type ModelBootstrapFetchResult =
  | { status: 200; bootstrap: AgentModelBootstrap; etag?: string; bearer: string; resource: string }
  | { status: 304; etag?: string }
  | { status: 'error'; errorCode: string; detail?: string }

export type SharedModelBootstrapResult =
  | { status: 'ok'; bootstrap: AgentModelBootstrap; etag?: string }
  | { status: 'stale_cached'; bootstrap: AgentModelBootstrap; etag?: string; errorCode: string }
  | { status: 'error'; errorCode: string }
  | { status: 'inactive' }

type TargetedFetchOutcome =
  | { status: 'ok'; entry?: AgentModelBootstrapEntry }
  | { status: 'stale_cached'; entry: AgentModelBootstrapEntry; errorCode: string }
  | { status: 'error'; errorCode: string }
  | { status: 'inactive' }

function normalizePrincipal(value: string | undefined): string | undefined {
  const normalized = value?.trim().toLowerCase()

  return normalized && UUID.test(normalized) ? normalized : undefined
}

function mergeTargetedAgent(
  bootstrap: AgentModelBootstrap,
  entry?: AgentModelBootstrapEntry
): AgentModelBootstrap {
  if (!entry || bootstrap.agents.some(each => each.agentPrincipal === entry.agentPrincipal)) {
    return bootstrap
  }

  return { ...bootstrap, agents: [...bootstrap.agents, entry] }
}

export async function requestMatrixAgentModelBootstrap(
  resource: string,
  accessToken: string,
  signal: AbortSignal,
  options?: { etag?: string; includeAccount?: boolean; principals?: readonly string[]; fetch?: typeof fetch }
): Promise<ModelBootstrapFetchResult> {
  signal.throwIfAborted()
  const doFetch = options?.fetch ?? fetch
  const includeAccount = options?.includeAccount !== false
  let principalsQuery = ''

  if (options?.principals?.length) {
    const normalized = [...new Set(options.principals.map(part => part.trim().toLowerCase()))]

    if (normalized.length > MAX_TARGETED_PRINCIPALS || normalized.some(id => !UUID.test(id))) {
      return { status: 'error', errorCode: 'bootstrap_bad_principals' }
    }

    principalsQuery = `&principals=${normalized.join(',')}`
  }

  const url = `${resource}/agents/model-bootstrap?includeAccount=${includeAccount ? '1' : '0'}${principalsQuery}`

  const response = await doFetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      ...(options?.etag ? { 'If-None-Match': options.etag } : {})
    },
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    signal
  })

  if (response.status === 401) {
    await response.body?.cancel().catch(() => undefined)
    throw new Error('matrix_s1_authentication')
  }

  if (response.status === 304) {
    await response.body?.cancel().catch(() => undefined)

    return { status: 304, etag: response.headers.get('etag') ?? options?.etag }
  }

  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)

    return { status: 'error', errorCode: `bootstrap_${response.status}` }
  }

  if (!response.headers.get('content-type')?.startsWith('application/json')) {
    await response.body?.cancel().catch(() => undefined)

    return { status: 'error', errorCode: 'bootstrap_bad_content_type' }
  }

  let value: unknown

  try {
    value = await readDomainJson(response, MAX_RESPONSE_BYTES)
  } catch {
    return { status: 'error', errorCode: 'bootstrap_bad_json' }
  }

  const parsed = AgentModelBootstrapSchema.safeParse(value)

  if (!parsed.success) {
    return {
      status: 'error',
      errorCode: 'bootstrap_bad_schema',
      detail: summarizeBootstrapSchemaIssues(parsed.error.issues)
    }
  }

  return {
    status: 200,
    bootstrap: parsed.data,
    etag: response.headers.get('etag') ?? undefined,
    bearer: accessToken,
    resource
  }
}

function sameScope(a: ModelBootstrapScope | null, b: ModelBootstrapScope | null): boolean {
  return a?.accountKey === b?.accountKey && a?.generation === b?.generation
}

export interface MatrixModelBootstrapOptions {
  scope(): ModelBootstrapScope | null
  call(signal: AbortSignal, etag?: string, principals?: readonly string[]): Promise<ModelBootstrapFetchResult>
  onBootstrap(
    bootstrap: AgentModelBootstrap,
    meta: {
      bearer: string
      resource: string
      etag?: string
      targeted?: boolean
      scope: ModelBootstrapScope
      isCurrent(): boolean
    }
  ): Promise<void> | void
  onError?(errorCode: string, detail?: string): void
  onFallback?(
    principal: string,
    meta: {
      errorCode: string
      force: boolean
      scope: ModelBootstrapScope
      isCurrent(): boolean
    }
  ): Promise<void> | void
  now?(): number
}

export class MatrixModelBootstrapCoordinator {
  private owner: ModelBootstrapScope | null = null
  private generation = 0
  private invalidationEpoch = 0
  private etag?: string
  private lastSuccessAt = 0
  private inflight?: { epoch: number; promise: Promise<void> }
  private snapshot?: {
    owner: ModelBootstrapScope
    epoch: number
    bootstrap: AgentModelBootstrap
    etag?: string
    bearer: string
    resource: string
    adopted: boolean
  }
  private lastError?: string
  private lastErrorAt = 0
  private readonly targeted = new Map<
    string,
    { owner: ModelBootstrapScope; epoch: number; fetchedAt: number; entry?: AgentModelBootstrapEntry }
  >()
  private readonly targetedInflight = new Map<string, { epoch: number; promise: Promise<TargetedFetchOutcome> }>()
  private readonly targetedErrors = new Map<
    string,
    { owner: ModelBootstrapScope; epoch: number; at: number; errorCode: string }
  >()
  private readonly fallbackAt = new Map<string, { owner: ModelBootstrapScope; epoch: number; at: number }>()
  private readonly fallbackInflight = new Map<string, { epoch: number; promise: Promise<void> }>()

  constructor(private readonly options: MatrixModelBootstrapOptions) {}

  private emitError(errorCode: string, detail?: string): void {
    if (detail) {
      this.options.onError?.(errorCode, detail)
    } else {
      this.options.onError?.(errorCode)
    }
  }

  activate(owner: ModelBootstrapScope | null): void {
    if (sameScope(owner, this.owner)) {
      return
    }

    this.owner = owner
    this.generation += 1
    this.invalidationEpoch += 1
    this.etag = undefined
    this.lastSuccessAt = 0
    this.inflight = undefined
    this.snapshot = undefined
    this.lastError = undefined
    this.lastErrorAt = 0
    this.targeted.clear()
    this.targetedInflight.clear()
    this.targetedErrors.clear()
    this.fallbackAt.clear()
    this.fallbackInflight.clear()
  }

  invalidate(): void {
    this.invalidationEpoch += 1
    this.lastSuccessAt = 0
    this.lastErrorAt = 0
    this.inflight = undefined
    this.targetedInflight.clear()
    this.targetedErrors.clear()
    this.fallbackAt.clear()
    this.fallbackInflight.clear()
  }

  /**
   * Hydrate last-known-good persisted bootstrap state for `scope` before the first live
   * network fetch completes. Leaves `lastSuccessAt = 0` and `etag = undefined` so the first
   * live `refresh()` still hits the server while transient failures preserve cached models.
   */
  seedCached(scope: ModelBootstrapScope, bootstrap: AgentModelBootstrap): boolean {
    if (!sameScope(scope, this.owner) || !sameScope(scope, this.options.scope()) || this.snapshot) {
      return false
    }

    this.snapshot = {
      owner: scope,
      epoch: this.invalidationEpoch,
      bootstrap,
      bearer: '',
      resource: '',
      adopted: true
    }

    return true
  }

  status(): { lastError?: string; etag?: string } {
    return {
      ...(this.lastError ? { lastError: this.lastError } : {}),
      ...(this.etag ? { etag: this.etag } : {})
    }
  }

  private runFallback(
    principal: string,
    scope: ModelBootstrapScope,
    errorCode: string,
    force: boolean
  ): Promise<void> {
    if (!this.options.onFallback || isBootstrapAuthError(errorCode)) {
      return Promise.resolve()
    }

    const now = this.options.now?.() ?? Date.now()
    const recent = this.fallbackAt.get(principal)

    if (
      !force &&
      recent &&
      sameScope(recent.owner, scope) &&
      recent.epoch === this.invalidationEpoch &&
      now - recent.at < MODEL_BOOTSTRAP_ERROR_COOLDOWN_MS
    ) {
      return Promise.resolve()
    }

    const pending = this.fallbackInflight.get(principal)

    if (pending && pending.epoch === this.invalidationEpoch && !force) {
      return pending.promise
    }

    const generation = this.generation
    const epoch = this.invalidationEpoch

    const current = () =>
      generation === this.generation &&
      epoch === this.invalidationEpoch &&
      sameScope(scope, this.owner) &&
      sameScope(scope, this.options.scope())

    const run = (async () => {
      if (!current()) {
        return
      }

      try {
        await this.options.onFallback?.(principal, { errorCode, force, scope, isCurrent: current })
      } catch {
        // Fallback hydration is best-effort; cooldown still bounds retries.
      }

      if (current()) {
        this.fallbackAt.set(principal, { owner: scope, epoch, at: this.options.now?.() ?? Date.now() })
      }
    })().finally(() => {
      if (this.fallbackInflight.get(principal)?.promise === run) {
        this.fallbackInflight.delete(principal)
      }
    })

    this.fallbackInflight.set(principal, { epoch, promise: run })

    return run
  }

  /**
   * Targeted bootstrap lookup for an explicit agent outside the 64-agent unfiltered page.
   * Deduplicates against any in-flight unfiltered refresh first so accounts <= 64 agents
   * never issue a second HTTP GET. On non-auth bootstrap failure for an unhydrated (or forced)
   * agent, falls back cleanly via `onFallback` so pickers never stay permanently unhydrated.
   */
  async refreshAgent(agentPrincipal: string, force = false): Promise<void> {
    const principal = normalizePrincipal(agentPrincipal)

    if (!principal) {
      return
    }

    const scope = this.options.scope()

    if (!scope || !sameScope(scope, this.owner)) {
      return
    }

    await this.refresh(force)

    if (!sameScope(scope, this.owner) || !sameScope(scope, this.options.scope())) {
      return
    }

    if (this.lastError) {
      const cachedTargeted = this.targeted.get(principal)

      const hydratedInCache =
        (this.snapshot?.adopted &&
          sameScope(this.snapshot.owner, scope) &&
          this.snapshot.bootstrap.agents.some(entry => entry.agentPrincipal === principal)) ||
        Boolean(cachedTargeted?.entry && sameScope(cachedTargeted.owner, scope))

      if (force || !hydratedInCache) {
        await this.runFallback(principal, scope, this.lastError, force)
      }

      return
    }

    if (
      !this.snapshot?.adopted ||
      !sameScope(this.snapshot.owner, scope) ||
      this.snapshot.epoch !== this.invalidationEpoch ||
      this.snapshot.bootstrap.agents.some(entry => entry.agentPrincipal === principal)
    ) {
      return
    }

    const targeted = await this.fetchTargeted(principal, scope, force)

    if (!sameScope(scope, this.owner) || !sameScope(scope, this.options.scope())) {
      return
    }

    if (targeted.status === 'error') {
      await this.runFallback(principal, scope, targeted.errorCode, force)
    }
  }

  private fetchTargeted(
    principal: string,
    scope: ModelBootstrapScope,
    force: boolean
  ): Promise<TargetedFetchOutcome> {
    const now = this.options.now?.() ?? Date.now()
    const cached = this.targeted.get(principal)

    if (
      !force &&
      cached &&
      sameScope(cached.owner, scope) &&
      cached.epoch === this.invalidationEpoch &&
      now - cached.fetchedAt < MODEL_BOOTSTRAP_TTL_MS
    ) {
      return Promise.resolve({ status: 'ok', entry: cached.entry })
    }

    const recentError = this.targetedErrors.get(principal)

    if (
      !force &&
      recentError &&
      sameScope(recentError.owner, scope) &&
      recentError.epoch === this.invalidationEpoch &&
      now - recentError.at < MODEL_BOOTSTRAP_ERROR_COOLDOWN_MS
    ) {
      if (cached?.entry && sameScope(cached.owner, scope)) {
        return Promise.resolve({ status: 'stale_cached', entry: cached.entry, errorCode: recentError.errorCode })
      }

      return Promise.resolve({ status: 'error', errorCode: recentError.errorCode })
    }

    const pending = this.targetedInflight.get(principal)

    if (pending && pending.epoch === this.invalidationEpoch) {
      return pending.promise
    }

    const generation = this.generation
    const epoch = this.invalidationEpoch

    const current = () =>
      generation === this.generation &&
      epoch === this.invalidationEpoch &&
      sameScope(scope, this.owner) &&
      sameScope(scope, this.options.scope())

    const run = (async (): Promise<TargetedFetchOutcome> => {
      try {
        const result = await this.options.call(AbortSignal.timeout(MODEL_BOOTSTRAP_TIMEOUT_MS), undefined, [principal])

        if (!current()) {
          return { status: 'inactive' }
        }

        if (result.status === 200) {
          const entry = result.bootstrap.agents.find(each => each.agentPrincipal === principal)

          if (result.bootstrap.agents.length > 0) {
            await this.options.onBootstrap(result.bootstrap, {
              bearer: result.bearer,
              resource: result.resource,
              etag: result.etag,
              targeted: true,
              scope,
              isCurrent: current
            })

            if (!current()) {
              return { status: 'inactive' }
            }
          }

          this.targeted.set(principal, { owner: scope, epoch, fetchedAt: this.options.now?.() ?? Date.now(), entry })
          this.targetedErrors.delete(principal)

          return { status: 'ok', entry }
        }

        const errorCode = result.status === 'error' ? result.errorCode : 'bootstrap_304_empty'
        const detail = result.status === 'error' ? result.detail : undefined

        if (!isBootstrapAuthError(errorCode)) {
          this.targetedErrors.set(principal, { owner: scope, epoch, at: this.options.now?.() ?? Date.now(), errorCode })
        }

        this.emitError(errorCode, detail)

        if (cached?.entry && sameScope(cached.owner, scope)) {
          return { status: 'stale_cached', entry: cached.entry, errorCode }
        }

        return { status: 'error', errorCode }
      } catch (error) {
        if (!current()) {
          return { status: 'inactive' }
        }

        const errorCode = error instanceof Error ? error.message : 'bootstrap_failed'

        if (!isBootstrapAuthError(errorCode)) {
          this.targetedErrors.set(principal, { owner: scope, epoch, at: this.options.now?.() ?? Date.now(), errorCode })
        }

        this.emitError(errorCode)

        if (cached?.entry && sameScope(cached.owner, scope)) {
          return { status: 'stale_cached', entry: cached.entry, errorCode }
        }

        return { status: 'error', errorCode }
      }
    })().finally(() => {
      if (this.targetedInflight.get(principal)?.promise === run) {
        this.targetedInflight.delete(principal)
      }
    })

    this.targetedInflight.set(principal, { epoch, promise: run })

    return run
  }

  /**
   * Shared read entry-point for WorkRelay so Main and Work deduplicate into a single in-flight
   * HTTP GET and share one account-scoped cached snapshot + invalidation epoch.
   */
  async readForRelay(force = false, principal?: string): Promise<SharedModelBootstrapResult> {
    const scope = this.options.scope()

    if (!scope || !sameScope(scope, this.owner)) {
      return { status: 'inactive' }
    }

    const targetPrincipal = normalizePrincipal(principal)
    const initiatingGeneration = this.generation

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const targetEpoch = this.invalidationEpoch
      const now = this.options.now?.() ?? Date.now()
      const shouldForce = force || attempt > 0
      const freshSnapshot =
        !shouldForce &&
        this.snapshot?.adopted &&
        sameScope(this.snapshot.owner, scope) &&
        this.snapshot.epoch === targetEpoch &&
        this.lastSuccessAt > 0 &&
        now - this.lastSuccessAt < MODEL_BOOTSTRAP_TTL_MS &&
        !this.lastError

      if (!freshSnapshot) {
        await this.refresh(shouldForce)

        if (
          initiatingGeneration !== this.generation ||
          !sameScope(scope, this.owner) ||
          !sameScope(scope, this.options.scope())
        ) {
          return { status: 'inactive' }
        }

        // An invalidation superseded the refresh we awaited: re-fetch the fresh post-invalidation
        // state instead of returning a stale pre-invalidation snapshot as `ok`.
        if (this.invalidationEpoch !== targetEpoch) {
          continue
        }

        if (this.lastError) {
          if (this.snapshot && sameScope(this.snapshot.owner, scope)) {
            const staleEntry = targetPrincipal ? this.targeted.get(targetPrincipal) : undefined
            const merged = mergeTargetedAgent(
              this.snapshot.bootstrap,
              staleEntry && sameScope(staleEntry.owner, scope) ? staleEntry.entry : undefined
            )

            return {
              status: 'stale_cached',
              bootstrap: merged,
              ...(this.snapshot.etag ? { etag: this.snapshot.etag } : {}),
              errorCode: this.lastError
            }
          }

          return { status: 'error', errorCode: this.lastError }
        }
      }

      if (!this.snapshot?.adopted || !sameScope(this.snapshot.owner, scope) || this.snapshot.epoch !== this.invalidationEpoch) {
        return { status: 'inactive' }
      }

      const base = this.snapshot

      if (!targetPrincipal || base.bootstrap.agents.some(entry => entry.agentPrincipal === targetPrincipal)) {
        return {
          status: 'ok',
          bootstrap: base.bootstrap,
          ...(base.etag ? { etag: base.etag } : {})
        }
      }

      // Agent outside the 64-agent unfiltered page: perform one targeted bootstrap GET while reusing accountSnapshot.
      const targeted = await this.fetchTargeted(targetPrincipal, scope, shouldForce)

      if (
        initiatingGeneration !== this.generation ||
        !sameScope(scope, this.owner) ||
        !sameScope(scope, this.options.scope())
      ) {
        return { status: 'inactive' }
      }

      if (this.invalidationEpoch !== targetEpoch) {
        continue
      }

      if (targeted.status === 'inactive') {
        return { status: 'inactive' }
      }

      if (targeted.status === 'error') {
        return { status: 'error', errorCode: targeted.errorCode }
      }

      if (targeted.status === 'stale_cached') {
        return {
          status: 'stale_cached',
          bootstrap: mergeTargetedAgent(base.bootstrap, targeted.entry),
          ...(base.etag ? { etag: base.etag } : {}),
          errorCode: targeted.errorCode
        }
      }

      return {
        status: 'ok',
        bootstrap: mergeTargetedAgent(base.bootstrap, targeted.entry),
        ...(base.etag ? { etag: base.etag } : {})
      }
    }

    return { status: 'error', errorCode: 'bootstrap_superseded' }
  }

  refresh(force = false): Promise<void> {
    const scope = this.options.scope()

    if (!scope || !sameScope(scope, this.owner)) {
      return Promise.resolve()
    }

    const now = this.options.now?.() ?? Date.now()

    if (
      !force &&
      this.snapshot?.adopted &&
      this.snapshot.epoch === this.invalidationEpoch &&
      this.lastSuccessAt > 0 &&
      now - this.lastSuccessAt < MODEL_BOOTSTRAP_TTL_MS &&
      !this.lastError
    ) {
      return Promise.resolve()
    }

    if (
      !force &&
      this.lastError &&
      this.lastErrorAt > 0 &&
      now - this.lastErrorAt < MODEL_BOOTSTRAP_ERROR_COOLDOWN_MS
    ) {
      return Promise.resolve()
    }

    if (this.inflight && this.inflight.epoch === this.invalidationEpoch) {
      return this.inflight.promise
    }

    const generation = this.generation
    const epoch = this.invalidationEpoch

    const current = () =>
      generation === this.generation &&
      epoch === this.invalidationEpoch &&
      sameScope(scope, this.owner) &&
      sameScope(scope, this.options.scope())

    const run = (async () => {
      try {
        const result = await this.options.call(
          AbortSignal.timeout(MODEL_BOOTSTRAP_TIMEOUT_MS),
          force ? undefined : this.etag
        )

        if (!current()) {
          return
        }

        if (result.status === 304) {
          const nextEtag = result.etag ?? this.etag

          if (!this.snapshot || !sameScope(this.snapshot.owner, scope)) {
            this.lastError = 'bootstrap_304_empty'
            this.lastErrorAt = this.options.now?.() ?? Date.now()
            this.emitError('bootstrap_304_empty')

            return
          }

          if (!this.snapshot.adopted) {
            await this.options.onBootstrap(this.snapshot.bootstrap, {
              bearer: this.snapshot.bearer,
              resource: this.snapshot.resource,
              etag: nextEtag,
              scope,
              isCurrent: current
            })

            if (!current()) {
              return
            }
          }

          this.etag = nextEtag
          this.snapshot = { ...this.snapshot, epoch, etag: nextEtag, adopted: true }
          this.lastSuccessAt = this.options.now?.() ?? Date.now()
          this.lastError = undefined
          this.lastErrorAt = 0

          return
        }

        if (result.status === 'error') {
          this.lastError = result.errorCode
          this.lastErrorAt = isBootstrapAuthError(result.errorCode) ? 0 : (this.options.now?.() ?? Date.now())
          this.emitError(result.errorCode, result.detail)

          return
        }

        this.etag = result.etag
        this.snapshot = {
          owner: scope,
          epoch,
          bootstrap: result.bootstrap,
          etag: result.etag,
          bearer: result.bearer,
          resource: result.resource,
          adopted: false
        }
        await this.options.onBootstrap(result.bootstrap, {
          bearer: result.bearer,
          resource: result.resource,
          etag: result.etag,
          scope,
          isCurrent: current
        })

        if (!current()) {
          return
        }

        this.snapshot = { ...this.snapshot, adopted: true }
        this.lastSuccessAt = this.options.now?.() ?? Date.now()
        this.lastError = undefined
        this.lastErrorAt = 0
      } catch (error) {
        if (!current()) {
          return
        }

        const code = error instanceof Error ? error.message : 'bootstrap_failed'
        this.lastError = code
        this.lastErrorAt = isBootstrapAuthError(code) ? 0 : (this.options.now?.() ?? Date.now())
        this.emitError(code)
      }
    })().finally(() => {
      if (this.inflight?.promise === run) {
        this.inflight = undefined
      }
    })

    this.inflight = { epoch, promise: run }

    return run
  }
}
