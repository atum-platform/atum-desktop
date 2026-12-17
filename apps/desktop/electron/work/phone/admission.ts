import { createPublicKey, type KeyObject, verify } from 'node:crypto'

import type { WorkPhoneGrantRow, WorkPhoneGrantStore } from './grant-store'
import {
  decodeStrictBase64Url,
  isLowercaseUuid,
  isWorkPhoneEnabled,
  isWorkPhonePurpose,
  KEY_ID_RE,
  WORK_PHONE_ASSERTION_TYP,
  WORK_PHONE_DOOR_PREFIX,
  WORK_PHONE_LIMITS,
  workPhoneKeyIdFromB64u,
  type WorkPhonePurpose
} from './protocol'

const SEGMENT_ID_RE = /^[A-Za-z0-9:._-]{1,256}$/u

export type WorkPhoneScopeChangeReason =
  | 'grants'
  | 'classification'
  | 'phone_switches'
  | 'account_binding'
  | 'enrollment_epoch'
  | 'route_epoch'
  | 'managed_policy'
  | 'statement_state'
  | 'shutdown'

interface ScopeWaiter {
  after: number
  resolve(result: { scope: number; changed: boolean }): void
  cleanup(): void
}

/**
 * Monotonic scope generation hub backing `GET /phone-scope?after=<n>` (§7.3).
 *
 * Bumps on any change to grants, classification cache, phone switches, account binding,
 * enrollment epoch, route epoch, managed-policy flag, or host statement state.
 */
export class WorkPhoneScopeHub {
  private generationValue = 1
  private closed = false
  private readonly waiters = new Set<ScopeWaiter>()

  generation(): number {
    return this.generationValue
  }

  /** Increment monotonic scope generation and immediately wake all waiting long-polls. */
  bump(_reason: WorkPhoneScopeChangeReason): number {
    this.generationValue += 1
    const current = this.generationValue

    for (const waiter of [...this.waiters]) {
      if (current > waiter.after) {
        waiter.cleanup()
        waiter.resolve({ scope: current, changed: true })
      }
    }

    return current
  }

  /**
   * Long-poll for `GET /phone-scope?after=<n>` (§7.3).
   * Returns immediately if the current generation is already greater than `after`.
   */
  waitAfter(
    after: number,
    timeoutMs: number = WORK_PHONE_LIMITS.scopePollMaxWaitMs,
    signal?: AbortSignal
  ): Promise<{ scope: number; changed: boolean }> {
    if (!Number.isSafeInteger(after) || after < 0) {
      return Promise.reject(new TypeError('invalid_scope_after'))
    }

    if (this.closed) {
      return Promise.resolve({ scope: this.generationValue, changed: false })
    }

    if (this.generationValue > after) {
      return Promise.resolve({ scope: this.generationValue, changed: true })
    }

    if (signal?.aborted) {
      return Promise.resolve({ scope: this.generationValue, changed: false })
    }

    const boundedMs = Math.max(0, Math.min(WORK_PHONE_LIMITS.scopePollMaxWaitMs, Math.floor(timeoutMs)))

    if (boundedMs === 0) {
      return Promise.resolve({ scope: this.generationValue, changed: false })
    }

    return new Promise<{ scope: number; changed: boolean }>(resolve => {
      const onAbort = () => {
        waiter.cleanup()
        resolve({ scope: this.generationValue, changed: this.generationValue > after })
      }

      const timer = setTimeout(() => {
        waiter.cleanup()
        resolve({ scope: this.generationValue, changed: this.generationValue > after })
      }, boundedMs)

      timer.unref?.()

      const waiter: ScopeWaiter = {
        after,
        resolve,
        cleanup: () => {
          clearTimeout(timer)
          signal?.removeEventListener('abort', onAbort)
          this.waiters.delete(waiter)
        }
      }

      signal?.addEventListener('abort', onAbort, { once: true })
      this.waiters.add(waiter)
    })
  }

  /** Wake and release all pending long-poll waiters on shutdown. */
  close(): void {
    if (this.closed) {
      return
    }

    this.closed = true
    this.generationValue += 1
    const current = this.generationValue

    for (const waiter of [...this.waiters]) {
      waiter.cleanup()
      waiter.resolve({ scope: current, changed: true })
    }
  }
}

