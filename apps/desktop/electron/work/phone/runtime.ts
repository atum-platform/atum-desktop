import { existsSync, realpathSync, statSync } from 'node:fs'
import { userInfo } from 'node:os'
import { basename, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import type {
  WorkPhoneAttestProjectInput,
  WorkPhoneConfirmInput,
  WorkPhoneDirectoryPhone,
  WorkPhonePairedPhone,
  WorkPhoneProjectSummary,
  WorkPhoneProjectSwitchInput,
  WorkPhoneRemoveInput,
  WorkPhoneStatusSnapshot,
  WorkPhoneUpdateGrantsInput
} from '../../../shared/matrix-work-phone'
import type { DeviceSigner } from '../../matrix/device/device-key'
import { workSessionPaths } from '../session/paths'
import type { WorkManagedLinkOwner } from '../sidecar/managed-link'
import type { SecretStore } from '../sidecar/t3-mcp-session'

import {
  type AdmissionBindingSnapshot,
  createWorkPhoneConnectorHandlers,
  type WorkPhoneConnectorHandlers,
  WorkPhoneJwksCache,
  WorkPhoneScopeHub
} from './admission'
import {
  type CurrentWorkProject,
  parsePlatformClassificationRecord,
  signWorkProjectAttestation,
  WorkPhoneClassificationStore,
  type WorkProjectClassificationRecord
} from './classification'
import { eraseAccountWorkPhoneData, type WorkPhoneEraseReport } from './erase'
import {
  type WorkPhoneDirectoryEntry,
  WorkPhoneGrantStore
} from './grant-store'
import {
  type DoorLocalIdentity,
  type HostStatementBindingSnapshot,
  type HostStatementChangeTrigger,
  type HostStatementLifecycleReason,
  isEligibleForHostStatement,
  readDoorLocalIdentity,
  type SignedWorkPhoneHostStatement,
  WorkPhoneHostStatementController
} from './host-statement'
import {
  type ActiveOwnerSessionRegistration,
  type OwnerSessionRegisterStatus,
  readOwnerViewSessionId,
  WorkPhoneOwnerSessionRegistrar
} from './owner-session'
import {
  computeWorkPhonePairingCode,
  isLowercaseUuid,
  isValidP256SpkiB64u,
  isWorkPhoneEnabled,
  type WorkPhonePurpose
} from './protocol'

const OPAQUE_PROJECT_ID_RE = /^[A-Za-z0-9:._-]{1,256}$/u
const SAFE_USERNAME_RE = /^[A-Za-z0-9._-]+$/u

/** Explicit test/override env hook that forces C2 managed-policy fail-closed mode. */
export const WORK_PHONE_MANAGED_POLICY_ENV = 'ATUM_WORK_PHONE_MANAGED_POLICY' as const

/** System-wide macOS configuration profile managed preferences plist deployed by MDM (matches Work `managedPolicyFile.ts`). */
export const MACOS_MANAGED_PREFERENCES_PATH =
  '/Library/Managed Preferences/com.t3tools.t3code.plist' as const

/** System managed policy JSON file path by platform (matches Work `managedPolicyFile.ts`). */
export function managedPolicyFilePath(platform: NodeJS.Platform): string {
  switch (platform) {
    case 'darwin':
      return '/Library/Application Support/T3Code/policy.json'
    case 'win32':
      return 'C:\\Program Files\\T3Code\\policy.json'
    default:
      return '/etc/t3code/policy.json'
  }
}

function currentOsUsername(env: Readonly<Record<string, string | undefined>>): string | undefined {
  const fromEnv = env.USER?.trim() || env.LOGNAME?.trim()

  if (fromEnv && SAFE_USERNAME_RE.test(fromEnv) && fromEnv !== '.' && fromEnv !== '..') {
    return fromEnv
  }

  try {
    const name = userInfo().username.trim()

    if (name && SAFE_USERNAME_RE.test(name) && name !== '.' && name !== '..') {
      return name
    }
  } catch {
    // Ignore userInfo failures (e.g. sandboxed UID without /etc/passwd entry).
  }

  return undefined
}

const GRANT_CLEARING_REASONS = new Set<HostStatementLifecycleReason>([
  'sign_out',
  'account_switch',
  'unlink',
  'device_revoke'
])

export type WorkPhonePlatformOperation =
  | 'work_phone_host_set'
  | 'work_phone_host_clear'
  | 'work_phone_directory_read'
  | 'work_project_classifications_read'
  | 'work_project_classify'
  | 'work_project_classification_clear'

export interface LocalWorkProject {
  projectId: string
  title: string
  canonicalWorkspaceRoot: string
}

export interface WorkPhoneRuntimeBinding extends HostStatementBindingSnapshot {
  /** Account Work root directory (`workAccountRoot(userData, accountKey)`). */
  root: string
}

export interface WorkPhoneRuntimeOptions {
  /** Feature flag gate; defaults to `() => isWorkPhoneEnabled()` (strictly OFF by default). */
  isEnabled?(): boolean
  /** Managed Mac administrator policy check (§4 C2); defaults to `() => isWorkPhoneManagedMac()`. */
  isManaged?(): boolean
  /** Current bound Work account + verified child + active enrollment snapshot. */
  getBinding(): WorkPhoneRuntimeBinding | undefined
  /** Platform origin (e.g. `https://api.atum.test`) for `/api/work/phone/jwks` and JWT `iss`. */
  platformOrigin(): string | undefined
  /** Mac Secure Enclave / identity key signer (`DeviceSigner`), or null when unavailable. */
  deviceSigner(): DeviceSigner | null
  /** Shared managed-link owner (`t3Mcp.linkOwner()`), coordinating `'mcp'` and `'phone'` holders. */
  managedLink: WorkManagedLinkOwner
  /** Sealed per-account secret store (`createKeychainSecretStore`). */
  secretStore(account: { key: string; root: string }): SecretStore
  /** Owner partition loopback fetch for `GET /api/connect/link-state` & `/api/auth/session`. */
  ownerFetchFor(accountKey: string, workOrigin: string): typeof fetch
  /** Connect assertion for establishing a managed link if not yet linked. */
  connectAssertion?(): Promise<string>
  /** Platform device-services RPC (`POST /api/matrix/v1/device-services`). */
  callPlatform(operation: WorkPhonePlatformOperation, body: Record<string, unknown>): Promise<unknown>
  /** Optional override for reading Door local identity (testing). */
  readIdentity?(
    child: NonNullable<HostStatementBindingSnapshot['verifiedChild']>,
    signal: AbortSignal
  ): Promise<DoorLocalIdentity>
  /** Optional override for environment countersigning (testing). */
  countersign?(
    child: NonNullable<HostStatementBindingSnapshot['verifiedChild']>,
    digestSha256Hex: string,
    signal: AbortSignal
  ): Promise<string>
  /** Optional override for reading live local Work projects (defaults to `readLocalWorkProjects`). */
  listProjects?(databasePath: string): LocalWorkProject[]
  /** Optional hook notified whenever active host statement or grants/projects change. */
  onStateChanged?(): void
  fetch?: typeof fetch
  now?: () => number
  renewIntervalMs?: number
  log?(line: string): void
}

/**
 * Detect whether this machine is under a Work administrator managed policy (§4 C2).
 *
 * Matches Work's real managed policy sources (`packages/shared/src/managedPolicyFile.ts`):
 * - Platform policy file:
 *   - `darwin`: `/Library/Application Support/T3Code/policy.json`
 *   - `win32`: `C:\Program Files\T3Code\policy.json`
 *   - `linux`/default: `/etc/t3code/policy.json`
 * - macOS configuration profile managed preferences:
 *   - `/Library/Managed Preferences/com.t3tools.t3code.plist`
 *   - `/Library/Managed Preferences/<username>/com.t3tools.t3code.plist` (when username is known)
 *
 * Fail-closed: if ANY candidate exists OR cannot be verified due to any error other than
 * `ENOENT` / `ENOTDIR` (e.g., `EACCES` / `EPERM`), returns `true` (`managed = true`).
 * Under any managed policy, RD-7 stays completely unmounted and fails closed.
 */
export function isWorkPhoneManagedMac(options: {
  env?: Readonly<Record<string, string | undefined>>
  platform?: NodeJS.Platform
  username?: string | null
  stat?: (path: string) => unknown
} = {}): boolean {
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  const stat = options.stat ?? statSync

  const envOverride = env[WORK_PHONE_MANAGED_POLICY_ENV]?.trim().toLowerCase()

  if (envOverride === '1' || envOverride === 'true') {
    return true
  }

  const candidates: string[] = [managedPolicyFilePath(platform)]

  if (platform === 'darwin') {
    candidates.push(MACOS_MANAGED_PREFERENCES_PATH)

    const rawUser = options.username === undefined ? currentOsUsername(env) : options.username?.trim()

    if (rawUser && SAFE_USERNAME_RE.test(rawUser) && rawUser !== '.' && rawUser !== '..') {
      candidates.push(`/Library/Managed Preferences/${rawUser}/com.t3tools.t3code.plist`)
    }
  }

  for (const candidate of candidates) {
    try {
      stat(candidate)

      return true
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | null)?.code

      if (code === 'ENOENT' || code === 'ENOTDIR') {
        continue
      }

      // Fail closed on any permission/stat error other than ENOENT/ENOTDIR.
      return true
    }
  }

  return false
}

