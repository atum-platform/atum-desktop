import {
  COMPANY_WORK_CURSOR_TOKEN_RE,
  COMPANY_WORK_CUSTODY_ATTESTATION,
  COMPANY_WORK_OPAQUE_ID_RE,
  COMPANY_WORK_SHA256_HEX_RE,
  type CompanyWorkAuthority,
  type CompanyWorkCapabilityDecision,
  type CompanyWorkCleanupKind,
  type CompanyWorkCleanupStatus,
  type CompanyWorkDesignationState,
  type CompanyWorkFundingState,
  type CompanyWorkRole,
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

/** The Work project on this Mac a designation binds, resolved by the main process (never typed or read by renderer). */
export interface CompanyWorkDesignationTarget {
  workProjectId: string
  workspaceDigest: string
  rootDigest: string
}

// ---------------------------------------------------------------------------
// Teammate IPC DTOs (D1-teammate, G-ACP HOLD: read, Reply, Deny, Stop only)
// ---------------------------------------------------------------------------

export type CompanyWorkHostCardState =
  | 'ready'
  | 'suspended_work_off'
  | 'suspended_needs_admin'
  | 'released'
  | 'erase_authorized'
  | 'lost'
  | 'offline'
  | 'needs_update'
  | 'unavailable'

export interface CompanyWorkTeammateHost {
  state: CompanyWorkHostCardState
  /** Only project members receive the project name (README §2). */
  projectName: string | null
  hostName: string | null
  custodianName: string | null
  /** Already localized relative or short timestamp / RFC 3339 sync timestamp. */
  lastSeen: string | null
}

export interface CompanyWorkTeammateSummary {
  workEnabled: boolean
  callerRole: CompanyWorkRole
  callerAuthority: CompanyWorkAuthority | null
  projectAccess: 'on_project' | 'none_for_you'
  host: CompanyWorkTeammateHost | null
  /** The caller's own member reference, so their lines read as "You". */
  viewerRef: string | null
}

export type CompanyWorkThreadState = 'needs_you' | 'running' | 'failed' | 'idle' | 'completed' | 'stopped'

export interface CompanyWorkThreadRow {
  id: string
  title: string
  project: string
  branch: string | null
  state: CompanyWorkThreadState
  steps: number
  elapsedMs: number
  updatedAt: string
  diff: { files: number; additions: number; deletions: number } | null
  pendingCount: number
}

export interface CompanyWorkActor {
  /** `null` once the member was erased: render Former member, never a guess. */
  ref: string | null
  role: CompanyWorkRole
}

export type CompanyWorkResolver = CompanyWorkActor | { via: 'host_local' } | 'unknown' | null

export interface CompanyWorkRequestEvidence {
  command?: string
  cwd?: string
  details?: string
}

export type CompanyWorkThreadItem =
  | { id: string; at: string; type: 'message'; role: 'owner' | 'assistant'; text: string }
  | { id: string; at: string; type: 'message'; role: 'member'; actor: CompanyWorkActor; text: string }
  | { id: string; at: string; type: 'queued_reply'; state: 'queued' | 'withdrawn'; actor: CompanyWorkActor; text: string; position?: number }
  | {
      id: string
      at: string
      type: 'work'
      kind: 'command' | 'file_change' | 'file_read' | 'search' | 'tool' | 'plan' | 'subagent' | 'other'
      status: 'running' | 'done' | 'failed'
      ordinal?: number
    }
  | {
      id: string
      at: string
      type: 'request'
      kind: 'approval' | 'question'
      status: 'pending' | 'resolved' | 'expired' | 'cancelled'
      decision: 'allow_once' | 'deny' | 'other' | null
      resolver: CompanyWorkResolver
      delivery: 'pending' | 'delivered' | 'failed' | 'unknown' | null
      remote: { allow: false; deny: boolean; answer: false; reason: 'review_on_host' | 'not_granted' | null } | null
      evidence?: CompanyWorkRequestEvidence
    }

export type CompanyWorkRequestItem = Extract<CompanyWorkThreadItem, { type: 'request' }>

export interface CompanyWorkThreadDetail {
  row: CompanyWorkThreadRow
  activeRunId: string | null
  items: readonly CompanyWorkThreadItem[]
  /** More history exists before `items` (the Door returned an `older` page). */
  partial: boolean
  /** Turns with a diff the viewer may open, newest last. */
  diffTurns: readonly number[]
}

export interface CompanyWorkDiff {
  byteLength: number
  files: ReadonlyArray<{ path: string; additions: number; deletions: number }>
  diffText: string
}

export type CompanyWorkReplyResult =
  | { state: 'started' }
  | { state: 'queued'; position: number }
  | { state: 'unknown' }

export type CompanyWorkDenyResult = { delivery: 'pending' | 'delivered' | 'failed' | 'unknown' }

export type CompanyWorkStopResult = { stopped: boolean }

/** Every refusal a teammate call can end with, from the Door, Platform or this device. */
export type CompanyWorkTeammateErrorCode =
  | 'capability_off'
  | 'host_unknown'
  | 'not_member'
  | 'no_project'
  | 'authority_denied'
  | 'authority_changed'
  | 'authority_unavailable'
  | 'device_not_registered'
  | 'contract_unsupported'
  | 'offline'
  | 'host_unavailable'
  | 'unavailable'
  | 'not_available'
  | 'visibility_unavailable'
  | 'view_changed'
  | 'cursor_stale'
  | 'queue_full'
  | 'rate_limited'
  | 'funding_unavailable'
  | 'daily_limit'
  | 'payer_stopped'
  | 'run_changed'
  | 'already_resolved'
  | 'diff_forbidden'
  | 'body_too_large'
  | 'session_expired'
  | 'conflict'

export interface CompanyWorkTeammateIpcRoster {
  /** `null` while member names could not be read: render Unknown member, never Former member. */
  names: Readonly<Record<string, string>> | null
}

export type CompanyWorkTeammateResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: CompanyWorkTeammateErrorCode }

