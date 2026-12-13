import type { DeviceSigner } from '../../matrix/device/device-key'
import type { WorkManagedLinkOwner } from '../sidecar/managed-link'
import { withLoopbackTimeout } from '../surface/provider-config'

import type { WorkPhoneStatementGrant } from './grant-store'
import {
  environmentKeyIdFromPem,
  HTTPS_ORIGIN_RE,
  isLowercaseUuid,
  isWorkPhoneEnabled,
  normalizeEnvironmentPublicKeyPem,
  sha256Hex,
  verifyWorkPhoneDeviceSignature,
  verifyWorkPhoneEnvironmentSignature,
  WORK_PHONE_CONTRACT,
  WORK_PHONE_DOOR_PREFIX,
  WORK_PHONE_LIMITS,
  workPhoneSignedBytes
} from './protocol'

const LOOPBACK_ORIGIN_RE = /^http:\/\/127\.0\.0\.1:[1-9][0-9]{0,4}$/u

export interface WorkPhoneHostStatement {
  deviceServiceId: string
  enrollmentEpoch: number
  routeEpoch: number
  owner: string
  environmentId: string
  environmentKeyPem: string
  endpoint: string
  doorContract: typeof WORK_PHONE_CONTRACT
  managed: boolean
  grants: WorkPhoneStatementGrant[]
  classGen: number
  issuedAt: number
  expiresAt: number
}

export interface SignedWorkPhoneHostStatement {
  statement: WorkPhoneHostStatement
  ttlMs: number
  signature: string
  environmentSig: string
  signedBytesSha256: string
  environmentKeyId: string
}

export interface DoorLocalIdentity {
  environmentId: string
  environmentKeyPem: string
  environmentKeyId: string
}

export interface HostStatementBindingSnapshot {
  accountKey: string
  accountGeneration: number
  owner: string
  deviceServiceId: string
  enrollmentEpoch: number
  routeEpoch: number
  /** Active verified Work sidecar child identity. Absent if sidecar is not running or not verified. */
  verifiedChild?: {
    id: string
    origin: string
    connectorToken: string
  }
  enrollmentActive: boolean
  managed: boolean
}

export type HostStatementLifecycleReason =
  | 'sign_out'
  | 'account_switch'
  | 'work_off'
  | 'teardown'
  | 'unlink'
  | 'device_revoke'

export type HostStatementChangeTrigger =
  | 'grants'
  | 'classification'
  | 'endpoint'
  | 'route_epoch'
  | 'environment_key'

export function sameHostStatementBinding(
  a: HostStatementBindingSnapshot | undefined,
  b: HostStatementBindingSnapshot | undefined
): boolean {
  if (!a || !b) {
    return false
  }

  return (
    a.accountKey === b.accountKey &&
    a.accountGeneration === b.accountGeneration &&
    a.owner === b.owner &&
    a.deviceServiceId === b.deviceServiceId &&
    a.enrollmentEpoch === b.enrollmentEpoch &&
    a.routeEpoch === b.routeEpoch &&
    a.enrollmentActive === b.enrollmentActive &&
    a.managed === b.managed &&
    Boolean(a.verifiedChild) &&
    a.verifiedChild?.id === b.verifiedChild?.id &&
    a.verifiedChild?.origin === b.verifiedChild?.origin &&
    a.verifiedChild?.connectorToken === b.verifiedChild?.connectorToken
  )
}

export function isEligibleForHostStatement(
  snapshot: HostStatementBindingSnapshot | undefined
): snapshot is HostStatementBindingSnapshot & { verifiedChild: NonNullable<HostStatementBindingSnapshot['verifiedChild']> } {
  return Boolean(
    snapshot &&
    snapshot.enrollmentActive &&
    !snapshot.managed &&
    snapshot.verifiedChild &&
    LOOPBACK_ORIGIN_RE.test(snapshot.verifiedChild.origin) &&
    snapshot.verifiedChild.connectorToken.length > 0 &&
    snapshot.accountKey.trim().length > 0 &&
    isLowercaseUuid(snapshot.owner) &&
    isLowercaseUuid(snapshot.deviceServiceId) &&
    Number.isSafeInteger(snapshot.enrollmentEpoch) &&
    snapshot.enrollmentEpoch >= 1 &&
    Number.isSafeInteger(snapshot.routeEpoch) &&
    snapshot.routeEpoch >= 1
  )
}

