// Discover rows and app faces (owner 2026-11-29): Apps and Skills shelves, a bot's roster row and its
// chat, light and dark. Fails when a shelf's row actions do not end on one right edge.
// node scripts/discover-shots.mjs http://127.0.0.1:5197 <output-directory> [chromium-executable]
import { mkdir } from 'node:fs/promises'
import path from 'node:path'

import { chromium } from 'playwright'

const base = process.argv[2] ?? 'http://127.0.0.1:5197'
const out = process.argv[3] ?? 'discover-shots'
await mkdir(out, { recursive: true })

const browser = await chromium.launch({ headless: true, executablePath: process.argv[4] || undefined })
const errors = []

try {
  for (const colorScheme of ['light', 'dark']) {
    for (const [label, width] of [
      ['wide', 1280],
      ['narrow', 1040]
    ]) {
      const context = await browser.newContext({ viewport: { width, height: 1100 }, deviceScaleFactor: 2, colorScheme })
      const page = await context.newPage()
      page.on('pageerror', error => errors.push(`${colorScheme}/${label}: ${error.message}`))

      await page.goto(`${base}/matrix-playground.html?scenario=chat&theme=${colorScheme}&evidence=1&beta=1`)
      await openDiscover(page)

      for (const shelf of ['Apps', 'Skills']) {
        await page.locator('[data-matrix-store-sidebar]').getByRole('button', { name: shelf, exact: true }).click()
        await page.locator('[data-matrix-discover] :is([data-store-row-action], .atum-store-app-actions, .atum-store-card > .ak-btn)').first().waitFor({ timeout: 20_000 })
        await page.waitForTimeout(400)
        await checkColumn(page, `${colorScheme}/${label}/${shelf}`)
        const panel = page.locator('[data-matrix-discover]')
        await page.screenshot({ path: path.join(out, `discover-${shelf.toLowerCase()}-${label}-${colorScheme}.png`), clip: await panel.boundingBox() })
      }

      if (label === 'wide') {
        // The roster with an app's row, and the app's chat with its faces.
        await page.goto(`${base}/matrix-playground.html?scenario=chat-andy-app&theme=${colorScheme}&evidence=1`)
        const roster = page.locator('[data-atum-roster]:visible').first()
        await roster.waitFor({ timeout: 20_000 })
        await page.waitForTimeout(800)
        const rosterBox = await roster.boundingBox()
        await page.screenshot({ path: path.join(out, `roster-${colorScheme}.png`), clip: { ...rosterBox, height: Math.min(rosterBox.height, 640) } })
        await page.screenshot({ path: path.join(out, `chat-andy-${colorScheme}.png`) })
      }

      await context.close()
    }
  }
} finally {
  await browser.close()
}

async function openDiscover(page) {
  const sidebar = page.locator('[data-matrix-store-sidebar]')

  if (await sidebar.isVisible().catch(() => false)) {
    return
  }

  await page.getByRole('button', { name: /^(Discover|Store)$/ }).first().click({ timeout: 30_000 })
  await sidebar.waitFor({ timeout: 20_000 })
}

/** Every row's last cell (its action) ends on one right edge, within half a pixel. */
async function checkColumn(page, where) {
  const edges = await page
    .locator('[data-matrix-discover] :is([data-store-row-action], .atum-store-app-actions, .atum-store-card > .ak-btn)')
    .evaluateAll(nodes => nodes.map(node => Math.round(node.getBoundingClientRect().right * 2) / 2))

  if (new Set(edges).size > 1) {
    errors.push(`${where}: row actions end at ${[...new Set(edges)].join(', ')}`)
  }
  console.log(where, 'action right edges', [...new Set(edges)].join(', '), `(${edges.length} rows)`)
}

if (errors.length) {
  console.error(errors.join('\n'))
  process.exitCode = 1
}
