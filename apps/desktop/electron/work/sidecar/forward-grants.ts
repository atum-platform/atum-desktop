import { randomUUID } from 'node:crypto'
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { writeFileDurably } from '../session/files'

export type ForwardGrantAudience = 'owner_dm' | 'owner_schedule'

export interface ForwardGrantBinding {
  owner: string
  agent: string
  generation: string
  mac: string
  consent_revision: number
}

export interface ForwardGrant {
  clientId: string
  binding: ForwardGrantBinding
  actor: string
  audience: ForwardGrantAudience
  /** Canonical lowercase UUIDs of the owner's enrolled assistants authorized for unattended tool attachments. */
  allowedAgents?: readonly string[]
  expiresAt: number
  enabled: boolean
}

export interface ForwardGrantsCustody {
  readonly consentRevision: number
  hasGrants(): boolean
  hasActiveGrant(clientId: string, now?: number, audience?: ForwardGrantAudience): boolean
  setAllowedAgents(agentIds: Iterable<string>): void
  registerClient(clientId: string, options?: { audience?: ForwardGrantAudience; expiresAt?: number }): ForwardGrant
  updateExpiry(clientId: string, expiresAt: number): ForwardGrant | undefined
  remove(clientId: string): boolean
  keepOnly(clientIds: Iterable<string>, graceUntilByClientId?: ReadonlyMap<string, number>): void
  pruneExpired?(): number
  revokeAll(): number
}

export const FORWARD_GRANT_AGENT = 'atum-connect'
export const FORWARD_GRANT_GENERATION = 'connect-v1'
export const FORWARD_GRANT_AUDIENCE: ForwardGrantAudience = 'owner_schedule'
export const DEFAULT_FORWARD_GRANT_TTL_MS = 30 * 86_400_000
export const FORWARD_GRANT_ROTATION_GRACE_MS = 10 * 60_000

const MAX_GRANTS_FILE_BYTES = 1_048_576
const MAX_ALLOWED_AGENTS = 256
const CANONICAL_AGENT_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u
const STATE_VERSION = 1

interface PersistedState {
  version: number
  localMacId: string
  consentRevision: number
  allowedAgents?: string[]
}

export function normalizeAllowedAgents(agentIds: Iterable<string>): string[] {
  const unique = new Set<string>()

  for (const raw of agentIds) {
    if (typeof raw !== 'string') {
      continue
    }

    const normalized = raw.trim().toLowerCase()

    if (CANONICAL_AGENT_UUID.test(normalized)) {
      unique.add(normalized)
    }
  }

  return [...unique].sort().slice(0, MAX_ALLOWED_AGENTS)
}

function sameStringList(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}

type PrivateReadResult =
  | { status: 'ok'; value: unknown; raw: string }
  | { status: 'missing' | 'symlink' | 'invalid' }

function ensureSafeWorkDir(dir: string): void {
  try {
    const stat = lstatSync(dir)

    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new Error('forward_grants_symlink_refused')
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error
    }

    mkdirSync(dir, { recursive: true, mode: 0o700 })
  }
}

