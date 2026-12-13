import { createHmac, randomBytes } from 'node:crypto'

import type { DeviceSigner } from '../../matrix/device/device-key'
import type { SecretStore } from '../sidecar/t3-mcp-session'

import {
  isLowercaseUuid,
  isSha256Hex,
  verifyWorkPhoneDeviceSignature,
  type WorkPhoneClassification,
  type WorkPhoneClassificationBasis,
  workPhoneSignedBytes
} from './protocol'

export const WORK_PHONE_SWITCHES_STORE_KEY = 'work-phone-project-switches-v1' as const
export const WORK_PHONE_WORKSPACE_SECRET_STORE_KEY = 'work-phone-workspace-hmac-secret-v1' as const
const SWITCHES_STORE_KEY = WORK_PHONE_SWITCHES_STORE_KEY
const WORKSPACE_SECRET_STORE_KEY = WORK_PHONE_WORKSPACE_SECRET_STORE_KEY
const OPAQUE_PROJECT_ID_RE = /^[A-Za-z0-9:._-]{1,256}$/u

export interface WorkProjectClassificationEvalInput {
  isCompanyHost: boolean
  isManagedMac: boolean
  hasCompanyClaim: boolean
  hasValidOwnerAttestation: boolean
}

export interface WorkProjectClassificationEvalResult {
  classification: WorkPhoneClassification
  basis: WorkPhoneClassificationBasis
}

/**
 * Pure deterministic §4 project classification order (C1–C4, first match wins).
 * Organization restrictions (C1–C3) always override owner attestation (C4).
 * Returns `null` for `unknown` (no classification row).
 */
export function evaluateProjectClassification(
  input: WorkProjectClassificationEvalInput
): WorkProjectClassificationEvalResult | null {
  if (input.isCompanyHost) {
    return { classification: 'restricted', basis: 'company_host' }
  }

  if (input.isManagedMac) {
    return { classification: 'restricted', basis: 'managed_mac' }
  }

  if (input.hasCompanyClaim) {
    return { classification: 'company', basis: 'company_claim' }
  }

  if (input.hasValidOwnerAttestation) {
    return { classification: 'personal', basis: 'owner_attested' }
  }

  return null
}

/** Validate that a classification value and basis form one of the four closed §4 pairs. */
export function isValidClassificationPair(
  classification: unknown,
  basis: unknown
): classification is WorkPhoneClassification {
  if (classification === 'restricted') {
    return basis === 'company_host' || basis === 'managed_mac'
  }

  if (classification === 'company') {
    return basis === 'company_claim'
  }

  if (classification === 'personal') {
    return basis === 'owner_attested'
  }

  return false
}

export interface WorkProjectClassificationRecord {
  owner: string
  deviceServiceId: string
  environmentId: string
  projectId: string
  workspaceDigest: string
  classification: WorkPhoneClassification
  basis: WorkPhoneClassificationBasis
  generation: number
  attestedAt: string | null
  updatedAt: string
}

export interface WorkProjectAttestationPayload {
  deviceServiceId: string
  enrollmentEpoch: number
  owner: string
  environmentId: string
  projectId: string
  workspaceDigest: string
  managed: boolean
  attestation: 'owner_personal'
  attestedAt: number
}

export interface SignedWorkProjectAttestation {
  attestation: WorkProjectAttestationPayload
  signature: string
}

export interface PhoneProjectSwitchRow {
  projectId: string
  workspaceDigest: string
}

export interface CurrentWorkProject {
  projectId: string
  workspaceDigest: string
}

export interface PersonalScopeContext {
  owner: string
  deviceServiceId: string
  environmentId: string
  managed: boolean
  currentProjects: readonly CurrentWorkProject[]
  classifications: readonly WorkProjectClassificationRecord[]
  phoneSwitches: readonly PhoneProjectSwitchRow[]
}

/**
 * Compute `workspace_digest = HMAC-SHA256(Mac-local secret, canonicalWorkspaceRoot)` (§4).
 * Platform receives only this 64-char hex digest, never a local path or project name.
 */
