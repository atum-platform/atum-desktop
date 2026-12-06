import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { build } from 'esbuild'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const KIT_ROOT = fileURLToPath(new URL('../', import.meta.url))
const PET_ROOT = fileURLToPath(new URL('./', import.meta.url))

const FORBIDDEN_INPUT =
  /(?:^|\/)(?:electron|matrix|apps\/desktop)(?:\/|$)|@\/store|matrix-js-sdk|nanostores|json-rpc-gateway/iu

const FORBIDDEN_SPECIFIER = /(?:^|\/)electron(?:\/|$)|^@\/|matrix|apps\/desktop|nanostores/iu

function listSourceFiles(dir: string): string[] {
  const results: string[] = []

  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)

    if (entry.isDirectory()) {
      if (entry.name !== 'assets') {
        results.push(...listSourceFiles(full))
      }
    } else if (
      /\.(?:ts|tsx)$/u.test(entry.name) &&
      !entry.name.endsWith('.test.ts') &&
      !entry.name.endsWith('.test.tsx')
    ) {
      results.push(full)
    }
  }

  return results
}

function moduleSpecifiers(filePath: string, text: string): string[] {
  const source = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true)
  const specifiers: string[] = []

  const visit = (node: ts.Node) => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteralLike(node.moduleSpecifier)
    ) {
      specifiers.push(node.moduleSpecifier.text)
    } else if (
      ts.isCallExpression(node) &&
      node.arguments.length > 0 &&
      ts.isStringLiteralLike(node.arguments[0]!) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText(source) === 'require')
    ) {
      specifiers.push(node.arguments[0]!.text)
    }

    ts.forEachChild(node, visit)
  }

  visit(source)

  return specifiers
}

describe('portable pet kit boundary', () => {
  it('bundles the portable engine for a browser with only portable kit pet modules', async () => {
    const result = await build({
      absWorkingDir: PET_ROOT,
      entryPoints: [
        'engine/behaviour.ts',
        'engine/chat-action.ts',
        'engine/decide.ts',
        'engine/lane.ts',
        'engine/motion.ts',
        'engine/profile.ts'
      ],
      outdir: 'unused',
      bundle: true,
      write: false,
      metafile: true,
      platform: 'browser',
      format: 'esm',
      logLevel: 'silent'
    })

    const inputs = Object.keys(result.metafile!.inputs).map(file => file.replaceAll('\\', '/'))

    expect(result.outputFiles.every(file => file.contents.byteLength > 0)).toBe(true)
    expect(inputs.every(file => file.startsWith('engine/') || file === 'pet.ts')).toBe(true)
  })

  it('bundles pet-sprite-canvas and stage for a browser with zero electron, @/store, or Matrix imports', async () => {
    const result = await build({
      absWorkingDir: KIT_ROOT,
      entryPoints: [
        'pet/pet-sprite-canvas.tsx',
        'pet/stage.tsx',
        'pet/pet-face.tsx',
        'pet/menu.tsx',
        'pet/popover.tsx',
        'pet/index.ts'
      ],
      outdir: 'unused',
      bundle: true,
      write: false,
      metafile: true,
      platform: 'browser',
      format: 'esm',
      jsx: 'automatic',
      external: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
      logLevel: 'silent'
    })

    const inputs = Object.keys(result.metafile!.inputs).map(file => file.replaceAll('\\', '/'))

    expect(result.outputFiles.every(file => file.contents.byteLength > 0)).toBe(true)
    expect(inputs).toContain('pet/pet-sprite-canvas.tsx')
    expect(inputs).toContain('pet/stage.tsx')
    expect(inputs).toContain('pet/pet.ts')
    expect(
      inputs.every(
        file => file.startsWith('pet/') || file === 'src/icon.tsx' || file === 'dist/phosphor-icons.json'
      )
    ).toBe(true)
    expect(inputs.some(file => FORBIDDEN_INPUT.test(file))).toBe(false)
  })

  it('keeps every pet kit module free of electron, @/store, desktop alias, and Matrix import specifiers', () => {
    const files = listSourceFiles(PET_ROOT)
    expect(files.length).toBeGreaterThan(10)

    for (const file of files) {
      const text = readFileSync(file, 'utf8')

      for (const specifier of moduleSpecifiers(file, text)) {
        expect(specifier, `${path.relative(KIT_ROOT, file)} must not import ${specifier}`).not.toMatch(
          FORBIDDEN_SPECIFIER
        )
      }
    }
  })

  it('ships all four bundled breeds in pet/assets', () => {
    for (const breed of ['gigi', 'cookie', 'mochi', 'bailey']) {
      const manifestPath = path.join(PET_ROOT, 'assets', breed, 'pet.json')
      const sheetPath = path.join(PET_ROOT, 'assets', breed, 'spritesheet.webp')
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { id?: string }

      expect(manifest.id).toBe(breed)
      expect(statSync(sheetPath).size).toBeGreaterThan(0)
    }
  })
})
