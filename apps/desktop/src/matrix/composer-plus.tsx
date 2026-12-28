import { useStore } from '@nanostores/react'
import { Fragment, type ReactNode, useId } from 'react'

import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tip } from '@/components/ui/tooltip'
import { useI18n } from '@/i18n'
import { BarChart3, Calendar, Files, ImageIcon, Pin, Plus, Sparkles } from '@/lib/icons-core'
import { $betaFeatures } from '@/store/beta-features'

import { useMatrixCopy } from './copy'
import { useRichContentCopy } from './rich-content-copy'

/**
 * Every chat composer's one "+" (REQ-COMPOSER-UNIFIED-PLUS-01, owner 2026-12-07): the same button in an assistant's
 * chat, a person's, a group, a Team Space channel, a thread and an app's chat. What it holds is composed per chat:
 * the app's own declared screens first, then what can be attached (the same file pipeline the box always had, plus
 * polls and places where the chat takes them), then the assistant's routines and skills where the chat has one.
 * Where this chat takes no files, the Files entry stays, greyed, with one line saying why: the "+" is never hidden.
 * A chat that takes photos but no files (a Bot API app's) keeps Photos and greys only Files, with its reason.
 */
export type ComposerPlusKind = 'photos' | 'files' | 'poll' | 'location' | 'routines' | 'skills'

/** A screen an app declares for its chat's "+" (main resolves it; the renderer only names and launches it). */
export interface ComposerPlusAppAction {
  id: string
  label: string
  icon: ReactNode
  disabled?: boolean
  onSelect(): void
}

export interface ComposerPlusAvailability {
  photos: boolean
  files: boolean
  poll?: boolean
  location?: boolean
  routines: boolean
  skills: boolean
}

const ORDER: readonly ComposerPlusKind[] = ['photos', 'files', 'poll', 'location', 'routines', 'skills']

/** The built-in items that apply here, in the owner's order. */
export function composerPlusKinds(availability: ComposerPlusAvailability): ComposerPlusKind[] {
  return ORDER.filter(kind => availability[kind])
}

const ICONS: Record<ComposerPlusKind, ReactNode> = {
  photos: <ImageIcon aria-hidden />,
  files: <Files aria-hidden />,
  poll: <BarChart3 aria-hidden />,
  location: <Pin aria-hidden />,
  routines: <Calendar aria-hidden />,
  skills: <Sparkles aria-hidden />
}

export function ComposerPlusMenu({
  appActions = [],
  attachUnavailable,
  availability,
  disabled = false,
  onAction
}: {
  appActions?: readonly ComposerPlusAppAction[]
  /** Why this chat takes no files right now; shown under a greyed Files entry whenever Files doesn't apply. */
  attachUnavailable?: string
  availability: ComposerPlusAvailability
  disabled?: boolean
  onAction(kind: ComposerPlusKind): void
}) {
  const copy = useMatrixCopy()
  const rich = useRichContentCopy()
  const { t } = useI18n()
  const kinds = composerPlusKinds(availability)
  // Skills wait for beta accounts (store/beta-features.ts): the entry stays, greyed "Coming soon".
  const skillsSoon = !useStore($betaFeatures).granted
  const reasonId = useId()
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
    <DropdownMenu>
      <Tip label={copy.composerAdd}>
        <DropdownMenuTrigger asChild>
          <Button
            aria-label={copy.composerAdd}
            className="atum-icon-btn size-7"
            data-attach-closed={filesClosedAlone ? true : undefined}
            data-composer-plus
            disabled={disabled}
            size="icon"
            variant="ghost"
          >
            <Plus aria-hidden className="size-4" />
          </Button>
        </DropdownMenuTrigger>
      </Tip>
      {/* Atum Kit (FlowChat › Add menu): the app's own screens, then what to attach, then what to add to the
          assistant, then one quiet line (dropping and pasting, or why no file goes here), each set off by a separator. */}
      <DropdownMenuContent align="start" className="max-w-[min(20rem,calc(100vw-2rem))] min-w-56" side="top">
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