export function computeWorkspaceDigest(secret: Uint8Array | string, canonicalWorkspaceRoot: string): string {
  if (typeof canonicalWorkspaceRoot !== 'string' || canonicalWorkspaceRoot.length === 0) {
    throw new TypeError('invalid_workspace_root')
  }

  if (
    (typeof secret === 'string' && secret.length === 0) ||
    (typeof secret !== 'string' && secret.length === 0)
  ) {
    throw new TypeError('invalid_workspace_hmac_secret')
  }

  return createHmac('sha256', secret).update(canonicalWorkspaceRoot, 'utf8').digest('hex')
}

/**
 * Build and sign an owner project attestation (§4) using the Mac identity key.
 * Verifies the signature locally before returning.
 */
export async function signWorkProjectAttestation(
  input: Omit<WorkProjectAttestationPayload, 'attestation'>,
  signer: DeviceSigner
): Promise<SignedWorkProjectAttestation> {
  if (
    !isLowercaseUuid(input.deviceServiceId) ||
    !Number.isSafeInteger(input.enrollmentEpoch) ||
    input.enrollmentEpoch < 1 ||
    !isLowercaseUuid(input.owner) ||
    !isLowercaseUuid(input.environmentId) ||
    !OPAQUE_PROJECT_ID_RE.test(input.projectId) ||
    !isSha256Hex(input.workspaceDigest) ||
    typeof input.managed !== 'boolean' ||
    !Number.isSafeInteger(input.attestedAt) ||
    input.attestedAt < 0
  ) {
    throw new TypeError('invalid_project_attestation_input')
  }

  const attestation: WorkProjectAttestationPayload = {
    deviceServiceId: input.deviceServiceId,
    enrollmentEpoch: input.enrollmentEpoch,
    owner: input.owner,
    environmentId: input.environmentId,
    projectId: input.projectId,
    workspaceDigest: input.workspaceDigest,
    managed: input.managed,
    attestation: 'owner_personal',
    attestedAt: input.attestedAt
  }

  const signedBytes = workPhoneSignedBytes('ProjectAttestation', attestation)
  const keys = await signer.publicKeys()
  const { sig } = await signer.signIdentity(signedBytes)

  if (!verifyWorkPhoneDeviceSignature(keys.identity.spki, signedBytes, sig)) {
    throw new Error('project_attestation_signature_failed')
  }

  return { attestation, signature: sig }
}

/**
 * Pure §4 `personalScope()` computation — one scope function for read, reply, answer, and decide.
 *
 * A project is included if and only if:
 * 1. `managed` is false (C2 enforced locally regardless of Platform cache).
 * 2. A cached classification record exists for the exact `(owner, deviceServiceId, environmentId, projectId, workspaceDigest)`
 *    with `classification === 'personal'` and `basis === 'owner_attested'`.
 * 3. The owner's phone switch is ON for the exact `(projectId, workspaceDigest)`.
 *
 * Returns a sorted, deduplicated list of eligible `projectIds`.
 */
