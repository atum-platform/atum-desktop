import { createPublicKey } from 'node:crypto'

import { describe, expect, it } from 'vitest'

import {
  parseCompanyWorkJwt,
  verifyCompanyWorkDeviceSignature,
  verifyCompanyWorkEnvironmentSignature,
  verifyCompanyWorkJwtSignature
} from '../../electron/work/company/crypto'

import { parseMatrixCompanyWorkRequest } from './ipc'
import {
  checkCompanyWorkReadAssertionConformance,
  COMPANY_WORK_CONTRACT,
  COMPANY_WORK_CUSTODY_ATTESTATION,
  COMPANY_WORK_G_ACP_DECISION,
  COMPANY_WORK_LIMITS,
  COMPANY_WORK_REFUSAL_STATUS,
  COMPANY_WORK_ROLLOUT_EXEMPT_OPS,
  companyWorkActionBytes,
  companyWorkCanonicalJson,
  CompanyWorkCustodyCaseSchema,
  CompanyWorkFloorRecoveryCaseSchema,
  companyWorkHomeDirSlug,
  companyWorkHostProofBytes,
  companyWorkKeyIdFromB64u,
  CompanyWorkRd7BoundaryRefusalSchema,
  companyWorkSha256Hex,
  companyWorkSignedBytes,
  CompanyWorkTicketClaimsSchema,
  computeCompanyWorkEffectiveAuthority,
  evaluateCompanyCapabilitiesProfile,
  evaluateCompanyWorkCapability,
  evaluateCompanyWorkMatrixAction,
  isCompanyWorkEnabled,
  parseCompanyWorkCapabilitiesResponse
} from './protocol'

// Frozen spec/company-work/v1 (PINNED-SHA256 ea76cb7f...) public test keys & golden digests.
const KEYS = {
  desktopIdentitySpki:
    'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE5LMYRKAIZ30EXYQ2V2CxhgepsdQkxM3QN4hXLHi8xpmRfLd3lkWnwiSBSittBHgzbgJrg8JTpHep2Edt3Hv6KQ',
  desktopIdentityKid: 'VPD60sQ60IiTvwlEmzgIGGuBupnAP9AlE8En_UZCwOQ',
  desktopApprovalSpki:
    'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEGb8geojlkBa9lC-9c7rjW5n-3DzqyLik2TgVg6l8Dp7wpPgJzB1wM8-3mbLBOo3nN0yYs6g_oim3IssaTKUIBw',
  desktopApprovalKid: 'lnBNJmHJgn_fizVLy9Ykh9ieS7f3kuMdNZLYe-Ifm_I',
  phoneIdentitySpki:
    'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEha4UYMs9saSAXVVrujmW4dz9SFH-QAtc9e9le4wwKcair3LqeutZOyL6iYaOyA6LBgAZy_QNkdgO5lgPqlM0vg',
  phoneIdentityKid: 'Z2Yd0rxQvR7WkG2j8YbClIT4-OS0ZDPL91c6YtftTRc',
  hostIdentitySpki:
    'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEUzrIQRCA4v3eMqIb1p6miH_6H43jTNNVcA7ZqpQlH8yNVBNOEqYb1AFJnvpe4BcYks9DSVLIpEJz6lCv0_Qk_g',
  hostIdentityKid: 'toqmhe50J_eTXNlXPh43qB2QvLbXpva09NONTn3LwSI',
  otherMacIdentitySpki:
    'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEk2lyer8Twrcq_Bk8_TjFSGDie7-WZZfgqKbv9qOccvGwvY2y-KTqBSadpWh7XLVEfWaYDRX1tzNG_osn1n8-Ug',
  claimantIdentitySpki:
    'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAExy4tFzQCjBFeDqPhZ7mdMhLfAjb_Re3dJ_IWHgwhq2IpCZgrSLduZHDDWwIF-a5FTmplHVWGJEsTfK_pdbrXQw',
  envEd25519Pem:
    '-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAUSsJp8+iHBJo9aKewVP/WWzh24WcEvvLq3e9HLVWtIk=\n-----END PUBLIC KEY-----',
  assertionEd25519X: 'DnJtOpFArMQ82FcU2ac250eLhP4VZOFmOcaDQShmK4Y',
  assertionEd25519Kid: 'VjdyI7ZhZrL7AxXeQ4z-Yi2IHUEzqhazeBogRLX7FMw'
} as const

function frozenUuid(prefix: string, digit: string, tailDigit: string = digit): string {
  return `${prefix}${digit.repeat(6)}-${digit.repeat(4)}-4${digit.repeat(3)}-8${digit.repeat(3)}-${digit.repeat(11)}${tailDigit}`
}

