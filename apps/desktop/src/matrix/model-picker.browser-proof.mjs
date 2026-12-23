/* global document, getComputedStyle, window */
// Real Chromium proof that a provider tab with nothing to list shows its state inside the model picker's card, and that
// the thinking column follows the tab (REQ-MODEL-PICKER-REUSE-T3-01, docs/model-picker-reuse-t3-jit-auth-1223.md).
//
//   npx vite --host 127.0.0.1 --port 5237      # from apps/desktop, then:
//   node src/matrix/model-picker.browser-proof.mjs http://127.0.0.1:5237 [output-dir] [case-label-part]
//
// Needs `playwright-core` and a system Chrome (CHROME=/path overrides the macOS default).
//
// GPT-6 Luna answers. For each appearance (light, dark), language and state of Claude's plan it opens the picker, opens
// Claude's tab and checks, from real layout, that:
// 1. the state card is wholly inside the list pane, its action is the topmost element at its own centre, and its text is
//    not clipped;
// 2. the thinking column names Claude, never GPT-6 Luna, and neither the card's width nor the rail's place changed;
// 3. the action calls the bridge it names.
// It repeats (1) for the narrower card without a thinking column, and scrolls a long list in both cards to its last row.
// Exits non-zero on a miss and writes a capture per case plus report.json.
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { chromium } from 'playwright-core'

const base = process.argv[2] ?? 'http://127.0.0.1:5237'
const output = process.argv[3] ?? '/tmp/model-picker-proof'
/** Runs only the cases whose label contains this, e.g. `light-en-tab-expired`. */
const only = process.argv[4] ?? ''
const CARD = '[role="dialog"][data-state="open"]'
/** Each state: the state card's kind, and what its primary action asks the bridge for (none: the state has no action). */
const STATES = {
  'tab-signed-out': { kind: 'not_signed_in', sheet: true },
  'tab-expired': { kind: 'needs_sign_in', sheet: true },
  'tab-empty': { kind: 'no_models_connected', sheet: true },
  'tab-work-off': { kind: 'work_off', asks: ['setWork:true', 'open'] },
  'tab-work-offline': { kind: 'work_offline', asks: ['retry'] },
  'tab-work-starting': { kind: 'work_starting' },
  'tab-loading': { kind: 'loading' },
  'tab-error': { kind: 'error' }
}
mkdirSync(output, { recursive: true })

const measure = page =>
  page.evaluate(card => {
    const box = element => {
      const { left, right, top, bottom, width, height } = element.getBoundingClientRect()

      return { left, right, top, bottom, width, height }
    }
    const root = document.querySelector(card)
    const pane = root.querySelector('[data-matrix-model-list]')
    const state = root.querySelector('[data-matrix-model-provider-state]')
    const action = root.querySelector('[data-matrix-model-state-action]')
    const column = root.querySelector('[data-matrix-model-effort-column]')
    const hit =
      action &&
      document.elementFromPoint(box(action).left + box(action).width / 2, box(action).top + box(action).height / 2)

    return {
      card: box(root),
      rail: box(root.querySelector('[data-matrix-model-rail]')),
      pane: box(pane),
      kind: state?.dataset.matrixModelProviderState,
      state: state && box(state),
      clipped: state
        ? [...state.querySelectorAll('*')]
            .filter(each => getComputedStyle(each).display !== 'inline' && each.scrollWidth > each.clientWidth + 1)
            .map(each => each.textContent)
        : [],
      paneScrolls: state ? state.parentElement.scrollHeight - state.parentElement.clientHeight : 0,
      actionReachable: action ? hit === action || action.contains(hit) : null,
      column: column && {
        ...box(column),
        model: column.querySelector('[data-matrix-model-effort-model]')?.textContent,
        text: column.textContent
      }
    }
  }, CARD)

function stateProblems(measured, kind) {
  const { pane, state } = measured
  const problems = []

  if (measured.kind !== kind) {
    problems.push(`shows ${measured.kind}, not ${kind}`)
  }

  if (!state || state.height < 20) {
    return [...problems, 'no visible state']
  }

  if (state.top < pane.top - 0.5 || state.bottom > pane.bottom + 0.5) {
    problems.push('the state leaves the list pane')
  }

  if (state.left < pane.left - 0.5 || state.right > pane.right + 0.5) {
    problems.push('the state is wider than the list pane')
  }

  if (measured.actionReachable === false) {
    problems.push('the action is covered or out of view')
  }

  if (measured.clipped.length) {
    problems.push(`clipped text: ${measured.clipped.join(' | ')}`)
  }

  if (measured.paneScrolls > 0) {
    problems.push(`the state scrolls by ${measured.paneScrolls}px`)
  }

  return problems
}

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
})
const report = []

