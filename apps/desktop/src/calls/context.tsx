import { createContext, type ReactNode, useContext, useSyncExternalStore } from 'react'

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
const noSubscription = () => () => undefined
const emptySnapshot = () => EMPTY

/** The source and its current snapshot, or `undefined` while calls are off. */
export function useCallExperience(): { source: CallExperienceSource; snapshot: CallExperienceSnapshot } | undefined {
  const source = useContext(CallExperienceContext)

  const snapshot = useSyncExternalStore(
    source ? source.subscribe : noSubscription,
    source ? source.getSnapshot : emptySnapshot
  )

  return source ? { source, snapshot } : undefined
}
