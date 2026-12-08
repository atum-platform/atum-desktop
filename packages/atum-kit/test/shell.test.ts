import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  generate,
  OUTPUT,
  PACKAGE,
  readTokens,
  sha256,
  SHELL_BRIDGE_SCOPE,
  SHELL_DARK_SELECTOR,
  SHELL_LIGHT_SELECTOR,
  SHELL_MATERIALS,
  SHELL_REDUCED_TRANSPARENCY,
  SHELL_VIBRANCY_DARK_SELECTOR,
  SHELL_VIBRANCY_LIGHT_SELECTOR,
  shellCss
} from '../scripts/build.mjs'

// REQ-WORK-CHATS-UNIFIED-SHELL-01 S1: one generated sheet for the shell chrome Chats and Atum Work
// share. These tests hold the moved values to the approved Chats reference, keep the output
// deterministic for byte-for-byte vendoring, and keep the T3 bridge out of every other surface.

const approved = readFileSync(join(PACKAGE, 'approved-0.1.css'), 'utf8')
const shellSource = readFileSync(join(PACKAGE, 'shell.css'), 'utf8')
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '')

/** The declarations of the first `selector {` block at or after `from`. */
function block(css: string, selector: string, from = 0) {
  const source = stripComments(css)
  const start = source.indexOf(`\n${selector} {`, from)
  expect(start, `missing block ${selector}`).toBeGreaterThanOrEqual(0)
  const body = source.slice(source.indexOf('{', start) + 1, source.indexOf('}', start))

  return Object.fromEntries(
    [...body.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value.trim().replace(/\s+/g, ' ')])
  )
}

const rgba = (value: string) => {
  const match = /^rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\s*\)$/.exec(value)
  expect(match, value).not.toBeNull()

  return match!.slice(1).map(Number)
}

/** A selector list split on its top-level commas. */
function selectors(list: string) {
  const parts: string[] = []
  let depth = 0
  let start = 0

  for (let index = 0; index < list.length; index++) {
    if (list[index] === '(') {
      depth++
    } else if (list[index] === ')') {
      depth--
    } else if (list[index] === ',' && depth === 0) {
      parts.push(list.slice(start, index).trim())
      start = index + 1
    }
  }

  return [...parts, list.slice(start).trim()]
}

