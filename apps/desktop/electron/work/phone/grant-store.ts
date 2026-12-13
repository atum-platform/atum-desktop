import { randomUUID } from 'node:crypto'

import type { SecretStore } from '../sidecar/t3-mcp-session'

import {
  isLowercaseUuid,
  isValidP256SpkiB64u,
  isWorkPhonePurpose,
  KEY_ID_RE,
  workPhoneKeyIdFromB64u,
  type WorkPhonePurpose
} from './protocol'

export const WORK_PHONE_GRANTS_STORE_KEY = 'work-phone-grants-v1' as const
const GRANTS_STORE_KEY = WORK_PHONE_GRANTS_STORE_KEY

const PURPOSE_ORDER: Readonly<Record<WorkPhonePurpose, number>> = {
  read: 0,
  reply: 1,
  decide: 2
}

export interface WorkPhoneGrantBinding {
  owner: string
  accountKey: string
  deviceServiceId: string
  enrollmentEpoch: number
  environmentKeyId: string
}

export interface WorkPhoneGrantRow {
  grantId: string
  owner: string
  accountKey: string
  deviceServiceId: string
  enrollmentEpoch: number
  environmentKeyId: string
  phoneId: string
  phoneEpoch: number
  identityKey: string
  approvalKey: string
  purpose: WorkPhonePurpose
  generation: number
  createdAt: number
}

export interface WorkPhoneStatementGrant {
  phoneId: string
  phoneEpoch: number
  purpose: WorkPhonePurpose
  generation: number
}

export interface WorkPhoneDirectoryEntry {
  phoneId: string
  displayName?: string
  identityKey: string
  identityKeyId?: string
  approvalKey: string
  approvalKeyId?: string
  epoch: number
  state: 'active' | 'revoked' | string
}

interface PersistedGrantStore {
  version: 1
  binding: WorkPhoneGrantBinding
  generation: number
  rows: WorkPhoneGrantRow[]
}

function isValidBinding(binding: WorkPhoneGrantBinding): boolean {
  return (
    isLowercaseUuid(binding.owner) &&
    typeof binding.accountKey === 'string' &&
    binding.accountKey.trim().length > 0 &&
    isLowercaseUuid(binding.deviceServiceId) &&
    Number.isSafeInteger(binding.enrollmentEpoch) &&
    binding.enrollmentEpoch >= 1 &&
    typeof binding.environmentKeyId === 'string' &&
    KEY_ID_RE.test(binding.environmentKeyId)
  )
}

function sameBinding(a: WorkPhoneGrantBinding, b: WorkPhoneGrantBinding): boolean {
  return (
    a.owner === b.owner &&
    a.accountKey === b.accountKey &&
    a.deviceServiceId === b.deviceServiceId &&
    a.enrollmentEpoch === b.enrollmentEpoch &&
    a.environmentKeyId === b.environmentKeyId
  )
}

function rowKey(phoneId: string, purpose: WorkPhonePurpose): string {
  return `${phoneId}\0${purpose}`
}

function parseGrantRow(value: unknown, expected: WorkPhoneGrantBinding): WorkPhoneGrantRow | null {
  if (!value || typeof value !== 'object') {
    return null
  }

  const row = value as Record<string, unknown>

  if (
    !isLowercaseUuid(row.grantId) ||
    row.owner !== expected.owner ||
    row.accountKey !== expected.accountKey ||
    row.deviceServiceId !== expected.deviceServiceId ||
    row.enrollmentEpoch !== expected.enrollmentEpoch ||
    row.environmentKeyId !== expected.environmentKeyId ||
    !isLowercaseUuid(row.phoneId) ||
    typeof row.phoneEpoch !== 'number' ||
    !Number.isSafeInteger(row.phoneEpoch) ||
    row.phoneEpoch < 1 ||
    typeof row.identityKey !== 'string' ||
    !isValidP256SpkiB64u(row.identityKey) ||
    typeof row.approvalKey !== 'string' ||
    !isValidP256SpkiB64u(row.approvalKey) ||
    row.identityKey === row.approvalKey ||
    !isWorkPhonePurpose(row.purpose) ||
    typeof row.generation !== 'number' ||
    !Number.isSafeInteger(row.generation) ||
    row.generation < 1 ||
    typeof row.createdAt !== 'number' ||
    !Number.isSafeInteger(row.createdAt) ||
    row.createdAt < 0
  ) {
    return null
  }

  return {
    grantId: row.grantId,
    owner: row.owner,
    accountKey: row.accountKey,
    deviceServiceId: row.deviceServiceId,
    enrollmentEpoch: row.enrollmentEpoch,
    environmentKeyId: row.environmentKeyId,
    phoneId: row.phoneId,
    phoneEpoch: row.phoneEpoch,
    identityKey: row.identityKey,
    approvalKey: row.approvalKey,
    purpose: row.purpose,
    generation: row.generation,
    createdAt: row.createdAt
  }
}

