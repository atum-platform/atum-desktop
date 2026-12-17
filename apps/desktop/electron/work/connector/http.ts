import { createHmac, timingSafeEqual } from 'node:crypto'
import { createServer, type Server } from 'node:http'

import type { WorkPhoneConnectorHandlers } from '../phone/admission'
import { WORK_PHONE_LIMITS } from '../phone/protocol'
import type { ForwardGrant } from '../sidecar/forward-grants'

import type { Caller } from './contract'
import type { ConnectorService } from './service'
import { forwardShellMcp, type ShellMcpOptions, shellMcpPath } from './shell-mcp'

function singleHeader(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

export class ConnectorHttp {
  private server?: Server
  constructor(
    private readonly service: ConnectorService,
    private readonly secret: string,
    private readonly shellMcp?: ShellMcpOptions,
    private readonly nativeConsent?: () => readonly ForwardGrant[],
    private readonly phoneConnector?: WorkPhoneConnectorHandlers,
    private readonly verifyPeer?: (assertion: string, environmentId: string) => Promise<string | undefined>
  ) {}
  async start(): Promise<string> {
    const mac = (message: string) => createHmac('sha256', this.secret).update(message).digest('base64url')
    const secret = Buffer.from(`Bearer ${this.secret}`)
    const mcpSecret = Buffer.from(`Bearer ${mac('atum-work-mcp-bearer-v1')}`)

    const server = createServer(async (req, res) => {
      const auth = Buffer.from(req.headers.authorization ?? '')
      res.setHeader('cache-control', 'no-store')

      const reply = (status: number, value: unknown) => {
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

      const parsedUrl = new URL(req.url ?? '/', 'http://127.0.0.1')
      const isNativeConsent = req.method === 'GET' && req.url === '/native-consent'
      const isPhoneAdmission = req.method === 'GET' && parsedUrl.pathname === '/phone-admission'
      const isPhoneScope = req.method === 'GET' && parsedUrl.pathname === '/phone-scope'
      const isPeer = req.method === 'POST' && req.url === '/desktop-peer/verify' && this.verifyPeer
      const isAsk = req.method === 'POST' && req.url === '/ask'

      if (req.headers.origin || (!mcpPath && !isPeer && !isAsk && !isNativeConsent && !isPhoneAdmission && !isPhoneScope)) {
        reply(404, { error: 'unavailable' })

        return
      }

      if (isNativeConsent) {
        if (!this.nativeConsent) {
          reply(404, { error: 'unavailable' })

          return
        }

        try {
          reply(200, { grants: this.nativeConsent() })
        } catch {
          reply(503, { error: 'unavailable' })
        }

        return
      }

      if (isPhoneAdmission) {
        if (!this.phoneConnector || !this.phoneConnector.isEnabled()) {
          reply(404, { error: 'unavailable' })

          return
        }

        const assertion = singleHeader(req.headers['x-atum-work-phone-assertion']) ?? parsedUrl.searchParams.get('assertion') ?? ''
        const method = singleHeader(req.headers['x-atum-work-phone-method']) ?? parsedUrl.searchParams.get('method') ?? ''
        const path = singleHeader(req.headers['x-atum-work-phone-path']) ?? parsedUrl.searchParams.get('path') ?? ''

        if (!assertion || !method || !path) {
          reply(400, { error: 'invalid_request' })

          return
        }

        const abort = new AbortController()
        const onClose = () => abort.abort()
        req.once('close', onClose)

        try {
          const result = await this.phoneConnector.admit({ assertion, method, path, signal: abort.signal })

          if (!res.writableEnded) {
            if (result.ok === true) {
              reply(200, result.answer)
            } else {
              reply(result.status, { error: 'reason' in result ? result.reason : 'unavailable' })
            }
          }
        } catch {
          if (!res.writableEnded) {
            reply(503, { error: 'unavailable' })
          }
        } finally {
          req.removeListener('close', onClose)
        }

        return
      }

      if (isPhoneScope) {
        if (!this.phoneConnector || !this.phoneConnector.isEnabled()) {
          reply(404, { error: 'unavailable' })

          return
        }

        const afterParam = parsedUrl.searchParams.get('after')
        const waitParam = parsedUrl.searchParams.get('wait')

        if (afterParam === null || !/^[0-9]{1,16}$/u.test(afterParam)) {
          reply(400, { error: 'invalid_request' })

          return
        }

        const after = Number(afterParam)

        if (!Number.isSafeInteger(after) || after < 0) {
          reply(400, { error: 'invalid_request' })

          return
        }

        let waitMs: number = WORK_PHONE_LIMITS.scopePollMaxWaitMs

        if (waitParam !== null) {
          if (!/^[0-9]{1,3}$/u.test(waitParam)) {
            reply(400, { error: 'invalid_request' })

            return
          }

          const waitSeconds = Number(waitParam)

          if (!Number.isSafeInteger(waitSeconds) || waitSeconds < 0 || waitSeconds > 25) {
            reply(400, { error: 'invalid_request' })

            return
          }

          waitMs = waitSeconds * 1_000
        }

        const abort = new AbortController()
        const onClose = () => abort.abort()
        req.once('close', onClose)

        try {
          const update = await this.phoneConnector.waitScope(after, waitMs, abort.signal)

          if (!res.writableEnded) {
            reply(200, update)
          }
        } catch {
          if (!res.writableEnded) {
            reply(503, { error: 'unavailable' })
          }
        } finally {
          req.removeListener('close', onClose)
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

          const callerDeviceServiceId = typeof assertion === 'string' && typeof environmentId === 'string'
            ? await isPeer(assertion, environmentId) : undefined

          if (callerDeviceServiceId) {
            reply(200, { ok: true, callerDeviceServiceId })
          } else {
            reply(401, { error: 'unauthorized' })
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
    this.phoneConnector?.close?.()
    const server = this.server
    this.server = undefined

    if (server) {
      server.closeAllConnections()
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  }
}
