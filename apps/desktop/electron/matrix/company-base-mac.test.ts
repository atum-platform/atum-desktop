import { createHash, generateKeyPairSync, sign } from 'node:crypto'

import { describe, expect, it, vi } from 'vitest'

import {
  COMPANY_BASE_MAC_CONTRACT_HEADER,
  COMPANY_BASE_MAC_CONTRACT_HEADER_VALUE,
  COMPANY_BASE_MAC_PROOF_DOMAIN,
  companyBaseMacProofBytes,
  type CompanyBaseMacProofPayload,
  CompanyBaseMacSetRequestSchema
} from '../../shared/matrix-company-base-mac'

import {
  buildCompanyBaseMacUrl,
  buildSignedCompanyBaseMacSetRequest,
  clearCompanyBaseMac,
  companyBaseMacBodyDigest,
  companyBaseMacEnvironmentKeySha256,
  type CompanyBaseMacLocalProvider,
  getCompanyBaseMacStatus,
  handleCompanyBaseMacClear,
  handleCompanyBaseMacGet,
  handleCompanyBaseMacSet,
  linkedWorkEnvironment,
  setCompanyBaseMac,
  verifyCompanyBaseMacDeviceSignature,
  verifyCompanyBaseMacEnvironmentSignature
} from './company-base-mac'
import type { DeviceSigner } from './device/device-key'

const RESOURCE = 'https://api.example.test/api/matrix/v1'
const COMPANY_ID = '06760000-0000-4000-8000-00000000c001'
const OTHER_COMPANY_ID = '06760000-0000-4000-8000-00000000c999'
const DEVICE_ID = '06760000-0000-4000-8000-00000000d001'
const OTHER_DEVICE_ID = '06760000-0000-4000-8000-00000000d002'
const ENV_ID = '06760000-0000-4000-8000-00000000e001'
const CUSTODIAN_ID = '06760000-0000-4000-8000-00000000f001'
const GRANT = { accessToken: 'mas-human-access-token' }
const NOW_SEC = 1_800_000_000
const NOW_MS = NOW_SEC * 1000
const UI_URL = 'https://ui.atum.test/matrix.html'
const IDENTITY = { userId: '@owner:atumplatform.com', deviceId: 'DEV1' }

function jsonResponse(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...extraHeaders }
  })
}

function makeSoftwareP256Signer(): {
  signer: DeviceSigner
  identitySpkiB64u: string
  identityKid: string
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

  const signer: DeviceSigner = {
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

  return { signer, identitySpkiB64u, identityKid }
}

function makeEd25519Environment(endpoint = 'https://base1.atumplatform.com') {
  const envPair = generateKeyPairSync('ed25519')
  const environmentKeyPem = (envPair.publicKey.export({ format: 'pem', type: 'spki' }) as string).trim()
  const environmentKeySha256 = companyBaseMacEnvironmentKeySha256(environmentKeyPem)

  return {
    environment: {
      environmentId: ENV_ID,
      environmentKeyPem,
      endpoint,
      countersign: async (statement: CompanyBaseMacProofPayload) =>
        sign(null, createHash('sha256').update(companyBaseMacProofBytes(statement)).digest(), envPair.privateKey).toString('base64url')
    },
    environmentKeyPem,
    environmentKeySha256
  }
}

function makeActiveStatus(overrides: Record<string, unknown> = {}) {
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
    environmentKeySha256: 'a'.repeat(64),
    endpoint: 'https://base1.atumplatform.com',
    custodianPrincipal: CUSTODIAN_ID,
    expiresAt: '2027-01-01T00:00:00.000000Z',
    lastHeartbeatAt: '2026-12-23T00:00:00.000000Z',
    clearReason: null,
    updatedBy: CUSTODIAN_ID,
    updatedAt: '2026-12-23T00:00:00.000000Z',
    ...overrides
  }
}

function makeClearedStatus(overrides: Record<string, unknown> = {}) {
  return {
    companyId: COMPANY_ID,
    state: 'cleared' as const,
    epoch: 2,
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
    updatedAt: '2026-12-23T00:00:00.000000Z',
    ...overrides
  }
}

function makeCaller() {
  const mainFrame = { url: UI_URL }
  const ui = { mainFrame }
  const event = { sender: ui, senderFrame: mainFrame }

  return { event, ui, uiUrl: UI_URL }
}

