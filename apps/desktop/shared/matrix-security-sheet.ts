import type { MatrixIdentity, MatrixSnapshot } from './matrix'
import type {
  MatrixApprovalNumbers,
  MatrixApprovalView,
  MatrixSecurity,
  MatrixVerification
} from './matrix-security'
import type { MatrixSnapshotPatch, MatrixSnapshotUpdate } from './matrix-snapshot-lanes'

export const MATRIX_SECURITY_SHEET_URL = 'atum-matrix://security-sheet/matrix-security-sheet.html'
export const MATRIX_SECURITY_SHEET_ORIGIN = 'atum-matrix://security-sheet'

export const MATRIX_SECURITY_SHEET_CHANNELS = {
  read: 'matrix:security-sheet:read',
  action: 'matrix:security-sheet:action',
  changed: 'matrix:security-sheet:changed',
  close: 'matrix:security-sheet:close'
} as const

export type MatrixSecuritySheetIntent =
  | { kind: 'recoveryWriteDown' }
  | { kind: 'recoveryShow' }
  | { kind: 'recoveryCreate' }
  | { kind: 'recoveryRestore' }
  | { kind: 'verification'; id?: string }
  | { kind: 'approval' }

export type MatrixSecuritySheetOpenResult =
  | { status: 'opened'; operationId: string }
  | { status: 'unavailable'; code: string }

/**
 * Closed state payload delivered ONLY to the isolated, ephemeral modal security sheet.
 * Main binds every payload to the sheet's current main frame, owner, device, operation, token,
 * and expiry. Never delivered to the normal UI window.
 */
export type MatrixSecuritySheetView =
  | {
      version: 1
      token: string
      operationId: string
      expiresAt: number
      locale: string
      kind: 'recoveryWriteDown' | 'recoveryShow'
      key: string
      shownAt: number
      pending: boolean
      error?: string
    }
  | {
      version: 1
      token: string
      operationId: string
      expiresAt: number
      locale: string
      kind: 'recoveryCreate'
      created?: { id: string; key: string; shownAt: number }
      pending: boolean
      done?: boolean
      error?: string
    }
  | {
      version: 1
      token: string
      operationId: string
      expiresAt: number
      locale: string
      kind: 'recoveryRestore'
      keyStale?: true
      pending: boolean
      done?: boolean
      error?: string
    }
  | {
      version: 1
      token: string
      operationId: string
      expiresAt: number
      locale: string
      kind: 'verification'
      verification: MatrixVerification
      peerLabel: string
      pending: boolean
      error?: string
    }
  | {
      version: 1
      token: string
      operationId: string
      expiresAt: number
      locale: string
      kind: 'approval'
      approval: MatrixApprovalView
      pending: boolean
      error?: string
    }

export type MatrixSecuritySheetAction =
  | { kind: 'recoveryWritten' }
  | { kind: 'recoveryCreateKey' }
  | { kind: 'recoverySetUp'; id: string }
  | { kind: 'recoveryDiscard' }
  | { kind: 'recoveryRestore'; key: string }
  | { kind: 'verificationRespond'; id: string; action: 'accept' | 'start' | 'confirm' | 'mismatch' | 'cancel' }
  | { kind: 'approvalAccept' }
  | { kind: 'approvalPick'; index: 0 | 1 | 2 | null }
  | { kind: 'approvalConfirm' }
  | { kind: 'approvalDecline' }
  | { kind: 'approvalSignOut' }
  | { kind: 'approvalRetry' }
  | { kind: 'approvalDismiss' }
  | { kind: 'switchToRestore' }

export interface MatrixSecuritySheetActionRequest {
  version: 1
  token: string
  operationId: string
  action: MatrixSecuritySheetAction
}

export interface MatrixSecuritySheetBridge {
  read(): Promise<MatrixSecuritySheetView | null>
  action(request: MatrixSecuritySheetActionRequest): Promise<MatrixSecuritySheetView | null>
  subscribe(listener: (view: MatrixSecuritySheetView | null) => void): () => void
  close(token?: string, operationId?: string): Promise<void>
}

export interface MatrixUiSecuritySheetBridge {
  open(intent: MatrixSecuritySheetIntent): Promise<MatrixSecuritySheetOpenResult>
  cancel(): Promise<void>
}

function plainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) { return false }
  const proto = Object.getPrototypeOf(value)

  return proto === null || proto === Object.prototype
}

