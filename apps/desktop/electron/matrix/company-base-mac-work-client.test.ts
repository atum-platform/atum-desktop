import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  COMPANY_BASE_MAC_CONTRACT,
  COMPANY_BASE_MAC_CONTRACT_HEADER,
  COMPANY_BASE_MAC_CONTRACT_HEADER_VALUE,
  companyBaseMacProofBytes,
  CompanyBaseMacSetRequestSchema
} from '../../shared/matrix-company-base-mac'

import {
  buildSignedCompanyBaseMacSetRequest,
  clearCompanyBaseMac,
  companyBaseMacEnvironmentKeySha256,
  type CompanyBaseMacLocalProvider,
  getCompanyBaseMacStatus,
  setCompanyBaseMac,
  verifyCompanyBaseMacDeviceSignature,
  verifyCompanyBaseMacEnvironmentSignature
} from './company-base-mac'
import {
  COMPANY_BASE_MAC_WORK_LOCAL_PREFIX,
  type CompanyBaseMacWorkControlTarget,
  createCompanyBaseMacWorkClient,
  normalizeCompanyBaseMacWorkOrigin
} from './company-base-mac-work-client'
import type { DeviceSigner } from './device/device-key'

const PLATFORM_RESOURCE = 'https://api.example.test/api/matrix/v1'
const COMPANY_ID = '06760000-0000-4000-8000-00000000c001'
const OTHER_COMPANY_ID = '06760000-0000-4000-8000-00000000c999'
const DEVICE_ID = '06760000-0000-4000-8000-00000000d001'
const ENV_ID = '06760000-0000-4000-8000-00000000e001'
const OTHER_ENV_ID = '06760000-0000-4000-8000-00000000e999'
const CUSTODIAN_ID = '06760000-0000-4000-8000-00000000f001'
const LOCAL_TOKEN = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef0123456789_'
const GRANT = { accessToken: 'mas-human-access-token' }
const NOW_MS = 1_800_000_000 * 1000
const ENDPOINT = 'https://base1.atumplatform.com'

interface RecordedRequest {
  readonly method: string
  readonly url: string
  readonly headers: IncomingMessage['headers']
  readonly bodyText: string
}

const openServers = new Set<Server>()

afterEach(async () => {
  await Promise.all(
    Array.from(openServers, server =>
      new Promise<void>(resolve => {
        server.close(() => resolve())
      })
    )
  )
  openServers.clear()
})

async function startLoopbackWorkServer(
  handler: (req: RecordedRequest, res: ServerResponse) => void | Promise<void>
): Promise<{ readonly origin: string; readonly requests: RecordedRequest[]; readonly close: () => Promise<void> }> {
  const requests: RecordedRequest[] = []

  const server = createServer((req, res) => {
    const chunks: Buffer[] = []

    req.on('data', chunk => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
    })
    req.on('end', () => {
      const recorded: RecordedRequest = {
        method: req.method ?? 'GET',
        url: req.url ?? '/',
        headers: req.headers,
        bodyText: Buffer.concat(chunks).toString('utf8')
      }

      requests.push(recorded)
      void Promise.resolve(handler(recorded, res)).catch(() => {
        if (!res.headersSent) {
          res.writeHead(500, { 'content-type': 'application/json' })
          res.end(JSON.stringify({ ok: false, error: 'unavailable' }))
        }
      })
    })
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject)
      resolve()
    })
  })
  openServers.add(server)
  const address = server.address() as AddressInfo

  return {
    origin: `http://127.0.0.1:${address.port}`,
    requests,
    close: async () => {
      openServers.delete(server)
      await new Promise<void>(resolve => server.close(() => resolve()))
    }
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store'
  })
  res.end(JSON.stringify(body))
}

function makeEd25519KeyFixture() {
  const pair = generateKeyPairSync('ed25519')
  const environmentKeyPem = (pair.publicKey.export({ format: 'pem', type: 'spki' }) as string).trim()
  const environmentKeySha256 = companyBaseMacEnvironmentKeySha256(environmentKeyPem)

  return {
    privateKey: pair.privateKey,
    environmentKeyPem,
    environmentKeySha256,
    signHexDigest: (digestSha256Hex: string) =>
      sign(null, Buffer.from(digestSha256Hex, 'hex'), pair.privateKey).toString('base64url')
  }
}

