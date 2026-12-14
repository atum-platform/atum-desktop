import { createHmac, randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import type { CompanyWorkDesignationTarget } from '../../../shared/company-work/ipc'
import {
  COMPANY_WORK_OPAQUE_ID_RE,
  type CompanyWorkCapabilityDecision,
  isCompanyWorkEnabled,
  isCompanyWorkUuid
} from '../../../shared/company-work/protocol'
import { EncryptedStore, type SafeStorageLike } from '../../encrypted-store'
import type { DeviceSigner } from '../../matrix/device/device-key'
import { writeFileDurably } from '../session/files'
import { workSessionPaths } from '../session/paths'

import { sha256NodeHex } from './crypto'
import {
  companyWorkBaseDir,
  readAndVerifySignedCompanySyncContext,
  readCompanyCustodyLock,
  readPendingCompanyDesignate
} from './custody'

/**
 * Main-process Company Work Designation Target Resolver (`D1-teammate` gap 2).
 *
 * Resolves `{ workProjectId, workspaceDigest, rootDigest }` for this Mac's eligible Work project
 * without ever exposing raw filesystem paths to the renderer or importing Personal Work modules
 * (strictly satisfying `check-client-boundary.mjs`).
 *
 * Fail-closed (`null`) when:
 * - rollout is OFF (`ATUM_COMPANY_WORK_ENABLED` unset or `Atum-Company-Work: 1` capability not capable)
 * - this Mac is not enrolled or has no identity signer
 * - custody lock is corrupt or belongs to a different company/project
 * - no eligible local Work project exists on this Mac
 */

const WORKSPACE_DIGEST_SECRET_KEY = 'company_work_workspace_digest_secret'

export interface CompanyWorkLocalProject {
  projectId: string
  title: string
  canonicalWorkspaceRoot: string
}

export interface CompanyWorkDesignationTargetResolverOptions {
  /** Feature flag gate (defaults to `isCompanyWorkEnabled()`, strictly OFF by default). */
  isEnabled?(): boolean
  /** Evaluate (and optionally refresh) `Atum-Company-Work: 1` capability for `companyId`. */
  capabilityFor(companyId: string): Promise<CompanyWorkCapabilityDecision> | CompanyWorkCapabilityDecision
  /** OS home directory (`~/.atum/cw`); defaults to `os.homedir()`. */
  homeDir?: string
  /** Current signed-in account's Work root directory (`workAccountRoot`). */
  accountRoot(): string | undefined
  /** Active enrolled Mac identity. */
  deviceIdentity(): { deviceServiceId: string; enrollmentEpoch: number } | undefined
  /** Active Mac identity signer (`DeviceSigner`). */
  deviceSigner(): DeviceSigner | null
  /** Optional OS keychain safeStorage (used to protect the Mac-local workspace digest HMAC key). */
  safeStorage?: SafeStorageLike
  /** Optional override for listing local Work projects from SQLite (testing). */
  listProjects?(databasePath: string): CompanyWorkLocalProject[]
  /** Optional environment map for `ATUM_COMPANY_WORK_PROJECT_ID` selection override. */
  env?: Readonly<Record<string, string | undefined>>
}

function canonicalizeLocalWorkspaceRoot(rawRoot: string): string | null {
  if (typeof rawRoot !== 'string') {
    return null
  }

  if (!isAbsolute(rawRoot) || rawRoot.includes('\0')) {
    return null
  }

  try {
    const root = realpathSync(rawRoot)
    return statSync(root).isDirectory() ? root : null
  } catch {
    return null
  }
}

/**
 * Self-contained read-only SQLite reader for local Work projects (`statev2.sqlite`).
 * Intentionally avoids importing any Personal Work module (`electron/work/phone/**`).
 */
export function readCompanyWorkEligibleLocalProjects(databasePath: string): CompanyWorkLocalProject[] {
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

    for (const col of ['title', 'workspace_root', 'deleted_at', 'is_scratch', 'payload_json'] as const) {
      if (columns.has(col)) {
        selectCols.push(col)
      }
    }

    const rows = db.prepare(`SELECT ${selectCols.join(', ')} FROM ${tableName}`).all() as Record<string, unknown>[]
    const byId = new Map<string, CompanyWorkLocalProject>()

    for (const row of rows) {
      const projectId = typeof row.project_id === 'string' ? row.project_id : undefined

      if (!projectId || !COMPANY_WORK_OPAQUE_ID_RE.test(projectId)) {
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
          continue
        }
      }

      if (payload?.deletedAt !== undefined && payload.deletedAt !== null) {
        continue
      }

      if (payload?.isScratch === true || payload?.scratch === true || payload?.kind === 'scratch') {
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

      const canonicalWorkspaceRoot = canonicalizeLocalWorkspaceRoot(rawRoot)

      if (!canonicalWorkspaceRoot) {
        continue
      }

      const title =
        typeof row.title === 'string' && row.title.trim().length > 0
          ? row.title.trim()
          : typeof payload?.title === 'string' && payload.title.trim().length > 0
            ? payload.title.trim()
            : typeof payload?.name === 'string' && payload.name.trim().length > 0
              ? payload.name.trim()
              : basename(canonicalWorkspaceRoot) || projectId

      byId.set(projectId, { projectId, title, canonicalWorkspaceRoot })
    }

    return [...byId.values()].sort((a, b) => a.projectId.localeCompare(b.projectId))
  } catch {
    return []
  } finally {
    db?.close()
  }
}

