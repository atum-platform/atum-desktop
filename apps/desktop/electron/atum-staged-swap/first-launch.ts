/**
 * The first launch of a new version after a paired Desktop + Work swap (REQ-UPDATER-FIRST-ATTEMPT-ROLLBACK-P0).
 *
 * Only the new version's start-up can prove it healthy (cleanup.ts confirmHealthyStart). Two decisions are kept here,
 * out of main.ts, so they are tested on their own:
 *
 * 1. waiting, within an absolute bound, for a Work owner that is not ready yet (the Matrix owner principal is a
 *    network read, and this Mac's device enrollment arrives asynchronously after the window is up) instead of failing
 *    on one early look; and
 * 2. what a Work resume that still fails means for the swap. There are only two answers, both pre-existing: keep this
 *    version (Work already selected the new pin) or quit so the update launcher restores the previous Desktop and
 *    Work together. No path here leaves Desktop N+1 on a Work home still at the previous pin.
 */

/** Why a planned Work update cannot resume yet. */
export type WorkResumeBlock =
  /** The app is quitting. */
  | 'quitting'
  /** No signed-in account any more. */
  | 'signed_out'
  /** Another account is signed in than the one whose Work the update was planned for. */
  | 'account_changed'
  /** The person has switched Work off for this account. */
  | 'work_off'
  /** The Work runtime this build ships is not the one the update planned: the build itself is inconsistent. */
  | 'pin_mismatch'
  /** The Matrix owner principal (a network read) has not resolved yet. */
  | 'owner_unresolved'
  /** This Mac's device enrollment is not active yet. */
  | 'device_unenrolled'

/** Absolute, read included. Well inside the update launcher's 300 s live limit (waiter.ts), leaving room for the
 * Work trial itself (20 s prepare + 25 s commit deadlines, update.ts). */
export const WORK_RESUME_WAIT_MS = 90_000
const BACKOFF_MS = [250, 500, 1000, 2000, 3000, 5000] as const
/** How often a pending read re-checks local blocks, so a quit committed during it is seen without waiting for it. */
const LOCAL_POLL_MS = 250

export class WorkResumeBlocked extends Error {
  constructor(readonly block: WorkResumeBlock, readonly waitedMs: number) {
    super(block === 'pin_mismatch' ? 'work_update_pin_mismatch' : 'work_update_owner_unavailable')
    this.name = 'WorkResumeBlocked'
  }
}

/** Resolves after `ms`, or at once when `signal` aborts (the deadline timer is dropped when the read wins). */
const defaultSleep = (ms: number, signal?: AbortSignal) => new Promise<void>(resolve => {
  const timer = setTimeout(resolve, ms)

  timer.unref()
  signal?.addEventListener('abort', () => {
    clearTimeout(timer)
    resolve()
  }, { once: true })
})

/**
 * Wait until `ready()` clears, for at most `limitMs` measured from the first call, in-flight reads included.
 *
 * Every round reads `localBlock()` first (no I/O: quitting, signed out, another account, Work off, the build's pin) and
 * fails at once on any of them, before any network read. `resolve()` (the owner read, shared with any read already in
 * flight) is raced against the deadline: a read that has not settled by then does not extend it, and whatever it
 * brings later is not looked at. After the read, `localBlock()` is read again, so a quit or an account change during it
 * wins over its result. Returns how long it waited; throws `WorkResumeBlocked` otherwise.
 */
export async function waitForWorkResumeOwner(options: {
  localBlock(): WorkResumeBlock | undefined
  resolve(): Promise<void>
  ready(): WorkResumeBlock | undefined
  log(line: string): void
  limitMs?: number
  now?: () => number
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
}): Promise<number> {
  const now = options.now ?? Date.now
  const sleep = options.sleep ?? defaultSleep
  const started = now()
  const deadline = started + (options.limitMs ?? WORK_RESUME_WAIT_MS)
  let reported: WorkResumeBlock | undefined
  let last: WorkResumeBlock = 'owner_unresolved'

  const fail = (block: WorkResumeBlock): never => {
    const waited = now() - started

    options.log(`[atum-work] update resume_unavailable reason=${block} waited_ms=${waited}`)
    throw new WorkResumeBlocked(block, waited)
  }

  for (let attempt = 0; ; attempt++) {
    const local = options.localBlock()

    if (local) {fail(local)}

    if (now() >= deadline) {fail(last)}

    const deadlineTimer = new AbortController()

    // While the read is pending, a local block (a quit committed, a sign-out) ends the round at once.
    const watchLocal = async (): Promise<boolean> => {
      while (!deadlineTimer.signal.aborted) {
        await sleep(LOCAL_POLL_MS, deadlineTimer.signal)

        if (!deadlineTimer.signal.aborted && options.localBlock()) {return false}
      }

      return false
    }

    const settled = await Promise.race([
      options.resolve().then(() => true, () => true),
      sleep(Math.max(0, deadline - now()), deadlineTimer.signal).then(() => false),
      watchLocal()
    ])

    deadlineTimer.abort()
    const after = options.localBlock()

    if (after) {fail(after)}

    // The read did not settle within the bound (or settled after it): its result is not accepted.
    if (!settled || now() > deadline) {fail(last)}

    const block = options.ready()

    if (!block) {
      if (reported) {options.log(`[atum-work] update resume_ready waited_ms=${now() - started}`)}

      return now() - started
    }

    last = block

    if (now() >= deadline) {fail(block)}

    if (block !== reported) {
      reported = block
      options.log(`[atum-work] update resume_waiting reason=${block} waited_ms=${now() - started}`)
    }

    await sleep(Math.min(BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)], Math.max(0, deadline - now())))
  }
}

