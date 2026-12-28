import { setTimeout as delay } from 'node:timers/promises'

/**
 * Unref'd async sleep backed by Node 22 native `timers/promises` so it never holds the
 * event loop open on shutdown and honours an optional AbortSignal without timer leaks.
 */
export async function sleepUnref(ms: number, signal?: AbortSignal): Promise<void> {
  await delay(Math.max(0, ms), undefined, { ref: false, ...(signal ? { signal } : {}) })
}

/**
 * Races `pending` against a native `timers/promises` deadline backed by an `AbortController`
 * so the timeout timer is cancelled immediately when `pending` settles early (zero timer leaks).
 */
export async function raceWithTimeoutNative<T>(pending: Promise<T>, ms: number, fallback: T): Promise<T> {
  const controller = new AbortController()

  try {
    return await Promise.race([
      pending,
      delay(Math.max(0, ms), fallback, { ref: false, signal: controller.signal }).catch(() => fallback)
    ])
  } finally {
    controller.abort()
  }
}
