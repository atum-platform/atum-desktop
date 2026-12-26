import { sign as cryptoSign, generateKeyPairSync, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  COMPANY_WORK_CONTRACT,
  COMPANY_WORK_CUSTODY_ATTESTATION,
  companyWorkActionBytes,
  companyWorkKeyId,
  companyWorkSha256Hex,
  MATRIX_COMPANY_WORK_IPC
} from '../../../shared/company-work'
import type { DeviceSigner } from '../../matrix/device/device-key'
import { WorkHost } from '../sidecar/host'
import { buildCompanyWorkStartConfig, companyWorkRuntimeEnvironment } from '../sidecar/process'
import { deviceServiceCall } from '../surface/platform'

import { CompanyWorkCleanupController, listCleanupJournals } from './cleanup'
import {
  CompanyConnectorHttp,
  CompanyWorkJwksCache,
  CompanyWorkRunGrantManager,
  CompanyWorkScopeHub,
  createCompanyWorkConnectorHandlers
} from './connector'
import { verifyCompanyWorkDeviceSignature } from './crypto'
import {
  buildCompanyWorkProfile,
  COMPANY_WORK_CUSTODY_LOCKED_ERROR,
  companyWorkCustodyLockPath,
  companyWorkHomePath,
  computeCompanyWorkProfileDigest,
  hasCompanyCustodyLock,
  readCompanyCustodyLock,
  validateSystemPolicyForCompanyWork,
  writeCompanyCustodyLock
} from './custody'
import { CompanyWorkHostRuntime } from './host-runtime'
import { countersignCompanyChildDigest, notifyCompanyChildMemberErased, readCompanyChildIdentity } from './local-child'
import { PersonalFloorRecoveryController, personalFloorStatePath } from './personal-floor'
import {
  COMPANY_WORK_GATEWAY_CLASS_HEADER,
  COMPANY_WORK_GATEWAY_CLASS_VALUE,
  COMPANY_WORK_GRANT_HEADER,
  COMPANY_WORK_REQUEST_KEY_HEADER,
  CompanyWorkModelProxy
} from './proxy'

const COMPANY_ID = 'c1111111-1111-4111-8111-a11111111111'
const PROJECT_ID = 'c2222222-2222-4222-8222-a22222222222'
const DESIGNATION_ID = 'c3333333-3333-4333-8333-a33333333333'
const HOME_ID = 'c4444444-4444-4444-8444-a44444444444'
const HOST_DEVICE_ID = 'c5555555-5555-4555-8555-a55555555551'
const CLAIMANT_DEVICE_ID = 'c5555555-5555-4555-8555-a55555555553'
const CLIENT_DEVICE_ID = 'c6666666-6666-4666-8666-a66666666661'
const ENV_ID = 'c7777777-7777-4777-8777-a77777777777'
const MEMBER_REF = 'mref_alice_company_work_test_00000000000001'
const ISSUER = 'https://api.atum.test'
const WORKSPACE_DIGEST = '314bad806a3bc9cbd784813b44dad789636e62aa109db005256cd9743e1e6b3b'
const ROOT_DIGEST = 'd99f863515cfe919831e26cc8eb1bcd6b95a5b2052585b550d88e7ed1d40756e'

function createSoftwareDeviceSigner() {
  const idPair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const appPair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const idSpki = idPair.publicKey.export({ type: 'spki', format: 'der' })
  const appSpki = appPair.publicKey.export({ type: 'spki', format: 'der' })
  const idJwk = idPair.publicKey.export({ format: 'jwk' }) as { kty: 'EC'; crv: 'P-256'; x: string; y: string }
  const idKid = companyWorkKeyId(idSpki)
  const appKid = companyWorkKeyId(appSpki)

  const signer: DeviceSigner = {
    publicKeys: async () => ({
      identity: { kid: idKid, spki: idSpki.toString('base64url') },
      approval: { kid: appKid, spki: appSpki.toString('base64url') }
    }),
    signIdentity: async bytes => ({
      kid: idKid,
      sig: cryptoSign('sha256', Buffer.from(bytes), {
        key: idPair.privateKey,
        dsaEncoding: 'ieee-p1363'
      }).toString('base64url')
    }),
    signEnrollment: async bytes => ({
      kid: appKid,
      sig: cryptoSign('sha256', Buffer.from(bytes), {
        key: appPair.privateKey,
        dsaEncoding: 'ieee-p1363'
      }).toString('base64url')
    }),
    approve: async bytes => ({
      kid: appKid,
      sig: cryptoSign('sha256', Buffer.from(bytes), {
        key: appPair.privateKey,
        dsaEncoding: 'ieee-p1363'
      }).toString('base64url')
    })
  }

  return { signer, idKid, idSpkiB64u: idSpki.toString('base64url'), idJwk }
}

function createEd25519Authority() {
  const pair = generateKeyPairSync('ed25519')
  const spkiDer = pair.publicKey.export({ type: 'spki', format: 'der' })
  const pem = pair.publicKey.export({ type: 'spki', format: 'pem' }).toString().trim()
  const jwkRaw = pair.publicKey.export({ format: 'jwk' }) as { x: string }
  const kid = companyWorkKeyId(spkiDer)

  const signJwt = (claims: Record<string, unknown>, typ = 'atum-company-work+jwt') => {
    const h = Buffer.from(JSON.stringify({ alg: 'EdDSA', typ, kid })).toString('base64url')
    const p = Buffer.from(JSON.stringify(claims)).toString('base64url')
    const sig = cryptoSign(null, Buffer.from(`${h}.${p}`, 'ascii'), pair.privateKey).toString('base64url')

    return `${h}.${p}.${sig}`
  }

  const countersign = (digestHex: string) =>
    cryptoSign(null, Buffer.from(digestHex, 'hex'), pair.privateKey).toString('base64url')

  return {
    kid,
    pem,
    jwks: { keys: [{ kty: 'OKP', crv: 'Ed25519', x: jwkRaw.x, kid, alg: 'EdDSA', use: 'sig' }] },
    signJwt,
    countersign
  }
}