export interface WorkPhoneGrantStoreOptions {
  store: SecretStore
  binding: WorkPhoneGrantBinding
  now?: () => number
  onChanged?(reason: 'grants' | 'account_binding' | 'enrollment_epoch'): void
}

/**
 * Sealed per-account grant store inside the existing Work secret store (§7.2).
 *
 * Rows are bound to `(owner, accountKey, deviceServiceId, enrollmentEpoch, environmentKeyId)`.
 * Any change to account, owner, deviceServiceId, enrollmentEpoch, environmentKeyId, or a phone's
 * epoch immediately deletes affected rows and raises `generation`.
 */
export class WorkPhoneGrantStore {
  private readonly store: SecretStore
  private readonly now: () => number
  private readonly onChanged?: WorkPhoneGrantStoreOptions['onChanged']
  private bindingValue: WorkPhoneGrantBinding
  private generationValue = 0
  private readonly rowsByKey = new Map<string, WorkPhoneGrantRow>()

  constructor(options: WorkPhoneGrantStoreOptions) {
    if (!isValidBinding(options.binding)) {
      throw new TypeError('invalid_work_phone_grant_binding')
    }

    this.store = options.store
    this.now = options.now ?? Date.now
    this.onChanged = options.onChanged
    this.bindingValue = { ...options.binding }
    this.loadFromStore()
  }

  get binding(): WorkPhoneGrantBinding {
    return { ...this.bindingValue }
  }

  get generation(): number {
    return this.generationValue
  }

  /**
   * Re-check binding against current account, deviceServiceId, enrollmentEpoch, and environmentKeyId.
   * Any change deletes all existing grant rows immediately (§7.2).
   */
  reconcileBinding(next: WorkPhoneGrantBinding): boolean {
    if (!isValidBinding(next)) {
      throw new TypeError('invalid_work_phone_grant_binding')
    }

    if (sameBinding(this.bindingValue, next)) {
      return false
    }

    const epochChanged =
      this.bindingValue.enrollmentEpoch !== next.enrollmentEpoch &&
      this.bindingValue.accountKey === next.accountKey &&
      this.bindingValue.owner === next.owner &&
      this.bindingValue.deviceServiceId === next.deviceServiceId

    const hadRows = this.rowsByKey.size > 0
    this.bindingValue = { ...next }
    this.rowsByKey.clear()

    if (hadRows) {
      this.generationValue += 1
    }

    this.persist()
    this.onChanged?.(epochChanged ? 'enrollment_epoch' : 'account_binding')

    return true
  }

  /** Return all currently active grant rows for this binding, sorted deterministically. */
  list(): WorkPhoneGrantRow[] {
    return [...this.rowsByKey.values()]
      .sort((a, b) => a.phoneId.localeCompare(b.phoneId) || PURPOSE_ORDER[a.purpose] - PURPOSE_ORDER[b.purpose])
      .map(row => ({ ...row }))
  }

  /** Deterministic grants projection for `HostStatement.grants` (§7.1). */
  statementGrants(): WorkPhoneStatementGrant[] {
    return this.list().map(row => ({
      phoneId: row.phoneId,
      phoneEpoch: row.phoneEpoch,
      purpose: row.purpose,
      generation: row.generation
    }))
  }