const BASE_IDS = {
  company: frozenUuid('c1', '1'),
  companyProject: frozenUuid('c2', '2'),
  designation: frozenUuid('c3', '3'),
  homeId: frozenUuid('c4', '4'),
  hostId: frozenUuid('c5', '5', '1'),
  claimantId: frozenUuid('c5', '5', '3'),
  desktopClientId: frozenUuid('c6', '6', '1'),
  phoneClientId: frozenUuid('c6', '6', '2'),
  env: frozenUuid('c7', '7'),
  memberRef: 'mref_alice_company_work_test_00000000000001'
} as const

describe('spec/company-work/v1 frozen golden vectors & canonical bytes', () => {
  it('derives exact SPKI key IDs and home directory slug', () => {
    expect(companyWorkKeyIdFromB64u(KEYS.desktopIdentitySpki)).toBe(KEYS.desktopIdentityKid)
    expect(companyWorkKeyIdFromB64u(KEYS.desktopApprovalSpki)).toBe(KEYS.desktopApprovalKid)
    expect(companyWorkKeyIdFromB64u(KEYS.phoneIdentitySpki)).toBe(KEYS.phoneIdentityKid)
    expect(companyWorkKeyIdFromB64u(KEYS.hostIdentitySpki)).toBe(KEYS.hostIdentityKid)
    expect(companyWorkHomeDirSlug(BASE_IDS.homeId)).toMatch(/^[0-9a-f]{12}$/u)
  })

  it('matches frozen Reply, Deny, Stop, and reserved AllowOnce/Answer canonical bytes, SHA-256, and P-256 signatures', () => {
    const replyPayload = {
      company: BASE_IDS.company,
      designation: { id: BASE_IDS.designation, epoch: 2, agen: 5 },
      host: { id: BASE_IDS.hostId, epoch: 3, link: 12 },
      env: BASE_IDS.env,
      cgen: 41,
      inc: 3,
      thread: 'thr_company_01',
      iat: 1797200000,
      exp: 1797200120,
      actionId: frozenUuid('ca', '1'),
      client: {
        id: BASE_IDS.desktopClientId,
        epoch: 4,
        keyPurpose: 'identity' as const,
        jkt: KEYS.desktopIdentityKid
      },
      messageId: frozenUuid('cc', '1'),
      textSha256: '1ecd2b3a282e1d3e4a60ab0f483285f180cb4f94f4a1308805f9361b14957c72'
    }
    expect(companyWorkSha256Hex('Please run pnpm test and share the summary.')).toBe(replyPayload.textSha256)
    const reply = companyWorkActionBytes('Reply', replyPayload)
    expect(reply.enabled).toBe(true)
    expect(reply.sha256).toBe('e4f27a16eb327e34eeac0267bec3a1389bb72b0ad39c7ccfd64569e644bbdfdb')
    const replySig = 'l_vPajfb9wGy-1swYL5M8j_YYu-xh-VcwX8DqeVuAj45Q94Lw8eHkGM37_DeDjRzUQwhUNZ2y9Gs30a3zCP-OQ'
    const replyTamperedSig = 'lvvPajfb9wGy-1swYL5M8j_YYu-xh-VcwX8DqeVuAj45Q94Lw8eHkGM37_DeDjRzUQwhUNZ2y9Gs30a3zCP-OQ'
    expect(verifyCompanyWorkDeviceSignature(KEYS.desktopIdentitySpki, reply.bytes, replySig)).toBe(true)
    expect(verifyCompanyWorkDeviceSignature(KEYS.desktopIdentitySpki, reply.bytes, replyTamperedSig)).toBe(false)
    expect(verifyCompanyWorkDeviceSignature(KEYS.hostIdentitySpki, reply.bytes, replySig)).toBe(false)

    const deny = companyWorkActionBytes('Deny', {
      company: BASE_IDS.company,
      designation: { id: BASE_IDS.designation, epoch: 2, agen: 5 },
      host: { id: BASE_IDS.hostId, epoch: 3, link: 12 },
      env: BASE_IDS.env,
      cgen: 41,
      inc: 3,
      thread: 'thr_company_01',
      iat: 1797200000,
      exp: 1797200120,
      actionId: frozenUuid('ca', '2', '1'),
      client: {
        id: BASE_IDS.desktopClientId,
        epoch: 4,
        keyPurpose: 'identity',
        jkt: KEYS.desktopIdentityKid
      },
      request: 'req_cw_01',
      evidenceSha256: 'd93b7ff989e37c3b2b6d43a833167c94c33ebf13d0a4aec9bba735bd251a5f56',
      cause: 'user'
    })
    expect(deny.enabled).toBe(true)
    expect(deny.sha256).toBe('2469ac7154c5b729588a5a4a6e6a1477ffec3b8f68088b39cbb45a89ddc846ba')
    expect(
      verifyCompanyWorkDeviceSignature(
        KEYS.desktopIdentitySpki,
        deny.bytes,
        'JL6kfsMhxjK-0LMVrDiC7Bp7Rq5AxnwWr4Hha5jYTTiZ1D8oI5V0mHqHDBzUuaaXkdiQSdiOLkSB6lHoU4T-hg'
      )
    ).toBe(true)

    const stop = companyWorkActionBytes('Stop', {
      company: BASE_IDS.company,
      designation: { id: BASE_IDS.designation, epoch: 2, agen: 5 },
      host: { id: BASE_IDS.hostId, epoch: 3, link: 12 },
      env: BASE_IDS.env,
      cgen: 41,
      inc: 3,
      thread: 'thr_company_01',
      iat: 1797200000,
      exp: 1797200120,
      actionId: frozenUuid('ca', '3', '1'),
      client: {
        id: BASE_IDS.desktopClientId,
        epoch: 4,
        keyPurpose: 'identity',
        jkt: KEYS.desktopIdentityKid
      },
      run: 'run_cw_01'
    })
    expect(stop.enabled).toBe(true)
    expect(stop.sha256).toBe('2b3676dacf2f1e91b224bf2189a5eef630e602d91239ea3d2757b539811de449')
    expect(
      verifyCompanyWorkDeviceSignature(
        KEYS.desktopIdentitySpki,
        stop.bytes,
        'VzktPlUV7i-KeljK_6ZsXl01CvkbxQRJCh7FfcYf7n7kxXxN4Rpn-EigyY7cNC8m8qvU52xs2ml8ccQcOYoMjg'
      )
    ).toBe(true)

    // Reserved kinds under binding Gate G-ACP HOLD AllowOnce: canonical bytes match, enabled === false.
    const allowOnce = companyWorkActionBytes('AllowOnce', {
      company: BASE_IDS.company,
      designation: { id: BASE_IDS.designation, epoch: 2, agen: 5 },
      host: { id: BASE_IDS.hostId, epoch: 3, link: 12 },
      env: BASE_IDS.env,
      cgen: 41,
      inc: 3,
      thread: 'thr_company_01',
      iat: 1797200000,
      exp: 1797200120,
      actionId: frozenUuid('ca', '4', '1'),
      client: {
        id: BASE_IDS.desktopClientId,
        epoch: 4,
        keyPurpose: 'approval',
        jkt: KEYS.desktopApprovalKid
      },
      request: 'req_cw_01',
      evidenceSha256: 'd93b7ff989e37c3b2b6d43a833167c94c33ebf13d0a4aec9bba735bd251a5f56',
      cause: 'user'
    })
    expect(allowOnce.enabled).toBe(false)
    expect(allowOnce.sha256).toBe('4fab73c6ded1016560bf6420199b5e19b39a4db56d4cd001f8f64d46397bfafa')
    expect(
      verifyCompanyWorkDeviceSignature(
        KEYS.desktopApprovalSpki,
        allowOnce.bytes,
        'fI_pppbtTz5YkllG6cgSY8SVfPgAwAkovNwWjeNFOzwTBYSvGqPaammwaBqamrPn3YQA5MB7fNVv8FAOGPCDuA'
      )
    ).toBe(true)

    const answer = companyWorkActionBytes('Answer', {
      company: BASE_IDS.company,
      designation: { id: BASE_IDS.designation, epoch: 2, agen: 5 },
      host: { id: BASE_IDS.hostId, epoch: 3, link: 12 },
      env: BASE_IDS.env,
      cgen: 41,
      inc: 3,
      thread: 'thr_company_01',
      iat: 1797200000,
      exp: 1797200120,
      actionId: frozenUuid('ca', '5', '1'),
      client: {
        id: BASE_IDS.desktopClientId,
        epoch: 4,
        keyPurpose: 'identity',
        jkt: KEYS.desktopIdentityKid
      },
      request: 'req_cw_q_01',
      answersSha256: 'ba36eb21f01662c0acdd2cde74bbfd7a0180027711d203de50a48bdf0791405e'
    })
    expect(answer.enabled).toBe(false)
    expect(answer.sha256).toBe('0322cbf5c4d5539a5c119ee715f9e77889a7d5ccf688ad35a509df5375f68a43')
    expect(COMPANY_WORK_G_ACP_DECISION.allowOnce).toBe(false)
    expect(COMPANY_WORK_G_ACP_DECISION.refusalCode).toBe('kind_not_enabled')
    expect(COMPANY_WORK_G_ACP_DECISION.refusalStatus).toBe(403)
  })

  it('matches frozen HostOp vectors across all 6 privileged ops plus auxiliary signed domains', () => {
    const syncBody = { linkEpoch: 12, lastAppliedSeq: 7 }
    expect(companyWorkSha256Hex(companyWorkCanonicalJson(syncBody))).toBe(
      '916cea649d09a738ff85c0bc1e8c40f3d43437bcf2e658c06964912e86088cfd'
    )
    const hostSyncProof = companyWorkHostProofBytes({
      op: 'company_work_host_sync',
      deviceServiceId: BASE_IDS.hostId,
      enrollmentEpoch: 3,
      designation: { id: BASE_IDS.designation, epoch: 2 },
      linkEpoch: 12,
      bodySha256: '916cea649d09a738ff85c0bc1e8c40f3d43437bcf2e658c06964912e86088cfd',
      nonce: 'Y3dfaG9zdG9wX25vbmNlXzAw2',
      iat: 1797200002
    })
    expect(hostSyncProof.sha256).toBe('68f9c9f95b207106a7fccd6940fda7ba71eab3d4628090dfd89a6d5a49491611')
    expect(
      verifyCompanyWorkDeviceSignature(
        KEYS.hostIdentitySpki,
        hostSyncProof.bytes,
        '3aio7SLC1BFGFC9NTIuwSbHq-dZFSdtadXfWMsDm-ILKVlG83DUO67pgLYJLK-R7NX1M2VlH_8H4t5bRvtNSAg'
      )
    ).toBe(true)
    // Wrong Mac of same custodian MUST fail verification against designated host key:
    expect(
      verifyCompanyWorkDeviceSignature(
        KEYS.hostIdentitySpki,
        hostSyncProof.bytes,
        'tzFcYnXMcQ7enr7hYNBXJ-JPqLlU5vy77I2K2OrnqeNfpSgy-9N7qCCO9a78mvTXjq1bYOxTx3Qas47elo3vjw'
      )
    ).toBe(false)

    const redeemProof = companyWorkHostProofBytes({
      op: 'company_work_ticket_redeem',
      deviceServiceId: BASE_IDS.hostId,
      enrollmentEpoch: 3,
      designation: { id: BASE_IDS.designation, epoch: 2 },
      linkEpoch: 12,
      bodySha256: '75697d0cfdc2b37759da6cbb5dbab94e0770680bfe59ce00bc79f4bf40b8179e',
      nonce: 'Y3dfaG9zdG9wX25vbmNlXzAw3',
      iat: 1797200003
    })
    expect(redeemProof.sha256).toBe('e09f97bc5a3ff0814297cddddef0d098ea2421bd01b5d9b3f627b6846bff72f4')

    const runOpenProof = companyWorkHostProofBytes({
      op: 'company_work_run_open',
      deviceServiceId: BASE_IDS.hostId,
      enrollmentEpoch: 3,
      designation: { id: BASE_IDS.designation, epoch: 2 },
      linkEpoch: 12,
      bodySha256: '3c8babf5813d1f10a0dbb34495badd170e2b60d1acd62a60a98147e1625535ef',
      nonce: 'Y3dfaG9zdG9wX25vbmNlXzAw5',
      iat: 1797200005
    })
    expect(runOpenProof.sha256).toBe('0c8c75b231ab24730c2ca5380eb788a27163e266bee6927a11ee42a69b62b5da')

    const runCloseProof = companyWorkHostProofBytes({
      op: 'company_work_run_close',
      deviceServiceId: BASE_IDS.hostId,
      enrollmentEpoch: 3,
      designation: { id: BASE_IDS.designation, epoch: 2 },
      linkEpoch: 12,
      bodySha256: 'ab5fd737a93544941787ac7fbcf9a43cd56e049d673cfc33b405cfe5e80f884f',
      nonce: 'Y3dfaG9zdG9wX25vbmNlXzAw6',
      iat: 1797200006
    })
    expect(runCloseProof.sha256).toBe('fb9135649ab5ac416fdcdbf33eec56cbda7c2e648991eb6b088b48f7d75dcc9c')

    // HostStatement dual signature (Mac ES256 + environment Ed25519 over SHA-256).
    const statementBytes = companyWorkSignedBytes('HostStatement', {
      deviceServiceId: BASE_IDS.hostId,
      enrollmentEpoch: 3,
      company: BASE_IDS.company,
      designation: { id: BASE_IDS.designation, epoch: 2 },
      linkEpoch: 12,
      environmentId: BASE_IDS.env,
      environmentKeyPem: KEYS.envEd25519Pem,
      endpoint: 'https://cw-host-a.work-tunnel.atum.test',
      doorContract: COMPANY_WORK_CONTRACT,
      homeId: BASE_IDS.homeId,
      rootDigest: 'd99f863515cfe919831e26cc8eb1bcd6b95a5b2052585b550d88e7ed1d40756e',
      profileDigest: 'f477247e94230af6412ba5200371c5e99207c33415e7d49143f933e4ebb15d3b',
      custodyAttestation: COMPANY_WORK_CUSTODY_ATTESTATION,
      issuedAt: 1797200000000,
      expiresAt: 1797200900000
    })
    expect(companyWorkSha256Hex(statementBytes)).toBe(
      '3f8077a2ec76229e407ee21de615ffb3c5eacff5d6cb32a47f7ce098a911159e'
    )
    expect(
      verifyCompanyWorkDeviceSignature(
        KEYS.hostIdentitySpki,
        statementBytes,
        'RA_Gi1W0NHr9ALPI7DbV8v2yA2-x3ntgm1xsqpHyGkOj_TfvA6-Yy0fQKzKDyrudetcrTdM4bcakbb71vb6yvw'
      )
    ).toBe(true)
    expect(
      verifyCompanyWorkEnvironmentSignature(
        KEYS.envEd25519Pem,
        statementBytes,
        'aLjDLFkzkOjuqJRsXTTK7YL967D3CfjnA0YRARS5vFzcWoo_TJwgT18dU3frOTy0E27RJBS_Gyp2pbj7BzhBAA'
      )
    ).toBe(true)
    expect(
      verifyCompanyWorkEnvironmentSignature(
        KEYS.envEd25519Pem,
        statementBytes,
        'abjDLFkzkOjuqJRsXTTK7YL967D3CfjnA0YRARS5vFzcWoo_TJwgT18dU3frOTy0E27RJBS_Gyp2pbj7BzhBAA'
      )
    ).toBe(false)

    // CleanupClaim & CleanupReceipt (erase)
    const eraseClaimBytes = companyWorkSignedBytes('CleanupClaim', {
      homeId: BASE_IDS.homeId,
      designation: BASE_IDS.designation,
      transition: 3,
      kind: 'erase',
      claimant: { deviceServiceId: BASE_IDS.claimantId, enrollmentEpoch: 2 },
      nonce: 'Y3dfbm9uY2VfZXJhc2VfMDAx',
      iat: 1797202000
    })
    expect(companyWorkSha256Hex(eraseClaimBytes)).toBe(
      '8e8a499873e0fa565d56dde6657c2917ca9fd1d6d5aa31f762720abb62a28857'
    )
    expect(
      verifyCompanyWorkDeviceSignature(
        KEYS.claimantIdentitySpki,
        eraseClaimBytes,
        'IiWa4m2HT1-XORFktQ9KjOFhW-HlqA3W6mpORTf7o2NFalv0S_0kj0-o-q6hxQufAIkZ1x-djZX7N8eNIPLf8w'
      )
    ).toBe(true)

    const eraseReceiptBytes = companyWorkSignedBytes('CleanupReceipt', {
      claimId: frozenUuid('cf', '2'),
      homeId: BASE_IDS.homeId,
      designation: BASE_IDS.designation,
      transition: 3,
      kind: 'erase',
      result: 'erased',
      digest: '6cf037f079b820ee049b61b9e4d8c495bacb1b0882b1d3389e3647c66c6b8fa5',
      iat: 1797202010
    })
    expect(companyWorkSha256Hex(eraseReceiptBytes)).toBe(
      'bc19e8fe95e4a9c9dcf35eef4b0570d9897c932c42d77a4e3d82628224ad8233'
    )
    expect(
      verifyCompanyWorkDeviceSignature(
        KEYS.claimantIdentitySpki,
        eraseReceiptBytes,
        'DzWi_5uxCslhjrOlm35tRsCqVIURHuvMdURoJcCOUtHLu7vjX4jX7qpxQopXZ_40QGJdve1iA-5fKex2kwvnTg'
      )
    ).toBe(true)
  })

  it('verifies frozen EdDSA read assertion & ticket JWTs, enforces zero-tolerance exp, ignores cgen, and refuses cross-surface B6 credentials', () => {
    const edKey = createPublicKey({
      key: { kty: 'OKP', crv: 'Ed25519', x: KEYS.assertionEd25519X },
      format: 'jwk'
    })
    const headerSeg = Buffer.from(
      JSON.stringify({ alg: 'EdDSA', typ: 'atum-company-work+jwt', kid: KEYS.assertionEd25519Kid })
    ).toString('base64url')
    const readClaimsObj = {
      iss: 'https://api.atum.test',
      aud: `atum-company-work:${BASE_IDS.hostId}`,
      sub: BASE_IDS.memberRef,
      iat: 1797200000,
      exp: 1797200060,
      jti: frozenUuid('cd', '1'),
      space: 'company',
      purpose: 'read',
      company: BASE_IDS.company,
      cgen: 41,
      inc: 3,
      host: { id: BASE_IDS.hostId, epoch: 3, link: 12 },
      designation: { id: BASE_IDS.designation, epoch: 2, agen: 5 },
      env: BASE_IDS.env,
      authority: 'reply',
      client: { kind: 'desktop', id: BASE_IDS.desktopClientId, epoch: 4, jkt: KEYS.desktopIdentityKid }
    }
    const readJwt = [
      headerSeg,
      Buffer.from(JSON.stringify(readClaimsObj)).toString('base64url'),
      'fw0QLbT1cuRuKhwsgcUgxzvu1-zX42AB8Z3ghHVm-q14KK47ZPPnU50yZ7t7RoX5mPWZ5c7ZI8hmT573p_OkDw'
    ].join('.')
    const parsedRead = parseCompanyWorkJwt(readJwt)
    expect(parsedRead).not.toBeNull()
    expect(verifyCompanyWorkJwtSignature(parsedRead!, edKey)).toBe(true)

    const baseCtx = {
      expectedIssuer: 'https://api.atum.test',
      expectedCompany: BASE_IDS.company,
      expectedHostId: BASE_IDS.hostId,
      expectedHostEpoch: 3,
      expectedHostLink: 12,
      expectedEnv: BASE_IDS.env,
      syncedDesignationId: BASE_IDS.designation,
      syncedDesignationEpoch: 2,
      syncedAgen: 5,
      platformNowSeconds: 1797200010,
      lastSyncAgeSeconds: 10
    }

    // Valid read & cgen NOT compared by host
    expect(
      checkCompanyWorkReadAssertionConformance(parsedRead!.header, { ...readClaimsObj, cgen: 999 }, baseCtx).ok
    ).toBe(true)

    // Zero tolerance past exp (platformNow === exp -> expired)
    expect(
      checkCompanyWorkReadAssertionConformance(parsedRead!.header, readClaimsObj, {
        ...baseCtx,
        platformNowSeconds: 1797200060
      })
    ).toEqual({ ok: false, reason: 'expired' })

    // Stale sync (> 90s) refused
    expect(
      checkCompanyWorkReadAssertionConformance(parsedRead!.header, readClaimsObj, {
        ...baseCtx,
        lastSyncAgeSeconds: 91
      })
    ).toEqual({ ok: false, reason: 'sync_stale' })

    // Lower agen -> authority_changed; higher agen -> sync_required
    expect(
      checkCompanyWorkReadAssertionConformance(
        parsedRead!.header,
        { ...readClaimsObj, designation: { id: BASE_IDS.designation, epoch: 2, agen: 4 } },
        baseCtx
      )
    ).toEqual({ ok: false, reason: 'authority_changed' })
    expect(
      checkCompanyWorkReadAssertionConformance(
        parsedRead!.header,
        { ...readClaimsObj, designation: { id: BASE_IDS.designation, epoch: 2, agen: 6 } },
        baseCtx
      )
    ).toEqual({ ok: false, reason: 'sync_required' })

    // Cross-surface B6 refusals: RD-7 work-phone typ, Connect typ, personal space
    expect(
      checkCompanyWorkReadAssertionConformance(
        { alg: 'EdDSA', typ: 'atum-work-phone+jwt', kid: KEYS.assertionEd25519Kid },
        readClaimsObj,
        baseCtx
      )
    ).toEqual({ ok: false, reason: 'invalid_header' })
    expect(
      checkCompanyWorkReadAssertionConformance(
        { alg: 'EdDSA', typ: 'atum-relay-assertion+jwt', kid: KEYS.assertionEd25519Kid },
        readClaimsObj,
        baseCtx
      )
    ).toEqual({ ok: false, reason: 'invalid_header' })
    expect(
      checkCompanyWorkReadAssertionConformance(
        parsedRead!.header,
        { ...readClaimsObj, space: 'personal' },
        baseCtx
      )
    ).toEqual({ ok: false, reason: 'invalid_claims' })

    // Reserved ticket purposes (AllowOnce / Answer) rejected by CompanyWorkTicketClaimsSchema
    expect(
      CompanyWorkTicketClaimsSchema.safeParse({
        ...readClaimsObj,
        exp: 1797200120,
        purpose: 'AllowOnce'
      }).success
    ).toBe(false)
    expect(
      CompanyWorkTicketClaimsSchema.safeParse({
        ...readClaimsObj,
        exp: 1797200120,
        purpose: 'Answer'
      }).success
    ).toBe(false)
  })

  it('enforces Atum-Company-Work: 1 capability parser fail-closed default OFF & header precedence', () => {
    expect(isCompanyWorkEnabled({})).toBe(false)
    expect(isCompanyWorkEnabled({ ATUM_COMPANY_WORK_ENABLED: '0' })).toBe(false)
    expect(isCompanyWorkEnabled({ ATUM_COMPANY_WORK_ENABLED: '1' })).toBe(true)

    expect(parseCompanyWorkCapabilitiesResponse(undefined)).toBeNull()
    expect(parseCompanyWorkCapabilitiesResponse(null)).toBeNull()
    expect(parseCompanyWorkCapabilitiesResponse('not-json')).toBeNull()
    expect(parseCompanyWorkCapabilitiesResponse({ schemaVersion: 2, companies: {} })).toBeNull()
    expect(
      parseCompanyWorkCapabilitiesResponse({
        schemaVersion: 1,
        companies: {
          [BASE_IDS.company]: {
            contract: COMPANY_WORK_CONTRACT,
            entitled: true,
            enabled: true,
            allowOnce: true
          }
        }
      })
    ).toBeNull()

    const validCap = {
      schemaVersion: 1,
      companies: {
        [BASE_IDS.company]: {
          contract: COMPANY_WORK_CONTRACT,
          entitled: true,
          enabled: true,
          allowOnce: false
        }
      }
    }
    expect(evaluateCompanyWorkCapability(validCap, BASE_IDS.company)).toEqual({
      capable: true,
      entitled: true,
      enabled: true,
      allowOnce: false
    })
    expect(evaluateCompanyWorkCapability(validCap, BASE_IDS.companyProject).capable).toBe(false)
    expect(evaluateCompanyWorkCapability(undefined, BASE_IDS.company).capable).toBe(false)

    // Header conflict: Atum-Company-Work + Atum-Company-Invites => 400
    expect(
      evaluateCompanyCapabilitiesProfile({
        companyWorkHeader: '1',
        companyInvitesHeader: '1',
        wireHeader: null,
        flagEnabled: true,
        memberships: {}
      })
    ).toEqual({ kind: 'conflict_400', status: 400, error: 'company_work_invites_header_conflict' })
  })

  it('validates R4-1 custody discharge, R4-2 floor recovery, B4 boundary, and §5.3 permission matrix', () => {
    // R4-1: Seal alone cannot unblock B1; confirmed erase must discharge all earlier transitions.
    expect(
      CompanyWorkCustodyCaseSchema.safeParse({
        history: [],
        receipt: {
          claimId: frozenUuid('cf', '2', '1'),
          homeId: BASE_IDS.homeId,
          designation: BASE_IDS.designation,
          transition: 2,
          kind: 'seal',
          result: 'sealed',
          custodyReleased: false,
          dischargedTransitions: [],
          confirmedAt: '2026-12-14T01:16:51Z'
        },
        deviceReferencesCleared: false,
        b1Blocked: true,
        runsSettled: true,
        unit1RollbackBlocked: true
      }).success
    ).toBe(true)

    expect(
      CompanyWorkCustodyCaseSchema.safeParse({
        history: [],
        receipt: {
          claimId: frozenUuid('cf', '2', '1'),
          homeId: BASE_IDS.homeId,
          designation: BASE_IDS.designation,
          transition: 2,
          kind: 'seal',
          result: 'sealed',
          custodyReleased: false,
          dischargedTransitions: [],
          confirmedAt: '2026-12-14T01:16:51Z'
        },
        deviceReferencesCleared: false,
        b1Blocked: false,
        runsSettled: true,
        unit1RollbackBlocked: true
      }).success
    ).toBe(false)

    expect(
      CompanyWorkCustodyCaseSchema.safeParse({
        history: [2],
        receipt: {
          claimId: frozenUuid('cf', '2'),
          homeId: BASE_IDS.homeId,
          designation: BASE_IDS.designation,
          transition: 3,
          kind: 'erase',
          result: 'erased',
          custodyReleased: true,
          dischargedTransitions: [2, 3],
          confirmedAt: '2026-12-14T01:33:31Z'
        },
        deviceReferencesCleared: true,
        b1Blocked: false,
        runsSettled: true,
        unit1RollbackBlocked: false
      }).success
    ).toBe(true)

    // Missing earlier transition 2 in dischargedTransitions MUST fail R4-1:
    expect(
      CompanyWorkCustodyCaseSchema.safeParse({
        history: [2],
        receipt: {
          claimId: frozenUuid('cf', '2'),
          homeId: BASE_IDS.homeId,
          designation: BASE_IDS.designation,
          transition: 3,
          kind: 'erase',
          result: 'erased',
          custodyReleased: true,
          dischargedTransitions: [3],
          confirmedAt: '2026-12-14T01:33:31Z'
        },
        deviceReferencesCleared: true,
        b1Blocked: false,
        runsSettled: true,
        unit1RollbackBlocked: false
      }).success
    ).toBe(false)

    // R4-2: work_floor_read exempt from rollout & entitlement while Unit 2 installed
    expect(COMPANY_WORK_ROLLOUT_EXEMPT_OPS).toContain('work_floor_read')
    expect(
      CompanyWorkFloorRecoveryCaseSchema.safeParse({
        unit2Installed: true,
        workBlockPresent: false,
        rollout: false,
        entitled: false,
        ownerBearer: true,
        op: 'work_floor_read',
        request: { deviceServiceId: BASE_IDS.hostId },
        status: 200,
        response: {
          deviceServiceId: BASE_IDS.hostId,
          routeEpoch: 7,
          minimumAcceptanceEpoch: 8,
          acceptance: 'none',
          cutoffPending: true,
          companyHost: false
        },
        newAcceptanceEpoch: 8
      }).success
    ).toBe(true)

    // B4 RD-7 refusal fixture
    expect(
      CompanyWorkRd7BoundaryRefusalSchema.safeParse({
        boundaryId: 'B4-company-host',
        rd7Rule: 'C1',
        deviceServiceId: BASE_IDS.hostId,
        companyId: BASE_IDS.company,
        designationId: BASE_IDS.designation,
        designationState: 'active',
        rd7MintRefusal: { status: 403, body: { error: 'host_restricted' } },
        rd7DoorRefusal: { status: 404, body: { error: 'not_available' } },
        personalScopeAdmitted: false
      }).success
    ).toBe(true)

    // §5.3 Matrix: owner/admin approve is inert = reply; allow_once/answer refused kind_not_enabled; iOS diff forbidden
    const ownerOnProject = {
      principalKind: 'human' as const,
      humanActive: true,
      companyOpen: true,
      membershipState: 'active' as const,
      role: 'owner' as const,
      onProject: true,
      designationActive: true,
      workSwitchOn: true,
      memberAuthority: 'reply' as const
    }
    expect(computeCompanyWorkEffectiveAuthority(ownerOnProject)).toBe('approve')
    expect(evaluateCompanyWorkMatrixAction(ownerOnProject, 'reply')).toEqual({
      allowed: true,
      effectiveAuthority: 'approve'
    })
    expect(evaluateCompanyWorkMatrixAction(ownerOnProject, 'allow_once')).toEqual({
      allowed: false,
      reason: 'kind_not_enabled'
    })
    expect(evaluateCompanyWorkMatrixAction(ownerOnProject, 'answer_question')).toEqual({
      allowed: false,
      reason: 'kind_not_enabled'
    })
    expect(evaluateCompanyWorkMatrixAction(ownerOnProject, 'read_diff_ios')).toEqual({
      allowed: false,
      reason: 'diff_forbidden'
    })
    expect(COMPANY_WORK_REFUSAL_STATUS.bad_host_proof).toBe(401)
    expect(COMPANY_WORK_REFUSAL_STATUS.kind_not_enabled).toBe(403)
    expect(COMPANY_WORK_LIMITS.hostSyncFreshnessMaxSeconds).toBe(90)
  })

  it('strictly validates MATRIX_COMPANY_WORK_IPC requests fail-closed', () => {
    expect(parseMatrixCompanyWorkRequest(null)).toBeNull()
    expect(parseMatrixCompanyWorkRequest({ kind: 'hostStatus', extra: true })).toBeNull()
    expect(parseMatrixCompanyWorkRequest({ kind: 'hostStatus', companyId: 'not-a-uuid' })).toBeNull()
    expect(parseMatrixCompanyWorkRequest({ kind: 'hostStatus', companyId: BASE_IDS.company })).toEqual({
      kind: 'hostStatus',
      companyId: BASE_IDS.company
    })
    expect(
      parseMatrixCompanyWorkRequest({
        kind: 'executeCleanup',
        homeId: BASE_IDS.homeId,
        designation: BASE_IDS.designation,
        transition: 3,
        cleanupKind: 'erase'
      })
    ).toEqual({
      kind: 'executeCleanup',
      homeId: BASE_IDS.homeId,
      designation: BASE_IDS.designation,
      transition: 3,
      cleanupKind: 'erase'
    })
    expect(parseMatrixCompanyWorkRequest({ kind: 'setCapabilities', rawCapabilities: {} })).toBeNull()
  })
})