const tempDirs: string[] = []
function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)

  return dir
}

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('D1-host: Custody lock, Personal exclusion & Company profile', () => {
  it('refuses the HTML shell returned for unsupported company child routes, including erasure', async () => {
    const child = {
      origin: 'http://127.0.0.1:12345', localToken: 'test-only',
      fetch: async () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } })
    }
    await expect(readCompanyChildIdentity(child)).rejects.toThrow('company_work_environment_invalid')
    await expect(countersignCompanyChildDigest({ ...child, digestSha256Hex: WORKSPACE_DIGEST }))
      .rejects.toThrow('company_work_countersign_invalid')
    await expect(notifyCompanyChildMemberErased({ ...child, memberRef: MEMBER_REF }))
      .rejects.toThrow('company_work_erasure_failed')
  })

  it('writes 0600 custody lock, blocks Personal Work across accounts, and fails closed on corrupt lock', async () => {
    const homeDir = makeTempDir('atum-cw-custody-')
    expect(hasCompanyCustodyLock(homeDir)).toBe(false)

    const lock = writeCompanyCustodyLock(
      {
        company: COMPANY_ID,
        companyProject: PROJECT_ID,
        designation: DESIGNATION_ID,
        homeId: HOME_ID,
        state: 'active'
      },
      homeDir
    )
    expect(lock.homeId).toBe(HOME_ID)
    expect(hasCompanyCustodyLock(homeDir)).toBe(true)
    expect(statSync(companyWorkCustodyLockPath(homeDir)).mode & 0o777).toBe(0o600)

    const accountA = { key: 'acct-a', generation: 1, root: makeTempDir('atum-acct-a-') }
    const accountB = { key: 'acct-b', generation: 1, root: makeTempDir('atum-acct-b-') }
    let currentAccount = accountA

    const workHost = new WorkHost({
      resources: makeTempDir('atum-res-'),
      isCompanyCustodyLocked: () => hasCompanyCustodyLock(homeDir),
      account: () => currentAccount,
      gatewayEnvironment: () => ({}),
      revokeCredentials: () => undefined,
      readAccess: async () => 'allowed',
      openProtons: async () => undefined,
      deliverableMessage: async () => undefined,
      deliverableStatus: async () => null,
      openDeliverable: async () => false
    })

    // Account A strictly refused Personal Work while custody lock exists:
    expect(workHost.enabled()).toBe(false)
    await expect(workHost.start({ continuation: false })).rejects.toThrow(COMPANY_WORK_CUSTODY_LOCKED_ERROR)

    // Switch to completely different Atum Account B in same OS account: STILL strictly refused!
    currentAccount = accountB
    expect(workHost.enabled()).toBe(false)
    await expect(workHost.start({ continuation: false })).rejects.toThrow(COMPANY_WORK_CUSTODY_LOCKED_ERROR)

    // Corrupt custody.json STILL fails closed and blocks Personal Work:
    writeFileSync(companyWorkCustodyLockPath(homeDir), '{broken', 'utf8')
    expect(hasCompanyCustodyLock(homeDir)).toBe(true)
    expect(readCompanyCustodyLock(homeDir).status).toBe('corrupt')
    expect(workHost.enabled()).toBe(false)
  })

  it('enforces mandatory company profile, strips CODEX_HOME/CLAUDE_CONFIG_DIR/XDG_*, and refuses Connect-forbidden policy', () => {
    const prevCodex = process.env.CODEX_HOME
    const prevClaude = process.env.CLAUDE_CONFIG_DIR
    const prevXdg = process.env.XDG_CONFIG_HOME
    process.env.CODEX_HOME = '/tmp/personal-codex'
    process.env.CLAUDE_CONFIG_DIR = '/tmp/personal-claude'
    process.env.XDG_CONFIG_HOME = '/tmp/personal-xdg'

    try {
      const env = companyWorkRuntimeEnvironment('/tmp/cw-home', '/tmp/resources')
      expect(env.CODEX_HOME).toBeUndefined()
      expect(env.CLAUDE_CONFIG_DIR).toBeUndefined()
      expect(env.XDG_CONFIG_HOME).toBeUndefined()
      expect(env.ATUM_WORK_PHONE_DOOR).toBeUndefined()

      const profile = buildCompanyWorkProfile()
      const digest = computeCompanyWorkProfileDigest(profile)
      const config = buildCompanyWorkStartConfig({
        companyHomeRoot: '/tmp/cw-home',
        resources: '/tmp/resources',
        companyId: COMPANY_ID,
        companyProjectId: PROJECT_ID,
        workProjectId: 'proj_company_01',
        designationId: DESIGNATION_ID,
        designationEpoch: 1,
        homeId: HOME_ID,
        companyProfile: profile as unknown as Record<string, unknown>,
        companyProfileDigest: digest,
        companyProxyBaseUrl: 'http://127.0.0.1:49000/v1',
        companyProxyKey: 'company-local-proxy-only',
        companyConnectorUrl: 'http://127.0.0.1:49001',
        companyConnectorToken: 'company-connector-only',
        mountDoor: true
      })

      expect(config.planProviderDefaults).toEqual({})
      expect((config.environment as Record<string, string>).ATUM_WORK_PHONE_DOOR).toBeUndefined()
      const launch = config.environment as Record<string, string>
      expect(launch.ATUM_WORK_DESKTOP_PEER_ENABLED).toBeUndefined()
      expect(launch.ATUM_COMPANY_MODE).toBe('1')
      expect(launch.ATUM_COMPANY_WORK_PROJECT_ID).toBe('proj_company_01')
      expect(launch.ATUM_COMPANY_CONNECTOR_TOKEN).toBe('company-connector-only')
      expect(JSON.parse(launch.ATUM_COMPANY_PROFILE_JSON)).toMatchObject({
        organization: expect.any(String),
        limits: { maxRuntimeMode: 'approval-required', providers: { allowedDrivers: ['acpRegistry'] } }
      })
      expect(JSON.parse(launch.ATUM_COMPANY_LAUNCH_ENV_JSON)).toMatchObject({
        ATUM_MANAGED_MODEL_PROXY_TOKEN: 'company-local-proxy-only'
      })
      expect(config.profileSource).toBe('/tmp/resources/runtime/hermes-agent/acp_adapter/profiles')
      expect(validateSystemPolicyForCompanyWork({ connectEnabled: false })).toEqual({
        allowed: false,
        reason: 'policy_forbids_connect'
      })
      expect(validateSystemPolicyForCompanyWork({ allowedDrivers: ['codex'] })).toEqual({
        allowed: false,
        reason: 'policy_forbids_acp_driver'
      })
      expect(validateSystemPolicyForCompanyWork({ connectEnabled: true, allowedDrivers: ['acpRegistry'] })).toEqual({
        allowed: true
      })
    } finally {
      if (prevCodex === undefined) {
        delete process.env.CODEX_HOME
      } else {
        process.env.CODEX_HOME = prevCodex
      }

      if (prevClaude === undefined) {
        delete process.env.CLAUDE_CONFIG_DIR
      } else {
        process.env.CLAUDE_CONFIG_DIR = prevClaude
      }

      if (prevXdg === undefined) {
        delete process.env.XDG_CONFIG_HOME
      } else {
        process.env.XDG_CONFIG_HOME = prevXdg
      }
    }
  })
})