export interface Ed25519Jwk {
  kty: 'OKP'
  crv: 'Ed25519'
  x: string
  kid: string
  alg?: 'EdDSA'
  use?: 'sig'
}

export interface WorkPhoneJwksDocument {
  keys: readonly Ed25519Jwk[]
}

function parseEd25519Jwk(value: unknown): { kid: string; key: KeyObject } | null {
  if (!value || typeof value !== 'object') {
    return null
  }

  const candidate = value as Record<string, unknown>

  if (
    candidate.kty !== 'OKP' ||
    candidate.crv !== 'Ed25519' ||
    typeof candidate.kid !== 'string' ||
    candidate.kid.length === 0 ||
    candidate.kid.length > 256 ||
    typeof candidate.x !== 'string' ||
    (candidate.alg !== undefined && candidate.alg !== 'EdDSA') ||
    (candidate.use !== undefined && candidate.use !== 'sig')
  ) {
    return null
  }

  const rawX = decodeStrictBase64Url(candidate.x)

  if (!rawX || rawX.length !== 32) {
    return null
  }

  try {
    const key = createPublicKey({
      key: { kty: 'OKP', crv: 'Ed25519', x: candidate.x },
      format: 'jwk'
    })

    if (key.asymmetricKeyType !== 'ed25519') {
      return null
    }

    return { kid: candidate.kid, key }
  } catch {
    return null
  }
}

export interface WorkPhoneJwksCacheOptions {
  /** Pinned Platform JWKS URL (`<platformOrigin>/api/work/phone/jwks`). */
  jwksUrl: string
  fetch?: typeof fetch
  now?: () => number
  cacheTtlMs?: number
  /** Peer JWTs require an unambiguous signing key set with explicit alg and use. */
  strict?: boolean
}

/**
 * Pinned `/api/work/phone/jwks` cache (§7.3 step 2):
 * 10-minute TTL, with at most ONE refetch on an unknown `kid`.
 */
export class WorkPhoneJwksCache {
  private readonly request: typeof fetch
  private readonly now: () => number
  private readonly cacheTtlMs: number
  private cachedKeys = new Map<string, KeyObject>()
  private fetchedAt = -Infinity
  private inFlight?: Promise<ReadonlyMap<string, KeyObject>>

  constructor(private readonly options: WorkPhoneJwksCacheOptions) {
    this.request = options.fetch ?? fetch
    this.now = options.now ?? Date.now
    this.cacheTtlMs = options.cacheTtlMs ?? WORK_PHONE_LIMITS.jwksCacheTtlMs
  }

  /** Resolve an Ed25519 public key by `kid`, refetching at most once if `kid` is unknown. */
  async getKey(kid: string, signal?: AbortSignal): Promise<KeyObject | undefined> {
    if (typeof kid !== 'string' || kid.length === 0 || kid.length > 256) {
      return undefined
    }

    const fresh = this.now() - this.fetchedAt < this.cacheTtlMs

    if (fresh) {
      const existing = this.cachedKeys.get(kid)

      if (existing) {
        return existing
      }

      // Unknown kid against a cached key set: perform ONE refetch (§7.3 step 2).
      const refreshed = await this.refresh(signal)

      return refreshed.get(kid)
    }

    const keys = await this.refresh(signal)

    return keys.get(kid)
  }

  clear(): void {
    this.cachedKeys = new Map<string, KeyObject>()
    this.fetchedAt = -Infinity
  }

  private async refresh(signal?: AbortSignal): Promise<ReadonlyMap<string, KeyObject>> {
    if (this.inFlight) {
      return this.inFlight
    }

    const fetchPromise = (async () => {
      const timeoutSignal = AbortSignal.timeout(5_000)
      const combined = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal

      const response = await this.request(this.options.jwksUrl, {
        method: 'GET',
        credentials: 'omit',
        redirect: 'error',
        headers: { accept: 'application/json' },
        signal: combined
      })

      if (!response.ok) {
        throw new Error('work_phone_jwks_unavailable')
      }

      const body = (await response.json()) as { keys?: unknown }

      if (!body || typeof body !== 'object' || !Array.isArray(body.keys)) {
        throw new Error('work_phone_jwks_invalid')
      }

      const next = new Map<string, KeyObject>()

      for (const item of body.keys) {
        const parsed = parseEd25519Jwk(item)

        if (this.options.strict && (!parsed || next.has(parsed.kid) ||
            (item as Ed25519Jwk).alg !== 'EdDSA' || (item as Ed25519Jwk).use !== 'sig' || 'd' in item)) {
          throw new Error('invalid_signing_key')
        }
        if (parsed) {
          next.set(parsed.kid, parsed.key)
        }
      }

      this.cachedKeys = next
      this.fetchedAt = this.now()

      return next
    })().finally(() => {
      if (this.inFlight === fetchPromise) {
        this.inFlight = undefined
      }
    })

    this.inFlight = fetchPromise

    return fetchPromise
  }
}

