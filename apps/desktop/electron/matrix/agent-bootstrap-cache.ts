import { z } from 'zod'

import {
  ATUM_ASSISTANT_MARK_COLORS,
  ATUM_ASSISTANT_MARK_SHAPES,
  type AtumAssistantMark
} from '../../shared/atum-agent-portability'
import {
  MATRIX_PROFILE_PHOTO_MAX_BYTES,
  matrixProfilePhotoType,
  type MatrixProfilePhotoType
} from '../../shared/matrix-profile'
import type { EncryptedStore } from '../encrypted-store'
import {
  type AgentModelBootstrap,
  type AgentModelBootstrapEntry,
  AgentModelBootstrapSchema
} from '../work/surface/plan-contract'

import type { MatrixAgentDefinitionRecord, MatrixAgentHire } from './agent-definition'

const KEY = 'agent-bootstrap-v1'
const MAX_CACHED_AGENTS = 64
const MAX_CACHED_AVATARS = 64
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu
const MATRIX_USER = /^@[^:]+:.+$/u
const ROOM_ID = /^![^\s\p{Cc}]{1,1023}$/u
const DATA_URL = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/u

export interface MatrixAgentCacheScope {
  homeserver: string
  accountKey: string
  userId: string
}

export interface MatrixCachedAvatarEntry {
  source: string
  dataUrl: string
}

export interface MatrixAgentBootstrapSnapshot {
  roster?: MatrixAgentDefinitionRecord[]
  avatars: Record<string, MatrixCachedAvatarEntry>
  modelBootstrap?: AgentModelBootstrap
}

function serializeScope(scope: MatrixAgentCacheScope | null | undefined): string | undefined {
  if (!scope?.homeserver || !scope.accountKey || !scope.userId) {
    return undefined
  }

  return JSON.stringify([scope.homeserver, scope.accountKey, scope.userId])
}

/**
 * Decode a cached CSP-safe `data:image/...` avatar URL back into verified image bytes so
 * `MatrixAgentAvatarProjection.project(..., uploaded)` can adopt it with zero flicker and
 * without issuing a duplicate network fetch when the live roster confirms the same URL.
 */
export function decodeCachedMatrixAvatar(
  dataUrl: string | null | undefined
): { type: MatrixProfilePhotoType; bytes: Uint8Array } | undefined {
  if (typeof dataUrl !== 'string') {
    return undefined
  }

  const match = DATA_URL.exec(dataUrl)

  if (!match) {
    return undefined
  }

  const type = match[1] as MatrixProfilePhotoType
  const encoded = match[2]!

  if (encoded.length > Math.ceil((MATRIX_PROFILE_PHOTO_MAX_BYTES * 4) / 3) + 4) {
    return undefined
  }

  try {
    const bytes = Buffer.from(encoded, 'base64')

    if (bytes.byteLength < 1 || bytes.byteLength > MATRIX_PROFILE_PHOTO_MAX_BYTES) {
      return undefined
    }

    if (matrixProfilePhotoType(bytes) !== type) {
      return undefined
    }

    return { type, bytes }
  } catch {
    return undefined
  }
}

const CachedHireSchema = z
  .object({
    state: z.enum(['active', 'paused']),
    price_protons: z.int(),
    period_end: z.string().optional().catch(undefined),
    renewal_error: z.union([z.literal('insufficient_protons'), z.null()]).optional().catch(undefined)
  })
  .transform((hire): MatrixAgentHire => ({
    state: hire.state,
    price_protons: hire.price_protons,
    ...(hire.period_end !== undefined ? { period_end: hire.period_end } : {}),
    ...(hire.renewal_error !== undefined ? { renewal_error: hire.renewal_error } : {})
  }))

const CachedMarkSchema: z.ZodType<AtumAssistantMark> = z.object({
  shape: z.enum(ATUM_ASSISTANT_MARK_SHAPES),
  color: z.enum(ATUM_ASSISTANT_MARK_COLORS)
})

const nonNegativeRevision = z.int().min(0)
const uuidSchema = z.string().regex(UUID)

