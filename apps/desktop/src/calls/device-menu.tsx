import { type ReactNode } from 'react'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { ChevronDown } from '@/lib/icons'
import { cn } from '@/lib/utils'

import type { CallCopy } from './copy'
import type { CallDeviceChoice, CallDeviceKind, CallExperienceSource } from './model'

/** The system default is offered as the empty device ID; the engine follows the system's choice. */
const SYSTEM_DEFAULT = ''

export const callDeviceLabel = (copy: CallCopy, kind: CallDeviceKind) =>
  kind === 'audioinput' ? copy.microphoneLabel : kind === 'videoinput' ? copy.cameraLabel : copy.speakerLabel

/**
 * One device picker (microphone, camera or speaker). The system default comes first; an empty list
 * says so instead of showing an empty menu.
 */
export function CallDeviceMenu({
  children,
  className,
  choice,
  copy,
  kind,
  source
}: {
  /** The trigger's face; a small caret when absent. */
  children?: ReactNode
  className?: string
  choice: CallDeviceChoice | undefined
  copy: CallCopy
  kind: CallDeviceKind
  source: CallExperienceSource
}) {
  const label = callDeviceLabel(copy, kind)
  const options = choice?.options ?? []
  const active = options.some(option => option.deviceId === choice?.active) ? choice?.active : SYSTEM_DEFAULT

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          aria-label={label}
          className={cn(
            'inline-flex items-center justify-center rounded-full text-white/85 outline-none hover:bg-white/15 hover:text-white focus-visible:ring-2 focus-visible:ring-white/70',
            children ? 'size-11 bg-white/12 text-[1.25rem]' : 'size-6 text-[0.75rem]',
            className
          )}
          data-call-device-menu={kind}
          type="button"
        >
          {children ?? <ChevronDown aria-hidden className="size-3" />}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" className="min-w-56" side="top">
        <DropdownMenuLabel>{label}</DropdownMenuLabel>
        {options.length === 0 ? (
          <DropdownMenuItem disabled>{copy.noDeviceFound}</DropdownMenuItem>
        ) : (
          <DropdownMenuRadioGroup onValueChange={deviceId => source.selectDevice(kind, deviceId)} value={active}>
            <DropdownMenuRadioItem value={SYSTEM_DEFAULT}>{copy.systemDefaultDevice}</DropdownMenuRadioItem>
            {options
              .filter(option => option.deviceId !== SYSTEM_DEFAULT && option.deviceId !== 'default')
              .map(option => (
                <DropdownMenuRadioItem key={option.deviceId} value={option.deviceId}>
                  {option.label || label}
                </DropdownMenuRadioItem>
              ))}
          </DropdownMenuRadioGroup>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