export function computePersonalScope(context: PersonalScopeContext): string[] {
  if (
    context.managed ||
    !isLowercaseUuid(context.owner) ||
    !isLowercaseUuid(context.deviceServiceId) ||
    !isLowercaseUuid(context.environmentId)
  ) {
    return []
  }

  const switchDigests = new Map<string, string>()

  for (const row of context.phoneSwitches) {
    if (OPAQUE_PROJECT_ID_RE.test(row.projectId) && isSha256Hex(row.workspaceDigest)) {
      switchDigests.set(row.projectId, row.workspaceDigest)
    }
  }

  // Group records by projectId; if multiple records exist for the same tuple, take the highest generation
  // (organization overrides raise generation and supersede earlier personal rows).
  const latestByProject = new Map<string, WorkProjectClassificationRecord>()

  for (const record of context.classifications) {
    if (
      record.owner !== context.owner ||
      record.deviceServiceId !== context.deviceServiceId ||
      record.environmentId !== context.environmentId ||
      !OPAQUE_PROJECT_ID_RE.test(record.projectId) ||
      !isSha256Hex(record.workspaceDigest) ||
      !isValidClassificationPair(record.classification, record.basis) ||
      !Number.isSafeInteger(record.generation) ||
      record.generation < 0
    ) {
      continue
    }

    const existing = latestByProject.get(record.projectId)

    if (!existing || record.generation >= existing.generation) {
      latestByProject.set(record.projectId, record)
    }
  }

  const eligible = new Set<string>()

  for (const project of context.currentProjects) {
    if (!OPAQUE_PROJECT_ID_RE.test(project.projectId) || !isSha256Hex(project.workspaceDigest)) {
      continue
    }

    const enabledDigest = switchDigests.get(project.projectId)

    if (enabledDigest !== project.workspaceDigest) {
      continue
    }

    const classification = latestByProject.get(project.projectId)

    if (
      !classification ||
      classification.workspaceDigest !== project.workspaceDigest ||
      classification.classification !== 'personal' ||
      classification.basis !== 'owner_attested'
    ) {
      continue
    }

    eligible.add(project.projectId)
  }

  return [...eligible].sort()
}

export interface ClassificationBinding {
  accountKey: string
  owner: string
  deviceServiceId: string
  environmentId: string
}

interface PersistedSwitchesState {
  version: 1
  accountKey: string
  owner: string
  deviceServiceId: string
  environmentId: string
  switches: PhoneProjectSwitchRow[]
}

function sameBinding(a: ClassificationBinding, b: ClassificationBinding): boolean {
  return (
    a.accountKey === b.accountKey &&
    a.owner === b.owner &&
    a.deviceServiceId === b.deviceServiceId &&
    a.environmentId === b.environmentId
  )
}

function parsePersistedSwitches(raw: string | undefined, expected: ClassificationBinding): PhoneProjectSwitchRow[] {
  if (!raw) {
    return []
  }

  try {
    const parsed = JSON.parse(raw) as Partial<PersistedSwitchesState>

    if (
      parsed.version !== 1 ||
      parsed.accountKey !== expected.accountKey ||
      parsed.owner !== expected.owner ||
      parsed.deviceServiceId !== expected.deviceServiceId ||
      parsed.environmentId !== expected.environmentId ||
      !Array.isArray(parsed.switches)
    ) {
      return []
    }

    const dedup = new Map<string, string>()

    for (const item of parsed.switches) {
      if (
        item &&
        typeof item === 'object' &&
        typeof item.projectId === 'string' &&
        OPAQUE_PROJECT_ID_RE.test(item.projectId) &&
        typeof item.workspaceDigest === 'string' &&
        isSha256Hex(item.workspaceDigest)
      ) {
        dedup.set(item.projectId, item.workspaceDigest)
      }
    }

    return [...dedup.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([projectId, workspaceDigest]) => ({ projectId, workspaceDigest }))
  } catch {
    return []
  }
}

export function parsePlatformClassificationRecord(
  value: unknown,
  owner: string
): WorkProjectClassificationRecord | null {
  if (!value || typeof value !== 'object' || !isLowercaseUuid(owner)) {
    return null
  }

  const row = value as Record<string, unknown>

  const attestedAt =
    row.attestedAt === null
      ? null
      : typeof row.attestedAt === 'string'
        ? row.attestedAt
        : undefined

  if (
    !isLowercaseUuid(row.deviceServiceId) ||
    !isLowercaseUuid(row.environmentId) ||
    typeof row.projectId !== 'string' ||
    !OPAQUE_PROJECT_ID_RE.test(row.projectId) ||
    !isSha256Hex(row.workspaceDigest) ||
    !isValidClassificationPair(row.classification, row.basis) ||
    typeof row.generation !== 'number' ||
    !Number.isSafeInteger(row.generation) ||
    row.generation < 0 ||
    attestedAt === undefined ||
    typeof row.updatedAt !== 'string' ||
    row.updatedAt.length === 0
  ) {
    return null
  }

  return {
    owner,
    deviceServiceId: row.deviceServiceId,
    environmentId: row.environmentId,
    projectId: row.projectId,
    workspaceDigest: row.workspaceDigest,
    classification: row.classification,
    basis: row.basis as WorkPhoneClassificationBasis,
    generation: row.generation,
    attestedAt,
    updatedAt: row.updatedAt
  }
}

