import { type AgentModelBootstrap, AgentModelBootstrapSchema } from '../work/surface/plan-contract'
import { isWorkBootstrapV2Enabled } from '../work/surface/platform'

import { readDomainJson } from './domain'

/**
 * Consolidated single-call `GET /api/matrix/v1/agents/model-bootstrap?includeAccount=1`
 * coordinator for Desktop Main.
 *
 * Replaces per-agent `GET /models` + `GET /model-destinations` fan-out on launch/activation
 * with one conditional `If-None-Match` (`304 Not Modified`) request, keeping a 30 s TTL
 * in-memory cache that invalidates immediately on account switch, write, or wake.
 *
 * Gracefully falls back to legacy per-agent endpoints on 404/405 or when
 * `ATUM_WORK_BOOTSTRAP_V2=0`/`false`. Never blanks out known-good cached state on error.
 */

export const MODEL_BOOTSTRAP_TTL_MS = 30_000
const MODEL_BOOTSTRAP_TIMEOUT_MS = 15_000
const MAX_RESPONSE_BYTES = 1024 * 1024

export interface ModelBootstrapScope {
  accountKey: string
  generation: number
}

export type ModelBootstrapFetchResult =
  | { status: 200; bootstrap: AgentModelBootstrap; etag?: string; bearer: string; resource: string }
  | { status: 304; etag?: string }
  | { status: 'fallback' }
  | { status: 'error'; errorCode: string }

export async function requestMatrixAgentModelBootstrap(
  resource: string,
  accessToken: string,
  signal: AbortSignal,
  options?: { etag?: string; includeAccount?: boolean; fetch?: typeof fetch }
): Promise<ModelBootstrapFetchResult> {
  signal.throwIfAborted()
  const doFetch = options?.fetch ?? fetch
  const includeAccount = options?.includeAccount !== false
  const url = `${resource}/agents/model-bootstrap?includeAccount=${includeAccount ? '1' : '0'}`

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

  if (response.status === 404 || response.status === 405) {
    await response.body?.cancel().catch(() => undefined)

    return { status: 'fallback' }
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
    return { status: 'error', errorCode: 'bootstrap_bad_schema' }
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
  call(signal: AbortSignal, etag?: string): Promise<ModelBootstrapFetchResult>
  onBootstrap(bootstrap: AgentModelBootstrap, meta: { bearer: string; resource: string; etag?: string }): Promise<void> | void
  onFallback(): void
  onError?(errorCode: string): void
  enabled?(): boolean
  now?(): number
}

export class MatrixModelBootstrapCoordinator {
  private owner: ModelBootstrapScope | null = null
  private generation = 0
  private etag?: string
  private lastSuccessAt = 0
  private unsupported = false
  private inflight?: Promise<void>
  private lastError?: string

  constructor(private readonly options: MatrixModelBootstrapOptions) {}

  activate(owner: ModelBootstrapScope | null): void {
    if (sameScope(owner, this.owner)) {
      return
    }

    this.owner = owner
    this.generation += 1
    this.etag = undefined
    this.lastSuccessAt = 0
    this.inflight = undefined
    this.lastError = undefined
  }

  invalidate(): void {
    this.lastSuccessAt = 0
  }

  status(): { unsupported: boolean; lastError?: string; etag?: string } {
    return {
      unsupported: this.unsupported,
      ...(this.lastError ? { lastError: this.lastError } : {}),
      ...(this.etag ? { etag: this.etag } : {})
    }
  }

  refresh(force = false): Promise<void> {
    const enabled = this.options.enabled ? this.options.enabled() : isWorkBootstrapV2Enabled()

    if (!enabled || this.unsupported) {
      this.options.onFallback()

      return Promise.resolve()
    }

    const scope = this.options.scope()

    if (!scope || !sameScope(scope, this.owner)) {
      return Promise.resolve()
    }

    const now = this.options.now?.() ?? Date.now()

    if (!force && this.lastSuccessAt > 0 && now - this.lastSuccessAt < MODEL_BOOTSTRAP_TTL_MS) {
      return Promise.resolve()
    }

    if (this.inflight) {
      return this.inflight
    }

    const generation = this.generation
    const current = () => generation === this.generation && sameScope(this.owner, this.options.scope())

    const run = (async () => {
      try {
        const result = await this.options.call(AbortSignal.timeout(MODEL_BOOTSTRAP_TIMEOUT_MS), this.etag)

        if (!current()) {
          return
        }

        if (result.status === 'fallback') {
          this.unsupported = true
          this.options.onFallback()

          return
        }

        if (result.status === 304) {
          this.etag = result.etag ?? this.etag
          this.lastSuccessAt = this.options.now?.() ?? Date.now()
          this.lastError = undefined

          return
        }

        if (result.status === 'error') {
          this.lastError = result.errorCode
          this.options.onError?.(result.errorCode)

          return
        }

        this.etag = result.etag
        this.lastSuccessAt = this.options.now?.() ?? Date.now()
        this.lastError = undefined
        await this.options.onBootstrap(result.bootstrap, {
          bearer: result.bearer,
          resource: result.resource,
          etag: result.etag
        })
      } catch (error) {
        if (!current()) {
          return
        }

        const code = error instanceof Error ? error.message : 'bootstrap_failed'
        this.lastError = code
        this.options.onError?.(code)
      }
    })().finally(() => {
      if (this.inflight === run) {
        this.inflight = undefined
      }
    })

    this.inflight = run

    return run
  }
}