  /**
   * Grant a paired phone its selected purposes (`read` is strictly required when granting any purpose; §7.2).
   * If the phone's `phoneEpoch` changed, prior rows for that phone are deleted and replaced.
   * Calling with an empty `purposes` list removes all rows for that phone.
   */
  setPhoneGrants(input: {
    phoneId: string
    phoneEpoch: number
    identityKey: string
    approvalKey: string
    purposes: readonly WorkPhonePurpose[]
  }): WorkPhoneGrantRow[] {
    if (
      !isLowercaseUuid(input.phoneId) ||
      !Number.isSafeInteger(input.phoneEpoch) ||
      input.phoneEpoch < 1 ||
      !isValidP256SpkiB64u(input.identityKey) ||
      !isValidP256SpkiB64u(input.approvalKey) ||
      input.identityKey === input.approvalKey
    ) {
      throw new TypeError('invalid_phone_grant_input')
    }

    const uniquePurposes = new Set<WorkPhonePurpose>()

    for (const purpose of input.purposes) {
      if (!isWorkPhonePurpose(purpose)) {
        throw new TypeError(`invalid_phone_grant_purpose:${String(purpose)}`)
      }

      uniquePurposes.add(purpose)
    }

    if (uniquePurposes.size === 0) {
      this.removePhone(input.phoneId)

      return []
    }

    // §7.2: Read is required whenever pairing/granting a phone.
    if (!uniquePurposes.has('read')) {
      throw new TypeError('read_purpose_required')
    }

    // Delete any existing rows for this phone (including any stale phoneEpoch rows).
    for (const [key, existing] of [...this.rowsByKey.entries()]) {
      if (existing.phoneId === input.phoneId) {
        this.rowsByKey.delete(key)
      }
    }

    this.generationValue += 1
    const generation = this.generationValue
    const createdAt = this.now()
    const created: WorkPhoneGrantRow[] = []

    const sortedPurposes = [...uniquePurposes].sort((a, b) => PURPOSE_ORDER[a] - PURPOSE_ORDER[b])

    for (const purpose of sortedPurposes) {
      const row: WorkPhoneGrantRow = {
        grantId: randomUUID(),
        owner: this.bindingValue.owner,
        accountKey: this.bindingValue.accountKey,
        deviceServiceId: this.bindingValue.deviceServiceId,
        enrollmentEpoch: this.bindingValue.enrollmentEpoch,
        environmentKeyId: this.bindingValue.environmentKeyId,
        phoneId: input.phoneId,
        phoneEpoch: input.phoneEpoch,
        identityKey: input.identityKey,
        approvalKey: input.approvalKey,
        purpose,
        generation,
        createdAt
      }

      this.rowsByKey.set(rowKey(input.phoneId, purpose), row)
      created.push({ ...row })
    }

    this.persist()
    this.onChanged?.('grants')

    return created
  }

  /** Remove all grants for a phone, raising `generation` (§7.2). */
  removePhone(phoneId: string): boolean {
    let removed = false

    for (const [key, row] of [...this.rowsByKey.entries()]) {
      if (row.phoneId === phoneId) {
        this.rowsByKey.delete(key)
        removed = true
      }
    }

    if (!removed) {
      return false
    }

    this.generationValue += 1
    this.persist()
    this.onChanged?.('grants')

    return true
  }

  /**
   * Reconcile against `work_phone_directory_read` (§7.2):
   * deletes rows for phones absent from the directory, revoked, whose `phoneEpoch` changed,
   * or whose identity/approval keys changed. Raises `generation` if any row was removed.
   */
  reconcileDirectory(directoryPhones: readonly WorkPhoneDirectoryEntry[]): string[] {
    const activeById = new Map<string, WorkPhoneDirectoryEntry>()

    for (const phone of directoryPhones) {
      if (
        phone.state === 'active' &&
        isLowercaseUuid(phone.phoneId) &&
        Number.isSafeInteger(phone.epoch) &&
        phone.epoch >= 1 &&
        isValidP256SpkiB64u(phone.identityKey) &&
        isValidP256SpkiB64u(phone.approvalKey)
      ) {
        activeById.set(phone.phoneId, phone)
      }
    }

    const removedPhones = new Set<string>()

    for (const [key, row] of [...this.rowsByKey.entries()]) {
      const live = activeById.get(row.phoneId)

      const valid =
        Boolean(live) &&
        live!.epoch === row.phoneEpoch &&
        live!.identityKey === row.identityKey &&
        live!.approvalKey === row.approvalKey

      if (!valid) {
        this.rowsByKey.delete(key)
        removedPhones.add(row.phoneId)
      }
    }

    if (removedPhones.size === 0) {
      return []
    }

    this.generationValue += 1
    this.persist()
    this.onChanged?.('grants')

    return [...removedPhones].sort()
  }

