/**
 * Graceful Mac handover for sleep and quit (reliability program R4).
 *
 * The listener already knows how to drain one admitted turn without accepting another. The lease
 * mirrors that boundary: an active room turn changes its exact v2 term to local `yielding`, while an
 * idle runtime releases immediately. Quit may additionally hold native operations and await the
 * admitted turns before ordinary SDK/process teardown begins.
 */

interface MatrixRuntimeDrainTarget {
  operation: boolean
  invocation?: { abort: AbortController; roomId?: string; pending: Promise<unknown> }
  lease?: { drain(): boolean; release(): Promise<void> }
  listener?: { drainAndStop(reason: 'cancelled' | 'unavailable'): void }
}

export const MATRIX_RUNTIME_DRAIN_TIMEOUT_MS = 15_000
/** How long, after teardown, an update restart waits for turns the drain aborted to settle (docs/restart-refusal-honest-1212.md §4). */
export const MATRIX_ABORTED_TURN_GRACE_MS = 5_000

export interface MatrixRuntimeDrain {
  /** The drain deadline passed and every still-admitted turn was aborted. */
  timedOut: boolean
  /** Settles once every admitted turn has settled, including turns aborted at the deadline. May never settle. */
  turnsSettled: Promise<void>
}

export function drainMatrixRuntimes(
  agents: readonly MatrixRuntimeDrainTarget[],
  options: { holdOperations: boolean; reason: 'cancelled' | 'unavailable'; timeoutMs?: number }
): Promise<MatrixRuntimeDrain> {
  const active: Promise<unknown>[] = []
  const slots: NonNullable<MatrixRuntimeDrainTarget['invocation']>[] = []
  const releases: Promise<unknown>[] = []

  for (const agent of agents) {
    if (options.holdOperations) {
      agent.operation = true
    }

    try {
      agent.listener?.drainAndStop(options.reason)
    } catch {
      // One malformed/retired runtime must not prevent every other agent from draining.
    }

    if (agent.invocation?.roomId) {
      try {
        agent.lease?.drain()
      } catch {
        // The pending turn is still bounded below; ordinary teardown owns the broken lease.
      }

      slots.push(agent.invocation)
      active.push(agent.invocation.pending)
    } else {
      try {
        const release = agent.lease?.release()

        if (release) {
          releases.push(release)
        }
      } catch {
        // Release is best effort; the server term still expires at its original deadline.
      }
    }
  }

  const turnsSettled = Promise.allSettled(active).then(() => undefined)
  const settled = Promise.allSettled([...active, ...releases]).then(() => false)

  if (options.timeoutMs === undefined) {
    return settled.then(timedOut => ({ timedOut, turnsSettled }))
  }

  let timer: ReturnType<typeof setTimeout>
  const timeout = new Promise<boolean>(resolve => {
    timer = setTimeout(() => resolve(true), Math.max(0, options.timeoutMs!))
    timer.unref?.()
  })

  return Promise.race([settled, timeout]).then(timedOut => {
    clearTimeout(timer)

    if (timedOut) {
      for (const slot of slots) {
        slot.abort.abort()
      }
    }

    return { timedOut, turnsSettled }
  })
}

/** A teardown step of the quit, named so an unclean shutdown says which part did not stop (main.ts quit handler). */
export type MatrixTeardownStep = 'lease' | 'apps' | 'brain' | 'drive' | 'device' | 'work' | 'jobs' | 'sdk' | 'browser'

/**
 * Why the quit did not leave nothing running, or null when it did, so an update may replace the app. Judged after the
 * abort and teardown, not at the drain deadline: a turn that crossed the deadline, was aborted and then settled while
 * every service stopped cleanly is a clean shutdown. Its record recovers on the next start (local-turn.ts `recover`).
 * The cause is the first teardown step that failed, or `turn` for an aborted turn still unsettled after `graceMs`. The
 * install-failure record carries it, so the next launch says why the update didn't install (docs §4c).
 */
export async function matrixShutdownCause(
  drained: MatrixRuntimeDrain,
  teardown: readonly (readonly [MatrixTeardownStep, PromiseSettledResult<unknown>])[],
  graceMs = MATRIX_ABORTED_TURN_GRACE_MS
): Promise<MatrixTeardownStep | 'turn' | null> {
  const failed = teardown.find(([, result]) => result.status !== 'fulfilled')

  if (failed) {return failed[0]}

  if (!drained.timedOut) {return null}

  let timer: ReturnType<typeof setTimeout> | undefined

  const grace = new Promise<'turn'>(resolve => {
    timer = setTimeout(() => resolve('turn'), Math.max(0, graceMs))
    timer.unref?.()
  })

  try {
    return await Promise.race([drained.turnsSettled.then(() => null), grace])
  } finally {
    clearTimeout(timer)
  }
}