/** Every innermost rule of a stylesheet as [selector, body], comments removed (at-rules unwrapped). */
const rules = (css: string): [string, string][] =>
  [...stripComments(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => [selector!.trim(), body!])

describe('atum-shell.css: the shared shell sheet', async () => {
  const tokens = await readTokens()
  const files = await generate()
  const css = files['atum-shell.css']
  const constants = JSON.parse(files['atum-shell.json'])
  const approvedShell = `\n${approved.slice(approved.lastIndexOf('/*', approved.indexOf('---------- Shell')))}`

  it.each([
    ['light', SHELL_LIGHT_SELECTOR],
    ['dark', SHELL_DARK_SELECTOR],
    ['vibrancy light', SHELL_VIBRANCY_LIGHT_SELECTOR],
    ['vibrancy dark', SHELL_VIBRANCY_DARK_SELECTOR]
  ])('ships every approved %s shell value unchanged', (_name, selector) => {
    const expected = block(approvedShell, selector)
    const generated = block(css, selector)
    expect(Object.keys(expected).length).toBeGreaterThan(1)

    for (const [name, value] of Object.entries(expected)) {
      expect(generated[name], name).toBe(value)
    }

    // Anything beyond the approved values is derived: the inset edge, the opaque tint fallbacks,
    // the transparent nested ground under vibrancy, and the search fill.
    const derived = ['main-edge-inset', 'frame-tint', 'roster-tint', 'main-tint', 'roster-inner', 'control-surface']
    const extras = Object.keys(generated).filter(name => !(name in expected))
    expect(extras.every(name => derived.includes(name.replace('--ak-shell-', ''))), extras.join(', ')).toBe(true)
  })

  it('derives its extras from the approved values and the theme, not by hand', () => {
    for (const [selector, mode] of [[SHELL_LIGHT_SELECTOR, 'light'], [SHELL_DARK_SELECTOR, 'dark']] as const) {
      const values = block(css, selector)
      expect(values['--ak-shell-main-edge-inset']).toBe(`inset ${values['--ak-shell-main-edge']}`)
      expect(values['--ak-shell-control-surface']).toBe(tokens.theme['fill-quiet'][mode])
      expect(values['--ak-shell-frame-tint']).toBe('var(--ak-shell-frame-bg)')
      expect(values['--ak-shell-roster-tint']).toBe('var(--ak-shell-roster-bg)')
      expect(values['--ak-shell-main-tint']).toBe('var(--ak-shell-main-bg)')
      expect(values['--ak-shell-roster-inner']).toBe('var(--ak-shell-roster-bg)')
    }
  })

  it("tints over vibrancy with the Kit theme's own frame and panel numbers", () => {
    for (const [selector, mode] of [[SHELL_VIBRANCY_LIGHT_SELECTOR, 'light'], [SHELL_VIBRANCY_DARK_SELECTOR, 'dark']] as const) {
      const values = block(css, selector)
      expect(rgba(values['--ak-shell-frame-tint']!)).toEqual(rgba(tokens.theme.frame[mode]))
      expect(rgba(values['--ak-shell-roster-tint']!)).toEqual(rgba(tokens.theme.panel[mode]))
      expect(values['--ak-shell-roster-inner']).toBe('transparent')
    }
  })

  it('turns every tint back into its opaque shade under Reduce Transparency, whatever the appearance', () => {
    const media = css.slice(css.indexOf(`@media ${SHELL_REDUCED_TRANSPARENCY} {`))
    expect(media.length).toBeLessThan(css.length)
    const values = block(media, `  ${SHELL_VIBRANCY_LIGHT_SELECTOR}, ${SHELL_VIBRANCY_DARK_SELECTOR}`)
    expect(values).toEqual({
      '--ak-shell-frame-tint': 'var(--ak-shell-frame-bg)',
      '--ak-shell-roster-tint': 'var(--ak-shell-roster-bg)',
      '--ak-shell-roster-inner': 'var(--ak-shell-roster-bg)'
    })
    // It follows both vibrancy blocks, so with equal specificity it wins over each.
    expect(css.indexOf('@media')).toBeGreaterThan(css.indexOf(`\n${SHELL_VIBRANCY_DARK_SELECTOR} {`))
  })

  it('resolves every var(--ak-shell-*) it reads', () => {
    const defined = new Set([...stripComments(css).matchAll(/(--ak-shell-[\w-]+)\s*:/g)].map(match => match[1]))
    const used = new Set([...css.matchAll(/var\((--ak-shell-[\w-]+)\)/g)].map(match => match[1]))
    expect([...used].filter(name => !defined.has(name))).toEqual([])
  })

  it('carries the layout constants as the same numbers in the sheet and the constants file', () => {
    const values = block(css, SHELL_LIGHT_SELECTOR)
    expect(constants.layout).toEqual({
      rail: 52,
      roster: 268,
      gap: 8,
      inset: 8,
      radius: 14,
      header: 48,
      chatMeasure: '38.75rem',
      rightPanel: 'clamp(16rem, 30vw, 26rem)'
    })
    expect(values['--ak-shell-l-rail']).toBe(`${constants.layout.rail}px`)
    expect(values['--ak-shell-l-roster']).toBe(`${constants.layout.roster}px`)
    expect(values['--ak-shell-l-header']).toBe(`${constants.layout.header}px`)
    expect(values['--ak-shell-panel-gap']).toBe(`${constants.layout.gap}px`)
    expect(values['--ak-shell-panel-inset']).toBe(`${constants.layout.inset}px`)
    expect(values['--ak-shell-r-panel']).toBe(`${constants.layout.radius}px`)
    expect(values['--ak-shell-chat-measure']).toBe(constants.layout.chatMeasure)
    expect(values['--ak-shell-right-panel-w']).toBe(constants.layout.rightPanel)
  })

  it('pins the contract: version, material vocabulary, bridge scope and the sheet digest', () => {
    expect(constants.version).toBe(tokens.shell.version)
    expect(Number.isInteger(constants.version)).toBe(true)
    expect(constants.material).toEqual({
      attribute: 'data-atum-vibrancy',
      values: { vibrancy: 'sidebar', opaque: 'opaque' },
      reducedTransparency: '(prefers-reduced-transparency: reduce)'
    })
    expect(constants.material.values).toEqual(SHELL_MATERIALS)
    expect(constants.bridge).toEqual({ scope: SHELL_BRIDGE_SCOPE })
    expect(constants.stylesheet).toEqual({ file: 'atum-shell.css', sha256: sha256(css), bytes: Buffer.byteLength(css, 'utf8') })
    expect(sha256(readFileSync(join(OUTPUT, 'atum-shell.css'), 'utf8'))).toBe(constants.stylesheet.sha256)
  })

  it('is deterministic, byte for byte', async () => {
    const again = await generate()
    expect(again['atum-shell.css']).toBe(css)
    expect(again['atum-shell.json']).toBe(files['atum-shell.json'])
    expect(shellCss(tokens, shellSource)).toBe(css)
    expect(css.endsWith('}\n')).toBe(true)
    expect(css).not.toMatch(/\r/)
  })

  it('appends shell.css verbatim after the generated blocks, and shell.css declares no --ak-* token', () => {
    expect(css.endsWith(shellSource)).toBe(true)
    expect(stripComments(shellSource)).not.toMatch(/--ak-[\w-]+\s*:/)
  })

  it('names only the shell classes and the T3 hooks it bridges', () => {
    const classes = new Set([...stripComments(css).matchAll(/\.(-?[a-z][\w-]*)/gi)].map(match => match[1]))
    expect([...classes].sort()).toEqual(['atum-icon-btn', 'atum-panel-foot', 'atum-panel-foot-action', 'atum-row', 'dark'])
  })
})

describe('the T3 bridge (Atum Work)', async () => {
  const css = (await generate())['atum-shell.css']
  const bridge = rules(shellSource).filter(([selector]) => selector.includes('data-atum-mode') || selector.includes('data-slot'))

  it('is scoped, rule by rule, to the Atum Work root so standalone T3 and the desktop never match it', () => {
    const shellRules = rules(css)
    const component = /^\.atum-(icon-btn|row|panel-foot)/
    const tokenBlocks = [SHELL_LIGHT_SELECTOR, SHELL_DARK_SELECTOR, SHELL_VIBRANCY_LIGHT_SELECTOR, SHELL_VIBRANCY_DARK_SELECTOR, `${SHELL_VIBRANCY_LIGHT_SELECTOR}, ${SHELL_VIBRANCY_DARK_SELECTOR}`]

    for (const [selector, body] of shellRules) {
      if (tokenBlocks.includes(selector)) {
        // Token blocks set only --ak-shell-* values.
        expect([...body.matchAll(/(--[\w-]+)\s*:/g)].every(([, name]) => name!.startsWith('--ak-shell-')), selector).toBe(true)

        continue
      }

      if (selectors(selector).every(part => component.test(part))) {
        continue
      }

      for (const part of selectors(selector)) {
        expect(part.startsWith(SHELL_BRIDGE_SCOPE), part).toBe(true)
      }
    }

    expect(bridge.length).toBeGreaterThanOrEqual(3)
  })

  it('defines, for Work, every --atum-* name the shell components read', () => {
    const components = stripComments(shellSource.slice(0, shellSource.indexOf('T3 bridge')))
    const read = new Set([...components.matchAll(/var\((--atum-[\w-]+)\)/g)].map(match => match[1]))
    const root = bridge.find(([selector]) => selector.startsWith(`${SHELL_BRIDGE_SCOPE},`))
    expect(root).toBeDefined()
    const defined = new Set([...root![1].matchAll(/(--atum-[\w-]+)\s*:/g)].map(match => match[1]))
    expect([...read].filter(name => !defined.has(name))).toEqual([])
    // Every bridged name reads a shell token: no value is typed twice.
    expect([...root![1].matchAll(/--atum-[\w-]+\s*:\s*([^;]+);/g)].every(([, value]) => /^var\(--ak-shell-[\w-]+\)$/.test(value!.trim()))).toBe(true)
  })

  it("points the panels sidebar at the shell's materials", () => {
    const panels = Object.fromEntries(bridge.map(([selector, body]) => [selector, body]))
    const sidebar = panels[`${SHELL_BRIDGE_SCOPE} [data-slot='sidebar'][data-variant='panels']`]
    const inner = panels[`${SHELL_BRIDGE_SCOPE} [data-slot='sidebar'][data-variant='panels'] [data-slot='sidebar-inner']`]
    expect(sidebar).toBeDefined()
    expect(inner).toBeDefined()
    // Nested bg-sidebar paints the inner ground: transparent under vibrancy, the opaque shade otherwise.
    expect(sidebar).toMatch(/--sidebar:\s*var\(--ak-shell-roster-inner\);/)
    expect(sidebar).toMatch(/--sidebar-control-surface:\s*var\(--ak-shell-control-surface\);/)
    expect(sidebar).toMatch(/--sidebar-row-hover:\s*var\(--ak-shell-row-hover\);/)
    expect(sidebar).toMatch(/--sidebar-row-selected:\s*var\(--ak-shell-row-selected\);/)
    // The list card itself takes the roster tint.
    expect(inner).toMatch(/background-color:\s*var\(--ak-shell-roster-tint\);/)
  })

  it("gives Work's main card the inset ring and the Kit font the panel foot reads", () => {
    expect(shellSource).toMatch(/--atum-main-edge:\s*var\(--ak-shell-main-edge-inset\);/)
    expect(block(css, SHELL_BRIDGE_SCOPE)['--ak-font']).toBe((JSON.parse(readFileSync(join(PACKAGE, 'tokens.json'), 'utf8')) as { font: { text: string } }).font.text)
  })
})