describe('D1-host: Connector endpoints (/company-admission, /company-scope, /company-redeem, /company-run-open) & Run-open mutex', () => {
  it('enforces EdDSA admission, zero-tolerance exp, on-demand sync on higher agen, scope long-poll, redeem proofs, G-ACP kind_not_enabled, and per-run mutex', async () => {
    const auth = createEd25519Authority()
    const hostKey = createSoftwareDeviceSigner()
    const clientKey = createSoftwareDeviceSigner()

    let hostAgen = 5
    let syncAgeSec = 5
    let platformNowSec = 1797200010
    let syncCallCount = 0
    let redeemBehavior: 'ok' | 'ticket_void' | 'bad_host_proof' | 'offline' = 'ok'
    let activeRunOpenInFlight = 0
    let maxConcurrentRunOpens = 0
    let runOpenCalls = 0
    const lateCloses: unknown[] = []
    let onSubmitted: (() => void) | undefined
    const seenNonces = new Set<string>()

    const scopeHub = new CompanyWorkScopeHub()
    const jwks = new CompanyWorkJwksCache({
      jwksUrl: `${ISSUER}/api/work/company/jwks`,
      fetch: async () =>
        new Response(JSON.stringify(auth.jwks), {
          status: 200,
          headers: { 'content-type': 'application/json' }
        })
    })

    const getContext = () => ({
      issuer: ISSUER,
      homeId: HOME_ID,
      company: COMPANY_ID,
      hostDeviceServiceId: HOST_DEVICE_ID,
      hostEnrollmentEpoch: 3,
      linkEpoch: 12,
      environmentId: ENV_ID,
      designationId: DESIGNATION_ID,
      designationEpoch: 2,
      agen: hostAgen,
      state: 'active' as const,
      lastSyncAgeSeconds: syncAgeSec,
      platformNowSeconds: platformNowSec
    })

    const runGrants = new CompanyWorkRunGrantManager({
      getContext,
      signer: () => hostKey.signer,
      nowSeconds: () => platformNowSec,
      callPlatform: async (op, body) => {
        if (op === 'company_work_run_close') {
          lateCloses.push(body)
          return {
            reservationId: body.reservationId, state: 'closing', callDeadline: '2026-12-14T01:15:00Z',
            chargedMicroProtons: null, releasedMicroProtons: null, settledAt: null
          }
        }
        expect(op).toBe('company_work_run_open')
        const proof = (body.hostProof as { proof: { nonce: string }; signature: string }).proof
        expect(seenNonces.has(proof.nonce)).toBe(false)
        seenNonces.add(proof.nonce)
        activeRunOpenInFlight += 1
        maxConcurrentRunOpens = Math.max(maxConcurrentRunOpens, activeRunOpenInFlight)
        runOpenCalls += 1
        onSubmitted?.()
        await new Promise(resolve => setTimeout(resolve, 25))
        activeRunOpenInFlight -= 1

        return {
          reservationId: 'cf111111-1111-4111-8111-a11111111111',
          ceilingMicroProtons: 500_000,
          state: 'open',
          grant: `grant_token_generation_${String(runOpenCalls).padStart(20, '0')}`,
          grantGeneration: runOpenCalls,
          expiresAt: '2026-12-15T01:00:00Z'
        }
      }
    })

    const handlers = createCompanyWorkConnectorHandlers({
      isEnabled: () => true,
      runCeilingMicroProtons: () => 500_000,
      getContext,
      jwks,
      scopeHub,
      signer: () => hostKey.signer,
      runGrants,
      nowSeconds: () => platformNowSec,
      syncNow: async () => {
        syncCallCount += 1
        hostAgen = 6
      },
      callPlatform: async (op, body) => {
        expect(op).toBe('company_work_ticket_redeem')
        const proofEnvelope = body.hostProof as { proof: { nonce: string }; signature: string }
        expect(seenNonces.has(proofEnvelope.proof.nonce)).toBe(false)
        seenNonces.add(proofEnvelope.proof.nonce)

        if (redeemBehavior === 'offline') {
          throw new Error('network_unreachable')
        }

        if (redeemBehavior === 'ticket_void') {
          throw Object.assign(new Error('ticket_void'), { status: 409, code: 'ticket_void' })
        }

        if (redeemBehavior === 'bad_host_proof') {
          throw Object.assign(new Error('bad_host_proof'), { status: 401, code: 'bad_host_proof' })
        }

        return {
          outcome: 'redeemed',
          ticketId: body.ticketId,
          actionId: 'ca111111-1111-4111-8111-a11111111111',
          kind: 'Reply',
          actor: { ref: MEMBER_REF, role: 'member', authority: 'reply' },
          redeemedAt: '2026-12-14T01:00:05Z'
        }
      }
    })

    const secret = 'test-company-connector-secret'
    const server = new CompanyConnectorHttp(secret, handlers)
    const baseUrl = await server.start()

    try {
      const authHeaders = { authorization: `Bearer ${secret}`, 'content-type': 'application/json' }

      // 1. Unauthorized & Origin requests refused
      expect((await fetch(`${baseUrl}/company-admission`)).status).toBe(401)
      expect(
        (await fetch(`${baseUrl}/company-admission`, { headers: { ...authHeaders, origin: 'https://evil.test' } })).status
      ).toBe(404)
      // Personal routes do NOT exist on company connector
      expect((await fetch(`${baseUrl}/phone-admission`, { headers: authHeaders })).status).toBe(404)

      // 2. Valid read assertion succeeds
      const makeReadJwt = (overrides: Record<string, unknown> = {}, typ = 'atum-company-work+jwt') =>
        auth.signJwt(
          {
            iss: ISSUER,
            aud: `atum-company-work:${HOST_DEVICE_ID}`,
            sub: MEMBER_REF,
            iat: 1797200000,
            exp: 1797200060,
            jti: randomUUID(),
            space: 'company',
            purpose: 'read',
            company: COMPANY_ID,
            cgen: 999,
            inc: 3,
            host: { id: HOST_DEVICE_ID, epoch: 3, link: 12 },
            designation: { id: DESIGNATION_ID, epoch: 2, agen: 5 },
            env: ENV_ID,
            authority: 'reply',
            client: { kind: 'desktop', id: CLIENT_DEVICE_ID, epoch: 4, jkt: clientKey.idKid },
            ...overrides
          },
          typ
        )

      const admitOk = await fetch(`${baseUrl}/company-admission`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ assertion: makeReadJwt() })
      })
      expect(admitOk.status).toBe(200)
      expect((await fetch(`${baseUrl}/company-admission`, { headers: authHeaders })).status).toBe(404)
      expect((await fetch(`${baseUrl}/company-scope?after=1&after=2`, { headers: authHeaders })).status).toBe(400)
      const admitBody = (await admitOk.json()) as { admitted: boolean; authority: string }
      expect(admitBody.admitted).toBe(true)
      expect(admitBody.authority).toBe('reply')

      // Higher agen (6 > 5) triggers ONE on-demand sync and succeeds
      const admitHigher = await fetch(`${baseUrl}/company-admission`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          assertion: makeReadJwt({ designation: { id: DESIGNATION_ID, epoch: 2, agen: 6 } })
        })
      })
      expect(admitHigher.status).toBe(200)
      expect(syncCallCount).toBe(1)

      // Now lower agen (5 < 6) fails 403 authority_changed
      const admitLower = await fetch(`${baseUrl}/company-admission`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ assertion: makeReadJwt() })
      })
      expect(admitLower.status).toBe(403)
      expect((await admitLower.json()).error).toBe('authority_changed')

      // Cross-surface RD-7 token refused 400 bad_signature
      const admitWrongTyp = await fetch(`${baseUrl}/company-admission`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ assertion: makeReadJwt({}, 'atum-work-phone+jwt') })
      })
      expect(admitWrongTyp.status).toBe(400)

      // Stale sync (> 90s) fails 503 authority_unavailable
      syncAgeSec = 91
      const admitStale = await fetch(`${baseUrl}/company-admission`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          assertion: makeReadJwt({ designation: { id: DESIGNATION_ID, epoch: 2, agen: 6 } })
        })
      })
      expect(admitStale.status).toBe(503)
      syncAgeSec = 5

      // 3. /company-scope?after= long-poll wakes immediately on bump
      const currentScope = scopeHub.generation()
      const scopePollPromise = fetch(`${baseUrl}/company-scope?after=${currentScope}&wait=5`, {
        headers: authHeaders
      })
      setTimeout(() => scopeHub.bump('agen'), 20)
      const scopeRes = await scopePollPromise
      expect(scopeRes.status).toBe(200)
      expect(await scopeRes.json()).toEqual({ scope: currentScope + 1, changed: true })

      // 4. /company-redeem: AllowOnce & Answer refused 403 kind_not_enabled
      const allowOnceRes = await fetch(`${baseUrl}/company-redeem`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ kind: 'AllowOnce', ticket: 'x', action: {}, sig: 'y' })
      })
      expect(allowOnceRes.status).toBe(403)
      expect((await allowOnceRes.json()).error).toBe('kind_not_enabled')

      const answerRes = await fetch(`${baseUrl}/company-redeem`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ kind: 'Answer', ticket: 'x', action: {}, sig: 'y' })
      })
      expect(answerRes.status).toBe(403)
      expect((await answerRes.json()).error).toBe('kind_not_enabled')

      // Valid Reply redeem with real client P-256 sig & EdDSA ticket JWT
      const replyText = 'Run the suite and report.'
      const replyAction = {
        actionId: 'ca111111-1111-4111-8111-a11111111111',
        company: COMPANY_ID,
        designation: { id: DESIGNATION_ID, epoch: 2, agen: 6 },
        host: { id: HOST_DEVICE_ID, epoch: 3, link: 12 },
        env: ENV_ID,
        cgen: 41,
        inc: 3,
        thread: 'thr_company_01',
        iat: 1797200000,
        exp: 1797200120,
        client: { id: CLIENT_DEVICE_ID, epoch: 4, keyPurpose: 'identity' as const, jkt: clientKey.idKid },
        messageId: 'cc111111-1111-4111-8111-a11111111111',
        textSha256: companyWorkSha256Hex(replyText)
      }
      const { bytes: actionBytes, sha256: actionDigest } = companyWorkActionBytes('Reply', replyAction)
      const clientSigned = await clientKey.signer.signIdentity(actionBytes)
      const ticketJwt = auth.signJwt({
        iss: ISSUER,
        aud: `atum-company-work:${HOST_DEVICE_ID}`,
        sub: MEMBER_REF,
        iat: 1797200000,
        exp: 1797200120,
        jti: randomUUID(),
        space: 'company',
        purpose: 'Reply',
        company: COMPANY_ID,
        cgen: 41,
        inc: 3,
        host: { id: HOST_DEVICE_ID, epoch: 3, link: 12 },
        designation: { id: DESIGNATION_ID, epoch: 2, agen: 6 },
        env: ENV_ID,
        authority: 'reply',
        client: { kind: 'desktop', id: CLIENT_DEVICE_ID, epoch: 4, jkt: clientKey.idKid },
        act: { ticket: 'cb111111-1111-4111-8111-a11111111111', actionId: replyAction.actionId, digest: actionDigest },
        actor: { ref: MEMBER_REF, role: 'member', authority: 'reply' },
        cnf: {
          purpose: 'identity',
          jkt: clientKey.idKid,
          jwk: { kty: 'EC', crv: 'P-256', x: clientKey.idJwk.x, y: clientKey.idJwk.y }
        },
        stampedAt: '2026-12-14T01:00:00Z'
      })

      // Tampered delivered text fails 400 bad_signature (host recomputes textSha256!)
      const tamperedTextRes = await fetch(`${baseUrl}/company-redeem`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          kind: 'Reply',
          ticket: ticketJwt,
          action: replyAction,
          sig: clientSigned.sig,
          text: 'DIFFERENT TEXT'
        })
      })
      expect(tamperedTextRes.status).toBe(400)
      expect((await tamperedTextRes.json()).error).toBe('bad_signature')

      // Valid redeem succeeds
      const redeemOk = await fetch(`${baseUrl}/company-redeem`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          kind: 'Reply',
          ticket: ticketJwt,
          action: replyAction,
          sig: clientSigned.sig,
          text: replyText
        })
      })
      expect(redeemOk.status).toBe(200)
      const redeemedBody = (await redeemOk.json()) as { outcome: string; actionDigest: string }
      expect(redeemedBody.outcome).toBe('redeemed')
      expect(redeemedBody.actionDigest).toBe(actionDigest)

      // Propagates ticket_void (409), bad_host_proof (401), offline -> 503 authority_unavailable
      redeemBehavior = 'ticket_void'
      expect(
        (
          await fetch(`${baseUrl}/company-redeem`, {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({
              kind: 'Reply',
              ticket: ticketJwt,
              action: replyAction,
              sig: clientSigned.sig,
              text: replyText
            })
          })
        ).status
      ).toBe(409)

      redeemBehavior = 'bad_host_proof'
      expect(
        (
          await fetch(`${baseUrl}/company-redeem`, {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({
              kind: 'Reply',
              ticket: ticketJwt,
              action: replyAction,
              sig: clientSigned.sig,
              text: replyText
            })
          })
        ).status
      ).toBe(401)

      redeemBehavior = 'offline'
      const offlineRes = await fetch(`${baseUrl}/company-redeem`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          kind: 'Reply',
          ticket: ticketJwt,
          action: replyAction,
          sig: clientSigned.sig,
          text: replyText
        })
      })
      expect(offlineRes.status).toBe(503)
      expect((await offlineRes.json()).error).toBe('authority_unavailable')

      // Expired ticket refused 410 ticket_expired
      platformNowSec = 1797200120
      const expiredRes = await fetch(`${baseUrl}/company-redeem`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          kind: 'Reply',
          ticket: ticketJwt,
          action: replyAction,
          sig: clientSigned.sig,
          text: replyText
        })
      })
      expect(expiredRes.status).toBe(410)
      expect((await expiredRes.json()).error).toBe('ticket_expired')
      platformNowSec = 1797200010

      // 5. /company-run-open: overlapping retries serialized by per-run mutex, highest grantGeneration retained
      const open = () => fetch(`${baseUrl}/company-run-open`, {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify({
            designation: DESIGNATION_ID,
            designationEpoch: 2,
            homeId: HOME_ID,
            threadId: 'thr_company_01',
            runId: 'run_cw_01',
            origin: { kind: 'host_local' }
          })
      })
      const [open1, open2] = await Promise.all([open(), open()])
      expect(open1.status).toBe(200)
      expect(open2.status).toBe(200)
      // Separate HTTP connections can reach the mutex in either order. Require both exact replies.
      const replies = await Promise.all([open1.json(), open2.json()])
      expect(replies).toEqual(expect.arrayContaining([1, 2].map(grantGeneration => ({
        allowed: true, reservationId: 'cf111111-1111-4111-8111-a11111111111', grantGeneration
      }))))
      expect(maxConcurrentRunOpens).toBe(1)
      expect(runGrants.peekGrant(DESIGNATION_ID, 'run_cw_01')?.grantGeneration).toBe(2)
      const refresh = () => runGrants.reissueAfterSuperseded(DESIGNATION_ID, 'run_cw_01', 2)
      const refreshed = await Promise.all([refresh(), refresh()])
      expect(refreshed.map(g => g?.grantGeneration)).toEqual([3, 3])
      expect(runOpenCalls).toBe(3)
      const queue = () => runGrants.openRun({
        thread: 'thr_company_01', run: 'run_cw_01', origin: { kind: 'host_local' }, ceilingMicroProtons: 500_000
      })
      const queued = Promise.allSettled([queue(), queue()])
      runGrants.dropAllGrants()
      expect((await queued).every(r => r.status === 'rejected')).toBe(true)
      expect(runOpenCalls).toBe(3)
      expect(runGrants.peekGrant(DESIGNATION_ID, 'run_cw_01')).toBeUndefined()
      const submitted = new Promise<void>(resolve => {onSubmitted = resolve})
      const late = expect(queue()).rejects.toThrow('host_suspended')
      await submitted
      runGrants.dropAllGrants()
      await runGrants.drainPendingOpens()
      await late
      expect(lateCloses).toMatchObject([{
        reservationId: 'cf111111-1111-4111-8111-a11111111111', reason: 'host_shutdown'
      }])
      expect(runGrants.listOpenRuns()).toEqual([])
    } finally {
      await server.close()
    }
  })
})