function readPrivateJson(path: string): PrivateReadResult {
  try {
    const linkStat = lstatSync(path)

    if (linkStat.isSymbolicLink()) {
      return { status: 'symlink' }
    }

    if (
      !linkStat.isFile() ||
      linkStat.size > MAX_GRANTS_FILE_BYTES ||
      (process.platform !== 'win32' && (linkStat.mode & 0o077) !== 0)
    ) {
      return { status: 'invalid' }
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { status: 'missing' }
    }

    return { status: 'invalid' }
  }

  let fd: number

  try {
    fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code

    if (code === 'ENOENT') {
      return { status: 'missing' }
    }

    if (code === 'ELOOP') {
      return { status: 'symlink' }
    }

    return { status: 'invalid' }
  }

  try {
    const stat = fstatSync(fd)

    if (
      !stat.isFile() ||
      stat.size > MAX_GRANTS_FILE_BYTES ||
      (process.platform !== 'win32' && (stat.mode & 0o077) !== 0)
    ) {
      return { status: 'invalid' }
    }

    const raw = readFileSync(fd, 'utf8')

    return { status: 'ok', value: JSON.parse(raw) as unknown, raw }
  } catch {
    return { status: 'invalid' }
  } finally {
    closeSync(fd)
  }
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function cloneGrant(grant: ForwardGrant): ForwardGrant {
  return {
    ...grant,
    binding: { ...grant.binding },
    ...(grant.allowedAgents ? { allowedAgents: [...grant.allowedAgents] } : {})
  }
}

function parsePersistedState(value: unknown): PersistedState | undefined {
  if (!value || typeof value !== 'object') {
    return undefined
  }

  const candidate = value as Record<string, unknown>

  if (
    !isNonEmptyString(candidate.localMacId) ||
    typeof candidate.consentRevision !== 'number' ||
    !Number.isSafeInteger(candidate.consentRevision) ||
    candidate.consentRevision < 1
  ) {
    return undefined
  }

  const allowedAgents = Array.isArray(candidate.allowedAgents)
    ? normalizeAllowedAgents(candidate.allowedAgents.filter((item): item is string => typeof item === 'string'))
    : undefined

  return {
    version: STATE_VERSION,
    localMacId: candidate.localMacId,
    consentRevision: candidate.consentRevision,
    ...(allowedAgents ? { allowedAgents } : {})
  }
}

function parseGrant(
  value: unknown,
  expected: { accountKey: string; localMacId: string; consentRevision: number; now: number }
): ForwardGrant | undefined {
  if (!value || typeof value !== 'object') {
    return undefined
  }

  const candidate = value as Record<string, unknown>
  const binding = candidate.binding as Record<string, unknown> | undefined

  if (
    !isNonEmptyString(candidate.clientId) ||
    !binding ||
    typeof binding !== 'object' ||
    binding.owner !== expected.accountKey ||
    binding.agent !== FORWARD_GRANT_AGENT ||
    binding.generation !== FORWARD_GRANT_GENERATION ||
    binding.mac !== expected.localMacId ||
    binding.consent_revision !== expected.consentRevision ||
    candidate.actor !== expected.accountKey ||
    (candidate.audience !== 'owner_dm' && candidate.audience !== 'owner_schedule') ||
    typeof candidate.expiresAt !== 'number' ||
    !Number.isFinite(candidate.expiresAt) ||
    candidate.expiresAt <= expected.now ||
    candidate.enabled !== true
  ) {
    return undefined
  }

  const allowedAgents = Array.isArray(candidate.allowedAgents)
    ? normalizeAllowedAgents(candidate.allowedAgents.filter((item): item is string => typeof item === 'string'))
    : undefined

  return {
    clientId: candidate.clientId,
    binding: {
      owner: binding.owner,
      agent: binding.agent,
      generation: binding.generation,
      mac: binding.mac,
      consent_revision: binding.consent_revision
    },
    actor: candidate.actor,
    audience: candidate.audience,
    ...(allowedAgents && allowedAgents.length > 0 ? { allowedAgents } : {}),
    expiresAt: candidate.expiresAt,
    enabled: true
  }
}

export interface ForwardGrantsStoreOptions {
  root: string
  accountKey: string
  now?: () => number
}

/**
 * Per-account forward-grant custody for Desktop-published Connect MCP sessions.
 *
 * Persists a stable `localMacId` and monotonic `consentRevision` alongside the mode-0600
 * `native-forward.json` file that Work 0.1.32 stats for cache invalidation (and reads as
 * fallback), while serving the live `{ grants }` snapshot to loopback `GET /native-consent`.
 */
export class ForwardGrantsStore implements ForwardGrantsCustody {
  readonly filePath: string
  private readonly workDir: string
  private readonly statePath: string
  private readonly accountKey: string
  private readonly now: () => number
  private readonly localMacIdValue: string
  private consentRevisionValue: number
  private allowedAgentsValue: string[]
  private readonly grantsByClient = new Map<string, ForwardGrant>()

  constructor(options: ForwardGrantsStoreOptions) {
    if (!isNonEmptyString(options.accountKey)) {
      throw new Error('invalid_forward_grant_owner')
    }

    this.accountKey = options.accountKey
    this.now = options.now ?? Date.now
    this.workDir = join(options.root, 'work')
    this.filePath = join(this.workDir, 'native-forward.json')
    this.statePath = join(this.workDir, 'native-forward-state.json')

    ensureSafeWorkDir(this.workDir)

    const persistedState = readPrivateJson(this.statePath)
    const parsedState = persistedState.status === 'ok' ? parsePersistedState(persistedState.value) : undefined

    if (parsedState) {
      this.localMacIdValue = parsedState.localMacId
      this.consentRevisionValue = parsedState.consentRevision
      this.allowedAgentsValue = parsedState.allowedAgents ?? []
    } else {
      this.localMacIdValue = randomUUID()
      this.consentRevisionValue = 1
      this.allowedAgentsValue = []
    }

    const persistedGrants = readPrivateJson(this.filePath)

    if (persistedGrants.status === 'ok' && Array.isArray(persistedGrants.value)) {
      const currentNow = this.now()

      for (const item of persistedGrants.value) {
        const parsed = parseGrant(item, {
          accountKey: this.accountKey,
          localMacId: this.localMacIdValue,
          consentRevision: this.consentRevisionValue,
          now: currentNow
        })

        if (parsed) {
          this.grantsByClient.set(parsed.clientId, parsed)
        }
      }
    }

    this.sync()
  }

  get localMacId(): string {
    return this.localMacIdValue
  }

  get consentRevision(): number {
    return this.consentRevisionValue
  }

  get allowedAgents(): readonly string[] {
    return [...this.allowedAgentsValue]
  }

  hasGrants(): boolean {
    return this.grantsByClient.size > 0
  }

  /**
   * Update the enrolled canonical lowercase agent UUID allowlist live on state and active grants
   * without bumping `consentRevision` (Work's `consentFingerprint` ignores `allowedAgents`, so
   * adding or removing an assistant never invalidates an active OAuth session).
   */
  setAllowedAgents(agentIds: Iterable<string>): void {
    const normalized = normalizeAllowedAgents(agentIds)
    const previousAgents = this.allowedAgentsValue
    const previousGrants = new Map(this.grantsByClient)

    let grantsChanged = false

    for (const [clientId, grant] of this.grantsByClient.entries()) {
      const current = grant.allowedAgents ?? []

      if (!sameStringList(current, normalized)) {
        const updated: ForwardGrant = {
          ...grant,
          binding: { ...grant.binding }
        }

        if (normalized.length > 0) {
          updated.allowedAgents = [...normalized]
        } else {
          delete updated.allowedAgents
        }

        this.grantsByClient.set(clientId, updated)
        grantsChanged = true
      }
    }

    const agentsChanged = !sameStringList(previousAgents, normalized)

    if (!agentsChanged && !grantsChanged) {
      return
    }

    this.allowedAgentsValue = normalized

    try {
      if (agentsChanged) {
        this.writeState()
      }

      if (grantsChanged) {
        this.writeGrants()
      }
    } catch (error) {
      this.allowedAgentsValue = previousAgents
      this.grantsByClient.clear()
      for (const [clientId, grant] of previousGrants) {
        this.grantsByClient.set(clientId, grant)
      }
      throw error
    }
  }

  /** Ensure both durable files exist as non-symlink mode-0600 regular files matching live state. */
  sync(): void {
    ensureSafeWorkDir(this.workDir)
    this.dropExpiredFromMap()

    const expectedState = this.serializeState()
    const onDiskState = readPrivateJson(this.statePath)

    if (onDiskState.status !== 'ok' || onDiskState.raw !== expectedState) {
      writeFileDurably(this.statePath, expectedState)
    }

    const expectedGrants = this.serializeGrants()
    const onDiskGrants = readPrivateJson(this.filePath)

    if (onDiskGrants.status !== 'ok' || onDiskGrants.raw !== expectedGrants) {
      writeFileDurably(this.filePath, expectedGrants)
    }
  }

  grants(): ForwardGrant[] {
    const currentNow = this.now()
    const active: ForwardGrant[] = []

    for (const grant of this.grantsByClient.values()) {
      if (grant.enabled && Number.isFinite(grant.expiresAt) && grant.expiresAt > currentNow) {
        active.push(cloneGrant(grant))
      }
    }

    return active
  }

  hasActiveGrant(
    clientId: string,
    now: number = this.now(),
    audience: ForwardGrantAudience = FORWARD_GRANT_AUDIENCE
  ): boolean {
    const grant = this.grantsByClient.get(clientId)

    return Boolean(
      grant &&
      grant.enabled &&
      grant.audience === audience &&
      Number.isFinite(grant.expiresAt) &&
      grant.expiresAt > now &&
      grant.binding.owner === this.accountKey &&
      grant.binding.agent === FORWARD_GRANT_AGENT &&
      grant.binding.generation === FORWARD_GRANT_GENERATION &&
      grant.binding.mac === this.localMacIdValue &&
      grant.binding.consent_revision === this.consentRevisionValue &&
      grant.actor === grant.binding.owner
    )
  }

  registerClient(
    clientId: string,
    options?: { audience?: ForwardGrantAudience; expiresAt?: number }
  ): ForwardGrant {
    if (!isNonEmptyString(clientId)) {
      throw new Error('invalid_forward_grant_client_id')
    }

    const expiresAt = options?.expiresAt ?? (this.now() + DEFAULT_FORWARD_GRANT_TTL_MS)

    if (!Number.isFinite(expiresAt) || expiresAt <= 0) {
      throw new Error('invalid_forward_grant_expiry')
    }

    const grant: ForwardGrant = {
      clientId,
      binding: {
        owner: this.accountKey,
        agent: FORWARD_GRANT_AGENT,
        generation: FORWARD_GRANT_GENERATION,
        mac: this.localMacIdValue,
        consent_revision: this.consentRevisionValue
      },
      actor: this.accountKey,
      audience: options?.audience ?? FORWARD_GRANT_AUDIENCE,
      ...(this.allowedAgentsValue.length > 0 ? { allowedAgents: [...this.allowedAgentsValue] } : {}),
      expiresAt,
      enabled: true
    }

    const previous = this.grantsByClient.get(clientId)
    this.grantsByClient.set(clientId, grant)

    try {
      this.writeGrants()
    } catch (error) {
      if (previous) {
        this.grantsByClient.set(clientId, previous)
      } else {
        this.grantsByClient.delete(clientId)
      }
      throw error
    }

    return cloneGrant(grant)
  }

  updateExpiry(clientId: string, expiresAt: number): ForwardGrant | undefined {
    const existing = this.grantsByClient.get(clientId)

    if (!existing) {
      return undefined
    }

    if (!Number.isFinite(expiresAt) || expiresAt <= 0) {
      throw new Error('invalid_forward_grant_expiry')
    }

    const updated: ForwardGrant = {
      ...existing,
      binding: { ...existing.binding },
      ...(existing.allowedAgents ? { allowedAgents: [...existing.allowedAgents] } : {}),
      expiresAt
    }

    this.grantsByClient.set(clientId, updated)

    try {
      this.writeGrants()
    } catch (error) {
      this.grantsByClient.set(clientId, existing)
      throw error
    }

    return cloneGrant(updated)
  }

  remove(clientId: string): boolean {
    const previous = this.grantsByClient.get(clientId)

    if (!previous) {
      return false
    }

    this.grantsByClient.delete(clientId)

    try {
      this.writeGrants()
    } catch (error) {
      this.grantsByClient.set(clientId, previous)
      throw error
    }

    return true
  }

  keepOnly(clientIds: Iterable<string>, graceUntilByClientId?: ReadonlyMap<string, number>): void {
    const keep = new Set(clientIds)
    const currentNow = this.now()
    const previous = new Map(this.grantsByClient)
    let changed = false

    for (const [clientId, grant] of [...this.grantsByClient.entries()]) {
      if (!grant.enabled || !Number.isFinite(grant.expiresAt) || grant.expiresAt <= currentNow) {
        this.grantsByClient.delete(clientId)
        changed = true
        continue
      }

      if (keep.has(clientId)) {
        continue
      }

      const graceUntil = graceUntilByClientId?.get(clientId)

      if (graceUntil !== undefined && Number.isFinite(graceUntil) && graceUntil > currentNow) {
        const boundedExpiry = Math.min(grant.expiresAt, graceUntil, currentNow + FORWARD_GRANT_ROTATION_GRACE_MS)

        if (boundedExpiry !== grant.expiresAt) {
          this.grantsByClient.set(clientId, {
            ...grant,
            binding: { ...grant.binding },
            ...(grant.allowedAgents ? { allowedAgents: [...grant.allowedAgents] } : {}),
            expiresAt: boundedExpiry
          })
          changed = true
        }
        continue
      }

      this.grantsByClient.delete(clientId)
      changed = true
    }

    if (changed) {
      try {
        this.writeGrants()
      } catch (error) {
        this.grantsByClient.clear()
        for (const [clientId, grant] of previous) {
          this.grantsByClient.set(clientId, grant)
        }
        throw error
      }
    }
  }

  pruneExpired(): number {
    const previous = new Map(this.grantsByClient)
    const removed = this.dropExpiredFromMap()

    if (removed > 0) {
      try {
        this.writeGrants()
      } catch (error) {
        this.grantsByClient.clear()
        for (const [clientId, grant] of previous) {
          this.grantsByClient.set(clientId, grant)
        }
        throw error
      }
    }

    return removed
  }

  revokeAll(): number {
    this.grantsByClient.clear()
    this.consentRevisionValue += 1

    let stateError: unknown

    try {
      this.writeState()
    } catch (error) {
      stateError = error
    }

    this.writeGrants()

    if (stateError) {
      throw stateError
    }

    return this.consentRevisionValue
  }

  private dropExpiredFromMap(): number {
    const currentNow = this.now()
    let removed = 0

    for (const [clientId, grant] of [...this.grantsByClient.entries()]) {
      if (!grant.enabled || !Number.isFinite(grant.expiresAt) || grant.expiresAt <= currentNow) {
        this.grantsByClient.delete(clientId)
        removed += 1
      }
    }

    return removed
  }

  private serializeState(): string {
    const state: PersistedState = {
      version: STATE_VERSION,
      localMacId: this.localMacIdValue,
      consentRevision: this.consentRevisionValue,
      ...(this.allowedAgentsValue.length > 0 ? { allowedAgents: [...this.allowedAgentsValue] } : {})
    }

    return JSON.stringify(state)
  }

  private serializeGrants(): string {
    return JSON.stringify([...this.grantsByClient.values()])
  }

  private writeState(): void {
    ensureSafeWorkDir(this.workDir)
    writeFileDurably(this.statePath, this.serializeState())
  }

  private writeGrants(): void {
    ensureSafeWorkDir(this.workDir)
    writeFileDurably(this.filePath, this.serializeGrants())
  }
}
