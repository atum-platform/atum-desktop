// @vitest-environment node
import { EventEmitter } from 'node:events'

import { type MatrixClient, MatrixError } from 'matrix-js-sdk'
import { encodeUnpaddedBase64 } from 'matrix-js-sdk/lib/base64'
import { encodeRecoveryKey } from 'matrix-js-sdk/lib/crypto-api/recovery-key'
import { describe, expect, it, vi } from 'vitest'

import { currentSecretStorage } from './secret-storage'
import { matrixSecurity, recoveryKeyCache } from './security'

const me = '@synthetic:test'
const id = 'reserved-key-id'
const key = encodeRecoveryKey(new Uint8Array(32).fill(7))!
const setup = { kind: 'ownerRecoverySetup', id, key } as const
const signing = ['m.cross_signing.master', 'm.cross_signing.user_signing', 'm.cross_signing.self_signing'] as const
const backupSecret = 'm.megolm_backup.v1'
const defaultKey = 'm.secret_storage.default_key'
const backupBytes = new Uint8Array(32).fill(4)

/** In-memory account data, signing and backup. Only the SDK's local secret-storage
 * cryptography is real. Each launch starts with a new adapter and empty key cache. */
function account() {
  const data = new Map<string, unknown>()
  const writes: string[] = []

  const server = {
    signing: false, localSigning: false, backup: false, trusted: true, matches: true, signed: true,
    synced: true, interrupt: -1, offline: false
  }

  const commit = (name: string) => {
    writes.push(name)

    if (writes.length === server.interrupt) {throw new Error('interrupted')}
  }

  const publicKey = (name: string) => ({ [me]: { user_id: me, keys: { [`ed25519:${name}`]: name } } })

  const launch = (device = 'A') => {
    const cache = recoveryKeyCache()

    const client = Object.assign(new EventEmitter(), {
      getUserId: () => me,
      getDeviceId: () => device,
      isInitialSyncComplete: () => server.synced,
      getAccountData: (name: string) => ({ getContent: () => data.get(name) }),
      setAccountData: async (name: string, content: unknown) => {
        data.set(name, content)
        commit(name)
      },
      downloadKeysForUsers: async () => ({
        device_keys: { [me]: { [device]: {} } }, failures: {},
        ...(server.signing ? {
          master_keys: publicKey('master_key'), self_signing_keys: publicKey('self_signing_key'),
          user_signing_keys: publicKey('user_signing_key')
        } : {})
      }),
      http: {
        authedRequest: async (_method: string, path: string) => {
          if (path === '/room_keys/version') {
            if (server.offline) {throw new Error('offline')}

            if (server.backup) {return { version: '1' }}
          } else {
            const name = path.split('/account_data/')[1]

            if (data.has(name)) {return data.get(name)}
          }

          throw new MatrixError({ errcode: 'M_NOT_FOUND', error: 'absent' }, 404)
        }
      }
    }) as unknown as MatrixClient

    const storage = currentSecretStorage(client, cache)

    const crypto = {
      getUserDeviceInfo: async () => new Map(),
      getDeviceVerificationStatus: async () => ({ crossSigningVerified: server.signed }),
      getCrossSigningStatus: async () => ({
        publicKeysOnDevice: server.localSigning,
        privateKeysCachedLocally: { masterKey: server.localSigning, selfSigningKey: server.localSigning, userSigningKey: server.localSigning }
      }),
      getCrossSigningKeyId: async (type: string) => server.localSigning ? type : null,
      bootstrapCrossSigning: async () => {
        server.localSigning = server.signing = true
        commit('signing')
      },
      bootstrapSecretStorage: async (options: unknown) => {
        expect(options).toEqual({})

        if (!server.backup) {
          for (const name of signing) {await storage.store(name, 'synthetic')}
        } else {
          await storage.store(backupSecret, encodeUnpaddedBase64(backupBytes))
        }
      },
      isKeyBackupTrusted: async () => ({ trusted: server.trusted, matchesDecryptionKey: server.matches }),
      checkKeyBackupAndEnable: async () => {},
      loadSessionBackupPrivateKeyFromSecretStorage: async () => {},
      restoreKeyBackup: async () => ({ imported: 0 }),
      resetKeyBackup: async () => {
        expect(server.backup).toBe(false)
        server.backup = true
        commit('backup')
        await storage.store(backupSecret, encodeUnpaddedBase64(backupBytes))
      },
      getActiveSessionBackupVersion: async () => server.backup ? '1' : null,
      getSessionBackupPrivateKey: async () => backupBytes.slice(),
      isSecretStorageReady: async () => signing.every(name => data.has(name)) && (!server.backup || data.has(backupSecret))
    }

    Object.assign(client, { secretStorage: storage, getCrypto: () => crypto })
    const security = matrixSecurity(client, cache, vi.fn())

    return { security, crypto, attempt: () => security.nativeCommand(setup) }
  }

  return { launch, server, data, writes }
}

