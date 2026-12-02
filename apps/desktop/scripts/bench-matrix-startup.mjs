/* global window, document, MutationObserver, requestAnimationFrame -- Playwright page callbacks */
// Run against one or two built dist-matrix directories. Each navigation gets a fresh browser profile.
import assert from 'node:assert/strict'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from '@playwright/test'

const builds = process.argv.slice(2)
if (!builds.length || builds.length > 2) {
  throw new Error('Pass one or two dist-matrix directories.')
}

function installFixture() {
  const roomId = '!chat:test'
  const snapshot = {
    state: 'ready',
    identity: { userId: '@me:test', deviceId: 'LOCAL' },
    rooms: [{ id: roomId, name: 'Benchmark room', membership: 'join', canSend: true, direct: true,
      participants: [{ userId: '@me:test', membership: 'join' }, { userId: '@you:test', membership: 'join' }] }],
    messages: [{ id: '$probe', sender: '@you:test', body: 'Benchmark transcript', own: false, timestamp: 10_000,
      encrypted: false, decryptionFailed: false, pending: false, failed: false, attachment: false }],
    error: null, roomId
  }
  let publish
  window.atumMatrix = {
    snapshot: async () => snapshot,
    subscribe: listener => {
      publish = listener
      return () => { publish = undefined }
    },
    subscribeWindow: () => () => {},
    windowFacts: async () => ({ platform: 'darwin', isFullscreen: false, windowButtonPosition: null, overlayWidth: 0 }),
    setWindowMode: async () => {},
    setWindowAppearance: async () => {},
    command: async () => {},
    retryReadiness: async () => {}
  }
  window.showBenchmarkCode = () => publish({ ...snapshot, messages: [
    { ...snapshot.messages[0], body: 'Benchmark transcript\n\n```js\nconst answer = 42\n```' }
  ] })
  const observer = new MutationObserver(() => {
    const composer = document.querySelector('textarea#matrix-composer:not([disabled])')
    if (composer?.getBoundingClientRect().width && document.body.innerText.includes('Benchmark transcript')) {
      observer.disconnect()
      requestAnimationFrame(() => requestAnimationFrame(() => { window.chatReadyMs = performance.now() }))
    }
  })
  observer.observe(document, { childList: true, subtree: true })
}

async function measure(directory) {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH,
    args: ['--allow-file-access-from-files'] })
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 800 }, reducedMotion: 'reduce' })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route(/^https?:/, route => route.abort())
    await page.addInitScript(installFixture)
    await page.goto(pathToFileURL(path.resolve(directory, 'matrix.html')).href)
    await page.waitForFunction(() => window.chatReadyMs, undefined, { timeout: 10_000 })
    const latency = await page.evaluate(() => window.chatReadyMs)

    // Exercise the generated Shiki chunks as well as the initial bundle. A valid build
    // and passing source tests previously coexisted with a broken generated import.
    await page.evaluate(() => window.showBenchmarkCode())
    await page.locator('code span[style*="--shiki"]').first().waitFor()
    assert.equal(await page.locator('code').first().innerText(), 'const answer = 42')
    const composer = page.locator('#matrix-composer')
    await composer.fill('Fixture draft')
    assert.equal(await composer.inputValue(), 'Fixture draft')
    assert.deepEqual(errors, [])
    return latency
  } finally {
    await browser.close()
  }
}

const samples = new Map(builds.map(directory => [directory, []]))
for (let run = 0; run < 9; run++) {
  for (const directory of run % 2 ? builds.toReversed() : builds) {
    samples.get(directory).push(await measure(directory))
  }
}
for (const [directory, timings] of samples) {
  const sorted = timings.toSorted((a, b) => a - b)
  console.log(JSON.stringify({ directory, samplesMs: timings, medianMs: sorted[4] }))
}
