import { sign as cryptoSign, generateKeyPairSync, type KeyObject } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { ConnectorHttp } from '../connector/http'
import { ConnectorService } from '../connector/service'
import { memorySecretStore } from '../sidecar/t3-mcp-session'

import {
  type AdmissionBindingSnapshot,
  createWorkPhoneConnectorHandlers,
  evaluateWorkPhoneAdmission,
  requiredPurposeForDoorRoute,
  verifyWorkPhoneAssertion,
  WorkPhoneJwksCache,
  WorkPhoneScopeHub
} from './admission'
import { WorkPhoneClassificationStore } from './classification'
import { WorkPhoneGrantStore } from './grant-store'
import { WORK_PHONE_ASSERTION_TYP, WORK_PHONE_LIMITS } from './protocol'

function frozenUuid(d: string, last = d): string {
  return `${d.repeat(8)}-${d.repeat(4)}-4${d.repeat(3)}-8${d.repeat(3)}-${d.repeat(11)}${last}`
}

const DEVICE_ID = frozenUuid('1')
const OTHER_DEVICE_ID = frozenUuid('1', '2')
const OWNER_ID = frozenUuid('2')
const OTHER_OWNER_ID = '22222222-2222-4222-8222-2222222222ff'
const ENV_ID = frozenUuid('3')
const OTHER_ENV_ID = '33333333-3333-4333-8333-3333333333ff'
const PHONE_ID = frozenUuid('4')
const JTI_1 = frozenUuid('6', '1')
const ISSUER = 'https://api.atum.test'
const ENV_KID = 'PeBGmD1aP_QTAfDAPOEObvdoGQxOh9DgwltX7epmuR4'
const WORKSPACE_DIGEST = '7d8d80562be70a33f0b1bf96974b909ac0bd691824d71043938699ebc6d16704'

const PHONE_IDENTITY_SPKI =
  'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEdJATs1NYc29EwRgZEA_qD2Z4c0XdNeoqDIn_WVOk_DCctLan4HKgMjNff6QNvdPM7Yzgs1S5m1itznHwPF4yJA'

const PHONE_IDENTITY_KID = 'scLgfb2QRcs5x75BckAor8ZFx5T4nq7gpmuY5zF3Btc'

const PHONE_APPROVAL_SPKI =
  'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEPZp5koan_0K5l48vcTHOP-0pi31uBft3BNCiDOOp9hXpXsos-m7rD4A1hMEaGtJMqNtABRb-qOKVdmkGBboFdA'

function signEd25519Jwt(
  header: Record<string, unknown>,
  claims: Record<string, unknown>,
  privateKey: KeyObject
): string {
  const h = Buffer.from(JSON.stringify(header), 'utf8').toString('base64url')
  const p = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url')
  const sig = cryptoSign(null, Buffer.from(`${h}.${p}`, 'ascii'), privateKey).toString('base64url')

  return `${h}.${p}.${sig}`
}

function makeEd25519Jwk(kid: string) {
  const pair = generateKeyPairSync('ed25519')
  const exported = pair.publicKey.export({ format: 'jwk' }) as { kty: 'OKP'; crv: 'Ed25519'; x: string }

  return {
    privateKey: pair.privateKey,
    publicKey: pair.publicKey,
    jwk: { kty: 'OKP' as const, crv: 'Ed25519' as const, x: exported.x, kid, alg: 'EdDSA' as const, use: 'sig' as const }
  }
}

function baseClaims(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    iss: ISSUER,
    aud: `atum-work-phone:${DEVICE_ID}`,
    sub: OWNER_ID,
    iat: 1_797_140_000,
    exp: 1_797_140_060,
    jti: JTI_1,
    space: 'personal',
    purpose: 'read',
    mac: { id: DEVICE_ID, epoch: 3, route: 7 },
    env: ENV_ID,
    phone: { id: PHONE_ID, epoch: 1 },
    cnf: { jkt: PHONE_IDENTITY_KID },
    grant_gen: 1,
    cls_gen: 12,
    ...overrides
  }
}

function baseBinding(overrides: Partial<AdmissionBindingSnapshot> = {}): AdmissionBindingSnapshot {
  return {
    accountKey: 'acct-a',
    accountGeneration: 1,
    owner: OWNER_ID,
    deviceServiceId: DEVICE_ID,
    enrollmentEpoch: 3,
    routeEpoch: 7,
    environmentId: ENV_ID,
    environmentKeyId: ENV_KID,
    managed: false,
    ...overrides
  }
}

