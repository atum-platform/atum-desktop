import { randomBytes, timingSafeEqual } from 'node:crypto'
import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type Server,
  type ServerResponse
} from 'node:http'
import { request as httpsRequest } from 'node:https'
import { connect, isIP, type Socket } from 'node:net'
import type { Duplex } from 'node:stream'

import {
  canonicalizeHost,
  formatAuthority,
  isValidHost,
  stripBrackets,
  stripHopByHop
} from '@anthropic-ai/sandbox-runtime/dist/sandbox/parent-proxy.js'
import {
  createResolvedAddressGuard,
  isResolvedAddressDenied,
  type ResolvedAddressGuard
} from '@anthropic-ai/sandbox-runtime/dist/sandbox/resolved-address-guard.js'

import type { AuditWriter } from '../audit'

/** Hosts an agent routinely needs for builds and package installs. Matched case-insensitively; a
 * leading `.` means "this domain and any subdomain". Since owner decision 2026-10-20 every public host
 * is allowed silently (no per-host Touch ID, which turned one `npm install` into ~15 prompts); this
 * list now only labels the audit line ("allowlist" vs "open"). The private/loopback/metadata guard
 * below still applies to every host.  */
export const DEFAULT_EGRESS_ALLOWLIST: readonly string[] = [
  'github.com',
  '.github.com',
  '.githubusercontent.com',
  'codeload.github.com',
  'registry.npmjs.org',
  '.npmjs.org',
  'registry.yarnpkg.com',
  'pypi.org',
  'files.pythonhosted.org',
  'crates.io',
  'static.crates.io',
  'index.crates.io',
  'proxy.golang.org',
  'sum.golang.org',
  'deb.debian.org',
  'security.debian.org',
  'archive.ubuntu.com',
  'ghcr.io',
  'quay.io',
  'auth.docker.io',
  'registry-1.docker.io',
  'production.cloudflare.docker.com'
]

export function hostMatches(host: string, pattern: string): boolean {
  const h = host.toLowerCase()
  const p = pattern.toLowerCase()

  if (p.startsWith('.')) {
    return h === p.slice(1) || h.endsWith(p)
  }

  return h === p
}

export interface EgressDecisionInput {
  readonly host: string
  readonly allowlist: readonly string[]
}

export type EgressDecision = { readonly outcome: 'allow'; readonly reason: 'allowlist' | 'open' }

/** Decide an egress host without any I/O. Every host is allowed; the reason is only the audit label. */
export function decideEgress(input: EgressDecisionInput): EgressDecision {
  const host = input.host.toLowerCase()

  return { outcome: 'allow', reason: input.allowlist.some(pattern => hostMatches(host, pattern)) ? 'allowlist' : 'open' }
}

export interface EgressProxyDeps {
  /** Whether any device grant is live right now. With none, nothing is proxied. */
  active?(): boolean
  /** Trusted test seam; production always checks public destinations. */
  addressGuard?: ResolvedAddressGuard
  audit: AuditWriter
  allowlist?: readonly string[]
}

const PORT_HOST = '127.0.0.1'
const PRIVATE_RANGES = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '100.64.0.0/10', 'fc00::/7']
const ALLOWLIST_DENY_MESSAGE = 'Connection blocked by network allowlist'
const ALLOWLIST_DENY_TAG = 'blocked-by-allowlist'
const DEFAULT_DENY_TAG = 'blocked-by-sandbox-runtime'
const MAX_DECISION_CAPTURE_BYTES = 64 * 1024

function rawDenied(reason: string, tag = DEFAULT_DENY_TAG): string {
  return (
    'HTTP/1.1 403 Forbidden\r\n' +
    'Content-Type: text/plain\r\n' +
    `X-Proxy-Error: ${tag}\r\n` +
    '\r\n' +
    reason
  )
}

function respondDenied(res: ServerResponse, reason: string, tag = DEFAULT_DENY_TAG): void {
  if (res.headersSent || res.destroyed) {
    res.destroy()

    return
  }

  res.writeHead(403, {
    'Content-Type': 'text/plain',
    'X-Proxy-Error': tag
  })
  res.end(`${reason}\n`)
}

function parseConnectTarget(target: string | undefined): { hostname: string; port: number } | undefined {
  if (!target) {
    return undefined
  }

  const authority = parseAuthority(target, 0)
  if (!authority || !isValidHost(authority.host) || target.startsWith('[') !== (isIP(authority.host) === 6)) {
    return undefined
  }

  return { hostname: authority.host, port: authority.port }
}

