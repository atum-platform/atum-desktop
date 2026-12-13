import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it, vi } from 'vitest'

import { createKeychainSecretStore } from '../sidecar/secret-store'
import { memorySecretStore } from '../sidecar/t3-mcp-session'

import { type WorkPhoneGrantBinding, WorkPhoneGrantStore } from './grant-store'

const OWNER_A = '22222222-2222-4222-8222-2222222222aa'
const OWNER_B = '22222222-2222-4222-8222-2222222222bb'
const DEVICE_A = '11111111-1111-4111-8111-1111111111aa'
const PHONE_1 = '44444444-4444-4444-8444-4444444444aa'
const PHONE_2 = '44444444-4444-4444-8444-4444444444bb'
const ENV_KID_1 = 'PeBGmD1aP_QTAfDAPOEObvdoGQxOh9DgwltX7epmuR4'
const ENV_KID_2 = 'nC1_C2mLE4kKGK03OxTBx0cNdLUJtkctNLhx-IIa7R0'

const PHONE_ID_SPKI =
  'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEdJATs1NYc29EwRgZEA_qD2Z4c0XdNeoqDIn_WVOk_DCctLan4HKgMjNff6QNvdPM7Yzgs1S5m1itznHwPF4yJA'

const PHONE_AP_SPKI =
  'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEPZp5koan_0K5l48vcTHOP-0pi31uBft3BNCiDOOp9hXpXsos-m7rD4A1hMEaGtJMqNtABRb-qOKVdmkGBboFdA'

const PHONE_ALT_SPKI =
  'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEjRAtQjXjV8Y99_fShAOigWwciLf87aeIHqXNC1DY-Rs2rD-xj3z6yigAhep2gVT-n3vLQmnpTLt_XNmhRS8oEg'

function baseBinding(overrides: Partial<WorkPhoneGrantBinding> = {}): WorkPhoneGrantBinding {
  return {
    owner: OWNER_A,
    accountKey: 'acct-a',
    deviceServiceId: DEVICE_A,
    enrollmentEpoch: 3,
    environmentKeyId: ENV_KID_1,
    ...overrides
  }
}

