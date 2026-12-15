import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, rmdirSync } from 'node:fs'
import { homedir } from 'node:os'

import type {
  CompanyWorkCustodySummary,
  CompanyWorkDesignateInput,
  CompanyWorkHostMode,
  CompanyWorkHostSnapshot,
  CompanyWorkPersonalFloorSummary,
  CompanyWorkResumeInput,
  MatrixCompanyWorkHostRequest
} from '../../../shared/company-work/ipc'
import {
  COMPANY_WORK_CONTRACT,
  COMPANY_WORK_CUSTODY_ATTESTATION,
  COMPANY_WORK_LIMITS,
  type CompanyWorkCapabilityDecision,
  type CompanyWorkCleanupStatusResponse,
  type CompanyWorkDesignationState,
  type CompanyWorkDeviceServiceOp,
  type CompanyWorkFundingState,
  type CompanyWorkHostDesignateResponse,
  CompanyWorkHostDesignateResponseSchema,
  type CompanyWorkHostStatement,
  CompanyWorkHostStatementSchema,
  CompanyWorkHostStatementSetResponseSchema,
  type CompanyWorkHostSyncResponse,
  CompanyWorkHostSyncResponseSchema,
  companyWorkSignedBytes,
  type CompanyWorkSuspendReason,
  evaluateCompanyWorkCapability,
  isCompanyWorkEnabled,
  isCompanyWorkUuid
} from '../../../shared/company-work/protocol'
import type { DeviceSigner } from '../../matrix/device/device-key'
import type { CompanyWorkHostBinding } from '../sidecar/host'
import type { WorkManagedLinkOwner } from '../sidecar/managed-link'
import type { CompanyWorkRuntimeHandle } from '../sidecar/process'

import {
  CompanyWorkCleanupController,
  listCleanupJournals
} from './cleanup'
import {
  CompanyConnectorHttp,
  type CompanyWorkConnectorHandlers,
  type CompanyWorkHostContext,
  CompanyWorkJwksCache,
  type CompanyWorkRunCloseReason,
  CompanyWorkRunGrantManager,
  CompanyWorkScopeHub,
  CompanyWorkTicketSettlementManager,
  createCompanyWorkConnectorHandlers
} from './connector'
import {
  buildAndSignHostProof,
  companyWorkEnvironmentKeySha256Hex,
  normalizeCompanyWorkEnvironmentKeyPem,
  randomCompanyWorkNonce,
  sha256NodeHex,
  signCompanyWorkDesignateRequest,
  verifyCompanyWorkDeviceSignature,
  verifyCompanyWorkEnvironmentSignature
} from './crypto'
import {
  buildCompanyWorkProfile,
  COMPANY_WORK_POLICY_FORBIDS_CONNECT_ERROR,
  COMPANY_WORK_PROFILE_DIGEST_MISMATCH_ERROR,
  companyWorkHomePath,
  computeCompanyWorkProfileDigest,
  hasCompanyCustodyLock,
  readAndVerifySignedCompanySyncContext,
  readCompanyCustodyLock,
  readPendingCompanyDesignate,
  removePendingCompanyDesignate,
  type SystemPolicySnapshot,
  validateSystemPolicyForCompanyWork,
  verifyCompanyWorkProfileDigest,
  writeCompanyCustodyLock,
  writePendingCompanyDesignate,
  writeSignedCompanySyncContext
} from './custody'
import {
  countersignCompanyChildDigest,
  notifyCompanyChildMemberErased,
  readCompanyChildIdentity,
  readCompanyRunStatuses,
  readLocalCompanyErasedMembers,
  recordLocalCompanyMemberErasure
} from './local-child'
import {
  type PersonalFloorDrainHooks,
  PersonalFloorRecoveryController,
  personalFloorStatePath
} from './personal-floor'
import {
  type CompanyWorkActiveRunRef,
  CompanyWorkModelProxy
} from './proxy'

/**
 * Main-process Company Work Host Runtime (§4, §6, §7, §9, §10, §12 D1-host).
 *
 * Orchestrates:
 * - Fail-closed capability & feature-flag gating (`Atum-Company-Work: 1`, default OFF).
 * - First designation & in-place resume with signed `DesignateRequest`, custody attestation,
 *   system-policy check, company profile digest check, and durable `~/.atum/cw/custody.json`.
 * - Company link lease (`ManagedLinkConsumer: 'company'`) raising monotonic `linkEpoch`.
 * - Signed HostStatement (Mac identity + environment countersignature, 15m TTL / 5m renew).
 * - Signed 30s + on-demand `company_work_host_sync` with Platform clock offset, 90s freshness,
 *   `authority_changed` & `member_erased` sync change handling, and automatic seal on suspension/release.
 * - Dedicated localhost-bound Company Connector HTTP server (`/company-admission`, `/company-scope`,
 *   `/company-redeem`, `/company-run-open`).
 * - Dedicated Company Model Proxy (zero account bearer / zero personal proxy keys) + per-run mutex grants.
 * - Crash-safe cleanup journal & claimant-signed receipt + Personal floor recovery (both exempt from
 *   rollout flag per §9.5, §10.2, and Amendment R4-2).
 */

export interface CompanyWorkLocalEnvironmentIdentity {
  environmentId: string
  environmentKeyPem: string
  /** Effective company profile digest reported by the verified child's loopback identity route (§4.3). */
  reportedProfileDigest: string
}

export interface CompanyWorkHostRuntimeOptions {
  /** Feature flag gate (defaults to `isCompanyWorkEnabled()`, strictly OFF by default). */
  isEnabled?(): boolean
  /** OS home directory (`~/.atum/cw/...`); defaults to `os.homedir()`. */
  homeDir?: string
  /** Per-account root directory for Personal floor recovery state (`personal-floor.json`). */
  accountRoot?(): string | undefined
  /** Platform origin (e.g. `https://api.atum.test`) for `/api/work/company/jwks` and JWT `iss`. */
  platformOrigin(): string | undefined
  /** Gateway origin (e.g. `https://gateway.atum.test`) for the dedicated company proxy. */
  gatewayOrigin?(): string | undefined
  runCeilingMicroProtons?(): number | undefined
  /** Active device identity (`deviceServiceId`, `enrollmentEpoch`). */
  deviceIdentity(): { deviceServiceId: string; enrollmentEpoch: number } | undefined
  /** Mac identity signer (`DeviceSigner`), or null when unavailable. */
  deviceSigner(): DeviceSigner | null
  /** Optional system policy snapshot (refuses designation if Connect is forbidden, §4.3). */
  systemPolicy?(): SystemPolicySnapshot | null
  /** Shared managed-link owner; company mode holds consumer `'company'`. */
  managedLink?: WorkManagedLinkOwner
  /** Optional raw `Atum-Company-Work: 1` capability response supplier. */
  capabilities?(): unknown
  /** Optional async `Atum-Company-Work: 1` capability fetcher (refreshed when local flag is ON). */
  refreshCapabilities?(): Promise<unknown>
  /** Device-services POST caller for all 11 Phase 2 operations. */
  callPlatform(operation: CompanyWorkDeviceServiceOp, body: Record<string, unknown>): Promise<unknown>
  /**
   * Launch a verified Company Work child process (`startCompanyWorkRuntime`).
   * Used for unmounted pre-designation environment verification (`mountDoor: false`) and
   * mounted hosting (`mountDoor: true`).
   */
  launchCompanyChild?(input: {
    homeId: string
    homePath: string
    companyId: string
    companyProjectId: string
    workProjectId: string
    designationId: string
    designationEpoch: number
    companyProfile: Record<string, unknown>
    companyProfileDigest: string
    companyProxyBaseUrl: string
    companyProxyKey: string
    companyConnectorUrl: string
    companyConnectorToken: string
    mountDoor: boolean
  }): Promise<CompanyWorkRuntimeHandle>
  /** Attach the isolated Company Work binding to `WorkHost` (enforcing mutual exclusion). */
  attachCompanyBinding?(binding: CompanyWorkHostBinding): void
  /** Acquire company managed link using the live verified company child handle. */
  acquireCompanyLinkForChild?(child: CompanyWorkRuntimeHandle): Promise<{ endpoint: string; newLink: boolean }>
  /**
   * Prepare or read local company Work environment identity for `homeId`
   * (first designation boots unmounted child to obtain `environmentId`, `environmentKeyPem`,
   * and `reportedProfileDigest`).
   */
  readLocalEnvironment?(input: {
    homeId: string
    homePath: string
    expectedProfileDigest: string
  }): Promise<CompanyWorkLocalEnvironmentIdentity>
  /** Establish or read the managed tunnel origin (`https://<tunnel>`) for the company home. */
  acquireCompanyLink?(input: { homeId: string; homePath: string }): Promise<{ endpoint: string; newLink: boolean }>
  /** Countersign `SHA-256(signedBytes)` with the company environment's Ed25519 key. */
  countersignEnvironment?(digestSha256Hex: string): Promise<string>
  /** Stop the running company Work sidecar process (invoked synchronously on seal/release/Work-off). */
  stopCompanySidecar?(): Promise<void>
  /** Notify local company Work store when a `member_erased` sync notice arrives (§9.4). */
  onMemberErased?(memberRef: string): Promise<void> | void
  /** Optional custom session-to-run resolver for the company model proxy (testing). */
  resolveCompanyRun?(sessionId: string): CompanyWorkActiveRunRef | undefined
  /** Production Personal acceptance floor drain & fresh owner enrollment callbacks (§4.4, R4-2). */
  personalFloorHooks?(): PersonalFloorDrainHooks | undefined
  /** Hook notified whenever host snapshot changes (for `MATRIX_COMPANY_WORK_IPC.changed`). */
  onHostChanged?(snapshot: CompanyWorkHostSnapshot): void
  fetch?: typeof fetch
  now?: () => number
  syncIntervalMs?: number
  statementRenewIntervalMs?: number
  runWatchIntervalMs?: number
  log?(line: string): void
}