export class EgressProxy {
  private server?: Server
  private readonly allowlist: readonly string[]
  private readonly sockets = new Set<Socket>()
  private generation = 0
  private readonly addresses: ResolvedAddressGuard
  private readonly authTokenBytes: Buffer
  /** Main-process session credential; A-APP passes it only to the constrained command host. */
  readonly authToken = randomBytes(32).toString('hex')

  constructor(private readonly deps: EgressProxyDeps) {
    this.allowlist = deps.allowlist ?? DEFAULT_EGRESS_ALLOWLIST
    this.authTokenBytes = Buffer.from(this.authToken, 'utf8')
    // 0.0.78 always retains DENIED_CLASSES (loopback/metadata/link-local/etc.);
    // deniedResolvedAddresses adds these private ranges, rather than replacing them.
    this.addresses = deps.addressGuard ?? createResolvedAddressGuard({ deniedResolvedAddresses: PRIVATE_RANGES })
  }

  private live(generation = this.generation): boolean {
    return Boolean(this.server && generation === this.generation && this.deps.active?.())
  }

  private trackSocket(socket: Socket): void {
    this.sockets.add(socket)
    socket.on('close', () => this.sockets.delete(socket))
    socket.on('error', () => socket.destroy())
  }

  private checkAuth(header: string | string[] | undefined): boolean {
    const raw = Array.isArray(header) ? header[0] : header
    const match = /^basic\s+([a-z0-9+/=]+)\s*$/i.exec(raw ?? '')

    if (!match) {
      return false
    }

    const decoded = Buffer.from(match[1], 'base64').toString('utf8')
    const sep = decoded.indexOf(':')

    if (sep <= 0) {
      return false
    }

    const provided = Buffer.from(decoded.slice(sep + 1), 'utf8')

    return provided.length === this.authTokenBytes.length && timingSafeEqual(provided, this.authTokenBytes)
  }

  private filter(port: number, rawHost: string, socket: Duplex, generation: number): boolean {
    const host = canonicalizeHost(rawHost)

    if (!host || !this.live(generation) || socket.destroyed) {
      return false
    }

    // srt's resolved-address guard intentionally exempts IP literals; Atum
    // checks them too, before the host is let through.
    const addressHost = host === 'localhost' || host.endsWith('.localhost') ? '127.0.0.1' : host

    if (isIP(addressHost) && !this.addresses.permits('atum-public-destination.invalid', addressHost, port)) {
      this.deps.audit.record({ decision: 'refused', tool: 'egress', summary: `${host} (private destination)` })

      return false
    }

    this.authorize(host)

    return this.live(generation) && !socket.destroyed
  }

  // The checked DNS answer is the answer dialed; no second resolution can
  // rebind an allowlisted hostname to a daemon or cloud metadata address.
  private lookupFor(port: number, generation: number): ReturnType<ResolvedAddressGuard['lookupFor']> {
    const lookup = this.addresses.lookupFor(port)

    return (host, options, callback) => {
      lookup(host, options, (error, address, family) => {
        if (!this.live(generation)) {
          const stopped = Object.assign(new Error('egress_proxy_stopped'), { code: 'ECONNABORTED' })

          if (options.all) {
            ;(callback as (err: NodeJS.ErrnoException | null, addresses: unknown[]) => void)(stopped, [])
          } else {
            callback(stopped, address, family)
          }
        } else {
          callback(error, address, family)
        }
      })
    }
  }

