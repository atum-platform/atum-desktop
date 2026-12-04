import { MATRIX_ROOM_PREVIEW_MAX, type MatrixCachedRosterRow, type MatrixRoomPreview } from './matrix'

export const MATRIX_CACHED_ROSTER_LIMIT = 100

const SLOTS = ['chat', 'request', 'founder', 'app']
const PREVIEWS = ['text', 'image', 'video', 'audio', 'file', 'sticker', 'deleted', 'unreadable']
const USER_ID = /^@[^:\s]+:\S+$/u
const ROOM_ID = /^![^:\s]+:\S+$/u

const short = (max: number) => (value: unknown) => typeof value === 'string' && value.length <= max
const user = (value: unknown) => short(255)(value) && USER_ID.test(value as string)
const count = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0
const flag = (value: unknown) => value === true
const absentOr = (value: unknown, valid: (value: unknown) => boolean) => value === undefined || valid(value)

function validPreview(value: unknown): value is MatrixRoomPreview {
  const row = value as Partial<MatrixRoomPreview> | null

  return Boolean(
    row && typeof row === 'object' && PREVIEWS.includes(String(row.kind)) && typeof row.own === 'boolean' &&
      count(row.at) && absentOr(row.text, short(MATRIX_ROOM_PREVIEW_MAX)) && absentOr(row.sender, short(100))
  )
}

const FIELDS: Record<keyof MatrixCachedRosterRow, (value: unknown) => boolean> = {
  roomId: value => short(255)(value) && ROOM_ID.test(value as string),
  slot: value => SLOTS.includes(String(value)),
  name: short(200),
  appId: short(200),
  partner: user,
  inviterId: user,
  inviterName: short(200),
  peerAvatarMxc: short(1024),
  direct: flag,
  encrypted: flag,
  favourite: flag,
  lowPriority: flag,
  muted: flag,
  preview: validPreview,
  unreadNotifications: count,
  highlights: count,
  unread: flag,
  markedUnread: flag
}

const REQUIRED = new Set(['roomId', 'slot', 'name'])

function cachedRow(value: unknown): MatrixCachedRosterRow | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null
  }

  const row = value as Record<string, unknown>

  const valid = Object.entries(FIELDS).every(([key, test]) =>
    REQUIRED.has(key) ? test(row[key]) : absentOr(row[key], test)
  )

  if (!valid) {
    return null
  }

  const kept = Object.fromEntries(Object.keys(FIELDS).flatMap(key => (row[key] === undefined ? [] : [[key, row[key]]])))
  const { preview, ...rest } = kept as unknown as MatrixCachedRosterRow
  // Decrypted words stay in the SDK's store: an encrypted room keeps only what kind of message it was.
  const words = preview && !rest.encrypted ? { text: preview.text, sender: preview.sender } : {}

  return {
    ...rest,
    ...(preview
      ? {
          preview: {
            kind: preview.kind,
            own: preview.own,
            at: preview.at,
            ...(words.text ? { text: words.text } : {}),
            ...(words.sender ? { sender: words.sender } : {})
          }
        }
      : {})
  }
}

/** Display rows from the renderer or from disk. Any malformed row makes the whole list a miss. */
export function parseMatrixCachedRoster(value: unknown): MatrixCachedRosterRow[] | undefined {
  if (!Array.isArray(value) || value.length > MATRIX_CACHED_ROSTER_LIMIT) {
    return undefined
  }

  const rows = value.map(cachedRow)

  return rows.every(row => row !== null) ? (rows as MatrixCachedRosterRow[]) : undefined
}
