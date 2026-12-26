import { chmodSync, lstatSync, mkdirSync, readFileSync } from 'node:fs'
import { chmod, lstat, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

import { z } from 'zod'

import {
  COMPANY_WORK_OPAQUE_ID_RE,
  COMPANY_WORK_P256_SIG_RE,
  COMPANY_WORK_PEM_PUBLIC_KEY_RE,
  COMPANY_WORK_SHA256_HEX_RE,
  COMPANY_WORK_UUID_RE,
  companyWorkCanonicalJson,
  CompanyWorkDesignationStateSchema,
  companyWorkHomeDirSlug,
  companyWorkSha256Hex,
  CompanyWorkSuspendReasonSchema
} from '../../../shared/company-work/protocol'
import type { DeviceSigner } from '../../matrix/device/device-key'
import { removeDurably, writeFileAtomicallyQueued, writeFileDurably } from '../session/files'

import {
  normalizeCompanyWorkEnvironmentKeyPem,
  verifyCompanyWorkDeviceSignature
} from './crypto'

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
 * Returns `true` if `custody.json` exists OR if stat fails with any error other than `ENOENT`
 * (e.g. `EACCES`), ensuring Personal Work is never admitted when custody state is uncertain.
 */
export function hasCompanyCustodyLock(homeDir: string = homedir()): boolean {
  return custodyFilePresent(companyWorkCustodyLockPath(homeDir)) ||
    custodyFilePresent(companyWorkPendingDesignatePath(homeDir))
}

function custodyFilePresent(path: string): boolean {
  try {
    lstatSync(path)

    return true
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code

    if (code === 'ENOENT') {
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

  if (!custodyFilePresent(path)) {
    return { status: 'absent' }
  }

  try {
    if (!lstatSync(path).isFile()) {
      return { status: 'corrupt', reason: 'not_regular_file' }
    }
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

/** Non-blocking queued atomic write for `~/.atum/cw/custody.json` on async request paths. */
export async function writeCompanyCustodyLockAsync(
  lock: CompanyWorkCustodyLock,
  homeDir: string = homedir()
): Promise<CompanyWorkCustodyLock> {
  const validated = CompanyWorkCustodyLockSchema.parse(lock)
  const filePath = companyWorkCustodyLockPath(homeDir)
  await writeFileAtomicallyQueued(filePath, `${JSON.stringify(validated, null, 2)}\n`)

  try {
    await chmod(filePath, 0o600)
  } catch {
    // Ignore on platforms/filesystems without POSIX chmod support.
  }

  return validated
}

/** Non-blocking read of `~/.atum/cw/custody.json` on async request paths. */
export async function readCompanyCustodyLockAsync(
  homeDir: string = homedir()
): Promise<CompanyWorkCustodyReadResult> {
  const filePath = companyWorkCustodyLockPath(homeDir)

  try {
    const stat = await lstat(filePath)

    if (!stat.isFile()) {
      return { status: 'corrupt', reason: 'not_regular_file' }
    }

    const raw = await readFile(filePath, 'utf8')
    const parsed = CompanyWorkCustodyLockSchema.safeParse(JSON.parse(raw))

    if (!parsed.success) {
      return { status: 'corrupt', reason: 'invalid_schema' }
    }

    return { status: 'present', lock: parsed.data }
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code === 'ENOENT') {
      return { status: 'absent' }
    }

    return { status: 'corrupt', reason: 'unreadable' }
  }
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

  if (current.status === 'corrupt' || (current.status === 'present' && current.lock.homeId !== confirmation.homeId)) {
    throw new Error('company_work_custody_home_mismatch')
  }

  removeDurably(companyWorkCustodyLockPath(homeDir))
  removeDurably(companyWorkSyncContextPath(homeDir))
  removeDurably(companyWorkPendingDesignatePath(homeDir))
}

// ---------------------------------------------------------------------------
// Signed Local Sync Context Persistence (alongside custody.json)
// ---------------------------------------------------------------------------

const LOCAL_SYNC_CONTEXT_DOMAIN = 'atum.company-work.v1\0LocalSyncContext\0'

export const CompanyWorkSyncContextPayloadSchema = z.strictObject({
  schemaVersion: z.literal(1),
  company: z.string().regex(COMPANY_WORK_UUID_RE),
  companyProject: z.string().regex(COMPANY_WORK_UUID_RE),
  designationId: z.string().regex(COMPANY_WORK_UUID_RE),
  designationEpoch: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  agen: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  homeId: z.string().regex(COMPANY_WORK_UUID_RE),
  deviceServiceId: z.string().regex(COMPANY_WORK_UUID_RE),
  enrollmentEpoch: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  workProjectId: z.string().regex(COMPANY_WORK_OPAQUE_ID_RE),
  workspaceDigest: z.string().regex(COMPANY_WORK_SHA256_HEX_RE),
  rootDigest: z.string().regex(COMPANY_WORK_SHA256_HEX_RE),
  profileDigest: z.string().regex(COMPANY_WORK_SHA256_HEX_RE),
  environmentId: z.string().regex(COMPANY_WORK_UUID_RE),
  environmentKeyPem: z.string().regex(COMPANY_WORK_PEM_PUBLIC_KEY_RE),
  endpoint: z.string().min(1).max(512).nullable(),
  linkEpoch: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  lastAppliedSeq: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  switchRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  state: CompanyWorkDesignationStateSchema,
  suspendReason: CompanyWorkSuspendReasonSchema.nullable()
})
export type CompanyWorkSyncContextPayload = z.infer<typeof CompanyWorkSyncContextPayloadSchema>

export const CompanyWorkSignedSyncContextSchema = z.strictObject({
  context: CompanyWorkSyncContextPayloadSchema,
  signature: z.string().regex(COMPANY_WORK_P256_SIG_RE)
})
export type CompanyWorkSignedSyncContext = z.infer<typeof CompanyWorkSignedSyncContextSchema>

export function companyWorkSyncContextPath(homeDir: string = homedir()): string {
  return join(companyWorkBaseDir(homeDir), 'sync-context.json')
}

function localSyncContextBytes(context: CompanyWorkSyncContextPayload): Uint8Array {
  return Buffer.from(`${LOCAL_SYNC_CONTEXT_DOMAIN}${companyWorkCanonicalJson(context)}`, 'utf8')
}

/**
 * Sign and durably persist the local sync context alongside `~/.atum/cw/custody.json` (mode 0600)
 * so a restarted Desktop runtime can reconstruct and verify its signed sync context cleanly.
 */
export async function writeSignedCompanySyncContext(
  payload: CompanyWorkSyncContextPayload,
  signer: DeviceSigner,
  homeDir: string = homedir()
): Promise<CompanyWorkSignedSyncContext> {
  const normalized: CompanyWorkSyncContextPayload = CompanyWorkSyncContextPayloadSchema.parse({
    ...payload,
    environmentKeyPem: normalizeCompanyWorkEnvironmentKeyPem(payload.environmentKeyPem)
  })
  const bytes = localSyncContextBytes(normalized)
  const [keys, signed] = await Promise.all([signer.publicKeys(), signer.signIdentity(bytes)])

  if (!verifyCompanyWorkDeviceSignature(keys.identity.spki, bytes, signed.sig)) {
    throw new Error('company_work_sync_context_signature_invalid')
  }

  const record: CompanyWorkSignedSyncContext = { context: normalized, signature: signed.sig }
  const filePath = companyWorkSyncContextPath(homeDir)
  mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 })
  writeFileDurably(filePath, `${JSON.stringify(record, null, 2)}\n`)

  try {
    chmodSync(filePath, 0o600)
  } catch {
    // Ignore on filesystems without POSIX chmod.
  }

  return record
}

export type CompanyWorkSyncContextReadResult =
  | { status: 'absent' }
  | { status: 'verified'; context: CompanyWorkSyncContextPayload }
  | { status: 'invalid'; reason: string }

/**
 * Read and cryptographically verify `~/.atum/cw/sync-context.json` against the device identity key
 * AND cross-check it against `~/.atum/cw/custody.json`. Fails closed on any tampering or mismatch.
 */
export async function readAndVerifySignedCompanySyncContext(
  signer: DeviceSigner | null,
  homeDir: string = homedir()
): Promise<CompanyWorkSyncContextReadResult> {
  const filePath = companyWorkSyncContextPath(homeDir)

  try {
    if (!lstatSync(filePath).isFile()) {
      return { status: 'invalid', reason: 'not_regular_file' }
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code === 'ENOENT') {
      return { status: 'absent' }
    }

    return { status: 'invalid', reason: 'unreadable' }
  }

  if (!signer) {
    return { status: 'invalid', reason: 'signer_unavailable' }
  }

  try {
    const raw = JSON.parse(readFileSync(filePath, 'utf8')) as unknown
    const parsed = CompanyWorkSignedSyncContextSchema.safeParse(raw)

    if (!parsed.success) {
      return { status: 'invalid', reason: 'invalid_schema' }
    }

    const keys = await signer.publicKeys()
    const bytes = localSyncContextBytes(parsed.data.context)

    if (!verifyCompanyWorkDeviceSignature(keys.identity.spki, bytes, parsed.data.signature)) {
      return { status: 'invalid', reason: 'bad_signature' }
    }

    const custody = readCompanyCustodyLock(homeDir)

    if (
      custody.status !== 'present' ||
      custody.lock.company !== parsed.data.context.company ||
      custody.lock.companyProject !== parsed.data.context.companyProject ||
      custody.lock.designation !== parsed.data.context.designationId ||
      custody.lock.homeId !== parsed.data.context.homeId
    ) {
      return { status: 'invalid', reason: 'custody_mismatch' }
    }

    // Verify environment key PEM is valid Ed25519 SPKI.
    const environmentKeyPem = normalizeCompanyWorkEnvironmentKeyPem(parsed.data.context.environmentKeyPem)

    return {
      status: 'verified',
      context: {
        ...parsed.data.context,
        environmentKeyPem
      }
    }
  } catch {
    return { status: 'invalid', reason: 'verification_failed' }
  }
}

export function removeSignedCompanySyncContext(homeDir: string = homedir()): void {
  removeDurably(companyWorkSyncContextPath(homeDir))
}

// ---------------------------------------------------------------------------
// Pending Designation Journal (idempotent replay after uncertain response)
// ---------------------------------------------------------------------------

export const CompanyWorkPendingDesignateSchema = z.strictObject({
  requestId: z.string().regex(COMPANY_WORK_UUID_RE),
  homeId: z.string().regex(COMPANY_WORK_UUID_RE),
  company: z.string().regex(COMPANY_WORK_UUID_RE),
  companyProject: z.string().regex(COMPANY_WORK_UUID_RE),
  workProjectId: z.string().regex(COMPANY_WORK_OPAQUE_ID_RE),
  workspaceDigest: z.string().regex(COMPANY_WORK_SHA256_HEX_RE),
  rootDigest: z.string().regex(COMPANY_WORK_SHA256_HEX_RE),
  deviceServiceId: z.string().regex(COMPANY_WORK_UUID_RE),
  enrollmentEpoch: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  environmentId: z.string().regex(COMPANY_WORK_UUID_RE),
  environmentKeySha256: z.string().regex(COMPANY_WORK_SHA256_HEX_RE),
  profileDigest: z.string().regex(COMPANY_WORK_SHA256_HEX_RE),
  resumeDesignation: z.string().regex(COMPANY_WORK_UUID_RE).nullable(),
  createdAtMs: z.number().int().min(0)
})
export type CompanyWorkPendingDesignate = z.infer<typeof CompanyWorkPendingDesignateSchema>

export function companyWorkPendingDesignatePath(homeDir: string = homedir()): string {
  return join(companyWorkBaseDir(homeDir), 'pending-designate.json')
}

export function readPendingCompanyDesignate(homeDir: string = homedir()): CompanyWorkPendingDesignate | null {
  const filePath = companyWorkPendingDesignatePath(homeDir)

  if (!custodyFilePresent(filePath)) {return null}
  try {
    if (!lstatSync(filePath).isFile()) {
      throw new Error('pending_designation_invalid')
    }

    const parsed = CompanyWorkPendingDesignateSchema.safeParse(JSON.parse(readFileSync(filePath, 'utf8')))

    if (parsed.success) {return parsed.data}
  } catch {
    // Never overwrite an unreadable, potentially committed designation.
  }
  throw new Error('pending_designation_invalid')
}

export function writePendingCompanyDesignate(
  record: CompanyWorkPendingDesignate,
  homeDir: string = homedir()
): CompanyWorkPendingDesignate {
  const validated = CompanyWorkPendingDesignateSchema.parse(record)
  const filePath = companyWorkPendingDesignatePath(homeDir)
  mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 })
  writeFileDurably(filePath, `${JSON.stringify(validated, null, 2)}\n`)

  try {
    chmodSync(filePath, 0o600)
  } catch {
    // Ignore on filesystems without POSIX chmod.
  }

  return validated
}

