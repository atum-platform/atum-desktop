import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import moonFixture from '../../../shared/__fixtures__/look-pack-v1/fixtures/moon.published.json'
import { decodeLookPack } from '../../../shared/look-pack'

import { lookContrast } from './contrast'

// The typing bubble on a look (docs/app-look-chips-typing-direct-open-1210.md).

const lookCss = readFileSync(resolve(process.cwd(), 'src/matrix/look/look.css'), 'utf8')
const shellCss = readFileSync(resolve(process.cwd(), 'src/styles.css'), 'utf8')

function block(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`)

  expect(start, selector).toBeGreaterThanOrEqual(0)

  return css.slice(start, css.indexOf('}', start))
}

/** `ink` at `alpha` over an opaque `ground`, as the dot is painted. */
function over(ink: string, alpha: number, ground: string): string {
  const channel = (hex: string, at: number) => parseInt(hex.slice(1 + at, 3 + at), 16)

  return `#${[0, 2, 4]
    .map(at => Math.round(channel(ink, at) * alpha + channel(ground, at) * (1 - alpha)).toString(16).padStart(2, '0'))
    .join('')}`
}

/** The dots' faintest opacity on a look, read from look.css's own keyframes. */
function dotFloor(): number {
  const frames = lookCss.slice(lookCss.indexOf('@keyframes atum-look-typing-dot'))
  const opacity = /100% \{\s*opacity: ([\d.]+)/u.exec(frames)?.[1]

  return Number(opacity)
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

  it('keeps the dots at least 3:1 against the bubble at their faintest, on a dark and a light look', () => {
    const moon = decodeLookPack(moonFixture)!
    const floor = dotFloor()

    expect(floor).toBeGreaterThan(0.34)

    const pairs = [
      // The navy look as published: a white incoming bubble, near-black ink.
      { bubble: moon.chat!.tokens!.colors.app_bubble, ink: moon.chat!.tokens!.colors.bubble_foreground },
      // A dark bubble with light ink.
      { bubble: '#1B2440', ink: '#F5F5F5' }
    ]

    for (const { bubble, ink } of pairs) {
      expect(lookContrast(over(ink, floor, bubble), bubble)!, `${ink} on ${bubble}`).toBeGreaterThanOrEqual(3)
    }

    // What it drew before: the owner's bubble with the ground's muted ink, white on white.
    expect(lookContrast(over('#FFFFFF', 0.34 * (0xe6 / 255), '#F7F6F2'), '#F7F6F2')!).toBeLessThan(1.5)
  })

  it('leaves the bubble unchanged without a look', () => {
    const plain = block(shellCss, '.atum-typing-bubble')

    expect(plain).toMatch(/background: var\(--atum-user-bubble, var\(--ak-fill-quiet\)\);/u)
    expect(plain).toMatch(/color: var\(--atum-ink-muted, var\(--ak-ink-3\)\);/u)
    // Every look rule is scoped under a look attribute; none reaches the plain shell.
    expect(lookCss.match(/^[^\n]*\.atum-typing-bubble[^\n]*\{$/gmu)?.every(line => line.includes('[data-atum-look'))).toBe(true)
  })
})
