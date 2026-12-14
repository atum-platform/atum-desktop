import type {
  CompanyWorkActor,
  CompanyWorkDenyResult,
  CompanyWorkDiff,
  CompanyWorkHostCardState,
  CompanyWorkReplyResult,
  CompanyWorkRequestEvidence,
  CompanyWorkRequestItem,
  CompanyWorkResolver,
  CompanyWorkStopResult,
  CompanyWorkTeammateErrorCode,
  CompanyWorkTeammateHost,
  CompanyWorkTeammateSummary,
  CompanyWorkThreadDetail,
  CompanyWorkThreadItem,
  CompanyWorkThreadRow,
  CompanyWorkThreadState
} from '../../../shared/company-work/ipc'

export type {
  CompanyWorkActor,
  CompanyWorkDenyResult,
  CompanyWorkDiff,
  CompanyWorkHostCardState,
  CompanyWorkReplyResult,
  CompanyWorkRequestEvidence,
  CompanyWorkRequestItem,
  CompanyWorkResolver,
  CompanyWorkStopResult,
  CompanyWorkTeammateErrorCode,
  CompanyWorkTeammateHost,
  CompanyWorkTeammateSummary,
  CompanyWorkThreadDetail,
  CompanyWorkThreadItem,
  CompanyWorkThreadRow,
  CompanyWorkThreadState
}

/**
 * The teammate side of Team Space › Work (`atum.company-work/1` read, `Reply`, `Stop`, `Deny`), as the pane
 * draws it. The shapes mirror the frozen Door and Platform summary wire (`CompanyWorkSummaryResponseSchema`,
 * `CompanyWorkThreadDetailResponseSchema`, `CompanyWorkDiffResponseSchema`, `CompanyWorkDoor*ResponseSchema`).
 *
 * v1 (G-ACP HOLD): there is no `allowOnce` or `answer` method here by design.
 */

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
  thread(threadId: string, cursor?: string): Promise<CompanyWorkThreadDetail>
  diff(threadId: string, ordinal: number): Promise<CompanyWorkDiff>
  reply(threadId: string, text: string): Promise<CompanyWorkReplyResult>
  stop(threadId: string, runId: string): Promise<CompanyWorkStopResult>
  deny(threadId: string, requestId: string): Promise<CompanyWorkDenyResult>
  /** Live updates for the open thread; returns an unsubscribe. */
  subscribe?(threadId: string, listener: () => void): () => void
}