/**
 * v1 Teammate preload bridge (`window.atumMatrix.companyWork.teammate`).
 * G-ACP HOLD: strictly exposes read, Reply, Deny, and Stop ONLY (never AllowOnce or Answer).
 */
export interface MatrixCompanyWorkTeammateBridge {
  summary(companyId: string): Promise<CompanyWorkTeammateResult<CompanyWorkTeammateSummary>>
  roster(companyId: string): Promise<CompanyWorkTeammateResult<CompanyWorkTeammateIpcRoster>>
  threads(companyId: string): Promise<CompanyWorkTeammateResult<readonly CompanyWorkThreadRow[]>>
  thread(companyId: string, threadId: string, cursor?: string): Promise<CompanyWorkTeammateResult<CompanyWorkThreadDetail>>
  diff(companyId: string, threadId: string, turn: number): Promise<CompanyWorkTeammateResult<CompanyWorkDiff>>
  reply(
    companyId: string,
    threadId: string,
    text: string,
    clientRequestId: string
  ): Promise<CompanyWorkTeammateResult<CompanyWorkReplyResult>>
  deny(
    companyId: string,
    threadId: string,
    requestId: string,
    clientRequestId: string
  ): Promise<CompanyWorkTeammateResult<CompanyWorkDenyResult>>
  stop(
    companyId: string,
    threadId: string,
    runId: string,
    clientRequestId: string
  ): Promise<CompanyWorkTeammateResult<CompanyWorkStopResult>>
}

export type MatrixCompanyWorkHostRequest =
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

export type MatrixCompanyWorkDesignationTargetRequest = {
  kind: 'designationTarget'
  companyId: string
  companyProjectId: string
}

