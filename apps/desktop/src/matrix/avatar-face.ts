import { useStore } from '@nanostores/react'
import { atom } from 'nanostores'

import type { MatrixRoom, MatrixSnapshot } from '../../shared/matrix'

/**
 * The one avatar shape rule (STYLE.md §5, owner 2026-11-29): an app wears a squircle everywhere;
 * a person or an assistant wears a circle. A face says which with `data-face="app"`; the stylesheet
 * draws that one attribute (`.atum-avatar[data-face='app']`), so no surface picks its own radius.
 */
export type AvatarFace = 'app' | undefined

/**
 * The Matrix users that are apps, each with its catalog accent (or null): each catalog app's
 * official chat identity, and the bot of every app-bot chat the SDK has read. Kind data only
 * (never an app's slug or name), so a new app is a squircle the moment the catalog or its chat
 * names it.
 */
export function matrixAppFaceUsers(snapshot: Pick<MatrixSnapshot, 'apps' | 'rooms'>): ReadonlyMap<string, string | null> {
  const users = new Map<string, string | null>()

  for (const app of snapshot.apps?.apps ?? []) {
    if (app.bot?.user_id) {
      users.set(app.bot.user_id, app.accent ?? null)
    }
  }

  for (const room of snapshot.rooms ?? []) {
    if (room.appBot?.botUserId && !users.has(room.appBot.botUserId)) {
      users.set(room.appBot.botUserId, null)
    }
  }

  return users
}

export const $matrixAppFaceUsers = atom<ReadonlyMap<string, string | null>>(new Map())

/** Follows the window's snapshot; a snapshot that names the same apps changes nothing. */
export function bindMatrixAppFacesFromSnapshot(snapshot: Pick<MatrixSnapshot, 'apps' | 'rooms'>) {
  const next = matrixAppFaceUsers(snapshot)
  const current = $matrixAppFaceUsers.get()

  if (next.size === current.size && [...next].every(([user, accent]) => current.has(user) && current.get(user) === accent)) {
    return
  }

  $matrixAppFaceUsers.set(next)
}

/** The face a Matrix user wears: `app` for an app's chat identity, else a person's circle. */
export function matrixAvatarFace(userId: string, appUsers: ReadonlyMap<string, string | null>): AvatarFace {
  return appUsers.has(userId) ? 'app' : undefined
}

/**
 * A chat's own face: an app's when it is an app's bot chat, by the SDK's marker or because its
 * one other member is an app's chat identity. Groups keep their group face.
 */
export function matrixRoomAvatarFace(
  room: Pick<MatrixRoom, 'appBot' | 'direct' | 'participants'>,
  appUsers: ReadonlyMap<string, string | null>
): AvatarFace {
  if (room.appBot) {
    return 'app'
  }

  return room.direct && room.participants?.some(member => appUsers.has(member.userId)) ? 'app' : undefined
}

export function useMatrixAvatarFace(userId: string): { face: AvatarFace; accent: string | null } {
  const appUsers = useStore($matrixAppFaceUsers)

  return { face: matrixAvatarFace(userId, appUsers), accent: appUsers.get(userId) ?? null }
}
