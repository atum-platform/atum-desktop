import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync
} from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'

import { z } from 'zod'

import {
  COMPANY_WORK_SHA256_HEX_RE,
  COMPANY_WORK_UUID_RE,
  companyWorkCanonicalJson,
  type CompanyWorkCleanupClaimResponse,
  CompanyWorkCleanupClaimResponseSchema,
  type CompanyWorkCleanupKind,
  type CompanyWorkCleanupReceiptPayload,
  type CompanyWorkCleanupReceiptResponse,
  CompanyWorkCleanupReceiptResponseSchema,
  type CompanyWorkCleanupStatusResponse,
  CompanyWorkCleanupStatusResponseSchema,
  isCompanyWorkUuid
} from '../../../shared/company-work/protocol'
import type { DeviceSigner } from '../../matrix/device/device-key'
import { removeDurably, writeFileDurably } from '../session/files'

import {
  randomCompanyWorkNonce,
  sha256NodeHex,
  signCompanyWorkCleanupClaim,
  signCompanyWorkCleanupReceipt
} from './crypto'
import {
  companyWorkBaseDir,
  companyWorkHomePath,
  readCompanyCustodyLock,
  removeCompanyCustodyLockAfterConfirmedErase,
  writeCompanyCustodyLock
} from './custody'

/**
 * Seal, Cleanup Claim, Crash-Safe Cleanup Journal & Claimant-Signed Receipt (§9.3, §9.5, §9.6, R4-1).
 *
 * Critical safety invariants:
 * 1. Sealing NEVER deletes the company home and NEVER removes `~/.atum/cw/custody.json`.
 * 2. Deletion happens ONLY under a journalled claim with `kind === 'erase'` AND `eraseAuthorized === true`.
 * 3. Deletion targets ONLY `companyWorkHomePath(homeDir, homeId)` (strictly verified inside `~/.atum/cw/`).
 *    Personal Work (`~/.atum/w/...` or per-account roots) is NEVER touched.
 * 4. Journal lives OUTSIDE the company home at `~/.atum/cw/cleanup-<claimId>.json` (mode 0600).
 * 5. Signed `CleanupReceipt` is persisted in the journal BEFORE sending to Platform, and BOTH the
 *    journal AND `custody.json` are removed ONLY AFTER Platform acknowledges the confirmed erase receipt
 *    with `custodyReleased: true`.
 * 6. A crash at `claimed`, `erasing`, or `erased` resumes safely on next startup with zero lost receipts.
 * 7. All three cleanup operations (`cleanup_status`, `cleanup_claim`, `cleanup_receipt`) are exempt
 *    from the company rollout flag and work even when the company is closed or the custodian is gone.
 */

export const CleanupJournalStateSchema = z.enum(['claimed', 'erasing', 'erased'])
export type CleanupJournalState = z.infer<typeof CleanupJournalStateSchema>

export const CleanupSignedReceiptRecordSchema = z.strictObject({
  receipt: z.union([
    z.strictObject({
      claimId: z.string().regex(COMPANY_WORK_UUID_RE),
      homeId: z.string().regex(COMPANY_WORK_UUID_RE),
      designation: z.string().regex(COMPANY_WORK_UUID_RE),
      transition: z.number().int().min(1),
      kind: z.literal('seal'),
      result: z.literal('sealed'),
      digest: z.string().regex(COMPANY_WORK_SHA256_HEX_RE),
      iat: z.number().int().min(0)
    }),
    z.strictObject({
      claimId: z.string().regex(COMPANY_WORK_UUID_RE),
      homeId: z.string().regex(COMPANY_WORK_UUID_RE),
      designation: z.string().regex(COMPANY_WORK_UUID_RE),
      transition: z.number().int().min(1),
      kind: z.literal('erase'),
      result: z.literal('erased'),
      digest: z.string().regex(COMPANY_WORK_SHA256_HEX_RE),
      iat: z.number().int().min(0)
    })
  ]),
  signature: z.string().min(86).max(86)
})

