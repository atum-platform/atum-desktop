import { atom, onMount } from 'nanostores'
import { useSyncExternalStore } from 'react'

const MINUTE_MS = 60_000

/**
 * Shared visibility-aware minute clock atom.
 * Runs a single `setInterval(..., 60_000)` only while at least one subscriber is mounted and
 * the document is visible, replacing per-row timers across thread summaries, roster, and desk.
 */
export const $minuteNow = atom<number>(Date.now())

function updateNow(): void {
  const next = Date.now()

  if ($minuteNow.get() !== next) {
    $minuteNow.set(next)
  }
}

onMount($minuteNow, () => {
  $minuteNow.set(Date.now())

  const tick = () => {
    if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
      updateNow()
    }
  }

  const timer = setInterval(tick, MINUTE_MS)

  const onVisibility = () => {
    if (document.visibilityState !== 'hidden') {
      updateNow()
    }
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibility)
  }

  return () => {
    clearInterval(timer)

    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }
})

const noopSubscribe = () => () => {}
const subscribeMinuteNow = (listener: () => void) => $minuteNow.listen(listener)
const readMinuteNow = () => $minuteNow.get()

/** Subscribes to the shared visibility-aware minute clock when `active`, else does not subscribe. */
export function useMinuteNow(active = true): number {
  return useSyncExternalStore(active ? subscribeMinuteNow : noopSubscribe, readMinuteNow)
}