function canonicalizeWorkspaceRoot(rawRoot: string): string {
  const trimmed = rawRoot.trim()

  if (!trimmed) {
    return ''
  }

  try {
    return realpathSync(trimmed)
  } catch {
    return resolve(trimmed)
  }
}

/**
 * Read current non-deleted, non-scratch projects from an account's Work SQLite store (`statev2.sqlite`).
 * Returns `[]` fail-closed if the database or project projection table does not exist or cannot be read.
 */
export function readLocalWorkProjects(databasePath: string): LocalWorkProject[] {
  if (!existsSync(databasePath)) {
    return []
  }

  let db: DatabaseSync | undefined

  try {
    db = new DatabaseSync(databasePath, { readOnly: true })
    const candidates = ['orchestration_v2_projection_projects', 'projection_projects'] as const
    let tableName: string | undefined
    let columns = new Set<string>()

    for (const candidate of candidates) {
      const info = db.prepare(`PRAGMA table_info(${candidate})`).all() as { name?: unknown }[]

      if (info.length > 0) {
        tableName = candidate
        columns = new Set(info.map(col => String(col.name ?? '')))
        break
      }
    }

    if (!tableName || !columns.has('project_id')) {
      return []
    }

    const selectCols = ['project_id']

    if (columns.has('title')) {
      selectCols.push('title')
    }

    if (columns.has('workspace_root')) {
      selectCols.push('workspace_root')
    }

    if (columns.has('deleted_at')) {
      selectCols.push('deleted_at')
    }

    if (columns.has('is_scratch')) {
      selectCols.push('is_scratch')
    }

    if (columns.has('payload_json')) {
      selectCols.push('payload_json')
    }

    const rows = db.prepare(`SELECT ${selectCols.join(', ')} FROM ${tableName}`).all() as Record<string, unknown>[]
    const byId = new Map<string, LocalWorkProject>()

    for (const row of rows) {
      const projectId = typeof row.project_id === 'string' ? row.project_id : undefined

      if (!projectId || !OPAQUE_PROJECT_ID_RE.test(projectId)) {
        continue
      }

      if (row.deleted_at !== undefined && row.deleted_at !== null) {
        continue
      }

      if (row.is_scratch === 1 || row.is_scratch === true) {
        continue
      }

      let payload: Record<string, unknown> | undefined

      if (typeof row.payload_json === 'string' && row.payload_json.length > 0) {
        try {
          const parsed = JSON.parse(row.payload_json) as unknown

          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            payload = parsed as Record<string, unknown>
          }
        } catch {
          // Malformed row payload: skip project fail-closed.
          continue
        }
      }

      if (
        payload?.deletedAt !== undefined &&
        payload.deletedAt !== null
      ) {
        continue
      }

      if (
        payload?.isScratch === true ||
        payload?.scratch === true ||
        payload?.kind === 'scratch'
      ) {
        continue
      }

      const rawRoot =
        typeof row.workspace_root === 'string' && row.workspace_root.trim().length > 0
          ? row.workspace_root
          : typeof payload?.workspaceRoot === 'string' && payload.workspaceRoot.trim().length > 0
            ? payload.workspaceRoot
            : undefined

      if (!rawRoot) {
        continue
      }

      const canonicalWorkspaceRoot = canonicalizeWorkspaceRoot(rawRoot)

      if (!canonicalWorkspaceRoot) {
        continue
      }

      const rawTitle =
        typeof row.title === 'string' && row.title.trim().length > 0
          ? row.title.trim()
          : typeof payload?.title === 'string' && payload.title.trim().length > 0
            ? payload.title.trim()
            : typeof payload?.name === 'string' && payload.name.trim().length > 0
              ? payload.name.trim()
              : basename(canonicalWorkspaceRoot) || projectId

      byId.set(projectId, {
        projectId,
        title: rawTitle,
        canonicalWorkspaceRoot
      })
    }

    return [...byId.values()].sort((a, b) => a.projectId.localeCompare(b.projectId))
  } catch {
    return []
  } finally {
    db?.close()
  }
}

function parseDirectoryEntries(raw: unknown): WorkPhoneDirectoryEntry[] | null {
  let list: unknown

  if (Array.isArray(raw)) {
    list = raw
  } else if (raw && typeof raw === 'object') {
    const record = raw as Record<string, unknown>

    if (Array.isArray(record.phones)) {
      list = record.phones
    } else if (Array.isArray(record.directory)) {
      list = record.directory
    }
  }

  if (!Array.isArray(list)) {
    return null
  }

  const out: WorkPhoneDirectoryEntry[] = []

  for (const item of list) {
    if (!item || typeof item !== 'object') {
      continue
    }

    const row = item as Record<string, unknown>

    if (
      !isLowercaseUuid(row.phoneId) ||
      typeof row.identityKey !== 'string' ||
      typeof row.approvalKey !== 'string' ||
      typeof row.epoch !== 'number' ||
      !Number.isSafeInteger(row.epoch) ||
      row.epoch < 1 ||
      typeof row.state !== 'string'
    ) {
      continue
    }

    out.push({
      phoneId: row.phoneId,
      ...(typeof row.displayName === 'string' ? { displayName: row.displayName } : {}),
      identityKey: row.identityKey,
      ...(typeof row.identityKeyId === 'string' ? { identityKeyId: row.identityKeyId } : {}),
      approvalKey: row.approvalKey,
      ...(typeof row.approvalKeyId === 'string' ? { approvalKeyId: row.approvalKeyId } : {}),
      epoch: row.epoch,
      state: row.state
    })
  }

  return out
}

