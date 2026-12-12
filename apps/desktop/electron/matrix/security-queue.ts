/**
 * Main's one security queue: recovery keys, cross-signing, agent trust and owner-reader cross-signing, one write at a
 * time and counted, so an update restart waits on it and never cuts one off (docs/restart-refusal-honest-1212.md §4f).
 *
 * Once an update quit begins (`beginUpdateQuit`), new work waits instead of starting. Its promise settles only if that
 * quit is refused (`endUpdateQuit`), when it runs as if just asked for; when the quit goes ahead, the next launch redoes
 * it (agent trust on readiness, the owner-reader poller, the person's own retry). Work already running finishes and is
 * waited on. A thin latch plus a counter, not a state machine (Sol R2 P1 #1).
 */

/**
 * Thrown by queued work at a safe point it reached after an update quit began, before writing anything (main.ts
 * `ensureAgentTrust`, before a first Mac's recovery is made): deferred like work that had not started, never a failure.
 */
export const SECURITY_DEFERRED = 'matrix_security_deferred_for_update'

const DEFERRED = Symbol('deferred')

export class MatrixSecurityQueue {
  private tail: Promise<unknown> = Promise.resolve()
  private latch: { release: () => void; released: Promise<void> } | undefined
  /** Writes queued or running. Work waiting on an update quit is not counted: it has not started and will not. */
  pending = 0
  /** Writes that failed this launch, here or outside the queue (`failed`). A Restart waiting on one names it. */
  failures = 0

  constructor(private readonly settled: () => void = () => {}) {}

  /** An update quit has begun: new security work waits for the next launch. */
  get quitting(): boolean {
    return this.latch !== undefined
  }

  beginUpdateQuit(): void {
    if (this.latch) {return}

    let release!: () => void
    const released = new Promise<void>(resolve => {release = resolve})

    this.latch = { release, released }
  }

  /** The update quit was refused: the work it held back runs now. */
  endUpdateQuit(): void {
    const latch = this.latch

    this.latch = undefined
    latch?.release()
  }

  /** A security write outside the queue failed (device isolation's rebuild): counted the same way. */
  failed(): void {
    this.failures++
  }

  run<T>(work: () => Promise<T>): Promise<T> {
    if (this.latch) {return this.latch.released.then(() => this.run(work))}

    this.pending++

    const start = async (): Promise<T | typeof DEFERRED> => {
      // Queued before the quit began, its turn came after: it has written nothing, so it waits like new work.
      if (this.latch) {return DEFERRED}

      try {
        return await work()
      } catch (error) {
        if (error instanceof Error && error.message === SECURITY_DEFERRED) {return DEFERRED}

        throw error
      }
    }

    const next = this.tail.then(start, start).finally(() => {
      this.pending--
      this.settled()
    })

    this.tail = next.catch(() => {this.failures++})

    return next.then(value => (value === DEFERRED ? this.run(work) : value as T))
  }
}

/**
 * SDK commands outside main's own security steps that write security state, so they run in the queue (Sol R3 P1 #1).
 * `approveOwnDevice` cross-signs the device a comparison just finished with (src/matrix/security.ts); the comparison
 * before it waits on the other device for as long as the person likes, so it stays outside, interruptible and uncounted.
 */
const SECURITY_WRITE_COMMANDS: ReadonlySet<string> = new Set(['approveOwnDevice'])

/** Why a security write the SDK reported as failed, or whose outcome can no longer be known, is counted as failed. */
export const SECURITY_WRITE_UNSETTLED = 'matrix_security_write_unsettled'

/**
 * Send one SDK command: a security write through the queue (counted, deferred while an update quit runs), else as is.
 *
 * `send` takes `settled`, to be called once with how the command really ended in the SDK (sdk-host-queue.ts `command`).
 * The caller gets the reply as before, cut short by its own wait; the queue holds the write, counted, until the SDK says
 * it ended, not until main's wait for the reply runs out (docs/restart-refusal-honest-1212.md §4h). A cross-signing
 * upload outlives that 30 s wait (matrix-js-sdk retries each request with its own 60 s bound), so a Restart, and a Retry
 * after it, keep waiting on it. A write the SDK failed, or whose SDK went away before saying (`settled(false)`), counts
 * as a failed security write. A command outside the security writes is sent without `settled`.
 */
export function securityCommand<T>(
  queue: MatrixSecurityQueue,
  kind: string,
  send: (settled?: (ok: boolean) => void) => Promise<T>
): Promise<T> {
  if (!SECURITY_WRITE_COMMANDS.has(kind)) {return send()}

  return new Promise<T>((resolve, reject) => {
    queue.run(() => new Promise<void>((done, failed) => {
      const settled = (ok: boolean) => (ok ? done() : failed(new Error(SECURITY_WRITE_UNSETTLED)))

      try {
        send(settled).then(resolve, reject)
      } catch (error) {
        reject(error)
        settled(false)
      }
    })).catch(() => {}) // Counted by the queue (`failures`); the caller hears the reply's own failure.
  })
}
