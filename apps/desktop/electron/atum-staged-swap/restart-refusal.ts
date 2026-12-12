import { startupFailureCause, startupFailureCode } from './first-launch'

/**
 * Where an update restart was refused before the app quit:
 * - `admit`: before quitting (main.ts `admit`): a sign-in or security step, a browser download, the stage itself;
 * - `document`: the open documents could not be checkpointed;
 * - `local_work`: an open terminal or the agent browser holds the restart;
 * - `work`: Work's own preparation (`MatrixWork.prepareUpdate`: pin identity, binary integrity, terminal, owner);
 * - `recheck`: the owner changed, or a sign-in or download started, while preparing.
 */
export type RestartPreparePhase = 'admit' | 'document' | 'local_work' | 'work' | 'recheck'

/** Coded refusals main.ts raises itself; Work raises its own `work_*` codes. */
export const RESTART_REFUSAL = {
  terminalOpen: 'update_restart_terminal_open',
  browserBusy: 'update_restart_browser_busy',
  browserDownload: 'update_restart_browser_download',
  accountBusy: 'update_restart_account_busy',
  documentUnsaved: 'update_restart_document_unsaved',
  ownerChanged: 'update_restart_owner_changed',
  unavailable: 'update_restart_unavailable'
} as const

/** The code a refused restart reports to main.log and the window. A document checkpoint fails with its own error. */
export function restartRefusalCode(phase: RestartPreparePhase, error: unknown): string {
  const code = startupFailureCode(error)

  return phase === 'document' && code === 'unexpected_error' ? RESTART_REFUSAL.documentUnsaved : code
}

/**
 * The main.log line for a refused restart: the phase, the code (with Work's underlying cause when it has one) and the
 * error's class, so every cause reads apart. Never the error's message, a path, an account or a Work identifier.
 */
export function restartRefusalLine(phase: RestartPreparePhase, error: unknown): string {
  const code = restartRefusalCode(phase, error)
  const cause = code === startupFailureCode(error) ? startupFailureCause(error) : code
  const name = (error as { name?: unknown } | null)?.name
  const kind = typeof name === 'string' && /^[A-Za-z][A-Za-z0-9]{0,63}$/u.test(name) ? name : typeof error

  return `[updates] restart refused phase=${phase} cause=${cause} class=${kind}`
}

/**
 * What main knows when a restart is asked for. Only an account write in flight refuses it; everything else here is
 * listed so the decision is explicit (docs/restart-refusal-honest-1212.md):
 * - `agents`: a running turn is drained for up to 15 s at quit, then checkpointed (runtime-drain.ts); a waiting turn is
 *   durable and resumes after the restart (local-turn.ts `recover`); a run on another Mac is not in this process at all;
 * - `verification`: a device verification waits on another device for as long as the person likes; it can be redone.
 */
export interface UpdateRestartGateState {
  /** Sign-in, sign-out, profile selection, account lifecycle, recovery-key, device-isolation or domain writes. */
  accountWrite: boolean
  browserDownloads: boolean
  agents: readonly { invocation?: unknown; operation?: boolean; executionPending?: boolean }[]
  verification?: string
}

/** The one narrow, short-lived refusal before quitting for an update, or null to go ahead. Never a run. */
export function updateRestartGate(state: UpdateRestartGateState): string | null {
  if (state.accountWrite) {return RESTART_REFUSAL.accountBusy}

  if (state.browserDownloads) {return RESTART_REFUSAL.browserDownload}

  return null
}