function loadOrCreateCompanyWorkspaceDigestSecret(homeDir: string, safeStorage?: SafeStorageLike): Buffer {
  const baseDir = companyWorkBaseDir(homeDir)

  if (safeStorage?.isEncryptionAvailable()) {
    const store = new EncryptedStore(join(baseDir, 'workspace-digest.secrets.json'), safeStorage, 'company-work:')
    let raw = store.getItem(WORKSPACE_DIGEST_SECRET_KEY)

    if (!raw) {
      raw = randomBytes(32).toString('base64url')
      store.setItem(WORKSPACE_DIGEST_SECRET_KEY, raw)
    }

    return Buffer.from(raw, 'base64url')
  }

  const keyFile = join(baseDir, 'workspace-digest.key')

  if (existsSync(keyFile)) {
    try {
      const raw = readFileSync(keyFile, 'utf8').trim()

      if (raw.length >= 32) {
        return Buffer.from(raw, 'base64url')
      }
    } catch {
      // Fall through to regenerate if unreadable.
    }
  }

  const secret = randomBytes(32)
  mkdirSync(dirname(keyFile), { recursive: true, mode: 0o700 })
  writeFileDurably(keyFile, `${secret.toString('base64url')}\n`)

  try {
    chmodSync(keyFile, 0o600)
  } catch {
    // Ignore on filesystems without POSIX chmod.
  }

  return secret
}

export function computeCompanyWorkWorkspaceDigest(secret: Uint8Array, canonicalWorkspaceRoot: string): string {
  return createHmac('sha256', secret).update(canonicalWorkspaceRoot, 'utf8').digest('hex')
}

export function computeCompanyWorkRootDigest(canonicalWorkspaceRoot: string): string {
  return sha256NodeHex(canonicalWorkspaceRoot)
}

/**
 * Resolve this Mac's eligible Work project + digests for designating or resuming `(companyId, companyProjectId)`.
 * Returns `null` cleanly (fail-closed) whenever rollout is off, Mac is not enrolled, custody conflicts,
 * or no eligible local Work project exists.
 */
export async function resolveCompanyWorkDesignationTarget(
  options: CompanyWorkDesignationTargetResolverOptions,
  companyId: string,
  companyProjectId: string
): Promise<CompanyWorkDesignationTarget | null> {
  // Never serialize filesystem or key-store error messages through Electron.
  return resolveLocalTarget(options, companyId, companyProjectId).catch(() => null)
}

