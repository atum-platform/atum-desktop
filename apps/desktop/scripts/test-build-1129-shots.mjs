// Evidence for the 0.20.55 (1129) polish (docs/test-build-1129-polish.md), dev only: the full Matrix
// playground window, light and dark.
//  - roster-filter-*: the roster's filter menu open, with "Search in" inside it and no raw row.
//  - startup-work-starting-*: Work still starting: the model chip names nothing and warns of nothing.
//  - startup-work-ready-*: Work's providers answered: the chip names the plan model.
// Serve apps/desktop with Vite (npx vite --port 5198), then:
// node scripts/test-build-1129-shots.mjs http://127.0.0.1:5198 <output-directory> [chromium-executable]
import { mkdir } from 'node:fs/promises'
import path from 'node:path'

import { chromium } from 'playwright'

const base = process.argv[2] ?? 'http://127.0.0.1:5198'
const out = process.argv[3] ?? 'test-build-1129-shots'
await mkdir(out, { recursive: true })

const browser = await chromium.launch({ headless: true, executablePath: process.argv[4] || undefined })
const errors = []

try {
  for (const colorScheme of ['light', 'dark']) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 760 }, deviceScaleFactor: 2, colorScheme })
    // As agent-place-titlebar-shots.mjs: the whole window reaches Node's `net` through the in-app
    // browser's address policy; a plain browser gets an empty one. Dev shots only.
    await context.route('**/@id/__vite-browser-external:node:net', route =>
      route.fulfill({ contentType: 'text/javascript', body: 'export default { isIP: () => 0 }' })
    )
    const page = await context.newPage()
    page.on('pageerror', error => errors.push(`${colorScheme}: ${error.message}`))
    const open = async query => {
      await page.goto(`${base}/matrix-playground.html?scenario=chat&theme=${colorScheme}&evidence=1&${query}`)
      await page.addStyleTag({ content: '[data-matrix-playground]{display:none!important}' })
    }

    // The roster's filter menu, open.
    await open('page=chat')
    const filter = page.locator('[data-atum-roster-filter]').first()
    await filter.waitFor({ timeout: 30_000 })
    await filter.click()
    await page.locator('[data-atum-roster-filter-content]').waitFor({ timeout: 5_000 })
    await page.waitForTimeout(300)
    const roster = path.join(out, `roster-filter-${colorScheme}.png`)
    await page.screenshot({ path: roster, clip: { x: 0, y: 0, width: 640, height: 520 } })
    console.log(roster)

    // The composer chip while Work starts, then once its providers answered.
    for (const [name, work] of [['work-starting', 'starting'], ['work-ready', 'ready']]) {
      await open(`page=chat&work=${work}&agentPlace=mini`)
      const chip = page.locator('[data-matrix-model-picker]').first()
      await chip.waitFor({ timeout: 30_000 })
      await page.waitForTimeout(work === 'ready' ? 800 : 400)
      const file = path.join(out, `startup-${name}-${colorScheme}.png`)
      await page.screenshot({ path: file })
      console.log(file)
    }

    await context.close()
  }
} finally {
  await browser.close()
}

if (errors.length) {
  console.error(errors.join('\n'))
  process.exitCode = 1
}
