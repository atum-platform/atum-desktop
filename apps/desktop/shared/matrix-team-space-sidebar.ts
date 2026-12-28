/**
 * Team Space sidebar categories (Mattermost's "Customize your channel sidebar", audit gap 10).
 *
 * One private Matrix account-data record per person and company holds the categories, their order,
 * sorting, mute and collapse, plus the Direct Messages "Show" limit. The record only organises: it
 * never grants or removes access. A room the platform no longer lists for this person simply stops
 * appearing, wherever the record files it. `m.favourite` stays the source of Favorites, so a
 * favourite set on the phone or in a channel's menu lands there too.
 *
 * The record is keyed by Matrix room id, which every client (desktop and phone) already knows.
 */
import * as z from 'zod'

export const MATRIX_TEAM_SPACE_SIDEBAR_ACCOUNT_DATA_PREFIX = 'com.atum.team_space.sidebar.'
export const TEAM_SPACE_SIDEBAR_VERSION = 1
/** Category names are short labels; an emoji prefix still fits (Mattermost's own guidance). */
export const TEAM_SPACE_CATEGORY_NAME_MAX = 40
export const TEAM_SPACE_CATEGORIES_MAX = 50
export const TEAM_SPACE_CATEGORY_ROOMS_MAX = 500
/** Mattermost's "Number of direct messages to show": all, 10, 15, 20 or 40. */
export const TEAM_SPACE_DM_LIMITS = [0, 10, 15, 20, 40] as const

export type TeamSpaceDmLimit = (typeof TEAM_SPACE_DM_LIMITS)[number]
export type TeamSpaceCategoryKind = 'favorites' | 'channels' | 'direct_messages' | 'custom'
export type TeamSpaceCategorySorting = 'alpha' | 'recent' | 'manual'

export interface TeamSpaceCategory {
  id: string
  kind: TeamSpaceCategoryKind
  /** Only a custom category has a name of its own; the three defaults are named by the client. */
  name?: string
  sorting: TeamSpaceCategorySorting
  muted: boolean
  collapsed: boolean
  /**
   * A custom category: the rooms filed in it, in manual order. A default category: only its manual
   * order (membership there comes from the room itself).
   */
  room_ids: string[]
}

export interface TeamSpaceSidebarRecord {
  version: typeof TEAM_SPACE_SIDEBAR_VERSION
  revision: number
  company_id: string
  updated_at: number
  categories: TeamSpaceCategory[]
  dm_limit: TeamSpaceDmLimit
}

export interface TeamSpaceSidebarSnapshot {
  /** Every company's record this account holds; the renderer picks the selected company's. */
  records: TeamSpaceSidebarRecord[]
  writable: boolean
}

const ROOM_ID = /^![!-9;-~]{1,255}:[!-~]{1,255}$/u
const CATEGORY_ID = /^[A-Za-z0-9_-]{1,64}$/u
const COMPANY_ID = /^[A-Za-z0-9_-][A-Za-z0-9_.:-]{0,127}$/u

/** A category name as stored: one line, trimmed, bounded, no control characters. */
export function teamSpaceCategoryName(value: string): string {
  return [...value.replace(/\p{Cc}/gu, ' ').replace(/\s+/gu, ' ').trim()].slice(0, TEAM_SPACE_CATEGORY_NAME_MAX).join('')
}

const zRoomId = z.string().regex(ROOM_ID)
const zCategoryId = z.string().regex(CATEGORY_ID)
const zSafeNonNegInt = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER)
const zSorting = z.enum(['alpha', 'recent', 'manual'])
const zDmLimit = z.union([z.literal(0), z.literal(10), z.literal(15), z.literal(20), z.literal(40)])

const zUniqueRoomIds = z
  .array(zRoomId)
  .max(TEAM_SPACE_CATEGORY_ROOMS_MAX)
  .refine(rooms => new Set(rooms).size === rooms.length)