export interface WorkPhoneClassificationStoreOptions {
  store: SecretStore
  binding: ClassificationBinding
  managed?: boolean
  onChanged?(reason: 'classification' | 'phone_switches' | 'managed_policy' | 'account_binding'): void
}

/**
 * Per-account Desktop main-process custody for §4 classification cache, §7.4 phone switches,
 * Mac-local workspace digest secret, and `personalScope()`.
 */
export class WorkPhoneClassificationStore {
  private readonly store: SecretStore
  private bindingValue: ClassificationBinding
  private managedValue: boolean
  private classGenValue = 0
  private recordsByProject = new Map<string, WorkProjectClassificationRecord>()
  private switchesByProject = new Map<string, string>()
  private readonly onChanged?: WorkPhoneClassificationStoreOptions['onChanged']

  constructor(options: WorkPhoneClassificationStoreOptions) {
    this.store = options.store
    this.bindingValue = { ...options.binding }
    this.managedValue = options.managed === true
    this.onChanged = options.onChanged
    this.loadSwitchesFromStore()
  }

  get binding(): ClassificationBinding {
    return { ...this.bindingValue }
  }

  get classGen(): number {
    return this.classGenValue
  }

  get managed(): boolean {
    return this.managedValue
  }

  /** Retrieve or lazily create this account's Mac-local 32-byte HMAC secret for workspace digests. */
  workspaceDigestForRoot(canonicalWorkspaceRoot: string): string {
    let secret = this.store.get(WORKSPACE_SECRET_STORE_KEY)

    if (!secret) {
      secret = randomBytes(32).toString('base64url')
      this.store.set(WORKSPACE_SECRET_STORE_KEY, secret)
    }

    return computeWorkspaceDigest(Buffer.from(secret, 'base64url'), canonicalWorkspaceRoot)
  }

  setManaged(managed: boolean): boolean {
    if (this.managedValue === managed) {
      return false
    }

    this.managedValue = managed
    this.onChanged?.('managed_policy')

    return true
  }

  /**
   * Re-bind to a new `(accountKey, owner, deviceServiceId, environmentId)`.
   * Any binding change clears cached classifications and drops persisted switches.
   */
  reconcileBinding(next: ClassificationBinding): boolean {
    if (sameBinding(this.bindingValue, next)) {
      return false
    }

    this.bindingValue = { ...next }
    this.classGenValue = 0
    this.recordsByProject.clear()
    this.switchesByProject.clear()
    this.persistSwitches()
    this.onChanged?.('account_binding')

    return true
  }

  /** Update the classification cache from a `work_project_classifications_read` or `work_project_classify` answer. */
  setPlatformClassifications(records: readonly WorkProjectClassificationRecord[], generation: number): boolean {
    if (!Number.isSafeInteger(generation) || generation < 0) {
      throw new RangeError('invalid_classification_generation')
    }

    // Reject stale snapshots whose generation trails the current monotonic cache generation.
    if (generation < this.classGenValue) {
      return false
    }

    const nextMap = new Map<string, WorkProjectClassificationRecord>()
    let effectiveGeneration = generation

    for (const record of records) {
      if (
        record.owner !== this.bindingValue.owner ||
        record.deviceServiceId !== this.bindingValue.deviceServiceId ||
        record.environmentId !== this.bindingValue.environmentId ||
        !Number.isSafeInteger(record.generation) ||
        record.generation < 0 ||
        !isValidClassificationPair(record.classification, record.basis)
      ) {
        continue
      }

      if (record.generation > effectiveGeneration) {
        effectiveGeneration = record.generation
      }

      const existing = nextMap.get(record.projectId)

      if (!existing || record.generation > existing.generation) {
        nextMap.set(record.projectId, { ...record })
      }
    }

    // Reject any snapshot that regresses a cached project record's generation, or a same-generation
    // snapshot that drops or contradicts already-cached records.
    for (const [projectId, existing] of this.recordsByProject.entries()) {
      const candidate = nextMap.get(projectId)

      if (effectiveGeneration === this.classGenValue) {
        if (!candidate || candidate.generation < existing.generation) {
          return false
        }

        if (candidate.generation === existing.generation && !this.sameRecord(existing, candidate)) {
          return false
        }
      } else if (candidate && candidate.generation < existing.generation) {
        return false
      }
    }

    const changed =
      this.classGenValue !== effectiveGeneration || !this.sameRecordMap(this.recordsByProject, nextMap)

    this.classGenValue = effectiveGeneration
    this.recordsByProject = nextMap

    if (changed) {
      this.onChanged?.('classification')
    }

    return changed
  }