function makeSoftwareP256Signer(): {
  readonly signer: DeviceSigner
  readonly identitySpkiB64u: string
} {
  const identityPair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const approvalPair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const idSpki = identityPair.publicKey.export({ format: 'der', type: 'spki' }) as Buffer
  const apSpki = approvalPair.publicKey.export({ format: 'der', type: 'spki' }) as Buffer
  const identitySpkiB64u = idSpki.toString('base64url')
  const identityKid = createHash('sha256').update(idSpki).digest('base64url')
  const approvalSpkiB64u = apSpki.toString('base64url')
  const approvalKid = createHash('sha256').update(apSpki).digest('base64url')

  const publicKeys = async () => ({
    identity: { kid: identityKid, spki: identitySpkiB64u },
    approval: { kid: approvalKid, spki: approvalSpkiB64u }
  })

  return {
    identitySpkiB64u,
    signer: {
      existingKeys: publicKeys,
      publicKeys,
      signIdentity: async bytes => ({
        kid: identityKid,
        sig: sign('sha256', Buffer.from(bytes), {
          key: identityPair.privateKey,
          dsaEncoding: 'ieee-p1363'
        }).toString('base64url')
      }),
      signEnrollment: async bytes => ({
        kid: approvalKid,
        sig: sign('sha256', Buffer.from(bytes), {
          key: approvalPair.privateKey,
          dsaEncoding: 'ieee-p1363'
        }).toString('base64url')
      }),
      approve: async () => {
        throw new Error('approval_unused')
      }
    }
  }
}

function makeReadyEnvironmentBody(
  keyFixture: ReturnType<typeof makeEd25519KeyFixture>,
  overrides: Record<string, unknown> = {}
) {
  return {
    ok: true,
    contract: COMPANY_BASE_MAC_CONTRACT,
    environment: {
      companyId: COMPANY_ID,
      environmentId: ENV_ID,
      environmentKeyPem: keyFixture.environmentKeyPem,
      environmentKeySha256: keyFixture.environmentKeySha256,
      endpoint: ENDPOINT,
      epoch: 1,
      companySignedIn: true,
      provider: 'codex',
      ready: true,
      reason: null,
      ...overrides
    }
  }
}

function makePlatformJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' }
  })
}

function makeActivePlatformStatus(environmentKeySha256: string) {
  return {
    companyId: COMPANY_ID,
    state: 'active' as const,
    epoch: 1,
    ready: true,
    expired: false,
    heartbeatFresh: true,
    deviceServiceId: DEVICE_ID,
    enrollmentEpoch: 2,
    enrollmentId: `device:${DEVICE_ID}:2`,
    environmentId: ENV_ID,
    environmentKeySha256,
    endpoint: ENDPOINT,
    custodianPrincipal: CUSTODIAN_ID,
    expiresAt: '2027-01-01T00:00:00.000000Z',
    lastHeartbeatAt: '2026-12-23T00:00:00.000000Z',
    clearReason: null,
    updatedBy: CUSTODIAN_ID,
    updatedAt: '2026-12-23T00:00:00.000000Z'
  }
}

function makeClearedPlatformStatus(epoch = 2) {
  return {
    companyId: COMPANY_ID,
    state: 'cleared' as const,
    epoch,
    ready: false,
    expired: false,
    heartbeatFresh: false,
    deviceServiceId: null,
    enrollmentEpoch: null,
    enrollmentId: null,
    environmentId: null,
    environmentKeySha256: null,
    endpoint: null,
    custodianPrincipal: null,
    expiresAt: null,
    lastHeartbeatAt: null,
    clearReason: 'manual_clear' as const,
    updatedBy: CUSTODIAN_ID,
    updatedAt: '2026-12-23T00:00:00.000000Z'
  }
}

