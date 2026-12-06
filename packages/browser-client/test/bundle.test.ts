import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { expect, it } from 'vitest'

// Inspect the actual bundler dependency graph, not source text or source regexes.
it('bundles canonical SDK + openid-client for a browser with no native imports', async () => {
  // @ts-expect-error The build script is intentionally plain Node ESM.
  const { bundle } = await import('../build.mjs')
  const result = await bundle(false)
  const inputs: string[] = Object.keys(result.metafile.inputs)
  for (const module of ['sdk.ts', 'sdk-host-serve.ts', 'sdk-host-queue.ts']) {
    expect(inputs.some(file => file.endsWith(`/apps/desktop/src/matrix/${module}`))).toBe(true)
  }
  expect(inputs.some(file => file.includes('openid-client/build/index.js'))).toBe(true)
  expect(inputs.some(file => file.includes('/electron/'))).toBe(false)
  const imports = Object.values(result.metafile.outputs).flatMap((output: any) => output.imports)
  expect(imports.some((entry: any) => entry.path === '/crypto/index.mjs')).toBe(true)
  expect(imports.some((entry: any) => /^(node:|electron|fs$|path$)/.test(entry.path))).toBe(false)
})

it('loads noVNC only on demand from a separately built, unmodified /novnc.js and reuses the desktop Screen modules', async () => {
  // @ts-expect-error The build script is intentionally plain Node ESM.
  const { bundle } = await import('../build.mjs')
  const result = await bundle(false)
  const inputs: string[] = Object.keys(result.metafile.inputs)
  expect(inputs.some(file => file.includes('@novnc/novnc'))).toBe(false)
  for (const module of ['shared/matrix-agent-screen.ts', 'shared/matrix-typing.ts', 'src/matrix/agent-screen/transport.ts', 'src/matrix/agent-screen/connection.ts']) {
    expect(inputs.some(file => file.endsWith(`/apps/desktop/${module}`))).toBe(true)
  }
  // No React (the desktop pane and hooks stay out of the browser page).
  expect(inputs.some(file => /node_modules\/react(-dom)?\//.test(file))).toBe(false)
  const imports = Object.values(result.metafile.outputs).flatMap((output: any) => output.imports)
  expect(imports).toContainEqual(expect.objectContaining({ path: '/novnc.js', kind: 'dynamic-import', external: true }))
  const novncInputs: string[] = Object.keys(result.novnc.metafile.inputs)
  expect(novncInputs.some(file => file.includes('@novnc/novnc/core/rfb.js'))).toBe(true)
  expect(Object.keys(result.novnc.metafile.outputs).some(file => file.endsWith('dist/novnc.js'))).toBe(true)
  // noVNC's MPL-2.0 banner and the MIT notice of the pako it vendors travel with the chunk.
  expect(novncInputs.some(file => file.includes('@novnc/novnc/vendor/pako/'))).toBe(true)
  const text: string = result.novnc.outputFiles.find((file: any) => file.path.endsWith('novnc.js')).text
  expect(text.startsWith('/*! noVNC 1.7.0 (MPL-2.0), unmodified.')).toBe(true)
  expect(text).toContain('/*! pako, vendored by noVNC (MIT License)')
  expect(text).toContain('Copyright (C) 2014-2016 by Vitaly Puzrin')
  expect(text).toContain('The above copyright notice and this permission notice shall be included in')
})

it('declares the exact noVNC it bundles, matching the root lockfile', () => {
  const read = (path: string) => JSON.parse(readFileSync(resolve(__dirname, path), 'utf8'))
  const lock = read('../../../package-lock.json')
  expect(read('../package.json').dependencies['@novnc/novnc']).toBe('1.7.0')
  expect(lock.packages['packages/browser-client'].dependencies['@novnc/novnc']).toBe('1.7.0')
  expect(lock.packages['node_modules/@novnc/novnc'].version).toBe('1.7.0')
})
