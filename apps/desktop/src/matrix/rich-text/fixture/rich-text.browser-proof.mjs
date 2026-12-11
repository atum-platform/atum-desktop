/* global document, getComputedStyle, HTMLElement */
// Real-Chromium proof for Matrix rich text in bubbles (REQ-RICH-TEXT-AND-LINK-PREVIEWS-01 +
// REQ-MOON-LOOK-BUBBLE-LINKS-01). Builds the dev-only fixture page with Vite, renders it in Chrome
// for Moon's navy look, a light look and the Kit default, light and dark, and measures what was
// painted: every link, quote, code and declared colour against the bubble it sits on.
//
//   node src/matrix/rich-text/fixture/rich-text.browser-proof.mjs <build-dir> <screenshot-dir>
//
// Run from apps/desktop. CHROME may point at a Chrome binary; the default is the macOS install.
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'

import { chromium } from 'playwright-core'
import { build } from 'vite'

const root = process.cwd()
const outDir = path.resolve(process.argv[2] ?? 'build/rich-text-proof')
const shots = path.resolve(process.argv[3] ?? path.join(outDir, 'shots'))
const adapterOutput = JSON.parse(await readFile(new URL('./adapter-output.json', import.meta.url), 'utf8'))
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

await build({
  root,
  logLevel: 'warn',
  build: {
    outDir,
    emptyOutDir: true,
    rolldownOptions: { input: path.join(root, 'src/matrix/rich-text/fixture/rich-text-fixture.html') }
  }
})
await mkdir(shots, { recursive: true })

const browser = await chromium.launch({ executablePath: chrome, headless: true })
const results = []