const CachedRosterRecordSchema = z
  .object({
    id: uuidSchema,
    identityId: uuidSchema,
    principal: uuidSchema,
    displayName: z.string().refine(s => s.length > 0 && Array.from(s).length <= 40),
    avatar: z.string().refine(s => Array.from(s).length <= 16),
    avatarUrl: z.string().max(2048).nullable().optional().transform(v => v ?? null),
    isDefault: z.boolean(),
    status: z.enum(['active', 'retired']),
    lifecycleRevision: nonNegativeRevision,
    identityRevision: nonNegativeRevision,
    definitionRevision: nonNegativeRevision,
    title: z.string().min(1).max(80).optional(),
    mark: CachedMarkSchema.optional(),
    matrixUser: z.string().max(1024).regex(MATRIX_USER).optional(),
    answering: z.enum(['cloud', 'local']).optional().catch(undefined),
    runtime: z.literal('hermes').optional().catch(undefined),
    cloudSignupPending: z.boolean().optional().catch(undefined),
    managedSignupRoomId: z.union([z.string().regex(ROOM_ID), z.null()]).optional().catch(undefined),
    hire: CachedHireSchema.optional().catch(undefined)
  })
  .transform((value): MatrixAgentDefinitionRecord => ({
    id: value.id,
    identityId: value.identityId,
    principal: value.principal,
    displayName: value.displayName,
    avatar: value.avatar,
    avatarUrl: value.avatarUrl,
    isDefault: value.isDefault,
    lifecycleRevision: value.lifecycleRevision,
    status: value.status,
    identityRevision: value.identityRevision,
    definitionRevision: value.definitionRevision,
    ...(value.title !== undefined ? { title: value.title } : {}),
    ...(value.mark !== undefined ? { mark: value.mark } : {}),
    ...(value.matrixUser !== undefined ? { matrixUser: value.matrixUser } : {}),
    ...(value.answering !== undefined ? { answering: value.answering } : {}),
    ...(value.runtime !== undefined ? { runtime: value.runtime } : {}),
    ...(value.isDefault && value.cloudSignupPending !== undefined
      ? { cloudSignupPending: value.cloudSignupPending }
      : {}),
    ...(value.isDefault && value.managedSignupRoomId !== undefined
      ? { managedSignupRoomId: value.managedSignupRoomId }
      : {}),
    ...(value.hire !== undefined ? { hire: value.hire } : {})
  }))

const CachedRosterSchema = z
  .array(CachedRosterRecordSchema)
  .max(MAX_CACHED_AGENTS)
  .refine(rows => {
    const seenIds = new Set<string>()
    const seenPrincipals = new Set<string>()

    for (const row of rows) {
      if (seenIds.has(row.id) || seenPrincipals.has(row.principal)) {
        return false
      }

      seenIds.add(row.id)
      seenPrincipals.add(row.principal)
    }

    const defaults = rows.filter(row => row.status === 'active' && row.isDefault)

    return !rows.length || (defaults.length === 1 && Boolean(defaults[0]?.matrixUser))
  })

const CachedAvatarEntrySchema = z.object({
  source: z.string().min(1).max(2048),
  dataUrl: z.string().refine(value => Boolean(decodeCachedMatrixAvatar(value)))
})

const SavedRecordSchema = z.object({
  scope: z.string().min(1),
  roster: z.unknown().optional(),
  avatars: z.record(z.string(), z.unknown()).optional(),
  modelBootstrap: z.unknown().optional()
})

function parseCachedRoster(value: unknown): MatrixAgentDefinitionRecord[] | undefined {
  const parsed = CachedRosterSchema.safeParse(value)

  return parsed.success ? parsed.data : undefined
}

function parseCachedAvatars(value: unknown): Record<string, MatrixCachedAvatarEntry> {
  const record = z.record(z.string(), z.unknown()).safeParse(value)

  if (!record.success) {
    return {}
  }

  const result: Record<string, MatrixCachedAvatarEntry> = {}
  let count = 0

  for (const [assistantId, entry] of Object.entries(record.data)) {
    if (count >= MAX_CACHED_AVATARS) {
      break
    }

    if (!UUID.test(assistantId)) {
      continue
    }

    const parsed = CachedAvatarEntrySchema.safeParse(entry)

    if (parsed.success) {
      result[assistantId] = parsed.data
      count += 1
    }
  }

  return result
}

function parseCachedModelBootstrap(value: unknown): AgentModelBootstrap | undefined {
  if (value === undefined) {
    return undefined
  }

  const parsed = AgentModelBootstrapSchema.safeParse(value)

  return parsed.success ? parsed.data : undefined
}

