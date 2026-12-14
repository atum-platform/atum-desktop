import {
  COMPANY_WORK_CUSTODY_ATTESTATION,
  COMPANY_WORK_OPAQUE_ID_RE,
  COMPANY_WORK_SHA256_HEX_RE,
  type CompanyWorkCapabilityDecision,
  type CompanyWorkCleanupKind,
  type CompanyWorkCleanupStatus,
  type CompanyWorkDesignationState,
  type CompanyWorkFundingState,
  type CompanyWorkSuspendReason,
  isCompanyWorkUuid
} from './protocol'

/**
 * REQ-SPACE-WORK-SPLIT-01 Phase 2 — Typed main-process IPC & preload contract seam
 * for `D1-pane` (`companyWork` on `MatrixUiBridge`).
 *
 * Strictly fail-closed when `Atum-Company-Work: 1` capability is off (except cleanup
 * status/claim/erase and Personal floor recovery, which are explicitly exempt per §9.5,
 * §10.2, and §20 Amendment R4-2).
 *
 * All responses contain safe, non-secret summaries only (never private keys, proxy tokens,
 * run grants, bearer tokens, or raw local filesystem paths).
 */

export const MATRIX_COMPANY_WORK_IPC = {
  request: 'matrix:company-work:request',
  changed: 'matrix:company-work:changed'
} as const

export type CompanyWorkHostMode =
  | 'not_designated'
  | 'designating'
  | 'active'
  | 'suspended'
  | 'sealed'
  | 'cleanup_pending'
  | 'erased'
  | 'refused_custody_conflict'
  | 'refused_policy_forbids_link'
  | 'error'

export interface CompanyWorkCustodySummary {
  present: boolean
  corrupt: boolean
  company?: string
  companyProject?: string
  designation?: string
  homeId?: string
  state?: 'active' | 'sealed' | 'erasing'
}

export interface CompanyWorkPersonalFloorSummary {
  routeEpoch: number | null
  minimumAcceptanceEpoch: number | null
  acceptance: 'none' | 'current' | 'unknown'
  cutoffPending: boolean
  companyHost: boolean
  drainRequired: boolean
  freshAcceptanceRequired: boolean
}

export interface CompanyWorkHostSnapshot {
  capability: CompanyWorkCapabilityDecision
  hostMode: CompanyWorkHostMode
  custody: CompanyWorkCustodySummary
  designation: {
    id: string
    epoch: number
    agen: number
    homeId: string
    company: string
    companyProject: string
    state: CompanyWorkDesignationState
    suspendReason: CompanyWorkSuspendReason | null
    fundingState: CompanyWorkFundingState | null
    linkEpoch: number
    lastSyncAtMs: number | null
    syncFresh: boolean
    profileDigest: string | null
  } | null
  cleanup: {
    status: CompanyWorkCleanupStatus
    pendingTransition: number | null
    pendingKind: CompanyWorkCleanupKind | null
    hasPendingJournal: boolean
  }
  personalFloor: CompanyWorkPersonalFloorSummary | null
  allowOnce: false
}

export interface CompanyWorkDesignateInput {
  company: string
  companyProject: string
  workProjectId: string
  workspaceDigest: string
  rootDigest: string
  custodyAttestation: typeof COMPANY_WORK_CUSTODY_ATTESTATION
}

export interface CompanyWorkResumeInput {
  company: string
  companyProject: string
  designation: string
  workProjectId: string
  workspaceDigest: string
  rootDigest: string
  custodyAttestation: typeof COMPANY_WORK_CUSTODY_ATTESTATION
}

export interface CompanyWorkCleanupExecuteInput {
  homeId: string
  designation: string
  transition: number
  cleanupKind: CompanyWorkCleanupKind
}

export type MatrixCompanyWorkRequest =
  | { kind: 'hostStatus'; companyId?: string }
  | ({ kind: 'designateHost' } & CompanyWorkDesignateInput)
  | ({ kind: 'resumeHost' } & CompanyWorkResumeInput)
  | { kind: 'sealHost'; reason?: 'release' | 'work_off' | 'custodian_lost' | 'company_closed' }
  | { kind: 'syncHost' }
  | { kind: 'cleanupStatus'; homeId?: string }
  | ({ kind: 'executeCleanup' } & CompanyWorkCleanupExecuteInput)
  | { kind: 'readPersonalFloor' }
  | { kind: 'drainPersonalFloor' }
  | { kind: 'acceptPersonalFloor' }

export interface MatrixCompanyWorkBridge {
  hostStatus(companyId?: string): Promise<CompanyWorkHostSnapshot>
  designateHost(input: CompanyWorkDesignateInput): Promise<CompanyWorkHostSnapshot>
  resumeHost(input: CompanyWorkResumeInput): Promise<CompanyWorkHostSnapshot>
  sealHost(reason?: 'release' | 'work_off' | 'custodian_lost' | 'company_closed'): Promise<CompanyWorkHostSnapshot>
  syncHost(): Promise<CompanyWorkHostSnapshot>
  cleanupStatus(homeId?: string): Promise<CompanyWorkHostSnapshot['cleanup']>
  executeCleanup(input: CompanyWorkCleanupExecuteInput): Promise<CompanyWorkHostSnapshot>
  readPersonalFloor(): Promise<CompanyWorkPersonalFloorSummary>
  drainPersonalFloor(): Promise<CompanyWorkPersonalFloorSummary>
  acceptPersonalFloor(): Promise<CompanyWorkPersonalFloorSummary>
  onHostChanged(listener: (snapshot: CompanyWorkHostSnapshot) => void): () => void
}