  /** Apply a single updated classification record (e.g. immediately after `work_project_classify`). */
  upsertPlatformRecord(record: WorkProjectClassificationRecord): boolean {
    if (
      record.owner !== this.bindingValue.owner ||
      record.deviceServiceId !== this.bindingValue.deviceServiceId ||
      record.environmentId !== this.bindingValue.environmentId ||
      !Number.isSafeInteger(record.generation) ||
      record.generation < 0 ||
      !isValidClassificationPair(record.classification, record.basis)
    ) {
      return false
    }

    // Reject stale single-record responses that trail the current cache generation or cannot
    // strictly advance an existing project's cached generation.
    if (record.generation < this.classGenValue) {
      return false
    }

    const existing = this.recordsByProject.get(record.projectId)

    if (existing && record.generation <= existing.generation) {
      return false
    }

    this.recordsByProject.set(record.projectId, { ...record })

    if (record.generation > this.classGenValue) {
      this.classGenValue = record.generation
    }

    this.onChanged?.('classification')

    return true
  }

  /** Current cached classification records. */
  classifications(): WorkProjectClassificationRecord[] {
    return [...this.recordsByProject.values()].map(record => ({ ...record }))
  }

  /** Current enabled phone switches (§7.4), default empty (all OFF). */
  phoneSwitches(): PhoneProjectSwitchRow[] {
    return [...this.switchesByProject.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([projectId, workspaceDigest]) => ({ projectId, workspaceDigest }))
  }

  isPhoneSwitchEnabled(projectId: string, workspaceDigest: string): boolean {
    return this.switchesByProject.get(projectId) === workspaceDigest
  }

  /** Toggle a project's phone switch (§7.4). Stored as `{ projectId, workspaceDigest }`. */
  setPhoneSwitch(projectId: string, workspaceDigest: string, enabled: boolean): boolean {
    if (!OPAQUE_PROJECT_ID_RE.test(projectId) || !isSha256Hex(workspaceDigest)) {
      throw new TypeError('invalid_phone_switch_input')
    }

    const previous = this.switchesByProject.get(projectId)

    if (enabled) {
      if (previous === workspaceDigest) {
        return false
      }

      this.switchesByProject.set(projectId, workspaceDigest)
    } else {
      if (previous === undefined) {
        return false
      }

      this.switchesByProject.delete(projectId)
    }

    this.persistSwitches()
    this.onChanged?.('phone_switches')

    return true
  }

  /**
   * Drop local classification cache and phone switch for a project whose workspace root changed,
   * that was deleted, or whose attestation was withdrawn (§4, §7.4).
   */
  clearProject(projectId: string): boolean {
    const hadRecord = this.recordsByProject.delete(projectId)
    const hadSwitch = this.switchesByProject.delete(projectId)

    if (hadSwitch) {
      this.persistSwitches()
    }

    if (hadRecord) {
      this.onChanged?.('classification')
    } else if (hadSwitch) {
      this.onChanged?.('phone_switches')
    }

    return hadRecord || hadSwitch
  }

