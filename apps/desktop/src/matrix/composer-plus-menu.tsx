import { useStore } from '@nanostores/react'
import { Fragment, type ReactNode, type RefObject, useId, useRef } from 'react'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useI18n } from '@/i18n'
import { BarChart3, Calendar, Files, ImageIcon, Pin, Sparkles } from '@/lib/icons'
import { $betaFeatures } from '@/store/beta-features'

import {
  type ComposerPlusAppAction,
  type ComposerPlusAvailability,
  type ComposerPlusKind,
  composerPlusKinds
} from './composer-plus'
import { useMatrixCopy } from './copy'
import { useRichContentCopy } from './rich-content-copy'

const ICONS: Record<ComposerPlusKind, ReactNode> = {
  photos: <ImageIcon aria-hidden />,
  files: <Files aria-hidden />,
  poll: <BarChart3 aria-hidden />,
  location: <Pin aria-hidden />,
  routines: <Calendar aria-hidden />,
  skills: <Sparkles aria-hidden />
}

export function ComposerPlusDropdown({
  appActions,
  attachUnavailable,
  availability,
  onAction,
  onOpenChange,
  open,
  triggerRef
}: {
  appActions: readonly ComposerPlusAppAction[]
  attachUnavailable?: string
  availability: ComposerPlusAvailability
  onAction(kind: ComposerPlusKind): void
  onOpenChange(open: boolean): void
  open: boolean
  triggerRef: RefObject<HTMLButtonElement | null>
}) {
  const copy = useMatrixCopy()
  const rich = useRichContentCopy()
  const { t } = useI18n()
  const kinds = composerPlusKinds(availability)
  // Skills wait for beta accounts (store/beta-features.ts): the entry stays, greyed "Coming soon".
  const skillsSoon = !useStore($betaFeatures).granted
  const reasonId = useId()
  const interactedOutsideRef = useRef(false)
  const attachOpen = availability.photos || availability.files
  const attachNote = !availability.files ? attachUnavailable : undefined
  // With Photos open, the greyed Files entry follows it in the attach group; otherwise it stands alone.
  const filesClosedAlone = attachNote && !attachOpen ? attachNote : undefined

  const filesClosed = (
    <DropdownMenuItem aria-describedby={reasonId} data-composer-plus-attach-closed disabled>
      {ICONS.files}
      {copy.attachFiles}
    </DropdownMenuItem>
  )

  const labels: Record<ComposerPlusKind, string> = {
    photos: copy.attachPhotos,
    files: copy.attachFiles,
    poll: rich.createPoll,
    location: rich.shareLocation,
    routines: copy.addRoutines,
    skills: copy.addSkills
  }

  return (
    <DropdownMenu onOpenChange={onOpenChange} open={open}>
      <DropdownMenuTrigger asChild>
        <span aria-hidden className="pointer-events-none absolute inset-0" tabIndex={-1} />
      </DropdownMenuTrigger>
      {/* Atum Kit (FlowChat › Add menu): the app's own screens, then what to attach, then what to add to the
          assistant, then one quiet line (dropping and pasting, or why no file goes here), each set off by a separator. */}
      <DropdownMenuContent
        align="start"
        className="max-w-[min(20rem,calc(100vw-2rem))] min-w-56"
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
        side="top"
      >
        {appActions.length > 0 && (
          <>
            {appActions.map(action => (
              <DropdownMenuItem
                data-composer-plus-app-action={action.id}
                disabled={action.disabled}
                key={action.id}
                onSelect={action.onSelect}
              >
                {action.icon}
                {action.label}
              </DropdownMenuItem>
            ))}
            {(kinds.length > 0 || filesClosedAlone) && <DropdownMenuSeparator />}
          </>
        )}
        {filesClosedAlone && filesClosed}
        {[
          kinds.filter(kind => kind === 'photos' || kind === 'files' || kind === 'poll' || kind === 'location'),
          kinds.filter(kind => kind === 'routines' || kind === 'skills')
        ]
          .filter(group => group.length > 0)
          .map((group, index) => (
            <Fragment key={group[0]}>
              {(index > 0 || filesClosedAlone) && <DropdownMenuSeparator />}
              {group.map(kind => {
                const soon = kind === 'skills' && skillsSoon

                return (
                  <Fragment key={kind}>
                    <DropdownMenuItem
                      data-composer-plus-coming-soon={soon ? true : undefined}
                      disabled={soon}
                      onSelect={() => onAction(kind)}
                    >
                      {ICONS[kind]}
                      {labels[kind]}
                      {soon && <span className="ml-auto pl-3">{t.surfaces.comingSoon}</span>}
                    </DropdownMenuItem>
                    {kind === 'photos' && attachNote && filesClosed}
                  </Fragment>
                )
              })}
            </Fragment>
          ))}
        {(attachOpen || attachNote) && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel
              className="font-normal whitespace-normal text-(--ak-ink-3) [font:var(--ak-t-caption)]"
              data-composer-plus-attach-reason={attachNote ? true : undefined}
              data-composer-plus-hint={attachOpen && !attachNote ? true : undefined}
              id={attachNote ? reasonId : undefined}
            >
              {attachNote ?? copy.plusHint}
            </DropdownMenuLabel>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
