/* global document, getComputedStyle, window */
// Real Chromium proof that the assistant card's "Skills · N" popover stays readable with many skills
// (REQ-AGENT-CARD-SKILLS-POPOVER-01: 122 skills were squashed into 1–2px slivers above "Find more skills").
//
//   npx vite --host 127.0.0.1 --port 5237      # from apps/desktop, then:
//   node src/matrix/assistant-card/skills-popover.browser-proof.mjs http://127.0.0.1:5237 [output-dir] [label]
//
// Needs `playwright-core` and a system Chrome (CHROME=/path overrides the macOS default).
//
// For each scenario (light and dark; a desktop window and a short one) it opens an assistant's card in the
// playground with `?skills=many` (122 skills), opens the Skills popover, then checks:
//   - all 122 skills are listed, each row at full height (>= 24px), none squashed;
//   - the list scrolls (its content is taller than the list) and a wheel scroll inside it moves the list,
//     keeps the popover open and leaves the page behind where it was;
//   - "Find more skills" stays inside the window, below the list, after scrolling to the end;
//   - the keyboard can scroll the list, reach the action and return to the trigger;
//   - the popover never runs off the window.
// Writes a capture per scenario and exits non-zero on a miss.
import { mkdirSync } from 'node:fs'
import path from 'node:path'

import { chromium } from 'playwright-core'

const base = process.argv[2] ?? 'http://127.0.0.1:5237'
const output = process.argv[3] ?? '/tmp/skills-popover-proof'
const label = process.argv[4] ?? 'after'

mkdirSync(output, { recursive: true })

const scenarios = [
  { theme: 'light', width: 1280, height: 860 },
  { theme: 'dark', width: 1280, height: 860 },
  { theme: 'light', width: 1024, height: 520 }
]

const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true
})

const misses = []
const check = (ok, message) => {
  if (!ok) {
    misses.push(message)
  }
}

const measure = page =>
  page.evaluate(() => {
    const popover = document.querySelector('[data-assistant-card-skills-list]')
    const list = popover?.querySelector('ul')
    const rows = [...(list?.querySelectorAll('li') ?? [])]
    const findMore = [...(popover?.querySelectorAll('button') ?? [])].find(button =>
      button.textContent?.includes('Find more skills')
    )
    const box = element => {
      const rect = element?.getBoundingClientRect()

      return rect && { top: rect.top, bottom: rect.bottom, height: rect.height }
    }

    return {
      viewport: { width: window.innerWidth, height: window.innerHeight },
      popover: box(popover),
      list: list && {
        ...box(list),
        display: getComputedStyle(list).display,
        scrollHeight: list.scrollHeight,
        clientHeight: list.clientHeight,
        scrollTop: list.scrollTop
      },
      rows: rows.map(row => row.getBoundingClientRect().height),
      first: rows[0]?.textContent,
      findMore: box(findMore)
    }
  })

// Where the page and every scroller around the Skills row sit, to prove a wheel over the list leaves them put.
const behind = page =>
  page.evaluate(() => {
    const offsets = [window.scrollY]

    for (let at = document.querySelector('[data-assistant-card-skills]'); at; at = at.parentElement) {
      if (at.scrollHeight > at.clientHeight) {
        offsets.push(at.scrollTop)
      }
    }

    return offsets
  })

