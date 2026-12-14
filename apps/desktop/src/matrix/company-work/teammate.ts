import type { CompanyWorkAuthority, CompanyWorkRole } from '../../../shared/company-work/protocol'

/**
 * The teammate side of Team Space › Work (`atum.company-work/1` read, `Reply`, `Stop`, `Deny`), as the pane
 * draws it. The shapes mirror the frozen Door and Platform summary wire (`CompanyWorkSummaryResponseSchema`,
 * `CompanyWorkThreadDetailResponseSchema`, `CompanyWorkDiffResponseSchema`, `CompanyWorkDoor*ResponseSchema`)
 * so a future bridge hands them over without reshaping.
 *
 * The D1-host bridge (`shared/company-work/ipc.ts`) carries only host-side operations on this Mac. Until a
 * teammate bridge (signed read assertion, Door reads and signed actions) lands, nothing supplies a
 * `CompanyWorkTeammateSource` in production and the pane draws no teammate surface at all: no dead tab,
 * no button that cannot work.
 *
 * v1 (G-ACP HOLD): there is no `allowOnce` or `answer` method here by design.
 */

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
  /** Already localized relative or short timestamp. */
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

export class CompanyWorkTeammateError extends Error {
  readonly code: CompanyWorkTeammateErrorCode

  constructor(code: CompanyWorkTeammateErrorCode) {
    super(code)
    this.code = code
    this.name = 'CompanyWorkTeammateError'
  }
}

export function teammateErrorCode(error: unknown): CompanyWorkTeammateErrorCode | null {
  return error instanceof CompanyWorkTeammateError ? error.code : null
}

export interface CompanyWorkRoster {
  /** `null` while member names could not be read: render Unknown member, never Former member. */
  names: ReadonlyMap<string, string> | null
}

export interface CompanyWorkTeammateSource {
  summary(): Promise<CompanyWorkTeammateSummary>
  roster(): Promise<CompanyWorkRoster>
  threads(): Promise<readonly CompanyWorkThreadRow[]>
  thread(threadId: string): Promise<CompanyWorkThreadDetail>
  diff(threadId: string, ordinal: number): Promise<CompanyWorkDiff>
  reply(threadId: string, text: string): Promise<CompanyWorkReplyResult>
  stop(threadId: string, runId: string): Promise<CompanyWorkStopResult>
  deny(threadId: string, requestId: string): Promise<CompanyWorkDenyResult>
  /** Live updates for the open thread; returns an unsubscribe. */
  subscribe?(threadId: string, listener: () => void): () => void
}
