import { type EclipsePoint, MARK } from './engine'

/**
 * Where the launch's eclipse lands: the permanent Atum mark at the left of the title bar (the
 * bare glyph of `AtumBrandLockup`, brand-mark.tsx). Owner 2026-12-01: the mark used to be the
 * primary agent's avatar in the chat header; the title bar now wears the Atum mark on every
 * screen, so the eclipse goes there.
 */
export const TITLEBAR_MARK = '[data-atum-titlebar-mark] [data-atum-glyph]'

export interface MarkRect {
  left: number
  top: number
  width: number
  height: number
}

interface Viewport {
  width: number
  height: number
}

function onScreen(rect: MarkRect, view: Viewport) {
  return (
    rect.width > 0 &&
    rect.height > 0 &&
    rect.left + rect.width > 0 &&
    rect.top + rect.height > 0 &&
    rect.left < view.width &&
    rect.top < view.height
  )
}

/**
 * The mark's rect on screen. Several title bars can be mounted at once (a hidden pane keeps
 * its own); the one laid out inside the window, leftmost then topmost, is the title bar's.
 * Nothing laid out (a layout still settling, a screen without a title bar): none.
 */
export function visibleMarkRect(elements: Iterable<Element>, view: Viewport): MarkRect | undefined {
  let best: MarkRect | undefined

  for (const element of elements) {
    // `visibility: hidden` keeps a rect; `checkVisibility` sees it (Chromium; absent in jsdom).
    if (typeof element.checkVisibility === 'function' && !element.checkVisibility({ visibilityProperty: true })) {
      continue
    }

    const rect = element.getBoundingClientRect()

    if (onScreen(rect, view) && (!best || rect.left < best.left || (rect.left === best.left && rect.top < best.top))) {
      best = { height: rect.height, left: rect.left, top: rect.top, width: rect.width }
    }
  }

  return best
}

/**
 * The point the eclipse lands on: the mark's centre, at the size whose round face fills the
 * mark's box (the glyph is drawn on the mark's 64-unit tile, as `MARK.face` has it). Reduced
 * motion has nothing travel, and a mark not on screen yet is no place to fly: both answer none,
 * and the eclipse fades where it is.
 */
export function landingPoint(
  elements: Iterable<Element>,
  view: Viewport,
  { bare = false, reduced = false }: { bare?: boolean; reduced?: boolean } = {}
): EclipsePoint | undefined {
  if (reduced) {
    return undefined
  }

  const rect = visibleMarkRect(elements, view)

  return rect
    ? { bare, r: rect.width / 2 / MARK.face, x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    : undefined
}
