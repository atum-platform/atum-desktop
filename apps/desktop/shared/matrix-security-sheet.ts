import * as z from 'zod/v4-mini'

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
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function omitUndefined<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {}

  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = v
    }
  }

  return out as T
}

const VerificationUiSchema = z.object({
  id: z.string(),
  userId: z.string(),
  deviceId: z.string(),
  incoming: z.boolean(),
  state: z.enum(['requested', 'ready', 'started', 'compare', 'done', 'cancelled']),
  flowId: z.catch(z.optional(z.string().check(z.minLength(1))), undefined),
  cancelCode: z.catch(z.optional(z.string().check(z.regex(/^[A-Za-z0-9._-]{1,64}$/))), undefined),
  cancelledBy: z.catch(z.optional(z.enum(['self', 'peer'])), undefined)
})

const ApprovalUiSchema = z.object({
  role: z.enum(['request', 'approve']),
  state: z.enum(['asked', 'waiting', 'compare', 'unlocking', 'done', 'mismatch', 'declined', 'timeout', 'failed']),
  since: z.number(),
  deviceName: z.catch(z.optional(z.string().check(z.minLength(1))), undefined),
  confirm: z.catch(z.optional(z.literal(true)), undefined),
  picked: z.catch(z.optional(z.literal(true)), undefined),
  failure: z.catch(z.optional(z.enum(['there', 'here'])), undefined)
})

const ApprovalMarkerUiSchema = z.object({
  deviceId: z.string(),
  requestedAt: z.number(),
  expiresAt: z.number()
})

const UnverifiedDeviceUiSchema = z.object({
  deviceId: z.string(),
  name: z.catch(z.optional(z.string()), undefined),
  lastSeenAt: z.number()
})

const zSafeInt = z.int().check(z.gte(Number.MIN_SAFE_INTEGER), z.lte(Number.MAX_SAFE_INTEGER))

const SecurityUiSchema = z.object({
  recovery: z.catch(z.enum(['idle', 'working', 'ready', 'failed']), 'idle'),
  verification: z.catch(z.optional(VerificationUiSchema), undefined),
  backupAvailable: z.catch(z.optional(z.boolean()), undefined),
  restored: z.catch(z.optional(z.number()), undefined),
  storage: z.catch(z.optional(z.enum(['present', 'absent'])), undefined),
  custody: z.catch(z.optional(z.literal('device')), undefined),
  kept: z.catch(z.optional(z.literal(true)), undefined),
  pendingRecovery: z.catch(z.optional(z.literal(true)), undefined),
  approvalMarker: z.catch(z.optional(ApprovalMarkerUiSchema), undefined),
  approval: z.catch(z.optional(ApprovalUiSchema), undefined),
  icloud: z.catch(z.optional(z.enum(['on', 'off'])), undefined),
  keyStale: z.catch(z.optional(z.literal(true)), undefined),
  identityChanges: z.catch(z.optional(zSafeInt), undefined),
  ownDevicesChanges: z.catch(z.optional(zSafeInt), undefined),
  unverifiedDevices: z.catch(
    z.optional(
      z.pipe(
        z.array(z.unknown()),
        z.transform(items => {
          const devices = items.flatMap(item => {
            const parsed = UnverifiedDeviceUiSchema.safeParse(item)

            return parsed.success ? [omitUndefined(parsed.data)] : []
          })

          return devices.length > 0 ? devices : undefined
        })
      )
    ),
    undefined
  )
})

/**
 * Explicit allowlist for `MatrixVerification` in normal UI snapshots.
 * Strips `decimals` and `emoji` completely; never spreads SDK verification objects.
 */
export function sanitizeMatrixVerificationForUi(value: unknown): MatrixVerification | undefined {
  const parsed = VerificationUiSchema.safeParse(value)

  return parsed.success ? (omitUndefined(parsed.data) as MatrixVerification) : undefined
}

/**
 * Explicit allowlist for `MatrixApprovalView` in normal UI snapshots.
 * Strips `numbers` and `choices` completely; never spreads approval objects.
 */
export function sanitizeMatrixApprovalForUi(value: unknown): MatrixApprovalView | undefined {
  const parsed = ApprovalUiSchema.safeParse(value)

  return parsed.success ? (omitUndefined(parsed.data) as MatrixApprovalView) : undefined
}

