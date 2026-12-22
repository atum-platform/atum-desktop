import type { MatrixRoom } from '../../shared/matrix'

import type { MatrixRosterCopy } from './roster-copy'

export type MatrixRosterBadge =
  | { kind: 'mention'; count: number }
  | { kind: 'count'; count: number }
  | { kind: 'dot'; tone: 'marked' | 'activity' }
  | null

export interface MatrixRosterCounts { notifications: number; highlights: number; activity: boolean; marked: boolean; muted: boolean }

export const matrixRoomCounts = (room: MatrixRoom): MatrixRosterCounts => ({
  notifications: Math.max(0, room.unreadNotifications ?? 0),
  highlights: Math.max(0, room.highlights ?? 0),
  activity: Boolean(room.unread),
  marked: Boolean(room.markedUnread),
  muted: Boolean(room.muted)
})

export const matrixAgentCounts = (rooms: readonly MatrixRoom[]): MatrixRosterCounts =>
  rooms.map(matrixRoomCounts).reduce<MatrixRosterCounts>((t, r) => ({
    notifications: t.notifications + (r.muted ? r.highlights : r.notifications),
    highlights: t.highlights + r.highlights,
    activity: t.activity || r.activity || (r.muted && r.notifications > 0),
    marked: t.marked || r.marked,
    muted: false
  }), { notifications: 0, highlights: 0, activity: false, marked: false, muted: false })

export function matrixRosterBadge(counts: MatrixRosterCounts): MatrixRosterBadge {
  const notifications = counts.muted ? counts.highlights : counts.notifications
  if (counts.highlights > 0) { return { kind: 'mention', count: Math.max(notifications, counts.highlights) } }
  if (notifications > 0) { return { kind: 'count', count: notifications } }
  if (counts.marked) { return { kind: 'dot', tone: 'marked' } }
  return counts.activity || counts.notifications > 0 ? { kind: 'dot', tone: 'activity' } : null
}

export const withoutQuietActivity = (badge: MatrixRosterBadge): MatrixRosterBadge =>
  badge?.kind === 'dot' && badge.tone === 'activity' ? null : badge

export const matrixAgentRosterBadge = (rooms: readonly MatrixRoom[]) => withoutQuietActivity(matrixRosterBadge(matrixAgentCounts(rooms)))
export const matrixRosterBadgeCount = (count: number) => (count > 99 ? '99+' : String(count))
export const matrixRoomHasUnread = (room: MatrixRoom) => matrixRosterBadge(matrixRoomCounts(room)) !== null

export const matrixAgentConversationRoom = <T extends MatrixRoom>(rooms: readonly T[], main: string | undefined): T | undefined =>
  main ? (rooms.find(r => r.id === main) ?? rooms[0]) : (rooms.find(matrixRoomHasUnread) ?? rooms[0])

export function matrixRosterPreview(room: Pick<MatrixRoom, 'preview' | 'assistant' | 'direct'>, copy: MatrixRosterCopy, deleted: string): string | undefined {
  const preview = room.preview
  if (!preview) { return undefined }
  const said = {
    text: preview.text ?? '', file: preview.text ? copy.fileNamed(preview.text) : copy.file,
    image: copy.photo, video: copy.video, audio: copy.audio, sticker: copy.sticker, deleted, unreadable: copy.waiting
  }[preview.kind]
  if (!said) { return undefined }
  if (preview.kind === 'deleted' || preview.kind === 'unreadable') { return said }
  if (preview.own) { return copy.byline(copy.you, said) }
  return !room.direct && !room.assistant && preview.sender ? copy.byline(preview.sender, said) : said
}
