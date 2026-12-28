import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tip } from '@/components/ui/tooltip'
import { MessageCircle, Plus, UserPlus, Users } from '@/lib/icons-core'

import { useRosterCreateButtonCopy } from './roster-create-button-copy'

/**
 * New, the plus to the right of the roster's search (layout r2 §4, owner 2026-11-24): a menu of what
 * Chat can make. New chat (⌘N runs it without the menu) is the "who do you want to talk to?" sheet;
 * then a group and a friend. A new assistant is the last row of the roster's Assistants (owner,
 * 2026-11-27). T3's MenuPopup recipe.
 */
export function MatrixStartChatButton({
  canFindPeople,
  disabled,
  onCreate
}: {
  canFindPeople: boolean
  disabled?: boolean
  onCreate(kind: 'start' | 'group' | 'friend'): void
}) {
  const copy = useRosterCreateButtonCopy()

  return (
    <DropdownMenu modal={false}>
      <Tip label={copy.newMenu}>
        <DropdownMenuTrigger asChild disabled={disabled}>
          <button
            aria-label={copy.newMenu}
            className="ak-iconbtn shrink-0 disabled:opacity-45"
            data-atum-create-menu
            data-icon-only
            type="button"
          >
            <Plus aria-hidden className="ak-icon" />
          </button>
        </DropdownMenuTrigger>
      </Tip>
      <DropdownMenuContent align="end" className="min-w-48" data-atum-create-menu-content>
        <DropdownMenuItem onSelect={() => onCreate('start')}>
          <MessageCircle aria-hidden />
          {copy.newChat}
          <DropdownMenuShortcut>⌘N</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onCreate('group')}>
          <Users aria-hidden />
          {copy.newGroup}
        </DropdownMenuItem>
        {canFindPeople && (
          <DropdownMenuItem onSelect={() => onCreate('friend')}>
            <UserPlus aria-hidden />
            {copy.addFriendTitle}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
