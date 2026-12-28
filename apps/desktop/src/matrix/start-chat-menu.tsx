import { type RefObject, useRef } from 'react'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { MessageCircle, UserPlus, Users } from '@/lib/icons'

import { useRosterCreateButtonCopy } from './roster-create-button-copy'

export function MatrixStartChatMenu({
  canFindPeople,
  onCreate,
  onOpenChange,
  open,
  triggerRef
}: {
  canFindPeople: boolean
  onCreate(kind: 'start' | 'group' | 'friend'): void
  onOpenChange(open: boolean): void
  open: boolean
  triggerRef: RefObject<HTMLButtonElement | null>
}) {
  const copy = useRosterCreateButtonCopy()
  const interactedOutsideRef = useRef(false)

  return (
    <DropdownMenu modal={false} onOpenChange={onOpenChange} open={open}>
      <DropdownMenuTrigger asChild>
        <span aria-hidden className="pointer-events-none absolute inset-0" tabIndex={-1} />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="min-w-48"
        data-atum-create-menu-content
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