describe('company-base-mac/1 URL, digest, and real P-256 + Ed25519 possession proofs', () => {
  it('validates resource base and companyId before URL interpolation', () => {
    expect(buildCompanyBaseMacUrl(RESOURCE, COMPANY_ID)).toBe(`${RESOURCE}/companies/${COMPANY_ID}/base-mac`)
    expect(buildCompanyBaseMacUrl(`${RESOURCE}/`, COMPANY_ID)).toBe(`${RESOURCE}/companies/${COMPANY_ID}/base-mac`)
    expect(buildCompanyBaseMacUrl('http://127.0.0.1:3000/api/matrix/v1', COMPANY_ID)).toBe(
      `http://127.0.0.1:3000/api/matrix/v1/companies/${COMPANY_ID}/base-mac`
    )
    expect(buildCompanyBaseMacUrl('http://remote.example.test/api/matrix/v1', COMPANY_ID)).toBeNull()
    expect(buildCompanyBaseMacUrl(RESOURCE, '../evil')).toBeNull()
  })

  it('matches Platform canonical bodyDigest test vector and ignores proof fields', () => {
    expect(
      companyBaseMacBodyDigest({
        messages: [{ role: 'user', content: 'Hello base Mac' }],
        maxTokens: 256
      })
    ).toBe('8d427e1f45029efb5ed447538ae72ec2bd94cd1b06d18c355e630abf88c80914')

    const body = { deviceServiceId: DEVICE_ID, expectedEpoch: 0 }

    expect(
      companyBaseMacBodyDigest({ ...body, proof: { fake: 1 }, environmentProof: { fake: 2 } })
    ).toBe(companyBaseMacBodyDigest(body))
  })

  it('uses the active Work link for both proofs, stays read-only on lookup and stops on account changes', async () => {
    const { environment } = makeEd25519Environment()
    const { countersign, ...metadata } = environment
    let current = true
    const request = vi.fn<typeof fetch>(async (url, init) => {
      expect(url).toBe('http://127.0.0.1:5151/api/connect/relay-binding')
      expect(init?.redirect).toBe('error')
      expect(init?.credentials).toBe('omit')
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer local-only')
      if (init?.method === 'GET') {return jsonResponse(metadata)}

      return jsonResponse({ signature: await countersign(JSON.parse(String(init?.body))) })
    })
    const args = [() => 'local-only', () => current, new AbortController().signal, request] as const

    expect(await linkedWorkEnvironment('https://external.invalid', ...args)).toBeNull()
    expect(request).not.toHaveBeenCalled()
    const local = await linkedWorkEnvironment('http://127.0.0.1:5151', ...args)

    expect(request).toHaveBeenCalledTimes(1)
    if (!local) {throw new Error('linked environment unavailable')}

    const signed = await buildSignedCompanyBaseMacSetRequest({
      companyId: COMPANY_ID, expectedEpoch: 0, device: { deviceServiceId: DEVICE_ID, enrollmentEpoch: 1, enrollmentId: 'enr_1' },
      signer: makeSoftwareP256Signer().signer, environment: local
    })

    expect(signed.ok).toBe(true)
    expect(JSON.stringify(signed)).not.toContain('local-only')
    current = false
    if (signed.ok) {await expect(local.countersign(signed.request.proof.payload)).rejects.toThrow()}
    expect(request).toHaveBeenCalledTimes(2)
  })

  it('constructs and verifies real P-256 IEEE P1363 device proof + Ed25519 environment countersignature', async () => {
    const { signer, identitySpkiB64u } = makeSoftwareP256Signer()
    const { environment, environmentKeyPem, environmentKeySha256 } = makeEd25519Environment()

    const built = await buildSignedCompanyBaseMacSetRequest({
      companyId: COMPANY_ID,
      expectedEpoch: 0,
      expirySeconds: 86_400,
      device: {
        deviceServiceId: DEVICE_ID,
        enrollmentEpoch: 2,
        enrollmentId: 'enr_mac_01'
      },
      signer,
      environment,
      nowMs: () => NOW_MS
    })

    expect(built.ok).toBe(true)

    if (!built.ok) {
      return
    }

    const req = CompanyBaseMacSetRequestSchema.parse(built.request)

    expect(req.deviceServiceId).toBe(DEVICE_ID)
    expect(req.enrollmentEpoch).toBe(2)
    expect(req.enrollmentId).toBe('enr_mac_01')
    expect(req.environmentId).toBe(ENV_ID)
    expect(req.endpoint).toBe('https://base1.atumplatform.com')
    expect(req.expectedEpoch).toBe(0)
    expect(req.expiresAt).toBe(NOW_SEC + 86_400)
    expect(req.proof.payload.operation).toBe('company_base_mac_set')
    expect(req.proof.payload.companyId).toBe(COMPANY_ID)
    expect(req.proof.payload.environmentKeySha256).toBe(environmentKeySha256)
    expect(req.proof.payload.expiresAt).toBe(NOW_SEC + 60)
    expect(req.proof.payload.bodyDigest).toBe(companyBaseMacBodyDigest(req))

    const proofBytes = companyBaseMacProofBytes(req.proof.payload)

    expect(new TextDecoder().decode(proofBytes).startsWith(COMPANY_BASE_MAC_PROOF_DOMAIN)).toBe(true)
    expect(verifyCompanyBaseMacDeviceSignature(identitySpkiB64u, proofBytes, req.proof.signature)).toBe(true)
    expect(verifyCompanyBaseMacDeviceSignature(identitySpkiB64u, proofBytes, `${'B'.repeat(85)}A`)).toBe(false)
    expect(
      verifyCompanyBaseMacEnvironmentSignature(
        environmentKeyPem,
        req.proof.payload,
        req.environmentProof.signature
      )
    ).toBe(environmentKeySha256)
    expect(
      verifyCompanyBaseMacEnvironmentSignature(environmentKeyPem, req.proof.payload, `${'C'.repeat(85)}A`)
    ).toBeNull()
  })

  it('rejects .trycloudflare.com, arbitrary URLs, IPs, and ports before signing', async () => {
    const { signer } = makeSoftwareP256Signer()
    const signSpy = vi.spyOn(signer, 'signIdentity')

    for (const badEndpoint of [
      'https://tunnel-123.trycloudflare.com',
      'https://evil.example.com',
      'https://127.0.0.1',
      'https://base1.atumplatform.com:8443',
      'https://base1.atumplatform.com/mcp'
    ]) {
      const { environment } = makeEd25519Environment(badEndpoint)
      const res = await buildSignedCompanyBaseMacSetRequest({
        companyId: COMPANY_ID,
        expectedEpoch: 0,
        device: { deviceServiceId: DEVICE_ID, enrollmentEpoch: 1, enrollmentId: 'enr_1' },
        signer,
        environment,
        nowMs: () => NOW_MS
      })

      expect(res, badEndpoint).toEqual({ ok: false, error: 'invalid_endpoint' })
    }

    expect(signSpy).not.toHaveBeenCalled()
  })
})