function parseClassificationsResponse(
  raw: unknown,
  owner: string
): { records: WorkProjectClassificationRecord[]; generation: number } | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }

  const body = raw as Record<string, unknown>
  const list = Array.isArray(body.records)
    ? body.records
    : Array.isArray(body.classifications)
      ? body.classifications
      : undefined

  if (!list) {
    return null
  }

  const records: WorkProjectClassificationRecord[] = []
  let maxGen = 0

  for (const item of list) {
    const parsed = parsePlatformClassificationRecord(item, owner)

    if (parsed) {
      records.push(parsed)

      if (parsed.generation > maxGen) {
        maxGen = parsed.generation
      }
    }
  }

  const explicitGen =
    typeof body.generation === 'number' && Number.isSafeInteger(body.generation) && body.generation >= 0
      ? body.generation
      : typeof body.classGen === 'number' && Number.isSafeInteger(body.classGen) && body.classGen >= 0
        ? body.classGen
        : maxGen

  return {
    records,
    generation: Math.max(explicitGen, maxGen)
  }
}

function extractSingleClassificationRecord(
  raw: unknown,
  owner: string
): WorkProjectClassificationRecord | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }

  const body = raw as Record<string, unknown>

  return (
    parsePlatformClassificationRecord(body.record, owner) ??
    parsePlatformClassificationRecord(body.classification, owner) ??
    parsePlatformClassificationRecord(body, owner)
  )
}

/**
 * Main-process coordinator for RD-7 Mobile Work v1 (`D-RD7` Slice 2).
 *
 * Strictly gated behind `isWorkPhoneEnabled()` (default OFF) and NEVER active under managed policy
 * (C2 fail-closed). Coordinates:
 * - `WorkPhoneScopeHub` and `ConnectorHttp` `/phone-admission` + `/phone-scope` handlers
 * - `WorkPhoneHostStatementController` sharing `WorkManagedLinkOwner` with `WorkT3McpPublication`
 * - `WorkPhoneGrantStore` + `WorkPhoneClassificationStore` reconciliation
 * - `WorkPhoneOwnerSessionRegistrar` (§6.7 A-7)
 * - Explicit S10 local account-deletion cleanup (§8.2)
 * - Validated Settings IPC operations
 */
export class WorkPhoneRuntime {
  private readonly isEnabledFn: () => boolean
  private readonly isManagedFn: () => boolean
  private readonly now: () => number
  private readonly request: typeof fetch
  private readonly listProjectsFn: (databasePath: string) => LocalWorkProject[]
  readonly scopeHub = new WorkPhoneScopeHub()
  readonly ownerSession: WorkPhoneOwnerSessionRegistrar
  readonly hostStatement: WorkPhoneHostStatementController

  private jwksCache?: { origin: string; cache: WorkPhoneJwksCache }
  private grantStore?: { accountKey: string; root: string; store: WorkPhoneGrantStore }
  private classificationStore?: { accountKey: string; root: string; store: WorkPhoneClassificationStore }
  private activeDoorIdentity?: {
    accountKey: string
    accountGeneration: number
    childId: string
    identity: DoorLocalIdentity
  }
  private readonly phoneNames = new Map<string, string>()
  private lastRouteEpoch?: number
  private hasActivated = false

  constructor(private readonly options: WorkPhoneRuntimeOptions) {
    this.isEnabledFn = options.isEnabled ?? (() => isWorkPhoneEnabled())
    this.isManagedFn = options.isManaged ?? (() => isWorkPhoneManagedMac())
    this.now = options.now ?? Date.now
    this.request = options.fetch ?? fetch
    this.listProjectsFn = options.listProjects ?? readLocalWorkProjects
    this.ownerSession = new WorkPhoneOwnerSessionRegistrar({ fetch: this.request })

    const lazySigner: DeviceSigner = {
      existingKeys: () => {
        const signer = this.options.deviceSigner()

        return signer?.existingKeys ? signer.existingKeys() : Promise.resolve(null)
      },
      publicKeys: () => {
        const signer = this.options.deviceSigner()

        if (!signer) {
          return Promise.reject(new Error('work_phone_signer_unavailable'))
        }

        return signer.publicKeys()
      },
      signIdentity: bytes => {
        const signer = this.options.deviceSigner()

        if (!signer) {
          return Promise.reject(new Error('work_phone_signer_unavailable'))
        }

        return signer.signIdentity(bytes)
      },
      signEnrollment: bytes => {
        const signer = this.options.deviceSigner()

        if (!signer) {
          return Promise.reject(new Error('work_phone_signer_unavailable'))
        }

        return signer.signEnrollment(bytes)
      },
      approve: (bytes, reason) => {
        const signer = this.options.deviceSigner()

        if (!signer) {
          return Promise.reject(new Error('work_phone_signer_unavailable'))
        }

        return signer.approve(bytes, reason)
      }
    }

    this.hostStatement = new WorkPhoneHostStatementController({
      isEnabled: () => this.isActive(),
      getBinding: () => this.currentHostBinding(),
      signer: lazySigner,
      managedLink: this.options.managedLink,
      readIdentity: this.options.readIdentity,
      countersign: this.options.countersign,
      readEndpoint: (child, signal) => this.readManagedEndpoint(child, signal),
      beforeRenew: (identity, signal) => this.reconcileBeforeRenew(identity, signal),
      grants: identity => this.statementGrantsFor(identity),
      classGen: () => this.currentClassificationGen(),
      callPlatform: (op, body) => this.options.callPlatform(op, body),
      onImmediateClear: (reason, accountKey) => this.handleImmediateClear(reason, accountKey),
      onStateChanged: reason => {
        this.scopeHub.bump(reason)
        this.options.onStateChanged?.()
      },
      fetch: this.request,
      now: this.now,
      renewIntervalMs: this.options.renewIntervalMs
    })
  }

  /** True strictly when feature flag is ON and this Mac is NOT under a managed policy (C2). */
  isActive(): boolean {
    return this.isEnabledFn() && !this.isManagedFn()
  }

  /** Sidecar spawn env: passes `ATUM_WORK_PHONE_DOOR=1` ONLY when enabled and not managed. */
  sidecarEnvironment(): Record<string, string> {
    return this.isActive() ? { ATUM_WORK_PHONE_DOOR: '1' } : {}
  }

  /**
   * Connector phone handlers for `ConnectorHttp` (`GET /phone-admission` & `GET /phone-scope`).
   * Returns `undefined` when OFF or managed so those routes remain 404/closed.
   */
  connectorHandlers(): WorkPhoneConnectorHandlers | undefined {
    if (!this.isActive()) {
      return undefined
    }

    const expectedIssuer = this.options.platformOrigin()

    if (!expectedIssuer) {
      return undefined
    }

    const base = createWorkPhoneConnectorHandlers({
      isEnabled: () => this.isActive(),
      expectedIssuer,
      resolveKey: (kid, signal) => this.resolveJwksKey(kid, signal),
      getBinding: () => this.currentAdmissionBinding(),
      grantStore: () => this.currentMatchingGrantStore(),
      getClassificationGen: () => this.currentClassificationGen(),
      refreshClassifications: signal => this.refreshClassificationsFromPlatform(signal),
      personalScope: () => this.computeCurrentPersonalScope(),
      scopeHub: this.scopeHub,
      nowSeconds: () => Math.floor(this.now() / 1_000)
    })

    return {
      ...base,
      // Closing a ConnectorHttp instance on sidecar restart wakes waiting long-polls without
      // permanently closing the runtime's scopeHub for the replacement incarnation.
      close: () => {
        this.scopeHub.bump('shutdown')
      }
    }
  }

  /** Start HostStatement renewal when Work is ready (strictly no-op when OFF or managed). */
  start(): Promise<SignedWorkPhoneHostStatement | undefined> {
    if (!this.isActive()) {
      return Promise.resolve(undefined)
    }

    const binding = this.currentHostBinding()

    if (!isEligibleForHostStatement(binding)) {
      return Promise.resolve(undefined)
    }

    this.hasActivated = true
    this.lastRouteEpoch = binding.routeEpoch

    return this.hostStatement.start()
  }

