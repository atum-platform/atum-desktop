// The place icon at an assistant row's bottom right (owner 2026-11-29), its unread badge just before
// it and the latest message's time at the top right (Telegram; owner 2026-12-03): the roster with
// long and short previews, badges and a row with neither, light and dark, two widths.
// Serve apps/desktop with Vite (npx vite --port 5198), then:
// node scripts/roster-place-shots.mjs http://127.0.0.1:5198 <output-directory> [label] [chromium-executable]
/* global document */
import { mkdir } from 'node:fs/promises'
import path from 'node:path'

import { chromium } from 'playwright'

const base = process.argv[2] ?? 'http://127.0.0.1:5198'
const out = process.argv[3] ?? 'roster-place-shots'
const label = process.argv[4] ?? 'after'
await mkdir(out, { recursive: true })

const browser = await chromium.launch({ headless: true, executablePath: process.argv[5] || undefined })
const errors = []

try {
  for (const width of [1280, 1440]) {
    for (const colorScheme of ['light', 'dark']) {
      const context = await browser.newContext({ viewport: { width, height: 720 }, deviceScaleFactor: 2, colorScheme })
      const page = await context.newPage()
      page.on('pageerror', error => errors.push(`${width} ${colorScheme}: ${error.message}`))

      await page.goto(`${base}/agent-place-fixture.html?theme=${colorScheme}`)
      // Every assistant's place has been read: six icons in the roster and six in the headers.
      await page.waitForFunction(() => document.querySelectorAll('[data-agent-place]').length >= 12, null, { timeout: 30_000 })
      await page.waitForTimeout(300)
      // Real layout: in each assistant row the preview ends before the icon (truncated where it is
      // long), the icon sits on the preview's line at the right edge with the badge just before it,
      // and the time sits on the name's line at the same right edge.
      const rows = await page.$$eval('[data-agent-place-fixture-roster] [data-matrix-agent]', nodes =>
        nodes.map(row => {
          const box = el => el?.getBoundingClientRect()
          const preview = row.querySelector('[data-roster-preview]')
          const slot = box(row.querySelector('[data-roster-place]'))
          const badge = box(row.querySelector('[data-roster-unread]'))
          const time = box(row.querySelector('[data-roster-time]'))
          const text = box(preview)

          return {
            agent: row.getAttribute('data-matrix-agent'),
            truncated: preview ? preview.scrollWidth > preview.clientWidth : false,
            previewEndsBeforeIcon: Boolean(text && slot && text.right <= slot.left),
            iconOnPreviewLine: Boolean(text && slot && Math.abs(text.top + text.height / 2 - (slot.top + slot.height / 2)) < 2),
            badgeBeforeIcon: badge && slot ? badge.right <= slot.left && Math.abs(badge.top + badge.height / 2 - (slot.top + slot.height / 2)) < 2 : null,
            timeTopRight: time && slot ? time.bottom <= slot.top + 1 && Math.abs(time.right - slot.right) < 1 : null
          }
        })
      )
      for (const row of rows) {
        if (!row.previewEndsBeforeIcon || !row.iconOnPreviewLine || row.badgeBeforeIcon === false || row.timeTopRight === false) {
          errors.push(`${width} ${colorScheme}: layout ${JSON.stringify(row)}`)
        }
      }
      if (label === 'after') {
        console.log(`${width} ${colorScheme}: ${JSON.stringify(rows)}`)
      }
      const file = path.join(out, `roster-${label}-${width}-${colorScheme}.png`)
      await page.screenshot({ path: file })
      console.log(file)
      const roster = path.join(out, `roster-${label}-${width}-${colorScheme}-crop.png`)
      await page.locator('[data-agent-place-fixture-roster]').screenshot({ path: roster })
      console.log(roster)
      await context.close()
    }
  }
} finally {
  await browser.close()
}

if (errors.length) {
  console.error(errors.join('\n'))
  process.exitCode = 1
}
