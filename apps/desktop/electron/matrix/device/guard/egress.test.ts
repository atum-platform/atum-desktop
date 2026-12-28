import { createServer as createHttpServer, request as httpRequest } from 'node:http'
import { type AddressInfo, connect, createServer, type Socket } from 'node:net'

import { createResolvedAddressGuard } from '@anthropic-ai/sandbox-runtime/dist/sandbox/resolved-address-guard.js'
import { describe, expect, it, vi } from 'vitest'

import { nullAuditWriter } from '../audit'

import { EgressProxy } from './egress'

async function proxyHttp(
  proxyPort: number,
  token: string | null,
  targetUrl: string,
  options: { method?: string; headers?: Record<string, string>; body?: string } = {}
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const headers: Record<string, string> = {
      ...(options.headers ?? {}),
      ...(token === null ? {} : { 'Proxy-Authorization': `Basic ${Buffer.from(`srt:${token}`).toString('base64')}` })
    }

    const req = httpRequest(
      {
        host: '127.0.0.1',
        port: proxyPort,
        method: options.method ?? 'GET',
        path: targetUrl,
        headers,
        agent: false
      },
      res => {
        const chunks: Buffer[] = []
        res.on('data', chunk => chunks.push(chunk as Buffer))
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') }))
      }
    )

    req.setTimeout(3000, () => req.destroy(new Error('proxy_http_test_timeout')))
    req.on('error', reject)

    if (options.body !== undefined) {
      req.write(options.body)
    }

    req.end()
  })
}