  /**
   * Reconcile against the current live Work projects list: any project that disappeared or whose
   * `workspaceDigest` changed has its cached classification and phone switch dropped immediately (§4, §7.4).
   * Returns the IDs of projects that were invalidated so the caller can invoke `work_project_classification_clear`.
   */
  reconcileProjects(currentProjects: readonly CurrentWorkProject[]): string[] {
    const liveDigestById = new Map<string, string>()

    for (const project of currentProjects) {
      if (OPAQUE_PROJECT_ID_RE.test(project.projectId) && isSha256Hex(project.workspaceDigest)) {
        liveDigestById.set(project.projectId, project.workspaceDigest)
      }
    }

    const invalidated = new Set<string>()
    let recordsChanged = false
    let switchesChanged = false

    for (const [projectId, record] of [...this.recordsByProject.entries()]) {
      const liveDigest = liveDigestById.get(projectId)

      if (!liveDigest || liveDigest !== record.workspaceDigest) {
        this.recordsByProject.delete(projectId)
        invalidated.add(projectId)
        recordsChanged = true
      }
    }

    for (const [projectId, digest] of [...this.switchesByProject.entries()]) {
      const liveDigest = liveDigestById.get(projectId)

      if (!liveDigest || liveDigest !== digest) {
        this.switchesByProject.delete(projectId)
        invalidated.add(projectId)
        switchesChanged = true
      }
    }

    if (switchesChanged) {
      this.persistSwitches()
    }

    if (recordsChanged) {
      this.onChanged?.('classification')
    } else if (switchesChanged) {
      this.onChanged?.('phone_switches')
    }

    return [...invalidated].sort()
  }

  /** Compute `personalScope()` for the current live projects (§4). Identical across read/reply/answer/decide. */
  personalScope(currentProjects: readonly CurrentWorkProject[]): string[] {
    return computePersonalScope({
      owner: this.bindingValue.owner,
      deviceServiceId: this.bindingValue.deviceServiceId,
      environmentId: this.bindingValue.environmentId,
      managed: this.managedValue,
      currentProjects,
      classifications: this.classifications(),
      phoneSwitches: this.phoneSwitches()
    })
  }

  /** Erase all classification cache, switches, and workspace HMAC secret for S10 account deletion (§8.2). */
  erase(): void {
    this.classGenValue = 0
    this.recordsByProject.clear()
    this.switchesByProject.clear()
    this.store.delete(SWITCHES_STORE_KEY)
    this.store.delete(WORKSPACE_SECRET_STORE_KEY)
    this.onChanged?.('account_binding')
  }

  private loadSwitchesFromStore(): void {
    const rows = parsePersistedSwitches(this.store.get(SWITCHES_STORE_KEY), this.bindingValue)
    this.switchesByProject.clear()

    for (const row of rows) {
      this.switchesByProject.set(row.projectId, row.workspaceDigest)
    }
  }

  private persistSwitches(): void {
    const payload: PersistedSwitchesState = {
      version: 1,
      ...this.bindingValue,
      switches: this.phoneSwitches()
    }

    this.store.set(SWITCHES_STORE_KEY, JSON.stringify(payload))
  }

  private sameRecord(a: WorkProjectClassificationRecord, b: WorkProjectClassificationRecord): boolean {
    return (
      a.owner === b.owner &&
      a.deviceServiceId === b.deviceServiceId &&
      a.environmentId === b.environmentId &&
      a.workspaceDigest === b.workspaceDigest &&
      a.classification === b.classification &&
      a.basis === b.basis &&
      a.generation === b.generation
    )
  }

  private sameRecordMap(
    left: ReadonlyMap<string, WorkProjectClassificationRecord>,
    right: ReadonlyMap<string, WorkProjectClassificationRecord>
  ): boolean {
    if (left.size !== right.size) {
      return false
    }

    for (const [key, a] of left.entries()) {
      const b = right.get(key)

      if (!b || !this.sameRecord(a, b)) {
        return false
      }
    }

    return true
  }
}
