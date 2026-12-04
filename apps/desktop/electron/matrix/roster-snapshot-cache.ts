import { MATRIX_ROOM_PREVIEW_MAX, type MatrixCachedRosterRow, type MatrixSnapshot } from '../../shared/matrix'
import { isTeamSpaceRoom } from '../../shared/matrix-company-channel-room'
import { MATRIX_NOTES_SELF_ROOM_TYPE } from '../../shared/matrix-notes-self'
import { matrixProfileMxc } from '../../shared/matrix-profile'
import type { EncryptedStore } from '../encrypted-store'

const KEY = 'roster-v1'
const LIMIT = 100

function displayRows(snapshot: MatrixSnapshot): MatrixCachedRosterRow[] {
  const assistants = new Set<string>()

  return snapshot.rooms
    .filter(
      room =>
        ['join', 'invite'].includes(room.membership) &&
        !isTeamSpaceRoom(room) &&
        !room.appBot?.hidden &&
        (room.roomType !== MATRIX_NOTES_SELF_ROOM_TYPE || snapshot.notesSelf?.roomId === room.id)
    )
    .toSorted(
      (a, b) =>
        Number(Boolean(b.favourite)) - Number(Boolean(a.favourite)) || (b.lastActiveAt ?? 0) - (a.lastActiveAt ?? 0)
    )
    .flatMap((room): MatrixCachedRosterRow[] => {
      const request = room.membership === 'invite'
      const principal = request ? undefined : room.agentPrincipal
      const agent = principal ? snapshot.agents?.find(each => each.principal === principal) : undefined

      if (principal && assistants.has(principal)) {
        return []
      }

      if (principal) {
        assistants.add(principal)
      }

      const avatarMxc = matrixProfileMxc(room.peerAvatarMxc ?? room.roomAvatarMxc)
      const preview = request ? undefined : room.preview

      return [
        {
          roomId: room.id,
          name: (agent?.name || room.title || room.name || room.firstLine || '').slice(0, 200),
          ...(avatarMxc ? { avatarMxc } : {}),
          ...(preview
            ? {
                preview: {
                  kind: preview.kind,
                  own: preview.own,
                  at: preview.at,
                  ...(preview.text ? { text: preview.text.slice(0, MATRIX_ROOM_PREVIEW_MAX) } : {}),
                  ...(preview.sender ? { sender: preview.sender.slice(0, 100) } : {})
                }
              }
            : {}),
          unreadCount: request
            ? 0
            : Math.max(room.unreadNotifications ?? 0, room.highlights ?? 0, room.markedUnread || room.unread ? 1 : 0),
          category: request
            ? 'request'
            : principal
              ? 'assistant'
              : room.id === snapshot.notesSelf?.roomId
                ? 'notes'
                : 'chat'
        }
      ]
    })
    .slice(0, LIMIT)
}

/** One encrypted slot per installation. Scope changes erase it before the next account can read. */
export class MatrixRosterSnapshotCache {
  private saved?: { scope: string; rows: MatrixCachedRosterRow[] }
  private serialized: string | null

  constructor(private readonly store: Pick<EncryptedStore, 'getItem' | 'setItem' | 'removeItem'>) {
    this.serialized = store.getItem(KEY)

    try {
      const saved = this.serialized ? JSON.parse(this.serialized) : null

      if (typeof saved?.scope === 'string' && Array.isArray(saved.rows) && saved.rows.length <= LIMIT) {
        this.saved = saved
      }
    } catch {
      // A damaged cache is a miss. The next healthy sync replaces it.
    }
  }

  update(snapshot: MatrixSnapshot): readonly MatrixCachedRosterRow[] | undefined {
    const scope =
      snapshot.identity && snapshot.homeserver
        ? JSON.stringify([snapshot.homeserver, snapshot.identity.userId])
        : undefined

    if (
      snapshot.state === 'signed_out' ||
      snapshot.state === 'signing_in' ||
      (scope && this.saved && scope !== this.saved.scope)
    ) {
      this.saved = undefined
      this.serialized = null

      try {
        this.store.removeItem(KEY)
      } catch {
        // Storage failures cannot interrupt sign-out or allow in-memory reuse across accounts.
      }
    }

    if (!scope || snapshot.state === 'signed_out' || snapshot.state === 'signing_in') {
      return undefined
    }

    if (snapshot.state === 'ready') {
      if (!snapshot.degraded && !snapshot.error) {
        const saved = { scope, rows: displayRows(snapshot) }
        const serialized = JSON.stringify(saved)
        this.saved = saved

        if (serialized !== this.serialized) {
          try {
            this.store.setItem(KEY, serialized)
            this.serialized = serialized
          } catch {
            // The live roster stays usable even if the cache cannot be persisted.
          }
        }
      }

      return undefined
    }

    return this.saved?.scope === scope && this.saved.rows.length ? this.saved.rows : undefined
  }
}
