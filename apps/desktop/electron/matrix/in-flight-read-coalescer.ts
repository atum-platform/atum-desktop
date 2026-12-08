/**
 * Strict scope identity for an in-flight read: server origin + authenticated account/session
 * identity + session generation counter. Never includes a bearer token.
 */
export interface InFlightReadScope {
  sessionKey: string
  generation: number
}

interface InFlightSlot<T> {
  slotId: string
  key: string
  scope: InFlightReadScope
  globalGeneration: number
  keyGeneration: number
  controller: AbortController
  promise: Promise<T>
  waiters: number
  invalidated: boolean
}

function invalidatedAbortError(message: string): DOMException {
  return new DOMException(message, 'AbortError')
}

/**
 * Coalesces simultaneous identical in-flight reads within the exact same
 * `(key, sessionKey, sessionGeneration, mutationGeneration)` tuple with zero TTL caching.
 *
 * - Each caller waits with its own `AbortSignal` listener and exits immediately on abort.
 * - The shared underlying request uses its own `AbortController`, aborted only when all active
 *   waiters have aborted (ref-count hits 0) or when the owning scope/generation is invalidated.
 * - On settlement (resolve or reject), the slot is removed immediately so the next sequential read
 *   fetches fresh state.
 */
export class InFlightReadCoalescer {
  private readonly slots = new Map<string, InFlightSlot<unknown>>()
  private globalGeneration = 0
  private readonly keyGenerations = new Map<string, number>()

  async run<T>(
    key: string,
    scope: InFlightReadScope | null,
    signal: AbortSignal,
    load: (sharedSignal: AbortSignal, isCurrent: () => boolean) => Promise<T>
  ): Promise<T> {
    signal.throwIfAborted()

    if (!scope || !scope.sessionKey) {
      return load(signal, () => !signal.aborted)
    }

    const globalGeneration = this.globalGeneration
    const keyGeneration = this.keyGenerations.get(key) ?? 0
    const slotId = JSON.stringify([key, scope.sessionKey, scope.generation, globalGeneration, keyGeneration])
    const existing = this.slots.get(slotId) as InFlightSlot<T> | undefined
    let slot: InFlightSlot<T>

    if (existing && !existing.invalidated) {
      slot = existing
      slot.waiters += 1
    } else {
      const controller = new AbortController()

      slot = {
        slotId,
        key,
        scope,
        globalGeneration,
        keyGeneration,
        controller,
        promise: undefined!,
        waiters: 1,
        invalidated: false
      }

      this.slots.set(slotId, slot as InFlightSlot<unknown>)
      const isCurrent = () => !controller.signal.aborted && this.isSlotCurrent(slot as InFlightSlot<unknown>)
      let raw: Promise<T>

      try {
        raw = Promise.resolve(load(controller.signal, isCurrent))
      } catch (error) {
        raw = Promise.reject(error)
      }

      const settled = raw.finally(() => {
        if (this.slots.get(slotId) === slot) {
          this.slots.delete(slotId)
        }
      })

      // Avoid unhandled rejections if all waiters abort before the underlying request settles.
      settled.catch(() => {})
      slot.promise = settled
    }

    return new Promise<T>((resolve, reject) => {
      let done = false

      const cleanup = () => {
        signal.removeEventListener('abort', onCallerAbort)
        slot.controller.signal.removeEventListener('abort', onSlotAbort)
      }

      const finish = (): boolean => {
        if (done) {
          return false
        }

        done = true
        cleanup()
        slot.waiters = Math.max(0, slot.waiters - 1)

        return true
      }

      const onCallerAbort = () => {
        if (!finish()) {
          return
        }

        if (slot.waiters === 0 && !slot.invalidated) {
          slot.invalidated = true

          if (this.slots.get(slotId) === slot) {
            this.slots.delete(slotId)
          }

          slot.controller.abort(signal.reason)
        }

        reject(signal.reason)
      }

      const onSlotAbort = () => {
        if (!finish()) {
          return
        }

        reject(slot.controller.signal.reason)
      }

      if (signal.aborted) {
        onCallerAbort()

        return
      }

      if (slot.invalidated || slot.controller.signal.aborted) {
        onSlotAbort()

        return
      }

      signal.addEventListener('abort', onCallerAbort, { once: true })
      slot.controller.signal.addEventListener('abort', onSlotAbort, { once: true })

      slot.promise.then(
        value => {
          if (!finish()) {
            return
          }

          if (!this.isSlotCurrent(slot as InFlightSlot<unknown>)) {
            reject(slot.controller.signal.reason ?? invalidatedAbortError('In-flight read invalidated'))

            return
          }

          resolve(value)
        },
        error => {
          if (!finish()) {
            return
          }

          reject(error)
        }
      )
    })
  }

  /**
   * Bumps generation and invalidates/aborts matching active in-flight slots so pre-mutation reads
   * cannot satisfy post-mutation callers or repopulate cached state.
   */
  invalidate(key?: string): void {
    if (key === undefined) {
      this.globalGeneration += 1
    } else {
      this.keyGenerations.set(key, (this.keyGenerations.get(key) ?? 0) + 1)
    }

    for (const [slotId, slot] of [...this.slots.entries()]) {
      if (key === undefined || slot.key === key) {
        slot.invalidated = true
        this.slots.delete(slotId)
        slot.controller.abort(invalidatedAbortError('In-flight read invalidated'))
      }
    }
  }

  /** Aborts and evicts any in-flight reads whose scope no longer matches the active session. */
  syncScope(scope: InFlightReadScope | null): void {
    for (const [slotId, slot] of [...this.slots.entries()]) {
      if (!scope || slot.scope.sessionKey !== scope.sessionKey || slot.scope.generation !== scope.generation) {
        slot.invalidated = true
        this.slots.delete(slotId)
        slot.controller.abort(invalidatedAbortError('In-flight read scope changed'))
      }
    }
  }

  private isSlotCurrent(slot: InFlightSlot<unknown>): boolean {
    return (
      !slot.invalidated &&
      slot.globalGeneration === this.globalGeneration &&
      slot.keyGeneration === (this.keyGenerations.get(slot.key) ?? 0)
    )
  }
}
