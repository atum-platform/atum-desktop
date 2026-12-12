import { lookContrast } from '../look/contrast'

/** WCAG AA for text: every colour a message's own markup asks for must reach it on its surface. */
export const MATRIX_RICH_TEXT_MIN_CONTRAST = 4.5

/** The opaque colour text sits on and the ink it is drawn in, both `#RRGGBB`. */
export interface MatrixRichSurface {
  fill: string
  ink: string
}

interface Rgba {
  r: number
  g: number
  b: number
  a: number
}

const clamp = (value: number) => Math.min(255, Math.max(0, value))

function hex({ r, g, b }: Rgba): string {
  return `#${[r, g, b].map(value => Math.round(clamp(value)).toString(16).padStart(2, '0')).join('').toUpperCase()}`
}

/** A computed CSS colour (`rgb()`, `rgba()`, `color(srgb …)` from `color-mix`, or hex). */
export function parseComputedColor(value: string | null | undefined): Rgba | null {
  const text = value?.trim().toLowerCase() ?? ''

  if (text === '' || text === 'transparent') {
    return text === 'transparent' ? { r: 0, g: 0, b: 0, a: 0 } : null
  }

  const hexMatch = /^#([0-9a-f]{6})([0-9a-f]{2})?$/u.exec(text)

  if (hexMatch) {
    const digits = hexMatch[1]!

    return {
      r: parseInt(digits.slice(0, 2), 16),
      g: parseInt(digits.slice(2, 4), 16),
      b: parseInt(digits.slice(4, 6), 16),
      a: hexMatch[2] ? parseInt(hexMatch[2], 16) / 255 : 1
    }
  }

  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/u.exec(text)

  if (rgb) {
    const alpha = rgb[4] === undefined ? 1 : rgb[4].endsWith('%') ? Number(rgb[4].slice(0, -1)) / 100 : Number(rgb[4])

    return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]), a: alpha }
  }

  const srgb = /^color\(srgb\s+([\d.e-]+)\s+([\d.e-]+)\s+([\d.e-]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/u.exec(text)

  if (srgb) {
    const alpha = srgb[4] === undefined ? 1 : srgb[4].endsWith('%') ? Number(srgb[4].slice(0, -1)) / 100 : Number(srgb[4])

    return { r: Number(srgb[1]) * 255, g: Number(srgb[2]) * 255, b: Number(srgb[3]) * 255, a: alpha }
  }

  return null
}

/** Paint translucent layers (innermost first) over an opaque base, as the compositor does. */
export function compositeLayers(layers: readonly Rgba[], base: Rgba): string {
  let painted = base

  for (const layer of [...layers].reverse()) {
    const a = Math.min(1, Math.max(0, layer.a))

    painted = {
      r: layer.r * a + painted.r * (1 - a),
      g: layer.g * a + painted.g * (1 - a),
      b: layer.b * a + painted.b * (1 - a),
      a: 1
    }
  }

  return hex(painted)
}

/**
 * The surface the rich text actually sits on: its own and its ancestors' computed backgrounds,
 * composited until one is opaque. A window over vibrancy has no opaque ancestor; then the base is
 * black under light ink and white under dark ink, the material it stands for. Null when the ink
 * itself cannot be read: the message's colours are then left out, never guessed.
 */
export function measureMatrixRichSurface(element: Element | null): MatrixRichSurface | null {
  if (!element || typeof getComputedStyle !== 'function') {
    return null
  }

  const ink = parseComputedColor(getComputedStyle(element).color)

  if (!ink) {
    return null
  }

  const layers: Rgba[] = []
  let base: Rgba | null = null

  for (let node: Element | null = element; node; node = node.parentElement) {
    const background = parseComputedColor(getComputedStyle(node).backgroundColor)

    if (!background || background.a <= 0) {
      continue
    }

    if (background.a >= 1) {
      base = background

      break
    }

    layers.push(background)
  }

  const inkHex = hex(ink)
  const lightInk = (lookContrast(inkHex, '#000000') ?? 0) > (lookContrast(inkHex, '#FFFFFF') ?? 0)

  return {
    fill: compositeLayers(layers, base ?? (lightInk ? { r: 0, g: 0, b: 0, a: 1 } : { r: 255, g: 255, b: 255, a: 1 })),
    ink: inkHex
  }
}

const passes = (a: string, b: string) => (lookContrast(a, b) ?? 0) >= MATRIX_RICH_TEXT_MIN_CONTRAST

/**
 * Which of a span's declared colours may be drawn on this surface (stricter than iOS's 3:1, so
 * every drawn text colour meets AA): its text colour only at 4.5:1 against what it sits on, its
 * background only while the text drawn on it (its own colour, else the surface's ink) keeps
 * 4.5:1. Unmeasured surface: neither.
 */
export function matrixRichSpanColors(
  declared: { color: string | null; background: string | null },
  surface: MatrixRichSurface | null
): { color?: string; background?: string } {
  if (!surface) {
    return {}
  }

  const { color, background } = declared

  if (background) {
    if (color && passes(color, background)) {
      return { color, background }
    }

    if (passes(surface.ink, background)) {
      return { background }
    }
  }

  return color && passes(color, surface.fill) ? { color } : {}
}
