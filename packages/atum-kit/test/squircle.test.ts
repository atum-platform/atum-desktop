import { describe, expect, it } from 'vitest'

import { generate, readTokens } from '../scripts/build.mjs'
import { appIconPath, squircleCommands, squirclePath } from '../scripts/squircle.mjs'

type Point = [number, number]

const IOS = { cornerSmoothing: 0.6 }
interface SquircleOptions {
  cornerRadius: number
  cornerSmoothing: number
  width: number
}

const points = (options: SquircleOptions): Point[] =>
  squircleCommands(options).commands.flatMap(command => command.points as Point[])

const near = (set: Point[], [x, y]: Point) => set.some(([px, py]) => Math.abs(px - x) < 1e-9 && Math.abs(py - y) < 1e-9)

describe('the continuous-corner squircle', () => {
  it('is symmetric across both axes and the diagonal', () => {
    for (const size of [16, 20, 24, 100, 512]) {
      const all = points({ width: size, cornerRadius: size * 0.2237, ...IOS })

      for (const [x, y] of all) {
        expect(near(all, [size - x, y]), `mirror x of ${x},${y} at ${size}`).toBe(true)
        expect(near(all, [x, size - y]), `mirror y of ${x},${y} at ${size}`).toBe(true)
        expect(near(all, [y, x]), `diagonal of ${x},${y} at ${size}`).toBe(true)
      }
    }
  })

  it('keeps straight edges between the corners, and puts each arc on the corner circle', () => {
    const size = 100
    const { commands, corner } = squircleCommands({ width: size, cornerRadius: 22.37, ...IOS })
    const arcs = commands.filter(command => command.type === 'A')

    // Apple's continuous corner has flat edges, unlike a superellipse: the corner starts p from the
    // corner point, where p = (1 + smoothing) * radius.
    expect(corner.p).toBeCloseTo(1.6 * 22.37, 9)
    expect(commands[0]!.points[0]).toEqual([corner.p, 0])
    expect(commands[1]!.points[0]).toEqual([size - corner.p, 0])

    // The top-right arc runs on the circle of the radius inscribed in that corner.
    const [start] = commands[2]!.points.slice(-1) as Point[]
    const [end] = arcs[0]!.points as Point[]

    for (const [x, y] of [start!, end!]) {
      expect(Math.hypot(x - (size - 22.37), y - 22.37)).toBeCloseTo(22.37, 9)
    }

    expect(arcs).toHaveLength(4)
  })

  it('clamps the radius to half the side and the smoothing to what fits', () => {
    const size = 20
    const huge = squircleCommands({ width: size, cornerRadius: 50, cornerSmoothing: 3 })

    expect(huge.corner.radius).toBe(size / 2)
    expect(huge.corner.smoothing).toBe(0)
    expect(huge.corner.p).toBe(size / 2)

    // A radius whose smoothed corner would overrun the edge keeps its radius and loses smoothing.
    const tight = squircleCommands({ width: size, cornerRadius: 8, cornerSmoothing: 0.6 })
    expect(tight.corner.radius).toBe(8)
    expect(tight.corner.p).toBe(size / 2)
    expect(tight.corner.smoothing).toBeCloseTo(size / 2 / 8 - 1, 9)

    // Negative inputs mean a plain square, never a broken path.
    const square = squircleCommands({ width: size, cornerRadius: -4, cornerSmoothing: -1 })
    expect(square.corner).toMatchObject({ p: 0, radius: 0, smoothing: 0 })

    for (const [x, y] of points({ width: size, cornerRadius: -4, cornerSmoothing: -1 })) {
      expect([0, size]).toContain(x)
      expect([0, size]).toContain(y)
    }
  })

  it('draws the same shape at roster sizes as at icon sizes, inside its box', () => {
    const unit = points({ width: 1, cornerRadius: 0.2237, ...IOS })

    for (const size of [16, 20, 24, 56, 512]) {
      const scaled = points({ width: size, cornerRadius: size * 0.2237, ...IOS })

      expect(scaled).toHaveLength(unit.length)
      scaled.forEach(([x, y], index) => {
        expect(x).toBeGreaterThanOrEqual(0)
        expect(x).toBeLessThanOrEqual(size)
        expect(y).toBeGreaterThanOrEqual(0)
        expect(y).toBeLessThanOrEqual(size)
        expect(x / size).toBeCloseTo(unit[index]![0], 9)
        expect(y / size).toBeCloseTo(unit[index]![1], 9)
      })
    }
  })

  it('serializes to valid path data without negative zeros or long decimals', () => {
    const d = squirclePath({ width: 16, cornerRadius: 16 * 0.2237, ...IOS })

    expect(d).toMatch(/^M[\d. ]+( [LCA][\d. ]+)+ Z$/)
    expect(d).not.toMatch(/-0\b|\d\.\d{4,}/)
  })
})

describe('the Kit app-icon mask', () => {
  it('is the squircle the tokens declare, with the same corner ratio as the phone', async () => {
    const tokens = await readTokens()
    const { 'atum-kit.css': css } = await generate()

    expect(tokens.shape.appIconCornerRatio).toBe(tokens.phone.appIconCornerRatio)
    expect(css).toContain(`--ak-appicon-mask: url("data:image/svg+xml,`)
    expect(decodeURIComponent(css.match(/--ak-appicon-mask: url\("data:image\/svg\+xml,([^"]+)"\)/)![1]!)).toContain(
      `d='${appIconPath(tokens.shape)}'`
    )
  })
})