function mergeBootstrapAgents(
  existing: AgentModelBootstrap | undefined,
  incoming: AgentModelBootstrap,
  targeted: boolean
): AgentModelBootstrap {
  if (!targeted || !existing) {
    return incoming
  }

  const byPrincipal = new Map<string, AgentModelBootstrapEntry>(
    existing.agents.map(entry => [entry.agentPrincipal, entry])
  )

  for (const entry of incoming.agents) {
    byPrincipal.set(entry.agentPrincipal, entry)
  }

  return {
    ...existing,
    issuedAt: Math.max(existing.issuedAt, incoming.issuedAt),
    snapshotRevision: Math.max(existing.snapshotRevision, incoming.snapshotRevision),
    agents: Array.from(byPrincipal.values()).slice(0, MAX_CACHED_AGENTS),
    ...(incoming.accountSnapshot ? { accountSnapshot: incoming.accountSnapshot } : {})
  }
}

/**
 * Encrypted, account-and-homeserver-scoped last-known-good cache of the personal assistant
 * roster (names, roles, placement, Matrix users, CSP-safe avatars) and consolidated model
 * bootstrap (offers & destination selections).
 *
 * Hydrates display metadata before live network sync finishes so high-RTT or transient
 * domain/roster failures never degrade known assistants into generic `Chats` rows or wipe
 * the composer back to fallback models. Authoritative live sync always supersedes cached
 * entries, and sign-out, session end, domain revocation, or switching accounts erases disk
 * state immediately.
 */
export class MatrixAgentBootstrapCache {
  private saved?: {
    scope: string
    roster?: MatrixAgentDefinitionRecord[]
    avatars: Record<string, MatrixCachedAvatarEntry>
    modelBootstrap?: AgentModelBootstrap
  }
  private persisted: string | null = null
  private pendingClear = false
  private timer?: ReturnType<typeof setTimeout>

  constructor(
    private readonly store: Pick<EncryptedStore, 'getItem' | 'setItem' | 'removeItem'>,
    private readonly avatarDelayMs = 250
  ) {
    try {
      const raw = store.getItem(KEY)

      if (!raw) {
        return
      }

      const parsed = SavedRecordSchema.safeParse(JSON.parse(raw))

      if (!parsed.success) {
        return
      }

      const roster = parsed.data.roster === undefined ? undefined : parseCachedRoster(parsed.data.roster)
      const avatars = parseCachedAvatars(parsed.data.avatars)
      const modelBootstrap = parseCachedModelBootstrap(parsed.data.modelBootstrap)

      if (roster !== undefined || modelBootstrap !== undefined || Object.keys(avatars).length > 0) {
        this.saved = {
          scope: parsed.data.scope,
          ...(roster !== undefined ? { roster } : {}),
          avatars,
          ...(modelBootstrap !== undefined ? { modelBootstrap } : {})
        }
        this.persisted = this.serialize(this.saved)
      }
    } catch {
      // A corrupted or unreadable cache is treated as a clean miss; the next live sync replaces it.
    }
  }

  /**
   * Load the cached roster, avatars, and model bootstrap for `scope`.
   * If disk holds data for a different account/homeserver, erases it immediately and returns undefined.
   */
  load(scope: MatrixAgentCacheScope | null | undefined): MatrixAgentBootstrapSnapshot | undefined {
    if (this.pendingClear) {
      this.clear()
    }

    const key = serializeScope(scope)

    if (!key || !this.saved) {
      return undefined
    }

    if (this.saved.scope !== key) {
      this.clear()

      return undefined
    }

    return {
      ...(this.saved.roster !== undefined ? { roster: this.saved.roster.map(entry => ({ ...entry })) } : {}),
      avatars: { ...this.saved.avatars },
      ...(this.saved.modelBootstrap !== undefined ? { modelBootstrap: this.saved.modelBootstrap } : {})
    }
  }

  /** Persist an authoritative live roster (including an authoritative empty `[]` response). */
  saveRoster(scope: MatrixAgentCacheScope | null | undefined, roster: readonly MatrixAgentDefinitionRecord[]): boolean {
    if (this.pendingClear) {
      this.clear()
    }

    const key = serializeScope(scope)
    // Tombstones are live custody evidence only. They must never crowd active rows out of the cache.
    const clean = parseCachedRoster(roster.filter(row => row.status === 'active'))

    if (!key || clean === undefined) {
      return false
    }

    const activeById = new Map(clean.filter(entry => entry.status === 'active').map(entry => [entry.id, entry]))
    const priorAvatars = this.saved?.scope === key ? this.saved.avatars : {}
    const retainedAvatars: Record<string, MatrixCachedAvatarEntry> = {}

    for (const [assistantId, entry] of Object.entries(priorAvatars)) {
      const live = activeById.get(assistantId)

      if (live && live.avatarUrl === entry.source) {
        retainedAvatars[assistantId] = entry
      }
    }

    const priorBootstrap = clean.length && this.saved?.scope === key ? this.saved.modelBootstrap : undefined

    this.saved = {
      scope: key,
      roster: clean,
      avatars: retainedAvatars,
      ...(priorBootstrap ? { modelBootstrap: priorBootstrap } : {})
    }
    this.flush()

    return true
  }