export const CompanyWorkCleanupJournalSchema = z.strictObject({
  claimId: z.string().regex(COMPANY_WORK_UUID_RE),
  homeId: z.string().regex(COMPANY_WORK_UUID_RE),
  designation: z.string().regex(COMPANY_WORK_UUID_RE),
  transition: z.number().int().min(1),
  kind: z.enum(['seal', 'erase']),
  eraseAuthorized: z.boolean(),
  state: CleanupJournalStateSchema,
  claimantDeviceServiceId: z.string().regex(COMPANY_WORK_UUID_RE),
  claimantEnrollmentEpoch: z.number().int().min(1),
  signedReceipt: CleanupSignedReceiptRecordSchema.nullable(),
  updatedAtMs: z.number().int().min(0)
})
export type CompanyWorkCleanupJournal = z.infer<typeof CompanyWorkCleanupJournalSchema>

const CLEANUP_JOURNAL_FILE_RE =
  /^cleanup-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.json$/u

export function companyWorkCleanupJournalPath(homeDir: string, claimId: string): string {
  if (!isCompanyWorkUuid(claimId)) {
    throw new TypeError(`invalid claimId: ${claimId}`)
  }

  return join(companyWorkBaseDir(homeDir), `cleanup-${claimId}.json`)
}

export function writeCleanupJournal(
  homeDir: string,
  journal: CompanyWorkCleanupJournal
): CompanyWorkCleanupJournal {
  const validated = CompanyWorkCleanupJournalSchema.parse(journal)
  const filePath = companyWorkCleanupJournalPath(homeDir, validated.claimId)
  mkdirSync(dirname(filePath), { recursive: true, mode: 0o700 })
  writeFileDurably(filePath, `${JSON.stringify(validated, null, 2)}\n`)

  try {
    chmodSync(filePath, 0o600)
  } catch {
    // Ignore on filesystems without POSIX chmod.
  }

  return validated
}

export function listCleanupJournals(homeDir: string = homedir()): CompanyWorkCleanupJournal[] {
  const dir = companyWorkBaseDir(homeDir)

  if (!existsSync(dir)) {
    return []
  }

  const results: CompanyWorkCleanupJournal[] = []

  let names: string[]
  try {
    names = readdirSync(dir)
  } catch {
    // An unavailable directory leaves custody in place. Retry on the next activation.
    return []
  }
  for (const name of names) {
    if (!CLEANUP_JOURNAL_FILE_RE.test(name)) {
      continue
    }

    try {
      const parsed = CompanyWorkCleanupJournalSchema.safeParse(
        JSON.parse(readFileSync(join(dir, name), 'utf8'))
      )

      if (parsed.success && name === basename(companyWorkCleanupJournalPath(homeDir, parsed.data.claimId))) {
        results.push(parsed.data)
      }
    } catch {
      // Skip unreadable/corrupt journal files without touching custody.json.
    }
  }

  return results.sort((a, b) => a.transition - b.transition || a.claimId.localeCompare(b.claimId))
}

export function removeCleanupJournal(homeDir: string, claimId: string): void {
  removeDurably(companyWorkCleanupJournalPath(homeDir, claimId))
}

/**
 * Safely compute a deterministic pre-action content digest for a company home directory.
 */
function computeCompanyHomeSummaryDigest(homeDir: string, homeId: string, kind: CompanyWorkCleanupKind): string {
  const homePath = companyWorkHomePath(homeDir, homeId)
  const present = existsSync(homePath)
  let entries: string[] = []

  if (present) {
    try {
      entries = readdirSync(homePath).sort()
    } catch {
      entries = []
    }
  }

  return sha256NodeHex(
    companyWorkCanonicalJson({
      entries,
      homeId,
      kind,
      present,
      slug: basename(homePath)
    })
  )
}

/**
 * Delete ONLY the authorized company work home directory (`~/.atum/cw/<slug>`).
 * Strictly enforces that the resolved target sits directly inside `~/.atum/cw/`
 * and matches `companyWorkHomePath(homeDir, homeId)`.
 */
function deleteAuthorizedCompanyHomeDir(homeDir: string, homeId: string, journal: CompanyWorkCleanupJournal): void {
  if (journal.kind !== 'erase' || journal.eraseAuthorized !== true) {
    throw new Error('company_work_erase_not_authorized')
  }

  if (journal.homeId !== homeId) {
    throw new Error('company_work_erase_home_mismatch')
  }

  const base = resolve(companyWorkBaseDir(homeDir))
  const target = resolve(companyWorkHomePath(homeDir, homeId))

  if (dirname(target) !== base || target === base || basename(target) === 'custody.json') {
    throw new Error('company_work_erase_path_refused')
  }

  if (existsSync(target)) {
    rmSync(target, { recursive: true, force: true })
  }
}