export interface WorkPhoneAssertionClaims {
  iss: string
  aud: string
  sub: string
  iat: number
  exp: number
  jti: string
  space: 'personal'
  purpose: WorkPhonePurpose
  mac: {
    id: string
    epoch: number
    route: number
  }
  env: string
  phone: {
    id: string
    epoch: number
  }
  cnf: {
    jkt: string
  }
  grant_gen: number
  cls_gen: number
}

export type WorkPhoneAssertionVerifyResult =
  | { ok: true; claims: WorkPhoneAssertionClaims; kid: string }
  | {
      ok: false
      reason:
        | 'invalid_jwt'
        | 'invalid_header'
        | 'jwks_unavailable'
        | 'unknown_kid'
        | 'bad_signature'
        | 'wrong_issuer'
        | 'invalid_claims'
        | 'expired'
        | 'not_yet_valid'
    }

const ALLOWED_CLAIM_KEYS = new Set([
  'iss',
  'aud',
  'sub',
  'iat',
  'exp',
  'jti',
  'space',
  'purpose',
  'mac',
  'env',
  'phone',
  'cnf',
  'grant_gen',
  'cls_gen'
])

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function hasExactKeys(record: Record<string, unknown>, allowed: readonly string[]): boolean {
  const keys = Object.keys(record)

  return keys.length === allowed.length && keys.every(key => allowed.includes(key))
}

/**
 * Verify a Platform-minted `atum-work-phone+jwt` EdDSA assertion (§7.3 step 2, §8.3, §14.1).
 * Refuses Connect assertions (`atum-relay-assertion+jwt`), wrong algorithms, wrong issuers,
 * lifetimes > 60 s, or timestamps outside the 30 s clock tolerance.
 */
