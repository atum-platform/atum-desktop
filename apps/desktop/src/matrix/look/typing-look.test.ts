import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import moonFixture from '../../../shared/__fixtures__/look-pack-v1/fixtures/moon.published.json'
import { decodeLookPack } from '../../../shared/look-pack'

import { lookContrast, lookPaintedOver } from './contrast'
import { LOOK_TYPING_DOT_FLOOR, typingDotFloor } from './resolve-look'

// The typing bubble on a look (docs/app-look-chips-typing-direct-open-1210.md).

const lookCss = readFileSync(resolve(process.cwd(), 'src/matrix/look/look.css'), 'utf8')
const shellCss = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8')

function block(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`)

  expect(start, selector).toBeGreaterThanOrEqual(0)

  return css.slice(start, css.indexOf('}', start))
}

/** The pack's chat tokens with one incoming bubble pair swapped in. */
function withBubble(bubble: string, ink: string) {
  const tokens = decodeLookPack(moonFixture)!.chat!.tokens!

  return { ...tokens, colors: { ...tokens.colors, app_bubble: bubble, bubble_foreground: ink } }
}

describe('typing bubble on a look', () => {
  const look = ":is([data-atum-look='pack'], [data-atum-look-tokens]) .atum-typing-bubble"

  it('takes the incoming bubble’s look material and ink, as message bubbles do', () => {
    expect(block(lookCss, `.atum-shell ${look}`)).toMatch(/background: var\(--look-app-bubble, var\(--ak-sunk\)\);/u)
    expect(block(lookCss, `.atum-shell ${look}`)).toMatch(/color: var\(--look-bubble-ink, var\(--ak-ink\)\);/u)
    expect(block(lookCss, '.atum-shell [data-atum-look-tokens] .atum-typing-bubble')).toMatch(
      /border: 1px solid var\(--look-bubble-border\);/u
    )
    expect(block(lookCss, `.atum-shell ${look} .atum-typing-dot`)).toMatch(/animation-name: atum-look-typing-dot;/u)
  })

  it('fades the dots only as far as their floor property, which the look resolves', () => {
    const frames = lookCss.slice(lookCss.indexOf('@keyframes atum-look-typing-dot'))

    expect(frames).toMatch(/100% \{\s*opacity: var\(--look-typing-dot-floor, 0\.6\);/u)
    expect(block(lookCss, `.atum-shell ${look} .atum-typing-dot`)).toMatch(/opacity: var\(--look-typing-dot-floor, 0\.6\);/u)
  })

  it('keeps the dots at least 3:1 against the bubble at their faintest, dimming only when that holds', () => {
    const moon = decodeLookPack(moonFixture)!
    const pairs = [
      // The navy look as published: a white incoming bubble, near-black ink. Dims to 0.6.
      { bubble: moon.chat!.tokens!.colors.app_bubble, ink: moon.chat!.tokens!.colors.bubble_foreground, floor: 0.6 },
      // A dark bubble with light ink. Dims to 0.6.
      { bubble: '#1B2440', ink: '#F5F5F5', floor: 0.6 },
      // Text-grade solid (4.54:1) but 2.24:1 at 0.6: stays at full ink.
      { bubble: '#FFFFFF', ink: '#767676', floor: 1 }
    ]

    for (const { bubble, ink, floor } of pairs) {
      const resolved = typingDotFloor(withBubble(bubble, ink))

      expect(resolved, `${ink} on ${bubble}`).toBe(floor)
      expect(lookContrast(lookPaintedOver(ink, resolved, bubble)!, bubble)!, `${ink} on ${bubble}`).toBeGreaterThanOrEqual(3)
    }

    expect(lookContrast(lookPaintedOver('#767676', LOOK_TYPING_DOT_FLOOR, '#FFFFFF')!, '#FFFFFF')!.toFixed(2)).toBe('2.24')
    expect(lookContrast('#767676', '#FFFFFF')!.toFixed(2)).toBe('4.54')
    // No chat tokens: the Kit's own bubble pair, the plain floor.
    expect(typingDotFloor(null)).toBe(0.6)

    // What it drew before: the owner's bubble with the ground's muted ink, white on white.
    expect(lookContrast(lookPaintedOver('#FFFFFF', 0.34 * (0xe6 / 255), '#F7F6F2')!, '#F7F6F2')!).toBeLessThan(1.5)
  })

  it('leaves the bubble unchanged without a look', () => {
    const plain = block(shellCss, '.atum-typing-bubble')

    expect(plain).toMatch(/background: var\(--atum-user-bubble, var\(--ak-fill-quiet\)\);/u)
    expect(plain).toMatch(/color: var\(--atum-ink-muted, var\(--ak-ink-3\)\);/u)
    // Every look rule is scoped under a look attribute; none reaches the plain shell.
    expect(lookCss.match(/^[^\n]*\.atum-typing-bubble[^\n]*\{$/gmu)?.every(line => line.includes('[data-atum-look'))).toBe(true)
  })
})
