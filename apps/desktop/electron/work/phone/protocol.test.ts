import { describe, expect, it } from 'vitest'

import {
  computeWorkPhonePairingCode,
  environmentKeyIdFromPem,
  formatWorkPhonePairingCode,
  isWorkPhoneEnabled,
  normalizeEnvironmentPublicKeyPem,
  sha256Hex,
  verifyWorkPhoneDeviceSignature,
  verifyWorkPhoneEnvironmentSignature,
  WORK_PHONE_CONTRACT,
  workPhoneKeyIdFromB64u,
  workPhoneSignedBytes,
  workPhoneSortedJson
} from './protocol'

// Synthetic test-only public keys from frozen spec/work-phone/v1 vectors (no private keys).
const PHONE_IDENTITY_SPKI =
  'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEdJATs1NYc29EwRgZEA_qD2Z4c0XdNeoqDIn_WVOk_DCctLan4HKgMjNff6QNvdPM7Yzgs1S5m1itznHwPF4yJA'

const PHONE_APPROVAL_SPKI =
  'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEPZp5koan_0K5l48vcTHOP-0pi31uBft3BNCiDOOp9hXpXsos-m7rD4A1hMEaGtJMqNtABRb-qOKVdmkGBboFdA'

const MAC_IDENTITY_SPKI =
  'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEmDzlXuK-SLcU7ObTYaZJT5gGwYXwmGPwQsHZYp3sL14j-lhIia_BwYynY0e_5GS_I8joWZK2_51YpM1t4Zhllg'

const ENV_ED25519_SPKI_B64 = 'MCowBQYDK2VwAyEA' + 'XxX475IFLp4urzUhoqxoPhIdJ5pqAdwxupcABZfPCfE='

const ENV_ED25519_PEM = [
  '-----BEGIN PUBLIC KEY-----',
  ENV_ED25519_SPKI_B64,
  '-----END PUBLIC KEY-----'
].join('\n')

function frozenUuid(d: string, last = d): string {
  return `${d.repeat(8)}-${d.repeat(4)}-4${d.repeat(3)}-8${d.repeat(3)}-${d.repeat(11)}${last}`
}

const DEVICE_ID = frozenUuid('1')
const OWNER_ID = frozenUuid('2')
const ENV_ID = frozenUuid('3')
const PHONE_ID = frozenUuid('4')

