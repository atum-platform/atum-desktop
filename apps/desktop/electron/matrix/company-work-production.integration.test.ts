import {
  createHash,
  sign as cryptoSign,
  generateKeyPairSync,
  randomUUID
} from 'node:crypto'
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { createServer, type IncomingMessage, type RequestListener, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import type { IpcMainInvokeEvent } from 'electron'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  type CompanyWorkHostSnapshot,
  type CompanyWorkPersonalFloorSummary,
  MATRIX_COMPANY_WORK_IPC
} from '../../shared/company-work/ipc'
import {
  COMPANY_WORK_CAPABILITY_HEADER,
  COMPANY_WORK_CONTRACT,
  COMPANY_WORK_CUSTODY_ATTESTATION,
  COMPANY_WORK_FLOOR_HEADER,
  companyWorkActionBytes,
  companyWorkCanonicalJson,
  companyWorkHostProofBytes,
  companyWorkKeyId,
  companyWorkSignedBytes,
  CompanyWorkTicketClaimsSchema
} from '../../shared/company-work/protocol'
import type { SafeStorageLike } from '../encrypted-store'
import {
  companyWorkCustodyLockPath,
  companyWorkHomePath,
  companyWorkPendingDesignatePath,
  companyWorkSyncContextPath,
  computeCompanyWorkProfileDigest,
  DEFAULT_COMPANY_WORK_RUN_CEILING_MICRO_PROTONS,
  fetchCompanyWorkCapabilities,
  hasCompanyCustodyLock,
  PersonalRouteJournal,
  readCompanyCustodyLock,
  readCompanyWorkRunCeilingMicroProtons,
  readCompanyWorkSystemPolicy,
  verifyCompanyWorkDeviceSignature,
  verifyCompanyWorkEnvironmentSignature
} from '../work/company'
import { workAccountRoot } from '../work/session/paths'
import { WorkHost } from '../work/sidecar/host'
import { startCompanyWorkRuntime } from '../work/sidecar/process'
import { WorkPlanFacts } from '../work/surface/plan-facts'
import { deviceServiceCall } from '../work/surface/platform'

import type { DeviceSigner } from './device/device-key'
import { createMatrixWork, type MatrixWorkDeps, WORK_MIN_AVAILABLE_MICRO_PROTONS } from './main-work'

const { handlers } = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, value?: unknown) => Promise<unknown>>()
}))

vi.mock('electron', () => ({
  ipcMain: { handle: () => undefined },
  session: { fromPartition: () => ({}) },
  WebContentsView: class {}
}))

const COMPANY_ID = 'c1111111-1111-4111-8111-a11111111111'
const PROJECT_ID = 'c2222222-2222-4222-8222-b22222222222'
const DESIGNATION_ID = 'c3333333-3333-4333-8333-c33333333333'
const HOST_DEVICE_ID = 'c5555555-5555-4555-8555-d55555555551'
const CLIENT_DEVICE_ID = 'c5555555-5555-4555-8555-d55555555552'
const OWNER_PRINCIPAL = '67000000-0000-4000-8000-0000000000a1'
const AGENT_PRINCIPAL = '67000000-0000-4000-8000-0000000000a2'
const MEMBER_REF = 'B'.repeat(43)
const ACTOR_REF = 'A'.repeat(43)
const WORKSPACE_DIGEST = 'a'.repeat(64)
const ROOT_DIGEST = 'b'.repeat(64)
const ACCOUNT_KEY = 'a'.repeat(64)

const PYTHON_BIN = ['/opt/homebrew/bin/python3', '/usr/local/bin/python3', '/usr/bin/python3'].find(candidate =>
  existsSync(candidate)
)
const REAL_SUPERVISOR_PY = join(__dirname, '..', 'work', 'sidecar', 'supervisor.py')

const tempDirs: string[] = []
const activeServers: Server[] = []