export type CompanyWorkCleanupPlatformOp =
  | 'company_work_cleanup_status'
  | 'company_work_cleanup_claim'
  | 'company_work_cleanup_receipt'

export interface CompanyWorkCleanupControllerOptions {
  homeDir?: string
  /** Stops company sidecar, drops run grants, unmounts company door & connector. */
  sealLocalRuntime(): Promise<void>
  /** Claimant's device identity key signer (never the departed host key). */
  claimantSigner(): DeviceSigner | null
  /** Claimant's active device service identity (`deviceServiceId`, `enrollmentEpoch`). */
  claimantDevice(): { deviceServiceId: string; enrollmentEpoch: number } | undefined
  /**
   * Device-services RPC caller for the 3 cleanup ops.
   * Explicitly exempt from company rollout flag & works even when company is closed (§9.5).
   */
  callPlatform(op: CompanyWorkCleanupPlatformOp, body: Record<string, unknown>): Promise<unknown>
  now?: () => number
  /** Optional test hook injected right after writing `erasing` or `erased` journal to simulate crash. */
  onJournalTransition?(stage: CleanupJournalState, journal: CompanyWorkCleanupJournal): void
}

function isCleanupSupersededError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false
  }

  const candidate = error as { status?: unknown; code?: unknown; error?: unknown; message?: unknown }

  return (
    candidate.code === 'cleanup_superseded' ||
    candidate.error === 'cleanup_superseded' ||
    candidate.message === 'cleanup_superseded'
  )
}

export class CompanyWorkCleanupController {
  private readonly homeDir: string
  private readonly now: () => number

  constructor(private readonly options: CompanyWorkCleanupControllerOptions) {
    this.homeDir = options.homeDir ?? homedir()
    this.now = options.now ?? Date.now
  }

  /**
   * Local, immediate, network-free seal (§9.3):
   * Stops company server, drops all run grants, unmounts door, and marks `custody.json` as `sealed`.
   * NEVER deletes the home and NEVER removes `custody.json`.
   */
  async sealLocally(): Promise<void> {
    await this.options.sealLocalRuntime()
    const custody = readCompanyCustodyLock(this.homeDir)

    if (custody.status === 'present' && custody.lock.state !== 'erasing') {
      writeCompanyCustodyLock(
        {
          ...custody.lock,
          state: 'sealed'
        },
        this.homeDir
      )
    }
  }

  /**
   * Query Platform `company_work_cleanup_status(homeId)` (content-free, exempt from rollout flag).
   */
  async readCleanupStatus(homeId: string): Promise<CompanyWorkCleanupStatusResponse> {
    if (!isCompanyWorkUuid(homeId)) {
      throw new Error('invalid_home_id')
    }

    const raw = await this.options.callPlatform('company_work_cleanup_status', { homeId })
    const parsed = CompanyWorkCleanupStatusResponseSchema.safeParse(raw)

    if (!parsed.success || parsed.data.homeId !== homeId) {
      throw new Error('cleanup_status_invalid_reply')
    }

    return parsed.data
  }