const CategorySchema = z
  .object({
    id: zCategoryId,
    kind: z.enum(['favorites', 'channels', 'direct_messages', 'custom']),
    name: z.string().optional(),
    sorting: zSorting,
    muted: z.boolean(),
    collapsed: z.boolean(),
    room_ids: zUniqueRoomIds
  })
  .refine(cat => {
    if (cat.kind === 'custom') {
      return typeof cat.name === 'string' && cat.name.length > 0 && teamSpaceCategoryName(cat.name) === cat.name
    }

    if (cat.name !== undefined) {
      return false
    }

    // Direct Messages sorts alphabetically or by activity only, and it is never muted (Mattermost).
    return cat.kind !== 'direct_messages' || (cat.sorting !== 'manual' && !cat.muted)
  })
  .transform((cat): TeamSpaceCategory => ({
    id: cat.id,
    kind: cat.kind,
    ...(cat.kind === 'custom' ? { name: cat.name! } : {}),
    sorting: cat.sorting,
    muted: cat.muted,
    collapsed: cat.collapsed,
    room_ids: [...cat.room_ids]
  }))

const SidebarRecordSchema = z
  .object({
    version: z.literal(TEAM_SPACE_SIDEBAR_VERSION),
    revision: zSafeNonNegInt,
    company_id: z.string().regex(COMPANY_ID),
    updated_at: zSafeNonNegInt,
    categories: z.array(CategorySchema).max(TEAM_SPACE_CATEGORIES_MAX + 3),
    dm_limit: zDmLimit
  })
  .refine(row => {
    const list = row.categories
    const kinds = list.map(category => category.kind)

    if (
      new Set(list.map(category => category.id)).size !== list.length ||
      (['favorites', 'channels', 'direct_messages'] as const).some(kind => kinds.filter(v => v === kind).length !== 1) ||
      kinds.filter(kind => kind === 'custom').length > TEAM_SPACE_CATEGORIES_MAX
    ) {
      return false
    }

    // A room is filed in one custom category at most.
    const filed = list.filter(category => category.kind === 'custom').flatMap(category => category.room_ids)

    return new Set(filed).size === filed.length
  })

/** Strict reader: a malformed record is refused whole, never half-trusted. */
export function parseTeamSpaceSidebarRecord(value: unknown): TeamSpaceSidebarRecord | null {
  const parsed = SidebarRecordSchema.safeParse(value)

  return parsed.success ? (parsed.data as TeamSpaceSidebarRecord) : null
}

/** Mattermost's default sidebar: Favorites, Channels (A–Z), Direct Messages (most recent first). */
export function defaultTeamSpaceSidebar(companyId: string): TeamSpaceSidebarRecord {
  return {
    version: TEAM_SPACE_SIDEBAR_VERSION,
    revision: 0,
    company_id: companyId,
    updated_at: 0,
    categories: [
      { id: 'favorites', kind: 'favorites', sorting: 'manual', muted: false, collapsed: false, room_ids: [] },
      { id: 'channels', kind: 'channels', sorting: 'alpha', muted: false, collapsed: false, room_ids: [] },
      { id: 'direct_messages', kind: 'direct_messages', sorting: 'recent', muted: false, collapsed: false, room_ids: [] }
    ],
    dm_limit: 0
  }
}

/** The company's record from a snapshot, or the default when this account has none yet. */
export function teamSpaceSidebarFor(snapshot: TeamSpaceSidebarSnapshot | undefined, companyId: string): TeamSpaceSidebarRecord {
  return snapshot?.records.find(value => value.company_id === companyId) ?? defaultTeamSpaceSidebar(companyId)
}

// ---------------------------------------------------------------------------------------------
// Changes. Each is pure: the SDK writes the result only if the stored revision is still the one
// the change was computed from, so two devices never silently drop each other's change.
// ---------------------------------------------------------------------------------------------

function touch(value: TeamSpaceSidebarRecord, categories: TeamSpaceCategory[], at: number,
  extra: Partial<TeamSpaceSidebarRecord> = {}): TeamSpaceSidebarRecord {
  return { ...value, ...extra, categories, revision: value.revision + 1, updated_at: at }
}

function mapCategory(value: TeamSpaceSidebarRecord, id: string,
  change: (category: TeamSpaceCategory) => TeamSpaceCategory): TeamSpaceCategory[] {
  return value.categories.map(category => category.id === id ? change(category) : category)
}