async function openPicker(colorScheme, lang, state, levels) {
  const context = await browser.newContext({ viewport: { width: 900, height: 720 }, deviceScaleFactor: 2, colorScheme })
  const page = await context.newPage()
  await page.goto(`${base}/picker-relay-fixture.html?relay=${state}&lang=${lang}&levels=${levels ? 1 : 0}`, {
    timeout: 300_000
  })
  const chip = page.locator('[data-matrix-model-picker]')
  await chip.waitFor({ timeout: 120_000 })
  await chip.click()
  await page.locator(`${CARD} [data-model-picker-provider="claude-plan"] button`).waitFor()
  await page.waitForTimeout(500)

  return { context, page }
}

const openClaude = async page => {
  await page.locator(`${CARD} [data-model-picker-provider="claude-plan"] button`).click()
  await page.mouse.move(5, 5)
  await page.waitForTimeout(350)
}

try {
  for (const colorScheme of ['light', 'dark']) {
    for (const lang of ['en', 'vi', 'ja', 'zh', 'zh-hant']) {
      for (const [state, expected] of Object.entries(STATES)) {
        for (const levels of [true, false]) {
          const label = `${colorScheme}-${lang}-${state}${levels ? '' : '-compact'}`

          if (!label.includes(only)) {
            continue
          }
          const { context, page } = await openPicker(colorScheme, lang, state, levels)
          const before = await measure(page)
          await openClaude(page)
          const after = await measure(page)
          const problems = stateProblems(after, expected.kind)

          if (Math.abs(after.card.width - before.card.width) > 0.5) {
            problems.push(`the card went from ${before.card.width}px to ${after.card.width}px wide`)
          }

          if (Math.abs(after.rail.left - before.rail.left) > 0.5) {
            problems.push('the rail moved')
          }

          // While the models are not known there is no column to follow; the card must simply not gain one.
          if (before.column) {
            if (after.column?.model !== 'Claude' || /Luna/.test(after.column.text)) {
              problems.push(`the thinking column reads ${after.column?.text}`)
            }

            if (after.column?.width !== before.column.width) {
              problems.push('the thinking column changed width')
            }
          } else if (after.column) {
            problems.push('a thinking column appeared')
          }

          await page.locator(CARD).screenshot({ path: path.join(output, `${label}.png`) })

          if (expected.asks || expected.sheet) {
            await page.locator('[data-matrix-model-state-action]').click()
            await page.waitForTimeout(250)

            if (expected.sheet) {
              const sheet = page.locator('[data-atum-connect-sheet="claude"]')

              if ((await sheet.count()) !== 1) {
                problems.push('no connect sheet')
              } else {
                await sheet.locator('[data-atum-connect-continue]').click()
                await page.waitForTimeout(250)
              }
            }

            const asked = await page.evaluate(() => window.__asked)
            const wanted = expected.asks ?? ['openPlanConnect:claude']

            if (JSON.stringify(asked) !== JSON.stringify(wanted)) {
              problems.push(`asked the bridge for ${JSON.stringify(asked)}, not ${JSON.stringify(wanted)}`)
            }
          }

          report.push({ label, problems, ...after })
          await context.close()
        }
      }
    }

    // A long list scrolls to its last row in both cards, and picking there shows that model's own levels.
    for (const levels of [true, false]) {
      const label = `${colorScheme}-en-tab-connected${levels ? '' : '-compact'}`

      if (!label.includes(only)) {
        continue
      }
      const { context, page } = await openPicker(colorScheme, 'en', 'tab-connected', levels)
      await openClaude(page)
      const problems = []
      await page.locator(CARD).screenshot({ path: path.join(output, `${label}.png`) })
      const last = page.locator(`${CARD} [data-matrix-model-route]`).last()
      const pane = await page.locator(`${CARD} [data-matrix-model-list]`).boundingBox()
      await page.mouse.move(pane.x + pane.width / 2, pane.y + pane.height / 2)
      await page.mouse.wheel(0, 5000)
      await page.waitForTimeout(400)
      const row = await last.boundingBox()

      if (row.y < pane.y - 0.5 || row.y + row.height > pane.y + pane.height + 0.5) {
        problems.push('the last row cannot be reached')
      }

      if (pane.y + pane.height > 720) {
        problems.push('the list leaves the window')
      }

      if (levels) {
        await last.locator('[role="option"]').click()
        await page.waitForTimeout(400)
        const { column } = await measure(page)

        if (column?.model !== 'Sonnet 4.5') {
          problems.push(`after a pick the column reads ${column?.text}`)
        }
        await page.locator(CARD).screenshot({ path: path.join(output, `${label}-picked.png`) })
      }

      report.push({ label, problems })
      await context.close()
    }
  }
} finally {
  await browser.close()
}

writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2))
const misses = report.filter(each => each.problems.length)

for (const { label, problems } of misses) {
  console.error(`${label}: ${problems.join('; ')}`)
}
assert.ok(report.length, `no case matches ${only}`)
console.log(`${report.length - misses.length}/${report.length} cases pass; captures in ${output}`)
assert.equal(misses.length, 0)