async function resolveLocalTarget(
  options: CompanyWorkDesignationTargetResolverOptions,
  companyId: string,
  companyProjectId: string
): Promise<CompanyWorkDesignationTarget | null> {
  const isFlagEnabled = options.isEnabled ?? (() => isCompanyWorkEnabled())

  if (!isFlagEnabled() || !isCompanyWorkUuid(companyId) || !isCompanyWorkUuid(companyProjectId)) {
    return null
  }

  const cap = await options.capabilityFor(companyId)

  if (!cap.capable) {
    return null
  }

  const device = options.deviceIdentity()
  const signer = options.deviceSigner()

  if (!device || !signer) {
    return null
  }

  const homeDir = options.homeDir ?? homedir()
  const custody = readCompanyCustodyLock(homeDir)

  if (custody.status === 'corrupt') {
    return null
  }

  // Case A: Custody already exists on this Mac -> only resume the exact bound `(company, companyProject)`.
  if (custody.status === 'present') {
    if (custody.lock.company !== companyId || custody.lock.companyProject !== companyProjectId) {
      return null
    }

    if (custody.lock.state === 'erasing') {
      return null
    }

    const syncCtx = await readAndVerifySignedCompanySyncContext(signer, homeDir)

    if (
      syncCtx.status === 'verified' &&
      syncCtx.context.company === companyId &&
      syncCtx.context.homeId === custody.lock.homeId &&
      syncCtx.context.designationId === custody.lock.designation &&
      syncCtx.context.state !== 'abandoned' && syncCtx.context.state !== 'erased' &&
      syncCtx.context.companyProject === companyProjectId
    ) {
      return {
        workProjectId: syncCtx.context.workProjectId,
        workspaceDigest: syncCtx.context.workspaceDigest,
        rootDigest: syncCtx.context.rootDigest
      }
    }

    return null
  }

  // Case B: Replay an in-flight first designation if pending for the exact same `(company, companyProject)`.
  try {
    const pending = readPendingCompanyDesignate(homeDir)

    if (pending) {
      if (
        pending.company === companyId &&
        pending.companyProject === companyProjectId &&
        pending.deviceServiceId === device.deviceServiceId &&
        pending.enrollmentEpoch === device.enrollmentEpoch
      ) {
        return {
          workProjectId: pending.workProjectId,
          workspaceDigest: pending.workspaceDigest,
          rootDigest: pending.rootDigest
        }
      }

      // Another company/project designation is pending on this Mac.
      return null
    }
  } catch {
    return null
  }

  // Case C: First designation -> resolve eligible local Work project from this account's Work database.
  const accountRoot = options.accountRoot()

  if (!accountRoot) {
    return null
  }

  const listProjects = options.listProjects ?? readCompanyWorkEligibleLocalProjects
  const databasePath = workSessionPaths({ root: accountRoot }).database
  const projects = listProjects(databasePath)

  if (projects.length === 0) {
    return null
  }

  const env = options.env ?? process.env
  const preferredProjectId = env.ATUM_COMPANY_WORK_PROJECT_ID?.trim()
  // Never guess among unrelated roots or substitute a missing configured project.
  const selected = preferredProjectId
    ? projects.find(project => project.projectId === preferredProjectId)
    : projects.find(project => project.projectId === companyProjectId) ?? (projects.length === 1 ? projects[0] : undefined)

  if (!selected || !COMPANY_WORK_OPAQUE_ID_RE.test(selected.projectId)) {
    return null
  }

  const secret = loadOrCreateCompanyWorkspaceDigestSecret(homeDir, options.safeStorage)

  return {
    workProjectId: selected.projectId,
    workspaceDigest: computeCompanyWorkWorkspaceDigest(secret, selected.canonicalWorkspaceRoot),
    rootDigest: computeCompanyWorkRootDigest(selected.canonicalWorkspaceRoot)
  }
}