afterEach(async () => {
  handlers.clear()
  vi.restoreAllMocks()
  for (const server of activeServers.splice(0)) {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)

  return dir
}

function createFakeSafeStorage(): SafeStorageLike {
  return {
    isEncryptionAvailable: () => true,
    encryptString: value => Buffer.from(`enc:${value}`, 'utf8'),
    decryptString: value => {
      const text = value.toString('utf8')

      if (!text.startsWith('enc:')) {
        throw new Error('bad_cipher')
      }

      return text.slice(4)
    }
  }
}

function createSoftwareDeviceSigner(): {
  signer: DeviceSigner
  spkiB64u: string
  jwk: { kty: 'EC'; crv: 'P-256'; x: string; y: string }
  kid: string
} {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const spkiDer = publicKey.export({ format: 'der', type: 'spki' })
  const spkiB64u = spkiDer.toString('base64url')
  const jwkRaw = publicKey.export({ format: 'jwk' }) as { kty: 'EC'; crv: 'P-256'; x: string; y: string }
  const kid = companyWorkKeyId(new Uint8Array(spkiDer))

  const sign = (bytes: Uint8Array) => ({
    kid,
    sig: cryptoSign('sha256', Buffer.from(bytes), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')
  })

  return {
    spkiB64u,
    jwk: { kty: 'EC', crv: 'P-256', x: jwkRaw.x, y: jwkRaw.y },
    kid,
    signer: {
      existingKeys: async () => ({ identity: { kid, spki: spkiB64u, alg: 'ES256' }, approval: { kid, spki: spkiB64u, alg: 'ES256' } }),
      publicKeys: async () => ({ identity: { kid, spki: spkiB64u, alg: 'ES256' }, approval: { kid, spki: spkiB64u, alg: 'ES256' } }),
      signIdentity: async bytes => sign(bytes),
      signEnrollment: async bytes => sign(bytes),
      approve: async bytes => sign(bytes)
    }
  }
}

function createEd25519Authority(kid = 'K'.repeat(43)) {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const jwk = publicKey.export({ format: 'jwk' }) as { x: string }

  const signJwt = (claims: Record<string, unknown>): string => {
    const header = { alg: 'EdDSA', typ: 'atum-company-work+jwt', kid }
    const headerPart = Buffer.from(JSON.stringify(header), 'utf8').toString('base64url')
    const payloadPart = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url')
    const sigPart = cryptoSign(null, Buffer.from(`${headerPart}.${payloadPart}`, 'ascii'), privateKey).toString('base64url')

    return `${headerPart}.${payloadPart}.${sigPart}`
  }

  return {
    kid,
    jwks: { keys: [{ kty: 'OKP', crv: 'Ed25519', x: jwk.x, kid, use: 'sig', alg: 'EdDSA' }] },
    signJwt
  }
}

/**
 * Build a real staged `resources/` directory running the REAL `supervisor.py` and a real Node.js
 * child server (`work-runtime/t3`) so `startCompanyWorkRuntime` exercises the full OS process lifecycle.
 */
function createRealCompanyChildResources(): { resources: string; childLogFile: string } {
  const resources = makeTempDir('atum-cw-res-')
  const workRuntimeDir = join(resources, 'work-runtime')
  const pythonBinDir = join(resources, 'runtime', 'python', 'bin')
  const hermesDir = join(resources, 'runtime', 'hermes-agent')
  const profilesDir = join(hermesDir, 'acp_adapter', 'profiles')
  const hermesCliDir = join(hermesDir, 'hermes_cli')

  mkdirSync(workRuntimeDir, { recursive: true })
  mkdirSync(pythonBinDir, { recursive: true })
  mkdirSync(profilesDir, { recursive: true })
  mkdirSync(hermesCliDir, { recursive: true })

  symlinkSync(PYTHON_BIN!, join(pythonBinDir, 'python3.14'))
  copyFileSync(REAL_SUPERVISOR_PY, join(workRuntimeDir, 'supervisor.py'))

  // Minimal pure-Python yaml shim + gateway stub inside PYTHONPATH so real supervisor.py runs anywhere.
  writeFileSync(
    join(hermesDir, 'yaml.py'),
    `import json
def safe_load(text):
    try:
        return json.loads(text)
    except Exception:
        return {}
def safe_dump(value):
    return json.dumps(value)
`,
    'utf8'
  )
  writeFileSync(join(profilesDir, 'self-work.yaml'), '{}\n', 'utf8')
  writeFileSync(join(hermesCliDir, '__init__.py'), '', 'utf8')
  writeFileSync(
    join(hermesCliDir, 'main.py'),
    `import signal, sys, time
signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
while True:
    time.sleep(10)
`,
    'utf8'
  )

  const childLogFile = join(resources, 'child-launches.jsonl')
  const fakeT3Path = join(workRuntimeDir, 't3')
  const fakeT3Script = `#!${process.execPath}
const { createPrivateKey, generateKeyPairSync, randomBytes, randomUUID, sign } = require('node:crypto')
const { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs')
const { createServer } = require('node:http')
const { join } = require('node:path')
const { DatabaseSync } = require('node:sqlite')

const t3Home = process.env.T3CODE_HOME
const userdata = join(t3Home, 'userdata')
mkdirSync(userdata, { recursive: true })

const idFile = join(userdata, 'company-env-identity.json')
let identity
if (existsSync(idFile)) {
  identity = JSON.parse(readFileSync(idFile, 'utf8'))
} else {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  identity = {
    environmentId: randomUUID(),
    environmentKeyPem: publicKey.export({ type: 'spki', format: 'pem' }).toString().trim(),
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  }
  writeFileSync(idFile, JSON.stringify(identity, null, 2))
}

const linkFile = join(userdata, 'link-state.json')
const readLink = () => existsSync(linkFile) ? JSON.parse(readFileSync(linkFile, 'utf8')) : { linked: false, linkRevoked: false, linkableHere: true, managedTunnelActive: false }
const writeLink = next => writeFileSync(linkFile, JSON.stringify(next, null, 2))

const erasedFile = join(userdata, 'erased-members.jsonl')
const pairingToken = randomBytes(16).toString('base64url')
const sessionCookie = 't3_session_cw=' + randomBytes(12).toString('base64url')
const expectedConnectorToken = process.env.ATUM_COMPANY_CONNECTOR_TOKEN || ''

const readBody = req => new Promise(resolve => {
  const chunks = []
  req.on('data', c => chunks.push(c))
  req.on('end', () => {
    try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')) }
    catch { resolve({}) }
  })
})

const ensureDb = () => {
  const db = new DatabaseSync(join(userdata, 'statev2.sqlite'))
  db.exec(\`
    CREATE TABLE IF NOT EXISTS orchestration_v2_projection_provider_threads (
      provider_thread_id TEXT PRIMARY KEY,
      payload_json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS orchestration_v2_projection_runs (
      run_id TEXT PRIMARY KEY,
      thread_id TEXT NOT NULL,
      provider_thread_id TEXT NOT NULL,
      status TEXT NOT NULL
    );
  \`)
  return db
}

const server = createServer(async (req, res) => {
  const reply = (status, body, extraHeaders = {}) => {
    res.writeHead(status, { 'content-type': 'application/json', ...extraHeaders })
    res.end(JSON.stringify(body))
  }

  if (req.url === '/' && req.method === 'GET') {
    reply(200, { ok: true })
    return
  }

  if (req.url === '/api/auth/browser-session' && req.method === 'POST') {
    const body = await readBody(req)
    if (body.credential !== pairingToken) { reply(401, { error: 'bad_token' }); return }
    reply(200, { ok: true }, { 'set-cookie': sessionCookie + '; HttpOnly; Path=/' })
    return
  }

  if (req.url === '/.well-known/t3/environment' && req.method === 'GET') {
    reply(200, { environmentId: identity.environmentId })
    return
  }

  if (req.url === '/api/connect/link-state' && req.method === 'GET') {
    reply(200, readLink())
    return
  }

  if (req.url === '/api/connect/link-proof' && req.method === 'POST') {
    reply(200, 'signed-link-proof-' + identity.environmentId)
    return
  }

  if (req.url === '/api/connect/relay-config' && req.method === 'POST') {
    writeLink({
      linked: true,
      linkRevoked: false,
      linkableHere: true,
      managedTunnelActive: true,
      tunnelHostname: 'cw-real-child.work-tunnel.atum.test'
    })
    reply(200, { ok: true })
    return
  }

  if (req.url === '/api/connect/unlink' && req.method === 'POST') {
    writeLink({ linked: false, linkRevoked: false, linkableHere: true, managedTunnelActive: false })
    reply(200, { ok: true })
    return
  }

  if (req.url === '/atum/company/v1/local/identity' && req.method === 'GET') {
    if (req.headers.authorization !== 'Bearer ' + expectedConnectorToken) {
      reply(401, { error: 'unauthorized' })
      return
    }
    reply(200, {
      environmentId: identity.environmentId,
      environmentKeyPem: identity.environmentKeyPem,
      reportedProfileDigest: process.env.ATUM_COMPANY_PROFILE_DIGEST || ''
    })
    return
  }

  if (req.url === '/atum/company/v1/local/countersign' && req.method === 'POST') {
    if (req.headers.authorization !== 'Bearer ' + expectedConnectorToken) {
      reply(401, { error: 'unauthorized' })
      return
    }
    const body = await readBody(req)
    const priv = createPrivateKey(identity.privateKeyPem)
    const sig = sign(null, Buffer.from(body.digestSha256, 'hex'), priv).toString('base64url')
    reply(200, { environmentSig: sig })
    return
  }

  if (req.url === '/atum/company/v1/local/member-erased' && req.method === 'POST') {
    if (req.headers.authorization !== 'Bearer ' + expectedConnectorToken) {
      reply(401, { error: 'unauthorized' })
      return
    }
    const body = await readBody(req)
    appendFileSync(erasedFile, JSON.stringify({ memberRef: body.memberRef }) + '\\n')
    reply(200, { ok: true })
    return
  }

  if (req.url === '/test/env' && req.method === 'GET') {
    reply(200, {
      pid: process.pid,
      door: process.env.ATUM_COMPANY_WORK_DOOR,
      connectorUrl: process.env.ATUM_COMPANY_CONNECTOR_URL || null,
      connectorToken: process.env.ATUM_COMPANY_CONNECTOR_TOKEN || null,
      launchEnv: JSON.parse(process.env.ATUM_COMPANY_LAUNCH_ENV_JSON || '{}'),
      codexHome: process.env.CODEX_HOME || null,
      claudeConfigDir: process.env.CLAUDE_CONFIG_DIR || null,
      xdgConfigHome: process.env.XDG_CONFIG_HOME || null,
      erasedMembers: existsSync(erasedFile)
        ? readFileSync(erasedFile, 'utf8').trim().split('\\n').filter(Boolean).map(line => JSON.parse(line).memberRef)
        : []
    })
    return
  }

  if (req.url === '/test/run-state' && req.method === 'POST') {
    const body = await readBody(req)
    const db = ensureDb()
    try {
      const pThreadId = 'pt-' + body.sessionId
      db.prepare('INSERT OR REPLACE INTO orchestration_v2_projection_provider_threads (provider_thread_id, payload_json) VALUES (?, ?)')
        .run(pThreadId, JSON.stringify({ providerInstanceId: 'atum-managed', nativeThreadRef: { nativeId: body.sessionId } }))
      db.prepare('INSERT OR REPLACE INTO orchestration_v2_projection_runs (run_id, thread_id, provider_thread_id, status) VALUES (?, ?, ?, ?)')
        .run(body.runId, body.threadId, pThreadId, body.status)
    } finally {
      db.close()
    }
    reply(200, { ok: true })
    return
  }

  if (req.url === '/test/crash' && req.method === 'POST') {
    reply(200, { crashing: true })
    setTimeout(() => process.exit(137), 20)
    return
  }

  reply(404, { error: 'not_found' })
})

server.listen(0, '127.0.0.1', () => {
  const port = server.address().port
  const origin = 'http://127.0.0.1:' + port
  writeFileSync(join(userdata, 'server-runtime.json'), JSON.stringify({ pid: process.pid, origin }))
  appendFileSync(${JSON.stringify(childLogFile)}, JSON.stringify({
    pid: process.pid,
    origin,
    door: process.env.ATUM_COMPANY_WORK_DOOR,
    designationId: process.env.ATUM_COMPANY_DESIGNATION_ID,
    designationEpoch: process.env.ATUM_COMPANY_DESIGNATION_EPOCH,
    homeId: process.env.ATUM_COMPANY_HOME_ID,
    connectorUrl: process.env.ATUM_COMPANY_CONNECTOR_URL || null
  }) + '\\n')
  process.stdout.write('pairingUrl:' + origin + '/pair#token=' + pairingToken + '\\n')
})
`
  writeFileSync(fakeT3Path, fakeT3Script, { encoding: 'utf8', mode: 0o755 })
  chmodSync(fakeT3Path, 0o755)

  return { resources, childLogFile }
}

async function startLocalServer(
  handler: RequestListener
): Promise<{ server: Server; origin: string }> {
  const server = createServer(handler)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  activeServers.push(server)
  const port = (server.address() as AddressInfo).port

  return { server, origin: `http://127.0.0.1:${port}` }
}

function readJsonRequest(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise(resolve => {
    const chunks: Buffer[] = []
    req.on('data', chunk => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)))
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<string, unknown>)
      } catch {
        resolve({})
      }
    })
  })
}

