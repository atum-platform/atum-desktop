import { createHash } from 'node:crypto'

export interface AccountScopedPaths {
  accountKey: string
  root: string
  hermesStateRoot: string
  hermesProfile: string
  workspaceRoot: string
  messagingDatabase: string
  authStorage: string
  cacheRoot: string
  browserNamespace: string
  capabilityAuditLog: string
  documentThemes: string
}

export function accountKeyFor(accountId: string): string {
  if (!accountId || accountId.length > 512) {
    throw new Error('invalid_account_id')
  }

  return createHash('sha256').update('atum-account-root-v1\0', 'utf8').update(accountId, 'utf8').digest('hex')
}
