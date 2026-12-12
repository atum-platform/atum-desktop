/* global document, getComputedStyle */
// Real Chromium proof that the shared composer footer (packages/atum-kit/src/composer, T3 Code's row) never overlaps
// at narrow widths (docs/chats-composer-graft-1212.md).
//
//   npx vite --host 127.0.0.1 --port 5231      # from apps/desktop, then:
//   node src/matrix/composer-footer.browser-proof.mjs http://127.0.0.1:5231 [output-dir] [scenario]
//
// Needs `playwright-core` and a system Chrome (CHROME=/path overrides the macOS default).
//
// For each window width (280, 400, 700 px) and appearance (light, dark) it opens the playground's assistant chat,
// captures the composer, and checks that every visible control in the footer row sits inside the row and that no
// two of them overlap. Exits non-zero on a miss and writes one capture per case plus report.json.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { chromium } from 'playwright-core'

const base = process.argv[2] ?? 'http://127.0.0.1:5231'
const output = process.argv[3] ?? '/tmp/composer-footer-proof'
const scenario = process.argv[4] ?? 'chat-model-picker'
const WIDTHS = [280, 400, 700]
mkdirSync(output, { recursive: true })

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
})
const report = []
const misses = []

try {
  for (const colorScheme of ['light', 'dark']) {
    for (const width of WIDTHS) {
      const context = await browser.newContext({ viewport: { width, height: 720 }, deviceScaleFactor: 2, colorScheme })
      // The dev server's browser stub refuses node:net (see scripts/app-look-composer-shots.mjs).
      await context.route(/__vite-browser-external:node:net/, route =>
        route.fulfill({
          contentType: 'text/javascript',
          body: "const isIP = value => /^\\d{1,3}(\\.\\d{1,3}){3}$/.test(value) ? 4 : /^[\\da-f:]+$/i.test(value) && value.includes(':') ? 6 : 0\nexport default { isIP }\nexport { isIP }\n"
        })
      )
      const page = await context.newPage()
      await page.goto(`${base}/matrix-playground.html?scenario=${scenario}&theme=${colorScheme}&lang=en&evidence=1`, {
        timeout: 300_000
      })
      await page.addStyleTag({ content: '[data-matrix-playground]{display:none!important} [data-pet-stage-window]{visibility:hidden!important}' })
      const footer = page.locator('[data-matrix-kit-composer] [data-slot="composer-footer"]').first()
      await footer.waitFor({ timeout: 120_000 })
      await page.locator('[data-matrix-model-picker]').first().waitFor({ timeout: 30_000 })
      await page.waitForTimeout(800)

      const measured = await footer.evaluate(row => {
        const box = row.getBoundingClientRect()
        const controls = [...row.querySelectorAll('button, [role="button"]')]
          .filter(element => {
            const style = getComputedStyle(element)
            const rect = element.getBoundingClientRect()

            return style.visibility !== 'hidden' && style.display !== 'none' && rect.width > 1 && rect.height > 1 &&
              !element.closest('.sr-only')
          })
          .map(element => {
            const rect = element.getBoundingClientRect()

            return {
              name: element.getAttribute('aria-label') ?? element.textContent?.trim() ?? element.tagName,
              left: rect.left,
              right: rect.right,
              top: rect.top,
              bottom: rect.bottom
            }
          })
        const mark = row.querySelector('[data-chat-provider-model-picker-icon]')

        return {
          row: { left: box.left, right: box.right, width: box.width },
          scrollOverflow: row.scrollWidth - row.clientWidth,
          markShown: mark ? getComputedStyle(mark).display !== 'none' : null,
          chipLabel: row.querySelector('[data-chat-provider-model-picker-label]')?.textContent ?? null,
          controls,
          documentOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
        }
      })
      const label = `${colorScheme}-${width}`
      const problems = []

      for (const control of measured.controls) {
        if (control.left < measured.row.left - 0.5 || control.right > measured.row.right + 0.5) {
          problems.push(`${control.name} leaves the row`)
        }
      }

      for (const [index, a] of measured.controls.entries()) {
        for (const b of measured.controls.slice(index + 1)) {
          // Nested controls (a button inside a wrapper with a role) are one control.
          const nested = (a.left <= b.left && a.right >= b.right) || (b.left <= a.left && b.right >= a.right)
          const overlap = Math.min(a.right, b.right) - Math.max(a.left, b.left)
          const vertical = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)

          if (!nested && overlap > 0.5 && vertical > 0.5) {
            problems.push(`${a.name} overlaps ${b.name} by ${overlap.toFixed(1)}px`)
          }
        }
      }

      if (measured.scrollOverflow > 0) {
        problems.push(`the row scrolls by ${measured.scrollOverflow}px`)
      }

      const surface = page.locator('[data-matrix-kit-composer] [data-slot="composer-surface"]').first()
      await surface.screenshot({ path: path.join(output, `${label}-composer.png`) })
      await page.screenshot({ path: path.join(output, `${label}-window.png`) })
      report.push({ label, ...measured, problems })

      if (problems.length) {
        misses.push(`${label}: ${problems.join('; ')}`)
      }

      await context.close()
    }
  }
} finally {
  await browser.close()
  writeFileSync(path.join(output, 'report.json'), `${JSON.stringify(report, null, 2)}\n`)
}

assert.deepEqual(misses, [], misses.join('\n'))
console.log(`composer footer: no overlap at ${WIDTHS.join('/')} px, light and dark (${output})`)
