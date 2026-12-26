import { z } from 'zod'

import type { AtumAccountPreferences, AtumPreferencesStatus } from './atum-account-preferences'
import { strictWireObject } from './strict-wire-object'

export interface AtumSkillBundle {
  schema_version: 1
  sha256: string
  files: Array<{ path: string; content_base64: string }>
}
export interface AtumMemorySnapshot {
  memory: string[]
  user: string[]
}
export interface AtumCloudMemory {
  assistantId: string
  revision: number
  enabled: boolean
  snapshot: AtumMemorySnapshot
}
export interface AtumAgentSyncStatus {
  assistantId: string
  skills: 'pending' | 'synced' | 'conflict' | 'error' | 'local_only'
  memory: 'disabled' | 'pending' | 'synced' | 'conflict' | 'error' | 'local_only'
  memoryEnabled: boolean
  workspaceProtected?: boolean
  pets?: 'pending' | 'synced' | 'error' | 'unavailable' | 'conflict' | 'local_only'
  lastSyncedAt: number | null
}

const encoder = new TextEncoder()

const MemoryEntrySchema = z.string().refine(entry => entry.trim().length > 0 && entry === entry.trim() && !entry.includes('\0'))
const MemoryListSchema = z.array(MemoryEntrySchema).max(512).refine(list => new Set(list).size === list.length)

const MemorySnapshotSchema = strictWireObject({
  memory: MemoryListSchema,
  user: MemoryListSchema
}).refine(row => {
  let bytes = 0

  for (const entries of [row.memory, row.user]) {
    bytes += Math.max(0, entries.length - 1) * 4

    for (const entry of entries) {
      bytes += encoder.encode(entry).byteLength

      if (bytes > 65_536) {
        return false
      }
    }
  }

  return true
})

const CloudMemorySchema = z.object({
  assistant_id: z.string().regex(/^[a-f0-9-]{36}$/iu),
  revision: z.int().min(0),
  enabled: z.boolean(),
  snapshot: z.unknown()
})

const SkillBundleSchema = z.object({
  schema_version: z.literal(1),
  sha256: z.string().regex(/^[a-f0-9]{64}$/u),
  files: z.array(z.object({ path: z.string(), content_base64: z.string() })).max(512)
})

export function parseMemorySnapshot(value: unknown): AtumMemorySnapshot {
  const parsed = MemorySnapshotSchema.safeParse(value)

  if (!parsed.success) {
    throw new Error('invalid_memory_snapshot')
  }

  return { memory: [...parsed.data.memory], user: [...parsed.data.user] }
}

export function parseCloudMemory(value: unknown): AtumCloudMemory {
  const parsed = CloudMemorySchema.safeParse(value)

  if (!parsed.success) {
    throw new Error('invalid_cloud_memory')
  }

  return {
    assistantId: parsed.data.assistant_id,
    revision: parsed.data.revision,
    enabled: parsed.data.enabled,
    snapshot: parseMemorySnapshot(parsed.data.snapshot)
  }
}

/** Python verifies canonical paths and integrity before writing any bytes. */
export function parseSkillBundle(value: unknown): AtumSkillBundle {
  const parsed = SkillBundleSchema.safeParse(value)

  if (!parsed.success) {
    throw new Error('invalid_skill_bundle')
  }

  return parsed.data
}

export interface AtumAgentSyncBridge {
  preferences: () => Promise<AtumPreferencesStatus>
  patchPreferences: (accountId: string, patch: AtumAccountPreferences) => Promise<void>
  seedPreferences: (accountId: string, snapshot: AtumAccountPreferences) => Promise<void>
  status: () => Promise<AtumAgentSyncStatus[]>
  sync: () => Promise<void>
  setMemoryEnabled: (id: string, enabled: boolean) => Promise<void>
  resolve: (id: string, kind: 'skills' | 'memory', choice: 'local' | 'cloud') => Promise<void>
  onChanged: (callback: () => void) => () => void
}
