import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tip } from '@/components/ui/tooltip'
import { ArrowDown, Funnel, Lock, Mail, MessageCircle, Sparkles, Star, User, Users } from '@/lib/icons-core'
import type { IconComponent } from '@/lib/phosphor-icon'

import type { MatrixRosterSearchScope } from '../../shared/matrix-roster-search'

import { useRosterCreateButtonCopy } from './roster-create-button-copy'
import type { MatrixRosterFilter } from './roster-filter'
import { useRosterSearchCopy } from './roster-message-results'

const ICONS: Record<MatrixRosterFilter, IconComponent> = {
  all: MessageCircle,
  unread: Mail,
  people: User,
  groups: Users,
  assistants: Sparkles,
  favourites: Star,
  lowPriority: ArrowDown
}

/**
 * The roster's filter, between its search and its plus, as Work's sidebar draws it (search, filter,
 * plus): the same 28 px quiet icon button as the plus and the same menu. One filter at a time; All
 * resets it. Only filters with something to show are offered.
 *
 * What the search looks through (plain chats, or the private chats this device holds) is the
 * menu's second group, never a raw row on the roster (owner 2026-11-29: "Shouldn't it be inside the
 * filter menu? Not out raw on the roster panel").
 */
export function MatrixRosterFilterButton({
  available,
  disabled,
  onSearchScopeChange,
  onValueChange,
  searchScope,
  value
}: {
  available: readonly MatrixRosterFilter[]
  disabled?: boolean
  /** With `searchScope`: the menu also chooses what the search looks through. */
  onSearchScopeChange?(scope: MatrixRosterSearchScope): void
  onValueChange(value: MatrixRosterFilter): void
  searchScope?: MatrixRosterSearchScope
  value: MatrixRosterFilter
}) {
  const copy = useRosterCreateButtonCopy()
  const searchCopy = useRosterSearchCopy()

  const labels: Record<MatrixRosterFilter, string> = {
    all: copy.filterAll,
    unread: copy.filterUnread,
    people: copy.people,
    groups: copy.groups,
    assistants: copy.assistants,
    favourites: copy.filterFavourites,
    lowPriority: copy.filterLowPriority
  }

  const scoped = Boolean(searchScope && onSearchScopeChange)
  const privateSearch = scoped && searchScope === 'device'
  const active = value !== 'all' || privateSearch

  const label = [
    copy.filterMenu,
    [value !== 'all' ? labels[value] : undefined, privateSearch ? searchCopy.device : undefined].filter(Boolean).join(', ')
  ].filter(Boolean).join(': ')

  const choices = available.filter(filter => filter !== 'all')

  return (
    <DropdownMenu modal={false}>
      <Tip label={label}>
        <DropdownMenuTrigger asChild disabled={disabled || (choices.length === 0 && !scoped)}>
          <button
            aria-label={label}
            className="ak-iconbtn shrink-0 disabled:opacity-45 data-[active]:text-(--atum-ink)"
            data-active={active || undefined}
            data-atum-roster-filter
            data-icon-only
            type="button"
          >
            <Funnel aria-hidden className={active ? 'ak-icon fill-current' : 'ak-icon'} />
          </button>
        </DropdownMenuTrigger>
      </Tip>
      <DropdownMenuContent align="end" className="min-w-44" data-atum-roster-filter-content>
        <DropdownMenuRadioGroup onValueChange={next => onValueChange(next as MatrixRosterFilter)} value={value}>
          <DropdownMenuRadioItem value="all">
            <MessageCircle aria-hidden className="text-(--ui-text-tertiary)" />
            {labels.all}
          </DropdownMenuRadioItem>
          {choices.length > 0 && <DropdownMenuSeparator />}
          {choices.map(filter => {
            const Icon = ICONS[filter]

            return (
              <DropdownMenuRadioItem key={filter} value={filter}>
                <Icon aria-hidden className="text-(--ui-text-tertiary)" />
                {labels[filter]}
              </DropdownMenuRadioItem>
            )
          })}
        </DropdownMenuRadioGroup>
        {scoped && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs font-normal text-(--ui-text-tertiary)">{searchCopy.searchIn}</DropdownMenuLabel>
            <DropdownMenuRadioGroup
              data-atum-roster-search-scope
              onValueChange={next => onSearchScopeChange?.(next as MatrixRosterSearchScope)}
              value={searchScope}
            >
              <DropdownMenuRadioItem value="plain">
                <MessageCircle aria-hidden className="text-(--ui-text-tertiary)" />
                {searchCopy.plain}
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="device">
                <Lock aria-hidden className="text-(--ui-text-tertiary)" />
                {searchCopy.device}
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
