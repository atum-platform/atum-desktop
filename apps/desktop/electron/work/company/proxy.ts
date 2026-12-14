import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import type { CompanyWorkRunGrantManager } from './connector'

/**
 * Dedicated Company Work Model Proxy (§7.2, §7.3 P0-5).
 *
 * Security invariants:
 * - Constructed WITHOUT any account bearer provider and NEVER registered in personal proxy keys.
 * - No provider key and no account bearer token ever enters this proxy or its upstream gateway requests.
 * - Maps each model call to its single active `(runId, threadId)` in this company home (reusing
 *   `work/sidecar/billing.ts`'s exact ACP session -> active run projection lookup).
 * - Waits on the per-run mutex if run-open is in flight, attaches the highest-generation run grant
 *   and company admission class header (`X-Atum-Company-Work-Grant` / `X-Atum-Admission-Class: company-work`).
 * - On `401 grant_superseded`: performs EXACTLY ONE re-open under the per-run mutex and repeats the
 *   call once with the SAME idempotent `X-Atum-Request-Key`.
 * - Terminal run state or funding/payer refusal returns typed `company_payer_unavailable` and NEVER
 *   falls back to any human bearer or other payer.
 */

export const COMPANY_WORK_GATEWAY_CLASS_HEADER = 'x-atum-admission-class' as const
export const COMPANY_WORK_GATEWAY_CLASS_VALUE = 'company-work' as const
export const COMPANY_WORK_GRANT_HEADER = 'x-atum-company-work-grant' as const
export const COMPANY_WORK_REQUEST_KEY_HEADER = 'x-atum-request-key' as const

const MAX_COMPANY_PROXY_REQUEST_BYTES = 16 * 1024 * 1024

export interface CompanyWorkActiveRunRef {
  runId: string
  threadId: string
}

/**
 * Lookup the unique active run for an ACP `sessionId` inside the company home's SQLite projection.
 * Mirrors `work/sidecar/billing.ts:21-43`, restricting strictly to `atum-managed` in company mode.
 */
export function resolveCompanySessionActiveRun(
  companyServerHome: string,
  sessionId: string
): CompanyWorkActiveRunRef | undefined {
  const dbPath = join(companyServerHome, 'userdata', 'statev2.sqlite')

  if (!sessionId || !existsSync(dbPath)) {
    return undefined
  }

  let db: DatabaseSync | undefined

  try {
    db = new DatabaseSync(dbPath, { readOnly: true })
    const matches = db
      .prepare(
        `
      SELECT DISTINCT r.run_id AS runId, r.thread_id AS threadId
      FROM orchestration_v2_projection_runs r
      JOIN orchestration_v2_projection_provider_threads p
        ON r.provider_thread_id = p.provider_thread_id
      WHERE json_extract(p.payload_json, '$.nativeThreadRef.nativeId') = ?
        AND json_extract(p.payload_json, '$.providerInstanceId') = 'atum-managed'
        AND r.status IN ('starting', 'running', 'waiting')
      LIMIT 2
    `
      )
      .all(sessionId) as { runId?: unknown; threadId?: unknown }[]

    if (
      matches.length === 1 &&
      typeof matches[0]?.runId === 'string' &&
      typeof matches[0]?.threadId === 'string'
    ) {
      return { runId: matches[0].runId, threadId: matches[0].threadId }
    }

    return undefined
  } catch {
    return undefined
  } finally {
    db?.close()
  }
}

export interface CompanyWorkModelProxyOptions {
  /** Gateway origin, e.g. `https://gateway.atum.test` (no trailing slash). */
  gatewayOrigin: string
  /** Current active designation ID, or undefined while sealed / inactive. */
  designationId(): string | undefined
  /** Company server home (`~/.atum/cw/<slug>/server`) for session-to-run resolution. */
  companyServerHome(): string | undefined
  /** Per-run grant manager holding run-open mutexes and highest-generation grants. */
  runGrants: CompanyWorkRunGrantManager
  /** Optional custom session-to-run resolver (testing). Defaults to `resolveCompanySessionActiveRun`. */
  resolveRun?(sessionId: string): CompanyWorkActiveRunRef | undefined
  /** Optional local loopback key override (defaults to random 32-byte base64url). */
  localKey?: string
  fetch?: typeof fetch
  port?: number
}

