import { afterEach, describe, expect, it } from 'vitest'

import { MARK } from './engine'
import { landingPoint, TITLEBAR_MARK, visibleMarkRect } from './landing'

const view = { height: 800, width: 1280 }

/** A title-bar lockup whose glyph is laid out at `rect` (jsdom lays nothing out itself). */
function titlebarMark(rect: { left: number; top: number; width: number; height: number }) {
  const lockup = document.createElement('span')
  lockup.setAttribute('data-atum-titlebar-mark', '')
  const glyph = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  glyph.setAttribute('data-atum-glyph', '')
  glyph.getBoundingClientRect = () =>
    ({ ...rect, bottom: rect.top + rect.height, right: rect.left + rect.width, x: rect.left, y: rect.top }) as DOMRect
  lockup.append(glyph)
  document.body.append(lockup)

  return glyph
}

const marks = () => document.querySelectorAll(TITLEBAR_MARK)

afterEach(() => {
  document.body.replaceChildren()
})

describe('where the launch eclipse lands', () => {
  it('lands on the title bar’s Atum mark, measured from its rect on screen', () => {
    titlebarMark({ height: 20, left: 112, top: 14, width: 20 })

    expect(landingPoint(marks(), view, { bare: true })).toEqual({ bare: true, r: 10 / MARK.face, x: 122, y: 24 })
  })

  it('follows the mark wherever the layout puts it (a compact window, another size)', () => {
    titlebarMark({ height: 16, left: 76, top: 10, width: 16 })

    const point = landingPoint(marks(), { height: 520, width: 640 }, { bare: true })

    expect(point).toMatchObject({ x: 84, y: 18 })
    expect(point?.r).toBeCloseTo(8 / MARK.face, 6)
  })

  it('picks the title bar actually on screen when several are mounted', () => {
    titlebarMark({ height: 0, left: 0, top: 0, width: 0 })
    titlebarMark({ height: 20, left: 1400, top: 14, width: 20 })
    titlebarMark({ height: 20, left: 300, top: 14, width: 20 })
    titlebarMark({ height: 20, left: 112, top: 14, width: 20 })

    expect(visibleMarkRect(marks(), view)).toEqual({ height: 20, left: 112, top: 14, width: 20 })
  })

  it('has nowhere to land when the mark is not laid out yet: the eclipse fades where it is', () => {
    titlebarMark({ height: 0, left: 0, top: 0, width: 0 })

    expect(landingPoint(marks(), view, { bare: true })).toBeUndefined()
  })

  it('has nowhere to land when no title bar is mounted', () => {
    expect(landingPoint(marks(), view, { bare: true })).toBeUndefined()
  })

  it('travels nowhere with reduced motion, even with the mark on screen', () => {
    titlebarMark({ height: 20, left: 112, top: 14, width: 20 })

    expect(landingPoint(marks(), view, { bare: true, reduced: true })).toBeUndefined()
  })
})
