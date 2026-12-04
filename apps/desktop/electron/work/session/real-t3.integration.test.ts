import { type ChildProcess, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

import { afterEach, describe, expect, it } from 'vitest'

import type { WorkIncarnation } from '../sidecar/process'
import { issueT3McpSession } from '../sidecar/t3-mcp-session'
import { pickWorkSubscription, projectPlanLabels } from '../surface/plan-capabilities'
import { readCurrentWorkProviders } from '../surface/provider-config'

import { workSessionPaths } from './paths'
import { resetAuth } from './reset'
import { createPairingGrantLookup, createT3AuthCli } from './t3-auth'

/**
 * Runs the pinned, real `t3` standalone binary against throwaway homes. It is
 * skipped unless ATUM_WORK_T3_BIN names that binary, because the binary is a
 * 166 MB build artifact: `ATUM_WORK_T3_BIN=<resources>/work-runtime/t3`.
 * Nothing leaves loopback, and no Atum home or credential is involved.
 */
const T3 = process.env.ATUM_WORK_T3_BIN
const dirs: string[] = []
const servers: { child: ChildProcess; exited: Promise<void> }[] = []

afterEach(async () => {
  await Promise.all(servers.splice(0).map(({ child, exited }) => {
    child.kill('SIGKILL')
    return exited
  }))

  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  }
})

async function freePort(): Promise<number> {
  return await new Promise(resolve => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number }
      server.close(() => resolve(port))
    })
  })
}

function environment(root: string) {
  return { HOME: join(root, 'os'), PATH: '/usr/bin:/bin', T3CODE_HOME: join(root, 'server'), T3CODE_TELEMETRY_ENABLED: 'false' }
}

async function startServer(root: string) {
  const port = await freePort()

  const child = spawn(T3!, ['--mode', 'web', '--no-browser', '--host', '127.0.0.1', '--port', String(port)], {
    env: environment(root),
    stdio: ['ignore', 'pipe', 'ignore']
  })

  const exited = new Promise<void>(resolve => child.once('close', () => resolve()))
  servers.push({ child, exited })
  const lines = createInterface({ input: child.stdout! })

  const url = await new Promise<string>((resolve, reject) => {
    const fail = (error: Error) => {
      clearTimeout(timer)
      reject(error)
    }
    const timer = setTimeout(() => fail(new Error('no pairing line')), 30_000)
    child.once('error', fail)
    child.once('exit', code => fail(new Error(`Work exited before pairing (status ${code ?? 'unknown'})`)))
    lines.on('line', line => {
      const match = /^\s*pairingUrl:\s*(\S+)\s*$/u.exec(line)

      if (match) {
        clearTimeout(timer)
        resolve(match[1])
      }
    })
  })

  child.stdout!.resume()

  return { child, exited, port, url, origin: `http://127.0.0.1:${port}` }
}

async function exchange(origin: string, credential: string) {
  const response = await fetch(`${origin}/api/auth/browser-session`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ credential })
  })

  return {
    status: response.status,
    cookie: response.headers.getSetCookie().map(cookie => cookie.split(';')[0]).find(cookie => cookie.startsWith('t3_session_'))
  }
}

async function authenticated(origin: string, cookie: string | undefined) {
  const response = await fetch(`${origin}/api/auth/session`, { headers: cookie ? { cookie } : {} })

  return ((await response.json()) as { authenticated?: boolean }).authenticated === true
}

async function waitUp(origin: string) {
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      await fetch(`${origin}/api/auth/session`)

      return
    } catch {
      await new Promise(resolve => setTimeout(resolve, 200))
    }
  }

  throw new Error('server never opened')
}

