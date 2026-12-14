import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, unlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

import { z } from 'zod'

import {
  COMPANY_WORK_UUID_RE,
  companyWorkCanonicalJson,
  companyWorkHomeDirSlug,
  companyWorkSha256Hex
} from '../../../shared/company-work/protocol'
import { writeFileDurably } from '../session/files'

/**
 * Persistent Company Work custody lock, home path derivation, Personal exclusion,
 * and mandatory company profile (§4.3 P0-6).
 *
 * The custody lock lives at `~/.atum/cw/custody.json` (mode 0600), outside every
 * per-account store, so it outlives Atum sign-out, account switch, and device
 * re-enrollment. While it exists (or cannot be cleanly proved absent), Personal
 * Work is strictly refused in this macOS account.
 */

export const COMPANY_WORK_CUSTODY_LOCKED_ERROR = 'work_company_custody_locked' as const
export const COMPANY_WORK_POLICY_FORBIDS_CONNECT_ERROR = 'company_work_policy_forbids_connect' as const
export const COMPANY_WORK_PROFILE_DIGEST_MISMATCH_ERROR = 'company_work_profile_digest_mismatch' as const

export const CompanyWorkCustodyStateSchema = z.enum(['active', 'sealed', 'erasing'])
export type CompanyWorkCustodyState = z.infer<typeof CompanyWorkCustodyStateSchema>

export const CompanyWorkCustodyLockSchema = z.strictObject({
  company: z.string().regex(COMPANY_WORK_UUID_RE),
  companyProject: z.string().regex(COMPANY_WORK_UUID_RE),
  designation: z.string().regex(COMPANY_WORK_UUID_RE),
  homeId: z.string().regex(COMPANY_WORK_UUID_RE),
  state: CompanyWorkCustodyStateSchema
})
export type CompanyWorkCustodyLock = z.infer<typeof CompanyWorkCustodyLockSchema>

export type CompanyWorkCustodyReadResult =
  | { status: 'absent' }
  | { status: 'present'; lock: CompanyWorkCustodyLock }
  | { status: 'corrupt'; reason: string }

/** Base directory for Company Work custody & homes: `~/.atum/cw`. */
export function companyWorkBaseDir(homeDir: string = homedir()): string {
  return join(homeDir, '.atum', 'cw')
}

/** Custody lock file path: `~/.atum/cw/custody.json`. */
export function companyWorkCustodyLockPath(homeDir: string = homedir()): string {
  return join(companyWorkBaseDir(homeDir), 'custody.json')
}

/** Deterministic company home path: `~/.atum/cw/<first 12 hex of sha256("atum.company-work\0" || homeId)>`. */
export function companyWorkHomePath(homeDir: string, homeId: string): string {
  const base = resolve(companyWorkBaseDir(homeDir))
  const slug = companyWorkHomeDirSlug(homeId)
  const target = resolve(base, slug)

  if (!target.startsWith(`${base}/`) && !target.startsWith(`${base}\\`)) {
    throw new Error('company_work_home_path_escape')
  }

  return target
}

/**
 * Fail-closed check for whether a company custody lock exists in this OS account.
 * Returns `true` if `custody.json` exists OR if stat fails with any error other than `ENOENT`/`ENOTDIR`
 * (e.g. `EACCES`), ensuring Personal Work is never admitted when custody state is uncertain.
 */
export function hasCompanyCustodyLock(homeDir: string = homedir()): boolean {
  const path = companyWorkCustodyLockPath(homeDir)

  try {
    statSync(path)

    return true
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code

    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return false
    }

    // Fail-closed: any permission/IO uncertainty keeps Personal Work blocked.
    return true
  }
}

/**
 * Read and strictly validate `~/.atum/cw/custody.json`.
 * Never throws: distinguishes `absent`, `present`, and `corrupt` (corrupt still blocks Personal Work).
 */
export function readCompanyCustodyLock(homeDir: string = homedir()): CompanyWorkCustodyReadResult {
  const path = companyWorkCustodyLockPath(homeDir)

  if (!existsSync(path)) {
    try {
      statSync(path)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | null)?.code

      if (code === 'ENOENT' || code === 'ENOTDIR') {
        return { status: 'absent' }
      }

      return { status: 'corrupt', reason: `stat_${code ?? 'error'}` }
    }
  }

  try {
    const raw = readFileSync(path, 'utf8')
    const parsedJson = JSON.parse(raw) as unknown
    const parsed = CompanyWorkCustodyLockSchema.safeParse(parsedJson)

    if (!parsed.success) {
      return { status: 'corrupt', reason: 'invalid_schema' }
    }

    return { status: 'present', lock: parsed.data }
  } catch {
    return { status: 'corrupt', reason: 'unreadable' }
  }
}

