import { chmodSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { accountKeyFor, type AccountScopedPaths } from './account-key'
import type { DocumentAccountAuthority, FilesystemAccountEnvelope } from './workspace-text-file-lease'

const ACCOUNT_KEY_PATTERN = /^[a-f0-9]{64}$/u

/** Minimal test-only account authority replacing the retired filesystem capability broker. */
export class TestDocumentAccountAuthority implements DocumentAccountAuthority {
  private active: FilesystemAccountEnvelope | null = null

  activateAccount(input: { accountId: string; generation: number; paths?: Pick<AccountScopedPaths, 'workspaceRoot'> }): void {
    if (input.paths?.workspaceRoot) {
      mkdirSync(input.paths.workspaceRoot, { recursive: true, mode: 0o700 })
      chmodSync(input.paths.workspaceRoot, 0o700)
    }

    this.active = { accountId: input.accountId, accountGeneration: input.generation }
  }

  revokeAccount(account: FilesystemAccountEnvelope): void {
    if (
      this.active &&
      this.active.accountId === account.accountId &&
      this.active.accountGeneration === account.accountGeneration
    ) {
      this.active = null
    }
  }

  currentAuthority(): { account: FilesystemAccountEnvelope } | null {
    return this.active ? { account: { ...this.active } } : null
  }
}

/** Minimal test-only account-root fixture replacing the retired electron/atum-messaging root. */
export class AccountRootAuthority {
  private readonly accountsRoot: string

  constructor(userDataPath: string) {
    this.accountsRoot = join(userDataPath, 'accounts')
  }

  pathsForAccount(accountId: string): AccountScopedPaths {
    const accountKey = accountKeyFor(accountId)

    if (!ACCOUNT_KEY_PATTERN.test(accountKey)) {
      throw new Error('invalid_account_key')
    }

    const root = join(this.accountsRoot, accountKey)

    return {
      accountKey,
      root,
      hermesStateRoot: join(root, 'hermes'),
      hermesProfile: `atum-${accountKey.slice(0, 16)}`,
      workspaceRoot: join(root, 'workspace'),
      messagingDatabase: join(root, 'messaging', 'messaging.sqlite3'),
      authStorage: join(root, 'auth', 'official-session.json'),
      cacheRoot: join(root, 'cache'),
      browserNamespace: `persist:atum-account-${accountKey}`,
      capabilityAuditLog: join(root, 'audit', 'capabilities.jsonl'),
      documentThemes: join(root, 'office', 'document-themes.json')
    }
  }

  prepare(accountId: string): AccountScopedPaths {
    const paths = this.pathsForAccount(accountId)

    for (const directory of [
      this.accountsRoot,
      paths.root,
      dirname(paths.messagingDatabase),
      dirname(paths.authStorage)
    ]) {
      mkdirSync(directory, { recursive: true, mode: 0o700 })
      chmodSync(directory, 0o700)
    }

    return paths
  }

  commit(accountId: string, generation: number): { accountKey: string; generation: number } {
    const paths = this.prepare(accountId)

    return { accountKey: paths.accountKey, generation }
  }
}
