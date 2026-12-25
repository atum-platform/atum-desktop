/**
 * Headless fallback `0600` Aqua Unix domain socket server (`~/.atum/apple-pim.sock`)
 * for `atum.apple-mac/1`.
 *
 * Security invariants:
 * - Directory created `0700`, socket file `0600`.
 * - Every connecting client's peer UID is verified against the logged-in macOS user UID
 *   via kernel `getpeereid` (`LOCAL_PEERCRED`, zero shell execution). Fail closed on any
 *   verification failure or UID mismatch!
 * - Bounded NDJSON message framing (`request_max_bytes = 40,960`).
 */
import { spawn } from 'node:child_process'
import { chmodSync, closeSync, constants, fchmodSync, fstatSync, lstatSync, mkdirSync, openSync, unlinkSync } from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'

import { APPLE_MAC_PARAMS } from './contract'
import type { AppleMacBridge } from './gate'
import { parseStrictAppleMacJson } from './validator'

export type PeerUidVerifier = (socket: net.Socket) => Promise<number | null>

/**
 * Verifies a connected Unix domain socket's peer UID using Darwin `getpeereid(3, ...)`
 * via `atum-apple-bridge --check-peer-uid` (zero shell execution, fails closed).
 */
export function createNativePeerUidVerifier(resolveBinary: () => string | null): PeerUidVerifier {
  return socket =>
    new Promise(resolve => {
      const fd = (socket as unknown as { _handle?: { fd?: number } })._handle?.fd
      const binary = resolveBinary()

      if (typeof fd !== 'number' || !Number.isInteger(fd) || fd < 0 || !binary) {
        resolve(null)

        return
      }

      const child = spawn(binary, ['--check-peer-uid'], {
        stdio: ['ignore', 'pipe', 'ignore', fd],
        windowsHide: true
      })

      const chunks: Buffer[] = []
      let settled = false

      const finish = (uid: number | null) => {
        if (settled) {
          return
        }

        settled = true
        clearTimeout(timer)
        resolve(uid)
      }

      const timer = setTimeout(() => {
        try {
          child.kill('SIGKILL')
        } catch {
          // Already exited.
        }

        finish(null)
      }, 2_000)

      timer.unref?.()

      child.stdout?.on('data', (chunk: Buffer) => {
        if (chunks.reduce((sum, buf) => sum + buf.byteLength, 0) + chunk.byteLength <= 1_024) {
          chunks.push(chunk)
        }
      })

      child.once('error', () => finish(null))
      child.once('close', code => {
        if (code !== 0) {
          finish(null)

          return
        }

        try {
          const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8').trim()) as {
            ok?: unknown
            uid?: unknown
          }

          if (parsed.ok === true && typeof parsed.uid === 'number' && Number.isInteger(parsed.uid) && parsed.uid >= 0) {
            finish(parsed.uid)

            return
          }
        } catch {
          // Fail closed.
        }

        finish(null)
      })
    })
}

export interface AppleMacSocketServerOptions {
  readonly bridge: AppleMacBridge
  readonly socketPath?: string
  readonly expectedUid?: number
  readonly verifyPeerUid: PeerUidVerifier
  readonly maxConcurrentClients?: number
}

export function defaultApplePimSocketPath(home = os.homedir()): string {
  return path.join(home, '.atum', 'apple-pim.sock')
}

export class AppleMacSocketServer {
  private readonly socketPath: string
  private readonly expectedUid: number | undefined
  private readonly maxConcurrentClients: number
  private server: net.Server | null = null
  private boundSocket: { dev: number; ino: number } | null = null
  private readonly clients = new Set<net.Socket>()

  constructor(private readonly options: AppleMacSocketServerOptions) {
    this.socketPath = options.socketPath ?? defaultApplePimSocketPath()
    this.expectedUid = options.expectedUid ?? process.getuid?.()
    this.maxConcurrentClients = options.maxConcurrentClients ?? 16
  }

  path(): string {
    return this.socketPath
  }

  async start(): Promise<void> {
    if (this.server) {
      return
    }

    const dir = path.dirname(this.socketPath)
    mkdirSync(dir, { recursive: true, mode: 0o700 })

    const fd = openSync(dir, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW)

    try {
      if (fstatSync(fd).uid !== process.getuid?.()) {throw new Error('apple_pim_directory_owner')}
      fchmodSync(fd, 0o700)
    } finally {
      closeSync(fd)
    }

    const stat = lstatSync(this.socketPath, { throwIfNoEntry: false })

    if (stat) {
      if (!stat.isSocket() || stat.uid !== process.getuid?.()) {
        throw new Error('apple_pim_socket_path_not_socket')
      }

      // Only remove a stale socket. A second instance must not steal a live listener.
      const stale = await new Promise<boolean>(resolve => {
        let done = false
        const settle = (value: boolean) => {
          if (done) {return}
          done = true
          probe.destroy()
          resolve(value)
        }
        const probe = net.createConnection(this.socketPath)
        probe.setTimeout(1_000, () => settle(false))
        probe.once('connect', () => settle(false))
        probe.once('error', err => settle((err as NodeJS.ErrnoException).code === 'ECONNREFUSED'))
      })
      const current = lstatSync(this.socketPath, { throwIfNoEntry: false })

      if (current) {
        if (!stale || !current.isSocket() || current.dev !== stat.dev || current.ino !== stat.ino) {
          throw new Error('apple_pim_socket_busy')
        }

        try {
          unlinkSync(this.socketPath)
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
            throw error
          }
        }
      }
    }

