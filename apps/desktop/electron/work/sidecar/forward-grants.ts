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
  expiresAt: number
  enabled: boolean
}

export interface ForwardGrantsCustody {
  readonly consentRevision: number
  hasActiveGrant(clientId: string, now?: number, audience?: ForwardGrantAudience): boolean
  registerClient(clientId: string, options?: { audience?: ForwardGrantAudience; expiresAt?: number }): ForwardGrant
  updateExpiry(clientId: string, expiresAt: number): ForwardGrant | undefined
  remove(clientId: string): boolean
  keepOnly(clientIds: Iterable<string>): void
  revokeAll(): number
}

export const FORWARD_GRANT_AGENT = 'atum-connect'
export const FORWARD_GRANT_GENERATION = 'connect-v1'
export const FORWARD_GRANT_AUDIENCE: ForwardGrantAudience = 'owner_schedule'
export const DEFAULT_FORWARD_GRANT_TTL_MS = 30 * 86_400_000

const MAX_GRANTS_FILE_BYTES = 1_048_576
const STATE_VERSION = 1

interface PersistedState {
  version: number
  localMacId: string
  consentRevision: number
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
    binding: { ...grant.binding }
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

  return {
    version: STATE_VERSION,
    localMacId: candidate.localMacId,
    consentRevision: candidate.consentRevision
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
    } else {
      this.localMacIdValue = randomUUID()
      this.consentRevisionValue = 1
    }

    const persistedGrants = readPrivateJson(this.filePath)

    if (persistedGrants.status === 'ok' && persistedGrants.value && typeof persistedGrants.value === 'object') {
      const list = (persistedGrants.value as { grants?: unknown }).grants

      if (Array.isArray(list)) {
        const currentNow = this.now()

        for (const item of list) {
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
    }

    this.sync()
  }

  get localMacId(): string {
    return this.localMacIdValue
  }

  get consentRevision(): number {
    return this.consentRevisionValue
  }

  /** Ensure both durable files exist as non-symlink mode-0600 regular files matching live state. */
  sync(): void {
    ensureSafeWorkDir(this.workDir)
    this.pruneExpired()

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
      expiresAt,
      enabled: true
    }

    this.grantsByClient.set(clientId, grant)
    this.writeGrants()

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
      expiresAt
    }

    this.grantsByClient.set(clientId, updated)
    this.writeGrants()

    return cloneGrant(updated)
  }

  remove(clientId: string): boolean {
    if (!this.grantsByClient.delete(clientId)) {
      return false
    }

    this.writeGrants()

    return true
  }

  keepOnly(clientIds: Iterable<string>): void {
    const keep = new Set(clientIds)
    let changed = false

    for (const clientId of [...this.grantsByClient.keys()]) {
      if (!keep.has(clientId)) {
        this.grantsByClient.delete(clientId)
        changed = true
      }
    }

    if (changed) {
      this.writeGrants()
    }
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

  private pruneExpired(): void {
    const currentNow = this.now()

    for (const [clientId, grant] of [...this.grantsByClient.entries()]) {
      if (!grant.enabled || !Number.isFinite(grant.expiresAt) || grant.expiresAt <= currentNow) {
        this.grantsByClient.delete(clientId)
      }
    }
  }

  private serializeState(): string {
    const state: PersistedState = {
      version: STATE_VERSION,
      localMacId: this.localMacIdValue,
      consentRevision: this.consentRevisionValue
    }

    return JSON.stringify(state)
  }

  private serializeGrants(): string {
    return JSON.stringify({ grants: [...this.grantsByClient.values()] })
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