try {
  const page = await browser.newPage({ viewport: { width: 640, height: 3200 }, deviceScaleFactor: 2 })
  const errors = []
  const outside = []
  page.on('pageerror', error => errors.push(error.message))
  // Nothing a message draws may reach the network: every request must be the fixture's own build.
  page.on('request', request => {
    const url = request.url()
    // `atum-look://` is the look's own verified art (the app's local asset scheme), not message content.
    if (!/^(?:https:\/\/fixture\.test\/|data:|blob:|atum-look:\/\/)/u.test(url)) outside.push(url)
  })
  await page.route('https://fixture.test/**', async route => {
    const file = new URL(route.request().url()).pathname.slice(1)
    const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }
    const body = await readFile(path.join(outDir, file)).catch(() => null)
    await route.fulfill({ status: body ? 200 : 404, body: body ?? '', contentType: types[path.extname(file)] ?? 'application/octet-stream' })
  })

  for (const look of ['moon', 'andy', 'none']) {
    for (const appearance of ['light', 'dark']) {
      const scenario = `${look}-${appearance}`
      await page.goto(`https://fixture.test/src/matrix/rich-text/fixture/rich-text-fixture.html?look=${look}&appearance=${appearance}`)
      await page.locator(`[data-proof-scenario="${scenario}"] [data-proof="own"] .matrix-rich-text`).waitFor({ timeout: 10_000 })
      await page.locator(`[data-proof-scenario="${scenario}"] [data-proof-agent] [data-matrix-rich-math="display"] .katex-display`).first().waitFor({ timeout: 10_000 })
      await page.locator(`[data-proof-scenario="${scenario}"] [data-proof-agent] [data-matrix-rich-language="python"] .aui-shiki span[style]`).first().waitFor({ timeout: 15_000 })
      await page.locator(`[data-proof-scenario="${scenario}"] [data-proof-markdown] .aui-shiki span[style]`).first().waitFor({ timeout: 15_000 })
      await page.waitForTimeout(500)
      assert.deepEqual(errors, [], `${scenario}: no page errors`)

      const mixed = page.locator('[data-proof-mixed] [data-matrix-rich-text="person"]')
      await mixed.waitFor()
      assert.equal(await mixed.locator('.katex-display annotation').textContent(), 'a + b = c')
      assert.equal(await mixed.locator('[data-matrix-rich-spoiler="hidden"]').count(), 1)
      for (const [lang, literal] of [['mermaid', 'graph TD'], ['svg', '<svg></svg>']]) {
        const fence = mixed.locator(`[data-matrix-rich-language="${lang}"]`)
        assert.ok((await fence.textContent()).includes(literal))
        assert.equal(await fence.locator('img,svg[aria-roledescription],svg image').count(), 0)
      }
      const spacedSql = page.locator('[data-adapter-case="sql_space"]')
      assert.equal((await spacedSql.locator('code').textContent()).trimEnd(), 'SELECT $$ $$ AS separator;')
      for (const name of ['aligned_maths', 'crlf_maths']) {
        const fixture = adapterOutput.find(entry => entry.name === name)
        const tex = fixture.body.replace(/\r\n/gu, '\n').slice(3, -3)
        assert.equal(await page.locator(`[data-adapter-case="${name}"] .katex-display annotation`).textContent(), tex)
      }
      let copied
      if (scenario === 'moon-light') {
        await page.exposeFunction('recordCopy', value => { copied = value })
        await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: { writeText: globalThis.recordCopy } }))
        await mixed.locator('[data-matrix-rich-language="sql"]').getByRole('button', { name: 'Copy code' }).click()
        assert.equal(copied, 'SELECT $$hello$$;', 'Copy preserves SQL delimiters')
        await spacedSql.getByRole('button', { name: 'Copy code' }).click()
        assert.equal(copied, 'SELECT $$ $$ AS separator;', 'Copy preserves a whitespace-only SQL literal')
      }
      const measured = await page.evaluate(() => {
        const canvas = document.createElement('canvas')
        canvas.width = 1
        canvas.height = 1
        const ctx = canvas.getContext('2d', { willReadFrequently: true })

        // Paint CSS colours in order (outermost first) and read the resulting opaque pixel.
        const paint = colours => {
          ctx.clearRect(0, 0, 1, 1)
          for (const colour of colours) {
            ctx.fillStyle = colour
            ctx.fillRect(0, 0, 1, 1)
          }
          const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
          return [r, g, b]
        }

        const alpha = colour => {
          ctx.clearRect(0, 0, 1, 1)
          ctx.fillStyle = colour
          ctx.fillRect(0, 0, 1, 1)
          return ctx.getImageData(0, 0, 1, 1).data[3] / 255
        }

        // The colour under an element: its and its ancestors' backgrounds down to the first opaque one.
        const ground = element => {
          const layers = []
          let base = null
          for (let node = element; node instanceof HTMLElement; node = node.parentElement) {
            const background = getComputedStyle(node).backgroundColor
            const a = alpha(background)
            if (a <= 0) continue
            layers.unshift(background)
            if (a >= 1) {
              base = background
              break
            }
          }
          return paint(base ? layers : [document.documentElement.classList.contains('dark') ? '#000' : '#fff', ...layers])
        }

        const under = (colour, element) => paint([`rgb(${ground(element).join(',')})`, colour])

        const luminance = ([r, g, b]) => {
          const channel = v => {
            const s = v / 255
            return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
          }
          return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
        }

        const ratio = (a, b) => {
          const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
          return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100
        }

        const hex = rgb => `#${rgb.map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`

        const agentBubble = document.querySelector('[data-proof-agent]')
        const agentFill = ground(agentBubble)
        const katex = [...agentBubble.querySelectorAll('[data-matrix-rich-math] .katex')]
        const shikiCard = agentBubble.querySelector('[data-matrix-rich-language="python"]')
        const tokens = [...shikiCard.querySelectorAll('.aui-shiki span[style]')].filter(span => span.textContent.trim())
        const tokenRatios = tokens.map(span => ({
          text: span.textContent,
          ratio: ratio(under(getComputedStyle(span).color, span), ground(span))
        }))
        const mermaid = agentBubble.querySelector('[data-matrix-rich-language="mermaid"] svg[aria-roledescription]')
        const agent = {
          fill: hex(agentFill),
          katexCount: katex.length,
          katexRatio: Math.min(...katex.map(node => ratio(under(getComputedStyle(node).color, node), ground(node)))),
          displayMaths: agentBubble.querySelectorAll('.katex-display').length,
          sql: agentBubble.querySelector('[data-adapter-case="sql_literal"] code')?.textContent,
          multiline: agentBubble.querySelector('[data-adapter-case="multiline_maths"] .katex-display annotation')?.textContent,
          codeCardGround: hex(ground(tokens[0])),
          minToken: tokenRatios.reduce((low, token) => (token.ratio < low.ratio ? token : low), { ratio: 99 }),
          mermaidSvg: Boolean(mermaid),
          mermaidSource: agentBubble.querySelector('[data-matrix-rich-language="mermaid"]')?.textContent.includes('graph TD'),
          mermaidLabels: mermaid ? [...mermaid.querySelectorAll('text, span, div')].map(node => node.textContent.trim()).filter(Boolean).slice(0, 6) : []
        }

        // Today's Markdown renderer on the same messages, in the same bubble: the parity baseline.
        const markdownBubble = document.querySelector('[data-proof-markdown]')
        const markdownTokens = [...markdownBubble.querySelectorAll('.aui-shiki span[style]')].filter(span => span.textContent.trim())
        const markdown = {
          katexCount: markdownBubble.querySelectorAll('.katex').length,
          displayMaths: markdownBubble.querySelectorAll('.katex-display').length,
          mermaidSvg: Boolean(markdownBubble.querySelector('svg[id^="mmd-"], [data-streamdown="mermaid-block"] svg, svg[aria-roledescription]')),
          minToken: markdownTokens
            .map(span => ({ text: span.textContent, ratio: ratio(under(getComputedStyle(span).color, span), ground(span)) }))
            .reduce((low, token) => (token.ratio < low.ratio ? token : low), { ratio: 99 })
        }

        const bubbles = [...document.querySelectorAll('[data-proof]')].map(bubble => {
          const fill = ground(bubble)
          const text = bubble.querySelector('.matrix-rich-text')
          const ink = under(getComputedStyle(text).color, bubble)
          const link = bubble.querySelector('p a.matrix-rich-link') ?? bubble.querySelector('a.matrix-rich-link')
          const quote = bubble.querySelector('.matrix-rich-quote')
          const code = bubble.querySelector('p .matrix-rich-code') ?? bubble.querySelector('.matrix-rich-code')
          const pre = bubble.querySelector('.matrix-rich-pre pre')
          const linkInk = under(getComputedStyle(link).color, bubble)
          const bar = under(getComputedStyle(quote).borderInlineStartColor, bubble)
          const codeFill = ground(code)
          const codeInk = under(getComputedStyle(code).color, code)
          const quoteInk = under(getComputedStyle(quote).color, quote)

          return {
            bubble: bubble.dataset.proof,
            highlighted: [...bubble.querySelectorAll('[data-matrix-rich-background] :is(a,code)')].map(el => ({
              text: el.textContent, ratio: ratio(under(getComputedStyle(el).color, el), ground(el))
            })),
            fill: hex(fill),
            ink: { colour: hex(ink), ratio: ratio(ink, fill) },
            link: {
              colour: hex(linkInk),
              ratio: ratio(linkInk, fill),
              underline: getComputedStyle(link).textDecorationLine.includes('underline')
            },
            quote: { bar: hex(bar), barRatio: ratio(bar, fill), textRatio: ratio(quoteInk, ground(quote)) },
            code: { fill: hex(codeFill), ratio: ratio(codeInk, codeFill) },
            pre: pre ? { fill: hex(ground(pre)), ratio: ratio(under(getComputedStyle(pre).color, pre), ground(pre)) } : null,
            colours: [...bubble.querySelectorAll('[data-matrix-rich-color]')].map(span => {
              const colour = under(getComputedStyle(span).color, span)
              return { declared: span.dataset.matrixRichColor, ratio: ratio(colour, ground(span)) }
            }),
            dropped: [...bubble.querySelectorAll('span')].filter(span => span.textContent === 'cam' && !span.dataset.matrixRichColor).length,
            spoiler: (() => {
              const spoiler = bubble.querySelector('[data-matrix-rich-spoiler="hidden"]')
              if (!spoiler) return null
              const bar = under(getComputedStyle(spoiler).backgroundColor, bubble)
              return {
                ratio: ratio(bar, fill),
                wordsAlpha: alpha(getComputedStyle(spoiler.querySelector('.matrix-rich-spoiler-words')).color)
              }
            })()
          }
        })

        return { agent, markdown, bubbles }
      })

      const { agent } = measured
      assert.equal(agent.katexCount, 6, `${scenario}: inline, display and inline maths drawn by KaTeX`)
      assert.equal(agent.displayMaths, 4, `${scenario}: single-line and multiline display equations`)
      assert.equal(agent.sql?.trimEnd(), 'SELECT $$hello$$;')
      assert.equal(agent.multiline?.trim(), 'a + b = c')
      assert.ok(agent.katexRatio >= 4.5, `${scenario}: maths ink ${agent.katexRatio}:1 on ${agent.fill}`)
      assert.ok(agent.minToken.ratio >= 4.5, `${scenario}: highlighted code contrast ${agent.minToken.ratio}`)
      assert.ok(agent.mermaidSource && !agent.mermaidSvg, `${scenario}: readable diagram source`)
      assert.deepEqual(outside, [], `${scenario}: no request left the fixture`)

      for (const bubble of measured.bubbles) {
        const label = `${scenario} ${bubble.bubble}`
        assert.ok(bubble.ink.ratio >= 4.5, `${label}: body ink ${bubble.ink.ratio}`)
        assert.ok(bubble.link.ratio >= 4.5, `${label}: link ${bubble.link.colour} on ${bubble.fill} is ${bubble.link.ratio}:1`)
        assert.ok(bubble.link.underline, `${label}: links are underlined`)
        assert.ok(bubble.quote.barRatio >= 3, `${label}: quote bar ${bubble.quote.bar} is ${bubble.quote.barRatio}:1`)
        assert.ok(bubble.quote.textRatio >= 4.5, `${label}: quote words ${bubble.quote.textRatio}:1`)
        assert.ok(bubble.code.ratio >= 4.5, `${label}: inline code ${bubble.code.ratio}:1 on ${bubble.code.fill}`)
        if (bubble.pre) assert.ok(bubble.pre.ratio >= 4.5, `${label}: code block ${bubble.pre.ratio}:1`)
        for (const colour of bubble.colours) assert.ok(colour.ratio >= 4.5, `${label}: declared ${colour.declared} drawn at ${colour.ratio}:1`)
        if (bubble.bubble === 'bot') {
          assert.equal(bubble.highlighted.length, 2)
          for (const item of bubble.highlighted) assert.ok(item.ratio >= 4.5, `${label}: ${item.text} ${item.ratio}:1`)
          assert.equal(bubble.dropped, 1, `${label}: the failing orange declared colour falls back to the bubble ink`)
          assert.ok(bubble.spoiler && bubble.spoiler.ratio >= 3, `${label}: a hidden spoiler is a visible bar`)
          assert.equal(bubble.spoiler.wordsAlpha, 0, `${label}: a hidden spoiler's words are not painted`)
        }
      }

      results.push({ scenario, agent, markdown: measured.markdown, bubbles: measured.bubbles })
      await page.locator(`[data-proof-scenario="${scenario}"] > div`).screenshot({
        path: path.join(shots, `rich-text-${scenario}.png`),
        animations: 'disabled'
      })
    }
  }

  // Moon's owner report: links in the white incoming bubble must not be the ground's white ink.
  const moon = results.find(result => result.scenario === 'moon-light').bubbles.find(bubble => bubble.bubble === 'bot')
  assert.equal(moon.fill, '#FFFFFF')
  assert.equal(moon.link.colour, '#151515')
} finally {
  await browser.close()
}

process.stdout.write(`${JSON.stringify(results, null, 2)}\n`)
