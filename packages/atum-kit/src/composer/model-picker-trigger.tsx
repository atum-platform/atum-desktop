/**
 * T3 Code's model chip, grafted from the trigger of apps/web/src/components/chat/ProviderModelPicker.tsx
 * with the composer's trigger classes from ComposerControlsBar.tsx (pingdotgg/t3code v0.1.11, vendored in
 * t3/upstream/; MIT, Copyright (c) 2026 T3 Tools Inc.): a ComposerControl holding the provider's mark, the
 * model's name (truncated, never pushing the composer) and an optional suffix such as the effort.
 *
 * The seams: upstream's trigger lives inside its own base-ui Popover and resolves the mark and name from
 * T3's provider catalogue. Here the host owns the popover (Radix `PopoverTrigger asChild` wraps this
 * button) and passes the mark and the label as nodes, so each app keeps its own model contracts.
 * Radix marks an open trigger with `data-state="open"` where base-ui sets `data-popup-open`; both are
 * styled.
 */
import { forwardRef, type ReactNode } from 'react'

import { cn } from './cn'
import { ComposerControl, type ComposerControlProps } from './composer-control'

/** ComposerControlsBar's MODEL_TRIGGER_STATES, plus Radix's open state. */
const MODEL_TRIGGER_STATES = 'data-popup-open:bg-accent data-popup-open:text-foreground'
const RADIX_OPEN_STATES = 'data-[state=open]:bg-accent data-[state=open]:text-foreground'

export interface ComposerModelPickerTriggerProps extends Omit<ComposerControlProps, 'children'> {
  /** The provider's mark, before the name. Hidden first when the row runs out of room. */
  mark?: ReactNode
  /** The model's name (or a loading placeholder). */
  label: ReactNode
  /** After the name: the effort, a warning or a badge. */
  suffix?: ReactNode
  /** Before the mark, for a status icon that must stay visible (a warning). */
  status?: ReactNode
}

export const ComposerModelPickerTrigger = forwardRef<HTMLButtonElement, ComposerModelPickerTriggerProps>(
  function ComposerModelPickerTrigger({ className, label, mark, size = 'sm', status, suffix, ...props }, ref) {
    return (
      <ComposerControl
        {...props}
        className={cn(
          'min-w-0 shrink justify-between whitespace-nowrap',
          'group/model-trigger',
          MODEL_TRIGGER_STATES,
          RADIX_OPEN_STATES,
          size === 'xs' ? 'min-w-13 shrink text-xs!' : 'min-w-13',
          className
        )}
        data-chat-provider-model-picker="true"
        ref={ref}
        size={size}
      >
        <span className={cn('flex min-w-0 flex-1 items-center', size === 'xs' ? 'gap-1' : 'gap-1.5')}>
          {status}
          {mark ? (
            // Narrow compacted composers hide the provider icon before truncating the name.
            <span className="contents" data-chat-provider-model-picker-icon>
              {mark}
            </span>
          ) : null}
          <span className="min-w-0 flex-1 overflow-hidden truncate max-w-56" data-chat-provider-model-picker-label="true">
            {label}
          </span>
          {suffix}
        </span>
      </ComposerControl>
    )
  }
)
