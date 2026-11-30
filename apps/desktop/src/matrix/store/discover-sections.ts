import type { AppDescriptor } from '../../../shared/app-catalog'
import type { MatrixSnapshot } from '../../../shared/matrix'
import { appRoster } from '../app-roster'
import { isAppBotRoom } from '../roster-model'

/**
 * Discover's state sort (owner 2026-11-29, "A for Discover"): what state an entry is in decides
 * which section it sits in, never a dim. Every decision here reads catalog data (availability,
 * roster state, link state, the person's chats and sidebar), never an app's slug.
 */

/** Where an app sits on the Apps shelf, in shelf order. */
export type DiscoverAppState = 'in_chats' | 'add' | 'coming_soon' | 'unavailable'

export const DISCOVER_APP_STATES: readonly DiscoverAppState[] = ['in_chats', 'add', 'coming_soon', 'unavailable']

/** Whether an available app has a way in: its official chat (where its setup lives, so a bot is
 *  always one Add away), a screen, an addressed chat or a link. An app with none of these has
 *  nothing Open could open. */
export function discoverAppOpenable(app: AppDescriptor): boolean {
  return (
    app.availability === 'available' &&
    (Boolean(app.bot) ||
      app.has_surface ||
      app.matrix_room_context === 'addressed_only' ||
      app.link.state !== 'never_linked')
  )
}

/**
 * "In your chats": the person already has this app. Its official chat exists (and was not deleted),
 * its account is linked, or the person shows it in the sidebar.
 */
export function discoverAppInYourChats(
  app: AppDescriptor,
  snapshot: Pick<MatrixSnapshot, 'apps' | 'appShortcuts' | 'rooms'>
): boolean {
  if (app.availability !== 'available') {
    return false
  }

  if (app.link.state === 'linked') {
    return true
  }

  if ((snapshot.rooms ?? []).some(room => isAppBotRoom(room, app) && !room.appBot?.hidden)) {
    return true
  }

  return appRoster(snapshot.apps?.apps ?? [], snapshot.appShortcuts).some(entry => entry.app_id === app.app_id)
}

export function discoverAppState(app: AppDescriptor, inChats: boolean): DiscoverAppState {
  if (app.roster_state === 'coming_soon') {
    return 'coming_soon'
  }

  if (!discoverAppOpenable(app)) {
    return 'unavailable'
  }

  return inChats ? 'in_chats' : 'add'
}

function byRosterOrder(left: AppDescriptor, right: AppDescriptor) {
  return left.roster_order - right.roster_order || left.app_id.localeCompare(right.app_id)
}

export interface DiscoverAppSection {
  state: DiscoverAppState
  apps: AppDescriptor[]
}

/** The Apps shelf's sections, in state order, each in catalog order. Empty sections are left out. */
export function discoverAppSections(
  apps: readonly AppDescriptor[],
  inChats: (app: AppDescriptor) => boolean
): DiscoverAppSection[] {
  const sorted = [...apps].sort(byRosterOrder)

  return DISCOVER_APP_STATES.map(state => ({
    state,
    apps: sorted.filter(app => discoverAppState(app, inChats(app)) === state)
  })).filter(section => section.apps.length > 0)
}

/** Where a Store item sits on its shelf: yours already, on offer, or not yet for this account. */
export type DiscoverItemState = 'ready' | 'available' | 'coming_soon'

export const DISCOVER_ITEM_STATES: readonly DiscoverItemState[] = ['ready', 'available', 'coming_soon']

export function discoverItemState(owned: boolean, comingSoon: boolean): DiscoverItemState {
  return owned ? 'ready' : comingSoon ? 'coming_soon' : 'available'
}

export interface DiscoverItemSection<T> {
  state: DiscoverItemState
  items: T[]
}

/** A shelf's sections in state order, keeping the given order inside each. Empty ones are left out. */
export function discoverItemSections<T>(
  items: readonly T[],
  stateOf: (item: T) => DiscoverItemState
): DiscoverItemSection<T>[] {
  return DISCOVER_ITEM_STATES.map(state => ({ state, items: items.filter(item => stateOf(item) === state) })).filter(
    section => section.items.length > 0
  )
}

/** How many rows a kind shows on the Discover home before "See all". */
export const DISCOVER_HOME_ROWS = 3

/**
 * The Discover home's short list for one kind: what can be acted on first (featured first, then
 * shelf order), then what is coming, cut to three.
 */
export function discoverHomeRows<T>(
  items: readonly T[],
  stateOf: (item: T) => DiscoverItemState,
  featured: (item: T) => boolean = () => false
): T[] {
  const rank = (item: T) => (stateOf(item) === 'coming_soon' ? 2 : featured(item) ? 0 : 1)

  return items
    .map((item, index) => ({ item, index }))
    .sort((left, right) => rank(left.item) - rank(right.item) || left.index - right.index)
    .slice(0, DISCOVER_HOME_ROWS)
    .map(entry => entry.item)
}

/** The Discover home's apps: the shelf's state order, cut to three. */
export function discoverHomeApps(apps: readonly AppDescriptor[], inChats: (app: AppDescriptor) => boolean): AppDescriptor[] {
  return discoverAppSections(apps, inChats)
    .flatMap(section => section.apps)
    .slice(0, DISCOVER_HOME_ROWS)
}
