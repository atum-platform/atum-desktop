import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * Test support (REQ-WORK-CHATS-UNIFIED-SHELL-01 S1): styles.css reads the shell's shades, edges, row fills,
 * control states and layout constants from the Kit shell (packages/atum-kit/dist/atum-shell.css) through its old
 * --atum-* names. Contract tests that read token values out of styles.css resolve those aliases here, so they keep
 * asserting the values the window actually computes.
 */
export const KIT_SHELL_CSS = readFileSync(resolve(__dirname, '../../../../../packages/atum-kit/dist/atum-shell.css'), 'utf8')

function kitBlock(selector: string): Record<string, string> {
  const start = KIT_SHELL_CSS.indexOf(`\n${selector} {`)

  if (start < 0) {
    throw new Error(`atum-shell.css has no ${selector} block`)
  }

  const body = KIT_SHELL_CSS.slice(KIT_SHELL_CSS.indexOf('{', start) + 1, KIT_SHELL_CSS.indexOf('}', start))

  return Object.fromEntries([...body.matchAll(/(--ak-shell-[\w-]+):\s*([^;]+);/gu)].map(([, name, value]) => [name!, value!.trim()]))
}

/** The Kit shell's tokens per appearance (dark inherits every light value it does not restate, like the cascade). */
export const KIT_SHELL_TOKENS = {
  light: kitBlock(':root'),
  dark: { ...kitBlock(':root'), ...kitBlock('.dark') },
  vibrancyLight: kitBlock('html[data-atum-vibrancy]'),
  vibrancyDark: kitBlock('html[data-atum-vibrancy].dark, html[data-atum-vibrancy] .dark')
} as const

export type KitShellAppearance = 'dark' | 'light'

/** `css` with every `var(--ak-shell-*)` replaced by the Kit's value in `appearance`. */
export function resolveKitShell(css: string, appearance: KitShellAppearance): string {
  let resolved = css

  // A Kit token may itself read another (the opaque tint fallbacks); a few passes reach the literal.
  for (let pass = 0; pass < 4; pass++) {
    resolved = resolved.replace(/var\((--ak-shell-[\w-]+)\)/gu, (whole, name: string) => KIT_SHELL_TOKENS[appearance][name] ?? whole)
  }

  return resolved
}

/** The --atum-* names the light block aliases to the Kit, as declarations resolved for `appearance`. */
export function kitShellAliases(lightBlock: string, appearance: KitShellAppearance): string {
  return [...lightBlock.matchAll(/^\s*(--atum-[\w-]+|--composer-width):\s*(var\(--ak-shell-[\w-]+\));/gmu)]
    .map(([, name, value]) => `\n  ${name}: ${resolveKitShell(value!, appearance)};`)
    .join('')
}

/** The `.atum-shell` light block and `.dark .atum-shell` dark block of styles.css as the window computes them. */
export function shellRamps(styles: string): { dark: string; light: string } {
  const rawLight = styles.match(/\n\.atum-shell,\n[^{]*\{([\s\S]*?)\n\}/u)?.[1] ?? ''
  const rawDark = styles.match(/\n\.dark \.atum-shell,\n[^{]*\{([\s\S]*?)\n\}/u)?.[1] ?? ''

  return { light: resolveKitShell(rawLight, 'light'), dark: `${rawDark}${kitShellAliases(rawLight, 'dark')}` }
}