export async function verifyWorkPhoneAssertion(input: {
  token: string
  expectedIssuer: string
  resolveKey(kid: string, signal?: AbortSignal): Promise<KeyObject | undefined>
  nowSeconds?: number
  signal?: AbortSignal
}): Promise<WorkPhoneAssertionVerifyResult> {
  if (typeof input.token !== 'string' || input.token.length === 0 || input.token.length > 16_384) {
    return { ok: false, reason: 'invalid_jwt' }
  }

  const parts = input.token.split('.')

  if (parts.length !== 3) {
    return { ok: false, reason: 'invalid_jwt' }
  }

  const [headerB64, payloadB64, sigB64] = parts as [string, string, string]
  const headerBytes = decodeStrictBase64Url(headerB64)
  const payloadBytes = decodeStrictBase64Url(payloadB64)
  const sigBytes = decodeStrictBase64Url(sigB64)

  if (!headerBytes || !payloadBytes || !sigBytes || sigBytes.length !== 64) {
    return { ok: false, reason: 'invalid_jwt' }
  }

  let headerRaw: unknown

  try {
    headerRaw = JSON.parse(headerBytes.toString('utf8'))
  } catch {
    return { ok: false, reason: 'invalid_header' }
  }

  if (
    !isPlainRecord(headerRaw) ||
    headerRaw.alg !== 'EdDSA' ||
    headerRaw.typ !== WORK_PHONE_ASSERTION_TYP ||
    typeof headerRaw.kid !== 'string' ||
    headerRaw.kid.length === 0 ||
    headerRaw.kid.length > 256
  ) {
    return { ok: false, reason: 'invalid_header' }
  }

  let key: KeyObject | undefined

  try {
    key = await input.resolveKey(headerRaw.kid, input.signal)
  } catch {
    return { ok: false, reason: 'jwks_unavailable' }
  }

  if (!key || key.asymmetricKeyType !== 'ed25519') {
    return { ok: false, reason: 'unknown_kid' }
  }

  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'ascii')

  if (!verify(null, signingInput, key, sigBytes)) {
    return { ok: false, reason: 'bad_signature' }
  }

  let payloadRaw: unknown

  try {
    payloadRaw = JSON.parse(payloadBytes.toString('utf8'))
  } catch {
    return { ok: false, reason: 'invalid_claims' }
  }

  if (!isPlainRecord(payloadRaw)) {
    return { ok: false, reason: 'invalid_claims' }
  }

  const keys = Object.keys(payloadRaw)

  if (keys.length !== ALLOWED_CLAIM_KEYS.size || keys.some(k => !ALLOWED_CLAIM_KEYS.has(k))) {
    return { ok: false, reason: 'invalid_claims' }
  }

  if (typeof payloadRaw.iss !== 'string' || payloadRaw.iss !== input.expectedIssuer) {
    return { ok: false, reason: 'wrong_issuer' }
  }

  const mac = payloadRaw.mac
  const phone = payloadRaw.phone
  const cnf = payloadRaw.cnf

  if (
    !isPlainRecord(mac) ||
    !hasExactKeys(mac, ['id', 'epoch', 'route']) ||
    !isLowercaseUuid(mac.id) ||
    typeof mac.epoch !== 'number' ||
    !Number.isSafeInteger(mac.epoch) ||
    mac.epoch < 1 ||
    typeof mac.route !== 'number' ||
    !Number.isSafeInteger(mac.route) ||
    mac.route < 1 ||
    !isPlainRecord(phone) ||
    !hasExactKeys(phone, ['id', 'epoch']) ||
    !isLowercaseUuid(phone.id) ||
    typeof phone.epoch !== 'number' ||
    !Number.isSafeInteger(phone.epoch) ||
    phone.epoch < 1 ||
    !isPlainRecord(cnf) ||
    !hasExactKeys(cnf, ['jkt']) ||
    typeof cnf.jkt !== 'string' ||
    !KEY_ID_RE.test(cnf.jkt) ||
    typeof payloadRaw.aud !== 'string' ||
    payloadRaw.aud !== `atum-work-phone:${mac.id}` ||
    !isLowercaseUuid(payloadRaw.sub) ||
    !isLowercaseUuid(payloadRaw.env) ||
    !isLowercaseUuid(payloadRaw.jti) ||
    payloadRaw.space !== 'personal' ||
    !isWorkPhonePurpose(payloadRaw.purpose) ||
    typeof payloadRaw.iat !== 'number' ||
    !Number.isSafeInteger(payloadRaw.iat) ||
    typeof payloadRaw.exp !== 'number' ||
    !Number.isSafeInteger(payloadRaw.exp) ||
    payloadRaw.exp <= payloadRaw.iat ||
    payloadRaw.exp - payloadRaw.iat > WORK_PHONE_LIMITS.assertionMaxLifetimeSeconds ||
    typeof payloadRaw.grant_gen !== 'number' ||
    !Number.isSafeInteger(payloadRaw.grant_gen) ||
    payloadRaw.grant_gen < 1 ||
    typeof payloadRaw.cls_gen !== 'number' ||
    !Number.isSafeInteger(payloadRaw.cls_gen) ||
    payloadRaw.cls_gen < 0
  ) {
    return { ok: false, reason: 'invalid_claims' }
  }

  const nowSec = input.nowSeconds ?? Math.floor(Date.now() / 1_000)

  if (nowSec > payloadRaw.exp + WORK_PHONE_LIMITS.clockSkewToleranceSeconds) {
    return { ok: false, reason: 'expired' }
  }

  if (nowSec + WORK_PHONE_LIMITS.clockSkewToleranceSeconds < payloadRaw.iat) {
    return { ok: false, reason: 'not_yet_valid' }
  }

  return {
    ok: true,
    kid: headerRaw.kid,
    claims: {
      iss: payloadRaw.iss,
      aud: payloadRaw.aud,
      sub: payloadRaw.sub,
      iat: payloadRaw.iat,
      exp: payloadRaw.exp,
      jti: payloadRaw.jti,
      space: 'personal',
      purpose: payloadRaw.purpose,
      mac: { id: mac.id, epoch: mac.epoch, route: mac.route },
      env: payloadRaw.env,
      phone: { id: phone.id, epoch: phone.epoch },
      cnf: { jkt: cnf.jkt },
      grant_gen: payloadRaw.grant_gen,
      cls_gen: payloadRaw.cls_gen
    }
  }
}