interface ActiveDesignationState {
  id: string
  epoch: number
  agen: number
  homeId: string
  company: string
  companyProject: string
  workProjectId: string
  workspaceDigest: string
  state: CompanyWorkDesignationState
  suspendReason: CompanyWorkSuspendReason | null
  fundingState: CompanyWorkFundingState | null
  switchRevision: number
  environmentId: string
  environmentKeyPem: string
  rootDigest: string
  profileDigest: string
  endpoint: string | null
  linkEpoch: number
  lastAppliedSeq: number
  lastSyncAtMs: number | null
  /** Measured `serverTimeSec - localNowSec` from last successful sync (§6.1). */
  platformOffsetSec: number
}

const CAPABILITY_CACHE_TTL_MS = 60_000
const DEFAULT_RUN_WATCH_INTERVAL_MS = 250

export class CompanyWorkHostRuntime {
  private readonly homeDir: string
  private readonly isFlagEnabled: () => boolean
  private readonly now: () => number
  private readonly scopeHub = new CompanyWorkScopeHub()
  private readonly jwksCache: CompanyWorkJwksCache
  readonly runGrants: CompanyWorkRunGrantManager
  readonly ticketSettlements: CompanyWorkTicketSettlementManager
  readonly connectorHandlers: CompanyWorkConnectorHandlers
  readonly cleanup: CompanyWorkCleanupController

  private connectorServer?: CompanyConnectorHttp
  private connectorSecret?: string
  private connectorUrl?: string
  private proxy?: CompanyWorkModelProxy
  private activeChild?: CompanyWorkRuntimeHandle
  private rawCapabilities: unknown = null
  private capabilitiesFetchedAtMs = -Infinity
  private capabilitiesRefreshInFlight?: Promise<unknown>
  private active: ActiveDesignationState | null = null
  private lastCleanupStatus: CompanyWorkCleanupStatusResponse | null = null
  private hostMode: CompanyWorkHostMode = 'not_designated'
  private syncTimer?: ReturnType<typeof setInterval>
  private statementTimer?: ReturnType<typeof setInterval>
  private runWatchTimer?: ReturnType<typeof setInterval>
  private runReconcileInFlight?: Promise<void>
  private syncInFlight?: Promise<CompanyWorkHostSyncResponse>
  private disposed = false
  private generation = 0
  private floorController?: { root: string; controller: PersonalFloorRecoveryController }

  constructor(private readonly options: CompanyWorkHostRuntimeOptions) {
    this.homeDir = options.homeDir ?? homedir()
    this.isFlagEnabled = options.isEnabled ?? (() => isCompanyWorkEnabled())
    this.now = options.now ?? Date.now

    this.jwksCache = new CompanyWorkJwksCache({
      jwksUrl: `${options.platformOrigin() ?? 'https://invalid.example'}/api/work/company/jwks`,
      fetch: options.fetch,
      now: this.now
    })

    this.runGrants = new CompanyWorkRunGrantManager({
      getContext: () => this.hostContext(),
      signer: () => this.options.deviceSigner(),
      callPlatform: (op, body) => this.options.callPlatform(op, body),
      onRunOpened: () => this.ensureRunWatchTimer(),
      nowSeconds: () => Math.floor(this.now() / 1000)
    })

    this.ticketSettlements = new CompanyWorkTicketSettlementManager({
      getContext: () => this.hostContext(),
      signer: () => this.options.deviceSigner(),
      callPlatform: (op, body) => this.options.callPlatform(op, body),
      nowMs: this.now
    })

    this.connectorHandlers = createCompanyWorkConnectorHandlers({
      isEnabled: () => !this.disposed && this.hostMode === 'active' && this.isHostCapable(this.active?.company),
      runCeilingMicroProtons: options.runCeilingMicroProtons,
      getContext: () => this.hostContext(),
      jwks: this.jwksCache,
      scopeHub: this.scopeHub,
      signer: () => this.options.deviceSigner(),
      runGrants: this.runGrants,
      ticketSettlements: this.ticketSettlements,
      syncNow: async () => {
        await this.syncNow()
      },
      callPlatform: (op, body) => this.options.callPlatform(op, body),
      nowSeconds: () => Math.floor(this.now() / 1000)
    })

    this.cleanup = new CompanyWorkCleanupController({
      homeDir: this.homeDir,
      sealLocalRuntime: () => this.stopActiveRuntimeResources('host_shutdown'),
      claimantSigner: () => this.options.deviceSigner(),
      claimantDevice: () => this.options.deviceIdentity(),
      callPlatform: (op, body) => this.options.callPlatform(op, body),
      now: this.now
    })

    // On startup, reflect any existing custody lock as sealed until a fresh signed sync confirms active (§9.3).
    const custody = readCompanyCustodyLock(this.homeDir)

    if (custody.status === 'present') {
      this.hostMode = listCleanupJournals(this.homeDir).length > 0 ? 'cleanup_pending' : 'sealed'
    } else if (custody.status === 'corrupt') {
      this.hostMode = 'error'
    }
  }

  /** Update cached `Atum-Company-Work: 1` capabilities response (main process only). */
  setCapabilities(rawCapabilities: unknown): void {
    this.rawCapabilities = rawCapabilities
    this.capabilitiesFetchedAtMs = this.now()
    this.emitChanged()
  }

  /** Refresh cached `Atum-Company-Work: 1` capabilities when the local rollout flag is ON. */
  async ensureCapabilitiesLoaded(force = false): Promise<unknown> {
    if (!this.isFlagEnabled()) {
      return null
    }

    if (this.options.capabilities) {
      return this.options.capabilities()
    }

    if (!this.options.refreshCapabilities) {
      return this.rawCapabilities
    }

    const fresh = this.now() - this.capabilitiesFetchedAtMs < CAPABILITY_CACHE_TTL_MS

    if (!force && fresh && this.rawCapabilities !== null) {
      return this.rawCapabilities
    }

    if (this.capabilitiesRefreshInFlight) {
      return this.capabilitiesRefreshInFlight
    }

    const generation = this.generation
    const run = Promise.resolve()
      .then(() => this.options.refreshCapabilities!())
      .then(value => {
        if (!this.disposed && generation === this.generation) {
          this.rawCapabilities = value ?? null
          this.capabilitiesFetchedAtMs = this.now()
        }

        return this.rawCapabilities
      })
      .catch(() => {
        if (!this.disposed && generation === this.generation) {
          this.rawCapabilities = null
          this.capabilitiesFetchedAtMs = -Infinity
        }

        return null
      })
      .finally(() => {
        if (this.capabilitiesRefreshInFlight === run) {
          this.capabilitiesRefreshInFlight = undefined
        }
      })

    this.capabilitiesRefreshInFlight = run

    return run
  }

  /** Current running mounted company child handle, if any. */
  get mountedChild(): CompanyWorkRuntimeHandle | undefined {
    return this.activeChild
  }

  /** Fail-closed capability evaluation combining local feature flag + `Atum-Company-Work: 1` response. */
  capabilityFor(companyId?: string): CompanyWorkCapabilityDecision {
    if (!this.isFlagEnabled()) {
      return { capable: false, entitled: false, enabled: false, allowOnce: false }
    }

    const raw = this.options.capabilities ? this.options.capabilities() : this.rawCapabilities

    if (!companyId) {
      return { capable: false, entitled: false, enabled: false, allowOnce: false }
    }

    return evaluateCompanyWorkCapability(raw, companyId)
  }

  isHostCapable(companyId?: string): boolean {
    if (!this.isFlagEnabled()) {
      return false
    }

    if (!companyId) {
      return false
    }

    return this.capabilityFor(companyId).capable
  }

  /** Current connector loopback URL, if mounted. */
  get companyConnectorUrl(): string | undefined {
    return this.connectorUrl
  }

  /** Current connector bearer token, if mounted. */
  get companyConnectorToken(): string | undefined {
    return this.connectorSecret
  }

  /** Current dedicated company model proxy instance, if started. */
  get companyProxy(): CompanyWorkModelProxy | undefined {
    return this.proxy
  }

  hostContext(): CompanyWorkHostContext | undefined {
    const a = this.active
    const device = this.options.deviceIdentity()
    const issuer = this.options.platformOrigin()

    if (!a || !device || !issuer) {
      return undefined
    }

    const nowMs = this.now()
    const lastSyncAgeSeconds =
      a.lastSyncAtMs === null || nowMs < a.lastSyncAtMs ? null : (nowMs - a.lastSyncAtMs) / 1000
    const platformNowSeconds = Math.floor(nowMs / 1000) + a.platformOffsetSec

    return {
      issuer,
      company: a.company,
      hostDeviceServiceId: device.deviceServiceId,
      hostEnrollmentEpoch: device.enrollmentEpoch,
      linkEpoch: a.linkEpoch,
      environmentId: a.environmentId,
      designationId: a.id,
      designationEpoch: a.epoch,
      homeId: a.homeId,
      agen: a.agen,
      state: a.state,
      lastSyncAgeSeconds,
      platformNowSeconds
    }
  }

