// First-run Connections block: light and dark playground screenshots (owner 2026-11-27 build).
// node scripts/first-run-connections-shots.mjs http://127.0.0.1:5197 <output-directory> [chromium-executable]
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'

import { chromium } from 'playwright'

import { firstRunGreetingSeed, isFirstRunGreetingSeed } from '../shared/matrix-first-run-greeting.ts'

const base = process.argv[2] ?? 'http://127.0.0.1:5197'
const out = process.argv[3] ?? 'first-run-shots'
await mkdir(out, { recursive: true })

const shots = [
  { name: 'r2-02-one-plan', firstRun: 'one', ready: ['claude'], plan: 'claude' },
  { name: 'r2-02-chatgpt', firstRun: 'connected', ready: ['codex'], plan: 'codex' },
  { name: 'r2-03-several-plans', firstRun: 'several', ready: ['codex', 'claude'], plan: 'claude' },
  { name: 'r2-03-remote', firstRun: 'remote', ready: ['claude'] },
  { name: 'r2-google-account', firstRun: 'none', ready: [], google: 'account' },
  { name: 'welcome-without-work', firstRun: 'none', ready: [], withoutWork: true },
  { name: 'welcome-automatic-off', firstRun: 'one', ready: ['claude'], automaticOff: true },
  { name: 'r2-04-none', firstRun: 'none', ready: [] },
  { name: 'r2-05-signing-in', firstRun: 'none', ready: [], signing: 'codex' },
  { name: 'r2-08-free-only', firstRun: 'free', ready: ['codex'] },
  { name: 'r2-02-one-plan-vi', firstRun: 'one', ready: ['claude'], plan: 'claude', lang: 'vi' },
  { name: 'narrow-chat', firstRun: 'none', ready: [], narrowChat: true },
  { name: 'narrow-chat-vi', firstRun: 'none', ready: [], narrowChat: true, lang: 'vi' }
]

const entry = new URL('matrix-playground.html', base.replace(/\/?$/u, '/'))
const offline = entry.protocol === 'file:'
const browser = await chromium.launch({
  headless: true, executablePath: process.argv[4] || undefined, args: offline ? ['--allow-file-access-from-files'] : []
})
const errors = []

