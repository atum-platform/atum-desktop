import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

import { workSessionPaths } from '../session/paths'
import type { SecretStore } from '../sidecar/t3-mcp-session'

import {
  WORK_PHONE_SWITCHES_STORE_KEY,
  WORK_PHONE_WORKSPACE_SECRET_STORE_KEY
} from './classification'
import { WORK_PHONE_GRANTS_STORE_KEY } from './grant-store'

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
