import type { PickerProviderTabState } from './model-picker-provider-state'

/**
 * What the thinking column beside the list shows. Pure. The column follows the provider being viewed: the selected
 * model's levels in its own tab, in Favorites and in search, and that other provider's name with one quiet line in any
 * other tab, never another provider's model and levels. Once a card has opened with the column it keeps it until it
 * closes, so changing tabs never resizes the card (it is aligned to its end, so a resize would move the rail).
 */
export type PickerEffortReason = 'choose_model' | 'sign_in' | 'reconnect' | 'loading' | 'none'

export type PickerEffortColumnState =
  | { kind: 'hidden' }
  /** The selected model's own levels. */
  | { kind: 'active' }
  | { kind: 'contextual'; label: string; reason: PickerEffortReason }

export interface PickerEffortColumnInput {
  /** The selected model offers levels here. */
  hasLevels: boolean
  /** The card already showed the column since it opened. */
  latched: boolean
  /** The selected model's provider and short name, when known. */
  activeProvider?: string
  activeModel?: string
  /** The selected model's provider has a rail tab of its own. */
  activeListed: boolean
  /** The person has chosen a rail tab since the card opened. */
  tabChosen: boolean
  /** The viewed tab; no source in Favorites, or with nothing in the rail. */
  viewed: { favoritesOnly: boolean; source?: string; label?: string }
  query: string
  tab: PickerProviderTabState
}

function otherTabReason(tab: PickerProviderTabState): PickerEffortReason {
  switch (tab.kind) {
    case 'not_signed_in':

    case 'needs_sign_in':

    case 'no_models_connected':
      return 'sign_in'

    case 'work_off':

    case 'work_offline':

    case 'error':
      return 'reconnect'

    case 'loading':

    case 'work_starting':
      return 'loading'

    default:
      return 'choose_model'
  }
}

export function resolveEffortColumnState(input: PickerEffortColumnInput): PickerEffortColumnState {
  const { activeModel, activeProvider, hasLevels, viewed } = input

  if (!hasLevels && !input.latched) {
    return { kind: 'hidden' }
  }

  // A selected model whose provider has no tab (a key this Mac's list does not name) keeps its levels until a tab is chosen.
  const viewingActive =
    Boolean(input.query.trim()) ||
    viewed.favoritesOnly ||
    viewed.source === undefined ||
    viewed.source === activeProvider ||
    (!input.activeListed && !input.tabChosen)

  if (!viewingActive) {
    return { kind: 'contextual', label: viewed.label ?? '', reason: otherTabReason(input.tab) }
  }

  return hasLevels
    ? { kind: 'active' }
    : { kind: 'contextual', label: activeModel ?? viewed.label ?? '', reason: 'none' }
}