export type TeamSpaceSidebarChange =
  /** A new custom category, placed at the top as in Mattermost; `roomIds` move into it. */
  | { kind: 'create'; id: string; name: string; roomIds?: string[] }
  | { kind: 'rename'; categoryId: string; name: string }
  /** The category goes; its rooms return to Channels or Direct Messages. Membership never changes. */
  | { kind: 'delete'; categoryId: string }
  | { kind: 'sort'; categoryId: string; sorting: TeamSpaceCategorySorting }
  | { kind: 'mute'; categoryId: string; muted: boolean }
  | { kind: 'collapse'; categoryId: string; collapsed: boolean }
  /** Category order: one step up or down. */
  | { kind: 'reorder'; categoryId: string; direction: -1 | 1 }
  /**
   * File rooms in a category. `before`: the room they land in front of (manual order), else the end.
   * `ordered` is the category's order as shown, used when a drag turns it to manual sorting.
   */
  | { kind: 'move'; roomIds: string[]; categoryId: string; before?: string; ordered?: string[] }
  | { kind: 'dmLimit'; limit: TeamSpaceDmLimit }

export function applyTeamSpaceSidebarChange(
  value: TeamSpaceSidebarRecord,
  change: TeamSpaceSidebarChange,
  at: number
): TeamSpaceSidebarRecord {
  const target = 'categoryId' in change ? value.categories.find(category => category.id === change.categoryId) : undefined

  switch (change.kind) {
    case 'create': {
      const name = teamSpaceCategoryName(change.name)

      if (!name || !CATEGORY_ID.test(change.id) || value.categories.some(category => category.id === change.id) ||
        value.categories.filter(category => category.kind === 'custom').length >= TEAM_SPACE_CATEGORIES_MAX) {
        return value
      }

      const created: TeamSpaceCategory = { id: change.id, kind: 'custom', name, sorting: 'alpha', muted: false, collapsed: false, room_ids: [] }
      const next = touch(value, [created, ...value.categories], at)

      if (!change.roomIds?.length) {return next}

      // One change, one revision: the new category and the rooms filed in it land together.
      return { ...applyTeamSpaceSidebarChange(next, { kind: 'move', roomIds: change.roomIds, categoryId: change.id }, at), revision: next.revision }
    }

    case 'rename': {
      const name = teamSpaceCategoryName(change.name)

      if (target?.kind !== 'custom' || !name || name === target.name) {return value}

      return touch(value, mapCategory(value, target.id, category => ({ ...category, name })), at)
    }

    case 'delete':
      if (target?.kind !== 'custom') {return value}

      return touch(value, value.categories.filter(category => category.id !== target.id), at)

    case 'sort':
      if (!target || target.sorting === change.sorting || (target.kind === 'direct_messages' && change.sorting === 'manual')) {return value}

      return touch(value, mapCategory(value, target.id, category => ({ ...category, sorting: change.sorting })), at)

    case 'mute':
      if (!target || target.kind === 'direct_messages' || target.muted === change.muted) {return value}

      return touch(value, mapCategory(value, target.id, category => ({ ...category, muted: change.muted })), at)

    case 'collapse':
      if (!target || target.collapsed === change.collapsed) {return value}

      return touch(value, mapCategory(value, target.id, category => ({ ...category, collapsed: change.collapsed })), at)
    case 'reorder': {
      const index = value.categories.findIndex(category => category.id === change.categoryId)
      const swap = index + change.direction

      if (index < 0 || swap < 0 || swap >= value.categories.length) {return value}

      const categories = [...value.categories]

      ;[categories[index], categories[swap]] = [categories[swap]!, categories[index]!]

      return touch(value, categories, at)
    }

    case 'move': {
      const rooms = [...new Set(change.roomIds)].filter(room => ROOM_ID.test(room))

      if (!target || rooms.length === 0) {return value}

      const moving = new Set(rooms)
      // Out of every custom category (a room lives in one), and out of every manual order.
      const stripped = value.categories.map(category => ({ ...category, room_ids: category.room_ids.filter(room => !moving.has(room)) }))
      const destination = stripped.find(category => category.id === target.id)!
      // A drop in front of a row works from the order on screen (unplaced rows included).
      // Rooms filed but not on screen now (a hidden conversation) keep their place at the end.
      const shown = change.ordered && change.before ? change.ordered.filter(room => !moving.has(room) && ROOM_ID.test(room)) : undefined

      const base = shown
        ? [...shown, ...destination.room_ids.filter(room => !shown.includes(room))]
        : destination.room_ids

      const position = change.before ? base.indexOf(change.before) : -1
      const order = position < 0 ? [...base, ...rooms] : [...base.slice(0, position), ...rooms, ...base.slice(position)]

      if (order.length > TEAM_SPACE_CATEGORY_ROOMS_MAX) {return value}

      // Dropping in front of a room is a manual order (Mattermost turns the category to Manually).
      const sorting: TeamSpaceCategorySorting = change.before && destination.kind !== 'direct_messages' ? 'manual' : destination.sorting
      const categories = stripped.map(category => category.id === target.id ? { ...category, sorting, room_ids: order } : category)

      return touch(value, categories, at)
    }

    case 'dmLimit':
      if (value.dm_limit === change.limit) {return value}

      return touch(value, value.categories, at, { dm_limit: change.limit })
  }
}

