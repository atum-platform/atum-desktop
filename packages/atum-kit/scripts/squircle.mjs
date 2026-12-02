// Apple's continuous-corner rounded rectangle: the iOS app-icon outline, the shape SwiftUI draws for
// RoundedRectangle(cornerRadius:style: .continuous). Each corner eases from the straight edge into a
// circular arc with Bezier transitions instead of meeting the arc abruptly; Figma's "corner smoothing"
// at 0.6 is its iOS setting.
//
// Adapted from figma-squircle (MIT License, Copyright (c) 2021 Tien Pham,
// https://github.com/phamfoo/figma-squircle), which implements Figma's
// "Desperately seeking squircles" (https://www.figma.com/blog/desperately-seeking-squircles/).
// Changes: absolute coordinates, one uniform radius, structured commands for tests. Dependency-free.

const clamp = (value, low, high) => Math.min(high, Math.max(low, value))
const rad = degrees => (degrees * Math.PI) / 180

/**
 * One corner's measurements along an edge (figma-squircle getPathParamsForCorner, preserveSmoothing
 * false): when the corner would need more of the edge than `budget`, smoothing is reduced so it fits.
 */
export function squircleCorner({ cornerRadius, cornerSmoothing, budget }) {
  const radius = clamp(cornerRadius, 0, budget)
  let smoothing = clamp(cornerSmoothing, 0, 1)
  let p = (1 + smoothing) * radius

  if (radius > 0) {
    smoothing = Math.min(smoothing, budget / radius - 1)
    p = Math.min(p, budget)
  }

  const arcMeasure = 90 * (1 - smoothing)
  const arc = Math.sin(rad(arcMeasure / 2)) * radius * Math.SQRT2
  const angleAlpha = (90 - arcMeasure) / 2
  const p3ToP4 = radius * Math.tan(rad(angleAlpha / 2))
  const angleBeta = 45 * smoothing
  const c = p3ToP4 * Math.cos(rad(angleBeta))
  const d = c * Math.tan(rad(angleBeta))
  const b = (p - arc - c - d) / 3
  const a = 2 * b

  return { a, arc, b, c, d, p, radius, smoothing }
}

/**
 * The outline as absolute commands, clockwise from the top edge: per corner a line to where it
 * starts, an easing cubic, the circular arc, and the mirrored cubic. `radius` and `smoothing` are
 * clamped: radius to [0, half the shorter side], smoothing to [0, 1] and then to what fits.
 */
export function squircleCommands({ width, height = width, cornerRadius, cornerSmoothing }) {
  const corner = squircleCorner({ cornerRadius, cornerSmoothing, budget: Math.min(width, height) / 2 })
  const { a, arc, b, c, d, p, radius } = corner
  // Each corner: its point K, the travel direction into it (u) and out of it (v).
  const corners = [
    { k: [width, 0], u: [1, 0], v: [0, 1] },
    { k: [width, height], u: [0, 1], v: [-1, 0] },
    { k: [0, height], u: [-1, 0], v: [0, -1] },
    { k: [0, 0], u: [0, -1], v: [1, 0] }
  ]
  const at = ({ k, u, v }, along, across) => [k[0] + u[0] * along + v[0] * across, k[1] + u[1] * along + v[1] * across]
  const commands = [{ type: 'M', points: [at(corners[3], 0, p)] }]

  for (const k of corners) {
    commands.push(
      { type: 'L', points: [at(k, -p, 0)] },
      { type: 'C', points: [at(k, -p + a, 0), at(k, -p + a + b, 0), at(k, -(arc + d), d)] },
      { type: 'A', radius, points: [at(k, -d, d + arc)] },
      { type: 'C', points: [at(k, 0, d + arc + c), at(k, 0, d + arc + b + c), at(k, 0, p)] }
    )
  }

  commands.push({ type: 'Z', points: [] })

  return { commands, corner }
}

/** SVG path data for the outline, rounded to `precision` decimals. */
export function squirclePath(options, precision = 3) {
  const f = value => {
    const fixed = Number(value.toFixed(precision))

    return String(Object.is(fixed, -0) ? 0 : fixed)
  }
  const xy = ([x, y]) => `${f(x)} ${f(y)}`

  return squircleCommands(options)
    .commands.map(({ points, radius, type }) =>
      type === 'A' ? `A${f(radius)} ${f(radius)} 0 0 1 ${xy(points[0])}` : `${type}${points.map(xy).join(' ')}`
    )
    .join(' ')
}

/** The Kit's app-icon outline on a 100x100 box, from tokens.json `shape`. */
export function appIconPath(shape) {
  return squirclePath({ width: 100, cornerRadius: 100 * shape.appIconCornerRatio, cornerSmoothing: shape.appIconCornerSmoothing })
}