describe('normalizeCompanyBaseMacWorkOrigin (loopback-only enforcement)', () => {
  it('accepts strict loopback HTTP origins and rejects every non-loopback or malformed origin', () => {
    expect(normalizeCompanyBaseMacWorkOrigin('http://127.0.0.1:43210')).toBe('http://127.0.0.1:43210')
    expect(normalizeCompanyBaseMacWorkOrigin('http://127.0.0.1:43210/')).toBe('http://127.0.0.1:43210')
    expect(normalizeCompanyBaseMacWorkOrigin('http://[::1]:43210')).toBe('http://[::1]:43210')
    expect(normalizeCompanyBaseMacWorkOrigin('http://localhost:43210')).toBe('http://localhost:43210')

    for (const bad of [
      '',
      'https://127.0.0.1:43210',
      'https://base1.atumplatform.com',
      'http://127.0.0.2:43210',
      'http://0.0.0.0:43210',
      'http://192.168.1.10:43210',
      'http://localhost.evil.test:43210',
      'http://user:pass@127.0.0.1:43210',
      'http://127.0.0.1:43210/atum',
      'http://127.0.0.1:43210/?x=1',
      'http://127.0.0.1:43210/#frag',
      'file:///etc/passwd'
    ]) {
      expect(normalizeCompanyBaseMacWorkOrigin(bad), bad).toBeNull()
    }
  })

  it('refuses non-loopback origins and invalid bearer tokens with zero network calls', async () => {
    const fetcher = vi.fn<typeof fetch>()

    for (const target of [
      { origin: 'https://evil.example.com', token: LOCAL_TOKEN },
      { origin: 'http://10.0.0.5:3000', token: LOCAL_TOKEN },
      { origin: 'http://127.0.0.1:3000/extra', token: LOCAL_TOKEN },
      { origin: 'http://127.0.0.1:3000', token: '' },
      { origin: 'http://127.0.0.1:3000', token: 'bad token with space' },
      { origin: 'http://127.0.0.1:3000', token: 'bad\r\ntoken' }
    ]) {
      const client = createCompanyBaseMacWorkClient({ target: () => target, fetcher })

      expect(await client.resolveEnvironment(COMPANY_ID, AbortSignal.timeout(2_000))).toBeNull()
      expect(
        await client.revokeEnvironment({ companyId: COMPANY_ID, newEpoch: 2 }, AbortSignal.timeout(2_000))
      ).toBe(false)
    }

    expect(fetcher).not.toHaveBeenCalled()
  })
})