/**
 * Explicit allowlist for `MatrixSecurity` in normal UI snapshots.
 * Never spreads raw SDK security state into a UI snapshot; strips SAS `decimals`, `emoji`,
 * approval `numbers`, `choices`, and any unexpected/nested secret-bearing keys.
 */
export function sanitizeMatrixSecurityForUi(value: unknown): MatrixSecurity | undefined {
  const parsed = SecurityUiSchema.safeParse(value)

  if (!parsed.success) {
    return undefined
  }

  const out = omitUndefined(parsed.data)

  if (out.verification) {
    out.verification = omitUndefined(out.verification)
  }

  if (out.approval) {
    out.approval = omitUndefined(out.approval)
  }

  return out as MatrixSecurity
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

const SecuritySheetIntentSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('recoveryWriteDown') }),
  z.strictObject({ kind: z.literal('recoveryShow') }),
  z.strictObject({ kind: z.literal('recoveryCreate') }),
  z.strictObject({ kind: z.literal('recoveryRestore') }),
  z.strictObject({ kind: z.literal('approval') }),
  z.strictObject({ kind: z.literal('verification'), id: z.optional(z.string().check(z.minLength(1), z.maxLength(100))) })
])

const SecuritySheetActionSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('recoveryWritten') }),
  z.strictObject({ kind: z.literal('recoveryCreateKey') }),
  z.strictObject({ kind: z.literal('recoveryDiscard') }),
  z.strictObject({ kind: z.literal('approvalAccept') }),
  z.strictObject({ kind: z.literal('approvalConfirm') }),
  z.strictObject({ kind: z.literal('approvalDecline') }),
  z.strictObject({ kind: z.literal('approvalSignOut') }),
  z.strictObject({ kind: z.literal('approvalRetry') }),
  z.strictObject({ kind: z.literal('approvalDismiss') }),
  z.strictObject({ kind: z.literal('switchToRestore') }),
  z.strictObject({ kind: z.literal('recoverySetUp'), id: z.string().check(z.minLength(1), z.maxLength(100)) }),
  z.strictObject({
    kind: z.literal('recoveryRestore'),
    key: z.string().check(z.maxLength(256), z.refine(k => k.trim().length > 0))
  }),
  z.strictObject({
    kind: z.literal('verificationRespond'),
    id: z.string().check(z.minLength(1), z.maxLength(100)),
    action: z.enum(['accept', 'start', 'confirm', 'mismatch', 'cancel'])
  }),
  z.strictObject({
    kind: z.literal('approvalPick'),
    index: z.union([z.literal(0), z.literal(1), z.literal(2), z.null()])
  })
])

const SecuritySheetActionRequestSchema = z.strictObject({
  version: z.literal(1),
  token: z.string().check(z.minLength(16), z.maxLength(128)),
  operationId: z.string().check(z.minLength(8), z.maxLength(128)),
  action: SecuritySheetActionSchema
})

/** Validates a normal-UI intent to open the isolated local security sheet. */
export function parseMatrixSecuritySheetIntent(value: unknown): MatrixSecuritySheetIntent {
  const parsed = SecuritySheetIntentSchema.safeParse(value)

  if (!parsed.success) {
    throw new Error('matrix_security_sheet_invalid')
  }

  return omitUndefined(parsed.data) as MatrixSecuritySheetIntent
}

/** Validates a closed action request sent from the isolated security sheet to main. */
export function parseMatrixSecuritySheetActionRequest(value: unknown): MatrixSecuritySheetActionRequest {
  const parsed = SecuritySheetActionRequestSchema.safeParse(value)

  if (!parsed.success) {
    throw new Error('matrix_security_sheet_invalid')
  }

  return parsed.data as MatrixSecuritySheetActionRequest
}

/** Validates an owner/device tuple for binding a security sheet session. */
export function sameSecuritySheetOwner(left: MatrixIdentity | null | undefined, right: MatrixIdentity | null | undefined): boolean {
  return Boolean(left && right && left.userId === right.userId && left.deviceId === right.deviceId)
}

export type { MatrixApprovalNumbers }
