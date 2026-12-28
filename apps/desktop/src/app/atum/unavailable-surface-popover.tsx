import type { RefObject } from 'react'

import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'

export function UnavailableSurfacePopover({
  anchorRef,
  help,
  onOpenChange,
  open,
  status
}: {
  anchorRef: RefObject<HTMLButtonElement | null>
  help: string
  onOpenChange(open: boolean): void
  open: boolean
  status: string
}) {
  return (
    <Popover onOpenChange={onOpenChange} open={open}>
      <PopoverAnchor virtualRef={anchorRef as RefObject<HTMLElement>} />
      <PopoverContent
        className="atum-popover w-60"
        onOpenAutoFocus={event => event.preventDefault()}
        onPointerDownOutside={event => {
          if (anchorRef.current?.contains(event.target as Node)) {
            event.preventDefault()
          }
        }}
        side="right"
        sideOffset={8}
      >
        <p className="text-sm font-medium">{status}</p>
        <p className="mt-1 text-sm text-(--atum-ink-muted)">{help}</p>
      </PopoverContent>
    </Popover>
  )
}
