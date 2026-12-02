/* global document, getComputedStyle */
// An app chat on its declared ground (owner 2026-12-03): the playground's app-look chat, light and dark, with the
// computed paint of the composer, the day pill and the bubbles, so the phone's rule can be checked on desktop.
// node scripts/app-look-composer-shots.mjs http://127.0.0.1:5197 <output-directory> [label] [scenario]
// Writes <label>-<scheme>.png and <label>-paint.json into the output directory.
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { chromium } from 'playwright'

const base = process.argv[2] ?? 'http://127.0.0.1:5197'
const out = process.argv[3] ?? 'app-look-composer-shots'
const label = process.argv[4] ?? 'shot'
const scenario = process.argv[5] ?? 'chat-moon-app'
await mkdir(out, { recursive: true })

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
})
const errors = []
const report = {}

try {
  for (const colorScheme of ['light', 'dark']) {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 860 },
      deviceScaleFactor: 2,
      colorScheme
    })
    // The dev server's browser stub refuses node:net (see own-bubble-shots.mjs); hand the page a small isIP.
    await context.route(/__vite-browser-external:node:net/, route =>
      route.fulfill({
        contentType: 'text/javascript',
        body: "const isIP = value => /^\\d{1,3}(\\.\\d{1,3}){3}$/.test(value) ? 4 : /^[\\da-f:]+$/i.test(value) && value.includes(':') ? 6 : 0\nexport default { isIP }\nexport { isIP }\n"
      })
    )
    const page = await context.newPage()
    page.on('pageerror', error => errors.push(`${colorScheme}: ${error.message}`))
    await page.goto(`${base}/matrix-playground.html?scenario=${scenario}&theme=${colorScheme}&lang=en&evidence=1`, {
      timeout: 300_000
    })
    await page
      .locator('[data-atum-chat][data-atum-look="pack"] [data-slot="composer-surface"]')
      .first()
      .waitFor({ timeout: 60_000 })
      .catch(() => errors.push(`${colorScheme}: no app-look composer rendered`))
    await page.waitForTimeout(1200)
    await page.screenshot({ path: path.join(out, `${label}-${colorScheme}.png`) })
    report[colorScheme] = await page.evaluate(() => {
      const chat = document.querySelector('[data-atum-chat][data-atum-look="pack"]')
      const paint = element => {
        if (!element) return null
        const style = getComputedStyle(element)
        return { background: style.backgroundColor, color: style.color, border: style.borderTopColor }
      }
      return {
        chatClass: chat?.className ?? null,
        composerSurface: paint(chat?.querySelector('[data-slot="composer-surface"]')),
        composerFill: paint(chat?.querySelector('[data-slot="composer-fill"]')),
        composerInput: paint(chat?.querySelector('[data-slot="composer-rich-input"]')),
        dayPill: paint(chat?.querySelector('.atum-divider-pill')),
        appBubble: paint(chat?.querySelector('.matrix-chat-bubble')),
        ownBubble: paint(chat?.querySelector('.composer-human-message'))
      }
    })
    console.log(colorScheme, 'done')
    await context.close()
  }
} finally {
  await browser.close()
}

await writeFile(path.join(out, `${label}-paint.json`), `${JSON.stringify(report, null, 2)}\n`)

if (errors.length) {
  console.error(errors.join('\n'))
  process.exitCode = 1
}