describe('D1-host: Company Model Proxy (zero bearer, grant_superseded single retry, seal drops grants)', () => {
  it('forwards ONLY company gateway headers, retries once on 401 grant_superseded with same request key, and fails closed on seal', async () => {
    const hostKey = createSoftwareDeviceSigner()
    let openGen = 0
    const receivedGatewayRequests: { headers: Record<string, string | string[] | undefined> }[] = []

    const gatewayServer = createServer((req: IncomingMessage, res: ServerResponse) => {
      receivedGatewayRequests.push({ headers: { ...req.headers } })

      if (receivedGatewayRequests.length === 1) {
        res.writeHead(401, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: 'grant_superseded' }))

        return
      }

      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ id: 'cmpl_ok', choices: [{ message: { content: 'done' } }] }))
    })
    await new Promise<void>(resolve => gatewayServer.listen(0, '127.0.0.1', resolve))
    const gatewayPort = (gatewayServer.address() as AddressInfo).port

    let activeDesignation: string | undefined = DESIGNATION_ID
    const runGrants = new CompanyWorkRunGrantManager({
      getContext: () =>
        activeDesignation
          ? {
              issuer: ISSUER,
              company: COMPANY_ID,
              hostDeviceServiceId: HOST_DEVICE_ID,
              hostEnrollmentEpoch: 3,
              linkEpoch: 12,
              environmentId: ENV_ID,
              designationId: activeDesignation,
              designationEpoch: 2,
              agen: 5,
              state: 'active',
              lastSyncAgeSeconds: 5,
              platformNowSeconds: 1797200010
            }
          : undefined,
      signer: () => hostKey.signer,
      nowSeconds: () => 1797200010,
      callPlatform: async () => {
        openGen += 1

        return {
          reservationId: 'cf111111-1111-4111-8111-a11111111111',
          ceilingMicroProtons: 500_000,
          state: 'open',
          grant: `cw_grant_token_gen_${String(openGen).padStart(24, '0')}`,
          grantGeneration: openGen,
          expiresAt: '2026-12-15T01:00:00Z'
        }
      }
    })

    await runGrants.openRun({
      thread: 'thr_1',
      run: 'run_1',
      origin: { kind: 'host_local' },
      ceilingMicroProtons: 500_000
    })

    const proxy = new CompanyWorkModelProxy({
      gatewayOrigin: `http://127.0.0.1:${gatewayPort}`,
      designationId: () => activeDesignation,
      companyServerHome: () => undefined,
      runGrants,
      resolveRun: sessionId => (sessionId === 'acp-sess-1' ? { runId: 'run_1', threadId: 'thr_1' } : undefined)
    })
    const proxyBaseUrl = await proxy.start()

    try {
      const response = await fetch(`${proxyBaseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${proxy.localProxyKey}`,
          'content-type': 'application/json',
          'x-atum-session-id': 'acp-sess-1',
          cookie: 'session=should-be-stripped',
          'x-atum-principal': 'should-be-stripped'
        },
        body: JSON.stringify({ model: 'atum-managed', messages: [{ role: 'user', content: 'hi' }] })
      })

      expect(response.status).toBe(200)
      expect(receivedGatewayRequests).toHaveLength(2)

      // Verify ZERO account bearer / cookie / principal leaked, and SAME request key on retry with higher grant!
      const [firstReq, secondReq] = receivedGatewayRequests
      expect(firstReq!.headers.authorization).toBeUndefined()
      expect(firstReq!.headers.cookie).toBeUndefined()
      expect(firstReq!.headers['x-atum-principal']).toBeUndefined()
      expect(firstReq!.headers[COMPANY_WORK_GATEWAY_CLASS_HEADER]).toBe(COMPANY_WORK_GATEWAY_CLASS_VALUE)
      expect(firstReq!.headers[COMPANY_WORK_GRANT_HEADER]).toContain('gen_000000000000000000000001')
      expect(secondReq!.headers[COMPANY_WORK_GRANT_HEADER]).toContain('gen_000000000000000000000002')
      expect(secondReq!.headers[COMPANY_WORK_REQUEST_KEY_HEADER]).toBe(
        firstReq!.headers[COMPANY_WORK_REQUEST_KEY_HEADER]
      )

      // Seal drops grants and immediately refuses further model calls with company_payer_unavailable:
      activeDesignation = undefined
      runGrants.dropAllGrants()
      const sealedRes = await fetch(`${proxyBaseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${proxy.localProxyKey}`,
          'content-type': 'application/json',
          'x-atum-work-session-id': 'acp-sess-1'
        },
        body: JSON.stringify({ model: 'atum-managed', messages: [] })
      })
      expect(sealedRes.status).toBe(403)
      expect((await sealedRes.json()).error).toBe('company_payer_unavailable')
    } finally {
      await proxy.stop()
      await new Promise<void>(resolve => gatewayServer.close(() => resolve()))
    }
  })
})

