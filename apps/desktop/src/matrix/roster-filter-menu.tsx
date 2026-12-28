import { type RefObject, useRef } from 'react'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useI18n } from '@/i18n'
import { ArrowDown, Lock, Mail, MessageCircle, Sparkles, Star, User, Users } from '@/lib/icons'
import type { IconComponent } from '@/lib/phosphor-icon'

import type { MatrixRosterSearchScope } from '../../shared/matrix-roster-search'

import type { MatrixRosterFilter } from './roster-filter'
import { rosterSearchCopy } from './roster-message-results-copy'

export { rosterSearchCopy }

const ICONS: Record<MatrixRosterFilter, IconComponent> = {
  all: MessageCircle,
  unread: Mail,
  people: User,
  groups: Users,
  assistants: Sparkles,
  favourites: Star,
  lowPriority: ArrowDown
}

export function MatrixRosterFilterMenu({
  choices,
  labels,
  onOpenChange,
  onSearchScopeChange,
  onValueChange,
  open,
  scoped,
  searchScope,
  triggerRef,
  value
}: {
  choices: readonly MatrixRosterFilter[]
  labels: Record<MatrixRosterFilter, string>
  onOpenChange(open: boolean): void
  onSearchScopeChange?(scope: MatrixRosterSearchScope): void
  onValueChange(value: MatrixRosterFilter): void
  open: boolean
  scoped: boolean
  searchScope?: MatrixRosterSearchScope
  triggerRef: RefObject<HTMLButtonElement | null>
  value: MatrixRosterFilter
}) {
  const searchCopy = rosterSearchCopy(useI18n().locale)
  const interactedOutsideRef = useRef(false)

  return (
    <DropdownMenu modal={false} onOpenChange={onOpenChange} open={open}>
      <DropdownMenuTrigger asChild>
        <span aria-hidden className="pointer-events-none absolute inset-0" tabIndex={-1} />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="min-w-44"
        data-atum-roster-filter-content
        onCloseAutoFocus={event => {
          event.preventDefault()

          if (!interactedOutsideRef.current) {
            triggerRef.current?.focus()
          }

          interactedOutsideRef.current = false
        }}
        onInteractOutside={event => {
          if (!triggerRef.current?.contains(event.target as Node)) {
            interactedOutsideRef.current = true
          }
        }}
        onPointerDownOutside={event => {
          if (triggerRef.current?.contains(event.target as Node)) {
            event.preventDefault()
          }
        }}
      >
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
