import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'vitest'

import { hasLegacyBrand, htmlWithoutAssetHashes, scanRendererScript, verifyRendererBrand, withoutAssetHash } from './renderer-brand.mjs'

describe('desktop release branding', () => {
  it('normalizes rendered encodings and matches names alongside non-Latin text', () => {
    for (const value of ['Ｔ３ Code', '登入Nous入口網站', 'H&#101;rmes', '%4Eous Portal', 'mcp__t3_thread_launch']) {
      assert.equal(hasLegacyBrand(value), true, value)
    }
    assert.equal(hasLegacyBrand('Atum Work · Continue with your provider'), false)
  })

  it('finds decoded literal values and static concatenation in emitted JS', () => {
    const code = "const key = 'hermes:open'; const text = 'Her' + 'mes ready'; const aria = '\\x54' + '3 Code';"
    const path = () => 'src/recovery.ts'
    const exceptions = { 'src/recovery.ts': ['hermes:open'] }
    assert.deepEqual(scanRendererScript(code, path, exceptions).map(hit => hit.value), ['Hermes ready', 'T3 Code'])
    assert.equal(scanRendererScript(code, () => 'src/other.ts', exceptions).length, 3)
    assert.equal(scanRendererScript(code, () => undefined, exceptions).length, 3)
  })

  it('checks the vendored picker and keeps its machine exceptions source-scoped', () => {
    const source = 'vendor/t3-picker-kit/picker-kit.js'
    const allowlist = JSON.parse(readFileSync(new URL('./renderer-brand-allowlist.json', import.meta.url), 'utf8'))
    const code = readFileSync(new URL('../' + source, import.meta.url), 'utf8')
    const oldHelp = 'Leave blank to let T3 Code spawn the server when needed.'
    assert.deepEqual(scanRendererScript(code, () => source, allowlist), [])
    assert.deepEqual(
      scanRendererScript(JSON.stringify(oldHelp), () => source, allowlist).map(hit => hit.value),
      [oldHelp]
    )
    assert.equal(scanRendererScript('"t3-launcher"', () => 'src/other.ts', allowlist).length, 1)
  })

  it('ignores a brand token that only a bundler content hash spells, and still checks the asset name', () => {
    // Hosted CI on #186: Vite hashed a chunk as "…-DlgPT-T3.js"; the hash is random, not copy.
    const chunk = './highlighted-body-OFNGDK62-DlgPT-T3.js'
    assert.equal(withoutAssetHash(chunk), './highlighted-body-OFNGDK62.js')
    const code = `const load = () => import("${chunk}"); const css = "./assets/matrix-ab-T3_cd.css"; const map = "matrix-xx-T3-yy.js.map";`
    assert.deepEqual(scanRendererScript(code, () => 'assets/matrix-Cv_f00Dr.js', {}), [])
    // A name that is itself branded, a literal that is not exactly an asset path, and copy stay caught.
    const branded = 'const a = "./hermes-chat-AbCd1234.js"; const b = "Open T3-AbCd1234.js now"; const c = "T3 Code";'
    assert.deepEqual(scanRendererScript(branded, () => 'src/x.ts', {}).map(hit => hit.value), [
      './hermes-chat-AbCd1234.js',
      'Open T3-AbCd1234.js now',
      'T3 Code'
    ])
    const dir = mkdtempSync(join(tmpdir(), 'atum-renderer-brand-'))
    try {
      writeFileSync(join(dir, 'matrix.html'), `<script type="module" src="./assets/matrix-Cv_f00Dr.js"></script><link rel="modulepreload" href="${chunk}">`)
      writeFileSync(join(dir, 'matrix-Cv_f00Dr.js'), `export const load = () => import("${chunk}")`)
      assert.doesNotThrow(() => verifyRendererBrand(dir, dir, ['matrix.html'], {}))
      writeFileSync(join(dir, 'matrix.html'), '<link href="./assets/t3-shell-AbCd1234.css">')
      assert.throws(() => verifyRendererBrand(dir, dir, ['matrix.html'], {}), /matrix\.html/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('r3 P5: drops a hash only from a src or href asset path, never from visible HTML text', () => {
    // Visible text that happens to look like a hashed asset path is scanned untouched.
    assert.equal(htmlWithoutAssetHashes('<p>./example-hermes-x.js </p>'), '<p>./example-hermes-x.js </p>')
    assert.equal(hasLegacyBrand(htmlWithoutAssetHashes('<p>./example-hermes-x.js </p>')), true)
    // So is a non-asset attribute, and a src value that is not exactly an asset path.
    assert.equal(htmlWithoutAssetHashes('<img alt="./example-hermes-x.js">'), '<img alt="./example-hermes-x.js">')
    assert.equal(htmlWithoutAssetHashes('<img data-src="./a-hermes-x.js">'), '<img data-src="./a-hermes-x.js">')
    assert.equal(htmlWithoutAssetHashes('<a href="see ./a-hermes-x.js">'), '<a href="see ./a-hermes-x.js">')
    // Only an exact asset path inside src/href loses its hash, single- or double-quoted.
    assert.equal(
      htmlWithoutAssetHashes(`<script src="./assets/a-DlgPT-T3.js"></script><link href='./b-OFNG_T3x.css'>`),
      `<script src="./assets/a.js"></script><link href='./b.css'>`
    )
    const dir = mkdtempSync(join(tmpdir(), 'atum-renderer-brand-'))
    try {
      writeFileSync(join(dir, 'matrix.html'), '<link href="./assets/a-DlgPT-T3.css"><p>./example-hermes-x.js </p>')
      assert.throws(() => verifyRendererBrand(dir, dir, ['matrix.html'], {}), /matrix\.html: legacy brand in HTML/)
      writeFileSync(join(dir, 'matrix.html'), '<link href="./assets/a-DlgPT-T3.css"><p>Atum</p>')
      assert.doesNotThrow(() => verifyRendererBrand(dir, dir, ['matrix.html'], {}))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('requires the build entries and catches changes in HTML and unmapped JS', () => {
    const dir = mkdtempSync(join(tmpdir(), 'atum-renderer-brand-'))
    try {
      const check = () => verifyRendererBrand(dir, dir, ['matrix.html'], {})
      assert.throws(check, /Missing renderer entry/)
      writeFileSync(join(dir, 'matrix.html'), '<title>Atum</title>')
      writeFileSync(join(dir, 'matrix-ui-preload.js'), "const channel = 'hermes:open'")
      assert.doesNotThrow(check)
      writeFileSync(join(dir, 'settings.js'), "const title = 'Nous Portal'")
      assert.throws(check, /settings\.js/)
      writeFileSync(join(dir, 'settings.js'), "const title = 'Provider account'")
      writeFileSync(join(dir, 'matrix.html'), '<img alt="T3 Code">')
      assert.throws(check, /matrix\.html/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
