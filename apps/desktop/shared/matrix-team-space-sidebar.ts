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
const SORTINGS: readonly TeamSpaceCategorySorting[] = ['alpha', 'recent', 'manual']
const KINDS: readonly TeamSpaceCategoryKind[] = ['favorites', 'channels', 'direct_messages', 'custom']

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** A category name as stored: one line, trimmed, bounded, no control characters. */
export function teamSpaceCategoryName(value: string): string {
  return [...value.replace(/\p{Cc}/gu, ' ').replace(/\s+/gu, ' ').trim()].slice(0, TEAM_SPACE_CATEGORY_NAME_MAX).join('')
}

function parseCategory(value: unknown): TeamSpaceCategory | null {
  if (!record(value)) {return null}

  const { collapsed, id, kind, muted, name, room_ids: rooms, sorting } = value

  if (
    typeof id !== 'string' || !CATEGORY_ID.test(id) ||
    typeof kind !== 'string' || !KINDS.includes(kind as TeamSpaceCategoryKind) ||
    typeof sorting !== 'string' || !SORTINGS.includes(sorting as TeamSpaceCategorySorting) ||
    typeof muted !== 'boolean' || typeof collapsed !== 'boolean' ||
    !Array.isArray(rooms) || rooms.length > TEAM_SPACE_CATEGORY_ROOMS_MAX ||
    rooms.some(room => typeof room !== 'string' || !ROOM_ID.test(room)) ||
    new Set(rooms).size !== rooms.length
  ) {
    return null
  }

  if (kind === 'custom') {
    if (typeof name !== 'string' || !name || teamSpaceCategoryName(name) !== name) {return null}
  } else if (name !== undefined) {
    return null
  }

  // Direct Messages sorts alphabetically or by activity only, and it is never muted (Mattermost).
  if (kind === 'direct_messages' && (sorting === 'manual' || muted)) {return null}

  return {
    id,
    kind: kind as TeamSpaceCategoryKind,
    ...(kind === 'custom' ? { name: name as string } : {}),
    sorting: sorting as TeamSpaceCategorySorting,
    muted,
    collapsed,
    room_ids: [...(rooms as string[])]
  }
}

