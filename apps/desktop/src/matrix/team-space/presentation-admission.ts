import { useEffect, useState } from 'react'

import type { CompanyChannelsState } from './channels-store'
import type { CompanyConversationsState } from './conversations-store'

/**
 * How old the last authoritative answer may be and still admit content. The window re-reads every minute while
 * visible, so an answer older than this means the window slept, was offline, or every re-read failed: the
 * directory is then pending validation, not current.
 */
export const TEAM_SPACE_ADMISSION_MAX_AGE_MS = 3 * 60_000

export interface TeamSpaceAdmissionInput {
  now: number
  /** The account's company list: when it last answered in this window, and whether its latest read failed. */
  companies: { checkedAt?: number; failed: boolean; listsCompany: boolean }
}

/**
 * The one fail-closed presentation decision for Team Space: whether the account's company list and the selected
 * company's directories are current enough to show anything private. Stale rows (a restored list, a list kept
 * through a failed read, an answer from before sleep or a reconnect) stay in their stores for recovery, but this
 * decision says "pending", and every surface (sidebar, transcript, previews, search, mentions, threads, drafts,
 * categories, scheduled) shows nothing from them until a read succeeds again.
 *
 * Pending is not withdrawal: nothing is deleted on pending. Only a current directory that omits a room withdraws it.
 */
export function companyListCurrent({ now, companies }: TeamSpaceAdmissionInput): boolean {
  return !companies.failed && companies.listsCompany && companies.checkedAt !== undefined &&
    now - companies.checkedAt < TEAM_SPACE_ADMISSION_MAX_AGE_MS
}

export function channelDirectoryCurrent(state: CompanyChannelsState | undefined, expectedWire: '1.1' | '1.4', now: number): boolean {
  return Boolean(state && !state.error && !state.stale && state.wire === expectedWire &&
    state.lastSuccessAt !== undefined && now - state.lastSuccessAt < TEAM_SPACE_ADMISSION_MAX_AGE_MS)
}

export function conversationDirectoryCurrent(state: CompanyConversationsState | undefined, now: number): boolean {
  return Boolean(state && !state.error && !state.stale &&
    state.lastSuccessAt !== undefined && now - state.lastSuccessAt < TEAM_SPACE_ADMISSION_MAX_AGE_MS)
}

/**
 * A Saved row from a company this window does not show. Main admitted it against a fresh read of that company's own
 * directories when the rows were last read (`readAt`); the view reads again every minute. The answer counts only
 * within the same window as a shown company's directory, and the room must still be that company's joined room.
 */
export function crossCompanySavedRowAdmitted(input: {
  companyId: string
  room: { membership: string; companyChannel?: { companyId: string }; companyConversation?: { companyId: string } } | undefined
  readAt: number
  now: number
}): boolean {
  const { companyId, room, readAt, now } = input

  return readAt > 0 && now - readAt < TEAM_SPACE_ADMISSION_MAX_AGE_MS && room?.membership === 'join' &&
    (room.companyChannel ?? room.companyConversation)?.companyId === companyId
}

/** Wall-clock time that advances on its own, so an answer ages into "pending" even when nothing else re-renders. */
export function useAdmissionClock(intervalMs = 15_000, clock: () => number = Date.now): number {
  const [now, setNow] = useState(clock)

  useEffect(() => {
    const tick = () => setNow(clock())
    const timer = setInterval(tick, intervalMs)

    window.addEventListener('focus', tick)
    document.addEventListener('visibilitychange', tick)

    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', tick)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [clock, intervalMs])

  return now
}
