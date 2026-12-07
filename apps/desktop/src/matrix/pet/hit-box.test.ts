import { expect, it } from 'vitest'

import { petHitBox } from './hit-box'

it('maps bounds and mirroring to only the current painted rectangle', () => {
  const info = {
    enabled: true,
    scale: 1,
    size: 1,
    frameW: 192,
    frameH: 208,
    bounds: { idle: { x: 30, y: 50, width: 100, height: 110 }, waving: { x: 20, y: 40, width: 120, height: 130 } }
  }

  expect(petHitBox(info, 'wave', 0.5)).toEqual({ left: 10, top: 20, width: 60, height: 65 })
  expect(petHitBox(info, 'wave', 0.5, true)).toEqual({ left: 26, top: 20, width: 60, height: 65 })
  expect(petHitBox(info, 'waiting', 0.5)).toEqual({ left: 15, top: 25, width: 50, height: 55 })
})
