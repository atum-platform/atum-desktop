import { useEffect, useRef, useState } from 'react'

import { Tip } from '@/components/ui/tooltip'
import { type Locale, useI18n } from '@/i18n'
import { Funnel } from '@/lib/icons-core'

import type { MatrixRosterSearchScope } from '../../shared/matrix-roster-search'

import { useRosterCreateButtonCopy } from './roster-create-button-copy'
import type { MatrixRosterFilter } from './roster-filter'
import type { MatrixRosterFilterMenu } from './roster-filter-menu'
import type { RosterSearchCopy } from './roster-message-results-copy'

type RosterSearchCopyFn = (locale: Locale) => RosterSearchCopy
let cachedSearchCopyFn: RosterSearchCopyFn | null = null

const loadMatrixRosterFilterMenu = () =>
  import('./roster-filter-menu').then(module => {
    cachedSearchCopyFn = module.rosterSearchCopy

    return module
  })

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
  const { locale } = useI18n()
  const [open, setOpen] = useState(false)
  const [Menu, setMenu] = useState<typeof MatrixRosterFilterMenu | null>(null)
  const [searchCopyFn, setSearchCopyFn] = useState<RosterSearchCopyFn | null>(() => cachedSearchCopyFn)
  const triggerRef = useRef<HTMLButtonElement>(null)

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

  useEffect(() => {
    if (!privateSearch || searchCopyFn) {
      return
    }

    let live = true
    void loadMatrixRosterFilterMenu().then(module => {
      if (live) {
        setSearchCopyFn(() => module.rosterSearchCopy)
      }
    })

    return () => {
      live = false
    }
  }, [privateSearch, searchCopyFn])

  const deviceLabel = privateSearch ? (searchCopyFn ?? cachedSearchCopyFn)?.(locale).device : undefined

  const label = [
    copy.filterMenu,
    [value !== 'all' ? labels[value] : undefined, deviceLabel].filter(Boolean).join(', ')
  ].filter(Boolean).join(': ')

  const choices = available.filter(filter => filter !== 'all')
  const isDisabled = Boolean(disabled || (choices.length === 0 && !scoped))

  const openMenu = (next: boolean) => {
    if (isDisabled && next) {
      return
    }

    if (next && !Menu) {
      // A Suspense reveal can outlast the plain search debounce even with a warm
      // module. Mount as soon as the scope selector is available.
      void loadMatrixRosterFilterMenu().then(module => {
        setSearchCopyFn(() => module.rosterSearchCopy)
        setMenu(() => module.MatrixRosterFilterMenu)
      })
    }

    setOpen(next)
  }

  return (
    <span className="relative inline-flex shrink-0">
      <Tip label={label}>
        <button
          aria-expanded={open}
          aria-haspopup="menu"
          aria-label={label}
          className="ak-iconbtn shrink-0 disabled:opacity-45 data-[active]:text-(--atum-ink)"
          data-active={active || undefined}
          data-atum-roster-filter
          data-icon-only
          disabled={isDisabled}
          onFocus={() => void loadMatrixRosterFilterMenu()}
          onKeyDown={event => {
            if (isDisabled) {
              return
            }

            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              openMenu(!open)
            } else if (event.key === 'ArrowDown') {
              event.preventDefault()
              openMenu(true)
            }
          }}
          onPointerDown={event => {
            if (isDisabled || event.button !== 0 || event.ctrlKey) {
              return
            }

            if (!open) {
              event.preventDefault()
            }

            openMenu(!open)
          }}
          onPointerEnter={() => void loadMatrixRosterFilterMenu()}
          ref={triggerRef}
          type="button"
        >
          <Funnel aria-hidden className={active ? 'ak-icon fill-current' : 'ak-icon'} />
        </button>
      </Tip>
      {Menu && (
        <Menu
          choices={choices}
          labels={labels}
          onOpenChange={setOpen}
          onSearchScopeChange={onSearchScopeChange}
          onValueChange={onValueChange}
          open={open}
          scoped={scoped}
          searchScope={searchScope}
          triggerRef={triggerRef}
          value={value}
        />
      )}
    </span>
  )
}
