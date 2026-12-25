import { createHmac, timingSafeEqual } from 'node:crypto'
import { createServer, type Server } from 'node:http'

import { PeerCheckRequestSchema, type PeerCheckResult, type PeerSessionBinding } from '../peer/binding'
import type { ForwardGrant } from '../sidecar/forward-grants'

import type { Caller } from './contract'
import type { ConnectorService } from './service'
import { forwardShellMcp, type ShellMcpOptions, shellMcpPath } from './shell-mcp'

export const DEFAULT_NATIVE_CONSENT_SLOW_THRESHOLD_MS = 500

export interface NativeConsentDiagnostic {
  durationMs: number
  status: 200 | 503
  error: boolean
}

export interface ConnectorHttpDiagnostics {
  slowNativeConsentThresholdMs?: number
  onSlowNativeConsent?: (sample: NativeConsentDiagnostic) => void
}

export class ConnectorHttp {
  private server?: Server
  constructor(
    private readonly service: ConnectorService,
    private readonly secret: string,
    private readonly shellMcp?: ShellMcpOptions,
    private readonly nativeConsent?: () => readonly ForwardGrant[],
    private readonly verifyPeer?: (assertion: string, environmentId: string) => Promise<PeerSessionBinding | undefined>,
    /** Asks the platform whether one kept binding is still good, on this Mac's own authority. */
    private readonly checkPeer?: (binding: PeerSessionBinding) => Promise<PeerCheckResult>,
    private readonly diagnostics?: ConnectorHttpDiagnostics
  ) {}
  async start(): Promise<string> {
    const mac = (message: string) => createHmac('sha256', this.secret).update(message).digest('base64url')
    const secret = Buffer.from(`Bearer ${this.secret}`)
    const mcpSecret = Buffer.from(`Bearer ${mac('atum-work-mcp-bearer-v1')}`)

    const server = createServer((req, res) => {
      void (async () => {
      const auth = Buffer.from(req.headers.authorization ?? '')
      res.setHeader('cache-control', 'no-store')

      const reply = (status: number, value: unknown) => {
        if (res.headersSent || res.destroyed || res.writableEnded) {
          return
        }

        res.writeHead(status, { 'content-type': 'application/json' })
        res.end(JSON.stringify(value))
      }

      const probe = req.method === 'HEAD' && /^\/mcp\/health\?nonce=([a-f0-9-]{36})$/u.exec(req.url ?? '')

      if (probe) {
        if (req.headers.origin || !this.shellMcp || this.shellMcp.signal.aborted || !this.shellMcp.current()) {
          res.writeHead(404).end()
        } else {
          res.writeHead(204, { 'x-atum-work-mcp-proof': mac(`atum-work-mcp-health-v1:${probe[1]}`) }).end()
        }

        return
      }

      const mcpPath = shellMcpPath(req.url)
      const expected = mcpPath ? mcpSecret : secret

      if (auth.length !== expected.length || !timingSafeEqual(auth, expected)) {
        reply(401, { error: 'unauthorized' })

        return
      }

      const isNativeConsent = req.method === 'GET' && req.url === '/native-consent'
      const isPeer = req.method === 'POST' && req.url === '/desktop-peer/verify' && this.verifyPeer
      const isPeerCheck = req.method === 'POST' && req.url === '/desktop-peer/check' && this.checkPeer
      const isAsk = req.method === 'POST' && req.url === '/ask'

      if (req.headers.origin || (!mcpPath && !isPeer && !isPeerCheck && !isAsk && !isNativeConsent)) {
        reply(404, { error: 'unavailable' })

        return
      }

      if (isNativeConsent) {
        if (!this.nativeConsent) {
          reply(404, { error: 'unavailable' })

          return
        }

        const startedAt = performance.now()
        const slowThresholdMs = this.diagnostics?.slowNativeConsentThresholdMs ?? DEFAULT_NATIVE_CONSENT_SLOW_THRESHOLD_MS

        try {
          const grants = this.nativeConsent()
          reply(200, { grants })
          const rawDurationMs = performance.now() - startedAt

          if (rawDurationMs >= slowThresholdMs) {
            try {
              this.diagnostics?.onSlowNativeConsent?.({
                durationMs: Math.round(rawDurationMs),
                status: 200,
                error: false
              })
            } catch {
              /* Diagnostics only. */
            }
          }
        } catch {
          reply(503, { error: 'unavailable' })
          const rawDurationMs = performance.now() - startedAt

          try {
            this.diagnostics?.onSlowNativeConsent?.({
              durationMs: Math.round(rawDurationMs),
              status: 503,
              error: true
            })
          } catch {
            /* Diagnostics only. */
          }
        }

        return
      }

      if (mcpPath) {
        if (!this.shellMcp) {
          reply(404, { error: 'unavailable' })

          return
        }

        await forwardShellMcp(this.shellMcp, mcpPath, req, res)

        return
      }

      try {
        let body = ''

        for await (const chunk of req) {
          body += chunk.toString()

          if (Buffer.byteLength(body) > 16_384) {
            reply(413, { error: 'invalid_request' })

            return
          }
        }

        if (isPeer) {
          const { assertion, environmentId } = JSON.parse(body)

          const binding = typeof assertion === 'string' && typeof environmentId === 'string'
            ? await isPeer(assertion, environmentId) : undefined

          if (binding) {
            reply(200, {
              ok: true,
              // All an older Work reads.
              callerDeviceServiceId: binding.callerDeviceId,
              ...binding,
              // The platform finds a phone's account session by this assertion, and says no more about it.
              ...(binding.callerKind === 'mobile' ? { mobileSessionRef: binding.assertionId } : {})
            })
          } else {
            reply(401, { error: 'unauthorized' })
          }

          return
        }

        if (isPeerCheck) {
          const asked = PeerCheckRequestSchema.safeParse(JSON.parse(body))

          if (!asked.success) {
            reply(400, { error: 'invalid_request' })

            return
          }

          const { binding } = asked.data
          const { assertionId } = binding
          const result = await isPeerCheck(binding).catch((): PeerCheckResult => 'unavailable')

          if (result === 'active') {
            reply(200, { ok: true, status: 'current', assertionId })
          } else if (result === 'unavailable') {
            reply(503, { ok: false, status: 'unavailable', assertionId })
          } else {
            reply(200, { ok: false, status: 'revoked', reason: result.revoked, assertionId })
          }

          return
        }

        const value = JSON.parse(body) as { caller?: Caller; question?: unknown; admission?: unknown }
        const caller = value.caller

        if (
          !caller ||
          Object.keys(caller).some(k => !['threadId', 'providerSessionId', 'providerInstanceId'].includes(k)) ||
          ![caller.threadId, caller.providerSessionId, caller.providerInstanceId].every(
            v => typeof v === 'string' && v.length > 0 && v.length <= 256
          )
        ) {
          reply(400, { error: 'invalid_request' })

          return
        }

        const admission = value.admission

        if (typeof admission !== 'string' || !/^[0-9a-f-]{36}$/u.test(admission)) {
          reply(400, { error: 'invalid_request' })

          return
        }

        reply(
          200,
          await this.service.ask({ ...caller, admission }, value.question)
        )
      } catch {
        reply(400, { error: 'work_question_unavailable' })
      }
      })().catch(() => {
        if (!res.destroyed) {
          res.destroy()
        }
      })
    })

    server.requestTimeout = 55_000
    server.headersTimeout = 10_000
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    this.server = server
    const address = server.address()

    if (!address || typeof address === 'string') {
      throw new Error('connector_unavailable')
    }

    return `http://127.0.0.1:${address.port}/ask`
  }
  async close(): Promise<void> {
    this.service.cancel()
    const server = this.server
    this.server = undefined

    if (server) {
      server.closeAllConnections()
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  }
}
