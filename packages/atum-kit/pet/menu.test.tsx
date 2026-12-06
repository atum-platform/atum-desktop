// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { clampMenuPosition, type PetAction, PetMenu } from './menu'
import type { PetInfo } from './pet'
import { PetStage } from './stage'

const makeActions = (run = vi.fn()): PetAction[] => [
  { id: 'disabled', label: 'Disabled', disabled: true, run },
  { id: 'wave', label: 'Wave', run },
  { id: 'sit', label: 'Sit', run },
  { id: 'hide', label: 'Hide', run }
]

const box = (left: number, right: number, top: number, bottom: number) =>
  ({
    bottom,
    height: bottom - top,
    left,
    right,
    toJSON: () => ({}),
    top,
    width: right - left,
    x: left,
    y: top
  }) as DOMRect

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024, writable: true })
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768, writable: true })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Kit PetMenu', () => {
  it('clamps lower-right pointer (1000, 756) inside a 1024x768 viewport with 8px margin', () => {
    const MENU_W = 220
    const MENU_H = 180

    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute('role') === 'menu') {
        return box(0, MENU_W, 0, MENU_H)
      }

      return box(0, 0, 0, 0)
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
    expect(
      clampMenuPosition({ x: 1000, y: 756 }, { width: MENU_W, height: MENU_H }, { width: 1024, height: 768 })
    ).toEqual({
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

  it('makes PetStage hit-box Tab-reachable (tabIndex=0), opens menu via Shift+F10 / ContextMenu, and restores focus on Escape', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this.hasAttribute('data-matrix-pet-stroll') || this.hasAttribute('data-pet-stage-root')) {
        return box(0, 600, 0, 500)
      }

      if (this.hasAttribute('data-pet-hit-box')) {
        return box(100, 180, 400, 480)
      }

      if (this.getAttribute('role') === 'menu') {
        return box(0, 220, 0, 140)
      }

      return box(0, 0, 0, 0)
    })

    const info: PetInfo = {
      displayName: 'Gigi',
      enabled: true,
      frameH: 208,
      frameW: 192,
      loopMs: 1100,
      scale: 1,
      size: 1,
      slug: 'gigi'
    }

    render(
      <div data-pet-stage-root>
        <PetStage actions={makeActions()} info={info} still work="idle" />
      </div>
    )

    const hit = document.querySelector<HTMLElement>('[data-pet-hit-box]')!
    const stageLayer = hit.closest('[data-matrix-pet-stroll]')!

    expect(stageLayer.getAttribute('aria-hidden')).toBeNull()
    expect(hit.tabIndex).toBe(0)
    expect(hit.getAttribute('role')).toBe('button')
    expect(hit.getAttribute('aria-label')).toBe('Gigi pet')
    expect(hit.getAttribute('aria-haspopup')).toBe('menu')

    hit.focus()
    expect(document.activeElement).toBe(hit)

    fireEvent.keyDown(hit, { key: 'F10', shiftKey: true })
    expect(screen.getByRole('menu')).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Wave' }))

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(hit)

    fireEvent.keyDown(hit, { key: 'ContextMenu' })
    expect(screen.getByRole('menu')).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Wave' }))

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(hit)
  })
})