  /** Notify runtime of a change trigger (`grants`, `classification`, `endpoint`, `route_epoch`, `environment_key`). */
  notifyChanged(trigger: HostStatementChangeTrigger): Promise<SignedWorkPhoneHostStatement | undefined> {
    if (!this.isActive()) {
      return Promise.resolve(undefined)
    }

    if (trigger === 'route_epoch') {
      this.scopeHub.bump('route_epoch')
    } else if (trigger === 'environment_key') {
      this.scopeHub.bump('account_binding')
    }

    this.hasActivated = true

    return this.hostStatement.notifyChanged(trigger)
  }

  /** Observe current route epoch from Work plan facts and trigger renewal on change (§7.1). */
  observeRouteEpoch(routeEpoch: number): void {
    if (!this.isActive() || !Number.isSafeInteger(routeEpoch) || routeEpoch < 1) {
      return
    }

    if (this.lastRouteEpoch !== undefined && this.lastRouteEpoch !== routeEpoch) {
      this.lastRouteEpoch = routeEpoch
      void this.notifyChanged('route_epoch').catch(() => undefined)
    } else {
      this.lastRouteEpoch = routeEpoch
    }
  }

  /**
   * Register Desktop's exact owner-view session ID with the Work phone door (§6.7 A-7).
   * Strictly no-op when OFF or managed; fail-safe on older Work builds (404).
   */
  async registerOwnerViewSession(input: {
    accountKey: string
    accountGeneration: number
    childId: string
    workOrigin: string
    exited?: Promise<void>
    viewSessionId?(signal: AbortSignal): Promise<string | undefined>
    signal?: AbortSignal
  }): Promise<OwnerSessionRegisterStatus> {
    if (!this.isActive()) {
      return 'aborted'
    }

    const binding = this.options.getBinding()

    if (
      !binding ||
      binding.managed ||
      !binding.verifiedChild ||
      binding.accountKey !== input.accountKey ||
      binding.accountGeneration !== input.accountGeneration ||
      binding.verifiedChild.id !== input.childId ||
      binding.verifiedChild.origin !== input.workOrigin
    ) {
      return 'aborted'
    }

    const child = binding.verifiedChild
    const expectedOwner = binding.owner

    return this.ownerSession.register({
      binding: {
        accountKey: binding.accountKey,
        accountGeneration: binding.accountGeneration,
        owner: expectedOwner,
        childId: child.id,
        workOrigin: child.origin,
        connectorToken: child.connectorToken
      },
      isCurrent: () => {
        if (!this.isActive()) {
          return false
        }

        const current = this.options.getBinding()

        return Boolean(
          current &&
          !current.managed &&
          current.accountKey === input.accountKey &&
          current.accountGeneration === input.accountGeneration &&
          current.owner === expectedOwner &&
          current.verifiedChild?.id === input.childId &&
          current.verifiedChild.origin === input.workOrigin &&
          current.verifiedChild.connectorToken === child.connectorToken
        )
      },
      readSessionId: async signal => {
        if (input.viewSessionId) {
          const direct = await input.viewSessionId(signal).catch(() => undefined)

          if (direct) {
            return direct
          }
        }

        const ownerFetch = this.options.ownerFetchFor(binding.accountKey, child.origin)

        return readOwnerViewSessionId({ workOrigin: child.origin, ownerFetch, signal })
      },
      exited: input.exited,
      signal: input.signal
    })
  }

  /** Clear registered owner-view session (e.g. session revoked or child exited). */
  clearOwnerViewSession(options?: { clearRemote?: boolean }): Promise<void> {
    return this.ownerSession.clear(options)
  }

  /** Active owner-view session registration summary, if any. */
  currentOwnerViewSession(): ActiveOwnerSessionRegistration | undefined {
    return this.ownerSession.current()
  }

  /**
   * Clear statement, scope, owner-session registration, and grants (on revocation/switch/sign-out/unlink)
   * synchronously BEFORE any slow async step (§7.1).
   *
   * Zero Platform RPCs fire if the feature was never enabled or was managed-restricted.
   */
  clearForLifecycle(
    reason: HostStatementLifecycleReason,
    options: { deviceServiceId?: string; accountKey?: string; onNoLinkHolders?: () => Promise<void> | void } = {}
  ): Promise<void> {
    if (!this.isActive() && !this.hasActivated) {
      // Feature is OFF (or managed) and never activated: still clear any local state synchronously,
      // with zero Platform RPCs.
      this.activeDoorIdentity = undefined
      void this.ownerSession.clear({ clearRemote: false })

      return Promise.resolve()
    }

    return this.hostStatement.clearForLifecycle(reason, options)
  }

  /**
   * Explicit S10 local account-deletion cleanup (§8.2).
   * Erases grants, classification cache, phone switches, workspace HMAC secret, active statement,
   * owner-view session registration, and `atum_phone_actions` rows from the account's Work SQLite store.
   *
   * Each cached store (`grantStore`, `classificationStore`) and active runtime handle is checked
   * independently against the exact target `accountKey` so erasing Account B can NEVER touch
   * Account A's cached switches, grants, or HMAC secret.
   */
  async eraseAccount(account: {
    accountKey: string
    root: string
    deviceServiceId?: string
  }): Promise<WorkPhoneEraseReport> {
    const store = this.options.secretStore({ key: account.accountKey, root: account.root })

    return eraseAccountWorkPhoneData({
      accountKey: account.accountKey,
      root: account.root,
      store,
      clearActiveRuntime: async () => {
        if (
          this.grantStore &&
          (this.grantStore.accountKey === account.accountKey || this.grantStore.root === account.root)
        ) {
          this.grantStore.store.erase()
          this.grantStore = undefined
        }

        if (
          this.classificationStore &&
          (this.classificationStore.accountKey === account.accountKey || this.classificationStore.root === account.root)
        ) {
          this.classificationStore.store.erase()
          this.classificationStore = undefined
        }

        const activeBinding = this.options.getBinding()
        const activeStatement = this.hostStatement.current()
        const matchesActiveBinding = activeBinding?.accountKey === account.accountKey
        const matchesDoor = this.activeDoorIdentity?.accountKey === account.accountKey
        const matchesOwnerSession = this.ownerSession.current()?.accountKey === account.accountKey
        const matchesStatementDevice = Boolean(
          account.deviceServiceId && activeStatement?.statement.deviceServiceId === account.deviceServiceId
        )

        if (matchesActiveBinding || matchesDoor) {
          this.phoneNames.clear()
        }

        if (matchesActiveBinding || matchesDoor || matchesOwnerSession || matchesStatementDevice) {
          await this.clearForLifecycle('sign_out', {
            accountKey: account.accountKey,
            deviceServiceId: account.deviceServiceId
          })
        } else {
          await this.ownerSession.clear({ accountKey: account.accountKey })
          await this.options.managedLink.release('phone', { accountKey: account.accountKey }).catch(() => undefined)
        }
      }
    })
  }

  /** Permanent shutdown on app quit: closes scope hub and clears local state. */
  async dispose(): Promise<void> {
    await this.clearForLifecycle('teardown')
    this.scopeHub.close()
  }

  // ------------------------------------------------------------------ Settings IPC Surface (Slice 2/3)

