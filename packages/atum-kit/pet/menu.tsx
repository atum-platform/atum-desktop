import { type MouseEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export interface PetAction {
  id: string
  label: string
  disabled?: boolean
  run(): void
}

export interface PetMenuProps {
  actions: readonly PetAction[]
  children: ReactNode
  onOpenChange?(open: boolean): void
}

export interface PetActionsProps {
  actions: readonly PetAction[]
}

/** Portable browser context menu for the pet stage (Atum Kit glass menu, zero host UI dependencies). */
export function PetMenu({ actions, children, onOpenChange }: PetMenuProps) {
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const onOpenChangeRef = useRef(onOpenChange)
  onOpenChangeRef.current = onOpenChange

  const close = () => {
    setAnchor(current => {
      if (current !== null) {
        onOpenChangeRef.current?.(false)
      }

      return null
    })
  }

  const handleContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    if (actions.length === 0) {
      return
    }

    event.preventDefault()
    setAnchor({ x: event.clientX, y: event.clientY })
    onOpenChangeRef.current?.(true)
  }

  useEffect(() => {
    if (!anchor) {
      return
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        close()
      }
    }

    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) {
        return
      }

      close()
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('pointerdown', onPointerDown, { capture: true })

    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('pointerdown', onPointerDown, { capture: true })
    }
  }, [anchor])

  return (
    <>
      <div className="contents" onContextMenu={handleContextMenu}>
        {children}
      </div>
      {anchor && typeof window !== 'undefined' && window.document.body
        ? createPortal(
            <div
              className="ak-menu ak-glass"
              data-pet-own
              ref={menuRef}
              role="menu"
              style={{
                left: anchor.x,
                position: 'fixed',
                top: anchor.y,
                zIndex: 50
              }}
            >
              {actions.map(action => (
                <button
                  aria-disabled={action.disabled ? 'true' : undefined}
                  className="ak-menu-item"
                  disabled={action.disabled}
                  key={action.id}
                  onClick={() => {
                    if (action.disabled) {
                      return
                    }

                    close()
                    action.run()
                  }}
                  role="menuitem"
                  type="button"
                >
                  {action.label}
                </button>
              ))}
            </div>,
            window.document.body
          )
        : null}
    </>
  )
}

/** Keyboard-accessible button grid sharing the exact same action list as `PetMenu`. */
export function PetActions({ actions }: PetActionsProps) {
  return (
    <div style={{ display: 'grid', gap: 4, gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
      {actions.map(action => (
        <button
          className="ak-btn ak-btn--plain ak-btn--sm"
          disabled={action.disabled}
          key={action.id}
          onClick={action.run}
          type="button"
        >
          {action.label}
        </button>
      ))}
    </div>
  )
}