  /**
   * Build safe, non-secret status snapshot for `D1-pane`.
   */
  snapshot(companyId?: string): CompanyWorkHostSnapshot {
    const custodyRead = readCompanyCustodyLock(this.homeDir)
    const targetCompany =
      companyId ??
      this.active?.company ??
      (custodyRead.status === 'present' ? custodyRead.lock.company : undefined)
    const capability = this.capabilityFor(targetCompany)
    const journals = listCleanupJournals(this.homeDir)

    const custody: CompanyWorkCustodySummary =
      custodyRead.status === 'absent'
        ? { present: false, corrupt: false }
        : custodyRead.status === 'corrupt'
          ? { present: true, corrupt: true }
          : {
              present: true,
              corrupt: false,
              company: custodyRead.lock.company,
              companyProject: custodyRead.lock.companyProject,
              designation: custodyRead.lock.designation,
              homeId: custodyRead.lock.homeId,
              state: custodyRead.lock.state
            }

    const ctx = this.hostContext()
    const syncFresh = Boolean(
      ctx &&
        ctx.lastSyncAgeSeconds !== null &&
        ctx.lastSyncAgeSeconds <= COMPANY_WORK_LIMITS.hostSyncFreshnessMaxSeconds
    )

    const floorController = this.personalFloorController()

    return {
      capability,
      hostMode: this.hostMode,
      custody,
      designation: this.active
        ? {
            id: this.active.id,
            epoch: this.active.epoch,
            agen: this.active.agen,
            homeId: this.active.homeId,
            company: this.active.company,
            companyProject: this.active.companyProject,
            state: this.active.state,
            suspendReason: this.active.suspendReason,
            fundingState: this.active.fundingState,
            linkEpoch: this.active.linkEpoch,
            lastSyncAtMs: this.active.lastSyncAtMs,
            syncFresh,
            profileDigest: this.active.profileDigest
          }
        : null,
      cleanup: {
        status: this.lastCleanupStatus?.status ?? 'none',
        pendingTransition: this.lastCleanupStatus?.pendingTransition ?? null,
        pendingKind: this.lastCleanupStatus?.pendingKind ?? null,
        hasPendingJournal: journals.length > 0
      },
      personalFloor: floorController ? floorController.summary() : null,
      allowOnce: false
    }
  }

  /**
   * First designation (§4.2):
   * - Strictly gated by `Atum-Company-Work: 1` capability (fail-closed `capability_off`).
   * - Checks system policy allows Connect & `acpRegistry`.
   * - Refuses if a custody lock already exists (`refused_custody_conflict`).
   * - Creates `~/.atum/cw/<slug>`, verifies company profile digest, signs `DesignateRequest`.
   * - Removes empty unconfirmed home if Platform refuses; writes `custody.json` (0600) on accept.
   */
  async designateFirst(input: CompanyWorkDesignateInput): Promise<CompanyWorkHostSnapshot> {
    await this.ensureCapabilitiesLoaded(true)
    this.requireCapability(input.company)
    if (this.hostMode === 'designating' || this.disposed) {
      throw new Error('host_unavailable')
    }
    const generation = this.generation

    const policyCheck = validateSystemPolicyForCompanyWork(this.options.systemPolicy?.())

    if ('reason' in policyCheck) {
      this.hostMode = 'refused_policy_forbids_link'
      this.emitChanged()
      throw Object.assign(new Error(COMPANY_WORK_POLICY_FORBIDS_CONNECT_ERROR), {
        status: 403,
        code: policyCheck.reason
      })
    }

    const existingCustody = readCompanyCustodyLock(this.homeDir)

    if (existingCustody.status !== 'absent') {
      this.hostMode = 'refused_custody_conflict'
      this.emitChanged()
      throw Object.assign(new Error('cleanup_required'), { status: 409, code: 'cleanup_required' })
    }

    const device = this.options.deviceIdentity()
    const signer = this.options.deviceSigner()

    if (!device || !signer) {
      throw Object.assign(new Error('device_not_registered'), { status: 403, code: 'device_not_registered' })
    }

    // §4.2 Idempotent replay after an uncertain first-designation response:
    // Reuse the exact persisted requestId and homeId if the pending designation matches.
    const existingPending = readPendingCompanyDesignate(this.homeDir)
    let homeId: string
    let requestId: string
    let replayingPending = false

    if (existingPending && existingPending.resumeDesignation === null) {
      const sameTarget =
        existingPending.company === input.company &&
        existingPending.companyProject === input.companyProject &&
        existingPending.workProjectId === input.workProjectId &&
        existingPending.workspaceDigest === input.workspaceDigest &&
        existingPending.rootDigest === input.rootDigest &&
        existingPending.deviceServiceId === device.deviceServiceId &&
        existingPending.enrollmentEpoch === device.enrollmentEpoch

      if (!sameTarget) {
        this.hostMode = 'refused_custody_conflict'
        this.emitChanged()
        throw Object.assign(new Error('cleanup_required'), { status: 409, code: 'cleanup_required' })
      }

      homeId = existingPending.homeId
      requestId = existingPending.requestId
      replayingPending = true
    } else {
      homeId = randomUUID()
      requestId = randomUUID()
    }

    const homePath = companyWorkHomePath(this.homeDir, homeId)
    const profile = buildCompanyWorkProfile()
    const expectedProfileDigest = computeCompanyWorkProfileDigest(profile)

    this.hostMode = 'designating'
    this.emitChanged()
    mkdirSync(homePath, { recursive: true, mode: 0o700 })

    let submitted = false
    try {
      const envId = await this.readAndVerifyLocalEnvironment({
        homeId,
        homePath,
        expectedProfileDigest,
        companyId: input.company,
        companyProjectId: input.companyProject,
        workProjectId: input.workProjectId,
        designationId: homeId,
        designationEpoch: 1
      })
      const envKeySha256 = companyWorkEnvironmentKeySha256Hex(envId.environmentKeyPem)

      if (
        replayingPending &&
        existingPending &&
        (existingPending.environmentId !== envId.environmentId ||
          existingPending.environmentKeySha256 !== envKeySha256)
      ) {
        throw Object.assign(new Error('idempotency_conflict'), { status: 409, code: 'idempotency_conflict' })
      }

      const signed = await signCompanyWorkDesignateRequest(
        {
          requestId,
          company: input.company,
          companyProject: input.companyProject,
          deviceServiceId: device.deviceServiceId,
          enrollmentEpoch: device.enrollmentEpoch,
          environmentId: envId.environmentId,
          environmentKeySha256: envKeySha256,
          workProjectId: input.workProjectId,
          workspaceDigest: input.workspaceDigest,
          rootDigest: input.rootDigest,
          homeId,
          resume: null,
          custodyAttestation: COMPANY_WORK_CUSTODY_ATTESTATION,
          nonce: randomCompanyWorkNonce(),
          iat: Math.floor(this.now() / 1000)
        },
        signer
      )

      this.requireGeneration(generation)
      writePendingCompanyDesignate(
        {
          requestId,
          homeId,
          company: input.company,
          companyProject: input.companyProject,
          workProjectId: input.workProjectId,
          workspaceDigest: input.workspaceDigest,
          rootDigest: input.rootDigest,
          deviceServiceId: device.deviceServiceId,
          enrollmentEpoch: device.enrollmentEpoch,
          environmentId: envId.environmentId,
          environmentKeySha256: envKeySha256,
          profileDigest: expectedProfileDigest,
          resumeDesignation: null,
          createdAtMs: existingPending?.createdAtMs ?? this.now()
        },
        this.homeDir
      )
      submitted = true
      const rawReply = await this.options.callPlatform('company_work_host_designate', signed)
      const parsedReply = CompanyWorkHostDesignateResponseSchema.safeParse(rawReply)

      if (!parsedReply.success || parsedReply.data.resumed || parsedReply.data.designation.homeId !== homeId ||
          parsedReply.data.designation.company !== input.company ||
          parsedReply.data.designation.companyProject !== input.companyProject) {
        throw new Error('designate_invalid_reply')
      }

      return await this.activateDesignation(parsedReply.data, {
        generation,
        homePath,
        workProjectId: input.workProjectId,
        workspaceDigest: input.workspaceDigest,
        environmentId: envId.environmentId,
        environmentKeyPem: envId.environmentKeyPem,
        rootDigest: input.rootDigest,
        profileDigest: expectedProfileDigest
      })
    } catch (error) {
      // §4.2: A refused first designation clears pending replay state and removes an empty unconfirmed home.
      // An uncertain response (network/5xx after submit) preserves pending-designate.json & home for replay.
      const status = (error as { status?: number } | null)?.status
      if (!replayingPending && (!submitted || (status && status >= 400 && status < 500)) &&
          readCompanyCustodyLock(this.homeDir).status === 'absent') {
        removePendingCompanyDesignate(this.homeDir)
        try {
          rmdirSync(homePath)
        } catch {
          // Best-effort cleanup of unconfirmed empty directory.
        }
      }

      if (this.hostMode === 'designating') {
        this.hostMode = 'not_designated'
      }

      this.emitChanged()
      throw error
    }
  }