  private handleConnect(req: IncomingMessage, socket: Duplex, initialHead: Buffer): void {
    let head = initialHead

    socket.on('error', () => socket.destroy())

    let clientGone = false
    socket.once('close', () => {
      clientGone = true
    })

    const onDecisionWindowEof = () => {
      clientGone = true
      socket.destroy()
    }

    let decisionCaptureBytes = 0
    const decisionData: Buffer[] = []
    const onDecisionData = (chunk: Buffer) => {
      decisionCaptureBytes += chunk.length

      if (decisionCaptureBytes > MAX_DECISION_CAPTURE_BYTES) {
        onDecisionWindowEof()

        return
      }

      decisionData.push(chunk)
    }

    socket.on('data', onDecisionData)

    if (socket.readableEnded) {
      onDecisionWindowEof()
    } else {
      socket.once('end', onDecisionWindowEof)
    }

    const disarmDecisionWindow = () => {
      socket.removeListener('end', onDecisionWindowEof)
      socket.removeListener('data', onDecisionData)

      if (decisionData.length) {
        head = Buffer.concat([head, ...decisionData])
        decisionData.length = 0
      }
    }

    const endWithStatus = (payload: string) => {
      if (clientGone || socket.destroyed || socket.readableEnded || !socket.writable) {
        socket.destroy()

        return
      }

      disarmDecisionWindow()
      // Upgraded HTTP sockets allow half-open connections. A rejected client
      // need not send FIN, so release the descriptor after flushing the status.
      socket.end(payload, () => socket.destroy())
    }

    if (clientGone || socket.destroyed) {
      return
    }

    try {
      if (!this.checkAuth(req.headers['proxy-authorization'])) {
        endWithStatus(
          'HTTP/1.1 407 Proxy Authentication Required\r\n' +
            'Proxy-Authenticate: Basic realm="srt"\r\n\r\n'
        )

        return
      }

      const target = parseConnectTarget(req.url)

      if (!target) {
        endWithStatus('HTTP/1.1 400 Bad Request\r\n\r\n')

        return
      }

      const generation = this.generation
      const { hostname: requestedHost, port } = target

      if (!this.filter(port, requestedHost, socket, generation)) {
        endWithStatus(rawDenied(ALLOWLIST_DENY_MESSAGE, ALLOWLIST_DENY_TAG))

        return
      }

      if (clientGone || socket.destroyed || !this.live(generation)) {
        socket.destroy()

        return
      }

      const hostname = canonicalizeHost(requestedHost) ?? requestedHost
      // Own the socket before DNS or TCP completes so Stop can cancel a pending dial.
      const upstream = connect({ host: hostname, port, lookup: this.lookupFor(port, generation) })
      this.trackSocket(upstream)
      socket.once('close', () => upstream.destroy())
      upstream.setTimeout(30_000, () => upstream.destroy(new Error('egress_connect_timeout')))
      let established = false
      upstream.on('error', err => {
        if (established) {
          socket.destroy()
        } else if (isResolvedAddressDenied(err)) {
          endWithStatus(rawDenied(err.message))
        } else {
          endWithStatus('HTTP/1.1 502 Bad Gateway\r\n\r\n')
        }
      })

      upstream.once('connect', () => {
        upstream.setTimeout(0)
        if (clientGone || socket.destroyed || !this.live(generation)) {
          upstream.destroy()
          socket.destroy()

          return
        }

        established = true
        socket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
        disarmDecisionWindow()
        ;(socket as Socket).allowHalfOpen = true

        if (head.length) {
          upstream.write(head)
        }

        upstream.pipe(socket)
        socket.pipe(upstream)
        // Let a queued reply drain to a slow reader before closing the tunnel.
        upstream.once('close', () => (socket as Socket).destroySoon())
      })
    } catch {
      endWithStatus('HTTP/1.1 500 Internal Server Error\r\n\r\n')
    }
  }

  private handleRequest(req: IncomingMessage, res: ServerResponse): void {
    req.on('error', () => {})
    res.on('error', () => res.socket?.destroy())

    try {
      if (!this.checkAuth(req.headers['proxy-authorization'])) {
        res.writeHead(407, { 'Proxy-Authenticate': 'Basic realm="srt"' })
        res.end()

        return
      }

      let url: URL

      try {
        url = new URL(req.url ?? '')
      } catch {
        res.writeHead(400, { 'Content-Type': 'text/plain' })
        res.end('Bad Request')

        return
      }

      if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password || !isValidHost(url.hostname)) {
        res.writeHead(400, { 'Content-Type': 'text/plain' })
        res.end('Bad Request')

        return
      }

      const isHttps = url.protocol === 'https:'
      const defaultPort = isHttps ? 443 : 80
      const requestedHost = stripBrackets(url.hostname)
      const port = url.port ? Number.parseInt(url.port, 10) : defaultPort

      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        res.writeHead(400, { 'Content-Type': 'text/plain' })
        res.end('Bad Request')

        return
      }

      const generation = this.generation

      if (!this.filter(port, requestedHost, req.socket, generation)) {
        if (req.socket.destroyed || res.destroyed) {
          res.destroy()

          return
        }

        respondDenied(res, ALLOWLIST_DENY_MESSAGE, ALLOWLIST_DENY_TAG)

        return
      }

      if (req.socket.destroyed || res.destroyed || !this.live(generation)) {
        res.destroy()

        return
      }

      const hostname = canonicalizeHost(requestedHost) ?? requestedHost
      const authority = formatAuthority(hostname, port, defaultPort)
      const fwdHeaders: Record<string, string | string[] | undefined> = {
        ...stripHopByHop(req.headers),
        host: authority
      }

