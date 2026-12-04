/* global window, document, MutationObserver, requestAnimationFrame -- Playwright page callbacks */
// Run against one or two built dist-matrix directories. Each navigation gets a fresh browser profile.
import assert from 'node:assert/strict'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from '@playwright/test'

const mode = process.argv[2]
const interactive = ['--timeline', '--roster', '--drive-list'].includes(mode)
const builds = process.argv.slice(interactive ? 3 : 2)
if (!builds.length || builds.length > 2) {
  throw new Error('Pass one or two dist-matrix directories.')
}

function installFixture(mode) {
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
  window.benchmarkSends = []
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
    command: async command => {
      if (command.kind === 'edit' || command.kind === 'send') {
        window.benchmarkSends.push(command)
        return '$sent'
      }
    },
    retryReadiness: async () => {}
  }
  if (mode === '--drive-list') {
    window.localStorage.setItem('io.atum.drive.layout', 'list')
    const today = new Date().setHours(12, 30, 0, 0)
    const rows = Array.from({ length: 500 }, (_, i) => ({
      id: 'f' + i, name: 'Report ' + i + '.txt', kind: i % 20 ? 'file' : 'folder',
      size: (i + 1) * 10 ** (i % 9), modifiedAt: i % 2 ? today : 1_700_000_000_000 + i
    }))
    window.atumMatrix.drive = {
      read: async () => ({ state: 'ready', revision: 1, rows, canGoBack: false, truncated: false }),
      subscribe: () => () => {}
    }
  }
  window.refreshBenchmarkHistory = (revision, language = 'vi') => {
    const messages = Array.from({ length: 200 }, (_, i) => ({
      ...snapshot.messages[0], id: '$row' + i, sender: i % 2 ? '@me:test' : '@you:test',
      own: Boolean(i % 2), timestamp: 10_000 + i * 1_000, body: 'History item ' + i
    }))
    messages.at(-1).body = 'Tail revision ' + revision
    publish(structuredClone({ ...snapshot, messages, displayPreferences: {
      appearance: { value: 'system', writable: true }, textSize: { value: 100, writable: true },
      language: { value: language, writable: true }
    } }))
  }
  window.refreshBenchmarkRoster = revision => {
    const rooms = Array.from({ length: 500 }, (_, i) => ({
      ...snapshot.rooms[0], id: i === 0 ? roomId : '!r' + i + ':test', name: 'Chat ' + i, lastActiveAt: (500 - i) * 1000
    }))
    rooms.at(-1).name = 'Changed ' + revision
    publish(structuredClone({ ...snapshot, rooms }))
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

async function refresh(page, revision, language = 'vi') {
  const painted = await page.evaluate(({ mode, revision, language }) => new Promise((resolve, reject) => {
    const start = performance.now()
    const timer = setTimeout(() => { observer.disconnect(); reject(new Error('Update did not paint')) }, 10_000)
    const observer = new MutationObserver(() => {
      const shown = mode === '--roster'
        ? document.querySelector('[data-roster-row][aria-label="Changed ' + revision + '"]')
        : document.querySelector('[data-matrix-message-id="$row199"]')?.textContent.includes('Tail revision ' + revision)
      if (shown) {
        clearTimeout(timer)
        observer.disconnect()
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now() - start)))
      }
    })
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: mode === '--roster' })
    if (mode === '--roster') {window.refreshBenchmarkRoster(revision)}
    else {window.refreshBenchmarkHistory(revision, language)}
  }), { mode, revision, language })
  return painted
}

async function measureRoster(page) {
  await refresh(page, 0)
  const timings = []
  for (let revision = 1; revision <= 8; revision++) {
    timings.push(await refresh(page, revision))
  }
  assert.equal(await page.locator('[data-matrix-room]').count(), 500)
  const row = page.locator('[data-roster-row][aria-label="Changed 8"]')
  await row.press('Shift+F10')
  await page.getByRole('menuitem').first().waitFor()
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Changed 8')
  return timings
}

