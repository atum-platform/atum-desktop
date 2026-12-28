import { Tooltip as TooltipPrimitive } from 'radix-ui'
import * as React from 'react'

import { cn } from '@/lib/utils'
import { useAppViewOverlayHoldWhenOverlapping } from '@/store/use-app-view-overlay'

export function suppressNonKeyboardFocusOpen(event: React.FocusEvent<HTMLElement>): void {
  let keyboardFocus = true

  try {
    keyboardFocus = event.currentTarget.matches(':focus-visible')
  } catch {
    // Selector unsupported (older jsdom) — keep Radix's default focus-open.
  }

  if (!keyboardFocus) {
    event.preventDefault()
  }
}

export function TooltipProvider({
  delayDuration = 0,
  // Tips are labels, not interactive surfaces. Hoverable content + Radix's
  // pointer-grace bridge is what leaves tips stuck open — especially over
  // Electron `-webkit-app-region: drag` chrome where pointermove never fires
  // to clear the grace area. Default off so open state tracks the trigger only.
  disableHoverableContent = true,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delayDuration={delayDuration}
      disableHoverableContent={disableHoverableContent}
      {...props}
    />
  )
}

export function Tooltip({ ...props }: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />
}

export function TooltipTrigger({ onFocus, ...props }: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return (
    <TooltipPrimitive.Trigger
      data-slot="tooltip-trigger"
      onFocus={event => {
        onFocus?.(event)
        suppressNonKeyboardFocusOpen(event)
      }}
      {...props}
    />
  )
}

/**
 * Holds the app-view token only while the tip's own chip is over a native
 * view. Rendered AFTER the chip so React has already attached the chip's ref
 * by the time this layout effect measures it.
 */
function TooltipAppViewHold({ chipRef }: { chipRef: React.RefObject<HTMLSpanElement | null> }): null {
  useAppViewOverlayHoldWhenOverlapping(chipRef)

  return null
}

export function TooltipContent({
  className,
  sideOffset = 6,
  children,
  ...props
}: Omit<React.ComponentProps<typeof TooltipPrimitive.Content>, 'asChild' | 'forceMount'>) {
  const chipRef = React.useRef<HTMLSpanElement>(null)

  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        className={cn('pointer-events-none z-[200] w-fit max-w-64 select-none', className)}
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        {...props}
      >
        <span
          className="box-decoration-clone inline bg-foreground px-1.5 py-1 text-[11px] font-bold leading-normal text-background [font-family:Arial,sans-serif] [&>*]:!inline-flex"
          ref={chipRef}
        >
          {children}
        </span>
        <TooltipAppViewHold chipRef={chipRef} />
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  )
}

export interface RadixTipProps extends Omit<React.ComponentProps<typeof TooltipPrimitive.Content>, 'content'> {
  label: React.ReactNode
  anchor: HTMLElement
  dismiss(): void
}

// Radix supplies its trigger ref and generated description ID through asChild.
// Connect them to the existing button without rendering a second trigger.
function TipAnchor({ anchor, ref, 'aria-describedby': id }: {
  anchor: HTMLElement; ref?: React.Ref<HTMLElement>; 'aria-describedby'?: string
}) {
  React.useImperativeHandle(ref, () => anchor, [anchor])
  React.useLayoutEffect(() => {
    if (!id) { return }
    const previous = anchor.getAttribute('aria-describedby')
    anchor.setAttribute('aria-describedby', previous ? `${previous} ${id}` : id)

    return () => {
      if (previous) { anchor.setAttribute('aria-describedby', previous) }
      else { anchor.removeAttribute('aria-describedby') }
    }
  }, [anchor, id])

  return null
}

export function RadixTip({ label, anchor, dismiss, side, ...props }: RadixTipProps) {
  return (
    <TooltipProvider disableHoverableContent>
      <Tooltip disableHoverableContent onOpenChange={open => { if (!open) { dismiss() } }} open>
        <TooltipTrigger asChild><TipAnchor anchor={anchor} /></TooltipTrigger>
        <TooltipContent side={side} {...props}>
          {label}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}
