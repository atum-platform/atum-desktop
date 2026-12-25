import { atom, onMount } from 'nanostores'
import { useSyncExternalStore } from 'react'

const MINUTE_MS = 60_000

/**
 * Shared visibility-aware minute clock atom.
 * Runs a single `setInterval(..., 60_000)` only while at least one subscriber is mounted and
 * the document is visible, replacing per-row timers across thread summaries, roster, and desk.
 */
export const $minuteNow = atom<number>(Date.now())

onMount($minuteNow, () => {
  const tick = () => {
    if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
      $minuteNow.set(Date.now())
    }
  }

  $minuteNow.set(Date.now())
  const timer = setInterval(tick, MINUTE_MS)

  const onVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState !== 'hidden') {
      $minuteNow.set(Date.now())
    }
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange)
  }

  return () => {
    clearInterval(timer)

    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }
})

const noopSubscribe = () => () => {}
const subscribeMinuteNow = (listener: () => void) => $minuteNow.subscribe(listener)
const readMinuteNow = () => $minuteNow.get()
const readStaticNow = () => $minuteNow.get()

/** Subscribes to the shared visibility-aware minute clock when `active`, else does not subscribe. */
export function useMinuteNow(active = true): number {
  return useSyncExternalStore(active ? subscribeMinuteNow : noopSubscribe, active ? readMinuteNow : readStaticNow)
}
