import { type MatrixClient, MatrixError, Method } from 'matrix-js-sdk'
import { encodeUnpaddedBase64 } from 'matrix-js-sdk/lib/base64'
import {
  canAcceptVerificationRequest,
  CrossSigningKey,
  type CryptoCallbacks,
  type GeneratedSecretStorageKey,
  type ShowSasCallbacks,
  type UserVerificationStatus,
  VerificationPhase,
  type VerificationRequest,
  VerificationRequestEvent,
  type Verifier,
  VerifierEvent
} from 'matrix-js-sdk/lib/crypto-api'
import { CryptoEvent } from 'matrix-js-sdk/lib/crypto-api/CryptoEvent'
import type { KeyBackupInfo } from 'matrix-js-sdk/lib/crypto-api/keybackup'
import { decodeRecoveryKey } from 'matrix-js-sdk/lib/crypto-api/recovery-key'
import type { SecretStorageKeyDescriptionAesV1 } from 'matrix-js-sdk/lib/secret-storage'

import type {
  MatrixAgentTrustStatus,
  MatrixNativeSecurityCommand,
  MatrixOwnDevice,
  MatrixOwnDevices,
  MatrixOwnerRestore,
  MatrixOwnerStatus,
  MatrixRecoveryCheck,
  MatrixSecurity,
  MatrixSecurityCommand,
  MatrixVerification
} from '../../shared/matrix-security'

import { matrixContinueChangedPeer, matrixPeerIdentityReview } from './peer-identity'
import { loadIdentityForVerification } from './sdk-device-verification'
import { agentRecoverySlot, currentSecretStorage } from './secret-storage'