  /**
   * Safe, non-secret status summary for Settings UI. Always fails closed when OFF or managed.
   *
   * `managed` is reported only while the feature flag is ON: with the flag OFF the Settings pane must draw no phone
   * chrome at all (not even the managed-Mac card), so `{ enabled: false, managed: false }` is the one flag-OFF shape.
   */
  status(): WorkPhoneStatusSnapshot {
    const flagOn = this.isEnabledFn()
    const managed = flagOn && this.isManagedFn()

    if (!flagOn || managed) {
      return {
        enabled: false,
        managed,
        bound: false,
        pairedPhones: [],
        projects: [],
        statement: {
          active: false,
          grantCount: 0,
          classGen: 0
        }
      }
    }

    const binding = this.options.getBinding()

    if (!binding || !binding.enrollmentActive || binding.managed || !isLowercaseUuid(binding.owner)) {
      return {
        enabled: true,
        managed: false,
        bound: false,
        pairedPhones: [],
        projects: [],
        statement: {
          active: false,
          grantCount: 0,
          classGen: 0
        }
      }
    }

    const pairedPhones = this.buildPairedPhoneSummaries(binding)
    const projects = this.buildProjectSummaries(binding)
    const stmt = this.hostStatement.current()

    return {
      enabled: true,
      managed: false,
      bound: true,
      pairedPhones,
      projects,
      statement: {
        active: Boolean(stmt),
        ...(stmt ? { issuedAt: stmt.statement.issuedAt, expiresAt: stmt.statement.expiresAt } : {}),
        grantCount: stmt?.statement.grants.length ?? 0,
        classGen: this.currentClassificationGen(binding)
      }
    }
  }

  /** List owner's registered phones with computed 6-digit comparison codes (§7.2). */
  async listPhones(): Promise<WorkPhoneDirectoryPhone[]> {
    const binding = this.requireActiveBound()
    const signer = this.options.deviceSigner()

    if (!signer) {
      throw new Error('work_phone_signer_unavailable')
    }

    const [rawDirectory, macKeys] = await Promise.all([
      this.options.callPlatform('work_phone_directory_read', { deviceServiceId: binding.deviceServiceId }),
      signer.publicKeys()
    ])

    this.assertSameAccountBinding(binding)

    const entries = parseDirectoryEntries(rawDirectory)

    if (!entries) {
      throw new Error('work_phone_directory_invalid')
    }

    for (const entry of entries) {
      if (entry.displayName) {
        this.phoneNames.set(entry.phoneId, entry.displayName)
      }
    }

    const grantStore = this.currentMatchingGrantStore()

    if (grantStore) {
      const removed = grantStore.reconcileDirectory(entries)

      if (removed.length > 0) {
        void this.triggerPublishAfterMutation('grants')
      }
    }

    return entries.map(entry => {
      const state: 'active' | 'revoked' = entry.state === 'active' ? 'active' : 'revoked'
      let pairingCode: string | null = null

      if (
        state === 'active' &&
        isValidP256SpkiB64u(entry.identityKey) &&
        isValidP256SpkiB64u(entry.approvalKey)
      ) {
        try {
          pairingCode = computeWorkPhonePairingCode({
            phoneIdentitySpki: entry.identityKey,
            phoneApprovalSpki: entry.approvalKey,
            macIdentitySpki: macKeys.identity.spki,
            deviceServiceId: binding.deviceServiceId,
            enrollmentEpoch: binding.enrollmentEpoch
          }).code
        } catch {
          pairingCode = null
        }
      }

      const readRow = grantStore?.findGrant(entry.phoneId, entry.epoch, 'read')
      const replyRow = grantStore?.findGrant(entry.phoneId, entry.epoch, 'reply')
      const decideRow = grantStore?.findGrant(entry.phoneId, entry.epoch, 'decide')

      return {
        phoneId: entry.phoneId,
        displayName: entry.displayName ?? entry.phoneId,
        phoneEpoch: entry.epoch,
        identityKey: entry.identityKey,
        approvalKey: entry.approvalKey,
        enrollmentEpoch: binding.enrollmentEpoch,
        state,
        pairingCode,
        paired: Boolean(readRow),
        grants: {
          read: Boolean(readRow),
          reply: Boolean(replyRow),
          decide: Boolean(decideRow)
        }
      }
    })
  }

  /**
   * Confirm pairing a phone after code comparison, writing read + optional reply/decide grants (§7.2).
   *
   * Re-fetches the live Platform phone directory and rejects without writing any grant rows if
   * `phoneEpoch`, `identityKey`, `approvalKey`, or `enrollmentEpoch` / `pairingCode` rotated
   * between `listPhones()` and `confirmPhone()`.
   */
  async confirmPhone(input: WorkPhoneConfirmInput): Promise<WorkPhoneStatusSnapshot> {
    const binding = this.requireActiveBound()
    const signer = this.options.deviceSigner()

    if (!signer) {
      throw new Error('work_phone_signer_unavailable')
    }

    if (
      !Number.isSafeInteger(input.phoneEpoch) ||
      input.phoneEpoch < 1 ||
      !isValidP256SpkiB64u(input.identityKey) ||
      !isValidP256SpkiB64u(input.approvalKey)
    ) {
      throw new Error('work_phone_confirm_invalid')
    }

    if (input.enrollmentEpoch !== undefined && input.enrollmentEpoch !== binding.enrollmentEpoch) {
      throw new Error('work_phone_pairing_code_stale')
    }

    const identity = await this.ensureDoorIdentity(binding)
    const [rawDirectory, macKeys] = await Promise.all([
      this.options.callPlatform('work_phone_directory_read', {
        deviceServiceId: binding.deviceServiceId
      }),
      signer.publicKeys()
    ])

    this.assertSameAccountBinding(binding)

    const entries = parseDirectoryEntries(rawDirectory)

    if (!entries) {
      throw new Error('work_phone_directory_invalid')
    }

    const entry = entries.find(item => item.phoneId === input.phoneId)

    if (!entry) {
      throw new Error('work_phone_not_found')
    }

    if (entry.state !== 'active') {
      throw new Error('work_phone_revoked')
    }

    if (
      entry.epoch !== input.phoneEpoch ||
      entry.identityKey !== input.identityKey ||
      entry.approvalKey !== input.approvalKey
    ) {
      throw new Error('work_phone_key_rotated')
    }

    if (!isValidP256SpkiB64u(entry.identityKey) || !isValidP256SpkiB64u(entry.approvalKey)) {
      throw new Error('work_phone_directory_invalid')
    }

    const recomputedCode = computeWorkPhonePairingCode({
      phoneIdentitySpki: entry.identityKey,
      phoneApprovalSpki: entry.approvalKey,
      macIdentitySpki: macKeys.identity.spki,
      deviceServiceId: binding.deviceServiceId,
      enrollmentEpoch: binding.enrollmentEpoch
    }).code

    if (input.pairingCode !== undefined && input.pairingCode !== recomputedCode) {
      throw new Error('work_phone_pairing_code_stale')
    }

    if (entry.displayName) {
      this.phoneNames.set(entry.phoneId, entry.displayName)
    }

    const { grantStore } = this.ensureStores(binding, identity)
    grantStore.reconcileDirectory(entries)

    const purposes: WorkPhonePurpose[] = ['read']

    if (input.reply) {
      purposes.push('reply')
    }

    if (input.decide) {
      purposes.push('decide')
    }

    grantStore.setPhoneGrants({
      phoneId: entry.phoneId,
      phoneEpoch: entry.epoch,
      identityKey: entry.identityKey,
      approvalKey: entry.approvalKey,
      purposes
    })

    await this.triggerPublishAfterMutation('grants')

    return this.status()
  }

  /** Update reply/decide grants for an already-paired phone (§7.2). */
  async updatePhoneGrants(input: WorkPhoneUpdateGrantsInput): Promise<WorkPhoneStatusSnapshot> {
    const binding = this.requireActiveBound()
    const identity = await this.ensureDoorIdentity(binding)
    const { grantStore } = this.ensureStores(binding, identity)

    const existingRead = grantStore.list().find(row => row.phoneId === input.phoneId && row.purpose === 'read')

    if (!existingRead) {
      throw new Error('work_phone_not_paired')
    }

    const purposes: WorkPhonePurpose[] = ['read']

    if (input.reply) {
      purposes.push('reply')
    }

    if (input.decide) {
      purposes.push('decide')
    }

    grantStore.setPhoneGrants({
      phoneId: existingRead.phoneId,
      phoneEpoch: existingRead.phoneEpoch,
      identityKey: existingRead.identityKey,
      approvalKey: existingRead.approvalKey,
      purposes
    })

    await this.triggerPublishAfterMutation('grants')

    return this.status()
  }