  /**
   * In-place resume (§4.2):
   * - Reads `homeId` from existing `custody.json`, verifies same `company`, `companyProject`, and `designation`.
   * - Refuses if custody lock is absent, corrupt, erasing, or names another company/project.
   * - Sends signed `DesignateRequest` with `resume: { designation }`.
   */
  async resumeDesignation(input: CompanyWorkResumeInput): Promise<CompanyWorkHostSnapshot> {
    await this.ensureCapabilitiesLoaded(true)
    this.requireCapability(input.company)
    const generation = this.generation

    const policyCheck = validateSystemPolicyForCompanyWork(this.options.systemPolicy?.())

    if ('reason' in policyCheck) {
      this.hostMode = 'refused_policy_forbids_link'
      this.emitChanged()
      throw Object.assign(new Error(COMPANY_WORK_POLICY_FORBIDS_CONNECT_ERROR), {
        status: 403,
        code: policyCheck.reason
      })
    }

    const custody = readCompanyCustodyLock(this.homeDir)

    if (custody.status !== 'present') {
      throw Object.assign(new Error('resume_conflict'), { status: 409, code: 'resume_conflict' })
    }

    if (custody.lock.state === 'erasing' || listCleanupJournals(this.homeDir).some(
      journal => journal.homeId === custody.lock.homeId && journal.kind === 'erase'
    )) {
      throw Object.assign(new Error('erase_authorized'), { status: 409, code: 'erase_authorized' })
    }

    if (
      custody.lock.company !== input.company ||
      custody.lock.companyProject !== input.companyProject ||
      custody.lock.designation !== input.designation
    ) {
      this.hostMode = 'refused_custody_conflict'
      this.emitChanged()
      throw Object.assign(new Error('resume_conflict'), { status: 409, code: 'resume_conflict' })
    }

    const device = this.options.deviceIdentity()
    const signer = this.options.deviceSigner()

    if (!device || !signer) {
      throw Object.assign(new Error('device_not_registered'), { status: 403, code: 'device_not_registered' })
    }

    const homeId = custody.lock.homeId
    const homePath = companyWorkHomePath(this.homeDir, homeId)
    const expectedProfileDigest = computeCompanyWorkProfileDigest(buildCompanyWorkProfile())
    const envId = await this.readAndVerifyLocalEnvironment({
      homeId,
      homePath,
      expectedProfileDigest,
      companyId: input.company,
      companyProjectId: input.companyProject,
      workProjectId: input.workProjectId,
      designationId: input.designation,
      designationEpoch: Math.max(1, (this.active?.epoch ?? 1) + 1)
    })
    const envKeySha256 = companyWorkEnvironmentKeySha256Hex(envId.environmentKeyPem)

    const existingPending = readPendingCompanyDesignate(this.homeDir)
    const requestId =
      existingPending &&
      existingPending.resumeDesignation === input.designation &&
      existingPending.homeId === homeId &&
      existingPending.company === input.company &&
      existingPending.companyProject === input.companyProject &&
      existingPending.workProjectId === input.workProjectId &&
      existingPending.workspaceDigest === input.workspaceDigest &&
      existingPending.rootDigest === input.rootDigest &&
      existingPending.deviceServiceId === device.deviceServiceId &&
      existingPending.enrollmentEpoch === device.enrollmentEpoch
        ? existingPending.requestId
        : randomUUID()

    const signed = await signCompanyWorkDesignateRequest(
      {
        requestId,
        company: input.company,
        companyProject: input.companyProject,
        deviceServiceId: device.deviceServiceId,
        enrollmentEpoch: device.enrollmentEpoch,
        environmentId: envId.environmentId,
        environmentKeySha256: envKeySha256,
        workProjectId: input.workProjectId,
        workspaceDigest: input.workspaceDigest,
        rootDigest: input.rootDigest,
        homeId,
        resume: { designation: input.designation },
        custodyAttestation: COMPANY_WORK_CUSTODY_ATTESTATION,
        nonce: randomCompanyWorkNonce(),
        iat: Math.floor(this.now() / 1000)
      },
      signer
    )

    this.requireGeneration(generation)
    writePendingCompanyDesignate(
      {
        requestId,
        homeId,
        company: input.company,
        companyProject: input.companyProject,
        workProjectId: input.workProjectId,
        workspaceDigest: input.workspaceDigest,
        rootDigest: input.rootDigest,
        deviceServiceId: device.deviceServiceId,
        enrollmentEpoch: device.enrollmentEpoch,
        environmentId: envId.environmentId,
        environmentKeySha256: envKeySha256,
        profileDigest: expectedProfileDigest,
        resumeDesignation: input.designation,
        createdAtMs: existingPending?.createdAtMs ?? this.now()
      },
      this.homeDir
    )

    let rawReply: unknown
    try {
      rawReply = await this.options.callPlatform('company_work_host_designate', signed)
    } catch (error) {
      const status = (error as { status?: number } | null)?.status
      if (status && status >= 400 && status < 500) {
        removePendingCompanyDesignate(this.homeDir)
      }
      throw error
    }

    const parsedReply = CompanyWorkHostDesignateResponseSchema.safeParse(rawReply)

    if (!parsedReply.success || !parsedReply.data.resumed || parsedReply.data.designation.homeId !== homeId ||
        parsedReply.data.designation.id !== input.designation || parsedReply.data.designation.company !== input.company ||
        parsedReply.data.designation.companyProject !== input.companyProject) {
      throw new Error('designate_invalid_reply')
    }

    return await this.activateDesignation(parsedReply.data, {
      generation,
      homePath,
      workProjectId: input.workProjectId,
      workspaceDigest: input.workspaceDigest,
      environmentId: envId.environmentId,
      environmentKeyPem: envId.environmentKeyPem,
      rootDigest: input.rootDigest,
      profileDigest: expectedProfileDigest
    })
  }

  /**
   * Publish a dual-signed `HostStatement` (Mac identity key + environment Ed25519 countersig)
   * wrapped in a `HostOp` proof (`company_work_host_statement_set`, §4.2).
   */
  async publishHostStatement(): Promise<void> {
    const a = this.active
    const device = this.options.deviceIdentity()
    const signer = this.options.deviceSigner()

    if (!a || a.state !== 'active' || !a.endpoint || !device || !signer) {
      return
    }

    // Re-verify company profile digest before signing statement; mismatch stops home (§4.3).
    const expectedProfileDigest = computeCompanyWorkProfileDigest(buildCompanyWorkProfile())

    if (!verifyCompanyWorkProfileDigest(expectedProfileDigest, a.profileDigest)) {
      await this.seal('work_off')
      throw new Error(COMPANY_WORK_PROFILE_DIGEST_MISMATCH_ERROR)
    }

    const issuedAt = this.now()
    const expiresAt = issuedAt + COMPANY_WORK_LIMITS.hostStatementTtlMs
    const environmentKeyPem = normalizeCompanyWorkEnvironmentKeyPem(a.environmentKeyPem)

    const statement: CompanyWorkHostStatement = CompanyWorkHostStatementSchema.parse({
      deviceServiceId: device.deviceServiceId,
      enrollmentEpoch: device.enrollmentEpoch,
      company: a.company,
      designation: { id: a.id, epoch: a.epoch },
      linkEpoch: a.linkEpoch,
      environmentId: a.environmentId,
      environmentKeyPem,
      endpoint: a.endpoint,
      doorContract: COMPANY_WORK_CONTRACT,
      homeId: a.homeId,
      rootDigest: a.rootDigest,
      profileDigest: a.profileDigest,
      custodyAttestation: COMPANY_WORK_CUSTODY_ATTESTATION,
      issuedAt,
      expiresAt
    })

    const signedBytes = companyWorkSignedBytes('HostStatement', statement)
    const digestHex = sha256NodeHex(signedBytes)

    const countersign = this.options.countersignEnvironment
      ? (hex: string) => this.options.countersignEnvironment!(hex)
      : this.activeChild
        ? (hex: string) =>
            countersignCompanyChildDigest({
              origin: this.activeChild!.origin,
              localToken: this.activeChild!.localToken,
              digestSha256Hex: hex,
              fetch: this.options.fetch
            })
        : undefined

    if (!countersign) {
      throw new Error('company_work_countersign_unavailable')
    }

    const [keys, deviceSig, environmentSig] = await Promise.all([
      signer.publicKeys(),
      signer.signIdentity(signedBytes),
      countersign(digestHex)
    ])

    if (!verifyCompanyWorkDeviceSignature(keys.identity.spki, signedBytes, deviceSig.sig)) {
      throw new Error('host_statement_device_signature_invalid')
    }

    if (!verifyCompanyWorkEnvironmentSignature(environmentKeyPem, signedBytes, environmentSig)) {
      throw new Error('host_statement_environment_signature_invalid')
    }

    const bodyWithoutProof = {
      statement,
      ttlMs: COMPANY_WORK_LIMITS.hostStatementTtlMs,
      signature: deviceSig.sig,
      environmentSig
    }

    const hostProof = await buildAndSignHostProof({
      op: 'company_work_host_statement_set',
      deviceServiceId: device.deviceServiceId,
      enrollmentEpoch: device.enrollmentEpoch,
      designation: { id: a.id, epoch: a.epoch },
      linkEpoch: a.linkEpoch,
      bodyWithoutHostProof: bodyWithoutProof,
      signer,
      iat: Math.floor(this.now() / 1000)
    })

    const raw = await this.options.callPlatform('company_work_host_statement_set', {
      ...bodyWithoutProof,
      hostProof
    })

    const parsed = CompanyWorkHostStatementSetResponseSchema.safeParse(raw)

    if (!parsed.success || parsed.data.designationId !== a.id || parsed.data.designationEpoch !== a.epoch ||
        parsed.data.deviceServiceId !== device.deviceServiceId || parsed.data.enrollmentEpoch !== device.enrollmentEpoch ||
        parsed.data.environmentId !== a.environmentId) {
      throw new Error('host_statement_set_invalid_reply')
    }

    this.scopeHub.bump('statement_state')
  }

  /**
   * Signed `company_work_host_sync` (§4.5, §9.4):
   * - Carries a `HostOp` proof, `linkEpoch`, and `lastAppliedSeq`.
   * - Measures Platform clock offset from `serverTime`.
   * - Applies `authority_changed` and `member_erased` changes.
   * - Bumps scope generation on any epoch, state, agen, switchRevision, or erasure change.
   * - Seals immediately if designation leaves `active` (`suspended`, `released`, `abandoned`, `erased`).
   * - Unseals via ordinary sync (with NO cleanup claim) if a sealed `resumable` home returns to `active` (§4.2, §9.3).
   */
  async syncNow(): Promise<CompanyWorkHostSyncResponse> {
    if (this.syncInFlight) {
      return this.syncInFlight
    }

    const run = this.executeSync().catch(async error => {
      // A failed link or statement on restart must not leave a mounted door behind.
      if (this.hostMode !== 'active' && this.connectorServer && this.syncInFlight === run) {
        await this.cleanup.sealLocally()
      }
      throw error
    }).finally(() => {
      if (this.syncInFlight === run) {
        this.syncInFlight = undefined
      }
    })
    this.syncInFlight = run

    return run
  }

  /**
   * Immediately seal the company home locally (needs no network, §9.3).
   * Stops company server, drops all run grants (closing open reservations with `host_shutdown`),
   * aborts proxy calls, unmounts door & connector, updates `custody.json` state to `sealed`
   * (NEVER deletes home or custody lock).
   */
  async seal(_reason: 'release' | 'work_off' | 'custodian_lost' | 'company_closed' = 'release'): Promise<void> {
    await this.cleanup.sealLocally()

    if (this.active) {
      this.active = {
        ...this.active,
        state: _reason === 'release' ? 'released' : 'suspended',
        suspendReason: _reason === 'release' ? null : _reason
      }
      await this.persistSignedSyncContextBestEffort()
    }

    this.hostMode = _reason === 'release' ? 'sealed' : 'suspended'
    this.scopeHub.bump('designation_state')
    this.emitChanged()
  }

