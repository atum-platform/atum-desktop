import type { MatrixModelRoute } from '../../shared/matrix-models'
import type { MatrixShelfModelView } from '../../shared/matrix-shelf-models'
import type { WorkRelayEffort, WorkRelayMachine, WorkRelayPlan } from '../../shared/matrix-work-relay'

import { matrixModelRouteMatches, matrixModelRoutesForFacet } from './model-picker-preferences'

/**
 * What the model card shows, as data. The 2026-10-26 UI is one flat list filtered by a source
 * rail; these buckets preserve deterministic Atum/favorite/provider ordering before the renderer
 * flattens them. A model lives in exactly one bucket. Nothing here knows about React or the bridge.
 */

/**
 * Badges drawn beside a model's name. Only data the product has: Atum names its default. Older models are
 * not badged; they fold behind "Show more" (`legacy`, below), as T3 does.
 */
export type PickerBadge = 'default'

/** A row of the card: a model, which connection it answers through, and why it cannot be chosen. */
export interface PickerRoute {
  route: MatrixModelRoute
  relayPlan?: WorkRelayPlan
  relayEfforts?: readonly WorkRelayEffort[]
  relayDefaultEffort?: WorkRelayEffort
  note?: 'default' | 'soon'
  disabled?: boolean
  badges?: readonly PickerBadge[]
  /** Atum's own one-line description of the model, from its line-up row. */
  tagline?: 'everyday' | 'hard' | 'flagship'
  /** A subscription model row: its second line names the plan, not the model again. */
  subscription?: boolean
  /** The model's own default level, when it advertises one (a subscription pick). */
  defaultEffort?: MatrixModelRoute['efforts'][number]
  /** Why a listed model cannot be chosen here yet, drawn on its second line. */
  reason?: string
  /** The one fix for that reason, in the row's tooltip (the second line stays short). */
  hint?: string
  /** An Atum-funded OpenRouter shelf model: its second line names the maker and the Proton price. */
  shelf?: MatrixShelfModelView
  /** A plan model's Macs: one icon each after the name, dimmed while that Mac is off. */
  machines?: readonly WorkRelayMachine[]
  /**
   * An older model (T3's `isLegacy`): its provider lists it last, behind "Show more". Display only, never sent
   * anywhere. Pending: no catalog Atum reads carries the flag yet (the platform's plan read is strict and has no
   * such field), so no row sets it until a source does.
   */
  legacy?: boolean
}

/** A provider family: the id every route carries, and its safe display name. */
export interface PickerProvider {
  id: string
  label: string
}

export interface PickerFilter {
  favoritesOnly: boolean
  /** One provider id (Atum's own rows are `atum`); absent shows every connection. */
  source?: string
}

export const NO_PICKER_FILTER: PickerFilter = { favoritesOnly: false }

export interface PickerSection {
  /** Internal ordering key; the renderer does not draw a section header. */
  id: string
  provider?: PickerProvider
  rows: readonly PickerRoute[]
  /** The current selection is one of these rows. */
  current: boolean
  /** A group header, when a caller names one; the rail and each row's provider line group the rest. */
  heading?: string
  /** One short line in a provider's list (ChatGPT signed out, not ready for cloud assistants). The
   * fix is the rail's Connect, never a row in the list. */
  note?: string
  /** The note's one action (D6: ChatGPT greyed for an assistant, "Open Work"). */
  noteAction?: PickerNoteAction
}

export interface PickerNoteAction {
  label: string
  run(): void
}

export const PICKER_DEFAULTS_SECTION = 'defaults'

export function pickerProviderSectionId(provider: string): string {
  return `provider:${provider}`
}

export function pickerFilterActive(filter: PickerFilter): boolean {
  return filter.favoritesOnly || filter.source !== undefined
}

export interface PickerSectionsInput {
  /** Atum's line-up rows, in order; none where Atum is not what answers here. */
  atum: readonly PickerRoute[]
  /** The account subscriptions this Mac-hosted agent may use, by their readable names. */
  subscriptions?: readonly PickerRoute[]
  subscriptionHeading?: string
  /** A quiet explanation when a connected subscription has no selectable model here. */
  subscriptionNote?: string
  /** The provider that note is about: it shows only in that provider's list. */
  subscriptionNoteFor?: string
  subscriptionNoteAction?: PickerNoteAction
  /** Every model the Mac's connections list, in the catalog's order. */
  connected: readonly PickerRoute[]
  /** Provider families in rail/list order. */
  providers: readonly PickerProvider[]
  /** Starred route ids, newest first. */
  favorites: readonly string[]
  query: string
  filter: PickerFilter
  /** The route that answers now, per destination; a pick in flight counts. */
  isCurrent: (route: MatrixModelRoute) => boolean
}

/**
 * Internal buckets in flat-list order: Atum's models and stars first, then the optional
 * Subscriptions group, then each provider's remaining models. Search and the active rail filter
 * apply to every bucket. A starred model whose connection is signed out is not listed, and its
 * persisted star waits for it.
 */
