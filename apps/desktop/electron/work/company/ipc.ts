import {
  type CompanyWorkDesignationTarget,
  isReservedCompanyWorkIpcAttempt,
  type MatrixCompanyWorkHostRequest,
  type MatrixCompanyWorkRequest,
  parseMatrixCompanyWorkRequest
} from '../../../shared/company-work/ipc'

import type { CompanyWorkTeammateClient } from './teammate-client'

/**
 * Main-process IPC dispatcher for `MATRIX_COMPANY_WORK_IPC.request`.
 *
 * Routes:
 * - Host requests (`hostStatus`, `designateHost`, `resumeHost`, `sealHost`, `syncHost`,
 *   `cleanupStatus`, `executeCleanup`, `*PersonalFloor`) -> `handleHostRequest`.
 * - Designation target resolution (`designationTarget`) -> `resolveDesignationTarget`.
 * - Teammate requests (`teammateSummary`, `teammateRoster`, `teammateThreads`, `teammateThread`,
 *   `teammateDiff`, `teammateReply`, `teammateDeny`, `teammateStop`) -> `teammateClient`.
 *
 * Strictly enforces Binding Gate G-ACP HOLD: any attempt to invoke `AllowOnce` or `Answer`
 * fails closed with `403 kind_not_enabled`.
 */

export interface CompanyWorkIpcDispatcherDeps {
  handleHostRequest(request: MatrixCompanyWorkHostRequest): Promise<unknown>
  teammateClient: Pick<
    CompanyWorkTeammateClient,
    'summary' | 'roster' | 'threads' | 'thread' | 'diff' | 'reply' | 'deny' | 'stop'
  >
  resolveDesignationTarget(
    companyId: string,
    companyProjectId: string
  ): Promise<CompanyWorkDesignationTarget | null>
}

export function createCompanyWorkIpcDispatcher(
  deps: CompanyWorkIpcDispatcherDeps
): (rawValue: unknown) => Promise<unknown> {
  return async (rawValue: unknown): Promise<unknown> => {
    if (isReservedCompanyWorkIpcAttempt(rawValue)) {
      throw Object.assign(new Error('kind_not_enabled'), {
        status: 403,
        code: 'kind_not_enabled'
      })
    }

    const request = parseMatrixCompanyWorkRequest(rawValue)

    if (!request) {
      throw new Error('matrix_company_work_request_invalid')
    }

    return dispatchParsedCompanyWorkRequest(deps, request)
  }
}

async function dispatchParsedCompanyWorkRequest(
  deps: CompanyWorkIpcDispatcherDeps,
  request: MatrixCompanyWorkRequest
): Promise<unknown> {
  switch (request.kind) {
    case 'designationTarget':
      return deps.resolveDesignationTarget(request.companyId, request.companyProjectId)

    case 'teammateSummary':
      return deps.teammateClient.summary(request.companyId)

    case 'teammateRoster':
      return deps.teammateClient.roster(request.companyId)

    case 'teammateThreads':
      return deps.teammateClient.threads(request.companyId)

    case 'teammateThread':
      return deps.teammateClient.thread(request.companyId, request.threadId, request.cursor)

    case 'teammateDiff':
      return deps.teammateClient.diff(request.companyId, request.threadId, request.turn)

    case 'teammateReply':
      return deps.teammateClient.reply(
        request.companyId,
        request.threadId,
        request.text,
        request.clientRequestId
      )

    case 'teammateDeny':
      return deps.teammateClient.deny(
        request.companyId,
        request.threadId,
        request.requestId,
        request.clientRequestId
      )

    case 'teammateStop':
      return deps.teammateClient.stop(
        request.companyId,
        request.threadId,
        request.runId,
        request.clientRequestId
      )

    default:
      return deps.handleHostRequest(request)
  }
}