function isSafePathId(segment: string | undefined): boolean {
  return Boolean(segment && segment !== '.' && segment !== '..' && SEGMENT_ID_RE.test(segment))
}

/**
 * Map a door HTTP method and path to the required `atum.work-phone/1` purpose (§7.3 step 6, §9.1).
 * Accepts paths with or without the `/atum/phone/v1` prefix; returns `null` for any unknown route
 * or disallowed method (fail closed).
 */
export function requiredPurposeForDoorRoute(method: string, rawPath: string): WorkPhonePurpose | null {
  if (typeof method !== 'string' || typeof rawPath !== 'string' || rawPath.length === 0 || rawPath.length > 2048) {
    return null
  }

  const upperMethod = method.toUpperCase()
  const pathOnly = rawPath.split('?')[0] ?? ''

  if (!pathOnly.startsWith('/') || pathOnly.includes('\\') || pathOnly.includes('%') || pathOnly.includes('//')) {
    return null
  }

  const normalized = pathOnly.startsWith(`${WORK_PHONE_DOOR_PREFIX}/`)
    ? pathOnly.slice(WORK_PHONE_DOOR_PREFIX.length)
    : pathOnly

  const segments = normalized.split('/').slice(1)

  if (segments.length === 0) {
    return null
  }

  if (upperMethod === 'GET') {
    // GET /status
    if (segments.length === 1 && segments[0] === 'status') {
      return 'read'
    }

    // GET /threads
    if (segments.length === 1 && segments[0] === 'threads') {
      return 'read'
    }

    // GET /threads/{id}
    if (segments.length === 2 && segments[0] === 'threads' && isSafePathId(segments[1])) {
      return 'read'
    }

    // GET /threads/{id}/history | GET /threads/{id}/events
    if (
      segments.length === 3 &&
      segments[0] === 'threads' &&
      isSafePathId(segments[1]) &&
      (segments[2] === 'history' || segments[2] === 'events')
    ) {
      return 'read'
    }

    return null
  }

  if (upperMethod === 'POST') {
    // POST /threads/{id}/reply
    if (segments.length === 3 && segments[0] === 'threads' && isSafePathId(segments[1]) && segments[2] === 'reply') {
      return 'reply'
    }

    // POST /threads/{id}/requests/{requestId}/answer|challenge|decision
    if (
      segments.length === 5 &&
      segments[0] === 'threads' &&
      isSafePathId(segments[1]) &&
      segments[2] === 'requests' &&
      isSafePathId(segments[3])
    ) {
      if (segments[4] === 'answer') {
        return 'reply'
      }

      if (segments[4] === 'challenge' || segments[4] === 'decision') {
        return 'decide'
      }
    }

    return null
  }

  return null
}

export interface AdmissionBindingSnapshot {
  accountKey: string
  accountGeneration: number
  owner: string
  deviceServiceId: string
  enrollmentEpoch: number
  routeEpoch: number
  environmentId: string
  environmentKeyId: string
  managed: boolean
}

function sameAdmissionBinding(
  a: AdmissionBindingSnapshot | undefined,
  b: AdmissionBindingSnapshot | undefined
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
    a.environmentId === b.environmentId &&
    a.environmentKeyId === b.environmentKeyId &&
    a.managed === b.managed
  )
}

export interface WorkPhoneAdmissionAnswer {
  owner: string
  phoneId: string
  purpose: WorkPhonePurpose
  grantGeneration: number
  scope: number
  projectIds: string[]
  identityKey: string
  approvalKey: string
  granted: {
    reply: boolean
    decide: boolean
  }
}

export type WorkPhoneAdmissionRejection =
  | 'feature_disabled'
  | 'unbound'
  | 'managed_mac'
  | 'invalid_jwt'
  | 'invalid_header'
  | 'jwks_unavailable'
  | 'unknown_kid'
  | 'bad_signature'
  | 'wrong_issuer'
  | 'invalid_claims'
  | 'expired'
  | 'not_yet_valid'
  | 'wrong_mac'
  | 'wrong_mac_epoch'
  | 'wrong_mac_route'
  | 'wrong_environment'
  | 'wrong_owner'
  | 'grant_revoked'
  | 'wrong_phone_key'
  | 'wrong_grant_gen'
  | 'wrong_cls_gen'
  | 'purpose_denied'
  | 'binding_changed'

