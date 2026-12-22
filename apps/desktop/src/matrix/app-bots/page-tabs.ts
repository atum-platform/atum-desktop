import type { MatrixAppMenu } from '../../../shared/matrix'

/**
 * An app's pages as ordinary tabs beside its pinned root tab. The strip and the selection belong to
 * the workbench (they sit among its browser and document tabs); what a page is, and whether it may
 * still be open, belongs to the panel. Nothing here grants anything: main decides every launch.
 */

export type AppPageRoute = MatrixAppMenu['routes'][number]

/** What the person selected: an ordinary page, or an Account or Settings role page (signed only). */
export type AppPagePurpose = 'page' | 'manage'

/** One open page. The route id is the tab's identity: a page is never open twice. */
export interface AppPageTab {
  route: AppPageRoute
  purpose: AppPagePurpose
}

/** The workbench's page tabs, as the panel sees and drives them. */
export interface AppPanelPages {
  tabs: readonly AppPageTab[]
  /** The selected page's route id, or null while the root tab (or another tab) is selected. */
  active: string | null
  /** Bumped by every press on the root tab, so a second press returns it to the app's home. */
  homeSerial: number
  /** Select the page's tab, opening it at the end of the pages when it has none. */
  open(route: AppPageRoute, purpose: AppPagePurpose): void
  /** Keep only pages the app still offers; null closes them all (the app may show nothing now). */
  reconcile(offer: AppPageOffer | null): void
}

/** What a fresh menu offers: every launchable route, and the ids that are Account or Settings roles. */
export interface AppPageOffer {
  routes: readonly AppPageRoute[]
  manageIds: ReadonlySet<string>
}

/** The tabs with this page open. A page once opened signed-only stays so. */
export function openPageTab(tabs: readonly AppPageTab[], route: AppPageRoute, purpose: AppPagePurpose): readonly AppPageTab[] {
  const index = tabs.findIndex(tab => tab.route.id === route.id)

  if (index < 0) {
    return [...tabs, { route, purpose }]
  }

  return purpose === 'manage' && tabs[index]!.purpose !== 'manage'
    ? tabs.map((tab, at) => (at === index ? { route, purpose } : tab))
    : tabs
}

/** The tabs without this page, and the page to show next: its left neighbour, else the root (null). */
export function closePageTab(
  tabs: readonly AppPageTab[],
  routeId: string
): { tabs: readonly AppPageTab[]; next: string | null } {
  const index = tabs.findIndex(tab => tab.route.id === routeId)

  return index < 0
    ? { tabs, next: null }
    : { tabs: tabs.filter((_tab, at) => at !== index), next: tabs[index - 1]?.route.id ?? null }
}

/**
 * The tabs after a fresh menu: a page the app no longer offers closes, and one the menu names as a
 * role becomes signed-only (stricter, never looser: a menu that omits a role never downgrades it).
 * The same array when nothing changed.
 */
export function reconcilePageTabs(tabs: readonly AppPageTab[], offer: AppPageOffer | null): readonly AppPageTab[] {
  if (tabs.length === 0) {
    return tabs
  }

  if (!offer) {
    return []
  }

  const next = tabs.flatMap(tab => {
    const route = offer.routes.find(candidate => candidate.id === tab.route.id)

    if (!route) {
      return []
    }

    const purpose = offer.manageIds.has(route.id) ? 'manage' : tab.purpose

    return route === tab.route && purpose === tab.purpose ? [tab] : [{ route, purpose }]
  })

  return next.length === tabs.length && next.every((tab, index) => tab === tabs[index]) ? tabs : next
}
