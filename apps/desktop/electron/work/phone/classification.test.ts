import { sign as cryptoSign, generateKeyPairSync } from 'node:crypto'

import { describe, expect, it, vi } from 'vitest'

import { type DeviceSigner, keyId } from '../../matrix/device/device-key'
import { memorySecretStore } from '../sidecar/t3-mcp-session'

import {
  computePersonalScope,
  computeWorkspaceDigest,
  evaluateProjectClassification,
  parsePlatformClassificationRecord,
  signWorkProjectAttestation,
  WorkPhoneClassificationStore,
  type WorkProjectClassificationRecord
} from './classification'
import { verifyWorkPhoneDeviceSignature, workPhoneSignedBytes } from './protocol'

const OWNER_A = '22222222-2222-4222-8222-2222222222aa'
const OWNER_B = '22222222-2222-4222-8222-2222222222bb'
const DEVICE_A = '11111111-1111-4111-8111-1111111111aa'
const DEVICE_B = '11111111-1111-4111-8111-1111111111bb'
const ENV_A = '33333333-3333-4333-8333-3333333333aa'
const ENV_B = '33333333-3333-4333-8333-3333333333bb'

const DIGEST_1 = '7d8d80562be70a33f0b1bf96974b909ac0bd691824d71043938699ebc6d16704'
const DIGEST_2 = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
const DIGEST_MOVED = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'

function makeRecord(overrides: Partial<WorkProjectClassificationRecord> = {}): WorkProjectClassificationRecord {
  return {
    owner: OWNER_A,
    deviceServiceId: DEVICE_A,
    environmentId: ENV_A,
    projectId: 'proj_personal_01',
    workspaceDigest: DIGEST_1,
    classification: 'personal',
    basis: 'owner_attested',
    generation: 12,
    attestedAt: '2026-12-13T08:00:00Z',
    updatedAt: '2026-12-13T08:00:01Z',
    ...overrides
  }
}

function createSoftwareDeviceSigner(): DeviceSigner {
  const idPair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const apPair = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const idDer = idPair.publicKey.export({ type: 'spki', format: 'der' })
  const apDer = apPair.publicKey.export({ type: 'spki', format: 'der' })

  const keys = {
    identity: { kid: keyId(idDer), spki: idDer.toString('base64url') },
    approval: { kid: keyId(apDer), spki: apDer.toString('base64url') }
  }

  return {
    publicKeys: async () => keys,
    signIdentity: async bytes => ({
      kid: keys.identity.kid,
      sig: cryptoSign('sha256', Buffer.from(bytes), {
        key: idPair.privateKey,
        dsaEncoding: 'ieee-p1363'
      }).toString('base64url')
    }),
    signEnrollment: async () => {
      throw new Error('unused')
    },
    approve: async () => {
      throw new Error('unused')
    }
  }
}

