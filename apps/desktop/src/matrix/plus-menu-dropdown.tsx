import { Fragment, type RefObject, useRef } from 'react'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'

import type { MatrixPlusMenuItem } from './plus-menu'

export function MatrixPlusMenuDropdown({
  items,
  onOpenChange,
  open,
  screen,
  triggerRef
}: {
  items: readonly MatrixPlusMenuItem[]
  onOpenChange(open: boolean): void
  open: boolean
  screen: string
  triggerRef: RefObject<HTMLButtonElement | null>
}) {
  const interactedOutsideRef = useRef(false)

  return (
    <DropdownMenu modal={false} onOpenChange={onOpenChange} open={open}>
      <DropdownMenuTrigger asChild>
        <span aria-hidden className="pointer-events-none absolute inset-0" tabIndex={-1} />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="min-w-52"
        data-atum-create-menu-content={screen}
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
        {items.map(item => (
          <Fragment key={item.id}>
            {item.separated && <DropdownMenuSeparator />}
            <DropdownMenuItem data-atum-create-item={item.id} onSelect={item.onSelect}>
              {item.icon}
              {item.label}
              {item.shortcut && <DropdownMenuShortcut>{item.shortcut}</DropdownMenuShortcut>}
            </DropdownMenuItem>
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
