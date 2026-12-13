import { createContext, type ReactNode, useCallback, useContext, useSyncExternalStore } from 'react'

import type { CallExperienceSnapshot, CallExperienceSource } from './model'

/**
 * Calls are off unless a source is provided. Every call surface reads this context and renders
 * nothing without it, so the mount points in the chat shell cost nothing while calls stay disabled.
 */
const CallExperienceContext = createContext<CallExperienceSource | undefined>(undefined)

export function CallExperienceProvider({
  children,
  source
}: {
  children: ReactNode
  /** Absent: calls are off and every call surface is empty. */
  source: CallExperienceSource | undefined
}) {
  return <CallExperienceContext.Provider value={source}>{children}</CallExperienceContext.Provider>
}

const EMPTY: CallExperienceSnapshot = Object.freeze({ rooms: Object.freeze({}) })

/** The source and its current snapshot, or `undefined` while calls are off. */
export function useCallExperience(): { source: CallExperienceSource; snapshot: CallExperienceSnapshot } | undefined {
  const source = useContext(CallExperienceContext)

  // Called as methods, never detached: a source may be a class instance with prototype methods.
  const subscribe = useCallback(
    (listener: () => void) => (source ? source.subscribe(listener) : () => undefined),
    [source]
  )

  const getSnapshot = useCallback(() => (source ? source.getSnapshot() : EMPTY), [source])
  const snapshot = useSyncExternalStore(subscribe, getSnapshot)

  return source ? { source, snapshot } : undefined
}
