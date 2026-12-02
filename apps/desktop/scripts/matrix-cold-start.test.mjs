// Point ATUM_TEST_ELECTRON at the pinned Electron executable after building dist-matrix.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { _electron } from 'playwright'
import { expect, it } from 'vitest'

const executablePath = process.env.ATUM_TEST_ELECTRON
const main = new URL('../dist-matrix/matrix-main.mjs', import.meta.url)

it.skipIf(!executablePath)('opens the built sign-in window on an empty profile without a local agent enrollment', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'atum-cold-signup-'))
  const bootstrap = path.join(root, 'launch.cjs')
  const config = path.join(root, 'config.json')
  const appData = path.join(root, 'app-data')
  let desktop

  try {
    await mkdir(appData)
    await writeFile(bootstrap, [
      "const { app, dialog, safeStorage } = require('electron')",
      'app.setPath("appData", process.env.ATUM_TEST_APP_DATA)',
      // The empty signup test has no credentials. Keep the test process off the operating system keychain.
      'const vault = new Map()',
      'safeStorage.isEncryptionAvailable = () => true',
      'safeStorage.encryptString = value => { const id = crypto.randomUUID(); vault.set(id, value); return Buffer.from(id) }',
      'safeStorage.decryptString = id => vault.get(id.toString())',
      'dialog.showErrorBox = () => {}',
      'void import(process.env.ATUM_TEST_MAIN)'
    ].join('\n'))
    await writeFile(config, JSON.stringify({
      server: 'http://127.0.0.1:9', issuer: 'http://127.0.0.1:9/', nativeClientId: 'local-test',
      domain: { resource: 'http://127.0.0.1:9/api', nativeClientId: 'domain-test' }, assistantPath: 'server'
    }))

    desktop = await _electron.launch({
      executablePath,
      args: [bootstrap, '--matrix-profile=cold-signup', `--matrix-config=${config}`],
      env: { HOME: root, PATH: process.env.PATH, ATUM_TEST_APP_DATA: appData, ATUM_TEST_MAIN: main.href },
      cwd: path.dirname(fileURLToPath(main)),
      timeout: 20_000
    })
    const page = await desktop.firstWindow({ timeout: 15_000 })
    await page.locator('[data-language="en"]').click()
    await page.locator('[data-matrix-first-language-continue]').click()
    await page.locator('[data-slot="matrix-welcome"]').waitFor({ state: 'hidden' })
    await page.locator('[data-matrix-sign-in]').waitFor()
    expect(await page.evaluate(async () => (await window.atumMatrix.snapshot()).state)).toBe('signed_out')
  } finally {
    await desktop?.close()
    await rm(root, { recursive: true, force: true, maxRetries: 3 })
  }
}, 65_000)
