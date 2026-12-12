import type { MatrixRestartOpenWork } from '../../shared/matrix-desktop-services'

import { startupFailureCause, startupFailureCode } from './first-launch'

/**
 * Where an update restart was refused or warned before the app quit:
 * - `admit`: before quitting (main.ts `admit`): a sign-in or security step past its bounded wait, the stage itself;
 * - `document`: checkpointing the open documents;
 * - `local_work`: open work a restart closes (terminals, downloads, the agent browser, an unsaved document): a warning;
 * - `work`: Work's own preparation (`MatrixWork.prepareUpdate`: pin identity, binary integrity, terminal, owner);
 * - `recheck`: the owner changed, or a sign-in started, while preparing.
 */
export type RestartPreparePhase = 'admit' | 'document' | 'local_work' | 'work' | 'recheck'

/** Coded refusals main.ts raises itself; Work raises its own `work_*` codes. */
export const RESTART_REFUSAL = {
  accountBusy: 'update_restart_account_busy',
  ownerChanged: 'update_restart_owner_changed',
  unavailable: 'update_restart_unavailable',
  /** Open work a restart closes (`RestartOpenWorkError`): a warning with Restart anyway, never a refusal. */
  openWork: 'update_restart_open_work'
} as const

/** The code a refused restart reports to the window (copy.ts `restartRefusal`): a plain code, never a message. */
export function restartRefusalCode(error: unknown): string {
  return startupFailureCode(error)
}

/**
 * The main.log line for a refused restart: the phase, the code (with Work's underlying cause when it has one) and the
 * error's class, so every cause reads apart. Never the error's message, a path, an account or a Work identifier.
 */
export function restartRefusalLine(phase: RestartPreparePhase, error: unknown): string {
  const cause = startupFailureCause(error)
  const name = (error as { name?: unknown } | null)?.name
  const kind = typeof name === 'string' && /^[A-Za-z][A-Za-z0-9]{0,63}$/u.test(name) ? name : typeof error

  return `[updates] restart refused phase=${phase} cause=${cause} class=${kind}`
}

/**
 * What main knows when a restart is asked for. Only an account write in flight holds it, and only for a bounded wait
 * (`waitForAccountWrite`); everything else here is listed so the decision is explicit (docs/restart-refusal-honest-1212.md):
 * - `agents`: a running turn is drained for up to 15 s at quit, then checkpointed (runtime-drain.ts); a waiting turn is
 *   durable and resumes after the restart (local-turn.ts `recover`); a run on another Mac is not in this process at all;
 * - `verification`: a device verification waits on another device for as long as the person likes; it can be redone.
 * Browser downloads, terminals and unsaved input are warnings the person can override (`prepareUpdateRestart`).
 */
export interface UpdateRestartGateState {
  /** Sign-in, sign-out, profile selection, account lifecycle, recovery-key, device-isolation or domain writes. */
  accountWrite: boolean
  agents: readonly { invocation?: unknown; operation?: boolean; executionPending?: boolean }[]
  verification?: string
}

/** The one narrow, short-lived hold before quitting for an update, or null to go ahead. Never a run. */
export function updateRestartGate(state: UpdateRestartGateState): string | null {
  return state.accountWrite ? RESTART_REFUSAL.accountBusy : null
}

/**
 * How long Restart waits for an account write in flight before it says so (owner ruling 2026-12-12: "Finishing
 * sign-in…", then restart on its own). Sign-in, recovery-key and device-isolation writes are network round trips that
 * finish in a second or two; past 5 s the window names the cause and offers Restart anyway or Later.
 */
export const UPDATE_RESTART_ACCOUNT_WAIT_MS = 5_000
const ACCOUNT_POLL_MS = 100

