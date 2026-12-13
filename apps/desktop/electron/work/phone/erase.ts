import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { workSessionPaths } from '../session/paths'
import type { SecretStore } from '../sidecar/t3-mcp-session'

import {
  WORK_PHONE_SWITCHES_STORE_KEY,
  WORK_PHONE_WORKSPACE_SECRET_STORE_KEY
} from './classification'
import { WORK_PHONE_GRANTS_STORE_KEY } from './grant-store'

const PENDING_ERASE_FILE = 'work-phone-erase-pending.json'

export interface PendingWorkPhoneEraseRecord {
  accountKey: string
  deviceServiceId?: string
  requestedAt: number
}

function pendingErasePath(root: string): string {
  return join(root, PENDING_ERASE_FILE)
}

/** Durably mark an account for S10 phone-data erasure so a failed wipe is retried until it completes. */
export function recordPendingWorkPhoneErase(
  root: string,
  accountKey: string,
  deviceServiceId?: string
): void {
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const record: PendingWorkPhoneEraseRecord = {
    accountKey,
    ...(deviceServiceId ? { deviceServiceId } : {}),
    requestedAt: Date.now()
  }

  writeFileSync(pendingErasePath(root), JSON.stringify(record), { mode: 0o600 })
}

/** Read a pending S10 phone-data erasure record for a Work home root, if present. */
export function readPendingWorkPhoneErase(root: string): PendingWorkPhoneEraseRecord | undefined {
  const path = pendingErasePath(root)

  if (!existsSync(path)) {
    return undefined
  }

  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as {
      accountKey?: unknown
      deviceServiceId?: unknown
      requestedAt?: unknown
    }

    if (typeof parsed.accountKey !== 'string' || parsed.accountKey.length === 0) {
      return undefined
    }

    return {
      accountKey: parsed.accountKey,
      ...(typeof parsed.deviceServiceId === 'string' && parsed.deviceServiceId.length > 0
        ? { deviceServiceId: parsed.deviceServiceId }
        : {}),
      requestedAt: typeof parsed.requestedAt === 'number' ? parsed.requestedAt : 0
    }
  } catch {
    return undefined
  }
}

/** Remove the pending S10 erasure marker ONLY after erasure has fully completed. */
export function clearPendingWorkPhoneErase(root: string): void {
  rmSync(pendingErasePath(root), { force: true })
}

export interface WorkPhoneActionsEraseResult {
  databasePresent: boolean
  tablePresent: boolean
  deletedRows: number
}

export interface WorkPhoneEraseReport {
  accountKey: string
  grantsErased: boolean
  classificationErased: boolean
  databasePresent: boolean
  tablePresent: boolean
  actionsDeleted: number
}

/**
 * Delete all rows from `atum_phone_actions` in the account's Work SQLite store (S10 §8.2).
 *
 * Safe no-op when the Work database or `atum_phone_actions` table does not exist yet.
 */
export function eraseAccountWorkPhoneActions(databasePath: string): WorkPhoneActionsEraseResult {
  if (!existsSync(databasePath)) {
    return { databasePresent: false, tablePresent: false, deletedRows: 0 }
  }

  const db = new DatabaseSync(databasePath)

  try {
    const table = db
      .prepare("SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = 'atum_phone_actions' LIMIT 1")
      .get() as { present?: unknown } | undefined

    if (!table || table.present !== 1) {
      return { databasePresent: true, tablePresent: false, deletedRows: 0 }
    }

    const result = db.prepare('DELETE FROM atum_phone_actions').run()

    return {
      databasePresent: true,
      tablePresent: true,
      deletedRows: Number(result.changes ?? 0)
    }
  } finally {
    db.close()
  }
}

/**
 * Explicit S10 local account-deletion cleanup for RD-7 Mobile Work (§8.2).
 *
 * Does NOT rely on `work/session/reset.ts` (ordinary auth reset leaves the Work home intact).
 * Erases:
 * 1. Active statement, owner-view session registration, in-memory caches, and `'phone'` link hold (via `clearActiveRuntime`).
 * 2. Sealed per-account grant store (`work-phone-grants-v1`).
 * 3. Persisted per-project phone switches (`work-phone-project-switches-v1`) and workspace HMAC secret
 *    (`work-phone-workspace-hmac-secret-v1`).
 * 4. All `atum_phone_actions` rows in the account's Work SQLite home (`statev2.sqlite`).
 */
export async function eraseAccountWorkPhoneData(input: {
  accountKey: string
  root: string
  store: SecretStore
  clearActiveRuntime?(): Promise<void> | void
}): Promise<WorkPhoneEraseReport> {
  await Promise.resolve()
    .then(() => input.clearActiveRuntime?.())
    .catch(() => undefined)

  input.store.delete(WORK_PHONE_GRANTS_STORE_KEY)
  input.store.delete(WORK_PHONE_SWITCHES_STORE_KEY)
  input.store.delete(WORK_PHONE_WORKSPACE_SECRET_STORE_KEY)

  const actions = eraseAccountWorkPhoneActions(workSessionPaths({ root: input.root }).database)

  return {
    accountKey: input.accountKey,
    grantsErased: true,
    classificationErased: true,
    databasePresent: actions.databasePresent,
    tablePresent: actions.tablePresent,
    actionsDeleted: actions.deletedRows
  }
}
