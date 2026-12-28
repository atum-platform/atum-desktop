import { atom } from 'nanostores'
import { useSyncExternalStore } from 'react'

import { startVisibleInterval } from './visible-interval'

const MINUTE_MS = 60_000

/**
 * Shared visibility-aware minute clock atom.
 * Runs a single visibility-gated interval only while at least one subscriber is mounted and
 * the document is visible, snapping immediately when visibility returns.
 * Uses synchronous subscriber teardown rather than `nanostores`'s `onMount` (whose 1s unmount
 * delay would leave a real-timer interval active across fake-timer transitions).
 */
export const $minuteNow = atom<number>(Date.now())

const listeners = new Set<() => void>()
let stopClockHandle: (() => void) | null = null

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
  $minuteNow.set(Date.now())
  stopClockHandle = startVisibleInterval(updateNow, MINUTE_MS, { runOnVisible: true })
}

function stopClock(): void {
  stopClockHandle?.()
  stopClockHandle = null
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