describe.skipIf(!PYTHON_BIN)('Production createMatrixWork composition (Blockers 1, 2, 3)', () => {
  it('Blocker 1: exercises main.ts production composition with a real child process across capability fail-closed, uncertain designation replay, restart recovery, suspension, reactivation, member erasure, and confirmed erase', async () => {
    const homeDir = makeTempDir('atum-cw-prod-home-')
    const userData = makeTempDir('atum-cw-prod-ud-')
    const { resources, childLogFile } = createRealCompanyChildResources()
    const workPreload = join(userData, 'matrix-work-preload.js')
    writeFileSync(workPreload, '// preload fixture\n', 'utf8')

    const hostKey = createSoftwareDeviceSigner()
    const authority = createEd25519Authority()

    let flagEnabled = false
    let capabilityMode: 'off' | 'malformed' | 'allowOnceTrue' | 'enabled' = 'enabled'
    let failFirstDesignateUncertain = true
    let failProbe = false
    let committedDesignateRequestId: string | null = null
    let committedHomeId: string | null = null
    let committedEnvKeyPem: string | null = null
    let committedEnvId: string | null = null
    let syncState: 'active' | 'suspended' | 'released' = 'active'
    let syncEpoch = 1
    let syncAgen = 1
    let pendingMemberErasure = true
    let statementCount = 0
    let capabilitiesFetchCount = 0
    const receivedHostOps: string[] = []
    const designateRequestIds: string[] = []

    // Real local Platform + Gateway HTTP server (identical URL structure to main.ts).
    const platform = await startLocalServer(async (req, res) => {
      const reply = (status: number, body: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json' })
        res.end(JSON.stringify(body))
      }

      if (req.url === '/api/matrix/v1/company-capabilities' && req.method === 'GET') {
        capabilitiesFetchCount += 1
        expect(req.headers[COMPANY_WORK_CAPABILITY_HEADER.toLowerCase()]).toBe('1')
        expect(req.headers['atum-company-invites']).toBeUndefined()

        if (capabilityMode === 'off') {
          reply(200, { schemaVersion: 1, companies: {} })

          return
        }

        if (capabilityMode === 'malformed') {
          res.writeHead(200, { 'content-type': 'application/json' })
          res.end('{not-json')

          return
        }

        if (capabilityMode === 'allowOnceTrue') {
          reply(200, {
            schemaVersion: 1,
            companies: {
              [COMPANY_ID]: { contract: COMPANY_WORK_CONTRACT, entitled: true, enabled: true, allowOnce: true }
            }
          })

          return
        }

        reply(200, {
          schemaVersion: 1,
          companies: {
            [COMPANY_ID]: { contract: COMPANY_WORK_CONTRACT, entitled: true, enabled: true, allowOnce: false }
          }
        })

        return
      }

      if (req.url === '/api/work/company/jwks' && req.method === 'GET') {
        reply(200, authority.jwks)

        return
      }

      if (req.url === '/api/matrix/v1/device-services' && req.method === 'POST') {
        const body = await readJsonRequest(req)
        const op = String(body.operation ?? '')
        receivedHostOps.push(op)

        if (op === 'work_floor_read') {
          reply(200, {
            deviceServiceId: body.deviceServiceId,
            routeEpoch: 1,
            minimumAcceptanceEpoch: committedHomeId ? 2 : null,
            acceptance: committedHomeId ? 'none' : 'current',
            cutoffPending: Boolean(committedHomeId),
            companyHost: Boolean(committedHomeId)
          })

          return
        }

        if (op === 'company_work_host_designate') {
          const reqPayload = body.request as Record<string, unknown>
          const signature = String(body.signature ?? '')
          const bytes = companyWorkSignedBytes('DesignateRequest', reqPayload)
          expect(verifyCompanyWorkDeviceSignature(hostKey.spkiB64u, bytes, signature)).toBe(true)

          designateRequestIds.push(String(reqPayload.requestId))

          if (failFirstDesignateUncertain) {
            failFirstDesignateUncertain = false
            // Simulate Platform committing the designation, then dropping/503-ing the HTTP response!
            committedDesignateRequestId = String(reqPayload.requestId)
            committedHomeId = String(reqPayload.homeId)
            committedEnvId = String(reqPayload.environmentId)
            reply(503, { error: 'unavailable' })

            return
          }

          // Idempotent replay MUST reuse the exact same requestId, homeId, and environmentId!
          expect(reqPayload.requestId).toBe(committedDesignateRequestId)
          expect(reqPayload.homeId).toBe(committedHomeId)
          expect(reqPayload.environmentId).toBe(committedEnvId)

          reply(200, {
            designation: {
              id: DESIGNATION_ID,
              epoch: 1,
              agen: 1,
              homeId: committedHomeId,
              company: COMPANY_ID,
              companyProject: PROJECT_ID,
              state: 'active',
              memberAuthority: 'reply'
            },
            resumed: false,
            recordedAt: '2026-12-14T01:00:00Z'
          })

          return
        }

        if (op === 'company_work_host_statement_set') {
          const { operation: _op, hostProof, ...withoutProof } = body as Record<string, unknown> & {
            hostProof: { proof: Record<string, unknown>; signature: string }
          }
          const proofBytes = companyWorkHostProofBytes(hostProof.proof as never).bytes
          expect(verifyCompanyWorkDeviceSignature(hostKey.spkiB64u, proofBytes, hostProof.signature)).toBe(true)
          const statement = withoutProof.statement as Record<string, unknown>
          const stmtBytes = companyWorkSignedBytes('HostStatement', statement)
          expect(verifyCompanyWorkDeviceSignature(hostKey.spkiB64u, stmtBytes, String(withoutProof.signature))).toBe(true)
          expect(
            verifyCompanyWorkEnvironmentSignature(
              String(statement.environmentKeyPem),
              stmtBytes,
              String(withoutProof.environmentSig)
            )
          ).toBe(true)
          committedEnvKeyPem = String(statement.environmentKeyPem)
          statementCount += 1

          reply(200, {
            designationId: DESIGNATION_ID,
            designationEpoch: syncEpoch,
            deviceServiceId: HOST_DEVICE_ID,
            enrollmentEpoch: 3,
            environmentId: committedEnvId,
            expiresAt: Date.now() + 900_000,
            recordedAt: Date.now()
          })

          return
        }

        if (op === 'company_work_host_sync') {
          const { hostProof } = body as { hostProof: { proof: Record<string, unknown>; signature: string } }
          const proofBytes = companyWorkHostProofBytes(hostProof.proof as never).bytes
          expect(verifyCompanyWorkDeviceSignature(hostKey.spkiB64u, proofBytes, hostProof.signature)).toBe(true)

          const changes = pendingMemberErasure && syncState === 'active'
            ? [{ seq: 1, kind: 'member_erased', memberRef: MEMBER_REF, at: '2026-12-14T01:00:10Z' }]
            : []
          pendingMemberErasure = false

          reply(200, {
            designation: {
              id: DESIGNATION_ID,
              epoch: syncEpoch,
              state: syncState,
              suspendReason: syncState === 'suspended' ? 'work_off' : null
            },
            agen: syncAgen,
            switchRevision: 1,
            fundingState: 'available',
            changes,
            serverTime: Math.floor(Date.now() / 1000)
          })

          return
        }

        if (op === 'company_work_cleanup_status') {
          reply(200, {
            homeId: body.homeId,
            status: 'erase_required',
            pendingTransition: 2,
            pendingKind: 'erase'
          })

          return
        }

        if (op === 'company_work_cleanup_claim') {
          const claim = body.claim as { homeId: string; designation: string; transition: number; kind: string }
          reply(200, {
            claimId: 'cf222222-2222-4222-8222-e22222222299',
            homeId: claim.homeId,
            designation: claim.designation,
            transition: claim.transition,
            kind: claim.kind,
            eraseAuthorized: true,
            state: 'claimed',
            claimedAt: '2026-12-14T01:20:00Z'
          })

          return
        }

        if (op === 'company_work_cleanup_receipt') {
          const receipt = body.receipt as { claimId: string; homeId: string; designation: string; transition: number; kind: string }
          committedHomeId = null
          reply(200, {
            claimId: receipt.claimId,
            homeId: receipt.homeId,
            designation: receipt.designation,
            transition: receipt.transition,
            kind: 'erase',
            result: 'erased',
            custodyReleased: true,
            dischargedTransitions: [2],
            confirmedAt: '2026-12-14T01:20:05Z'
          })

          return
        }

        reply(404, { error: 'unknown_op' })

        return
      }

      reply(404, { error: 'not_found' })
    })

    // Intercept relay URL calls (`https://relay.atumplatform.com/v1/client/...`) while letting local HTTP pass through!
    const realFetch = globalThis.fetch
    const routedFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (failProbe && url.endsWith('/atum/company/v1/local/identity')) {
        return new Response(null, { status: 503 })
      }

      if (url === 'https://relay.atumplatform.com/v1/client/environment-link-challenges') {
        return Response.json({ challenge: 'prod-challenge-01' })
      }

      if (url === 'https://relay.atumplatform.com/v1/client/environment-links') {
        const parsedBody = JSON.parse(String(init?.body ?? '{}')) as { proof?: string }
        const envId = String(parsedBody.proof ?? '').replace('signed-link-proof-', '')

        return Response.json({
          ok: true,
          environmentId: envId,
          endpoint: { providerKind: 'cloudflare_tunnel' },
          endpointRuntime: { providerKind: 'cloudflare_tunnel', connectorToken: 'cf-tunnel-token' },
          relayIssuer: 'https://relay.atumplatform.com',
          cloudUserId: 'cloud-u-1',
          environmentCredential: 'env-cred-1',
          cloudMintPublicKey: 'mint-pub-1'
        })
      }

      return realFetch(input, init)
    }

    const workBearer = async () => 'prod-owner-bearer'

    // Mirror main.ts's exact production `createMatrixWork({...})` composition:
    const makeProductionWork = () => {
      handlers.clear()
      const deps: MatrixWorkDeps = {
        userData,
        home: homeDir,
        resources,
        workPreload,
        safeStorage: createFakeSafeStorage(),
        ui: () => undefined,
        ipcMain: {
          handle: (channel, fn) => {
            handlers.set(channel, fn as (event: unknown, value?: unknown) => Promise<unknown>)
          }
        },
        requireUi: () => undefined,
        sessionFromPartition: () => ({ clearStorageData: async () => {}, clearCache: async () => {}, clearAuthCache: async () => {} }) as never,
        model: { baseUrl: () => 'http://127.0.0.1:9/v1', probe: async () => ({ ok: true }) },
        wallet: async () => ({ balances: { available: WORK_MIN_AVAILABLE_MICRO_PROTONS } }),
        scope: () => ({ accountKey: ACCOUNT_KEY, generation: 1 }),
        ownerPrincipal: () => OWNER_PRINCIPAL,
        deviceServiceId: () => HOST_DEVICE_ID,
        deviceEnrollmentEpoch: () => 3,
        localDeviceServiceId: () => HOST_DEVICE_ID,
        deviceSigner: () => hostKey.signer,
        deviceServicesEndpoint: () => `${platform.origin}/api/matrix/v1/device-services`,
        bearer: workBearer,
        companyWorkEnabled: () => flagEnabled,
        companyWorkFetchCapabilities: () =>
          fetchCompanyWorkCapabilities({
            url: `${platform.origin}/api/matrix/v1/company-capabilities`,
            bearer: workBearer,
            fetch: routedFetch
          }),
        companyWorkGatewayOrigin: () => `${platform.origin}`,
        companyWorkRunCeilingMicroProtons: () => readCompanyWorkRunCeilingMicroProtons(),
        companyWorkSystemPolicy: () => readCompanyWorkSystemPolicy({ policyPath: join(homeDir, 'absent-policy.json') }),
        companyWorkLaunchRuntime: startCompanyWorkRuntime,
        companyWorkFetch: routedFetch,
        connectAssertion: async () => 'connect-assertion-jwt',
        shellMcp: {
          resource: `${platform.origin}/api/matrix/v1`,
          matrixToken: () => 'matrix-token',
          refreshMatrixToken: async () => 'matrix-token-2'
        },
        prepareChatGptConnect: async () => undefined,
        ownerHost: () => undefined,
        agentMatrixUser: async () => null,
        eligiblePlanAgents: async () => [],
        openProtons: async () => undefined,
        publish: () => undefined,
        closing: () => false,
        log: () => undefined
      }

      return createMatrixWork(deps)
    }

    const ipc = <T>(payload: unknown): Promise<T> =>
      handlers.get(MATRIX_COMPANY_WORK_IPC.request)!({} as IpcMainInvokeEvent, payload) as Promise<T>

    const work1 = makeProductionWork()

    try {
      await work1.activate()

      // 1. Rollout OFF by default: fail closed, zero capability fetches
      const offStatus = await ipc<CompanyWorkHostSnapshot>({ kind: 'hostStatus', companyId: COMPANY_ID })
      expect(offStatus.capability.capable).toBe(false)
      expect(offStatus.allowOnce).toBe(false)
      expect(capabilitiesFetchCount).toBe(0)
      await expect(
        ipc({
          kind: 'designateHost',
          company: COMPANY_ID,
          companyProject: PROJECT_ID,
          workProjectId: 'proj_company_01',
          workspaceDigest: WORKSPACE_DIGEST,
          rootDigest: ROOT_DIGEST,
          custodyAttestation: COMPANY_WORK_CUSTODY_ATTESTATION
        })
      ).rejects.toThrow('capability_off')

      // 2. Flag ON with malformed / allowOnce:true / empty capability responses -> fail closed!
      flagEnabled = true
      for (const mode of ['malformed', 'allowOnceTrue', 'off'] as const) {
        capabilityMode = mode
        const status = await ipc<CompanyWorkHostSnapshot>({ kind: 'hostStatus', companyId: COMPANY_ID })
        expect(status.capability.capable).toBe(false)
        expect(status.capability.allowOnce).toBe(false)
      }

      // 3. Flag ON + valid Atum-Company-Work: 1 capability
      capabilityMode = 'enabled'
      // Force fresh capability check by creating clean runtime or waiting — since last failed fetch reset cache, next hostStatus refetches!
      const onStatus = await ipc<CompanyWorkHostSnapshot>({ kind: 'hostStatus', companyId: COMPANY_ID })
      expect(onStatus.capability).toEqual({
        capable: true,
        entitled: true,
        enabled: true,
        allowOnce: false
      })

      // 4. First designation hits uncertain 503 after Platform committed -> preserves pending-designate.json for idempotent replay!
      await expect(
        ipc({
          kind: 'designateHost',
          company: COMPANY_ID,
          companyProject: PROJECT_ID,
          workProjectId: 'proj_company_01',
          workspaceDigest: WORKSPACE_DIGEST,
          rootDigest: ROOT_DIGEST,
          custodyAttestation: COMPANY_WORK_CUSTODY_ATTESTATION
        })
      ).rejects.toThrow('device_services_503')

      expect(existsSync(companyWorkPendingDesignatePath(homeDir))).toBe(true)
      expect(readCompanyCustodyLock(homeDir).status).toBe('absent')
      expect(work1.enabled()).toBe(false)
      const pending = readFileSync(companyWorkPendingDesignatePath(homeDir), 'utf8')
      failProbe = true
      await expect(ipc({
        kind: 'designateHost', company: COMPANY_ID, companyProject: PROJECT_ID,
        workProjectId: 'proj_company_01', workspaceDigest: WORKSPACE_DIGEST, rootDigest: ROOT_DIGEST,
        custodyAttestation: COMPANY_WORK_CUSTODY_ATTESTATION
      })).rejects.toThrow('company_work_environment_unavailable')
      failProbe = false
      expect(work1.enabled()).toBe(false)
      expect(readFileSync(companyWorkPendingDesignatePath(homeDir), 'utf8')).toBe(pending)

      // 5. Idempotent replay succeeds with the EXACT same requestId & homeId, mounts REAL child, acquires link, publishes HostStatement, writes custody + signed sync-context!
      const designated = await ipc<CompanyWorkHostSnapshot>({
        kind: 'designateHost',
        company: COMPANY_ID,
        companyProject: PROJECT_ID,
        workProjectId: 'proj_company_01',
        workspaceDigest: WORKSPACE_DIGEST,
        rootDigest: ROOT_DIGEST,
        custodyAttestation: COMPANY_WORK_CUSTODY_ATTESTATION
      })

      expect(designateRequestIds).toHaveLength(2)
      expect(designateRequestIds[0]).toBe(designateRequestIds[1])
      expect(existsSync(companyWorkPendingDesignatePath(homeDir))).toBe(false)
      expect(designated.hostMode).toBe('active')
      expect(designated.designation?.id).toBe(DESIGNATION_ID)
      expect(designated.designation?.linkEpoch).toBe(1)
      expect(existsSync(companyWorkCustodyLockPath(homeDir))).toBe(true)
      expect(existsSync(companyWorkSyncContextPath(homeDir))).toBe(true)
      expect(statementCount).toBe(1)
      expect(committedEnvKeyPem).toBeTruthy()
      // Personal Work is strictly blocked while company custody & binding are active!
      expect(work1.enabled()).toBe(false)

      // Verify real child launches: unmounted probe(s) had ATUM_COMPANY_WORK_DOOR=0, mounted child has ATUM_COMPANY_WORK_DOOR=1!
      const launches = readFileSync(childLogFile, 'utf8')
        .trim()
        .split('\n')
        .map(line => JSON.parse(line) as { pid: number; origin: string; door: string; connectorUrl: string | null })
      expect(launches.some(entry => entry.door === '0' && entry.connectorUrl === null)).toBe(true)
      const mountedLaunch = launches.at(-1)!
      expect(mountedLaunch.door).toBe('1')
      expect(mountedLaunch.connectorUrl).toMatch(/^http:\/\/127\.0\.0\.1:/u)

      // Verify mounted child's isolated env & proxy wiring
      const envRes = await realFetch(`${mountedLaunch.origin}/test/env`)
      const childEnv = (await envRes.json()) as {
        codexHome: string | null
        claudeConfigDir: string | null
        xdgConfigHome: string | null
        launchEnv: Record<string, string>
      }
      expect(childEnv.codexHome).toBeNull()
      expect(childEnv.claudeConfigDir).toBeNull()
      expect(childEnv.xdgConfigHome).toBeNull()
      expect(childEnv.launchEnv.ATUM_MANAGED_MODEL_BASE_URL).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/v1$/u)
      expect(childEnv.launchEnv.ATUM_MANAGED_MODEL_PROXY_TOKEN).toBeTruthy()

      // 6. Sync applies member_erased notice directly to the real mounted child!
      await ipc({ kind: 'syncHost' })
      const envAfterErase = (await (await realFetch(`${mountedLaunch.origin}/test/env`)).json()) as {
        erasedMembers: string[]
      }
      expect(envAfterErase.erasedMembers).toContain(MEMBER_REF)
    } finally {
      await work1.quit()
    }

    // 7a. Tampered sync-context.json fails closed (never reconstructs or mounts unverified state!)
    const savedSyncContext = readFileSync(companyWorkSyncContextPath(homeDir), 'utf8')
    const tampered = JSON.parse(savedSyncContext) as { context: Record<string, unknown>; signature: string }
    tampered.context.agen = 999
    writeFileSync(companyWorkSyncContextPath(homeDir), JSON.stringify(tampered), 'utf8')
    const workTampered = makeProductionWork()
    try {
      await workTampered.activate()
      const tamperedSnap = await ipc<CompanyWorkHostSnapshot>({ kind: 'hostStatus', companyId: COMPANY_ID })
      expect(tamperedSnap.hostMode).toBe('sealed')
      expect(tamperedSnap.designation).toBeNull()
    } finally {
      await workTampered.quit()
      writeFileSync(companyWorkSyncContextPath(homeDir), savedSyncContext, 'utf8')
    }

    // 7b. RESTART RECOVERY: fresh Desktop createMatrixWork instance reconstructs signed sync context cleanly!
    const work2 = makeProductionWork()

    try {
      await work2.activate()
      const restarted = await ipc<CompanyWorkHostSnapshot>({ kind: 'hostStatus', companyId: COMPANY_ID })
      expect(restarted.hostMode).toBe('active')
      expect(restarted.designation?.id).toBe(DESIGNATION_ID)
      expect(restarted.designation?.syncFresh).toBe(true)
      expect(statementCount).toBe(2)

      // 8. SUSPENSION -> seals locally & stops real child; keeps custody lock
      syncState = 'suspended'
      const suspended = await ipc<CompanyWorkHostSnapshot>({ kind: 'syncHost' })
      expect(suspended.hostMode).toBe('suspended')
      expect(hasCompanyCustodyLock(homeDir)).toBe(true)

      // 9. REACTIVATION at epoch 2 via ordinary signed sync -> remounts fresh real child & publishes new HostStatement!
      syncState = 'active'
      syncEpoch = 2
      syncAgen = 2
      const reactivated = await ipc<CompanyWorkHostSnapshot>({ kind: 'syncHost' })
      expect(reactivated.hostMode).toBe('active')
      expect(reactivated.designation?.epoch).toBe(2)
      expect(statementCount).toBe(3)

      // A missed suspension still retires the old child and its immutable launch epoch.
      const priorLaunches = readFileSync(childLogFile, 'utf8').trim().split('\n').length
      syncEpoch = 3
      const advanced = await ipc<CompanyWorkHostSnapshot>({ kind: 'syncHost' })
      expect(advanced.designation?.epoch).toBe(3)
      expect(readFileSync(childLogFile, 'utf8').trim().split('\n')).toHaveLength(priorLaunches + 1)
      capabilityMode = 'off'
      expect((await ipc<CompanyWorkHostSnapshot>({ kind: 'hostStatus', companyId: COMPANY_ID })).hostMode).toBe('suspended')

      // 10. CONFIRMED ERASURE -> deletes ONLY company home, removes custody.json & sync-context.json!
      const homePath = companyWorkHomePath(homeDir, committedHomeId!)
      expect(existsSync(homePath)).toBe(true)
      const cleanupStatus = await ipc<{ status: string; pendingTransition: number; pendingKind: string }>({
        kind: 'cleanupStatus'
      })
      expect(cleanupStatus.status).toBe('erase_required')

      const erased = await ipc<CompanyWorkHostSnapshot>({
        kind: 'executeCleanup',
        homeId: committedHomeId!,
        designation: DESIGNATION_ID,
        transition: 2,
        cleanupKind: 'erase'
      })
      expect(erased.hostMode).toBe('erased')
      expect(existsSync(homePath)).toBe(false)
      expect(existsSync(companyWorkCustodyLockPath(homeDir))).toBe(false)
      expect(existsSync(companyWorkSyncContextPath(homeDir))).toBe(false)
      expect(work2.enabled()).toBe(false)
    } finally {
      await work2.quit()
    }

    expect(receivedHostOps).toContain('company_work_host_designate')
    expect(receivedHostOps).toContain('company_work_host_statement_set')
    expect(receivedHostOps).toContain('company_work_host_sync')
    expect(receivedHostOps).toContain('company_work_cleanup_claim')
    expect(receivedHostOps).toContain('company_work_cleanup_receipt')
  }, 60_000)

  it('Blocker 2: wires real production Personal floor drain (cutoff_ack -> settlements -> closes -> epoch advance -> fresh work_enroll with workGrant) on startup AND negotiated 409 refusal, refusing metadata repair substitution', async () => {
    const homeDir = makeTempDir('atum-cw-floor-home-')
    const userData = makeTempDir('atum-cw-floor-ud-')
    const resources = makeTempDir('atum-cw-floor-res-')
    mkdirSync(join(resources, 'work-runtime'), { recursive: true })
    writeFileSync(join(resources, 'work-runtime', 't3'), '#!/bin/sh\n', { mode: 0o755 })
    const workPreload = join(userData, 'matrix-work-preload.js')
    writeFileSync(workPreload, '// preload\n', 'utf8')

    // Upgrade from the retired gate's actual SQLite outbox, without pre-seeding the JSON journal.
    const accountRoot = workAccountRoot(userData, ACCOUNT_KEY)
    const gate = join(accountRoot, 'work', 'gate')
    mkdirSync(gate, { recursive: true })
    const db = new DatabaseSync(join(gate, 'ledger.sqlite'))
    db.exec(`CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
      INSERT INTO meta VALUES ('route_epoch','7'), ('applied_seq','10');
      CREATE TABLE outbox (id INTEGER PRIMARY KEY, kind TEXT, payload TEXT, delivered_at INTEGER);`)
    const enqueue = db.prepare('INSERT INTO outbox(kind,payload) VALUES (?,?)')
    enqueue.run('mac_event', JSON.stringify({ kind: 'route_closed', routeEpoch: 7, at: 1_797_200_000_000 }))
    enqueue.run('stop_report', JSON.stringify({
      agentPrincipal: AGENT_PRINCIPAL,
      requestId: 'wdXerh_MNHDw2Y71qqqc08',
      routeEpochAtAdmit: 7,
      agentGenerationAtAdmit: 1,
      scope: 'route',
      outcome: 'stopped',
      revocationId: 11,
      settledAt: 1_797_200_000_000
    }))
    enqueue.run('mac_event', JSON.stringify({
      kind: 'agent_closed',
      routeEpoch: 7,
      agentPrincipal: AGENT_PRINCIPAL,
      agentGeneration: 1,
      at: 1_797_200_000_100
    }))
    db.close()
    const pulled: number[] = []
    let refuseClose = true

    const opLog: { op: string; routeEpoch?: number; kind?: string; hasWorkGrant?: boolean }[] = []
    let floorState = {
      routeEpoch: 7,
      minimumAcceptanceEpoch: 8,
      acceptance: 'none' as 'none' | 'current',
      cutoffPending: true,
      companyHost: false
    }

    const platformFetch: typeof fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>
      const op = String(body.operation ?? '')
      const headers = new Headers(init?.headers)

      if (op === 'work_floor_read') {
        expect(headers.get(COMPANY_WORK_FLOOR_HEADER)).toBe('1')

        return Response.json({
          deviceServiceId: body.deviceServiceId,
          ...floorState
        })
      }

      if (op === 'work_sync_pull') {
        opLog.push({ op, routeEpoch: Number(body.routeEpoch) })
        const fromSeq = Number(body.appliedSeq)
        pulled.push(fromSeq)

        return Response.json({
          deviceServiceId: body.deviceServiceId,
          accountId: body.accountId,
          issuedAt: Date.now(),
          fromSeq: Number(body.appliedSeq),
          headSeq: 12,
          entitled: [],
          changes: fromSeq < 12 ? [{ seq: fromSeq + 1, kind: 'agent_removed', scope: 'this_mac',
            agentPrincipal: AGENT_PRINCIPAL, at: Date.now() }] : [],
          hasMore: fromSeq === 10
        })
      }

      if (op === 'work_sync_ack') {
        opLog.push({ op, routeEpoch: Number(body.routeEpoch) })

        return Response.json({
          deviceServiceId: body.deviceServiceId,
          appliedSeq: Number(body.appliedSeq),
          settledSeq: Number(body.settledSeq),
          headSeq: 12
        })
      }

      if (op === 'work_mac_settlements') {
        opLog.push({ op, routeEpoch: Number(body.routeEpoch) })
        const reports = Array.isArray(body.reports) ? body.reports : []
        expect(reports).toMatchObject([{ requestId: 'wdXerh_MNHDw2Y71qqqc08', scope: 'route' }])

        return Response.json({
          deviceServiceId: body.deviceServiceId,
          accepted: reports.length,
          ignored: 0
        })
      }

      if (op === 'work_mac_event') {
        opLog.push({ op, routeEpoch: Number(body.routeEpoch), kind: String(body.kind) })
        if (body.kind === 'route_closed') {
          if (refuseClose) {
            return Response.json({ deviceServiceId: body.deviceServiceId, routeEpoch: 7, routeState: 'open' })
          }
          floorState = { ...floorState, cutoffPending: false }
        }

        return Response.json({
          deviceServiceId: body.deviceServiceId,
          routeEpoch: Number(body.routeEpoch),
          routeState: 'closed'
        })
      }

      if (op === 'work_enroll') {
        const gateId = body.gateId as { deviceServiceId: string; accountId: string; routeEpoch: number }
        const workGrant = body.workGrant as { routeEpoch: number; acceptedAt: number } | undefined
        opLog.push({ op, routeEpoch: gateId.routeEpoch, hasWorkGrant: Boolean(workGrant) })

        if (workGrant) {
          floorState = {
            ...floorState,
            routeEpoch: workGrant.routeEpoch,
            acceptance: 'current',
            cutoffPending: false
          }
        }

        return Response.json({
          deviceServiceId: body.deviceServiceId,
          work: {
            gateId,
            ...(workGrant ? { workGrant } : {})
          }
        })
      }

      if (op === 'work_heartbeat') {
        expect(headers.get(COMPANY_WORK_FLOOR_HEADER)).toBe('1')
        floorState = {
          routeEpoch: 8,
          minimumAcceptanceEpoch: 9,
          acceptance: 'none',
          cutoffPending: true,
          companyHost: false
        }

        return Response.json(
          {
            error: 'fresh_acceptance_required',
            details: { reason: 'fresh_acceptance_required', minimumAcceptanceEpoch: 9 }
          },
          { status: 409 }
        )
      }

      return new Response(null, { status: 404 })
    }

    const work = createMatrixWork({
      userData,
      home: homeDir,
      resources,
      workPreload,
      safeStorage: createFakeSafeStorage(),
      ui: () => undefined,
      ipcMain: {
        handle: (channel, fn) => {
          handlers.set(channel, fn as (event: unknown, value?: unknown) => Promise<unknown>)
        }
      },
      requireUi: () => undefined,
      sessionFromPartition: () => ({ clearStorageData: async () => {}, clearCache: async () => {}, clearAuthCache: async () => {} }) as never,
      model: { baseUrl: () => 'http://127.0.0.1:9/v1', probe: async () => ({ ok: true }) },
      wallet: async () => ({ balances: { available: WORK_MIN_AVAILABLE_MICRO_PROTONS } }),
      scope: () => ({ accountKey: ACCOUNT_KEY, generation: 1 }),
      ownerPrincipal: () => OWNER_PRINCIPAL,
      deviceServiceId: () => HOST_DEVICE_ID,
      deviceEnrollmentEpoch: () => 3,
      localDeviceServiceId: () => HOST_DEVICE_ID,
      deviceServicesEndpoint: () => 'https://api.example.test/api/matrix/v1/device-services',
      bearer: async () => 'owner-bearer',
      companyWorkEnabled: () => false, // Strictly OFF: floor recovery is exempt per Amendment R4-2!
      companyWorkFetch: platformFetch,
      shellMcp: {
        resource: 'https://api.example.test/api/matrix/v1',
        matrixToken: () => 'matrix-token',
        refreshMatrixToken: async () => 'matrix-token'
      },
      prepareChatGptConnect: async () => undefined,
      ownerHost: () => undefined,
      agentMatrixUser: async () => null,
      eligiblePlanAgents: async () => [],
      openProtons: async () => undefined,
      publish: () => undefined,
      closing: () => false,
      log: () => undefined
    })

    const ipc = <T>(payload: unknown): Promise<T> =>
      handlers.get(MATRIX_COMPANY_WORK_IPC.request)!({} as IpcMainInvokeEvent, payload) as Promise<T>

    try {
      const startSpy = vi.spyOn(WorkHost.prototype, 'start')

      // 1. Startup sees floor 8 with pending cutoff at epoch 7 -> Personal Work stays strictly closed!
      await work.activate()
      expect(work.enabled()).toBe(false)
      expect(startSpy).not.toHaveBeenCalled()

      const beforeDrain = await ipc<CompanyWorkHostSnapshot>({ kind: 'hostStatus' })
      expect(beforeDrain.personalFloor).toMatchObject({
        routeEpoch: 7,
        minimumAcceptanceEpoch: 8,
        cutoffPending: true,
        drainRequired: true,
        freshAcceptanceRequired: true
      })

      // 2. Attempting fresh acceptance BEFORE drain is refused!
      await expect(ipc({ kind: 'acceptPersonalFloor' })).rejects.toThrow('work_floor_drain_required')
      expect(work.enabled()).toBe(false)

      // 3. Metadata-only repair (work_enroll WITHOUT workGrant) CANNOT reopen Personal Work!
      await deviceServiceCall({
        endpoint: 'https://api.example.test/api/matrix/v1/device-services',
        bearer: async () => 'owner-bearer',
        fetch: platformFetch
      })('work_enroll', {
        deviceServiceId: HOST_DEVICE_ID,
        socketPath: join(homeDir, '.atum', 'w', 'abcdef012345', 'g'),
        gateId: { deviceServiceId: HOST_DEVICE_ID, accountId: OWNER_PRINCIPAL, routeEpoch: 7 }
      })
      expect(work.enabled()).toBe(false)
      await expect(ipc({ kind: 'acceptPersonalFloor' })).rejects.toThrow('work_floor_drain_required')

      // 4. Execute real production drain at epoch 7 -> strict order: pull -> cutoff_ack -> settlements -> closes -> epoch advance!
      opLog.length = 0
      await expect(ipc({ kind: 'drainPersonalFloor' })).rejects.toThrow('work_floor_route_close_invalid')
      expect(new PersonalRouteJournal(accountRoot).routeEpoch()).toBe(7)
      await expect(ipc({ kind: 'acceptPersonalFloor' })).rejects.toThrow('work_floor_drain_required')
      expect(pulled).toEqual([10, 11])
      expect(work.enabled()).toBe(false)
      expect(opLog).toEqual([
        { op: 'work_sync_pull', routeEpoch: 7 },
        { op: 'work_sync_pull', routeEpoch: 7 },
        { op: 'work_sync_ack', routeEpoch: 7 },
        { op: 'work_mac_settlements', routeEpoch: 7 },
        { op: 'work_sync_ack', routeEpoch: 7 },
        { op: 'work_mac_event', routeEpoch: 7, kind: 'agent_closed' },
        { op: 'work_mac_event', routeEpoch: 7, kind: 'route_closed' }
      ])
      refuseClose = false
      const afterDrain = await ipc<CompanyWorkPersonalFloorSummary>({ kind: 'drainPersonalFloor' })
      expect(afterDrain).toMatchObject({
        routeEpoch: 8,
        minimumAcceptanceEpoch: 8,
        cutoffPending: false,
        drainRequired: false,
        freshAcceptanceRequired: true
      })
      expect(opLog.filter(entry => entry.op === 'work_mac_settlements')).toHaveLength(1)
      expect(work.enabled()).toBe(false)

      // 5. Complete fresh owner acceptance at epoch 8 -> work_enroll WITH workGrant!
      const accepted = await ipc<CompanyWorkPersonalFloorSummary>({ kind: 'acceptPersonalFloor' })
      expect(accepted).toMatchObject({
        routeEpoch: 8,
        minimumAcceptanceEpoch: 8,
        acceptance: 'current',
        drainRequired: false,
        freshAcceptanceRequired: false
      })
      expect(opLog.at(-1)).toEqual({ op: 'work_enroll', routeEpoch: 8, hasWorkGrant: true })
      expect(work.enabled()).toBe(true)

      // 6. Negotiated 409 fresh_acceptance_required during active Personal Work stops Personal Work
      //    and WorkPlanFacts refuses to substitute a metadata-only repair!
      const stopSpy = vi.spyOn(WorkHost.prototype, 'stop').mockResolvedValue(undefined)
      const facts = new WorkPlanFacts(accountRoot)
      const enrollCountBefore = opLog.filter(entry => entry.op === 'work_enroll').length
      const refusalNotified: number[] = []
      const heartbeatOk = await facts.heartbeat(
        {
          account: { key: ACCOUNT_KEY, root: accountRoot, accountId: OWNER_PRINCIPAL },
          deviceServiceId: HOST_DEVICE_ID,
          enrollmentEpoch: 3,
          home: homeDir,
          platform: {
            endpoint: 'https://api.example.test/api/matrix/v1/device-services',
            bearer: async () => 'owner-bearer',
            negotiateWorkFloor: true,
            onWorkFloorRefusal: minEpoch => {
              refusalNotified.push(minEpoch)
            },
            fetch: platformFetch
          }
        },
        'online'
      )
      expect(heartbeatOk).toBe(false)
      expect(refusalNotified).toEqual([9])
      // Prove WorkPlanFacts did NOT attempt a metadata-only work_enroll repair on 409 fresh_acceptance_required!
      expect(opLog.filter(entry => entry.op === 'work_enroll')).toHaveLength(enrollCountBefore)

      // Trigger the same negotiated refusal on main-work's own deviceOptions path via readPersonalFloor after refusal:
      const floor9 = await ipc<CompanyWorkPersonalFloorSummary>({ kind: 'readPersonalFloor' })
      expect(floor9).toMatchObject({
        routeEpoch: 8,
        minimumAcceptanceEpoch: 9,
        cutoffPending: true,
        drainRequired: true,
        freshAcceptanceRequired: true
      })
      expect(work.enabled()).toBe(false)

      // Drain epoch 8 -> accept epoch 9 in strict order to reopen!
      opLog.length = 0
      await ipc({ kind: 'drainPersonalFloor' })
      expect(opLog.every(entry => entry.routeEpoch === 8)).toBe(true)
      expect(opLog.map(entry => entry.op)).toEqual([
        'work_sync_pull',
        'work_sync_ack',
        'work_mac_event'
      ])
      expect(work.enabled()).toBe(false)

      await ipc({ kind: 'acceptPersonalFloor' })
      expect(opLog.at(-1)).toEqual({ op: 'work_enroll', routeEpoch: 9, hasWorkGrant: true })
      expect(work.enabled()).toBe(true)
      stopSpy.mockRestore()
    } finally {
      await work.quit()
    }
  }, 30_000)

  it('Blocker 3: wires idempotent ticket settlement & terminal run closure across completion, failure, stop, and unexpected child crash/exit', async () => {
    const homeDir = makeTempDir('atum-cw-settle-home-')
    const userData = makeTempDir('atum-cw-settle-ud-')
    const { resources, childLogFile } = createRealCompanyChildResources()
    const workPreload = join(userData, 'matrix-work-preload.js')
    writeFileSync(workPreload, '// preload\n', 'utf8')

    const hostKey = createSoftwareDeviceSigner()
    const clientKey = createSoftwareDeviceSigner()
    const authority = createEd25519Authority()

    let envIdFromChild = ''
    const gatewayRequests: { grant: string | null; admissionClass: string | null; authorization: string | null }[] = []
    const settledTickets: { ticketId: string; hostReportedOutcome: string }[] = []
    const closedRuns: { reservationId: string; reason: string }[] = []
    const reservationByRun = new Map<string, string>()
    let signedOut = false
    let failedSettlement: { ticketId: unknown; at: unknown } | undefined

    const platform = await startLocalServer(async (req, res) => {
      const reply = (status: number, body: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json' })
        res.end(JSON.stringify(body))
      }

      if (req.url === '/api/matrix/v1/company-capabilities' && req.method === 'GET') {
        reply(200, {
          schemaVersion: 1,
          companies: {
            [COMPANY_ID]: { contract: COMPANY_WORK_CONTRACT, entitled: true, enabled: true, allowOnce: false }
          }
        })

        return
      }

      if (req.url === '/api/work/company/jwks' && req.method === 'GET') {
        reply(200, authority.jwks)

        return
      }

      if (req.url === '/v1/chat/completions' && req.method === 'POST') {
        gatewayRequests.push({
          grant: (req.headers['x-atum-company-work-grant'] as string) ?? null,
          admissionClass: (req.headers['x-atum-admission-class'] as string) ?? null,
          authorization: (req.headers.authorization as string) ?? null
        })
        reply(200, { id: 'cmpl-cw-1', choices: [{ message: { role: 'assistant', content: 'ok' } }] })

        return
      }

      if (req.url === '/api/matrix/v1/device-services' && req.method === 'POST') {
        const body = await readJsonRequest(req)
        const op = String(body.operation ?? '')

        if (op === 'work_floor_read') {
          reply(200, {
            deviceServiceId: body.deviceServiceId,
            routeEpoch: 1,
            minimumAcceptanceEpoch: null,
            acceptance: 'current',
            cutoffPending: false,
            companyHost: false
          })

          return
        }

        if (op === 'company_work_host_designate') {
          const r = body.request as { homeId: string; environmentId: string }
          envIdFromChild = r.environmentId
          reply(200, {
            designation: {
              id: DESIGNATION_ID,
              epoch: 1,
              agen: 1,
              homeId: r.homeId,
              company: COMPANY_ID,
              companyProject: PROJECT_ID,
              state: 'active',
              memberAuthority: 'reply'
            },
            resumed: false,
            recordedAt: '2026-12-14T01:00:00Z'
          })

          return
        }

        if (op === 'company_work_host_statement_set') {
          reply(200, {
            designationId: DESIGNATION_ID,
            designationEpoch: 1,
            deviceServiceId: HOST_DEVICE_ID,
            enrollmentEpoch: 3,
            environmentId: envIdFromChild,
            expiresAt: Date.now() + 900_000,
            recordedAt: Date.now()
          })

          return
        }

        if (op === 'company_work_host_sync') {
          reply(200, {
            designation: { id: DESIGNATION_ID, epoch: 1, state: 'active', suspendReason: null },
            agen: 1,
            switchRevision: 1,
            fundingState: 'available',
            changes: [],
            serverTime: Math.floor(Date.now() / 1000)
          })

          return
        }

        if (op === 'company_work_ticket_redeem') {
          const { hostProof } = body as { hostProof: { proof: Record<string, unknown>; signature: string } }
          expect(
            verifyCompanyWorkDeviceSignature(hostKey.spkiB64u, companyWorkHostProofBytes(hostProof.proof as never).bytes, hostProof.signature)
          ).toBe(true)

          reply(200, {
            outcome: 'redeemed',
            ticketId: body.ticketId,
            actionId: randomUUID(),
            kind: 'Reply',
            actor: { ref: ACTOR_REF, role: 'member', authority: 'reply' },
            redeemedAt: '2026-12-14T01:01:00Z'
          })

          return
        }

        if (op === 'company_work_ticket_settle') {
          const { hostProof } = body as { hostProof: { proof: Record<string, unknown>; signature: string } }
          expect(
            verifyCompanyWorkDeviceSignature(hostKey.spkiB64u, companyWorkHostProofBytes(hostProof.proof as never).bytes, hostProof.signature)
          ).toBe(true)

          if (!failedSettlement) {
            failedSettlement = { ticketId: body.ticketId, at: body.hostReportedAt }
            reply(503, { error: 'unavailable' })
            return
          }
          if (failedSettlement.ticketId === body.ticketId) {
            expect(body.hostReportedAt).toBe(failedSettlement.at)
          }
          settledTickets.push({
            ticketId: String(body.ticketId),
            hostReportedOutcome: String(body.hostReportedOutcome)
          })
          reply(200, {
            ticketId: body.ticketId,
            settled: true,
            settledAt: '2026-12-14T01:02:00Z',
            hostReportedOutcome: body.hostReportedOutcome,
            hostReportedAt: body.hostReportedAt
          })

          return
        }

        if (op === 'company_work_run_open') {
          const { hostProof } = body as { hostProof: { proof: Record<string, unknown>; signature: string } }
          expect(
            verifyCompanyWorkDeviceSignature(hostKey.spkiB64u, companyWorkHostProofBytes(hostProof.proof as never).bytes, hostProof.signature)
          ).toBe(true)
          expect(body.ceilingMicroProtons).toBe(DEFAULT_COMPANY_WORK_RUN_CEILING_MICRO_PROTONS)

          const runId = String(body.run)
          const reservationId = reservationByRun.get(runId) ?? randomUUID()
          reservationByRun.set(runId, reservationId)
          reply(200, {
            reservationId,
            ceilingMicroProtons: body.ceilingMicroProtons,
            state: 'open',
            grant: `grant_${runId}_${'x'.repeat(Math.max(1, 36 - runId.length))}`.slice(0, 43),
            grantGeneration: 1,
            expiresAt: '2026-12-15T01:00:00Z'
          })

          return
        }

        if (op === 'company_work_run_close') {
          const { hostProof } = body as { hostProof: { proof: Record<string, unknown>; signature: string } }
          expect(
            verifyCompanyWorkDeviceSignature(hostKey.spkiB64u, companyWorkHostProofBytes(hostProof.proof as never).bytes, hostProof.signature)
          ).toBe(true)

          closedRuns.push({
            reservationId: String(body.reservationId),
            reason: String(body.reason)
          })
          reply(200, {
            reservationId: body.reservationId,
            state: 'settled',
            callDeadline: '2026-12-14T01:15:00Z',
            chargedMicroProtons: 12_500,
            releasedMicroProtons: 487_500,
            settledAt: '2026-12-14T01:05:00Z'
          })

          return
        }

        reply(404, { error: 'unknown_op' })

        return
      }

      reply(404, { error: 'not_found' })
    })

    const PLATFORM_HTTPS_ORIGIN = 'https://platform.atum.test'
    const realFetch = globalThis.fetch
    const routedFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url

      if (url.startsWith(`${PLATFORM_HTTPS_ORIGIN}/`)) {
        return realFetch(`${platform.origin}${url.slice(PLATFORM_HTTPS_ORIGIN.length)}`, init)
      }

      if (url === 'https://relay.atumplatform.com/v1/client/environment-link-challenges') {
        return Response.json({ challenge: 'settle-challenge-01' })
      }

      if (url === 'https://relay.atumplatform.com/v1/client/environment-links') {
        const parsedBody = JSON.parse(String(init?.body ?? '{}')) as { proof?: string }
        const envId = String(parsedBody.proof ?? '').replace('signed-link-proof-', '')

        return Response.json({
          ok: true,
          environmentId: envId,
          endpoint: { providerKind: 'cloudflare_tunnel' },
          endpointRuntime: { providerKind: 'cloudflare_tunnel', connectorToken: 'cf-token' },
          relayIssuer: 'https://relay.atumplatform.com',
          cloudUserId: 'cloud-u-2',
          environmentCredential: 'env-cred-2',
          cloudMintPublicKey: 'mint-pub-2'
        })
      }

      return realFetch(input, init)
    }

    const workBearer = async () => 'owner-bearer'
    const work = createMatrixWork({
      userData,
      home: homeDir,
      resources,
      workPreload,
      safeStorage: createFakeSafeStorage(),
      ui: () => undefined,
      ipcMain: {
        handle: (channel, fn) => {
          handlers.set(channel, fn as (event: unknown, value?: unknown) => Promise<unknown>)
        }
      },
      requireUi: () => undefined,
      sessionFromPartition: () => ({ clearStorageData: async () => {}, clearCache: async () => {}, clearAuthCache: async () => {} }) as never,
      model: { baseUrl: () => 'http://127.0.0.1:9/v1', probe: async () => ({ ok: true }) },
      wallet: async () => ({ balances: { available: WORK_MIN_AVAILABLE_MICRO_PROTONS } }),
      scope: () => signedOut ? null : ({ accountKey: ACCOUNT_KEY, generation: 1 }),
      ownerPrincipal: () => OWNER_PRINCIPAL,
      deviceServiceId: () => HOST_DEVICE_ID,
      deviceEnrollmentEpoch: () => 3,
      localDeviceServiceId: () => HOST_DEVICE_ID,
      deviceSigner: () => hostKey.signer,
      deviceServicesEndpoint: () => `${PLATFORM_HTTPS_ORIGIN}/api/matrix/v1/device-services`,
      bearer: workBearer,
      companyWorkEnabled: () => true,
      companyWorkFetchCapabilities: () =>
        fetchCompanyWorkCapabilities({
          url: `${PLATFORM_HTTPS_ORIGIN}/api/matrix/v1/company-capabilities`,
          bearer: workBearer,
          fetch: routedFetch
        }),
      companyWorkGatewayOrigin: () => PLATFORM_HTTPS_ORIGIN,
      companyWorkRunCeilingMicroProtons: () => readCompanyWorkRunCeilingMicroProtons(),
      companyWorkSystemPolicy: () => null,
      companyWorkLaunchRuntime: startCompanyWorkRuntime,
      companyWorkRunWatchIntervalMs: 50,
      companyWorkFetch: routedFetch,
      connectAssertion: async () => 'connect-assertion-jwt',
      shellMcp: {
        resource: `${platform.origin}/api/matrix/v1`,
        matrixToken: () => 'matrix-token',
        refreshMatrixToken: async () => 'matrix-token'
      },
      prepareChatGptConnect: async () => undefined,
      ownerHost: () => undefined,
      agentMatrixUser: async () => null,
      eligiblePlanAgents: async () => [],
      openProtons: async () => undefined,
      publish: () => undefined,
      closing: () => false,
      log: () => undefined
    })

    const ipc = <T>(payload: unknown): Promise<T> =>
      handlers.get(MATRIX_COMPANY_WORK_IPC.request)!({} as IpcMainInvokeEvent, payload) as Promise<T>

    try {
      await work.activate()
      const snapshot = await ipc<CompanyWorkHostSnapshot>({
        kind: 'designateHost',
        company: COMPANY_ID,
        companyProject: PROJECT_ID,
        workProjectId: 'proj_company_01',
        workspaceDigest: WORKSPACE_DIGEST,
        rootDigest: ROOT_DIGEST,
        custodyAttestation: COMPANY_WORK_CUSTODY_ATTESTATION
      })
      const homeId = snapshot.designation!.homeId
      // Run one sync so lastSyncAtMs is fresh for ticket redemption!
      await ipc({ kind: 'syncHost' })

      const launches = readFileSync(childLogFile, 'utf8')
        .trim()
        .split('\n')
        .map(line => JSON.parse(line) as { origin: string; door: string; connectorUrl: string | null })
      const mountedChild = launches.at(-1)!
      const childEnv = (await (await realFetch(`${mountedChild.origin}/test/env`)).json()) as {
        connectorUrl: string
        connectorToken: string
        launchEnv: { ATUM_MANAGED_MODEL_BASE_URL: string; ATUM_MANAGED_MODEL_PROXY_TOKEN: string }
      }

      const makeSignedReplyRedeemBody = async (ticketId: string, threadId: string, text: string) => {
        const iat = Math.floor(Date.now() / 1000)
        const action = {
          actionId: randomUUID(),
          company: COMPANY_ID,
          env: envIdFromChild,
          cgen: 1,
          inc: 1,
          thread: threadId,
          messageId: randomUUID(),
          textSha256: createHash('sha256').update(text, 'utf8').digest('hex'),
          client: { id: CLIENT_DEVICE_ID, epoch: 1, jkt: clientKey.kid, keyPurpose: 'identity' as const },
          host: { id: HOST_DEVICE_ID, epoch: 3, link: 1 },
          designation: { id: DESIGNATION_ID, epoch: 1, agen: 1 },
          iat,
          exp: iat + 120
        }
        const { bytes, sha256 } = companyWorkActionBytes('Reply', action)
        const { sig } = await clientKey.signer.signIdentity(bytes)
        const redeemPayload = CompanyWorkTicketClaimsSchema.parse({
          iss: PLATFORM_HTTPS_ORIGIN,
          sub: ACTOR_REF,
          aud: `atum-company-work:${HOST_DEVICE_ID}`,
          jti: randomUUID(),
          iat,
          exp: iat + 120,
          space: 'company',
          purpose: 'Reply',
          company: COMPANY_ID,
          designation: { id: DESIGNATION_ID, epoch: 1, agen: 1 },
          host: { id: HOST_DEVICE_ID, epoch: 3, link: 1 },
          env: envIdFromChild,
          cgen: 1,
          inc: 1,
          authority: 'reply',
          actor: { ref: ACTOR_REF, role: 'member', authority: 'reply' },
          client: { id: CLIENT_DEVICE_ID, epoch: 1, kind: 'desktop', jkt: clientKey.kid },
          cnf: { purpose: 'identity', jkt: clientKey.kid, jwk: clientKey.jwk },
          act: { ticket: ticketId, actionId: action.actionId, digest: sha256 },
          stampedAt: '2026-12-14T01:00:00Z'
        })
        const ticket = authority.signJwt(redeemPayload)

        return { kind: 'Reply', ticket, action, sig, text }
      }

      const callConnector = (path: string, body: unknown) =>
        realFetch(`${childEnv.connectorUrl}${path}`, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${childEnv.connectorToken}`,
            'content-type': 'application/json'
          },
          body: JSON.stringify(body)
        })

      // 0. Gate G-ACP: AllowOnce & Answer stay strictly refused 403 kind_not_enabled!
      expect((await callConnector('/company-redeem', { kind: 'AllowOnce', ticket: 'x', action: {}, sig: 'y' })).status).toBe(403)
      expect((await callConnector('/company-redeem', { kind: 'Answer', ticket: 'x', action: {}, sig: 'y' })).status).toBe(403)

      // 1. NORMAL COMPLETION: redeem -> openRun -> model proxy call -> SQLite projection transitions to 'completed'
      const ticketComplete = randomUUID()
      expect((await callConnector('/company-redeem', await makeSignedReplyRedeemBody(ticketComplete, 'thr_1', 'run tests'))).status).toBe(200)
      const open1 = await callConnector('/company-run-open', {
        homeId,
        designation: DESIGNATION_ID,
        designationEpoch: 1,
        threadId: 'thr_1',
        runId: 'run_complete_1',
        origin: { kind: 'ticket', ticket: ticketComplete }
      })
      expect(open1.status).toBe(200)
      const res1 = ((await open1.json()) as { reservationId: string }).reservationId

      // Reservation response alone does NOT establish terminal closure!
      expect(closedRuns).toHaveLength(0)
      expect(settledTickets).toHaveLength(0)

      // Write active run in real child SQLite and make a real Company Proxy call (verifying zero personal bearer!)
      await realFetch(`${mountedChild.origin}/test/run-state`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId: 'sess_complete_1', runId: 'run_complete_1', threadId: 'thr_1', status: 'running' })
      })
      const proxyRes = await realFetch(`${childEnv.launchEnv.ATUM_MANAGED_MODEL_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${childEnv.launchEnv.ATUM_MANAGED_MODEL_PROXY_TOKEN}`,
          'content-type': 'application/json',
          'x-atum-session-id': 'sess_complete_1'
        },
        body: JSON.stringify({ model: 'atum-managed:default', messages: [{ role: 'user', content: 'hi' }] })
      })
      expect(proxyRes.status).toBe(200)
      expect(gatewayRequests).toHaveLength(1)
      expect(gatewayRequests[0]!.admissionClass).toBe('company-work')
      expect(gatewayRequests[0]!.grant).toBeTruthy()
      expect(gatewayRequests[0]!.authorization).toBeNull()

      // Transition run to 'completed' in SQLite -> watcher closes reservation & settles ticket automatically!
      await realFetch(`${mountedChild.origin}/test/run-state`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId: 'sess_complete_1', runId: 'run_complete_1', threadId: 'thr_1', status: 'completed' })
      })
      await vi.waitFor(() => {
        expect(closedRuns).toContainEqual({ reservationId: res1, reason: 'completed' })
        expect(settledTickets).toContainEqual({ ticketId: ticketComplete, hostReportedOutcome: 'started' })
      })

      // Idempotency: re-posting /company-run-close and /company-ticket-settle returns 200 with ZERO duplicate Platform writes!
      const closeCountBefore = closedRuns.length
      const settleCountBefore = settledTickets.length
      expect((await callConnector('/company-run-close', { reservationId: res1, reason: 'completed' })).status).toBe(200)
      expect((await callConnector('/company-ticket-settle', { ticketId: ticketComplete, hostReportedOutcome: 'started' })).status).toBe(200)
      expect(closedRuns.length).toBe(closeCountBefore)
      expect(settledTickets.length).toBe(settleCountBefore)

      // 2. FAILURE: redeem -> openRun -> direct /company-run-close (reason: 'failed') closes & settles idempotently!
      const ticketFail = randomUUID()
      expect((await callConnector('/company-redeem', await makeSignedReplyRedeemBody(ticketFail, 'thr_2', 'failing task'))).status).toBe(200)
      const open2 = await callConnector('/company-run-open', {
        homeId,
        designation: DESIGNATION_ID,
        designationEpoch: 1,
        threadId: 'thr_2',
        runId: 'run_fail_2',
        origin: { kind: 'ticket', ticket: ticketFail }
      })
      const res2 = ((await open2.json()) as { reservationId: string }).reservationId
      expect((await callConnector('/company-run-close', { runId: 'run_fail_2', reason: 'failed' })).status).toBe(200)
      expect(closedRuns).toContainEqual({ reservationId: res2, reason: 'failed' })
      expect(settledTickets).toContainEqual({ ticketId: ticketFail, hostReportedOutcome: 'failed' })

      // 3. STOP / CANCELLATION: redeem -> openRun -> explicit ticket settle ('stopped') + SQLite 'cancelled' -> closes with 'stopped'!
      const ticketStop = randomUUID()
      expect((await callConnector('/company-redeem', await makeSignedReplyRedeemBody(ticketStop, 'thr_3', 'stop me'))).status).toBe(200)
      const open3 = await callConnector('/company-run-open', {
        homeId,
        designation: DESIGNATION_ID,
        designationEpoch: 1,
        threadId: 'thr_3',
        runId: 'run_stop_3',
        origin: { kind: 'ticket', ticket: ticketStop }
      })
      const res3 = ((await open3.json()) as { reservationId: string }).reservationId
      await realFetch(`${mountedChild.origin}/test/run-state`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId: 'sess_stop_3', runId: 'run_stop_3', threadId: 'thr_3', status: 'cancelled' })
      })
      await vi.waitFor(() => {
        expect(closedRuns).toContainEqual({ reservationId: res3, reason: 'stopped' })
        expect(settledTickets).toContainEqual({ ticketId: ticketStop, hostReportedOutcome: 'stopped' })
      })

      // 4. UNEXPECTED CHILD CRASH / EXIT while a run is active -> closes active reservation ('failed'), settles unsettled ticket ('failed'), and seals host!
      const ticketCrash = randomUUID()
      expect((await callConnector('/company-redeem', await makeSignedReplyRedeemBody(ticketCrash, 'thr_4', 'crash mid-run'))).status).toBe(200)
      const open4 = await callConnector('/company-run-open', {
        homeId,
        designation: DESIGNATION_ID,
        designationEpoch: 1,
        threadId: 'thr_4',
        runId: 'run_crash_4',
        origin: { kind: 'ticket', ticket: ticketCrash }
      })
      const res4 = ((await open4.json()) as { reservationId: string }).reservationId
      await realFetch(`${mountedChild.origin}/test/run-state`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId: 'sess_crash_4', runId: 'run_crash_4', threadId: 'thr_4', status: 'running' })
      })

      // Crash the real child process unexpectedly while run_crash_4 is still running!
      await realFetch(`${mountedChild.origin}/test/crash`, { method: 'POST' })

      await vi.waitFor(
        () => {
          expect(closedRuns).toContainEqual({ reservationId: res4, reason: 'failed' })
          expect(settledTickets).toContainEqual({ ticketId: ticketCrash, hostReportedOutcome: 'failed' })
        },
        { timeout: 10_000 }
      )
      await vi.waitFor(async () => {
        const afterCrash = await ipc<CompanyWorkHostSnapshot>({ kind: 'hostStatus', companyId: COMPANY_ID })
        expect(afterCrash.hostMode).toBe('suspended')
      })

      // Launch again and prove both terminal reports survive concurrent Electron account teardown.
      await ipc({ kind: 'syncHost' })
      const last = JSON.parse(readFileSync(childLogFile, 'utf8').trim().split('\n').at(-1)!)
      Object.assign(childEnv, await (await realFetch(`${last.origin}/test/env`)).json())
      const ticketQuit = randomUUID()
      expect((await callConnector('/company-redeem', await makeSignedReplyRedeemBody(ticketQuit, 'thr_5', 'quit'))).status).toBe(200)
      const openQuit = await callConnector('/company-run-open', {
        homeId, designation: DESIGNATION_ID, designationEpoch: 1, threadId: 'thr_5', runId: 'run_quit',
        origin: { kind: 'ticket', ticket: ticketQuit }
      })
      expect(openQuit.status).toBe(200)
      const quitting = work.quit()
      signedOut = true
      await quitting
      expect(closedRuns.filter(row => row.reservationId === reservationByRun.get('run_quit')))
        .toEqual([{ reservationId: reservationByRun.get('run_quit'), reason: 'host_shutdown' }])
      expect(settledTickets.filter(row => row.ticketId === ticketQuit))
        .toEqual([{ ticketId: ticketQuit, hostReportedOutcome: 'stopped' }])

      // Verify canonical JSON helper still deterministic alongside live tests
      expect(companyWorkCanonicalJson({ b: 1, a: 2 })).toBe('{"a":2,"b":1}')
      expect(computeCompanyWorkProfileDigest()).toMatch(/^[a-f0-9]{64}$/u)
    } finally {
      if (!signedOut) {await work.quit()}
    }
  }, 60_000)

  it('wires all production Company Work composition ports in electron/matrix/main.ts while keeping rollout default OFF', () => {
    const mainSource = readFileSync(join(__dirname, 'main.ts'), 'utf8')
    const callStart = mainSource.indexOf('work = createMatrixWork({')
    expect(callStart).toBeGreaterThan(-1)
    const callSlice = mainSource.slice(callStart, callStart + 4_500)

    expect(callSlice).toContain('companyWorkFetchCapabilities:')
    expect(callSlice).toContain('/company-capabilities')
    expect(callSlice).toContain('companyWorkGatewayOrigin:')
    expect(callSlice).toContain('companyWorkRunCeilingMicroProtons:')
    expect(callSlice).toContain('companyWorkSystemPolicy:')
    expect(callSlice).toContain('companyWorkLaunchRuntime: startCompanyWorkRuntime')
    expect(callSlice).not.toContain('companyWorkEnabled: () => true')
  })
})