describe('native first-Mac recovery setup', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('resumes after committed write %i without replacing identity, key or backup', async interrupt => {
    const { launch, server, data, writes } = account()
    server.interrupt = interrupt
    const first = launch()
    await expect(first.attempt()).rejects.toThrow('interrupted')
    expect(first.security.snapshot().recovery).toBe('failed')
    first.security.stop()

    const second = launch()
    await expect(second.attempt()).resolves.toBe(id)
    expect(second.security.snapshot().recovery).toBe('ready')
    expect(JSON.stringify(second.security.snapshot())).not.toContain(key)
    expect(JSON.stringify([...data])).not.toContain(key)
    expect(data.get(defaultKey)).toEqual({ key: id })

    for (const name of ['signing', `m.secret_storage.key.${id}`, defaultKey, 'backup']) {
      expect(writes.filter(write => write === name)).toHaveLength(1)
    }

    second.security.stop()
    const before = writes.length
    await expect(launch().attempt()).resolves.toBe(id)
    expect(writes).toHaveLength(before)
  })

  it('a new sign-in can only restore a completed, matching and trusted pending setup', async () => {
    const { launch, server, writes } = account()
    const original = launch()
    await original.attempt()
    original.security.stop()
    const before = writes.length
    const restore = (expectedKeyId: string) => launch('B').security.nativeCommand({ kind: 'ownerRestore', key, expectedKeyId })

    await expect(restore('wrong')).rejects.toThrow('matrix_recovery_key_invalid')
    server.trusted = false
    await expect(restore(id)).rejects.toThrow('matrix_recovery_incomplete')
    server.trusted = true
    await expect(restore(id)).resolves.toEqual({ keyId: id, signed: true, backup: true })
    expect(writes).toHaveLength(before)
  })

  it('does not start from unknown, foreign signing, detached secrets, offline or pre-existing backup state', async () => {
    for (const initial of [{ synced: false }, { signing: true }, { localSigning: true }, { offline: true }, { backup: true }, {}]) {
      const { launch, server, writes, data } = account()
      Object.assign(server, initial)

      if (!Object.keys(initial).length) {data.set(signing[0], { encrypted: { foreign: {} } })}
      await expect(launch().attempt()).rejects.toThrow()
      expect(writes).toEqual([])
    }
  })

  it('refuses foreign defaults, invalid checks, mismatched backup, unsigned devices and missing identity', async () => {
    const { launch, server, data, writes } = account()
    await launch().attempt()
    const before = writes.length

    for (const field of ['trusted', 'matches', 'signed', 'localSigning'] as const) {
      server[field] = false
      await expect(launch().attempt()).rejects.toThrow()
      server[field] = true
    }

    data.set(defaultKey, { key: 'foreign' })
    await expect(launch().attempt()).rejects.toThrow('matrix_recovery_exists')
    data.set(defaultKey, { key: id })
    const wrong = encodeRecoveryKey(new Uint8Array(32).fill(8))!
    await expect(launch().security.nativeCommand({ ...setup, key: wrong })).rejects.toThrow('matrix_recovery_key_invalid')
    data.set(`m.secret_storage.key.${id}`, { algorithm: 'm.secret_storage.v1.aes-hmac-sha2' })
    await expect(launch().attempt()).rejects.toThrow('matrix_recovery_key_invalid')
    expect(writes).toHaveLength(before)
  })

  it('never re-exports over a second recipient or guesses that a malformed default means first Mac', async () => {
    const { launch, server, data, writes } = account()
    data.set(defaultKey, { broken: true })
    await expect(launch().attempt()).rejects.toThrow('matrix_recovery_exists')
    expect(writes).toEqual([])
    data.delete(defaultKey)
    server.interrupt = 4
    await expect(launch().attempt()).rejects.toThrow('interrupted')
    const secret = data.get(signing[0]) as { encrypted: Record<string, unknown> }
    secret.encrypted.other = {}
    await expect(launch().attempt()).rejects.toThrow('matrix_recovery_exists')
    expect(writes).toHaveLength(4)
  })

  it('rechecks after signing, including teardown and a backup appearing while signing', async () => {
    for (const stop of [true, false]) {
      const { launch, server, writes } = account()
      const f = launch()
      const sign = f.crypto.bootstrapCrossSigning

      f.crypto.bootstrapCrossSigning = async () => {
        await sign()

        if (stop) {f.security.stop()} else {server.backup = true}
      }

      await expect(f.attempt()).rejects.toThrow()
      expect(writes).toEqual(['signing'])
    }
  })

  it('stops before publishing if another Mac claims the default during signing discovery', async () => {
    const { launch, data, writes } = account()
    const f = launch()
    const status = f.crypto.getCrossSigningStatus

    f.crypto.getCrossSigningStatus = async () => {
      data.set(defaultKey, { key: 'foreign' })

      return status()
    }

    await expect(f.attempt()).rejects.toThrow('matrix_recovery_exists')
    expect(writes).toEqual([])
    expect(data.get(defaultKey)).toEqual({ key: 'foreign' })
  })
})

