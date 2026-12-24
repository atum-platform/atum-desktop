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

interface SavedRecord {
  scope: string
  roster?: MatrixAgentDefinitionRecord[]
  avatars?: Record<string, MatrixCachedAvatarEntry>
  modelBootstrap?: AgentModelBootstrap
}

function serializeScope(scope: MatrixAgentCacheScope | null | undefined): string | undefined {
  if (!scope?.homeserver || !scope.accountKey || !scope.userId) {
    return undefined
  }

  return JSON.stringify([scope.homeserver, scope.accountKey, scope.userId])
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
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

function parseCachedHire(value: unknown): MatrixAgentHire | undefined {
  if (!isPlainObject(value)) {
    return undefined
  }

  if ((value.state !== 'active' && value.state !== 'paused') || !Number.isSafeInteger(value.price_protons)) {
    return undefined
  }

  return {
    state: value.state,
    price_protons: value.price_protons as number,
    ...(typeof value.period_end === 'string' ? { period_end: value.period_end } : {}),
    ...(value.renewal_error === 'insufficient_protons' || value.renewal_error === null
      ? { renewal_error: value.renewal_error as 'insufficient_protons' | null }
      : {})
  }
}

function isNonNegativeRevision(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function parseCachedMark(value: unknown): AtumAssistantMark | undefined | null {
  if (value === undefined) {
    return undefined
  }

  if (
    !isPlainObject(value) ||
    typeof value.shape !== 'string' ||
    typeof value.color !== 'string' ||
    !(ATUM_ASSISTANT_MARK_SHAPES as readonly string[]).includes(value.shape) ||
    !(ATUM_ASSISTANT_MARK_COLORS as readonly string[]).includes(value.color)
  ) {
    return null
  }

  return {
    shape: value.shape as AtumAssistantMark['shape'],
    color: value.color as AtumAssistantMark['color']
  }
}

function parseCachedRosterRecord(value: unknown): MatrixAgentDefinitionRecord | undefined {
  if (!isPlainObject(value)) {
    return undefined
  }

  if (
    typeof value.id !== 'string' ||
    !UUID.test(value.id) ||
    typeof value.identityId !== 'string' ||
    !UUID.test(value.identityId) ||
    typeof value.principal !== 'string' ||
    !UUID.test(value.principal) ||
    typeof value.displayName !== 'string' ||
    !value.displayName.length ||
    Array.from(value.displayName).length > 40 ||
    typeof value.avatar !== 'string' ||
    Array.from(value.avatar).length > 16 ||
    typeof value.isDefault !== 'boolean' ||
    (value.status !== 'active' && value.status !== 'retired') ||
    !isNonNegativeRevision(value.lifecycleRevision) ||
    !isNonNegativeRevision(value.identityRevision) ||
    !isNonNegativeRevision(value.definitionRevision)
  ) {
    return undefined
  }

  const avatarUrl =
    value.avatarUrl === null || value.avatarUrl === undefined
      ? null
      : typeof value.avatarUrl === 'string' && value.avatarUrl.length <= 2048
        ? value.avatarUrl
        : undefined

  if (avatarUrl === undefined) {
    return undefined
  }

  const title =
    value.title === undefined
      ? undefined
      : typeof value.title === 'string' && value.title.length > 0 && value.title.length <= 80
        ? value.title
        : null

  if (title === null) {
    return undefined
  }

  const mark = parseCachedMark(value.mark)

  if (mark === null) {
    return undefined
  }

  if (
    value.matrixUser !== undefined &&
    (typeof value.matrixUser !== 'string' || !MATRIX_USER.test(value.matrixUser) || value.matrixUser.length > 1024)
  ) {
    return undefined
  }

  const managedSignupRoomId =
    typeof value.managedSignupRoomId === 'string' && ROOM_ID.test(value.managedSignupRoomId)
      ? value.managedSignupRoomId
      : value.managedSignupRoomId === null
        ? null
        : undefined

  const hire = parseCachedHire(value.hire)

  return {
    id: value.id,
    identityId: value.identityId,
    principal: value.principal,
    displayName: value.displayName,
    avatar: value.avatar,
    avatarUrl,
    isDefault: value.isDefault,
    lifecycleRevision: value.lifecycleRevision,
    status: value.status,
    identityRevision: value.identityRevision,
    definitionRevision: value.definitionRevision,
    ...(title !== undefined ? { title } : {}),
    ...(mark !== undefined ? { mark } : {}),
    ...(typeof value.matrixUser === 'string' ? { matrixUser: value.matrixUser } : {}),
    ...(value.answering === 'cloud' || value.answering === 'local' ? { answering: value.answering } : {}),
    ...(value.runtime === 'hermes' ? { runtime: 'hermes' as const } : {}),
    ...(value.isDefault && typeof value.cloudSignupPending === 'boolean'
      ? { cloudSignupPending: value.cloudSignupPending }
      : {}),
    ...(value.isDefault && managedSignupRoomId !== undefined ? { managedSignupRoomId } : {}),
    ...(hire ? { hire } : {})
  }
}

function parseCachedRoster(value: unknown): MatrixAgentDefinitionRecord[] | undefined {
  if (!Array.isArray(value) || value.length > MAX_CACHED_AGENTS) {
    return undefined
  }

  const parsed: MatrixAgentDefinitionRecord[] = []
  const seenIds = new Set<string>()
  const seenPrincipals = new Set<string>()

  for (const row of value) {
    const entry = parseCachedRosterRecord(row)

    if (!entry || seenIds.has(entry.id) || seenPrincipals.has(entry.principal)) {
      return undefined
    }

    seenIds.add(entry.id)
    seenPrincipals.add(entry.principal)
    parsed.push(entry)
  }

  const defaults = parsed.filter(row => row.status === 'active' && row.isDefault)

  return !parsed.length || (defaults.length === 1 && defaults[0]?.matrixUser) ? parsed : undefined
}

function parseCachedAvatars(value: unknown): Record<string, MatrixCachedAvatarEntry> {
  if (!isPlainObject(value)) {
    return {}
  }

  const result: Record<string, MatrixCachedAvatarEntry> = {}
  let count = 0

  for (const [assistantId, entry] of Object.entries(value)) {
    if (count >= MAX_CACHED_AVATARS) {
      break
    }

    if (
      !UUID.test(assistantId) ||
      !isPlainObject(entry) ||
      typeof entry.source !== 'string' ||
      !entry.source.length ||
      entry.source.length > 2048 ||
      typeof entry.dataUrl !== 'string' ||
      !decodeCachedMatrixAvatar(entry.dataUrl)
    ) {
      continue
    }

    result[assistantId] = { source: entry.source, dataUrl: entry.dataUrl }
    count += 1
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

      const parsed = JSON.parse(raw) as Partial<SavedRecord> | null

      if (!parsed || typeof parsed.scope !== 'string' || !parsed.scope) {
        return
      }

      const roster = parsed.roster === undefined ? undefined : parseCachedRoster(parsed.roster)
      const avatars = parseCachedAvatars(parsed.avatars)
      const modelBootstrap = parseCachedModelBootstrap(parsed.modelBootstrap)

      if (roster !== undefined || modelBootstrap !== undefined || Object.keys(avatars).length > 0) {
        this.saved = {
          scope: parsed.scope,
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