    const server = net.createServer(socket => {
      socket.on('error', () => socket.destroy())
      void this.handleConnection(socket).catch(() => socket.destroy())
    })

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(this.socketPath, () => {
        server.off('error', reject)

        try {
          const bound = lstatSync(this.socketPath)

          if (!bound.isSocket() || bound.uid !== process.getuid?.()) {throw new Error('apple_pim_socket_owner')}
          chmodSync(this.socketPath, 0o600)
          const verified = lstatSync(this.socketPath)
          if ((verified.mode & 0o777) !== 0o600) {throw new Error('apple_pim_socket_mode')}
          this.boundSocket = { dev: verified.dev, ino: verified.ino }
        } catch (error) {
          server.close()
          reject(error)

          return
        }

        resolve()
      })
    })

    this.server = server
  }

  async stop(): Promise<void> {
    const server = this.server
    this.server = null

    for (const client of [...this.clients]) {
      try {
        client.destroy()
      } catch {
        // Already closed.
      }
    }

    this.clients.clear()

    if (server) {
      await new Promise<void>(resolve => {
        server.close(() => resolve())
      })
    }

    const bound = this.boundSocket
    this.boundSocket = null

    if (bound) {
      try {
        const current = lstatSync(this.socketPath, { throwIfNoEntry: false })

        if (current?.isSocket() && current.dev === bound.dev && current.ino === bound.ino) {
          unlinkSync(this.socketPath)
        }
      } catch {
        // Best-effort cleanup; ignore ENOENT or race with a replacement listener.
      }
    }
  }

  private async handleConnection(socket: net.Socket): Promise<void> {
    if (this.clients.size >= this.maxConcurrentClients) {
      socket.destroy()

      return
    }

    // Pause data until peer UID is verified (fail closed!).
    socket.pause()
    this.clients.add(socket)
    socket.once('close', () => {
      this.clients.delete(socket)
    })

    let peerUid: number | null = null

    try {
      peerUid = await this.options.verifyPeerUid(socket)
    } catch {
      peerUid = null
    }

    if (
      socket.destroyed ||
      peerUid === null ||
      this.expectedUid === undefined ||
      peerUid !== this.expectedUid
    ) {
      // Emit unauthenticated drop via gate and immediately tear down.
      await this.options.bridge.handleRequest('{}', {
        channelAuthenticated: false,
        transport: 'aqua_socket'
      })
      socket.destroy()

      return
    }

    let buffered = Buffer.alloc(0)

    const writeJson = (value: unknown) => {
      if (!socket.destroyed && socket.writable) {
        socket.write(`${JSON.stringify(value)}\n`, 'utf8')
      }
    }

    const processLine = async (lineBuf: Buffer) => {
      if (!lineBuf.length) {return}

      let parsed: unknown

      try {
        parsed = parseStrictAppleMacJson(lineBuf)
      } catch {
        socket.destroy()

        return
      }

      if (parsed && typeof parsed === 'object' && !('op' in parsed) && 'id' in parsed) {
        this.options.bridge.handleCancel(parsed, {
          channelAuthenticated: true,
          transport: 'aqua_socket'
        })

        return
      }

      const response = await this.options.bridge.handleRequest(parsed, {
        channelAuthenticated: true,
        transport: 'aqua_socket',
        onProgress: progress => writeJson(progress)
      })

      if (response) {
        writeJson(response)
      }
    }

    socket.on('data', (chunk: Buffer) => {
      buffered = Buffer.concat([buffered, chunk])

      for (;;) {
        const newline = buffered.indexOf(0x0a)

        if ((newline < 0 ? buffered.byteLength : newline) > APPLE_MAC_PARAMS.request_max_bytes) {
          socket.destroy()

          return
        }

        if (newline < 0) {break}

        const line = buffered.subarray(0, newline)
        buffered = buffered.subarray(newline + 1)
        void processLine(line).catch(() => socket.destroy())
        if (socket.destroyed) {break}
      }
    })

    socket.resume()
  }
}