  /**
   * Claim and execute a `seal` or `erase` cleanup transition (§9.5, R4-1).
   * - `seal`: seals locally, signs and submits seal receipt, NEVER deletes home or custody lock.
   * - `erase`: claims erase authorization, journals `claimed` -> `erasing` -> deletes ONLY company home
   *   -> signs receipt & journals `erased` -> submits receipt -> removes journal & `custody.json`
   *   ONLY AFTER Platform acknowledges `custodyReleased: true`.
   */
  async executeCleanup(input: {
    homeId: string
    designation: string
    transition: number
    kind: CompanyWorkCleanupKind
  }): Promise<
    | { outcome: 'confirmed'; response: CompanyWorkCleanupReceiptResponse }
    | { outcome: 'superseded' }
  > {
    const signer = this.options.claimantSigner()
    const claimant = this.options.claimantDevice()

    if (!signer || !claimant) {
      throw Object.assign(new Error('device_not_registered'), { status: 403, code: 'device_not_registered' })
    }

    const custody = readCompanyCustodyLock(this.homeDir)
    if (custody.status !== 'present' || custody.lock.homeId !== input.homeId ||
        custody.lock.designation !== input.designation) {
      throw new Error('company_work_custody_home_mismatch')
    }
    // Always seal runtime before claiming cleanup.
    await this.sealLocally()

    const signedClaim = await signCompanyWorkCleanupClaim(
      {
        homeId: input.homeId,
        designation: input.designation,
        transition: input.transition,
        kind: input.kind,
        claimant: {
          deviceServiceId: claimant.deviceServiceId,
          enrollmentEpoch: claimant.enrollmentEpoch
        },
        nonce: randomCompanyWorkNonce(),
        iat: Math.floor(this.now() / 1000)
      },
      signer
    )

    let claimResponse: CompanyWorkCleanupClaimResponse

    try {
      const rawClaim = await this.options.callPlatform('company_work_cleanup_claim', signedClaim)
      const parsedClaim = CompanyWorkCleanupClaimResponseSchema.safeParse(rawClaim)

      if (
        !parsedClaim.success ||
        parsedClaim.data.homeId !== input.homeId ||
        parsedClaim.data.designation !== input.designation ||
        parsedClaim.data.transition !== input.transition ||
        parsedClaim.data.kind !== input.kind
      ) {
        throw new Error('cleanup_claim_invalid_reply')
      }

      claimResponse = parsedClaim.data
    } catch (error) {
      if (isCleanupSupersededError(error) && input.kind === 'seal') {
        return { outcome: 'superseded' }
      }

      throw error
    }

    // Strict check: refuse erase if Platform did not return eraseAuthorized === true.
    if (input.kind === 'erase' && (!claimResponse.eraseAuthorized || claimResponse.kind !== 'erase')) {
      throw new Error('company_work_erase_not_authorized')
    }

    const journal = writeCleanupJournal(this.homeDir, {
      claimId: claimResponse.claimId,
      homeId: claimResponse.homeId,
      designation: claimResponse.designation,
      transition: claimResponse.transition,
      kind: claimResponse.kind,
      eraseAuthorized: claimResponse.eraseAuthorized,
      state: 'claimed',
      claimantDeviceServiceId: claimant.deviceServiceId,
      claimantEnrollmentEpoch: claimant.enrollmentEpoch,
      signedReceipt: null,
      updatedAtMs: this.now()
    })
    this.options.onJournalTransition?.('claimed', journal)

    return this.finishJournal(journal)
  }

  /**
   * Recover any crash-interrupted cleanup journals on startup (§9.5).
   * - `claimed` / `erasing` with `kind === 'erase'` and `eraseAuthorized === true`:
   *   completes deletion of ONLY the authorized company home, signs receipt, submits to Platform.
   * - `erased` with persisted signed receipt: resends the exact same signed receipt idempotently
   *   and removes journal + custody lock only after Platform acknowledges.
   * - `seal` journals: NEVER delete anything; submit receipt or discard on `cleanup_superseded`.
   */
  async recoverPendingJournals(): Promise<
    { claimId: string; kind: CompanyWorkCleanupKind; outcome: 'confirmed' | 'superseded' | 'deferred' }[]
  > {
    const journals = listCleanupJournals(this.homeDir)
    const outcomes: {
      claimId: string
      kind: CompanyWorkCleanupKind
      outcome: 'confirmed' | 'superseded' | 'deferred'
    }[] = []

    for (const journal of journals) {
      try {
        const res = await this.finishJournal(journal)
        outcomes.push({ claimId: journal.claimId, kind: journal.kind, outcome: res.outcome })
      } catch {
        // Keep journal and custody lock intact on transient network failure so next startup retries!
        outcomes.push({ claimId: journal.claimId, kind: journal.kind, outcome: 'deferred' })
      }
    }

    return outcomes
  }