/**
 * Durably write `~/.atum/cw/custody.json` with mode `0600` inside a `0700` directory.
 */
export function writeCompanyCustodyLock(
  lock: CompanyWorkCustodyLock,
  homeDir: string = homedir()
): CompanyWorkCustodyLock {
  const validated = CompanyWorkCustodyLockSchema.parse(lock)
  const filePath = companyWorkCustodyLockPath(homeDir)
  const dir = dirname(filePath)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  writeFileDurably(filePath, `${JSON.stringify(validated, null, 2)}\n`)

  try {
    chmodSync(filePath, 0o600)
  } catch {
    // Ignore on platforms/filesystems without POSIX chmod support.
  }

  return validated
}

/**
 * Remove `~/.atum/cw/custody.json`.
 * MUST ONLY be called after Platform acknowledges a confirmed **erase** receipt (§9.5, R4-1).
 */
export function removeCompanyCustodyLockAfterConfirmedErase(
  homeDir: string,
  confirmation: { confirmedEraseReceipt: true; custodyReleased: true; homeId: string }
): void {
  if (!confirmation.confirmedEraseReceipt || !confirmation.custodyReleased) {
    throw new Error('company_work_erase_receipt_required')
  }

  const current = readCompanyCustodyLock(homeDir)

  if (current.status === 'present' && current.lock.homeId !== confirmation.homeId) {
    throw new Error('company_work_custody_home_mismatch')
  }

  const filePath = companyWorkCustodyLockPath(homeDir)

  try {
    unlinkSync(filePath)
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code !== 'ENOENT') {
      throw error
    }
  }
}

// ---------------------------------------------------------------------------
// Mandatory Company Profile & Digest Check (§4.3 P0-6)
// ---------------------------------------------------------------------------

export interface CompanyWorkManagedProfile {
  schemaVersion: 1
  organization: true
  maxRuntimeMode: 'approval-required'
  webhookTasks: false
  browserCookieImport: false
  previewTunnel: false
  allowedDrivers: readonly ['acpRegistry']
}

export const COMPANY_WORK_MANDATORY_PROFILE: Readonly<CompanyWorkManagedProfile> = Object.freeze({
  schemaVersion: 1,
  organization: true,
  maxRuntimeMode: 'approval-required',
  webhookTasks: false,
  browserCookieImport: false,
  previewTunnel: false,
  allowedDrivers: Object.freeze(['acpRegistry'] as const)
})

export function buildCompanyWorkProfile(): CompanyWorkManagedProfile {
  return {
    schemaVersion: 1,
    organization: true,
    maxRuntimeMode: 'approval-required',
    webhookTasks: false,
    browserCookieImport: false,
    previewTunnel: false,
    allowedDrivers: ['acpRegistry']
  }
}

/** Deterministic SHA-256 hex digest of the canonical company profile JSON. */
export function computeCompanyWorkProfileDigest(
  profile: CompanyWorkManagedProfile = COMPANY_WORK_MANDATORY_PROFILE
): string {
  return companyWorkSha256Hex(companyWorkCanonicalJson(profile))
}

/**
 * Verify that the Work sidecar's reported effective profile digest matches Desktop's expected digest.
 * Mismatch MUST stop the company home immediately (§4.3).
 */
export function verifyCompanyWorkProfileDigest(expectedDigest: string, reportedDigest: unknown): boolean {
  return (
    typeof reportedDigest === 'string' &&
    reportedDigest.length === 64 &&
    reportedDigest === expectedDigest
  )
}

export interface SystemPolicySnapshot {
  connectEnabled?: boolean
  allowConnect?: boolean
  allowedDrivers?: readonly string[]
}

/**
 * Validate whether an optional system policy allows Company Work setup (§4.3 P0-6):
 * - Fails closed if Connect is forbidden (because the managed link is the transport).
 * - Fails closed if combining `allowedDrivers` with `['acpRegistry']` leaves no allowed driver.
 */
export function validateSystemPolicyForCompanyWork(
  policy: SystemPolicySnapshot | null | undefined
): { allowed: true } | { allowed: false; reason: 'policy_forbids_connect' | 'policy_forbids_acp_driver' } {
  if (!policy) {
    return { allowed: true }
  }

  if (policy.connectEnabled === false || policy.allowConnect === false) {
    return { allowed: false, reason: 'policy_forbids_connect' }
  }

  if (Array.isArray(policy.allowedDrivers) && !policy.allowedDrivers.includes('acpRegistry')) {
    return { allowed: false, reason: 'policy_forbids_acp_driver' }
  }

  return { allowed: true }
}