for (const scenario of scenarios) {
  const name = `${label}-${scenario.theme}-${scenario.width}x${scenario.height}`
  const context = await browser.newContext({
    colorScheme: scenario.theme,
    deviceScaleFactor: 2,
    reducedMotion: 'reduce',
    viewport: { width: scenario.width, height: scenario.height }
  })
  // The dev playground reaches shared/browser/policy.ts (through update-restore.ts), which imports
  // `node:net`; Vite's browser stub throws on that import, so the playground never mounts. Only `isIP`
  // is used, and only when the in-app browser opens a URL, which this proof never does.
  await context.route('**/@id/__vite-browser-external:node:net', route =>
    route.fulfill({
      contentType: 'text/javascript',
      body: 'export const isIP = () => 0\nexport default { isIP }\n'
    })
  )
  const page = await context.newPage()
  const url = new URL('/matrix-playground.html', base)
  url.searchParams.set('lang', 'en')
  url.searchParams.set('evidence', '1')
  url.searchParams.set('card', 'other')
  url.searchParams.set('skills', 'many')
  await page.goto(url.href)
  const trigger = page.locator('[data-assistant-card-skills]')
  await trigger.waitFor()
  await trigger.scrollIntoViewIfNeeded()
  await trigger.click()
  await page.locator('[data-assistant-card-skills-list] li').first().waitFor()
  await page.waitForTimeout(150)
  await page.screenshot({ path: path.join(output, `${name}.png`) })

  const opened = await measure(page)
  const squashed = opened.rows.filter(height => height < 24).length
  check(opened.rows.length === 122, `${name}: ${opened.rows.length} rows listed, not 122`)
  check(squashed === 0, `${name}: ${squashed} rows under 24px (min ${Math.min(...opened.rows).toFixed(1)}px)`)
  check(
    opened.list.scrollHeight > opened.list.clientHeight,
    `${name}: the list does not scroll (${opened.list.scrollHeight} <= ${opened.list.clientHeight})`
  )
  check(
    opened.popover.top >= 0 && opened.popover.bottom <= opened.viewport.height,
    `${name}: the popover runs off the window (${opened.popover.top}–${opened.popover.bottom} of ${opened.viewport.height})`
  )

  // A wheel over the list scrolls the list, not the page, and keeps the popover open.
  const card = await behind(page)
  const listBox = await page.locator('[data-assistant-card-skills-list] ul').boundingBox()
  await page.mouse.move(listBox.x + listBox.width / 2, listBox.y + listBox.height / 2)
  for (let step = 0; step < 40; step += 1) {
    await page.mouse.wheel(0, 400)
  }
  await page.waitForTimeout(200)
  const scrolled = await measure(page)
  const cardAfter = await behind(page)
  check(scrolled.popover !== undefined, `${name}: the popover closed on scroll`)
  check(scrolled.list?.scrollTop > 0, `${name}: a wheel over the list did not scroll it`)
  check(
    scrolled.list && scrolled.list.scrollTop + scrolled.list.clientHeight >= scrolled.list.scrollHeight - 1,
    `${name}: the wheel did not reach the end of the list`
  )
  check(
    cardAfter.join() === card.join(),
    `${name}: scrolling the list moved what is behind it (${card.join()} → ${cardAfter.join()})`
  )
  check(
    scrolled.findMore &&
      scrolled.findMore.top >= scrolled.list.bottom - 0.5 &&
      scrolled.findMore.bottom <= scrolled.viewport.height &&
      scrolled.findMore.height >= 30,
    `${name}: "Find more skills" is not pinned below the list inside the window`
  )
  await page.screenshot({ path: path.join(output, `${name}-end.png`) })

  // Radix loops Tab inside the popover. Without a focusable list, only the action gets focus.
  await page.keyboard.press('Escape')
  await page.locator('[data-assistant-card-skills-list]').waitFor({ state: 'detached' })
  await page.waitForFunction(() => document.activeElement?.hasAttribute('data-assistant-card-skills'))
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.activeElement?.hasAttribute('data-assistant-card-skills-items'))
  await page.keyboard.press('End')
  await page.waitForFunction(() => {
    const list = document.querySelector('[data-assistant-card-skills-items]')

    return list && list.scrollTop > 0 && list.scrollTop + list.clientHeight >= list.scrollHeight - 1
  })
  await page.keyboard.press('Tab')
  check(
    await page.locator('[data-assistant-card-skills-list] button').evaluate(button => document.activeElement === button),
    `${name}: Tab did not reach "Find more skills"`
  )

  console.log(
    JSON.stringify({
      name,
      rows: opened.rows.length,
      rowHeight: { min: Math.min(...opened.rows), max: Math.max(...opened.rows) },
      first: opened.first,
      list: {
        display: opened.list.display,
        clientHeight: opened.list.clientHeight,
        scrollHeight: opened.list.scrollHeight
      },
      scrolledTo: scrolled.list?.scrollTop,
      popover: opened.popover,
      findMore: scrolled.findMore
    })
  )
  await context.close()
}

await browser.close()

if (misses.length) {
  console.error(`MISSES (${misses.length}):\n${misses.map(miss => `  - ${miss}`).join('\n')}`)
  process.exit(1)
}

console.log(`OK: ${scenarios.length} scenarios, captures in ${output}`)