try {
  for (const colorScheme of ['light', 'dark']) {
    for (const shot of shots) {
      // Each shot is a first signup with fresh storage, including orientation and the automatic pick.
      const viewport = shot.narrowChat ? { width: 1180, height: 610 } : { width: 1440, height: 900 }
      const page = await browser.newPage({ viewport, deviceScaleFactor: 2, colorScheme })
      if (offline) {await page.route(/^https?:/u, route => route.abort())}
      page.on('pageerror', error => errors.push(`${shot.name} ${colorScheme}: ${error.message}`))
      const url = new URL(entry)
      url.search = new URLSearchParams({
        scenario: 'first-run-chat', work: 'ready', page: 'chat', theme: colorScheme,
        evidence: '1', firstRun: shot.firstRun, lang: shot.lang ?? 'en', signing: shot.signing ?? ''
      }).toString()
      if (shot.withoutWork) {url.searchParams.delete('work')}
      if (shot.automaticOff) {
        await page.addInitScript(() => {
          localStorage.setItem('atum.first-run-auto.v1:@minh:atum.chat', JSON.stringify({ enabled: false, manual: [], auto: {} }))
        })
      }
      if (shot.google) {
        url.searchParams.set('firstRunSources', 'fresh')
        url.searchParams.set('google', shot.google)
      }
      await page.goto(url.href)
      await page.locator('.atum-orient-skip').click()
      const greeting = page.locator('[data-matrix-first-run-greeting="generated"]')
      await greeting.waitFor({ state: 'visible' })
      const snapshot = await page.evaluate(() => window.atumMatrix.snapshot())
      const seeds = snapshot.messages.filter(message => message.own && isFirstRunGreetingSeed(message.body))
      assert.equal(seeds.length, 1, shot.name)
      assert.equal(seeds[0].body, firstRunGreetingSeed(shot.lang ?? 'en', snapshot.ownProfile?.displayName), shot.name)
      const primary = snapshot.agents.find(agent => agent.isDefault)
      assert.ok(primary?.userId, shot.name)
      assert.equal(snapshot.rooms.find(room => room.id === snapshot.roomId)?.agentPrincipal, primary.principal, shot.name)
      const replies = snapshot.messages.filter(message => message.sender === primary.userId && message.replyTo === seeds[0].id)
      assert.equal(replies.length, 1, shot.name)
      assert.equal((await greeting.innerText()).trim(), replies[0].body, shot.name)
      await page.locator('[data-atum-first-run-choose]').click()
      const block = page.locator('[data-atum-first-run-connections]').first()
      const rows = block.locator('[data-atum-first-run-row]')
      await rows.first().waitFor()
      assert.equal(await rows.count(), 4, shot.name)
      const states = await rows.evaluateAll(elements => Object.fromEntries(elements.map(el => [
        el.dataset.atumFirstRunRow, el.dataset.atumFirstRunState
      ])))
      for (const id of ['codex', 'claude', 'antigravity', 'opencode']) {
        assert.equal(states[id], shot.ready.includes(id) ? 'ready' : shot.signing === id ? 'connecting' : 'connect', shot.name)
      }
      if (shot.firstRun === 'remote') {await block.getByText('Last seen on Mac mini', { exact: true }).waitFor()}
      assert.equal(await page.evaluate(() => Boolean(window.atumMatrix.work)), !shot.withoutWork, shot.name)
      const selected = shot.withoutWork ? null : await page.evaluate(async () => (await window.atumMatrix.work.readAgentPlans('agent-atum')).selection)
      assert.deepEqual(selected, shot.plan ? {
        provider: 'atum-work', plan: shot.plan, model: shot.plan === 'codex' ? 'gpt-6.2-sol' : 'claude-sonnet-5-5', revision: 1
      } : null, shot.name)
      if (shot.google) {
        const google = block.locator('[data-atum-ask="google"]')
        await google.getByRole('button', { name: 'Connect' }).click()
        await google.locator('[data-atum-first-run-ready]').waitFor()
        const status = await page.evaluate(async () => (await window.atumMatrix.googleConnections.status()).status)
        assert.equal(status.accountState, 'ready')
        assert.equal(status.sources.length, 0)
      }
      if (shot.narrowChat) {
        const layout = await block.evaluate(async section => {
          await document.fonts.ready
          const viewport = section.closest('[data-slot="aui_thread-viewport"]')
          const dock = document.querySelector('[data-matrix-composer-dock]')
          const bounds = viewport.getBoundingClientRect()
          const controls = section.querySelectorAll('button, [data-atum-first-run-ready]')
          return {
            horizontalOverflow: viewport.scrollWidth > viewport.clientWidth,
            clippedControls: [...controls].filter(control => {
              const rect = control.getBoundingClientRect()
              return rect.left < bounds.left || rect.right > bounds.right
            }).length,
            overlapsComposer: bounds.bottom > dock.getBoundingClientRect().top + 1
          }
        })
        assert.deepEqual(layout, { horizontalOverflow: false, clippedControls: 0, overlapsComposer: false }, shot.name)
        await block.locator('[data-atum-first-run-connect="codex"]').click({ trial: true })
        await block.locator('[data-atum-first-run-settings]').click({ trial: true })
      }
      await page.evaluate(async () => {
        await document.fonts.ready
        document.querySelectorAll('[data-slot="aui_thread-viewport"]').forEach(node => { node.scrollTop = 0 })
      })
      const file = path.join(out, `${shot.name}-${colorScheme}.png`)
      await page.screenshot({ path: file, animations: 'disabled' })
      await block.screenshot({ path: path.join(out, `${shot.name}-${colorScheme}-block.png`), animations: 'disabled' })
      console.log(file)
      await page.close()
    }
  }
} finally {
  await browser.close()
}

if (errors.length) {
  console.error(errors.join('\n'))
  process.exitCode = 1
}
