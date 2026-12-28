/**
 * Unref'd async sleep using the global timer scheduler so it never holds the event loop
 * open on shutdown, cleans up listeners on abort without leaks, and remains compatible
 * with Vitest fake timers.
 */
export function sleepUnref(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(abortError(signal.reason))
  }

  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer)
      reject(abortError(signal?.reason))
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, Math.max(0, ms))
    timer.unref?.()
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/**
 * Races `pending` against an unref'd deadline timer that is cleared in `finally`
 * immediately when `pending` settles early (zero timer leaks, fake-timer compatible).
 */
export async function raceWithTimeoutNative<T>(pending: Promise<T>, ms: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined

  try {
    return await Promise.race([
      pending,
      new Promise<T>(resolve => {
        timer = setTimeout(() => {
          timer = undefined
          resolve(fallback)
        }, Math.max(0, ms))
        timer.unref?.()
      })
    ])
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer)
      timer = undefined
    }
  }
}

function abortError(reason: unknown): Error {
  if (reason instanceof Error) {
    return reason
  }
  const error = new Error('The operation was aborted')
  error.name = 'AbortError'
  return error
}