export type WorkPhoneAdmissionResult =
  | { ok: true; status: 200; answer: WorkPhoneAdmissionAnswer }
  | { ok: false; status: 401 | 403 | 404 | 503; reason: WorkPhoneAdmissionRejection }

export interface WorkPhoneAdmissionEvaluatorOptions {
  /** Feature flag check; defaults to `() => isWorkPhoneEnabled()` (strictly OFF by default). */
  isEnabled?(): boolean
  expectedIssuer: string
  resolveKey(kid: string, signal?: AbortSignal): Promise<KeyObject | undefined>
  getBinding(): AdmissionBindingSnapshot | undefined
  grantStore(): WorkPhoneGrantStore | undefined
  getClassificationGen(): number
  refreshClassifications?(signal?: AbortSignal): Promise<void>
  personalScope(): string[]
  scopeHub: WorkPhoneScopeHub
  nowSeconds?: () => number
}

/**
 * Strict fail-closed §7.3 admission evaluator for `GET /phone-admission` (steps 1–6 in exact order).
 * First failure refuses immediately.
 */
export async function evaluateWorkPhoneAdmission(
  options: WorkPhoneAdmissionEvaluatorOptions,
  request: { assertion: string; method: string; path: string; signal?: AbortSignal }
): Promise<WorkPhoneAdmissionResult> {
  const enabled = options.isEnabled ? options.isEnabled() : isWorkPhoneEnabled()

  if (!enabled) {
    return { ok: false, status: 404, reason: 'feature_disabled' }
  }

  // Step 1 (before): bound account and owner principal present, not under managed policy.
  const before = options.getBinding()

  if (
    !before ||
    !before.accountKey.trim() ||
    !isLowercaseUuid(before.owner) ||
    !isLowercaseUuid(before.deviceServiceId) ||
    !isLowercaseUuid(before.environmentId) ||
    !KEY_ID_RE.test(before.environmentKeyId) ||
    !Number.isSafeInteger(before.enrollmentEpoch) ||
    before.enrollmentEpoch < 1 ||
    !Number.isSafeInteger(before.routeEpoch) ||
    before.routeEpoch < 1
  ) {
    return { ok: false, status: 403, reason: 'unbound' }
  }

  if (before.managed) {
    return { ok: false, status: 403, reason: 'managed_mac' }
  }

  // Step 2: EdDSA JWT verification against pinned `/api/work/phone/jwks` (10m cache + 1 refetch on unknown kid),
  // typ `atum-work-phone+jwt`, issuer, exp - iat <= 60s, 30s clock tolerance.
  const verified = await verifyWorkPhoneAssertion({
    token: request.assertion,
    expectedIssuer: options.expectedIssuer,
    resolveKey: options.resolveKey,
    nowSeconds: options.nowSeconds?.(),
    signal: request.signal
  })

  if (verified.ok === false && 'reason' in verified) {
    const status = verified.reason === 'jwks_unavailable' ? 503 : 401

    return { ok: false, status, reason: verified.reason }
  }

  if (!verified.ok || !('claims' in verified)) {
    return { ok: false, status: 401, reason: 'invalid_jwt' }
  }

  const { claims } = verified

  // Step 3: aud == atum-work-phone:<deviceServiceId>, current mac.epoch/mac.route, env, sub, space == personal.
  if (claims.aud !== `atum-work-phone:${before.deviceServiceId}` || claims.mac.id !== before.deviceServiceId) {
    return { ok: false, status: 403, reason: 'wrong_mac' }
  }

  if (claims.mac.epoch !== before.enrollmentEpoch) {
    return { ok: false, status: 403, reason: 'wrong_mac_epoch' }
  }

  if (claims.mac.route !== before.routeEpoch) {
    return { ok: false, status: 403, reason: 'wrong_mac_route' }
  }

  if (claims.env !== before.environmentId) {
    return { ok: false, status: 403, reason: 'wrong_environment' }
  }

  if (claims.sub !== before.owner) {
    return { ok: false, status: 403, reason: 'wrong_owner' }
  }

  // Step 4: Grant row exists for (phone.id, phone.epoch, purpose), binding matches, cnf.jkt matches, grant_gen matches.
  const store = options.grantStore()

  if (!store) {
    return { ok: false, status: 403, reason: 'grant_revoked' }
  }

  const matchGrant = (currentStore: WorkPhoneGrantStore, binding: AdmissionBindingSnapshot): WorkPhoneGrantRow | 'grant_revoked' | 'wrong_phone_key' | 'wrong_grant_gen' => {
    const storeBinding = currentStore.binding

    if (
      storeBinding.owner !== binding.owner ||
      storeBinding.accountKey !== binding.accountKey ||
      storeBinding.deviceServiceId !== binding.deviceServiceId ||
      storeBinding.enrollmentEpoch !== binding.enrollmentEpoch ||
      storeBinding.environmentKeyId !== binding.environmentKeyId
    ) {
      return 'grant_revoked'
    }

    const row = currentStore.findGrant(claims.phone.id, claims.phone.epoch, claims.purpose)

    if (!row) {
      return 'grant_revoked'
    }

    const storedJkt = workPhoneKeyIdFromB64u(row.identityKey)

    if (!storedJkt || storedJkt !== claims.cnf.jkt) {
      return 'wrong_phone_key'
    }

    if (row.generation !== claims.grant_gen) {
      return 'wrong_grant_gen'
    }

    return row
  }

  const grantCheck = matchGrant(store, before)

  if (typeof grantCheck === 'string') {
    return { ok: false, status: 403, reason: grantCheck }
  }

  // Step 5: cls_gen equals cached classification generation (at most ONE refresh allowed).
  if (options.getClassificationGen() !== claims.cls_gen) {
    if (options.refreshClassifications) {
      try {
        await options.refreshClassifications(request.signal)
      } catch {
        return { ok: false, status: 403, reason: 'wrong_cls_gen' }
      }
    }

    if (options.getClassificationGen() !== claims.cls_gen) {
      return { ok: false, status: 403, reason: 'wrong_cls_gen' }
    }
  }

  // Step 6: purpose permits the requested HTTP method and path.
  const requiredPurpose = requiredPurposeForDoorRoute(request.method, request.path)

  if (!requiredPurpose || requiredPurpose !== claims.purpose) {
    return { ok: false, status: 403, reason: 'purpose_denied' }
  }

  // Step 1 (after): re-verify bound account, owner, epochs, and grant row unchanged after async steps.
  const after = options.getBinding()

  if (!sameAdmissionBinding(before, after) || after?.managed) {
    return { ok: false, status: 403, reason: 'binding_changed' }
  }

  const afterStore = options.grantStore()

  if (!afterStore) {
    return { ok: false, status: 403, reason: 'binding_changed' }
  }

  const afterGrant = matchGrant(afterStore, after!)

  if (typeof afterGrant === 'string') {
    return { ok: false, status: 403, reason: afterGrant }
  }

  const projectIds = options.personalScope()
  const granted = afterStore.grantedActions(claims.phone.id, claims.phone.epoch)

  return {
    ok: true,
    status: 200,
    answer: {
      owner: claims.sub,
      phoneId: claims.phone.id,
      purpose: claims.purpose,
      grantGeneration: afterGrant.generation,
      scope: options.scopeHub.generation(),
      projectIds,
      identityKey: afterGrant.identityKey,
      approvalKey: afterGrant.approvalKey,
      granted
    }
  }
}

export interface WorkPhoneConnectorHandlers {
  /** Strictly false by default; when false, `/phone-admission` and `/phone-scope` stay unmounted (404). */
  isEnabled(): boolean
  admit(request: { assertion: string; method: string; path: string; signal?: AbortSignal }): Promise<WorkPhoneAdmissionResult>
  waitScope(after: number, waitMs: number, signal?: AbortSignal): Promise<{ scope: number; changed: boolean }>
  close?(): void
}

/** Build the `ConnectorHttp` phone handler bundle backed by `evaluateWorkPhoneAdmission` and `WorkPhoneScopeHub`. */
export function createWorkPhoneConnectorHandlers(
  options: WorkPhoneAdmissionEvaluatorOptions
): WorkPhoneConnectorHandlers {
  const isEnabled = options.isEnabled ?? (() => isWorkPhoneEnabled())

  return {
    isEnabled,
    admit: request => evaluateWorkPhoneAdmission({ ...options, isEnabled }, request),
    waitScope: (after, waitMs, signal) => options.scopeHub.waitAfter(after, waitMs, signal),
    close: () => options.scopeHub.close()
  }
}