  /** Remove all grants for a paired phone and renew HostStatement immediately (§7.2). */
  async removePhone(input: WorkPhoneRemoveInput): Promise<WorkPhoneStatusSnapshot> {
    const binding = this.requireActiveBound()
    let grantStore = this.currentMatchingGrantStore()

    if (!grantStore && binding.verifiedChild) {
      const identity = await this.ensureDoorIdentity(binding)
      grantStore = this.ensureStores(binding, identity).grantStore
    }

    if (grantStore) {
      grantStore.removePhone(input.phoneId)
    }

    await this.triggerPublishAfterMutation('grants')

    return this.status()
  }

  /**
   * Sign an owner `ProjectAttestation` with the Mac identity key and submit `work_project_classify` (§4).
   * Separate owner act from the per-project phone switch (§7.4): never auto-enables the phone switch.
   */
  async attestPersonalProject(input: WorkPhoneAttestProjectInput): Promise<WorkPhoneStatusSnapshot> {
    const binding = this.requireActiveBound()
    const signer = this.options.deviceSigner()

    if (!signer) {
      throw new Error('work_phone_signer_unavailable')
    }

    const identity = await this.ensureDoorIdentity(binding)
    const { classificationStore } = this.ensureStores(binding, identity)

    const localProjects = this.listLocalProjects(binding.root)
    const project = localProjects.find(item => item.projectId === input.projectId)

    if (!project) {
      throw new Error('work_phone_project_not_found')
    }

    const workspaceDigest = classificationStore.workspaceDigestForRoot(project.canonicalWorkspaceRoot)
    const signed = await signWorkProjectAttestation(
      {
        deviceServiceId: binding.deviceServiceId,
        enrollmentEpoch: binding.enrollmentEpoch,
        owner: binding.owner,
        environmentId: identity.environmentId,
        projectId: project.projectId,
        workspaceDigest,
        managed: false,
        attestedAt: this.now()
      },
      signer
    )

    const rawReply = await this.options.callPlatform('work_project_classify', {
      attestation: signed.attestation,
      signature: signed.signature
    })

    this.assertSameAccountBinding(binding)

    const record = extractSingleClassificationRecord(rawReply, binding.owner)

    if (
      !record ||
      record.deviceServiceId !== binding.deviceServiceId ||
      record.environmentId !== identity.environmentId ||
      record.projectId !== project.projectId
    ) {
      throw new Error('work_phone_classification_invalid')
    }

    classificationStore.upsertPlatformRecord(record)
    await this.triggerPublishAfterMutation('classification')

    return this.status()
  }

  /** Toggle per-project phone switch (§7.4). Requires a cached personal classification to turn ON; bumps scope hub. */
  async setProjectPhoneSwitch(input: WorkPhoneProjectSwitchInput): Promise<WorkPhoneStatusSnapshot> {
    const binding = this.requireActiveBound()
    const identity = await this.ensureDoorIdentity(binding)
    const { classificationStore } = this.ensureStores(binding, identity)

    if (input.enabled) {
      const localProjects = this.listLocalProjects(binding.root)
      const project = localProjects.find(item => item.projectId === input.projectId)

      if (!project) {
        throw new Error('work_phone_project_not_found')
      }

      const workspaceDigest = classificationStore.workspaceDigestForRoot(project.canonicalWorkspaceRoot)
      const record = classificationStore
        .classifications()
        .find(item => item.projectId === project.projectId)

      if (
        !record ||
        record.workspaceDigest !== workspaceDigest ||
        record.classification !== 'personal' ||
        record.basis !== 'owner_attested'
      ) {
        throw new Error('work_phone_project_not_personal')
      }

      classificationStore.setPhoneSwitch(project.projectId, workspaceDigest, true)
    } else {
      const existingSwitch = classificationStore
        .phoneSwitches()
        .find(item => item.projectId === input.projectId)

      if (existingSwitch) {
        classificationStore.setPhoneSwitch(existingSwitch.projectId, existingSwitch.workspaceDigest, false)
      } else {
        const localProjects = this.listLocalProjects(binding.root)
        const project = localProjects.find(item => item.projectId === input.projectId)

        if (project) {
          const workspaceDigest = classificationStore.workspaceDigestForRoot(project.canonicalWorkspaceRoot)
          classificationStore.setPhoneSwitch(project.projectId, workspaceDigest, false)
        }
      }
    }

    this.options.onStateChanged?.()

    return this.status()
  }

  // ------------------------------------------------------------------ Internal helpers

  private requireActiveBound(): WorkPhoneRuntimeBinding {
    if (!this.isEnabledFn()) {
      throw new Error('work_phone_disabled')
    }

    if (this.isManagedFn()) {
      throw new Error('work_phone_managed_restricted')
    }

    const binding = this.options.getBinding()

    if (
      !binding ||
      !binding.enrollmentActive ||
      binding.managed ||
      !isLowercaseUuid(binding.owner) ||
      !isLowercaseUuid(binding.deviceServiceId) ||
      !Number.isSafeInteger(binding.enrollmentEpoch) ||
      binding.enrollmentEpoch < 1 ||
      !Number.isSafeInteger(binding.routeEpoch) ||
      binding.routeEpoch < 1
    ) {
      throw new Error('work_phone_unavailable')
    }

    return binding
  }

  private assertSameAccountBinding(before: WorkPhoneRuntimeBinding): void {
    if (!this.isActive()) {
      throw new Error('work_phone_unavailable')
    }

    const current = this.options.getBinding()

    if (
      !current ||
      current.managed ||
      !current.enrollmentActive ||
      current.accountKey !== before.accountKey ||
      current.accountGeneration !== before.accountGeneration ||
      current.owner !== before.owner ||
      current.deviceServiceId !== before.deviceServiceId ||
      current.enrollmentEpoch !== before.enrollmentEpoch
    ) {
      throw new Error('work_account_changed')
    }
  }

  private currentHostBinding(): HostStatementBindingSnapshot | undefined {
    const binding = this.options.getBinding()

    if (!binding) {
      return undefined
    }

    return {
      ...binding,
      managed: binding.managed || this.isManagedFn()
    }
  }

  private currentAdmissionBinding(): AdmissionBindingSnapshot | undefined {
    if (!this.isActive()) {
      return undefined
    }

    const binding = this.currentHostBinding()

    if (!isEligibleForHostStatement(binding)) {
      return undefined
    }

    const door = this.activeDoorIdentity

    if (
      !door ||
      door.accountKey !== binding.accountKey ||
      door.accountGeneration !== binding.accountGeneration ||
      door.childId !== binding.verifiedChild.id
    ) {
      return undefined
    }

    return {
      accountKey: binding.accountKey,
      accountGeneration: binding.accountGeneration,
      owner: binding.owner,
      deviceServiceId: binding.deviceServiceId,
      enrollmentEpoch: binding.enrollmentEpoch,
      routeEpoch: binding.routeEpoch,
      environmentId: door.identity.environmentId,
      environmentKeyId: door.identity.environmentKeyId,
      managed: false
    }
  }

  private currentMatchingGrantStore(): WorkPhoneGrantStore | undefined {
    const binding = this.options.getBinding()

    if (
      !binding ||
      !this.grantStore ||
      this.grantStore.accountKey !== binding.accountKey ||
      this.grantStore.root !== binding.root
    ) {
      return undefined
    }

    return this.grantStore.store
  }