/**
 * Read `{ environmentId, environmentPublicKeyPem }` from the verified child's loopback
 * `GET /atum/phone/v1/local/identity` route (§6.5, §7.1, §14.2).
 */
export async function readDoorLocalIdentity(input: {
  workOrigin: string
  connectorToken: string
  fetch?: typeof fetch
  signal: AbortSignal
}): Promise<DoorLocalIdentity> {
  const { workOrigin, connectorToken, signal } = input
  const request = input.fetch ?? fetch

  if (!LOOPBACK_ORIGIN_RE.test(workOrigin) || !connectorToken) {
    throw new Error('work_phone_identity_unavailable')
  }

  const response = await request(`${workOrigin}${WORK_PHONE_DOOR_PREFIX}/local/identity`, {
    method: 'GET',
    credentials: 'omit',
    redirect: 'error',
    headers: { authorization: `Bearer ${connectorToken}` },
    signal: withLoopbackTimeout(signal, 5_000)
  })

  if (!response.ok) {
    throw new Error('work_phone_identity_unavailable')
  }

  const body = (await response.json()) as {
    environmentId?: unknown
    environmentPublicKeyPem?: unknown
    environmentKeyPem?: unknown
  }

  const rawPem = typeof body.environmentPublicKeyPem === 'string'
    ? body.environmentPublicKeyPem
    : typeof body.environmentKeyPem === 'string'
      ? body.environmentKeyPem
      : undefined

  if (!isLowercaseUuid(body.environmentId) || !rawPem) {
    throw new Error('work_phone_identity_invalid')
  }

  const environmentKeyPem = normalizeEnvironmentPublicKeyPem(rawPem)
  const environmentKeyId = environmentKeyIdFromPem(environmentKeyPem)

  return {
    environmentId: body.environmentId,
    environmentKeyPem,
    environmentKeyId
  }
}

/**
 * Request an Ed25519 countersignature over `SHA-256(signedBytes)` from the verified child's loopback
 * `POST /atum/phone/v1/local/countersign` route (§6.5, §7.1).
 */
