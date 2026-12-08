import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { ATUM_DESTINATION_RAIL_WIDTH, ATUM_PANEL_GAP, ATUM_ROSTER_WIDTH } from '@/lib/atum-shell-geometry'

import shellConstants from '../../../../../packages/atum-kit/dist/atum-shell.json'

import { KIT_SHELL_CSS, KIT_SHELL_TOKENS, resolveKitShell, shellRamps } from './kit-shell.test.helpers'

// REQ-WORK-CHATS-UNIFIED-SHELL-01 S1: Chats reads its shell chrome from the Kit sheet Atum Work loads too. The
// Chats reference must not move by one value, so every moved token is held here to the literal styles.css declared
// before the move (HEAD 01058169), in both appearances and under vibrancy.

const styles = readFileSync(resolve(__dirname, '../../styles.css'), 'utf8')
const indexHtml = readFileSync(resolve(__dirname, '../../../index.html'), 'utf8')
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//gu, '')

const BEFORE_MOVE = {
  light: {
    '--atum-frame-bg': '#eceef1',
    '--atum-roster-bg': '#f7f8f9',
    '--atum-main-bg': '#ffffff',
    '--atum-panel-line': '#e5e6e6',
    '--atum-panel-seam': 'rgba(0, 0, 0, 0.06)',
    '--atum-panel-ring': 'rgba(0, 0, 0, 0.02)',
    '--atum-panel-shadow': '-2px 2px 16px rgba(0, 0, 0, 0.038)',
    '--atum-panel-inset': '8px',
    '--atum-panel-gap': '8px',
    '--atum-r-panel': '14px',
    '--atum-right-panel-w': 'clamp(16rem, 30vw, 26rem)',
    '--atum-roster-rim': 'inset 0 0 0 0.5px rgba(23, 25, 31, 0.09), inset 0 1px 0 rgba(255, 255, 255, 0.75)',
    '--atum-main-edge': '0 0 0 0.5px rgba(15, 16, 20, 0.08), 0 1px 2px rgba(15, 16, 20, 0.05)',
    '--atum-row-selected': 'rgba(0, 0, 0, 0.047)',
    '--atum-row-hover': 'rgba(0, 0, 0, 0.03)',
    '--atum-sunk': 'rgba(23, 25, 31, 0.05)',
    '--atum-hover': 'rgba(23, 25, 31, 0.06)',
    '--atum-pressed': 'rgba(23, 25, 31, 0.1)',
    '--atum-ink': '#1B1D22',
    '--atum-ink-muted': '#5F646D',
    '--atum-ink-ghost': '#B3B8BF',
    '--atum-r-row': '10px',
    '--atum-r-control': '8px',
    '--atum-dur-fast': '160ms',
    '--atum-l-rail': '52px',
    '--atum-l-roster': '268px',
    '--atum-l-header': '48px',
    '--composer-width': '38.75rem'
  },
  dark: {
    '--atum-frame-bg': '#111215',
    '--atum-roster-bg': '#1c1d20',
    '--atum-main-bg': '#1f2025',
    '--atum-roster-rim': 'inset 0 0 0 0.5px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.07)',
    '--atum-main-edge': '0 0 0 0.5px rgba(255, 255, 255, 0.07), 0 1px 2px rgba(0, 0, 0, 0.3)',
    '--atum-panel-line': '#34363d',
    '--atum-panel-seam': 'rgba(255, 255, 255, 0.1)',
    '--atum-panel-ring': 'rgba(255, 255, 255, 0.035)',
    '--atum-panel-shadow': '-2px 2px 16px rgba(0, 0, 0, 0.08)',
    '--atum-row-selected': 'rgba(255, 255, 255, 0.088)',
    '--atum-row-hover': 'rgba(255, 255, 255, 0.05)',
    '--atum-sunk': 'rgba(255, 255, 255, 0.06)',
    '--atum-hover': 'rgba(255, 255, 255, 0.07)',
    '--atum-pressed': 'rgba(255, 255, 255, 0.1)',
    '--atum-ink': '#ECEDF0',
    '--atum-ink-muted': '#9DA2AB',
    '--atum-ink-ghost': '#4A4F58'
  },
  vibrancyLight: { '--atum-frame-tint': 'rgba(232, 234, 238, 0.62)', '--atum-roster-tint': 'rgba(255, 255, 255, 0.58)' },
  vibrancyDark: { '--atum-frame-tint': 'rgba(22, 23, 27, 0.58)', '--atum-roster-tint': 'rgba(255, 255, 255, 0.045)' }
} as const

const declared = (block: string, name: string) => block.match(new RegExp(`(?:^|\\n)\\s*${name}:\\s*([^;]+);`, 'u'))?.[1]?.trim()