/** Non-blocking queued atomic write for pending company designation on async request paths. */
export async function writePendingCompanyDesignateAsync(
  record: CompanyWorkPendingDesignate,
  homeDir: string = homedir()
): Promise<CompanyWorkPendingDesignate> {
  const validated = CompanyWorkPendingDesignateSchema.parse(record)
  const filePath = companyWorkPendingDesignatePath(homeDir)
  await writeFileAtomicallyQueued(filePath, `${JSON.stringify(validated, null, 2)}\n`)

  try {
    await chmod(filePath, 0o600)
  } catch {
    // Ignore on filesystems without POSIX chmod.
  }

  return validated
}

export function removePendingCompanyDesignate(homeDir: string = homedir()): void {
  removeDurably(companyWorkPendingDesignatePath(homeDir))
}

// ---------------------------------------------------------------------------
// Authorized Task Limit & System Policy Reader (§4.3, §7.3)
// ---------------------------------------------------------------------------

/** Default authorized per-run reservation ceiling (0.5 Proton = 500,000 micro-Protons). */
export const DEFAULT_COMPANY_WORK_RUN_CEILING_MICRO_PROTONS = 500_000
const MAX_COMPANY_WORK_RUN_CEILING_MICRO_PROTONS = 100_000_000

export function readCompanyWorkRunCeilingMicroProtons(
  env: Readonly<Record<string, string | undefined>> = process.env
): number | undefined {
  const raw = env.ATUM_COMPANY_WORK_RUN_CEILING_MICRO_PROTONS?.trim()

  if (!raw) {
    return DEFAULT_COMPANY_WORK_RUN_CEILING_MICRO_PROTONS
  }

  if (!/^[1-9][0-9]{0,12}$/u.test(raw)) {
    return undefined
  }

  const parsed = Number(raw)

  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > MAX_COMPANY_WORK_RUN_CEILING_MICRO_PROTONS) {
    return undefined
  }

  return parsed
}

