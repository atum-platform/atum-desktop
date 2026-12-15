import type {
  CompanyWorkTeammateResult,
  MatrixCompanyWorkBridge,
  MatrixCompanyWorkTeammateBridge
} from '../../../shared/company-work/ipc'

import type { CompanyWorkDesignationTargetResolver } from './host-panel'
import {
  CompanyWorkTeammateError,
  type CompanyWorkTeammateSource
} from './teammate'

/**
 * Renderer adapter wrapping Electron preload `window.atumMatrix.companyWork.teammate` ->
 * `CompanyWorkTeammateSource` and `window.atumMatrix.companyWork.designationTarget` ->
 * `CompanyWorkDesignationTargetResolver`.
 *
 * Unwraps IPC `{ ok: true, value } | { ok: false, code }` envelopes into `CompanyWorkTeammateError`
 * so `teammateErrorCode(err)` behaves identically in production and unit tests.
 *
 * v1 (G-ACP HOLD): exposes read, Reply, Deny, and Stop ONLY — never AllowOnce or Answer.
 */

function unwrapResult<T>(result: CompanyWorkTeammateResult<T> | null | undefined): T {
  if (!result || typeof result !== 'object') {
    throw new CompanyWorkTeammateError('unavailable')
  }

  if (result.ok) {
    return result.value
  }

  throw new CompanyWorkTeammateError(result.code)
}

async function invokeTeammate<T>(call: () => Promise<CompanyWorkTeammateResult<T>>): Promise<T> {
  let result: CompanyWorkTeammateResult<T>

  try {
    result = await call()
  } catch (error) {
    if (error instanceof CompanyWorkTeammateError) {
      throw error
    }

    throw new CompanyWorkTeammateError('unavailable')
  }

  return unwrapResult(result)
}

export interface CompanyWorkTeammateSourceOptions {
  /** Fallback viewer member reference when the main-process summary omits it. */
  viewerRef?: string | null
  /** Deterministic request ID generator override for tests (defaults to `crypto.randomUUID()`). */
  generateRequestId?: () => string
}

export function createCompanyWorkTeammateSource(
  bridge: MatrixCompanyWorkTeammateBridge,
  companyId: string,
  options: CompanyWorkTeammateSourceOptions = {}
): CompanyWorkTeammateSource {
  const nextRequestId = options.generateRequestId ?? (() => globalThis.crypto.randomUUID())
  const pending = new Map<string, string>()

  // A lost response may already have committed. Reuse the logical action ID
  // on retry, but let an intentional repeat after a receipt start a new action.
  async function mutate<T>(key: string, call: (id: string) => Promise<CompanyWorkTeammateResult<T>>): Promise<T> {
    const id = pending.get(key) ?? nextRequestId()
    pending.set(key, id)
    try {
      const value = await invokeTeammate(() => call(id))
      pending.delete(key)
      return value
    } catch (error) {
      if (error instanceof CompanyWorkTeammateError && !['offline', 'unavailable', 'authority_unavailable'].includes(error.code)) {
        pending.delete(key)
      }
      throw error
    }
  }

  return {
    async summary() {
      const value = await invokeTeammate(() => bridge.summary(companyId))

      if (value.viewerRef || !options.viewerRef) {
        return value
      }

      return { ...value, viewerRef: options.viewerRef }
    },

    async roster() {
      try {
        const result = await bridge.roster(companyId)

        if (!result || !result.ok || !result.value.names) {
          return { names: null }
        }

        return { names: new Map(Object.entries(result.value.names)) }
      } catch {
        // Keep names unknown (`Unknown member`), never conflate with departure (`Former member`).
        return { names: null }
      }
    },

    threads() {
      return invokeTeammate(() => bridge.threads(companyId))
    },

    thread(threadId: string, cursor?: string) {
      return invokeTeammate(() => bridge.thread(companyId, threadId, cursor))
    },

    diff(threadId: string, ordinal: number) {
      return invokeTeammate(() => bridge.diff(companyId, threadId, ordinal))
    },

    reply(threadId: string, text: string) {
      return mutate(JSON.stringify(['reply', threadId, text]), id => bridge.reply(companyId, threadId, text, id))
    },

    stop(threadId: string, runId: string) {
      return mutate(JSON.stringify(['stop', threadId, runId]), id => bridge.stop(companyId, threadId, runId, id))
    },

    deny(threadId: string, requestId: string) {
      return mutate(JSON.stringify(['deny', threadId, requestId]), id => bridge.deny(companyId, threadId, requestId, id))
    }
  }
}

export function createCompanyWorkDesignationTargetResolver(
  bridge: Pick<MatrixCompanyWorkBridge, 'designationTarget'> | undefined,
  companyId: string
): CompanyWorkDesignationTargetResolver | undefined {
  const resolveTarget = bridge?.designationTarget

  if (!resolveTarget) {
    return undefined
  }

  return async (companyProjectId: string) => {
    try {
      return await resolveTarget(companyId, companyProjectId)
    } catch {
      return null
    }
  }
}
