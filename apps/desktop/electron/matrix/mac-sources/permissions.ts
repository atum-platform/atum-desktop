import { existsSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

export type FullDiskAccessStatus = 'granted' | 'not-granted' | 'unknown'

export interface FullDiskAccessPaths {
  messages: string
  safari: string
}

export const FULL_DISK_ACCESS_CACHE_TTL_MS = 4_000

export interface FullDiskProbeDependencies {
  exists?: (file: string) => boolean
  open?: (file: string) => DatabaseSync
  cacheTtlMs?: number
  now?: () => number
  forceRefresh?: boolean
}

const fullDiskProbeCache = new Map<string, { status: FullDiskAccessStatus; expiresAt: number }>()

/** Clears cached Full Disk Access probe results (e.g., on explicit refresh or in tests). */
export function resetFullDiskAccessCache(): void {
  fullDiskProbeCache.clear()
}

function openReadOnly(file: string): DatabaseSync {
  return new DatabaseSync(file, { readOnly: true })
}

function permissionFailure(error: unknown): boolean {
  const code = String((error as { code?: unknown } | null)?.code ?? '')
  const message = String((error as { message?: unknown } | null)?.message ?? '')

  return (
    ['EACCES', 'EPERM', 'SQLITE_CANTOPEN'].some(value => code.includes(value)) ||
    /(?:authorization denied|not permitted|permission denied|unable to open database)/iu.test(message)
  )
}

/** Passive only: opening protected databases cannot request Full Disk Access. */
export function probeFullDiskAccess(
  paths: FullDiskAccessPaths,
  dependencies: FullDiskProbeDependencies = {}
): FullDiskAccessStatus {
  const usesCustomProbe = dependencies.exists !== undefined || dependencies.open !== undefined
  const ttlMs = dependencies.cacheTtlMs ?? (usesCustomProbe ? 0 : FULL_DISK_ACCESS_CACHE_TTL_MS)
  const now = dependencies.now ?? Date.now
  const cacheKey = `${paths.messages}\0${paths.safari}`

  if (!dependencies.forceRefresh && ttlMs > 0) {
    const cached = fullDiskProbeCache.get(cacheKey)

    if (cached && cached.expiresAt > now()) {
      return cached.status
    }
  }

  const exists = dependencies.exists ?? existsSync
  const open = dependencies.open ?? openReadOnly

  const candidates = [paths.messages, paths.safari].filter(file => {
    try {
      return exists(file)
    } catch {
      return false
    }
  })

  let result: FullDiskAccessStatus = 'granted'

  if (!candidates.length) {
    result = 'unknown'
  } else {
    for (const file of candidates) {
      let database: DatabaseSync | undefined

      try {
        database = open(file)
        database.prepare('SELECT name FROM sqlite_master LIMIT 1').get()
      } catch (error) {
        result = permissionFailure(error) ? 'not-granted' : 'unknown'

        break
      } finally {
        try {
          database?.close()
        } catch {
          // A closed probe still has its result.
        }
      }
    }
  }

  if (ttlMs > 0) {
    fullDiskProbeCache.set(cacheKey, { status: result, expiresAt: now() + ttlMs })
  }

  return result
}