export function companyWorkSystemPolicyPath(platform: NodeJS.Platform = process.platform): string {
  switch (platform) {
    case 'darwin':
      return '/Library/Application Support/T3Code/policy.json'
    case 'win32':
      return 'C:\\Program Files\\T3Code\\policy.json'
    default:
      return '/etc/t3code/policy.json'
  }
}

/**
 * Read optional machine system policy for Company Work (§4.3 P0-6).
 * - Absent (`ENOENT` / `ENOTDIR`) -> `null` (allowed).
 * - Present & unreadable/invalid -> `{ connectEnabled: false }` (fail-closed).
 */
export function readCompanyWorkSystemPolicy(options: {
  policyPath?: string
  platform?: NodeJS.Platform
} = {}): SystemPolicySnapshot | null {
  const filePath = options.policyPath ?? companyWorkSystemPolicyPath(options.platform)

  try {
    const raw = readFileSync(filePath, 'utf8')
    const parsed = JSON.parse(raw) as Record<string, unknown>

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { connectEnabled: false }
    }

    const limits =
      parsed.limits && typeof parsed.limits === 'object' && !Array.isArray(parsed.limits)
        ? (parsed.limits as Record<string, unknown>)
        : undefined
    const providers =
      limits?.providers && typeof limits.providers === 'object' && !Array.isArray(limits.providers)
        ? (limits.providers as Record<string, unknown>)
        : undefined

    const connectEnabled =
      typeof parsed.connectEnabled === 'boolean'
        ? parsed.connectEnabled
        : typeof limits?.connectEnabled === 'boolean'
          ? limits.connectEnabled
          : undefined
    const allowConnect =
      typeof parsed.allowConnect === 'boolean'
        ? parsed.allowConnect
        : typeof limits?.allowConnect === 'boolean'
          ? limits.allowConnect
          : undefined
    const rawDrivers = Array.isArray(providers?.allowedDrivers)
      ? providers.allowedDrivers
      : Array.isArray(parsed.allowedDrivers)
        ? parsed.allowedDrivers
        : undefined
    const allowedDrivers =
      rawDrivers && rawDrivers.every(entry => typeof entry === 'string')
        ? (rawDrivers as string[])
        : undefined

    return {
      ...(connectEnabled !== undefined ? { connectEnabled } : {}),
      ...(allowConnect !== undefined ? { allowConnect } : {}),
      ...(allowedDrivers !== undefined ? { allowedDrivers } : {})
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code

    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return null
    }

    // Fail closed if a policy file exists but cannot be read or parsed.
    return { connectEnabled: false }
  }
}

// ---------------------------------------------------------------------------
// Mandatory Company Profile & Digest Check (§4.3 P0-6)
// ---------------------------------------------------------------------------

// Work decodes the native ManagedPolicyDocument with excess fields rejected.
export const COMPANY_WORK_MANDATORY_PROFILE = Object.freeze({
  schemaVersion: 1,
  organization: 'Atum Company Work',
  limits: Object.freeze({
    maxRuntimeMode: 'approval-required',
    webhookTasks: false,
    browserCookieImport: false,
    previewTunnel: false,
    providers: Object.freeze({ allowedDrivers: Object.freeze(['acpRegistry'] as const) })
  })
})
export type CompanyWorkManagedProfile = typeof COMPANY_WORK_MANDATORY_PROFILE

export function buildCompanyWorkProfile(): CompanyWorkManagedProfile {
  return COMPANY_WORK_MANDATORY_PROFILE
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
