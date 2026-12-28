import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

const SRC_DIR = path.resolve(import.meta.dirname, '..')
const ICONS_FILES = [
  path.resolve(import.meta.dirname, 'icons-core.ts'),
  path.resolve(import.meta.dirname, 'icons-extra.ts')
]

function walkSourceFiles(dir: string): string[] {
  const results: string[] = []

  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) {
      continue
    }

    const full = path.join(dir, entry.name)

    if (entry.isDirectory()) {
      results.push(...walkSourceFiles(full))
    } else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.test.ts') && !entry.name.endsWith('.test.tsx')) {
      results.push(full)
    }
  }

  return results
}

describe('Phosphor icon _FILL parity guardrail', () => {
  it('wires ICON_*_FILL for every icon used with fill-current or weight: fill in apps/desktop/src', () => {
    const iconsSource = ICONS_FILES.map(file => readFileSync(file, 'utf8')).join('\n')
    const filledIcons = new Set<string>()

    // Any icon wired with ICON_*_FILL either as resting (weight: 'fill') or { fill: ICON_*_FILL }.
    for (const match of iconsSource.matchAll(/const\s+(\w+)\s*=\s*\/\*#__PURE__\*\/\s*phosphorIconFromPaths\(([^)]+)\)/g)) {
      const [, name, args] = match

      if (/_FILL\b/.test(args!)) {
        filledIcons.add(name!)
      }
    }

    // 1. Every weight: 'fill' declaration in icons.ts must use a _FILL constant.
    for (const match of iconsSource.matchAll(/const\s+(\w+)\s*=\s*\/\*#__PURE__\*\/\s*phosphorIconFromPaths\(([^)]*weight:\s*'fill'[^)]*)\)/g)) {
      expect(filledIcons.has(match[1]!), `${match[1]} has weight: 'fill' without ICON_*_FILL`).toBe(true)
    }

    // 2. Every direct `<IconName ... fill-current ...>` usage across src/ must have _FILL wired.
    const requiredFromUsage = new Set<string>(['MessageCircle', 'Folder', 'Compass', 'Briefcase', 'Laptop'])

    for (const file of walkSourceFiles(SRC_DIR)) {
      const content = readFileSync(file, 'utf8')

      if (!content.includes('fill-current')) {
        continue
      }

      for (const match of content.matchAll(/<([A-Z][A-Za-z0-9]*)\b[^>]*fill-current[^>]*\/?>/g)) {
        const tag = match[1]!

        // Dynamic `Icon` component in shell-surface.tsx is covered by NAV_PLACES above.
        if (tag !== 'Icon') {
          requiredFromUsage.add(tag)
        }
      }
    }

    for (const name of requiredFromUsage) {
      expect(filledIcons.has(name), `Icon ${name} uses fill-current but lacks ICON_*_FILL in src/lib/icons.ts`).toBe(true)
    }
  })
})