// ---------------------------------------------------------------------------------------------
// Layout: what the sidebar shows, in what order.
// ---------------------------------------------------------------------------------------------

export interface TeamSpaceSidebarEntry {
  roomId: string
  kind: 'channel' | 'conversation'
  title: string
  favourite: boolean
  lastActiveAt: number
  unread: boolean
  /** The protected default channel leads Channels when it is sorted A–Z (as before). */
  pinnedFirst?: boolean
}

export interface TeamSpaceSidebarSectionLayout<T extends TeamSpaceSidebarEntry = TeamSpaceSidebarEntry> {
  category: TeamSpaceCategory
  /** Everything filed here, in display order. */
  entries: T[]
  /** What shows: a collapsed category keeps unread rows and the open one; Direct Messages honours "Show". */
  visible: T[]
  /** Hidden by the Direct Messages limit (they are still reachable through search and the switcher). */
  overLimit: number
}

function order<T extends TeamSpaceSidebarEntry>(entries: T[], category: TeamSpaceCategory, locale: string): T[] {
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' })
  const alpha = (left: T, right: T) => collator.compare(left.title, right.title)

  if (category.sorting === 'recent') {
    return [...entries].sort((left, right) => right.lastActiveAt - left.lastActiveAt || alpha(left, right))
  }

  if (category.sorting === 'alpha') {
    return [...entries].sort((left, right) => Number(Boolean(right.pinnedFirst)) - Number(Boolean(left.pinnedFirst)) || alpha(left, right))
  }

  // Manual: the stored order, then anything not placed yet (newest activity first, as it arrives).
  const index = new Map(category.room_ids.map((room, position) => [room, position]))
  const placed = entries.filter(entry => index.has(entry.roomId)).sort((left, right) => index.get(left.roomId)! - index.get(right.roomId)!)
  const fresh = entries.filter(entry => !index.has(entry.roomId)).sort((left, right) => right.lastActiveAt - left.lastActiveAt || alpha(left, right))

  return [...fresh, ...placed]
}

/** Where each room sits: a custom category it was filed in, else Favorites, else its default home. */
export function teamSpaceSidebarLayout<T extends TeamSpaceSidebarEntry>(
  value: TeamSpaceSidebarRecord,
  entries: readonly T[],
  options: { locale: string; activeRoomId?: string | null }
): TeamSpaceSidebarSectionLayout<T>[] {
  const filedIn = new Map<string, string>()
  let favoritesId = ''
  let channelsId = ''
  let directMessagesId = ''

  for (const category of value.categories) {
    if (category.kind === 'favorites') {favoritesId = category.id}
    else if (category.kind === 'channels') {channelsId = category.id}
    else if (category.kind === 'direct_messages') {directMessagesId = category.id}
    else {
      for (const room of category.room_ids) {filedIn.set(room, category.id)}
    }
  }

  const home = (entry: T): string => {
    if (entry.favourite) {return favoritesId}

    return filedIn.get(entry.roomId) ?? (entry.kind === 'channel' ? channelsId : directMessagesId)
  }

  const byCategory = new Map<string, T[]>(value.categories.map(category => [category.id, []]))

  for (const entry of entries) {byCategory.get(home(entry))!.push(entry)}

  return value.categories.map(category => {
    const ordered = order(byCategory.get(category.id)!, category, options.locale)
    const keep = (entry: T) => entry.unread || entry.roomId === options.activeRoomId

    const limited = category.kind === 'direct_messages' && value.dm_limit > 0
      ? ordered.filter((entry, index) => index < value.dm_limit || keep(entry))
      : ordered

    const visible = category.collapsed ? limited.filter(keep) : limited

    return { category, entries: ordered, visible, overLimit: ordered.length - limited.length }
  })
}