  /** Reuse a verified image only when the live roster confirms its immutable source. */
  avatar(scope: MatrixAgentCacheScope, assistantId: string, source: string) {
    const entry = this.saved?.scope === serializeScope(scope) ? this.saved?.avatars[assistantId] : undefined

    return entry?.source === source ? decodeCachedMatrixAvatar(entry.dataUrl) : undefined
  }

  /** Persist a downloaded CSP-safe avatar data URL for an active assistant (debounced). */
  saveAvatar(
    scope: MatrixAgentCacheScope | null | undefined,
    assistantId: string,
    source: string | null | undefined,
    dataUrl: string | null | undefined
  ): boolean {
    if (this.pendingClear) {
      this.clear()
    }

    const key = serializeScope(scope)

    if (
      !key ||
      !UUID.test(assistantId) ||
      typeof source !== 'string' ||
      !source ||
      source.length > 2048 ||
      typeof dataUrl !== 'string'
    ) {
      return false
    }

    const base = this.saved

    if (base?.scope !== key || !base.roster?.some(row =>
      row.status === 'active' && row.id === assistantId && row.avatarUrl === source
    )) {
      return false
    }

    const existing = base.avatars[assistantId]

    if (existing?.source === source && existing.dataUrl === dataUrl) {
      return true
    }

    if (!decodeCachedMatrixAvatar(dataUrl)) {return false}

    const avatars = { ...base.avatars, [assistantId]: { source, dataUrl } }
    const keys = Object.keys(avatars)

    if (keys.length > MAX_CACHED_AVATARS) {
      for (const stale of keys.slice(0, keys.length - MAX_CACHED_AVATARS)) {
        delete avatars[stale]
      }
    }

    this.saved = { ...base, avatars }
    this.scheduleFlush()

    return true
  }

  /** Persist an authoritative model bootstrap snapshot (merging targeted single-agent lookups). */
  saveModelBootstrap(
    scope: MatrixAgentCacheScope | null | undefined,
    bootstrap: AgentModelBootstrap,
    options?: { targeted?: boolean }
  ): boolean {
    if (this.pendingClear) {
      this.clear()
    }

    const key = serializeScope(scope)
    const clean = parseCachedModelBootstrap(bootstrap)

    if (!key || !clean) {
      return false
    }

    const base =
      this.saved?.scope === key
        ? this.saved
        : { scope: key, avatars: {} as Record<string, MatrixCachedAvatarEntry> }

    const merged = mergeBootstrapAgents(base.modelBootstrap, clean, options?.targeted === true)
    const validated = parseCachedModelBootstrap(merged)

    if (!validated) {
      return false
    }

    this.saved = { ...base, modelBootstrap: validated }
    this.flush()

    return true
  }

  flush(): void {
    clearTimeout(this.timer)
    this.timer = undefined

    if (this.pendingClear) {
      this.clear()

      return
    }

    if (!this.saved) {
      return
    }

    const serialized = this.serialize(this.saved)

    if (serialized === this.persisted) {
      return
    }

    try {
      this.store.setItem(KEY, serialized)
      this.persisted = serialized
    } catch {
      // Live state stays usable even if the cache cannot be written right now.
    }
  }

  clear(): void {
    clearTimeout(this.timer)
    this.timer = undefined
    this.saved = undefined
    this.persisted = null

    try {
      this.store.removeItem(KEY)
      this.pendingClear = false
    } catch {
      // Storage failure must not interrupt sign-out; retry removal on the next touch.
      this.pendingClear = true
    }
  }

  private scheduleFlush(): void {
    clearTimeout(this.timer)

    if (this.avatarDelayMs <= 0) {
      this.flush()

      return
    }

    this.timer = setTimeout(() => this.flush(), this.avatarDelayMs)
    this.timer.unref?.()
  }

  private serialize(record: NonNullable<MatrixAgentBootstrapCache['saved']>): string {
    return JSON.stringify({
      scope: record.scope,
      ...(record.roster !== undefined ? { roster: record.roster } : {}),
      ...(Object.keys(record.avatars).length > 0 ? { avatars: record.avatars } : {}),
      ...(record.modelBootstrap !== undefined ? { modelBootstrap: record.modelBootstrap } : {})
    })
  }
}