  /**
   * Check `company_work_cleanup_status(homeId)` (exempt from rollout flag, §9.5).
   */
  async checkCleanupStatus(homeId?: string): Promise<CompanyWorkHostSnapshot['cleanup']> {
    const custody = readCompanyCustodyLock(this.homeDir)
    const targetHomeId =
      homeId ?? (custody.status === 'present' ? custody.lock.homeId : this.active?.homeId)

    if (!targetHomeId) {
      return {
        status: 'none',
        pendingTransition: null,
        pendingKind: null,
        hasPendingJournal: listCleanupJournals(this.homeDir).length > 0
      }
    }

    const status = await this.cleanup.readCleanupStatus(targetHomeId)
    this.lastCleanupStatus = status

    if (status.status === 'erase_required') {
      await this.cleanup.sealLocally()
      this.hostMode = 'cleanup_pending'
    }

    this.emitChanged()

    return {
      status: status.status,
      pendingTransition: status.pendingTransition,
      pendingKind: status.pendingKind,
      hasPendingJournal: listCleanupJournals(this.homeDir).length > 0
    }
  }

  /**
   * Recover crash-interrupted cleanup journals on startup (exempt from rollout flag, §9.5).
   */
  async recoverCleanupOnStartup(): Promise<
    { claimId: string; kind: 'seal' | 'erase'; outcome: 'confirmed' | 'superseded' | 'deferred' }[]
  > {
    const results = await this.cleanup.recoverPendingJournals()

    if (results.some(r => r.kind === 'erase' && r.outcome === 'confirmed')) {
      this.active = null
      this.hostMode = 'erased'
      this.emitChanged()
    }

    return results
  }

  /**
   * Startup recovery (cleanup journals + signed sync context reconstruction + restart sync).
   * - Cleanup recovery always runs regardless of rollout flag (§9.5).
   * - If `custody.json` is present and not erasing, reconstructs and cryptographically verifies
   *   the signed sync context (`~/.atum/cw/sync-context.json`), remaining sealed until a fresh
   *   signed `company_work_host_sync` confirms `state === 'active'`.
   */
  async recoverOnStartup(): Promise<void> {
    await this.recoverCleanupOnStartup()

    const custody = readCompanyCustodyLock(this.homeDir)

    if (custody.status !== 'present') {
      return
    }

    if (
      custody.lock.state === 'erasing' ||
      listCleanupJournals(this.homeDir).some(j => j.homeId === custody.lock.homeId && j.kind === 'erase')
    ) {
      this.hostMode = 'cleanup_pending'
      this.emitChanged()

      return
    }

    if (!this.active) {
      const reconstructed = await this.reconstructSignedSyncContextFromDisk()

      if (!reconstructed) {
        this.hostMode = 'sealed'
        this.emitChanged()

        return
      }
    }

    if (this.active && this.isFlagEnabled()) {
      await this.ensureCapabilitiesLoaded()

      if (this.isHostCapable(this.active.company)) {
        await this.syncNow().catch(error => {
          this.options.log?.(
            `[atum-company-work] startup_sync_failed ${error instanceof Error ? error.message : 'unknown'}`
          )
        })
      }
    }
  }

  /**
   * Read the authoritative Personal Work floor (`work_floor_read`, exempt from rollout flag per R4-2).
   */
  async readPersonalFloor(): Promise<CompanyWorkPersonalFloorSummary> {
    const device = this.options.deviceIdentity()

    if (!device) {
      throw Object.assign(new Error('device_not_registered'), { status: 403, code: 'device_not_registered' })
    }

    const controller = this.personalFloorController()

    if (!controller) {
      const reply = await this.options.callPlatform('work_floor_read', {
        deviceServiceId: device.deviceServiceId
      })
      const parsed = (await import('../../../shared/company-work/protocol')).CompanyWorkFloorReadResponseSchema.parse(reply)

      return {
        routeEpoch: parsed.routeEpoch,
        minimumAcceptanceEpoch: parsed.minimumAcceptanceEpoch,
        acceptance: parsed.acceptance,
        cutoffPending: parsed.cutoffPending,
        companyHost: parsed.companyHost,
        drainRequired: !parsed.companyHost && (parsed.cutoffPending || (parsed.minimumAcceptanceEpoch !== null && parsed.routeEpoch < parsed.minimumAcceptanceEpoch)),
        freshAcceptanceRequired:
          !parsed.companyHost &&
          parsed.minimumAcceptanceEpoch !== null &&
          (parsed.acceptance !== 'current' || parsed.routeEpoch < parsed.minimumAcceptanceEpoch)
      }
    }

    await controller.refreshFloor(device.deviceServiceId)
    this.emitChanged()

    return controller.summary()
  }

  /**
   * Execute the production §4.4 Personal acceptance floor drain at the old epoch BEFORE advancing
   * the local route epoch (cutoff_ack -> settlements -> closes -> advance local epoch).
   * Strictly exempt from company rollout flag (Amendment R4-2).
   */
  async drainPersonalFloor(): Promise<CompanyWorkPersonalFloorSummary> {
    const device = this.options.deviceIdentity()

    if (!device) {
      throw Object.assign(new Error('device_not_registered'), { status: 403, code: 'device_not_registered' })
    }

    const controller = this.personalFloorController()
    const hooks = this.options.personalFloorHooks?.()

    if (!controller || !hooks) {
      throw new Error('work_floor_drain_unavailable')
    }

    const result = await controller.drainThenPrepareAcceptance(device.deviceServiceId, hooks)
    this.emitChanged()

    if (result.outcome === 'blocked_company_host') {
      throw Object.assign(new Error('company_host'), { status: 403, code: 'company_host' })
    }

    return controller.summary()
  }

  /**
   * Complete fresh owner acceptance (`work_enroll` WITH `workGrant`) AFTER drain succeeded (§4.4).
   * Refuses if drain is still pending or if a company custody lock is present.
   * Strictly exempt from company rollout flag (Amendment R4-2).
   */
  async acceptPersonalFloor(): Promise<CompanyWorkPersonalFloorSummary> {
    if (hasCompanyCustodyLock(this.homeDir)) {
      throw Object.assign(new Error('company_host'), { status: 403, code: 'company_host' })
    }

    const device = this.options.deviceIdentity()

    if (!device) {
      throw Object.assign(new Error('device_not_registered'), { status: 403, code: 'device_not_registered' })
    }

    const controller = this.personalFloorController()
    const hooks = this.options.personalFloorHooks?.()

    if (!controller || !hooks?.enrollWithFreshAcceptance) {
      throw new Error('work_floor_enrollment_required')
    }

    await controller.completeFreshAcceptance(device.deviceServiceId, hooks)
    this.emitChanged()

    return controller.summary()
  }

  /**
   * Reconcile open company runs against the company home's Work SQLite projection (`statev2.sqlite`)
   * and idempotently settle tickets + close reservations when runs reach terminal status.
   */
  async reconcileActiveRuns(): Promise<void> {
    if (this.runReconcileInFlight) {
      return this.runReconcileInFlight
    }

    const run = this.executeReconcileActiveRuns().finally(() => {
      if (this.runReconcileInFlight === run) {
        this.runReconcileInFlight = undefined
      }
    })
    this.runReconcileInFlight = run

    return run
  }

  /**
   * Handle typed main-process IPC requests (`MATRIX_COMPANY_WORK_IPC.request`) for `D1-pane`.
   * Strictly fail-closed when capability is off for designation/resume/sync; explicitly allows
   * status, local seal, cleanup operations, and Personal floor recovery (§9.5, §10.2, R4-2).
   */
  async handleIpcRequest(request: MatrixCompanyWorkHostRequest): Promise<unknown> {
    switch (request.kind) {
      case 'hostStatus':
        await this.ensureCapabilitiesLoaded(true)
        if (this.connectorServer && !this.isHostCapable(this.active?.company)) {await this.seal('work_off')}

        return this.snapshot(request.companyId)

      case 'designateHost':
        return this.designateFirst(request)

      case 'resumeHost':
        return this.resumeDesignation(request)

      case 'sealHost':
        await this.seal(request.reason)

        return this.snapshot()

      case 'syncHost': {
        await this.ensureCapabilitiesLoaded()
        if (!this.active) {
          await this.reconstructSignedSyncContextFromDisk()
        }
        this.requireCapability(this.active?.company)
        await this.syncNow()

        return this.snapshot()
      }

      case 'cleanupStatus':
        return this.checkCleanupStatus(request.homeId)

      case 'executeCleanup': {
        const result = await this.cleanup.executeCleanup({
          homeId: request.homeId,
          designation: request.designation,
          transition: request.transition,
          kind: request.cleanupKind
        })

        if (result.outcome === 'confirmed' && result.response.kind === 'erase' && result.response.custodyReleased) {
          this.active = null
          this.hostMode = 'erased'
          // The pre-erase floor still says companyHost. Refresh the exempt
          // owner floor so fresh acceptance is reachable without a restart.
          await this.readPersonalFloor().catch(() => undefined)
        }

        this.emitChanged()

        return this.snapshot()
      }

      case 'readPersonalFloor':
        return this.readPersonalFloor()

      case 'drainPersonalFloor':
        return this.drainPersonalFloor()

      case 'acceptPersonalFloor':
        return this.acceptPersonalFloor()
    }
  }

  async retireAccount(): Promise<void> {
    const stop = this.cleanup.sealLocally()
    this.rawCapabilities = null
    this.capabilitiesFetchedAtMs = -Infinity
    this.active = null
    this.lastCleanupStatus = null
    this.hostMode = readCompanyCustodyLock(this.homeDir).status === 'absent' ? 'not_designated' : 'sealed'
    await stop
  }

  async dispose(): Promise<void> {
    this.disposed = true
    await this.stopActiveRuntimeResources('host_shutdown')
    this.scopeHub.close()
  }

