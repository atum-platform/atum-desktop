import { inkOnFill, LOOK_BLACK, lookContrast, lookPaintedOver } from './contrast'

/** Text inside a bubble (links, quotes, code) meets WCAG AA against that bubble's own fill. */
export const BUBBLE_TEXT_MIN_CONTRAST = 4.5
/** A quote's bar is non-text UI: at least 3:1 against the bubble. */
export const BUBBLE_QUOTE_BAR_MIN_CONTRAST = 3
/** The bar's ink share before it falls back to full ink. */
const QUOTE_BAR_SHARE = 0.55
/** The code tint's ink shares, strongest first; none keeps the bubble's fill. */
const CODE_FILL_SHARES = [0.08, 0.05, 0.03] as const

export interface BubbleRichTextLook {
  /** Link colour: the look's accent where it passes on this bubble, else the bubble's ink. */
  link: string
  quoteBar: string
  /** Code background: a tint of the ink over the bubble that keeps the ink at AA. */
  codeFill: string
  /** The colour scheme of the bubble's own fill (dark ink means a light bubble), so code that
   * follows `light-dark()` (Shiki's themes) takes the bubble's tone, not the ground's. */
  scheme: 'light' | 'dark'
}

const opaque = (hex: string) => hex.slice(0, 7).toUpperCase()

const passes = (ink: string, fill: string, minimum: number) => (lookContrast(ink, fill) ?? 0) >= minimum

/**
 * Rich-text colours for one bubble, from its declared fill and ink (`chat.tokens.colors`
 * `app_bubble` / `owner_bubble` with `bubble_foreground`) and the look's accent for the current
 * appearance. Every value is measured with the same WCAG rules as iOS (contrast.ts):
 * - link: the accent only at 4.5:1 against the bubble; otherwise the bubble's ink (the owner's
 *   Moon case: its orange accent is 3.70:1 on the white incoming bubble and 3.42:1 on the owner's,
 *   so links draw in the bubble ink, underlined); an ink that itself fails falls back to black or white;
 * - quote bar: the ink at 55% over the bubble when that keeps 3:1, else the full ink;
 * - code fill: the strongest ink tint over the bubble that keeps the ink at 4.5:1, else no tint.
 */
export function bubbleRichTextLook(fill: string, ink: string, accent: string | null): BubbleRichTextLook {
  const bubble = opaque(fill)
  const text = passes(ink, bubble, BUBBLE_TEXT_MIN_CONTRAST) ? opaque(ink) : inkOnFill(bubble)
  const link = accent && passes(accent, bubble, BUBBLE_TEXT_MIN_CONTRAST) ? opaque(accent) : text
  const bar = lookPaintedOver(text, QUOTE_BAR_SHARE, bubble)
  const quoteBar = bar && passes(bar, bubble, BUBBLE_QUOTE_BAR_MIN_CONTRAST) ? bar : text

  const codeFill =
    CODE_FILL_SHARES.map(share => lookPaintedOver(text, share, bubble)).find(
      tint => tint !== null && passes(text, tint, BUBBLE_TEXT_MIN_CONTRAST) && passes(link, tint, BUBBLE_TEXT_MIN_CONTRAST)
    ) ?? bubble

  return { link, quoteBar, codeFill, scheme: inkOnFill(bubble) === LOOK_BLACK ? 'light' : 'dark' }
}
