import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'

import { z } from 'zod'

import { writeFileDurably } from '../session/files'

import type { SecretStore } from './t3-mcp-session'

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

const NonEmptyStringSchema = z.string().refine(value => value.trim().length > 0)

function isNonEmptyString(value: unknown): value is string {
  return NonEmptyStringSchema.safeParse(value).success
}

function cloneGrant(grant: ForwardGrant): ForwardGrant {
  return {
    ...grant,
    binding: { ...grant.binding },
    ...(grant.allowedAgents ? { allowedAgents: [...grant.allowedAgents] } : {})
  }
}

function normalizeUnknownAllowedAgents(value: unknown): string[] | undefined {
  return Array.isArray(value)
    ? normalizeAllowedAgents(value.filter((item): item is string => typeof item === 'string'))
    : undefined
}

const PersistedStateSchema = z
  .object({
    localMacId: NonEmptyStringSchema,
    consentRevision: z.int().min(1),
    allowedAgents: z.unknown().optional()
  })
  .transform((candidate): PersistedState => {
    const allowedAgents = normalizeUnknownAllowedAgents(candidate.allowedAgents)

    return {
      version: STATE_VERSION,
      localMacId: candidate.localMacId,
      consentRevision: candidate.consentRevision,
      ...(allowedAgents ? { allowedAgents } : {})
    }
  })

const GrantWireSchema = z.object({
  clientId: NonEmptyStringSchema,
  binding: z.object({
    owner: z.string(),
    agent: z.literal(FORWARD_GRANT_AGENT),
    generation: z.literal(FORWARD_GRANT_GENERATION),
    mac: z.string(),
    consent_revision: z.int()
  }),
  actor: z.string(),
  audience: z.enum(['owner_dm', 'owner_schedule']),
  allowedAgents: z.unknown().optional(),
  expiresAt: z.number().finite(),
  enabled: z.literal(true)
})

function parsePersistedState(value: unknown): PersistedState | undefined {
  const parsed = PersistedStateSchema.safeParse(value)

  return parsed.success ? parsed.data : undefined
}

function parseGrant(
  value: unknown,
  expected: { accountKey: string; localMacId: string; consentRevision: number; now: number }
): ForwardGrant | undefined {
  const parsed = GrantWireSchema.safeParse(value)

  if (!parsed.success) {
    return undefined
  }

  const candidate = parsed.data

  if (
    candidate.binding.owner !== expected.accountKey ||
    candidate.binding.mac !== expected.localMacId ||
    candidate.binding.consent_revision !== expected.consentRevision ||
    candidate.actor !== expected.accountKey ||
    candidate.expiresAt <= expected.now
  ) {
    return undefined
  }

  const allowedAgents = normalizeUnknownAllowedAgents(candidate.allowedAgents)

  return {
    clientId: candidate.clientId,
    binding: candidate.binding,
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
  custody?: SecretStore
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
  private readonly custodyKey?: string
  private policy?: { secret: string; current: () => boolean; sequence: number }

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

    // The pipe key rotates with every child. Protect the import on subsequent boots separately,
    // so the next launch cannot bless edited legacy rows with a fresh connector signature.
    let trusted = true
    if (options.custody) {
      const saved = options.custody.get('forward-custody-v1')
      const previous = readPrivateJson(`${this.filePath}.policy`)
      this.custodyKey = saved ?? randomBytes(32).toString('base64url')
      if (!saved) {
        options.custody.set('forward-custody-v1', this.custodyKey)
        trusted = previous.status === 'missing'
      } else {
        const seal = previous.status === 'ok' ? (previous.value as { body?: { seal?: unknown } } | null)?.body?.seal : undefined
        trusted = typeof seal === 'string' && /^[a-f0-9]{64}$/u.test(seal) && persistedGrants.status === 'ok' &&
          timingSafeEqual(Buffer.from(seal, 'hex'), this.seal(persistedGrants.value, this.grantStamp()))
      }
      if (!trusted) {this.allowedAgentsValue = []}
    }

    if (trusted && persistedGrants.status === 'ok' && Array.isArray(persistedGrants.value)) {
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

  private grantStamp(): string {
    const stat = lstatSync(this.filePath, { bigint: true })

    return `${stat.dev}:${stat.ino}:${stat.mtimeNs}:${stat.ctimeNs}:${stat.size}:${stat.mode}`
  }

  private seal(grants: unknown, stamp: string): Buffer {
    return createHmac('sha256', this.custodyKey!)
      .update(JSON.stringify([this.accountKey, this.serializeState(), stamp, grants])).digest()
  }

  /** The connector pipe pins a fresh key per child. Never persist that key with the grants. */
  bindPolicy(secret: string, signal: AbortSignal, current: () => boolean): void {
    signal.throwIfAborted()
    const policy = { secret, current, sequence: 0 }
    this.policy = policy
    try {
      this.publishPolicy()
    } catch (error) {
      this.policy = undefined
      throw error
    }
    signal.addEventListener('abort', () => {
      if (this.policy !== policy) {return}
      try {
        // Rotate the signed inode even on close so an unobserved revoke cannot be replayed.
        this.writeGrants(true)
      } catch {
        // publishPolicy also invalidates the previous signature on write failure.
      } finally {
        this.policy = undefined
      }
    }, { once: true })
  }

  private invalidatePolicy(): void {
    try {
      ensureSafeWorkDir(this.workDir)
      unlinkSync(`${this.filePath}.policy`)
    } catch {
      // Missing, or the underlying storage itself is unavailable.
    }
  }

  private publishPolicy(closing = false): void {
    const policy = this.policy
    if (!policy) {return}
    try {
      ensureSafeWorkDir(this.workDir)
      const stamp = this.grantStamp()
      const updatedAt = this.now()
      const grants = [...this.grantsByClient.values()]
      const expiresAt = grants.reduce((end, grant) => Math.max(end, grant.expiresAt), updatedAt)
      const consentGranted = !closing && policy.current() && expiresAt > updatedAt
      // Detached signature keeps native-forward.json readable by older Work builds. Binding the
      // exact atomic replacement also rejects replay of a prior grant + signature after rotation.
      const body = {
        version: 1, accountId: this.accountKey, hostId: this.localMacId, generation: this.consentRevision,
        sequence: ++policy.sequence, updatedAt, expiresAt, consentGranted, revoked: !consentGranted,
        stamp, seal: this.custodyKey ? this.seal(grants, stamp).toString('hex') : undefined
      }
      const hmac = createHmac('sha256', policy.secret).update('atum-forward-policy-v1\n')
        .update(JSON.stringify([body, grants])).digest('hex')
      writeFileDurably(`${this.filePath}.policy`, JSON.stringify({ body, hmac }))
    } catch (error) {
      this.invalidatePolicy()
      throw error
    }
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
      this.writeGrants()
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

  private writeGrants(closing = false): void {
    try {
      ensureSafeWorkDir(this.workDir)
      writeFileDurably(this.filePath, this.serializeGrants())
      this.publishPolicy(closing)
    } catch (error) {
      if (this.policy) {this.invalidatePolicy()}
      throw error
    }
  }
}