describe('§4 personal classification & personalScope()', () => {
  it('enforces exact C1–C4 precedence order (organization restrictions always override owner attestation)', () => {
    // C1 wins over everything
    expect(
      evaluateProjectClassification({
        isCompanyHost: true,
        isManagedMac: true,
        hasCompanyClaim: true,
        hasValidOwnerAttestation: true
      })
    ).toEqual({ classification: 'restricted', basis: 'company_host' })

    // C2 wins over C3 and C4
    expect(
      evaluateProjectClassification({
        isCompanyHost: false,
        isManagedMac: true,
        hasCompanyClaim: true,
        hasValidOwnerAttestation: true
      })
    ).toEqual({ classification: 'restricted', basis: 'managed_mac' })

    // C3 wins over C4
    expect(
      evaluateProjectClassification({
        isCompanyHost: false,
        isManagedMac: false,
        hasCompanyClaim: true,
        hasValidOwnerAttestation: true
      })
    ).toEqual({ classification: 'company', basis: 'company_claim' })

    // C4 yields personal only when C1–C3 are all absent
    expect(
      evaluateProjectClassification({
        isCompanyHost: false,
        isManagedMac: false,
        hasCompanyClaim: false,
        hasValidOwnerAttestation: true
      })
    ).toEqual({ classification: 'personal', basis: 'owner_attested' })

    // Otherwise unknown (no row)
    expect(
      evaluateProjectClassification({
        isCompanyHost: false,
        isManagedMac: false,
        hasCompanyClaim: false,
        hasValidOwnerAttestation: false
      })
    ).toBeNull()
  })

  it('rejects mismatched classification/basis pairs from Platform records', () => {
    expect(
      parsePlatformClassificationRecord(
        {
          deviceServiceId: DEVICE_A,
          environmentId: ENV_A,
          projectId: 'proj_personal_01',
          workspaceDigest: DIGEST_1,
          classification: 'personal',
          basis: 'company_claim',
          generation: 12,
          attestedAt: null,
          updatedAt: '2026-12-13T08:00:01Z'
        },
        OWNER_A
      )
    ).toBeNull()

    expect(
      parsePlatformClassificationRecord(
        {
          deviceServiceId: DEVICE_A,
          environmentId: ENV_A,
          projectId: 'proj_personal_01',
          workspaceDigest: DIGEST_1,
          classification: 'personal',
          basis: 'owner_attested',
          generation: 12,
          attestedAt: '2026-12-13T08:00:00Z',
          updatedAt: '2026-12-13T08:00:01Z'
        },
        OWNER_A
      )
    ).toMatchObject({ classification: 'personal', basis: 'owner_attested', owner: OWNER_A })
  })

  it('evaluates personalScope() across every §4 fixture: personal, company, restricted, unknown, different-owner, root-change, move, and switch on/off', () => {
    const liveProjects = [
      { projectId: 'proj_personal_on', workspaceDigest: DIGEST_1 },
      { projectId: 'proj_personal_off', workspaceDigest: DIGEST_2 },
      { projectId: 'proj_company_on', workspaceDigest: DIGEST_1 },
      { projectId: 'proj_restricted_host_on', workspaceDigest: DIGEST_1 },
      { projectId: 'proj_restricted_managed_on', workspaceDigest: DIGEST_1 },
      { projectId: 'proj_unknown_on', workspaceDigest: DIGEST_1 },
      { projectId: 'proj_other_owner_on', workspaceDigest: DIGEST_1 },
      { projectId: 'proj_other_device_on', workspaceDigest: DIGEST_1 },
      { projectId: 'proj_other_env_on', workspaceDigest: DIGEST_1 },
      { projectId: 'proj_root_changed_on', workspaceDigest: DIGEST_MOVED }
    ]

    const classifications: WorkProjectClassificationRecord[] = [
      makeRecord({ projectId: 'proj_personal_on', workspaceDigest: DIGEST_1 }),
      makeRecord({ projectId: 'proj_personal_off', workspaceDigest: DIGEST_2 }),
      makeRecord({
        projectId: 'proj_company_on',
        classification: 'company',
        basis: 'company_claim',
        generation: 15,
        attestedAt: null
      }),
      makeRecord({
        projectId: 'proj_restricted_host_on',
        classification: 'restricted',
        basis: 'company_host',
        generation: 13,
        attestedAt: null
      }),
      makeRecord({
        projectId: 'proj_restricted_managed_on',
        classification: 'restricted',
        basis: 'managed_mac',
        generation: 14,
        attestedAt: null
      }),
      makeRecord({ projectId: 'proj_other_owner_on', owner: OWNER_B }),
      makeRecord({ projectId: 'proj_other_device_on', deviceServiceId: DEVICE_B }),
      makeRecord({ projectId: 'proj_other_env_on', environmentId: ENV_B }),
      // Root changed: record still holds DIGEST_1 while live project has DIGEST_MOVED.
      makeRecord({ projectId: 'proj_root_changed_on', workspaceDigest: DIGEST_1 })
    ]

    // Switch ON for every project except proj_personal_off.
    const phoneSwitches = liveProjects
      .filter(p => p.projectId !== 'proj_personal_off')
      .map(p => ({ projectId: p.projectId, workspaceDigest: p.workspaceDigest }))

    expect(
      computePersonalScope({
        owner: OWNER_A,
        deviceServiceId: DEVICE_A,
        environmentId: ENV_A,
        managed: false,
        currentProjects: liveProjects,
        classifications,
        phoneSwitches
      })
    ).toEqual(['proj_personal_on'])

    // C2 enforced locally: managed=true empties personalScope() regardless of Platform cache.
    expect(
      computePersonalScope({
        owner: OWNER_A,
        deviceServiceId: DEVICE_A,
        environmentId: ENV_A,
        managed: true,
        currentProjects: liveProjects,
        classifications,
        phoneSwitches
      })
    ).toEqual([])
  })

  it('honors higher-generation organization overrides over earlier personal rows', () => {
    const scope = computePersonalScope({
      owner: OWNER_A,
      deviceServiceId: DEVICE_A,
      environmentId: ENV_A,
      managed: false,
      currentProjects: [{ projectId: 'proj_personal_01', workspaceDigest: DIGEST_1 }],
      classifications: [
        makeRecord({ generation: 12, classification: 'personal', basis: 'owner_attested' }),
        makeRecord({ generation: 15, classification: 'company', basis: 'company_claim', attestedAt: null })
      ],
      phoneSwitches: [{ projectId: 'proj_personal_01', workspaceDigest: DIGEST_1 }]
    })

    expect(scope).toEqual([])
  })

  it('persists per-project phone switches default OFF, drops projects on workspace root change, and isolates a second account', () => {
    const storeA = memorySecretStore()
    const storeB = memorySecretStore()
    const onChanged = vi.fn()

    const clsA = new WorkPhoneClassificationStore({
      store: storeA,
      binding: { accountKey: 'acct-a', owner: OWNER_A, deviceServiceId: DEVICE_A, environmentId: ENV_A },
      onChanged
    })

    const digest1 = clsA.workspaceDigestForRoot('/workspace/project-alpha')
    const digest2 = clsA.workspaceDigestForRoot('/workspace/project-alpha-moved')

    expect(digest1).toMatch(/^[0-9a-f]{64}$/u)
    expect(digest1).not.toBe(digest2)
    expect(clsA.isPhoneSwitchEnabled('proj_alpha', digest1)).toBe(false)

    clsA.setPlatformClassifications([makeRecord({ projectId: 'proj_alpha', workspaceDigest: digest1 })], 12)
    // Default OFF: even when classified personal, personalScope is empty until switched on.
    expect(clsA.personalScope([{ projectId: 'proj_alpha', workspaceDigest: digest1 }])).toEqual([])

    clsA.setPhoneSwitch('proj_alpha', digest1, true)
    expect(clsA.personalScope([{ projectId: 'proj_alpha', workspaceDigest: digest1 }])).toEqual(['proj_alpha'])

    // Reloading from the same per-account store preserves the switch.
    const reloadedA = new WorkPhoneClassificationStore({
      store: storeA,
      binding: { accountKey: 'acct-a', owner: OWNER_A, deviceServiceId: DEVICE_A, environmentId: ENV_A }
    })

    expect(reloadedA.isPhoneSwitchEnabled('proj_alpha', digest1)).toBe(true)

    // Second account on the same Mac cannot see Account A's projects or switches.
    const clsB = new WorkPhoneClassificationStore({
      store: storeB,
      binding: { accountKey: 'acct-b', owner: OWNER_B, deviceServiceId: DEVICE_A, environmentId: ENV_A }
    })

    expect(clsB.personalScope([{ projectId: 'proj_alpha', workspaceDigest: digest1 }])).toEqual([])

    // Workspace root change immediately drops cached classification and switch.
    const invalidated = clsA.reconcileProjects([{ projectId: 'proj_alpha', workspaceDigest: digest2 }])
    expect(invalidated).toEqual(['proj_alpha'])
    expect(clsA.isPhoneSwitchEnabled('proj_alpha', digest1)).toBe(false)
    expect(clsA.isPhoneSwitchEnabled('proj_alpha', digest2)).toBe(false)
    expect(clsA.personalScope([{ projectId: 'proj_alpha', workspaceDigest: digest2 }])).toEqual([])

    // Erase removes switches and HMAC secret cleanly.
    clsA.erase()
    expect(clsA.phoneSwitches()).toEqual([])
    expect(clsA.workspaceDigestForRoot('/workspace/project-alpha')).not.toBe(digest1)
    expect(onChanged).toHaveBeenCalled()
  })

  it('signs verifiable owner ProjectAttestation payloads with Mac identity key and HMAC workspace digest', async () => {
    const signer = createSoftwareDeviceSigner()
    const keys = await signer.publicKeys()
    const workspaceDigest = computeWorkspaceDigest('mac-local-secret', '/workspace/demo')

    const signed = await signWorkProjectAttestation(
      {
        deviceServiceId: DEVICE_A,
        enrollmentEpoch: 3,
        owner: OWNER_A,
        environmentId: ENV_A,
        projectId: 'proj_personal_01',
        workspaceDigest,
        managed: false,
        attestedAt: 1_797_140_000_000
      },
      signer
    )

    const bytes = workPhoneSignedBytes('ProjectAttestation', signed.attestation)
    expect(verifyWorkPhoneDeviceSignature(keys.identity.spki, bytes, signed.signature)).toBe(true)
    expect(signed.attestation.attestation).toBe('owner_personal')
  })

  it('rejects stale classification snapshots and single-record upserts so older personal rows cannot reopen a restricted project', () => {
    const store = memorySecretStore()
    const onChanged = vi.fn()

    const cls = new WorkPhoneClassificationStore({
      store,
      binding: { accountKey: 'acct-a', owner: OWNER_A, deviceServiceId: DEVICE_A, environmentId: ENV_A },
      onChanged
    })

    const digest = cls.workspaceDigestForRoot('/workspace/project-guarded')
    const liveProjects = [{ projectId: 'proj_guarded', workspaceDigest: digest }]

    // Initially personal at gen 12 with phone switch ON -> admitted.
    expect(
      cls.setPlatformClassifications(
        [makeRecord({ projectId: 'proj_guarded', workspaceDigest: digest, generation: 12 })],
        12
      )
    ).toBe(true)
    cls.setPhoneSwitch('proj_guarded', digest, true)
    expect(cls.personalScope(liveProjects)).toEqual(['proj_guarded'])

    // Organization restricts project at gen 15 -> removed from personalScope, switch stays on locally.
    expect(
      cls.upsertPlatformRecord(
        makeRecord({
          projectId: 'proj_guarded',
          workspaceDigest: digest,
          classification: 'restricted',
          basis: 'company_host',
          generation: 15,
          attestedAt: null
        })
      )
    ).toBe(true)
    expect(cls.classGen).toBe(15)
    expect(cls.personalScope(liveProjects)).toEqual([])
    onChanged.mockClear()

    // 1. Delayed full snapshot at gen 12 must be rejected.
    expect(
      cls.setPlatformClassifications(
        [makeRecord({ projectId: 'proj_guarded', workspaceDigest: digest, generation: 12 })],
        12
      )
    ).toBe(false)
    expect(cls.classGen).toBe(15)
    expect(cls.personalScope(liveProjects)).toEqual([])

    // 2. Delayed single-record upsert at gen 12 must be rejected without mutating restriction or classGen.
    expect(
      cls.upsertPlatformRecord(
        makeRecord({ projectId: 'proj_guarded', workspaceDigest: digest, generation: 12 })
      )
    ).toBe(false)
    expect(cls.classGen).toBe(15)
    expect(cls.personalScope(liveProjects)).toEqual([])

    // 3. Same-generation conflicting upsert or snapshot must be rejected.
    expect(
      cls.upsertPlatformRecord(
        makeRecord({ projectId: 'proj_guarded', workspaceDigest: digest, generation: 15 })
      )
    ).toBe(false)
    expect(
      cls.setPlatformClassifications(
        [makeRecord({ projectId: 'proj_guarded', workspaceDigest: digest, generation: 15 })],
        15
      )
    ).toBe(false)
    expect(cls.setPlatformClassifications([], 15)).toBe(false)

    // 4. Higher snapshot generation containing a regressed row generation must also be rejected.
    expect(
      cls.setPlatformClassifications(
        [makeRecord({ projectId: 'proj_guarded', workspaceDigest: digest, generation: 12 })],
        16
      )
    ).toBe(false)
    expect(cls.classGen).toBe(15)
    expect(cls.personalScope(liveProjects)).toEqual([])
    expect(onChanged).not.toHaveBeenCalled()

    // 5. Strictly newer valid record at gen 16 is accepted and advances classGen.
    expect(
      cls.upsertPlatformRecord(
        makeRecord({
          projectId: 'proj_guarded',
          workspaceDigest: digest,
          classification: 'company',
          basis: 'company_claim',
          generation: 16,
          attestedAt: null
        })
      )
    ).toBe(true)
    expect(cls.classGen).toBe(16)
    expect(onChanged).toHaveBeenCalledTimes(1)
  })
})