  // ---------------------------------------------------------------------------
  // Internal helpers
  // ---------------------------------------------------------------------------

  private requireCapability(companyId?: string): void {
    if (!this.isHostCapable(companyId)) {
      throw Object.assign(new Error('capability_off'), { status: 403, code: 'capability_off' })
    }
  }

  private requireGeneration(generation: number): void {
    if (this.disposed || generation !== this.generation) {
      throw new Error('host_suspended')
    }
  }

  personalFloorBlocked(): boolean {
    const controller = this.personalFloorController()
    const device = this.options.deviceIdentity()
    return Boolean(controller && device && controller.currentState()?.deviceServiceId === device.deviceServiceId &&
      !controller.canOpenPersonalWork())
  }

  observePersonalFloorRefusal(minimumAcceptanceEpoch: number, routeEpoch: number): void {
    const controller = this.personalFloorController()
    const device = this.options.deviceIdentity()
    if (!controller || !device) {return}
    controller.observeFloorRefusal(device.deviceServiceId, routeEpoch,
      { error: 'fresh_acceptance_required', details: { reason: 'fresh_acceptance_required', minimumAcceptanceEpoch } })
    this.emitChanged()
  }

  private personalFloorController(): PersonalFloorRecoveryController | null {
    const root = this.options.accountRoot?.()

    if (!root) {
      return null
    }

    if (this.floorController?.root === root) {
      return this.floorController.controller
    }

    const controller = new PersonalFloorRecoveryController({
      stateFilePath: personalFloorStatePath(root),
      callPlatform: (op, body) => this.options.callPlatform(op, body),
      now: this.now
    })
    this.floorController = { root, controller }
    return controller
  }

  private async persistSignedSyncContextBestEffort(required = false): Promise<void> {
    const a = this.active
    const device = this.options.deviceIdentity()
    const signer = this.options.deviceSigner()

    if (!a || !device || !signer) {
      if (required) {throw new Error('company_work_sync_context_unavailable')}
      return
    }

    try {
      await writeSignedCompanySyncContext(
        {
          schemaVersion: 1,
          company: a.company,
          companyProject: a.companyProject,
          designationId: a.id,
          designationEpoch: a.epoch,
          agen: a.agen,
          homeId: a.homeId,
          deviceServiceId: device.deviceServiceId,
          enrollmentEpoch: device.enrollmentEpoch,
          workProjectId: a.workProjectId,
          workspaceDigest: a.workspaceDigest,
          rootDigest: a.rootDigest,
          profileDigest: a.profileDigest,
          environmentId: a.environmentId,
          environmentKeyPem: a.environmentKeyPem,
          endpoint: a.endpoint,
          linkEpoch: a.linkEpoch,
          lastAppliedSeq: a.lastAppliedSeq,
          switchRevision: a.switchRevision,
          state: a.state,
          suspendReason: a.suspendReason
        },
        signer,
        this.homeDir
      )
    } catch (error) {
      this.options.log?.('[atum-company-work] sync_context_persist_failed')
      if (required) {throw error}
    }
  }

  private async reconstructSignedSyncContextFromDisk(): Promise<boolean> {
    const device = this.options.deviceIdentity()
    const signer = this.options.deviceSigner()

    if (!device || !signer) {
      return false
    }

    const verified = await readAndVerifySignedCompanySyncContext(signer, this.homeDir)

    if (verified.status !== 'verified') {
      return false
    }

    const ctx = verified.context

    if (ctx.deviceServiceId !== device.deviceServiceId || ctx.enrollmentEpoch !== device.enrollmentEpoch) {
      return false
    }

    const expectedProfileDigest = computeCompanyWorkProfileDigest(buildCompanyWorkProfile())

    if (!verifyCompanyWorkProfileDigest(expectedProfileDigest, ctx.profileDigest)) {
      return false
    }

    this.active = {
      id: ctx.designationId,
      epoch: ctx.designationEpoch,
      agen: ctx.agen,
      homeId: ctx.homeId,
      company: ctx.company,
      companyProject: ctx.companyProject,
      workProjectId: ctx.workProjectId,
      workspaceDigest: ctx.workspaceDigest,
      state: ctx.state,
      suspendReason: ctx.suspendReason,
      fundingState: null,
      switchRevision: ctx.switchRevision,
      environmentId: ctx.environmentId,
      environmentKeyPem: ctx.environmentKeyPem,
      rootDigest: ctx.rootDigest,
      profileDigest: ctx.profileDigest,
      endpoint: ctx.endpoint,
      linkEpoch: ctx.linkEpoch,
      lastAppliedSeq: ctx.lastAppliedSeq,
      lastSyncAtMs: null,
      platformOffsetSec: 0
    }
    this.hostMode = 'sealed'

    return true
  }

  private async readAndVerifyLocalEnvironment(input: {
    homeId: string
    homePath: string
    expectedProfileDigest: string
    companyId: string
    companyProjectId: string
    workProjectId: string
    designationId: string
    designationEpoch: number
  }): Promise<CompanyWorkLocalEnvironmentIdentity> {
    let identity: CompanyWorkLocalEnvironmentIdentity

    if (this.options.readLocalEnvironment) {
      identity = await this.options.readLocalEnvironment({
        homeId: input.homeId,
        homePath: input.homePath,
        expectedProfileDigest: input.expectedProfileDigest
      })
    } else if (this.options.launchCompanyChild) {
      // Production unmounted child verification (§4.2, §4.3):
      // Boot unmounted child (`mountDoor: false`), verify local identity & profile digest, then stop it.
      const probeToken = randomBytes(32).toString('base64url')
      const profile = buildCompanyWorkProfile()
      const unmounted = await this.options.launchCompanyChild({
        homeId: input.homeId,
        homePath: input.homePath,
        companyId: input.companyId,
        companyProjectId: input.companyProjectId,
        workProjectId: input.workProjectId,
        designationId: input.designationId,
        designationEpoch: input.designationEpoch,
        companyProfile: profile as unknown as Record<string, unknown>,
        companyProfileDigest: input.expectedProfileDigest,
        companyProxyBaseUrl: '',
        companyProxyKey: '',
        companyConnectorUrl: '',
        companyConnectorToken: probeToken,
        mountDoor: false
      })

      try {
        identity = await readCompanyChildIdentity({
          origin: unmounted.origin,
          localToken: unmounted.localToken,
          fetch: this.options.fetch
        })
      } finally {
        await unmounted.stop().catch(() => undefined)
      }
    } else {
      throw new Error('company_work_environment_unavailable')
    }

    if (!isCompanyWorkUuid(identity.environmentId)) {
      throw new Error('company_work_environment_invalid')
    }

    const normalizedPem = normalizeCompanyWorkEnvironmentKeyPem(identity.environmentKeyPem)

    if (!verifyCompanyWorkProfileDigest(input.expectedProfileDigest, identity.reportedProfileDigest)) {
      throw new Error(COMPANY_WORK_PROFILE_DIGEST_MISMATCH_ERROR)
    }

    return {
      environmentId: identity.environmentId,
      environmentKeyPem: normalizedPem,
      reportedProfileDigest: identity.reportedProfileDigest
    }
  }

  private async ensureMountedCompanyChild(generation: number): Promise<void> {
    const a = this.active

    if (!a || !this.options.launchCompanyChild) {
      return
    }

    if (this.activeChild && this.activeChild.homeId === a.homeId && this.activeChild.mountDoor) {
      return
    }

    if (this.activeChild) {
      const prior = this.activeChild
      this.activeChild = undefined
      await prior.stop().catch(() => undefined)
    }

    const homePath = companyWorkHomePath(this.homeDir, a.homeId)
    const profile = buildCompanyWorkProfile()
    const child = await this.options.launchCompanyChild({
      homeId: a.homeId,
      homePath,
      companyId: a.company,
      companyProjectId: a.companyProject,
      workProjectId: a.workProjectId,
      designationId: a.id,
      designationEpoch: a.epoch,
      companyProfile: profile as unknown as Record<string, unknown>,
      companyProfileDigest: a.profileDigest,
      companyProxyBaseUrl: this.proxy?.baseUrl ?? '',
      companyProxyKey: this.proxy?.localProxyKey ?? '',
      companyConnectorUrl: this.connectorUrl ?? '',
      companyConnectorToken: this.connectorSecret ?? '',
      mountDoor: true
    })

    if (generation !== this.generation || this.disposed) {
      await child.stop().catch(() => undefined)
      throw new Error('host_suspended')
    }

    try {
      const verified = await readCompanyChildIdentity({
        origin: child.origin,
        localToken: child.localToken,
        fetch: this.options.fetch
      })

      if (
        verified.environmentId !== a.environmentId ||
        normalizeCompanyWorkEnvironmentKeyPem(verified.environmentKeyPem) !== normalizeCompanyWorkEnvironmentKeyPem(a.environmentKeyPem) ||
        !verifyCompanyWorkProfileDigest(a.profileDigest, verified.reportedProfileDigest)
      ) {
        throw new Error(COMPANY_WORK_PROFILE_DIGEST_MISMATCH_ERROR)
      }

      // Replay any durably recorded member erasures to the newly mounted child before opening.
      for (const memberRef of readLocalCompanyErasedMembers(homePath)) {
        await notifyCompanyChildMemberErased({
          origin: child.origin,
          localToken: child.localToken,
          memberRef,
          fetch: this.options.fetch
        })
      }
    } catch (error) {
      await child.stop().catch(() => undefined)
      throw error
    }

    if (generation !== this.generation || this.disposed) {
      await child.stop().catch(() => undefined)
      throw new Error('host_suspended')
    }

    this.activeChild = child
    this.options.attachCompanyBinding?.({
      company: a.company,
      companyProject: a.companyProject,
      designationId: a.id,
      designationEpoch: a.epoch,
      homeId: a.homeId,
      homePath,
      profileDigest: a.profileDigest,
      origin: child.origin,
      pid: child.pid,
      stop: async () => {
        if (this.activeChild === child) {
          this.activeChild = undefined
        }
        await child.stop()
      }
    })

    void child.unexpectedExit.then(unexpected => {
      if (unexpected && this.activeChild === child && !this.disposed) {
        void this.handleUnexpectedChildExit(child)
      }
    })
  }