describe('D1-host: Seal, Crash-safe cleanup journal & Claimant-signed receipt (R4-1)', () => {
  it('never deletes on seal, deletes ONLY company home on authorized erase, and recovers crashes at claimed/erasing/erased', async () => {
    const homeDir = makeTempDir('atum-cw-cleanup-')
    const claimantKey = createSoftwareDeviceSigner()
    const companyHome = companyWorkHomePath(homeDir, HOME_ID)
    const personalWorkDir = join(homeDir, '.atum', 'w', 'personal-home')
    mkdirSync(companyHome, { recursive: true })
    mkdirSync(personalWorkDir, { recursive: true })
    writeFileSync(join(companyHome, 'company-secret.txt'), 'company-data')
    writeFileSync(join(personalWorkDir, 'personal.txt'), 'personal-data')

    writeCompanyCustodyLock(
      {
        company: COMPANY_ID,
        companyProject: PROJECT_ID,
        designation: DESIGNATION_ID,
        homeId: HOME_ID,
        state: 'active'
      },
      homeDir
    )

    let sealCalled = 0
    let dropReceiptAckOnce = false
    const submittedReceipts: unknown[] = []

    const makeController = (onJournalTransition?: (stage: 'claimed' | 'erasing' | 'erased') => void) =>
      new CompanyWorkCleanupController({
        homeDir,
        sealLocalRuntime: async () => {
          sealCalled += 1
        },
        claimantSigner: () => claimantKey.signer,
        claimantDevice: () => ({ deviceServiceId: CLAIMANT_DEVICE_ID, enrollmentEpoch: 2 }),
        onJournalTransition,
        callPlatform: async (op, body) => {
          if (op === 'company_work_cleanup_claim') {
            const claim = (body as { claim: { kind: 'seal' | 'erase'; transition: number } }).claim

            return {
              claimId:
                claim.kind === 'seal'
                  ? 'cf222222-2222-4222-8222-a22222222221'
                  : 'cf222222-2222-4222-8222-a22222222222',
              homeId: HOME_ID,
              designation: DESIGNATION_ID,
              transition: claim.transition,
              kind: claim.kind,
              eraseAuthorized: claim.kind === 'erase',
              state: 'claimed',
              claimedAt: '2026-12-14T01:15:00Z'
            }
          }

          if (op === 'company_work_cleanup_receipt') {
            submittedReceipts.push(body)

            if (dropReceiptAckOnce) {
              dropReceiptAckOnce = false
              throw new Error('simulated_network_drop')
            }

            const receipt = (body as { receipt: { claimId: string; kind: 'seal' | 'erase'; transition: number } }).receipt

            return receipt.kind === 'seal'
              ? {
                  claimId: receipt.claimId,
                  homeId: HOME_ID,
                  designation: DESIGNATION_ID,
                  transition: receipt.transition,
                  kind: 'seal',
                  result: 'sealed',
                  custodyReleased: false,
                  dischargedTransitions: [],
                  confirmedAt: '2026-12-14T01:16:51Z'
                }
              : {
                  claimId: receipt.claimId,
                  homeId: HOME_ID,
                  designation: DESIGNATION_ID,
                  transition: receipt.transition,
                  kind: 'erase',
                  result: 'erased',
                  custodyReleased: true,
                  dischargedTransitions: [2, 3],
                  confirmedAt: '2026-12-14T01:33:31Z'
                }
          }

          throw new Error(`unexpected op ${op}`)
        }
      })

    // 1. Seal claim & receipt: NEVER deletes home, NEVER removes custody lock!
    const ctrl1 = makeController()
    const sealResult = await ctrl1.executeCleanup({
      homeId: HOME_ID,
      designation: DESIGNATION_ID,
      transition: 2,
      kind: 'seal'
    })
    expect(sealResult.outcome).toBe('confirmed')
    expect(sealCalled).toBeGreaterThan(0)
    expect(existsSync(companyHome)).toBe(true)
    expect(hasCompanyCustodyLock(homeDir)).toBe(true)
    expect(readCompanyCustodyLock(homeDir)).toMatchObject({ status: 'present', lock: { state: 'sealed' } })

    // 2. Simulate crash right after writing `erased` journal (lost Platform ack):
    dropReceiptAckOnce = true
    const ctrl2 = makeController()
    await expect(
      ctrl2.executeCleanup({
        homeId: HOME_ID,
        designation: DESIGNATION_ID,
        transition: 3,
        kind: 'erase'
      })
    ).rejects.toThrow('simulated_network_drop')

    // Company home is deleted, Personal Work is UNTOUCHED, journal & custody.json STILL exist until Platform ack!
    expect(existsSync(companyHome)).toBe(false)
    expect(existsSync(join(personalWorkDir, 'personal.txt'))).toBe(true)
    expect(listCleanupJournals(homeDir)).toHaveLength(1)
    expect(listCleanupJournals(homeDir)[0]!.state).toBe('erased')
    expect(hasCompanyCustodyLock(homeDir)).toBe(true)

    // 3. Startup recovery replays exact persisted signed receipt and removes journal + custody lock on ack!
    const ctrl3 = makeController()
    const recovered = await ctrl3.recoverPendingJournals()
    expect(recovered).toEqual([
      { claimId: 'cf222222-2222-4222-8222-a22222222222', kind: 'erase', outcome: 'confirmed' }
    ])
    expect(listCleanupJournals(homeDir)).toHaveLength(0)
    expect(hasCompanyCustodyLock(homeDir)).toBe(false)
    expect(existsSync(join(personalWorkDir, 'personal.txt'))).toBe(true)
    expect(submittedReceipts.length).toBeGreaterThanOrEqual(3)
    // Verify last two erase receipt submissions carried identical signed bytes (idempotent replay)
    expect(submittedReceipts[submittedReceipts.length - 1]).toEqual(
      submittedReceipts[submittedReceipts.length - 2]
    )
  })
})

