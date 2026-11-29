/* global document, getComputedStyle, window */
// Real Chromium proof that the assistant card's About editor is comfortable for long instructions.
//
//   npx vite --host 127.0.0.1 --port 5231      # from apps/desktop, then:
//   node src/matrix/assistant-card/about-editor.browser-proof.mjs http://127.0.0.1:5231 [output-dir] [label]
//
// Needs `playwright-core` and a system Chrome (CHROME=/path overrides the macOS default).
//
// For each scenario (light and dark; a desktop window and a narrow one) it opens another assistant's card in
// the playground, opens About > Edit, types a long multi-section "what it helps with" (headings and bullets,
// about 4.5 KB) and a several-sentence personality, then checks:
//   - the editor uses most of the window's height (the whole window when narrow);
//   - neither field hides text inside itself: each grows to its content and the sheet's body scrolls;
//   - the personality field shows several lines, not one, even when short;
//   - the text keeps its line breaks, headings and bullets exactly as typed;
//   - Done saves both fields, and closing with Esc while still typing keeps the edit.
// Writes a capture per scenario and exits non-zero on a miss.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import path from 'node:path'

import { chromium } from 'playwright-core'

const base = process.argv[2] ?? 'http://127.0.0.1:5231'
const output = process.argv[3] ?? '/tmp/about-editor-proof'
const label = process.argv[4] ?? 'after'

mkdirSync(output, { recursive: true })

const SECTION = (title, lines) => `## ${title}\n\n${lines.map(line => `- ${line}`).join('\n')}\n`

const WHAT = [
  'Axe is a research and analysis partner for an early-stage investor.',
  '',
  SECTION('Research', [
    'Desk research: industries, companies, market sizing, regulation.',
    'Financial modeling: DCF, comps, LBO, sensitivity, unit economics.',
    'Competitive landscapes, due-diligence memos, investment briefs.',
    'Technical deep-dives on protocols, architectures and technologies.',
    'Public-source OSINT and candidate vetting for hiring diligence.',
    'Sourcing and source verification: every claim gets a link or a note that it is unverified.'
  ]),
  SECTION('How to work', [
    'Lead with the answer, then the evidence, then what is still uncertain.',
    'Prefer primary sources: filings, papers, standards, the company’s own docs.',
    'When numbers disagree between sources, show both and say which you trust and why.',
    'Keep a running list of open questions at the end of every long piece of work.',
    'Ask before spending money or contacting anyone outside the team.'
  ]),
  SECTION('Deliverables', [
    'Memos in plain prose with short sections and a one-paragraph summary on top.',
    'Models as spreadsheets with inputs, assumptions and outputs on separate tabs.',
    'Slides only when asked; otherwise a document is better.',
    'Every deliverable ends with sources, dated, and the confidence for each key claim.'
  ]),
  SECTION('Things to avoid', [
    'No filler, no throat-clearing, no restating the question.',
    'No invented numbers. If an estimate is needed, label it and show the arithmetic.',
    'No long tables when two sentences will do.',
    'Never share drafts outside the team without being asked.'
  ]),
  SECTION('Sectors we follow', [
    'Developer tools and infrastructure: databases, observability, CI, agents for engineers.',
    'Fintech in Southeast Asia: payments, lending, treasury tools for small businesses.',
    'Applied AI where the data is proprietary and the workflow is painful today.',
    'Climate hardware only when the unit economics already work without subsidies.'
  ]),
  SECTION('Diligence checklist', [
    'Team: who built what before, references from people not on the reference list.',
    'Market: bottom-up sizing from the number of buyers and what they pay today.',
    'Product: talk to three users without the founders in the room.',
    'Numbers: cohort retention, gross margin after support costs, payback period.',
    'Risks: the three ways this company dies, and what would have to be true for each.',
    'Terms: compare with the last five rounds in the sector, flag anything unusual.'
  ]),
  SECTION('Writing style', [
    'Short sentences. Active voice. Concrete nouns.',
    'Numbers with units and dates, rounded sensibly, never more precise than the source.',
    'British or American spelling is fine; be consistent within a document.',
    'Headings that say the conclusion, not the topic.'
  ]),
  SECTION('Weekly rhythm', [
    'Monday: pipeline review and a short list of companies worth a closer look.',
    'Wednesday: one deep-dive, written up as a memo.',
    'Friday: what changed this week in the sectors we follow, in ten bullets or fewer.'
  ])
].join('\n')

const WHO =
  'Sharp, skeptical and direct. Speaks like a senior analyst who has seen many decks and believes few of them. ' +
  'Dry humour, never rude. Comfortable saying “I don’t know yet” and then finding out. ' +
  'Pushes back when an assumption looks weak, and always explains the reasoning in a sentence or two.'

const scenarios = ['light', 'dark'].flatMap(theme => [
  { theme, width: 1470, height: 920 },
  { theme, width: 560, height: 820 }
])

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

async function openEditor(page) {
  await page.locator('[data-assistant-card-about-edit]').click()
  await page.locator('[data-assistant-card-about-editor]').waitFor()
}