describe('§7.3 EdDSA assertion verification, JWKS cache & admission steps 1–6', () => {
  it('verifies the frozen spec/work-phone/v1 signed Ed25519 assertion vector byte-for-byte', async () => {
    const frozenKid = 'nC1_C2mLE4kKGK03OxTBx0cNdLUJtkctNLhx-IIa7R0'

    const jwksCache = new WorkPhoneJwksCache({
      jwksUrl: `${ISSUER}/api/work/phone/jwks`,
      fetch: (async () =>
        new Response(
          JSON.stringify({
            keys: [
              {
                kty: 'OKP',
                crv: 'Ed25519',
                x: 'mwisxEwg7X00bnBlMXE_DiuZe-IWIzPOphFLQ8jX0Cw',
                kid: frozenKid,
                alg: 'EdDSA',
                use: 'sig'
              }
            ]
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )) as typeof fetch
    })

    // Build exact frozen header + claims JSON bytes and pair with the frozen Ed25519 signature.
    const headerB64 = Buffer.from(
      JSON.stringify({ alg: 'EdDSA', typ: WORK_PHONE_ASSERTION_TYP, kid: frozenKid }),
      'utf8'
    ).toString('base64url')

    const payloadB64 = Buffer.from(
      JSON.stringify(baseClaims({ grant_gen: 4 })),
      'utf8'
    ).toString('base64url')

    const frozenSigB64 =
      '5XLWG4NwhMXvXBZDNGsv9lAz-KTypl1pJlwuKcrbNjheQ1xvF6Nss4Jv88g0bpq8iE4LVN8HgLdtQMxXXngbCA'

    const verified = await verifyWorkPhoneAssertion({
      token: `${headerB64}.${payloadB64}.${frozenSigB64}`,
      expectedIssuer: ISSUER,
      resolveKey: (kid, signal) => jwksCache.getKey(kid, signal),
      nowSeconds: 1_797_140_030
    })

    expect(verified.ok).toBe(true)

    if (verified.ok) {
      expect(verified.claims.purpose).toBe('read')
      expect(verified.claims.grant_gen).toBe(4)
      expect(verified.claims.cls_gen).toBe(12)
    }
  })

  it('caches JWKS for 10 minutes and performs at most one refetch on an unknown kid', async () => {
    let nowMs = 1_797_140_000_000
    const key1 = makeEd25519Jwk('kid-1')
    const key2 = makeEd25519Jwk('kid-2')
    let activeKeys = [key1.jwk]

    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ keys: activeKeys }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
    )

    const cache = new WorkPhoneJwksCache({
      jwksUrl: `${ISSUER}/api/work/phone/jwks`,
      fetch: fetchMock as typeof fetch,
      now: () => nowMs
    })

    expect(await cache.getKey('kid-1')).toBeDefined()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // Within 10 minutes, known kid hits cache without network call.
    nowMs += 5 * 60_000
    expect(await cache.getKey('kid-1')).toBeDefined()
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // Unknown kid triggers a single refetch and finds rotated kid-2.
    activeKeys = [key1.jwk, key2.jwk]
    expect(await cache.getKey('kid-2')).toBeDefined()
    expect(fetchMock).toHaveBeenCalledTimes(2)

    // Still-unknown kid triggers only one refetch and returns undefined.
    expect(await cache.getKey('kid-missing')).toBeUndefined()
    expect(fetchMock).toHaveBeenCalledTimes(3)

    // After 10-minute TTL expires, next read refreshes cache.
    nowMs += WORK_PHONE_LIMITS.jwksCacheTtlMs + 1
    expect(await cache.getKey('kid-2')).toBeDefined()
    expect(fetchMock).toHaveBeenCalledTimes(4)
  })

  it('maps every §9.1 door method and path to its exact purpose and fails closed on everything else', () => {
    expect(requiredPurposeForDoorRoute('GET', '/status')).toBe('read')
    expect(requiredPurposeForDoorRoute('GET', '/atum/phone/v1/status')).toBe('read')
    expect(requiredPurposeForDoorRoute('GET', '/threads?group=needs_you')).toBe('read')
    expect(requiredPurposeForDoorRoute('GET', '/threads/thr_01')).toBe('read')
    expect(requiredPurposeForDoorRoute('GET', '/threads/thr_01/history?cursor=abc')).toBe('read')
    expect(requiredPurposeForDoorRoute('GET', '/threads/thr_01/events?after=abc&wait=15')).toBe('read')
    expect(requiredPurposeForDoorRoute('POST', '/threads/thr_01/reply')).toBe('reply')
    expect(requiredPurposeForDoorRoute('POST', '/threads/thr_01/requests/req_1/answer')).toBe('reply')
    expect(requiredPurposeForDoorRoute('POST', '/threads/thr_01/requests/req_1/challenge')).toBe('decide')
    expect(requiredPurposeForDoorRoute('POST', '/threads/thr_01/requests/req_1/decision')).toBe('decide')

    // Local Desktop-only routes, wrong methods, path traversal, and unknown paths are refused.
    expect(requiredPurposeForDoorRoute('GET', '/atum/phone/v1/local/identity')).toBeNull()
    expect(requiredPurposeForDoorRoute('POST', '/atum/phone/v1/local/countersign')).toBeNull()
    expect(requiredPurposeForDoorRoute('POST', '/threads')).toBeNull()
    expect(requiredPurposeForDoorRoute('GET', '/threads/thr_01/reply')).toBeNull()
    expect(requiredPurposeForDoorRoute('GET', '/threads/../status')).toBeNull()
    expect(requiredPurposeForDoorRoute('DELETE', '/threads/thr_01')).toBeNull()
  })

  it('enforces admission steps 1–6 in exact fail-closed order across accept and reject cases', async () => {
    const signerKey = makeEd25519Jwk('kid-active')
    const store = memorySecretStore()
    const scopeHub = new WorkPhoneScopeHub()
    let nowSec = 1_797_140_030
    let binding: AdmissionBindingSnapshot | undefined = baseBinding()
    let enabled = true

    const grantStore = new WorkPhoneGrantStore({
      store,
      binding: {
        owner: OWNER_ID,
        accountKey: 'acct-a',
        deviceServiceId: DEVICE_ID,
        enrollmentEpoch: 3,
        environmentKeyId: ENV_KID
      }
    })

    grantStore.setPhoneGrants({
      phoneId: PHONE_ID,
      phoneEpoch: 1,
      identityKey: PHONE_IDENTITY_SPKI,
      approvalKey: PHONE_APPROVAL_SPKI,
      purposes: ['read', 'reply']
    })

    const clsStore = new WorkPhoneClassificationStore({
      store,
      binding: { accountKey: 'acct-a', owner: OWNER_ID, deviceServiceId: DEVICE_ID, environmentId: ENV_ID }
    })

    clsStore.setPlatformClassifications(
      [
        {
          owner: OWNER_ID,
          deviceServiceId: DEVICE_ID,
          environmentId: ENV_ID,
          projectId: 'proj_personal_01',
          workspaceDigest: WORKSPACE_DIGEST,
          classification: 'personal',
          basis: 'owner_attested',
          generation: 12,
          attestedAt: '2026-12-13T08:00:00Z',
          updatedAt: '2026-12-13T08:00:01Z'
        }
      ],
      12
    )
    clsStore.setPhoneSwitch('proj_personal_01', WORKSPACE_DIGEST, true)

    let refreshBehavior: () => Promise<void> = async () => undefined
    const refreshSpy = vi.fn(async () => refreshBehavior())

    const mint = (claimOverrides: Record<string, unknown> = {}, headerOverrides: Record<string, unknown> = {}) =>
      signEd25519Jwt(
        { alg: 'EdDSA', typ: WORK_PHONE_ASSERTION_TYP, kid: 'kid-active', ...headerOverrides },
        baseClaims(claimOverrides),
        signerKey.privateKey
      )

    const evalOptions = {
      isEnabled: () => enabled,
      expectedIssuer: ISSUER,
      resolveKey: async (kid: string) => (kid === 'kid-active' ? signerKey.publicKey : undefined),
      getBinding: () => binding,
      grantStore: () => grantStore,
      getClassificationGen: () => clsStore.classGen,
      refreshClassifications: refreshSpy,
      personalScope: () => clsStore.personalScope([{ projectId: 'proj_personal_01', workspaceDigest: WORKSPACE_DIGEST }]),
      scopeHub,
      nowSeconds: () => nowSec
    }

    // Happy path: read admission returns scope, projectIds, keys, and granted action hints.
    const okRead = await evaluateWorkPhoneAdmission(evalOptions, {
      assertion: mint({ purpose: 'read' }),
      method: 'GET',
      path: '/atum/phone/v1/threads?group=needs_you'
    })

    expect(okRead).toEqual({
      ok: true,
      status: 200,
      answer: {
        owner: OWNER_ID,
        phoneId: PHONE_ID,
        purpose: 'read',
        grantGeneration: 1,
        scope: scopeHub.generation(),
        projectIds: ['proj_personal_01'],
        identityKey: PHONE_IDENTITY_SPKI,
        approvalKey: PHONE_APPROVAL_SPKI,
        granted: { reply: true, decide: false }
      }
    })

    // Feature flag OFF refuses immediately with 404.
    enabled = false
    expect(
      await evaluateWorkPhoneAdmission(evalOptions, { assertion: mint(), method: 'GET', path: '/status' })
    ).toEqual({ ok: false, status: 404, reason: 'feature_disabled' })
    enabled = true

    // Step 1: unbound or managed Mac refuses.
    binding = undefined
    expect(
      await evaluateWorkPhoneAdmission(evalOptions, { assertion: mint(), method: 'GET', path: '/status' })
    ).toEqual({ ok: false, status: 403, reason: 'unbound' })
    binding = baseBinding({ managed: true })
    expect(
      await evaluateWorkPhoneAdmission(evalOptions, { assertion: mint(), method: 'GET', path: '/status' })
    ).toEqual({ ok: false, status: 403, reason: 'managed_mac' })
    binding = baseBinding()

    // Step 2: Connect relay typ, wrong issuer, overlong lifetime, clock skew boundaries.
    expect(
      await evaluateWorkPhoneAdmission(evalOptions, {
        assertion: mint({}, { typ: 'atum-relay-assertion+jwt' }),
        method: 'GET',
        path: '/status'
      })
    ).toEqual({ ok: false, status: 401, reason: 'invalid_header' })
    expect(
      await evaluateWorkPhoneAdmission(evalOptions, {
        assertion: mint({ iss: 'https://other.atum.test' }),
        method: 'GET',
        path: '/status'
      })
    ).toEqual({ ok: false, status: 401, reason: 'wrong_issuer' })
    expect(
      await evaluateWorkPhoneAdmission(evalOptions, {
        assertion: mint({ exp: 1_797_140_061 }),
        method: 'GET',
        path: '/status'
      })
    ).toEqual({ ok: false, status: 401, reason: 'invalid_claims' })

    // 30s clock skew accepted at exp+30, rejected at exp+31 and iat-31.
    nowSec = 1_797_140_090
    expect(
      (await evaluateWorkPhoneAdmission(evalOptions, { assertion: mint(), method: 'GET', path: '/status' })).ok
    ).toBe(true)
    nowSec = 1_797_140_091
    expect(
      await evaluateWorkPhoneAdmission(evalOptions, { assertion: mint(), method: 'GET', path: '/status' })
    ).toEqual({ ok: false, status: 401, reason: 'expired' })
    nowSec = 1_797_139_969
    expect(
      await evaluateWorkPhoneAdmission(evalOptions, { assertion: mint(), method: 'GET', path: '/status' })
    ).toEqual({ ok: false, status: 401, reason: 'not_yet_valid' })
    nowSec = 1_797_140_030

    // Step 3: wrong mac, mac.epoch, mac.route, env, sub, space.
    expect(
      await evaluateWorkPhoneAdmission(evalOptions, {
        assertion: mint({
          aud: `atum-work-phone:${OTHER_DEVICE_ID}`,
          mac: { id: OTHER_DEVICE_ID, epoch: 3, route: 7 }
        }),
        method: 'GET',
        path: '/status'
      })
    ).toEqual({ ok: false, status: 403, reason: 'wrong_mac' })
    expect(
      await evaluateWorkPhoneAdmission(evalOptions, {
        assertion: mint({ mac: { id: DEVICE_ID, epoch: 2, route: 7 } }),
        method: 'GET',
        path: '/status'
      })
    ).toEqual({ ok: false, status: 403, reason: 'wrong_mac_epoch' })
    expect(
      await evaluateWorkPhoneAdmission(evalOptions, {
        assertion: mint({ mac: { id: DEVICE_ID, epoch: 3, route: 6 } }),
        method: 'GET',
        path: '/status'
      })
    ).toEqual({ ok: false, status: 403, reason: 'wrong_mac_route' })
    expect(
      await evaluateWorkPhoneAdmission(evalOptions, {
        assertion: mint({ env: OTHER_ENV_ID }),
        method: 'GET',
        path: '/status'
      })
    ).toEqual({ ok: false, status: 403, reason: 'wrong_environment' })
    expect(
      await evaluateWorkPhoneAdmission(evalOptions, {
        assertion: mint({ sub: OTHER_OWNER_ID }),
        method: 'GET',
        path: '/status'
      })
    ).toEqual({ ok: false, status: 403, reason: 'wrong_owner' })
    expect(
      await evaluateWorkPhoneAdmission(evalOptions, {
        assertion: mint({ space: 'company' }),
        method: 'GET',
        path: '/status'
      })
    ).toEqual({ ok: false, status: 401, reason: 'invalid_claims' })

    // Step 4: missing grant (decide not granted), wrong cnf.jkt, wrong grant_gen.
    expect(
      await evaluateWorkPhoneAdmission(evalOptions, {
        assertion: mint({ purpose: 'decide' }),
        method: 'POST',
        path: '/threads/thr_01/requests/req_01/challenge'
      })
    ).toEqual({ ok: false, status: 403, reason: 'grant_revoked' })
    expect(
      await evaluateWorkPhoneAdmission(evalOptions, {
        assertion: mint({ cnf: { jkt: 'ulJn8g_puOKXQhxeTwbhGKExvEDeTjpaZJOcduo6On8' } }),
        method: 'GET',
        path: '/status'
      })
    ).toEqual({ ok: false, status: 403, reason: 'wrong_phone_key' })
    expect(
      await evaluateWorkPhoneAdmission(evalOptions, {
        assertion: mint({ grant_gen: 9 }),
        method: 'GET',
        path: '/status'
      })
    ).toEqual({ ok: false, status: 403, reason: 'wrong_grant_gen' })

    // Step 5: cls_gen mismatch triggers exactly ONE refresh; succeeds if refresh catches up, refuses if still stale.
    refreshSpy.mockClear()

    refreshBehavior = async () => {
      clsStore.setPlatformClassifications(clsStore.classifications(), 13)
    }

    const refreshedOk = await evaluateWorkPhoneAdmission(evalOptions, {
      assertion: mint({ cls_gen: 13 }),
      method: 'GET',
      path: '/status'
    })

    expect(refreshedOk.ok).toBe(true)
    expect(refreshSpy).toHaveBeenCalledTimes(1)

    refreshSpy.mockClear()
    refreshBehavior = async () => undefined
    expect(
      await evaluateWorkPhoneAdmission(evalOptions, {
        assertion: mint({ cls_gen: 99 }),
        method: 'GET',
        path: '/status'
      })
    ).toEqual({ ok: false, status: 403, reason: 'wrong_cls_gen' })
    expect(refreshSpy).toHaveBeenCalledTimes(1)

    // Step 6: purpose must permit method + path (read token cannot POST reply; reply token cannot GET threads).
    expect(
      await evaluateWorkPhoneAdmission(evalOptions, {
        assertion: mint({ purpose: 'read', cls_gen: 13 }),
        method: 'POST',
        path: '/threads/thr_01/reply'
      })
    ).toEqual({ ok: false, status: 403, reason: 'purpose_denied' })
    expect(
      await evaluateWorkPhoneAdmission(evalOptions, {
        assertion: mint({ purpose: 'reply', cls_gen: 13 }),
        method: 'GET',
        path: '/threads'
      })
    ).toEqual({ ok: false, status: 403, reason: 'purpose_denied' })

    // Step 1 (after): binding changed during async classification refresh -> refused fail-closed.
    refreshBehavior = async () => {
      clsStore.setPlatformClassifications(clsStore.classifications(), 14)
      binding = baseBinding({ accountGeneration: 2 })
    }

    expect(
      await evaluateWorkPhoneAdmission(evalOptions, {
        assertion: mint({ cls_gen: 14 }),
        method: 'GET',
        path: '/status'
      })
    ).toEqual({ ok: false, status: 403, reason: 'binding_changed' })
  })

  it('serves /phone-admission and /phone-scope on ConnectorHttp with bearer auth, Origin rejection, and default-OFF unmounting', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'connector-phone-'))
    const signerKey = makeEd25519Jwk('kid-http')
    const store = memorySecretStore()
    const scopeHub = new WorkPhoneScopeHub()

    const grantStore = new WorkPhoneGrantStore({
      store,
      binding: {
        owner: OWNER_ID,
        accountKey: 'acct-a',
        deviceServiceId: DEVICE_ID,
        enrollmentEpoch: 3,
        environmentKeyId: ENV_KID
      },
      onChanged: why => {
        scopeHub.bump(why)
      }
    })

    grantStore.setPhoneGrants({
      phoneId: PHONE_ID,
      phoneEpoch: 1,
      identityKey: PHONE_IDENTITY_SPKI,
      approvalKey: PHONE_APPROVAL_SPKI,
      purposes: ['read', 'reply', 'decide']
    })

    const service = new ConnectorService(join(dir, 'receipts'), {
      current: () => true,
      resolve: async () => undefined,
      send: async () => '$never',
      read: async () => undefined,
      admit: async () => true
    })

    let enabled = false

    const handlers = createWorkPhoneConnectorHandlers({
      isEnabled: () => enabled,
      expectedIssuer: ISSUER,
      resolveKey: async kid => (kid === 'kid-http' ? signerKey.publicKey : undefined),
      getBinding: () => baseBinding(),
      grantStore: () => grantStore,
      getClassificationGen: () => 12,
      personalScope: () => ['proj_personal_01'],
      scopeHub,
      nowSeconds: () => 1_797_140_030
    })

    const http = new ConnectorHttp(service, 'connector-fixture-secret', undefined, undefined, handlers)

    try {
      const base = new URL(await http.start()).origin

      const token = signEd25519Jwt(
        { alg: 'EdDSA', typ: WORK_PHONE_ASSERTION_TYP, kid: 'kid-http' },
        baseClaims({ purpose: 'read' }),
        signerKey.privateKey
      )

      // Flag OFF -> strictly 404 (unmounted), missing bearer -> 401.
      expect((await fetch(`${base}/phone-admission`)).status).toBe(401)
      expect(
        (
          await fetch(`${base}/phone-admission`, {
            headers: {
              authorization: 'Bearer connector-fixture-secret',
              'x-atum-work-phone-assertion': token,
              'x-atum-work-phone-method': 'GET',
              'x-atum-work-phone-path': '/status'
            }
          })
        ).status
      ).toBe(404)
      expect(
        (
          await fetch(`${base}/phone-scope?after=0`, {
            headers: { authorization: 'Bearer connector-fixture-secret' }
          })
        ).status
      ).toBe(404)

      // Enable flag -> Origin still rejected (404), valid bearer admitted (200 + no-store).
      enabled = true
      expect(
        (
          await fetch(`${base}/phone-admission`, {
            headers: {
              authorization: 'Bearer connector-fixture-secret',
              origin: 'https://example.invalid',
              'x-atum-work-phone-assertion': token,
              'x-atum-work-phone-method': 'GET',
              'x-atum-work-phone-path': '/status'
            }
          })
        ).status
      ).toBe(404)

      const admitted = await fetch(`${base}/phone-admission`, {
        headers: {
          authorization: 'Bearer connector-fixture-secret',
          'x-atum-work-phone-assertion': token,
          'x-atum-work-phone-method': 'GET',
          'x-atum-work-phone-path': '/status'
        }
      })

      expect(admitted.status).toBe(200)
      expect(admitted.headers.get('cache-control')).toBe('no-store')
      expect(await admitted.json()).toMatchObject({
        owner: OWNER_ID,
        phoneId: PHONE_ID,
        purpose: 'read',
        grantGeneration: 1,
        projectIds: ['proj_personal_01'],
        granted: { reply: true, decide: true }
      })

      // GET /phone-scope?after=<current> long-polls and wakes immediately on scope bump!
      const currentScope = scopeHub.generation()

      const waiting = fetch(`${base}/phone-scope?after=${currentScope}&wait=5`, {
        headers: { authorization: 'Bearer connector-fixture-secret' }
      })

      // Trigger a grant revocation -> wakes the waiting long-poll with incremented scope.
      setTimeout(() => {
        grantStore.removePhone(PHONE_ID)
      }, 25)

      const scopeRes = await waiting
      expect(scopeRes.status).toBe(200)
      expect(scopeRes.headers.get('cache-control')).toBe('no-store')
      expect(await scopeRes.json()).toEqual({ scope: currentScope + 1, changed: true })
    } finally {
      await http.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