describe('Chats reads the Kit shell sheet (REQ-WORK-CHATS-UNIFIED-SHELL-01 S1)', () => {
  it('imports the generated sheet right after the Kit, unlayered, before any rule of its own', () => {
    const kit = "@import '../../../packages/atum-kit/dist/atum-kit.css';"
    const shell = "@import '../../../packages/atum-kit/dist/atum-shell.css';"
    const head = stripComments(styles.slice(0, styles.indexOf(':root {')))

    expect(head).toContain(kit)
    expect(head).toContain(shell)
    expect(head.indexOf(shell)).toBeGreaterThan(head.indexOf(kit))
    expect(head.slice(head.indexOf(kit) + kit.length, head.indexOf(shell)).trim()).toBe('')
  })

  it.each(['light', 'dark'] as const)('computes every moved %s token to the string styles.css declared before the move', appearance => {
    const ramp = shellRamps(styles)[appearance]

    for (const [name, value] of Object.entries(BEFORE_MOVE[appearance])) {
      expect(declared(ramp, name), name).toBe(value)
    }
  })

  it('tints over vibrancy with the same strings, in both appearances', () => {
    const vibrancy = styles.match(/\nhtml\[data-atum-vibrancy\] \.atum-shell \{([\s\S]*?)\n\}/u)?.[1] ?? ''

    for (const [appearance, kit] of [['vibrancyLight', 'light'], ['vibrancyDark', 'dark']] as const) {
      for (const [name, value] of Object.entries(BEFORE_MOVE[appearance])) {
        const alias = declared(vibrancy, name)
        expect(alias, name).toMatch(/^var\(--ak-shell-[\w-]+\)$/u)
        const token = alias!.slice(4, -1)
        expect(KIT_SHELL_TOKENS[appearance][token], `${name} (${kit})`).toBe(value)
      }
    }

    // The dark vibrancy block keeps only what the Kit does not own.
    const darkVibrancy = styles.match(/\nhtml\[data-atum-vibrancy\]\.dark \.atum-shell \{([\s\S]*?)\n\}/u)?.[1] ?? ''
    expect(darkVibrancy).not.toMatch(/--atum-(frame|roster)-tint:/u)
    expect(darkVibrancy).toContain('--atum-main-tint: var(--atum-main-bg);')
  })

  it('reads the Kit through aliases only: no moved value is typed twice', () => {
    const { light } = shellRamps(styles)
    const rawLight = styles.match(/\n\.atum-shell,\n[^{]*\{([\s\S]*?)\n\}/u)?.[1] ?? ''

    for (const name of Object.keys(BEFORE_MOVE.light)) {
      expect(declared(rawLight, name), name).toMatch(/^var\(--ak-shell-[\w-]+\)$/u)
      expect(declared(light, name), name).not.toContain('var(')
    }

    const rawDark = styles.match(/\n\.dark \.atum-shell,\n[^{]*\{([\s\S]*?)\n\}/u)?.[1] ?? ''

    for (const name of Object.keys(BEFORE_MOVE.dark)) {
      expect(declared(rawDark, name), `${name} is restated in the dark block`).toBeUndefined()
    }
  })

  it('resolves every --ak-shell-* it reads', () => {
    const used = new Set([...styles.matchAll(/var\((--ak-shell-[\w-]+)\)/gu)].map(match => match[1]!))

    expect(used.size).toBeGreaterThan(20)
    expect([...used].filter(name => !(name in KIT_SHELL_TOKENS.light))).toEqual([])
    expect(resolveKitShell(styles, 'light')).not.toMatch(/var\(--ak-shell-/u)
  })

  it('no longer declares the moved component rules, and provides every --atum-* name they read', () => {
    const rules = stripComments(styles)

    for (const selector of [/\n\.atum-icon-btn[\s,:[{]/u, /\n\.atum-row[\s,:[{]/u, /\n\.atum-panel-foot(-action)?[\s,:[{]/u]) {
      expect(rules).not.toMatch(selector)
    }

    const components = KIT_SHELL_CSS.slice(KIT_SHELL_CSS.indexOf('---------- Icon button'), KIT_SHELL_CSS.indexOf('---------- T3 bridge'))
    const read = new Set([...components.matchAll(/var\((--atum-[\w-]+)\)/gu)].map(match => match[1]!))
    const { light } = shellRamps(styles)
    expect(read.size).toBeGreaterThan(5)
    expect([...read].filter(name => declared(light, name) === undefined)).toEqual([])
  })

  it("keeps the shell controls' own radius under keyboard focus without raising the focus rule's specificity", () => {
    const rules = stripComments(styles)
    const focus = rules.match(/\n\*:focus-visible \{([\s\S]*?)\n\}/u)?.[1] ?? ''

    expect(focus).toContain('outline: 2px solid var(--ui-focus-ring);')
    expect(focus).not.toContain('border-radius')
    expect(rules).toMatch(/\n\*:focus-visible:not\(:where\(\.atum-icon-btn, \.atum-row, \.atum-panel-foot-action\)\) \{\n {2}border-radius: inherit;\n\}/u)
  })

  it('never matches the T3 bridge: the desktop sets no data-atum-mode', () => {
    expect(styles).not.toContain('data-atum-mode')
    expect(indexHtml).not.toContain('data-atum-mode')
  })

  it("agrees with the Kit's layout constants and material vocabulary", () => {
    expect(ATUM_DESTINATION_RAIL_WIDTH).toBe(shellConstants.layout.rail)
    expect(ATUM_ROSTER_WIDTH).toBe(shellConstants.layout.roster)
    expect(ATUM_PANEL_GAP).toBe(shellConstants.layout.gap)
    // index.html writes the window's material to the attribute the sheet reads.
    expect(indexHtml).toContain(`setAttribute('${shellConstants.material.attribute}', '${shellConstants.material.values.vibrancy}')`)
  })
})
