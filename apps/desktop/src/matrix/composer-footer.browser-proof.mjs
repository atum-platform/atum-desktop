/* global document, getComputedStyle */
// Real Chromium proof that the shared composer footer (packages/atum-kit/src/composer, T3 Code's row) never overlaps
// at narrow widths, and that dictation's notice never pushes the model chip or the mic out of it
// (docs/chats-composer-graft-1212.md).
//
//   npx vite --host 127.0.0.1 --port 5231      # from apps/desktop, then:
//   node src/matrix/composer-footer.browser-proof.mjs http://127.0.0.1:5231 [output-dir] [scenario]
//
// Needs `playwright-core` and a system Chrome (CHROME=/path overrides the macOS default).
//
// For each appearance (light, dark), locale (en, and vi, the longest) and window width (280, 400, 700 px) it opens
// the playground's assistant chat with dictation offered but speech-to-text off (`?voice=stt-off`) and:
// 1. checks that every visible control in the footer row sits inside the row and that no two of them overlap;
// 2. clicks the mic, so the "set up speech-to-text" notice shows, and checks that the notice is outside the row,
//    that the row still passes (1), and that the model chip and the mic are inside the clipped composer and are the
//    topmost element at their centre (clickable);
// 3. opens the model picker from the keyboard (focus the chip, Enter), closes it with Escape and checks that focus is
//    back on the chip; then opens it with a mouse click and closes it again.
// Exits non-zero on a miss and writes captures per case plus report.json.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { chromium } from 'playwright-core'

const base = process.argv[2] ?? 'http://127.0.0.1:5231'
const output = process.argv[3] ?? '/tmp/composer-footer-proof'
const scenario = process.argv[4] ?? 'chat-model-picker'
const WIDTHS = [280, 400, 700]
const LOCALES = ['en', 'vi']
const CHIP = '[data-matrix-model-picker]'
const MIC = '[data-matrix-voice-dictation] button'
const PICKER_OPEN = '[role="dialog"][data-state="open"]'
mkdirSync(output, { recursive: true })

/** The footer row, its visible controls, and whether the chip and the mic are visible and the topmost at centre. */
const measureFooter = footer =>
  footer.evaluate((row, selectors) => {
    const box = row.getBoundingClientRect()
    const surface = row.closest('[data-slot="composer-surface"]').getBoundingClientRect()
    const elements = [...row.querySelectorAll('button, [role="button"]')].filter(element => {
      const style = getComputedStyle(element)
      const rect = element.getBoundingClientRect()

      return style.visibility !== 'hidden' && style.display !== 'none' && rect.width > 1 && rect.height > 1 &&
        !element.closest('.sr-only')
    })
    const controls = elements
      .map(element => {
        const rect = element.getBoundingClientRect()

        return {
          name: element.getAttribute('aria-label') ?? element.textContent?.trim() ?? element.tagName,
          // Controls nested in the DOM (a button inside a wrapper with a role) are one control. A box that merely
          // covers another (a chip overflowing onto the attach button) is an overlap.
          nestedIn: elements.flatMap((other, index) => (other !== element && other.contains(element) ? [index] : [])),
          index: elements.indexOf(element),
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom
        }
      })

    const reach = selector => {
      const element = row.querySelector(selector)

      if (!element) {
        return { found: false }
      }

      const rect = element.getBoundingClientRect()
      const x = rect.left + rect.width / 2
      const y = rect.top + rect.height / 2
      const hit = document.elementFromPoint(x, y)

      return {
        found: true,
        insideSurface: rect.left >= surface.left - 0.5 && rect.right <= surface.right + 0.5 && rect.width > 1,
        topmost: Boolean(hit && (hit === element || element.contains(hit)))
      }
    }

    const mark = row.querySelector('[data-chat-provider-model-picker-icon]')
    const notice = document.querySelector('[data-matrix-voice-notice]')

    return {
      row: { left: box.left, right: box.right, width: box.width },
      scrollOverflow: row.scrollWidth - row.clientWidth,
      markShown: mark ? getComputedStyle(mark).display !== 'none' : null,
      chipLabel: row.querySelector('[data-chat-provider-model-picker-label]')?.textContent ?? null,
      chip: reach(selectors.chip),
      mic: reach(selectors.mic),
      notice: notice ? { text: notice.textContent, inRow: row.contains(notice) } : null,
      controls,
      documentOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
    }
  }, { chip: CHIP, mic: MIC })