/** Strict reader: a malformed record is refused whole, never half-trusted. */
export function parseTeamSpaceSidebarRecord(value: unknown): TeamSpaceSidebarRecord | null {
  if (!record(value)) {return null}

  const { categories, company_id: companyId, dm_limit: dmLimit, revision, updated_at: updatedAt, version } = value

  if (
    version !== TEAM_SPACE_SIDEBAR_VERSION ||
    !Number.isSafeInteger(revision) || (revision as number) < 0 ||
    typeof companyId !== 'string' || !COMPANY_ID.test(companyId) ||
    !Number.isSafeInteger(updatedAt) || (updatedAt as number) < 0 ||
    !TEAM_SPACE_DM_LIMITS.includes(dmLimit as TeamSpaceDmLimit) ||
    !Array.isArray(categories) || categories.length > TEAM_SPACE_CATEGORIES_MAX + 3
  ) {
    return null
  }

  const parsed = categories.map(parseCategory)

  if (parsed.some(category => category === null)) {return null}

  const list = parsed as TeamSpaceCategory[]
  const kinds = list.map(category => category.kind)

  if (
    new Set(list.map(category => category.id)).size !== list.length ||
    (['favorites', 'channels', 'direct_messages'] as const).some(kind => kinds.filter(value => value === kind).length !== 1) ||
    kinds.filter(kind => kind === 'custom').length > TEAM_SPACE_CATEGORIES_MAX
  ) {
    return null
  }

  // A room is filed in one custom category at most.
  const filed = list.filter(category => category.kind === 'custom').flatMap(category => category.room_ids)

  if (new Set(filed).size !== filed.length) {return null}

  return {
    version: TEAM_SPACE_SIDEBAR_VERSION,
    revision: revision as number,
    company_id: companyId,
    updated_at: updatedAt as number,
    categories: list,
    dm_limit: dmLimit as TeamSpaceDmLimit
  }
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

  for (const category of value.categories) {
    if (category.kind !== 'custom') {continue}

    for (const room of category.room_ids) {filedIn.set(room, category.id)}
  }

  const home = (entry: T): string => {
    if (entry.favourite) {return value.categories.find(category => category.kind === 'favorites')!.id}

    const filed = filedIn.get(entry.roomId)

    if (filed) {return filed}

    return value.categories.find(category => category.kind === (entry.kind === 'channel' ? 'channels' : 'direct_messages'))!.id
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

  for (const room of roomIds) {
    const source = layout.find(section => section.entries.some(entry => entry.roomId === room))?.category

    if (!source || source.id === destination.id) {continue}

    if (destination.muted) {result.set(room, true)}
    else if (source.muted) {result.set(room, false)}
  }

  return result
}

const DM_LIMITS: readonly number[] = TEAM_SPACE_DM_LIMITS

function roomList(value: unknown, max = TEAM_SPACE_CATEGORY_ROOMS_MAX): string[] | null {
  return Array.isArray(value) && value.length <= max && value.every(room => typeof room === 'string' && ROOM_ID.test(room)) &&
    new Set(value).size === value.length ? [...value as string[]] : null
}

/** The strict reader the IPC boundary uses: one change, its fields bounded; anything else is refused. */
export function parseTeamSpaceSidebarChange(value: unknown): TeamSpaceSidebarChange | null {
  if (!record(value) || typeof value.kind !== 'string') {return null}

  const category = typeof value.categoryId === 'string' && CATEGORY_ID.test(value.categoryId) ? value.categoryId : null
  const name = typeof value.name === 'string' && value.name.length <= 400 ? value.name : null

  switch (value.kind) {
    case 'create': {
      const rooms = value.roomIds === undefined ? [] : roomList(value.roomIds)

      return typeof value.id === 'string' && CATEGORY_ID.test(value.id) && name !== null && teamSpaceCategoryName(name) && rooms
        ? { kind: 'create', id: value.id, name, ...(rooms.length ? { roomIds: rooms } : {}) }
        : null
    }

    case 'rename':
      return category && name !== null && teamSpaceCategoryName(name) ? { kind: 'rename', categoryId: category, name } : null
    case 'delete':
      return category ? { kind: 'delete', categoryId: category } : null
    case 'sort':
      return category && SORTINGS.includes(value.sorting as TeamSpaceCategorySorting)
        ? { kind: 'sort', categoryId: category, sorting: value.sorting as TeamSpaceCategorySorting }
        : null
    case 'mute':
      return category && typeof value.muted === 'boolean' ? { kind: 'mute', categoryId: category, muted: value.muted } : null
    case 'collapse':
      return category && typeof value.collapsed === 'boolean' ? { kind: 'collapse', categoryId: category, collapsed: value.collapsed } : null
    case 'reorder':
      return category && (value.direction === 1 || value.direction === -1)
        ? { kind: 'reorder', categoryId: category, direction: value.direction }
        : null
    case 'move': {
      const rooms = roomList(value.roomIds)
      const ordered = value.ordered === undefined ? undefined : roomList(value.ordered)
      const before = value.before === undefined ? undefined : typeof value.before === 'string' && ROOM_ID.test(value.before) ? value.before : null

      return category && rooms?.length && ordered !== null && before !== null
        ? { kind: 'move', roomIds: rooms, categoryId: category, ...(before ? { before } : {}), ...(ordered ? { ordered } : {}) }
        : null
    }

    case 'dmLimit':
      return DM_LIMITS.includes(value.limit as number) ? { kind: 'dmLimit', limit: value.limit as TeamSpaceDmLimit } : null
    default:
      return null
  }
}
