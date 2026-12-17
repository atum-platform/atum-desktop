import { sign as cryptoSign, generateKeyPairSync } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { parseMatrixWorkPhoneRequest } from '../../../shared/matrix-work-phone'
import type { DeviceSigner } from '../../matrix/device/device-key'
import { ConnectorHttp } from '../connector/http'
import type { ConnectorService } from '../connector/service'
import { workSessionPaths } from '../session/paths'
import { WorkManagedLinkOwner } from '../sidecar/managed-link'
import type { SecretStore } from '../sidecar/t3-mcp-session'

import {
  WORK_PHONE_SWITCHES_STORE_KEY,
  WORK_PHONE_WORKSPACE_SECRET_STORE_KEY
} from './classification'
import {
  clearPendingWorkPhoneErase,
  eraseAccountWorkPhoneActions,
  readPendingWorkPhoneErase,
  recordPendingWorkPhoneErase
} from './erase'
import { WORK_PHONE_GRANTS_STORE_KEY } from './grant-store'
import type { DoorLocalIdentity, HostStatementLifecycleReason } from './host-statement'
import { WorkPhoneOwnerSessionRegistrar } from './owner-session'
import {
  computeWorkPhonePairingCode,
  environmentKeyIdFromPem,
  normalizeEnvironmentPublicKeyPem,
  WORK_PHONE_ASSERTION_TYP,
  WORK_PHONE_DOOR_PREFIX,
  workPhoneKeyId,
  workPhoneKeyIdFromB64u
} from './protocol'
import {
  isWorkPhoneManagedMac,
  type LocalWorkProject,
  MACOS_MANAGED_PREFERENCES_PATH,
  managedPolicyFilePath,
  readLocalWorkProjects,
  WORK_PHONE_MANAGED_POLICY_ENV,
  type WorkPhonePlatformOperation,
  WorkPhoneRuntime,
  type WorkPhoneRuntimeBinding
} from './runtime'

const OWNER_ID = '67000000-0000-4000-8000-0000000000a1'
const DEVICE_ID = '67000000-0000-4000-8000-0000000000d1'
const ENV_ID = '67000000-0000-4000-8000-0000000000e1'
const PHONE_ID = '67000000-0000-4000-8000-0000000000f1'
const PHONE_ID_2 = '67000000-0000-4000-8000-0000000000f2'
const JTI_ID = '67000000-0000-4000-8000-0000000000b9'
const PLATFORM_ORIGIN = 'https://api.atum.test'
const ACCOUNT_KEY = 'a'.repeat(64)

function createMemorySecretStore(): SecretStore & { map: Map<string, string> } {
  const map = new Map<string, string>()

  return {
    map,
    get: key => map.get(key),
    set: (key, value) => void map.set(key, value),
    delete: key => void map.delete(key)
  }
}