for (const scenario of scenarios) {
  const name = `${label}-${scenario.theme}-${scenario.width}`
  const context = await browser.newContext({
    colorScheme: scenario.theme,
    deviceScaleFactor: 2,
    reducedMotion: 'reduce',
    viewport: { width: scenario.width, height: scenario.height }
  })
  const page = await context.newPage()
  const url = new URL('/matrix-playground.html', base)
  url.searchParams.set('lang', 'en')
  url.searchParams.set('evidence', '1')
  url.searchParams.set('card', 'other')
  await page.goto(url.href)
  await page.locator('[data-assistant-card-about-edit]').waitFor()

  await openEditor(page)
  const main = page.locator('[data-assistant-card-about-editor] [data-assistant-card-field]')
  const who = page.locator('[data-assistant-card-about-editor] [data-assistant-card-personality-field]')
  // A short personality still gets several lines of room.
  const short = await who.evaluate(field => field.clientHeight / parseFloat(getComputedStyle(field).lineHeight))
  check(short >= 3, `${name}: a short personality gets ${short.toFixed(1)} lines`)
  await main.fill(WHAT)
  await who.fill(WHO)
  await main.focus()
  await page.evaluate(() => {
    const field = document.querySelector('[data-assistant-card-about-editor] [data-assistant-card-field]')
    field?.setSelectionRange(0, 0)
    field?.scrollTo(0, 0)
    field?.closest('[data-assistant-card-about-body]')?.scrollTo(0, 0)
  })
  await page.waitForTimeout(150)
  await page.screenshot({ path: path.join(output, `${name}.png`) })
  // The end of the sheet: the personality, whole.
  await page.evaluate(() => {
    const body = document.querySelector('[data-assistant-card-about-body]')
    const field = document.querySelector('[data-assistant-card-about-editor] [data-assistant-card-personality-field]')
    body ? body.scrollTo(0, body.scrollHeight) : field?.scrollIntoView({ block: 'end' })
  })
  await page.waitForTimeout(100)
  await page.screenshot({ path: path.join(output, `${name}-end.png`) })

  const measured = await page.evaluate(() => {
    const editor = document.querySelector('[data-assistant-card-about-editor]')
    const fields = [...editor.querySelectorAll('textarea')]
    const rect = editor.getBoundingClientRect()

    return {
      editor: { width: rect.width, height: rect.height },
      viewport: { width: window.innerWidth, height: window.innerHeight },
      fields: fields.map(field => ({
        scrollHeight: field.scrollHeight,
        clientHeight: field.clientHeight,
        lineHeight: parseFloat(getComputedStyle(field).lineHeight),
        fontFamily: getComputedStyle(field).fontFamily,
        value: field.value
      }))
    }
  })

  const [whatField, whoField] = measured.fields
  check(
    measured.editor.height >= measured.viewport.height * 0.8,
    `${name}: the editor is ${Math.round(measured.editor.height)} px tall in a ${measured.viewport.height} px window`
  )

  if (scenario.width < 640) {
    check(
      measured.editor.width >= measured.viewport.width - 1,
      `${name}: narrow window, the editor is ${Math.round(measured.editor.width)} px wide of ${measured.viewport.width}`
    )
  }

  for (const [field, title] of [
    [whatField, 'what it helps with'],
    [whoField, 'personality']
  ]) {
    check(
      field.scrollHeight <= field.clientHeight + 1,
      `${name}: ${title} hides ${field.scrollHeight - field.clientHeight} px of text inside the field`
    )
    check(!/mono/i.test(field.fontFamily), `${name}: ${title} is set in a monospace face (${field.fontFamily})`)
  }

  check(
    whoField.clientHeight >= whoField.lineHeight * 3,
    `${name}: personality shows ${(whoField.clientHeight / whoField.lineHeight).toFixed(1)} lines`
  )
  // Saving trims the ends of a field; everything between, line breaks included, stays as typed.
  check(whatField.value.trim() === WHAT.trim(), `${name}: what it helps with changed what was typed`)

  // Done saves both; reopening shows them.
  await page.locator('[data-assistant-card-about-done]').click()
  await page.locator('[data-assistant-card-about-editor]').waitFor({ state: 'detached' })
  await openEditor(page)
  check((await main.inputValue()).trim() === WHAT.trim(), `${name}: Done did not save what it helps with`)
  check((await who.inputValue()).trim() === WHO.trim(), `${name}: Done did not save the personality`)

  // Closing (Esc) while still typing keeps the edit.
  const added = `${WHAT}\n- Added before closing.`
  await main.fill(added)
  await page.locator('[data-assistant-card-about-done]').focus()
  await page.keyboard.press('Escape')
  await page.locator('[data-assistant-card-about-editor]').waitFor({ state: 'detached' })
  await openEditor(page)
  // The save may still be on its way: the reopened (focused) field must show it once it lands.
  const kept = await page
    .waitForFunction(
      expected =>
        document.querySelector('[data-assistant-card-about-editor] [data-assistant-card-field]')?.value.trim() === expected,
      added.trim(),
      { timeout: 5000 }
    )
    .then(() => true, () => false)
  check(kept, `${name}: closing with Esc lost the edit, or reopening showed the old text`)

  await context.close()
}

await browser.close()

if (misses.length) {
  console.error(misses.map(miss => `MISS ${miss}`).join('\n'))
}

console.log(`${label}: ${scenarios.length} scenarios, ${misses.length} misses; captures in ${output}`)
assert.equal(misses.length, 0)