describe('company-base-mac-work-client over real loopback HTTP server', () => {
  it('resolves ready environment and round-trips real Ed25519 countersign into Platform set proof', async () => {
    const keyFixture = makeEd25519KeyFixture()
    const { signer, identitySpkiB64u } = makeSoftwareP256Signer()

    const server = await startLoopbackWorkServer((req, res) => {
      if (req.headers[COMPANY_BASE_MAC_CONTRACT_HEADER] !== COMPANY_BASE_MAC_CONTRACT_HEADER_VALUE) {
        sendJson(res, 426, { ok: false, error: 'contract_unsupported' })

        return
      }

      if (req.headers.authorization !== `Bearer ${LOCAL_TOKEN}`) {
        sendJson(res, 401, { ok: false, error: 'unauthenticated' })

        return
      }

      if (
        req.method === 'GET' &&
        req.url === `${COMPANY_BASE_MAC_WORK_LOCAL_PREFIX}/environments/${COMPANY_ID}`
      ) {
        sendJson(res, 200, makeReadyEnvironmentBody(keyFixture))

        return
      }

      if (
        req.method === 'POST' &&
        req.url === `${COMPANY_BASE_MAC_WORK_LOCAL_PREFIX}/environments/${COMPANY_ID}/countersign`
      ) {
        const body = JSON.parse(req.bodyText) as { digestSha256: string }

        sendJson(res, 200, {
          ok: true,
          contract: COMPANY_BASE_MAC_CONTRACT,
          environmentId: ENV_ID,
          environmentKeyPem: keyFixture.environmentKeyPem,
          environmentKeySha256: keyFixture.environmentKeySha256,
          signature: keyFixture.signHexDigest(body.digestSha256)
        })

        return
      }

      sendJson(res, 404, { ok: false, error: 'grant_not_found' })
    })

    const workClient = createCompanyBaseMacWorkClient({
      target: () => ({ origin: server.origin, token: LOCAL_TOKEN })
    })

    const localProvider: CompanyBaseMacLocalProvider = {
      deviceIdentity: () => ({
        deviceServiceId: DEVICE_ID,
        enrollmentEpoch: 2,
        enrollmentId: `device:${DEVICE_ID}:2`
      }),
      deviceSigner: () => signer,
      resolveEnvironment: (companyId, signal) => workClient.resolveEnvironment(companyId, signal),
      notifyRevoked: (input, signal) => workClient.revokeEnvironment(input, signal)
    }

    // 1. Read-only GET status resolves localMacReady without calling /provision or /countersign.
    const statusFetcher = vi.fn<typeof fetch>(async () =>
      makePlatformJsonResponse({
        ok: true,
        actorRole: 'owner',
        status: makeActivePlatformStatus(keyFixture.environmentKeySha256)
      })
    )

    const statusRes = await getCompanyBaseMacStatus(PLATFORM_RESOURCE, GRANT, COMPANY_ID, {
      signal: AbortSignal.timeout(5_000),
      localProvider,
      fetcher: statusFetcher
    })

    expect(statusRes).toMatchObject({ ok: true, view: { localMacReady: true, isThisMac: true } })
    expect(server.requests).toHaveLength(1)
    expect(server.requests[0]!.method).toBe('GET')
    expect(server.requests[0]!.headers.cookie).toBeUndefined()
    expect(server.requests[0]!.headers['x-atum-principal']).toBeUndefined()
    expect(server.requests[0]!.headers['x-atum-controller']).toBeUndefined()
    expect(server.requests[0]!.headers['x-atum-executor']).toBeUndefined()

    // 2. Set / Use this Mac resolves environment + countersigns over real loopback HTTP.
    const setFetcher = vi.fn<typeof fetch>(async () =>
      makePlatformJsonResponse({
        ok: true,
        status: makeActivePlatformStatus(keyFixture.environmentKeySha256),
        replaced: null
      })
    )

    const setRes = await setCompanyBaseMac(
      PLATFORM_RESOURCE,
      GRANT,
      { companyId: COMPANY_ID, expectedEpoch: 0, expirySeconds: 86_400 },
      { signal: AbortSignal.timeout(5_000), localProvider, fetcher: setFetcher, nowMs: () => NOW_MS }
    )

    expect(setRes).toMatchObject({ ok: true, replaced: null, view: { localMacReady: true, isThisMac: true } })
    expect(server.requests).toHaveLength(3)
    expect(server.requests[1]!.method).toBe('GET')
    expect(server.requests[2]!.method).toBe('POST')
    expect(server.requests[2]!.url).toBe(
      `${COMPANY_BASE_MAC_WORK_LOCAL_PREFIX}/environments/${COMPANY_ID}/countersign`
    )
    expect(server.requests[2]!.headers[COMPANY_BASE_MAC_CONTRACT_HEADER]).toBe('1')
    expect(server.requests[2]!.headers.authorization).toBe(`Bearer ${LOCAL_TOKEN}`)
    expect(server.requests[2]!.headers.cookie).toBeUndefined()

    const [, setInit] = setFetcher.mock.calls[0]!
    const wire = CompanyBaseMacSetRequestSchema.parse(JSON.parse(String(setInit?.body)))
    const proofBytes = companyBaseMacProofBytes(wire.proof.payload)

    expect(verifyCompanyBaseMacDeviceSignature(identitySpkiB64u, proofBytes, wire.proof.signature)).toBe(true)
    expect(
      verifyCompanyBaseMacEnvironmentSignature(
        keyFixture.environmentKeyPem,
        wire.proof.payload,
        wire.environmentProof.signature
      )
    ).toBe(keyFixture.environmentKeySha256)
  })

  it('fails closed when Work is offline, returns 404/426/403/401, or reports not-ready/not-signed-in/mismatched fields', async () => {
    const keyFixture = makeEd25519KeyFixture()

    // Null target (Work not running)
    const offlineClient = createCompanyBaseMacWorkClient({ target: () => null })

    expect(await offlineClient.resolveEnvironment(COMPANY_ID, AbortSignal.timeout(2_000))).toBeNull()

    // Closed loopback port (ECONNREFUSED)
    const closedServer = await startLoopbackWorkServer((_req, res) => sendJson(res, 200, {}))
    const closedOrigin = closedServer.origin

    await closedServer.close()

    const refusedClient = createCompanyBaseMacWorkClient({
      target: () => ({ origin: closedOrigin, token: LOCAL_TOKEN })
    })

    expect(await refusedClient.resolveEnvironment(COMPANY_ID, AbortSignal.timeout(2_000))).toBeNull()

    // HTTP refusal codes and malformed / mismatched payloads
    let mode = '404'

    const server = await startLoopbackWorkServer((_req, res) => {
      switch (mode) {
        case '404':
          sendJson(res, 404, { ok: false, error: 'grant_not_found' })

          break

        case '426':
          sendJson(res, 426, { ok: false, error: 'contract_unsupported' })

          break

        case '403':
          sendJson(res, 403, { ok: false, error: 'capability_off' })

          break

        case '401':
          sendJson(res, 401, { ok: false, error: 'unauthenticated' })

          break

        case 'not_ready':
          sendJson(res, 200, makeReadyEnvironmentBody(keyFixture, { ready: false, reason: 'missing_signin' }))

          break

        case 'not_signed_in':
          sendJson(res, 200, makeReadyEnvironmentBody(keyFixture, { companySignedIn: false }))

          break

        case 'company_mismatch':
          sendJson(res, 200, makeReadyEnvironmentBody(keyFixture, { companyId: OTHER_COMPANY_ID }))

          break

        case 'sha_mismatch':
          sendJson(res, 200, makeReadyEnvironmentBody(keyFixture, { environmentKeySha256: '0'.repeat(64) }))

          break

        case 'bad_endpoint':
          sendJson(
            res,
            200,
            makeReadyEnvironmentBody(keyFixture, { endpoint: 'https://tunnel-123.trycloudflare.com' })
          )

          break

        case 'extra_secret_key':
          sendJson(
            res,
            200,
            makeReadyEnvironmentBody(keyFixture, { rawCredentialPayload: 'leaked-secret' })
          )

          break

        case 'wrong_contract':
          sendJson(res, 200, {
            ...makeReadyEnvironmentBody(keyFixture),
            contract: 'atum.company-base-mac/2'
          })

          break

        default:
          sendJson(res, 500, { ok: false, error: 'unavailable' })
      }
    })

    const client = createCompanyBaseMacWorkClient({
      target: () => ({ origin: server.origin, token: LOCAL_TOKEN })
    })

    for (const nextMode of [
      '404',
      '426',
      '403',
      '401',
      'not_ready',
      'not_signed_in',
      'company_mismatch',
      'sha_mismatch',
      'bad_endpoint',
      'extra_secret_key',
      'wrong_contract'
    ]) {
      mode = nextMode
      expect(
        await client.resolveEnvironment(COMPANY_ID, AbortSignal.timeout(2_000)),
        nextMode
      ).toBeNull()
    }
  })

  it('rejects countersign mismatches, bad signature formats, forged signatures, and target rotation', async () => {
    const keyFixture = makeEd25519KeyFixture()
    const otherKeyFixture = makeEd25519KeyFixture()
    const { signer } = makeSoftwareP256Signer()
    let signMode = 'ok'

    const server = await startLoopbackWorkServer((req, res) => {
      if (req.method === 'GET') {
        sendJson(res, 200, makeReadyEnvironmentBody(keyFixture))

        return
      }

      const body = JSON.parse(req.bodyText) as { digestSha256: string }

      switch (signMode) {
        case 'env_id_mismatch':
          sendJson(res, 200, {
            ok: true,
            contract: COMPANY_BASE_MAC_CONTRACT,
            environmentId: OTHER_ENV_ID,
            environmentKeyPem: keyFixture.environmentKeyPem,
            environmentKeySha256: keyFixture.environmentKeySha256,
            signature: keyFixture.signHexDigest(body.digestSha256)
          })

          break

        case 'key_sha_mismatch':
          sendJson(res, 200, {
            ok: true,
            contract: COMPANY_BASE_MAC_CONTRACT,
            environmentId: ENV_ID,
            environmentKeyPem: otherKeyFixture.environmentKeyPem,
            environmentKeySha256: otherKeyFixture.environmentKeySha256,
            signature: otherKeyFixture.signHexDigest(body.digestSha256)
          })

          break

        case 'bad_sig_format':
          sendJson(res, 200, {
            ok: true,
            contract: COMPANY_BASE_MAC_CONTRACT,
            environmentId: ENV_ID,
            environmentKeyPem: keyFixture.environmentKeyPem,
            environmentKeySha256: keyFixture.environmentKeySha256,
            signature: 'too-short'
          })

          break

        case 'forged_sig':
          sendJson(res, 200, {
            ok: true,
            contract: COMPANY_BASE_MAC_CONTRACT,
            environmentId: ENV_ID,
            environmentKeyPem: keyFixture.environmentKeyPem,
            environmentKeySha256: keyFixture.environmentKeySha256,
            signature: keyFixture.signHexDigest('f'.repeat(64))
          })

          break

        case 'http_409':
          sendJson(res, 409, { ok: false, error: 'base_mac_inactive' })

          break

        default:
          sendJson(res, 200, {
            ok: true,
            contract: COMPANY_BASE_MAC_CONTRACT,
            environmentId: ENV_ID,
            environmentKeyPem: keyFixture.environmentKeyPem,
            environmentKeySha256: keyFixture.environmentKeySha256,
            signature: keyFixture.signHexDigest(body.digestSha256)
          })
      }
    })

    let activeTarget: CompanyBaseMacWorkControlTarget | null = {
      origin: server.origin,
      token: LOCAL_TOKEN
    }

    const client = createCompanyBaseMacWorkClient({ target: () => activeTarget })

    for (const badMode of ['env_id_mismatch', 'key_sha_mismatch', 'bad_sig_format', 'forged_sig', 'http_409']) {
      signMode = badMode
      const env = await client.resolveEnvironment(COMPANY_ID, AbortSignal.timeout(2_000))

      expect(env, badMode).not.toBeNull()

      const built = await buildSignedCompanyBaseMacSetRequest({
        companyId: COMPANY_ID,
        expectedEpoch: 0,
        device: { deviceServiceId: DEVICE_ID, enrollmentEpoch: 2, enrollmentId: `device:${DEVICE_ID}:2` },
        signer,
        environment: env!,
        nowMs: () => NOW_MS
      })

      expect(built, badMode).toEqual({ ok: false, error: 'bad_proof' })
    }

    // Target disappears / rotates between resolveEnvironment and countersign -> fails closed
    signMode = 'ok'
    const env = await client.resolveEnvironment(COMPANY_ID, AbortSignal.timeout(2_000))

    expect(env).not.toBeNull()
    activeTarget = null
    await expect(env!.countersign(createHash('sha256').update('test').digest())).rejects.toThrow(
      'company_base_mac_work_unavailable'
    )
  })

  it('honors AbortSignal cancellation during GET and countersign', async () => {
    const keyFixture = makeEd25519KeyFixture()
    const pendingResponses: ServerResponse[] = []
    let hangNextGet = false

    const server = await startLoopbackWorkServer((req, res) => {
      if (req.method === 'GET' && hangNextGet) {
        pendingResponses.push(res)

        return
      }

      if (req.method === 'GET') {
        sendJson(res, 200, makeReadyEnvironmentBody(keyFixture))

        return
      }

      // Hang on POST countersign until client aborts
      pendingResponses.push(res)
    })

    const client = createCompanyBaseMacWorkClient({
      target: () => ({ origin: server.origin, token: LOCAL_TOKEN }),
      getTimeoutMs: 5_000,
      countersignTimeoutMs: 5_000
    })

    // Pre-aborted signal -> zero network calls, returns null
    const preAborted = new AbortController()

    preAborted.abort()
    expect(await client.resolveEnvironment(COMPANY_ID, preAborted.signal)).toBeNull()
    expect(server.requests).toHaveLength(0)

    // In-flight abort during GET -> returns null promptly
    hangNextGet = true
    const getAbortCtrl = new AbortController()
    const getPromise = client.resolveEnvironment(COMPANY_ID, getAbortCtrl.signal)

    setTimeout(() => getAbortCtrl.abort(), 30)
    expect(await getPromise).toBeNull()

    // In-flight abort during countersign rejects promptly
    hangNextGet = false
    const resolveCtrl = new AbortController()
    const env = await client.resolveEnvironment(COMPANY_ID, resolveCtrl.signal)

    expect(env).not.toBeNull()
    const signCtrl = new AbortController()
    const signPromise = env!.countersign(createHash('sha256').update('abort-test').digest(), signCtrl.signal)

    setTimeout(() => signCtrl.abort(), 30)
    await expect(signPromise).rejects.toThrow()

    for (const res of pendingResponses) {
      res.destroy()
    }
  })

  it('notifies local Work /revoke best-effort on clear and still succeeds when Work is offline or errors', async () => {
    const keyFixture = makeEd25519KeyFixture()
    let revokedBody: unknown = null

    const server = await startLoopbackWorkServer((req, res) => {
      if (
        req.method === 'POST' &&
        req.url === `${COMPANY_BASE_MAC_WORK_LOCAL_PREFIX}/environments/${COMPANY_ID}/revoke`
      ) {
        revokedBody = JSON.parse(req.bodyText)
        sendJson(res, 200, {
          ok: true,
          contract: COMPANY_BASE_MAC_CONTRACT,
          companyId: COMPANY_ID,
          previousEpoch: 1,
          newEpoch: 2,
          clearedPins: true,
          cancelledTurns: [],
          allAcknowledged: true,
          unresolvedCount: 0,
          environment: makeReadyEnvironmentBody(keyFixture, {
            epoch: 2,
            companySignedIn: false,
            provider: null,
            ready: false,
            reason: 'missing_signin'
          }).environment
        })

        return
      }

      if (req.method === 'GET') {
        sendJson(
          res,
          200,
          makeReadyEnvironmentBody(keyFixture, {
            epoch: 2,
            companySignedIn: false,
            provider: null,
            ready: false,
            reason: 'missing_signin'
          })
        )

        return
      }

      sendJson(res, 404, { ok: false, error: 'grant_not_found' })
    })

    const platformClearFetcher = vi.fn<typeof fetch>(async () =>
      makePlatformJsonResponse({
        ok: true,
        alreadyCleared: false,
        status: makeClearedPlatformStatus(2),
        revocation: {
          changed: true,
          clearedEpoch: 1,
          newEpoch: 2,
          revokedGrants: 1,
          cancelledInflightGrants: 0,
          cancelledTurns: 0
        }
      })
    )

    // 1. Online Work receives /revoke with exact { newEpoch, reason }
    const onlineWorkClient = createCompanyBaseMacWorkClient({
      target: () => ({ origin: server.origin, token: LOCAL_TOKEN })
    })

    const { signer } = makeSoftwareP256Signer()

    const clearOnline = await clearCompanyBaseMac(
      PLATFORM_RESOURCE,
      GRANT,
      { companyId: COMPANY_ID, expectedEpoch: 1 },
      {
        signal: AbortSignal.timeout(5_000),
        fetcher: platformClearFetcher,
        localProvider: {
          deviceIdentity: () => ({
            deviceServiceId: DEVICE_ID,
            enrollmentEpoch: 2,
            enrollmentId: `device:${DEVICE_ID}:2`
          }),
          deviceSigner: () => signer,
          resolveEnvironment: (companyId, signal) => onlineWorkClient.resolveEnvironment(companyId, signal),
          notifyRevoked: (input, signal) => onlineWorkClient.revokeEnvironment(input, signal)
        }
      }
    )

    expect(clearOnline).toMatchObject({
      ok: true,
      alreadyCleared: false,
      view: { status: { state: 'cleared', epoch: 2 }, localMacReady: false }
    })
    expect(revokedBody).toEqual({ newEpoch: 2, reason: 'manual_clear' })

    // 2. Offline Work (closed port) MUST NOT block authorized clear
    const closedOrigin = server.origin

    await server.close()

    const offlineWorkClient = createCompanyBaseMacWorkClient({
      target: () => ({ origin: closedOrigin, token: LOCAL_TOKEN }),
      revokeTimeoutMs: 1_000
    })

    const clearOffline = await clearCompanyBaseMac(
      PLATFORM_RESOURCE,
      GRANT,
      { companyId: COMPANY_ID, expectedEpoch: 1 },
      {
        signal: AbortSignal.timeout(5_000),
        fetcher: platformClearFetcher,
        localProvider: {
          deviceIdentity: () => ({
            deviceServiceId: DEVICE_ID,
            enrollmentEpoch: 2,
            enrollmentId: `device:${DEVICE_ID}:2`
          }),
          deviceSigner: () => signer,
          resolveEnvironment: (companyId, signal) => offlineWorkClient.resolveEnvironment(companyId, signal),
          notifyRevoked: (input, signal) => offlineWorkClient.revokeEnvironment(input, signal)
        }
      }
    )

    expect(clearOffline).toMatchObject({
      ok: true,
      alreadyCleared: false,
      view: { status: { state: 'cleared', epoch: 2 }, localMacReady: false }
    })
  })
})
