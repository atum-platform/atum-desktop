import { ContextMenuItem } from '@/components/ui/context-menu'
import { type CopyActionOptions, useCopyAction } from '@/components/ui/copy-button'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'

export interface CopyMenuItemProps extends CopyActionOptions {
  className?: string
  disabled?: boolean
}

export function CopyDropdownItem({ className, disabled = false, ...options }: CopyMenuItemProps) {
  const { content, copy } = useCopyAction(options)

  return (
    <DropdownMenuItem
      className={className}
      disabled={disabled}
      onSelect={event => {
        event.preventDefault()
        void copy(event)
      }}
    >
      {content}
    </DropdownMenuItem>
  )
}

export function CopyContextMenuItem({ className, disabled = false, ...options }: CopyMenuItemProps) {
  const { content, copy } = useCopyAction(options)

  return (
    <ContextMenuItem
      className={className}
      disabled={disabled}
      onSelect={event => {
        event.preventDefault()
        void copy(event)
      }}
    >
      {content}
    </ContextMenuItem>
  )
}
