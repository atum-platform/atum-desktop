import { atom } from 'nanostores'
import { useSyncExternalStore } from 'react'

const MINUTE_MS = 60_000

/**
 * Shared visibility-aware minute clock atom.
 * Runs a single `setInterval(..., 60_000)` only while at least one subscriber is mounted and
 * the document is visible, replacing per-row timers across thread summaries, roster, and desk.
 * Uses synchronous subscriber teardown rather than `nanostores`'s `onMount` (whose 1s unmount
 * delay would leave a real-timer interval active across fake-timer transitions).
 */
export const $minuteNow = atom<number>(Date.now())

const listeners = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | null = null
let visibilityListener: (() => void) | null = null

function updateNow(): void {
  const next = Date.now()

  if ($minuteNow.get() === next) {
    return
  }

  $minuteNow.set(next)

  for (const listener of listeners) {
    listener()
  }
}

function startClock(): void {
  const tick = () => {
    if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
      updateNow()
    }
  }

  $minuteNow.set(Date.now())
  timer = setInterval(tick, MINUTE_MS)

  if (typeof document !== 'undefined') {
    visibilityListener = () => {
      if (document.visibilityState !== 'hidden') {
        updateNow()
      }
    }

    document.addEventListener('visibilitychange', visibilityListener)
  }
}

function stopClock(): void {
  if (timer !== null) {
    clearInterval(timer)
    timer = null
  }

  if (visibilityListener !== null && typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', visibilityListener)
    visibilityListener = null
  }
}

const noopSubscribe = () => () => {}

const subscribeMinuteNow = (listener: () => void) => {
  const wasEmpty = listeners.size === 0
  listeners.add(listener)

  if (wasEmpty) {
    startClock()
  }

  return () => {
    listeners.delete(listener)

    if (listeners.size === 0) {
      stopClock()
    }
  }
}

const readMinuteNow = () => $minuteNow.get()

/** Subscribes to the shared visibility-aware minute clock when `active`, else does not subscribe. */
export function useMinuteNow(active = true): number {
  return useSyncExternalStore(active ? subscribeMinuteNow : noopSubscribe, readMinuteNow)
}