const CODE = /^[a-z][a-z0-9_]{0,63}$/u

/** A short code for main.log and the install-failure record: never a message that could carry a path or a secret. */
export function startupFailureCode(error: unknown): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : ''

  return CODE.test(raw) ? raw : 'unexpected_error'
}

/** The code plus what is known about it (`WorkResumeBlocked`'s reason and wait, a Work error's underlying cause). */
export function startupFailureCause(error: unknown): string {
  const code = startupFailureCode(error)

  if (error instanceof WorkResumeBlocked) {return `${code} reason=${error.block} waited_ms=${error.waitedMs}`}

  const detail = (error as { detail?: unknown } | null)?.detail

  return typeof detail === 'string' && CODE.test(detail) ? `${code} cause=${detail}` : code
}

interface CompletionOptions {
  /** `work.resumeUpdate()`: a no-op unless a paired Work update is pending. */
  resumeWork(): Promise<void>
  workSelected(): boolean
  /** `confirmHealthyStart`: writes the `shown` marker the launcher and recovery read. */
  confirm(): void
  /** Record the cause for recovery (store.ts recordLaunchFailure) and quit. */
  rollBack(cause: string): void
  log(line: string): void
}

/**
 * Everything start-up does once the chat engine is up: resume the Work half, then confirm this launch healthy, or,
 * when Work could not resume and has not selected the new pin, record why and quit so the launcher restores the
 * previous Desktop and Work together (the pairing invariant). Single-flight: a second call does nothing, so the first
 * start-up and a later successful Try again can both lead here.
 */
export function startupCompletion(options: CompletionOptions): () => Promise<void> {
  let started = false

  return async () => {
    if (started) {return}
    started = true

    try {
      await options.resumeWork()
    } catch (error) {
      const cause = startupFailureCause(error)

      if (!options.workSelected()) {
        options.log(`[updates] first launch: Work update could not resume (${cause}); quitting so the previous version is restored`)
        options.rollBack(`work:${cause}`)

        return
      }

      // The previous Desktop cannot run a home on the new pin, and recovery already refuses to roll back once Work
      // has selected it (recovery.ts `workSelected`): this version stays, and Work's forward recovery finishes.
      options.log(`[updates] first launch: Work update already selected (${cause}); keeping this version`)
    }

    try {
      options.confirm()
    } catch (error) {
      options.log(`[updates] first launch could not record a healthy start code=${startupFailureCode(error)}`)
    }
  }
}

/**
 * The end of start-up, every launch. A chat engine that does not start is not the Work update's business: nothing
 * quits for it and Work is not resumed (so a rollback still restores a consistent pair). The launch is left
 * unconfirmed and `chatFailed` receives the completion to run when the person's Try again starts the engine. If
 * nothing ever does, the launcher's own limit decides, exactly as for an update without Work.
 */
export async function finishStartup(options: CompletionOptions & {
  startChat(): Promise<void>
  /** Show the failure, and keep `complete` for the Try again that starts the engine. */
  chatFailed(code: string, complete: () => Promise<void>): void
  /** Record the cause for recovery without quitting. */
  unconfirmed(cause: string): void
}): Promise<void> {
  const complete = startupCompletion(options)

  try {
    await options.startChat()
  } catch (error) {
    const code = startupFailureCode(error)

    options.log(`[Matrix] startup failed code=${code}`)
    options.chatFailed(code, complete)
    options.unconfirmed(`matrix:${code}`)

    return
  }

  await complete()
}