function hasOnlyAllowedKeys(obj: Record<string, unknown>, allowed: ReadonlySet<string>): boolean {
  const keys = Object.keys(obj)
  return keys.length === allowed.size && keys.every(key => allowed.has(key))
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isSafeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

const VERIFICATION_STATES: ReadonlySet<string> = new Set<MatrixVerification['state']>([
  'requested',
  'ready',
  'started',
  'compare',
  'done',
  'cancelled'
])

const APPROVAL_STATES: ReadonlySet<string> = new Set<MatrixApprovalView['state']>([
  'asked',
  'waiting',
  'compare',
  'unlocking',
  'done',
  'mismatch',
  'declined',
  'timeout',
  'failed'
])

const RECOVERY_STATES: ReadonlySet<string> = new Set<MatrixSecurity['recovery']>([
  'idle',
  'working',
  'ready',
  'failed'
])

const CANCEL_CODE_RE = /^[A-Za-z0-9._-]{1,64}$/

function sanitizeApprovalMarkerForUi(value: unknown): MatrixSecurity['approvalMarker'] {
  if (
    !plainRecord(value) ||
    typeof value.deviceId !== 'string' ||
    !isFiniteNumber(value.requestedAt) ||
    !isFiniteNumber(value.expiresAt)
  ) {
    return undefined
  }

  return {
    deviceId: value.deviceId,
    requestedAt: value.requestedAt,
    expiresAt: value.expiresAt
  }
}

function sanitizeUnverifiedDeviceForUi(
  value: unknown
): NonNullable<MatrixSecurity['unverifiedDevices']>[number] | undefined {
  if (!plainRecord(value) || typeof value.deviceId !== 'string' || !isFiniteNumber(value.lastSeenAt)) {
    return undefined
  }

  return {
    deviceId: value.deviceId,
    ...(typeof value.name === 'string' ? { name: value.name } : {}),
    lastSeenAt: value.lastSeenAt
  }
}

/**
 * Explicit allowlist for `MatrixVerification` in normal UI snapshots.
 * Strips `decimals` and `emoji` completely; never spreads SDK verification objects.
 */
export function sanitizeMatrixVerificationForUi(value: unknown): MatrixVerification | undefined {
  if (
    !plainRecord(value) ||
    typeof value.id !== 'string' ||
    typeof value.userId !== 'string' ||
    typeof value.deviceId !== 'string' ||
    typeof value.incoming !== 'boolean' ||
    typeof value.state !== 'string' ||
    !VERIFICATION_STATES.has(value.state)
  ) {
    return undefined
  }

  const flowId = typeof value.flowId === 'string' && value.flowId.length >= 1 ? value.flowId : undefined
  const cancelCode = typeof value.cancelCode === 'string' && CANCEL_CODE_RE.test(value.cancelCode) ? value.cancelCode : undefined
  const cancelledBy = value.cancelledBy === 'self' || value.cancelledBy === 'peer' ? value.cancelledBy : undefined

  return {
    id: value.id,
    userId: value.userId,
    deviceId: value.deviceId,
    incoming: value.incoming,
    state: value.state as MatrixVerification['state'],
    ...(flowId !== undefined ? { flowId } : {}),
    ...(cancelCode !== undefined ? { cancelCode } : {}),
    ...(cancelledBy !== undefined ? { cancelledBy } : {})
  }
}

/**
 * Explicit allowlist for `MatrixApprovalView` in normal UI snapshots.
 * Strips `numbers` and `choices` completely; never spreads approval objects.
 */
export function sanitizeMatrixApprovalForUi(value: unknown): MatrixApprovalView | undefined {
  if (
    !plainRecord(value) ||
    (value.role !== 'request' && value.role !== 'approve') ||
    typeof value.state !== 'string' ||
    !APPROVAL_STATES.has(value.state) ||
    !isFiniteNumber(value.since)
  ) {
    return undefined
  }

  const deviceName = typeof value.deviceName === 'string' && value.deviceName.length >= 1 ? value.deviceName : undefined
  const confirm = value.confirm === true ? true : undefined
  const picked = value.picked === true ? true : undefined
  const failure = value.failure === 'there' || value.failure === 'here' ? value.failure : undefined

  return {
    role: value.role,
    state: value.state as MatrixApprovalView['state'],
    since: value.since,
    ...(deviceName !== undefined ? { deviceName } : {}),
    ...(confirm !== undefined ? { confirm } : {}),
    ...(picked !== undefined ? { picked } : {}),
    ...(failure !== undefined ? { failure } : {})
  }
}

/**
 * Explicit allowlist for `MatrixSecurity` in normal UI snapshots.
 * Never spreads raw SDK security state into a UI snapshot; strips SAS `decimals`, `emoji`,
 * approval `numbers`, `choices`, and any unexpected/nested secret-bearing keys.
 */
export function sanitizeMatrixSecurityForUi(value: unknown): MatrixSecurity | undefined {
  if (!plainRecord(value)) {
    return undefined
  }

  const recovery: MatrixSecurity['recovery'] =
    typeof value.recovery === 'string' && RECOVERY_STATES.has(value.recovery)
      ? (value.recovery as MatrixSecurity['recovery'])
      : 'idle'
  const verification = sanitizeMatrixVerificationForUi(value.verification)
  const backupAvailable = typeof value.backupAvailable === 'boolean' ? value.backupAvailable : undefined
  const restored = isFiniteNumber(value.restored) ? value.restored : undefined
  const storage = value.storage === 'present' || value.storage === 'absent' ? value.storage : undefined
  const custody = value.custody === 'device' ? 'device' : undefined
  const kept = value.kept === true ? true : undefined
  const pendingRecovery = value.pendingRecovery === true ? true : undefined
  const approvalMarker = sanitizeApprovalMarkerForUi(value.approvalMarker)
  const approval = sanitizeMatrixApprovalForUi(value.approval)
  const icloud = value.icloud === 'on' || value.icloud === 'off' ? value.icloud : undefined
  const keyStale = value.keyStale === true ? true : undefined
  const identityChanges = isSafeInt(value.identityChanges) ? value.identityChanges : undefined
  const ownDevicesChanges = isSafeInt(value.ownDevicesChanges) ? value.ownDevicesChanges : undefined

  let unverifiedDevices: MatrixSecurity['unverifiedDevices']

  if (Array.isArray(value.unverifiedDevices)) {
    const devices: NonNullable<MatrixSecurity['unverifiedDevices']> = []

    for (const item of value.unverifiedDevices) {
      const sanitized = sanitizeUnverifiedDeviceForUi(item)

      if (sanitized) {
        devices.push(sanitized)
      }
    }

    if (devices.length > 0) {
      unverifiedDevices = devices
    }
  }

  return {
    recovery,
    ...(verification !== undefined ? { verification } : {}),
    ...(backupAvailable !== undefined ? { backupAvailable } : {}),
    ...(restored !== undefined ? { restored } : {}),
    ...(storage !== undefined ? { storage } : {}),
    ...(custody !== undefined ? { custody } : {}),
    ...(kept !== undefined ? { kept } : {}),
    ...(pendingRecovery !== undefined ? { pendingRecovery } : {}),
    ...(approvalMarker !== undefined ? { approvalMarker } : {}),
    ...(approval !== undefined ? { approval } : {}),
    ...(icloud !== undefined ? { icloud } : {}),
    ...(keyStale !== undefined ? { keyStale } : {}),
    ...(identityChanges !== undefined ? { identityChanges } : {}),
    ...(ownDevicesChanges !== undefined ? { ownDevicesChanges } : {}),
    ...(unverifiedDevices !== undefined ? { unverifiedDevices } : {})
  }
}

const FORBIDDEN_NESTED_SECRET_KEYS = new Set<string>([
  'decimals',
  'numbers',
  'accessToken',
  'refreshToken',
  'storageKey',
  'ownerRecoveryKey',
  'recoveryKey'
])

/**
 * Recursively strips any forbidden SAS / approval / credential fields from nested structures
 * before they can reach the normal UI window. Preserves object identity when clean.
 */
export function stripNestedUiSecrets<T>(value: T, depth = 0, parent = ''): T {
  if (value === null || typeof value !== 'object' || ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
    return value
  }

  // Snapshot contracts are shallow, acyclic records. Never return an unexamined subtree.
  if (depth > 48) {
    throw new Error('matrix_invalid_snapshot')
  }

  if (Array.isArray(value)) {
    let copy: unknown[] | undefined
    value.forEach((item, index) => {
      const next = stripNestedUiSecrets(item, depth + 1, parent)
      if (next !== item) {
        copy ??= value.slice()
        copy[index] = next
      }
    })

    return (copy ?? value) as T
  }

  const record = value as Record<string, unknown>
  let copy: Record<string, unknown> | undefined
  for (const key of Object.keys(record)) {
    const item = record[key]
    // Keep custom status and model/clarification choices, never SAS arrays.
    const statusEmoji = parent !== 'verification' && typeof record.dnd === 'boolean' && typeof item === 'string'
    const displayChoices = parent !== 'approval' && Array.isArray(item) && (
      (record.kind === 'clarify' && item.every(choice => typeof choice === 'string')) ||
      (typeof record.recommended === 'string' && item.every(plainRecord))
    )
    if ((key === 'emoji' && !statusEmoji) || (key === 'choices' && !displayChoices) ||
        FORBIDDEN_NESTED_SECRET_KEYS.has(key) || (key === 'kept' && item !== null && typeof item === 'object') || key === '__proto__') {
      copy ??= { ...record }
      delete copy[key]
      continue
    }

    const next = stripNestedUiSecrets(item, depth + 1, key)
    if (next !== item) {
      copy ??= { ...record }
      copy[key] = next
    }
  }

  return (copy ?? value) as T
}

/**
 * Sanitizes a full `MatrixSnapshot` before any normal UI delivery (full, resync, pull, cached restore).
 */
export function sanitizeMatrixSnapshotForUi(snapshot: MatrixSnapshot): MatrixSnapshot {
  const security = snapshot.security ? sanitizeMatrixSecurityForUi(snapshot.security) : undefined
  const stripped = stripNestedUiSecrets(snapshot)

  if (security === stripped.security) {
    return stripped
  }

  return {
    ...stripped,
    ...(security ? { security } : { security: undefined })
  }
}

function sanitizePatchForUi(patch: MatrixSnapshotPatch | undefined): MatrixSnapshotPatch | undefined {
  if (!patch) {
    return undefined
  }

  const nextSet: Record<string, unknown> = {}

  for (const key of Object.keys(patch.set)) {
    const raw = (patch.set as Record<string, unknown>)[key]

    if (key === 'security') {
      const safe = sanitizeMatrixSecurityForUi(raw)

      if (safe) {
        nextSet.security = safe
      }
    } else if (!FORBIDDEN_NESTED_SECRET_KEYS.has(key)) {
      nextSet[key] = stripNestedUiSecrets(raw)
    }
  }

  return {
    set: nextSet as Partial<MatrixSnapshot>,
    ...(patch.unset ? { unset: [...patch.unset] } : {})
  }
}

/**
 * Sanitizes any `MatrixSnapshotUpdate` (full or delta) before delivery to normal UI.
 */
export function sanitizeMatrixSnapshotUpdateForUi(update: MatrixSnapshotUpdate): MatrixSnapshotUpdate {
  if (update.kind === 'full') {
    return {
      ...update,
      snapshot: sanitizeMatrixSnapshotForUi(update.snapshot)
    }
  }

  return {
    ...update,
    ...(update.ephemeral ? { ephemeral: stripNestedUiSecrets(update.ephemeral) } : {}),
    ...(update.roster ? { roster: sanitizePatchForUi(update.roster) } : {}),
    ...(update.openRoom ? { openRoom: sanitizePatchForUi(update.openRoom) } : {})
  }
}

const KIND_ONLY_KEYS: ReadonlySet<string> = new Set(['kind'])
const VERIFICATION_INTENT_KEYS: ReadonlySet<string> = new Set(['kind', 'id'])
const ACTION_REQUEST_KEYS: ReadonlySet<string> = new Set(['version', 'token', 'operationId', 'action'])
const RECOVERY_SET_UP_KEYS: ReadonlySet<string> = new Set(['kind', 'id'])
const RECOVERY_RESTORE_KEYS: ReadonlySet<string> = new Set(['kind', 'key'])
const VERIFICATION_RESPOND_KEYS: ReadonlySet<string> = new Set(['kind', 'id', 'action'])
const APPROVAL_PICK_KEYS: ReadonlySet<string> = new Set(['kind', 'index'])

const NO_ARG_INTENT_KINDS: ReadonlySet<string> = new Set([
  'recoveryWriteDown',
  'recoveryShow',
  'recoveryCreate',
  'recoveryRestore',
  'approval'
])

const NO_ARG_ACTION_KINDS: ReadonlySet<string> = new Set([
  'recoveryWritten',
  'recoveryCreateKey',
  'recoveryDiscard',
  'approvalAccept',
  'approvalConfirm',
  'approvalDecline',
  'approvalSignOut',
  'approvalRetry',
  'approvalDismiss',
  'switchToRestore'
])

const VERIFICATION_RESPOND_ACTIONS: ReadonlySet<string> = new Set([
  'accept',
  'start',
  'confirm',
  'mismatch',
  'cancel'
])

function parseMatrixSecuritySheetAction(value: unknown): MatrixSecuritySheetAction {
  if (!plainRecord(value) || typeof value.kind !== 'string') {
    throw new Error('matrix_security_sheet_invalid')
  }

  if (NO_ARG_ACTION_KINDS.has(value.kind)) {
    if (!hasOnlyAllowedKeys(value, KIND_ONLY_KEYS)) {
      throw new Error('matrix_security_sheet_invalid')
    }

    return { kind: value.kind } as MatrixSecuritySheetAction
  }

  if (value.kind === 'recoverySetUp') {
    if (
      !hasOnlyAllowedKeys(value, RECOVERY_SET_UP_KEYS) ||
      typeof value.id !== 'string' ||
      value.id.length < 1 ||
      value.id.length > 100
    ) {
      throw new Error('matrix_security_sheet_invalid')
    }

    return { kind: 'recoverySetUp', id: value.id }
  }

  if (value.kind === 'recoveryRestore') {
    if (
      !hasOnlyAllowedKeys(value, RECOVERY_RESTORE_KEYS) ||
      typeof value.key !== 'string' ||
      value.key.length > 256 ||
      value.key.trim().length === 0
    ) {
      throw new Error('matrix_security_sheet_invalid')
    }

    return { kind: 'recoveryRestore', key: value.key }
  }

  if (value.kind === 'verificationRespond') {
    if (
      !hasOnlyAllowedKeys(value, VERIFICATION_RESPOND_KEYS) ||
      typeof value.id !== 'string' ||
      value.id.length < 1 ||
      value.id.length > 100 ||
      typeof value.action !== 'string' ||
      !VERIFICATION_RESPOND_ACTIONS.has(value.action)
    ) {
      throw new Error('matrix_security_sheet_invalid')
    }

    return {
      kind: 'verificationRespond',
      id: value.id,
      action: value.action as Extract<MatrixSecuritySheetAction, { kind: 'verificationRespond' }>['action']
    }
  }

  if (value.kind === 'approvalPick') {
    if (!hasOnlyAllowedKeys(value, APPROVAL_PICK_KEYS)) {
      throw new Error('matrix_security_sheet_invalid')
    }

    const { index } = value

    if (index === null) {
      return { kind: 'approvalPick', index: null }
    }

    if (index === 0 || index === 1 || index === 2) {
      return { kind: 'approvalPick', index }
    }

    throw new Error('matrix_security_sheet_invalid')
  }

  throw new Error('matrix_security_sheet_invalid')
}

/** Validates a normal-UI intent to open the isolated local security sheet. */
export function parseMatrixSecuritySheetIntent(value: unknown): MatrixSecuritySheetIntent {
  if (!plainRecord(value) || typeof value.kind !== 'string') {
    throw new Error('matrix_security_sheet_invalid')
  }

  if (NO_ARG_INTENT_KINDS.has(value.kind)) {
    if (!hasOnlyAllowedKeys(value, KIND_ONLY_KEYS)) {
      throw new Error('matrix_security_sheet_invalid')
    }

    return { kind: value.kind } as MatrixSecuritySheetIntent
  }

  if (value.kind === 'verification') {
    if (!hasOnlyAllowedKeys(value, Object.hasOwn(value, 'id') ? VERIFICATION_INTENT_KEYS : KIND_ONLY_KEYS)) {
      throw new Error('matrix_security_sheet_invalid')
    }

    if (!Object.hasOwn(value, 'id') || value.id === undefined) {
      return { kind: 'verification' }
    }

    if (typeof value.id !== 'string' || value.id.length < 1 || value.id.length > 100) {
      throw new Error('matrix_security_sheet_invalid')
    }

    return { kind: 'verification', id: value.id }
  }

  throw new Error('matrix_security_sheet_invalid')
}

/** Validates a closed action request sent from the isolated security sheet to main. */
export function parseMatrixSecuritySheetActionRequest(value: unknown): MatrixSecuritySheetActionRequest {
  if (
    !plainRecord(value) ||
    !hasOnlyAllowedKeys(value, ACTION_REQUEST_KEYS) ||
    value.version !== 1 ||
    typeof value.token !== 'string' ||
    value.token.length < 16 ||
    value.token.length > 128 ||
    typeof value.operationId !== 'string' ||
    value.operationId.length < 8 ||
    value.operationId.length > 128
  ) {
    throw new Error('matrix_security_sheet_invalid')
  }

  return {
    version: 1,
    token: value.token,
    operationId: value.operationId,
    action: parseMatrixSecuritySheetAction(value.action)
  }
}

/** Validates an owner/device tuple for binding a security sheet session. */
export function sameSecuritySheetOwner(left: MatrixIdentity | null | undefined, right: MatrixIdentity | null | undefined): boolean {
  return Boolean(left && right && left.userId === right.userId && left.deviceId === right.deviceId)
}

export type { MatrixApprovalNumbers }
