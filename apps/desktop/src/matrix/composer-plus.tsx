import { lazy, type ReactNode, Suspense, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Tip } from '@/components/ui/tooltip'
import { Plus } from '@/lib/icons-core'

import { useMatrixCopy } from './copy'

const loadComposerPlusDropdown = () =>
  import('./composer-plus-menu').then(module => ({ default: module.ComposerPlusDropdown }))
const LazyComposerPlusDropdown = lazy(loadComposerPlusDropdown)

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
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const attachOpen = availability.photos || availability.files
  const attachNote = !availability.files ? attachUnavailable : undefined
  const filesClosedAlone = attachNote && !attachOpen ? attachNote : undefined

  const openMenu = (next: boolean) => {
    if (next) {
      void loadComposerPlusDropdown()
      setMounted(true)
    }

    setOpen(next)
  }

  return (
    <span className="relative inline-flex">
      <Tip label={copy.composerAdd}>
        <Button
          aria-expanded={open}
          aria-haspopup="menu"
          aria-label={copy.composerAdd}
          className="atum-icon-btn size-7"
          data-attach-closed={filesClosedAlone ? true : undefined}
          data-composer-plus
          disabled={disabled}
          onFocus={() => void loadComposerPlusDropdown()}
          onKeyDown={event => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              openMenu(!open)
            } else if (event.key === 'ArrowDown') {
              event.preventDefault()
              openMenu(true)
            }
          }}
          onPointerDown={event => {
            if (event.button !== 0 || event.ctrlKey) {
              return
            }

            if (!open) {
              event.preventDefault()
            }

            openMenu(!open)
          }}
          onPointerEnter={() => void loadComposerPlusDropdown()}
          ref={triggerRef}
          size="icon"
          type="button"
          variant="ghost"
        >
          <Plus aria-hidden className="size-4" />
        </Button>
      </Tip>
      {(open || mounted) && (
        <Suspense fallback={null}>
          <LazyComposerPlusDropdown
            appActions={appActions}
            attachUnavailable={attachUnavailable}
            availability={availability}
            onAction={onAction}
            onOpenChange={setOpen}
            open={open}
            triggerRef={triggerRef}
          />
        </Suspense>
      )}
    </span>
  )
}