async function request(port: number, token: string | null, target: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1', () => {
      const auth =
        token === null ? '' : `Proxy-Authorization: Basic ${Buffer.from(`srt:${token}`).toString('base64')}\r\n`

      socket.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\n${auth}\r\n`)
    })

    let output = ''
    socket.setTimeout(3000, () => socket.destroy(new Error('proxy_test_timeout')))
    socket.on('error', reject)
    socket.on('data', bytes => {
      output += bytes.toString()

      if (output.includes('\r\n\r\n')) {
        socket.destroy()
        resolve(output.split('\r\n')[0])
      }
    })
    socket.on('close', () => resolve(output))
  })
}

describe('authenticated device proxy boundaries', () => {
  it('refuses absent and wrong credentials before anything is audited', async () => {
    const record = vi.fn()
    const proxy = new EgressProxy({ active: () => true, audit: { ...nullAuditWriter, record } })
    const port = await proxy.start()

    try {
      expect(await request(port, null, 'github.com:443')).toContain('407')
      expect(await request(port, 'wrong', 'github.com:443')).toContain('407')
      expect(record).not.toHaveBeenCalled()
    } finally {
      await proxy.stop()
    }
  })

  it.each([
    '127.0.0.1',
    '127.1',
    '0x7f000001',
    '2130706433',
    '0177.0.0.1',
    '0.0.0.0',
    '[::1]',
    '[::ffff:127.0.0.1]',
    'localhost',
    '169.254.169.254',
    '192.168.1.1'
  ])('refuses private/daemon destination %s even though every public host is open', async host => {
    const proxy = new EgressProxy({ active: () => true, audit: nullAuditWriter, allowlist: [host] })
    const port = await proxy.start()

    try {
      expect(await request(port, proxy.authToken, `${host}:443`)).toContain('403')
    } finally {
      await proxy.stop()
    }
  })

  it('blocks an allowlisted name resolving to a daemon with a single checked resolution', async () => {
    const resolve = vi.fn((_host, _options, callback) => callback(null, [{ address: '127.0.0.1', family: 4 }]))

    const proxy = new EgressProxy({
      active: () => true,
      audit: nullAuditWriter,
      addressGuard: createResolvedAddressGuard({ resolve })
    })

    const port = await proxy.start()

    try {
      expect(await request(port, proxy.authToken, 'github.com:443')).toContain('403')
      expect(resolve).toHaveBeenCalledTimes(1)
    } finally {
      await proxy.stop()
    }
  })

  it('does not serve without an active-grant provider', async () => {
    const proxy = new EgressProxy({ audit: nullAuditWriter })

    const port = await proxy.start()

    try {
      expect(await request(port, proxy.authToken, 'github.com:443')).toContain('403')
    } finally {
      await proxy.stop()
    }
  })

  it('rejects userinfo before authorization or resolution', async () => {
    const record = vi.fn()
    const proxy = new EgressProxy({ active: () => true, audit: { ...nullAuditWriter, record } })
    const port = await proxy.start()

    try {
      expect(await request(port, proxy.authToken, 'user@localhost:443')).toContain('400')
      expect((await proxyHttp(port, proxy.authToken, 'http://user@localhost/')).status).toBe(400)
      expect(record).not.toHaveBeenCalled()
    } finally {
      await proxy.stop()
    }
  })

  it('owns a pending CONNECT dial and fences its DNS result across Stop and regrant', async () => {
    let release!: () => void
    let started!: () => void
    const resolving = new Promise<void>(resolve => { started = resolve })
    const proxy = new EgressProxy({
      active: () => true,
      audit: nullAuditWriter,
      addressGuard: createResolvedAddressGuard({
        allowedDomains: ['127.0.0.1'],
        resolve: (_host, _options, callback) => {
          release = () => callback(null, [{ address: '127.0.0.1', family: 4 }])
          started()
        }
      })
    })
    const port = await proxy.start()

    try {
      const result = request(port, proxy.authToken, 'pending.invalid:443')
      await resolving
      const sockets = [...proxy['sockets']]
      expect(sockets).toHaveLength(2)
      proxy.closeAll()
      expect(sockets.every(socket => socket.destroyed)).toBe(true)
      release()
      expect(await result).not.toContain('200')
    } finally {
      await proxy.stop()
    }
  })

  it('delivers the full reply after a CONNECT client half-closes its request', async () => {
    const body = Buffer.alloc(256 * 1024, 97)
    const upstream = createServer({ allowHalfOpen: true }, socket => {
      socket.on('error', () => socket.destroy())
      socket.resume()
      socket.once('end', () => socket.end(body))
    })
    await new Promise<void>(resolve => upstream.listen(0, '127.0.0.1', resolve))
    const proxy = new EgressProxy({
      active: () => true, audit: nullAuditWriter,
      addressGuard: createResolvedAddressGuard({ allowedDomains: ['127.0.0.1'] })
    })
    const client = connect(await proxy.start(), '127.0.0.1')

    try {
      const target = `127.0.0.1:${(upstream.address() as AddressInfo).port}`
      const auth = Buffer.from(`srt:${proxy.authToken}`).toString('base64')
      client.write(`CONNECT ${target} HTTP/1.1\r\nHost: ${target}\r\nProxy-Authorization: Basic ${auth}\r\n\r\n`)
      const chunks: Buffer[] = []
      for await (const chunk of client) {
        chunks.push(chunk)
        if (!client.writableEnded && Buffer.concat(chunks).includes('\r\n\r\n')) { client.end('request') }
      }
      expect(Buffer.concat(chunks).equals(Buffer.concat([Buffer.from('HTTP/1.1 200 Connection Established\r\n\r\n'), body]))).toBe(true)
    } finally {
      client.destroy()
      await proxy.stop()
      await new Promise<void>(resolve => upstream.close(() => resolve()))
    }
  })

  it('Stop closes both the client and an established CONNECT upstream', async () => {
    let upstreamSocket: Socket | undefined
    let closed!: () => void

    const upstreamClosed = new Promise<void>(resolve => {
      closed = resolve
    })

    const upstream = createServer(socket => {
      upstreamSocket = socket
      socket.on('error', () => {})
      socket.on('close', closed)
    })

    await new Promise<void>(resolve => upstream.listen(0, '127.0.0.1', resolve))
    const upstreamPort = (upstream.address() as AddressInfo).port

    const proxy = new EgressProxy({
      active: () => true,
      audit: nullAuditWriter,
      allowlist: ['127.0.0.1'],
      addressGuard: createResolvedAddressGuard({ allowedDomains: ['127.0.0.1'] })
    })

    const port = await proxy.start()
    const client = connect(port, '127.0.0.1')
    client.on('error', () => {})

    try {
      const established = new Promise<string>(resolve => client.once('data', bytes => resolve(bytes.toString())))
      const auth = Buffer.from(`srt:${proxy.authToken}`).toString('base64')
      client.write(`CONNECT 127.0.0.1:${upstreamPort} HTTP/1.1\r\nProxy-Authorization: Basic ${auth}\r\n\r\n`)
      expect(await established).toContain('200')
      proxy.closeAll()
      await upstreamClosed
      expect(upstreamSocket?.destroyed).toBe(true)
    } finally {
      client.destroy()
      upstreamSocket?.destroy()
      await proxy.stop()
      await new Promise<void>(resolve => upstream.close(() => resolve()))
    }
  })

  it('Stop fences open tunnels and later grants can connect again', async () => {
    const upstream = createServer(socket => {
      socket.on('error', () => {})
      socket.end('pong')
    })

    await new Promise<void>(resolve => upstream.listen(0, '127.0.0.1', resolve))
    const upstreamPort = (upstream.address() as AddressInfo).port
    let live = true

    const proxy = new EgressProxy({
      active: () => live,
      audit: nullAuditWriter,
      allowlist: ['127.0.0.1'],
      addressGuard: createResolvedAddressGuard({ allowedDomains: ['127.0.0.1'] })
    })

    const port = await proxy.start()

    try {
      live = false
      proxy.closeAll()
      expect(await request(port, proxy.authToken, `127.0.0.1:${upstreamPort}`)).not.toContain('200')
      live = true
      expect(await request(port, proxy.authToken, `127.0.0.1:${upstreamPort}`)).toContain('200')
    } finally {
      await proxy.stop()
      await new Promise<void>(resolve => upstream.close(() => resolve()))
    }
  })

  it('forwards pipelined CONNECT head bytes after 200 Connection Established', async () => {
    let received!: (text: string) => void
    const gotPayload = new Promise<string>(resolve => {
      received = resolve
    })

    const upstream = createServer(socket => {
      socket.on('error', () => {})
      socket.once('data', chunk => {
        received(chunk.toString('utf8'))
        socket.end('echo-ok')
      })
    })

    await new Promise<void>(resolve => upstream.listen(0, '127.0.0.1', resolve))
    const upstreamPort = (upstream.address() as AddressInfo).port

    const proxy = new EgressProxy({
      active: () => true,
      audit: nullAuditWriter,
      allowlist: ['127.0.0.1'],
      addressGuard: createResolvedAddressGuard({ allowedDomains: ['127.0.0.1'] })
    })

    const port = await proxy.start()
    const client = connect(port, '127.0.0.1')

    try {
      const auth = Buffer.from(`srt:${proxy.authToken}`).toString('base64')
      const reply = new Promise<string>((resolve, reject) => {
        let out = ''
        client.on('error', reject)
        client.on('data', chunk => {
          out += chunk.toString('utf8')

          if (out.includes('echo-ok')) {
            resolve(out)
          }
        })
      })

      client.write(
        `CONNECT 127.0.0.1:${upstreamPort} HTTP/1.1\r\n` +
          `Host: 127.0.0.1:${upstreamPort}\r\n` +
          `Proxy-Authorization: Basic ${auth}\r\n\r\n` +
          'pipelined-hello'
      )

      expect(await gotPayload).toBe('pipelined-hello')
      const text = await reply
      expect(text).toContain('200 Connection Established')
      expect(text).toContain('echo-ok')
    } finally {
      client.destroy()
      await proxy.stop()
      await new Promise<void>(resolve => upstream.close(() => resolve()))
    }
  })

  it('proxies plain HTTP requests, strips hop-by-hop headers, and rejects unauthenticated or private targets', async () => {
    let seenHeaders: Record<string, string | string[] | undefined> = {}
    let seenBody = ''

    const upstream = createHttpServer((req, res) => {
      seenHeaders = { ...req.headers }
      const chunks: Buffer[] = []
      req.on('data', chunk => chunks.push(chunk as Buffer))
      req.on('end', () => {
        seenBody = Buffer.concat(chunks).toString('utf8')
        res.writeHead(200, { 'Content-Type': 'text/plain', Connection: 'X-Drop-Res', 'X-Drop-Res': 'secret' })
        res.end(`ok:${req.url}`)
      })
    })

    await new Promise<void>(resolve => upstream.listen(0, '127.0.0.1', resolve))
    const upstreamPort = (upstream.address() as AddressInfo).port
    const record = vi.fn()

    const proxy = new EgressProxy({
      active: () => true,
      audit: { ...nullAuditWriter, record },
      allowlist: ['127.0.0.1'],
      addressGuard: createResolvedAddressGuard({ allowedDomains: ['127.0.0.1'] })
    })

    const port = await proxy.start()

    try {
      const noAuth = await proxyHttp(port, null, `http://127.0.0.1:${upstreamPort}/hello`)
      expect(noAuth.status).toBe(407)
      expect(record).not.toHaveBeenCalled()

      const wrongAuth = await proxyHttp(port, 'wrong-token', `http://127.0.0.1:${upstreamPort}/hello`)
      expect(wrongAuth.status).toBe(407)
      expect(record).not.toHaveBeenCalled()

      const ok = await proxyHttp(port, proxy.authToken, `http://127.0.0.1:${upstreamPort}/items?a=1`, {
        method: 'POST',
        headers: {
          Connection: 'X-Custom-Hop',
          'X-Custom-Hop': 'drop-me',
          'X-Keep': 'yes',
          'Content-Length': '11'
        },
        body: 'hello world'
      })

      expect(ok.status).toBe(200)
      expect(ok.body).toBe('ok:/items?a=1')
      expect(seenBody).toBe('hello world')
      expect(seenHeaders['x-keep']).toBe('yes')
      expect(seenHeaders['proxy-authorization']).toBeUndefined()
      expect(seenHeaders['x-custom-hop']).toBeUndefined()
      expect(seenHeaders.host).toBe(`127.0.0.1:${upstreamPort}`)
    } finally {
      await proxy.stop()
      await new Promise<void>(resolve => upstream.close(() => resolve()))
    }
  })

  it('blocks plain HTTP DNS rebinding to private/loopback/metadata addresses via lookupFor', async () => {
    const resolve = vi.fn((_host, _options, callback) => callback(null, [{ address: '169.254.169.254', family: 4 }]))

    const proxy = new EgressProxy({
      active: () => true,
      audit: nullAuditWriter,
      addressGuard: createResolvedAddressGuard({ resolve })
    })

    const port = await proxy.start()

    try {
      const res = await proxyHttp(port, proxy.authToken, 'http://github.com/latest/meta-data/')
      expect(res.status).toBe(403)
      expect(resolve).toHaveBeenCalledTimes(1)
    } finally {
      await proxy.stop()
    }
  })

  it('blocks plain HTTP IP-literal private and metadata destinations before dialing', async () => {
    const proxy = new EgressProxy({ active: () => true, audit: nullAuditWriter })
    const port = await proxy.start()

    try {
      expect((await proxyHttp(port, proxy.authToken, 'http://169.254.169.254/latest/meta-data/')).status).toBe(403)
      expect((await proxyHttp(port, proxy.authToken, 'http://127.0.0.1:8080/')).status).toBe(403)
      expect((await proxyHttp(port, proxy.authToken, 'http://10.0.0.1/')).status).toBe(403)
    } finally {
      await proxy.stop()
    }
  })

  it('answers malformed HTTP with 400 Bad Request via clientError without crashing', async () => {
    const proxy = new EgressProxy({ active: () => true, audit: nullAuditWriter })
    const port = await proxy.start()

    try {
      const response = await new Promise<string>((resolve, reject) => {
        const socket = connect(port, '127.0.0.1', () => {
          socket.write('NOT A VALID HTTP REQUEST\r\n\r\n')
        })

        let data = ''
        socket.on('data', chunk => {
          data += chunk.toString('utf8')
        })
        socket.on('error', reject)
        socket.on('close', () => resolve(data))
      })

      expect(response).toContain('400 Bad Request')
    } finally {
      await proxy.stop()
    }
  })
})
