import type { MatrixRestartOpenWork } from '../../shared/matrix-desktop-services'

import { startupFailureCause, startupFailureCode } from './first-launch'

/**
 * Where an update restart was refused or warned before the app quit:
 * - `admit`: before quitting (main.ts `admit`): a sign-in or security write that failed or outlasted its wait, the stage;
 * - `document`: checkpointing the open documents;
 * - `local_work`: open work a restart closes (terminals, downloads, the agent browser, an unsaved document): a warning;
 * - `work`: Work's own preparation (`MatrixWork.prepareUpdate`: pin identity, binary integrity, terminal, owner);
 * - `recheck`: the owner changed, or a sign-in or security write failed or outlasted its wait, while preparing.
 */
export type RestartPreparePhase = 'admit' | 'document' | 'local_work' | 'work' | 'recheck'

/** Coded refusals main.ts raises itself; Work raises its own `work_*` codes. */
export const RESTART_REFUSAL = {
  /** A sign-in or other account write still running at the attempt's deadline: Retry or Later, never Restart anyway. */
  accountBusy: 'update_restart_account_busy',
  /** A security write (recovery key, cross-signing, device isolation) in flight: Restart waits on it, never past it. */
  securityBusy: 'update_restart_security_busy',
  /** A security write still running at the 60 s ceiling: named, with Retry or Later; Atum does not restart. */
  securityTimeout: 'update_restart_security_timeout',
  /** A security write failed while Restart waited on it: named, with Retry or Later; Atum does not restart. */
  securityFailed: 'update_restart_security_failed',
  ownerChanged: 'update_restart_owner_changed',
  unavailable: 'update_restart_unavailable',
  /** Open work a restart closes (`RestartOpenWorkError`): a warning with Restart anyway, never a refusal. */
  openWork: 'update_restart_open_work',
  /** Later while Restart waited on a write: not a refusal, nothing to say. */
  cancelled: 'update_restart_cancelled',
  /**
   * The updater's own work before admission (a feed refresh, another update action, a newer download) took the attempt
   * past its one-minute ceiling, counted from the press (Sol R2 P1 #3): named, with Try again and Later. The same at
   * every later Atum check (the stage recheck, the final check before the quit; Sol R3 P1 #2), and for the updater's
   * own generic refusal after its wait when admission never ran (desktop-services.ts `request`).
   */
  expired: 'update_restart_expired'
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
 * What main knows when a restart is asked for. Only an account or security write in flight holds it, and Restart anyway
 * never gets past one (`waitForRestartWrites`); everything else here is listed so the decision is explicit
 * (docs/restart-refusal-honest-1212.md):
 * - `agents`: a running turn is drained for up to 15 s at quit, then checkpointed (runtime-drain.ts); a waiting turn is
 *   durable and resumes after the restart (local-turn.ts `recover`); a run on another Mac is not in this process at all;
 * - `verification`: a device verification waits on another device for as long as the person likes; it can be redone.
 * Browser downloads, terminals and unsaved input are warnings the person can override (`prepareUpdateRestart`).
 */
export interface UpdateRestartGateState {
  /** Sign-in, sign-out, profile selection, account lifecycle or domain writes. */
  accountWrite: boolean
  /**
   * Recovery-key, cross-signing, secret-storage, backup or device-isolation writes. A first Mac's recovery key is
   * published in several steps and kept locally only at the end (owner-recovery.ts), so quitting in between strands it.
   */
  securityWrite?: boolean
  agents: readonly { invocation?: unknown; operation?: boolean; executionPending?: boolean }[]
  verification?: string
}

/** The one narrow, short-lived hold before quitting for an update, or null to go ahead. Never a run. */
export function updateRestartGate(state: UpdateRestartGateState): string | null {
  return state.securityWrite ? RESTART_REFUSAL.securityBusy : state.accountWrite ? RESTART_REFUSAL.accountBusy : null
}

/**
 * The attempt's one monotonic deadline (Sol R1 P1 #3): every wait in one Restart, at admission and again at quit,
 * shares it. A sign-in or other account write is waited on until it; past it the window names the cause with Retry.
 */
export const UPDATE_RESTART_ACCOUNT_WAIT_MS = 5_000
/**
 * The one exception: a security write is never cut off by a restart (coordinator ruling 2026-12-12), so Restart waits
 * for it to finish, saying "Finishing security setup…", and then restarts by itself. It never hangs silently: past this
 * ceiling, or when the write fails, the window names it with Retry and Later, and Atum does not restart.
 */
export const UPDATE_RESTART_SECURITY_CEILING_MS = 60_000
const WRITE_POLL_MS = 100

/** What Restart reads, each poll, about the writes that hold it (main.ts `restartWrites`). */
export interface RestartWrites {
  /** `updateRestartGate`'s answer: `accountBusy`, `securityBusy` or null. */
  gate: string | null
  /** Security writes that failed so far this launch (main.ts `serializeSecurity`), or a recovery step that failed. */
  failures: number
}

/**
 * What a request is bound to, taken at the press (Sol R2 P1 #3), before the updater refreshes its feed or waits on
 * another update action: the account active then, and the security failures counted so far.
 */
export interface RestartBinding {
  /** True while the account active at the press is still the active one. */
  currentOwner: () => boolean
  /** Security writes that had failed at the press: one failing after that refuses the attempt. */
  failuresBefore: number
}

/**
 * One Restart, from the click to the quit. Built per request (desktop-services.ts `restart`), so its consent and its
 * Later never leak into another request, and bound at the press to the account then active (`binding`).
 */
export interface RestartAttempt {
  /**
   * Restart anyway: open work (documents, downloads, terminals, the agent browser) no longer holds it. Never a write.
   * Only a desktop request carries it: a Work-originated install is always false (Sol R2 P1 #4).
   */
  readonly anyway: boolean
  /** Monotonic time of the press (`performance.now()`): every bound in the attempt counts from here (refreshed once if self-healing re-downloads a vanished stage). */
  startedAt: number
  /** Who asked: the window, app menu or Settings (`desktop`, the default), or Work's handoff (`work`). */
  readonly origin?: 'desktop' | 'work'
  /** Taken at the press. Absent only for an install no request owns; main binds that one at admission. */
  readonly binding?: RestartBinding
  /** Later, while it waits on a write. Only the desktop request's own Later sets it. */
  cancelled: boolean
}

export interface RestartClock {
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  pollMs?: number
}

const monotonic = () => performance.now()

const pause = (ms: number) => new Promise<void>(resolve => {setTimeout(resolve, ms).unref?.()})

/**
 * Wait for the writes that hold this restart. Null to go ahead; otherwise the code to refuse with:
 * - `cancelled` after Later;
 * - `securityFailed` when a security write failed since `failuresBefore` (the attempt's start);
 * - `securityTimeout` when one still runs at `startedAt` + 60 s;
 * - `accountBusy` when an account write still runs at `startedAt` + 5 s.
 * Each sleep is capped by the time left, so the attempt never overruns its deadline.
 */
export async function waitForRestartWrites(
  attempt: RestartAttempt,
  writes: () => RestartWrites,
  failuresBefore: number,
  clock: RestartClock = {}
): Promise<string | null> {
  const now = clock.now ?? monotonic
  const sleep = clock.sleep ?? pause
  const poll = clock.pollMs ?? WRITE_POLL_MS

  for (;;) {
    if (attempt.cancelled) {return RESTART_REFUSAL.cancelled}

    const read = writes()

    if (read.failures > failuresBefore) {return RESTART_REFUSAL.securityFailed}

    if (read.gate === null) {return null}

    const security = read.gate === RESTART_REFUSAL.securityBusy
    const left = attempt.startedAt + (security ? UPDATE_RESTART_SECURITY_CEILING_MS : UPDATE_RESTART_ACCOUNT_WAIT_MS) - now()

    if (left <= 0) {return security ? RESTART_REFUSAL.securityTimeout : read.gate}

    await sleep(Math.min(poll, left))
  }
}

/**
 * An admitted update restart's binding (main.ts `admit`, `pendingUpdateSwap`): the request, and the account it started
 * on, taken at the press (Sol R2 P1 #3).
 */
export interface BoundRestart extends RestartBinding {
  attempt: RestartAttempt
}

/** True once the attempt has run past its one-minute ceiling, counted from the press. */
export function restartExpired(attempt: RestartAttempt, clock: RestartClock = {}): boolean {
  return (clock.now ?? monotonic)() - attempt.startedAt >= UPDATE_RESTART_SECURITY_CEILING_MS
}

/**
 * The owner, then one wait in the attempt, then the owner again: at admission, after the stage check and at quit, so an
 * account that changed while the updater or Restart waited refuses with the changed-account cause instead of being
 * silently adopted, and is never reported as the sign-in that changed it. Then the press-time ceiling (Sol R3 P1 #2):
 * past it the attempt ends as `expired`, whatever stage it reached, unless a write already gave a more specific cause.
 * Null to go ahead.
 */
export async function settleRestart(
  bound: BoundRestart,
  writes: () => RestartWrites,
  clock: RestartClock = {}
): Promise<string | null> {
  if (!bound.currentOwner()) {return RESTART_REFUSAL.ownerChanged}

  const waited = await waitForRestartWrites(bound.attempt, writes, bound.failuresBefore, clock)

  if (waited) {return waited}

  if (!bound.currentOwner()) {return RESTART_REFUSAL.ownerChanged}

  return restartExpired(bound.attempt, clock) ? RESTART_REFUSAL.expired : null
}

/**
 * Admission (main.ts `admit`), after whatever the updater did since the press. Past the one-minute ceiling counted from
 * the press, the attempt ends with its own cause instead of running past its stated bounds (Sol R2 P1 #3); otherwise as
 * `settleRestart`.
 */
export async function admitRestart(
  bound: BoundRestart,
  writes: () => RestartWrites,
  clock: RestartClock = {}
): Promise<string | null> {
  if (bound.attempt.cancelled) {return RESTART_REFUSAL.cancelled}

  if (restartExpired(bound.attempt, clock)) {return RESTART_REFUSAL.expired}

  return await settleRestart(bound, writes, clock)
}

/** Why the install is skipped after the drain: a security write, or the account the attempt was bound to. */
export type AfterDrainCause = 'security' | 'owner'

/**
 * The last check before the SDK stops, after the runtime drain (Sol R2 P1 #1): every security write again, within what
 * is left of the attempt's one-minute ceiling, and the account the attempt was bound to (Sol R3 P1 #3: a session
 * revocation during the drain invalidates it). Later can no longer stop a quit that has drained, so it is not read, and
 * the ceiling alone never skips the install here: the drain's own time is bounded, and skipping now only relaunches the
 * old build. Null to go ahead, or the cause: the install is skipped, the old build relaunches, and that launch names the
 * cause with Try again (t3-updates/service.ts `installFailureCause`). Only security writes: a sign-in was settled by the
 * final check before the drain, and it is not multi-step key material that a quit could strand.
 */
export async function securityAfterDrain(
  bound: BoundRestart,
  writes: () => RestartWrites,
  clock?: RestartClock
): Promise<AfterDrainCause | null> {
  if (!bound.currentOwner()) {return 'owner'}

  const securityOnly = () => {
    const read = writes()

    return { ...read, gate: read.gate === RESTART_REFUSAL.securityBusy ? read.gate : null }
  }

  const attempt: RestartAttempt = { ...bound.attempt, cancelled: false }

  if (await waitForRestartWrites(attempt, securityOnly, bound.failuresBefore, clock) !== null) {return 'security'}

  return bound.currentOwner() ? null : 'owner'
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
  /** False while the agent browser has a page loading or unsaved input, downloads aside (`canRestartForUpdate`). */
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

    if (downloads > 0) {open.push({ kind: 'download', count: downloads })}

    // Both: Restart anyway discards the agent browser's input too, so a running download never hides it.
    if (!await preflight.browserIdle()) {open.push({ kind: 'browser', count: 1 })}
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