describe.skipIf(!T3)('against the real pinned t3 binary', () => {
  it('uses the paired owner session to approve an OAuth client through native Work', async () => {
    const root = mkdtempSync(join(tmpdir(), 'work-native-mcp-'))
    dirs.push(root)
    mkdirSync(join(root, 'os'), { recursive: true })
    const server = await startServer(root)
    await waitUp(server.origin)
    const grant = new URLSearchParams(new URL(server.url).hash.slice(1)).get('token')!
    const session = await exchange(server.origin, grant)
    expect(session.cookie).toBeTruthy()
    const input = { origin: server.origin, name: 'Atum Work', access: 'full-access' }

    await expect(issueT3McpSession({ ...input, ownerFetch: fetch })).rejects.toThrow('t3_pairing_code_unavailable')

    const issued = await issueT3McpSession({
      ...input,
      ownerFetch: (url, init) => fetch(url, { ...init, headers: { ...init?.headers, cookie: session.cookie! } })
    })
    const version = '2026-07-28'
    const discover = await fetch(`${server.origin}/mcp`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${issued.token}`, accept: 'application/json, text/event-stream',
        'content-type': 'application/json', 'mcp-method': 'server/discover', 'mcp-protocol-version': version
      },
      body: JSON.stringify({
        jsonrpc: '2.0', id: 1, method: 'server/discover',
        params: { _meta: { 'io.modelcontextprotocol/protocolVersion': version, 'io.modelcontextprotocol/clientCapabilities': {},
          'io.modelcontextprotocol/clientInfo': { name: 'Atum Work', version: '1.0.0' } } }
      })
    })
    expect((await discover.json()).result?.supportedVersions).toContain(version)
  }, 60_000)

  it('reads native provider status through the Desktop bridge on a fresh Work home', async () => {
    const root = mkdtempSync(join(tmpdir(), 'work-first-signup-'))
    dirs.push(root)
    mkdirSync(join(root, 'os'), { recursive: true })
    const server = await startServer(root)
    try {
      await waitUp(server.origin)
      const grant = new URLSearchParams(new URL(server.url).hash.slice(1)).get('token')!
      const session = await exchange(server.origin, grant)
      expect(session.status).toBe(200)
      expect(session.cookie).toBeTruthy()
      const account = { key: 'fixture', generation: 1 }
      const running: WorkIncarnation = {
        id: 'fixture', accountKey: account.key, generation: account.generation, origin: server.origin,
        home: root, pid: server.child.pid!, exited: server.exited, takePairingUrl: () => undefined
      }
      let current: WorkIncarnation | undefined = running
      let tickets = 0
      const owner = {
        fetch: (input: string, init: RequestInit) => {
          tickets++
          return fetch(input, { ...init, headers: { cookie: session.cookie! } })
        }
      }
      const read = () => readCurrentWorkProviders(account, () => current, owner)
      const results = await Promise.all(Array.from({ length: 10 }, read))
      const providers = results[0]
      expect(tickets).toBe(1)
      expect(results.every(value => value === providers)).toBe(true)
      const superseded = read()
      current = undefined
      expect(await superseded).toBeUndefined()
      expect(tickets).toBe(2)
      expect(Array.isArray(providers)).toBe(true)
      if (!Array.isArray(providers)) {throw new Error('Work provider inventory unavailable')}
      expect(providers.map(provider => provider.instanceId)).toContain('codex')
      expect(Object.values(projectPlanLabels(providers)).some(row => row.state === 'ready')).toBe(false)
      expect(pickWorkSubscription(providers)).toBeUndefined()
    } finally {
      server.child.kill('SIGTERM')
      await server.exited
    }
  }, 60_000)

  it('finds the hidden startup grant by its token, revokes it while the server runs, and resets a stopped home', async () => {
    const root = mkdtempSync(join(tmpdir(), 'work-real-t3-'))
    dirs.push(root)
    mkdirSync(join(root, 'os'), { recursive: true })
    const paths = workSessionPaths({ root })
    // This test's home IS the t3 home (no `work/` nesting): point the paths there.
    const home = join(root, 'server')
    const real = { ...paths, home, userdata: join(home, 'userdata'), database: join(home, 'userdata', 'statev2.sqlite'), signingKey: join(home, 'userdata', 'secrets', 'server-signing-key.bin') }
    const cli = createT3AuthCli({ executable: T3!, home, environment: environment(root) })
    const grants = createPairingGrantLookup(real.database)

    const first = await startServer(root)
    await waitUp(first.origin)
    const token = /#token=(.+)$/u.exec(first.url)![1]

    // T3 does not list a startup grant; the lookup by the held token does find it.
    expect(await cli.pairingIds()).toEqual([])
    const id = grants.idForCredential(token)
    expect(id).toBeTruthy()
    expect(grants.unusedIds()).toContain(id)

    // An unused grant is revoked with T3's own command while the server runs, and then refused.
    expect(await cli.revokePairing(id!)).toBe(true)
    expect(await cli.revokePairing(id!)).toBe(false)
    expect((await exchange(first.origin, token)).status).toBe(401)
    first.child.kill('SIGTERM')
    await first.exited

    // Second boot: a fresh startup grant. Consume it: an owner browser session exists.
    const second = await startServer(root)
    await waitUp(second.origin)
    const secondToken = /#token=(.+)$/u.exec(second.url)![1]
    const minted = await exchange(second.origin, secondToken)
    expect(minted.status).toBe(200)
    expect(await authenticated(second.origin, minted.cookie)).toBe(true)
    // A second hidden-grant boot leaves one more unused row to find after the stop.
    second.child.kill('SIGTERM')
    await second.exited

    const third = await startServer(root)
    await waitUp(third.origin)
    const thirdToken = /#token=(.+)$/u.exec(third.url)![1]
    third.child.kill('SIGTERM')
    await third.exited
    expect(grants.unusedIds().length).toBeGreaterThan(0)

    const report = await resetAuth({ paths: real, cli, grants, homeRunning: () => false })
    expect(report.hiddenGrantsRevoked).toBeGreaterThan(0)
    expect(report.sessionsRevoked).toBeGreaterThan(0)
    expect(grants.unusedIds()).toEqual([])

    // Fourth boot: nothing from before is honoured, hidden grant included.
    const fourth = await startServer(root)
    await waitUp(fourth.origin)
    expect(await authenticated(fourth.origin, minted.cookie)).toBe(false)
    expect((await exchange(fourth.origin, thirdToken)).status).toBe(401)
    const fresh = await exchange(fourth.origin, /#token=(.+)$/u.exec(fourth.url)![1])
    expect(await authenticated(fourth.origin, fresh.cookie)).toBe(true)
  }, 180_000)
})