async function measureTimeline(page) {
  await refresh(page, 0)
  const timings = []
  for (let revision = 1; revision <= 30; revision++) {
    timings.push(await refresh(page, revision))
  }

  const cdp = await page.context().newCDPSession(page)
  for (const [revision, language, timezoneId] of [
    [31, 'en', 'America/New_York'], [32, 'en', 'Asia/Ho_Chi_Minh'], [33, 'vi', 'Asia/Ho_Chi_Minh']
  ]) {
    await cdp.send('Emulation.setTimezoneOverride', { timezoneId })
    await refresh(page, revision, language)
    await page.waitForFunction(({ language, timezoneId }) => {
      const clock = document.querySelector('[data-matrix-message-id="$row199"] time')
      const expected = new Intl.DateTimeFormat(language, { timeZone: timezoneId, hour: 'numeric', minute: '2-digit' })
      return clock?.textContent === expected.format(209_000)
    }, { language, timezoneId }, { timeout: 5_000 })
  }
  const composer = page.locator('#matrix-composer')
  await composer.press('ArrowUp')
  await page.waitForFunction(() => document.querySelector('#matrix-composer').value === 'Tail revision 33')
  await composer.fill('Edited fixture tail')
  await composer.press('Enter')
  await page.waitForFunction(() => window.benchmarkSends.length === 1)
  await composer.fill('New fixture message')
  await composer.press('Enter')
  await page.waitForFunction(() => window.benchmarkSends.length === 2)
  const [edit, send] = await page.evaluate(() => window.benchmarkSends)
  assert.deepEqual(edit, { kind: 'edit', roomId: '!chat:test', eventId: '$row199', body: 'Edited fixture tail' })
  assert.equal(send.kind, 'send')
  assert.equal(send.roomId, '!chat:test')
  assert.equal(send.body, 'New fixture message')
  return timings
}

async function measureDriveList(page, directory) {
  const result = await page.evaluate(async () => {
    const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const opening = performance.now()
    document.querySelector('button[aria-label="Atum Drive"]').click()
    while (!document.querySelector('[data-matrix-drive-item="f499"]')) {
      if (performance.now() - opening > 10_000) {throw new Error('Drive list did not open')}
      await frame()
    }
    await frame()
    const openingMs = performance.now() - opening
    const samples = []
    for (let index = 1; index <= 16; index++) {
      const row = document.querySelector('[data-matrix-drive-item="f' + index + '"]')
      const start = performance.now()
      row.click()
      await frame()
      if (row.getAttribute('aria-selected') !== 'true') {throw new Error('Drive selection did not move')}
      if (index > 1) {samples.push(performance.now() - start)}
    }
    return { openingMs, samples }
  })
  assert.equal(await page.getByRole('option').count(), 500)
  console.log(JSON.stringify({ directory, openingMs: result.openingMs }))
  return result.samples
}

async function measure(directory) {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH,
    args: ['--allow-file-access-from-files'] })
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 800 }, reducedMotion: 'reduce' })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.route(/^https?:/, route => route.abort())
    await page.addInitScript(installFixture, mode)
    await page.goto(pathToFileURL(path.resolve(directory, 'matrix.html')).href)
    await page.waitForFunction(() => window.chatReadyMs, undefined, { timeout: 10_000 })
    const latency = await page.evaluate(() => window.chatReadyMs)
    if (interactive) {
      const measureInteraction = { '--roster': measureRoster, '--timeline': measureTimeline, '--drive-list': measureDriveList }[mode]
      const timings = await measureInteraction(page, directory)
      assert.deepEqual(errors, [])
      return timings
    }

    // Exercise the generated Shiki chunks as well as the initial bundle. A valid build
    // and passing source tests previously coexisted with a broken generated import.
    await page.evaluate(() => window.showBenchmarkCode())
    await page.locator('code span[style*="--shiki"]').first().waitFor()
    assert.equal(await page.locator('code').first().innerText(), 'const answer = 42')
    const composer = page.locator('#matrix-composer')
    await composer.fill('Fixture draft')
    assert.equal(await composer.inputValue(), 'Fixture draft')
    assert.deepEqual(errors, [])
    return [latency]
  } finally {
    await browser.close()
  }
}

const samples = new Map(builds.map(directory => [directory, []]))
for (let run = 0; run < (interactive ? 3 : 9); run++) {
  for (const directory of run % 2 ? builds.toReversed() : builds) {
    samples.get(directory).push(...await measure(directory))
  }
}
for (const [directory, timings] of samples) {
  const sorted = timings.toSorted((a, b) => a - b)
  console.log(JSON.stringify({ directory, samplesMs: timings, medianMs: (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2 }))
}