function createCryptoHarness() {
  const macId = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const macApp = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const macIdDer = macId.publicKey.export({ type: 'spki', format: 'der' })
  const macAppDer = macApp.publicKey.export({ type: 'spki', format: 'der' })
  const macIdSpki = macIdDer.toString('base64url')
  const macAppSpki = macAppDer.toString('base64url')

  const phoneId = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const phoneApp = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const phoneIdSpki = phoneId.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url')
  const phoneAppSpki = phoneApp.publicKey.export({ type: 'spki', format: 'der' }).toString('base64url')
  const phoneIdKid = workPhoneKeyIdFromB64u(phoneIdSpki)!

  const envKey = generateKeyPairSync('ed25519')
  const envPem = normalizeEnvironmentPublicKeyPem(envKey.publicKey.export({ type: 'spki', format: 'pem' }).toString())
  const envKeyId = environmentKeyIdFromPem(envPem)

  const jwksKey = generateKeyPairSync('ed25519')
  const jwksPublicJwk = jwksKey.publicKey.export({ format: 'jwk' }) as { x: string }
  const jwksKid = 'phone-assertion-kid-1'

  const signer: DeviceSigner = {
    publicKeys: async () => ({
      identity: { kid: workPhoneKeyId(macIdDer), spki: macIdSpki },
      approval: { kid: workPhoneKeyId(macAppDer), spki: macAppSpki }
    }),
    signIdentity: async bytes => ({
      kid: workPhoneKeyId(macIdDer),
      sig: cryptoSign('sha256', bytes, { key: macId.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')
    }),
    signEnrollment: async bytes => ({
      kid: workPhoneKeyId(macAppDer),
      sig: cryptoSign('sha256', bytes, { key: macApp.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')
    }),
    approve: async bytes => ({
      kid: workPhoneKeyId(macAppDer),
      sig: cryptoSign('sha256', bytes, { key: macApp.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')
    })
  }

  const identity: DoorLocalIdentity = {
    environmentId: ENV_ID,
    environmentKeyPem: envPem,
    environmentKeyId: envKeyId
  }

  const countersign = async (_child: unknown, digestHex: string): Promise<string> =>
    cryptoSign(null, Buffer.from(digestHex, 'hex'), envKey.privateKey).toString('base64url')

  const signAssertion = (claims: Record<string, unknown>): string => {
    const headerB64 = Buffer.from(
      JSON.stringify({ alg: 'EdDSA', typ: WORK_PHONE_ASSERTION_TYP, kid: jwksKid }),
      'utf8'
    ).toString('base64url')
    const payloadB64 = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url')
    const sig = cryptoSign(null, Buffer.from(`${headerB64}.${payloadB64}`, 'ascii'), jwksKey.privateKey).toString('base64url')

    return `${headerB64}.${payloadB64}.${sig}`
  }

  return {
    signer,
    macIdSpki,
    phoneIdSpki,
    phoneAppSpki,
    phoneIdKid,
    identity,
    countersign,
    jwksDoc: {
      keys: [{ kty: 'OKP', crv: 'Ed25519', x: jwksPublicJwk.x, kid: jwksKid, alg: 'EdDSA', use: 'sig' }]
    },
    signAssertion
  }
}

describe('parseMatrixWorkPhoneRequest', () => {
  it('validates all 7 closed request kinds and rejects malformed or extra-key payloads', () => {
    const sampleSpki = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
    const sampleAppSpki = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB'

    expect(parseMatrixWorkPhoneRequest({ kind: 'status' })).toEqual({ kind: 'status' })
    expect(parseMatrixWorkPhoneRequest({ kind: 'listPhones' })).toEqual({ kind: 'listPhones' })
    expect(
      parseMatrixWorkPhoneRequest({
        kind: 'confirmPhone',
        phoneId: PHONE_ID,
        phoneEpoch: 1,
        identityKey: sampleSpki,
        approvalKey: sampleAppSpki,
        reply: true,
        decide: false
      })
    ).toEqual({
      kind: 'confirmPhone',
      phoneId: PHONE_ID,
      phoneEpoch: 1,
      identityKey: sampleSpki,
      approvalKey: sampleAppSpki,
      reply: true,
      decide: false
    })
    expect(
      parseMatrixWorkPhoneRequest({
        kind: 'confirmPhone',
        phoneId: PHONE_ID,
        phoneEpoch: 2,
        identityKey: sampleSpki,
        approvalKey: sampleAppSpki,
        enrollmentEpoch: 3,
        pairingCode: '042918',
        reply: false,
        decide: true
      })
    ).toEqual({
      kind: 'confirmPhone',
      phoneId: PHONE_ID,
      phoneEpoch: 2,
      identityKey: sampleSpki,
      approvalKey: sampleAppSpki,
      enrollmentEpoch: 3,
      pairingCode: '042918',
      reply: false,
      decide: true
    })
    expect(parseMatrixWorkPhoneRequest({ kind: 'updatePhoneGrants', phoneId: PHONE_ID, reply: false, decide: true })).toEqual({
      kind: 'updatePhoneGrants',
      phoneId: PHONE_ID,
      reply: false,
      decide: true
    })
    expect(parseMatrixWorkPhoneRequest({ kind: 'removePhone', phoneId: PHONE_ID })).toEqual({
      kind: 'removePhone',
      phoneId: PHONE_ID
    })
    expect(parseMatrixWorkPhoneRequest({ kind: 'attestPersonalProject', projectId: 'proj-alpha' })).toEqual({
      kind: 'attestPersonalProject',
      projectId: 'proj-alpha'
    })
    expect(parseMatrixWorkPhoneRequest({ kind: 'setProjectPhoneSwitch', projectId: 'proj-alpha', enabled: true })).toEqual({
      kind: 'setProjectPhoneSwitch',
      projectId: 'proj-alpha',
      enabled: true
    })

    // Rejections
    expect(parseMatrixWorkPhoneRequest(null)).toBeNull()
    expect(parseMatrixWorkPhoneRequest({ kind: 'status', extra: 1 })).toBeNull()
    // Missing key-epoch binding fields on confirmPhone must be rejected.
    expect(parseMatrixWorkPhoneRequest({ kind: 'confirmPhone', phoneId: PHONE_ID, reply: true, decide: false })).toBeNull()
    expect(
      parseMatrixWorkPhoneRequest({
        kind: 'confirmPhone',
        phoneId: PHONE_ID,
        phoneEpoch: 0,
        identityKey: sampleSpki,
        approvalKey: sampleAppSpki,
        reply: true,
        decide: false
      })
    ).toBeNull()
    expect(
      parseMatrixWorkPhoneRequest({
        kind: 'confirmPhone',
        phoneId: 'NOT-A-UUID',
        phoneEpoch: 1,
        identityKey: sampleSpki,
        approvalKey: sampleAppSpki,
        reply: true,
        decide: false
      })
    ).toBeNull()
    expect(
      parseMatrixWorkPhoneRequest({
        kind: 'confirmPhone',
        phoneId: PHONE_ID,
        phoneEpoch: 1,
        identityKey: sampleSpki,
        approvalKey: sampleAppSpki,
        reply: 'yes',
        decide: false
      })
    ).toBeNull()
    expect(
      parseMatrixWorkPhoneRequest({
        kind: 'confirmPhone',
        phoneId: PHONE_ID,
        phoneEpoch: 1,
        identityKey: sampleSpki,
        approvalKey: sampleAppSpki,
        pairingCode: '12345',
        reply: true,
        decide: false
      })
    ).toBeNull()
    expect(
      parseMatrixWorkPhoneRequest({
        kind: 'confirmPhone',
        phoneId: PHONE_ID,
        phoneEpoch: 1,
        identityKey: sampleSpki,
        approvalKey: sampleAppSpki,
        extra: true,
        reply: true,
        decide: false
      })
    ).toBeNull()
    expect(parseMatrixWorkPhoneRequest({ kind: 'attestPersonalProject', projectId: '../escape' })).toBeNull()
    expect(parseMatrixWorkPhoneRequest({ kind: 'setProjectPhoneSwitch', projectId: 'proj-alpha', enabled: 1 })).toBeNull()
    expect(parseMatrixWorkPhoneRequest({ kind: 'unknown' })).toBeNull()
  })
})

describe('isWorkPhoneManagedMac', () => {
  const enoent = (path: string) => {
    const err = new Error(`ENOENT: ${path}`) as NodeJS.ErrnoException
    err.code = 'ENOENT'

    return err
  }

  const eacces = (path: string) => {
    const err = new Error(`EACCES: ${path}`) as NodeJS.ErrnoException
    err.code = 'EACCES'

    return err
  }

  it('matches Work real managed policy files and macOS managed preferences plists and fails closed on stat errors', () => {
    expect(managedPolicyFilePath('darwin')).toBe('/Library/Application Support/T3Code/policy.json')
    expect(managedPolicyFilePath('win32')).toBe('C:\\Program Files\\T3Code\\policy.json')
    expect(managedPolicyFilePath('linux')).toBe('/etc/t3code/policy.json')
    expect(MACOS_MANAGED_PREFERENCES_PATH).toBe('/Library/Managed Preferences/com.t3tools.t3code.plist')

    // All missing (ENOENT) -> unmanaged
    expect(
      isWorkPhoneManagedMac({
        env: {},
        platform: 'darwin',
        username: 'alice',
        stat: p => {
          throw enoent(p)
        }
      })
    ).toBe(false)

    // Explicit test override env hook -> managed
    expect(
      isWorkPhoneManagedMac({
        env: { [WORK_PHONE_MANAGED_POLICY_ENV]: '1' },
        platform: 'darwin',
        username: 'alice',
        stat: p => {
          throw enoent(p)
        }
      })
    ).toBe(true)

    // Nonexistent legacy managed-settings.json is NOT a policy source
    expect(
      isWorkPhoneManagedMac({
        env: {},
        platform: 'darwin',
        username: 'alice',
        stat: p => {
          if (p.includes('managed-settings.json')) {
            return {}
          }
          throw enoent(p)
        }
      })
    ).toBe(false)

    // Real darwin policy.json -> managed
    expect(
      isWorkPhoneManagedMac({
        env: {},
        platform: 'darwin',
        username: 'alice',
        stat: p => {
          if (p === '/Library/Application Support/T3Code/policy.json') {
            return {}
          }
          throw enoent(p)
        }
      })
    ).toBe(true)

    // Real win32 policy.json -> managed
    expect(
      isWorkPhoneManagedMac({
        env: {},
        platform: 'win32',
        stat: p => {
          if (p === 'C:\\Program Files\\T3Code\\policy.json') {
            return {}
          }
          throw enoent(p)
        }
      })
    ).toBe(true)

    // Real linux policy.json -> managed
    expect(
      isWorkPhoneManagedMac({
        env: {},
        platform: 'linux',
        stat: p => {
          if (p === '/etc/t3code/policy.json') {
            return {}
          }
          throw enoent(p)
        }
      })
    ).toBe(true)

    // Real macOS system managed preferences plist -> managed
    expect(
      isWorkPhoneManagedMac({
        env: {},
        platform: 'darwin',
        username: 'alice',
        stat: p => {
          if (p === '/Library/Managed Preferences/com.t3tools.t3code.plist') {
            return {}
          }
          throw enoent(p)
        }
      })
    ).toBe(true)

    // Real macOS per-user managed preferences plist -> managed
    expect(
      isWorkPhoneManagedMac({
        env: {},
        platform: 'darwin',
        username: 'alice',
        stat: p => {
          if (p === '/Library/Managed Preferences/alice/com.t3tools.t3code.plist') {
            return {}
          }
          throw enoent(p)
        }
      })
    ).toBe(true)

    // Permission / unreadable stat error (EACCES) -> fail closed as managed = true
    expect(
      isWorkPhoneManagedMac({
        env: {},
        platform: 'darwin',
        username: 'alice',
        stat: p => {
          if (p === '/Library/Managed Preferences/com.t3tools.t3code.plist') {
            throw eacces(p)
          }
          throw enoent(p)
        }
      })
    ).toBe(true)

    // Unexpected non-ENOENT error on policy.json -> fail closed as managed = true
    expect(
      isWorkPhoneManagedMac({
        env: {},
        platform: 'darwin',
        username: 'alice',
        stat: p => {
          if (p === '/Library/Application Support/T3Code/policy.json') {
            throw new Error('disk io error')
          }
          throw enoent(p)
        }
      })
    ).toBe(true)
  })
})

describe('WorkPhoneRuntime', () => {
  const roots: string[] = []
  const connectors: ConnectorHttp[] = []

  afterEach(async () => {
    for (const c of connectors.splice(0)) {
      await c.close().catch(() => undefined)
    }

    for (const root of roots.splice(0)) {
      rmSync(root, { force: true, recursive: true })
    }

    vi.restoreAllMocks()
  })

  function createHarness(overrides: {
    enabled?: boolean
    managed?: boolean
    projects?: LocalWorkProject[]
    ownerSessionStatus?: number
    platformOverride?: (op: WorkPhonePlatformOperation, body: Record<string, unknown>) => Promise<unknown>
  } = {}) {
    const root = mkdtempSync(join(tmpdir(), 'wpr-'))
    roots.push(root)
    const fx = createCryptoHarness()
    const secretStore = createMemorySecretStore()
    const managedLink = new WorkManagedLinkOwner()
    const rpcCalls: { op: WorkPhonePlatformOperation; body: Record<string, unknown> }[] = []
    const doorRequests: { method: string; url: string; auth: string | null; body: unknown }[] = []

    let enabled = overrides.enabled ?? true
    let managed = overrides.managed ?? false
    let nowMs = 1_797_140_000_000
    let classGenCounter = 0
    const platformClassifications: Record<string, unknown>[] = []
    let directoryPhones: Record<string, unknown>[] = [
      {
        phoneId: PHONE_ID,
        displayName: 'Owner iPhone',
        identityKey: fx.phoneIdSpki,
        approvalKey: fx.phoneAppSpki,
        epoch: 1,
        state: 'active'
      }
    ]
    let currentProjects: LocalWorkProject[] = overrides.projects ?? [
      { projectId: 'proj-alpha', title: 'Alpha', canonicalWorkspaceRoot: join(root, 'alpha') }
    ]

    let binding: WorkPhoneRuntimeBinding | undefined = {
      accountKey: ACCOUNT_KEY,
      accountGeneration: 1,
      root,
      owner: OWNER_ID,
      deviceServiceId: DEVICE_ID,
      enrollmentEpoch: 3,
      routeEpoch: 7,
      verifiedChild: {
        id: 'child-1',
        origin: 'http://127.0.0.1:41001',
        connectorToken: 'connector-secret-1'
      },
      enrollmentActive: true,
      managed
    }

    const customFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const method = (init?.method ?? 'GET').toUpperCase()
      const headers = new Headers(init?.headers)

      if (url === `${PLATFORM_ORIGIN}/api/work/phone/jwks`) {
        return new Response(JSON.stringify(fx.jwksDoc), { status: 200, headers: { 'content-type': 'application/json' } })
      }

      if (url.endsWith('/api/connect/link-state')) {
        return new Response(
          JSON.stringify({ linked: true, linkRevoked: false, tunnelHostname: 'mac-a.work-tunnel.atum.test' }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      }

      if (url.endsWith('/api/auth/session')) {
        return new Response(
          JSON.stringify({ authenticated: true, sessionId: 'owner-sess-123' }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      }

      if (url.includes(`${WORK_PHONE_DOOR_PREFIX}/local/owner-session`)) {
        const parsedBody = typeof init?.body === 'string' ? JSON.parse(init.body) : null
        doorRequests.push({ method, url, auth: headers.get('authorization'), body: parsedBody })

        return new Response(JSON.stringify({ ok: true }), {
          status: overrides.ownerSessionStatus ?? 200,
          headers: { 'content-type': 'application/json' }
        })
      }

      return new Response('not found', { status: 404 })
    })

    const runtime = new WorkPhoneRuntime({
      isEnabled: () => enabled,
      isManaged: () => managed,
      getBinding: () => (binding ? { ...binding, managed } : undefined),
      platformOrigin: () => PLATFORM_ORIGIN,
      deviceSigner: () => fx.signer,
      managedLink,
      secretStore: () => secretStore,
      ownerFetchFor: () => customFetch,
      callPlatform: async (op, body) => {
        rpcCalls.push({ op, body })

        if (overrides.platformOverride) {
          return overrides.platformOverride(op, body)
        }

        if (op === 'work_phone_directory_read') {
          return { phones: directoryPhones }
        }

        if (op === 'work_project_classifications_read') {
          return { generation: classGenCounter, records: platformClassifications }
        }

        if (op === 'work_project_classify') {
          const att = body.attestation as {
            deviceServiceId: string
            environmentId: string
            projectId: string
            workspaceDigest: string
          }
          classGenCounter += 1
          const record = {
            deviceServiceId: att.deviceServiceId,
            environmentId: att.environmentId,
            projectId: att.projectId,
            workspaceDigest: att.workspaceDigest,
            classification: 'personal',
            basis: 'owner_attested',
            generation: classGenCounter,
            attestedAt: new Date(nowMs).toISOString(),
            updatedAt: new Date(nowMs).toISOString()
          }
          platformClassifications.push(record)

          return { record }
        }

        return { ok: true }
      },
      readIdentity: async () => fx.identity,
      countersign: fx.countersign,
      listProjects: () => currentProjects,
      fetch: customFetch,
      now: () => nowMs
    })

    return {
      root,
      fx,
      runtime,
      secretStore,
      managedLink,
      rpcCalls,
      doorRequests,
      setEnabled: (v: boolean) => { enabled = v },
      setManaged: (v: boolean) => { managed = v },
      setBinding: (next: WorkPhoneRuntimeBinding | undefined) => { binding = next },
      setDirectory: (phones: Record<string, unknown>[]) => { directoryPhones = phones },
      setProjects: (next: LocalWorkProject[]) => { currentProjects = next },
      advanceNow: (ms: number) => { nowMs += ms },
      nowMs: () => nowMs
    }
  }

  it('stays completely off by default: no door env, no connector handlers, zero RPCs, IPC fails closed', async () => {
    const h = createHarness({ enabled: false })

    expect(h.runtime.isActive()).toBe(false)
    expect(h.runtime.sidecarEnvironment()).toEqual({})
    expect(h.runtime.connectorHandlers()).toBeUndefined()
    expect(await h.runtime.start()).toBeUndefined()
    expect(h.rpcCalls).toEqual([])
    expect(h.runtime.status()).toEqual({
      enabled: false,
      managed: false,
      bound: false,
      pairedPhones: [],
      projects: [],
      statement: { active: false, grantCount: 0, classGen: 0 }
    })

    await expect(h.runtime.listPhones()).rejects.toThrow('work_phone_disabled')
    await expect(
      h.runtime.confirmPhone({
        phoneId: PHONE_ID,
        phoneEpoch: 1,
        identityKey: h.fx.phoneIdSpki,
        approvalKey: h.fx.phoneAppSpki,
        reply: false,
        decide: false
      })
    ).rejects.toThrow('work_phone_disabled')
    await expect(h.runtime.attestPersonalProject({ projectId: 'proj-alpha' })).rejects.toThrow('work_phone_disabled')
    await expect(h.runtime.setProjectPhoneSwitch({ projectId: 'proj-alpha', enabled: true })).rejects.toThrow('work_phone_disabled')
    expect(h.rpcCalls).toEqual([])
  })

  it('reports the one flag-OFF status shape on a managed Mac, so Settings draws no phone chrome at all', async () => {
    const h = createHarness({ enabled: false, managed: true })

    expect(h.runtime.status()).toEqual({
      enabled: false,
      managed: false,
      bound: false,
      pairedPhones: [],
      projects: [],
      statement: { active: false, grantCount: 0, classGen: 0 }
    })
    await expect(h.runtime.listPhones()).rejects.toThrow('work_phone_disabled')
    expect(h.rpcCalls).toEqual([])
  })

  it('fails closed on managed Macs (C2) even when ATUM_WORK_PHONE_ENABLED is true', async () => {
    const h = createHarness({ enabled: true, managed: true })

    expect(h.runtime.isActive()).toBe(false)
    expect(h.runtime.sidecarEnvironment()).toEqual({})
    expect(h.runtime.connectorHandlers()).toBeUndefined()
    expect(await h.runtime.start()).toBeUndefined()
    expect(h.rpcCalls).toEqual([])
    expect(h.runtime.status()).toEqual({
      enabled: false,
      managed: true,
      bound: false,
      pairedPhones: [],
      projects: [],
      statement: { active: false, grantCount: 0, classGen: 0 }
    })

    await expect(h.runtime.listPhones()).rejects.toThrow('work_phone_managed_restricted')
    await expect(
      h.runtime.confirmPhone({
        phoneId: PHONE_ID,
        phoneEpoch: 1,
        identityKey: h.fx.phoneIdSpki,
        approvalKey: h.fx.phoneAppSpki,
        reply: true,
        decide: false
      })
    ).rejects.toThrow('work_phone_managed_restricted')
    await expect(h.runtime.attestPersonalProject({ projectId: 'proj-alpha' })).rejects.toThrow('work_phone_managed_restricted')
    await expect(h.runtime.setProjectPhoneSwitch({ projectId: 'proj-alpha', enabled: true })).rejects.toThrow('work_phone_managed_restricted')
    expect(h.rpcCalls).toEqual([])
  })

  it('drives pairing, attestation, separate phone switch, live ConnectorHttp admission & scope wakeups', async () => {
    const h = createHarness({ enabled: true, managed: false })

    expect(h.runtime.sidecarEnvironment()).toEqual({ ATUM_WORK_PHONE_DOOR: '1' })
    const handlers = h.runtime.connectorHandlers()
    expect(handlers).toBeDefined()

    const connectorSecret = 'connector-secret-1'
    const fakeService = { ask: vi.fn(), cancel: vi.fn() } as unknown as ConnectorService
    const http = new ConnectorHttp(fakeService, connectorSecret, undefined, undefined, handlers)
    connectors.push(http)
    const askUrl = await http.start()
    const connectorOrigin = new URL(askUrl).origin

    // 1. Start runtime: publishes initial HostStatement and holds `'phone'` on shared WorkManagedLinkOwner.
    const stmt = await h.runtime.start()
    expect(stmt).toBeDefined()
    expect(h.managedLink.isHeld(ACCOUNT_KEY, 'phone')).toBe(true)
    expect(h.rpcCalls.map(c => c.op)).toContain('work_phone_host_set')

    // 2. listPhones returns exact 6-digit pairing code and key-epoch binding facts for confirmPhone.
    const phones = await h.runtime.listPhones()
    const expectedCode = computeWorkPhonePairingCode({
      phoneIdentitySpki: h.fx.phoneIdSpki,
      phoneApprovalSpki: h.fx.phoneAppSpki,
      macIdentitySpki: h.fx.macIdSpki,
      deviceServiceId: DEVICE_ID,
      enrollmentEpoch: 3
    }).code

    expect(phones).toEqual([
      {
        phoneId: PHONE_ID,
        displayName: 'Owner iPhone',
        phoneEpoch: 1,
        identityKey: h.fx.phoneIdSpki,
        approvalKey: h.fx.phoneAppSpki,
        enrollmentEpoch: 3,
        state: 'active',
        pairingCode: expectedCode,
        paired: false,
        grants: { read: false, reply: false, decide: false }
      }
    ])

    // 3. confirmPhone grants read + reply when (phoneEpoch, identityKey, approvalKey) match live directory.
    const afterConfirm = await h.runtime.confirmPhone({
      phoneId: PHONE_ID,
      phoneEpoch: phones[0]!.phoneEpoch,
      identityKey: phones[0]!.identityKey,
      approvalKey: phones[0]!.approvalKey,
      enrollmentEpoch: phones[0]!.enrollmentEpoch,
      pairingCode: phones[0]!.pairingCode!,
      reply: true,
      decide: false
    })
    expect(afterConfirm.pairedPhones).toHaveLength(1)
    expect(afterConfirm.pairedPhones[0]).toMatchObject({
      phoneId: PHONE_ID,
      read: true,
      reply: true,
      decide: false
    })
    const grantGen = afterConfirm.pairedPhones[0]!.generation
    expect(h.runtime.hostStatement.current()?.statement.grants).toEqual([
      { phoneId: PHONE_ID, phoneEpoch: 1, purpose: 'read', generation: grantGen },
      { phoneId: PHONE_ID, phoneEpoch: 1, purpose: 'reply', generation: grantGen }
    ])

    // 4. Cannot enable phone switch BEFORE personal attestation (separate owner acts §4 & §7.4).
    await expect(h.runtime.setProjectPhoneSwitch({ projectId: 'proj-alpha', enabled: true })).rejects.toThrow(
      'work_phone_project_not_personal'
    )

    // 5. Attest personal project -> updates classification cache & classGen, leaves phone switch OFF.
    const afterAttest = await h.runtime.attestPersonalProject({ projectId: 'proj-alpha' })
    expect(afterAttest.projects).toEqual([
      {
        projectId: 'proj-alpha',
        title: 'Alpha',
        classification: 'personal',
        basis: 'owner_attested',
        phoneEnabled: false,
        inScope: false
      }
    ])
    expect(afterAttest.statement.classGen).toBe(1)

    // 6. Start a /phone-scope long-poll BEFORE toggling phone switch -> toggling wakes it immediately!
    const scopeBefore = h.runtime.scopeHub.generation()
    const scopePoll = fetch(`${connectorOrigin}/phone-scope?after=${scopeBefore}&wait=5`, {
      headers: { authorization: `Bearer ${connectorSecret}` }
    })

    const afterSwitch = await h.runtime.setProjectPhoneSwitch({ projectId: 'proj-alpha', enabled: true })
    expect(afterSwitch.projects[0]).toMatchObject({ phoneEnabled: true, inScope: true })

    const scopeRes = await scopePoll
    expect(scopeRes.status).toBe(200)
    const scopeBody = (await scopeRes.json()) as { scope: number; changed: boolean }
    expect(scopeBody.changed).toBe(true)
    expect(scopeBody.scope).toBeGreaterThan(scopeBefore)

    // 7. Live GET /phone-admission succeeds with verified EdDSA assertion and returns personalScope!
    const nowSec = Math.floor(h.nowMs() / 1_000)
    const jwt = h.fx.signAssertion({
      iss: PLATFORM_ORIGIN,
      aud: `atum-work-phone:${DEVICE_ID}`,
      sub: OWNER_ID,
      iat: nowSec,
      exp: nowSec + 60,
      jti: JTI_ID,
      space: 'personal',
      purpose: 'read',
      mac: { id: DEVICE_ID, epoch: 3, route: 7 },
      env: ENV_ID,
      phone: { id: PHONE_ID, epoch: 1 },
      cnf: { jkt: h.fx.phoneIdKid },
      grant_gen: grantGen,
      cls_gen: 1
    })

    const admitRes = await fetch(`${connectorOrigin}/phone-admission`, {
      headers: {
        authorization: `Bearer ${connectorSecret}`,
        'x-atum-work-phone-assertion': jwt,
        'x-atum-work-phone-method': 'GET',
        'x-atum-work-phone-path': '/atum/phone/v1/threads'
      }
    })
    expect(admitRes.status).toBe(200)
    const admitted = (await admitRes.json()) as {
      owner: string
      phoneId: string
      projectIds: string[]
      granted: { reply: boolean; decide: boolean }
    }
    expect(admitted.owner).toBe(OWNER_ID)
    expect(admitted.phoneId).toBe(PHONE_ID)
    expect(admitted.projectIds).toEqual(['proj-alpha'])
    expect(admitted.granted).toEqual({ reply: true, decide: false })

    // 8. Directory reconciliation on renewal deletes revoked phones (§7.2).
    h.setDirectory([
      {
        phoneId: PHONE_ID,
        displayName: 'Owner iPhone',
        identityKey: h.fx.phoneIdSpki,
        approvalKey: h.fx.phoneAppSpki,
        epoch: 1,
        state: 'revoked'
      }
    ])
    await h.runtime.notifyChanged('grants')
    expect(h.runtime.status().pairedPhones).toEqual([])
  })

  it('registers owner-view session (§6.7 A-7), handles 404 fail-safely, clears on exit, and refuses mid-flight switches', async () => {
    const h = createHarness({ enabled: true, managed: false })
    let triggerExit!: () => void
    const exited = new Promise<void>(resolve => { triggerExit = resolve })

    const result = await h.runtime.registerOwnerViewSession({
      accountKey: ACCOUNT_KEY,
      accountGeneration: 1,
      childId: 'child-1',
      workOrigin: 'http://127.0.0.1:41001',
      exited,
      viewSessionId: async () => 'sess-owner-view-1'
    })

    expect(result).toBe('registered')
    expect(h.runtime.currentOwnerViewSession()).toEqual({
      accountKey: ACCOUNT_KEY,
      accountGeneration: 1,
      childId: 'child-1',
      sessionId: 'sess-owner-view-1'
    })
    expect(h.doorRequests).toHaveLength(1)
    expect(h.doorRequests[0]).toMatchObject({
      method: 'POST',
      auth: 'Bearer connector-secret-1',
      body: { sessionId: 'sess-owner-view-1' }
    })

    // Child exit clears tracked owner session immediately.
    triggerExit()
    await Promise.resolve()
    await Promise.resolve()
    expect(h.runtime.currentOwnerViewSession()).toBeUndefined()

    // Mid-flight account/child switch: aborts before POST and never stamps.
    const aborted = await h.runtime.registerOwnerViewSession({
      accountKey: ACCOUNT_KEY,
      accountGeneration: 1,
      childId: 'child-1',
      workOrigin: 'http://127.0.0.1:41001',
      viewSessionId: async () => {
        h.setBinding(undefined)

        return 'sess-stale-switch'
      }
    })
    expect(aborted).toBe('aborted')
    expect(h.doorRequests).toHaveLength(1)

    // Older Work build returning 404 is fail-safe ('unsupported', no throw).
    const h404 = createHarness({ enabled: true, managed: false, ownerSessionStatus: 404 })
    const res404 = await h404.runtime.registerOwnerViewSession({
      accountKey: ACCOUNT_KEY,
      accountGeneration: 1,
      childId: 'child-1',
      workOrigin: 'http://127.0.0.1:41001',
      viewSessionId: async () => 'sess-older-work'
    })
    expect(res404).toBe('unsupported')
    expect(h404.runtime.currentOwnerViewSession()).toBeUndefined()
  })

  it('clears synchronously BEFORE slow remote clear on all 6 §7.1 lifecycle reasons and shares WorkManagedLinkOwner with MCP', async () => {
    const reasons: readonly HostStatementLifecycleReason[] = [
      'sign_out',
      'account_switch',
      'work_off',
      'teardown',
      'unlink',
      'device_revoke'
    ]

    for (const reason of reasons) {
      let releaseClear!: () => void
      const clearBlocked = new Promise<void>(resolve => { releaseClear = resolve })
      const h = createHarness({
        enabled: true,
        managed: false,
        platformOverride: async (op, body) => {
          if (op === 'work_phone_directory_read') {
            return {
              phones: [
                {
                  phoneId: PHONE_ID,
                  displayName: 'Owner iPhone',
                  identityKey: h.fx.phoneIdSpki,
                  approvalKey: h.fx.phoneAppSpki,
                  epoch: 1,
                  state: 'active'
                }
              ]
            }
          }

          if (op === 'work_project_classifications_read') {
            return { generation: 0, records: [] }
          }

          if (op === 'work_phone_host_clear') {
            await clearBlocked

            return { ok: true, cleared: body.deviceServiceId }
          }

          return { ok: true }
        }
      })

      await h.runtime.start()
      await h.runtime.confirmPhone({
        phoneId: PHONE_ID,
        phoneEpoch: 1,
        identityKey: h.fx.phoneIdSpki,
        approvalKey: h.fx.phoneAppSpki,
        reply: false,
        decide: false
      })
      await h.runtime.registerOwnerViewSession({
        accountKey: ACCOUNT_KEY,
        accountGeneration: 1,
        childId: 'child-1',
        workOrigin: 'http://127.0.0.1:41001',
        viewSessionId: async () => 'sess-active'
      })

      // Also hold `'mcp'` on the shared WorkManagedLinkOwner to verify releasing `'phone'` does NOT drop `'mcp'`.
      const linkNoHolders = vi.fn()
      await h.managedLink.hold('mcp', {
        accountKey: ACCOUNT_KEY,
        store: h.secretStore,
        workOrigin: 'http://127.0.0.1:41001',
        ownerFetch: async () =>
          new Response(JSON.stringify({ linked: true, linkRevoked: false, tunnelHostname: 'mac-a.work-tunnel.atum.test' }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
          }),
        assertion: async () => 'unused',
        current: () => true,
        signal: new AbortController().signal
      })
      expect(h.managedLink.holders(ACCOUNT_KEY)).toEqual(['mcp', 'phone'])

      const scopeBefore = h.runtime.scopeHub.generation()

      // Invoke clearForLifecycle without awaiting slow remote clear.
      const clearPromise = h.runtime.clearForLifecycle(reason, { onNoLinkHolders: linkNoHolders })

      // Synchronously BEFORE slow remote clear completes:
      expect(h.runtime.hostStatement.current(), reason).toBeUndefined()
      expect(h.runtime.currentOwnerViewSession(), reason).toBeUndefined()
      expect(h.runtime.scopeHub.generation(), reason).toBeGreaterThan(scopeBefore)

      if (reason === 'work_off' || reason === 'teardown') {
        expect(h.runtime.status().pairedPhones, reason).toHaveLength(1)
      } else {
        expect(h.runtime.status().pairedPhones, reason).toHaveLength(0)
      }

      releaseClear()
      await clearPromise

      expect(h.rpcCalls.some(c => c.op === 'work_phone_host_clear'), reason).toBe(true)
      expect(h.managedLink.holders(ACCOUNT_KEY), reason).toEqual(['mcp'])
      expect(linkNoHolders, reason).not.toHaveBeenCalled()
    }
  })

  it('S10 account deletion wipes grants, classification cache, switches, HMAC secret, statement, session, and atum_phone_actions SQLite rows', async () => {
    const h = createHarness({ enabled: true, managed: false })
    await h.runtime.start()
    await h.runtime.confirmPhone({
      phoneId: PHONE_ID,
      phoneEpoch: 1,
      identityKey: h.fx.phoneIdSpki,
      approvalKey: h.fx.phoneAppSpki,
      reply: true,
      decide: true
    })
    await h.runtime.attestPersonalProject({ projectId: 'proj-alpha' })
    await h.runtime.setProjectPhoneSwitch({ projectId: 'proj-alpha', enabled: true })
    await h.runtime.registerOwnerViewSession({
      accountKey: ACCOUNT_KEY,
      accountGeneration: 1,
      childId: 'child-1',
      workOrigin: 'http://127.0.0.1:41001',
      viewSessionId: async () => 'sess-delete-me'
    })

    // Populate Work SQLite DB with atum_phone_actions rows and an unrelated table.
    const paths = workSessionPaths({ root: h.root })
    mkdirSync(paths.userdata, { recursive: true })
    const db = new DatabaseSync(paths.database)
    db.exec(`
      CREATE TABLE atum_phone_actions (key TEXT PRIMARY KEY, kind TEXT, outcome TEXT);
      INSERT INTO atum_phone_actions VALUES ('p1:reply:m1', 'reply', '{"state":"queued"}');
      INSERT INTO atum_phone_actions VALUES ('p1:decision:d1', 'decision', '{"decision":"allow_once"}');
      CREATE TABLE unrelated_table (id TEXT PRIMARY KEY);
      INSERT INTO unrelated_table VALUES ('keep-me');
    `)
    db.close()

    expect(h.secretStore.get(WORK_PHONE_GRANTS_STORE_KEY)).toBeDefined()
    expect(h.secretStore.get(WORK_PHONE_SWITCHES_STORE_KEY)).toBeDefined()
    expect(h.secretStore.get(WORK_PHONE_WORKSPACE_SECRET_STORE_KEY)).toBeDefined()

    const report = await h.runtime.eraseAccount({
      accountKey: ACCOUNT_KEY,
      root: h.root,
      deviceServiceId: DEVICE_ID
    })

    expect(report).toEqual({
      accountKey: ACCOUNT_KEY,
      grantsErased: true,
      classificationErased: true,
      databasePresent: true,
      tablePresent: true,
      actionsDeleted: 2
    })
    expect(h.secretStore.get(WORK_PHONE_GRANTS_STORE_KEY)).toBeUndefined()
    expect(h.secretStore.get(WORK_PHONE_SWITCHES_STORE_KEY)).toBeUndefined()
    expect(h.secretStore.get(WORK_PHONE_WORKSPACE_SECRET_STORE_KEY)).toBeUndefined()
    expect(h.runtime.hostStatement.current()).toBeUndefined()
    expect(h.runtime.currentOwnerViewSession()).toBeUndefined()

    const verifyDb = new DatabaseSync(paths.database, { readOnly: true })
    try {
      const remaining = verifyDb.prepare('SELECT COUNT(*) AS n FROM atum_phone_actions').get() as { n: number }
      const unrelated = verifyDb.prepare('SELECT COUNT(*) AS n FROM unrelated_table').get() as { n: number }
      expect(remaining.n).toBe(0)
      expect(unrelated.n).toBe(1)
    } finally {
      verifyDb.close()
    }

    // Safe no-op when DB or table does not exist yet.
    const emptyDir = mkdtempSync(join(tmpdir(), 'wpr-empty-'))
    roots.push(emptyDir)
    expect(eraseAccountWorkPhoneActions(join(emptyDir, 'missing.sqlite'))).toEqual({
      databasePresent: false,
      tablePresent: false,
      deletedRows: 0
    })

    const noTableDbPath = join(emptyDir, 'no-table.sqlite')
    const noTableDb = new DatabaseSync(noTableDbPath)
    noTableDb.exec('CREATE TABLE other (id TEXT PRIMARY KEY)')
    noTableDb.close()
    expect(eraseAccountWorkPhoneActions(noTableDbPath)).toEqual({
      databasePresent: true,
      tablePresent: false,
      deletedRows: 0
    })
  })

  it('readLocalWorkProjects excludes deleted and scratch projects and returns non-deleted normal projects', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wpr-proj-'))
    roots.push(dir)
    const dbPath = join(dir, 'statev2.sqlite')
    const db = new DatabaseSync(dbPath)
    db.exec(`
      CREATE TABLE orchestration_v2_projection_projects (
        project_id TEXT PRIMARY KEY,
        title TEXT,
        workspace_root TEXT,
        deleted_at TEXT,
        payload_json TEXT
      );
      INSERT INTO orchestration_v2_projection_projects VALUES ('proj-1', 'Repo One', '/tmp/repo-one', NULL, '{}');
      INSERT INTO orchestration_v2_projection_projects VALUES ('proj-del', 'Deleted', '/tmp/del', '2026-12-01T00:00:00Z', '{}');
      INSERT INTO orchestration_v2_projection_projects VALUES ('proj-scratch', 'Scratch', '/tmp/scratch', NULL, '{"isScratch":true}');
    `)
    db.close()

    const projects = readLocalWorkProjects(dbPath)
    expect(projects).toHaveLength(1)
    expect(projects[0]).toMatchObject({ projectId: 'proj-1', title: 'Repo One' })
    expect(readLocalWorkProjects(join(dir, 'missing.sqlite'))).toEqual([])

    // Unused UUID constant check keeps PHONE_ID_2 available if needed
    expect(PHONE_ID_2).toMatch(/^[0-9a-f-]+$/u)
  })

  it('P1 #2: phone-only startup acquires managed link from fresh linked:false home without aborting, and real unlink clears lifecycle', async () => {
    const root = mkdtempSync(join(tmpdir(), 'wpr-phone-only-'))
    roots.push(root)
    const fx = createCryptoHarness()
    const secretStore = createMemorySecretStore()
    const noHoldersCalls: string[] = []
    const linkState = {
      linked: false,
      linkRevoked: false,
      linkableHere: true,
      managedTunnelActive: false,
      tunnelHostname: undefined as string | undefined
    }
    const rpcOps: string[] = []
    const RELAY = 'https://relay.atumplatform.com'

    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url

      if (url.endsWith('/api/connect/link-state')) {
        return Response.json(linkState)
      }

      if (url.endsWith('/.well-known/t3/environment')) {
        return Response.json({ environmentId: ENV_ID })
      }

      if (url === `${RELAY}/v1/client/environment-link-challenges`) {
        return Response.json({ challenge: 'phone-only-challenge' })
      }

      if (url.endsWith('/api/connect/link-proof')) {
        return Response.json('phone-only-proof')
      }

      if (url === `${RELAY}/v1/client/environment-links`) {
        return Response.json({
          ok: true,
          environmentId: ENV_ID,
          relayIssuer: RELAY,
          cloudUserId: OWNER_ID,
          environmentCredential: 'env-cred',
          cloudMintPublicKey: 'mint-pub',
          endpoint: { providerKind: 'cloudflare_tunnel' },
          endpointRuntime: { providerKind: 'cloudflare_tunnel', connectorToken: 'cf-token' }
        })
      }

      if (url.endsWith('/api/connect/relay-config')) {
        Object.assign(linkState, {
          linked: true,
          managedTunnelActive: true,
          tunnelHostname: 'phone-only.work-tunnel.atum.test'
        })

        return Response.json({ ok: true })
      }

      return new Response('unexpected: ' + url + ' ' + String(init?.method ?? 'GET'), { status: 404 })
    })

    const managedLink = new WorkManagedLinkOwner(mockFetch, Date.now, accountKey => {
      noHoldersCalls.push(accountKey)
    })

    const runtime = new WorkPhoneRuntime({
      isEnabled: () => true,
      isManaged: () => false,
      getBinding: () => ({
        accountKey: ACCOUNT_KEY,
        accountGeneration: 1,
        root,
        owner: OWNER_ID,
        deviceServiceId: DEVICE_ID,
        enrollmentEpoch: 3,
        routeEpoch: 7,
        verifiedChild: {
          id: 'child-phone-only',
          origin: 'http://127.0.0.1:41055',
          connectorToken: 'connector-phone-only'
        },
        enrollmentActive: true,
        managed: false
      }),
      platformOrigin: () => PLATFORM_ORIGIN,
      deviceSigner: () => fx.signer,
      managedLink,
      secretStore: () => secretStore,
      ownerFetchFor: () => mockFetch,
      connectAssertion: async () => 'connect-assertion-jwt',
      callPlatform: async op => {
        rpcOps.push(op)
        if (op === 'work_phone_directory_read') {
          return {
            phones: [
              {
                phoneId: PHONE_ID,
                displayName: 'Phone Only iPhone',
                identityKey: fx.phoneIdSpki,
                approvalKey: fx.phoneAppSpki,
                epoch: 1,
                state: 'active'
              }
            ]
          }
        }
        if (op === 'work_project_classifications_read') {
          return { generation: 0, records: [] }
        }

        return { ok: true }
      },
      readIdentity: async () => fx.identity,
      countersign: fx.countersign,
      listProjects: () => [],
      fetch: mockFetch
    })

    // 1. Phone-only startup on a fresh linked:false home establishes link without self-aborting.
    const stmt = await runtime.start()
    expect(stmt).toBeDefined()
    expect(stmt!.statement.endpoint).toBe('https://phone-only.work-tunnel.atum.test')
    expect(managedLink.holders(ACCOUNT_KEY)).toEqual(['phone'])
    expect(rpcOps).toContain('work_phone_host_set')
    expect(noHoldersCalls).toEqual([])

    // Pair a phone so we can verify real unlink wipes grants.
    await runtime.confirmPhone({
      phoneId: PHONE_ID,
      phoneEpoch: 1,
      identityKey: fx.phoneIdSpki,
      approvalKey: fx.phoneAppSpki,
      reply: true,
      decide: false
    })
    expect(runtime.status().pairedPhones).toHaveLength(1)

    // 2. A lost config heals without dropping paired phones.
    linkState.linked = false
    linkState.tunnelHostname = undefined
    await runtime.notifyChanged('endpoint')
    expect(linkState.linked).toBe(true)
    expect(runtime.status().pairedPhones).toHaveLength(1)

    // 3. Native revocation clears lifecycle and releases the sole phone holder.
    linkState.linkRevoked = true
    await runtime.notifyChanged('endpoint')

    await vi.waitFor(() => {
      expect(runtime.hostStatement.current()).toBeUndefined()
      expect(runtime.status().pairedPhones).toEqual([])
      expect(rpcOps).toContain('work_phone_host_clear')
      expect(noHoldersCalls).toEqual([ACCOUNT_KEY])
    })
  })

  it('P1 #4: eraseAccount(B) wipes only Account B and leaves Account A cached classification switches, HMAC secret, and grants 100% intact', async () => {
    const rootA = mkdtempSync(join(tmpdir(), 'wpr-acct-a-'))
    const rootB = mkdtempSync(join(tmpdir(), 'wpr-acct-b-'))
    roots.push(rootA, rootB)

    const ACCOUNT_A = 'a'.repeat(64)
    const ACCOUNT_B = 'b'.repeat(64)
    const OWNER_B = '67000000-0000-4000-8000-0000000000a2'
    const DEVICE_B = '67000000-0000-4000-8000-0000000000d2'

    const fx = createCryptoHarness()
    const storeA = createMemorySecretStore()
    const storeB = createMemorySecretStore()
    const managedLink = new WorkManagedLinkOwner()
    let classGen = 0
    const classificationsA: Record<string, unknown>[] = []

    const bindingA: WorkPhoneRuntimeBinding = {
      accountKey: ACCOUNT_A,
      accountGeneration: 1,
      root: rootA,
      owner: OWNER_ID,
      deviceServiceId: DEVICE_ID,
      enrollmentEpoch: 3,
      routeEpoch: 7,
      verifiedChild: { id: 'child-a', origin: 'http://127.0.0.1:41061', connectorToken: 'tok-a' },
      enrollmentActive: true,
      managed: false
    }
    const bindingB: WorkPhoneRuntimeBinding = {
      accountKey: ACCOUNT_B,
      accountGeneration: 2,
      root: rootB,
      owner: OWNER_B,
      deviceServiceId: DEVICE_B,
      enrollmentEpoch: 1,
      routeEpoch: 1,
      verifiedChild: { id: 'child-b', origin: 'http://127.0.0.1:41062', connectorToken: 'tok-b' },
      enrollmentActive: true,
      managed: false
    }
    let currentBinding: WorkPhoneRuntimeBinding = bindingA

    const mockFetch: typeof fetch = vi.fn(async input => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (url.endsWith('/api/connect/link-state')) {
        return Response.json({ linked: true, linkRevoked: false, tunnelHostname: 'mac-ab.work-tunnel.atum.test' })
      }

      return Response.json({ ok: true })
    })

    const runtime = new WorkPhoneRuntime({
      isEnabled: () => true,
      isManaged: () => false,
      getBinding: () => currentBinding,
      platformOrigin: () => PLATFORM_ORIGIN,
      deviceSigner: () => fx.signer,
      managedLink,
      secretStore: acct => (acct.key === ACCOUNT_A ? storeA : storeB),
      ownerFetchFor: () => mockFetch,
      callPlatform: async (op, body) => {
        if (op === 'work_phone_directory_read') {
          return {
            phones: [
              {
                phoneId: PHONE_ID,
                displayName: 'Account A Phone',
                identityKey: fx.phoneIdSpki,
                approvalKey: fx.phoneAppSpki,
                epoch: 1,
                state: 'active'
              }
            ]
          }
        }
        if (op === 'work_project_classifications_read') {
          return { generation: classGen, records: classificationsA }
        }
        if (op === 'work_project_classify') {
          const att = body.attestation as {
            deviceServiceId: string
            environmentId: string
            projectId: string
            workspaceDigest: string
          }
          classGen += 1
          const record = {
            deviceServiceId: att.deviceServiceId,
            environmentId: att.environmentId,
            projectId: att.projectId,
            workspaceDigest: att.workspaceDigest,
            classification: 'personal',
            basis: 'owner_attested',
            generation: classGen,
            attestedAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          }
          classificationsA.push(record)

          return { record }
        }

        return { ok: true }
      },
      readIdentity: async () => fx.identity,
      countersign: fx.countersign,
      listProjects: () => [{ projectId: 'proj-a', title: 'Project A', canonicalWorkspaceRoot: join(rootA, 'proj-a') }],
      fetch: mockFetch
    })

    // 1. Account A populates grantStore + classificationStore (switches + workspace HMAC secret).
    await runtime.start()
    await runtime.confirmPhone({
      phoneId: PHONE_ID,
      phoneEpoch: 1,
      identityKey: fx.phoneIdSpki,
      approvalKey: fx.phoneAppSpki,
      reply: true,
      decide: false
    })
    await runtime.attestPersonalProject({ projectId: 'proj-a' })
    await runtime.setProjectPhoneSwitch({ projectId: 'proj-a', enabled: true })

    const grantsSnapshotA = storeA.get(WORK_PHONE_GRANTS_STORE_KEY)
    const switchesSnapshotA = storeA.get(WORK_PHONE_SWITCHES_STORE_KEY)
    const hmacSnapshotA = storeA.get(WORK_PHONE_WORKSPACE_SECRET_STORE_KEY)
    expect(grantsSnapshotA).toBeDefined()
    expect(switchesSnapshotA).toBeDefined()
    expect(hmacSnapshotA).toBeDefined()

    // Seed Account B's on-disk stores + SQLite atum_phone_actions.
    storeB.set(WORK_PHONE_GRANTS_STORE_KEY, '{"version":1,"b":true}')
    storeB.set(WORK_PHONE_SWITCHES_STORE_KEY, '{"version":1,"b":true}')
    storeB.set(WORK_PHONE_WORKSPACE_SECRET_STORE_KEY, 'secret-b-hmac')
    const pathsB = workSessionPaths({ root: rootB })
    mkdirSync(pathsB.userdata, { recursive: true })
    const dbB = new DatabaseSync(pathsB.database)
    dbB.exec(`
      CREATE TABLE atum_phone_actions (key TEXT PRIMARY KEY, kind TEXT, outcome TEXT);
      INSERT INTO atum_phone_actions VALUES ('b:reply:1', 'reply', '{"state":"done"}');
    `)
    dbB.close()

    // 2. Account B becomes the active binding while runtime still holds Account A's cached stores!
    currentBinding = bindingB
    const reportB = await runtime.eraseAccount({
      accountKey: ACCOUNT_B,
      root: rootB,
      deviceServiceId: DEVICE_B
    })

    // 3. Account B is wiped cleanly.
    expect(reportB).toMatchObject({ accountKey: ACCOUNT_B, grantsErased: true, classificationErased: true, actionsDeleted: 1 })
    expect(storeB.get(WORK_PHONE_GRANTS_STORE_KEY)).toBeUndefined()
    expect(storeB.get(WORK_PHONE_SWITCHES_STORE_KEY)).toBeUndefined()
    expect(storeB.get(WORK_PHONE_WORKSPACE_SECRET_STORE_KEY)).toBeUndefined()

    // 4. Account A's cached switches, workspace HMAC secret, and grants remain 100% intact!
    expect(storeA.get(WORK_PHONE_GRANTS_STORE_KEY)).toBe(grantsSnapshotA)
    expect(storeA.get(WORK_PHONE_SWITCHES_STORE_KEY)).toBe(switchesSnapshotA)
    expect(storeA.get(WORK_PHONE_WORKSPACE_SECRET_STORE_KEY)).toBe(hmacSnapshotA)

    currentBinding = bindingA
    const statusA = runtime.status()
    expect(statusA.pairedPhones).toHaveLength(1)
    expect(statusA.projects[0]).toMatchObject({ projectId: 'proj-a', classification: 'personal', phoneEnabled: true, inScope: true })
  })

  it('P1 #5: uncertain-commit in-flight or lost-response owner-session POST still sends conditional scoped DELETE without disturbing newer session', async () => {
    const requests: { method: string; url: string; body: unknown }[] = []
    let blockFirstPost = true
    let failNextPost = false
    let firstPostSignal: AbortSignal | undefined
    let releaseFirstPost: (() => void) | undefined

    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const method = (init?.method ?? 'GET').toUpperCase()
      const parsedBody = typeof init?.body === 'string' ? JSON.parse(init.body) : null
      requests.push({ method, url, body: parsedBody })

      if (method === 'POST' && blockFirstPost) {
        blockFirstPost = false
        firstPostSignal = init?.signal ?? undefined

        return new Promise<Response>((resolve, reject) => {
          releaseFirstPost = () => resolve(Response.json({ ok: true }))
          firstPostSignal?.addEventListener('abort', () => reject(firstPostSignal?.reason ?? new Error('aborted')), {
            once: true
          })
        })
      }

      if (method === 'POST' && failNextPost) {
        failNextPost = false
        throw new TypeError('lost response after commit')
      }

      return Response.json({ ok: true })
    })

    const root = mkdtempSync(join(tmpdir(), 'wpr-owner-sess-'))
    roots.push(root)
    const fx = createCryptoHarness()
    let activeChild = { id: 'child-1', origin: 'http://127.0.0.1:41071', connectorToken: 'tok-1' }

    const runtime = new WorkPhoneRuntime({
      isEnabled: () => true,
      isManaged: () => false,
      getBinding: () => ({
        accountKey: ACCOUNT_KEY,
        accountGeneration: 1,
        root,
        owner: OWNER_ID,
        deviceServiceId: DEVICE_ID,
        enrollmentEpoch: 3,
        routeEpoch: 7,
        verifiedChild: activeChild,
        enrollmentActive: true,
        managed: false
      }),
      platformOrigin: () => PLATFORM_ORIGIN,
      deviceSigner: () => fx.signer,
      managedLink: new WorkManagedLinkOwner(),
      secretStore: () => createMemorySecretStore(),
      ownerFetchFor: () => mockFetch,
      callPlatform: async () => ({ ok: true }),
      readIdentity: async () => fx.identity,
      countersign: fx.countersign,
      fetch: mockFetch
    })

    // (a) Abort an in-flight POST via clearOwnerViewSession -> sends conditional DELETE scoped to sess-in-flight-1 & child-1.
    const inFlight = runtime.registerOwnerViewSession({
      accountKey: ACCOUNT_KEY,
      accountGeneration: 1,
      childId: 'child-1',
      workOrigin: 'http://127.0.0.1:41071',
      viewSessionId: async () => 'sess-in-flight-1'
    })
    await vi.waitFor(() => expect(firstPostSignal).toBeDefined())
    await runtime.clearOwnerViewSession()
    expect(await inFlight).toBe('aborted')
    releaseFirstPost?.()

    const firstDeletes = requests.filter(r => r.method === 'DELETE')
    expect(firstDeletes).toHaveLength(1)
    expect(firstDeletes[0]!.url).toContain('sessionId=sess-in-flight-1')
    expect(firstDeletes[0]!.url).toContain('childId=child-1')
    expect(firstDeletes[0]!.body).toEqual({ sessionId: 'sess-in-flight-1', childId: 'child-1' })

    // (b) Lost-response POST (uncertain commit) IMMEDIATELY triggers conditional DELETE without needing a later clear().
    requests.length = 0
    failNextPost = true
    const lost = await runtime.registerOwnerViewSession({
      accountKey: ACCOUNT_KEY,
      accountGeneration: 1,
      childId: 'child-1',
      workOrigin: 'http://127.0.0.1:41071',
      viewSessionId: async () => 'sess-lost-2'
    })
    expect(lost).toBe('failed')
    expect(runtime.currentOwnerViewSession()).toBeUndefined()

    const lostDeletes = requests.filter(r => r.method === 'DELETE')
    expect(lostDeletes).toHaveLength(1)
    expect(lostDeletes[0]!.url).toContain('sessionId=sess-lost-2')
    expect(lostDeletes[0]!.url).toContain('childId=child-1')
    expect(lostDeletes[0]!.body).toEqual({ sessionId: 'sess-lost-2', childId: 'child-1' })

    // (c) Superseding an in-flight POST with a newer session on child-2 sends conditional DELETE ONLY for old session/child.
    requests.length = 0
    blockFirstPost = true
    firstPostSignal = undefined
    const oldRegister = runtime.registerOwnerViewSession({
      accountKey: ACCOUNT_KEY,
      accountGeneration: 1,
      childId: 'child-1',
      workOrigin: 'http://127.0.0.1:41071',
      viewSessionId: async () => 'sess-old-3'
    })
    await vi.waitFor(() => expect(firstPostSignal).toBeDefined())

    activeChild = { id: 'child-2', origin: 'http://127.0.0.1:41072', connectorToken: 'tok-2' }
    const newRegister = await runtime.registerOwnerViewSession({
      accountKey: ACCOUNT_KEY,
      accountGeneration: 1,
      childId: 'child-2',
      workOrigin: 'http://127.0.0.1:41072',
      viewSessionId: async () => 'sess-new-4'
    })
    expect(await oldRegister).toBe('aborted')
    expect(newRegister).toBe('registered')
    expect(runtime.currentOwnerViewSession()).toMatchObject({ childId: 'child-2', sessionId: 'sess-new-4' })

    await vi.waitFor(() => {
      const scopedDeletes = requests.filter(r => r.method === 'DELETE')
      expect(scopedDeletes).toHaveLength(1)
      expect(scopedDeletes[0]!.url).toContain('http://127.0.0.1:41071')
      expect(scopedDeletes[0]!.url).toContain('sessionId=sess-old-3')
      expect(scopedDeletes[0]!.url).toContain('childId=child-1')
      expect(scopedDeletes[0]!.body).toEqual({ sessionId: 'sess-old-3', childId: 'child-1' })
    })
  })

  it('P1 #6: confirmPhone rejects and writes ZERO grant rows if phoneEpoch, identityKey, approvalKey, or enrollmentEpoch rotated since listPhones', async () => {
    const h = createHarness({ enabled: true, managed: false })
    await h.runtime.start()

    const listed = await h.runtime.listPhones()
    expect(listed).toHaveLength(1)
    const displayed = listed[0]!

    const altIdSpki = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
      .publicKey.export({ type: 'spki', format: 'der' })
      .toString('base64url')
    const altAppSpki = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
      .publicKey.export({ type: 'spki', format: 'der' })
      .toString('base64url')

    // Case 1: Platform rotated phoneEpoch between listPhones and confirmPhone.
    h.setDirectory([
      {
        phoneId: PHONE_ID,
        displayName: 'Owner iPhone',
        identityKey: displayed.identityKey,
        approvalKey: displayed.approvalKey,
        epoch: displayed.phoneEpoch + 1,
        state: 'active'
      }
    ])
    await expect(
      h.runtime.confirmPhone({
        phoneId: displayed.phoneId,
        phoneEpoch: displayed.phoneEpoch,
        identityKey: displayed.identityKey,
        approvalKey: displayed.approvalKey,
        reply: true,
        decide: false
      })
    ).rejects.toThrow('work_phone_key_rotated')
    expect(h.runtime.status().pairedPhones).toEqual([])
    expect(h.secretStore.get(WORK_PHONE_GRANTS_STORE_KEY)).toBeUndefined()

    // Case 2: Platform rotated identityKey between listPhones and confirmPhone.
    h.setDirectory([
      {
        phoneId: PHONE_ID,
        displayName: 'Owner iPhone',
        identityKey: altIdSpki,
        approvalKey: displayed.approvalKey,
        epoch: displayed.phoneEpoch,
        state: 'active'
      }
    ])
    await expect(
      h.runtime.confirmPhone({
        phoneId: displayed.phoneId,
        phoneEpoch: displayed.phoneEpoch,
        identityKey: displayed.identityKey,
        approvalKey: displayed.approvalKey,
        reply: true,
        decide: false
      })
    ).rejects.toThrow('work_phone_key_rotated')
    expect(h.runtime.status().pairedPhones).toEqual([])

    // Case 3: Platform rotated approvalKey between listPhones and confirmPhone.
    h.setDirectory([
      {
        phoneId: PHONE_ID,
        displayName: 'Owner iPhone',
        identityKey: displayed.identityKey,
        approvalKey: altAppSpki,
        epoch: displayed.phoneEpoch,
        state: 'active'
      }
    ])
    await expect(
      h.runtime.confirmPhone({
        phoneId: PHONE_ID,
        phoneEpoch: displayed.phoneEpoch,
        identityKey: displayed.identityKey,
        approvalKey: displayed.approvalKey,
        reply: true,
        decide: false
      })
    ).rejects.toThrow('work_phone_key_rotated')
    expect(h.runtime.status().pairedPhones).toEqual([])

    // Case 4: Matching live directory succeeds and writes grants.
    h.setDirectory([
      {
        phoneId: PHONE_ID,
        displayName: 'Owner iPhone',
        identityKey: displayed.identityKey,
        approvalKey: displayed.approvalKey,
        epoch: displayed.phoneEpoch,
        state: 'active'
      }
    ])
    const confirmed = await h.runtime.confirmPhone({
      phoneId: displayed.phoneId,
      phoneEpoch: displayed.phoneEpoch,
      identityKey: displayed.identityKey,
      approvalKey: displayed.approvalKey,
      enrollmentEpoch: displayed.enrollmentEpoch,
      pairingCode: displayed.pairingCode!,
      reply: true,
      decide: false
    })
    expect(confirmed.pairedPhones).toHaveLength(1)
    expect(confirmed.pairedPhones[0]).toMatchObject({ phoneId: PHONE_ID, phoneEpoch: 1, read: true, reply: true, decide: false })
  })

  it('Sol R2 P1 #2: prevents auto-relinking an externally linked home after explicit unlink and tears down native tunnel via POST /api/connect/unlink', async () => {
    const store = createMemorySecretStore()
    // Simulate an externally linked home with NO initial MANAGED_LINK_STORE_KEY marker in Desktop's store.
    let linked = true
    let relinkAttempts = 0
    const unlinkPosts: string[] = []
    const onUnlinked = vi.fn()

    const ownerFetch = (async (input: string | URL, init?: RequestInit) => {
      const url = String(input)

      if (url.endsWith('/api/connect/link-state')) {
        return new Response(
          JSON.stringify(
            linked
              ? { linked: true, linkRevoked: false, managedTunnelActive: true, tunnelHostname: 'mac-ext.work-tunnel.atum.test' }
              : { linked: false, linkRevoked: false, linkableHere: true, managedTunnelActive: false, tunnelHostname: null }
          ),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      }

      if (url.endsWith('/api/connect/unlink') && init?.method === 'POST') {
        unlinkPosts.push(url)
        linked = false

        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
      }

      relinkAttempts += 1

      return new Response(JSON.stringify({ environmentId: ENV_ID }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    }) as typeof fetch

    const linkOwner = new WorkManagedLinkOwner(
      fetch,
      Date.now,
      async () => {
        await linkOwner.disconnectNativeTunnel({
          origin: 'http://127.0.0.1:41071',
          ownerFetch
        })
      },
      onUnlinked
    )

    const target = {
      accountKey: ACCOUNT_KEY,
      store,
      workOrigin: 'http://127.0.0.1:41071',
      ownerFetch,
      assertion: async () => 'assertion-token',
      current: () => true,
      signal: new AbortController().signal
    }

    // 1. Hold succeeds on externally linked home.
    const held = await linkOwner.hold('phone', target)
    expect(held?.tunnelOrigin).toBe('https://mac-ext.work-tunnel.atum.test')

    // 2. The embedded owner view persists its explicit unlink before native state disappears.
    linkOwner.blockConnectLink(ACCOUNT_KEY, store)
    linked = false
    const afterUnlink = await linkOwner.hold('phone', target)
    expect(afterUnlink).toBeUndefined()
    expect(relinkAttempts).toBe(0)
    expect(onUnlinked).not.toHaveBeenCalled()

    // 3. Re-enabling link explicitly and releasing final holder invokes native POST /api/connect/unlink teardown.
    unlinkPosts.length = 0
    linked = true
    linkOwner.allowConnectLink(ACCOUNT_KEY, store)
    expect(await linkOwner.hold('phone', target)).toBeDefined()
    expect(await linkOwner.release('phone', { accountKey: ACCOUNT_KEY })).toBe(true)
    expect(unlinkPosts).toEqual(['http://127.0.0.1:41071/api/connect/unlink'])
  })

  it('Sol R2 P1 #3: sign-out still clears in-memory grants, advances scopeHub, and queues work_phone_host_clear even if grant-store persistence throws', async () => {
    const fx = createCryptoHarness()
    const rootDir = mkdtempSync(join(tmpdir(), 'rd7-r2-p3-'))
    const platformOps: string[] = []
    let throwOnWrite = false

    const baseStore = createMemorySecretStore()
    const flakyStore: SecretStore = {
      get: key => baseStore.get(key),
      set: (key, value) => {
        if (throwOnWrite && key === WORK_PHONE_GRANTS_STORE_KEY) {
          throw new Error('keychain_locked')
        }

        baseStore.set(key, value)
      },
      delete: key => baseStore.delete(key)
    }

    const runtime = new WorkPhoneRuntime({
      isEnabled: () => true,
      isManaged: () => false,
      getBinding: () => ({
        accountKey: ACCOUNT_KEY,
        accountGeneration: 1,
        owner: OWNER_ID,
        deviceServiceId: DEVICE_ID,
        enrollmentEpoch: 3,
        routeEpoch: 7,
        enrollmentActive: true,
        managed: false,
        root: rootDir,
        verifiedChild: { id: 'child-1', origin: 'http://127.0.0.1:41071', connectorToken: 'tok-1' }
      }),
      platformOrigin: () => PLATFORM_ORIGIN,
      deviceSigner: () => fx.signer,
      managedLink: new WorkManagedLinkOwner(),
      secretStore: () => flakyStore,
      ownerFetchFor: () =>
        (async () =>
          new Response(
            JSON.stringify({
              linked: true,
              linkRevoked: false,
              managedTunnelActive: true,
              tunnelHostname: 'mac-a.work-tunnel.atum.test'
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )) as typeof fetch,
      callPlatform: async op => {
        platformOps.push(op)

        if (op === 'work_phone_directory_read') {
          return {
            phones: [
              {
                phoneId: PHONE_ID,
                displayName: 'Owner iPhone',
                identityKey: fx.phoneIdSpki,
                approvalKey: fx.phoneAppSpki,
                epoch: 1,
                state: 'active'
              }
            ]
          }
        }

        if (op === 'work_project_classifications_read') {
          return { classGen: 1, records: [] }
        }

        return { ok: true }
      },
      readIdentity: async () => fx.identity,
      countersign: fx.countersign
    })

    try {
      await runtime.start()
      const listed = await runtime.listPhones()
      await runtime.confirmPhone({
        phoneId: PHONE_ID,
        phoneEpoch: listed[0]!.phoneEpoch,
        identityKey: listed[0]!.identityKey,
        approvalKey: listed[0]!.approvalKey,
        reply: false,
        decide: false
      })
      expect(runtime.status().pairedPhones).toHaveLength(1)

      const scopeBefore = runtime.scopeHub.generation()
      platformOps.length = 0
      throwOnWrite = true

      await expect(runtime.clearForLifecycle('sign_out', { deviceServiceId: DEVICE_ID, accountKey: ACCOUNT_KEY })).resolves.toBeUndefined()
      expect(runtime.scopeHub.generation()).toBeGreaterThan(scopeBefore)
      expect(runtime.hostStatement.current()).toBeUndefined()
      expect(runtime.status().pairedPhones).toEqual([])
      expect(platformOps).toContain('work_phone_host_clear')
    } finally {
      rmSync(rootDir, { recursive: true, force: true })
    }
  })

  it('Sol R2 P1 #4: durable pending S10 erase marker is written before erasure and only cleared after success', () => {
    const root = mkdtempSync(join(tmpdir(), 'rd7-r2-p4-'))

    try {
      expect(readPendingWorkPhoneErase(root)).toBeUndefined()

      recordPendingWorkPhoneErase(root, ACCOUNT_KEY, DEVICE_ID)
      expect(readPendingWorkPhoneErase(root)).toMatchObject({
        accountKey: ACCOUNT_KEY,
        deviceServiceId: DEVICE_ID
      })

      clearPendingWorkPhoneErase(root)
      expect(readPendingWorkPhoneErase(root)).toBeUndefined()
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('Sol R3 P1 #5: serializes stale owner-session DELETE strictly before replacement POST for the same (sessionId, childId)', async () => {
    const events: string[] = []
    let registeredOnDoor: { sessionId: string; childId?: string } | undefined
    let releaseSlowPost!: () => void
    let slowPostSeen!: () => void
    const slowPostStarted = new Promise<void>(resolve => { slowPostSeen = resolve })
    let postIndex = 0

    const mockFetch = vi.fn<typeof fetch>(async (_input, init) => {
      const method = (init?.method ?? 'GET').toUpperCase()
      const body = init?.body ? (JSON.parse(String(init.body)) as { sessionId?: string; childId?: string }) : {}

      if (method === 'POST') {
        const idx = ++postIndex
        events.push(`POST#${idx}:start:${body.sessionId}`)

        if (idx === 1) {
          // Simulate an uncertain-commit POST whose server side commits before the client sees abort/response.
          registeredOnDoor = { sessionId: body.sessionId! }
          slowPostSeen()
          await new Promise<void>(resolve => { releaseSlowPost = resolve })
          events.push(`POST#${idx}:end:${body.sessionId}`)

          return new Response(null, { status: 204 })
        }

        registeredOnDoor = { sessionId: body.sessionId! }
        events.push(`POST#${idx}:end:${body.sessionId}`)

        return new Response(null, { status: 204 })
      }

      if (method === 'DELETE') {
        events.push(`DELETE:start:${body.sessionId}:${body.childId}`)
        await Promise.resolve()

        if (registeredOnDoor?.sessionId === body.sessionId) {
          registeredOnDoor = undefined
        }

        events.push(`DELETE:end:${body.sessionId}:${body.childId}`)

        return new Response(null, { status: 204 })
      }

      return new Response(null, { status: 404 })
    })

    const registrar = new WorkPhoneOwnerSessionRegistrar({ fetch: mockFetch })
    const binding = {
      accountKey: ACCOUNT_KEY,
      accountGeneration: 1,
      owner: OWNER_ID,
      childId: 'child-same',
      workOrigin: 'http://127.0.0.1:41075',
      connectorToken: 'tok-same'
    }

    // 1. Slow POST(sess-reused, child-same) superseded by a fresh register(sess-reused, child-same).
    const first = registrar.register({
      binding,
      isCurrent: () => true,
      readSessionId: async () => 'sess-reused'
    })
    await slowPostStarted

    const second = registrar.register({
      binding,
      isCurrent: () => true,
      readSessionId: async () => 'sess-reused'
    })
    releaseSlowPost()

    expect(await first).toBe('aborted')
    expect(await second).toBe('registered')
    expect(registrar.current()).toMatchObject({ childId: 'child-same', sessionId: 'sess-reused' })
    expect(registeredOnDoor).toEqual({ sessionId: 'sess-reused' })

    const post2Start = events.indexOf('POST#2:start:sess-reused')
    const lastDeleteEndBeforePost2 = events.lastIndexOf('DELETE:end:sess-reused:child-same')
    expect(post2Start).toBeGreaterThan(-1)
    expect(lastDeleteEndBeforePost2).toBeGreaterThan(-1)
    expect(lastDeleteEndBeforePost2).toBeLessThan(post2Start)

    // 2. clear() followed immediately by register(sess-reused, child-same) must also serialize DELETE before POST#3.
    const clearing = registrar.clear()
    const third = registrar.register({
      binding,
      isCurrent: () => true,
      readSessionId: async () => 'sess-reused'
    })
    await clearing
    expect(await third).toBe('registered')
    expect(registrar.current()).toMatchObject({ childId: 'child-same', sessionId: 'sess-reused' })
    expect(registeredOnDoor).toEqual({ sessionId: 'sess-reused' })

    const post3Start = events.indexOf('POST#3:start:sess-reused')
    const finalDeleteEnd = events.lastIndexOf('DELETE:end:sess-reused:child-same')
    expect(post3Start).toBeGreaterThan(-1)
    expect(finalDeleteEnd).toBeGreaterThan(post2Start)
    expect(finalDeleteEnd).toBeLessThan(post3Start)
  })
})
