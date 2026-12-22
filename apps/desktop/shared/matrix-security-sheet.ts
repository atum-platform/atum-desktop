import type { MatrixIdentity, MatrixSnapshot } from './matrix'
import type {
  MatrixApprovalFailure,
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

const APPROVAL_ROLES = new Set<MatrixApprovalView['role']>(['request', 'approve'])
const APPROVAL_STATES = new Set<MatrixApprovalView['state']>([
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
const APPROVAL_FAILURES = new Set<MatrixApprovalFailure>(['there', 'here'])
const VERIFICATION_STATES = new Set<MatrixVerification['state']>([
  'requested',
  'ready',
  'started',
  'compare',
  'done',
  'cancelled'
])
const RECOVERY_STATES = new Set<MatrixSecurity['recovery']>(['idle', 'working', 'ready', 'failed'])

function plainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Explicit allowlist for `MatrixVerification` in normal UI snapshots.
 * Strips `decimals` and `emoji` completely; never spreads SDK verification objects.
 */
export function sanitizeMatrixVerificationForUi(value: unknown): MatrixVerification | undefined {
  if (!plainRecord(value)) {
    return undefined
  }

  if (
    typeof value.id !== 'string' ||
    typeof value.userId !== 'string' ||
    typeof value.deviceId !== 'string' ||
    typeof value.incoming !== 'boolean' ||
    typeof value.state !== 'string' ||
    !VERIFICATION_STATES.has(value.state as MatrixVerification['state'])
  ) {
    return undefined
  }

  const out: MatrixVerification = {
    id: value.id,
    userId: value.userId,
    deviceId: value.deviceId,
    incoming: value.incoming,
    state: value.state as MatrixVerification['state']
  }

  if (typeof value.flowId === 'string' && value.flowId.length > 0) {
    out.flowId = value.flowId
  }

  if (typeof value.cancelCode === 'string' && /^[A-Za-z0-9._-]{1,64}$/.test(value.cancelCode)) {
    out.cancelCode = value.cancelCode
  }

  if (value.cancelledBy === 'self' || value.cancelledBy === 'peer') {
    out.cancelledBy = value.cancelledBy
  }

  return out
}

/**
 * Explicit allowlist for `MatrixApprovalView` in normal UI snapshots.
 * Strips `numbers` and `choices` completely; never spreads approval objects.
 */
export function sanitizeMatrixApprovalForUi(value: unknown): MatrixApprovalView | undefined {
  if (!plainRecord(value)) {
    return undefined
  }

  if (
    typeof value.role !== 'string' ||
    !APPROVAL_ROLES.has(value.role as MatrixApprovalView['role']) ||
    typeof value.state !== 'string' ||
    !APPROVAL_STATES.has(value.state as MatrixApprovalView['state']) ||
    typeof value.since !== 'number' ||
    !Number.isFinite(value.since)
  ) {
    return undefined
  }

  const out: MatrixApprovalView = {
    role: value.role as MatrixApprovalView['role'],
    state: value.state as MatrixApprovalView['state'],
    since: value.since
  }

  if (typeof value.deviceName === 'string' && value.deviceName.length > 0) {
    out.deviceName = value.deviceName
  }

  if (value.confirm === true) {
    out.confirm = true
  }

  if (value.picked === true) {
    out.picked = true
  }

  if (typeof value.failure === 'string' && APPROVAL_FAILURES.has(value.failure as MatrixApprovalFailure)) {
    out.failure = value.failure as MatrixApprovalFailure
  }

  return out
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

  const recovery =
    typeof value.recovery === 'string' && RECOVERY_STATES.has(value.recovery as MatrixSecurity['recovery'])
      ? (value.recovery as MatrixSecurity['recovery'])
      : 'idle'

  const out: MatrixSecurity = { recovery }

  const verification = sanitizeMatrixVerificationForUi(value.verification)

  if (verification) {
    out.verification = verification
  }

  if (typeof value.backupAvailable === 'boolean') {
    out.backupAvailable = value.backupAvailable
  }

  if (typeof value.restored === 'number' && Number.isFinite(value.restored)) {
    out.restored = value.restored
  }

  if (value.storage === 'present' || value.storage === 'absent') {
    out.storage = value.storage
  }

  if (value.custody === 'device') {
    out.custody = 'device'
  }

  if (value.kept === true) {
    out.kept = true
  }

  if (value.pendingRecovery === true) {
    out.pendingRecovery = true
  }

  if (plainRecord(value.approvalMarker)) {
    const marker = value.approvalMarker

    if (
      typeof marker.deviceId === 'string' &&
      typeof marker.requestedAt === 'number' &&
      Number.isFinite(marker.requestedAt) &&
      typeof marker.expiresAt === 'number' &&
      Number.isFinite(marker.expiresAt)
    ) {
      out.approvalMarker = {
        deviceId: marker.deviceId,
        requestedAt: marker.requestedAt,
        expiresAt: marker.expiresAt
      }
    }
  }

  const approval = sanitizeMatrixApprovalForUi(value.approval)

  if (approval) {
    out.approval = approval
  }

  if (value.icloud === 'on' || value.icloud === 'off') {
    out.icloud = value.icloud
  }

  if (value.keyStale === true) {
    out.keyStale = true
  }

  if (typeof value.identityChanges === 'number' && Number.isSafeInteger(value.identityChanges)) {
    out.identityChanges = value.identityChanges
  }

  if (typeof value.ownDevicesChanges === 'number' && Number.isSafeInteger(value.ownDevicesChanges)) {
    out.ownDevicesChanges = value.ownDevicesChanges
  }

  if (Array.isArray(value.unverifiedDevices)) {
    const devices = value.unverifiedDevices.flatMap(item => {
      if (
        !plainRecord(item) ||
        typeof item.deviceId !== 'string' ||
        typeof item.lastSeenAt !== 'number' ||
        !Number.isFinite(item.lastSeenAt)
      ) {
        return []
      }

      return [
        {
          deviceId: item.deviceId,
          ...(typeof item.name === 'string' ? { name: item.name } : {}),
          lastSeenAt: item.lastSeenAt
        }
      ]
    })

    if (devices.length > 0) {
      out.unverifiedDevices = devices
    }
  }

  return out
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
  if (depth > 48) throw new Error('matrix_invalid_snapshot')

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
        FORBIDDEN_NESTED_SECRET_KEYS.has(key) || (key === 'kept' && plainRecord(item)) || key === '__proto__') {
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

/** Validates a normal-UI intent to open the isolated local security sheet. */
export function parseMatrixSecuritySheetIntent(value: unknown): MatrixSecuritySheetIntent {
  if (!plainRecord(value) || typeof value.kind !== 'string') {
    throw new Error('matrix_security_sheet_invalid')
  }

  const keys = Object.keys(value)

  switch (value.kind) {
    case 'recoveryWriteDown':
    case 'recoveryShow':
    case 'recoveryCreate':
    case 'recoveryRestore':
    case 'approval':
      if (keys.length !== 1) {
        throw new Error('matrix_security_sheet_invalid')
      }

      return { kind: value.kind }
    case 'verification':
      if (keys.some(key => key !== 'kind' && key !== 'id')) {
        throw new Error('matrix_security_sheet_invalid')
      }

      if (value.id !== undefined && (typeof value.id !== 'string' || value.id.length === 0 || value.id.length > 100)) {
        throw new Error('matrix_security_sheet_invalid')
      }

      return typeof value.id === 'string' ? { kind: 'verification', id: value.id } : { kind: 'verification' }
    default:
      throw new Error('matrix_security_sheet_invalid')
  }
}

/** Validates a closed action request sent from the isolated security sheet to main. */
export function parseMatrixSecuritySheetActionRequest(value: unknown): MatrixSecuritySheetActionRequest {
  if (
    !plainRecord(value) ||
    value.version !== 1 ||
    typeof value.token !== 'string' ||
    value.token.length < 16 ||
    value.token.length > 128 ||
    typeof value.operationId !== 'string' ||
    value.operationId.length < 8 ||
    value.operationId.length > 128 ||
    !plainRecord(value.action) ||
    typeof value.action.kind !== 'string' ||
    Object.keys(value).some(key => !['version', 'token', 'operationId', 'action'].includes(key))
  ) {
    throw new Error('matrix_security_sheet_invalid')
  }

  const act = value.action
  const keys = Object.keys(act)
  let parsed: MatrixSecuritySheetAction

  switch (act.kind) {
    case 'recoveryWritten':
    case 'recoveryCreateKey':
    case 'recoveryDiscard':
    case 'approvalAccept':
    case 'approvalConfirm':
    case 'approvalDecline':
    case 'approvalSignOut':
    case 'approvalRetry':
    case 'approvalDismiss':
    case 'switchToRestore':
      if (keys.length !== 1) {
        throw new Error('matrix_security_sheet_invalid')
      }

      parsed = { kind: act.kind }
      break
    case 'recoverySetUp':
      if (keys.some(k => k !== 'kind' && k !== 'id') || typeof act.id !== 'string' || act.id.length === 0 || act.id.length > 100) {
        throw new Error('matrix_security_sheet_invalid')
      }

      parsed = { kind: 'recoverySetUp', id: act.id }
      break
    case 'recoveryRestore':
      if (keys.some(k => k !== 'kind' && k !== 'key') || typeof act.key !== 'string' || act.key.trim().length === 0 || act.key.length > 256) {
        throw new Error('matrix_security_sheet_invalid')
      }

      parsed = { kind: 'recoveryRestore', key: act.key }
      break
    case 'verificationRespond':
      if (
        keys.some(k => !['kind', 'id', 'action'].includes(k)) ||
        typeof act.id !== 'string' ||
        act.id.length === 0 ||
        act.id.length > 100 ||
        !['accept', 'start', 'confirm', 'mismatch', 'cancel'].includes(String(act.action))
      ) {
        throw new Error('matrix_security_sheet_invalid')
      }

      parsed = {
        kind: 'verificationRespond',
        id: act.id,
        action: act.action as 'accept' | 'start' | 'confirm' | 'mismatch' | 'cancel'
      }
      break
    case 'approvalPick':
      if (
        keys.some(k => k !== 'kind' && k !== 'index') ||
        (act.index !== null && act.index !== 0 && act.index !== 1 && act.index !== 2)
      ) {
        throw new Error('matrix_security_sheet_invalid')
      }

      parsed = { kind: 'approvalPick', index: act.index as 0 | 1 | 2 | null }
      break
    default:
      throw new Error('matrix_security_sheet_invalid')
  }

  return {
    version: 1,
    token: value.token,
    operationId: value.operationId,
    action: parsed
  }
}

/** Validates an owner/device tuple for binding a security sheet session. */
export function sameSecuritySheetOwner(left: MatrixIdentity | null | undefined, right: MatrixIdentity | null | undefined): boolean {
  return Boolean(left && right && left.userId === right.userId && left.deviceId === right.deviceId)
}

export type { MatrixApprovalNumbers }
