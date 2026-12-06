// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { clampMenuPosition, type PetAction, PetMenu } from './menu'

const makeActions = (run = vi.fn()): PetAction[] => [
  { id: 'disabled', label: 'Disabled', disabled: true, run },
  { id: 'wave', label: 'Wave', run },
  { id: 'sit', label: 'Sit', run },
  { id: 'hide', label: 'Hide', run }
]

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024, writable: true })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768, writable: true })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Kit PetMenu', () => {
  it('clamps lower-right pointer (1000, 756) inside a 1024x768 viewport with 8px margin', () => {
    const MENU_W = 220
    const MENU_H = 180

    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute('role') === 'menu') {
        return {
          bottom: MENU_H,
          height: MENU_H,
          left: 0,
          right: MENU_W,
          top: 0,
          width: MENU_W,
          x: 0,
          y: 0,
          toJSON: () => ({})
        } as DOMRect
      }

      return { bottom: 0, height: 0, left: 0, right: 0, top: 0, width: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect
    })

    render(
      <PetMenu actions={makeActions()}>
        <div data-testid="pet-trigger" tabIndex={-1} />
      </PetMenu>
    )

    fireEvent.contextMenu(screen.getByTestId('pet-trigger'), { button: 2, clientX: 1000, clientY: 756 })

    const menu = screen.getByRole('menu')
    const left = Number.parseFloat(menu.style.left)
    const top = Number.parseFloat(menu.style.top)

    expect(left).toBeGreaterThanOrEqual(8)
    expect(left + MENU_W).toBeLessThanOrEqual(1024 - 8)
    expect(top).toBeGreaterThanOrEqual(8)
    expect(top + MENU_H).toBeLessThanOrEqual(768 - 8)
    expect(clampMenuPosition({ x: 1000, y: 756 }, { width: MENU_W, height: MENU_H }, { width: 1024, height: 768 })).toEqual({
      left: 780,
      top: 576
    })
  })

  it('opens on Shift+F10 and ContextMenu key, moves focus into the first enabled item, navigates with arrows, and restores focus on Escape', () => {
    const onOpenChange = vi.fn()
    const run = vi.fn()

    render(
      <PetMenu actions={makeActions(run)} onOpenChange={onOpenChange}>
        <div data-testid="pet-trigger" tabIndex={0} />
      </PetMenu>
    )

    const trigger = screen.getByTestId('pet-trigger')
    trigger.focus()
    expect(document.activeElement).toBe(trigger)

    fireEvent.keyDown(trigger, { key: 'F10', shiftKey: true })

    expect(onOpenChange).toHaveBeenCalledWith(true)
    const wave = screen.getByRole('menuitem', { name: 'Wave' })
    const sit = screen.getByRole('menuitem', { name: 'Sit' })
    const hide = screen.getByRole('menuitem', { name: 'Hide' })

    // First enabled item ("Wave") receives focus, skipping the disabled item.
    expect(document.activeElement).toBe(wave)

    fireEvent.keyDown(window, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(sit)

    fireEvent.keyDown(window, { key: 'End' })
    expect(document.activeElement).toBe(hide)

    fireEvent.keyDown(window, { key: 'Home' })
    expect(document.activeElement).toBe(wave)

    fireEvent.keyDown(window, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(hide)

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(onOpenChange).toHaveBeenLastCalledWith(false)
    expect(document.activeElement).toBe(trigger)

    // ContextMenu key also opens and moves focus into the menu.
    fireEvent.keyDown(trigger, { key: 'ContextMenu' })
    expect(screen.getByRole('menu')).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Wave' }))

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })
})