/** The rooms of a category that have something unread: what "Mark category as read" reads. */
export function teamSpaceCategoryUnread<T extends TeamSpaceSidebarEntry>(section: TeamSpaceSidebarSectionLayout<T>): string[] {
  return section.entries.filter(entry => entry.unread).map(entry => entry.roomId)
}

/**
 * Mute follows the category (Mattermost): moving a room into a muted category mutes it, and moving it
 * out of a muted category into one that is not muted unmutes it. Answers the rooms' new mute, or
 * nothing to change.
 */
export function teamSpaceMoveMute(
  value: TeamSpaceSidebarRecord,
  layout: readonly TeamSpaceSidebarSectionLayout[],
  roomIds: readonly string[],
  categoryId: string
): Map<string, boolean> {
  const destination = value.categories.find(category => category.id === categoryId)
  const result = new Map<string, boolean>()

  if (!destination) {return result}

  const roomToCategory = new Map<string, TeamSpaceCategory>()

  for (const section of layout) {
    for (const entry of section.entries) {
      if (!roomToCategory.has(entry.roomId)) {roomToCategory.set(entry.roomId, section.category)}
    }
  }

  for (const room of roomIds) {
    const source = roomToCategory.get(room)

    if (!source || source.id === destination.id) {continue}

    if (destination.muted) {result.set(room, true)}
    else if (source.muted) {result.set(room, false)}
  }

  return result
}

const zChangeName = z.string().max(400).refine(name => Boolean(teamSpaceCategoryName(name)))

const SidebarChangeSchema = z.discriminatedUnion('kind', [
  z
    .object({ kind: z.literal('create'), id: zCategoryId, name: zChangeName, roomIds: zUniqueRoomIds.optional() })
    .transform((row): TeamSpaceSidebarChange => ({
      kind: 'create',
      id: row.id,
      name: row.name,
      ...(row.roomIds?.length ? { roomIds: [...row.roomIds] } : {})
    })),
  z.object({ kind: z.literal('rename'), categoryId: zCategoryId, name: zChangeName }),
  z.object({ kind: z.literal('delete'), categoryId: zCategoryId }),
  z.object({ kind: z.literal('sort'), categoryId: zCategoryId, sorting: zSorting }),
  z.object({ kind: z.literal('mute'), categoryId: zCategoryId, muted: z.boolean() }),
  z.object({ kind: z.literal('collapse'), categoryId: zCategoryId, collapsed: z.boolean() }),
  z.object({ kind: z.literal('reorder'), categoryId: zCategoryId, direction: z.union([z.literal(-1), z.literal(1)]) }),
  z
    .object({
      kind: z.literal('move'),
      categoryId: zCategoryId,
      roomIds: zUniqueRoomIds.refine(rooms => rooms.length > 0),
      before: zRoomId.optional(),
      ordered: zUniqueRoomIds.optional()
    })
    .transform((row): TeamSpaceSidebarChange => ({
      kind: 'move',
      roomIds: [...row.roomIds],
      categoryId: row.categoryId,
      ...(row.before !== undefined ? { before: row.before } : {}),
      ...(row.ordered !== undefined ? { ordered: [...row.ordered] } : {})
    })),
  z.object({ kind: z.literal('dmLimit'), limit: zDmLimit })
])

/** The strict reader the IPC boundary uses: one change, its fields bounded; anything else is refused. */
export function parseTeamSpaceSidebarChange(value: unknown): TeamSpaceSidebarChange | null {
  const parsed = SidebarChangeSchema.safeParse(value)

  return parsed.success ? (parsed.data as TeamSpaceSidebarChange) : null
}