  private async acquireOrRefreshCompanyLink(homeId: string, homePath: string): Promise<{ endpoint: string; newLink: boolean } | null> {
    if (this.options.acquireCompanyLink) {
      return this.options.acquireCompanyLink({ homeId, homePath })
    }

    if (this.options.acquireCompanyLinkForChild && this.activeChild) {
      return this.options.acquireCompanyLinkForChild(this.activeChild)
    }

    return null
  }

  private async activateDesignation(
    reply: CompanyWorkHostDesignateResponse,
    local: {
      generation: number
      homePath: string
      workProjectId: string
      workspaceDigest: string
      environmentId: string
      environmentKeyPem: string
      rootDigest: string
      profileDigest: string
    }
  ): Promise<CompanyWorkHostSnapshot> {
    // Pending designation already excludes Personal Work. Persist the signed context
    // before replacing that recovery path with the committed custody lock.
    this.requireGeneration(local.generation)
    const lock = {
      company: reply.designation.company,
      companyProject: reply.designation.companyProject,
      designation: reply.designation.id,
      homeId: reply.designation.homeId,
      state: 'sealed' as const
    }
    this.hostMode = 'sealed'
    this.runGrants.dropAllGrants()

    const prevLinkEpoch = this.active?.homeId === reply.designation.homeId ? this.active.linkEpoch : 0
    let linkEpoch = Math.max(1, prevLinkEpoch)
    let endpoint: string | null = this.active?.endpoint ?? null

    this.active = {
      id: reply.designation.id,
      epoch: reply.designation.epoch,
      agen: reply.designation.agen,
      homeId: reply.designation.homeId,
      company: reply.designation.company,
      companyProject: reply.designation.companyProject,
      workProjectId: local.workProjectId,
      workspaceDigest: local.workspaceDigest,
      state: reply.designation.state,
      suspendReason: null,
      fundingState: null,
      switchRevision: 0,
      environmentId: local.environmentId,
      environmentKeyPem: local.environmentKeyPem,
      rootDigest: local.rootDigest,
      profileDigest: local.profileDigest,
      endpoint,
      linkEpoch,
      lastAppliedSeq: 0,
      lastSyncAtMs: null,
      platformOffsetSec: 0
    }
    try {
      // Keep the replay journal until both the custody lock and signed context are durable.
      const device = this.options.deviceIdentity()
      if (!device) {throw new Error('device_not_registered')}
      this.personalFloorController()?.observeDesignation(device.deviceServiceId)
      await this.persistSignedSyncContextBestEffort(true)
      this.requireGeneration(local.generation)
      writeCompanyCustodyLock(lock, this.homeDir)
      removePendingCompanyDesignate(this.homeDir)
      await this.ensureConnectorAndProxyStarted()
      this.requireGeneration(local.generation)
      await this.ensureMountedCompanyChild(local.generation)
      this.requireGeneration(local.generation)

      const leased = await this.acquireOrRefreshCompanyLink(reply.designation.homeId, local.homePath)
      this.requireGeneration(local.generation)

      if (leased) {
        endpoint = leased.endpoint

        if (leased.newLink || prevLinkEpoch === 0) {
          linkEpoch = prevLinkEpoch + 1
        }

        this.active = {
          ...this.active,
          endpoint,
          linkEpoch
        }
        await this.persistSignedSyncContextBestEffort()
      }

      if (!endpoint || (!this.options.countersignEnvironment && !this.activeChild)) {
        throw new Error('company_work_link_unavailable')
      }

      await this.publishHostStatement()
      this.requireGeneration(local.generation)
    } catch (error) {
      if (local.generation === this.generation) {
        await this.seal()
      }
      throw error
    }

    writeCompanyCustodyLock({ ...lock, state: 'active' }, this.homeDir)
    await this.persistSignedSyncContextBestEffort()
    this.requireGeneration(local.generation)
    this.hostMode = 'active'
    this.startPeriodicTimers()
    this.scopeHub.bump('designation_epoch')
    this.emitChanged()

    return this.snapshot(reply.designation.company)
  }

  private async ensureConnectorAndProxyStarted(): Promise<void> {
    const generation = this.generation
    if (!this.connectorServer) {
      const secret = randomBytes(32).toString('base64url')
      const server = new CompanyConnectorHttp(secret, this.connectorHandlers)
      const url = await server.start()
      if (generation !== this.generation) {
        await server.close()
        throw new Error('host_suspended')
      }
      this.connectorSecret = secret
      this.connectorServer = server
      this.connectorUrl = url
    }

    const gatewayOrigin = this.options.gatewayOrigin?.()

    if (!this.proxy && gatewayOrigin) {
      const proxy = new CompanyWorkModelProxy({
        gatewayOrigin,
        designationId: () => (this.active?.state === 'active' ? this.active.id : undefined),
        companyServerHome: () =>
          this.active ? `${companyWorkHomePath(this.homeDir, this.active.homeId)}/server` : undefined,
        runGrants: this.runGrants,
        resolveRun: this.options.resolveCompanyRun,
        fetch: this.options.fetch
      })
      await proxy.start()
      if (generation !== this.generation) {
        await proxy.stop()
        throw new Error('host_suspended')
      }
      this.proxy = proxy
    }
  }

  private async applyMemberErasure(homePath: string, memberRef: string): Promise<void> {
    if (this.options.onMemberErased) {
      await this.options.onMemberErased(memberRef)

      return
    }

    if (this.options.launchCompanyChild || this.activeChild) {
      recordLocalCompanyMemberErasure(homePath, memberRef)

      if (this.activeChild) {
        await notifyCompanyChildMemberErased({
          origin: this.activeChild.origin,
          localToken: this.activeChild.localToken,
          memberRef,
          fetch: this.options.fetch
        })
      }

      return
    }

    await this.seal('work_off')
    throw new Error('company_work_erasure_unavailable')
  }

  private async executeSync(): Promise<CompanyWorkHostSyncResponse> {
    let generation = this.generation
    await this.ensureCapabilitiesLoaded()
    this.requireGeneration(generation)
    const a = this.active
    const device = this.options.deviceIdentity()
    const signer = this.options.deviceSigner()

    if (!a || !device || !signer) {
      throw Object.assign(new Error('host_unavailable'), { status: 503, code: 'host_unavailable' })
    }
    if (!this.isHostCapable(a.company) || !validateSystemPolicyForCompanyWork(this.options.systemPolicy?.()).allowed) {
      await this.seal('work_off')
      throw new Error('capability_off')
    }

    const bodyWithoutProof = {
      linkEpoch: a.linkEpoch,
      lastAppliedSeq: a.lastAppliedSeq
    }

    const hostProof = await buildAndSignHostProof({
      op: 'company_work_host_sync',
      deviceServiceId: device.deviceServiceId,
      enrollmentEpoch: device.enrollmentEpoch,
      designation: { id: a.id, epoch: a.epoch },
      linkEpoch: a.linkEpoch,
      bodyWithoutHostProof: bodyWithoutProof,
      signer,
      iat: Math.floor(this.now() / 1000)
    })

    const raw = await this.options.callPlatform('company_work_host_sync', {
      ...bodyWithoutProof,
      hostProof
    })
    const parsed = CompanyWorkHostSyncResponseSchema.safeParse(raw)

    this.requireGeneration(generation)
    if (!parsed.success || parsed.data.designation.id !== a.id || parsed.data.designation.epoch < a.epoch) {
      throw new Error('host_sync_invalid_reply')
    }

    const reply = parsed.data
    const nowMs = this.now()
    const localSec = Math.floor(nowMs / 1000)
    const epochChanged = reply.designation.epoch !== a.epoch
    const stateChanged = reply.designation.state !== a.state
    const agenChanged = reply.agen !== a.agen
    const switchChanged = reply.switchRevision !== a.switchRevision
    const wasStale = a.lastSyncAtMs === null
    const homePath = companyWorkHomePath(this.homeDir, a.homeId)

    let highestSeq = a.lastAppliedSeq

    for (const change of reply.changes) {
      if (change.seq > highestSeq) {
        highestSeq = change.seq
      }

      if (change.kind === 'member_erased' && change.seq > a.lastAppliedSeq) {
        try {
          await this.applyMemberErasure(homePath, change.memberRef)
        } catch (error) {
          if (this.generation === generation) {await this.seal('work_off')}
          throw error
        }
      }
    }

    this.requireGeneration(generation)
    if (this.active !== a) {
      throw new Error('stale_binding')
    }
    if (epochChanged && this.connectorServer) {
      // A mounted child is bound to its launch epoch. Retire its reservations with
      // the original proof context even when the intervening suspension was missed.
      await this.stopActiveRuntimeResources('withdrawn', true)
      generation += 1
      this.requireGeneration(generation)
      this.hostMode = 'sealed'
    }
    this.active = {
      ...a,
      epoch: reply.designation.epoch,
      state: reply.designation.state,
      suspendReason: reply.designation.suspendReason,
      agen: reply.agen,
      switchRevision: reply.switchRevision,
      fundingState: reply.fundingState,
      lastAppliedSeq: highestSeq,
      lastSyncAtMs: nowMs,
      platformOffsetSec: reply.serverTime - localSec
    }
    await this.persistSignedSyncContextBestEffort()
    this.requireGeneration(generation)

    if (reply.designation.state !== 'active') {
      // §9.3: Any state other than `active` seals immediately (drops grants, stops server/proxy/connector).
      await this.cleanup.sealLocally()
      this.hostMode =
        reply.designation.state === 'released'
          ? 'sealed'
          : reply.designation.state === 'erased'
            ? 'erased'
            : 'suspended'
      this.scopeHub.bump('designation_state')
      this.emitChanged()

      return reply
    }

    // §4.2 / §9.3: Unseal via ordinary signed sync if previously sealed/suspended/restarted and now active!
    if (
      this.hostMode === 'sealed' ||
      this.hostMode === 'suspended' ||
      stateChanged ||
      epochChanged ||
      (this.options.launchCompanyChild && !this.activeChild)
    ) {
      const custody = readCompanyCustodyLock(this.homeDir)
      if (custody.status !== 'present' || custody.lock.state === 'erasing' ||
          custody.lock.homeId !== a.homeId || custody.lock.designation !== a.id ||
          listCleanupJournals(this.homeDir).some(j => j.homeId === a.homeId && j.kind === 'erase')) {
        throw new Error('cleanup_required')
      }

      await this.ensureConnectorAndProxyStarted()
      this.requireGeneration(generation)
      await this.ensureMountedCompanyChild(generation)
      this.requireGeneration(generation)

      if (!this.active.endpoint || this.options.acquireCompanyLinkForChild) {
        const leased = await this.acquireOrRefreshCompanyLink(a.homeId, homePath)
        this.requireGeneration(generation)

        if (leased) {
          const nextLinkEpoch = leased.newLink ? this.active.linkEpoch + 1 : this.active.linkEpoch
          this.active = {
            ...this.active,
            endpoint: leased.endpoint,
            linkEpoch: nextLinkEpoch
          }
          await this.persistSignedSyncContextBestEffort()
        }
      }

      await this.publishHostStatement()
      this.requireGeneration(generation)
      writeCompanyCustodyLock(
        {
          company: a.company,
          companyProject: a.companyProject,
          designation: a.id,
          homeId: a.homeId,
          state: 'active'
        },
        this.homeDir
      )
      await this.persistSignedSyncContextBestEffort()
      this.requireGeneration(generation)
      this.hostMode = 'active'
      this.startPeriodicTimers()
    }

    if (epochChanged) {
      this.scopeHub.bump('designation_epoch')
    } else if (stateChanged) {
      this.scopeHub.bump('designation_state')
    } else if (agenChanged) {
      this.scopeHub.bump('agen')
    } else if (switchChanged) {
      this.scopeHub.bump('switch_revision')
    } else if (wasStale) {
      this.scopeHub.bump('sync_freshness')
    } else if (reply.changes.some(c => c.kind === 'member_erased')) {
      this.scopeHub.bump('member_erased')
    }

    this.emitChanged()

    return reply
  }

