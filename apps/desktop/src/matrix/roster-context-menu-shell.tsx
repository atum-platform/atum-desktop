import { type ReactNode, Suspense, useLayoutEffect, useRef } from 'react'

import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'

export interface ContextMenuOpenRequest {
  x: number
  y: number
  seq: number
}

export function RosterContextMenuOverlay({
  children,
  onCloseAutoFocus,
  onOpenChange,
  openRequest
}: {
  children: ReactNode
  onCloseAutoFocus(event: Event): void
  onOpenChange(open: boolean): void
  openRequest: ContextMenuOpenRequest
}) {
  const triggerRef = useRef<HTMLSpanElement>(null)
  const lastSeq = useRef(0)

  useLayoutEffect(() => {
    if (openRequest.seq === lastSeq.current || !triggerRef.current) {
      return
    }

    lastSeq.current = openRequest.seq
    triggerRef.current.dispatchEvent(
      new window.MouseEvent('contextmenu', {
        bubbles: true,
        cancelable: true,
        button: 2,
        clientX: openRequest.x,
        clientY: openRequest.y
      })
    )
  }, [openRequest])

  return (
    <ContextMenu onOpenChange={onOpenChange}>
      <ContextMenuTrigger
        aria-hidden
        data-matrix-synthetic-context-trigger
        ref={triggerRef}
        style={{ display: 'none' }}
      />
      <ContextMenuContent className="min-w-52" data-matrix-roster-menu onCloseAutoFocus={onCloseAutoFocus}>
        <Suspense fallback={null}>{children}</Suspense>
      </ContextMenuContent>
    </ContextMenu>
  )
}
