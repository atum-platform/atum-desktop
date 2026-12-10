/**
 * The first launch of a new version after a paired Desktop + Work swap (REQ-UPDATER-FIRST-ATTEMPT-ROLLBACK-P0).
 *
 * Only the new version's start-up can prove it healthy (cleanup.ts confirmHealthyStart). This file holds the two
 * decisions that launch takes about the Work half, kept out of main.ts so they are tested on their own:
 *
 * 1. waiting out an owner that is not ready yet (the Matrix owner principal is a network read, and this Mac's device
 *    enrollment arrives asynchronously after the window is up), instead of failing on one early look; and
 * 2. what a Work resume that still fails means for the swap: keep this version, or quit so the update launcher puts
 *    the previous one back.
 */

/** Why a planned Work update cannot resume yet. */
export type WorkResumeBlock =
  /** No signed-in account any more. */
  | 'signed_out'
  /** Another account is signed in than the one whose Work the update was planned for. */
  | 'account_changed'
  /** The person has switched Work off for this account. */
  | 'work_off'
  /** The Matrix owner principal (a network read) has not resolved yet. */
  | 'owner_unresolved'
  /** This Mac's device enrollment is not active yet. */
  | 'device_unenrolled'
  /** The Work runtime this build ships is not the one the update planned: the build itself is inconsistent. */
  | 'pin_mismatch'

/** Blocks that clear by themselves moments later on a slow or busy Mac. The rest are the person's choice or the build. */
const TRANSIENT: ReadonlySet<WorkResumeBlock> = new Set(['owner_unresolved', 'device_unenrolled'])

/** Within the update launcher's 300 s live limit (waiter.ts), leaving room for the Work trial itself. */
export const WORK_RESUME_WAIT_MS = 90_000
const BACKOFF_MS = [250, 500, 1000, 2000, 3000, 5000] as const

export class WorkResumeBlocked extends Error {
  constructor(readonly block: WorkResumeBlock, readonly waitedMs: number) {
    // A pin that does not match is a broken build, not an unavailable owner: main.ts rolls that back.
    super(block === 'pin_mismatch' ? 'work_update_pin_mismatch' : 'work_update_owner_unavailable')
    this.name = 'WorkResumeBlocked'
  }
}

/**
 * Re-read `block()` with backoff until it clears, for at most `limitMs`. Returns how long it waited. Throws
 * `WorkResumeBlocked` at once for a block that will not clear by itself, or when the bound runs out.
 */
export async function waitForWorkResumeOwner(options: {
  block(): Promise<WorkResumeBlock | undefined>
  closing(): boolean
  log(line: string): void
  limitMs?: number
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}): Promise<number> {
  const now = options.now ?? Date.now
  const sleep = options.sleep ?? (ms => new Promise<void>(resolve => setTimeout(resolve, ms)))
  const limit = options.limitMs ?? WORK_RESUME_WAIT_MS
  const started = now()
  let reported: WorkResumeBlock | undefined

  for (let attempt = 0; ; attempt++) {
    const block = await options.block()
    const waited = now() - started

    if (!block) {
      if (reported) {options.log(`[atum-work] update resume_ready waited_ms=${waited}`)}

      return waited
    }

    if (!TRANSIENT.has(block) || options.closing() || waited >= limit) {
      options.log(`[atum-work] update resume_unavailable reason=${block} waited_ms=${waited}`)
      throw new WorkResumeBlocked(block, waited)
    }

    if (block !== reported) {
      reported = block
      options.log(`[atum-work] update resume_waiting reason=${block} waited_ms=${waited}`)
    }

    await sleep(Math.min(BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)], Math.max(0, limit - waited)))
  }
}

/** A short code for main.log and the install-failure record: never a message that could carry a path or a secret. */
export function startupFailureCode(error: unknown): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : ''

  return /^[a-z][a-z0-9_]{0,63}$/u.test(raw) ? raw : 'unexpected_error'
}

/**
 * What the first launch does when the Work half of a paired update did not resume.
 *
 * - `keep`: Work already selected the new pin (work-selection.ts selectedWorkUpdate). The previous Desktop can no
 *   longer run that home, and recovery already refuses to roll back (recovery.ts `workSelected`), so this version
 *   stays and proves itself; Work's own forward recovery finishes the rest.
 * - `defer-work`: the owner never became available. Nothing in the Work home was touched (no reset, no snapshot),
 *   so the home is still on the previous pin, exactly as after an update prepared while Work was not running
 *   (`work: null`). This Desktop runs fine; Work moves to the new pin the next time it starts (session.ts
 *   applyShippedPin), and the swap's backup is kept until it has (main.ts canRetireBackup). Rolling back would not
 *   help: the previous version needs the same owner, network and enrollment.
 * - `roll-back`: Work's update itself failed (the trial, the restore, a pin that does not verify, an inconsistent
 *   build). The previous Desktop with the previous Work is the working pair, so this launch quits and the update
 *   launcher restores both halves (the pairing invariant).
 */
export function workResumeFailureOutcome(code: string, workSelected: boolean): 'keep' | 'defer-work' | 'roll-back' {
  if (workSelected) {return 'keep'}

  return code === 'work_update_owner_unavailable' ? 'defer-work' : 'roll-back'
}

/**
 * The end of start-up, every launch: start the chat engine, resume the Work half (a no-op unless a paired update is
 * pending), then either confirm this launch healthy or, only when Work's own update failed, record why and quit so
 * the launcher restores the previous pair. Every branch leaves its line in main.log.
 *
 * A chat engine that does not start is not the Work update's business: nothing quits for it. The launch is just not
 * confirmed, so after an update the launcher's own limit decides (waiter.ts), exactly as for an update without Work,
 * and Work is not resumed, so a rollback still restores a consistent pair.
 */
export async function finishStartup(options: {
  startChat(): Promise<void>
  /** Show the failure; `code` is already reduced to a code. */
  chatFailed(code: string): void
  /** `work.resumeUpdate()`: a no-op unless a paired Work update is pending. */
  resumeWork(): Promise<void>
  workSelected(): boolean
  /** `confirmHealthyStart`: writes the `shown` marker the launcher and recovery read. */
  confirm(): void
  /** Record the cause for recovery (store.ts recordLaunchFailure) and quit. */
  rollBack(cause: string): void
  /** Record the cause for recovery without quitting (the launcher may still roll back an unconfirmed launch). */
  unconfirmed(cause: string): void
  log(line: string): void
}): Promise<'confirmed' | 'unconfirmed' | 'rolling-back'> {
  try {
    await options.startChat()
  } catch (error) {
    const code = startupFailureCode(error)

    options.log(`[Matrix] startup failed code=${code}`)
    options.chatFailed(code)
    options.unconfirmed(`matrix:${code}`)

    return 'unconfirmed'
  }

  try {
    await options.resumeWork()
  } catch (error) {
    const code = startupFailureCode(error)
    const outcome = workResumeFailureOutcome(code, options.workSelected())

    if (outcome === 'roll-back') {
      options.log(`[updates] first launch: Work update failed code=${code}; quitting so the previous version is restored`)
      options.rollBack(`work:${code}`)

      return 'rolling-back'
    }

    options.log(outcome === 'defer-work'
      ? `[updates] first launch: Work update deferred code=${code}; keeping this version, Work updates when it next starts`
      : `[updates] first launch: Work update already selected code=${code}; keeping this version`)
  }

  try {
    options.confirm()
  } catch (error) {
    options.log(`[updates] first launch could not record a healthy start code=${startupFailureCode(error)}`)
  }

  return 'confirmed'
}