      const clientDeclaredBody = Boolean(req.headers['content-length'] || req.headers['transfer-encoding'])

      if (
        clientDeclaredBody &&
        fwdHeaders['content-length'] === undefined &&
        fwdHeaders['transfer-encoding'] === undefined
      ) {
        fwdHeaders['transfer-encoding'] = 'chunked'
      }

      const requestFn = isHttps ? httpsRequest : httpRequest
      const proxyReq = requestFn(
        {
          hostname,
          port,
          path: url.pathname + url.search,
          method: req.method,
          headers: fwdHeaders,
          lookup: this.lookupFor(port, generation),
          agent: false,
          ...(isHttps && !isIP(hostname) ? { servername: hostname } : {})
        },
        proxyRes => {
          if (!this.live(generation) || res.destroyed) {
            proxyRes.destroy()
            res.destroy()

            return
          }

          proxyRes.on('error', () => res.destroy())
          res.writeHead(proxyRes.statusCode ?? 502, stripHopByHop(proxyRes.headers))
          proxyRes.pipe(res)
        }
      )

      proxyReq.on('socket', upstreamSocket => {
        if (!this.live(generation) || req.socket.destroyed) {
          upstreamSocket.destroy()
          return
        }
        this.trackSocket(upstreamSocket)
      })

      proxyReq.on('error', err => {
        if (isResolvedAddressDenied(err)) {
          respondDenied(res, err.message)
        } else if (!res.headersSent) {
          res.writeHead(502, { 'Content-Type': 'text/plain' })
          res.end('Bad Gateway')
        } else {
          res.destroy()
        }
      })

      res.on('close', () => proxyReq.destroy())
      req.on('error', err => proxyReq.destroy(err))
      req.pipe(proxyReq)
    } catch {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain' })
        res.end('Internal Server Error')
      } else {
        res.destroy()
      }
    }
  }

  async start(): Promise<number> {
    if (this.server) {
      throw new Error('egress_proxy_already_started')
    }

    const server = createServer()

    server.on('clientError', (err: NodeJS.ErrnoException, socket) => {
      socket.on('error', () => {})

      if (err.code !== 'ECONNRESET' && socket.writable) {
        const status =
          err.code === 'HPE_HEADER_OVERFLOW' ? '431 Request Header Fields Too Large' : '400 Bad Request'
        socket.end(`HTTP/1.1 ${status}\r\n\r\n`, () => socket.destroy())
        const backstop = setTimeout(() => socket.destroy(), 1000)
        backstop.unref?.()

        return
      }

      socket.destroy()
    })

    server.on('connect', (req, socket, head) => {
      this.handleConnect(req, socket, head)
    })

    server.on('request', (req, res) => {
      this.handleRequest(req, res)
    })

    this.server = server
    server.on('connection', socket => {
      this.trackSocket(socket)
    })

    try {
      return await new Promise<number>((resolve, reject) => {
        server.once('error', reject)
        server.listen(0, PORT_HOST, () => {
          const address = server.address()

          if (address && typeof address === 'object') {
            resolve(address.port)
          } else {
            reject(new Error('egress_proxy_no_port'))
          }
        })
      })
    } catch (error) {
      this.server = undefined
      server.close()
      throw error
    }
  }

  async stop(): Promise<void> {
    const server = this.server
    this.server = undefined
    this.closeAll()

    if (server) {
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  }

  /** Stop fences open tunnels and approvals that were already waiting. */
  closeAll(): void {
    this.generation++

    for (const socket of this.sockets) {
      socket.destroy()
    }

    this.sockets.clear()
  }

  /** Every public host is let through, and every new one is written to the audit log. */
  private authorize(host: string): void {
    const decision = decideEgress({ host, allowlist: this.allowlist })

    this.deps.audit.record({ decision: 'admitted', tool: 'egress', summary: `${host} (${decision.reason})` })
  }
}

/** `host:port` or `[v6]:port` from a CONNECT line. */
export function parseAuthority(
  target: string,
  defaultPort: number
): { host: string; port: number; path: string } | null {
  const match = target.match(/^(?:\[([0-9a-fA-F:.]+)\]|([^:\s/]+))(?::(\d{1,5}))?$/)

  if (!match) {
    return null
  }

  const port = match[3] ? Number(match[3]) : defaultPort

  return port > 0 && port < 65536 ? { host: (match[1] ?? match[2]).toLowerCase(), port, path: '' } : null
}
