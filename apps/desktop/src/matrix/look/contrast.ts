/**
 * WCAG 2.x contrast for look-pack colours, matched to the platform and iOS (atum-mobile
 * `LookPresentation.swift`): sRGB linearised with the 0.04045 threshold, relative luminance
 * `0.2126 R + 0.7152 G + 0.0722 B`, ratio `(L_high + 0.05) / (L_low + 0.05)`. A `#RRGGBBAA`
 * colour is measured as its opaque RGB: alpha is ignored, never composited over the ground.
 *
 * Not `themes/color.ts`: that helper uses the older 0.03928 threshold and refuses 8-digit hex,
 * and both clients must decide the same boundary cases identically.
 */

const HEX = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/iu

/** One sRGB channel in 0..1, linearised. */
export function linearChannel(value: number): number {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

/** Relative luminance of `#RRGGBB` or `#RRGGBBAA` (alpha ignored); null for anything else. */
export function lookLuminance(hex: string): number | null {
  const match = HEX.exec(hex)

  if (!match) {
    return null
  }

  const [r, g, b] = [0, 2, 4].map(at => linearChannel(parseInt(match[1]!.slice(at, at + 2), 16) / 255))

  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}

/** WCAG contrast ratio (1..21) between two look colours; null when either is not a hex colour. */
export function lookContrast(a: string, b: string): number | null {
  const la = lookLuminance(a)
  const lb = lookLuminance(b)

  if (la === null || lb === null) {
    return null
  }

  return la >= lb ? (la + 0.05) / (lb + 0.05) : (lb + 0.05) / (la + 0.05)
}

export const LOOK_BLACK = '#000000'
export const LOOK_WHITE = '#FFFFFF'

/** Black or white, whichever contrasts more with the fill; a tie goes to black. */
export function inkForRatios(onBlack: number, onWhite: number): typeof LOOK_BLACK | typeof LOOK_WHITE {
  return onBlack >= onWhite ? LOOK_BLACK : LOOK_WHITE
}

/** The ink drawn on an accent fill: the look declares no accent ink, so black or white. */
export function inkOnFill(fill: string): typeof LOOK_BLACK | typeof LOOK_WHITE {
  return inkForRatios(lookContrast(LOOK_BLACK, fill) ?? 0, lookContrast(LOOK_WHITE, fill) ?? 0)
}

/** `ink` painted at `opacity` over an opaque `ground` (alphas in the hex ignored), as `#RRGGBB`. */
export function lookPaintedOver(ink: string, opacity: number, ground: string): string | null {
  const a = HEX.exec(ink)?.[1]
  const b = HEX.exec(ground)?.[1]

  if (!a || !b) {
    return null
  }

  return `#${[0, 2, 4]
    .map(at => {
      const value = parseInt(a.slice(at, at + 2), 16) * opacity + parseInt(b.slice(at, at + 2), 16) * (1 - opacity)

      return Math.round(value).toString(16).padStart(2, '0')
    })
    .join('')
    .toUpperCase()}`
}

/** A chip fill below this contrast against the ground draws the ground's hairline. */
export const LOOK_HAIRLINE_MIN_CONTRAST = 3

/** Strictly under 3:1 (exactly 3.0 needs none). */
export function hairlineForRatio(ratio: number): boolean {
  return ratio < LOOK_HAIRLINE_MIN_CONTRAST
}
