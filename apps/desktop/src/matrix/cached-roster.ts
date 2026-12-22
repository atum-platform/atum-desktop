import { MATRIX_ROOM_PREVIEW_MAX, type MatrixCachedRosterRow, type MatrixRoom } from '../../shared/matrix'
import { MATRIX_ASSISTANT_ROOM_TYPE } from '../../shared/matrix-assistant-room'
import { MATRIX_CACHED_ROSTER_LIMIT } from '../../shared/matrix-roster-cache'

import { directPartner } from './people'
import type { MatrixRosterApp, MatrixRosterProjection } from './roster-model'

export type MatrixRosterChatEntry = { kind: 'room'; room: MatrixRoom } | ({ kind: 'app' } & MatrixRosterApp)

const clip = (value: string | undefined, max: number) => (value ? value.slice(0, max) : undefined)
const COPY_KEYS = ['inviterId', 'inviterName', 'peerAvatarMxc', 'direct', 'favourite', 'lowPriority', 'muted', 'unreadNotifications', 'highlights', 'unread', 'markedUnread'] as const

function cachedRow(room: MatrixRoom, slot: MatrixCachedRosterRow['slot'], name: string, self: string | undefined, appId?: string, partnerOverride?: string): MatrixCachedRosterRow {
  const preview = room.preview
  const fields = {
    appId,
    partner: partnerOverride ?? (self ? directPartner(room, self) : undefined),
    inviterId: room.inviterId,
    inviterName: clip(room.inviterName, 200),
    peerAvatarMxc: room.peerAvatarMxc && room.peerAvatarMxc.length <= 1024 ? room.peerAvatarMxc : undefined,
    direct: room.direct || undefined, encrypted: room.encrypted || undefined, favourite: room.favourite || undefined,
    lowPriority: room.lowPriority || undefined, muted: room.muted || undefined,
    preview: preview && {
      kind: preview.kind, own: preview.own, at: preview.at,
      ...(!room.encrypted && preview.text ? { text: clip(preview.text, MATRIX_ROOM_PREVIEW_MAX) } : {}),
      ...(!room.encrypted && preview.sender ? { sender: clip(preview.sender, 100) } : {})
    },
    unreadNotifications: room.unreadNotifications || undefined, highlights: room.highlights || undefined,
    unread: room.unread || undefined, markedUnread: room.markedUnread || undefined
  }
  return {
    roomId: room.id, slot, name: name.slice(0, 200),
    ...(Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as Partial<MatrixCachedRosterRow>)
  }
}

export function matrixCachedRosterRows(projection: MatrixRosterProjection, entries: readonly MatrixRosterChatEntry[], title: (room: MatrixRoom) => string, self: string | undefined): MatrixCachedRosterRow[] {
  const founder = projection.founder
  const agentRows = projection.groups.flatMap(g => g.rooms.map(r => cachedRow(r, 'chat', title(r), self, undefined, g.agent.userId)))
  const agentRoomIds = new Set(agentRows.map(r => r.roomId))
  return [
    ...projection.requests.slice(0, 20).map(r => cachedRow(r, 'request', title(r), self)),
    ...agentRows,
    ...(founder ? [cachedRow(founder, 'founder', title(founder), self)] : []),
    ...entries.flatMap(e =>
      e.kind === 'room'
        ? (e.room.id === founder?.id || agentRoomIds.has(e.room.id) ? [] : [cachedRow(e.room, 'chat', title(e.room), self)])
        : e.room ? [cachedRow(e.room, 'app', title(e.room), self, e.app.app_id)] : []
    )
  ].slice(0, MATRIX_CACHED_ROSTER_LIMIT)
}

function cachedRoom(row: MatrixCachedRosterRow, self: string | undefined, order: number): MatrixRoom {
  const people = row.partner && self ? [self, row.partner] : row.inviterId ? [row.inviterId] : []
  return {
    id: row.roomId, name: row.name, title: row.name, membership: row.slot === 'request' ? 'invite' : 'join',
    encrypted: Boolean(row.encrypted), lastActiveAt: order,
    ...(people.length ? { participants: people.map(userId => ({ userId, membership: 'join' })) } : {}),
    ...Object.fromEntries(COPY_KEYS.flatMap(k => (row[k] === undefined ? [] : [[k, row[k]]]))),
    ...(row.preview ? { preview: row.encrypted && row.preview.kind === 'text' ? { kind: 'unreadable' as const, own: row.preview.own, at: row.preview.at } : row.preview } : {})
  }
}

export function matrixCachedRosterProjection(live: MatrixRosterProjection, rows: readonly MatrixCachedRosterRow[], self: string | undefined): MatrixRosterProjection {
  const rooms = rows.map((r, i) => cachedRoom(r, self, rows.length - i))
  const slot = (name: MatrixCachedRosterRow['slot']) => rooms.filter((_, i) => rows[i]!.slot === name)
  const founder = slot('founder')[0]
  const appRooms = new Map(rows.flatMap((r, i) => (r.slot === 'app' && r.appId ? [[r.appId, rooms[i]!]] : [])))
  const matchedApps = new Set((live.apps ?? []).map(e => e.app.app_id))
  const unmatchedApps = rooms.filter((_, i) => rows[i]!.slot === 'app' && (!rows[i]!.appId || !matchedApps.has(rows[i]!.appId!)))
  const agentRoomIndexes = new Set<number>()
  const groups = live.groups.map(group => {
    if (group.rooms.length > 0) { return group }
    const cachedAgentRooms: MatrixRoom[] = []
    rows.forEach((row, i) => {
      if (row.slot === 'chat' && row.partner === group.agent.userId) {
        agentRoomIndexes.add(i)
        const restored = rooms[i]!
        cachedAgentRooms.push({ ...restored, roomType: MATRIX_ASSISTANT_ROOM_TYPE, assistant: true, agentPrincipal: group.agent.principal, plainAgent: !restored.encrypted })
      }
    })
    return cachedAgentRooms.length > 0 ? { ...group, rooms: cachedAgentRooms } : group
  })
  const chatRooms = rooms.filter((_, i) => rows[i]!.slot === 'chat' && !agentRoomIndexes.has(i))
  const { founderDraft, ...rest } = live
  return {
    ...rest, groups, requests: slot('request'), rest: [...chatRooms, ...unmatchedApps, ...(founder ? [founder] : [])],
    ...(founder ? { founder } : founderDraft ? { founderDraft } : {}),
    ...(live.apps ? { apps: live.apps.map(e => (appRooms.has(e.app.app_id) ? { ...e, room: appRooms.get(e.app.app_id) } : e)) } : {})
  }
}