const APPROVAL_MARKER = 'io.atum.device_approval'
const IDENTITY_IMPORT_RETRY_MS = 10 * 60_000
const SIGNING_SECRETS = ['m.cross_signing.master', 'm.cross_signing.user_signing', 'm.cross_signing.self_signing'] as const
const BACKUP_SECRET = 'm.megolm_backup.v1'
const COMPANION_DEVICE_RE = /^ATUM_COMPANION_[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const PRINTABLE_ID_RE = /^[!-~]{1,255}$/

interface IdentityImport {
  inFlight?: Promise<UserVerificationStatus>
  retryAfter?: number
}

type HandledNativeCommand = Exclude<
  MatrixNativeSecurityCommand,
  {
    kind:
      | 'agentRecoveryGenerate'
      | 'agentIdentityToDeviceSend'
      | 'agentIdentityToDeviceRead'
      | 'ownerRecoveryToDeviceSend'
      | 'ownerRecoveryToDeviceRead'
      | 'ownerRecoveryChannelOpen'
      | 'ownerRecoveryDrops'
  }
>

declare module 'matrix-js-sdk' {
  interface AccountDataEvents {
    'io.atum.device_approval': Record<string, unknown>
  }
}

/** Only operation-scoped key custody. Matrix owns the format, encryption and store. */
export function recoveryKeyCache() {
  let current: { id: string; key: Uint8Array<ArrayBuffer> } | undefined

  const clear = () => { current?.key.fill(0); current = undefined }

  const set = (id: string, key: Uint8Array<ArrayBuffer>) => { clear(); current = { id, key: new Uint8Array(key) } }

  const callbacks: CryptoCallbacks = {
    getSecretStorageKey: async ({ keys }) =>
      current && keys[current.id] ? [current.id, new Uint8Array(current.key)] : null,
    cacheSecretStorageKey: (id, _info, key) => set(id, key)
  }

  return { callbacks, set, clear }
}

/** The protocol's closed cancel code and, between two people, which side ended it. */
export function verificationCancellation(
  request: Pick<VerificationRequest, 'cancellationCode' | 'cancellingUserId' | 'otherUserId'>,
  me: string | null
): Pick<MatrixVerification, 'cancelCode' | 'cancelledBy'> {
  const { cancellationCode: code, cancellingUserId: by, otherUserId } = request

  return {
    ...(typeof code === 'string' && /^[A-Za-z0-9._-]{1,64}$/.test(code) ? { cancelCode: code } : {}),
    ...(by && me && otherUserId !== me ? { cancelledBy: by === me ? ('self' as const) : ('peer' as const) } : {})
  }
}

async function withDecodedKey<T>(
  encoded: string,
  fn: (raw: Uint8Array<ArrayBuffer>) => Promise<T>,
  invalidCode?: string
): Promise<T> {
  let raw: Uint8Array<ArrayBuffer>

  try { raw = decodeRecoveryKey(encoded) }
  catch (err) { throw invalidCode ? new Error(invalidCode) : err }

  try { return await fn(raw) }
  finally { raw.fill(0) }
}

/** A presentation adapter around native `matrix-js-sdk` `CryptoApi` verification, signing, and key backup. */
export function matrixSecurity(client: MatrixClient, cache: ReturnType<typeof recoveryKeyCache>, changed: () => void) {
  const crypto = client.getCrypto()!
  let freshStorage: ReturnType<typeof currentSecretStorage> | undefined
  const storageNow = () => (freshStorage ??= currentSecretStorage(client, cache))
  const state: MatrixSecurity = { recovery: 'idle' }
  let live = true

  let active:
    | {
        id: string
        request: VerificationRequest
        detach: () => void
        sas?: ShowSasCallbacks
        deviceId?: string
        native?: boolean
        quietAgent?: boolean
        accepting?: boolean
      }
    | undefined

  let readerPeer: { deviceId: string; expiresAt: number; timer: ReturnType<typeof setTimeout> } | undefined
  let staged: { id: string; key: GeneratedSecretStorageKey; timer: ReturnType<typeof setTimeout> } | undefined
  let working = false
  let recoveryWork: Promise<void> | undefined
  let preparing = false
  let preparation = 0
  let requesting = false

  const identityImports = new Map<string, IdentityImport>()

  const notify = () => { if (live) { changed() } }

  const requireLive = () => { if (!live) { throw new Error('matrix_security_stopped') } }

  function discard() {
    preparation++

    if (staged) { clearTimeout(staged.timer); staged.key.privateKey.fill(0); staged = undefined }
  }

  function importIdentity(userId: string): Promise<UserVerificationStatus> | undefined {
    const existing = identityImports.get(userId)

    if (existing?.inFlight) { return existing.inFlight }
    else if (existing?.retryAfter !== undefined && Date.now() < existing.retryAfter) { return undefined }

    const entry: IdentityImport = {}

    const shared = (async (): Promise<UserVerificationStatus> => {
      await loadIdentityForVerification(crypto, userId)
      const imported = await crypto.getUserVerificationStatus(userId)

      if (imported.known === true) { identityImports.delete(userId) }
      else { entry.retryAfter = Date.now() + IDENTITY_IMPORT_RETRY_MS }

      entry.inFlight = undefined

      return imported
    })().catch(error => {
      if (identityImports.get(userId) === entry) { identityImports.delete(userId) }
      throw error
    })

    entry.inFlight = shared
    identityImports.set(userId, entry)

    return shared
  }

  function readerCurrent(value: NonNullable<typeof active>) {
    return (
      live && active === value && value.native && Boolean(readerPeer) && readerPeer!.expiresAt > Date.now() &&
      value.request.isSelfVerification && value.request.otherUserId === client.getUserId() &&
      value.request.otherDeviceId === readerPeer!.deviceId
    )
  }

  function clearReaderPeer() {
    clearTimeout(readerPeer?.timer)
    readerPeer = undefined

    if (active?.native && active.request.pending) { void active.request.cancel().catch(() => {}) }
  }

  function watch(request: VerificationRequest, quietAgent = false) {
    if (!live || !request.pending) { void request.cancel().catch(() => {});

 return }

    if (active?.request.pending && active.request !== request) {
      const ownerDeviceRequest = !request.initiatedByMe && request.isSelfVerification && request.otherUserId === client.getUserId()
      const quietAgentRequest = active.quietAgent === true && active.request.initiatedByMe && !active.request.isSelfVerification

      if (ownerDeviceRequest && quietAgentRequest) {
        const previous = active

        previous.detach()
        active = undefined
        void previous.request.cancel().catch(() => {})
      } else { void request.cancel().catch(() => {});

 return }
    }

    if (active?.request === request) { active.quietAgent ||= quietAgent;

 return }

    active?.detach()
    const id = globalThis.crypto.randomUUID()
    let verifier: Verifier | undefined

    const show = (sas: ShowSasCallbacks) => {
      if (live && active?.id === id) { active.sas = sas; update() }
    }

    const update = () => {
      if (!live || active?.id !== id) { return }
      const phase = request.phase

      if (request.verifier && request.verifier !== verifier) {
        verifier?.off(VerifierEvent.ShowSas, show)
        verifier = request.verifier
        verifier.on(VerifierEvent.ShowSas, show)
        active.sas = verifier.getShowSasCallbacks() ?? undefined
        void verifier.verify().catch(() => {}).finally(update)
      }

      const terminal = phase === VerificationPhase.Done || phase === VerificationPhase.Cancelled

      if (terminal) { active.sas = undefined }

      if (active.native) {
        if (state.verification?.id === id) { delete state.verification }

        if (!terminal && !readerCurrent(active)) { void request.cancel().catch(() => {}) }
        else if (!terminal && canAcceptVerificationRequest(request) && !active.accepting) {
          const current = active

          current.accepting = true
          void request.accept().catch(() => request.cancel().catch(() => {})).finally(() => { current.accepting = false })
        }

        return
      }

      if (request.otherDeviceId) { active.deviceId = request.otherDeviceId }

      const phaseState =
        phase === VerificationPhase.Done ? 'done'
          : phase === VerificationPhase.Cancelled ? 'cancelled'
            : active.sas ? 'compare'
              : phase === VerificationPhase.Started ? 'started'
                : phase === VerificationPhase.Ready ? 'ready' : 'requested'

      state.verification = {
        id,
        userId: request.otherUserId,
        deviceId: request.otherDeviceId ?? active.deviceId ?? '',
        ...(request.transactionId ? { flowId: request.transactionId } : {}),
        incoming: !request.initiatedByMe,
        state: phaseState,
        ...(active.sas ? { decimals: active.sas.sas.decimal, emoji: active.sas.sas.emoji } : {}),
        ...(phase === VerificationPhase.Cancelled ? verificationCancellation(request, client.getUserId()) : {})
      }
      notify()
    }

    active = {
      id,
      request,
      quietAgent,
      native: Boolean(readerPeer) && readerPeer!.expiresAt > Date.now() && request.isSelfVerification &&
        request.otherUserId === client.getUserId() && request.otherDeviceId === readerPeer!.deviceId,
      detach: () => { request.off(VerificationRequestEvent.Change, update); verifier?.off(VerifierEvent.ShowSas, show) }
    }
    request.on(VerificationRequestEvent.Change, update)
    update()
  }

  const received = (request: VerificationRequest) => watch(request)

  const identityChanged = (userId: string, trust: { isCrossSigningVerified(): boolean; wasCrossSigningVerified(): boolean }) => {
    if (userId === client.getUserId() && trust?.wasCrossSigningVerified() && !trust.isCrossSigningVerified()) {
      state.identityChanges = (state.identityChanges ?? 0) + 1
      notify()
    }
  }

  const devicesChanged = (users: string[]) => {
    const me = client.getUserId()

    if (me && users.includes(me)) { state.ownDevicesChanges = (state.ownDevicesChanges ?? 0) + 1; notify() }
  }

  client.on(CryptoEvent.VerificationRequestReceived, received)
  client.on(CryptoEvent.UserTrustStatusChanged, identityChanged)
  client.on(CryptoEvent.DevicesUpdated, devicesChanged)

  async function serverBackup(): Promise<KeyBackupInfo | undefined> {
    try {
      const info = await client.http.authedRequest<KeyBackupInfo>(Method.Get, '/room_keys/version', undefined, undefined, {
        prefix: '/_matrix/client/v3'
      })

      if (typeof info?.version !== 'string' || !info.version) { throw new Error('matrix_recovery_exists') }

      return info
    } catch (error) {
      if (error instanceof MatrixError && error.httpStatus === 404 && error.errcode === 'M_NOT_FOUND') { return }
      throw error
    }
  }

  const requireNoBackup = async () => { if (await serverBackup()) { throw new Error('matrix_recovery_exists') } }

  async function safeToCreate(fresh = false) {
    await crypto.getUserDeviceInfo([client.getUserId()!], true)
    const signing = await crypto.getCrossSigningStatus()

    if ((await (fresh ? storageNow() : client.secretStorage).getDefaultKeyId()) ||
        (signing.publicKeysOnDevice && !Object.values(signing.privateKeysCachedLocally).every(Boolean))) {
      throw new Error('matrix_recovery_exists')
    }

    await requireNoBackup()
    requireLive()
  }

  function run(work: () => Promise<number | undefined>, propagate = false) {
    if (working || preparing) { throw new Error('matrix_recovery_pending') }
    working = true
    state.recovery = 'working'
    delete state.restored
    notify()

    const pending = work()
      .then(
        restored => { if (live) { state.recovery = 'ready'; state.restored = restored } },
        error => { if (live) { state.recovery = 'failed' };

 if (propagate) { throw error } }
      )
      .finally(() => { cache.clear(); working = false; notify() })

    recoveryWork = pending

    return pending
  }

  async function exclusive<T>(work: () => Promise<T>): Promise<T> {
    requireLive()

    if (working || preparing) { throw new Error('matrix_recovery_pending') }
    preparing = true

    try { return await work() }
    finally { cache.clear(); preparing = false }
  }

  async function withRequesting<T>(work: () => Promise<T>, checkRecovery = false): Promise<T> {
    if (requesting || active?.request.pending || (checkRecovery && (preparing || working))) {
      throw new Error('matrix_verification_pending')
    }

    requesting = true

    try { return await work() }
    finally { requesting = false }
  }

  async function unlock(key: Uint8Array<ArrayBuffer>, fresh = false, keyId?: string): Promise<string> {
    const storage = fresh ? storageNow() : client.secretStorage
    const info = await storage.getKey(keyId)

    requireLive()
    const desc = info?.[1] as Partial<SecretStorageKeyDescriptionAesV1> | undefined

    if (!info || desc?.algorithm !== 'm.secret_storage.v1.aes-hmac-sha2' ||
        typeof desc.iv !== 'string' || !desc.iv || typeof desc.mac !== 'string' || !desc.mac ||
        !(await storage.checkKey(key, desc as SecretStorageKeyDescriptionAesV1))) {
      throw new Error('matrix_recovery_key_invalid')
    }

    requireLive()
    cache.set(info[0], key)

    return info[0]
  }

  const ownDeviceSigned = async () =>
    Boolean((await crypto.getDeviceVerificationStatus(client.getUserId()!, client.getDeviceId()!))?.crossSigningVerified)

  async function backupReady(): Promise<boolean> {
    if (!(await crypto.getActiveSessionBackupVersion())) { return false }
    const key = await crypto.getSessionBackupPrivateKey()

    key?.fill(0)

    return Boolean(key)
  }

  async function restoreSigning() {
    for (const name of SIGNING_SECRETS) {
      if (!(await client.secretStorage.get(name))) { throw new Error('matrix_recovery_incomplete') }
    }

    await crypto.getUserDeviceInfo([client.getUserId()!], true)
    requireLive()
    await crypto.bootstrapCrossSigning({})
  }

  async function restoreFromRecovery(key: Uint8Array<ArrayBuffer>, requireReady = false) {
    await unlock(key)
    await restoreSigning()
    await crypto.loadSessionBackupPrivateKeyFromSecretStorage()
    await crypto.checkKeyBackupAndEnable()
    requireLive()

    if (requireReady && (!(await crypto.isSecretStorageReady()) || !(await crypto.getActiveSessionBackupVersion()))) {
      throw new Error('matrix_recovery_incomplete')
    }
  }

  async function requireEmptyAgentStorage() {
    if (!client.isInitialSyncComplete()) { throw new Error('matrix_recovery_incomplete') }

    if (storage() !== 'absent' || (await storageNow().getDefaultKeyId()) !== null) { throw new Error('matrix_recovery_exists') }
    const names = [...SIGNING_SECRETS, BACKUP_SECRET] as const
    await Promise.all(names.map(async name => {
      if ((await storageNow().get(name)) !== undefined) { throw new Error('matrix_recovery_exists') }
    }))
    await requireNoBackup()
  }

  async function bootstrapFreshRecovery(key: GeneratedSecretStorageKey, agent: boolean) {
    await safeToCreate(agent)
    // Rust can keep all three keys after a rejected first upload. The SDK then
    // skips publishing on retry. Only resume an identity the server also knows.
    const resume = agent && (await signingPublished())

    if (agent) { await requireEmptyAgentStorage() }
    requireLive()

    if (!resume) {
      await crypto.bootstrapCrossSigning({ authUploadDeviceSigningKeys: req => req({}) })

      if (agent && !(await signingPublished())) { throw new Error('matrix_recovery_incomplete') }
    } else if (!(await ownDeviceSigned())) {
      // An interruption between the key and signature uploads leaves this
      // device unsigned. Only sign our own device with the matching identity.
      requireLive()
      await crypto.crossSignDevice(client.getDeviceId()!)
    }

    if (agent) {
      // Sync delivers the signature after the upload returns.
      for (let attempt = 0; !(await ownDeviceSigned()); attempt++) {
        requireLive()

        if (attempt >= 20) { throw new Error('matrix_recovery_incomplete') }
        await new Promise(resolve => setTimeout(resolve, 100))
      }

      await requireEmptyAgentStorage()
    } else { await requireNoBackup() }

    requireLive()
    await crypto.bootstrapSecretStorage({ createSecretStorageKey: async () => key, setupNewKeyBackup: true })
    requireLive()

    if (!(await crypto.isSecretStorageReady()) || !(await crypto.getActiveSessionBackupVersion())) {
      throw new Error('matrix_recovery_incomplete')
    }
  }

  async function signingPublished(): Promise<boolean> {
    const me = client.getUserId()!

    await crypto.getUserDeviceInfo([me], true)
    const status = await crypto.getCrossSigningStatus()
    const remote = await client.downloadKeysForUsers([me])

    if (!remote.device_keys?.[me]?.[client.getDeviceId()!] || Object.keys(remote.failures ?? {}).length) {
      throw new Error('matrix_recovery_incomplete')
    }

    const pairs = [
      [CrossSigningKey.Master, remote.master_keys?.[me]],
      [CrossSigningKey.SelfSigning, remote.self_signing_keys?.[me]],
      [CrossSigningKey.UserSigning, remote.user_signing_keys?.[me]]
    ] as const

    if (pairs.every(([, v]) => v === undefined)) {
      if (status.publicKeysOnDevice || Object.values(status.privateKeysCachedLocally).some(Boolean)) {
        throw new Error('matrix_recovery_incomplete')
      }

      return false
    }

    for (const [type, value] of pairs) {
      const local = await crypto.getCrossSigningKeyId(type)

      if (!local || value?.user_id !== me || value.keys?.[`ed25519:${local}`] !== local) {
        throw new Error('matrix_recovery_exists')
      }
    }

    return true
  }

  async function confirmOwnerRecovery(id: string, key: Uint8Array<ArrayBuffer>, expectedVersion?: string) {
    const storage = currentSecretStorage(client, cache, id)
    const confirmed = await serverBackup()

    if (!confirmed || (expectedVersion && confirmed.version !== expectedVersion) ||
        confirmed.version !== (await crypto.getActiveSessionBackupVersion()) ||
        !(await crypto.isSecretStorageReady()) || !(await ownDeviceSigned())) {
      throw new Error('matrix_recovery_incomplete')
    }

    const trust = await crypto.isKeyBackupTrusted(confirmed)
    const secret = await storage.get(BACKUP_SECRET)
    const local = await crypto.getSessionBackupPrivateKey()

    try {
      if (!trust.trusted || !trust.matchesDecryptionKey || !local || secret !== encodeUnpaddedBase64(local)) {
        throw new Error('matrix_recovery_incomplete')
      }
    } finally { local?.fill(0) }

    for (const name of SIGNING_SECRETS) {
      if (!(await storage.get(name))) { throw new Error('matrix_recovery_incomplete') }
    }

    if (!(await signingPublished()) || (await unlock(key, true)) !== id) {
      throw new Error('matrix_recovery_incomplete')
    }
  }

  async function setupOwnerRecovery(id: string, key: Uint8Array<ArrayBuffer>) {
    const storage = currentSecretStorage(client, cache, id)

    const requireDefault = async () => {
      if ((await storage.getDefaultKeyId()) !== id || (await client.secretStorage.getDefaultKeyId()) !== id) {
        throw new Error('matrix_recovery_incomplete')
      }

      requireLive()
    }

    if ((await storage.getDefaultKeyId()) === null) {
      await safeToCreate(true)

      if (await client.secretStorage.getDefaultKeyId()) { throw new Error('matrix_recovery_exists') }

      for (const name of [...SIGNING_SECRETS, BACKUP_SECRET] as const) {
        if ((await storage.get(name)) !== undefined) { throw new Error('matrix_recovery_exists') }
      }

      const added = await storage.hasKey(id)

      if (added) { await unlock(key, true, id) }

      if (!(await signingPublished())) {
        if (added || (await storage.getDefaultKeyId()) !== null) { throw new Error('matrix_recovery_exists') }
        await requireNoBackup()
        requireLive()
        await crypto.bootstrapCrossSigning({ authUploadDeviceSigningKeys: req => req({}) })

        if (!(await signingPublished())) { throw new Error('matrix_recovery_incomplete') }
      }

      await requireNoBackup()

      if (!added) {
        if ((await storage.getDefaultKeyId()) !== null || (await storage.hasKey(id))) { throw new Error('matrix_recovery_exists') }
        requireLive()
        await storage.addKey('m.secret_storage.v1.aes-hmac-sha2', { key }, id)
        await unlock(key, true, id)
      }

      if ((await storage.getDefaultKeyId()) !== null) { throw new Error('matrix_recovery_exists') }
      requireLive()
      await storage.setDefaultKeyId(id)
    }

    if ((await unlock(key, true)) !== id || !(await signingPublished())) { throw new Error('matrix_recovery_exists') }

    const hasSecret = async (name: (typeof SIGNING_SECRETS)[number] | typeof BACKUP_SECRET) => {
      const value = await storage.get(name)

      if (value === '') { throw new Error('matrix_recovery_incomplete') }

      return value !== undefined
    }

    const exported = (await Promise.all(SIGNING_SECRETS.map(hasSecret))).every(Boolean)
    const saved = await hasSecret(BACKUP_SECRET)
    const backup = await serverBackup()

    if (backup) {
      const trust = await crypto.isKeyBackupTrusted(backup)

      if (!trust.trusted || !trust.matchesDecryptionKey || !exported) { throw new Error('matrix_recovery_exists') }
      await crypto.checkKeyBackupAndEnable()
    } else if (saved) { throw new Error('matrix_recovery_exists') }

    if (!exported || (backup && !saved)) { await requireDefault(); await crypto.bootstrapSecretStorage({}) }

    if (!backup) {
      if (!(await crypto.isSecretStorageReady())) { throw new Error('matrix_recovery_incomplete') }
      await requireDefault(); await requireNoBackup(); requireLive(); await crypto.resetKeyBackup()
    }

    await confirmOwnerRecovery(id, key, backup?.version)
  }

  function storage(): MatrixSecurity['storage'] {
    if (!client.isInitialSyncComplete()) { return undefined }
    const key = client.getAccountData('m.secret_storage.default_key')?.getContent()?.key

    return typeof key === 'string' && key ? 'present' : 'absent'
  }

  function approvalMarker(): MatrixSecurity['approvalMarker'] {
    const c = client.getAccountData(APPROVAL_MARKER)?.getContent() as
      | { deviceId?: unknown; requestedAt?: unknown; expiresAt?: unknown }
      | undefined

    return typeof c?.deviceId === 'string' && PRINTABLE_ID_RE.test(c.deviceId) &&
      typeof c.requestedAt === 'number' && Number.isSafeInteger(c.requestedAt) &&
      typeof c.expiresAt === 'number' && Number.isSafeInteger(c.expiresAt)
      ? { deviceId: c.deviceId, requestedAt: c.requestedAt, expiresAt: c.expiresAt }
      : undefined
  }

  async function startDeviceVerification(userId: string, deviceId: string, quietAgent = false) {
    return withRequesting(async () => {
      if (userId === client.getUserId() && deviceId === client.getDeviceId()) { throw new Error('matrix_verification_self') }
      watch(await crypto.requestDeviceVerification(userId, deviceId), quietAgent)

      return null
    })
  }

  async function nativeCommand(command: HandledNativeCommand): Promise<unknown> {
    requireLive()

    switch (command.kind) {
      case 'agentVerificationStart':
        return startDeviceVerification(command.userId, command.deviceId, true)

      case 'peerIdentityRead':
        return matrixPeerIdentityReview(client, command.roomId, command.userId, () => live)

      case 'peerIdentityContinue':
        if (requesting || active?.request.pending) { throw new Error('matrix_verification_pending') }

        return exclusive(() =>
          matrixContinueChangedPeer(client, command.roomId, command.userId, () => live && !requesting && !active?.request.pending)
        )

      case 'peerIdentityStart':
        return withRequesting(async () => {
          if (!(await matrixPeerIdentityReview(client, command.roomId, command.userId, () => live))) {
            throw new Error('matrix_identity_review_stale')
          }

          requireLive()
          const room = client.getRoom(command.roomId)
          const request = await crypto.requestVerificationDM(command.userId, command.roomId)

          if (!live || client.getRoom(command.roomId) !== room || room?.getMyMembership() !== 'join' ||
              room.getMember(command.userId)?.membership !== 'join' || !room.hasEncryptionStateEvent()) {
            await request.cancel().catch(() => {})
            throw new Error('matrix_identity_review_stale')
          }

          watch(request)

          return null
        }, true)

      case 'securityStatus':
        return structuredClone(state)

      case 'approvalRequest':
        return withRequesting(async () => {
          watch(await crypto.requestOwnUserVerification())

          return state.verification ? structuredClone(state.verification) : null
        })
      case 'ownDevices': {
        const me = client.getUserId()!
        const info = await crypto.getUserDeviceInfo([me], true)
        const listed = new Map(((await client.getDevices().catch(() => null))?.devices ?? []).map(d => [d.device_id, d]))
        const trust = await crypto.getUserVerificationStatus(me)
        const devices: MatrixOwnDevice[] = []

        for (const device of info.get(me)?.values() ?? []) {
          if (device.deviceId === client.getDeviceId()) { continue }
          const status = await crypto.getDeviceVerificationStatus(me, device.deviceId)
          const row = listed.get(device.deviceId)
          const name = (row?.display_name ?? device.displayName)?.trim().slice(0, 120)

          devices.push({
            deviceId: device.deviceId,
            ...(name ? { name } : {}),
            ...(typeof row?.last_seen_ts === 'number' && Number.isFinite(row.last_seen_ts) ? { lastSeenAt: row.last_seen_ts } : {}),
            signedByOwner: Boolean(status?.signedByOwner),
            crossSigningVerified: Boolean(status?.crossSigningVerified),
            ...(status?.localVerified ? { locallyVerified: true as const } : {})
          })
        }

        requireLive()

        return {
          devices,
          identity: trust.isCrossSigningVerified() ? 'verified' : trust.wasCrossSigningVerified() ? 'changed' : 'new'
        } satisfies MatrixOwnDevices
      }

      case 'approvalMarker': {
        const m = command.marker

        if (m !== null && (m?.deviceId !== client.getDeviceId() || !Number.isSafeInteger(m.requestedAt) ||
            !Number.isSafeInteger(m.expiresAt) || m.expiresAt <= m.requestedAt)) {
          throw new Error('matrix_approval_invalid')
        }

        await client.setAccountData(APPROVAL_MARKER, m ?? {})

        return null
      }

      case 'nameOwnDevice': {
        const name = command.name

        if (typeof name !== 'string' || !name.trim() || name.length > 100 || /\p{Cc}/u.test(name)) {
          throw new Error('matrix_device_name_invalid')
        }

        const current = (await client.getDevice(client.getDeviceId()!).catch(() => null))?.display_name?.trim()

        requireLive()

        if (current) { return { named: false } }
        await client.setDeviceDetails(client.getDeviceId()!, { display_name: name })

        return { named: true }
      }

      case 'approveOwnDevice': {
        const request = active?.request
        const me = client.getUserId()

        if (!request || request.phase !== VerificationPhase.Done || request.otherUserId !== me ||
            (request.otherDeviceId ?? active?.deviceId) !== command.deviceId || command.deviceId === client.getDeviceId()) {
          throw new Error('matrix_verification_stale')
        }

        if (!(await crypto.getDeviceVerificationStatus(me!, command.deviceId))?.crossSigningVerified) {
          await crypto.crossSignDevice(command.deviceId)
        }

        return null
      }

      case 'ownerStatus': {
        const me = client.getUserId()!

        await crypto.getUserDeviceInfo([me], true)
        const known = storage()
        const keyId = known === 'present' ? await client.secretStorage.getDefaultKeyId() : null

        const [signing, deviceSigned, backup, { ed25519: ownKey }] = await Promise.all([
          crypto.isCrossSigningReady(), ownDeviceSigned(), backupReady(), crypto.getOwnDeviceKeys()
        ])

        requireLive()

        return {
          ...(known ? { storage: known } : {}),
          ...(typeof keyId === 'string' && keyId ? { keyId } : {}),
          signing,
          deviceSigned,
          backup,
          ...(typeof ownKey === 'string' && ownKey ? { ownKey } : {})
        } satisfies MatrixOwnerStatus
      }

      case 'agentTrustStatus': {
        const { userId, deviceId } = command.peer

        if (typeof userId !== 'string' || !/^@[^:]+:.+$/.test(userId) || typeof deviceId !== 'string' || !deviceId) {
          throw new Error('matrix_agent_identity_invalid')
        }

        let identity = await crypto.getUserVerificationStatus(userId)

        if (identity.known !== true) { identity = (await importIdentity(userId)) ?? identity }
        else { identityImports.delete(userId) }

        const devices = await crypto.getUserDeviceInfo([userId], false)
        const peerKey = devices.get(userId)?.get(deviceId)?.getFingerprint()
        const peerDevice = await crypto.getDeviceVerificationStatus(userId, deviceId)
        const ownKey = (await crypto.getOwnDeviceKeys()).ed25519
        const ownDeviceCrossSigned = await ownDeviceSigned()

        requireLive()

        return {
          ownKey,
          ...(peerKey ? { peerKey } : {}),
          peerIdentityKnown: identity.known === true,
          peerIdentityVerified: identity.isCrossSigningVerified(),
          peerDeviceCrossSigned: Boolean(peerDevice?.crossSigningVerified),
          ownDeviceCrossSigned
        } satisfies MatrixAgentTrustStatus
      }

      case 'recoveryCheck':
        return exclusive(async (): Promise<MatrixRecoveryCheck> => {
          try { return await withDecodedKey(command.key, async raw => ({ valid: true, keyId: await unlock(raw, true) }), 'matrix_recovery_key_invalid') }
          catch (error) {
            if (error instanceof Error && error.message === 'matrix_recovery_key_invalid') { return { valid: false } }
            throw error
          }
        })

      case 'ownerRestore':
        return exclusive(() =>
          withDecodedKey(command.key, async (raw): Promise<MatrixOwnerRestore> => {
            const keyId = await unlock(raw, true)

            if (command.expectedKeyId !== undefined && command.expectedKeyId !== keyId) {
              throw new Error('matrix_recovery_key_invalid')
            }

            const me = client.getUserId()!

            await crypto.getUserDeviceInfo([me], true)
            const cached = (await crypto.getCrossSigningStatus()).privateKeysCachedLocally

            if (!cached.masterKey || !cached.selfSigningKey || !cached.userSigningKey) { await restoreSigning() }
            else if (!(await ownDeviceSigned())) { await crypto.crossSignDevice(client.getDeviceId()!) }

            requireLive()
            let backup = false

            try {
              await crypto.loadSessionBackupPrivateKeyFromSecretStorage()
              await crypto.checkKeyBackupAndEnable()
              backup = await backupReady()
            } catch { backup = false }

            requireLive()
            const signed = await ownDeviceSigned()

            if (command.expectedKeyId !== undefined) {
              if (!signed || !backup) { throw new Error('matrix_recovery_incomplete') }
              await confirmOwnerRecovery(command.expectedKeyId, raw)
            }

            if (backup) { void crypto.restoreKeyBackup().catch(() => {}) }

            return { keyId, signed, backup }
          }, 'matrix_recovery_key_invalid')
        )
      case 'ownerReaderVerificationPrepare': {
        if (!COMPANION_DEVICE_RE.test(command.deviceId) || !Number.isSafeInteger(command.expiresAt) ||
            command.expiresAt <= Date.now() || command.expiresAt > Date.now() + 600_000 ||
            !(await crypto.isCrossSigningReady())) {
          throw new Error('matrix_owner_reader_invalid')
        }

        requireLive()

        if (active?.request.pending && (!active.request.isSelfVerification ||
            active.request.otherUserId !== client.getUserId() || active.request.otherDeviceId !== command.deviceId)) {
          throw new Error('matrix_verification_pending')
        }

        if (readerPeer && readerPeer.deviceId !== command.deviceId) { clearReaderPeer() }
        clearTimeout(readerPeer?.timer)
        readerPeer = {
          deviceId: command.deviceId,
          expiresAt: command.expiresAt,
          timer: setTimeout(clearReaderPeer, Math.max(1, command.expiresAt - Date.now()))
        }

        if (active?.request.pending) {
          active.native = true
          delete state.verification

          if (canAcceptVerificationRequest(active.request)) { await active.request.accept() }
        }

        return null
      }

      case 'ownerReaderVerificationRead':
      case 'ownerReaderVerificationRespond': {
        const current = active

        if (!current || !readerCurrent(current) || command.deviceId !== readerPeer?.deviceId || !current.request.pending) {
          return null
        }

        const flowId = current.request.transactionId
        const decimal = current.sas?.sas.decimal

        if (current.request.phase !== VerificationPhase.Started || current.request.chosenMethod !== 'm.sas.v1' ||
            !flowId || !PRINTABLE_ID_RE.test(flowId) || !Array.isArray(decimal) || decimal.length !== 3 ||
            !decimal.every(n => Number.isSafeInteger(n) && n >= 1000 && n <= 9191)) {
          return null
        }

        if (command.kind === 'ownerReaderVerificationRead') { return { flowId, decimal: [...decimal] } }

        if (command.flowId !== flowId || !Array.isArray(command.decimal) || command.decimal.length !== 3 ||
            !command.decimal.every((n, i) => n === decimal[i])) {
          throw new Error('matrix_owner_reader_stale')
        }

        requireLive()

        if (command.action === 'confirm') { await current.sas!.confirm() }
        else if (command.action === 'mismatch') { current.sas!.mismatch() }
        else { throw new Error('matrix_owner_reader_invalid') }

        requireLive()

        return null
      }

      case 'ownerReaderCrossSignDevice': {
        if (typeof command.deviceId !== 'string' || !COMPANION_DEVICE_RE.test(command.deviceId)) {
          throw new Error('matrix_owner_reader_invalid')
        }

        if (!(await crypto.isCrossSigningReady())) { throw new Error('matrix_owner_reader_cross_signing_unavailable') }
        requireLive()
        const ownerUserId = client.getUserId()

        if (!ownerUserId) { throw new Error('matrix_owner_reader_device_unavailable') }
        await crypto.userHasCrossSigningKeys(ownerUserId, true)
        requireLive()

        if (!(await crypto.getUserDeviceInfo([ownerUserId], false)).get(ownerUserId)?.has(command.deviceId)) {
          throw new Error('matrix_owner_reader_device_unavailable')
        }

        requireLive()
        await crypto.crossSignDevice(command.deviceId)
        requireLive()

        return null
      }

      case 'ownerRecoverySetup': {
        if (!storage()) { throw new Error('matrix_recovery_pending') }

        if (staged?.id === command.id) { discard() }
        await run(() => withDecodedKey(command.key, async raw => { await setupOwnerRecovery(command.id, raw);

 return undefined }), true)
        requireLive()

        return command.id
      }

      case 'ownerRecovery': {
        const key = command.command.kind === 'recoveryRestore'
          ? command.command.key
          : staged?.id === command.command.id ? staged.key.encodedPrivateKey : undefined

        if (!key) { throw new Error('matrix_recovery_stale') }
        await api.command(command.command)
        await recoveryWork
        requireLive()

        if (state.recovery !== 'ready') { throw new Error('matrix_recovery_incomplete') }
        await exclusive(() => withDecodedKey(key, async raw => { await unlock(raw, true) }))

        return key
      }

      case 'agentIdentityStatus':
        return exclusive(async () => {
          await crypto.getUserDeviceInfo([client.getUserId()!], true)
          const recovery = Boolean(await storageNow().getDefaultKeyId())
          const verified = await crypto.getDeviceVerificationStatus(client.getUserId()!, client.getDeviceId()!)

          requireLive()

          return { recovery, ready: recovery && (await crypto.isCrossSigningReady()) && Boolean(verified?.crossSigningVerified) }
        })

      case 'agentRecoveryKey':
        return exclusive(() =>
          withDecodedKey(command.ownerKey, async key => {
            const authoritativeStorage = storageNow()
            const slot = agentRecoverySlot(command.userId)

            if (command.userId === client.getUserId()) { throw new Error('matrix_agent_identity_invalid') }
            await unlock(key, true)

            if (!(await crypto.isCrossSigningReady())) { await restoreSigning() }
            const raw = await authoritativeStorage.get(slot)

            requireLive()
            let stored: { version?: unknown; userId?: unknown; recoveryKey?: unknown } | undefined

            if (raw !== undefined) {
              if (raw.length > 2048) { throw new Error('matrix_agent_recovery_invalid') }
              stored = JSON.parse(raw)

              if (stored?.version !== 1 || stored.userId !== command.userId || typeof stored.recoveryKey !== 'string') {
                throw new Error('matrix_agent_recovery_invalid')
              }

              decodeRecoveryKey(stored.recoveryKey).fill(0)
            }

            if (command.key !== undefined) {
              decodeRecoveryKey(command.key).fill(0)

              if (stored && stored.recoveryKey !== command.key) { throw new Error('matrix_agent_recovery_conflict') }

              if (!stored) {
                requireLive()
                await authoritativeStorage.store(slot, JSON.stringify({ version: 1, userId: command.userId, recoveryKey: command.key }))
                const persisted = await authoritativeStorage.get(slot)

                requireLive()

                if (!persisted || JSON.parse(persisted).recoveryKey !== command.key) {
                  throw new Error('matrix_agent_recovery_incomplete')
                }
              }

              return command.key
            }

            return stored?.recoveryKey ?? null
          })
        )

      case 'agentIdentityCreate':

      case 'agentIdentityRestore':
        return exclusive(() =>
          withDecodedKey(command.key, async key => {
            if (command.kind === 'agentIdentityCreate') {
              discard()
              await bootstrapFreshRecovery({ privateKey: key, encodedPrivateKey: command.key }, true)
            } else {
              await restoreFromRecovery(key, true)

              if (await backupReady()) { void crypto.restoreKeyBackup().catch(() => {}) }
            }

            return null
          })
        )
    }
  }

  const api = {
    snapshot: (): MatrixSecurity => {
      const known = storage()
      const marker = approvalMarker()

      return { ...structuredClone(state), ...(known ? { storage: known } : {}), ...(marker ? { approvalMarker: marker } : {}) }
    },
    nativeCommand,
    async command(command: MatrixSecurityCommand): Promise<unknown> {
      requireLive()

      switch (command.kind) {
        case 'verificationStart':
          return startDeviceVerification(command.userId, command.deviceId)
        case 'verificationRespond': {
          const current = active

          if (!current || current.native || current.id !== command.id || !current.request.pending) {
            throw new Error('matrix_verification_stale')
          }

          const { request } = current

          if (command.action === 'accept') {
            if (request.initiatedByMe || request.phase !== VerificationPhase.Requested) { throw new Error('matrix_verification_phase') }
            await request.accept()
          } else if (command.action === 'start') {
            if (request.phase !== VerificationPhase.Ready) { throw new Error('matrix_verification_phase') }
            await request.startVerification('m.sas.v1')
          } else if (command.action === 'confirm' || command.action === 'mismatch') {
            if (!current.sas) { throw new Error('matrix_verification_phase') }

            if (command.action === 'confirm') { await current.sas.confirm() }
            else { current.sas.mismatch() }
          } else { await request.cancel() }

          return null
        }

        case 'recoveryCreateKey': {
          if (working || preparing) { throw new Error('matrix_recovery_pending') }
          discard()
          const generation = preparation

          preparing = true
          let key: GeneratedSecretStorageKey | undefined

          try {
            await safeToCreate()
            key = await crypto.createRecoveryKeyFromPassphrase()
            requireLive()

            if (generation !== preparation) { throw new Error('matrix_recovery_stale') }
            const id = globalThis.crypto.randomUUID()

            staged = { id, key, timer: setTimeout(discard, 120_000) }

            return { id, key: key.encodedPrivateKey }
          } finally {
            preparing = false

            if (key && key !== staged?.key) { key.privateKey.fill(0) }
          }
        }

        case 'recoveryDiscard':
          discard()

          return null
        case 'recoverySetUp': {
          if (!staged || command.id !== staged.id || working) { throw new Error('matrix_recovery_stale') }
          const key = staged.key

          clearTimeout(staged.timer)
          staged = undefined
          run(async () => {
            try { await bootstrapFreshRecovery(key, false);

 return undefined }
            finally { key.privateKey.fill(0) }
          })

          return null
        }

        case 'recoveryRestore': {
          if (working || preparing) { throw new Error('matrix_recovery_pending') }
          discard()
          run(() =>
            withDecodedKey(command.key, async key => {
              await restoreFromRecovery(key)

              return (await crypto.restoreKeyBackup()).imported
            })
          )

          return null
        }
      }
    },
    stop() {
      live = false
      clearReaderPeer()
      discard()
      cache.clear()
      client.off(CryptoEvent.VerificationRequestReceived, received)
      client.off(CryptoEvent.UserTrustStatusChanged, identityChanged)
      client.off(CryptoEvent.DevicesUpdated, devicesChanged)
      active?.detach()

      if (active?.request.pending) { void active.request.cancel().catch(() => {}) }
      active = undefined
    }
  }

  return api
}