  private currentClassificationGen(explicitBinding?: WorkPhoneRuntimeBinding): number {
    const binding = explicitBinding ?? this.options.getBinding()

    if (
      !binding ||
      !this.classificationStore ||
      this.classificationStore.accountKey !== binding.accountKey ||
      this.classificationStore.root !== binding.root
    ) {
      return 0
    }

    return this.classificationStore.store.classGen
  }

  private ensureStores(
    binding: WorkPhoneRuntimeBinding,
    identity: DoorLocalIdentity
  ): { grantStore: WorkPhoneGrantStore; classificationStore: WorkPhoneClassificationStore } {
    const store = this.options.secretStore({ key: binding.accountKey, root: binding.root })
    const grantBinding = {
      owner: binding.owner,
      accountKey: binding.accountKey,
      deviceServiceId: binding.deviceServiceId,
      enrollmentEpoch: binding.enrollmentEpoch,
      environmentKeyId: identity.environmentKeyId
    }

    if (
      !this.grantStore ||
      this.grantStore.accountKey !== binding.accountKey ||
      this.grantStore.root !== binding.root
    ) {
      this.grantStore = {
        accountKey: binding.accountKey,
        root: binding.root,
        store: new WorkPhoneGrantStore({
          store,
          binding: grantBinding,
          now: this.now,
          onChanged: reason => {
            this.scopeHub.bump(reason)
            this.options.onStateChanged?.()
          }
        })
      }
    } else {
      this.grantStore.store.reconcileBinding(grantBinding)
    }

    const clsBinding = {
      accountKey: binding.accountKey,
      owner: binding.owner,
      deviceServiceId: binding.deviceServiceId,
      environmentId: identity.environmentId
    }

    if (
      !this.classificationStore ||
      this.classificationStore.accountKey !== binding.accountKey ||
      this.classificationStore.root !== binding.root
    ) {
      this.classificationStore = {
        accountKey: binding.accountKey,
        root: binding.root,
        store: new WorkPhoneClassificationStore({
          store,
          binding: clsBinding,
          managed: this.isManagedFn() || binding.managed,
          onChanged: reason => {
            this.scopeHub.bump(reason)
            this.options.onStateChanged?.()
          }
        })
      }
    } else {
      this.classificationStore.store.setManaged(this.isManagedFn() || binding.managed)
      this.classificationStore.store.reconcileBinding(clsBinding)
    }

    return {
      grantStore: this.grantStore.store,
      classificationStore: this.classificationStore.store
    }
  }

  private async ensureDoorIdentity(binding: WorkPhoneRuntimeBinding): Promise<DoorLocalIdentity> {
    const child = binding.verifiedChild

    if (!child) {
      throw new Error('work_phone_door_unavailable')
    }

    if (
      this.activeDoorIdentity &&
      this.activeDoorIdentity.accountKey === binding.accountKey &&
      this.activeDoorIdentity.accountGeneration === binding.accountGeneration &&
      this.activeDoorIdentity.childId === child.id
    ) {
      return this.activeDoorIdentity.identity
    }

    const abort = new AbortController()
    const readIdentity = this.options.readIdentity ?? ((target, signal) =>
      readDoorLocalIdentity({
        workOrigin: target.origin,
        connectorToken: target.connectorToken,
        fetch: this.request,
        signal
      })
    )
    const identity = await readIdentity(child, abort.signal)
    this.assertSameAccountBinding(binding)

    const currentChild = this.options.getBinding()?.verifiedChild

    if (!currentChild || currentChild.id !== child.id) {
      throw new Error('work_account_changed')
    }

    this.activeDoorIdentity = {
      accountKey: binding.accountKey,
      accountGeneration: binding.accountGeneration,
      childId: child.id,
      identity
    }
    this.ensureStores(binding, identity)

    return identity
  }

  private async readManagedEndpoint(
    child: NonNullable<HostStatementBindingSnapshot['verifiedChild']>,
    signal: AbortSignal
  ): Promise<string | undefined> {
    const binding = this.options.getBinding()

    if (!binding || !isEligibleForHostStatement(this.currentHostBinding()) || binding.verifiedChild?.id !== child.id) {
      return undefined
    }

    const accountKey = binding.accountKey
    const accountGeneration = binding.accountGeneration
    const deviceServiceId = binding.deviceServiceId
    const store = this.options.secretStore({ key: accountKey, root: binding.root })
    const ownerFetch = this.options.ownerFetchFor(accountKey, child.origin)

    const current = () => {
      if (!this.isActive() || signal.aborted) {
        return false
      }

      const active = this.options.getBinding()

      return Boolean(
        active &&
        !active.managed &&
        active.enrollmentActive &&
        active.accountKey === accountKey &&
        active.accountGeneration === accountGeneration &&
        active.deviceServiceId === deviceServiceId &&
        active.verifiedChild?.id === child.id
      )
    }

    const endpoint = await this.options.managedLink.hold('phone', {
      accountKey,
      store,
      workOrigin: child.origin,
      ownerFetch,
      assertion: () =>
        this.options.connectAssertion
          ? this.options.connectAssertion()
          : Promise.reject(new Error('work_connect_unavailable')),
      current,
      signal,
      disconnect: async () => {
        // Trigger synchronous unlink teardown without awaiting `inFlightPublish` from inside itself.
        void this.clearForLifecycle('unlink', { deviceServiceId, accountKey }).catch(() => undefined)
      }
    })

    return endpoint?.tunnelOrigin
  }

  private async reconcileBeforeRenew(identity: DoorLocalIdentity, signal: AbortSignal): Promise<void> {
    const binding = this.options.getBinding()

    if (!binding || !isEligibleForHostStatement(this.currentHostBinding()) || signal.aborted) {
      return
    }

    const previousKeyId =
      this.activeDoorIdentity?.accountKey === binding.accountKey
        ? this.activeDoorIdentity.identity.environmentKeyId
        : undefined

    this.activeDoorIdentity = {
      accountKey: binding.accountKey,
      accountGeneration: binding.accountGeneration,
      childId: binding.verifiedChild!.id,
      identity
    }

    const { grantStore, classificationStore } = this.ensureStores(binding, identity)

    if (previousKeyId && previousKeyId !== identity.environmentKeyId) {
      this.scopeHub.bump('account_binding')
    }

    // §7.2: At start and each renewal, delete grant rows for phones absent or revoked in the directory.
    try {
      const rawDirectory = await this.options.callPlatform('work_phone_directory_read', {
        deviceServiceId: binding.deviceServiceId
      })

      if (signal.aborted) {
        return
      }

      const entries = parseDirectoryEntries(rawDirectory)

      if (entries) {
        for (const entry of entries) {
          if (entry.displayName) {
            this.phoneNames.set(entry.phoneId, entry.displayName)
          }
        }

        grantStore.reconcileDirectory(entries)
      }
    } catch {
      this.options.log?.('[atum-work-phone] directory_reconcile_failed')
    }

    // §4: Refresh classification cache on start and each renewal.
    try {
      await this.refreshClassificationsFor(binding, identity, classificationStore, signal)
    } catch {
      this.options.log?.('[atum-work-phone] classification_refresh_failed')
    }

    // §4, §7.4: Reconcile live local projects; clear stale local & remote classifications if workspace root changed.
    this.reconcileLocalProjectsAndClearStale(binding, identity.environmentId, classificationStore)
  }

  private async refreshClassificationsFromPlatform(signal?: AbortSignal): Promise<void> {
    const binding = this.options.getBinding()
    const door = this.activeDoorIdentity

    if (
      !binding ||
      !door ||
      door.accountKey !== binding.accountKey ||
      door.accountGeneration !== binding.accountGeneration
    ) {
      return
    }

    const { classificationStore } = this.ensureStores(binding, door.identity)
    await this.refreshClassificationsFor(binding, door.identity, classificationStore, signal)
  }