export type MatrixCompanyWorkTeammateRequest =
  | { kind: 'teammateSummary'; companyId: string }
  | { kind: 'teammateRoster'; companyId: string }
  | { kind: 'teammateThreads'; companyId: string }
  | { kind: 'teammateThread'; companyId: string; threadId: string; cursor?: string }
  | { kind: 'teammateDiff'; companyId: string; threadId: string; turn: number }
  | { kind: 'teammateReply'; companyId: string; threadId: string; text: string; clientRequestId: string }
  | { kind: 'teammateDeny'; companyId: string; threadId: string; requestId: string; clientRequestId: string }
  | { kind: 'teammateStop'; companyId: string; threadId: string; runId: string; clientRequestId: string }

export type MatrixCompanyWorkRequest =
  | MatrixCompanyWorkHostRequest
  | MatrixCompanyWorkDesignationTargetRequest
  | MatrixCompanyWorkTeammateRequest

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
  /** Teammate read / Reply / Deny / Stop bridge (v1 G-ACP HOLD; rollout default OFF). */
  teammate?: MatrixCompanyWorkTeammateBridge
  /** Resolve this Mac's eligible Work project + digests for designation/resume (rollout default OFF). */
  designationTarget?(companyId: string, companyProjectId: string): Promise<CompanyWorkDesignationTarget | null>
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
const DESIGNATION_TARGET_KEYS = new Set(['kind', 'companyId', 'companyProjectId'])
const TEAMMATE_COMPANY_KEYS = new Set(['kind', 'companyId'])
const TEAMMATE_THREAD_KEYS = new Set(['kind', 'companyId', 'threadId', 'cursor'])
const TEAMMATE_DIFF_KEYS = new Set(['kind', 'companyId', 'threadId', 'turn'])
const TEAMMATE_REPLY_KEYS = new Set(['kind', 'companyId', 'threadId', 'text', 'clientRequestId'])
const TEAMMATE_DENY_KEYS = new Set(['kind', 'companyId', 'threadId', 'requestId', 'clientRequestId'])
const TEAMMATE_STOP_KEYS = new Set(['kind', 'companyId', 'threadId', 'runId', 'clientRequestId'])
const RESERVED_G_ACP_IPC_KINDS = new Set([
  'allowOnce',
  'allow_once',
  'AllowOnce',
  'teammateAllowOnce',
  'answer',
  'Answer',
  'teammateAnswer',
  'teammateQuestionAnswer'
])
const MAX_IPC_REPLY_CHARS = 65_536

/**
 * Detect any IPC payload attempting reserved Binding Gate G-ACP kinds (`AllowOnce`, `Answer`)
 * so main process can explicitly fail closed with `403 kind_not_enabled`.
 */
