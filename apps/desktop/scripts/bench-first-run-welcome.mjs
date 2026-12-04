import assert from 'node:assert/strict'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { chromium } from 'playwright'

const args = process.argv.slice(2)
const lateNative = args.at(-1) === '--late-native'
const [baseline, candidate, executablePath, ...extra] = lateNative ? args.slice(0, -1) : args
if (!baseline || !candidate || extra.length) {
  throw new Error('Usage: node scripts/bench-first-run-welcome.mjs BASELINE_BUILD CANDIDATE_BUILD [CHROMIUM] [--late-native]')
}

const builds = [baseline, candidate].map(dir => {
  const url = pathToFileURL(path.resolve(dir, 'matrix-playground.html'))
  url.search = new URLSearchParams({
    scenario: 'first-run-chat', work: 'ready', page: 'chat', theme: 'light',
    evidence: '1', firstRun: 'connected', lang: 'en'
  })
  return url.href
})

const browser = await chromium.launch({
  executablePath,
  args: ['--allow-file-access-from-files']
})

async function measure(url, delayMs) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'light' })
  try {
    await page.route(/^https?:/u, route => route.abort())
    await page.addInitScript(({ delay, nativeDelay }) => {
      let skipped = false
      let dismissed = false
      let greetingRendered = false
      document.addEventListener('click', event => {
        if (event.target instanceof Element && event.target.closest('.atum-orient-skip')) {
          skipped = true
          performance.mark('benchmark-orientation-skip')
        }
      }, { capture: true })
      const observer = new MutationObserver(() => {
        if (!greetingRendered && document.querySelector('[data-matrix-first-run-greeting="generated"]')) {
          greetingRendered = true
          performance.mark('benchmark-greeting-rendered')
        }
        if (skipped && !dismissed && !document.querySelector('[data-slot="atum-orientation"]')) {
          dismissed = true
          performance.mark('benchmark-orientation-dismissed')
        }
        if (greetingRendered && dismissed) {
          observer.disconnect()
        }
      })
      observer.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-matrix-first-run-greeting'] })
      let bridge
      Object.defineProperty(window, 'atumMatrix', {
        configurable: true,
        get: () => bridge,
        set: value => {
          const subscriptions = value.subscriptions
          let finishWorkStartup
          if (nativeDelay) {
            const work = value.work
            const listeners = new Set()
            let workReady = false
            finishWorkStartup = () => {
              workReady = true
              for (const listener of listeners) listener({ view: 'ready', plansReady: true, planStatusRevision: 1, protons: 'ok' })
            }
            value.work = {
              ...work,
              readPlanLabels: () => workReady ? work.readPlanLabels() : Promise.resolve({}),
              readAgentPlans: principal => workReady ? work.readAgentPlans(principal) : Promise.resolve({
                published: false, plans: {}, selection: null, selectionRevision: 0
              }),
              async selectRelay(...args) {
                const selection = await work.selectRelay(...args)
                performance.mark('benchmark-plan-saved')
                return selection
              },
              subscribe(listener) {
                listeners.add(listener)
                const unsubscribe = work.subscribe(listener)
                return () => { listeners.delete(listener); unsubscribe() }
              }
            }
          }
          let statusReadStarted = false
          value.subscriptions = {
            ...subscriptions,
            async status() {
              // In the late-native case, hold only the read that was already underway.
              if (delay && (!nativeDelay || !statusReadStarted)) {
                statusReadStarted = true
                if (finishWorkStartup) setTimeout(finishWorkStartup, nativeDelay)
                await new Promise(resolve => setTimeout(resolve, delay))
              }
              return subscriptions?.status() ?? { scope: 'account', providers: [] }
            }
          }
          bridge = value
        }
      })
    }, { delay: delayMs, nativeDelay: lateNative ? 200 : 0 })
    await page.goto(url)
    await page.locator('.atum-orient-skip').click()
    await Promise.all([
      page.locator('[data-matrix-first-run-greeting="generated"]').waitFor({ state: 'visible' }),
      page.locator('[data-slot="atum-orientation"]').waitFor({ state: 'hidden' })
    ])
    const [skipMs, greetingMs, orientationMs, selectionMs] = await page.evaluate(() =>
      ['benchmark-orientation-skip', 'benchmark-greeting-rendered', 'benchmark-orientation-dismissed', 'benchmark-plan-saved']
        .map(name => performance.getEntriesByName(name)[0]?.startTime)
    )
    assert.ok([skipMs, greetingMs, orientationMs].every(Number.isFinite), 'Missing welcome or orientation milestone')
    if (lateNative) assert.ok(Number.isFinite(selectionMs) && selectionMs <= greetingMs, 'Welcome rendered before native model selection')
    const selection = await page.evaluate(async () => (await window.atumMatrix.work.readAgentPlans('agent-atum')).selection)
    assert.equal(selection?.plan, 'codex')
    assert.equal(selection?.model, 'gpt-6.2-sol')
    return { skipMs, handoffMs: orientationMs - skipMs, greetingMs, orientationMs, usableMs: Math.max(greetingMs, orientationMs) }
  } finally {
    await page.close()
  }
}

const median = values => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]
try {
  for (const delayMs of lateNative ? [3200] : [0, 1200]) {
    const samples = [[], []]
    for (let round = 0; round < (lateNative ? 6 : 8); round++) {
      for (const index of round % 2 ? [1, 0] : [0, 1]) {
        const timing = await measure(builds[index], delayMs)
        if (round > 0) {
          samples[index].push(timing)
        }
      }
    }
    const summaries = samples.map(timings => ({
      skipMs: median(timings.map(timing => timing.skipMs)),
      handoffMs: median(timings.map(timing => timing.handoffMs)),
      greetingMs: median(timings.map(timing => timing.greetingMs)),
      orientationMs: median(timings.map(timing => timing.orientationMs)),
      usableMs: median(timings.map(timing => timing.usableMs))
    }))
    const [baseline, candidate] = summaries
    console.log(JSON.stringify({ delayMs, baseline, candidate, speedup: baseline.usableMs / candidate.usableMs, samples }))
  }
} finally {
  await browser.close()
}