  /** Look up a matching grant row for `(phoneId, phoneEpoch, purpose)` (§7.3 step 4). */
  findGrant(phoneId: string, phoneEpoch: number, purpose: WorkPhonePurpose): WorkPhoneGrantRow | undefined {
    const row = this.rowsByKey.get(rowKey(phoneId, purpose))

    if (!row || row.phoneEpoch !== phoneEpoch) {
      return undefined
    }

    return { ...row }
  }

  /** Derive the stored identity key ID (`cnf.jkt` comparison in §7.3 step 4). */
  identityKeyId(row: WorkPhoneGrantRow): string | null {
    return workPhoneKeyIdFromB64u(row.identityKey)
  }

  /** Return `{ reply, decide }` action-grant hints for `(phoneId, phoneEpoch)` (§7.3). */
  grantedActions(phoneId: string, phoneEpoch: number): { reply: boolean; decide: boolean } {
    return {
      reply: Boolean(this.findGrant(phoneId, phoneEpoch, 'reply')),
      decide: Boolean(this.findGrant(phoneId, phoneEpoch, 'decide'))
    }
  }

  /** Delete all grant rows immediately (e.g. sign-out, revoke, unlink), raising `generation` if non-empty. */
  clearAll(): boolean {
    if (this.rowsByKey.size === 0) {
      return false
    }

    this.rowsByKey.clear()
    this.generationValue += 1

    try {
      this.persist()
    } finally {
      this.onChanged?.('grants')
    }

    return true
  }

  /** Completely erase the sealed grant entry from the secret store (S10 account deletion, §8.2). */
  erase(): void {
    this.rowsByKey.clear()
    this.generationValue = 0
    this.store.delete(GRANTS_STORE_KEY)
    this.onChanged?.('account_binding')
  }

  private loadFromStore(): void {
    const raw = this.store.get(GRANTS_STORE_KEY)

    if (!raw) {
      return
    }

    try {
      const parsed = JSON.parse(raw) as Partial<PersistedGrantStore>

      if (
        parsed.version !== 1 ||
        !parsed.binding ||
        typeof parsed.generation !== 'number' ||
        !Number.isSafeInteger(parsed.generation) ||
        parsed.generation < 0 ||
        !Array.isArray(parsed.rows)
      ) {
        // Corrupt or invalid payload: fail closed and wipe.
        this.rowsByKey.clear()
        this.persist()

        return
      }

      this.generationValue = parsed.generation

      if (!sameBinding(parsed.binding, this.bindingValue)) {
        // §7.2: Change to account, owner, device, epoch, or environment key deletes all rows.
        this.rowsByKey.clear()

        if (parsed.rows.length > 0) {
          this.generationValue += 1
        }

        this.persist()

        return
      }

      const byPhone = new Map<string, WorkPhoneGrantRow[]>()

      for (const candidate of parsed.rows) {
        const row = parseGrantRow(candidate, this.bindingValue)

        if (!row) {
          continue
        }

        const bucket = byPhone.get(row.phoneId) ?? []
        bucket.push(row)
        byPhone.set(row.phoneId, bucket)
      }

      // Enforce invariant: a phone with reply/decide MUST have a matching read row at the same epoch.
      for (const rows of byPhone.values()) {
        const readRow = rows.find(item => item.purpose === 'read')

        if (!readRow) {
          continue
        }

        for (const row of rows) {
          if (
            row.phoneEpoch === readRow.phoneEpoch &&
            row.identityKey === readRow.identityKey &&
            row.approvalKey === readRow.approvalKey
          ) {
            this.rowsByKey.set(rowKey(row.phoneId, row.purpose), row)
          }
        }
      }
    } catch {
      // Fail closed on unparseable store contents.
      this.rowsByKey.clear()
    }
  }

  private persist(): void {
    const payload: PersistedGrantStore = {
      version: 1,
      binding: { ...this.bindingValue },
      generation: this.generationValue,
      rows: this.list()
    }

    this.store.set(GRANTS_STORE_KEY, JSON.stringify(payload))
  }
}
