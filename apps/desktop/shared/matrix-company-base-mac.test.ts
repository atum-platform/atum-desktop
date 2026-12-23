import { describe, expect, it } from 'vitest'

import {
  COMPANY_BASE_MAC_CONTRACT,
  COMPANY_BASE_MAC_CONTRACT_HEADER,
  COMPANY_BASE_MAC_CONTRACT_HEADER_VALUE,
  COMPANY_BASE_MAC_LIMITS,
  COMPANY_BASE_MAC_PROOF_DOMAIN,
  COMPANY_BASE_MAC_REFUSAL_STATUS,
  companyBaseMacCanonicalJson,
  CompanyBaseMacClearRequestSchema,
  companyBaseMacProofBytes,
  CompanyBaseMacSetRequestSchema,
  CompanyBaseMacStatusSchema,
  decodeCompanyBaseMacClearResponse,
  decodeCompanyBaseMacErrorResponse,
  decodeCompanyBaseMacSetResponse,
  decodeCompanyBaseMacStatusResponse,
  isAllowedCompanyBaseMacEndpoint,
  isCompanyBaseMacRefusalCode,
  parseCompanyBaseMacClearInput,
  parseCompanyBaseMacGetInput,
  parseCompanyBaseMacSetInput
} from './matrix-company-base-mac'

const COMPANY_ID = '06760000-0000-4000-8000-00000000c001'
const OTHER_COMPANY_ID = '06760000-0000-4000-8000-00000000c999'
const DEVICE_ID = '06760000-0000-4000-8000-00000000d001'
const ENV_ID = '06760000-0000-4000-8000-00000000e001'
const CUSTODIAN_ID = '06760000-0000-4000-8000-00000000f001'
const FAKE_SIG = `${'A'.repeat(85)}A`
const FAKE_PEM = `-----BEGIN PUBLIC KEY-----\n${'M'.repeat(60)}\n-----END PUBLIC KEY-----`