export async function countersignHostStatementDigest(input: {
  workOrigin: string
  connectorToken: string
  digestSha256Hex: string
  fetch?: typeof fetch
  signal: AbortSignal
}): Promise<string> {
  const { workOrigin, connectorToken, digestSha256Hex, signal } = input
  const request = input.fetch ?? fetch

  if (!LOOPBACK_ORIGIN_RE.test(workOrigin) || !connectorToken) {
    throw new Error('work_phone_countersign_unavailable')
  }

  const response = await request(`${workOrigin}${WORK_PHONE_DOOR_PREFIX}/local/countersign`, {
    method: 'POST',
    credentials: 'omit',
    redirect: 'error',
    headers: {
      authorization: `Bearer ${connectorToken}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({ digestSha256: digestSha256Hex }),
    signal: withLoopbackTimeout(signal, 5_000)
  })

  if (!response.ok) {
    throw new Error('work_phone_countersign_unavailable')
  }

  const body = (await response.json()) as {
    environmentSig?: unknown
    signature?: unknown
  }

  const sig = typeof body.environmentSig === 'string'
    ? body.environmentSig
    : typeof body.signature === 'string'
      ? body.signature
      : undefined

  if (!sig) {
    throw new Error('work_phone_countersign_invalid')
  }

  return sig
}

export interface BuildAndSignHostStatementInput {
  getBinding(): HostStatementBindingSnapshot | undefined
  readIdentity(child: NonNullable<HostStatementBindingSnapshot['verifiedChild']>, signal: AbortSignal): Promise<DoorLocalIdentity>
  readEndpoint(child: NonNullable<HostStatementBindingSnapshot['verifiedChild']>, signal: AbortSignal): Promise<string | undefined>
  countersign(
    child: NonNullable<HostStatementBindingSnapshot['verifiedChild']>,
    digestSha256Hex: string,
    signal: AbortSignal
  ): Promise<string>
  signer: DeviceSigner
  grants(identity: DoorLocalIdentity): readonly WorkPhoneStatementGrant[] | Promise<readonly WorkPhoneStatementGrant[]>
  classGen(): number | Promise<number>
  now?: () => number
  signal: AbortSignal
}

/**
 * Build, Mac-sign (ES256 P1363), environment-countersign (Ed25519 over SHA-256), and locally verify
 * a `HostStatement` (§7.1). Checks bound account, verified child, and epochs BEFORE and AFTER all reads.
 */
export async function buildAndSignHostStatement(
  input: BuildAndSignHostStatementInput
): Promise<SignedWorkPhoneHostStatement | undefined> {
  const before = input.getBinding()

  if (!isEligibleForHostStatement(before) || input.signal.aborted) {
    return undefined
  }

  const stillBound = (): boolean => !input.signal.aborted && sameHostStatementBinding(before, input.getBinding())

  const identity = await input.readIdentity(before.verifiedChild, input.signal)

  if (!stillBound()) {
    return undefined
  }

  const endpoint = await input.readEndpoint(before.verifiedChild, input.signal)

  if (!stillBound() || !endpoint || !HTTPS_ORIGIN_RE.test(endpoint)) {
    return undefined
  }

  const [grants, classGen, keys] = await Promise.all([
    Promise.resolve(input.grants(identity)),
    Promise.resolve(input.classGen()),
    input.signer.publicKeys()
  ])

  if (!stillBound() || !Number.isSafeInteger(classGen) || classGen < 0) {
    return undefined
  }

  const now = input.now ?? Date.now
  const issuedAt = now()
  const expiresAt = issuedAt + WORK_PHONE_LIMITS.hostStatementTtlMs
  const environmentKeyPem = normalizeEnvironmentPublicKeyPem(identity.environmentKeyPem)

  const statement: WorkPhoneHostStatement = {
    deviceServiceId: before.deviceServiceId,
    enrollmentEpoch: before.enrollmentEpoch,
    routeEpoch: before.routeEpoch,
    owner: before.owner,
    environmentId: identity.environmentId,
    environmentKeyPem,
    endpoint,
    doorContract: WORK_PHONE_CONTRACT,
    managed: false,
    grants: grants.map(grant => ({
      phoneId: grant.phoneId,
      phoneEpoch: grant.phoneEpoch,
      purpose: grant.purpose,
      generation: grant.generation
    })),
    classGen,
    issuedAt,
    expiresAt
  }

  const signedBytes = workPhoneSignedBytes('HostStatement', statement)
  const signedBytesSha256 = sha256Hex(signedBytes)

  const [{ sig: signature }, environmentSig] = await Promise.all([
    input.signer.signIdentity(signedBytes),
    input.countersign(before.verifiedChild, signedBytesSha256, input.signal)
  ])

  // Re-check account, verified child, and epochs AFTER all async reads and signatures (§7.1).
  if (!stillBound()) {
    return undefined
  }

  // Verify BOTH signatures locally before accepting or uploading (§7.1, §13.1).
  if (!verifyWorkPhoneDeviceSignature(keys.identity.spki, signedBytes, signature)) {
    throw new Error('host_statement_device_signature_invalid')
  }

  if (!verifyWorkPhoneEnvironmentSignature(environmentKeyPem, signedBytes, environmentSig)) {
    throw new Error('host_statement_environment_signature_invalid')
  }

  return {
    statement,
    ttlMs: WORK_PHONE_LIMITS.hostStatementTtlMs,
    signature,
    environmentSig,
    signedBytesSha256,
    environmentKeyId: identity.environmentKeyId
  }
}

export interface WorkPhoneHostStatementControllerOptions {
  /** Feature flag check; defaults to `() => isWorkPhoneEnabled()` (strictly OFF by default). */
  isEnabled?(): boolean
  getBinding(): HostStatementBindingSnapshot | undefined
  signer: DeviceSigner
  managedLink?: WorkManagedLinkOwner
  readIdentity?(child: NonNullable<HostStatementBindingSnapshot['verifiedChild']>, signal: AbortSignal): Promise<DoorLocalIdentity>
  readEndpoint(child: NonNullable<HostStatementBindingSnapshot['verifiedChild']>, signal: AbortSignal): Promise<string | undefined>
  countersign?(
    child: NonNullable<HostStatementBindingSnapshot['verifiedChild']>,
    digestSha256Hex: string,
    signal: AbortSignal
  ): Promise<string>
  grants(identity: DoorLocalIdentity): readonly WorkPhoneStatementGrant[] | Promise<readonly WorkPhoneStatementGrant[]>
  classGen(): number | Promise<number>
  /** Platform device-services RPC (`work_phone_host_set` / `work_phone_host_clear`). */
  callPlatform(operation: 'work_phone_host_set' | 'work_phone_host_clear', body: Record<string, unknown>): Promise<unknown>
  /** Optional hook run synchronously on lifecycle clear BEFORE any slow async step. */
  onImmediateClear?(reason: HostStatementLifecycleReason, accountKey?: string): void
  /** Called whenever active statement state changes (issued, renewed, cleared) to bump scope hub. */
  onStateChanged?(reason: 'statement_state'): void
  /** Called on renewal/start before reading grants (e.g. to refresh classification cache and phone directory). */
  beforeRenew?(identity: DoorLocalIdentity, signal: AbortSignal): Promise<void>
  fetch?: typeof fetch
  now?: () => number
  renewIntervalMs?: number
}

/**
 * Manages the signed HostStatement lifecycle (§7.1):
 * - Gated behind feature flag (default OFF).
 * - 15-minute statement lifetime, 5-minute periodic renewal, and change-triggered renewal.
 * - Immediate synchronous pre-slow-step clearing on sign-out, account switch, Work off,
 *   teardown, unlink, and device revoke.
 */
export class WorkPhoneHostStatementController {
  private readonly isEnabled: () => boolean
  private readonly now: () => number
  private readonly renewIntervalMs: number
  private readonly request: typeof fetch
  private active?: SignedWorkPhoneHostStatement
  private stateEpoch = 0
  private clearEpoch = 0
  private lastClearedDeviceServiceId?: string
  private renewTimer?: ReturnType<typeof setInterval>
  private inFlightAbort?: AbortController
  private inFlightPublish?: Promise<SignedWorkPhoneHostStatement | undefined>
  private platformRpcChain: Promise<void> = Promise.resolve()
  private started = false

  constructor(private readonly options: WorkPhoneHostStatementControllerOptions) {
    this.isEnabled = options.isEnabled ?? (() => isWorkPhoneEnabled())
    this.now = options.now ?? Date.now
    this.renewIntervalMs = options.renewIntervalMs ?? WORK_PHONE_LIMITS.hostStatementRenewMs
    this.request = options.fetch ?? fetch
  }

  /** Current active, unexpired signed host statement, or `undefined`. */
  current(): SignedWorkPhoneHostStatement | undefined {
    if (!this.active) {
      return undefined
    }

    if (this.active.statement.expiresAt <= this.now()) {
      return undefined
    }

    return this.active
  }

  /** Start periodic 5-minute renewal and perform an initial publish attempt (no-op if flag OFF). */
  start(): Promise<SignedWorkPhoneHostStatement | undefined> {
    if (!this.isEnabled()) {
      return Promise.resolve(undefined)
    }

    this.started = true
    this.ensureRenewTimer()

    return this.publishNow()
  }

  /** Trigger an immediate renewal after grants, classification, endpoint, routeEpoch, or environmentKey changed. */
  notifyChanged(_trigger: HostStatementChangeTrigger): Promise<SignedWorkPhoneHostStatement | undefined> {
    if (!this.isEnabled() || !this.started) {
      return Promise.resolve(undefined)
    }

    return this.publishNow()
  }

  /** Build, sign, verify, and publish a fresh HostStatement if eligible. */
  async publishNow(): Promise<SignedWorkPhoneHostStatement | undefined> {
    if (!this.isEnabled()) {
      return undefined
    }

    const before = this.options.getBinding()

    if (!isEligibleForHostStatement(before)) {
      if (this.active || this.inFlightAbort) {
        const prevDeviceId = this.active?.statement.deviceServiceId
        this.active = undefined
        const clearEpoch = ++this.stateEpoch
        this.clearEpoch = clearEpoch
        this.lastClearedDeviceServiceId =
          prevDeviceId && isLowercaseUuid(prevDeviceId) ? prevDeviceId : undefined
        this.inFlightAbort?.abort()
        this.inFlightAbort = undefined
        this.options.onStateChanged?.('statement_state')

        if (this.lastClearedDeviceServiceId) {
          const deviceServiceId = this.lastClearedDeviceServiceId
          await this.enqueuePlatformRpc(async () => {
            await Promise.resolve()
              .then(() => this.options.callPlatform('work_phone_host_clear', { deviceServiceId }))
              .catch(() => undefined)
          })
        }
      }

      return undefined
    }

    this.inFlightAbort?.abort()
    const abort = new AbortController()
    this.inFlightAbort = abort
    const publishEpoch = ++this.stateEpoch

    const run = async (): Promise<SignedWorkPhoneHostStatement | undefined> => {
      const readIdentity = this.options.readIdentity ?? ((child, signal) =>
        readDoorLocalIdentity({
          workOrigin: child.origin,
          connectorToken: child.connectorToken,
          fetch: this.request,
          signal
        })
      )

      const countersign = this.options.countersign ?? ((child, digestSha256Hex, signal) =>
        countersignHostStatementDigest({
          workOrigin: child.origin,
          connectorToken: child.connectorToken,
          digestSha256Hex,
          fetch: this.request,
          signal
        })
      )

      const signed = await buildAndSignHostStatement({
        getBinding: this.options.getBinding,
        readIdentity: async (child, signal) => {
          const identity = await readIdentity(child, signal)
          await this.options.beforeRenew?.(identity, signal)

          return identity
        },
        readEndpoint: this.options.readEndpoint,
        countersign,
        signer: this.options.signer,
        grants: this.options.grants,
        classGen: this.options.classGen,
        now: this.now,
        signal: abort.signal
      })

      if (!signed || abort.signal.aborted || this.stateEpoch !== publishEpoch) {
        return undefined
      }

      const payload = {
        statement: signed.statement,
        ttlMs: signed.ttlMs,
        signature: signed.signature,
        environmentSig: signed.environmentSig
      }

      return this.enqueuePlatformRpc(async () => {
        if (
          abort.signal.aborted ||
          this.stateEpoch !== publishEpoch ||
          !sameHostStatementBinding(before, this.options.getBinding())
        ) {
          return undefined
        }

        await this.options.callPlatform('work_phone_host_set', payload)

        const currentBinding = this.options.getBinding()
        const bindingUnchanged = sameHostStatementBinding(before, currentBinding)

        if (!abort.signal.aborted && this.stateEpoch === publishEpoch && bindingUnchanged) {
          this.active = signed
          this.options.onStateChanged?.('statement_state')

          return signed
        }

        // If a newer publishNow() superseded this one for the same eligible device, do NOT
        // clear Platform: the newer publish is serialized right behind this slot and will
        // overwrite the statement cleanly.
        // If clearForLifecycle() already queued a clear for this device, do NOT duplicate it.
        const clearQueuedForSameDevice =
          this.clearEpoch >= publishEpoch && this.lastClearedDeviceServiceId === before.deviceServiceId
        const newerPublishForSameDevice =
          this.clearEpoch < publishEpoch &&
          this.stateEpoch > publishEpoch &&
          isEligibleForHostStatement(currentBinding) &&
          currentBinding.deviceServiceId === before.deviceServiceId

        if (!clearQueuedForSameDevice && !newerPublishForSameDevice) {
          await Promise.resolve()
            .then(() =>
              this.options.callPlatform('work_phone_host_clear', { deviceServiceId: before.deviceServiceId })
            )
            .catch(() => undefined)
        }

        return undefined
      })
    }

    const promise = run().finally(() => {
      if (this.inFlightAbort === abort) {
        this.inFlightAbort = undefined
      }

      if (this.inFlightPublish === promise) {
        this.inFlightPublish = undefined
      }
    })

    this.inFlightPublish = promise

    return promise
  }

  /**
   * Clear statement immediately BEFORE any slow step on sign-out, account switch, Work off,
   * teardown, unlink, or device revoke (§7.1).
   */
  async clearForLifecycle(
    reason: HostStatementLifecycleReason,
    options: { deviceServiceId?: string; accountKey?: string; onNoLinkHolders?: () => Promise<void> | void } = {}
  ): Promise<void> {
    const binding = this.options.getBinding()
    const deviceServiceId = options.deviceServiceId ?? this.active?.statement.deviceServiceId ?? binding?.deviceServiceId
    const accountKey = options.accountKey ?? binding?.accountKey

    // 1. IMMEDIATE synchronous pre-slow-step clearing: stop renewal, abort in-flight publish,
    //    drop active statement, run immediate local clear hook, and bump scope hub.
    this.started = false
    this.stopRenewTimer()
    const clearEpoch = ++this.stateEpoch
    this.clearEpoch = clearEpoch
    this.lastClearedDeviceServiceId =
      deviceServiceId && isLowercaseUuid(deviceServiceId) ? deviceServiceId : undefined
    this.inFlightAbort?.abort()
    this.inFlightAbort = undefined
    this.active = undefined

    try {
      this.options.onImmediateClear?.(reason, accountKey)
    } catch {
      // Persistence failure while clearing local grants must NEVER skip scope bump or remote clear.
    }

    try {
      this.options.onStateChanged?.('statement_state')
    } catch {
      // Never prevent remote work_phone_host_clear or link release if a listener throws.
    }

    // 2. Slow async cleanup: serialize remote `work_phone_host_clear` behind any active
    //    `work_phone_host_set` RPC (and ahead of any future `start()`/`publishNow()`), wait for
    //    the aborted publish to settle, and release the `phone` hold on `WorkManagedLinkOwner`
    //    (releasing the link only if MCP is not holding or acquiring it).
    const tasks: Promise<unknown>[] = []

    if (deviceServiceId && isLowercaseUuid(deviceServiceId)) {
      tasks.push(
        this.enqueuePlatformRpc(async () => {
          await Promise.resolve()
            .then(() => this.options.callPlatform('work_phone_host_clear', { deviceServiceId }))
            .catch(() => undefined)
        })
      )
    }

    if (this.inFlightPublish) {
      tasks.push(this.inFlightPublish.catch(() => undefined))
    }

    if (this.options.managedLink && accountKey) {
      tasks.push(
        this.options.managedLink
          .release('phone', {
            accountKey,
            onNoHolders: options.onNoLinkHolders
          })
          .catch(() => undefined)
      )
    }

    await Promise.allSettled(tasks)
  }

  private enqueuePlatformRpc<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.platformRpcChain.then(fn, fn)
    this.platformRpcChain = run.then(
      () => undefined,
      () => undefined
    )

    return run
  }

  private ensureRenewTimer(): void {
    if (this.renewTimer) {
      return
    }

    this.renewTimer = setInterval(() => {
      if (!this.isEnabled() || !this.started) {
        return
      }

      void this.publishNow().catch(() => undefined)
    }, this.renewIntervalMs)
    this.renewTimer.unref?.()
  }

  private stopRenewTimer(): void {
    if (this.renewTimer) {
      clearInterval(this.renewTimer)
      this.renewTimer = undefined
    }
  }
}