  private async finishJournal(
    initialJournal: CompanyWorkCleanupJournal
  ): Promise<
    | { outcome: 'confirmed'; response: CompanyWorkCleanupReceiptResponse }
    | { outcome: 'superseded' }
  > {
    let journal = initialJournal

    const claimant = this.options.claimantDevice()
    if (claimant?.deviceServiceId !== journal.claimantDeviceServiceId ||
        claimant.enrollmentEpoch !== journal.claimantEnrollmentEpoch) {
      throw new Error('company_work_cleanup_claimant_mismatch')
    }
    const signer = this.options.claimantSigner()
    if (!journal.signedReceipt && !signer) {
      throw new Error('device_not_registered')
    }

    // Always ensure runtime is stopped before doing any erase or seal work.
    await this.options.sealLocalRuntime()

    if (journal.kind === 'erase') {
      if (!journal.eraseAuthorized) {
        throw new Error('company_work_erase_not_authorized')
      }

      if (journal.state === 'claimed' || journal.state === 'erasing') {
        const custody = readCompanyCustodyLock(this.homeDir)

        if (custody.status !== 'present' || custody.lock.homeId !== journal.homeId ||
            custody.lock.designation !== journal.designation) {
          throw new Error('company_work_custody_home_mismatch')
        }
        writeCompanyCustodyLock({ ...custody.lock, state: 'erasing' }, this.homeDir)

        const digest = computeCompanyHomeSummaryDigest(this.homeDir, journal.homeId, 'erase')

        journal = writeCleanupJournal(this.homeDir, {
          ...journal,
          state: 'erasing',
          updatedAtMs: this.now()
        })
        this.options.onJournalTransition?.('erasing', journal)

        deleteAuthorizedCompanyHomeDir(this.homeDir, journal.homeId, journal)

        if (!signer) {
          throw Object.assign(new Error('device_not_registered'), {
            status: 403,
            code: 'device_not_registered'
          })
        }

        const payload: CompanyWorkCleanupReceiptPayload = {
          claimId: journal.claimId,
          homeId: journal.homeId,
          designation: journal.designation,
          transition: journal.transition,
          kind: 'erase',
          result: 'erased',
          digest,
          iat: Math.floor(this.now() / 1000)
        }
        const signedReceipt = await signCompanyWorkCleanupReceipt(payload, signer)

        // Persist the signed receipt durably BEFORE calling Platform so a crash/lost reply
        // replays the exact same receipt (§9.5).
        journal = writeCleanupJournal(this.homeDir, {
          ...journal,
          state: 'erased',
          signedReceipt,
          updatedAtMs: this.now()
        })
        this.options.onJournalTransition?.('erased', journal)
      }
    } else if (!journal.signedReceipt) {
      // Seal claim: NEVER deletes home; produces a signed seal receipt.
      if (!signer) {
        throw Object.assign(new Error('device_not_registered'), {
          status: 403,
          code: 'device_not_registered'
        })
      }

      const digest = computeCompanyHomeSummaryDigest(this.homeDir, journal.homeId, 'seal')
      const payload: CompanyWorkCleanupReceiptPayload = {
        claimId: journal.claimId,
        homeId: journal.homeId,
        designation: journal.designation,
        transition: journal.transition,
        kind: 'seal',
        result: 'sealed',
        digest,
        iat: Math.floor(this.now() / 1000)
      }
      const signedReceipt = await signCompanyWorkCleanupReceipt(payload, signer)

      journal = writeCleanupJournal(this.homeDir, {
        ...journal,
        signedReceipt,
        updatedAtMs: this.now()
      })
    }

    if (!journal.signedReceipt) {
      throw new Error('cleanup_receipt_missing')
    }

    let receiptResponse: CompanyWorkCleanupReceiptResponse

    try {
      const rawReceipt = await this.options.callPlatform(
        'company_work_cleanup_receipt',
        journal.signedReceipt
      )
      const parsedReceipt = CompanyWorkCleanupReceiptResponseSchema.safeParse(rawReceipt)

      if (
        !parsedReceipt.success ||
        parsedReceipt.data.claimId !== journal.claimId ||
        parsedReceipt.data.homeId !== journal.homeId ||
        parsedReceipt.data.designation !== journal.designation ||
        parsedReceipt.data.transition !== journal.transition ||
        parsedReceipt.data.kind !== journal.kind
      ) {
        throw new Error('cleanup_receipt_invalid_reply')
      }

      receiptResponse = parsedReceipt.data
    } catch (error) {
      if (isCleanupSupersededError(error) && journal.kind === 'seal') {
        // §9.5: Resume superseded an earlier seal transition; discard stale seal journal,
        // NEVER delete home or custody lock!
        removeCleanupJournal(this.homeDir, journal.claimId)

        return { outcome: 'superseded' }
      }

      throw error
    }

    // ONLY remove custody lock on a confirmed ERASE receipt with custodyReleased === true (§9.5, R4-1).
    if (receiptResponse.kind === 'erase' && receiptResponse.custodyReleased) {
      removeCompanyCustodyLockAfterConfirmedErase(this.homeDir, {
        confirmedEraseReceipt: true,
        custodyReleased: true,
        homeId: journal.homeId
      })
    }

    // Remove journal only AFTER Platform acknowledged the receipt.
    removeCleanupJournal(this.homeDir, journal.claimId)

    return { outcome: 'confirmed', response: receiptResponse }
  }
}