function singleHeader(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

export class CompanyWorkModelProxy {
  private server: Server | undefined
  private port: number
  private readonly proxyKey: string
  private readonly request: typeof fetch
  private readonly inflight = new Set<AbortController>()

  constructor(private readonly options: CompanyWorkModelProxyOptions) {
    this.port = options.port ?? 0
    this.proxyKey = options.localKey ?? randomBytes(32).toString('base64url')
    this.request = options.fetch ?? fetch
  }

  get baseUrl(): string {
    return `http://127.0.0.1:${this.port}/v1`
  }

  /** Local-only key handed to the company Work sidecar (never a personal key or account bearer). */
  get localProxyKey(): string {
    return this.proxyKey
  }

  async start(): Promise<string> {
    if (this.server) {
      return this.baseUrl
    }

    const server = createServer((req, res) => {
      void this.handle(req, res)
    })
    const listening = once(server, 'listening')
    server.listen(this.port, '127.0.0.1')
    await Promise.race([
      listening,
      once(server, 'error').then(([error]) => Promise.reject(error))
    ])
    this.port = (server.address() as AddressInfo).port
    this.server = server

    return this.baseUrl
  }

  /** Immediately abort all in-flight company gateway calls (called on seal, suspension, Work off). */
  abortAll(): void {
    for (const controller of [...this.inflight]) {
      controller.abort()
      this.inflight.delete(controller)
    }
  }

  async stop(): Promise<void> {
    this.abortAll()
    const server = this.server
    this.server = undefined

    if (server) {
      server.closeAllConnections()
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  }

  private authenticateLocalKey(req: IncomingMessage): boolean {
    const auth = Buffer.from(req.headers.authorization ?? '')
    const expected = Buffer.from(`Bearer ${this.proxyKey}`)

    return auth.length === expected.length && timingSafeEqual(auth, expected)
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    res.setHeader('cache-control', 'no-store')

    const replyJson = (status: number, body: unknown) => {
      if (!res.writableEnded) {
        res.writeHead(status, { 'content-type': 'application/json' })
        res.end(JSON.stringify(body))
      }
    }

    if (req.headers.origin) {
      replyJson(404, { error: 'unavailable' })

      return
    }

    if (!this.authenticateLocalKey(req)) {
      replyJson(401, { error: 'unauthorized' })

      return
    }

    if (req.method !== 'POST' || req.url !== '/v1/chat/completions') {
      replyJson(404, { error: 'unavailable' })

      return
    }

    const designationId = this.options.designationId()

    if (!designationId) {
      replyJson(403, { error: 'company_payer_unavailable', reason: 'host_sealed' })

      return
    }

    // Read body within memory guard.
    const chunks: Buffer[] = []
    let total = 0

    try {
      for await (const chunk of req) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string)
        total += buf.length

        if (total > MAX_COMPANY_PROXY_REQUEST_BYTES) {
          replyJson(413, { error: 'body_too_large' })

          return
        }

        chunks.push(buf)
      }
    } catch {
      replyJson(400, { error: 'invalid_request' })

      return
    }

    const rawBody = Buffer.concat(chunks)

    // Identify the unique active run for this company home (§7.3).
    const sessionId =
      singleHeader(req.headers['x-atum-session-id']) ??
      singleHeader(req.headers['x-atum-work-session-id']) ??
      singleHeader(req.headers['x-session-id']) ??
      ''
    const directRunId = singleHeader(req.headers['x-atum-work-run-id'])
    let resolvedRun: CompanyWorkActiveRunRef | undefined

    if (sessionId) {
      const home = this.options.companyServerHome()
      resolvedRun = this.options.resolveRun
        ? this.options.resolveRun(sessionId)
        : home
          ? resolveCompanySessionActiveRun(home, sessionId)
          : undefined
    } else if (directRunId && this.options.resolveRun) {
      resolvedRun = this.options.resolveRun(directRunId)
    }

    if (!resolvedRun) {
      replyJson(403, { error: 'company_payer_unavailable', reason: 'run_unresolved' })

      return
    }

    // Wait on the per-run mutex while a run-open is in flight (§7.3).
    let grant = await this.options.runGrants.waitForGrant(designationId, resolvedRun.runId)

    if (!grant || grant.thread !== resolvedRun.threadId || this.options.designationId() !== designationId || !this.server) {
      replyJson(402, { error: 'company_payer_unavailable', reason: 'no_active_run_grant' })

      return
    }

    const requestKey =
      singleHeader(req.headers[COMPANY_WORK_REQUEST_KEY_HEADER]) ??
      `cw-${randomUUID()}`

    const abort = new AbortController()
    const onClose = () => abort.abort()
    res.once('close', onClose)
    this.inflight.add(abort)

    try {
      const sendUpstream = async (runGrantToken: string): Promise<Response> => {
        // Strictly construct company gateway headers: NEVER forward Authorization, Cookie, Origin,
        // x-atum-principal, or any personal/controller/mac-job header (§7.2, §7.3).
        const headers: Record<string, string> = {
          'content-type': 'application/json',
          accept: singleHeader(req.headers.accept) ?? 'application/json',
          [COMPANY_WORK_GATEWAY_CLASS_HEADER]: COMPANY_WORK_GATEWAY_CLASS_VALUE,
          [COMPANY_WORK_GRANT_HEADER]: runGrantToken,
          [COMPANY_WORK_REQUEST_KEY_HEADER]: requestKey
        }

        return this.request(`${this.options.gatewayOrigin}/v1/chat/completions`, {
          method: 'POST',
          credentials: 'omit',
          redirect: 'error',
          headers,
          body: rawBody,
          signal: abort.signal
        })
      }

      let upstream = await sendUpstream(grant.grant)

      // §7.3: On 401 `grant_superseded`, trigger EXACTLY ONE fresh run-open under the per-run mutex
      // and repeat the call once with the SAME request key.
      if (upstream.status === 401) {
        const text = await upstream.text().catch(() => '')
        const isSuperseded = isGrantSupersededResponse(text)

        if (isSuperseded) {
          const refreshed = await this.options.runGrants
            .reissueAfterSuperseded(designationId, resolvedRun.runId, grant.grantGeneration)
            .catch(() => null)

          if (!refreshed) {
            replyJson(402, { error: 'company_payer_unavailable', reason: 'run_terminal' })

            return
          }

          grant = refreshed
          upstream = await sendUpstream(grant.grant)
        } else {
          replyJson(402, { error: 'company_payer_unavailable', reason: 'grant_refused' })

          return
        }
      }

      if (upstream.status === 401 || upstream.status === 402 || upstream.status === 403 || upstream.status === 429) {
        await upstream.body?.cancel().catch(() => undefined)
        replyJson(upstream.status === 429 ? 429 : 402, {
          error: 'company_payer_unavailable',
          upstreamStatus: upstream.status
        })

        return
      }

      const contentType = upstream.headers.get('content-type') ?? 'application/json'
      const bodyBuffer = Buffer.from(await upstream.arrayBuffer())

      if (!res.writableEnded) {
        res.writeHead(upstream.status, { 'content-type': contentType })
        res.end(bodyBuffer)
      }
    } catch {
      if (!res.writableEnded) {
        replyJson(503, { error: 'company_payer_unavailable', reason: 'gateway_unreachable' })
      }
    } finally {
      res.removeListener('close', onClose)
      this.inflight.delete(abort)
    }
  }
}

function isGrantSupersededResponse(rawText: string): boolean {
  if (!rawText) {
    return false
  }

  try {
    const parsed = JSON.parse(rawText) as { error?: unknown; code?: unknown }

    return parsed.error === 'grant_superseded' || parsed.code === 'grant_superseded'
  } catch {
    return rawText.trim() === 'grant_superseded'
  }
}