/** Controls outside the row, overlapping controls, a scrolling row, or an unreachable chip or mic. */
function rowProblems(measured) {
  const problems = []

  for (const control of measured.controls) {
    if (control.left < measured.row.left - 0.5 || control.right > measured.row.right + 0.5) {
      problems.push(`${control.name} leaves the row`)
    }
  }

  for (const [index, a] of measured.controls.entries()) {
    for (const b of measured.controls.slice(index + 1)) {
      const nested = a.nestedIn.includes(b.index) || b.nestedIn.includes(a.index)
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

  for (const name of ['chip', 'mic']) {
    const reach = measured[name]

    if (!reach.found) {
      problems.push(`no ${name}`)
    } else if (!reach.insideSurface) {
      problems.push(`the ${name} is clipped by the composer`)
    } else if (!reach.topmost) {
      problems.push(`the ${name} is covered at its centre`)
    }
  }

  return problems
}

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
})
const report = []
const misses = []

try {
  for (const colorScheme of ['light', 'dark']) {
    for (const lang of LOCALES) {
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
        await page.goto(
          `${base}/matrix-playground.html?scenario=${scenario}&theme=${colorScheme}&lang=${lang}&evidence=1&voice=stt-off`,
          { timeout: 300_000 }
        )
        await page.addStyleTag({ content: '[data-matrix-playground]{display:none!important} [data-pet-stage-window]{visibility:hidden!important}' })
        const footer = page.locator('[data-matrix-kit-composer] [data-slot="composer-footer"]').first()
        await footer.waitFor({ timeout: 120_000 })
        const chip = footer.locator(CHIP).first()
        const mic = footer.locator(MIC).first()
        await chip.waitFor({ timeout: 30_000 })
        await mic.waitFor({ timeout: 30_000 })
        await page.waitForTimeout(800)

        const label = `${colorScheme}-${lang}-${width}`
        const surface = page.locator('[data-matrix-kit-composer] [data-slot="composer-surface"]').first()
        const problems = []

        // 1. The row at rest.
        const rest = await measureFooter(footer)
        problems.push(...rowProblems(rest).map(problem => `at rest: ${problem}`))
        await surface.screenshot({ path: path.join(output, `${label}-composer.png`) })

        // 2. The dictation notice.
        await mic.click()
        await page.locator('[data-matrix-voice-notice]').first().waitFor({ timeout: 10_000 })
        await page.waitForTimeout(300)
        const noticed = await measureFooter(footer)
        problems.push(...rowProblems(noticed).map(problem => `with the notice: ${problem}`))

        if (!noticed.notice) {
          problems.push('no notice after the mic click')
        } else if (noticed.notice.inRow) {
          problems.push('the notice is inside the footer row')
        }

        await surface.screenshot({ path: path.join(output, `${label}-notice.png`) })
        await page.screenshot({ path: path.join(output, `${label}-window.png`) })

        // 2b. The mic still answers a real click with the notice showing (it re-reads settings and keeps the notice).
        // A control pushed out of the composer fails Playwright's actionability check rather than this script.
        const clicked = await mic.click({ timeout: 5_000 }).then(() => true, () => false)
        await page.waitForTimeout(300)

        if (!clicked) {
          problems.push('the mic cannot be clicked with the notice showing')
        } else if (!(await page.locator('[data-matrix-voice-notice]').count())) {
          problems.push('the mic did not answer a second click')
        }

        // 3. The picker from the keyboard, Escape back to the chip, then a mouse click.
        await chip.focus({ timeout: 5_000 }).catch(() => problems.push('the chip cannot take focus'))
        await page.keyboard.press('Enter')
        const keyboardOpened = await page.locator(PICKER_OPEN).first().waitFor({ timeout: 5_000 }).then(() => true, () => false)

        if (!keyboardOpened) {
          problems.push('Enter on the chip did not open the picker')
        }

        await page.keyboard.press('Escape')
        await page.locator(PICKER_OPEN).first().waitFor({ state: 'detached', timeout: 5_000 }).catch(() => {})
        const focusBack = await page.evaluate(selector => Boolean(document.activeElement?.matches(selector)), CHIP)

        if (!focusBack) {
          problems.push('Escape did not return focus to the chip')
        }

        await chip.click({ timeout: 5_000 }).catch(() => problems.push('the chip cannot be clicked'))
        const clickOpened = await page.locator(PICKER_OPEN).first().waitFor({ timeout: 5_000 }).then(() => true, () => false)

        if (!clickOpened) {
          problems.push('a click on the chip did not open the picker')
        } else {
          await page.screenshot({ path: path.join(output, `${label}-picker.png`) })
          await page.keyboard.press('Escape')
        }

        report.push({ label, rest, noticed, keyboardOpened, focusBack, clickOpened, problems })

        if (problems.length) {
          misses.push(`${label}: ${problems.join('; ')}`)
        }

        await context.close()
      }
    }
  }
} finally {
  await browser.close()
  writeFileSync(path.join(output, 'report.json'), `${JSON.stringify(report, null, 2)}\n`)
}

assert.deepEqual(misses, [], misses.join('\n'))
console.log(
  `composer footer: no overlap, notice above the row, chip and mic reachable, picker opens by keyboard and click ` +
  `at ${WIDTHS.join('/')} px, ${LOCALES.join('/')}, light and dark (${output})`
)