describe('D1-host: Personal floor read (R4-2) & 7 -> 8 drain-then-accept recovery (§4.4)', () => {
  it('persists designation before returning and surfaces failed checkpoints', () => {
    const root = makeTempDir('atum-floor-')
    const options = { stateFilePath: personalFloorStatePath(root), callPlatform: vi.fn() }
    new PersonalFloorRecoveryController(options).observeDesignation(HOST_DEVICE_ID)
    expect(new PersonalFloorRecoveryController(options).canOpenPersonalWork()).toBe(false)
    const blocked = new PersonalFloorRecoveryController({
      ...options, stateFilePath: join(options.stateFilePath, 'blocked')
    })
    expect(() => blocked.observeDesignation(HOST_DEVICE_ID)).toThrow()
  })

  it('drains at old epoch 7 strictly BEFORE advancing to 8, requires fresh acceptance, and parses Atum-Work-Floor: 1 409 refusal', async () => {
    const accountRoot = makeTempDir('atum-floor-')
    const order: string[] = []

    const controller = new PersonalFloorRecoveryController({
      stateFilePath: personalFloorStatePath(accountRoot),
      callPlatform: async (op, body) => {
        expect(op).toBe('work_floor_read')
        expect(body.deviceServiceId).toBe(HOST_DEVICE_ID)

        return {
          deviceServiceId: HOST_DEVICE_ID,
          routeEpoch: 7,
          minimumAcceptanceEpoch: 8,
          acceptance: 'none',
          cutoffPending: true,
          companyHost: false
        }
      }
    })

    const step1 = await controller.drainThenPrepareAcceptance(HOST_DEVICE_ID, {
      drainAtOldEpoch: async oldEpoch => {
        order.push(`drain:${oldEpoch}`)
      },
      setLocalRouteEpoch: newEpoch => {
        order.push(`advance:${newEpoch}`)
      }
    })

    expect(order).toEqual(['drain:7', 'advance:8'])
    expect(step1.outcome).toBe('fresh_acceptance_required')
    expect(controller.canOpenPersonalWork()).toBe(false)

    // Complete fresh owner acceptance at epoch 8:
    await expect(controller.completeFreshAcceptance(HOST_DEVICE_ID, {})).rejects.toThrow('work_floor_enrollment_required')
    expect(controller.canOpenPersonalWork()).toBe(false)
    const enrolled = await controller.completeFreshAcceptance(HOST_DEVICE_ID, {
      enrollWithFreshAcceptance: async ({ routeEpoch }) => {
        order.push(`enroll:${routeEpoch}`)
      }
    })
    expect(enrolled.routeEpoch).toBe(8)
    expect(order).toEqual(['drain:7', 'advance:8', 'enroll:8'])
    expect(controller.canOpenPersonalWork()).toBe(true)

    // Verify deviceServiceCall negotiates Atum-Work-Floor: 1 and surfaces 409 fresh_acceptance_required
    let sentHeader: string | null = null
    const call = deviceServiceCall({
      endpoint: `${ISSUER}/api/matrix/v1/device-services`,
      bearer: async () => 'owner-bearer-token',
      negotiateWorkFloor: true,
      fetch: async (_url, init) => {
        sentHeader = new Headers(init?.headers).get('Atum-Work-Floor')

        return new Response(
          JSON.stringify({
            error: 'fresh_acceptance_required',
            details: { reason: 'fresh_acceptance_required', minimumAcceptanceEpoch: 8 }
          }),
          { status: 409, headers: { 'content-type': 'application/json' } }
        )
      }
    })

    await expect(call('work_enroll', { deviceServiceId: HOST_DEVICE_ID })).rejects.toMatchObject({
      status: 409,
      code: 'fresh_acceptance_required',
      minimumAcceptanceEpoch: 8
    })
    expect(sentHeader).toBe('1')
  })
})

