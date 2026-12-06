import { build } from 'esbuild'
import { copyFile, mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const NOVNC_NOTICE = '/*! noVNC 1.7.0 (MPL-2.0), unmodified. Source Code Form: https://registry.npmjs.org/@novnc/novnc/-/novnc-1.7.0.tgz and https://github.com/novnc/noVNC */'
// noVNC vendors pako (core/inflator.js, core/deflator.js); its MIT notice travels with the bundle
// (node_modules/@novnc/novnc/vendor/pako/LICENSE, verbatim).
const PAKO_NOTICE = `/*! pako, vendored by noVNC (MIT License)

Copyright (C) 2014-2016 by Vitaly Puzrin

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
*/`
const nativeInput = path => path.includes('/electron/') || /^(node:|electron)/.test(path)
export async function bundle(write = true) {
  // WASM remains the upstream browser entry point with its original adjacent pkg/ URL.
  // Do not transform SDK crypto or replace its loader.
  // noVNC (MPL-2.0, unmodified, pinned) is the agent Screen's lazy chunk: the page imports it only
  // when the owner opens a Screen, from a separately built `/novnc.js` with a stable name.
  const result = await build({ absWorkingDir: root, entryPoints: { page: 'src/page.ts' }, outdir: 'dist',
    bundle: true, format: 'esm', platform: 'browser', target: 'es2022', metafile: true, write,
    plugins: [{ name: 'upstream-browser-wasm', setup(builder) {
      builder.onResolve({ filter: /^@matrix-org\/matrix-sdk-crypto-wasm$/ }, () => ({ path: '/crypto/index.mjs', external: true }))
      builder.onResolve({ filter: /^@novnc\/novnc$/ }, () => ({ path: '/novnc.js', external: true }))
    } }],
    define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning' })
  const inputs = Object.keys(result.metafile.inputs)
  if (inputs.some(nativeInput)) throw new Error('Browser bundle contains a native dependency')
  // noVNC uses top-level await (H.264 probe), which es2022 ESM keeps.
  const novnc = await build({ absWorkingDir: root, entryPoints: { novnc: fileURLToPath(import.meta.resolve('@novnc/novnc')) },
    outdir: 'dist', bundle: true, format: 'esm', platform: 'browser', target: 'es2022', metafile: true, write, logLevel: 'warning',
    banner: { js: [NOVNC_NOTICE, PAKO_NOTICE].join('\n') } })
  if (Object.keys(novnc.metafile.inputs).some(nativeInput)) throw new Error('noVNC bundle contains a native dependency')
  if (write) {
    await mkdir(resolve(root, 'dist/crypto/pkg'), { recursive: true })
    await copyFile(resolve(root, 'index.html'), resolve(root, 'dist/index.html'))
    await copyFile(resolve(root, 'src/page.css'), resolve(root, 'dist/page.css'))
    const cryptoEntry = fileURLToPath(import.meta.resolve('@matrix-org/matrix-sdk-crypto-wasm'))
    const cryptoRoot = dirname(cryptoEntry)
    for (const file of ['index.mjs', 'pkg/matrix_sdk_crypto_wasm_bg.js', 'pkg/matrix_sdk_crypto_wasm_bg.wasm']) {
      await copyFile(resolve(cryptoRoot, file), resolve(root, 'dist/crypto', file))
    }
  }
  return Object.assign(result, { novnc })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await bundle()
  console.log('Built browser proof with canonical Matrix SDK, upstream WASM assets and the lazy noVNC Screen client.')
}
