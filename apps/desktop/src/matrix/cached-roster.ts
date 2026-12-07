import { MATRIX_ROOM_PREVIEW_MAX, type MatrixCachedRosterRow, type MatrixRoom } from '../../shared/matrix'
import { MATRIX_ASSISTANT_ROOM_TYPE } from '../../shared/matrix-assistant-room'
import { MATRIX_CACHED_ROSTER_LIMIT } from '../../shared/matrix-roster-cache'

import { directPartner } from './people'
import type { MatrixRosterApp, MatrixRosterProjection } from './roster-model'

export type MatrixRosterChatEntry = ({ kind: 'room'; room: MatrixRoom } | ({ kind: 'app' } & MatrixRosterApp))

const clip = (value: string | undefined, max: number) => (value ? value.slice(0, max) : undefined)

function cachedRow(
  room: MatrixRoom,
  slot: MatrixCachedRosterRow['slot'],
  name: string,
  self: string | undefined,
  appId?: string,
  partnerOverride?: string
): MatrixCachedRosterRow {
  const partner = partnerOverride ?? (self ? directPartner(room, self) : undefined)
  const preview = room.preview
  const fields = {
    appId,
    partner,
    inviterId: room.inviterId,
    inviterName: clip(room.inviterName, 200),
    peerAvatarMxc: room.peerAvatarMxc && room.peerAvatarMxc.length <= 1024 ? room.peerAvatarMxc : undefined,
    direct: room.direct || undefined,
    encrypted: room.encrypted || undefined,
    favourite: room.favourite || undefined,
    lowPriority: room.lowPriority || undefined,
    muted: room.muted || undefined,
    // Decrypted words never leave the renderer or reach disk: encrypted rooms keep only the kind/time.
    preview: preview && {
      kind: preview.kind,
      own: preview.own,
      at: preview.at,
      ...(!room.encrypted && preview.text ? { text: clip(preview.text, MATRIX_ROOM_PREVIEW_MAX) } : {}),
      ...(!room.encrypted && preview.sender ? { sender: clip(preview.sender, 100) } : {})
    },
    unreadNotifications: room.unreadNotifications || undefined,
    highlights: room.highlights || undefined,
    unread: room.unread || undefined,
    markedUnread: room.markedUnread || undefined
  }

  return {
    roomId: room.id,
    slot,
    name: name.slice(0, 200),
    ...(Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as Partial<MatrixCachedRosterRow>)
  }
}

/** What the live roster draws for assistants, chats and requests, in its own order, for the next cold launch. */
export function matrixCachedRosterRows(
  projection: MatrixRosterProjection,
  entries: readonly MatrixRosterChatEntry[],
  title: (room: MatrixRoom) => string,
  self: string | undefined
): MatrixCachedRosterRow[] {
  const founder = projection.founder
  const agentRows = projection.groups.flatMap(group =>
    group.rooms.map(room => cachedRow(room, 'chat', title(room), self, undefined, group.agent.userId))
  )
  const agentRoomIds = new Set(agentRows.map(row => row.roomId))

  return [
    ...projection.requests.slice(0, 20).map(room => cachedRow(room, 'request', title(room), self)),
    ...agentRows,
    ...(founder ? [cachedRow(founder, 'founder', title(founder), self)] : []),
    ...entries.flatMap(entry =>
      entry.kind === 'room'
        ? entry.room.id === founder?.id || agentRoomIds.has(entry.room.id)
          ? []
          : [cachedRow(entry.room, 'chat', title(entry.room), self)]
        : entry.room
          ? [cachedRow(entry.room, 'app', title(entry.room), self, entry.app.app_id)]
          : []
    )
  ].slice(0, MATRIX_CACHED_ROSTER_LIMIT)
}

/** A saved row as the read-only room its live row was drawn from; its place sets its recency. */
function cachedRoom(row: MatrixCachedRosterRow, self: string | undefined, order: number): MatrixRoom {
  const people = row.partner && self ? [self, row.partner] : row.inviterId ? [row.inviterId] : []

  return {
    id: row.roomId,
    name: row.name,
    title: row.name,
    membership: row.slot === 'request' ? 'invite' : 'join',
    encrypted: Boolean(row.encrypted),
    lastActiveAt: order,
    ...(people.length ? { participants: people.map(userId => ({ userId, membership: 'join' })) } : {}),
    ...Object.fromEntries(
      (
        [
          'inviterId', 'inviterName', 'peerAvatarMxc', 'direct', 'favourite', 'lowPriority', 'muted',
          'unreadNotifications', 'highlights', 'unread', 'markedUnread'
        ] as const
      ).flatMap(key => (row[key] === undefined ? [] : [[key, row[key]]]))
    ),
    ...(row.preview ? {
      preview: row.encrypted && row.preview.kind === 'text'
        ? { kind: 'unreadable' as const, own: row.preview.own, at: row.preview.at }
        : row.preview
    } : {})
  }
}

/** The live projection with its room-backed slots filled from the saved rows, before the first sync. */
export function matrixCachedRosterProjection(
  live: MatrixRosterProjection,
  rows: readonly MatrixCachedRosterRow[],
  self: string | undefined
): MatrixRosterProjection {
  const rooms = rows.map((row, index) => cachedRoom(row, self, rows.length - index))
  const slot = (name: MatrixCachedRosterRow['slot']) => rooms.filter((_, index) => rows[index]!.slot === name)
  const founder = slot('founder')[0]
  const appRooms = new Map(rows.flatMap((row, index) => (row.slot === 'app' && row.appId ? [[row.appId, rooms[index]!]] : [])))
  const matchedApps = new Set((live.apps ?? []).map(entry => entry.app.app_id))
  const unmatchedApps = rooms.filter((_, index) => rows[index]!.slot === 'app' && (!rows[index]!.appId || !matchedApps.has(rows[index]!.appId!)))

  const agentRoomIndexes = new Set<number>()
  const groups = live.groups.map(group => {
    if (group.rooms.length > 0) {
      return group
    }

    const cachedAgentRooms: MatrixRoom[] = []
    rows.forEach((row, index) => {
      if (row.slot === 'chat' && row.partner === group.agent.userId) {
        agentRoomIndexes.add(index)
        const restored = rooms[index]!
        cachedAgentRooms.push({
          ...restored,
          roomType: MATRIX_ASSISTANT_ROOM_TYPE,
          assistant: true,
          agentPrincipal: group.agent.principal,
          plainAgent: !restored.encrypted
        })
      }
    })

    return cachedAgentRooms.length > 0 ? { ...group, rooms: cachedAgentRooms } : group
  })

  const chatRooms = rooms.filter((_, index) => rows[index]!.slot === 'chat' && !agentRoomIndexes.has(index))
  const { founderDraft, ...rest } = live

  return {
    ...rest,
    groups,
    requests: slot('request'),
    rest: [...chatRooms, ...unmatchedApps, ...(founder ? [founder] : [])],
    ...(founder ? { founder } : founderDraft ? { founderDraft } : {}),
    ...(live.apps
      ? { apps: live.apps.map(entry => (appRooms.has(entry.app.app_id) ? { ...entry, room: appRooms.get(entry.app.app_id) } : entry)) }
      : {})
  }
}