const SEAL_REASONS = new Set(['release', 'work_off', 'custodian_lost', 'company_closed'])
const DESIGNATE_KEYS = new Set([
  'kind',
  'company',
  'companyProject',
  'workProjectId',
  'workspaceDigest',
  'rootDigest',
  'custodyAttestation'
])
const RESUME_KEYS = new Set([
  'kind',
  'company',
  'companyProject',
  'designation',
  'workProjectId',
  'workspaceDigest',
  'rootDigest',
  'custodyAttestation'
])
const CLEANUP_EXEC_KEYS = new Set(['kind', 'homeId', 'designation', 'transition', 'cleanupKind'])

/** Strict fail-closed parser for `MATRIX_COMPANY_WORK_IPC.request` payloads. */
export function parseMatrixCompanyWorkRequest(value: unknown): MatrixCompanyWorkRequest | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }

  const row = value as Record<string, unknown>
  const keys = Object.keys(row)

  switch (row.kind) {
    case 'hostStatus': {
      if (!keys.every(k => k === 'kind' || k === 'companyId')) {
        return null
      }

      if (row.companyId !== undefined) {
        if (!isCompanyWorkUuid(row.companyId)) {
          return null
        }

        return { kind: 'hostStatus', companyId: row.companyId }
      }

      return { kind: 'hostStatus' }
    }

    case 'syncHost':
    case 'readPersonalFloor':
    case 'drainPersonalFloor':
    case 'acceptPersonalFloor':
      return keys.length === 1 ? { kind: row.kind } : null

    case 'sealHost': {
      if (!keys.every(k => k === 'kind' || k === 'reason')) {
        return null
      }

      if (row.reason !== undefined && (typeof row.reason !== 'string' || !SEAL_REASONS.has(row.reason))) {
        return null
      }

      return {
        kind: 'sealHost',
        ...(row.reason !== undefined
          ? { reason: row.reason as 'release' | 'work_off' | 'custodian_lost' | 'company_closed' }
          : {})
      }
    }

    case 'cleanupStatus': {
      if (!keys.every(k => k === 'kind' || k === 'homeId')) {
        return null
      }

      if (row.homeId !== undefined) {
        if (!isCompanyWorkUuid(row.homeId)) {
          return null
        }

        return { kind: 'cleanupStatus', homeId: row.homeId }
      }

      return { kind: 'cleanupStatus' }
    }

    case 'designateHost': {
      if (keys.length !== DESIGNATE_KEYS.size || !keys.every(k => DESIGNATE_KEYS.has(k))) {
        return null
      }

      if (
        !isCompanyWorkUuid(row.company) ||
        !isCompanyWorkUuid(row.companyProject) ||
        typeof row.workProjectId !== 'string' ||
        !COMPANY_WORK_OPAQUE_ID_RE.test(row.workProjectId) ||
        typeof row.workspaceDigest !== 'string' ||
        !COMPANY_WORK_SHA256_HEX_RE.test(row.workspaceDigest) ||
        typeof row.rootDigest !== 'string' ||
        !COMPANY_WORK_SHA256_HEX_RE.test(row.rootDigest) ||
        row.custodyAttestation !== COMPANY_WORK_CUSTODY_ATTESTATION
      ) {
        return null
      }

      return {
        kind: 'designateHost',
        company: row.company,
        companyProject: row.companyProject,
        workProjectId: row.workProjectId,
        workspaceDigest: row.workspaceDigest,
        rootDigest: row.rootDigest,
        custodyAttestation: COMPANY_WORK_CUSTODY_ATTESTATION
      }
    }

    case 'resumeHost': {
      if (keys.length !== RESUME_KEYS.size || !keys.every(k => RESUME_KEYS.has(k))) {
        return null
      }

      if (
        !isCompanyWorkUuid(row.company) ||
        !isCompanyWorkUuid(row.companyProject) ||
        !isCompanyWorkUuid(row.designation) ||
        typeof row.workProjectId !== 'string' ||
        !COMPANY_WORK_OPAQUE_ID_RE.test(row.workProjectId) ||
        typeof row.workspaceDigest !== 'string' ||
        !COMPANY_WORK_SHA256_HEX_RE.test(row.workspaceDigest) ||
        typeof row.rootDigest !== 'string' ||
        !COMPANY_WORK_SHA256_HEX_RE.test(row.rootDigest) ||
        row.custodyAttestation !== COMPANY_WORK_CUSTODY_ATTESTATION
      ) {
        return null
      }

      return {
        kind: 'resumeHost',
        company: row.company,
        companyProject: row.companyProject,
        designation: row.designation,
        workProjectId: row.workProjectId,
        workspaceDigest: row.workspaceDigest,
        rootDigest: row.rootDigest,
        custodyAttestation: COMPANY_WORK_CUSTODY_ATTESTATION
      }
    }

    case 'executeCleanup': {
      if (keys.length !== CLEANUP_EXEC_KEYS.size || !keys.every(k => CLEANUP_EXEC_KEYS.has(k))) {
        return null
      }

      if (
        !isCompanyWorkUuid(row.homeId) ||
        !isCompanyWorkUuid(row.designation) ||
        typeof row.transition !== 'number' ||
        !Number.isSafeInteger(row.transition) ||
        row.transition < 1 ||
        (row.cleanupKind !== 'seal' && row.cleanupKind !== 'erase')
      ) {
        return null
      }

      return {
        kind: 'executeCleanup',
        homeId: row.homeId,
        designation: row.designation,
        transition: row.transition,
        cleanupKind: row.cleanupKind
      }
    }

    default:
      return null
  }
}