/** Wait, up to the bound, for an account write to clear. Returns the gate's answer at the end: null to go ahead. */
export async function waitForAccountWrite(
  gate: () => string | null,
  options: { boundMs?: number; pollMs?: number; now?: () => number; sleep?: (ms: number) => Promise<void> } = {}
): Promise<string | null> {
  const now = options.now ?? Date.now
  const sleep = options.sleep ?? (ms => new Promise<void>(resolve => {setTimeout(resolve, ms).unref?.()}))
  const deadline = now() + (options.boundMs ?? UPDATE_RESTART_ACCOUNT_WAIT_MS)
  let refusal = gate()

  while (refusal === RESTART_REFUSAL.accountBusy && now() < deadline) {
    await sleep(options.pollMs ?? ACCOUNT_POLL_MS)
    refusal = gate()
  }

  return refusal
}

/** Open work a restart would close, by kind (copy: shared/restart-warnings-copy.ts). */
export type RestartOpenWork = MatrixRestartOpenWork

/** Work's refusal for a terminal attached to it (main-work.ts `prepareUpdate`): a warning like Atum's own terminals. */
export const WORK_TERMINAL_ACTIVE = 'work_update_terminal_active'

/** Restart found open work and asked first. `detail` names it for main.log (`terminal_1_download_2`). */
export class RestartOpenWorkError extends Error {
  readonly detail: string

  constructor(readonly open: readonly RestartOpenWork[]) {
    super(RESTART_REFUSAL.openWork)
    this.name = 'RestartOpenWorkError'
    this.detail = open.map(each => `${each.kind}_${each.count}`).join('_').slice(0, 64)
  }
}

/** The pieces of a restart-to-update's preparation main owns (main.ts `pendingUpdateSwap.prepare`). */
export interface RestartPreflight<T> {
  /** Checkpoint the open documents; throws when one couldn't be saved. */
  saveDocuments: () => Promise<void>
  /** Terminals open in Atum. */
  terminals: () => number
  /** Downloads running in the agent browser. */
  downloads: () => number
  /** False while the agent browser has a page loading or unsaved input (consumer-browser `canRestartForUpdate`). */
  browserIdle: () => Promise<boolean>
  /** Work's preparation. With `allowTerminal` it goes ahead over an attached terminal; its other refusals stand. */
  prepareWork: (allowTerminal: boolean) => Promise<T>
}

/**
 * Prepare an update restart. Open work (an unsaved document, a terminal in Atum or Work, a download, the agent browser
 * busy) is a warning, never a refusal (owner ruling 2026-12-12, "T3 never blocks Restart"): without `anyway` every
 * item is collected and thrown together as `RestartOpenWorkError`, so the window names all of it and offers Restart
 * anyway; with `anyway` it goes ahead. Work's own refusals (pin pair, owner, starting) still refuse, and win over the
 * warnings because Restart anyway could not get past them.
 */
export async function prepareUpdateRestart<T>(
  preflight: RestartPreflight<T>,
  anyway: boolean,
  phase: (next: RestartPreparePhase) => void
): Promise<T> {
  const open: RestartOpenWork[] = []

  phase('document')

  try {
    await preflight.saveDocuments()
  } catch {
    // Restart anyway goes ahead; whatever the checkpoint could not save is lost, as the warning said.
    if (!anyway) {open.push({ kind: 'document', count: 1 })}
  }

  phase('local_work')

  if (!anyway) {
    const terminals = preflight.terminals()
    const downloads = preflight.downloads()

    if (terminals > 0) {open.push({ kind: 'terminal', count: terminals })}

    if (downloads > 0) {
      open.push({ kind: 'download', count: downloads })
    } else if (!await preflight.browserIdle()) {
      open.push({ kind: 'browser', count: 1 })
    }
  }

  phase('work')
  let prepared: T | undefined

  try {
    prepared = await preflight.prepareWork(anyway)
  } catch (error) {
    if (anyway || startupFailureCode(error) !== WORK_TERMINAL_ACTIVE) {throw error}

    open.push({ kind: 'work_terminal', count: 1 })
  }

  if (open.length > 0) {
    phase('local_work')

    throw new RestartOpenWorkError(open)
  }

  return prepared as T
}