describe('company-base-mac/1 HTTP controller (GET, POST, DELETE, refusal mapping)', () => {
  it('GET reads metadata-only status with contract header and computes isThisMac + display name', async () => {
    const { signer } = makeSoftwareP256Signer()
    const status = makeActiveStatus()
    const fetcher = vi.fn<typeof fetch>(async () =>
      jsonResponse({ ok: true, actorRole: 'owner', status }, 200)
    )
    const localProvider: CompanyBaseMacLocalProvider = {
      deviceIdentity: () => ({ deviceServiceId: DEVICE_ID, enrollmentEpoch: 2, enrollmentId: 'enr_1' }),
      deviceSigner: () => signer,
      resolveEnvironment: async () => null,
      ownerMacDisplayName: async id => (id === DEVICE_ID ? 'Minh’s MacBook Pro' : null)
    }

    const res = await getCompanyBaseMacStatus(RESOURCE, GRANT, COMPANY_ID, {
      signal: AbortSignal.timeout(5_000),
      localProvider,
      fetcher
    })

    expect(res).toEqual({
      ok: true,
      view: {
        actorRole: 'owner',
        canManage: true,
        status,
        isThisMac: true,
        localDeviceServiceId: DEVICE_ID,
        localMacReady: false,
        activeDeviceDisplayName: 'Minh’s MacBook Pro'
      }
    })

    const [url, init] = fetcher.mock.calls[0]!

    expect(url).toBe(`${RESOURCE}/companies/${COMPANY_ID}/base-mac`)
    expect(init?.method).toBe('GET')
    expect(init?.redirect).toBe('error')
    expect(init?.credentials).toBe('omit')
    expect(init?.cache).toBe('no-store')
    expect((init?.headers as Record<string, string>)[COMPANY_BASE_MAC_CONTRACT_HEADER]).toBe(
      COMPANY_BASE_MAC_CONTRACT_HEADER_VALUE
    )

    // Another Mac + member role -> canManage: false, isThisMac: false
    const otherStatus = makeActiveStatus({ deviceServiceId: OTHER_DEVICE_ID })
    const memberFetcher = vi.fn<typeof fetch>(async () =>
      jsonResponse({ ok: true, actorRole: 'member', status: otherStatus }, 200)
    )
    const memberRes = await getCompanyBaseMacStatus(RESOURCE, GRANT, COMPANY_ID, {
      signal: AbortSignal.timeout(5_000),
      localProvider,
      fetcher: memberFetcher
    })

    expect(memberRes).toEqual({
      ok: true,
      view: {
        actorRole: 'member',
        canManage: false,
        status: otherStatus,
        isThisMac: false,
        localDeviceServiceId: DEVICE_ID,
        localMacReady: false,
        activeDeviceDisplayName: null
      }
    })
  })

  it('requires the requested company runtime for readiness without signing on GET or DELETE', async () => {
    const { signer } = makeSoftwareP256Signer()
    const { environment } = makeEd25519Environment()
    const countersign = vi.spyOn(environment, 'countersign')
    const signIdentity = vi.spyOn(signer, 'signIdentity')
    const resolveEnvironment = vi.fn<CompanyBaseMacLocalProvider['resolveEnvironment']>()
      .mockResolvedValueOnce(environment)
      .mockRejectedValueOnce(new Error('runtime offline'))
      .mockRejectedValueOnce(new Error('runtime offline'))
    const localProvider: CompanyBaseMacLocalProvider = {
      deviceIdentity: () => ({ deviceServiceId: DEVICE_ID, enrollmentEpoch: 2, enrollmentId: 'enr_1' }),
      deviceSigner: () => signer,
      resolveEnvironment
    }
    const signal = AbortSignal.timeout(5_000)
    const fetcher = vi.fn<typeof fetch>(async (_, init) => init?.method === 'DELETE'
      ? jsonResponse({ ok: true, alreadyCleared: false, status: makeClearedStatus() }, 200)
      : jsonResponse({ ok: true, actorRole: 'admin', status: makeActiveStatus({ deviceServiceId: OTHER_DEVICE_ID }) }, 200))
    const options = { signal, localProvider, fetcher }

    await expect(getCompanyBaseMacStatus(RESOURCE, GRANT, COMPANY_ID, options))
      .resolves.toMatchObject({ ok: true, view: { localMacReady: true, isThisMac: false } })
    expect(resolveEnvironment).toHaveBeenCalledWith(COMPANY_ID, signal)
    await expect(getCompanyBaseMacStatus(RESOURCE, GRANT, COMPANY_ID, options))
      .resolves.toMatchObject({ ok: true, view: { localMacReady: false, canManage: true } })
    await expect(clearCompanyBaseMac(RESOURCE, GRANT, { companyId: COMPANY_ID, expectedEpoch: 1 }, options))
      .resolves.toMatchObject({ ok: true, view: { localMacReady: false, status: { state: 'cleared' } } })
    expect(signIdentity).not.toHaveBeenCalled()
    expect(countersign).not.toHaveBeenCalled()
  })

  it('GET fails closed on leaked credentialRef, extra keys, or mismatched companyId', async () => {
    const leaked = jsonResponse(
      { ok: true, actorRole: 'owner', status: makeActiveStatus({ credentialRef: 'v1.leak.tag.ct' }) },
      200
    )
    const resLeaked = await getCompanyBaseMacStatus(RESOURCE, GRANT, COMPANY_ID, {
      signal: AbortSignal.timeout(5_000),
      fetcher: vi.fn<typeof fetch>(async () => leaked)
    })

    expect(resLeaked).toEqual({ ok: false, error: 'unavailable' })

    const mismatch = jsonResponse(
      { ok: true, actorRole: 'owner', status: makeActiveStatus({ companyId: OTHER_COMPANY_ID }) },
      200
    )
    const resMismatch = await getCompanyBaseMacStatus(RESOURCE, GRANT, COMPANY_ID, {
      signal: AbortSignal.timeout(5_000),
      fetcher: vi.fn<typeof fetch>(async () => mismatch)
    })

    expect(resMismatch).toEqual({ ok: false, error: 'unavailable' })
  })

  it('POST sends signed proof + environmentProof and parses strict set response', async () => {
    const { signer, identitySpkiB64u } = makeSoftwareP256Signer()
    const { environment, environmentKeyPem, environmentKeySha256 } = makeEd25519Environment()
    const status = makeActiveStatus({ environmentKeySha256 })
    const fetcher = vi.fn<typeof fetch>(async () =>
      jsonResponse({ ok: true, status, replaced: null }, 200)
    )
    const localProvider: CompanyBaseMacLocalProvider = {
      deviceIdentity: () => ({ deviceServiceId: DEVICE_ID, enrollmentEpoch: 2, enrollmentId: 'enr_mac_01' }),
      deviceSigner: () => signer,
      resolveEnvironment: async () => environment
    }

    const res = await setCompanyBaseMac(
      RESOURCE,
      GRANT,
      { companyId: COMPANY_ID, expectedEpoch: 0, expirySeconds: 86_400 },
      { signal: AbortSignal.timeout(5_000), localProvider, fetcher, nowMs: () => NOW_MS }
    )

    expect(res).toMatchObject({
      ok: true,
      replaced: null,
      view: { canManage: true, isThisMac: true, status }
    })

    const [, init] = fetcher.mock.calls[0]!
    const wire = CompanyBaseMacSetRequestSchema.parse(JSON.parse(String(init?.body)))
    const proofBytes = companyBaseMacProofBytes(wire.proof.payload)

    expect((init?.headers as Record<string, string>)[COMPANY_BASE_MAC_CONTRACT_HEADER]).toBe('1')
    expect(verifyCompanyBaseMacDeviceSignature(identitySpkiB64u, proofBytes, wire.proof.signature)).toBe(true)
    expect(
      verifyCompanyBaseMacEnvironmentSignature(
        environmentKeyPem,
        wire.proof.payload,
        wire.environmentProof.signature
      )
    ).toBe(environmentKeySha256)
  })

  it('POST fails closed with local_device_not_ready and zero network calls when local environment is unavailable', async () => {
    const { signer } = makeSoftwareP256Signer()
    const fetcher = vi.fn<typeof fetch>()
    const localProvider: CompanyBaseMacLocalProvider = {
      deviceIdentity: () => ({ deviceServiceId: DEVICE_ID, enrollmentEpoch: 2, enrollmentId: 'enr_mac_01' }),
      deviceSigner: () => signer,
      resolveEnvironment: async () => null
    }

    const res = await setCompanyBaseMac(
      RESOURCE,
      GRANT,
      { companyId: COMPANY_ID, expectedEpoch: 0 },
      { signal: AbortSignal.timeout(5_000), localProvider, fetcher }
    )

    expect(res).toEqual({ ok: false, error: 'local_device_not_ready' })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('DELETE works while old Mac is offline (no local device/env required), with or without expectedEpoch', async () => {
    const clearedStatus = makeClearedStatus()
    const revocation = {
      changed: true,
      clearedEpoch: 1,
      newEpoch: 2,
      revokedGrants: 1,
      cancelledInflightGrants: 0,
      cancelledTurns: 1
    }
    const fetcher = vi.fn<typeof fetch>(async () =>
      jsonResponse({ ok: true, alreadyCleared: false, status: clearedStatus, revocation }, 200)
    )

    // Without expectedEpoch: empty body, no Content-Type, no localProvider
    const resEmpty = await clearCompanyBaseMac(
      RESOURCE,
      GRANT,
      { companyId: COMPANY_ID },
      { signal: AbortSignal.timeout(5_000), fetcher }
    )

    expect(resEmpty).toEqual({
      ok: true,
      alreadyCleared: false,
      revocation,
      view: {
        actorRole: 'owner',
        canManage: true,
        status: clearedStatus,
        isThisMac: false,
        localDeviceServiceId: null,
        localMacReady: false,
        activeDeviceDisplayName: null
      }
    })
    expect(fetcher.mock.calls[0]![1]?.method).toBe('DELETE')
    expect(fetcher.mock.calls[0]![1]?.body).toBeUndefined()
    expect((fetcher.mock.calls[0]![1]?.headers as Record<string, string>)['Content-Type']).toBeUndefined()

    // With expectedEpoch: strict JSON body { expectedEpoch }
    await clearCompanyBaseMac(
      RESOURCE,
      GRANT,
      { companyId: COMPANY_ID, expectedEpoch: 1 },
      { signal: AbortSignal.timeout(5_000), fetcher }
    )
    expect(fetcher.mock.calls[1]![1]?.body).toBe(JSON.stringify({ expectedEpoch: 1 }))
    expect((fetcher.mock.calls[1]![1]?.headers as Record<string, string>)['Content-Type']).toBe('application/json')
  })

  it('maps every refusal status code (400/401/403/404/409/426/429/503) gracefully without throwing', async () => {
    const cases: Array<{
      status: number
      body?: unknown
      expected: { ok: false; error: string; status: number; currentEpoch?: number }
    }> = [
      { status: 400, body: { error: 'invalid_endpoint' }, expected: { ok: false, error: 'invalid_endpoint', status: 400 } },
      { status: 400, body: { error: 'invalid_expiry' }, expected: { ok: false, error: 'invalid_expiry', status: 400 } },
      { status: 401, body: { error: 'unauthenticated' }, expected: { ok: false, error: 'unauthenticated', status: 401 } },
      { status: 403, body: { error: 'capability_off' }, expected: { ok: false, error: 'capability_off', status: 403 } },
      { status: 403, body: { error: 'rollout_held' }, expected: { ok: false, error: 'rollout_held', status: 403 } },
      { status: 403, body: { error: 'authority_denied' }, expected: { ok: false, error: 'authority_denied', status: 403 } },
      { status: 403, body: { error: 'device_not_owned' }, expected: { ok: false, error: 'device_not_owned', status: 403 } },
      { status: 403, body: { error: 'company_inactive' }, expected: { ok: false, error: 'company_inactive', status: 403 } },
      { status: 404, body: { message: 'Not Found' }, expected: { ok: false, error: 'capability_off', status: 404 } },
      {
        status: 409,
        body: { error: 'epoch_conflict', currentEpoch: 5 },
        expected: { ok: false, error: 'epoch_conflict', status: 409, currentEpoch: 5 }
      },
      {
        status: 409,
        body: { error: 'base_mac_stale_heartbeat' },
        expected: { ok: false, error: 'base_mac_stale_heartbeat', status: 409 }
      },
      {
        status: 409,
        body: { error: 'device_inactive' },
        expected: { ok: false, error: 'device_inactive', status: 409 }
      },
      {
        status: 426,
        body: { error: 'contract_unsupported' },
        expected: { ok: false, error: 'contract_unsupported', status: 426 }
      },
      { status: 429, body: { error: 'rate_limited' }, expected: { ok: false, error: 'rate_limited', status: 429 } },
      { status: 503, body: { error: 'unavailable' }, expected: { ok: false, error: 'unavailable', status: 503 } }
    ]

    for (const item of cases) {
      const fetcher = vi.fn<typeof fetch>(async () => jsonResponse(item.body, item.status))
      const res = await getCompanyBaseMacStatus(RESOURCE, GRANT, COMPANY_ID, {
        signal: AbortSignal.timeout(5_000),
        fetcher
      })

      expect(res, `HTTP ${item.status}`).toEqual(item.expected)
    }

    // Network rejection returns graceful unavailable
    const throwingFetcher = vi.fn<typeof fetch>(async () => {
      throw new Error('ECONNREFUSED')
    })

    expect(
      await getCompanyBaseMacStatus(RESOURCE, GRANT, COMPANY_ID, {
        signal: AbortSignal.timeout(5_000),
        fetcher: throwingFetcher
      })
    ).toEqual({ ok: false, error: 'unavailable' })
  })
})

describe('company-base-mac/1 IPC handlers and sender validation', () => {
  it('enforces requireMatrixCaller sender/frame/URL validation on all three handlers', async () => {
    const caller = makeCaller()
    const badEvent = { sender: {}, senderFrame: { url: 'https://evil.test/' } }
    const baseCtx = {
      ...caller,
      event: badEvent,
      enabled: true,
      closing: false,
      available: () => true,
      currentIdentity: () => IDENTITY
    }

    await expect(
      handleCompanyBaseMacGet(
        { kind: 'companyBaseMacGet', companyId: COMPANY_ID },
        { ...baseCtx, get: vi.fn() }
      )
    ).rejects.toThrow()

    await expect(
      handleCompanyBaseMacSet(
        { kind: 'companyBaseMacSet', companyId: COMPANY_ID, expectedEpoch: 0 },
        { ...baseCtx, set: vi.fn() }
      )
    ).rejects.toThrow()

    await expect(
      handleCompanyBaseMacClear(
        { kind: 'companyBaseMacClear', companyId: COMPANY_ID },
        { ...baseCtx, clear: vi.fn() }
      )
    ).rejects.toThrow()
  })

  it('rejects extra IPC keys, disabled feature, closing state, and identity drift', async () => {
    const caller = makeCaller()
    const getSpy = vi.fn(async () => ({
      ok: true as const,
      view: {
        actorRole: 'owner' as const,
        canManage: true,
        status: makeActiveStatus(),
        isThisMac: true,
        localDeviceServiceId: DEVICE_ID,
        localMacReady: true,
        activeDeviceDisplayName: null
      }
    }))

    // Extra keys rejected with invalid
    const extraRes = await handleCompanyBaseMacSet(
      {
        kind: 'companyBaseMacSet',
        companyId: COMPANY_ID,
        expectedEpoch: 0,
        endpoint: 'https://evil.example.com'
      },
      {
        ...caller,
        enabled: true,
        closing: false,
        available: () => true,
        currentIdentity: () => IDENTITY,
        set: vi.fn()
      }
    )

    expect(extraRes).toEqual({ ok: false, error: 'invalid' })

    // Disabled -> capability_off
    expect(
      await handleCompanyBaseMacGet(
        { kind: 'companyBaseMacGet', companyId: COMPANY_ID, identity: IDENTITY },
        {
          ...caller,
          enabled: false,
          closing: false,
          available: () => true,
          currentIdentity: () => IDENTITY,
          get: getSpy
        }
      )
    ).toEqual({ ok: false, error: 'capability_off' })

    // Closing -> unavailable
    expect(
      await handleCompanyBaseMacClear(
        { kind: 'companyBaseMacClear', companyId: COMPANY_ID, identity: IDENTITY },
        {
          ...caller,
          enabled: true,
          closing: true,
          available: () => true,
          currentIdentity: () => IDENTITY,
          clear: vi.fn()
        }
      )
    ).toEqual({ ok: false, error: 'unavailable' })

    // Mismatched identity -> unauthenticated
    expect(
      await handleCompanyBaseMacGet(
        {
          kind: 'companyBaseMacGet',
          companyId: COMPANY_ID,
          identity: { userId: '@other:atumplatform.com', deviceId: 'OTHER' }
        },
        {
          ...caller,
          enabled: true,
          closing: false,
          available: () => true,
          currentIdentity: () => IDENTITY,
          get: getSpy
        }
      )
    ).toEqual({ ok: false, error: 'unauthenticated' })

    // Identity changed mid-flight -> unavailable
    let activeIdentity: typeof IDENTITY | null = IDENTITY
    const midFlightRes = await handleCompanyBaseMacGet(
      { kind: 'companyBaseMacGet', companyId: COMPANY_ID, identity: IDENTITY },
      {
        ...caller,
        enabled: true,
        closing: false,
        available: () => true,
        currentIdentity: () => activeIdentity,
        get: async () => {
          activeIdentity = { userId: '@other:atumplatform.com', deviceId: 'DEV2' }

          return getSpy()
        }
      }
    )

    expect(midFlightRes).toEqual({ ok: false, error: 'unavailable' })

    // Happy path
    activeIdentity = IDENTITY
    const okRes = await handleCompanyBaseMacGet(
      { kind: 'companyBaseMacGet', companyId: COMPANY_ID, identity: IDENTITY },
      {
        ...caller,
        enabled: true,
        closing: false,
        available: () => true,
        currentIdentity: () => activeIdentity,
        get: getSpy
      }
    )

    expect(okRes.ok).toBe(true)
  })
})
