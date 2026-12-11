import { startupFailureCode } from './first-launch'

/**
 * Where an update restart was refused before the app quit (main.ts quit `prepare`):
 * - `document`: the open documents could not be checkpointed;
 * - `local_work`: an open terminal or browser work holds the restart;
 * - `work`: Work's own preparation (`MatrixWork.prepareUpdate`: pin identity, binary integrity, terminal, owner);
 * - `recheck`: the owner changed or local work started while preparing.
 */
export type RestartPreparePhase = 'document' | 'local_work' | 'work' | 'recheck'

/** Coded refusals main.ts raises itself; Work raises its own `work_*` codes. */
export const RESTART_REFUSAL = {
  terminalOpen: 'update_restart_terminal_open',
  browserBusy: 'update_restart_browser_busy',
  ownerChanged: 'update_restart_owner_changed',
  localWorkStarted: 'update_restart_local_work_started'
} as const

/**
 * The main.log line for a refused restart. The UI keeps its single "finish current work" copy; this line is what tells
 * the causes apart. Only the phase and a plain code are written (`startupFailureCode`): never a message, path, account
 * or Work identifier.
 */
export function restartRefusalLine(phase: RestartPreparePhase, error: unknown): string {
  return `[updates] restart refused phase=${phase} cause=${startupFailureCode(error)}`
}