function makeStatus(overrides: Record<string, unknown> = {}) {
  return {
    companyId: COMPANY_ID,
    state: 'active' as const,
    epoch: 1,
    ready: true,
    expired: false,
    heartbeatFresh: true,
    deviceServiceId: DEVICE_ID,
    enrollmentEpoch: 2,
    enrollmentId: 'enr_mac_01',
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

describe('shared/matrix-company-base-mac (`atum.company-base-mac/1`)', () => {
  it('matches Platform wire constants, proof domain, and closed refusal codes', () => {
    expect(COMPANY_BASE_MAC_CONTRACT).toBe('atum.company-base-mac/1')
    expect(COMPANY_BASE_MAC_CONTRACT_HEADER).toBe('x-atum-company-base-mac-contract')
    expect(COMPANY_BASE_MAC_CONTRACT_HEADER_VALUE).toBe('1')
    expect(COMPANY_BASE_MAC_PROOF_DOMAIN).toBe('atum.company-base-mac.v1\u0000PossessionProof\u0000')
    expect(COMPANY_BASE_MAC_LIMITS.proofMaxTtlSeconds).toBe(120)
    expect(COMPANY_BASE_MAC_LIMITS.minExpirySeconds).toBe(60)
    expect(COMPANY_BASE_MAC_LIMITS.maxExpirySeconds).toBe(30 * 86_400)

    expect(isCompanyBaseMacRefusalCode('rollout_held')).toBe(true)
    expect(isCompanyBaseMacRefusalCode('capability_off')).toBe(true)
    expect(isCompanyBaseMacRefusalCode('epoch_conflict')).toBe(true)
    expect(isCompanyBaseMacRefusalCode('base_mac_stale_heartbeat')).toBe(true)
    expect(isCompanyBaseMacRefusalCode('contract_unsupported')).toBe(true)
    expect(isCompanyBaseMacRefusalCode('made_up_code')).toBe(false)

    expect(COMPANY_BASE_MAC_REFUSAL_STATUS.rollout_held).toBe(403)
    expect(COMPANY_BASE_MAC_REFUSAL_STATUS.epoch_conflict).toBe(409)
    expect(COMPANY_BASE_MAC_REFUSAL_STATUS.contract_unsupported).toBe(426)
    expect(COMPANY_BASE_MAC_REFUSAL_STATUS.rate_limited).toBe(429)
    expect(COMPANY_BASE_MAC_REFUSAL_STATUS.unavailable).toBe(503)
  })

  it('validates canonical trusted .atumplatform.com endpoints and rejects unsafe URLs', () => {
    for (const ok of ['https://base1.atumplatform.com', 'https://a.b.atumplatform.com']) {
      expect(isAllowedCompanyBaseMacEndpoint(ok), ok).toBe(true)
    }

    for (const bad of [
      'https://work-abc123.trycloudflare.com',
      'https://atumplatform.com',
      'https://evil.example.com',
      'https://evilatumplatform.com',
      'http://base1.atumplatform.com',
      'https://127.0.0.1',
      'https://base1.atumplatform.com:443',
      'https://base1.atumplatform.com/',
      'https://base1.atumplatform.com/path',
      'https://base1.atumplatform.com?x=1',
      'https://base1.atumplatform.com#frag',
      'https://noreply@base1.atumplatform.com',
      'https://BASE1.atumplatform.com',
      'https://a..atumplatform.com',
      ''
    ]) {
      expect(isAllowedCompanyBaseMacEndpoint(bad), bad).toBe(false)
    }
  })

  it('produces deterministic canonical JSON and rejects floats, non-plain objects, and lone surrogates', () => {
    expect(companyBaseMacCanonicalJson({ b: 2, a: [1, { y: true, x: null }] })).toBe(
      '{"a":[1,{"x":null,"y":true}],"b":2}'
    )
    expect(() => companyBaseMacCanonicalJson(1.5)).toThrow(TypeError)
    expect(() => companyBaseMacCanonicalJson(new Date())).toThrow(TypeError)
    expect(() => companyBaseMacCanonicalJson('\ud800')).toThrow(TypeError)
  })

  it('frames possession proof bytes with COMPANY_BASE_MAC_PROOF_DOMAIN + sorted canonical payload', () => {
    const payload = {
      operation: 'company_base_mac_set' as const,
      companyId: COMPANY_ID,
      deviceServiceId: DEVICE_ID,
      enrollmentId: 'enr_mac_01',
      enrollmentEpoch: 2,
      environmentId: ENV_ID,
      environmentKeySha256: 'a'.repeat(64),
      expectedEpoch: 0,
      endpoint: 'https://base1.atumplatform.com',
      bodyDigest: 'b'.repeat(64),
      nonce: 'nonce_0123456789abcdefghij',
      expiresAt: 1_800_000_060
    }

    const bytes = companyBaseMacProofBytes(payload)
    const text = new TextDecoder().decode(bytes)

    expect(text.startsWith(COMPANY_BASE_MAC_PROOF_DOMAIN)).toBe(true)
    expect(text.slice(COMPANY_BASE_MAC_PROOF_DOMAIN.length)).toBe(companyBaseMacCanonicalJson(payload))

    const fullSet = {
      deviceServiceId: DEVICE_ID,
      enrollmentId: 'enr_mac_01',
      enrollmentEpoch: 2,
      environmentId: ENV_ID,
      endpoint: 'https://base1.atumplatform.com',
      expectedEpoch: 0,
      expiresAt: 1_900_000_000,
      proof: { payload, signature: FAKE_SIG },
      environmentProof: { environmentKeyPem: FAKE_PEM, signature: FAKE_SIG }
    }

    expect(CompanyBaseMacSetRequestSchema.safeParse(fullSet).success).toBe(true)
    expect(CompanyBaseMacSetRequestSchema.safeParse({ ...fullSet, credentialRef: 'leak' }).success).toBe(false)
    expect(CompanyBaseMacClearRequestSchema.safeParse({}).success).toBe(true)
    expect(CompanyBaseMacClearRequestSchema.safeParse({ expectedEpoch: 2 }).success).toBe(true)
    expect(CompanyBaseMacClearRequestSchema.safeParse({ reason: 'manual_clear' }).success).toBe(false)
  })

  it('rejects leaked secret/extra keys and mismatched companyId in wire responses', () => {
    const status = makeStatus()

    expect(CompanyBaseMacStatusSchema.safeParse(status).success).toBe(true)
    expect(CompanyBaseMacStatusSchema.safeParse({ ...status, credentialRef: 'v1.a.b.c' }).success).toBe(false)
    expect(CompanyBaseMacStatusSchema.safeParse({ ...status, credential: 'cbm_secret' }).success).toBe(false)

    expect(
      decodeCompanyBaseMacStatusResponse({ ok: true, actorRole: 'owner', status }, COMPANY_ID)
    ).toEqual({ ok: true, actorRole: 'owner', status })
    expect(
      decodeCompanyBaseMacStatusResponse({ ok: true, actorRole: 'owner', status }, OTHER_COMPANY_ID)
    ).toBeNull()
    expect(
      decodeCompanyBaseMacStatusResponse({ ok: true, actorRole: 'owner', status, extra: 1 }, COMPANY_ID)
    ).toBeNull()

    expect(
      decodeCompanyBaseMacSetResponse({ ok: true, status, replaced: null }, COMPANY_ID)
    ).toEqual({ ok: true, status, replaced: null })
    expect(
      decodeCompanyBaseMacSetResponse({ ok: true, status, replaced: null }, OTHER_COMPANY_ID)
    ).toBeNull()

    const clearedStatus = makeStatus({
      state: 'cleared',
      epoch: 2,
      ready: false,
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
      clearReason: 'manual_clear'
    })

    expect(
      decodeCompanyBaseMacClearResponse({ ok: true, alreadyCleared: false, status: clearedStatus }, COMPANY_ID)
    ).toEqual({ ok: true, alreadyCleared: false, status: clearedStatus })
    expect(
      decodeCompanyBaseMacClearResponse({ ok: true, alreadyCleared: false, status: clearedStatus }, OTHER_COMPANY_ID)
    ).toBeNull()

    expect(decodeCompanyBaseMacErrorResponse({ error: 'epoch_conflict', currentEpoch: 4 })).toEqual({
      error: 'epoch_conflict',
      currentEpoch: 4
    })
    expect(decodeCompanyBaseMacErrorResponse({ error: 'unknown_error' })).toBeNull()
    expect(decodeCompanyBaseMacErrorResponse({ error: 'invalid', extra: true })).toBeNull()
  })

  it('strictly validates closed IPC inputs and rejects extra fields or invalid bounds', () => {
    expect(parseCompanyBaseMacGetInput({ companyId: COMPANY_ID })).toEqual({ companyId: COMPANY_ID })
    expect(parseCompanyBaseMacGetInput({ companyId: 'not-a-uuid' })).toBeNull()
    expect(parseCompanyBaseMacGetInput({ companyId: COMPANY_ID, extra: 1 })).toBeNull()

    expect(parseCompanyBaseMacSetInput({ companyId: COMPANY_ID, expectedEpoch: 0 })).toEqual({
      companyId: COMPANY_ID,
      expectedEpoch: 0
    })
    expect(parseCompanyBaseMacSetInput({ companyId: COMPANY_ID, expectedEpoch: 3, expirySeconds: 3600 })).toEqual({
      companyId: COMPANY_ID,
      expectedEpoch: 3,
      expirySeconds: 3600
    })
    expect(parseCompanyBaseMacSetInput({ companyId: COMPANY_ID, expectedEpoch: -1 })).toBeNull()
    expect(parseCompanyBaseMacSetInput({ companyId: COMPANY_ID, expectedEpoch: 1.5 })).toBeNull()
    expect(parseCompanyBaseMacSetInput({ companyId: COMPANY_ID, expectedEpoch: 0, expirySeconds: 60 })).toBeNull()
    expect(
      parseCompanyBaseMacSetInput({ companyId: COMPANY_ID, expectedEpoch: 0, expirySeconds: 30 * 86_400 + 1 })
    ).toBeNull()
    expect(
      parseCompanyBaseMacSetInput({
        companyId: COMPANY_ID,
        expectedEpoch: 0,
        endpoint: 'https://evil.example.com'
      })
    ).toBeNull()

    expect(parseCompanyBaseMacClearInput({ companyId: COMPANY_ID })).toEqual({ companyId: COMPANY_ID })
    expect(parseCompanyBaseMacClearInput({ companyId: COMPANY_ID, expectedEpoch: 2 })).toEqual({
      companyId: COMPANY_ID,
      expectedEpoch: 2
    })
    expect(parseCompanyBaseMacClearInput({ companyId: COMPANY_ID, expectedEpoch: -1 })).toBeNull()
    expect(parseCompanyBaseMacClearInput({ companyId: COMPANY_ID, reason: 'manual_clear' })).toBeNull()
  })
})