  private async executeReconcileActiveRuns(): Promise<void> {
    const openRuns = this.runGrants.listOpenRuns()

    if (openRuns.length === 0) {
      this.stopRunWatchTimer()

      return
    }

    const a = this.active

    if (!a) {
      return
    }

    const serverHome = `${companyWorkHomePath(this.homeDir, a.homeId)}/server`
    const statuses = readCompanyRunStatuses(serverHome, openRuns.map(run => run.run))

    for (const run of openRuns) {
      const observed = statuses.get(run.run)

      if (!observed || observed === 'active') {
        continue
      }

      const reason: CompanyWorkRunCloseReason =
        observed === 'completed' ? 'completed' : observed === 'stopped' ? 'stopped' : 'failed'

      await this.runGrants.closeRun(run.reservationId, reason).catch(() => {
        this.options.log?.('[atum-company-work] run_close_failed')
      })

      if (run.origin.kind === 'ticket' && !this.ticketSettlements.isSettled(run.origin.ticketId)) {
        const outcome = observed === 'completed' ? 'started' : observed === 'stopped' ? 'stopped' : 'failed'
        await this.ticketSettlements.settleTicket(run.origin.ticketId, outcome).catch(() => {
          this.options.log?.('[atum-company-work] ticket_settle_failed')
        })
      }
    }

    if (this.runGrants.listOpenRuns().length === 0) {
      this.stopRunWatchTimer()
    }
  }

  private async handleUnexpectedChildExit(child: CompanyWorkRuntimeHandle): Promise<void> {
    if (this.activeChild === child) {
      this.activeChild = undefined
    }

    this.options.log?.('[atum-company-work] child_unexpected_exit')
    await this.stopActiveRuntimeResources('failed')

    const custody = readCompanyCustodyLock(this.homeDir)

    if (custody.status === 'present' && custody.lock.state !== 'erasing') {
      writeCompanyCustodyLock({ ...custody.lock, state: 'sealed' }, this.homeDir)
    }

    if (this.active) {
      this.active = {
        ...this.active,
        state: 'suspended',
        suspendReason: 'work_off'
      }
      await this.persistSignedSyncContextBestEffort()
    }

    this.hostMode = 'suspended'
    this.scopeHub.bump('designation_state')
    this.emitChanged()
  }

  private ensureRunWatchTimer(): void {
    if (this.disposed || this.runWatchTimer) {
      return
    }

    const intervalMs = this.options.runWatchIntervalMs ?? DEFAULT_RUN_WATCH_INTERVAL_MS
    this.runWatchTimer = setInterval(() => {
      if (!this.disposed) {
        void this.reconcileActiveRuns().catch(() => undefined)
      }
    }, intervalMs)
    this.runWatchTimer.unref?.()
  }

  private stopRunWatchTimer(): void {
    if (this.runWatchTimer) {
      clearInterval(this.runWatchTimer)
      this.runWatchTimer = undefined
    }
  }

  private startPeriodicTimers(): void {
    this.stopTimers()

    if (this.disposed) {
      return
    }

    const syncMs = this.options.syncIntervalMs ?? COMPANY_WORK_LIMITS.hostSyncCadenceSeconds * 1_000
    const renewMs = this.options.statementRenewIntervalMs ?? COMPANY_WORK_LIMITS.hostStatementRenewMs

    this.syncTimer = setInterval(() => {
      if (!this.disposed && this.active && this.active.state !== 'erased' && this.active.state !== 'abandoned') {
        void this.syncNow().catch(() => this.options.log?.('[atum-company-work] sync_failed'))
      }
    }, syncMs)
    this.syncTimer.unref?.()

    this.statementTimer = setInterval(() => {
      if (!this.disposed && this.active?.state === 'active') {
        void this.publishHostStatement().catch(() =>
          this.options.log?.('[atum-company-work] statement_renew_failed')
        )
      }
    }, renewMs)
    this.statementTimer.unref?.()
  }

  private stopTimers(): void {
    if (this.syncTimer) {
      clearInterval(this.syncTimer)
      this.syncTimer = undefined
    }

    if (this.statementTimer) {
      clearInterval(this.statementTimer)
      this.statementTimer = undefined
    }

    this.stopRunWatchTimer()
  }

  private async stopActiveRuntimeResources(
    closeReason: CompanyWorkRunCloseReason = 'host_shutdown', duringSync = false
  ): Promise<void> {
    // Capture active runs, unsettled tickets, and host context BEFORE dropping grants so
    // terminal closure & settlement still reach Platform cleanly (never leaving runs open).
    const ctx = this.hostContext()
    const openRuns = this.runGrants.listOpenRuns()
    const unsettledTickets = this.ticketSettlements.listUnsettledTickets()
    const runLinkedTickets = new Set<string>(
      openRuns
        .map(run => (run.origin.kind === 'ticket' ? run.origin.ticketId : undefined))
        .filter((ticketId): ticketId is string => Boolean(ticketId))
    )

    this.generation += 1
    if (!duringSync) {this.syncInFlight = undefined}
    this.hostMode = 'sealed'
    this.stopTimers()
    this.runGrants.dropAllGrants()

    const proxy = this.proxy
    this.proxy = undefined

    const connector = this.connectorServer
    this.connectorServer = undefined
    this.connectorSecret = undefined
    this.connectorUrl = undefined

    const child = this.activeChild
    this.activeChild = undefined

    const closureTasks: Promise<unknown>[] = []

    if (ctx) {
      for (const run of openRuns) {
        closureTasks.push(
          this.runGrants.closeRun(run.reservationId, closeReason, ctx).catch(() => {
            this.options.log?.('[atum-company-work] shutdown_run_close_failed')
          })
        )
      }

      const settledFromRuns = new Set<string>()

      for (const run of openRuns) {
        if (run.origin.kind === 'ticket' && !this.ticketSettlements.isSettled(run.origin.ticketId)) {
          settledFromRuns.add(run.origin.ticketId)
          const outcome = closeReason === 'failed' ? 'failed' : 'stopped'
          closureTasks.push(
            this.ticketSettlements
              .settleTicket(run.origin.ticketId, outcome, { contextOverride: ctx })
              .catch(() => {
                this.options.log?.('[atum-company-work] shutdown_ticket_settle_failed')
              })
          )
        }
      }

      for (const ticket of unsettledTickets) {
        if (!settledFromRuns.has(ticket.ticketId) && !this.ticketSettlements.isSettled(ticket.ticketId)) {
          const outcome = closeReason === 'failed'
            ? (runLinkedTickets.has(ticket.ticketId) ? 'failed' : 'unknown')
            : 'stopped'
          closureTasks.push(
            this.ticketSettlements
              .settleTicket(ticket.ticketId, outcome, { contextOverride: ctx })
              .catch(() => {
                this.options.log?.('[atum-company-work] shutdown_ticket_settle_failed')
              })
          )
        }
      }
    }

    const linkRelease =
      this.options.managedLink && ctx?.homeId
        ? this.options.managedLink.release('company', { accountKey: `company:${ctx.homeId}` }).catch(() => undefined)
        : Promise.resolve()

    await Promise.all([
      this.runGrants.drainPendingOpens(),
      proxy ? proxy.stop().catch(() => undefined) : Promise.resolve(),
      connector ? connector.close().catch(() => undefined) : Promise.resolve(),
      this.options.stopCompanySidecar?.().catch(() => undefined) ?? Promise.resolve(),
      child ? child.stop().catch(() => undefined) : Promise.resolve(),
      linkRelease,
      ...closureTasks
    ])
  }

  private emitChanged(): void {
    if (this.options.onHostChanged) {
      this.options.onHostChanged(this.snapshot())
    }
  }
}