describe('agent signing before recovery storage', () => {
  const create = { kind: 'agentIdentityCreate', key } as const

  it('refuses local-only or remote-only signing without replacing either identity', async () => {
    for (const local of [true, false]) {
      const { launch, server, writes } = account()
      server.localSigning = local
      server.signing = !local
      const { security } = launch()

      await expect(security.nativeCommand(create)).rejects.toThrow(local ? 'matrix_recovery_incomplete' : 'matrix_recovery_exists')
      expect(writes).toEqual([])
      security.stop()
    }
  })

  it('keeps existing secrets intact and requires a synced, reachable server', async () => {
    for (const state of ['unsynced', 'unreachable', 'backup', 'secret']) {
      const { launch, server, data, writes } = account()
      server.synced = state !== 'unsynced'
      server.offline = state === 'unreachable'
      server.backup = state === 'backup'

      if (state === 'secret') {data.set(signing[0], { encrypted: { foreign: {} } })}
      const { security } = launch()

      await expect(security.nativeCommand(create)).rejects.toThrow()
      expect(writes).toEqual([])
      security.stop()
    }
  })

  it('requires server confirmation after upload and refuses a concurrent recovery setup', async () => {
    for (const observed of ['missing', 'backup', 'default'] as const) {
      const { launch, server, data, writes } = account()
      const { security, crypto } = launch()
      const upload = crypto.bootstrapCrossSigning

      crypto.bootstrapCrossSigning = async () => {
        await upload()

        if (observed === 'missing') {server.signing = false}

        if (observed === 'backup') {server.backup = true}

        if (observed === 'default') {data.set(defaultKey, { key: 'other' })}
      }

      const storage = vi.spyOn(crypto, 'bootstrapSecretStorage')
      await expect(security.nativeCommand(create)).rejects.toThrow(observed === 'missing' ? 'matrix_recovery_incomplete' : 'matrix_recovery_exists')
      expect(storage).not.toHaveBeenCalled()
      expect(writes).toEqual(['signing'])
      security.stop()
    }
  })
})
