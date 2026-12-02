import { type MatrixClient, Method } from 'matrix-js-sdk'

import { matrixTargetAccountDataType } from '../../shared/matrix-target-account-data'
import {
  applyTeamSpaceSidebarChange,
  defaultTeamSpaceSidebar,
  MATRIX_TEAM_SPACE_SIDEBAR_ACCOUNT_DATA_PREFIX,
  parseTeamSpaceSidebarRecord,
  type TeamSpaceSidebarChange,
  type TeamSpaceSidebarSnapshot
} from '../../shared/matrix-team-space-sidebar'

import { joinedTeamSpaceRoom } from './drafts'
import { markMatrixRoomUnread } from './message-commands'

/**
 * The person's Team Space sidebar categories: one private account-data record per company (an opaque,
 * hashed event type, as drafts use, so no company id shows in the type). Changes are serialised on
 * this device and applied to a freshly read record, then confirmed, so a change made on the phone a
 * moment earlier is kept rather than overwritten.
 */
export function matrixTeamSpaceSidebar(client: MatrixClient, active: () => boolean, now: () => number = Date.now) {
  let tail = Promise.resolve()

  const fresh = (eventType: string) => client.http
    .authedRequest<unknown>(Method.Get, `/user/${encodeURIComponent(client.getSafeUserId())}/account_data/${eventType}`)
    .catch(error => {
      if (error?.errcode === 'M_NOT_FOUND') {return undefined}

      throw error
    })

  const requireActive = () => {
    if (!active()) {throw new Error('matrix_team_space_sidebar_stale')}
  }

  const changeOne = async (companyId: string, change: TeamSpaceSidebarChange) => {
    requireActive()
    const eventType = await matrixTargetAccountDataType(MATRIX_TEAM_SPACE_SIDEBAR_ACCOUNT_DATA_PREFIX, companyId)
    const raw = await fresh(eventType)
    const stored = raw === undefined ? defaultTeamSpaceSidebar(companyId) : parseTeamSpaceSidebarRecord(raw)

    // Someone else's or a newer client's record is never overwritten by one this device can't read.
    if (!stored || stored.company_id !== companyId) {throw new Error('matrix_team_space_sidebar_readonly')}

    const next = applyTeamSpaceSidebarChange(stored, change, now())

    if (next === stored) {return}

    requireActive()
    await (client.setAccountDataRaw as (type: string, content: unknown) => Promise<unknown>)(eventType, next)
    requireActive()
    const confirmed = parseTeamSpaceSidebarRecord(await fresh(eventType))

    // The whole record is compared, not only its revision: another device that wrote the same incremented revision
    // with different content in between is a conflict, never a silent loss of either change.
    if (confirmed?.revision !== next.revision || confirmed.company_id !== companyId ||
      JSON.stringify(confirmed) !== JSON.stringify(parseTeamSpaceSidebarRecord(next))) {
      throw new Error('matrix_team_space_sidebar_conflict')
    }
  }

  /** One change, applied again on top of the record as it now is when another device won a race (once). */
  const changeWithRetry = async (companyId: string, change: TeamSpaceSidebarChange) => {
    try {
      await changeOne(companyId, change)
    } catch (error) {
      if (!(error instanceof Error) || error.message !== 'matrix_team_space_sidebar_conflict') {throw error}

      await changeOne(companyId, change)
    }
  }

  return {
    snapshot(ready: boolean): TeamSpaceSidebarSnapshot {
      const records = [...client.store.accountData.entries()]
        .filter(([type]) => type.startsWith(MATRIX_TEAM_SPACE_SIDEBAR_ACCOUNT_DATA_PREFIX))
        .map(([, event]) => parseTeamSpaceSidebarRecord(event.getContent()))
        .filter(value => value !== null)

      return { records, writable: ready }
    },

    change(companyId: string, change: TeamSpaceSidebarChange): Promise<void> {
      const result = tail.then(() => changeWithRetry(companyId, change), () => changeWithRetry(companyId, change))
      tail = result.then(() => undefined, () => undefined)

      return result
    }
  }
}

/**
 * Mattermost's "Mark category as read" (and a row's Mark as Read): each joined Team Space room is read
 * up to its newest event through the existing Mark as read path (a private receipt, so badges clear
 * on every device without changing what other people see) and its unread mark is cleared. A room
 * that is not a joined Team Space room is skipped, never read.
 */
export async function markTeamSpaceRoomsRead(client: MatrixClient, roomIds: readonly string[]): Promise<number> {
  let read = 0

  for (const id of roomIds) {
    const room = client.getRoom(id)

    if (!joinedTeamSpaceRoom(room)) {continue}

    await markMatrixRoomUnread(client, room, false)
    read += 1
  }

  return read
}
