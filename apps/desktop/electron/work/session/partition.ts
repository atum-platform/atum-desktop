export type WorkPartitionWipeScope = 'credentials' | 'all'

/**
 * Storage types wiped on `credentials` scope (`pairing-failed`, `update`, abandoned pairing).
 * No `origin` filter is passed so every loopback origin in the partition is wiped — especially
 * IndexedDB (`t3code:connection-runtime`) holding connection credentials and remote DPoP tokens.
 * Only `localStorage` is preserved.
 */
export const WORK_CREDENTIAL_WIPE_STORAGES = [
  'cookies',
  'indexdb',
  'serviceworkers',
  'cachestorage'
] as const

export type WorkClearStorageType =
  | 'cookies'
  | 'filesystem'
  | 'indexdb'
  | 'localstorage'
  | 'shadercache'
  | 'serviceworkers'
  | 'cachestorage'

export interface WorkPartitionSessionLike {
  clearStorageData(options?: { origin?: string; storages?: WorkClearStorageType[] }): Promise<void>
  clearCache(): Promise<void>
  clearAuthCache(): Promise<void>
}

export async function clearWorkPartition(
  session: WorkPartitionSessionLike,
  scope: WorkPartitionWipeScope
): Promise<void> {
  if (scope === 'credentials') {
    await session.clearStorageData({ storages: [...WORK_CREDENTIAL_WIPE_STORAGES] })
  } else {
    await session.clearStorageData()
  }

  await session.clearCache()
  await session.clearAuthCache()
}