describe('work-phone protocol & feature flag', () => {
  it('keeps the RD-7 feature flag strictly OFF by default', () => {
    expect(isWorkPhoneEnabled({})).toBe(false)
    expect(isWorkPhoneEnabled({ ATUM_WORK_PHONE_ENABLED: '' })).toBe(false)
    expect(isWorkPhoneEnabled({ ATUM_WORK_PHONE_ENABLED: '0' })).toBe(false)
    expect(isWorkPhoneEnabled({ ATUM_WORK_PHONE_ENABLED: 'false' })).toBe(false)
    expect(isWorkPhoneEnabled({ ATUM_WORK_PHONE_ENABLED: 'yes' })).toBe(false)
    expect(isWorkPhoneEnabled({ ATUM_WORK_PHONE_ENABLED: '1' })).toBe(true)
    expect(isWorkPhoneEnabled({ ATUM_WORK_PHONE_ENABLED: 'true' })).toBe(true)
    expect(isWorkPhoneEnabled({ ATUM_WORK_PHONE_ENABLED: ' TRUE ' })).toBe(true)
  })

  it('derives exact pairing codes across all frozen modulo boundary cases', () => {
    const boundaryCases: ReadonlyArray<[number, string]> = [
      [0, '000000'],
      [7, '000007'],
      [99_999, '099999'],
      [100_000, '100000'],
      [999_999, '999999'],
      [1_000_000, '000000'],
      [1_000_007, '000007'],
      [4_294_967_295, '967295']
    ]

    for (const [uint32Be, expected] of boundaryCases) {
      expect(formatWorkPhonePairingCode(uint32Be)).toBe(expected)
    }

    expect(() => formatWorkPhonePairingCode(-1)).toThrow(RangeError)
    expect(() => formatWorkPhonePairingCode(0x1_0000_0000)).toThrow(RangeError)
  })

  it('matches every frozen spec/work-phone/v1 pairing-code preimage vector including leading zeros and key-swap mismatch', () => {
    const vectors = [
      {
        id: 'normal-epoch-3',
        phoneIdentitySpki: PHONE_IDENTITY_SPKI,
        phoneApprovalSpki: PHONE_APPROVAL_SPKI,
        enrollmentEpoch: 3,
        expectedCode: '136135',
        expectedDigestHex: '21077247124b505e9f25d304e74c07a5cdc2f76222639aee00b2dbcd2bb707fd',
        expectedUint32Be: 554_136_135
      },
      {
        id: 'key-swap-mismatch-epoch-3',
        phoneIdentitySpki: PHONE_APPROVAL_SPKI,
        phoneApprovalSpki: PHONE_IDENTITY_SPKI,
        enrollmentEpoch: 3,
        expectedCode: '712525',
        expectedDigestHex: 'b120bc0d77d3b9aeb2c70973dccb7f53f08facd536abe9de2a974794950e147f',
        expectedUint32Be: 2_971_712_525
      },
      {
        id: 'leading-zero-under-100k-epoch-7',
        phoneIdentitySpki: PHONE_IDENTITY_SPKI,
        phoneApprovalSpki: PHONE_APPROVAL_SPKI,
        enrollmentEpoch: 7,
        expectedCode: '064293',
        expectedDigestHex: '234a2f2578d17c6dca9494b8a07c160abdde38116616ba724495d8714b1647a9',
        expectedUint32Be: 592_064_293
      },
      {
        id: 'leading-zeros-under-1k-epoch-516',
        phoneIdentitySpki: PHONE_IDENTITY_SPKI,
        phoneApprovalSpki: PHONE_APPROVAL_SPKI,
        enrollmentEpoch: 516,
        expectedCode: '000113',
        expectedDigestHex: '9fdc12f1939b47aaf4a992e046fd21a9595886956879c4bc4b4d3d77088b9f36',
        expectedUint32Be: 2_682_000_113
      },
      {
        id: 'high-end-over-999k-epoch-2543',
        phoneIdentitySpki: PHONE_IDENTITY_SPKI,
        phoneApprovalSpki: PHONE_APPROVAL_SPKI,
        enrollmentEpoch: 2543,
        expectedCode: '999528',
        expectedDigestHex: 'ae2a2ca8099ecb25a5a040d86f07ca95948c168bea8849b2fe22161e28fcd177',
        expectedUint32Be: 2_921_999_528
      }
    ]

    for (const v of vectors) {
      const result = computeWorkPhonePairingCode({
        phoneIdentitySpki: v.phoneIdentitySpki,
        phoneApprovalSpki: v.phoneApprovalSpki,
        macIdentitySpki: MAC_IDENTITY_SPKI,
        deviceServiceId: DEVICE_ID,
        enrollmentEpoch: v.enrollmentEpoch
      })

      expect(result.code, v.id).toBe(v.expectedCode)
      expect(result.digestHex, v.id).toBe(v.expectedDigestHex)
      expect(result.uint32Be, v.id).toBe(v.expectedUint32Be)
    }

    // Swapping phone identity and approval keys must never yield the same pairing code.
    const normal = computeWorkPhonePairingCode({
      phoneIdentitySpki: PHONE_IDENTITY_SPKI,
      phoneApprovalSpki: PHONE_APPROVAL_SPKI,
      macIdentitySpki: MAC_IDENTITY_SPKI,
      deviceServiceId: DEVICE_ID,
      enrollmentEpoch: 3
    })

    const swapped = computeWorkPhonePairingCode({
      phoneIdentitySpki: PHONE_APPROVAL_SPKI,
      phoneApprovalSpki: PHONE_IDENTITY_SPKI,
      macIdentitySpki: MAC_IDENTITY_SPKI,
      deviceServiceId: DEVICE_ID,
      enrollmentEpoch: 3
    })

    expect(normal.code).not.toBe(swapped.code)
  })

  it('verifies the frozen HostStatement and ProjectAttestation signed bytes, digests, and both signatures', () => {
    const hostStatement = {
      deviceServiceId: DEVICE_ID,
      enrollmentEpoch: 3,
      routeEpoch: 7,
      owner: OWNER_ID,
      environmentId: ENV_ID,
      environmentKeyPem: ENV_ED25519_PEM,
      endpoint: 'https://mac-a.work-tunnel.atum.test',
      doorContract: WORK_PHONE_CONTRACT,
      managed: false,
      grants: [
        { phoneId: PHONE_ID, phoneEpoch: 1, purpose: 'read', generation: 4 },
        { phoneId: PHONE_ID, phoneEpoch: 1, purpose: 'reply', generation: 4 },
        { phoneId: PHONE_ID, phoneEpoch: 1, purpose: 'decide', generation: 4 }
      ],
      classGen: 12,
      issuedAt: 1_797_140_000_000,
      expiresAt: 1_797_140_900_000
    }

    const hostBytes = workPhoneSignedBytes('HostStatement', hostStatement)
    expect(sha256Hex(hostBytes)).toBe('28c162c7a80fef23593cf2a2498c16908049ce97b53f387916ba242d44f1e1f0')

    const validMacSig = 'NPbz5vrNf4DP6Ot0yZ5iqZs3ENKb4pRi1iifVdwsgXpp6P7KSpzCo8d4MoD7ciygf2JnBmgWRHy36EosgM2RRg'
    const tamperedMacSig = 'Nfbz5vrNf4DP6Ot0yZ5iqZs3ENKb4pRi1iifVdwsgXpp6P7KSpzCo8d4MoD7ciygf2JnBmgWRHy36EosgM2RRg'
    const validEnvSig = '-ldESOZvVOjYW2xJRjqwjZOrWeGCyIErQzKPpMqkxOozWq_ZCW-ZNUm_BQhnucvyuPWSpCXlSKs43kfNNY0DDw'
    const tamperedEnvSig = '-1dESOZvVOjYW2xJRjqwjZOrWeGCyIErQzKPpMqkxOozWq_ZCW-ZNUm_BQhnucvyuPWSpCXlSKs43kfNNY0DDw'

    expect(verifyWorkPhoneDeviceSignature(MAC_IDENTITY_SPKI, hostBytes, validMacSig)).toBe(true)
    expect(verifyWorkPhoneDeviceSignature(MAC_IDENTITY_SPKI, hostBytes, tamperedMacSig)).toBe(false)
    expect(verifyWorkPhoneEnvironmentSignature(ENV_ED25519_PEM, hostBytes, validEnvSig)).toBe(true)
    expect(verifyWorkPhoneEnvironmentSignature(ENV_ED25519_PEM, hostBytes, tamperedEnvSig)).toBe(false)

    const attestation = {
      deviceServiceId: DEVICE_ID,
      enrollmentEpoch: 3,
      owner: OWNER_ID,
      environmentId: ENV_ID,
      projectId: 'proj_personal_01',
      workspaceDigest: '7d8d80562be70a33f0b1bf96974b909ac0bd691824d71043938699ebc6d16704',
      managed: false,
      attestation: 'owner_personal',
      attestedAt: 1_797_140_000_000
    }

    const attestBytes = workPhoneSignedBytes('ProjectAttestation', attestation)
    expect(sha256Hex(attestBytes)).toBe('d67a3e63c7e748c5ef3fbaf20478262a574ae736d23bfbdc59603ad3f8cfbd7d')
    expect(
      verifyWorkPhoneDeviceSignature(
        MAC_IDENTITY_SPKI,
        attestBytes,
        'yMYBdpgjxEnBzhzPAcPKHmBUg-jSLoQtQJf3Cj2qAu-gEgE3m_Sf3701eko_EJh6zTqxtOj_SNywLjQhe7_NIg'
      )
    ).toBe(true)
    expect(
      verifyWorkPhoneDeviceSignature(
        MAC_IDENTITY_SPKI,
        attestBytes,
        'ycYBdpgjxEnBzhzPAcPKHmBUg-jSLoQtQJf3Cj2qAu-gEgE3m_Sf3701eko_EJh6zTqxtOj_SNywLjQhe7_NIg'
      )
    ).toBe(false)
  })

  it('normalizes Ed25519 PEMs matching CloudLink and derives exact frozen key IDs', () => {
    const crlfPem = `  ${ENV_ED25519_PEM.replace(/\n/gu, '\r\n')}\r\n  `

    expect(normalizeEnvironmentPublicKeyPem(crlfPem)).toBe(ENV_ED25519_PEM)
    expect(environmentKeyIdFromPem(crlfPem)).toBe('PeBGmD1aP_QTAfDAPOEObvdoGQxOh9DgwltX7epmuR4')
    expect(workPhoneKeyIdFromB64u(PHONE_IDENTITY_SPKI)).toBe('scLgfb2QRcs5x75BckAor8ZFx5T4nq7gpmuY5zF3Btc')
    expect(workPhoneKeyIdFromB64u(MAC_IDENTITY_SPKI)).toBe('WolJFaiaotBh6t31dP7ZzOdD08H7ZfMHAbztRvOaAIc')
    expect(() => normalizeEnvironmentPublicKeyPem('not-a-pem')).toThrow()
  })

  it('produces sorted-key JSON without NFC normalization and rejects unsafe numbers or lone surrogates', () => {
    const nfd = 'e\u0301'
    expect(workPhoneSortedJson({ b: 2, a: nfd, skip: undefined })).toBe(`{"a":"${nfd}","b":2}`)
    expect(() => workPhoneSortedJson({ bad: 1.5 })).toThrow(TypeError)
    expect(() => workPhoneSortedJson({ bad: '\ud800' })).toThrow(TypeError)
  })
})
