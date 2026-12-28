import { lazy, Suspense, useRef, useState } from 'react'

import { Tip } from '@/components/ui/tooltip'
import { Plus } from '@/lib/icons-core'

import { useRosterCreateButtonCopy } from './roster-create-button-copy'

const loadMatrixStartChatMenu = () =>
  import('./start-chat-menu').then(module => ({ default: module.MatrixStartChatMenu }))
const LazyMatrixStartChatMenu = lazy(loadMatrixStartChatMenu)

/**
 * New, the plus to the right of the roster's search (layout r2 §4, owner 2026-11-24): a menu of what
 * Chat can make. New chat (⌘N runs it without the menu) is the "who do you want to talk to?" sheet;
 * then a group and a friend. A new assistant is the last row of the roster's Assistants (owner,
 * 2026-11-27). T3's MenuPopup recipe.
 */
export function MatrixStartChatButton({
  canFindPeople,
  disabled,
  onCreate
}: {
  canFindPeople: boolean
  disabled?: boolean
  onCreate(kind: 'start' | 'group' | 'friend'): void
}) {
  const copy = useRosterCreateButtonCopy()
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)

  const openMenu = (next: boolean) => {
    if (disabled && next) {
      return
    }

    if (next) {
      void loadMatrixStartChatMenu()
      setMounted(true)
    }

    setOpen(next)
  }

  return (
    <span className="relative inline-flex shrink-0">
      <Tip label={copy.newMenu}>
        <button
          aria-expanded={open}
          aria-haspopup="menu"
          aria-label={copy.newMenu}
          className="ak-iconbtn shrink-0 disabled:opacity-45"
          data-atum-create-menu
          data-icon-only
          disabled={disabled}
          onFocus={() => void loadMatrixStartChatMenu()}
          onKeyDown={event => {
            if (disabled) {
              return
            }

            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              openMenu(!open)
            } else if (event.key === 'ArrowDown') {
              event.preventDefault()
              openMenu(true)
            }
          }}
          onPointerDown={event => {
            if (disabled || event.button !== 0 || event.ctrlKey) {
              return
            }

            if (!open) {
              event.preventDefault()
            }

            openMenu(!open)
          }}
          onPointerEnter={() => void loadMatrixStartChatMenu()}
          ref={triggerRef}
          type="button"
        >
          <Plus aria-hidden className="ak-icon" />
        </button>
      </Tip>
      {(open || mounted) && (
        <Suspense fallback={null}>
          <LazyMatrixStartChatMenu
            canFindPeople={canFindPeople}
            onCreate={onCreate}
            onOpenChange={setOpen}
            open={open}
            triggerRef={triggerRef}
          />
        </Suspense>
      )}
    </span>
  )
}