export function pickerSections(input: PickerSectionsInput): PickerSection[] {
  const {
    atum,
    connected,
    providers,
    favorites,
    query,
    filter,
    isCurrent,
    subscriptions = [],
    subscriptionHeading,
    subscriptionNote,
    subscriptionNoteFor
  } = input

  const starIds = new Set(favorites)

  const searching = Boolean(query.trim())
  const passes = ({ route }: PickerRoute) => searching
    ? matrixModelRouteMatches(route, query)
    : (!filter.favoritesOnly || starIds.has(route.id)) &&
      (filter.source === undefined || route.provider === filter.source)

  // Subscription rows can also be present in the current-home catalog. Merge by stable route id
  // before building Favorites so starring one never draws the same model once at the top and once
  // again in the Subscriptions group.
  const allConnected = [...connected, ...subscriptions].filter(
    (each, index, rows) => rows.findIndex(candidate => candidate.route.id === each.route.id) === index
  )

  const byId = new Map(allConnected.map(each => [each.route.id, each]))

  // The stars keep their own order (newest first); a route the catalog lacks is not drawn.
  const starred = matrixModelRoutesForFacet(
    allConnected.map(each => each.route),
    'favorites',
    { favorites: [...favorites], recent: [] }
  ).flatMap(route => byId.get(route.id) ?? [])

  const defaults = [...atum, ...starred].filter(passes)

  // A subscription model appears once, in the Subscriptions group, never again under its
  // provider's own section.
  const subscriptionIds = new Set(subscriptions.map(each => each.route.id))
  const subscriptionRows = subscriptions.filter(each => !starIds.has(each.route.id)).filter(passes)

  const others = connected
    .filter(each => !starIds.has(each.route.id) && !subscriptionIds.has(each.route.id))
    .filter(passes)

  // Providers the catalog's accounts did not name still get a section, in first-seen order.
  const known = new Map(providers.map(provider => [provider.id, provider]))

  for (const { route } of others) {
    if (!known.has(route.provider)) {
      known.set(route.provider, { id: route.provider, label: route.providerLabel })
    }
  }

  const sections: PickerSection[] = []

  // Atum's line-up and stars own the first rows (and ⌘1…⌘n), exactly as before account
  // subscriptions existed; the Subscriptions group follows them.
  if (defaults.length) {
    sections.push({
      id: PICKER_DEFAULTS_SECTION,
      rows: defaults,
      current: defaults.some(each => isCurrent(each.route))
    })
  }

  // The note is about one subscription (ChatGPT signed out or not ready yet): it shows in that
  // provider's own list only, never under another provider or in favourites.
  const subscriptionNoteShown =
    subscriptionNote &&
    !filter.favoritesOnly &&
    !query.trim() &&
    (filter.source === undefined || filter.source === (subscriptionNoteFor ?? filter.source))
      ? subscriptionNote
      : undefined

  if (subscriptionRows.length || subscriptionNoteShown) {
    sections.push({
      id: 'subscriptions',
      ...(subscriptionHeading ? { heading: subscriptionHeading } : {}),
      rows: subscriptionRows,
      ...(subscriptionNoteShown ? { note: subscriptionNoteShown } : {}),
      ...(subscriptionNoteShown && input.subscriptionNoteAction ? { noteAction: input.subscriptionNoteAction } : {}),
      current: subscriptionRows.some(each => isCurrent(each.route))
    })
  }

  for (const provider of known.values()) {
    const rows = others.filter(each => each.route.provider === provider.id)

    if (rows.length) {
      sections.push({
        id: pickerProviderSectionId(provider.id),
        provider,
        rows,
        current: rows.some(each => isCurrent(each.route))
      })
    }
  }

  return sections
}

export interface LegacyFold {
  sections: PickerSection[]
  /** The trailing "Show more" / "Show fewer" row; absent when the list has no older model to fold. */
  toggle?: { expanded: boolean }
}

/**
 * T3's older-models fold (ModelPickerContent `legacySection`, mobile ModelPicker `isOlder`): in one provider's list,
 * a model marked `legacy` that is not a favourite goes last, behind a trailing toggle. A favourite is never older, the
 * current model always shows, and search and Favorites stay flat, so search always reaches every listed model. Rows
 * are only reordered or hidden, never dropped from what search sees.
 */
export function foldLegacyRows(
  sections: readonly PickerSection[],
  input: {
    searching: boolean
    favoritesOnly: boolean
    favorites: readonly string[]
    isCurrent: (route: MatrixModelRoute) => boolean
    expanded: boolean
  }
): LegacyFold {
  if (input.searching || input.favoritesOnly) {
    return { sections: [...sections] }
  }

  const stars = new Set(input.favorites)
  const older = (row: PickerRoute) => row.legacy === true && !stars.has(row.route.id)
  const folded = sections.flatMap(section => section.rows.filter(older))

  if (!folded.length) {
    return { sections: [...sections] }
  }

  const shownOlder = folded.filter(row => input.expanded || input.isCurrent(row.route))
  const hidesAny = folded.some(row => !input.isCurrent(row.route))

  const current = sections
    .map(section => ({ ...section, rows: section.rows.filter(row => !older(row)) }))
    .filter(section => section.rows.length > 0 || section.note)

  const sectionsOut: PickerSection[] = shownOlder.length
    ? [...current, { id: 'legacy', rows: shownOlder, current: shownOlder.some(row => input.isCurrent(row.route)) }]
    : current

  return { sections: sectionsOut, ...(hidesAny ? { toggle: { expanded: input.expanded } } : {}) }
}