describe('D1-host: CompanyWorkHostRuntime capability fail-closed, designation, sync, seal & unseal', () => {
  it('retains accepted custody and the home if acquiring the first link fails', async () => {
    const homeDir = makeTempDir('atum-cw-link-')
    const hostKey = createSoftwareDeviceSigner()
    const envAuth = createEd25519Authority()
    const runtime = new CompanyWorkHostRuntime({
      homeDir,
      isEnabled: () => true,
      platformOrigin: () => ISSUER,
      deviceIdentity: () => ({ deviceServiceId: HOST_DEVICE_ID, enrollmentEpoch: 3 }),
      deviceSigner: () => hostKey.signer,
      capabilities: () => ({
        schemaVersion: 1,
        companies: { [COMPANY_ID]: { contract: COMPANY_WORK_CONTRACT, entitled: true, enabled: true, allowOnce: false } }
      }),
      readLocalEnvironment: async ({ expectedProfileDigest }) => ({
        environmentId: ENV_ID, environmentKeyPem: envAuth.pem, reportedProfileDigest: expectedProfileDigest
      }),
      callPlatform: async (_, body) => ({
        designation: {
          id: DESIGNATION_ID, epoch: 1, agen: 1, homeId: (body.request as { homeId: string }).homeId,
          company: COMPANY_ID, companyProject: PROJECT_ID, state: 'active', memberAuthority: 'reply'
        },
        resumed: false, recordedAt: '2026-12-14T01:00:00Z'
      }),
      acquireCompanyLink: async () => { throw new Error('link_down') }
    })

    try {
      await expect(runtime.designateFirst({
        company: COMPANY_ID, companyProject: PROJECT_ID, workProjectId: 'proj_company_01',
        workspaceDigest: WORKSPACE_DIGEST, rootDigest: ROOT_DIGEST,
        custodyAttestation: COMPANY_WORK_CUSTODY_ATTESTATION
      })).rejects.toThrow('link_down')
      const custody = readCompanyCustodyLock(homeDir)
      expect(custody).toMatchObject({ status: 'present', lock: { state: 'sealed', designation: DESIGNATION_ID } })
      if (custody.status === 'present') {
        expect(existsSync(companyWorkHomePath(homeDir, custody.lock.homeId))).toBe(true)
      }
      expect(runtime.companyConnectorUrl).toBeUndefined()
    } finally {
      await runtime.dispose()
    }
  })

  it('fails closed when capability is OFF, allows rollout-exempt cleanup & floor reads, and handles full designate -> sync -> seal -> unseal flow when ON', async () => {
    const homeDir = makeTempDir('atum-cw-runtime-')
    const accountRoot = makeTempDir('atum-cw-acct-')
    const hostKey = createSoftwareDeviceSigner()
    const envAuth = createEd25519Authority()

    let flagEnabled = false
    let syncState: 'active' | 'suspended' = 'active'
    let syncEpoch = 1
    let syncAgen = 1
    const erasedMembers: string[] = []
    const expectedDigest = computeCompanyWorkProfileDigest(buildCompanyWorkProfile())

    const runtime = new CompanyWorkHostRuntime({
      isEnabled: () => flagEnabled,
      homeDir,
      accountRoot: () => accountRoot,
      platformOrigin: () => ISSUER,
      deviceIdentity: () => ({ deviceServiceId: HOST_DEVICE_ID, enrollmentEpoch: 3 }),
      deviceSigner: () => hostKey.signer,
      readLocalEnvironment: async () => ({
        environmentId: ENV_ID,
        environmentKeyPem: envAuth.pem,
        reportedProfileDigest: expectedDigest
      }),
      acquireCompanyLink: async () => ({
        endpoint: 'https://cw-host.work-tunnel.atum.test',
        newLink: true
      }),
      countersignEnvironment: async digestHex => envAuth.countersign(digestHex),
      onMemberErased: memberRef => {
        erasedMembers.push(memberRef)
      },
      callPlatform: async (op, body) => {
        if (op === 'work_floor_read') {
          return {
            deviceServiceId: HOST_DEVICE_ID,
            routeEpoch: 7,
            minimumAcceptanceEpoch: 8,
            acceptance: 'none',
            cutoffPending: false,
            companyHost: false
          }
        }

        if (op === 'company_work_cleanup_status') {
          return { homeId: body.homeId, status: 'none', pendingTransition: null, pendingKind: null }
        }

        if (op === 'company_work_host_designate') {
          const req = (body as { request: { homeId: string; company: string; companyProject: string }; signature: string })
          // Verify request signature cryptographically against host identity key!
          expect(
            verifyCompanyWorkDeviceSignature(
              hostKey.idSpkiB64u,
              Buffer.from(
                `atum.company-work.v1\0DesignateRequest\0${JSON.stringify(
                  Object.fromEntries(Object.entries(req.request).sort(([a], [b]) => a.localeCompare(b)))
                )}`
              ),
              req.signature
            )
          ).toBe(true)

          return {
            designation: {
              id: DESIGNATION_ID,
              epoch: 1,
              agen: 1,
              homeId: req.request.homeId,
              company: req.request.company,
              companyProject: req.request.companyProject,
              state: 'active',
              memberAuthority: 'reply'
            },
            resumed: false,
            recordedAt: '2026-12-14T01:00:00Z'
          }
        }

        if (op === 'company_work_host_statement_set') {
          return {
            designationId: DESIGNATION_ID,
            designationEpoch: syncEpoch,
            deviceServiceId: HOST_DEVICE_ID,
            enrollmentEpoch: 3,
            environmentId: ENV_ID,
            expiresAt: Date.now() + 900_000,
            recordedAt: Date.now()
          }
        }

        if (op === 'company_work_host_sync') {
          return {
            designation: {
              id: DESIGNATION_ID,
              epoch: syncEpoch,
              state: syncState,
              suspendReason: syncState === 'suspended' ? 'work_off' : null
            },
            agen: syncAgen,
            switchRevision: 2,
            fundingState: 'available',
            changes:
              syncState === 'active' && syncEpoch === 1
                ? [{ seq: 1, kind: 'member_erased', memberRef: MEMBER_REF, at: '2026-12-14T01:00:05Z' }]
                : [],
            serverTime: Math.floor(Date.now() / 1000)
          }
        }

        throw new Error(`unexpected op ${op}`)
      }
    })

    try {
      // 1. Default OFF: designation strictly fails closed with capability_off
      await expect(
        runtime.handleIpcRequest({
          kind: 'designateHost',
          company: COMPANY_ID,
          companyProject: PROJECT_ID,
          workProjectId: 'proj_company_01',
          workspaceDigest: WORKSPACE_DIGEST,
          rootDigest: ROOT_DIGEST,
          custodyAttestation: COMPANY_WORK_CUSTODY_ATTESTATION
        })
      ).rejects.toMatchObject({ code: 'capability_off' })

      // Rollout-exempt Personal floor read & cleanup status still work while capability is OFF (R4-2, §9.5)!
      const floor = await runtime.readPersonalFloor()
      expect(floor.minimumAcceptanceEpoch).toBe(8)
      const cleanupOff = await runtime.checkCleanupStatus(HOME_ID)
      expect(cleanupOff.status).toBe('none')

      // 2. Enable flag + Atum-Company-Work: 1 capability and designate
      flagEnabled = true
      runtime.setCapabilities({
        schemaVersion: 1,
        companies: {
          [COMPANY_ID]: {
            contract: COMPANY_WORK_CONTRACT,
            entitled: true,
            enabled: true,
            allowOnce: false
          }
        }
      })

      const activeSnapshot = await runtime.designateFirst({
        company: COMPANY_ID,
        companyProject: PROJECT_ID,
        workProjectId: 'proj_company_01',
        workspaceDigest: WORKSPACE_DIGEST,
        rootDigest: ROOT_DIGEST,
        custodyAttestation: COMPANY_WORK_CUSTODY_ATTESTATION
      })
      expect(activeSnapshot.hostMode).toBe('active')
      expect(activeSnapshot.custody.present).toBe(true)
      expect(activeSnapshot.designation?.linkEpoch).toBe(1)
      expect(runtime.companyConnectorUrl).toMatch(/^http:\/\/127\.0\.0\.1:/u)
      expect(MATRIX_COMPANY_WORK_IPC.request).toBe('matrix:company-work:request')

      // 3. Sync processes member_erased notice
      await runtime.syncNow()
      expect(erasedMembers).toEqual([MEMBER_REF])

      // 4. Work-off suspension via sync seals locally (stops connector, keeps custody lock & home)
      syncState = 'suspended'
      await runtime.syncNow()
      expect(runtime.snapshot().hostMode).toBe('suspended')
      expect(runtime.companyConnectorUrl).toBeUndefined()
      expect(hasCompanyCustodyLock(homeDir)).toBe(true)

      // 5. Work-on via ordinary signed sync at new epoch 2 unseals cleanly with NO cleanup claim!
      syncState = 'active'
      syncEpoch = 2
      syncAgen = 2
      await runtime.syncNow()
      expect(runtime.snapshot().hostMode).toBe('active')
      expect(runtime.snapshot().designation?.epoch).toBe(2)
      expect(runtime.companyConnectorUrl).toMatch(/^http:\/\/127\.0\.0\.1:/u)
      const scope = await runtime.connectorHandlers.waitScope(0, 0)
      expect(scope.changed).toBe(true)
      const delayedSync = expect(runtime.syncNow()).rejects.toThrow('host_suspended')
      await runtime.seal()
      await delayedSync
      expect(runtime.companyConnectorUrl).toBeUndefined()
      expect(runtime.snapshot().hostMode).toBe('sealed')
    } finally {
      await runtime.dispose()
      vi.restoreAllMocks()
    }
  })

  it('removes empty unconfirmed home on refused first designation, rejects profile digest mismatch, and enforces resume & cleanup_superseded rules', async () => {
    const homeDir = makeTempDir('atum-cw-edge-')
    const hostKey = createSoftwareDeviceSigner()
    const envAuth = createEd25519Authority()
    const expectedDigest = computeCompanyWorkProfileDigest(buildCompanyWorkProfile())

    let reportedDigest = expectedDigest
    let failDesignate = true
    let createdHomePath = ''

    const runtime = new CompanyWorkHostRuntime({
      isEnabled: () => true,
      homeDir,
      platformOrigin: () => ISSUER,
      deviceIdentity: () => ({ deviceServiceId: HOST_DEVICE_ID, enrollmentEpoch: 3 }),
      deviceSigner: () => hostKey.signer,
      capabilities: () => ({
        schemaVersion: 1,
        companies: {
          [COMPANY_ID]: {
            contract: COMPANY_WORK_CONTRACT,
            entitled: true,
            enabled: true,
            allowOnce: false
          }
        }
      }),
      readLocalEnvironment: async ({ homePath }) => {
        createdHomePath = homePath

        return {
          environmentId: ENV_ID,
          environmentKeyPem: envAuth.pem,
          reportedProfileDigest: reportedDigest
        }
      },
      acquireCompanyLink: async () => ({
        endpoint: 'https://cw-host.work-tunnel.atum.test',
        newLink: true
      }),
      countersignEnvironment: async digestHex => envAuth.countersign(digestHex),
      callPlatform: async (op, body) => {
        if (op === 'company_work_host_designate') {
          if (failDesignate) {
            throw Object.assign(new Error('authority_denied'), { status: 403, code: 'authority_denied' })
          }

          const req = (body as { request: { homeId: string; company: string; companyProject: string; resume: { designation: string } | null } }).request

          return {
            designation: {
              id: req.resume?.designation ?? DESIGNATION_ID,
              epoch: req.resume ? 2 : 1,
              agen: req.resume ? 2 : 1,
              homeId: req.homeId,
              company: req.company,
              companyProject: req.companyProject,
              state: 'active',
              memberAuthority: 'reply'
            },
            resumed: Boolean(req.resume),
            recordedAt: '2026-12-14T01:05:00Z'
          }
        }

        if (op === 'company_work_host_statement_set') {
          return {
            designationId: DESIGNATION_ID,
            designationEpoch: 2,
            deviceServiceId: HOST_DEVICE_ID,
            enrollmentEpoch: 3,
            environmentId: ENV_ID,
            expiresAt: Date.now() + 900_000,
            recordedAt: Date.now()
          }
        }

        if (op === 'company_work_cleanup_claim') {
          throw Object.assign(new Error('cleanup_superseded'), { status: 409, code: 'cleanup_superseded' })
        }

        throw new Error(`unexpected op ${op}`)
      }
    })

    try {
      // 1. Refused first designation cleans up empty unconfirmed home directory and leaves no custody lock
      await expect(
        runtime.designateFirst({
          company: COMPANY_ID,
          companyProject: PROJECT_ID,
          workProjectId: 'proj_company_01',
          workspaceDigest: WORKSPACE_DIGEST,
          rootDigest: ROOT_DIGEST,
          custodyAttestation: COMPANY_WORK_CUSTODY_ATTESTATION
        })
      ).rejects.toMatchObject({ code: 'authority_denied' })
      expect(createdHomePath).not.toBe('')
      expect(existsSync(createdHomePath)).toBe(false)
      expect(hasCompanyCustodyLock(homeDir)).toBe(false)

      // 2. Profile digest mismatch refuses designation before calling Platform
      reportedDigest = '0'.repeat(64)
      failDesignate = false
      await expect(
        runtime.designateFirst({
          company: COMPANY_ID,
          companyProject: PROJECT_ID,
          workProjectId: 'proj_company_01',
          workspaceDigest: WORKSPACE_DIGEST,
          rootDigest: ROOT_DIGEST,
          custodyAttestation: COMPANY_WORK_CUSTODY_ATTESTATION
        })
      ).rejects.toThrow('company_work_profile_digest_mismatch')
      expect(hasCompanyCustodyLock(homeDir)).toBe(false)

      // 3. In-place resume succeeds for matching company+project+designation, refuses different project or erasing state
      reportedDigest = expectedDigest
      const homePath = companyWorkHomePath(homeDir, HOME_ID)
      mkdirSync(homePath, { recursive: true })
      writeCompanyCustodyLock(
        {
          company: COMPANY_ID,
          companyProject: PROJECT_ID,
          designation: DESIGNATION_ID,
          homeId: HOME_ID,
          state: 'sealed'
        },
        homeDir
      )

      // Wrong project refused with resume_conflict:
      await expect(
        runtime.resumeDesignation({
          company: COMPANY_ID,
          companyProject: 'c9999999-9999-4999-8999-a99999999999',
          designation: DESIGNATION_ID,
          workProjectId: 'proj_other',
          workspaceDigest: WORKSPACE_DIGEST,
          rootDigest: ROOT_DIGEST,
          custodyAttestation: COMPANY_WORK_CUSTODY_ATTESTATION
        })
      ).rejects.toMatchObject({ code: 'resume_conflict' })

      // Matching project resumes in place at epoch 2:
      const resumed = await runtime.resumeDesignation({
        company: COMPANY_ID,
        companyProject: PROJECT_ID,
        designation: DESIGNATION_ID,
        workProjectId: 'proj_company_01',
        workspaceDigest: WORKSPACE_DIGEST,
        rootDigest: ROOT_DIGEST,
        custodyAttestation: COMPANY_WORK_CUSTODY_ATTESTATION
      })
      expect(resumed.hostMode).toBe('active')
      expect(resumed.designation?.epoch).toBe(2)

      // 4. Stale seal claim returning 409 cleanup_superseded returns superseded without deleting home or custody lock
      const sealRes = await runtime.cleanup.executeCleanup({
        homeId: HOME_ID,
        designation: DESIGNATION_ID,
        transition: 1,
        kind: 'seal'
      })
      expect(sealRes).toEqual({ outcome: 'superseded' })
      expect(existsSync(homePath)).toBe(true)
      expect(hasCompanyCustodyLock(homeDir)).toBe(true)

      // 5. Once state is erasing, resume is strictly refused with erase_authorized
      writeCompanyCustodyLock(
        {
          company: COMPANY_ID,
          companyProject: PROJECT_ID,
          designation: DESIGNATION_ID,
          homeId: HOME_ID,
          state: 'erasing'
        },
        homeDir
      )
      await expect(
        runtime.resumeDesignation({
          company: COMPANY_ID,
          companyProject: PROJECT_ID,
          designation: DESIGNATION_ID,
          workProjectId: 'proj_company_01',
          workspaceDigest: WORKSPACE_DIGEST,
          rootDigest: ROOT_DIGEST,
          custodyAttestation: COMPANY_WORK_CUSTODY_ATTESTATION
        })
      ).rejects.toMatchObject({ code: 'erase_authorized' })
    } finally {
      await runtime.dispose()
    }
  })

  it('recovers crash at claimed and erasing journal stages without touching Personal Work', async () => {
    const homeDir = makeTempDir('atum-cw-crash-stages-')
    const claimantKey = createSoftwareDeviceSigner()
    const companyHome = companyWorkHomePath(homeDir, HOME_ID)
    const personalDir = join(homeDir, '.atum', 'w', 'keep-personal')
    mkdirSync(companyHome, { recursive: true })
    mkdirSync(personalDir, { recursive: true })
    writeFileSync(join(companyHome, 'data.bin'), 'company')
    writeFileSync(join(personalDir, 'data.bin'), 'personal')
    writeCompanyCustodyLock(
      {
        company: COMPANY_ID,
        companyProject: PROJECT_ID,
        designation: DESIGNATION_ID,
        homeId: HOME_ID,
        state: 'sealed'
      },
      homeDir
    )

    const callPlatform = async (op: string, body: Record<string, unknown>) => {
      if (op === 'company_work_cleanup_claim') {
        return {
          claimId: 'cf222222-2222-4222-8222-a22222222229',
          homeId: HOME_ID,
          designation: DESIGNATION_ID,
          transition: 4,
          kind: 'erase',
          eraseAuthorized: true,
          state: 'claimed',
          claimedAt: '2026-12-14T01:40:00Z'
        }
      }

      if (op === 'company_work_cleanup_receipt') {
        const r = (body as { receipt: { claimId: string; transition: number } }).receipt

        return {
          claimId: r.claimId,
          homeId: HOME_ID,
          designation: DESIGNATION_ID,
          transition: r.transition,
          kind: 'erase',
          result: 'erased',
          custodyReleased: true,
          dischargedTransitions: [4],
          confirmedAt: '2026-12-14T01:41:00Z'
        }
      }

      throw new Error(`unexpected op ${op}`)
    }

    // Crash immediately after writing `erasing` journal (before deleting home):
    const crashingCtrl = new CompanyWorkCleanupController({
      homeDir,
      sealLocalRuntime: async () => undefined,
      claimantSigner: () => claimantKey.signer,
      claimantDevice: () => ({ deviceServiceId: CLAIMANT_DEVICE_ID, enrollmentEpoch: 2 }),
      callPlatform,
      onJournalTransition: stage => {
        if (stage === 'erasing') {
          throw new Error('simulated_power_loss_mid_erase')
        }
      }
    })

    await expect(
      crashingCtrl.executeCleanup({
        homeId: HOME_ID,
        designation: DESIGNATION_ID,
        transition: 4,
        kind: 'erase'
      })
    ).rejects.toThrow('simulated_power_loss_mid_erase')

    expect(existsSync(companyHome)).toBe(true)
    expect(hasCompanyCustodyLock(homeDir)).toBe(true)
    expect(listCleanupJournals(homeDir)[0]?.state).toBe('erasing')

    // Next startup recovers cleanly, deletes ONLY companyHome, submits signed receipt, removes custody lock:
    const wrongClaimant = new CompanyWorkCleanupController({
      homeDir,
      sealLocalRuntime: async () => undefined,
      claimantSigner: () => claimantKey.signer,
      claimantDevice: () => ({ deviceServiceId: HOST_DEVICE_ID, enrollmentEpoch: 2 }),
      callPlatform
    })
    expect(await wrongClaimant.recoverPendingJournals()).toMatchObject([{ outcome: 'deferred' }])
    expect(existsSync(companyHome)).toBe(true)
    const recoveryCtrl = new CompanyWorkCleanupController({
      homeDir,
      sealLocalRuntime: async () => undefined,
      claimantSigner: () => claimantKey.signer,
      claimantDevice: () => ({ deviceServiceId: CLAIMANT_DEVICE_ID, enrollmentEpoch: 2 }),
      callPlatform
    })
    const recovered = await recoveryCtrl.recoverPendingJournals()
    expect(recovered).toEqual([
      { claimId: 'cf222222-2222-4222-8222-a22222222229', kind: 'erase', outcome: 'confirmed' }
    ])
    expect(existsSync(companyHome)).toBe(false)
    expect(hasCompanyCustodyLock(homeDir)).toBe(false)
    expect(readFileSync(join(personalDir, 'data.bin'), 'utf8')).toBe('personal')
  })
})