describe('§7.2 sealed per-account WorkPhoneGrantStore', () => {
  it('seals grant rows inside the Work secret store, enforces read-required and closed purposes, and persists across reload', () => {
    const dir = mkdtempSync(join(tmpdir(), 'work-phone-grants-'))

    try {
      const safeStorage = {
        isEncryptionAvailable: () => true,
        encryptString: (plain: string) => Buffer.from(`sealed:${plain}`, 'utf8'),
        decryptString: (cipher: Buffer) => cipher.toString('utf8').replace(/^sealed:/u, '')
      }

      const secretStore = createKeychainSecretStore({ account: { root: dir }, safeStorage })
      const now = () => 1_797_140_000_000
      const grants = new WorkPhoneGrantStore({ store: secretStore, binding: baseBinding(), now })

      // Refuses granting reply/decide without read.
      expect(() =>
        grants.setPhoneGrants({
          phoneId: PHONE_1,
          phoneEpoch: 1,
          identityKey: PHONE_ID_SPKI,
          approvalKey: PHONE_AP_SPKI,
          purposes: ['reply']
        })
      ).toThrow('read_purpose_required')

      // Refuses identical identity and approval keys.
      expect(() =>
        grants.setPhoneGrants({
          phoneId: PHONE_1,
          phoneEpoch: 1,
          identityKey: PHONE_ID_SPKI,
          approvalKey: PHONE_ID_SPKI,
          purposes: ['read']
        })
      ).toThrow('invalid_phone_grant_input')

      // Refuses unknown purpose strings.
      expect(() =>
        grants.setPhoneGrants({
          phoneId: PHONE_1,
          phoneEpoch: 1,
          identityKey: PHONE_ID_SPKI,
          approvalKey: PHONE_AP_SPKI,
          purposes: ['read', 'admin' as never]
        })
      ).toThrow('invalid_phone_grant_purpose')

      const rows = grants.setPhoneGrants({
        phoneId: PHONE_1,
        phoneEpoch: 1,
        identityKey: PHONE_ID_SPKI,
        approvalKey: PHONE_AP_SPKI,
        purposes: ['decide', 'read']
      })

      expect(rows.map(r => r.purpose)).toEqual(['read', 'decide'])
      expect(grants.generation).toBe(1)
      expect(grants.grantedActions(PHONE_1, 1)).toEqual({ reply: false, decide: true })
      expect(grants.statementGrants()).toEqual([
        { phoneId: PHONE_1, phoneEpoch: 1, purpose: 'read', generation: 1 },
        { phoneId: PHONE_1, phoneEpoch: 1, purpose: 'decide', generation: 1 }
      ])

      // Reload from the sealed store verifies persistence and exact row fields.
      const reloaded = new WorkPhoneGrantStore({ store: secretStore, binding: baseBinding(), now })
      expect(reloaded.generation).toBe(1)
      expect(reloaded.list()).toHaveLength(2)
      const readRow = reloaded.findGrant(PHONE_1, 1, 'read')
      expect(readRow).toMatchObject({
        owner: OWNER_A,
        accountKey: 'acct-a',
        deviceServiceId: DEVICE_A,
        enrollmentEpoch: 3,
        environmentKeyId: ENV_KID_1,
        phoneId: PHONE_1,
        phoneEpoch: 1,
        identityKey: PHONE_ID_SPKI,
        approvalKey: PHONE_AP_SPKI,
        purpose: 'read',
        generation: 1,
        createdAt: 1_797_140_000_000
      })
      expect(reloaded.identityKeyId(readRow!)).toBe('scLgfb2QRcs5x75BckAor8ZFx5T4nq7gpmuY5zF3Btc')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('deletes all grant rows on any change to account, owner, enrollmentEpoch, or environmentKeyId', () => {
    const cases: Array<{ label: string; next: WorkPhoneGrantBinding }> = [
      { label: 'account change', next: baseBinding({ accountKey: 'acct-b' }) },
      { label: 'owner change', next: baseBinding({ owner: OWNER_B }) },
      { label: 'enrollment epoch change', next: baseBinding({ enrollmentEpoch: 4 }) },
      { label: 'environment key change', next: baseBinding({ environmentKeyId: ENV_KID_2 }) }
    ]

    for (const testCase of cases) {
      const store = memorySecretStore()
      const onChanged = vi.fn()
      const grants = new WorkPhoneGrantStore({ store, binding: baseBinding(), onChanged })

      grants.setPhoneGrants({
        phoneId: PHONE_1,
        phoneEpoch: 1,
        identityKey: PHONE_ID_SPKI,
        approvalKey: PHONE_AP_SPKI,
        purposes: ['read', 'reply', 'decide']
      })
      expect(grants.list()).toHaveLength(3)

      // Live reconciliation wipes all rows immediately and advances generation.
      expect(grants.reconcileBinding(testCase.next), testCase.label).toBe(true)
      expect(grants.list(), testCase.label).toEqual([])
      expect(grants.generation, testCase.label).toBe(2)

      // Reloading under a mismatched binding also wipes persisted rows.
      const store2 = memorySecretStore()
      const initial = new WorkPhoneGrantStore({ store: store2, binding: baseBinding() })
      initial.setPhoneGrants({
        phoneId: PHONE_1,
        phoneEpoch: 1,
        identityKey: PHONE_ID_SPKI,
        approvalKey: PHONE_AP_SPKI,
        purposes: ['read']
      })

      const reopened = new WorkPhoneGrantStore({ store: store2, binding: testCase.next })
      expect(reopened.list(), `${testCase.label} on reload`).toEqual([])
      expect(reopened.generation, `${testCase.label} generation`).toBe(2)
    }
  })

  it('deletes rows when a phone is removed, revoked, absent from directory, or rotates phoneEpoch', () => {
    const store = memorySecretStore()
    const grants = new WorkPhoneGrantStore({ store, binding: baseBinding() })

    grants.setPhoneGrants({
      phoneId: PHONE_1,
      phoneEpoch: 1,
      identityKey: PHONE_ID_SPKI,
      approvalKey: PHONE_AP_SPKI,
      purposes: ['read', 'reply']
    })
    grants.setPhoneGrants({
      phoneId: PHONE_2,
      phoneEpoch: 1,
      identityKey: PHONE_ALT_SPKI,
      approvalKey: PHONE_AP_SPKI,
      purposes: ['read']
    })
    expect(grants.list()).toHaveLength(3)

    // Directory reconciliation drops PHONE_1 (phoneEpoch changed 1 -> 2) and PHONE_2 (revoked).
    const removed = grants.reconcileDirectory([
      {
        phoneId: PHONE_1,
        epoch: 2,
        state: 'active',
        identityKey: PHONE_ID_SPKI,
        approvalKey: PHONE_AP_SPKI
      },
      {
        phoneId: PHONE_2,
        epoch: 1,
        state: 'revoked',
        identityKey: PHONE_ALT_SPKI,
        approvalKey: PHONE_AP_SPKI
      }
    ])

    expect(removed).toEqual([PHONE_1, PHONE_2])
    expect(grants.list()).toEqual([])
    expect(grants.generation).toBe(3)

    // Re-grant PHONE_1 at epoch 2, then removePhone raises generation.
    grants.setPhoneGrants({
      phoneId: PHONE_1,
      phoneEpoch: 2,
      identityKey: PHONE_ID_SPKI,
      approvalKey: PHONE_AP_SPKI,
      purposes: ['read']
    })
    expect(grants.generation).toBe(4)
    expect(grants.removePhone(PHONE_1)).toBe(true)
    expect(grants.list()).toEqual([])
    expect(grants.generation).toBe(5)

    // Erase deletes underlying sealed store key completely.
    grants.erase()
    expect(store.get('work-phone-grants-v1')).toBeUndefined()
  })
})