  private async refreshClassificationsFor(
    binding: WorkPhoneRuntimeBinding,
    identity: DoorLocalIdentity,
    classificationStore: WorkPhoneClassificationStore,
    signal?: AbortSignal
  ): Promise<void> {
    if (signal?.aborted) {
      return
    }

    const raw = await this.options.callPlatform('work_project_classifications_read', {
      deviceServiceId: binding.deviceServiceId,
      environmentId: identity.environmentId
    })

    if (signal?.aborted) {
      return
    }

    const current = this.options.getBinding()

    if (
      !current ||
      current.accountKey !== binding.accountKey ||
      current.accountGeneration !== binding.accountGeneration ||
      current.owner !== binding.owner ||
      current.deviceServiceId !== binding.deviceServiceId
    ) {
      return
    }

    const parsed = parseClassificationsResponse(raw, binding.owner)

    if (parsed) {
      classificationStore.setPlatformClassifications(parsed.records, parsed.generation)
    }
  }

  private reconcileLocalProjectsAndClearStale(
    binding: WorkPhoneRuntimeBinding,
    environmentId: string,
    classificationStore: WorkPhoneClassificationStore
  ): CurrentWorkProject[] {
    const localProjects = this.listLocalProjects(binding.root)
    const currentProjects: CurrentWorkProject[] = localProjects.map(project => ({
      projectId: project.projectId,
      workspaceDigest: classificationStore.workspaceDigestForRoot(project.canonicalWorkspaceRoot)
    }))

    const invalidated = classificationStore.reconcileProjects(currentProjects)

    for (const projectId of invalidated) {
      void this.options
        .callPlatform('work_project_classification_clear', {
          deviceServiceId: binding.deviceServiceId,
          environmentId,
          projectId
        })
        .catch(() => undefined)
    }

    return currentProjects
  }

  private computeCurrentPersonalScope(): string[] {
    if (!this.isActive()) {
      return []
    }

    const binding = this.options.getBinding()
    const door = this.activeDoorIdentity
    const cls = this.classificationStore

    if (
      !binding ||
      binding.managed ||
      !door ||
      !cls ||
      cls.accountKey !== binding.accountKey ||
      cls.root !== binding.root ||
      door.accountKey !== binding.accountKey ||
      door.accountGeneration !== binding.accountGeneration
    ) {
      return []
    }

    const currentProjects = this.reconcileLocalProjectsAndClearStale(
      binding,
      door.identity.environmentId,
      cls.store
    )

    return cls.store.personalScope(currentProjects)
  }

  private statementGrantsFor(identity: DoorLocalIdentity) {
    const binding = this.options.getBinding()

    if (!binding || !this.isActive()) {
      return []
    }

    const { grantStore } = this.ensureStores(binding, identity)

    return grantStore.statementGrants()
  }

  private handleImmediateClear(reason: HostStatementLifecycleReason, accountKey?: string): void {
    if (!accountKey || this.activeDoorIdentity?.accountKey === accountKey) {
      this.activeDoorIdentity = undefined
      this.lastRouteEpoch = undefined
    }

    void this.ownerSession.clear(accountKey ? { accountKey } : undefined)

    if (
      GRANT_CLEARING_REASONS.has(reason) &&
      this.grantStore &&
      (!accountKey || this.grantStore.accountKey === accountKey)
    ) {
      try {
        this.grantStore.store.clearAll()
      } catch {
        // In-memory grant rows are already cleared and scope bumped; never abort lifecycle clear on a keychain write failure.
      }
    }
  }

  private async triggerPublishAfterMutation(trigger: HostStatementChangeTrigger): Promise<void> {
    if (!this.isActive()) {
      return
    }

    this.hasActivated = true

    if (this.hostStatement.current()) {
      await this.hostStatement.notifyChanged(trigger).catch(() => undefined)
    } else {
      await this.hostStatement.start().catch(() => undefined)
    }
  }

  private resolveJwksKey(kid: string, signal?: AbortSignal) {
    const origin = this.options.platformOrigin()

    if (!origin) {
      return Promise.resolve(undefined)
    }

    if (!this.jwksCache || this.jwksCache.origin !== origin) {
      this.jwksCache = {
        origin,
        cache: new WorkPhoneJwksCache({
          jwksUrl: `${origin}/api/work/phone/jwks`,
          fetch: this.request,
          now: this.now
        })
      }
    }

    return this.jwksCache.cache.getKey(kid, signal)
  }

  private listLocalProjects(root: string): LocalWorkProject[] {
    return this.listProjectsFn(workSessionPaths({ root }).database)
  }

  private buildPairedPhoneSummaries(binding: WorkPhoneRuntimeBinding): WorkPhonePairedPhone[] {
    const grantStore =
      this.grantStore?.accountKey === binding.accountKey && this.grantStore.root === binding.root
        ? this.grantStore.store
        : undefined

    if (!grantStore) {
      return []
    }

    const byPhone = new Map<string, WorkPhonePairedPhone>()

    for (const row of grantStore.list()) {
      const existing = byPhone.get(row.phoneId) ?? {
        phoneId: row.phoneId,
        ...(this.phoneNames.has(row.phoneId) ? { displayName: this.phoneNames.get(row.phoneId) } : {}),
        phoneEpoch: row.phoneEpoch,
        read: false,
        reply: false,
        decide: false,
        generation: row.generation,
        pairedAt: row.createdAt
      }

      if (row.purpose === 'read') {
        existing.read = true
      } else if (row.purpose === 'reply') {
        existing.reply = true
      } else if (row.purpose === 'decide') {
        existing.decide = true
      }

      if (row.generation > existing.generation) {
        existing.generation = row.generation
      }

      if (row.createdAt < existing.pairedAt) {
        existing.pairedAt = row.createdAt
      }

      byPhone.set(row.phoneId, existing)
    }

    return [...byPhone.values()].sort((a, b) => a.phoneId.localeCompare(b.phoneId))
  }

  private buildProjectSummaries(binding: WorkPhoneRuntimeBinding): WorkPhoneProjectSummary[] {
    const localProjects = this.listLocalProjects(binding.root)
    const cls =
      this.classificationStore?.accountKey === binding.accountKey && this.classificationStore.root === binding.root
        ? this.classificationStore.store
        : undefined

    if (!cls) {
      return localProjects.map(project => ({
        projectId: project.projectId,
        title: project.title,
        classification: 'unknown',
        basis: null,
        phoneEnabled: false,
        inScope: false
      }))
    }

    const currentProjects: CurrentWorkProject[] = localProjects.map(project => ({
      projectId: project.projectId,
      workspaceDigest: cls.workspaceDigestForRoot(project.canonicalWorkspaceRoot)
    }))
    const digestById = new Map(currentProjects.map(item => [item.projectId, item.workspaceDigest]))
    const scopeSet = new Set(cls.personalScope(currentProjects))
    const recordsByProject = new Map(cls.classifications().map(record => [record.projectId, record]))

    return localProjects.map(project => {
      const digest = digestById.get(project.projectId) ?? ''
      const record = recordsByProject.get(project.projectId)
      const matchingRecord = record && record.workspaceDigest === digest ? record : undefined
      const phoneEnabled = digest.length > 0 && cls.isPhoneSwitchEnabled(project.projectId, digest)

      return {
        projectId: project.projectId,
        title: project.title,
        classification: matchingRecord?.classification ?? 'unknown',
        basis: matchingRecord?.basis ?? null,
        phoneEnabled,
        inScope: scopeSet.has(project.projectId)
      }
    })
  }
}