export function isReservedCompanyWorkIpcAttempt(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false
  }

  const row = value as Record<string, unknown>

  for (const field of ['kind', 'actionKind', 'decision', 'purpose'] as const) {
    const raw = row[field]

    if (typeof raw === 'string' && RESERVED_G_ACP_IPC_KINDS.has(raw)) {
      return true
    }
  }

  return false
}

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

    case 'designationTarget': {
      if (keys.length !== DESIGNATION_TARGET_KEYS.size || !keys.every(k => DESIGNATION_TARGET_KEYS.has(k))) {
        return null
      }

      if (!isCompanyWorkUuid(row.companyId) || !isCompanyWorkUuid(row.companyProjectId)) {
        return null
      }

      return {
        kind: 'designationTarget',
        companyId: row.companyId,
        companyProjectId: row.companyProjectId
      }
    }

    case 'teammateSummary':
    case 'teammateRoster':
    case 'teammateThreads': {
      if (keys.length !== TEAMMATE_COMPANY_KEYS.size || !keys.every(k => TEAMMATE_COMPANY_KEYS.has(k))) {
        return null
      }

      if (!isCompanyWorkUuid(row.companyId)) {
        return null
      }

      return {
        kind: row.kind,
        companyId: row.companyId
      }
    }

    case 'teammateThread': {
      if (!keys.every(k => TEAMMATE_THREAD_KEYS.has(k)) || !keys.includes('companyId') || !keys.includes('threadId')) {
        return null
      }

      if (
        !isCompanyWorkUuid(row.companyId) ||
        typeof row.threadId !== 'string' ||
        !COMPANY_WORK_OPAQUE_ID_RE.test(row.threadId)
      ) {
        return null
      }

      if (row.cursor !== undefined) {
        if (typeof row.cursor !== 'string' || !COMPANY_WORK_CURSOR_TOKEN_RE.test(row.cursor)) {
          return null
        }

        return {
          kind: 'teammateThread',
          companyId: row.companyId,
          threadId: row.threadId,
          cursor: row.cursor
        }
      }

      return {
        kind: 'teammateThread',
        companyId: row.companyId,
        threadId: row.threadId
      }
    }

    case 'teammateDiff': {
      if (keys.length !== TEAMMATE_DIFF_KEYS.size || !keys.every(k => TEAMMATE_DIFF_KEYS.has(k))) {
        return null
      }

      if (
        !isCompanyWorkUuid(row.companyId) ||
        typeof row.threadId !== 'string' ||
        !COMPANY_WORK_OPAQUE_ID_RE.test(row.threadId) ||
        typeof row.turn !== 'number' ||
        !Number.isSafeInteger(row.turn) ||
        row.turn < 1
      ) {
        return null
      }

      return {
        kind: 'teammateDiff',
        companyId: row.companyId,
        threadId: row.threadId,
        turn: row.turn
      }
    }

    case 'teammateReply': {
      if (keys.length !== TEAMMATE_REPLY_KEYS.size || !keys.every(k => TEAMMATE_REPLY_KEYS.has(k))) {
        return null
      }

      if (
        !isCompanyWorkUuid(row.companyId) ||
        typeof row.threadId !== 'string' ||
        !COMPANY_WORK_OPAQUE_ID_RE.test(row.threadId) ||
        typeof row.text !== 'string' ||
        row.text.length === 0 ||
        row.text.length > MAX_IPC_REPLY_CHARS ||
        !isCompanyWorkUuid(row.clientRequestId)
      ) {
        return null
      }

      return {
        kind: 'teammateReply',
        companyId: row.companyId,
        threadId: row.threadId,
        text: row.text,
        clientRequestId: row.clientRequestId
      }
    }

    case 'teammateDeny': {
      if (keys.length !== TEAMMATE_DENY_KEYS.size || !keys.every(k => TEAMMATE_DENY_KEYS.has(k))) {
        return null
      }

      if (
        !isCompanyWorkUuid(row.companyId) ||
        typeof row.threadId !== 'string' ||
        !COMPANY_WORK_OPAQUE_ID_RE.test(row.threadId) ||
        typeof row.requestId !== 'string' ||
        !COMPANY_WORK_OPAQUE_ID_RE.test(row.requestId) ||
        !isCompanyWorkUuid(row.clientRequestId)
      ) {
        return null
      }

      return {
        kind: 'teammateDeny',
        companyId: row.companyId,
        threadId: row.threadId,
        requestId: row.requestId,
        clientRequestId: row.clientRequestId
      }
    }

    case 'teammateStop': {
      if (keys.length !== TEAMMATE_STOP_KEYS.size || !keys.every(k => TEAMMATE_STOP_KEYS.has(k))) {
        return null
      }

      if (
        !isCompanyWorkUuid(row.companyId) ||
        typeof row.threadId !== 'string' ||
        !COMPANY_WORK_OPAQUE_ID_RE.test(row.threadId) ||
        typeof row.runId !== 'string' ||
        !COMPANY_WORK_OPAQUE_ID_RE.test(row.runId) ||
        !isCompanyWorkUuid(row.clientRequestId)
      ) {
        return null
      }

      return {
        kind: 'teammateStop',
        companyId: row.companyId,
        threadId: row.threadId,
        runId: row.runId,
        clientRequestId: row.clientRequestId
      }
    }

    default:
      return null
  }
}
